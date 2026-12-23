'use strict';
const API = 'https://maldobus-api.jonathancorbo8.workers.dev';
const companies = {
  codesa:{name:'CODESA',color:'#800e13',link:'https://ip.codesa.com.uy/pub/seguimiento.htm'},
  turismo:{name:'Maldonado Turismo',color:'#38040e',link:'https://gps.maldonadoturismo.com/gps/seguimiento.html'},
  micro:{name:'Micro Ltda.',color:'#aa2632',link:'https://microltda.com/en-vivo'}
};
const companyShort={codesa:'CODESA',turismo:'Mldo. Turismo',micro:'Micro Ltda.'};
const lineCatalog={codesa:['1','3','5','6','7','7/24','8','9','9/12','11','12','13','14','15','24','25','26','35','45','48','49','50','55','61','D'],turismo:['16','17','19','51','52','179'],micro:['18','20','22','42','62','100']};
const $=id=>document.getElementById(id);
const text=(v,f='')=>v===null||v===undefined||typeof v==='object'?f:String(v).trim()||f;
const escapeHtml=v=>text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=v=>text(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const valid=(la,lo)=>Number.isFinite(Number(la))&&Number.isFinite(Number(lo))&&la!==''&&lo!==''&&la!=null&&lo!=null&&Math.abs(Number(la))<=90&&Math.abs(Number(lo))<=180;
const dateUY=(d,t)=>{
  if(!d||!t)return null;
  const m=text(d).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(!m||!/^\d{2}:\d{2}(:\d{2})?$/.test(t))return null;
  const n=Date.parse(m[3]+'-'+m[2]+'-'+m[1]+'T'+t+(t.length===5?':00':'')+'-03:00');
  return Number.isFinite(n)?n:null;
};
const timestamp=v=>{if(!v)return null;const n=typeof v==='number'?(v<1e12?v*1000:v):Date.parse(v);return Number.isFinite(n)?n:null};
const toNumber=v=>{if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(String(v).trim().replace(',','.'));return Number.isFinite(n)?n:null};
const alias=(line,trip)=>{
  const t=Number(trip),l=String(line);
  if(l==='7'&&[3,4].includes(t))return '7/24';
  if(l==='9'&&[3,4].includes(t))return '9/12';
  if(l==='12'&&[3,4].includes(t))return '13';
  if(l==='241')return '25';
  if(l==='24'&&t>=7&&t<=12)return '26';
  return l;
};
function parseCodesa(xml){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.querySelector('parsererror')||!doc.querySelector('list'))throw Error('XML no válido');
  return Array.from(doc.querySelectorAll('marker')).flatMap(m=>{
    const g=k=>m.querySelector(k)?.textContent?.trim()||'';
    const la=g('lat'),lo=g('lon'),line=g('lin'),trip=g('tra');
    if(!valid(la,lo)||Number(line)<=0||['300','500'].includes(line)||!g('bus'))return [];
    return [{company:'codesa',key:'codesa:'+g('bus'),number:g('bus'),line:alias(line,trip),rawLine:line,trip,dest:g('lnm')||'Destino no informado',lat:+la,lon:+lo,updated:dateUY(g('fec'),g('hor')),speed:toNumber(g('vel')),occupancy:toNumber(g('poc')),delay:toNumber(g('reg')),heading:Number(g('rum')),routeId:line+'_'+trip,stop:g('p2n')}];
  });
}
const turismoNumbers=new Map();
function assignTurismoNumbers(buses){
  const groups=new Map();
  for(const b of buses){if(!groups.has(b.line))groups.set(b.line,[]);groups.get(b.line).push(b)}
  for(const [line,units] of groups){
    const prev=turismoNumbers.get(line)||new Map(),next=new Map(),used=new Set();
    for(const b of units){const n=prev.get(b.key);if(n&&!used.has(n)){next.set(b.key,n);used.add(n)}}
    for(const b of [...units].sort((a,b)=>a.key.localeCompare(b.key))){if(!next.has(b.key)){let n=1;while(used.has(n))n++;next.set(b.key,n);used.add(n)}}
    for(const b of units)b.number=String(next.get(b.key));
    turismoNumbers.set(line,next);
  }
  for(const k of turismoNumbers.keys())if(!groups.has(k))turismoNumbers.delete(k);
  return buses;
}
function turismoRouteId(b){
  const id=text(b.routeId);if(String(b.line)!=='19')return id;
  const {origin,destination}=journeyEnds(b.viaje);
  const from=normalizePlace(origin),to=normalizePlace(destination);
  if(from.includes('urb norte')&&to.includes('punta del este'))return '19-urb-out';
  if(to.includes('urb norte')&&from.includes('punta del este'))return '19-urb-in';
  return id;
}
function parseTurismo(d){
  if(!d?.ok||!Array.isArray(d.buses))throw Error('Respuesta no válida');
  return assignTurismoNumbers(d.buses.flatMap(b=>{
    if(!valid(b.lat,b.lon)||!b.line||!(b.vehicleRef||b.busNumber))return [];
    return [{company:'turismo',key:'turismo:'+text(b.vehicleRef||b.busNumber),number:'',line:text(b.line),dest:text(b.viaje,'Destino no informado'),lat:+b.lat,lon:+b.lon,routeId:turismoRouteId(b),updated:dateUY(b.fecha,b.horaAct)||timestamp(b.timestamp),departure:text(b.hora),stop:text(b.currentStop)}];
  }));
}
function parseMicro(d){
  if(!Array.isArray(d?.coches))throw Error('Respuesta no válida');
  return d.coches.flatMap(b=>{
    if(!valid(b.lat,b.lon)||!b.linea||!b.clave)return [];
    return [{company:'micro',key:'micro:'+text(b.clave),number:text(b.coche||b.interno),line:text(b.linea),dest:text(b.viaje||b.destino,'Destino no informado'),lat:+b.lat,lon:+b.lon,routeId:text(b.clave),sense:b.sentido,updated:timestamp(b.reporte||b.actualizado||b.fechaGPS||b.timestamp),departure:text(b.salida),via:text(b.por),nextStop:text(b.proxima),heading:toNumber(b.rumbo)}];
  });
}
const parsers={codesa:parseCodesa,turismo:parseTurismo,micro:parseMicro};
let previousView=null;const isMobile=()=>window.matchMedia('(max-width:720px)').matches;
let fleet=[],sources={},filter='all',lineFilter='',selected=null,query='',routeInfo=null,quickSignature='',loading=false,lastUpdate=null,error=false,routeSeq=0,routeLayer=null,routeHalo=null,stopLayer=null,loadedRouteKey='',map,userMarker,first=true,routeMemo=new Map(),pins=new Map(),lastManual=0;
const clock=new Intl.DateTimeFormat('es-UY',{timeZone:'America/Montevideo',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function age(t){if(!t)return 'No informado';const s=Math.max(0,Math.floor((Date.now()-t)/1000));if(s<60)return 'Hace '+s+' s';if(s<3600)return 'Hace '+Math.floor(s/60)+' min';return 'Hace '+Math.floor(s/3600)+' h';}
function updateGps(b){
  $('detail-gps').textContent=age(b.updated);
  $('detail-gps-clock').textContent=b.updated?(b.held?'Dato anterior · ':'')+clock.format(b.updated):'Sin hora GPS publicada';
}
function stale(b){return b.updated&&Date.now()-b.updated>180000}
function visible(){const q=norm(query).trim();return fleet.filter(b=>(filter==='all'||b.company===filter)&&(!lineFilter||b.line===lineFilter)&&(!q||norm([b.line,b.rawLine,b.dest,b.number,companies[b.company].name].join(' ')).includes(q))).sort((a,b)=>a.line.localeCompare(b.line,undefined,{numeric:true})||a.company.localeCompare(b.company))}
function notify(message){$('notice').textContent=message;$('notice').hidden=!message;if(message)setTimeout(()=>{if($('notice').textContent===message)$('notice').hidden=true},5000)}
function updateStatus(){
  const all=Object.keys(companies),n=all.filter(c=>sources[c]===true).length;
  $('global-dot').className='status-dot '+((!error&&n===3)?'live':(error||n===0)?'error':'');
  $('global-status').textContent=loading&&!lastUpdate?'Conectando':error?'Sin actualizar':n===3?'En vivo':n?'Conexión parcial':'Sin datos';
  $('update-time').textContent=lastUpdate?'Consulta: '+clock.format(lastUpdate):'Esperando datos GPS';
  $('source-status').replaceChildren(...all.map(c=>{const el=document.createElement('span');el.className='source-label';el.innerHTML='<i class="source-light '+(sources[c]===true?'ok':sources[c]===false?'fail':'')+'"></i>'+escapeHtml(companyShort[c]);el.title=sources[c]===true?'Fuente conectada':sources[c]===false?'No se pudo consultar':'Esperando datos';return el}));
}
function renderQuickLines(){
  const el=$('quick-lines');el.hidden=filter==='all';
  if(el.hidden){quickSignature='';return}
  const lines=[...new Set([...(lineCatalog[filter]||[]),...fleet.filter(b=>b.company===filter).map(b=>b.line)])].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const sig=filter+':'+lines.join('|');
  if(sig!==quickSignature){const companyChanged=quickSignature.split(':')[0]!==filter;quickSignature=sig;el.replaceChildren(...['',...lines].map(line=>{
    const btn=document.createElement('button');btn.type='button';btn.className='line-chip';btn.dataset.line=line;btn.textContent=line||'Todas';btn.setAttribute('aria-label',line?'Línea '+line:'Todas las líneas');return btn;
  }));if(companyChanged)el.scrollLeft=0}
  for(const btn of el.children){const yes=btn.dataset.line===lineFilter;btn.classList.toggle('active',yes);btn.setAttribute('aria-pressed',String(yes))}
}
function renderList(){
  renderQuickLines();
  const list=$('fleet-list'),scrollTop=list.scrollTop;
  const rows=visible();$('visible-count').textContent=String(rows.length);
  if(!rows.length){$('fleet-list').innerHTML='<div class="empty"><strong>'+ (error?'No pudimos actualizar':(query||lineFilter)?'No hay coches de esa línea':loading&&!lastUpdate?'Cargando…':'Sin coches detectados')+'</strong>'+(error?'Revisá tu conexión o volvé a intentar.':(query||lineFilter)?'Probá otra línea o volvé a consultar cuando esté en circulación.':'Los servicios aparecerán cuando estén disponibles.')+'</div>';return}
  $('fleet-list').replaceChildren(...rows.map(b=>{
    const el=document.createElement('button');el.className='bus-row'+(b.key===selected?' selected':'');el.style.setProperty('--company',companies[b.company].color);
    el.innerHTML='<span class="line-badge">'+escapeHtml(b.line)+'</span><span class="bus-copy"><strong>'+escapeHtml(b.dest)+'</strong><small>'+escapeHtml(companyShort[b.company])+(b.number?' · Coche '+escapeHtml(b.number):'')+(stale(b)||b.held?' · Datos antiguos':'')+'</small></span><span class="chev">›</span>';
    el.addEventListener('click',()=>selectBus(b.key));return el;
  }));
  // Live refreshes must not return the user to the top of the lines list.
  if(list.scrollTop!==scrollTop)list.scrollTop=scrollTop;
}
function iconFor(b){
  const classes='bus-pin '+(selected===b.key?'selected ':'')+(stale(b)||b.held?'stale':'');
  const number=escapeHtml(b.line);
  const html='<div class="'+classes+'" style="--company:'+companies[b.company].color+'"><span class="bus-wheel left"></span><span class="bus-wheel right"></span><div class="bus-shell"><span class="bus-windscreen '+(b.line.length>3?'compact':'')+'">'+number+'</span><span class="bus-face"><i></i><b></b><i></i></span></div></div>';
  return L.divIcon({className:'bus-marker',html,iconSize:[54,50],iconAnchor:[27,24]});
}
function renderMap(){
  const rows=typeof Trip!=='undefined'?Trip.visibleUnits(visible()):visible(),show=selected?rows.filter(b=>b.key===selected):rows,keep=new Set(show.map(b=>b.key));
  for(const [key,p] of pins)if(!keep.has(key)){p.remove();pins.delete(key)}
  for(const b of show){
    let p=pins.get(b.key);if(!p){p=L.marker([b.lat,b.lon],{icon:iconFor(b),title:'Línea '+b.line+' · '+b.dest,keyboard:true}).addTo(map);p.on('click',()=>selectBus(b.key));pins.set(b.key,p)}
    else{p.setLatLng([b.lat,b.lon]);p.setIcon(iconFor(b))}
  }
  $('map-label').textContent=selected?'Recorrido seleccionado':rows.length?rows.length+' ómnibus visibles':'Maldonado y alrededores';
}
function render(){renderList();renderMap();updateStatus();if(selected){const b=fleet.find(x=>x.key===selected);if(b)renderDetail(b);else closeDetail()}}
function updateDetailSize(){
  const layout=document.querySelector('.layout');
  layout.style.setProperty('--detail-height',($('detail').hidden?0:$('detail').offsetHeight)+'px');
}
function fit(){
  const unit=fleet.find(b=>b.key===selected);
  updateDetailSize();
  if(routeLayer||unit){
    const bounds=routeLayer?routeLayer.getBounds():L.latLngBounds([unit.lat,unit.lon],[unit.lat,unit.lon]);
    if(unit)bounds.extend([unit.lat,unit.lon]);
    const mobile=isMobile();
    const panel=$('detail').hidden?0:$('detail').offsetHeight;
    const bottom=mobile?Math.min(Math.max(55,panel+42),Math.max(55,map.getSize().y-135)):85;
    map.fitBounds(bounds,{paddingTopLeft:mobile?[28,60]:[55,70],paddingBottomRight:mobile?[28,bottom]:[55,85],maxZoom:15});
    return;
  }
  if(typeof Trip!=='undefined'&&Trip.fitTrip())return;
  const list=typeof Trip!=='undefined'?Trip.visibleUnits(visible()):visible();
  if(list.length)map.fitBounds(L.latLngBounds(list.map(b=>[b.lat,b.lon])),{padding:[55,55],maxZoom:14});
  else map.setView([-34.912,-54.947],12);
}
async function refresh(){
  if(loading)return;
  loading=true;$('refresh').disabled=true;
  try{
    const res=await fetch(API+'/',{signal:AbortSignal.timeout(14000)});if(!res.ok)throw Error('HTTP '+res.status);const data=await res.json();
    if(!data.empresas||typeof data.empresas!=='object')throw Error('Datos no válidos');
    const next=[];
    for(const c of Object.keys(companies)){
      try{const source=data.empresas[c];if(!source?.disponible)throw Error('Fuente no disponible');next.push(...parsers[c](source.datos));sources[c]=true}
      catch{sources[c]=false;next.push(...fleet.filter(x=>x.company===c).map(x=>({...x,held:true})))}
    }
    fleet=next;lastUpdate=timestamp(data.actualizado)||Date.now();error=false;if(typeof Trip!=='undefined')Trip.onGPS();
    render();if(first&&fleet.length){first=false;fit()}
    const b=fleet.find(x=>x.key===selected);
    if(b&&b.routeId&&loadedRouteKey!==routeKey(b))loadRoute(b,false);
  }catch{error=true;for(const b of fleet)b.held=true;Object.keys(companies).forEach(c=>sources[c]=false);render()}
  finally{loading=false;$('refresh').disabled=false;updateStatus();if(error&&typeof Trip!=='undefined')Trip.onGPS()}
}
function routeKey(b){return [b.company,b.routeId,b.company==='micro'?b.dest+' '+b.via:'',summerLaBarra()?'verano':'normal'].join(':')}
function journeyEnds(v){const p=text(v).split(/\s+[-–—→]\s+/);return p.length===2?{origin:p[0],destination:p[1]}:{}}
function renderDetail(b){
  $('detail').hidden=false;$('detail-line').textContent=b.line;$('detail-line').style.setProperty('--company',companies[b.company].color);
  $('detail-company').textContent=companies[b.company].name;$('detail-destination').textContent=b.dest;
  $('metric-number').hidden=!b.number;$('detail-number').textContent=b.number||'';
  $('number-note').hidden=b.company!=='turismo';$('metric-gps').hidden=b.company!=='codesa'&&!b.updated;updateGps(b);
  $('metric-speed').hidden=b.company!=='codesa';$('detail-speed').textContent=b.speed!=null&&Number.isFinite(b.speed)?b.speed+' km/h':'—';
  $('detail-metrics').hidden=['metric-number','metric-gps','metric-speed'].every(id=>$(id).hidden);
  $('transit-metrics').hidden=b.company!=='codesa';
  const info=routeInfo?.key===b.key?routeInfo:{};
  const ends=b.company==='turismo'?journeyEnds(b.dest):b.company==='micro'?{origin:info.origin,destination:info.destination||(b.dest!=='Destino no informado'?b.dest:'')}:{}; 
  const values={origin:ends.origin,destination:ends.destination,departure:b.company==='codesa'?'':b.departure};
  for(const [id,value] of Object.entries(values)){$('journey-'+id).hidden=!value;$(id==='destination'?'detail-journey-destination':'detail-'+id).textContent=value||''}
  $('journey-metrics').hidden=!Object.values(values).some(Boolean);
  $('schedule-link').hidden=b.company!=='micro';if(b.company==='micro')$('schedule-link').href='https://microltda.com/maldonado/lineas/'+encodeURIComponent(b.line);
  const occ=Number.isFinite(b.occupancy)&&b.occupancy>=0?b.occupancy:null;
  $('detail-occupancy').textContent=occ===null?'No informado':occ+'%';
  const level=occ===null?'':occ<35?'Baja':occ<70?'Media':'Alta';
  $('detail-occupancy-level').textContent=level;
  $('detail-occupancy-level').title=occ===null?'':'Clasificación orientativa: baja < 35%; media 35–69%; alta ≥ 70%.';
  $('occupancy-meter').hidden=occ===null;
  if(occ!==null){$('occupancy-fill').style.width=Math.min(100,occ)+'%';$('occupancy-fill').dataset.level=occ<35?'low':occ<70?'medium':'high';$('occupancy-meter').setAttribute('aria-valuenow',String(Math.min(100,occ)));$('occupancy-meter').setAttribute('aria-valuetext',occ+'% · '+level)}
  const delay=Number.isFinite(b.delay)?b.delay:null;
  $('detail-delay').dataset.state=delay===null?'unknown':delay>0?'late':delay<0?'early':'ontime';
  $('detail-delay').textContent=delay===null?'No informado':delay>0?'+'+delay+' min':delay<0?Math.abs(delay)+' min':'En hora';
  $('detail-delay-note').textContent=delay===null?'No publicado por la fuente':delay>0?'Atrasado':delay<0?'Adelantado':'Respecto al horario';
  $('official-link').href=companies[b.company].link;updateDetailSize();
}
function clearRoute(){routeInfo=null;routeSeq++;loadedRouteKey='';if(routeLayer)routeLayer.remove();if(routeHalo)routeHalo.remove();if(stopLayer)stopLayer.remove();routeLayer=routeHalo=stopLayer=null;$('show-route').disabled=true}
function closeDetail(){
  selected=null;clearRoute();$('detail').hidden=true;document.querySelector('.layout').classList.remove('viewing-bus');updateDetailSize();
  map.invalidateSize({pan:false});renderMap();renderList();
  if(previousView&&isMobile())map.setView(previousView.center,previousView.zoom,{animate:false});
  previousView=null;if(typeof Trip!=='undefined')Trip.afterDetail();
}
function selectBus(key){
  if(typeof Trip!=='undefined'&&Trip.isPicking())return;
  const b=fleet.find(x=>x.key===key);if(!b)return;
  if(!selected&&isMobile())previousView={center:map.getCenter(),zoom:map.getZoom()};
  selected=key;if(typeof Trip!=='undefined')Trip.beforeDetail();clearRoute();document.querySelector('.layout').classList.add('viewing-bus');render();
  map.invalidateSize({pan:false});if(isMobile())fit();else map.panTo([b.lat,b.lon]);
  loadRoute(b,true);
}
async function getRoute(path,as='json',memo=true){
  if(memo&&routeMemo.has(path))return routeMemo.get(path);
  const r=await fetch(API+path,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('HTTP '+r.status);
  const v=as==='buffer'?await r.arrayBuffer():await r.json();if(memo)routeMemo.set(path,v);return v
}
async function readKml(buffer){
  const bytes=new Uint8Array(buffer);let xml;
  if(bytes[0]===80&&bytes[1]===75){if(!window.JSZip)throw Error('No se pudo cargar lector KMZ');const zip=await JSZip.loadAsync(buffer);const name=Object.keys(zip.files).find(k=>k.toLowerCase().endsWith('.kml'));if(!name)throw Error('KMZ sin KML');xml=await zip.file(name).async('string')}
  else xml=new TextDecoder().decode(buffer);
  const doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))throw Error('KML inválido');return doc
}
function coordList(txt){return text(txt).split(/\s+/).flatMap(p=>{const a=p.split(',');return valid(a[1],a[0])?[[+a[1],+a[0]]]:[]})}
function linesFrom(doc){return Array.from(doc.querySelectorAll('LineString coordinates')).map(el=>coordList(el.textContent)).filter(a=>a.length>1)}
function stopsFrom(doc){return Array.from(doc.querySelectorAll('Placemark')).flatMap(el=>{const c=el.querySelector('Point coordinates');if(!c)return [];const p=coordList(c.textContent)[0];return p?[{lat:p[0],lon:p[1],name:el.querySelector('name')?.textContent||'Parada'}]:[]})}
function geoPaths(g){if(!g)return [];if(g.type==='Feature')return geoPaths(g.geometry);if(g.type==='FeatureCollection')return g.features.flatMap(geoPaths);if(g.type==='LineString')return [g.coordinates.map(c=>[c[1],c[0]])];if(g.type==='MultiLineString')return g.coordinates.map(a=>a.map(c=>[c[1],c[0]]));return []}
async function getPublicData(url){
  if(routeMemo.has(url))return routeMemo.get(url);
  const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('HTTP '+r.status);
  const data=await r.json();routeMemo.set(url,data);return data;
}
function normalizePlace(v){return norm(v).replace(/\bp\s+del\s+este\b/g,'punta del este').replace(/\bc\s+pelado\b/g,'cerro pelado').replace(/\bmldo\b/g,'maldonado').replace(/[^a-z0-9]+/g,' ').replace(/\bmaldonado urb n(?:orte)?\b/g,'urb norte').replace(/\burb n\b/g,'urb norte').trim()}
function microEnds(f){const [origin='',dest='']=text(f.properties?.nombre).split('→');return {origin:origin.trim(),destination:dest.split(',')[0].trim()}}
function distanceToPaths(point,paths){
  const [lat,lon]=point,sy=111320,sx=sy*Math.cos(lat*Math.PI/180);
  let best=Infinity;
  for(const path of paths)for(let i=1;i<path.length;i++){
    const ax=(path[i-1][1]-lon)*sx,ay=(path[i-1][0]-lat)*sy,bx=(path[i][1]-lon)*sx,by=(path[i][0]-lat)*sy;
    const dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/den)):0;
    best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy));
  }
  return best;
}

