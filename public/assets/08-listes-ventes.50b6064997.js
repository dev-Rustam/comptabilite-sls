/* ---------- tri par colonne et filtres sur toutes les listes ---------- */
const TBL={};const TBL_SKIP='#bilanBox,#liasseBox,#tvaTable,#ca3,#tTres,#ov,#rTable';
const rowTxt=r=>[...r.cells].map(c=>{const k=c.cloneNode(true);k.querySelectorAll('select').forEach(e=>{const o=e.options[e.selectedIndex];e.replaceWith(o&&e.value?o.textContent:'')});k.querySelectorAll('button,input,option').forEach(e=>e.remove());return k.textContent}).join(' ');
const normTxt=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/\s+/g,' ').trim();
function cellVal(td){const t=(td.getAttribute('data-sort')||(td.querySelector('select')?rowTxt({cells:[td]}):td.textContent)||'').trim();
  let m=t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);if(m)return{k:'d',v:m[3]+m[2]+m[1]};
  m=t.replace(/[   ]/g,'').match(/^[−-]?\d+(?:,\d+)?(?:€|%)?/);if(m&&/\d/.test(t)&&(t.includes('€')||t.includes('%')||/^[−-]?[\d\s  ]+(,\d+)?$/.test(t)))return{k:'n',v:num(m[0].replace('−','-').replace(/€|%/g,''))};
  return{k:'t',v:normTxt(t)}}
