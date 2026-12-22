/* ---------- code APE → convention collective, taux de prévoyance et organismes ---------- */
const CCN={
  '573':{nom:'Commerces de gros',bro:'3044',nc:[0.248,0.372,'0,62 % du salaire brut (60 % employeur, 40 % salarié), régime non-cadres en vigueur depuis le 1er juillet 2024'],ca:[0,1.5,'1,50 % de la tranche 1, à la charge de l\'employeur'],prevOrg:'AG2R Prévoyance ou Malakoff Humanis (assureurs recommandés par la branche ; tu peux choisir un autre assureur)',retraite:'',cp:''},
  '1596':{nom:'Bâtiment, ouvriers (entreprises jusqu\'à 10 salariés)',bro:'3193',nc:[0.87,1.72,'2,59 % du salaire (1,72 % employeur, 0,87 % salarié), régime RNPO'],ca:null,prevOrg:'PRO BTP (BTP-Prévoyance)',retraite:'PRO BTP',cp:'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire'},
  '1597':{nom:'Bâtiment, ouvriers (entreprises de plus de 10 salariés)',bro:'3258',nc:[0.87,1.72,'2,59 % du salaire (1,72 % employeur, 0,87 % salarié), régime RNPO'],ca:null,prevOrg:'PRO BTP (BTP-Prévoyance)',retraite:'PRO BTP',cp:'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire'},
  '2609':{nom:'Bâtiment, ETAM',bro:'3002',nc:[0.60,1.25,'1,85 % du salaire (1,25 % employeur, 0,60 % salarié), régime RNPE'],ca:null,prevOrg:'PRO BTP (BTP-Prévoyance)',retraite:'PRO BTP',cp:'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire'},
  '2420':{nom:'Bâtiment, cadres',bro:'3018',nc:null,ca:[0,1.5,'1,50 % de la tranche 1 au minimum, à la charge de l\'employeur'],prevOrg:'PRO BTP (BTP-Prévoyance)',retraite:'PRO BTP',cp:'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire'}};
function ccnFor(naf,idcc){
  const ids=(idcc||[]).map(x=>String(+x)).filter(x=>CCN[x]);if(ids.length)return{ids,sure:true};
  const n=String(naf||'').replace(/\./g,'').toUpperCase();
  if(/^46/.test(n))return{ids:['573'],sure:false};
  if(/^(41|43)/.test(n))return{ids:[S.sal.length>10?'1597':'1596','2609','2420'],sure:false};
  if(/^42/.test(n))return{ids:[],sure:false,tp:true};
  return{ids:[],sure:false}}
