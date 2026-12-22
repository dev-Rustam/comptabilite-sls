/* ---------- immobilisations, amortissements et écritures d'inventaire de fin d'année ---------- */
const IMMO_CPT=[['2183','Matériel de bureau et informatique',3],['2182','Matériel de transport',5],['2154','Matériel industriel',5],['2155','Outillage industriel',5],['2181','Installations générales, agencements',10],['2184','Mobilier',10],['2135','Agencements des constructions',10],['205','Logiciels, licences, marques',3],['207','Fonds commercial (non amorti)',0],['211','Terrains (non amortis)',0],['213','Constructions',25],['275','Dépôts et cautionnements versés (non amortis)',0]];
const immoLab=c=>(IMMO_CPT.find(x=>x[0]===c)||[c,(PCG[c]||c)])[1];
const amortAcc=c=>c.startsWith('20')?'280'+c.slice(2):'28'+c.slice(1);   // 2183 → 28183, 205 → 2805
const dotAcc=c=>c.startsWith('20')?'68111':'68112';
const amortissable=im=>num(im.duree)>0&&!/^(207|211|27)/.test(im.compte);
const d360=(a,b)=>{const[y1,m1,d1]=a.split('-').map(Number),[y2,m2,d2]=b.split('-').map(Number);return(y2-y1)*360+(m2-m1)*30+(Math.min(d2,30)-Math.min(d1,30))+1};
const coefDeg=n=>n<=4?1.25:n<=6?1.75:2.25;
/* plan d'amortissement : une ligne par exercice */
function plan(im){
  const base=num(im.valeur),n=num(im.duree);if(!base||!amortissable(im))return[];
  const start=im.dateService||im.dateAcq,y0=+start.slice(0,4),out=[];let cum=0;
  const fin=im.sortie&&im.sortie.date?im.sortie.date:null;
  if(im.mode==='degressif'){const t=coefDeg(n)/n;let vnc=base,k=0;const m0=+start.slice(5,7);
    for(let y=y0;vnc>0.005&&k<60;y++,k++){const mThis=y===y0?13-m0:12,elapsed=y===y0?0:(13-m0)+(y-y0-1)*12,left=(n*12-elapsed)/12;let dot=vnc*t*mThis/12;const lin=left<=1?vnc:vnc/left*mThis/12;if(lin>dot)dot=lin;dot=Math.min(r2(dot),r2(vnc));
      if(fin&&+fin.slice(0,4)===y){dot=r2(dot*((+fin.slice(5,7))/12))}cum=r2(cum+dot);vnc=r2(base-cum);out.push({y,base,dot,cum,vnc});if(fin&&+fin.slice(0,4)<=y)break}
    return out}
  const ann=base/n;
  for(let y=y0;cum<base-0.005&&y<y0+n+2;y++){const from=y===y0?start:y+'-01-01',to=fin&&+fin.slice(0,4)===y?fin:y+'-12-31';let dot=r2(ann*d360(from,to)/360);dot=Math.min(dot,r2(base-cum));
    cum=r2(cum+dot);out.push({y,base,dot,cum,vnc:r2(base-cum)});if(fin&&+fin.slice(0,4)<=y)break}
  return out}