// Trazado de verano 2026/27: Resolución IDM 12187/2026 (15/12/2026 05:00–28/02/2027).
// Geometría vial derivada de OpenStreetMap contributors, ODbL 1.0:
// https://www.openstreetmap.org/copyright . Retorno por Jaureguiberry según disposición estival
// y aviso oficial de Micro; línea 5 de CODESA por San Salvador, según su recorrido publicado.
const BARRA_S2={"source":"OpenStreetMap contributors, ODbL 1.0 (consulta 2026-12-23); calles según resolución IDM 12187/2026 y avisos CODESA/Micro","east":[[-34.9092243,-54.8664426],[-34.9092814,-54.8663273],[-34.9094131,-54.8661631],[-34.9100787,-54.8658492],[-34.9105834,-54.8656396],[-34.9107478,-54.8655713],[-34.9110621,-54.8654069],[-34.9110818,-54.8653411],[-34.9110819,-54.8652875],[-34.9110766,-54.8652496],[-34.9110705,-54.8652267],[-34.911042,-54.864315],[-34.9112213,-54.8643003],[-34.9112915,-54.8642509],[-34.9113227,-54.8641685],[-34.91132,-54.8640964],[-34.9113062,-54.8627003],[-34.9113052,-54.8626561],[-34.9112888,-54.8619046],[-34.9112896,-54.8617776],[-34.9123161,-54.8617107],[-34.9124426,-54.8617067],[-34.9124979,-54.861705],[-34.9127223,-54.8616981],[-34.9127854,-54.8616962],[-34.9131733,-54.8616845],[-34.9135466,-54.8616732],[-34.9135871,-54.8614821],[-34.9135965,-54.8613346],[-34.9135861,-54.8611818],[-34.9135678,-54.8607675],[-34.9135548,-54.8601014],[-34.9135706,-54.8600129],[-34.9136134,-54.8599345],[-34.9136579,-54.8598607],[-34.9136894,-54.8597822],[-34.9137071,-54.8596832],[-34.9137931,-54.8588169],[-34.9138648,-54.8577001],[-34.9139605,-54.8563766],[-34.9140665,-54.85509],[-34.914154,-54.853939],[-34.9141524,-54.8538552],[-34.9141435,-54.8537714],[-34.9141227,-54.8536963],[-34.9140991,-54.8536373],[-34.913558,-54.8528406],[-34.9128878,-54.8519039],[-34.9124665,-54.8513339],[-34.9123105,-54.8512303],[-34.9123367,-54.8511214],[-34.9123494,-54.8510423],[-34.9123517,-54.8509606],[-34.9123266,-54.8507511],[-34.912135,-54.8497836],[-34.9130448,-54.8491155],[-34.9140108,-54.848427],[-34.9140674,-54.8483866],[-34.9142513,-54.8482948],[-34.9143482,-54.8482502],[-34.9142007,-54.8479638],[-34.9138107,-54.8471382],[-34.9137836,-54.8470857],[-34.9134573,-54.8464269],[-34.9131868,-54.8459361],[-34.9131168,-54.845817],[-34.9130829,-54.8457623],[-34.9128788,-54.8454211],[-34.9124895,-54.8448712]],"west":[[-34.9122726,-54.8447495],[-34.9127997,-54.8454828],[-34.9129796,-54.845782],[-34.9116372,-54.8465322],[-34.9110141,-54.8468907],[-34.9101087,-54.8473822],[-34.9099831,-54.8474501],[-34.9090327,-54.8479682],[-34.908047,-54.8485097],[-34.9080963,-54.8486317],[-34.9082859,-54.84914],[-34.9086155,-54.8499934],[-34.9086506,-54.8499748],[-34.9095909,-54.8494749],[-34.9090783,-54.848089],[-34.9098896,-54.8476409],[-34.910031,-54.8475628],[-34.9110549,-54.8469972],[-34.9116015,-54.8483736],[-34.912135,-54.8497836],[-34.9123266,-54.8507511],[-34.9123517,-54.8509606],[-34.9123494,-54.8510423],[-34.9123367,-54.8511214],[-34.9123105,-54.8512303],[-34.9124665,-54.8513339],[-34.9128878,-54.8519039],[-34.913558,-54.8528406],[-34.9140991,-54.8536373],[-34.9141227,-54.8536963],[-34.9141435,-54.8537714],[-34.9141524,-54.8538552],[-34.914154,-54.853939],[-34.9140665,-54.85509],[-34.9139605,-54.8563766],[-34.9138648,-54.8577001],[-34.9137931,-54.8588169],[-34.9137071,-54.8596832],[-34.9136894,-54.8597822],[-34.9136579,-54.8598607],[-34.9136134,-54.8599345],[-34.9135706,-54.8600129],[-34.9135548,-54.8601014],[-34.9135678,-54.8607675],[-34.9135861,-54.8611818],[-34.9135965,-54.8613346],[-34.9135871,-54.8614821],[-34.9135466,-54.8616732],[-34.9131733,-54.8616845],[-34.9127854,-54.8616962],[-34.9127223,-54.8616981],[-34.9124979,-54.861705],[-34.9124426,-54.8617067],[-34.9123161,-54.8617107],[-34.9112896,-54.8617776],[-34.9107898,-54.8617799],[-34.9105832,-54.8617895],[-34.9099168,-54.8618288],[-34.9092316,-54.8618584],[-34.9092749,-54.8627543],[-34.9093044,-54.8638069],[-34.9093081,-54.8643786],[-34.9093057,-54.8649761],[-34.909298,-54.8650205],[-34.9092869,-54.8650844],[-34.9092867,-54.8651312],[-34.9092798,-54.8652665],[-34.9092766,-54.8654992],[-34.9092656,-54.8656103],[-34.9092305,-54.8660358],[-34.9091736,-54.8664366]],"westSimple":[[-34.9122726,-54.8447495],[-34.9127997,-54.8454828],[-34.9129796,-54.845782],[-34.9130481,-54.8458999],[-34.9131568,-54.8460825],[-34.9137218,-54.8471993],[-34.913777,-54.8473083],[-34.914119,-54.8480225],[-34.9141112,-54.8482081],[-34.9140674,-54.8483866],[-34.9140108,-54.848427],[-34.9130448,-54.8491155],[-34.912135,-54.8497836],[-34.9123266,-54.8507511],[-34.9123517,-54.8509606],[-34.9123494,-54.8510423],[-34.9123367,-54.8511214],[-34.9123105,-54.8512303],[-34.9124665,-54.8513339],[-34.9128878,-54.8519039],[-34.913558,-54.8528406],[-34.9140991,-54.8536373],[-34.9141227,-54.8536963],[-34.9141435,-54.8537714],[-34.9141524,-54.8538552],[-34.914154,-54.853939],[-34.9140665,-54.85509],[-34.9139605,-54.8563766],[-34.9138648,-54.8577001],[-34.9137931,-54.8588169],[-34.9137071,-54.8596832],[-34.9136894,-54.8597822],[-34.9136579,-54.8598607],[-34.9136134,-54.8599345],[-34.9135706,-54.8600129],[-34.9135548,-54.8601014],[-34.9135678,-54.8607675],[-34.9135861,-54.8611818],[-34.9135965,-54.8613346],[-34.9135871,-54.8614821],[-34.9135466,-54.8616732],[-34.9131733,-54.8616845],[-34.9127854,-54.8616962],[-34.9127223,-54.8616981],[-34.9124979,-54.861705],[-34.9124426,-54.8617067],[-34.9123161,-54.8617107],[-34.9112896,-54.8617776],[-34.9107898,-54.8617799],[-34.9105832,-54.8617895],[-34.9099168,-54.8618288],[-34.9092316,-54.8618584],[-34.9092749,-54.8627543],[-34.9093044,-54.8638069],[-34.9093081,-54.8643786],[-34.9093057,-54.8649761],[-34.909298,-54.8650205],[-34.9092869,-54.8650844],[-34.9092867,-54.8651312],[-34.9092798,-54.8652665],[-34.9092766,-54.8654992],[-34.9092656,-54.8656103],[-34.9092305,-54.8660358],[-34.9091736,-54.8664366]],"stopsEast":[{"lat":-34.9136216666667,"lon":-54.8610216666667,"name":"2351 ESC 19 LA BARRA"},{"lat":-34.9138066666667,"lon":-54.85890999999999,"name":"2352 LAS SIRENAS"},{"lat":-34.9140733333333,"lon":-54.8551916666667,"name":"2353 LAS BRISAS"},{"lat":-34.9124516666667,"lon":-54.8513116666667,"name":"2354 EL PEDREGAL"}],"stopsWest":[{"lat":-34.9131066666667,"lon":-54.84904000000001,"name":"2340 C. DE SANTANDER"},{"lat":-34.9123516666667,"lon":-54.85103,"name":"2341 EL PEDREGAL"},{"lat":-34.9140266666667,"lon":-54.8552516666667,"name":"2342 LAS BRISAS"},{"lat":-34.913775,"lon":-54.8587416666667,"name":"2343 LAS SIRENAS"},{"lat":-34.9135366666667,"lon":-54.8605516666667,"name":"2344 ESCUELA 19"},{"lat":-34.9095716666667,"lon":-54.8618116666667,"name":"2345 JULIO SOSA"},{"lat":-34.90928,"lon":-54.86431166666669,"name":"2346 T. ETCHEVERRY"}]};
const summerLaBarra=(t=Date.now())=>t>=Date.parse('2026-12-15T05:00:00-03:00')&&t<Date.parse('2027-03-01T00:00:00-03:00');
function nearestRoutePoint(point,path){
  const [lat,lon]=point,sy=111320,sx=sy*Math.cos(lat*Math.PI/180);
  let best={distance:Infinity};
  for(let i=0;i<path.length-1;i++){
    const a=path[i],b=path[i+1],ax=(a[1]-lon)*sx,ay=(a[0]-lat)*sy,dx=(b[1]-a[1])*sx,dy=(b[0]-a[0])*sy;
    const den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/den)):0;
    const distance=Math.hypot(ax+t*dx,ay+t*dy);
    if(distance<best.distance)best={distance,index:i,t,order:i+t,point:[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]};
  }
  return best;
}
function laBarraChange(b,r,now=Date.now()){
  if(!summerLaBarra(now)||!Array.isArray(r.paths))return r;
  let directions=new Set();
  const paths=r.paths.map(path=>{
    if(!Array.isArray(path)||path.length<2)return path;
    const west=b.company==='codesa'&&(b.rawLine||b.line)==='5'?BARRA_S2.westSimple:BARRA_S2.west;
    for(const [dir,detour] of [['east',BARRA_S2.east],['west',west]]){
      const start=nearestRoutePoint(detour[0],path),end=nearestRoutePoint(detour[detour.length-1],path);
      // Only replace routes that actually span the entire La Barra section in this direction.
      if(start.distance>85||end.distance>85||start.order>=end.order||end.order-start.order<1)continue;
      const old=path.slice(start.index+1,end.index+1);
      // Avoid erasing long services that return via another area between the endpoints.
      if(!old.length||old.some(p=>p[0]<-34.920||p[0]>-34.903||p[1]<-54.869||p[1]>-54.842))continue;
      directions.add(dir);
      // If the source already follows the full summer detour, leave its native geometry intact.
      if(detour.every(p=>distanceToPaths(p,[path])<45))return path;
      return [...path.slice(0,start.index+1),start.point,...detour,end.point,...path.slice(end.index+1)];
    }
    return path;
  });
  if(!directions.size)return r;
  // In this bounded zone, omit stops that are more than 75 m from the summer route.
  const inAtajo=s=>s.lat>-34.9175&&s.lat<-34.906&&s.lon>-54.8662&&s.lon<-54.8440;
  let stops=(r.stops||[]).filter(s=>!inAtajo(s)||distanceToPaths([s.lat,s.lon],paths)<=75);
  // Turismo publishes winter stops only here. These are actual common physical stops
  // from the CODESA KML, shown as references, not as a company-confirmed boarding list.
  if(b.company==='turismo')for(const dir of directions){
    const common=dir==='east'?BARRA_S2.stopsEast:BARRA_S2.stopsWest;
    for(const stop of common){
      if(distanceToPaths([stop.lat,stop.lon],paths)>75||stops.some(p=>Math.hypot((p.lat-stop.lat)*111320,(p.lon-stop.lon)*91200)<40))continue;
      stops.push({...stop,name:stop.name.replace(/^\d+\s+/,'')+' · Parada del atajo (referencia)'});
    }
  }
  const uncertain=r.status?.includes('no confirmada');
  const status='Recorrido de verano · Atajo de La Barra'+(uncertain?' · variante no confirmada':'');
  return {...r,paths,stops,status,stopLabel:b.company==='turismo'?'paradas (atajo de referencia)':r.stopLabel||'paradas'};
}

