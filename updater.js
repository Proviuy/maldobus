'use strict';
// A saved iOS home-screen shortcut can retain a previous HTML document.
// Poll a small release manifest, revalidate the new HTML, and navigate to
// a fresh same-origin URL. Never clear the user's entire browser cache.
(function(){
  const current=Number(document.querySelector('meta[name="maldobus-version"]')?.content);
  const notice=document.getElementById('app-update-notice');
  const manual=document.getElementById('update-app');
  const message=document.getElementById('app-update-message');
  const apply=document.getElementById('apply-app-update');
  const detail=document.getElementById('detail');
  if(!Number.isFinite(current)||!notice||!manual||!detail)return;
  let pending=0, lastCheck=0, busy=false, navigating=false;
  const interval=60000;
  const releaseURL=()=>{const u=new URL('version.json',document.baseURI);u.searchParams.set('_',String(Date.now()));return u;};
  const freshURL=version=>{
    const u=new URL(location.href);
    u.searchParams.set('release',String(version||current));
    u.searchParams.set('reload',String(Date.now()));
    return u;
  };
  const protectedView=()=>!detail.hidden||['search','trip-origin','trip-destination'].includes(document.activeElement?.id)||document.getElementById('trip-results')?.hidden===false;
  function launch(url){
    if(navigating)return;
    navigating=true;manual.disabled=true;apply.disabled=true;
    location.replace(url.href);
  }
  async function applyPending(force=false){
    if(navigating||busy||!pending||document.hidden)return;
    if(!force&&protectedView()){notice.hidden=false;message.textContent='Se actualizará cuando termines de consultar tu viaje.';return;}
    busy=true;
    try{
      // Only navigate once the actual new HTML is served, which prevents
      // reload loops while GitHub Pages is still propagating a deployment.
      const target=freshURL(pending);
      const response=await fetch(target.href,{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)return;
      const doc=new DOMParser().parseFromString(await response.text(),'text/html');
      const served=Number(doc.querySelector('meta[name="maldobus-version"]')?.content);
      if(served>=pending)launch(target);
      else{notice.hidden=false;message.textContent='La versión se está publicando. Se instalará automáticamente.';}
    }catch(e){}finally{busy=false}
  }
  async function check(force=false){
    if(navigating||busy||document.hidden||(!force&&Date.now()-lastCheck<15000))return;
    busy=true;lastCheck=Date.now();
    try{
      const r=await fetch(releaseURL().href,{cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!r.ok)return;
      const info=await r.json();
      const latest=Number(info.version);
      if(Number.isSafeInteger(latest)&&latest>current)pending=Math.max(pending,latest);
    }catch(e){}finally{busy=false}
    if(pending)applyPending();
  }
  manual.addEventListener('click',()=>{if(pending)applyPending(true);else launch(freshURL(current));});
  apply.addEventListener('click',()=>applyPending(true));
  window.addEventListener('pageshow',()=>check(true));
  window.addEventListener('focus',()=>check());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check(true)});
  for(const id of ['search','trip-origin','trip-destination'])document.getElementById(id)?.addEventListener('blur',()=>{if(pending)applyPending()});
  new MutationObserver(()=>{if(detail.hidden&&pending)applyPending()}).observe(detail,{attributes:true,attributeFilter:['hidden']});
  setInterval(()=>check(),interval);
  check(true);
})();