/* écritures : acquisition hors banque, dotations, cessions, inventaire */
function odEntries(f,P){
  const yN=new Date().getFullYear()+1;
  S.immos.forEach(im=>{const lib=im.libelle||immoLab(im.compte),pc='IM-'+String(im.id).slice(0,6);
    if(im.horsBanque&&im.dateAcq&&f(im.dateAcq)){const tv=num(im.tva);P('OD',im.dateAcq,pc,im.compte,'Acquisition '+lib,num(im.valeur),0);if(tv)P('OD',im.dateAcq,pc,'44562','TVA sur immobilisation '+lib,tv,0);P('OD',im.dateAcq,pc,'404','Fournisseur d\'immobilisation '+lib,0,r2(num(im.valeur)+tv))}
    plan(im).forEach(r=>{const d=r.y+'-12-31';const dd=im.sortie&&im.sortie.date&&+im.sortie.date.slice(0,4)===r.y?im.sortie.date:d;if(f(dd)){P('OD',dd,'DOT-'+r.y,dotAcc(im.compte),'Dotation aux amortissements '+lib,r.dot,0);P('OD',dd,'DOT-'+r.y,amortAcc(im.compte),'Amortissement '+lib,0,r.dot)}});
    if(im.sortie&&im.sortie.date&&f(im.sortie.date)){const d=im.sortie.date,cum=(plan(im).slice(-1)[0]||{cum:0}).cum,vnc=r2(num(im.valeur)-cum),prix=num(im.sortie.prix),pcs='CES-'+String(im.id).slice(0,6);
      if(cum)P('OD',d,pcs,amortAcc(im.compte),'Sortie '+lib+' : amortissements',cum,0);if(vnc)P('OD',d,pcs,'657','Valeur nette comptable '+lib,vnc,0);P('OD',d,pcs,im.compte,'Sortie '+lib,0,num(im.valeur));
      if(prix){P('OD',d,pcs,'462','Prix de cession '+lib,prix,0);P('OD',d,pcs,'757','Prix de cession '+lib,0,prix)}}});
  // variation de stock de marchandises (stock initial annulé, stock final constaté)
  const ys=[...new Set([...S.inv,...S.buy,...S.bank].map(x=>+String(x.date||'').slice(0,4)).filter(Boolean))];
  ys.forEach(y=>{const d=y+'-12-31';if(!f(d))return;const si=stockValue((y-1)+'-12-31'),sf=stockValue(d);
    if(si){P('OD',d,'STK-'+y,'6037','Annulation du stock initial',si,0);P('OD',d,'STK-'+y,'37','Annulation du stock initial',0,si)}
    if(sf){P('OD',d,'STK-'+y,'37','Stock final de marchandises',sf,0);P('OD',d,'STK-'+y,'6037','Stock final de marchandises',0,sf)}});
  // écritures d'inventaire saisies
  const byKey={};[...S.odinv].sort((a,b)=>(a.annee-b.annee)).forEach(o=>{if(o.cle)(byKey[o.cle]=byKey[o.cle]||[]).push(o)});
  S.odinv.forEach(o=>{const y=+o.annee,d=y+'-12-31',pc='INV-'+y+'-'+String(o.id).slice(0,4),T=OD_T[o.type];if(!T)return;const m=num(o.montant),tv=num(o.tva),l=o.libelle||T.l;
    if(T.provision){const prev=(byKey[o.cle]||[]).filter(x=>+x.annee<y).slice(-1)[0];const was=prev?num(prev.montant):0;const diff=r2(m-was);
      if(o.type==='depclient'&&!prev&&o.ttc&&f(d)){P('OD',d,pc,'416','Créance douteuse '+l,num(o.ttc),0);P('OD',d,pc,'411','Créance douteuse '+l,0,num(o.ttc))}
      if(diff>0&&f(d)){P('OD',d,pc,T.dot,'Dotation : '+l,diff,0);P('OD',d,pc,T.cpt(o),'Dotation : '+l,0,diff)}
      if(diff<0&&f(d)){P('OD',d,pc,T.cpt(o),'Reprise : '+l,-diff,0);P('OD',d,pc,T.rep,'Reprise : '+l,0,-diff)}
      return}
    const lines=T.lines(o,m,tv);if(f(d))lines.forEach(([c,de,cr])=>P('OD',d,pc,c,l,de,cr));
    if(T.extourne){const d2=(y+1)+'-01-01';if(f(d2))lines.forEach(([c,de,cr])=>P('OD',d2,'EXT-'+pc,c,'Extourne : '+l,cr,de))}});
}
const OD_T={
  depclient:{l:'Dépréciation d\'une créance client douteuse',provision:true,dot:'68174',rep:'78174',cpt:()=>'491',aide:'Montant HT que tu risques de ne pas récupérer. Chaque année, indique le montant total à la clôture : le logiciel passe la dotation ou la reprise de la différence.'},
  depstock:{l:'Dépréciation du stock',provision:true,dot:'68173',rep:'78173',cpt:()=>'397',aide:'Perte de valeur du stock (produits abîmés, invendables, prix de revente inférieur au coût).'},
  provrisque:{l:'Provision pour risques et charges',provision:true,dot:'6815',rep:'7815',cpt:o=>o.compte||'1511',aide:'Litige, garantie donnée aux clients, amende probable… Montant total à la clôture.'},
  fnp:{l:'Charge à payer (facture fournisseur non parvenue)',extourne:true,lines:(o,m,tv)=>[[o.compte||'6226',m,0],...(tv?[['44586',tv,0]]:[]),['4081',0,r2(m+tv)]],aide:'Service ou marchandise reçu cette année dont la facture arrivera l\'an prochain. Annulée automatiquement le 1er janvier.'},
  fae:{l:'Produit à recevoir (facture client à établir)',extourne:true,lines:(o,m,tv)=>[['4181',r2(m+tv),0],[o.compte||'707',0,m],...(tv?[['44587',0,tv]]:[])],aide:'Vente livrée cette année mais facturée l\'an prochain. Annulée automatiquement le 1er janvier.'},
  cca:{l:'Charge constatée d\'avance',extourne:true,lines:(o,m)=>[['486',m,0],[o.compte||'616',0,m]],aide:'Part d\'une charge payée cette année qui concerne l\'an prochain (assurance, loyer, abonnement). Montant HT.'},
  pca:{l:'Produit constaté d\'avance',extourne:true,lines:(o,m)=>[[o.compte||'707',m,0],['487',0,m]],aide:'Part d\'une vente facturée cette année mais livrée l\'an prochain. Montant HT.'},
  conges:{l:'Congés payés à payer',extourne:true,lines:(o,m)=>{const ch=r2(m*num(o.taux||42)/100);return[['6412',m,0],['4282',0,m],['6451',ch,0],['4382',0,ch]]},aide:'Congés acquis et pas encore pris au 31 décembre (montant brut). Les charges sociales sont calculées avec le taux indiqué.'},
  irrecouvrable:{l:'Créance irrécouvrable (perte)',lines:(o,m,tv)=>[['6541',m,0],...(tv?[['44571',tv,0]]:[]),[o.douteuse?'416':'411',0,r2(m+tv)]],aide:'Client définitivement défaillant (liquidation, certificat d\'irrécouvrabilité). La TVA collectée est récupérée.'}};
