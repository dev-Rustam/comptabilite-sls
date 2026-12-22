/* ---------- panels ---------- */
const open=html=>{$('#panel').innerHTML=html;$('#ov').hidden=false;const f=$('#panel input,#panel select');f&&f.focus()};
const close=()=>{$('#ov').hidden=true;$('#panel').innerHTML=''};
$('#ov').addEventListener('click',e=>{if(e.target.id==='ov')close()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#ov').hidden)close()});

function invForm(f,kind){
  kind=kind||'facture';const isDev=kind==='devis';const col=isDev?'devis':'factures';
  const n=!f;f=f||{date:today(),echeance:addDays(today(),num(S.cfg.delai??30)),validite:addDays(today(),30),taux:20,statut:'envoye',lignes:[{desc:'',qte:1,pu:''}]};
  const clients=[...new Set([...S.cli.map(c=>c.nom),...S.inv.map(x=>x.client)].filter(c=>c&&c!=='Client à compléter'))].sort((a,b)=>a.localeCompare(b,'fr'));
  const cliOf=nm=>{const k=normTxt(nm);if(!k)return null;const c=S.cli.find(c=>normTxt(c.nom)===k);if(c)return{nom:c.nom,adresse:c.adresse||'',tva:c.tva||'',siret:c.siret||''};const x=[...S.inv].reverse().find(i=>normTxt(i.client)===k);return x?{nom:x.client,adresse:x.clientAdr||'',tva:x.clientTva||'',siret:x.clientSiret||''}:null};
  const toFill=!f.client||f.client==='Client à compléter';
  open(`<h2>${n?(isDev?'Nouveau devis':'Nouvelle facture'):(isDev?'Devis ':'Facture ')+esc(f.numero)}</h2><form id="fInv">
  <div class="sir"><label>SIRET ou SIREN du client<input id="i_si" inputmode="numeric" autocomplete="off" value="${esc(f.clientSiret)}"></label><button type="button" class="btn g" id="i_fill">Remplir</button></div><p class="hint sirmsg" id="i_msg"></p>
  ${clients.length?`<label>Choisir un client déjà enregistré<select id="i_pick"><option value="">— ${clients.length} client${clients.length>1?'s':''} —</option>${clients.map(c=>`<option${!toFill&&normTxt(c)===normTxt(f.client)?' selected':''}>${esc(c)}</option>`).join('')}</select></label>`:''}
  <div class="g2"><label>Client${toFill&&f.client?' <span class="bad">(à compléter)</span>':''}<input id="i_cl" list="dlCl" required autocomplete="off" placeholder="nom du client" value="${esc(toFill?'':f.client)}"></label><label>N° TVA du client (si société)<input id="i_tv" value="${esc(f.clientTva)}"></label></div>
  <label>Adresse du client<textarea id="i_ad" rows="2">${esc(f.clientAdr)}</textarea></label>
  ${n&&!isDev?'<label>N° de facture (laisse vide pour la numérotation automatique)<input id="i_num" placeholder="automatique"></label>':''}
  <div class="g3"><label>Date<input id="i_d" type="date" required value="${esc(f.date)}"></label><label>${isDev?'Valable jusqu\'au':'Échéance'}<input id="i_e" type="date" value="${esc(isDev?f.validite:f.echeance)}"></label><label>TVA<select id="i_t"><option value="20">20 %</option><option value="10"${num(f.taux)===10?' selected':''}>10 %</option><option value="5.5"${num(f.taux)===5.5?' selected':''}>5,5 %</option><option value="0"${num(f.taux)===0?' selected':''}>0 % (export, autoliquidation, exonéré)</option>${[20,10,5.5,0].includes(num(f.taux??20))?'':`<option value="${esc(num(f.taux))}" selected>${esc(String(num(f.taux)).replace('.',','))} % (lu sur la facture)</option>`}</select></label></div>
  <p class="hint">Tape le nom d'un produit de ton stock dans la désignation : le prix se remplit et le stock se met à jour.</p>
  <div class="lines" id="i_lines"></div>
  <button type="button" class="btn g s" id="i_add">Ajouter une ligne</button>
  <div class="tot" id="i_tot"></div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">${n?(isDev?'Créer le devis':'Créer la facture'):'Enregistrer'}</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="del">Supprimer</button>'}</div>
  <datalist id="dlCl">${clients.map(c=>`<option value="${esc(c)}">`).join('')}</datalist><datalist id="dlProd">${S.prod.map(p=>`<option value="${esc(p.nom)}">`).join('')}</datalist></form>`);
  let lignes=(f.lignes||[]).map(l=>({...l}));
  const drawL=()=>{$('#i_lines').innerHTML=lignes.map((l,i)=>`<div class="ln"><label>Désignation<input data-k="desc" data-i="${i}" list="dlProd" value="${esc(l.desc)}"></label><label>Qté<input data-k="qte" data-i="${i}" inputmode="decimal" value="${esc(l.qte)}"></label><label>Prix unit. HT<input data-k="pu" data-i="${i}" inputmode="decimal" value="${esc(l.pu)}"></label><button type="button" class="btn g s" data-rm="${i}" aria-label="Retirer la ligne" style="margin-bottom:8px">✕</button></div>`).join('');tot()};
  const tot=()=>{const t=invT({lignes,taux:$('#i_t').value});$('#i_tot').innerHTML=`<div><span>Total HT</span><span>${esc(eur(t.ht))}</span></div><div><span>TVA</span><span>${esc(eur(t.tva))}</span></div><div class="big"><span>Total TTC</span><span>${esc(eur(t.ttc))}</span></div>`};
  drawL();
  $('#i_lines').addEventListener('input',e=>{const i=e.target.dataset.i,k=e.target.dataset.k;if(i==null)return;lignes[i][k]=e.target.value;
    if(k==='desc'){const p=S.prod.find(p=>p.nom===e.target.value.trim());lignes[i].pid=p?p.id:null;if(p&&!num(lignes[i].pu)&&num(p.prixVente)){lignes[i].pu=p.prixVente;const pu=$(`[data-k="pu"][data-i="${i}"]`);if(pu)pu.value=p.prixVente}}
    tot()});
  $('#i_lines').addEventListener('click',e=>{const i=e.target.dataset.rm;if(i!=null&&lignes.length>1){lignes.splice(i,1);drawL()}});
  $('#i_t').addEventListener('change',tot);
  $('#i_add').onclick=()=>{lignes.push({desc:'',qte:1,pu:''});drawL()};
  const fillCli=(force)=>{const c=cliOf($('#i_cl').value);if(!c)return;$('#i_cl').value=c.nom;if(force||!$('#i_ad').value)$('#i_ad').value=c.adresse;if(force||!$('#i_tv').value)$('#i_tv').value=c.tva;if(force||!$('#i_si').value)$('#i_si').value=c.siret;if($('#i_pick'))$('#i_pick').value=clients.find(x=>normTxt(x)===normTxt(c.nom))||''};
  $('#i_cl').addEventListener('change',()=>fillCli(false));$('#i_cl').addEventListener('input',e=>{if(e.inputType==='insertReplacementText'||!e.inputType)fillCli(false)});
  if($('#i_pick'))$('#i_pick').addEventListener('change',e=>{if(!e.target.value)return;$('#i_cl').value=e.target.value;fillCli(true)});
  $('#i_fill').onclick=()=>lookup($('#i_si').value,$('#i_msg'),$('#i_fill'),e=>{$('#i_si').value=e.siret||e.siren;$('#i_cl').value=e.nom;$('#i_ad').value=e.adresse+'\n'+e.ville;$('#i_tv').value=e.tva});
  $('#i_si').addEventListener('input',e=>{if(e.target.value.replace(/\D/g,'').length===14)$('#i_fill').click()});
  $('#i_si').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#i_fill').click()}});
  $('#cx').onclick=close;
  delBtn(col,f.id,isDev?'Devis supprimé':'Facture supprimée');
  $('#fInv').addEventListener('submit',async e=>{e.preventDefault();
    const body={client:$('#i_cl').value.trim(),clientSiret:$('#i_si').value.replace(/\s/g,''),clientTva:$('#i_tv').value.trim(),clientAdr:$('#i_ad').value.trim(),date:$('#i_d').value,taux:num($('#i_t').value),lignes:lignes.filter(l=>l.desc||num(l.pu)).map(l=>({desc:l.desc,qte:num(l.qte),pu:num(l.pu),pid:l.pid||null}))};
    if(isDev){body.validite=$('#i_e').value;body.statut=f.statut||'envoye';if(f.factureNum)body.factureNum=f.factureNum}
    else{body.echeance=$('#i_e').value;body.payee=!!f.payee;body.datePaiement=f.datePaiement||'';if(f.relances)body.relances=f.relances;if(f.devisNum)body.devisNum=f.devisNum}
    if(!body.lignes.length){toast('Ajoute au moins une ligne');return}
    if(!isDev){const M=stockAt('9999-12-31');const short=body.lignes.filter(l=>l.pid&&M[l.pid]&&M[l.pid].stock+(n?0:((f.lignes||[]).filter(o=>o.pid===l.pid).reduce((s,o)=>s+num(o.qte),0)))<l.qte);if(short.length)toast('Attention : stock insuffisant pour '+short.map(l=>l.desc).join(', '))}
    if(f.fichier)body.fichier=f.fichier;if(f.importee)body.importee=true;if(f.totaux&&Math.abs(invT({lignes:body.lignes,taux:body.taux}).ht-r2(f.totaux.ht))<0.01&&num(body.taux)===num(f.taux))body.totaux=f.totaux;
    const manual=n&&!isDev&&$('#i_num')&&$('#i_num').value.trim();
    if(manual){if(S.inv.some(x=>x.numero===manual)){toast('Ce numéro de facture existe déjà');return}body.numero=manual;if(!await safe(()=>db.collection(col).add(body)))return;toast('Facture '+manual+' enregistrée')}
    else if(n){const nk=isDev?'nextDevis':'next',k=Math.max(1,num(S.cfg[nk]||1));body.numero=(isDev?(S.cfg.prefDevis||'D'):(S.cfg.pref||'F'))+'-'+body.date.slice(0,4)+'-'+String(k).padStart(4,'0');
      const ok=await safe(()=>db.collection(col).add(body));if(!ok)return;await safe(()=>db.doc('config/societe').set({...S.cfg,[nk]:k+1}));toast((isDev?'Devis ':'Facture ')+body.numero+' créé'+(isDev?'':'e'))}
    else{body.numero=f.numero;if(!await safe(()=>db.doc(col+'/'+f.id).set(body)))return;toast('Enregistré')}
    close();upsertClient(body)});
}
function buyForm(a){
  const n=!a;a=a||{type:'import',date:today()};let type=a.type;
  open(`<h2>${n?'Nouvel achat':'Modifier l\'achat'}</h2><div class="seg" id="b_seg">${Object.entries(TYPES).map(([k,v])=>`<button type="button" data-ty="${k}" aria-pressed="${k===type}">${v}</button>`).join('')}</div><form id="fBuy">
  <div class="g2"><label>Date<input id="b_d" type="date" required value="${esc(a.date)}"></label><label>Fournisseur<input id="b_f" required value="${esc(a.fournisseur)}"></label></div>
  <label>Description<input id="b_l" value="${esc(a.libelle)}" placeholder="ex. 500 têtes de sprinkler, conteneur n°…"></label>
  <div id="b_fields"></div>
  <div id="b_prods"></div>
  <label id="b_jl">Justificatif (facture, relevé douane, photo)<input id="b_j" type="file" accept="image/*,application/pdf"></label>
  <p class="hint" id="b_jc">${a.justif?'Déjà joint : '+esc(a.justif.name)+'. Choisis un fichier pour le remplacer.':''}</p>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit" id="b_ok">${n?'Ajouter':'Enregistrer'}</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="del">Supprimer</button>'}</div></form>`);
  if(!assets){$('#b_jl').hidden=true;$('#b_jc').textContent='Les justificatifs ne peuvent pas être joints depuis cette vue.'}
  const drawF=()=>{const v=k=>esc(a[k]??'');$('#b_fields').innerHTML=type==='import'?
    `<div class="g2"><label>Montant facture fournisseur (€ HT)<input id="b_ht" inputmode="decimal" value="${v('ht')}"></label><label>Droits de douane payés (€)<input id="b_dr" inputmode="decimal" value="${v('droits')}"></label><label>Base TVA à l'import (relevé douane)<input id="b_ba" inputmode="decimal" value="${v('base')}"></label><label>TVA autoliquidée (20 %)<input id="b_ti" inputmode="decimal" value="${v('tvaImport')}"></label></div><p class="hint">Pas de TVA à payer : elle est déclarée due et déductible en même temps. Si ton transitaire te facture de la TVA sur ses frais, saisis-la dans « Frais ».</p>`:
    `<div class="g3"><label>Montant HT (€)<input id="b_ht" inputmode="decimal" value="${v('ht')}"></label><label>TVA payée (€)<input id="b_tv" inputmode="decimal" value="${v('tva')}"></label><label>Total TTC<input id="b_ttc" readonly tabindex="-1"></label></div>`;
    const ba=$('#b_ba');if(ba)ba.addEventListener('input',()=>{$('#b_ti').value=r2(num(ba.value)*0.2).toFixed(2)});
    const ht=$('#b_ht'),tv=$('#b_tv');if(tv){const u=()=>$('#b_ttc').value=eur(num(ht.value)+num(tv.value));ht.addEventListener('input',()=>{if(!tv.dataset.t)tv.value=r2(num(ht.value)*0.2).toFixed(2);u()});tv.addEventListener('input',()=>{tv.dataset.t=1;u()});u()}};
  let prods=(a.produits||[]).map(l=>({...l}));
  const drawP=()=>{const box=$('#b_prods');if(type==='frais'||!S.prod.length){box.innerHTML=S.prod.length||type==='frais'?'':'<p class="hint">Crée tes produits dans l\'onglet Stock pour indiquer ici les quantités reçues.</p>';return}
    box.innerHTML=`<h3 style="margin-top:6px">Produits reçus</h3><p class="hint">Pour mettre à jour ton stock. Le montant par produit est facultatif : sans lui, le coût est réparti selon les quantités.</p>${prods.map((l,i)=>`<div class="lines"><div class="ln"><label>Produit<select data-pk2="pid" data-i="${i}">${'<option value="">Choisir…</option>'+S.prod.map(p=>`<option value="${esc(p.id)}"${p.id===l.pid?' selected':''}>${esc(p.nom)}</option>`).join('')}</select></label><label>Qté<input data-pk2="qte" data-i="${i}" inputmode="decimal" value="${esc(l.qte)}"></label><label>Montant HT<input data-pk2="montant" data-i="${i}" inputmode="decimal" value="${esc(l.montant)}"></label><button type="button" class="btn g s" data-prm="${i}" aria-label="Retirer" style="margin-bottom:8px">✕</button></div></div>`).join('')}<button type="button" class="btn g s" id="b_padd" style="margin-bottom:14px">Ajouter un produit reçu</button>`;
    $('#b_padd').onclick=()=>{prods.push({pid:'',qte:'',montant:''});drawP()}};
  $('#b_prods').addEventListener('input',e=>{const k=e.target.dataset.pk2,i=e.target.dataset.i;if(k&&i!=null)prods[i][k]=e.target.value});
  $('#b_prods').addEventListener('change',e=>{const k=e.target.dataset.pk2,i=e.target.dataset.i;if(k&&i!=null)prods[i][k]=e.target.value});
  $('#b_prods').addEventListener('click',e=>{const i=e.target.dataset.prm;if(i!=null){prods.splice(i,1);drawP()}});
  drawF();drawP();
  $('#b_seg').addEventListener('click',e=>{const t=e.target.dataset.ty;if(!t)return;type=t;$('#b_seg').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.ty===t));drawF();drawP()});
  $('#cx').onclick=close;
  delBtn('achats',a.id,'Achat supprimé');
  $('#fBuy').addEventListener('submit',async e=>{e.preventDefault();const ok=$('#b_ok');ok.disabled=true;
    const g=id=>{const el=$(id);return el?num(el.value):0};
    const body={type,date:$('#b_d').value,fournisseur:$('#b_f').value.trim(),libelle:$('#b_l').value.trim(),ht:g('#b_ht'),tva:type==='import'?0:g('#b_tv'),droits:type==='import'?g('#b_dr'):0,base:type==='import'?g('#b_ba'):0,tvaImport:type==='import'?g('#b_ti'):0,justif:a.justif||null,produits:type==='frais'?[]:prods.filter(l=>l.pid&&num(l.qte)>0).map(l=>({pid:l.pid,qte:num(l.qte),montant:num(l.montant)}))};
    const file=$('#b_j')&&$('#b_j').files[0];
    if(file&&assets){ok.textContent='Envoi du justificatif…';try{const r=await assets.upload(file);body.justif={id:r.id,name:file.name}}catch(err){toast(err&&err.message?err.message:'Le justificatif n\'a pas pu être envoyé');ok.disabled=false;ok.textContent='Réessayer';return}}
    const done=n?await safe(()=>db.collection('achats').add(body)):await safe(()=>db.doc('achats/'+a.id).set(body));
    if(done){close();toast(n?'Achat ajouté':'Achat enregistré')}else{ok.disabled=false}});
}

