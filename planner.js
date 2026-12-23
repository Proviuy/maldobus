'use strict';
// Route planning runs on the device. Exact GPS location is never sent to a geocoder.
const Trip=(()=>{
  const state={mode:'trip',points:{origin:null,destination:null},picking:null,active:false,busy:false,seq:0,results:[],selected:'',layer:null,history:new Map(),cache:new Map(),failures:new Map(),geocode:new Map(),catalog:null,catalogPromise:null,places:[],suggestSeq:0,field:null,fleetVersion:0};
  const earth=111320;
  const loc=p=>[p.lat,p.lon];
  const distance=(a,b)=>Math.hypot((a[0]-b[0])*earth,(a[1]-b[1])*earth*Math.cos((a[0]+b[0])*Math.PI/360));
  const walkTime=m=>m<20?0:Math.ceil(m*1.22/75);
  const walkLabel=m=>m<1000?Math.round(m/10)*10+' m':(m/1000).toFixed(1).replace('.',',')+' km';
  const range=(m,extra=1)=>{if(m<0.8)return 'Ahora';const lo=Math.max(1,Math.floor(m*.75)),hi=Math.max(lo+1,Math.ceil(m*1.35+extra));return lo+'–'+hi+' min'};
  const clean=v=>norm(v).replace(/\b(?:tnal|tnal\.|term)\b/g,'terminal').replace(/\bag\b/g,'agencia').replace(/\bs\.\s*car(los)?\b/g,'san carlos').replace(/\bp del este\b/g,'punta del este').replace(/[^a-z0-9]+/g,' ').trim();
  const pathMeasure=path=>{const cum=[0];for(let i=1;i<path.length;i++)cum.push(cum[i-1]+distance(path[i-1],path[i]));return {path,cum,length:cum.at(-1)}};
  function project(p,m,heading=null){
    let best=null;const [lat,lon]=p,sx=earth*Math.cos(lat*Math.PI/180);
    for(let i=0;i<m.path.length-1;i++){
      const a=m.path[i],b=m.path[i+1],ax=(a[1]-lon)*sx,ay=(a[0]-lat)*earth,dx=(b[1]-a[1])*sx,dy=(b[0]-a[0])*earth;
      const len=dx*dx+dy*dy;if(len<.01)continue;
      const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/len)),dist=Math.hypot(ax+t*dx,ay+t*dy);
      const bearing=(Math.atan2(dx,dy)*180/Math.PI+360)%360;
      const diff=heading==null?0:Math.abs(((bearing-heading+540)%360)-180);
      // Direction only breaks ties between neighbouring road segments, never creates a position.
      const score=dist+(heading==null?0:Math.min(35,diff/180*35));
      if(!best||score<best.score)best={dist,score,i,t,along:m.cum[i]+t*(m.cum[i+1]-m.cum[i]),point:[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]};
    }
    return best;
  }
  function cut(m,a,b){return [a.point,...m.path.slice(a.i+1,b.i+1),b.point]}
  function matchStops(route,m){
    return (route.stops||[]).flatMap(s=>{if(!valid(s.lat,s.lon))return [];const p=project(loc(s),m);return p&&p.dist<=85?[{...s,p}]:[]}).sort((a,b)=>a.p.along-b.p.along);
  }
  function area(p){return p.lat>-34.83&&p.lon>-55.02&&p.lon<-54.86?'San Carlos / alrededores':p.lon<-55.11?'Zona oeste':p.lon>-54.88?'La Barra / zona este':p.lat<-34.94?'Punta del Este':'Maldonado / alrededores'}
  function stopName(s){return text(s.name,'Parada').replace(/^\d+\s+/,'')}
  function refreshPlaces(){
    const rows=[];
    const add=(la,lo,name)=>{if(!valid(la,lo))return;const raw=stopName({name});if(!raw||/^\d+$/.test(raw))return;rows.push({lat:+la,lon:+lo,label:raw,sub:'Parada · '+area({lat:+la,lon:+lo}),search:clean(raw+' '+area({lat:+la,lon:+lo})),kind:'stop'})};
    const catalog=state.catalog?.routes||{};for(const r of Object.values(catalog))for(const s of r.stops||[])add(...s);
    const tm=routeMemo.get('./turismo-paradas.json?v=6');for(const s of Object.values(tm?.stops||{}))add(...s);
    const mm=routeMemo.get('https://microltda.com/api/mapa/maldonado?v=2');for(const f of mm?.paradas?.features||[])if(f.geometry?.type==='Point')add(f.geometry.coordinates[1],f.geometry.coordinates[0],f.properties?.nombre);
    const seen=new Map();
    for(const p of rows){const key=clean(p.label);const prev=seen.get(key)||[];if(prev.some(x=>distance(loc(p),loc(x))<120))continue;prev.push(p);seen.set(key,prev)}
    state.places=[...seen.values()].flat();
    // Equivalent labels for official bus-stop names; never invent coordinates.
    for(const p of state.places){
      if(/\bshopping\b/.test(clean(p.label))&&p.lat<-34.925&&p.lat>-34.96&&p.lon>-54.95&&p.lon<-54.91){p.label='Punta Shopping · parada';p.search+=' punta shopping'}
      if(/\bterminal\b/.test(clean(p.label)))p.label=p.label.replace(/\b(?:TNAL\.?|TERM)\b/ig,'Terminal');
    }
  }
  async function catalog(){
    if(!state.catalogPromise)state.catalogPromise=Promise.allSettled([
      getPublicData('./codesa-viajes.json?v=8').then(d=>state.catalog=d),
      getPublicData('./turismo-paradas.json?v=6'),
      getPublicData('https://microltda.com/api/mapa/maldonado?v=2')
    ]).then(()=>refreshPlaces());
    return state.catalogPromise;
  }
  function localSearch(q){
    const needle=clean(q),words=needle.split(' ').filter(Boolean);if(needle.length<2)return [];
    return state.places.map(p=>{const direct=clean(p.label),all=p.search;const matched=words.every(w=>all.includes(w));return {p,score:direct===needle?100:direct.includes(needle)?80:matched?45+words.filter(w=>direct.includes(w)).length*8:0}}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.p.label.localeCompare(b.p.label)).slice(0,7).map(x=>x.p);
  }
  async function searchIDE(q){
    const key=clean(q);if(state.geocode.has(key))return state.geocode.get(key);
    const query=q.match(/maldonado/i)?q:q+' Maldonado';
    const allowedWords=key.split(' ').filter(w=>w.length>2&&!['maldonado','punta','del','este','calle','av','avenida'].includes(w));
    const items=await Promise.allSettled(['candidates','direcUnica'].map(ep=>fetch('https://direcciones.ide.uy/api/v1/geocode/'+ep+'?'+new URLSearchParams({q:query,limit:'15'}),{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error('Geocodificador no disponible');return r.json()})));
    const results=[];
    for(const res of items)if(res.status==='fulfilled'&&Array.isArray(res.value))for(const x of res.value){
      const la=Number(x.lat),lo=Number(x.lng),label=text(x.address);
      if(!label||clean(x.departamento)!=='maldonado'||!(la>-35.05&&la<-34.45&&lo>-55.55&&lo<-54.55))continue;
      if(allowedWords.length&&!allowedWords.every(w=>clean(label).includes(w)))continue;
      if(results.some(p=>distance(loc(p),[la,lo])<30))continue;
      results.push({lat:la,lon:lo,label,sub:x.type==='LOCALIDAD'?'Centro aproximado · IDE Uruguay':'Dirección · IDE Uruguay',search:clean(label),kind:'ide'});
    }
    state.geocode.set(key,results.slice(0,8));return state.geocode.get(key);
  }
  function emitSuggestions(field,items,loading=false,remote=false){
    const box=$('trip-suggestions');box.hidden=false;box.dataset.field=field;box.replaceChildren();
    const title=document.createElement('div');title.className='suggest-head';title.textContent=field==='origin'?'Elegí el punto de partida':'Elegí el destino';box.append(title);
    for(const p of items){const btn=document.createElement('button');btn.type='button';btn.className='place-choice';btn.innerHTML='<strong>'+escapeHtml(p.label)+'</strong><small>'+escapeHtml(p.sub)+'</small>';btn.onclick=()=>setPoint(field,p);box.append(btn)}
    if(!items.length&&!loading){const p=document.createElement('p');p.className='suggest-empty';p.textContent=remote?'No encontramos una dirección precisa. Probá otra búsqueda o marcá el punto en el mapa.':'Buscá por dirección o marcá el punto en el mapa.';box.append(p)}
    if(loading){const p=document.createElement('p');p.className='suggest-empty';p.textContent='Buscando direcciones…';box.append(p)}
    if(!remote&&!loading){const btn=document.createElement('button');btn.type='button';btn.className='suggest-action';btn.textContent='Buscar dirección en IDE Uruguay';btn.onclick=()=>suggest(field,true);box.append(btn)}
    const btn=document.createElement('button');btn.type='button';btn.className='suggest-action';btn.textContent='Marcar en el mapa';btn.onclick=()=>pick(field);box.append(btn);
    const close=document.createElement('button');close.type='button';close.className='suggest-close';close.textContent='Cerrar';close.onclick=()=>box.hidden=true;box.append(close);
  }
  async function suggest(field,remote=false){
    const q=$('trip-'+field).value.trim(),seq=++state.suggestSeq;state.field=field;
    if(q.length<2){$('trip-suggestions').hidden=true;return}
    emitSuggestions(field,localSearch(q),true,remote);
    await catalog();if(seq!==state.suggestSeq||state.field!==field)return;
    let items=localSearch(q);if(remote){emitSuggestions(field,items,true,true);try{items=[...items,...await searchIDE(q)]}catch{}}
    if(seq===state.suggestSeq&&state.field===field)emitSuggestions(field,items.slice(0,12),false,remote);
  }
  function resetPlan(){
    state.seq++;state.active=false;state.busy=false;state.results=[];state.selected='';$('trip-results').hidden=true;$('trip-form').hidden=false;$('trip-summary').hidden=true;$('trip-submit').disabled=false;updatePoints();renderMap();
  }
  function setPoint(field,p){
    if(state.active||state.busy)resetPlan();state.points[field]=p;state.suggestSeq++;state.field=null;state.picking=null;
    $('trip-'+field).value=p.label;$('trip-suggestions').hidden=true;
    document.querySelector('.layout').classList.remove('picking-point');
    $('map-pick-status').hidden=true;
    updatePoints();map.panTo(loc(p),{animate:false});
  }
  function pick(field){
    if(state.active||state.busy)resetPlan();$('trip-suggestions').hidden=true;state.picking=field;
    document.querySelector('.layout').classList.add('picking-point');$('map-pick-status').hidden=false;$('map-pick-text').textContent=field==='origin'?'Tocá el mapa para marcar desde dónde salís':'Tocá el mapa para marcar adónde vas';
    map.invalidateSize({pan:false});
  }
  function cancelPick(){state.picking=null;document.querySelector('.layout').classList.remove('picking-point');$('map-pick-status').hidden=true}
  function locate(){
    if(!navigator.geolocation){notify('Tu navegador no tiene ubicación. Elegí una dirección o un punto en el mapa.');return}
    const btn=$('trip-gps');btn.disabled=true;btn.textContent='Ubicando…';
    navigator.geolocation.getCurrentPosition(p=>{btn.disabled=false;btn.textContent='Mi ubicación';setPoint('origin',{lat:p.coords.latitude,lon:p.coords.longitude,label:'Mi ubicación',sub:'GPS del dispositivo',kind:'gps'});map.setView([p.coords.latitude,p.coords.longitude],15);if(p.coords.accuracy>200)notify('La ubicación es aproximada. Podés ajustarla en el mapa.')},()=>{btn.disabled=false;btn.textContent='Mi ubicación';notify('No pudimos obtener tu ubicación. Podés escribirla o marcarla en el mapa.')},{enableHighAccuracy:false,timeout:12000,maximumAge:30000});
  }
  function updateHistory(){
    const live=new Set(fleet.map(b=>b.key));
    for(const b of fleet){if(!b.updated||b.held)continue;const h=state.history.get(b.key);if(!h||h.current.routeId!==b.routeId)state.history.set(b.key,{current:{lat:b.lat,lon:b.lon,t:b.updated,routeId:b.routeId}});else if(b.updated>h.current.t)state.history.set(b.key,{previous:h.current,current:{lat:b.lat,lon:b.lon,t:b.updated,routeId:b.routeId}})}
    for(const k of state.history.keys())if(!live.has(k))state.history.delete(k);
  }
  async function routeForPlan(b){
    const key=b.company==='codesa'?routeKey(b):b.company==='turismo'?routeKey(b)+':'+b.dest:routeKey(b);
    if(state.cache.has(key))return state.cache.get(key);
    if((state.failures.get(key)||0)>Date.now())throw Error('Recorrido temporalmente no disponible');
    const promise=(async()=>{
      if(b.company==='codesa'){
        const r=state.catalog?.routes?.[b.routeId];if(r)return laBarraChange(b,{paths:r.paths,stops:r.stops.map(([lat,lon,name])=>({lat,lon,name})),status:'Recorrido publicado'});
      }
      return routeFor(b);
    })();
    state.cache.set(key,promise);try{return await promise}catch(e){state.cache.delete(key);state.failures.set(key,Date.now()+180000);throw e}
  }
  async function bounded(items,limit,fn){let i=0;const result=[];await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(i<items.length){const k=i++;try{result[k]=await fn(items[k])}catch{result[k]=null}}}));return result}
  function speedEstimate(b,m,p){
    const h=state.history.get(b.key);let observed=null;
    if(h?.previous&&h.current.t>h.previous.t){const prev=project([h.previous.lat,h.previous.lon],m);const dt=(h.current.t-h.previous.t)/1000;if(prev&&prev.dist<100&&dt>=8&&dt<180&&p.along>=prev.along){const v=(p.along-prev.along)/dt*3.6;if(v>=5&&v<=65)observed=v}}
    const gps=Number.isFinite(b.speed)&&b.speed>=8&&b.speed<=65?b.speed:null;
    // Use recent travel speed when available; otherwise a deliberately conservative urban reference.
    const speed=Math.max(9,Math.min(38,observed??(gps!=null?gps*.7+18*.3:18)));
    return {speed,estimated:observed===null&&gps===null};
  }
  function routeChoices(b,r,origin,destination){
    if(!r?.paths?.length||!r.stops?.length||b.company==='micro'&&!r.destination||b.held||!b.updated||Date.now()-b.updated>180000)return [];
    const out=[];
    for(const path of r.paths){
      if(path.length<2)continue;const m=pathMeasure(path);
      const head=Number.isFinite(b.heading)&&b.heading>=0&&b.heading<360&&(b.speed==null||b.speed>5)?b.heading:null;
      const p=project(loc(b),m,head);if(!p||p.dist>160)continue;
      const stops=matchStops(r,m);if(stops.length<2)continue;
      const {speed,estimated}=speedEstimate(b,m,p),future=stops.filter(s=>s.p.along>=p.along-35);
      const near=(pt,s)=>distance(loc(pt),loc(s));
      const board=future.map(s=>({...s,walk:near(origin,s)})).filter(s=>s.walk<=950).sort((a,b)=>a.walk-b.walk).slice(0,5);
      const alight=future.map(s=>({...s,walk:near(destination,s)})).filter(s=>s.walk<=950).sort((a,b)=>a.walk-b.walk).slice(0,5);
      const minutes=(a,z)=>Math.max(0,(z-a)/1000/speed*60)+.16*stops.filter(s=>s.p.along>a+25&&s.p.along<z-25).length;
      out.push({b,m,p,r,future,board,alight,minutes,estimated});
    }
    return out;
  }
  function getLeg(c,board,alight){
    if(alight.p.along-board.p.along<120||board.p.along<c.p.along-35)return null;
    const eta=c.minutes(c.p.along,board.p.along),ride=c.minutes(board.p.along,alight.p.along);
    return {b:c.b,board,alight,eta,ride,path:cut(c.m,board.p,alight.p),estimated:c.estimated,uncertain:c.r.status?.includes('no confirmada')||board.name.includes('(referencia)')||alight.name.includes('(referencia)')};
  }
  function resultFor(legs,walkIn,walkOut,transfer=0){
    const first=legs[0],last=legs.at(-1),wait=first.eta,catchable=wait*1.35+2>=walkIn;
    const total=Math.max(first.eta,walkIn)+first.ride+(legs.length===2?Math.max(transfer,last.eta-(Math.max(first.eta,walkIn)+first.ride))+last.ride:0)+walkOut;
    const tight=walkIn>Math.max(0,wait*.75);
    return {tight,id:legs.map(l=>l.b.key+'@'+l.board.name+'>'+l.alight.name).join('|'),legs,walkIn,walkOut,transfer,total,catchable,uncertain:legs.some(l=>l.uncertain),estimated:legs.some(l=>l.estimated)};
  }
  function buildResults(choices){
    const direct=[];
    for(const c of choices)for(const from of c.board)for(const to of c.alight){const leg=getLeg(c,from,to);if(leg)direct.push(resultFor([leg],walkTime(from.walk),walkTime(to.walk)))}
    const rank=(a,b)=>Number(b.catchable)-Number(a.catchable)||Number(a.tight)-Number(b.tight)||a.total-b.total;
    direct.sort(rank);
    const bestDirect=direct.find(x=>x.catchable);
    const transfers=[];
    // Only propose a single change when no practical direct service is detected.
    if(!bestDirect){
      const starts=choices.filter(c=>c.board.length),ends=choices.filter(c=>c.alight.length);
      for(const a of starts)for(const b of ends){
        if(a.b.key===b.b.key||a.b.company===b.b.company&&a.b.line===b.b.line)continue;
        let best=null;
        for(const from of a.board.slice(0,2))for(const to of b.alight.slice(0,2)){
          const firstEta=a.minutes(a.p.along,from.p.along),walkIn=walkTime(from.walk);
          if(firstEta*1.35+2<walkIn)continue;
          for(const x of a.future){if(x.p.along-from.p.along<200)continue;const l1=getLeg(a,from,x);if(!l1)continue;
            const arrival=Math.max(firstEta,walkIn)+l1.ride;
            for(const y of b.future){if(to.p.along-y.p.along<200)continue;const gap=distance(loc(x),loc(y));if(gap>180)continue;
              const l2=getLeg(b,y,to);if(!l2)continue;const transfer=walkTime(gap)+2;
              // Must plausibly catch the second live vehicle, with a transfer margin.
              if(l2.eta<arrival+transfer+2||l2.eta>arrival+transfer+30)continue;
              const r=resultFor([l1,l2],walkIn,walkTime(to.walk),transfer);if(!best||r.total<best.total)best=r;
            }
          }
        }
        if(best)transfers.push(best);
      }
    }
    const dedupe=new Set();return [...direct,...transfers].sort(rank).filter(x=>{const k=x.legs.map(l=>l.b.key).join('|');if(dedupe.has(k))return false;dedupe.add(k);return true}).slice(0,8);
  }
  async function calculate(initial=false){
    if(state.busy||!state.active||!state.points.origin||!state.points.destination)return;
    const seq=++state.seq;state.busy=true;
    if(initial){$('trip-result-list').innerHTML='<div class="empty"><div class="spinner"></div>Buscando recorridos y paradas…</div>';$('trip-results').hidden=false;}
    try{
      await catalog();if(seq!==state.seq)return;
      const O=state.points.origin,D=state.points.destination;
      const current=fleet.filter(b=>!b.held&&b.updated&&Date.now()-b.updated<180000);
      const routes=await bounded(current,4,async b=>routeChoices(b,await routeForPlan(b),O,D));
      if(seq!==state.seq)return;
      state.results=buildResults(routes.flatMap(r=>r||[]));
      if(!state.results.some(r=>r.id===state.selected))state.selected=state.results[0]?.id||'';
      showResults(routes.filter(x=>x===null).length);renderMap();if(initial&&state.results.length)displayResult(state.selected,true);else if(initial)updatePoints();if(!initial&&state.selected&&!selected)displayResult(state.selected,false);
    }catch{if(seq===state.seq){$('trip-result-list').innerHTML='<div class="empty"><strong>No pudimos calcular el viaje</strong>Revisá tu conexión e intentá otra vez.</div>'}}
    finally{if(seq===state.seq){state.busy=false;$('trip-submit').disabled=false}}
  }
  function showResults(failures){
    $('trip-count').textContent=state.results.length?String(state.results.length):'0';
    if(!state.results.length){$('trip-result-list').innerHTML='<div class="empty"><strong>No hay una combinación en vivo</strong>Puede que todavía no haya un coche cerca, que haya pasado tu parada o que falten datos del recorrido. Probá otros puntos o consultá las líneas.</div>';return}
    $('trip-result-list').replaceChildren(...state.results.map(r=>{
      const first=r.legs[0],last=r.legs.at(-1);const el=document.createElement('button');el.className='trip-row'+(state.selected===r.id?' selected':'');el.type='button';
      const badges=r.legs.map(l=>'<span class="line-badge" style="--company:'+companies[l.b.company].color+'">'+escapeHtml(l.b.line)+'</span>').join('<span class="trip-arrow">›</span>');
      const companiesText=r.legs.map(l=>companyShort[l.b.company]).join(' + ');
      el.innerHTML='<div class="trip-row-head"><div class="trip-line-badges">'+badges+'</div><div class="trip-row-main"><strong>'+escapeHtml(companiesText)+'</strong><small>'+escapeHtml(r.legs.length===1?first.b.dest:'Un cambio de ómnibus')+'</small></div><div class="trip-time"><strong>'+escapeHtml(range(first.eta))+'</strong><small>a tu parada</small></div></div><div class="trip-stops"><span>Subí: <strong>'+escapeHtml(stopName(first.board))+'</strong> · '+escapeHtml(walkLabel(first.board.walk)+' · '+r.walkIn+' min a pie')+'</span><span>Bajá: <strong>'+escapeHtml(stopName(last.alight))+'</strong> · '+escapeHtml(walkLabel(last.alight.walk)+' · '+r.walkOut+' min a pie')+'</span></div><div class="trip-row-foot"><span>Viaje total <strong>'+escapeHtml(range(r.total,3))+'</strong></span><span>'+(r.catchable?(r.tight?'Tiempo ajustado para llegar':r.uncertain?'Trayecto de referencia':r.legs.length===2?'1 trasbordo':'Directo'):'Podrías no llegar a la parada')+'</span></div>';
      el.onclick=()=>displayResult(r.id,true);return el;
    }));
    $('trip-result-note').textContent='Estimaciones con GPS y velocidad de referencia si falta. Caminata aproximada en línea recta.'+(failures?' Algunas fuentes no tenían recorrido disponible.':'');
  }
  function clearLayer(){if(state.layer){state.layer.remove();state.layer=null}}
  function pointsLayer(){clearLayer();state.layer=L.layerGroup().addTo(map);for(const [field,p] of Object.entries(state.points))if(p){const marker=L.circleMarker(loc(p),{radius:8,color:'#fff',weight:3,fillColor:field==='origin'?'#2876b3':'#800e13',fillOpacity:1}).addTo(state.layer);marker.bindTooltip(field==='origin'?'Origen':'Destino')}}
  function updatePoints(){if(state.mode!=='trip'){clearLayer();return}pointsLayer()}
  function displayResult(id,zoom){
    const r=state.results.find(x=>x.id===id);if(!r)return;state.selected=id;
    for(const el of $('trip-result-list').children)el.classList.toggle('selected',el===Array.from($('trip-result-list').children)[state.results.indexOf(r)]);
    if(selected||state.mode!=='trip')return;pointsLayer();
    const all=[loc(state.points.origin),loc(state.points.destination)];
    let previous=loc(state.points.origin);
    for(const [i,leg] of r.legs.entries()){
      const brd=loc(leg.board),al=loc(leg.alight),color=companies[leg.b.company].color;
      L.polyline([previous,brd],{color:'#63636b',weight:3,dashArray:'5 6',opacity:.8,interactive:false}).addTo(state.layer);
      L.polyline(leg.path,{color:'white',weight:9,opacity:.9,interactive:false}).addTo(state.layer);
      L.polyline(leg.path,{color,weight:5,opacity:.95,interactive:false}).addTo(state.layer);
      for(const [label,stop] of [[i?'Trasbordo: subí':'Subí',leg.board],[i<r.legs.length-1?'Trasbordo: bajá':'Bajá',leg.alight]]){
        const mark=L.circleMarker(loc(stop),{radius:7,color,weight:3,fillColor:'white',fillOpacity:1}).addTo(state.layer);const e=document.createElement('div');e.textContent=label+' · '+stopName(stop);mark.bindPopup(e);
      }
      previous=al;all.push(...leg.path,loc(leg.b));
    }
    L.polyline([previous,loc(state.points.destination)],{color:'#63636b',weight:3,dashArray:'5 6',opacity:.8,interactive:false}).addTo(state.layer);
    if(zoom){map.invalidateSize({pan:false});map.fitBounds(L.latLngBounds(all),{padding:[35,45],maxZoom:15})}
  }
  function submit(){
    if(!state.points.origin||!state.points.destination){notify('Elegí el origen y el destino de las sugerencias, o marcá ambos en el mapa.');return}
    if(distance(loc(state.points.origin),loc(state.points.destination))<100){notify('Los puntos están muy cerca. Podés ir a pie.');return}
    $('trip-suggestions').hidden=true;cancelPick();state.active=true;state.results=[];state.selected='';$('trip-submit').disabled=true;$('trip-form').hidden=true;$('trip-summary').hidden=false;$('trip-summary-label').textContent=state.points.origin.label+' → '+state.points.destination.label;$('trip-results').hidden=false;$('trip-result-note').textContent='Calculando con GPS en vivo…';calculate(true);
  }
  function mode(which){
    if(selected)closeDetail();state.mode=which;document.querySelector('.layout').dataset.mode=which;
    for(const b of document.querySelectorAll('[data-mode]')){if(b.tagName!=='BUTTON')continue;const yes=b.dataset.mode===which;b.classList.toggle('active',yes);b.setAttribute('aria-pressed',String(yes))}
    $('line-view').hidden=which!=='lines';$('trip-view').hidden=which!=='trip';cancelPick();
    if(which==='trip'){if(state.active&&state.selected)displayResult(state.selected,false);else updatePoints()}else clearLayer();
    render();map.invalidateSize({pan:false});
  }
  function visibleUnits(rows){
    if(state.mode!=='trip')return rows;
    if(selected)return fleet.filter(b=>b.key===selected);
    if(!state.active)return fleet;
    const keys=new Set(state.results.flatMap(r=>r.legs.map(l=>l.b.key)));return fleet.filter(b=>keys.has(b.key));
  }
  function onGPS(){
    updateHistory();if(state.mode==='trip'&&state.active&&!state.busy)calculate(false);
  }
  function beforeDetail(){if(state.mode==='trip')clearLayer()}
  function afterDetail(){if(state.mode==='trip'){if(state.active&&state.selected)displayResult(state.selected,false);else updatePoints()}}
  function fitTrip(){const r=state.results.find(x=>x.id===state.selected);if(state.mode==='trip'&&state.active&&r){displayResult(r.id,true);return true}return false}
  function init(){
    if(!map)return;
    for(const btn of document.querySelectorAll('button[data-mode]'))btn.onclick=()=>mode(btn.dataset.mode);
    for(const field of ['origin','destination']){
      const input=$('trip-'+field);let timer;
      input.oninput=()=>{state.points[field]=null;if(state.active||state.busy)resetPlan();state.suggestSeq++;clearTimeout(timer);timer=setTimeout(()=>suggest(field),250)};
      input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(timer);suggest(field,true)}});
      $('trip-find-'+field).onclick=()=>suggest(field,true);$('trip-map-'+field).onclick=()=>pick(field);
    }
    $('trip-submit').onclick=submit;$('trip-gps').onclick=locate;$('trip-edit').onclick=resetPlan;$('cancel-map-pick').onclick=cancelPick;
    map.on('click',e=>{if(!state.picking)return;setPoint(state.picking,{lat:e.latlng.lat,lon:e.latlng.lng,label:'Punto en el mapa',sub:'Ubicación seleccionada',kind:'map'})});
    mode('trip');updateHistory();
  }
  return {init,mode:()=>state.mode,visibleUnits,onGPS,beforeDetail,afterDetail,fitTrip,locate,isPicking:()=>!!state.picking,buildResults,routeChoices,pathMeasure,project,distance,walkTime,localSearch};
})();
document.addEventListener('DOMContentLoaded',Trip.init);