function renderImmos(){
  const box=$('#immoBox');if(!box)return;const y=S.Y;
  const rows=S.immos.slice().sort((a,b)=>String(a.dateAcq).localeCompare(String(b.dateAcq))).map(im=>{const P0=plan(im),r=P0.find(x=>x.y===y),prev=P0.filter(x=>x.y<y).slice(-1)[0];return{im,dot:r?r.dot:0,cum:r?r.cum:(prev?prev.cum:0),vnc:r?r.vnc:(prev?prev.vnc:num(im.valeur))}});
  const tot=rows.reduce((s,x)=>({v:s.v+num(x.im.valeur),d:s.d+x.dot,c:s.c+x.cum,n:s.n+x.vnc}),{v:0,d:0,c:0,n:0});
  const fromBank=S.bank.filter(b=>num(b.montant)<0&&b.lien&&b.lien.type==='other'&&CATS[b.lien.id]&&/^2[0-3]/.test(CATS[b.lien.id][1])&&!S.immos.some(i=>i.bankId===b.id));
  const noTva=S.immos.map(im=>im.bankId&&S.bank.find(b=>b.id===im.bankId)).filter(b=>b&&num(b.tva)>0&&!bankTva(b));
  box.innerHTML=(noTva.length?`<p class="hint bad">TVA non déduite sur ${noTva.map(b=>esc(b.libelle)).join(', ')} : il manque la facture. Dépose-la dans Justificatifs pour récupérer la TVA (l'immobilisation est sinon comptée TTC).</p>`:'')+(fromBank.length?`<p class="hint bad">${fromBank.length} paiement${fromBank.length>1?'s':''} classé${fromBank.length>1?'s':''} en immobilisation sans fiche : ${fromBank.slice(0,4).map(b=>`<a href="#" data-imb="${esc(b.id)}">${esc(frDate(b.date)+' '+b.libelle+' '+eur(-num(b.montant)))}</a>`).join(' · ')}. Crée la fiche pour calculer l'amortissement.</p>`:'')+
  (rows.length?`<div class="scroll"><table class="stack"><thead><tr><th>Immobilisation</th><th>Compte</th><th>Mise en service</th><th class="r">Valeur HT</th><th>Durée</th><th class="r">Dotation ${y}</th><th class="r">Amort. cumulés</th><th class="r">Valeur nette</th><th></th></tr></thead><tbody>${rows.map(({im,dot,cum,vnc})=>`<tr><td data-l="Immobilisation"><b>${esc(im.libelle)}</b>${im.sortie&&im.sortie.date?` <span class="tag">cédée le ${esc(frDate(im.sortie.date))}</span>`:''}</td><td data-l="Compte">${esc(im.compte)}</td><td data-l="Mise en service">${esc(frDate(im.dateService||im.dateAcq))}</td><td class="r" data-l="Valeur HT">${esc(eur(num(im.valeur)))}</td><td data-l="Durée">${amortissable(im)?esc(im.duree+' ans '+(im.mode==='degressif'?'dégressif':'linéaire')):'non amortie'}</td><td class="r" data-l="Dotation">${esc(eur(dot))}</td><td class="r" data-l="Cumul">${esc(eur(cum))}</td><td class="r" data-l="Valeur nette">${esc(eur(vnc))}</td><td class="acts"><button class="btn g s" data-imp="${esc(im.id)}">Plan</button><button class="btn g s" data-ime="${esc(im.id)}">Modifier</button></td></tr>`).join('')}<tr class="q"><td>Total</td><td></td><td></td><td class="r">${esc(eur(tot.v))}</td><td></td><td class="r">${esc(eur(tot.d))}</td><td class="r">${esc(eur(tot.c))}</td><td class="r">${esc(eur(tot.n))}</td><td></td></tr></tbody></table></div>`:'<div class="empty"><strong>Aucune immobilisation</strong>Ajoute les biens durables achetés (ordinateur, véhicule, machine, agencements) : la dotation aux amortissements est calculée et passée en écriture au 31 décembre.</div>');
  // écritures de fin d'année
  const ob=$('#odBox');if(!ob)return;const E=entries(d=>!!d&&(d===y+'-12-31'||d===y+'-01-01')).filter(e=>e.j==='OD'&&/^(DOT|STK|INV|EXT|CES)-/.test(e.p));
  const L=S.odinv.filter(o=>+o.annee===y);
  ob.innerHTML=`<p class="hint">Automatiques : dotations aux amortissements, variation de stock de marchandises, extourne au 1er janvier des régularisations de l'an passé. À saisir : dépréciations, provisions, charges à payer, produits à recevoir, charges et produits constatés d'avance, congés payés, créances irrécouvrables. L'impôt sur les sociétés reste une estimation calculée à part.</p>
  ${L.length?`<div class="scroll"><table class="stack"><thead><tr><th>Écriture saisie</th><th>Type</th><th class="r">Montant</th><th></th></tr></thead><tbody>${L.map(o=>`<tr><td data-l="Écriture"><b>${esc(o.libelle||OD_T[o.type].l)}</b></td><td data-l="Type">${esc(OD_T[o.type]?OD_T[o.type].l:o.type)}</td><td class="r" data-l="Montant">${esc(eur(num(o.montant)))}</td><td class="acts"><button class="btn g s" data-ode="${esc(o.id)}">Modifier</button></td></tr>`).join('')}</tbody></table></div>`:''}
  <h4 style="margin:18px 0 6px">Journal des opérations diverses au 31/12/${y}${E.some(e=>e.d===y+'-01-01')?' (et extournes du 01/01)':''}</h4>
  ${E.length?`<div class="scroll"><table><thead><tr><th>Date</th><th>Pièce</th><th>Compte</th><th>Libellé</th><th class="r">Débit</th><th class="r">Crédit</th></tr></thead><tbody>${E.map(e=>`<tr><td>${esc(frDate(e.d))}</td><td>${esc(e.p)}</td><td>${esc(e.c)}</td><td>${esc(e.l)}</td><td class="r">${e.de?esc(eur(e.de)):''}</td><td class="r">${e.cr?esc(eur(e.cr)):''}</td></tr>`).join('')}<tr class="q"><td colspan="4">Total</td><td class="r">${esc(eur(E.reduce((s,e)=>s+e.de,0)))}</td><td class="r">${esc(eur(E.reduce((s,e)=>s+e.cr,0)))}</td></tr></tbody></table></div>`:'<p class="hint">Aucune écriture de fin d\'année pour '+y+'.</p>'}`;
}
function immoForm(id,bankId){const im=S.immos.find(x=>x.id===id),b=bankId&&S.bank.find(x=>x.id===bankId),n=!im;
  const x=im||{libelle:b?b.libelle:'',compte:b&&CATS[b.lien.id]?CATS[b.lien.id][1]:'2183',dateAcq:b?b.date:today(),dateService:b?b.date:today(),valeur:b?r2(-num(b.montant)-num(b.tva||0)):'',tva:b?num(b.tva||0):'',duree:'',mode:'lineaire',bankId:bankId||'',horsBanque:!b};
  const cpts=IMMO_CPT.some(c=>c[0]===x.compte)?IMMO_CPT:[[x.compte,PCG[x.compte]||x.compte,3],...IMMO_CPT];
  open(`<h2>${n?'Ajouter une immobilisation':'Immobilisation'}</h2><form id="fIm"><label>Désignation<input id="im_l" required value="${esc(x.libelle)}" placeholder="Ex. : ordinateur portable, chariot élévateur…"></label>
  <div class="g2"><label>Compte<select id="im_c">${cpts.map(([c,l])=>`<option value="${c}"${c===x.compte?' selected':''}>${c} · ${esc(l)}</option>`).join('')}</select></label><label>Valeur d'achat HT<input id="im_v" inputmode="decimal" required value="${esc(x.valeur)}"></label>
  <label>Date d'achat<input id="im_d" type="date" required value="${esc(x.dateAcq)}"></label><label>Date de mise en service<input id="im_s" type="date" value="${esc(x.dateService||'')}"></label>
  <label>Durée d'amortissement (années)<input id="im_n" inputmode="numeric" value="${esc(x.duree)}"></label><label>Mode<select id="im_m"><option value="lineaire">Linéaire</option><option value="degressif"${x.mode==='degressif'?' selected':''}>Dégressif (biens neufs éligibles)</option></select></label></div>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="im_h" style="width:auto"${x.horsBanque?' checked':''}> Achat à comptabiliser ici (payé hors banque ou à crédit). Décoche si le paiement est déjà classé en immobilisation dans Justificatifs.</label>
  <div class="g2"><label>TVA sur l'achat<input id="im_t" inputmode="decimal" value="${esc(x.tva||'')}"></label><span></span></div>
  <details${x.sortie&&x.sortie.date?' open':''}><summary>Vente ou mise au rebut</summary><div class="g2"><label>Date de sortie<input id="im_sd" type="date" value="${esc(x.sortie?x.sortie.date:'')}"></label><label>Prix de vente HT (0 si mis au rebut)<input id="im_sp" inputmode="decimal" value="${esc(x.sortie?x.sortie.prix:'')}"></label></div></details>
  <p class="hint" id="im_h2"></p><div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="im_del">Supprimer</button>'}</div></form>`);
  const sug=()=>{const c=IMMO_CPT.find(z=>z[0]===$('#im_c').value);if(c&&!$('#im_n').value&&n)$('#im_n').value=c[2]||'';$('#im_h2').textContent=c&&!c[2]?'Ce bien ne s\'amortit pas.':'Durées d\'usage habituelles : informatique 3 ans, véhicule 4 à 5 ans, matériel 5 à 10 ans, mobilier et agencements 10 ans. L\'amortissement linéaire commence à la mise en service, au prorata des jours.'};
  $('#im_c').addEventListener('change',()=>{if(n)$('#im_n').value='';sug()});sug();$('#cx').onclick=close;
  if(!n)$('#im_del').onclick=async()=>{if(await safe(()=>db.doc('immos/'+im.id).delete())){close();toast('Immobilisation supprimée')}};
  $('#fIm').addEventListener('submit',async e=>{e.preventDefault();const body={libelle:$('#im_l').value.trim(),compte:$('#im_c').value,valeur:num($('#im_v').value),dateAcq:$('#im_d').value,dateService:$('#im_s').value||$('#im_d').value,duree:num($('#im_n').value),mode:$('#im_m').value,horsBanque:$('#im_h').checked,tva:num($('#im_t').value),bankId:x.bankId||'',sortie:$('#im_sd').value?{date:$('#im_sd').value,prix:num($('#im_sp').value)}:null};
    if(await safe(()=>n?db.collection('immos').add(body):db.doc('immos/'+im.id).set(body))){close();toast('Immobilisation enregistrée')}});
}
function odForm(id){const o=S.odinv.find(x=>x.id===id),n=!o;const x=o||{type:'depclient',annee:S.Y,montant:'',tva:'',compte:'',libelle:'',taux:42};
  const imp=S.inv.filter(f=>!f.payee);
  open(`<h2>${n?'Écriture de fin d\'année '+x.annee:'Écriture de fin d\'année'}</h2><form id="fOd"><label>Type<select id="od_t">${Object.entries(OD_T).map(([k,t])=>`<option value="${k}"${k===x.type?' selected':''}>${esc(t.l)}</option>`).join('')}</select></label><p class="hint" id="od_h"></p>
  <div id="od_inv"><label>Facture client concernée<select id="od_f"><option value="">—</option>${imp.map(f=>`<option value="${esc(f.id)}"${x.ref===f.id?' selected':''}>${esc(f.numero+' · '+f.client+' · '+eur(invT(f).ttc)+' TTC')}</option>`).join('')}</select></label><label id="od_pctl">Risque de perte (%)<input id="od_p" inputmode="decimal" value="${esc(x.pct||'')}" placeholder="Ex. : 50"></label></div>
  <label>Libellé<input id="od_l" value="${esc(x.libelle)}"></label>
  <div class="g2"><label id="od_ml">Montant HT<input id="od_m" inputmode="decimal" required value="${esc(x.montant)}"></label><label id="od_tvl">TVA<input id="od_tv" inputmode="decimal" value="${esc(x.tva||'')}"></label>
  <label id="od_cl">Compte de charge ou de produit<input id="od_c" list="dlPcg" value="${esc(x.compte?pickLab(canonAcc(x.compte))||x.compte:'')}" placeholder="Ex. : 6226 · Honoraires"></label><label id="od_txl">Taux des charges sociales (%)<input id="od_tx" inputmode="decimal" value="${esc(x.taux||42)}"></label></div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="od_del">Supprimer</button>'}</div></form>`);
  const upd=()=>{const t=$('#od_t').value,T=OD_T[t];$('#od_h').textContent=T.aide||'';const inv=t==='depclient'||t==='irrecouvrable';$('#od_inv').hidden=!inv;$('#od_pctl').hidden=t!=='depclient';$('#od_tvl').hidden=!['fnp','fae','irrecouvrable'].includes(t);$('#od_cl').hidden=!['fnp','fae','cca','pca','provrisque'].includes(t);$('#od_txl').hidden=t!=='conges';
    $('#od_ml').firstChild.textContent=T.provision?'Montant total à la clôture ':t==='conges'?'Montant brut des congés ':'Montant HT ';if(t==='provrisque'&&!$('#od_c').value)$('#od_c').value='1511 · Provisions pour litiges'};
  const calc=()=>{const f=S.inv.find(z=>z.id===$('#od_f').value);if(!f)return;const t=invT(f);if($('#od_t').value==='depclient'){const p=num($('#od_p').value);if(p)$('#od_m').value=r2(t.ht*p/100)}else{$('#od_m').value=t.ht;$('#od_tv').value=t.tva}if(!$('#od_l').value)$('#od_l').value=f.client+' · facture '+f.numero};
  $('#od_t').addEventListener('change',upd);$('#od_f').addEventListener('change',calc);$('#od_p').addEventListener('input',calc);upd();$('#cx').onclick=close;
  if(!n)$('#od_del').onclick=async()=>{if(await safe(()=>db.doc('odinv/'+o.id).delete())){close();toast('Écriture supprimée')}};
  $('#fOd').addEventListener('submit',async e=>{e.preventDefault();const t=$('#od_t').value,fid=$('#od_f').value,f=S.inv.find(z=>z.id===fid);const cv=pickVal($('#od_c').value);const cpt=cv?CATS[cv.split('|')[1]][1]:($('#od_c').value.match(/^\d{3,6}/)||[''])[0];
    const body={type:t,annee:+x.annee,libelle:$('#od_l').value.trim(),montant:num($('#od_m').value),tva:num($('#od_tv').value),compte:cpt,taux:num($('#od_tx').value),ref:fid||'',pct:num($('#od_p').value)};
    if(t==='depclient'){if(!f){toast('Choisis la facture');return}body.cle='depclient-'+fid;body.ttc=invT(f).ttc}
    if(t==='depstock')body.cle='depstock';if(t==='provrisque')body.cle='prov-'+normTxt(body.libelle||'risque').replace(/\s+/g,'-');
    if(t==='irrecouvrable'&&fid){body.douteuse=S.odinv.some(z=>z.cle==='depclient-'+fid);if(body.douteuse&&!S.odinv.some(z=>z.cle==='depclient-'+fid&&+z.annee===+x.annee))await safe(()=>db.collection('odinv').add({type:'depclient',annee:+x.annee,cle:'depclient-'+fid,montant:0,libelle:'Solde de la dépréciation '+(f?f.numero:''),ref:fid}))}
    if(await safe(()=>n?db.collection('odinv').add(body):db.doc('odinv/'+o.id).set(body))){close();toast('Écriture enregistrée')}});
}
function immoRows(){const rows=[['Immobilisation','Compte','Mise en service','Mode','Durée (ans)','Exercice','Valeur HT','Dotation','Amortissements cumulés','Valeur nette']];
  S.immos.forEach(im=>{const P0=plan(im);if(!P0.length)rows.push([im.libelle,im.compte,frDate(im.dateService||im.dateAcq),'non amortie','',String(S.Y),num(im.valeur),0,0,num(im.valeur)]);P0.forEach(r=>rows.push([im.libelle,im.compte,frDate(im.dateService||im.dateAcq),im.mode==='degressif'?'dégressif':'linéaire',String(im.duree),String(r.y),r.base,r.dot,r.cum,r.vnc]))});return rows}