function enhanceTables(){
  document.querySelectorAll('main table').forEach((tb,ti)=>{
    if(tb.closest(TBL_SKIP))return;const th=tb.tHead,body=tb.tBodies[0];if(!th||!body||th.dataset.enh)return;
    const hr=th.rows[th.rows.length-1];if(!hr)return;
    const rows=[...body.rows].filter(r=>!r.classList.contains('q')&&r.cells.length>=hr.cells.length-1);if(rows.length<2){th.dataset.enh=1;return}
    const host=tb.closest('[id]');const key=(host?host.id:'t')+':'+[...document.querySelectorAll('#'+(host?host.id:'x')+' table')].indexOf(tb);
    const st=TBL[key]||(TBL[key]={col:-1,dir:1,q:'',nc:-1,min:'',max:''});th.dataset.enh=1;
    const cols=[...hr.cells].map((c,i)=>({i,lab:c.textContent.trim()}));
    const isNum=i=>rows.filter(r=>r.cells[i]).every(r=>{const v=cellVal(r.cells[i]);return v.k==='n'||!r.cells[i].textContent.trim()||r.cells[i].textContent.trim()==='—'})&&rows.some(r=>r.cells[i]&&cellVal(r.cells[i]).k==='n');
    const numCols=cols.filter(c=>c.lab&&isNum(c.i));
    if(st.nc<0||!numCols.some(c=>c.i===st.nc)){const pref=numCols.find(c=>/ttc|montant|net|total|brut|valeur/i.test(c.lab));st.nc=(pref||numCols[numCols.length-1]||{i:-1}).i}
    // barre de filtre
    const wrap=tb.closest('.scroll')||tb;let bar=wrap.previousElementSibling;if(!bar||!bar.classList.contains('tfilt')){bar=document.createElement('div');bar.className='tfilt';wrap.before(bar)}
    bar.innerHTML=`<input type="search" class="tf-q" placeholder="Rechercher (nom, libellé, n°…)" value="${esc(st.q)}" aria-label="Rechercher dans la liste">${numCols.length?`<select class="tf-c" aria-label="Colonne du montant">${numCols.map(c=>`<option value="${c.i}"${c.i===st.nc?' selected':''}>${esc(c.lab)}</option>`).join('')}</select><input class="tf-min" inputmode="decimal" placeholder="minimum" value="${esc(st.min)}" aria-label="Montant minimum"><input class="tf-max" inputmode="decimal" placeholder="maximum" value="${esc(st.max)}" aria-label="Montant maximum">`:''}<button type="button" class="btn g s tf-x">Effacer</button><span class="tf-n"></span>`;
    const apply=()=>{const q=normTxt(st.q),mn=st.min.trim()===''?null:num(st.min),mx=st.max.trim()===''?null:num(st.max);let n=0;
      rows.forEach(r=>{let ok=!q||(t=>q.split(' ').every(w=>t.includes(w)))(normTxt(rowTxt(r)));if(ok&&(mn!=null||mx!=null)&&st.nc>=0){const c=r.cells[st.nc];const v=c?cellVal(c):null;const x=v&&v.k==='n'?Math.abs(v.v):null;ok=x!=null&&(mn==null||x>=mn)&&(mx==null||x<=mx)}r.hidden=!ok;if(ok)n++});
      bar.querySelector('.tf-n').textContent=n===rows.length?rows.length+' ligne'+(rows.length>1?'s':''):n+' sur '+rows.length+' lignes';
      if(st.col>=0){const tot=[...body.rows].filter(r=>!rows.includes(r));const s=[...rows].sort((a,b)=>{const x=a.cells[st.col]?cellVal(a.cells[st.col]):{k:'t',v:''},y=b.cells[st.col]?cellVal(b.cells[st.col]):{k:'t',v:''};return(x.k==='n'&&y.k==='n'?x.v-y.v:String(x.v).localeCompare(String(y.v),'fr',{numeric:true}))*st.dir});s.forEach(r=>body.appendChild(r));tot.forEach(r=>body.appendChild(r))}
      [...hr.cells].forEach((c,i)=>{c.setAttribute('aria-sort',i===st.col?(st.dir>0?'ascending':'descending'):'none');c.dataset.arrow=i===st.col?(st.dir>0?' ▲':' ▼'):''})};
    [...hr.cells].forEach((c,i)=>{if(!c.textContent.trim())return;c.classList.add('sortable');c.tabIndex=0;const go=()=>{if(st.col===i)st.dir=-st.dir;else{st.col=i;st.dir=isNum(i)||cellVal(rows[0].cells[i]||c).k==='d'?-1:1}apply()};c.addEventListener('click',go);c.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}})});
    bar.querySelector('.tf-q').addEventListener('input',e=>{st.q=e.target.value;apply()});
    if(numCols.length){bar.querySelector('.tf-c').addEventListener('change',e=>{st.nc=+e.target.value;apply()});bar.querySelector('.tf-min').addEventListener('input',e=>{st.min=e.target.value;apply()});bar.querySelector('.tf-max').addEventListener('input',e=>{st.max=e.target.value;apply()})}
    bar.querySelector('.tf-x').addEventListener('click',()=>{Object.assign(st,{q:'',min:'',max:'',col:-1,dir:1});bar.querySelectorAll('input').forEach(i=>i.value='');apply()});
    apply();
  });
}
{let t=null;new MutationObserver(()=>{clearTimeout(t);t=setTimeout(enhanceTables,30)}).observe(document.querySelector('main'),{childList:true,subtree:true})}
/* ---------- encaissements : relier tout seul chaque facture de vente à son virement ---------- */
let autoSalesT=null,autoSalesBusy=false;
function salesMatches(){
  const linkB=S.bank.filter(b=>b.lien&&b.lien.type==='inv');const usedB=new Set(linkB.map(b=>b.id)),linked=new Set(linkB.flatMap(b=>[b.lien.id,...(b.lien.ids||[])]));const out=[];
  const free=b=>num(b.montant)>0&&!usedB.has(b.id)&&(!b.lien||(b.lien.type==='other'&&(b.lien.id==='ventes'||b.lien.id==='autre')));
  const inWin=(b,f)=>b.date>=addDays(f.date,-120)&&b.date<=addDays(f.date,180);
  const nameSc=(b,f)=>normTxt(f.client).split(' ').filter(w=>w.length>2&&!['sas','sarl','sasu','eurl','france','societe','ets'].includes(w)).some(w=>normTxt(b.libelle).includes(w))?1:0;
  const dist=(b,f)=>Math.abs((Date.parse(b.date)-Date.parse(f.date))/864e5);
  const tol=t=>Math.max(0.011,Math.min(1,t*0.002));
  const open=[...S.inv].filter(f=>!linked.has(f.id)&&invT(f).ttc>0).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const done=new Set();
  // 1. un virement = une facture (montant TTC, à l'arrondi près)
  open.forEach(f=>{const t=invT(f).ttc;const C=S.bank.filter(b=>free(b)&&!usedB.has(b.id)&&inWin(b,f)&&Math.abs(num(b.montant)-t)<=tol(t));if(!C.length)return;
    C.sort((a,b)=>nameSc(b,f)-nameSc(a,f)||dist(a,f)-dist(b,f));const b=C[0];usedB.add(b.id);done.add(f.id);out.push({f,bs:[b]})});
  // 2. une facture payée en plusieurs virements (acomptes), même client dans le libellé
  open.filter(f=>!done.has(f.id)).forEach(f=>{const t=invT(f).ttc;const C=S.bank.filter(b=>free(b)&&!usedB.has(b.id)&&inWin(b,f)&&nameSc(b,f)&&num(b.montant)<t).slice(0,12);
    const find=(k,start,sum,acc)=>{if(acc.length>=2&&Math.abs(sum-t)<=0.011)return acc;if(acc.length>=k)return null;for(let i=start;i<C.length;i++){const r=find(k,i+1,r2(sum+num(C[i].montant)),[...acc,C[i]]);if(r)return r}return null};
    const r=find(4,0,0,[]);if(r){r.forEach(b=>usedB.add(b.id));done.add(f.id);out.push({f,bs:r})}});
  // 3. un virement qui paie plusieurs factures du même client
  S.bank.filter(b=>free(b)&&!usedB.has(b.id)).forEach(b=>{const F=open.filter(f=>!done.has(f.id)&&inWin(b,f)&&nameSc(b,f)).slice(0,10);const t=num(b.montant);
    const find=(start,sum,acc)=>{if(acc.length>=2&&Math.abs(sum-t)<=0.011)return acc;if(acc.length>=5)return null;for(let i=start;i<F.length;i++){const r=find(i+1,r2(sum+invT(F[i]).ttc),[...acc,F[i]]);if(r)return r}return null};
    const r=find(0,0,[]);if(r){usedB.add(b.id);r.forEach(f=>done.add(f.id));out.push({f:r[0],fs:r,bs:[b]})}});
  return out}
