
/* Stockage sur ton serveur : remplace le stockage de Claude par l'API du VPS */
window.__VPS=true;
(function(){
  const SOC=(new URLSearchParams(location.search).get('s')||'main').replace(/[^a-z0-9]/g,'')||'main';window.__societe=SOC;
  const of=window.fetch.bind(window);
  window.fetch=(u,o)=>{try{const url=new URL(typeof u==='string'?u:u.url,location.href);if(url.origin===location.origin&&(url.pathname.startsWith('/api/'))){o=Object.assign({},o);const h=new Headers(o.headers||(typeof u!=='string'&&u.headers)||{});if(!h.has('x-societe'))h.set('x-societe',SOC);o.headers=h}}catch(e){}return of(u,o)};
  const H={'Content-Type':'application/json','x-compta':'1'};
  let cache=null,listeners=[],inflight=null;
  const snapDoc=(id,d)=>({id,exists:d!==undefined,data:()=>d,metadata:{fromCache:false,hasPendingWrites:false}});
  let emT=null;function emit(){clearTimeout(emT);emT=setTimeout(emitNow,60)}
  function emitNow(){if(!cache)return;listeners.forEach(l=>{try{
    if(l.col){const o=cache[l.col]||{};const docs=Object.keys(o).sort().map(id=>snapDoc(id,o[id]));l.next({docs,size:docs.length,empty:!docs.length,docChanges:()=>[],metadata:{fromCache:false,hasPendingWrites:false}})}
    else l.next(snapDoc(l.id,(cache[l.c]||{})[l.id]))}catch(e){console.error(e)}})}
  async function refresh(){if(inflight)return inflight;inflight=(async()=>{
    const r=await fetch('/api/all',{credentials:'same-origin'});
    if(r.status===401){location.href='/login';return}
    if(!r.ok)throw{code:'unavailable',message:'Serveur injoignable'};
    const d=await r.json();if(!cache||d.version!==cache.version){cache=d;emit()}})().finally(()=>inflight=null);return inflight}
  async function write(method,c,id,body){
    if(method==='PATCH'&&cache&&cache[c]&&cache[c][id]){method='PUT';body=Object.assign({},cache[c][id],body)}
    const r=await fetch('/api/doc/'+c+'/'+encodeURIComponent(id),{method,headers:H,credentials:'same-origin',body:body?JSON.stringify(body):undefined});
    if(r.status===401){location.href='/login';throw{code:'unavailable'}}
    if(!r.ok){let e={};try{e=await r.json()}catch(x){}throw{code:e.error||(r.status===429?'resource_exhausted':'unavailable'),message:e.message||('le serveur a répondu '+r.status+' '+(r.statusText||''))}}
    if(cache){cache[c]=cache[c]||{};if(method==='DELETE')delete cache[c][id];else if(method==='PUT')cache[c][id]=body;else cache[c][id]=Object.assign({},cache[c][id],body);emit()}
    clearTimeout(write.t);write.t=setTimeout(()=>refresh().catch(()=>{}),1500);
  }
  const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)).replace(/-/g,'');
  const docRef=(c,id)=>({id,path:c+'/'+id,
    get:async()=>{await refresh();return snapDoc(id,(cache[c]||{})[id])},
    set:d=>write('PUT',c,id,d),update:d=>write('PATCH',c,id,d),delete:()=>write('DELETE',c,id),
    onSnapshot(next,err){const l={c,id,next,err};listeners.push(l);if(cache)emit();else refresh().catch(e=>err&&err(e));return()=>{listeners=listeners.filter(x=>x!==l)}}});
  const db={
    doc(p){const[c,id]=p.split('/');return docRef(c,id)},
    collection(c){return{path:c,doc:id=>docRef(c,id||uid()),
      add:async d=>{const r=docRef(c,uid());await r.set(d);return r},
      onSnapshot(next,err){const l={col:c,next,err};listeners.push(l);if(cache)emit();else refresh().catch(e=>err&&err(e));return()=>{listeners=listeners.filter(x=>x!==l)}}}}
  };
  setInterval(()=>{if(!document.hidden)refresh().catch(()=>{})},20000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh().catch(()=>{})});
  const assets={upload:async f=>{const r=await fetch('/api/upload',{method:'POST',headers:{'x-compta':'1','x-filename':encodeURIComponent(f.name||'fichier')},credentials:'same-origin',body:f});const j=await r.json().catch(()=>({}));if(!r.ok)throw{code:j.error||'unavailable',message:j.message||'Envoi impossible'};return j}};
  const downloads={save:async({filename,data})=>{const b=data instanceof Blob?data:new Blob([data]);const u=URL.createObjectURL(b);const a=document.createElement('a');a.href=u;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);return{status:'saved'}}};
  window.__refresh=()=>refresh().catch(()=>{});
  const caps={db,assets,downloads};
  window.claude={use:async n=>caps[n]||null};
})();