function renderCcn(){
  const box=$('#ccnBox');if(!box)return;const naf=$('#c_naf').value.trim(),F=ccnFor(naf,S.cfg.idcc);
  if(!naf){box.innerHTML='';return}
  const main=F.ids.map(id=>CCN[id]);const ag='La retraite complémentaire Agirc-Arrco a les mêmes taux pour toutes les entreprises (tranche 1 : 7,87 %, tranche 2 : 21,59 %, déjà réglés dans la paie).';
  if(!main.length){box.innerHTML=`<div class="box" style="margin:6px 0 14px"><b>Code APE ${esc(naf)}</b><p class="hint" style="margin:6px 0 0">${F.tp?'Travaux publics : retraite et prévoyance chez PRO BTP, congés payés à la caisse CIBTP. ':''}Je ne connais pas les taux de prévoyance de ta convention collective : indique-les dans la fiche de chaque salarié. ${esc(ag)}</p></div>`;return}
  const c0=main[0];
  box.innerHTML=`<div class="box" style="margin:6px 0 14px;border-left:4px solid var(--ok,#2bb673)"><b>Code APE ${esc(naf)} : convention collective ${F.sure?'':'probable '}${main.map(c=>esc(c.nom)+' (IDCC '+esc(Object.keys(CCN).find(k=>CCN[k]===c))+')').join(', ')}</b>
   <ul style="margin:8px 0;padding-left:20px">${main.map(c=>`${c.nc?`<li>Prévoyance ${main.length>1?esc(c.nom.split(', ')[1]||'')+' ':'non-cadres '}: ${esc(c.nc[2])}</li>`:''}${c.ca&&main.length===1?`<li>Prévoyance cadres : ${esc(c.ca[2])}</li>`:c.ca?`<li>Prévoyance cadres : ${esc(c.ca[2])}</li>`:''}`).join('')}
   <li>Organisme de prévoyance proposé : ${esc(c0.prevOrg)}</li>${c0.retraite?`<li>Retraite complémentaire : ${esc(c0.retraite)}</li>`:`<li>${esc(ag)} Ta caisse est celle qui t'a été attribuée par l'Agirc-Arrco.</li>`}${c0.cp?`<li>${esc(c0.cp)}</li>`:''}</ul>
   ${F.sure?'':'<p class="hint" style="margin:0 0 8px">Le code APE ne suffit pas toujours : la convention qui s\'applique dépend de ton activité principale réelle. Vérifie-la avec ton expert-comptable.</p>'}
   <button class="btn s" type="button" id="ccnApply">Appliquer ces taux à mes salariés et ces organismes</button></div>`;
  $('#ccnApply').onclick=async()=>{const nc=main.find(c=>c.nc),ca=main.find(c=>c.ca);let n=0;
    for(const s of S.sal){const r=(s.statut==='cadre'?(ca&&ca.ca):(nc&&nc.nc));if(!r)continue;const{id,...old}=s;if(await safe(()=>db.doc('salaries/'+id).set({...old,prevSalPct:r[0],prevPatPct:r[1],prevSal:0,prevPat:0})))n++}
    const soc={...(S.soc||{})};if(!soc.prevoyance)soc.prevoyance=c0.prevOrg;if(c0.retraite&&!soc.retraite)soc.retraite=c0.retraite;if(c0.cp)soc.btp='oui';await safe(()=>db.doc('config/social').set(soc));
    const conv=main.map(c=>c.nom).join(' / ')+' (IDCC '+F.ids.join(', ')+')';$('#c_conv').value=conv;await safe(()=>db.doc('config/societe').set({...S.cfg,convention:conv,naf,prevNc:nc?nc.nc.slice(0,2):null,prevCa:ca?ca.ca.slice(0,2):null}));
    toast('Taux appliqués à '+n+' salarié'+(n>1?'s':'')+' et organismes proposés dans Social')};
}
/* ---------- Documents : dossier permanent, attestations, dates d'expiration ---------- */
const DOC_CAT=[
 ['juridique','Juridique et dossier permanent',[['kbis','Extrait Kbis',3,'Les banques, les clients et les marchés publics demandent un Kbis de moins de 3 mois.'],['statuts','Statuts à jour',0],['pv','Procès-verbal d\'assemblée',0],['rbe','Registre des bénéficiaires effectifs',0],['id','Pièce d\'identité du dirigeant',0,'Indique la date de fin de validité inscrite sur la pièce.'],['avis_insee','Avis de situation Insee',0]]],
 ['attestations','Attestations',[['urssaf','Attestation de vigilance URSSAF',6,'Valable 6 mois. À demander sur urssaf.fr, demandée par tes clients pour tout contrat de 5 000 € ou plus.'],['fiscale','Attestation de régularité fiscale',12,'À demander dans ton espace professionnel sur impots.gouv.fr.'],['lnte','Liste des salariés étrangers soumis à autorisation de travail',6,'Demandée avec l\'attestation URSSAF pour les contrats de sous-traitance et les marchés publics.'],['rcpro','Attestation d\'assurance responsabilité civile professionnelle',12,'Valable jusqu\'à la date de fin indiquée par l\'assureur.'],['decennale','Attestation d\'assurance décennale',12,'Obligatoire si tu fais des travaux de construction (pose de sprinklers comprise).'],['cibtp','Attestation de la caisse de congés payés du BTP (CIBTP)',3],['certif','Certification ou qualification (APSAD, Qualibat…)',12],['autre_att','Autre attestation',12]]],
 ['immobilier','Locaux',[['bail','Bail commercial',108,'Durée de 9 ans en principe, avec une possibilité de sortie tous les 3 ans.'],['edl','État des lieux',0],['assur_loc','Attestation d\'assurance des locaux',12]]],
 ['social','Social',[['duerp','Document unique d\'évaluation des risques (DUERP)',12,'À mettre à jour au moins une fois par an dans les entreprises de 11 salariés et plus, et à chaque changement important.'],['ri','Règlement intérieur',0],['mutuelle','Contrat de mutuelle d\'entreprise',0],['prev','Contrat de prévoyance',0]]],
 ['banque','Banque et finances',[['rib','RIB',0],['pret','Contrat de prêt',0],['liasse','Liasse fiscale et comptes annuels',0]]],
 ['autres','Autres documents',[['contrat','Contrat',0],['divers','Document divers',0]]]];