function scheduleAutoSales(){clearTimeout(autoSalesT);autoSalesT=setTimeout(async()=>{if(autoSalesBusy||!db||(typeof ME!=='undefined'&&ME.lecture))return;const M=salesMatches();if(!M.length)return;autoSalesBusy=true;
  try{for(const m of M){const fs=m.fs||[m.f];for(const b of m.bs)await safe(()=>db.doc('banque/'+b.id).update({lien:{type:'inv',id:fs[0].id,ids:fs.map(f=>f.id),auto:true}}));const last=m.bs.map(b=>b.date).sort().pop();for(const f of fs)await safe(()=>db.doc('factures/'+f.id).update({payee:true,datePaiement:last}))}toast(M.length+' encaissement'+(M.length>1?'s':'')+' relié'+(M.length>1?'s':'')+' à '+(M.length>1?'leurs factures':'sa facture')+' de vente')}finally{autoSalesBusy=false}},1500)}
function renderSalesJustif(){
  const box=$('#pcSales');if(!box)return;
  const L=S.inv.filter(f=>inYear(f.date)).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const enc=S.bank.filter(b=>inYear(b.date)&&num(b.montant)>0&&(!b.lien||b.lien.type==='other'&&['ventes','autre'].includes(b.lien.id)));
  box.innerHTML=(L.length?`<div class="scroll"><table class="stack"><thead><tr><th>N°</th><th>Date</th><th>Client</th><th class="r">TTC</th><th>Encaissement en banque</th><th></th></tr></thead><tbody>${L.map(f=>{const BB=S.bank.filter(x=>x.lien&&x.lien.type==='inv'&&(x.lien.id===f.id||(x.lien.ids||[]).includes(f.id)));const b=BB[BB.length-1];return`<tr><td data-l="N°"><b>${esc(f.numero)}</b></td><td data-l="Date">${esc(frDate(f.date))}</td><td data-l="Client">${esc(f.client)}</td><td class="r" data-l="TTC">${esc(eur(invT(f).ttc))}</td><td data-l="Encaissement">${b?`<span class="tag ok">Reçu le ${esc(BB.map(x=>frDate(x.date)).join(', '))}</span>`:f.payee?'<span class="tag">Payée, virement pas trouvé</span>':'<span class="tag no">Pas encore reçu</span>'}</td><td class="acts">${f.fichier?`<a class="btn g s" href="/_blob/${encodeURIComponent(f.fichier.id)}" target="_blank" rel="noopener">Voir</a>`:`<button class="btn g s" data-pdf="${esc(f.id)}">PDF</button>`}</td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty"><strong>Aucune facture de vente en '+S.Y+'</strong>Crée ou importe tes factures dans l\'onglet Ventes.</div>')
  +(enc.length?`<p class="hint bad" style="margin-top:10px">${enc.length} encaissement${enc.length>1?'s':''} en banque sans facture de vente (${esc(eur(enc.reduce((s,b)=>s+num(b.montant),0)))}) : ${enc.slice(0,6).map(b=>esc(frDate(b.date)+' '+b.libelle+' '+eur(num(b.montant)))).join(' · ')}${enc.length>6?'…':''}. Ajoute la facture dans Ventes : elle se reliera toute seule si le montant TTC est le même.</p>`:'');
}
