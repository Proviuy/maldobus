// Maldobus API v2. No private credentials. Only fixed, public upstream hosts.
const SOURCES={
  codesa:'https://ip.codesa.com.uy/pub/avl.xml',
  turismo:'https://gps.maldonadoturismo.com/gps/api/posiciones.php',
  micro:'https://microltda.com/api/en-vivo/maldonado'
};
const COMMON={'Access-Control-Allow-Origin':'*','X-Content-Type-Options':'nosniff'};
const json=(data,status=200,seconds=0)=>new Response(JSON.stringify(data),{
  status,headers:{...COMMON,'Content-Type':'application/json; charset=utf-8','Cache-Control':seconds?'public, max-age='+seconds:'no-store'}
});
async function upstream(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!r.ok)throw new Error('HTTP '+r.status);
  return r;
}
async function gps(){
  const pairs=await Promise.all(Object.entries(SOURCES).map(async([name,url])=>{
    try{
      const r=await upstream(url);
      const datos=name==='codesa'?new TextDecoder('iso-8859-1').decode(await r.arrayBuffer()):await r.json();
      return [name,{disponible:true,datos}];
    }catch(e){return [name,{disponible:false,error:e.message}]}
  }));
  return json({nombre:'Maldobus API',actualizado:new Date().toISOString(),empresas:Object.fromEntries(pairs)},200,15);
}
function routeURL(url){
  if(url.pathname==='/route/turismo'&&url.search==='')return {
    url:'https://gps.maldonadoturismo.com/gps/data/recorridos.json?v=20261208-mymaps-linea52-1',
    cache:3600,type:'application/json'
  };
  if(url.pathname==='/route/codesa'||url.pathname==='/stops/codesa'){
    const line=url.searchParams.get('line')||'',trip=url.searchParams.get('trip')||'';
    if(!/^\d{1,4}$/.test(line)||!/^\d{1,4}$/.test(trip)||[...url.searchParams.keys()].length!==2)return null;
    return {url:'https://ip.codesa.com.uy/pub/'+(url.pathname.startsWith('/stops')?'Paradas':'Recorridos')+'/'+line+'_'+trip+'.kmz',cache:3600,type:'application/vnd.google-earth.kmz'};
  }
  if(url.pathname==='/route/micro'){
    const key=url.searchParams.get('key')||'';
    if(!key||key.length>120||!/^[a-zA-Z0-9_.:|@~-]+$/.test(key)||[...url.searchParams.keys()].length!==1||key==='.'||key==='..')return null;
    return {url:'https://microltda.com/api/en-vivo/maldonado/coche/'+encodeURIComponent(key),cache:15,type:'application/json'};
  }
  return null;
}
export default {
  async fetch(request,env,ctx){
    if(request.method!=='GET')return json({error:'Método no permitido'},405);
    const reqURL=new URL(request.url);
    const root=(reqURL.pathname==='/'||reqURL.pathname==='/gps')&&reqURL.search==='';
    const route=root?null:routeURL(reqURL);
    if(!root&&!route)return json({error:'Ruta no disponible'},404);
    const cache=caches.default;
    const cacheUrl=new URL('/_cached',reqURL.origin);
    cacheUrl.searchParams.set('source',root?'gps':route.url);
    const key=new Request(cacheUrl.toString());
    try{const hit=await cache.match(key);if(hit)return hit}catch{}
    let response;
    if(root)response=await gps();
    else{
      try{
        const r=await upstream(route.url);
        response=new Response(r.body,{headers:{
          ...COMMON,'Content-Type':route.type,'Cache-Control':'public, max-age='+route.cache
        }});
      }catch(e){response=json({error:'Fuente del recorrido no disponible',detalle:e.message},502)}
    }
    if(response.ok)ctx.waitUntil(cache.put(key,response.clone()).catch(()=>{}));
    return response;
  }
};
