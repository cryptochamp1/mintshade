import { routes, type Route } from "./policy.ts";

// These commands select screens, never sign, submit a transaction, read login
// fields or export session credentials. A changed web layout fails closed.
export function navigate(
  route: Route | "Mask" | "Unmask" | "Logout" | "Sync" | "Invoice",
) {
  if (
    ![...routes, "Mask", "Unmask", "Logout", "Sync", "Invoice"].includes(route)
  )
    throw Error("Unexpected screen");
  return "window.__mintshadeNavigate?.(" + JSON.stringify(route) + ");true;";
}

export const adapter = String.raw`
(function(){
 if(location.origin!=='https://mintshade.vercel.app'||window!==top||window.__mintshadeNavigate)return;
 const channel='__NATIVE_CHANNEL__';
 const send=(data)=>window.ReactNativeWebView.postMessage(JSON.stringify({...data,channel}));
 const q=(s,r=document)=>r.querySelector(s);
 const all=(s,r=document)=>Array.from(r.querySelectorAll(s));
 const button=(s,name)=>all(s).find(b=>(b.getAttribute('aria-label')||b.textContent.trim())===name)
 const field=(r,name)=>all('.line',r).find(el=>q('span',el)?.textContent===name)?.querySelector('b')?.textContent||'';
 const title=(s)=>button('.rail-nav button',s);
 let last='',first=true,job=0,knownAddress='';
 function snapshot(){
  const main=q('.studio');
  if(!main){
    if(q('.welcome .sign-in')&&knownAddress){first=true;knownAddress='';last='';send({kind:'signedOut'})}
    return;
  }
  const hidden=!!q('[aria-label="Show amounts"]');
  const address=q('.funding-panel .copy input')?.value;
  if(address&&/^0x[a-f0-9]{40}$/i.test(address))knownAddress=address;
  const busy=!!q('.rail-exit:disabled')||!!q('dialog[open]');
  if(first&&!busy&&!location.hash){
    first=false;
    if(!knownAddress&&!hidden)title('Wallet')?.click()
  }
  if(!knownAddress)return;
  const funds=q('.public-funds')
  const asset=(s)=>all('.public-funds strong').find(el=>el.textContent.endsWith(' '+s))?.textContent.split(' ')[0]?.replace(/,/g,'')||'';
  const rows=all('.sale.order-card').slice(0,50).map(el=>({
   key:q('.chip',el)?.textContent.replace(/^Order /,''),
   status:q('strong.green',el)?.textContent.split(' ')[0],
   amount:field(el,'Invoice total').split(' ')[0]
  }));
  const tx=q('a[href^="https://bscscan.com/tx/"]');
  if(tx&&!tx.closest('.sale'))rows.push({key:tx.href.split('/').pop(),status:'Broadcast'})
  const data=JSON.stringify({channel,kind:'wallet',address:knownAddress,usdt:asset('USDT'),gas:asset('BNB'),funds:!!funds,privateUsd:field(main,'Active ppUSDT'),privatePanel:!!q('.funding-row'),hidden,busy,rows});
  if(last!==data){last=data;window.ReactNativeWebView.postMessage(data)}
 }
 window.__mintshadeNavigate=function(name){
  clearTimeout(job);
  let tries=0;
  function perform(){
   if(q('dialog[open]'))return;
   if(++tries>40){send({kind:'unavailable'});return}
   const retry=()=>{job=setTimeout(perform,150)};
   if(!q('.studio')||q('.rail-exit:disabled'))return retry();
   if(name==='Logout'){q('.rail-exit')?.click();return}
   if(name==='Mask'||name==='Unmask'){q(name==='Mask'?'[aria-label="Hide amounts"]':'[aria-label="Show amounts"]')?.click();return}
   if(name==='Redeem'){const redeem=button('.earn-body button','Redeem to USDT');if(redeem){redeem.click();return}if(!q('.wallet-nav'))title('Wallet')?.click();else button('.wallet-nav button','Earn')?.click();return retry()}
   const wallet=['Deposit','Send','Request','Earn','Swap','Withdraw','Sync'].includes(name);
   if(wallet&&!q('.wallet-nav')){title('Wallet')?.click();return retry()}
   if(name==='Invoice'&&!q('.studio-title h1')?.textContent.includes('Orders')){title('Orders')?.click();return retry()}
   if(name==='Sync'&&!q('.funding-panel')){title('Wallet')?.click();return retry()}
   const b=name==='Sync'?button('.funding-panel button','Sync notes'):name==='Invoice'?button('.studio-page button','New private invoice'):wallet?button('.wallet-nav button',name):title(name);
   if(!b||b.disabled)return retry();
   b.click();
   window.scrollTo(0,0);
  }
  perform()
 }
 const style=document.createElement('style');
 style.textContent='.sign-in .connect-external,.sign-in .method-rule,.welcome .welcome-stage,.studio-dock,.studio-bar .bar-brand{display:none!important}.studio-page{padding-bottom:34px!important}.welcome{min-height:auto!important}';
 document.head.appendChild(style);
 setInterval(snapshot,550);
 snapshot();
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
