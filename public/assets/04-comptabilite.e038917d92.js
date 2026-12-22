/* ---------- exports ---------- */
const csvOf=rows=>'﻿'+rows.map(r=>r.map(c=>{c=typeof c==='number'?c.toFixed(2).replace('.',','):String(c??'');return /[;"\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(';')).join('\r\n');
async function save(name,data){if(!downloads){toast('Le téléchargement n\'est pas disponible dans cette vue');return}try{await downloads.save({filename:name,data});}catch(e){if(e&&e.code!=='declined')toast('Téléchargement impossible')}}
function journal(){return[['Journal','Date','Pièce','Compte','Intitulé du compte','Libellé','Débit','Crédit','Justificatif']].concat(entries(inQ).map(e=>[e.j,frDate(e.d),e.p,e.c,accLab(e.c),e.l,e.de,e.cr,e.ju]))}
const qn=()=>S.Q?S.Y+'-T'+S.Q:String(S.Y);
let EXP_FMT='csv';
const csvOut=(name,rows)=>EXP_FMT==='pdf'?rowsPdf(name.replace(/\.csv$/,'.pdf'),rows):save(name,csvOf(rows));
function rowsPdf(name,rows){
  if(!window.jspdf){toast('Le générateur PDF n\'a pas chargé, recharge la page');return}
  const H=rows[0],B=rows.slice(1),land=H.length>5;const P=new window.jspdf.jsPDF({unit:'mm',format:'a4',orientation:land?'landscape':'portrait'});const PW=land?297:210,PH=land?210:297,X0=10,WW=PW-20;
  const fmt=v=>typeof v==='number'?r2(v).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).replace(/[\u202f\u00a0]/g,' '):String(v??'');
  const len=H.map((h,i)=>Math.min(40,Math.max(String(h).length*0.8,...B.slice(0,300).map(r=>fmt(r[i]).length),4)));const tot=len.reduce((a,b)=>a+b,0);const W=len.map(l=>l/tot*WW);
  const isN=H.map((h,i)=>B.length&&B.every(r=>typeof r[i]==='number'||r[i]===''||r[i]==null));
  const c=S.cfg,title=name.replace(/\.pdf$/,'').replace(/-/g,' ');let y=14,page=1;
  const head=()=>{P.setFont('helvetica','bold');P.setFontSize(12);P.text(title.charAt(0).toUpperCase()+title.slice(1),X0,y);P.setFont('helvetica','normal');P.setFontSize(8);P.text((c.nom||'')+(c.siret?' · SIRET '+c.siret:'')+' · édité le '+frDate(today())+' · page '+page,PW-10,y,{align:'right'});y+=7;P.setFillColor(184,245,208);P.rect(X0,y-4,WW,6,'F');P.setFont('helvetica','bold');P.setFontSize(7.5);let x=X0;H.forEach((h,i)=>{const t=P.splitTextToSize(String(h),W[i]-1.5)[0];isN[i]?P.text(t,x+W[i]-1,y,{align:'right'}):P.text(t,x+0.5,y);x+=W[i]});y+=5;P.setFont('helvetica','normal')};
  head();B.forEach(r=>{const cells=r.map((v,i)=>P.splitTextToSize(fmt(v),W[i]-1.5).slice(0,3));const h=Math.max(1,...cells.map(c=>c.length))*3.3+1;if(y+h>PH-10){P.addPage();page++;y=14;head()}let x=X0;cells.forEach((cl,i)=>{isN[i]?P.text(cl,x+W[i]-1,y,{align:'right'}):P.text(cl,x+0.5,y);x+=W[i]});y+=h});
  if(!B.length){P.text('Aucune ligne.',X0,y+4)}
  save(name,P.output('arraybuffer'));
}
function doExport(x,fmt){EXP_FMT=fmt||'csv';
  if(x==='comptes')return comptesPdf();
  if(x==='immos')return csvOut('immobilisations-amortissements-'+S.Y+'.csv',immoRows());
  if(x==='plaquette')return plaquetteForm();
  if(x==='bilan'){const B=bilanData(S.Y);if(!B){toast('Pas de bilan pour cette année');return}csvOut('bilan-'+S.Y+'.csv',([['Côté','Ligne','Rubrique','Brut','Amortissements','Net']].concat(LIB_A.map(([k,l])=>['Actif',k,l,B.A[k]||0,B.A[AMORT[k]]||0,r2((B.A[k]||0)-(B.A[AMORT[k]]||0))]),LIB_P.map(([k,l])=>['Passif',k,l,'','',B.P[k]||0]))))}
  if(x==='liassepdf'||x==='liasse'&&EXP_FMT==='pdf')return liassePdf();
  if(x==='liasse')csvOut('liasse-2033-'+S.Y+'.csv',(liasseRows()));
  if(x==='registre')return EXP_FMT==='pdf'?regPdf():save('registre-du-personnel.csv',csvOf([REG_H].concat(regRows())));
  if(x==='resultat'){const L=liasseB(S.Y);return csvOut('compte-de-resultat-'+S.Y+'.csv',[['Ligne','Rubrique','Montant']].concat(LIB_B.map(([k,l])=>[k,l,L.L[k]||0])))}
  if(x==='tva'){const rows=[['Mois','Ventes HT','TVA collectée','Base import','TVA import due','TVA déductible','TVA import déduite','À payer']];for(let q=1;q<=4;q++){for(let m=q*3-2;m<=q*3;m++){const t=tvaMonth(S.Y,m);rows.push([MOIS[m-1],t.ventesHT,t.coll,t.base,t.auto,t.ded,t.auto,t.net])}const t=tvaQ(S.Y,q);rows.push(['Trimestre '+q,t.ventesHT,t.coll,t.base,t.auto,t.ded,t.auto,t.net])}return csvOut('tva-'+S.Y+'.csv',rows)}
  if(x==='journal')csvOut('journal-'+qn()+'.csv',(journal()));
  if(x==='fec'){const siren=String(S.cfg.siret||'').replace(/\D/g,'').slice(0,9)||'000000000';save(siren+'FEC'+S.Y+'1231.txt',fec(S.Y))}
  if(x==='balance')csvOut('balance-'+S.Y+'.csv',([['Compte','Intitulé','Débit','Crédit','Solde']].concat(balance(entries(d=>inYear(d))).map(b=>[b.c,accLab(b.c),b.de,b.cr,b.solde]))));
  if(x==='gl'){const E=entries(d=>inYear(d));const rows=[['Compte','Intitulé','Date','Journal','Pièce','Libellé','Débit','Crédit','Solde progressif']];[...new Set(E.map(e=>e.c))].sort().forEach(c=>{let so=0;E.filter(e=>e.c===c).forEach(e=>{so=r2(so+e.de-e.cr);rows.push([c,accLab(c),frDate(e.d),e.j,e.p,e.l,e.de,e.cr,so])})});csvOut('grand-livre-'+S.Y+'.csv',(rows))}
  if(x==='paie')csvOut('paie-'+S.Y+'.csv',([['Mois','Salarié','Brut','Net payé','Impôt (PAS)','Cotisations salariales','Cotisations patronales','Coût total']].concat(S.pay.filter(p=>p.mois&&+p.mois.slice(0,4)===S.Y).sort((a,b)=>a.mois.localeCompare(b.mois)).map(p=>{const t=payT(p);return[p.mois,p.salarie,t.brut,t.net,t.pas,t.cotSal,t.cotPat,t.cout]}))));
  if(x==='stock'){const M=stockAt(S.Y+'-12-31');csvOut('stock-'+S.Y+'-12-31.csv',([['Référence','Produit','Quantité','Coût moyen unitaire','Valeur']].concat(Object.values(M).map(m=>[m.p.ref||'',m.p.nom,m.stock,r2(m.cump),m.val]))))}
  if(x==='ventes')csvOut('ventes-'+qn()+'.csv',([['N°','Date','Client','N° TVA client','HT','TVA','TTC','Payée le']].concat(S.inv.filter(f=>inQ(f.date)).map(f=>{const t=invT(f);return[f.numero,frDate(f.date),f.client,f.clientTva||'',t.ht,t.tva,t.ttc,frDate(f.datePaiement)]}))));
  if(x==='achats')csvOut('achats-'+qn()+'.csv',([['Date','Type','Fournisseur','Description','HT','Droits douane','TVA payée','Base import','TVA autoliquidée','Justificatif']].concat(S.buy.filter(a=>inQ(a.date)).map(a=>{const t=buyT(a);return[frDate(a.date),TYPES[a.type],a.fournisseur,a.libelle||'',t.ht,t.droits,t.tva,t.base,t.auto,a.justif?a.justif.name:'MANQUANT']}))));
  if(x==='banque')csvOut('banque-'+qn()+'.csv',([['Date','Libellé','Montant','Relié à']].concat(S.bank.filter(b=>inQ(b.date)).map(b=>[frDate(b.date),b.libelle,num(b.montant),b.lien?lienLab(b.lien):'NON RAPPROCHÉ']))));
}
document.querySelectorAll('[data-x]').forEach(b=>b.addEventListener('click',()=>doExport(b.dataset.x,b.dataset.f)));
function pdf(f,isDev){
  if(!window.jspdf){toast('Le générateur PDF n\'a pas chargé, recharge la page');return}
  const P=new window.jspdf.jsPDF({unit:'mm',format:'a4'}),c=S.cfg,t=invT(f),E=n=>r2(n).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).replace(/[  ]/g,' ')+' EUR';
  P.setFont('helvetica','bold');P.setFontSize(16);P.text(c.nom||'Ma société',15,20);P.setFont('helvetica','normal');P.setFontSize(9);
  [c.forme,c.adr,c.ville,c.siret?'SIRET '+c.siret:'',c.tvai?'TVA '+c.tvai:'',c.mail].filter(Boolean).forEach((l,i)=>P.text(l,15,26+i*4.5));
  P.setFont('helvetica','bold');P.setFontSize(20);P.text(isDev?'DEVIS':'FACTURE',195,20,{align:'right'});P.setFontSize(10);P.text('N° '+f.numero,195,27,{align:'right'});
  P.setFont('helvetica','normal');P.text('Date : '+frDate(f.date),195,32,{align:'right'});if(isDev){if(f.validite)P.text('Valable jusqu\'au '+frDate(f.validite),195,37,{align:'right'})}else if(f.echeance)P.text('Échéance : '+frDate(f.echeance),195,37,{align:'right'});
  P.setFont('helvetica','bold');P.text('Facturé à',120,56);P.setFont('helvetica','normal');[f.client,...String(f.clientAdr||'').split('\n'),f.clientSiret?'SIREN '+String(f.clientSiret).slice(0,9):'',f.clientTva?'TVA '+f.clientTva:''].filter(Boolean).forEach((l,i)=>P.text(l,120,62+i*5));
  let y=92;P.setFillColor(184,245,208);P.rect(15,y-5,180,8,'F');P.setFont('helvetica','bold');P.text('Désignation',17,y);P.text('Qté',125,y,{align:'right'});P.text('PU HT',158,y,{align:'right'});P.text('Total HT',193,y,{align:'right'});P.setFont('helvetica','normal');y+=9;
  f.lignes.forEach(l=>{const d=P.splitTextToSize(l.desc||'',95);P.text(d,17,y);P.text(String(l.qte),125,y,{align:'right'});P.text(E(l.pu),158,y,{align:'right'});P.text(E(num(l.qte)*num(l.pu)),193,y,{align:'right'});y+=d.length*5+3;if(y>250){P.addPage();y=20}});
  y+=4;P.line(120,y,195,y);y+=7;[['Total HT',t.ht],['TVA '+num(f.taux)+' %',t.tva]].forEach(([a,b])=>{P.text(a,125,y);P.text(E(b),193,y,{align:'right'});y+=6});P.setFont('helvetica','bold');P.setFontSize(12);P.text('Total TTC',125,y+1);P.text(E(t.ttc),193,y+1,{align:'right'});
  P.setFont('helvetica','normal');P.setFontSize(8);y=262;
  if(isDev){P.setFont('helvetica','normal');P.setFontSize(9);P.text('Bon pour accord (date, signature et cachet) :',120,Math.min(y+18,240));P.rect(120,Math.min(y+21,243),75,16)}
  const m=[num(f.taux)===0?'Exonération de TVA, article 262 I du CGI (exportation).':'',c.iban?'Paiement par virement : IBAN '+c.iban:'',isDev?'':'En cas de retard de paiement : pénalités au taux de 3 fois le taux d\'intérêt légal et indemnité forfaitaire pour frais de recouvrement de 40 EUR (art. L441-10 du Code de commerce). Pas d\'escompte pour paiement anticipé.',[c.nom,c.forme,c.rcs?'RCS '+c.rcs:'',c.siret?'SIRET '+c.siret:''].filter(Boolean).join(' · ')].filter(Boolean);
  m.forEach(l=>{const s=P.splitTextToSize(l,180);P.text(s,15,y);y+=s.length*3.6+1});
  save((isDev?'Devis ':'Facture ')+f.numero+'.pdf',P.output('arraybuffer'));
}

/* ---------- plan comptable ---------- */
const PCG={'401':'Fournisseurs','411':'Clients','421':'Personnel, rémunérations dues','431':'Sécurité sociale (URSSAF)','4421':'Prélèvement à la source','445':'État, impôts et taxes','4452':'TVA due autoliquidée','44566':'TVA déductible','44571':'TVA collectée','455':'Associés, comptes courants','471':'Compte d\'attente','512':'Banque','580':'Virements internes','6061':'Fournitures non stockables (énergie, carburant)','6063':'Petit équipement et fournitures','607':'Achats de marchandises','6132':'Locations immobilières','616':'Assurances','61551':'Entretien du matériel de transport','6241':'Transports sur achats','6251':'Voyages et déplacements','6256':'Missions et repas','626':'Frais postaux et télécommunications','627':'Services bancaires','641':'Rémunérations du personnel','645':'Charges de sécurité sociale','651':'Redevances logiciels et abonnements','707':'Ventes de marchandises'};
PCG26.forEach(([c,l])=>{if(!PCG[c])PCG[c]=l});
const JLIB={VT:'Ventes',HA:'Achats',BQ:'Banque',OD:'Opérations diverses'};
const inYear=(d,y)=>!!d&&+d.slice(0,4)===(y??S.Y);
const endOfMonth=m=>{const[y,mm]=m.split('-').map(Number);return m+'-'+pad(new Date(y,mm,0).getDate())};
const payT=x=>{const brut=num(x.brut),net=num(x.net),pas=num(x.pas),cotPat=num(x.cotPat);const cotSal=x.cotSal===''||x.cotSal==null?r2(brut-net-pas):num(x.cotSal);return{brut,net,pas,cotSal,cotPat,cout:r2(brut+cotPat),ecart:r2(brut-net-pas-cotSal)}};

/* ---------- écritures ---------- */
function entries(f){
  const E=[];const P=(j,d,p,c,l,de,cr,ju,aux)=>{de=r2(de);cr=r2(cr);if(de||cr)E.push({j,d,p,c,l,de,cr,ju:ju||'',aux:aux||''})};
  S.inv.filter(x=>f(x.date)).forEach(x=>{const t=invT(x),l='Facture '+x.numero+' '+x.client;P('VT',x.date,x.numero,'411',l,t.ttc,0,'',x.client);P('VT',x.date,x.numero,'707',l,0,t.ht);P('VT',x.date,x.numero,'44571',l,0,t.tva)});
  S.buy.filter(a=>f(a.date)).sort((a,b)=>a.date.localeCompare(b.date)).forEach(a=>{const t=buyT(a),p='A-'+a.id.slice(0,8),l=a.fournisseur+(a.libelle?' '+a.libelle:''),ju=a.justif?a.justif.name:'MANQUANT';
    if(a.type==='import'){P('HA',a.date,p,'607',l+' marchandises',t.ht,0,ju);P('HA',a.date,p,'401',l,0,t.ht,ju,a.fournisseur);P('HA',a.date,p,'607',l+' droits de douane',t.droits,0,ju);P('HA',a.date,p,'401',l+' douane',0,t.droits,ju,'Douane');P('OD',a.date,p,'44566',l+' TVA import autoliquidée',t.auto,0,ju);P('OD',a.date,p,'4452',l+' TVA import autoliquidée',0,t.auto,ju)}
    else{P('HA',a.date,p,a.cat&&CATS[a.cat]&&/^6/.test(CATS[a.cat][1])?CATS[a.cat][1]:a.type==='frais'?'6241':'607',l,t.ht,0,ju);P('HA',a.date,p,'44566',l,t.tva,0,ju);P('HA',a.date,p,'401',l,0,r2(t.ht+t.tva),ju,a.fournisseur)}});
  S.pay.filter(x=>x.mois&&f(endOfMonth(x.mois))).forEach(x=>{const t=payT(x),d=endOfMonth(x.mois),p='PAIE-'+x.mois+'-'+x.id.slice(0,4),s=x.salarie||'salarié';
    P('OD',d,p,'641','Salaire brut '+s,t.brut,0);P('OD',d,p,'645','Charges patronales '+s,t.cotPat,0);P('OD',d,p,'421','Net à payer '+s,0,t.net,'',s);P('OD',d,p,'431','Cotisations URSSAF '+s,0,r2(t.cotSal+t.cotPat));P('OD',d,p,'4421','Prélèvement à la source '+s,0,t.pas)});
  const acc=Object.fromEntries(Object.entries(CATS).map(([k,v])=>[k,v[1]]));
  S.bank.filter(b=>f(b.date)).forEach(b=>{const m=num(b.montant),p='BQ-'+b.id.slice(1,9);let c='471',aux='';
    if(b.lien){if(b.lien.type==='inv'){c='411';const x=S.inv.find(i=>i.id===b.lien.id);aux=x?x.client:''}else if(b.lien.type==='buy'){c='401';const x=S.buy.find(i=>i.id===b.lien.id);aux=x?x.fournisseur:''}else c=acc[b.lien.id]||'471'}
    const tv=bankTva(b),sv=bankSale(b);if(sv){P('BQ',b.date,p,'512',b.libelle,m,0);P('BQ',b.date,p,'707',b.libelle,0,sv.ht);P('BQ',b.date,p,'44571',b.libelle+' TVA collectée',0,sv.tva)}else if(m>0){P('BQ',b.date,p,'512',b.libelle,m,0);P('BQ',b.date,p,c,b.libelle,0,m,'',aux)}else{P('BQ',b.date,p,c,b.libelle,-m-tv,0,'',aux);if(tv)P('BQ',b.date,p,/^2/.test(c)?'44562':'44566',b.libelle+' TVA',tv,0);P('BQ',b.date,p,'512',b.libelle,0,-m)}});
  odEntries(f,P);
  return E.sort((a,b)=>a.d.localeCompare(b.d)||a.p.localeCompare(b.p));
}
function balance(E){const B={};E.forEach(e=>{const b=B[e.c]||(B[e.c]={c:e.c,de:0,cr:0});b.de+=e.de;b.cr+=e.cr});return Object.values(B).map(b=>({...b,de:r2(b.de),cr:r2(b.cr),solde:r2(b.de-b.cr)})).sort((a,b)=>a.c.localeCompare(b.c))}
const accLab=c=>PCG[c]||'';

/* ---------- stock ---------- */
function stockAt(upTo){
  const M={};S.prod.forEach(p=>M[p.id]={p,qi:num(p.stockInit),ci:num(p.stockInit)*num(p.coutInit),qin:0,cin:0,qout:0,ca:0});
  S.buy.filter(a=>a.date<=upTo&&(a.produits||[]).length).forEach(a=>{const L=a.produits.filter(l=>M[l.pid]&&num(l.qte)>0);if(!L.length)return;const t=buyT(a);const tot=a.type==='import'?t.ht+t.droits:t.ht;const allM=L.every(l=>num(l.montant)>0);const base=L.reduce((s,l)=>s+(allM?num(l.montant):num(l.qte)),0)||1;L.forEach(l=>{const m=M[l.pid];m.qin+=num(l.qte);m.cin+=tot*(allM?num(l.montant):num(l.qte))/base})});
  S.inv.filter(f=>f.date<=upTo).forEach(f=>(f.lignes||[]).forEach(l=>{const m=M[l.pid];if(m){m.qout+=num(l.qte);m.ca+=num(l.qte)*num(l.pu)}}));
  Object.values(M).forEach(m=>{const q=m.qi+m.qin;m.cump=q?(m.ci+m.cin)/q:num(m.p.coutInit);m.stock=r2(q-m.qout);m.val=r2(Math.max(0,m.stock)*m.cump);m.marge=r2(m.ca-m.qout*m.cump)});
  return M;
}
const stockValue=d=>r2(Object.values(stockAt(d)).reduce((s,m)=>s+m.val,0));
function renderStock(){
  const M=stockAt('9999-12-31');const L=Object.values(M).sort((a,b)=>String(a.p.ref||a.p.nom).localeCompare(String(b.p.ref||b.p.nom)));
  if(!L.length){$('#prodList').innerHTML=`<div class="empty"><strong>Aucun produit</strong>Crée tes produits (par exemple chaque modèle de sprinkler) pour suivre ton stock, ton prix de revient avec la douane et ta marge.</div>`;return}
  const tv=L.reduce((s,m)=>s+m.val,0),tm=L.reduce((s,m)=>s+m.marge,0);
  $('#prodList').innerHTML=`<div class="tiles" style="border-top:1px solid var(--line);margin-bottom:16px"><div class="tile"><small>Valeur du stock</small><div class="num">${esc(eur(tv))}</div></div><div class="tile"><small>Marge sur produits vendus</small><div class="num">${esc(eur(tm))}</div><small>depuis le début</small></div><div class="tile"><small>Produits à recommander</small><div class="num">${L.filter(m=>num(m.p.seuil)>0&&m.stock<=num(m.p.seuil)).length}</div></div></div>
  <div class="scroll"><table class="stack"><thead><tr><th>Produit</th><th class="r">En stock</th><th class="r">Coût moyen</th><th class="r">Valeur</th><th class="r">Prix de vente HT</th><th class="r">Vendus</th><th class="r">Marge</th><th class="r">Marge %</th><th></th></tr></thead><tbody>${L.map(m=>{const low=num(m.p.seuil)>0&&m.stock<=num(m.p.seuil);const pc=m.ca?Math.round(m.marge/m.ca*100):null;return`<tr><td data-l="Produit"><b>${esc(m.p.nom)}</b>${m.p.ref?`<div style="color:var(--mut);font-size:13px">${esc(m.p.ref)}</div>`:''}</td><td class="r" data-l="En stock">${low?'<span class="tag no">':''}${esc(m.stock)}${low?' · à recommander</span>':''}</td><td class="r" data-l="Coût moyen">${esc(eur(m.cump))}</td><td class="r" data-l="Valeur">${esc(eur(m.val))}</td><td class="r" data-l="Prix de vente HT">${esc(eur(num(m.p.prixVente)))}</td><td class="r" data-l="Vendus">${esc(m.qout)}</td><td class="r" data-l="Marge">${esc(eur(m.marge))}</td><td class="r" data-l="Marge %">${pc==null?'—':esc(pc+' %')}</td><td class="acts"><button class="btn g s" data-ep="${esc(m.p.id)}">Modifier</button></td></tr>`}).join('')}</tbody></table></div>`;
}
function prodForm(p){
  const n=!p;p=p||{};
  open(`<h2>${n?'Nouveau produit':'Modifier le produit'}</h2><form id="fProd"><div class="g2"><label>Nom<input id="p_nom" required value="${esc(p.nom)}" placeholder="ex. Sprinkler K80 pendant"></label><label>Référence<input id="p_ref" value="${esc(p.ref)}"></label><label>Prix de vente HT (€)<input id="p_pv" inputmode="decimal" value="${esc(p.prixVente)}"></label><label>Alerte quand le stock descend à<input id="p_se" inputmode="numeric" value="${esc(p.seuil)}"></label><label>Stock de départ (quantité)<input id="p_si" inputmode="decimal" value="${esc(p.stockInit)}"></label><label>Coût unitaire du stock de départ (€)<input id="p_ci" inputmode="decimal" value="${esc(p.coutInit)}"></label></div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">${n?'Créer':'Enregistrer'}</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="del">Supprimer</button>'}</div></form>`);
  $('#cx').onclick=close;delBtn('produits',p.id,'Produit supprimé');
  $('#fProd').addEventListener('submit',async e=>{e.preventDefault();const body={nom:$('#p_nom').value.trim(),ref:$('#p_ref').value.trim(),prixVente:num($('#p_pv').value),seuil:num($('#p_se').value),stockInit:num($('#p_si').value),coutInit:num($('#p_ci').value)};
    if(await safe(()=>n?db.collection('produits').add(body):db.doc('produits/'+p.id).set(body))){close();toast(n?'Produit créé':'Produit enregistré')}});
}
function delBtn(col,id,msg){const del=$('#del');if(del)del.onclick=async()=>{if(del.dataset.c){await safe(()=>db.doc(col+'/'+id).delete());close();toast(msg)}else{del.dataset.c=1;del.textContent='Confirmer la suppression'}}}

/* ---------- clients ---------- */
function clientStats(nom){const L=S.inv.filter(f=>f.client===nom);return{ca:r2(L.filter(f=>inYear(f.date)).reduce((s,f)=>s+invT(f).ht,0)),du:r2(L.filter(f=>!f.payee).reduce((s,f)=>s+invT(f).ttc,0)),n:L.length}}
function renderClients(){
  const L=[...S.cli].sort((a,b)=>String(a.nom).localeCompare(String(b.nom)));
  if(!L.length){$('#cliList').innerHTML=`<div class="empty"><strong>Aucun client</strong>Tes clients s'ajoutent tout seuls quand tu fais une facture ou un devis. Tu peux aussi les créer ici.</div>`;return}
  $('#cliList').innerHTML=`<div class="scroll"><table class="stack"><thead><tr><th>Client</th><th>SIRET</th><th>Contact</th><th class="r">CA HT ${S.Y}</th><th class="r">Reste dû</th><th></th></tr></thead><tbody>${L.map(c=>{const s=clientStats(c.nom);return`<tr><td data-l="Client"><b>${esc(c.nom)}</b><div style="color:var(--mut);font-size:13px">${esc((c.adresse||'').split('\n').join(', '))}</div></td><td data-l="SIRET">${esc(c.siret||'—')}</td><td data-l="Contact">${esc([c.email,c.tel].filter(Boolean).join(' · ')||'—')}</td><td class="r" data-l="CA HT">${esc(eur(s.ca))}</td><td class="r" data-l="Reste dû">${s.du?`<b>${esc(eur(s.du))}</b>`:'—'}</td><td class="acts"><button class="btn g s" data-ec="${esc(c.id)}">Modifier</button></td></tr>`}).join('')}</tbody></table></div>`;
}
function cliForm(c){
  const n=!c;c=c||{};
  open(`<h2>${n?'Nouveau client':esc(c.nom)}</h2><form id="fCli"><div class="sir"><label>SIRET ou SIREN<input id="k_si" inputmode="numeric" autocomplete="off" value="${esc(c.siret)}"></label><button type="button" class="btn g" id="k_fill">Remplir</button></div><p class="hint sirmsg" id="k_msg"></p>
  <div class="g2"><label>Nom<input id="k_nom" required value="${esc(c.nom)}"></label><label>N° TVA<input id="k_tv" value="${esc(c.tva)}"></label><label>Email<input id="k_em" type="email" value="${esc(c.email)}"></label><label>Téléphone<input id="k_te" value="${esc(c.tel)}"></label></div><label>Adresse<textarea id="k_ad" rows="2">${esc(c.adresse)}</textarea></label>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">${n?'Créer':'Enregistrer'}</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="del">Supprimer</button>'}</div></form>`);
  $('#cx').onclick=close;delBtn('clients',c.id,'Client supprimé');
  $('#k_fill').onclick=()=>lookup($('#k_si').value,$('#k_msg'),$('#k_fill'),e=>{$('#k_si').value=e.siret||e.siren;$('#k_nom').value=e.nom;$('#k_ad').value=e.adresse+'\n'+e.ville;$('#k_tv').value=e.tva});
  $('#k_si').addEventListener('input',e=>{if(e.target.value.replace(/\D/g,'').length===14)$('#k_fill').click()});
  $('#fCli').addEventListener('submit',async e=>{e.preventDefault();const body={nom:$('#k_nom').value.trim(),siret:$('#k_si').value.replace(/\s/g,''),tva:$('#k_tv').value.trim(),email:$('#k_em').value.trim(),tel:$('#k_te').value.trim(),adresse:$('#k_ad').value.trim()};
    if(await safe(()=>n?db.collection('clients').add(body):db.doc('clients/'+c.id).set(body))){close();toast(n?'Client créé':'Client enregistré')}});
}
async function upsertClient(b){if(!b.client||b.client==='Client à compléter'||S.cli.some(c=>String(c.nom||'').toLowerCase()===b.client.toLowerCase()))return;await safe(()=>db.collection('clients').add({nom:b.client,siret:b.clientSiret||'',tva:b.clientTva||'',adresse:b.clientAdr||'',email:'',tel:''}))}

/* ---------- devis ---------- */
const DST={envoye:'Envoyé',accepte:'Accepté',refuse:'Refusé',facture:'Facturé'};
function renderDevis(){
  const L=S.dev.filter(d=>inYear(d.date)).sort((a,b)=>(b.date+b.numero).localeCompare(a.date+a.numero));
  if(!L.length){$('#devList').innerHTML=`<div class="empty"><strong>Aucun devis en ${S.Y}</strong>Fais un devis : quand le client l'accepte, il devient une facture d'un clic.</div>`;return}
  $('#devList').innerHTML=`<div class="scroll"><table class="stack"><thead><tr><th>N°</th><th>Date</th><th>Client</th><th class="r">HT</th><th class="r">TTC</th><th>Statut</th><th></th></tr></thead><tbody>${L.map(d=>{const t=invT(d);const exp=d.statut==='envoye'&&d.validite&&d.validite<today();return`<tr><td data-l="N°"><b>${esc(d.numero)}</b></td><td data-l="Date">${esc(frDate(d.date))}</td><td data-l="Client">${esc(d.client)}</td><td class="r" data-l="HT">${esc(eur(t.ht))}</td><td class="r" data-l="TTC">${esc(eur(t.ttc))}</td><td data-l="Statut">${d.statut==='facture'?`<span class="tag ok">Facturé ${esc(d.factureNum||'')}</span>`:`<select data-dst="${esc(d.id)}" style="margin:0;width:auto">${['envoye','accepte','refuse'].map(k=>`<option value="${k}"${d.statut===k?' selected':''}>${DST[k]}</option>`).join('')}</select>${exp?' <span class="tag no">Expiré</span>':''}`}</td><td class="acts"><button class="btn g s" data-dpdf="${esc(d.id)}">PDF</button><button class="btn g s" data-ed="${esc(d.id)}">Modifier</button>${d.statut!=='facture'&&d.statut!=='refuse'?`<button class="btn s" data-tofac="${esc(d.id)}">Facturer</button>`:''}</td></tr>`}).join('')}</tbody></table></div>`;
}
async function devisToFacture(d){
  const k=Math.max(1,num(S.cfg.next||1));const date=today();
  const body={client:d.client,clientSiret:d.clientSiret||'',clientTva:d.clientTva||'',clientAdr:d.clientAdr||'',date,echeance:addDays(date,num(S.cfg.delai??30)),taux:num(d.taux??20),lignes:(d.lignes||[]).map(l=>({...l})),payee:false,datePaiement:'',devisNum:d.numero,numero:(S.cfg.pref||'F')+'-'+date.slice(0,4)+'-'+String(k).padStart(4,'0')};
  if(!await safe(()=>db.collection('factures').add(body)))return;
  await safe(()=>db.doc('config/societe').set({...S.cfg,next:k+1}));
  await safe(()=>db.doc('devis/'+d.id).update({statut:'facture',factureNum:body.numero}));
  toast('Facture '+body.numero+' créée à partir du devis '+d.numero);
}

/* ---------- relances ---------- */
function renderRelances(){
  const t=today();const L=S.inv.filter(f=>!f.payee&&f.echeance&&f.echeance<t).map(f=>({f,j:Math.round((new Date(t)-new Date(f.echeance))/864e5)})).sort((a,b)=>b.j-a.j);
  if(!L.length){$('#relList').innerHTML=`<div class="empty"><strong>Aucun retard de paiement</strong>Les factures non payées après leur échéance apparaîtront ici.</div>`;return}
  $('#relList').innerHTML=`<p class="hint">${L.length} facture${L.length>1?'s':''} en retard · ${esc(eur(L.reduce((s,x)=>s+invT(x.f).ttc,0)))} à récupérer.</p><div class="scroll"><table class="stack"><thead><tr><th>Client</th><th>Facture</th><th class="r">Montant TTC</th><th class="r">Retard</th><th>Dernière relance</th><th></th></tr></thead><tbody>${L.map(({f,j})=>{const r=(f.relances||[]).slice(-1)[0];return`<tr><td data-l="Client"><b>${esc(f.client)}</b></td><td data-l="Facture">${esc(f.numero)} · échéance ${esc(frDate(f.echeance))}</td><td class="r" data-l="Montant">${esc(eur(invT(f).ttc))}</td><td class="r" data-l="Retard"><span class="tag no">${j} jour${j>1?'s':''}</span></td><td data-l="Dernière relance">${r?esc(frDate(r))+' ('+(f.relances.length)+')':'Jamais'}</td><td class="acts"><button class="btn s" data-rel="${esc(f.id)}">Relancer</button></td></tr>`}).join('')}</tbody></table></div>`;
}
function relForm(f){
  const t=invT(f),n=(f.relances||[]).length,c=S.cli.find(x=>x.nom===f.client)||{};
  const txt=`Objet : ${n?'Nouvelle relance':'Relance'} – facture ${f.numero}\n\nBonjour,\n\nSauf erreur de notre part, la facture ${f.numero} du ${frDate(f.date)}, d'un montant de ${eur(t.ttc)} TTC, arrivée à échéance le ${frDate(f.echeance)}, reste impayée à ce jour.\n\nNous vous remercions de bien vouloir procéder à son règlement dans les meilleurs délais${S.cfg.iban?', par virement sur le compte IBAN '+S.cfg.iban:''}.\n${n>=1?'\nNous vous rappelons qu\'en cas de retard de paiement, des pénalités au taux de 3 fois le taux d\'intérêt légal ainsi qu\'une indemnité forfaitaire de 40 € pour frais de recouvrement sont exigibles (article L441-10 du Code de commerce).\n':''}\nSi le règlement a déjà été effectué, merci de ne pas tenir compte de ce message.\n\nCordialement,\n${S.cfg.nom||''}`;
  open(`<h2>Relancer ${esc(f.client)}</h2><p class="hint">${c.email?'Email du client : <b>'+esc(c.email)+'</b>. ':''}Copie ce message dans ton email, puis note la relance.</p><label>Message<textarea id="r_txt" rows="14">${esc(txt)}</textarea></label><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn g" id="r_copy">Copier le message</button><button class="btn" id="r_ok">Noter la relance d'aujourd'hui</button><button class="btn g" id="cx">Fermer</button></div>`);
  $('#cx').onclick=close;
  $('#r_copy').onclick=async()=>{try{await navigator.clipboard.writeText($('#r_txt').value);toast('Message copié')}catch(e){$('#r_txt').select();toast('Sélectionne le texte et copie-le avec Ctrl+C')}};
  $('#r_ok').onclick=async()=>{if(await safe(()=>db.doc('factures/'+f.id).update({relances:[...(f.relances||[]),today()]}))){close();toast('Relance notée')}};
}

/* ---------- paie ---------- */
function renderPaie(){
  $('#payY').textContent=S.Y;
  const L=S.pay.filter(x=>x.mois&&+x.mois.slice(0,4)===S.Y).sort((a,b)=>b.mois.localeCompare(a.mois)||String(a.salarie).localeCompare(String(b.salarie)));
  if(!L.length){$('#payList').innerHTML=`<div class="empty"><strong>Aucun bulletin en ${S.Y}</strong>Après avoir validé le mois dans le TESE, recopie ici le brut, le net, le prélèvement à la source et les charges.</div>`;return}
  const T={brut:0,net:0,pas:0,cotSal:0,cotPat:0,cout:0};
  const rows=L.map(x=>{const t=payT(x);for(const k in T)T[k]+=t[k];const paid=S.bank.find(b=>num(b.montant)<0&&Math.abs(-num(b.montant)-t.net)<0.011&&b.date.slice(0,7)>=x.mois&&b.date<=addDays(endOfMonth(x.mois),20));
    return`<tr><td data-l="Mois"><b>${esc(MOIS[+x.mois.slice(5,7)-1])}</b></td><td data-l="Salarié">${esc(x.salarie)}</td><td class="r" data-l="Brut">${esc(eur(t.brut))}</td><td class="r" data-l="Net payé">${esc(eur(t.net))}</td><td class="r" data-l="Impôt (PAS)">${esc(eur(t.pas))}</td><td class="r" data-l="Charges sal.">${esc(eur(t.cotSal))}</td><td class="r" data-l="Charges pat.">${esc(eur(t.cotPat))}</td><td class="r" data-l="Coût total"><b>${esc(eur(t.cout))}</b></td><td data-l="Virement">${paid?`<span class="tag ok">Trouvé le ${esc(frDate(paid.date))}</span>`:'<span class="tag">Pas trouvé</span>'}${t.ecart?` <span class="tag no">écart ${esc(eur(t.ecart))}</span>`:''}</td><td class="acts">${x.genere?`<button class="btn g s" data-bpdf="${esc(x.id)}">PDF</button>`:''}<button class="btn g s" data-epay="${esc(x.id)}">Modifier</button></td></tr>`}).join('');
  $('#payList').innerHTML=`<div class="scroll"><table class="stack"><thead><tr><th>Mois</th><th>Salarié</th><th class="r">Brut</th><th class="r">Net payé</th><th class="r">Impôt (PAS)</th><th class="r">Charges sal.</th><th class="r">Charges pat.</th><th class="r">Coût total</th><th>Virement</th><th></th></tr></thead><tbody>${rows}<tr class="q"><td>Total ${S.Y}</td><td></td>${['brut','net','pas','cotSal','cotPat','cout'].map(k=>`<td class="r">${esc(eur(T[k]))}</td>`).join('')}<td></td><td></td></tr></tbody></table></div>`;
}
function payForm(x){
  const n=!x;const prev=[...S.pay].sort((a,b)=>b.mois.localeCompare(a.mois))[0];x=x||{mois:today().slice(0,7),salarie:prev?prev.salarie:''};
  const names=[...new Set(S.pay.map(p=>p.salarie).filter(Boolean))];
  open(`<h2>${n?'Ajouter un bulletin':'Modifier le bulletin'}</h2><p class="hint">Recopie les chiffres du bulletin généré par le TESE.</p><form id="fPay"><div class="g2"><label>Mois<input id="y_m" type="month" required value="${esc(x.mois)}"></label><label>Salarié<input id="y_s" list="dlSal" required value="${esc(x.salarie)}"></label><label>Salaire brut<input id="y_b" inputmode="decimal" required value="${esc(x.brut)}"></label><label>Net payé au salarié<input id="y_n" inputmode="decimal" required value="${esc(x.net)}"></label><label>Impôt prélevé à la source<input id="y_p" inputmode="decimal" value="${esc(x.pas)}"></label><label>Cotisations salariales<input id="y_cs" inputmode="decimal" value="${esc(x.cotSal)}" placeholder="calculé : brut − net − impôt"></label><label>Cotisations patronales<input id="y_cp" inputmode="decimal" value="${esc(x.cotPat)}"></label><label>Coût total employeur<input id="y_ct" readonly tabindex="-1"></label></div>
  <datalist id="dlSal">${names.map(s=>`<option value="${esc(s)}">`).join('')}</datalist>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">${n?'Ajouter':'Enregistrer'}</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="del">Supprimer</button>'}</div></form>`);
  $('#cx').onclick=close;delBtn('paie',x.id,'Bulletin supprimé');
  const u=()=>$('#y_ct').value=eur(num($('#y_b').value)+num($('#y_cp').value));['#y_b','#y_cp'].forEach(s=>$(s).addEventListener('input',u));u();
  $('#fPay').addEventListener('submit',async e=>{e.preventDefault();const cs=$('#y_cs').value.trim();const body={mois:$('#y_m').value,salarie:$('#y_s').value.trim(),brut:num($('#y_b').value),net:num($('#y_n').value),pas:num($('#y_p').value),cotSal:cs===''?'':num(cs),cotPat:num($('#y_cp').value)};
    if(await safe(()=>n?db.collection('paie').add(body):db.doc('paie/'+x.id).set(body))){close();toast('Bulletin enregistré')}});
}

/* ---------- résultat et trésorerie ---------- */
function resultat(y){
  const E=entries(d=>inYear(d,y));const sum=f=>r2(E.filter(e=>f(e.c)).reduce((s,e)=>s+e.de-e.cr,0));
  const ca=-sum(c=>c.startsWith('70'));const achats=sum(c=>c==='607');
  const sd=stockValue((y-1)+'-12-31'),sf=stockValue(y+'-12-31');const vs=r2(sd-sf);
  const ext={};E.filter(e=>e.c[0]==='6'&&!['607','641','645'].includes(e.c)&&!/^(603|695)/.test(e.c)).forEach(e=>ext[e.c]=r2((ext[e.c]||0)+e.de-e.cr));
  const extT=r2(Object.values(ext).reduce((s,v)=>s+v,0));const sal=sum(c=>c==='641'),soc=sum(c=>c==='645');
  const att=sum(c=>c==='471');
  const autP=-sum(c=>/^7[1-9]/.test(c));const res=r2(ca+autP-achats-vs-extT-sal-soc);
  const plaf=num(S.cfg.isPlafond||42500),red=S.cfg.isReduit!=='non';
  const is=res<=0?0:r2(red?0.15*Math.min(res,plaf)+0.25*Math.max(0,res-plaf):0.25*res);
  const months=Array.from({length:12},(_,i)=>{const m=y+'-'+pad(i+1);const Em=E.filter(e=>e.d.startsWith(m));return{ca:r2(-Em.filter(e=>e.c.startsWith('70')).reduce((s,e)=>s+e.de-e.cr,0)),ch:r2(Em.filter(e=>e.c[0]==='6'&&!/^(603|695)/.test(e.c)).reduce((s,e)=>s+e.de-e.cr,0))}});
  return{ca,autP,achats,sd,sf,vs,ext,extT,sal,soc,att,res,is,net:r2(res-is),months};
}
function tresorerie(){
  const t=today();let solde=null,base='';
  if(S.cfg.soldeBanque!==''&&S.cfg.soldeBanque!=null&&S.cfg.soldeDate){solde=r2(num(S.cfg.soldeBanque)+S.bank.filter(b=>b.date>S.cfg.soldeDate).reduce((s,b)=>s+num(b.montant),0));base='solde du '+frDate(S.cfg.soldeDate)+' + mouvements importés'}
  const ex=b=>b.lien&&b.lien.type==='other'&&['interne','perso'].includes(b.lien.id);
  const m0=t.slice(0,7);const prevM=[1,2,3].map(k=>{const[y,m]=m0.split('-').map(Number);const d=new Date(y,m-1-k,1);return d.getFullYear()+'-'+pad(d.getMonth()+1)});
  const out=r2(prevM.reduce((s,m)=>s+S.bank.filter(b=>b.date.startsWith(m)&&num(b.montant)<0&&!ex(b)).reduce((a,b)=>a-num(b.montant),0),0)/3);
  const rows=[];let cur=solde;
  for(let k=0;k<3;k++){const[y,m]=m0.split('-').map(Number);const d=new Date(y,m-1+k,1);const mm=d.getFullYear()+'-'+pad(d.getMonth()+1);
    const enc=r2(S.inv.filter(f=>!f.payee&&(k===0?(f.echeance||f.date).slice(0,7)<=mm:(f.echeance||f.date).startsWith(mm))).reduce((s,f)=>s+invT(f).ttc,0));
    let tva=0;const mon=d.getMonth()+1;if([1,4,7,10].includes(mon)){const q=mon===1?4:(mon-1)/3,yy=mon===1?d.getFullYear()-1:d.getFullYear();tva=Math.max(0,tvaQ(yy,q).net)}
    const fin=cur==null?null:r2(cur+enc-out-tva);rows.push({mm,enc,out,tva,fin});cur=fin}
  return{solde,base,rows,out};
}
function renderResultat(){
  const R=resultat(S.Y);
  $('#rLab').textContent=(R.res<0?'Perte estimée ':'Bénéfice estimé ')+S.Y+' avant impôt';
  $('#rNum').textContent=eur(R.res);
  $('#rSub').textContent='Ventes '+eur(R.ca)+' − charges '+eur(r2(R.ca-R.res))+'.';
  const mc=r2(R.ca-R.achats-R.vs);$('#rKey').innerHTML=[['Marge commerciale',mc,R.ca?Math.round(mc/R.ca*100)+' % des ventes':''],['Frais généraux',R.extT,''],['Salaires et charges',r2(R.sal+R.soc),''],['Valeur du stock au 31/12',R.sf,'']].map(([l,v,x])=>`<div style="display:flex;justify-content:space-between;gap:12px;border-top:1px solid rgba(0,0,0,.18);padding:8px 0;font-size:15px"><span>${esc(l)}${x?' <span style="opacity:.7">· '+esc(x)+'</span>':''}</span><b style="white-space:nowrap">${esc(eur(v))}</b></div>`).join('');
  $('#rIs').textContent=R.res>0?'Impôt sur les sociétés estimé : '+eur(R.is)+(S.cfg.isReduit!=='non'?' (15 % jusqu\'à '+eur(num(S.cfg.isPlafond||42500))+', puis 25 %)':' (25 %)')+'. Bénéfice après impôt : '+eur(R.net)+'.':'Pas d\'impôt sur les sociétés sur une perte.';
  const mx=Math.max(1,...R.months.map(m=>Math.max(m.ca,m.ch)));
  $('#rBars').innerHTML=R.months.map((m,i)=>`<div class="mrow" style="padding:3px 0"><div><b>${['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'][i]}</b></div><div class="bars"><div class="bar"><i style="width:${Math.max(0,m.ca)/mx*100}%"></i><span>${esc(eur(m.ca))}</span></div><div class="bar d"><i style="width:${Math.max(0,m.ch)/mx*100}%"></i><span>${esc(eur(m.ch))}</span></div></div></div>`).join('');
  const line=(l,v,cls)=>`<tr${cls?` class="${cls}"`:''}><td>${l}</td><td class="r">${esc(eur(v))}</td></tr>`;
  $('#rTable').innerHTML='<tbody>'+line('<b>Ventes de marchandises (707)</b>',R.ca)+line('Achats de marchandises et droits de douane (607)',-R.achats)+line('Variation de stock (début '+eur(R.sd)+', fin '+eur(R.sf)+')',-R.vs)+line('<b>Marge commerciale</b>',r2(R.ca-R.achats-R.vs),'')+Object.entries(R.ext).sort((a,b)=>b[1]-a[1]).map(([c,v])=>line(esc(accLab(c)||c)+' ('+c+')',-v)).join('')+line('Salaires bruts (641)',-R.sal)+line('Charges sociales patronales (645)',-R.soc)+line('Résultat avant impôt',R.res,'q')+line('Impôt sur les sociétés estimé',-R.is)+line('<b>Résultat net estimé</b>',R.net)+'</tbody>';
  const T=tresorerie();
  $('#tTres').innerHTML=`<div class="tile" style="border:1px solid var(--line);margin-bottom:12px"><small>Argent sur le compte aujourd'hui</small><div class="num">${T.solde==null?'—':esc(eur(T.solde))}</div><small>${T.solde==null?'Indique ton solde bancaire et sa date dans l\'onglet Société.':esc(T.base)}</small></div>
  <div class="scroll"><table><thead><tr><th>Mois</th><th class="r">À encaisser</th><th class="r">Dépenses habituelles</th><th class="r">TVA à payer</th><th class="r">Solde prévu</th></tr></thead><tbody>${T.rows.map(r=>`<tr><td>${esc(MOIS[+r.mm.slice(5)-1])}</td><td class="r">${esc(eur(r.enc))}</td><td class="r">−${esc(eur(r.out))}</td><td class="r">${r.tva?'−'+esc(eur(r.tva)):'—'}</td><td class="r"><b class="${r.fin!=null&&r.fin<0?'bad':''}">${r.fin==null?'—':esc(eur(r.fin))}</b></td></tr>`).join('')}</tbody></table></div><p class="note">Dépenses habituelles : moyenne de tes sorties d'argent des 3 derniers mois (hors virements internes et associés). À encaisser : factures non payées, par échéance.</p>`;
  $('#rNote').innerHTML=(R.att?`<span class="bad">${esc(eur(Math.abs(R.att)))} de mouvements bancaires ne sont pas encore classés</span> (compte d'attente 471) : classe-les dans l'onglet Banque pour un résultat juste. `:'')+'Estimation à faire valider par ton expert-comptable : elle ne tient pas compte des amortissements, des charges à payer ni des régularisations de fin d\'année. Les dépenses classées directement depuis la banque sont comptées TTC.';
}
function renderCompta(){
  const E=entries(d=>inYear(d));const B=balance(E);const tot=B.reduce((s,b)=>({de:s.de+b.de,cr:s.cr+b.cr}),{de:0,cr:0});
  $('#balY').textContent=S.Y;
  $('#balTable').innerHTML=B.length?`<thead><tr><th>Compte</th><th>Intitulé</th><th class="r">Débit</th><th class="r">Crédit</th><th class="r">Solde</th></tr></thead><tbody>${B.map(b=>`<tr><td><b>${esc(b.c)}</b></td><td>${esc(accLab(b.c))}</td><td class="r">${esc(eur(b.de))}</td><td class="r">${esc(eur(b.cr))}</td><td class="r">${esc(eur(b.solde))}</td></tr>`).join('')}<tr class="q"><td>Total</td><td>${Math.abs(tot.de-tot.cr)<0.01?'Équilibrée':'Écart '+esc(eur(tot.de-tot.cr))}</td><td class="r">${esc(eur(tot.de))}</td><td class="r">${esc(eur(tot.cr))}</td><td></td></tr></tbody>`:'<tbody><tr><td>Aucune écriture cette année.</td></tr></tbody>';
}
function fec(y){
  const E=entries(d=>inYear(d,y));const nums={};let k=0;
  const H=['JournalCode','JournalLib','EcritureNum','EcritureDate','CompteNum','CompteLib','CompAuxNum','CompAuxLib','PieceRef','PieceDate','EcritureLib','Debit','Credit','EcritureLet','DateLet','ValidDate','Montantdevise','Idevise'];
  const d8=d=>d.replace(/-/g,''),a=v=>v.toFixed(2).replace('.',','),cl=s=>String(s||'').replace(/[\t\r\n|]/g,' ');
  const rows=E.map(e=>{const key=e.j+'|'+e.p;if(!nums[key])nums[key]=++k;const aux=(e.c==='411'||e.c==='401'||e.c==='421')&&e.aux?(e.c==='411'?'C':e.c==='401'?'F':'S')+keyOf(e.aux).replace(/ /g,'').toUpperCase().slice(0,12):'';
    return[e.j,JLIB[e.j],e.j+String(nums[key]).padStart(6,'0'),d8(e.d),e.c,accLab(e.c)||e.c,aux,aux?cl(e.aux):'',cl(e.p),d8(e.d),cl(e.l),a(e.de),a(e.cr),'','',d8(e.d),'',''].join('\t')});
  return[H.join('\t'),...rows].join('\r\n');
}

