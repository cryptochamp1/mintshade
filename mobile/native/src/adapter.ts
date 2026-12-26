import { checkout, routes, type Route } from "./policy.ts";

// These commands select screens, never sign, submit a transaction, read login
// fields or export session credentials. A changed web layout fails closed.
export function navigate(
  route:
    Route | "Mask" | "Unmask" | "Logout" | "Sync" | "Invoice" | "CloseCheckout",
) {
  if (
    ![
      ...routes,
      "Mask",
      "Unmask",
      "Logout",
      "Sync",
      "Invoice",
      "CloseCheckout",
    ].includes(route)
  )
    throw Error("Unexpected screen");
  return "window.__mintshadeNavigate?.(" + JSON.stringify(route) + ");true;";
}

export function openCheckout(url: string) {
  if (!checkout(url)) throw Error("Unknown checkout origin");
  return (
    "window.__mintshadeNavigate?.('Checkout'," + JSON.stringify(url) + ");true;"
  );
}

export const adapter = String.raw`
(function(){
 if(location.origin!=='https://mintshade.vercel.app'||window!==top||window.__mintshadeMobileV1)return;
 const channel='__NATIVE_CHANNEL__';
 const send=data=>window.ReactNativeWebView.postMessage(JSON.stringify({...data,channel}));
 let listener,last='',ready=false;
 const timeout=setTimeout(()=>{if(!ready)send({kind:'updateRequired'})},30000);
 window.__mintshadeMobileV1={
   publish(data){
     const text=JSON.stringify(data);
     if(data.kind==='wallet'&&text===last)return;
     last=text;send(data)
   },
   subscribe(fn){
     listener=fn;
     if(!ready){ready=true;clearTimeout(timeout);send({kind:'ready'})}
     return ()=>{if(listener===fn)listener=undefined}
   }
 };
 window.__mintshadeNavigate=(action,url)=>{
   if(!listener)return send({kind:'unavailable'});
   listener(action,url)
 };
 window.dispatchEvent(new Event('mintshade:attach'));
 const style=document.createElement('style');
 style.textContent='.sign-in .connect-external,.sign-in .method-rule,.welcome .welcome-stage,.studio-dock,.studio-bar .bar-brand{display:none!important}.studio-page{padding-bottom:34px!important}.welcome{min-height:auto!important}';
 if(!window.ethereum)document.head.appendChild(style);

 // Route user-requested exports only. Keep file names and MIME types on a fixed allowlist in native code.
 const download=async a=>{
  try{
   const blob=a.href.startsWith('blob:')?await (await fetch(a.href)).blob():null;
   if(blob&&blob.size>12582912)throw Error();
   if(!blob){send({kind:'export',data:a.href});return}
   const reader=new FileReader();reader.onload=()=>send({kind:'export',data:reader.result});reader.readAsDataURL(blob)
  }catch{send({kind:'export'})}
 };
 const canSave=(a)=>a&&a.hasAttribute('download')&&['blob:','data:'].includes(a.protocol);
 document.addEventListener('click',e=>{const a=e.target.closest?.('a[download]');if(canSave(a)){e.preventDefault();void download(a)}},true);
 const click=HTMLAnchorElement.prototype.click;
 HTMLAnchorElement.prototype.click=function(){if(canSave(this))return void download(this);return click.call(this)};
})();true;
`;
