package app.mintshade.wallet;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.util.*;

public class MainActivity extends Activity {
    private static final String LOCAL = "app.mintshade.local";
    private static final int OPEN = 100, SAVE = 101;
    private String host, origin;
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private WebMessagePort exportPort;
    private byte[] pendingExport;

    private static String mime(String path) {
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(MimeTypeMap.getFileExtensionFromUrl(path));
        return type == null ? "application/octet-stream" : type;
    }

    private String configuredHost() {
        try {
            Bundle config = getPackageManager().getApplicationInfo(getPackageName(), PackageManager.GET_META_DATA).metaData;
            return config == null ? LOCAL : config.getString("app.mintshade.host", LOCAL);
        } catch (PackageManager.NameNotFoundException impossible) {
            throw new IllegalStateException("Missing application settings.");
        }
    }

    private boolean trusted(Uri u) {
        return u != null && "https".equals(u.getScheme()) && host.equals(u.getEncodedAuthority())
            && u.getEncodedQuery() == null
            && ("/".equals(u.getEncodedPath()) || "/index.html".equals(u.getEncodedPath()));
    }

    private String checkout(Intent intent) {
        if (LOCAL.equals(host) || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri uri = intent.getData();
        if (!trusted(uri)) return null;
        String hash = uri.getEncodedFragment();
        if (hash == null || hash.length() > 12004 ||
                !(hash.startsWith("pay/") || hash.startsWith("shop/")) ||
                !hash.matches("[a-zA-Z0-9_./?=&%+~*-]+")) return null;
        // Keep the original encoded fragment. Query parameters would be sent
        // to the host, and decoding/re-encoding would invalidate invoice signatures.
        return origin + "/#" + hash;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        host = configuredHost();
        origin = "https://" + host;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        web = new WebView(this);
        web.setBackgroundColor(0xff071e19);
        web.setOnApplyWindowInsetsListener((v,insets)->{
            v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if (!LOCAL.equals(host) || !LOCAL.equals(uri.getHost())) return null;
                String path = uri.getPath();
                try {
                    if (!"https".equals(uri.getScheme()) || !LOCAL.equals(uri.getEncodedAuthority()) ||
                            path == null || !path.startsWith("/") || path.contains("..") || path.contains("\\")) throw new IOException();
                    if ("/".equals(path)) path = "/index.html";
                    return new WebResourceResponse(mime(path), null, getAssets().open(path.substring(1)));
                } catch (IOException ex) {
                    return new WebResourceResponse("text/plain","UTF-8",404,"Missing",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!req.isForMainFrame() || trusted(u)) return false;
                if ("https".equals(u.getScheme()) && u.getUserInfo()==null && req.hasGesture() && !host.equals(u.getHost())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW,u)); }
                    catch (ActivityNotFoundException ex) { notice("No browser available."); }
                }
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                closePort();
            }
            @Override public void onPageCommitVisible(WebView view, String url) {
                if (trusted(Uri.parse(url))) view.setVisibility(View.VISIBLE);
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (trusted(Uri.parse(url)) && exportPort == null) connectExports();
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
                if (!req.isForMainFrame() || isFinishing() || isDestroyed()) return;
                // WebView's generic error document can echo the full checkout URL.
                view.setVisibility(View.INVISIBLE);
                new AlertDialog.Builder(MainActivity.this).setCancelable(false).setTitle("Unable to open Mintshade")
                    .setMessage("Check your connection and retry. No payment was started by this link.")
                    .setPositiveButton("Retry", (d, i)->{
                        view.loadUrl(trusted(req.getUrl()) ? req.getUrl().toString() : origin + "/");
                    })
                    .setNegativeButton("Close", (d, i)->finish()).show();
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent select = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(select, OPEN); }
                catch (ActivityNotFoundException ex) { chooser.onReceiveValue(null); chooser = null; notice("No file picker available."); }
                return true;
            }
        });
        String link = checkout(getIntent());
        setIntent(new Intent(Intent.ACTION_MAIN));
        web.loadUrl(link != null ? link : origin + (LOCAL.equals(host) ? "/index.html" : "/"));
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String link = checkout(intent);
        if (link != null) new AlertDialog.Builder(this).setTitle("Open checkout?")
            .setMessage("This closes your current screen. Finish signing or saving any pending work first.")
            .setPositiveButton("Open", (d, i)->web.loadUrl(link)).setNegativeButton("Stay",null).show();
    }

    private void notice(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    private void closePort() {
        if (exportPort != null) { exportPort.close(); exportPort = null; }
    }

    // A main-frame port is restricted to the exact origin. No globally
    // accessible JavascriptInterface, broad storage permission or network download.
    private void connectExports() {
        String nonce = UUID.randomUUID().toString();
        StringBuilder js = new StringBuilder();
        try (BufferedReader in = new BufferedReader(new InputStreamReader(getAssets().open("native-export.js"), "UTF-8"))) {
            String line;
            while ((line=in.readLine()) != null) js.append(line).append('\n');
        } catch (IOException error) { notice("File export unavailable."); return; }
        web.evaluateJavascript(js.toString().replace("__MINTSHADE_NONCE__",nonce), result -> {
            if (isDestroyed() || exportPort != null || web.getUrl() == null || !trusted(Uri.parse(web.getUrl()))) return;
            WebMessagePort[] ports = web.createWebMessageChannel();
            exportPort = ports[0];
            exportPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
                @Override public void onMessage(WebMessagePort port, WebMessage message) {
                    if (port == exportPort && web.getUrl() != null && trusted(Uri.parse(web.getUrl())))
                        requestExport(message.getData());
                }
            });
            web.postWebMessage(new WebMessage(nonce, new WebMessagePort[]{ports[1]}), Uri.parse(origin));
        });
    }

    private void requestExport(String data) {
        if (pendingExport != null) { notice("Finish saving the previous file first."); return; }
        try {
            if (data == null || data.length() > 16*1024*1024+128 || !data.startsWith("data:")) throw new IOException();
            int comma = data.indexOf(',');
            if (comma < 12 || !data.substring(0, comma).endsWith(";base64")) throw new IOException();
            String type = data.substring(5, data.indexOf(';'));
            String name;
            switch (type) {
                case "application/json": name = "mintshade-backup.json"; break;
                case "text/csv": name = "mintshade-ledger.csv"; break;
                case "text/plain": name = "mintshade-document.txt"; break;
                case "application/pdf": name = "mintshade-document.pdf"; break;
                case "image/jpeg": name = "mintshade-image.jpg"; break;
                case "image/png": name = "mintshade-image.png"; break;
                case "image/webp": name = "mintshade-image.webp"; break;
                default: throw new IOException();
            }
            pendingExport = Base64.decode(data.substring(comma+1), Base64.NO_WRAP);
            if (pendingExport.length > 12*1024*1024) throw new IOException();
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type).putExtra(Intent.EXTRA_TITLE, name), SAVE);
        } catch (IOException | RuntimeException ex) {
            pendingExport = null;
            notice("Could not export this file. Use the secure web app for large backups.");
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code,result,data);
        Uri uri = result==RESULT_OK && data!=null ? data.getData() : null;
        boolean selected = uri != null && "content".equals(uri.getScheme());
        if (code == OPEN && chooser != null) {
            chooser.onReceiveValue(selected ? new Uri[]{uri} : null);
            chooser = null;
        } else if (code == SAVE) {
            byte[] contents = pendingExport;
            pendingExport = null;
            if (!selected || contents == null) { notice("File not saved. Export again before relying on it."); return; }
            new Thread(() -> {
                try {
                    try (OutputStream out = getContentResolver().openOutputStream(uri,"wt")) {
                        if (out == null) throw new IOException();
                        out.write(contents);
                    }
                    runOnUiThread(() -> notice("File saved."));
                } catch (IOException | RuntimeException ex) {
                    runOnUiThread(() -> notice("Unable to save. Choose another location and retry."));
                } finally { Arrays.fill(contents, (byte)0); }
            }).start();
        }
    }

    @Override public void onBackPressed(){
        web.evaluateJavascript("(function(){const b=document.querySelector('dialog[open] [aria-label=Close],aside.open .mobile');if(b){b.click();return true}return false})()",handled->{
            if(!"true".equals(handled)){if(web.canGoBack())web.goBack();else finish();}
        });
    }
    @Override protected void onDestroy() {
        closePort();
        if (chooser != null) chooser.onReceiveValue(null);
        if (pendingExport != null) Arrays.fill(pendingExport, (byte)0);
        pendingExport = null;
        web.destroy();
        super.onDestroy();
    }
}