/* ---------- data ---------- */
async function safe(fn,tries=3){if(!db){toast('Les données ne sont pas disponibles ici');return false}try{return (await fn())||true}catch(e){if(tries>1&&e&&['resource_exhausted','unavailable'].includes(e.code)){await new Promise(r=>setTimeout(r,800+Math.random()*1200));return safe(fn,tries-1)}toast(e&&e.code==='invalid_argument'?'Tu n\'as pas le droit de modifier ces données':e&&e.code==='quota_exceeded'?'Stockage plein : supprime d\'anciennes lignes':'Enregistrement impossible ('+((e&&(e.message||e.code))||'erreur inconnue')+'). Réessaie ou recharge la page.');console.error(e);return false}}
function parseCsv(text){
  text=text.replace(/^﻿/,'');const first=text.split(/\r?\n/).find(l=>l.trim())||'';
  const sep=[';',',','\t'].sort((a,b)=>first.split(b).length-first.split(a).length)[0];
  const rows=[];let row=[],cur='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'){if(text[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}else if(c==='"')q=true;else if(c===sep){row.push(cur);cur=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cur);rows.push(row);row=[];cur=''}else cur+=c}
  if(cur||row.length){row.push(cur);rows.push(row)}
  const hi=rows.findIndex(r=>r.some(c=>/date/i.test(c))&&r.some(c=>/libell|montant|d[ée]bit|cr[ée]dit|description|amount/i.test(c)));
  if(hi<0)return null;const H=rows[hi].map(c=>c.trim().toLowerCase());
  const fi=re=>H.findIndex(h=>re.test(h));
  const iD=fi(/date.*op|^date/),iL=fi(/libell|description|intitul|d[ée]tail|contrepartie|b[ée]n[ée]ficiaire|tiers|^nom|label/),iM=fi(/montant|^amount/),iDb=fi(/d[ée]bit/),iCr=fi(/cr[ée]dit/);
  const out=[];
  rows.slice(hi+1).forEach(r=>{const ds=(r[iD]||'').trim();let m=ds.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/),d;if(m){const y=m[3].length===2?'20'+m[3]:m[3];d=y+'-'+pad(m[2])+'-'+pad(m[1])}else if(/^\d{4}-\d{2}-\d{2}/.test(ds))d=ds.slice(0,10);else return;
    let amt=iM>=0?num(r[iM]):(num(r[iCr])-Math.abs(num(r[iDb])));if(!amt)return;
    out.push({date:d,libelle:(r[iL]||'').trim().replace(/\s+/g,' '),montant:r2(amt)})});
  return out;
}
const hash=s=>{let h=5381;for(const c of s)h=(h*33^c.charCodeAt(0))>>>0;return h.toString(36)};
let importing=false;
async function importLines(L){
  if(importing){toast('Un import est déjà en cours, patiente.');return}
  importing=true;const inp=$('#csv');inp.disabled=true;
  try{
    const have=new Set(S.bank.map(b=>b.id));const seen={};const todo=[];
    for(const l of L){const base=l.date+'|'+l.montant+'|'+l.libelle;seen[base]=(seen[base]||0)+1;const id='b'+hash(base+'#'+seen[base]);if(!have.has(id)){have.add(id);todo.push({id,l})}}
    let add=0,fail=false;
    for(let i=0;i<todo.length&&!fail;i+=10){
      const res=await Promise.all(todo.slice(i,i+10).map(t=>safe(()=>db.doc('banque/'+t.id).set({...t.l,lien:null}))));
      add+=res.filter(Boolean).length;if(res.some(r=>!r))fail=true;
      if(todo.length>20)toast('Import en cours… '+add+' / '+todo.length);
    }
    const dup=L.length-todo.length;
    toast(add+' ligne'+(add>1?'s':'')+' ajoutée'+(add>1?'s':'')+(dup?' · '+dup+' déjà présente'+(dup>1?'s':''):'')+(fail?' · import interrompu, relance-le':''));
  }finally{importing=false;inp.disabled=false}
}
let pdfLib=null;
const PDFJS='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const addScript=src=>new Promise((ok,ko)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>ko(new Error('lecteur PDF non chargé, vérifie ta connexion'));document.head.appendChild(s)});
function loadPdfJs(){if(pdfLib)return pdfLib;pdfLib=(async()=>{await addScript(PDFJS+'pdf.min.js');await addScript(PDFJS+'pdf.worker.min.js');window.pdfjsLib.GlobalWorkerOptions.workerSrc=PDFJS+'pdf.worker.min.js';return window.pdfjsLib})();pdfLib.catch(()=>{pdfLib=null});return pdfLib}
async function parsePdf(buf){
  const lib=await loadPdfJs();const doc=await lib.getDocument({data:buf}).promise;
  const AMT=/^[-+]?\d{1,3}(?:[ .  ]\d{3})*,\d{2}$|^[-+]?\d+,\d{2}$/;
  const out=[];let allText='';let colD=null,colC=null;
  for(let pn=1;pn<=doc.numPages;pn++){
    const pg=await doc.getPage(pn);const tc=await pg.getTextContent();
    const rows=[];tc.items.forEach(it=>{const t=it.str.trim();if(!t)return;const x=it.transform[4],y=Math.round(it.transform[5]);let r=rows.find(r=>Math.abs(r.y-y)<=3);if(!r){r={y,items:[]};rows.push(r)}r.items.push({t,x,w:it.width||0})});
    rows.sort((a,b)=>b.y-a.y);
    for(const r of rows){
      r.items.sort((a,b)=>a.x-b.x);const line=r.items.map(i=>i.t).join(' ');allText+=line+'\n';
      r.items.forEach(i=>{if(/^d[ée]bits?\b/i.test(i.t))colD=i.x+i.w/2;if(/^cr[ée]dits?\b/i.test(i.t))colC=i.x+i.w/2});
      const dm=line.match(/^(\d{2})[\/.](\d{2})(?:[\/.](\d{2,4}))?\b/);
      const amts=[];
      r.items.forEach(i=>{const t=i.t.replace(/\s*(€|EUR)$/i,'');if(AMT.test(t))amts.push({v:t,x:i.x+i.w/2})});
      if(!amts.length){const ms=line.match(/[-+]?\d{1,3}(?:[ .]\d{3})*,\d{2}/g);if(ms&&dm)ms.forEach(v=>amts.push({v,x:null}))}
      if(dm&&amts.length&&!/solde|total|ancien|nouveau|report/i.test(line)){
        const a=amts[amts.length-1];let v=num(a.v);let sens=null;
        if(/^-/.test(a.v))sens='D';else if(/^\+/.test(a.v))sens='C';
        else if(a.x!=null&&colD!=null&&colC!=null)sens=Math.abs(a.x-colD)<Math.abs(a.x-colC)?'D':'C';
        let lib=line.slice(dm[0].length).replace(/[-+]?\d{1,3}(?:[ .  ]\d{3})*,\d{2}\s*(€|EUR)?/g,'').replace(/^\s*\d{2}[\/.]\d{2}(?:[\/.]\d{2,4})?\s*/,'').replace(/\s+/g,' ').trim();
        out.push({d:dm[1],m:dm[2],y:dm[3]||'',libelle:lib,montant:Math.abs(v),sens,ok:true});
      }else if(out.length&&!dm&&!amts.length&&line.length<80&&!/page|solde|total|d[ée]bit|cr[ée]dit/i.test(line)){const p=out[out.length-1];if(p.libelle.length<120)p.libelle=(p.libelle+' '+line).trim()}
    }
  }
  const ys={};(allText.match(/\b20\d{2}\b/g)||[]).forEach(y=>ys[y]=(ys[y]||0)+1);
  const yDef=Object.keys(ys).sort((a,b)=>ys[b]-ys[a])[0]||String(S.Y);
  return out.map(o=>({...o,date:(o.y?(o.y.length===2?'20'+o.y:o.y):yDef)+'-'+o.m+'-'+o.d}));
}
function pdfPreview(L,name){
  open(`<h2>Relevé PDF : ${esc(name)}</h2><p class="hint">${L.length} opération${L.length>1?'s':''} trouvée${L.length>1?'s':''}. Vérifie surtout le sens (dépense ou rentrée) et décoche ce qui n'est pas une opération.</p>
  <div class="scroll" style="max-height:55vh;overflow:auto"><table><thead><tr><th></th><th>Date</th><th>Libellé</th><th class="r">Montant</th><th>Sens</th></tr></thead><tbody>${L.map((l,i)=>`<tr><td><input type="checkbox" data-pk="${i}" ${l.ok?'checked':''} style="width:auto;margin:0"></td><td style="white-space:nowrap">${esc(frDate(l.date))}</td><td>${esc(l.libelle)}</td><td class="r">${esc(eur(l.montant))}</td><td><select data-ps="${i}" style="margin:0;width:auto;${l.sens?'':'border-color:var(--red)'}"><option value="">À choisir</option><option value="D"${l.sens==='D'?' selected':''}>Dépense</option><option value="C"${l.sens==='C'?' selected':''}>Rentrée</option></select></td></tr>`).join('')}</tbody></table></div>
  <p class="hint bad" id="pp_msg"></p><div style="display:flex;gap:10px;margin-top:12px"><button class="btn" id="pp_ok">Importer</button><button class="btn g" id="cx">Annuler</button></div>`);
  $('#cx').onclick=close;
  $('#pp_ok').onclick=async()=>{const rows=[];let miss=0;
    L.forEach((l,i)=>{if(!$(`[data-pk="${i}"]`).checked)return;const s=$(`[data-ps="${i}"]`).value;if(!s){miss++;return}rows.push({date:l.date,libelle:l.libelle,montant:r2(s==='D'?-l.montant:l.montant)})});
    if(miss){$('#pp_msg').textContent=miss+' ligne'+(miss>1?'s':'')+' sans sens : choisis « Dépense » ou « Rentrée », ou décoche-les.';return}
    $('#pp_ok').disabled=true;close();await importLines(rows)};
}
$('#csv').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  const buf=await f.arrayBuffer();
  if(/\.pdf$/i.test(f.name)||f.type==='application/pdf'){
    toast('Lecture du relevé PDF…');let L;
    try{L=await parsePdf(buf)}catch(err){toast('Impossible de lire ce PDF ('+(err.message||'erreur')+'). Essaie le CSV de ta banque.');return}
    if(!L.length){toast('Aucune opération trouvée dans ce PDF. S\'il s\'agit d\'un scan, prends plutôt le CSV de ta banque.');return}
    pdfPreview(L,f.name);return}
  let txt=new TextDecoder('utf-8').decode(buf);if(txt.includes(String.fromCharCode(65533)))txt=new TextDecoder('windows-1252').decode(buf);
  const L=parseCsv(txt);if(!L||!L.length){toast('Format non reconnu : il faut des colonnes Date, Libellé et Montant (ou Débit / Crédit)');return}
  await importLines(L);
});