const DOC_T={};DOC_CAT.forEach(([c,,L])=>L.forEach(([k,l,m,h])=>DOC_T[k]={c,l,m,h}));
const DOC_ESS=['kbis','urssaf','rcpro','statuts'];
const addM=(d,m)=>{const[y,mo,da]=d.split('-').map(Number);return new Date(Date.UTC(y,mo-1+m,da)).toISOString().slice(0,10)};
function docState(d){if(!d.expire)return{k:'none',t:'Sans date de fin',cls:''};const n=Math.round((Date.parse(d.expire)-Date.parse(today()))/864e5);if(n<0)return{k:'exp',t:'Expiré depuis le '+frDate(d.expire),cls:'no',n};if(n<=30)return{k:'soon',t:'Expire dans '+n+' j ('+frDate(d.expire)+')',cls:'no',n};return{k:'ok',t:'Valable jusqu\'au '+frDate(d.expire),cls:'ok',n}}
const docCur=()=>S.docs.filter(d=>!d.archive);
function docAlerts(){const C=docCur(),A=[];C.forEach(d=>{const s=docState(d);if(s.k==='exp'||s.k==='soon')A.push({d,s})});
  const miss=DOC_ESS.filter(k=>!C.some(d=>d.type===k)&&!(k==='decennale'));return{A:A.sort((a,b)=>a.s.n-b.s.n),miss}}
