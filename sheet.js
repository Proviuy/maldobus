'use strict';
// Mobile lines panel. Swiping the compact list up opens it; once expanded,
// native scrolling works normally. A downward swipe at the top or on the
// handle restores the map. The handle is also a keyboard-accessible button.
(function(){
  const layout=document.querySelector('.layout');
  const handle=document.getElementById('line-sheet-toggle');
  const label=document.getElementById('line-sheet-label');
  const fleet=document.querySelector('.fleet');
  const list=document.getElementById('fleet-list');
  if(!layout||!handle||!label||!fleet||!list)return;
  const mobile=window.matchMedia('(max-width:720px)');
  const enabled=()=>mobile.matches&&layout.dataset.mode==='lines'&&!layout.classList.contains('viewing-bus')&&!layout.classList.contains('picking-point');
  const expanded=()=>layout.classList.contains('lines-expanded');
  function setExpanded(value){
    if(!enabled())return;
    layout.classList.toggle('lines-expanded',value);
    handle.setAttribute('aria-expanded',String(value));
    label.textContent=value?'Ver más mapa':'Ampliar lista';
  }
  let pointer=null,suppressClickUntil=0;
  handle.addEventListener('pointerdown',e=>{
    if(!enabled()||!e.isPrimary||e.button!==0)return;
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY};
    handle.setPointerCapture?.(e.pointerId);
  });
  handle.addEventListener('pointerup',e=>{
    if(!pointer||pointer.id!==e.pointerId)return;
    const dy=e.clientY-pointer.y,dx=e.clientX-pointer.x;pointer=null;
    if(Math.abs(dy)>22&&Math.abs(dy)>Math.abs(dx)){
      setExpanded(dy<0);suppressClickUntil=Date.now()+400;
    }
  });
  handle.addEventListener('pointercancel',()=>{pointer=null});
  handle.addEventListener('click',e=>{
    if(e.detail&&Date.now()<suppressClickUntil){e.preventDefault();return}
    setExpanded(!expanded());
  });
  let gesture=null;
  fleet.addEventListener('touchstart',e=>{
    if(!enabled()||e.touches.length!==1){gesture=null;return}
    const p=e.touches[0];
    gesture={x:p.clientX,y:p.clientY,top:list.scrollTop<=2,expanded:expanded(),handled:false};
  },{passive:true});
  fleet.addEventListener('touchmove',e=>{
    if(!gesture||!enabled()||e.touches.length!==1){gesture=null;return}
    if(gesture.handled){if(e.cancelable)e.preventDefault();return}
    const p=e.touches[0],dx=p.clientX-gesture.x,dy=p.clientY-gesture.y;
    if(Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy)){gesture=null;return}
    if(Math.abs(dy)<9||Math.abs(dy)<Math.abs(dx)*1.15)return;
    if((!gesture.expanded&&dy<0)||(gesture.expanded&&gesture.top&&dy>0)){
      if(e.cancelable)e.preventDefault();
      setExpanded(dy<0);gesture.handled=true;
    }else gesture=null;
  },{passive:false});
  for(const type of ['touchend','touchcancel'])fleet.addEventListener(type,()=>{gesture=null},{passive:true});
  fleet.addEventListener('wheel',e=>{
    if(!enabled()||Math.abs(e.deltaY)<Math.max(3,Math.abs(e.deltaX)))return;
    if(!expanded()&&e.deltaY>0){e.preventDefault();setExpanded(true)}
    else if(expanded()&&e.deltaY<0&&list.scrollTop<=2){e.preventDefault();setExpanded(false)}
  },{passive:false});
})();