/* ---------- SIRET ---------- */
const FORMES={'5710':'SAS','5720':'SASU','5499':'SARL','5498':'EURL','5599':'SA','5505':'SA','5485':'SARL','6540':'SCI','1000':'Entrepreneur individuel','5202':'SNC'};
function parseEnt(j,q){
  const e=(j.results||[]).find(x=>x.siren===q.slice(0,9));if(!e)return null;
  const et=(q.length===14&&(e.matching_etablissements||[]).find(x=>x.siret===q))||e.siege||{};
  let adr=String(et.adresse||'');if(et.code_postal)adr=adr.split(' '+et.code_postal)[0];
  const tv=(e.tva&&typeof e.tva==='object'&&(e.tva.tva_intracommunautaire||e.tva.numero))||('FR'+String((12+3*(Number(e.siren)%97))%97).padStart(2,'0')+e.siren);
  return{nom:e.nom_raison_sociale||e.nom_complet||'',siren:e.siren,siret:et.siret||'',adresse:adr.trim(),ville:[et.code_postal,et.libelle_commune].filter(Boolean).join(' '),tva:String(tv),forme:FORMES[e.nature_juridique]||'',rcs:et.libelle_commune||'',naf:et.activite_principale||e.activite_principale||'',idcc:[...new Set([...(et.liste_idcc||[]),...((e.complements||{}).liste_idcc||[])])],creation:e.date_creation||'',ferme:et.etat_administratif==='F'||e.etat_administratif==='C'};
}
async function lookup(v,msg,btn,fill){
  const q=String(v||'').replace(/\D/g,'');
  if(q.length!==9&&q.length!==14){msg.textContent='Tape un SIREN (9 chiffres) ou un SIRET (14 chiffres).';msg.className='hint bad';return}
  btn.disabled=true;msg.className='hint';msg.textContent='Recherche dans l\'annuaire des entreprises…';
  const done=e=>{fill(e);msg.className='hint';msg.textContent='Rempli d\'après le registre officiel des entreprises (Insee et registre du commerce)'+(e.ferme?' · attention : établissement fermé':'')+'. Vérifie avant d\'enregistrer. ';
    const sir=q.slice(0,9);const a=document.createElement('a');a.href='https://www.infogreffe.fr/recherche-entreprise-dirigeant/recherche-avancee';a.target='_blank';a.rel='noopener';a.textContent='Vérifier sur Infogreffe (SIREN '+sir+' copié)';a.onclick=()=>{try{navigator.clipboard.writeText(sir)}catch(x){}};msg.appendChild(a)};
  const fail=t=>{msg.className='hint bad';msg.textContent=t};
  let why='';
  try{const r=await fetch('/api/entreprise?q='+q,{credentials:'same-origin'});const j=await r.json().catch(()=>null);
    if(r.ok&&j&&j.nom!==undefined){done(j);btn.disabled=false;return}
    if(j&&j.error==='not_found'){fail(j.message);btn.disabled=false;return}
    why='serveur '+r.status+(j&&j.message?' : '+j.message:'');
  }catch(e){why='serveur injoignable'}
  try{const r=await fetch('https://recherche-entreprises.api.gouv.fr/search?per_page=1&q='+q,{headers:{Accept:'application/json'}});
    if(!r.ok)throw new Error('annuaire '+r.status);
    const e=parseEnt(await r.json(),q);
    if(e)done(e);else fail('Aucune entreprise trouvée avec ce numéro (ou ses informations ne sont pas publiques).');
  }catch(e){fail('Recherche impossible ('+why+' ; '+(e.message||'annuaire injoignable')+').')}
  finally{btn.disabled=false}
}
$('#c_fill').onclick=()=>lookup($('#c_find').value,$('#c_msg'),$('#c_fill'),e=>{$('#c_nom').value=e.nom;$('#c_adr').value=e.adresse;$('#c_ville').value=e.ville;$('#c_siret').value=e.siret||e.siren;$('#c_tvai').value=e.tva;if(e.forme&&!$('#c_forme').value)$('#c_forme').value=e.forme;if(e.rcs&&!$('#c_rcs').value)$('#c_rcs').value=e.rcs;if(e.naf)$('#c_naf').value=e.naf;S.cfg.idcc=e.idcc||[];if(e.creation)S.cfg.creation=S.cfg.creation||e.creation;if(e.dirigeant)S.cfg.dirigeant=S.cfg.dirigeant||e.dirigeant;const F=ccnFor(e.naf,e.idcc);if(F.ids.length&&!$('#c_conv').value)$('#c_conv').value=F.ids.map(i=>CCN[i].nom).join(' / ')+' (IDCC '+F.ids.join(', ')+')';renderCcn()});
$('#c_find').addEventListener('input',e=>{if(e.target.value.replace(/\D/g,'').length===14)$('#c_fill').click()});
$('#c_find').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#c_fill').click()}});