function renderDocs(){
  const box=$('#docList');if(!box)return;const C=docCur(),{A,miss}=docAlerts();
  $('#docAlert').innerHTML=(A.length||miss.length)?`<div class="box" style="border-left:4px solid #d64541"><h3 style="margin:0 0 8px">À mettre à jour</h3><ul style="margin:0;padding-left:20px">${A.map(({d,s})=>`<li><b>${esc(d.nom)}</b> : ${esc(s.t)}. <a href="#" data-dnew="${esc(d.id)}">Ajouter la nouvelle version</a></li>`).join('')}${miss.map(k=>`<li>${esc(DOC_T[k].l)} : pas encore déposé. <a href="#" data-dadd="${esc(k)}">L'ajouter</a></li>`).join('')}</ul></div>`:'<div class="box" style="border-left:4px solid #2bb673"><b>Tous tes documents sont à jour.</b></div>';
  box.innerHTML=DOC_CAT.map(([c,lab])=>{const L=C.filter(d=>(DOC_T[d.type]||{c:'autres'}).c===c).sort((a,b)=>String(a.nom).localeCompare(String(b.nom),'fr'));if(!L.length)return'';
    return`<h3 style="margin-top:24px">${esc(lab)}</h3><div class="scroll"><table class="stack"><thead><tr><th>Document</th><th>Date</th><th>Validité</th><th>Versions</th><th></th></tr></thead><tbody>${L.map(d=>{const s=docState(d),old=S.docs.filter(x=>x.archive&&x.lignee===(d.lignee||d.id));
      return`<tr><td data-l="Document"><a href="/_blob/${encodeURIComponent(d.fichier.id)}" target="_blank" rel="noopener"><b>${esc(d.nom)}</b></a><div style="font-size:12px;color:var(--mut)">${esc(d.fichier.name||'')}${d.note?' · '+esc(d.note):''}</div></td><td data-l="Date">${esc(frDate(d.dateDoc)||'—')}</td><td data-l="Validité"><span class="tag ${s.cls}">${esc(s.t)}</span></td><td data-l="Versions">${old.length?`<details><summary>${old.length} ancienne${old.length>1?'s':''}</summary>${old.sort((a,b)=>String(b.dateDoc).localeCompare(String(a.dateDoc))).map(o=>`<div><a href="/_blob/${encodeURIComponent(o.fichier.id)}" target="_blank" rel="noopener">${esc(frDate(o.dateDoc)||o.fichier.name)}</a></div>`).join('')}</details>`:'—'}</td>
      <td class="acts"><button class="btn s" data-dnew="${esc(d.id)}">Nouvelle version</button><button class="btn g s" data-dedit="${esc(d.id)}">Modifier</button></td></tr>`}).join('')}</tbody></table></div>`}).join('')||'<div class="empty"><strong>Aucun document</strong>Dépose ton Kbis, tes attestations, ton bail… Ils seront rangés par catégorie et tu seras prévenu avant leur expiration.</div>';
  $('#docCount').textContent=C.length+' document'+(C.length>1?'s':'')+' à jour'+(S.docs.length>C.length?' · '+(S.docs.length-C.length)+' ancienne'+(S.docs.length-C.length>1?'s':'')+' version'+(S.docs.length-C.length>1?'s':'')+' gardée'+(S.docs.length-C.length>1?'s':''):'');
}
function docForm(opt){opt=opt||{};const prev=opt.replace?S.docs.find(d=>d.id===opt.replace):null,ed=opt.edit?S.docs.find(d=>d.id===opt.edit):null,base=ed||prev||{};const t0=base.type||opt.type||'kbis';
  open(`<h2>${ed?'Modifier le document':prev?'Nouvelle version : '+esc(prev.nom):'Ajouter un document'}</h2><form id="fDoc">
  <label>Type de document<select id="d_t">${DOC_CAT.map(([c,lab,L])=>`<optgroup label="${esc(lab)}">${L.map(([k,l])=>`<option value="${k}"${k===t0?' selected':''}>${esc(l)}</option>`).join('')}</optgroup>`).join('')}</select></label>
  <label>Nom affiché<input id="d_n" required value="${esc(base.nom||DOC_T[t0].l)}"></label>
  ${ed?'':`<label>Fichier (PDF ou photo)<input id="d_f" type="file" accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" required></label>`}
  <div class="g2"><label>Date du document<input id="d_d" type="date" value="${esc(ed?ed.dateDoc||'':today())}"></label><label>Valable jusqu'au<input id="d_e" type="date" value="${esc(ed?ed.expire||'':'')}"></label></div>
  <p class="hint" id="d_h"></p><label>Note (facultatif)<input id="d_no" value="${esc(ed?ed.note||'':'')}"></label>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div>${ed?'<button class="btn g" type="button" id="d_del">Supprimer</button>':''}</div></form>`);
  const hint=(auto)=>{const T=DOC_T[$('#d_t').value];$('#d_h').textContent=(T.h||'')+(T.m&&auto?' Date de fin proposée : '+T.m+' mois après la date du document, modifiable.':'');if(auto&&!ed){$('#d_e').value=T.m&&$('#d_d').value?addM($('#d_d').value,T.m):''}};
  $('#d_t').addEventListener('change',()=>{const T=DOC_T[$('#d_t').value];if(!ed&&!prev)$('#d_n').value=T.l;hint(true)});$('#d_d').addEventListener('change',()=>hint(true));hint(!ed);
  $('#cx').onclick=close;
  if(ed)$('#d_del').onclick=async()=>{if(await safe(()=>db.doc('documents/'+ed.id).delete())){close();toast('Document supprimé')}};
  $('#fDoc').addEventListener('submit',async e=>{e.preventDefault();const b={type:$('#d_t').value,nom:$('#d_n').value.trim(),dateDoc:$('#d_d').value,expire:$('#d_e').value,note:$('#d_no').value.trim()};
    if(ed){if(await safe(()=>db.doc('documents/'+ed.id).set({...ed,...b,id:undefined})))close();return}
    const f=$('#d_f').files[0];if(!f||!assets){toast('Choisis un fichier');return}const btn=e.submitter||$('#fDoc button[type=submit]');btn.disabled=true;btn.textContent='Envoi…';
    let up;try{up=await assets.upload(f)}catch(err){toast((err&&err.message)||'Envoi impossible');btn.disabled=false;btn.textContent='Enregistrer';return}
    b.fichier={id:up.id,name:f.name,type:f.type||'',size:f.size};b.ajoute=new Date().toISOString();b.archive=false;
    if(prev){b.lignee=prev.lignee||prev.id;const{id,...old}=prev;await safe(()=>db.doc('documents/'+prev.id).set({...old,archive:true,lignee:b.lignee,remplaceLe:today()}))}
    if(await safe(()=>db.collection('documents').add(b))){close();toast(prev?'Nouvelle version enregistrée, l\'ancienne est gardée':'Document ajouté')}});
}
/* zip sans compression, pour tout télécharger d'un coup */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=u=>{let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC[(c^u[i])&0xFF]^(c>>>8);return(c^0xFFFFFFFF)>>>0};
function makeZip(files){const enc=new TextEncoder(),parts=[],cen=[];let off=0;const now=new Date(),dt=((now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1)),dd=(((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate());
  files.forEach(({name,data})=>{const nm=enc.encode(name),crc=crc32(data),h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,0,true);h.setUint16(10,dt,true);h.setUint16(12,dd,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,nm.length,true);h.setUint16(28,0,true);
    parts.push(new Uint8Array(h.buffer),nm,data);const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(10,0,true);c.setUint16(12,dt,true);c.setUint16(14,dd,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);cen.push(new Uint8Array(c.buffer),nm);off+=30+nm.length+data.length});
  const cs=cen.reduce((s,a)=>s+a.length,0),e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cs,true);e.setUint32(16,off,true);
  const all=[...parts,...cen,new Uint8Array(e.buffer)],out=new Uint8Array(all.reduce((s,a)=>s+a.length,0));let p=0;all.forEach(a=>{out.set(a,p);p+=a.length});return out}
async function docZip(mode){
  let L=mode==='att'?docCur().filter(d=>(DOC_T[d.type]||{}).c==='attestations'&&docState(d).k!=='exp'):mode==='tout'?S.docs:docCur();
  if(!L.length){toast(mode==='att'?'Aucune attestation à jour à télécharger':'Aucun document');return}
  toast('Préparation de '+L.length+' fichier'+(L.length>1?'s':'')+'…');const used=new Set(),F=[];
  const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9 ._-]+/g,' ').replace(/\s+/g,' ').trim();
  for(const d of L){try{const r=await fetch('/_blob/'+encodeURIComponent(d.fichier.id),{credentials:'same-origin'});if(!r.ok)throw 0;const data=new Uint8Array(await r.arrayBuffer());
    const cat=(DOC_CAT.find(c=>c[0]===(DOC_T[d.type]||{c:'autres'}).c)||DOC_CAT[5])[1];const ext=(String(d.fichier.name).match(/\.[a-z0-9]{2,5}$/i)||[''])[0];
    let nm=(mode==='att'?'':clean(cat)+'/')+(d.archive?'Anciennes versions/':'')+clean(d.nom)+(d.dateDoc?' '+d.dateDoc:'')+ext;let k=2;while(used.has(nm))nm=nm.replace(/(\.[^.]*)?$/,' ('+(k++)+')$1');used.add(nm);F.push({name:nm,data})}catch(e){}}
  if(!F.length){toast('Les fichiers n\'ont pas pu être lus');return}
  const co=clean(S.cfg.nom||'societe');save((mode==='att'?'Attestations a jour ':'Dossier permanent ')+co+' '+today()+'.zip',makeZip(F).buffer);
}
