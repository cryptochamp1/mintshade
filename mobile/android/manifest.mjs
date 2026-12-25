import { readFileSync } from "node:fs";

// A release host is supplied explicitly at packaging time. Local builds must
// never register an intent filter for arbitrary links or a placeholder domain.
export function manifest(host = "") {
  const template = readFileSync(
    new URL("AndroidManifest.xml", import.meta.url),
    "utf8",
  );
  if (!host) return template;
  if (
    host.length > 253 ||
    host.endsWith(".local") ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
  )
    throw Error(
      "Set MINTSHADE_HOST to a dedicated lowercase DNS hostname, without a scheme, port or path.",
    );
  return template
    .replace(
      "<!-- app-host -->",
      '<meta-data android:name="app.mintshade.host" android:value="' +
        host +
        '"/>',
    )
    .replace(
      "<!-- app-links -->",
      `<intent-filter android:autoVerify="true">
      <action android:name="android.intent.action.VIEW"/>
      <category android:name="android.intent.category.DEFAULT"/>
      <category android:name="android.intent.category.BROWSABLE"/>
      <data android:scheme="https" android:host="${host}" android:path="/"/>
      <data android:path="/index.html"/>
    </intent-filter>`,
    );
}
if (import.meta.main)
  process.stdout.write(manifest(process.env.MINTSHADE_HOST));