async function routeFor(b){return laBarraChange(b,await baseRouteFor(b));}
async function baseRouteFor(b){
  if(!b.routeId)throw Error('La empresa no informó el recorrido de este coche.');
  if(b.company==='codesa'){
    const q='?line='+encodeURIComponent(b.rawLine)+'&trip='+encodeURIComponent(b.trip);
    const route=await readKml(await getRoute('/route/codesa'+q,'buffer'));
    const paths=linesFrom(route);if(!paths.length)throw Error('El recorrido está enlazado o no disponible en el archivo original.');
    let stops=[];try{stops=stopsFrom(await readKml(await getRoute('/stops/codesa'+q,'buffer')))}catch{}
    return {paths,stops};
  }
  if(b.company==='turismo'){
    const d=await getRoute('/route/turismo');const r=d.routes?.[b.routeId];
    if(!r?.paths)throw Error('No hay un recorrido publicado para este viaje.');
    let stops=[],status='Recorrido oficial';
    try{
      const data=await getPublicData('./turismo-paradas.json?v=6');
      const candidates=data.routes[b.routeId]||[];
      const clean=normalizePlace(b.dest);
      const matching=candidates.filter(p=>normalizePlace(p.name)===clean);
      const profiles=matching.length?matching:candidates;
      const ids=profiles.length?profiles[0].stopIds.filter(id=>profiles.every(p=>p.stopIds.includes(id))):[];
      stops=ids.map(id=>data.stops[id]).filter(Boolean).map(([lat,lon,name])=>({lat,lon,name}));
      if(profiles.length>1)status='Recorrido oficial · paradas comunes a las variantes';
    }catch{}
    return {paths:r.paths,stops,status};
  }
  const d=await getPublicData('https://microltda.com/api/mapa/maldonado?v=2');
  const all=d.trazados?.features?.filter(f=>String(f.properties?.linea)===b.line)||[];
  if(!all.length)throw Error('Sin recorrido publicado para esta línea.');
  const target=normalizePlace(b.dest);
  let candidates=all.filter(f=>{const end=normalizePlace(microEnds(f).destination);return target&&end&&(end===target||end.includes(target)||target.includes(end))});
  const directionKnown=candidates.length>0;
  if(!directionKnown)candidates=all;
  const via=normalizePlace(b.via);
  if(via){const matched=candidates.filter(f=>normalizePlace(f.properties.nombre).includes(via));if(matched.length)candidates=matched}
  const scored=candidates.map(f=>({f,paths:geoPaths(f),dist:distanceToPaths([b.lat,b.lon],geoPaths(f))})).filter(x=>x.paths.length).sort((a,b)=>a.dist-b.dist);
  if(!scored.length)throw Error('Sin trazado publicado.');
  const best=scored[0],ends=microEnds(best.f),uncertain=!directionKnown||scored.length>1;
  const stops=(d.paradas?.features||[]).flatMap(p=>{
    const c=p.geometry?.coordinates,lines=text(p.properties?.lineas).split(/[\s,;]+/);
    if(p.geometry?.type!=='Point'||!c||!valid(c[1],c[0])||!lines.includes(b.line)||distanceToPaths([c[1],c[0]],best.paths)>80)return [];
    return [{lat:c[1],lon:c[0],name:text(p.properties.nombre,'Parada')}];
  });
  return {paths:best.paths,stops,origin:directionKnown?ends.origin:'',destination:directionKnown?ends.destination:'',status:uncertain?'Recorrido de referencia · variante no confirmada':'Recorrido oficial',stopLabel:'paradas de la línea próximas al trayecto'};

}
async function loadRoute(b,zoom){
  const seq=++routeSeq;loadedRouteKey=routeKey(b);routeInfo=null;
  $('route-status').textContent='Buscando recorrido oficial…';$('show-route').disabled=true;
  try{
    const r=await routeFor(b);if(seq!==routeSeq)return;
    const paths=r.paths.filter(p=>Array.isArray(p)&&p.length>1&&p.every(x=>Array.isArray(x)&&valid(x[0],x[1])));
    if(!paths.length)throw Error('Sin trazado confirmado para este viaje.');
    if(routeLayer)routeLayer.remove();if(routeHalo)routeHalo.remove();if(stopLayer)stopLayer.remove();
    routeHalo=L.polyline(paths,{color:'#ffffff',weight:11,opacity:.95,interactive:false}).addTo(map);
    routeLayer=L.polyline(paths,{color:companies[b.company].color,weight:7,opacity:1,interactive:false}).addTo(map);
    stopLayer=L.layerGroup().addTo(map);
    for(const s of r.stops||[])if(valid(s.lat,s.lon)){const m=L.circleMarker([s.lat,s.lon],{radius:4,color:'#38040e',weight:2,fillColor:'white',fillOpacity:1}).addTo(stopLayer);const el=document.createElement('div');el.textContent=s.name+(s.minutes!=null?' · Estimado: '+s.minutes+' min':'');m.bindPopup(el)}
    $('route-status').textContent=(r.status||'Recorrido oficial')+(r.stops.length?' · '+r.stops.length+' '+(r.stopLabel||'paradas'):' · Paradas no disponibles para esta unidad');
    routeInfo={key:b.key,origin:r.origin,destination:r.destination};
    const current=fleet.find(x=>x.key===b.key);if(current)renderDetail(current);
    $('show-route').disabled=false;updateDetailSize();if(zoom)fit();
  }catch(e){if(seq!==routeSeq)return;$('route-status').textContent='Recorrido no disponible. Consultá la fuente oficial para ver el trayecto.';updateDetailSize()}
}
function init(){
  if(!window.L){$('global-status').textContent='Mapa no disponible';$('fleet-list').textContent='No se pudo cargar el mapa. Volvé a abrir la página.';return}
  map=L.map('map',{zoomControl:false}).setView([-34.912,-54.947],12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  L.control.zoom({position:'bottomright'}).addTo(map);
  $('search').addEventListener('input',()=>{query=$('search').value;lineFilter='';$('fleet-list').scrollTop=0;if(selected)closeDetail();else render()});
  $('filters').addEventListener('click',e=>{const el=e.target.closest('[data-company]');if(!el)return;filter=el.dataset.company;lineFilter='';$('fleet-list').scrollTop=0;for(const c of $('filters').children){const yes=c===el;c.classList.toggle('active',yes);c.setAttribute('aria-pressed',String(yes))}if(selected)closeDetail();else render()});
  $('quick-lines').addEventListener('click',e=>{const btn=e.target.closest('[data-line]');if(!btn)return;lineFilter=lineFilter===btn.dataset.line?'':btn.dataset.line;query='';$('search').value='';$('fleet-list').scrollTop=0;if(selected)closeDetail();render();fit()});
  $('close').onclick=closeDetail;$('fit').onclick=fit;$('show-route').onclick=fit;
  $('refresh').onclick=()=>{if(Date.now()-lastManual<5000){notify('Esperá unos segundos antes de volver a actualizar.');return}lastManual=Date.now();refresh()};
  $('locate').onclick=()=>{if(typeof Trip!=='undefined'&&Trip.mode()==='trip'){Trip.locate();return}if(!navigator.geolocation){notify('Ubicación no disponible en este navegador.');return}navigator.geolocation.getCurrentPosition(p=>{if(userMarker)userMarker.remove();userMarker=L.circleMarker([p.coords.latitude,p.coords.longitude],{radius:7,color:'#2563eb',fillColor:'#2563eb',fillOpacity:1,weight:3}).addTo(map).bindTooltip('Tu ubicación');map.setView(userMarker.getLatLng(),15)},()=>notify('No se pudo acceder a tu ubicación. Revisá los permisos.'),{enableHighAccuracy:false,timeout:10000,maximumAge:30000})};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&selected)closeDetail()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  if(window.ResizeObserver)new ResizeObserver(()=>map.invalidateSize({debounceMoveend:true})).observe($('map'));
  refresh();setInterval(()=>{if(!document.hidden)refresh()},15000);setInterval(()=>{if(!document.hidden&&selected){const b=fleet.find(x=>x.key===selected);if(b)updateGps(b)}},1000);
}
document.addEventListener('DOMContentLoaded',init);
