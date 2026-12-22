/* ---------- bilan et liasse fiscale (2033-A / 2033-B) ---------- */
const OUV_F=[['annee','Premier exercice suivi dans le logiciel (année)','int'],['capital','Capital social (101)','dec'],['reserveLegale','Réserve légale (1061)','dec'],['reserves','Autres réserves (1068)','dec'],['ran','Report à nouveau au début (110 ou 119, perte en négatif)','dec'],['immoBrut','Immobilisations corporelles, valeur brute (21)','dec'],['immoAmort','Amortissements cumulés (281)','dec'],['immoFin','Immobilisations financières : dépôts de garantie (27)','dec'],['banque','Banque au début de l\'exercice (512)','dec'],['clients','Clients restant à encaisser au début (411)','dec'],['autresCreances','Autres créances au début (TVA à récupérer…)','dec'],['emprunts','Emprunts restant dus au début (164)','dec'],['fournisseurs','Fournisseurs restant à payer au début (401)','dec'],['cca','Compte courant d\'associé au début (455)','dec'],['autresDettes','Autres dettes au début (TVA, URSSAF, impôts…)','dec']];
function firstDataYear(){const ys=[...S.inv.map(x=>x.date),...S.buy.map(x=>x.date),...S.bank.map(x=>x.date),...S.pay.map(x=>x.mois)].filter(Boolean).map(d=>+String(d).slice(0,4)).filter(Boolean);return ys.length?Math.min(...ys):S.Y}
function ouvYear(){const O=S.ouv||{};return parseInt(O.annee)||firstDataYear()}
function ouvTotals(){const O=S.ouv||{},y0=ouvYear(),st=stockValue((y0-1)+'-12-31');
  const actif=r2(num(O.immoBrut)-num(O.immoAmort)+num(O.immoFin)+st+num(O.banque)+num(O.clients)+num(O.autresCreances));
  const passif=r2(num(O.capital)+num(O.reserveLegale)+num(O.reserves)+num(O.ran)+num(O.emprunts)+num(O.fournisseurs)+num(O.cca)+num(O.autresDettes));
  return{actif,passif,st,ecart:r2(actif-passif)}}
function bilanData(y){
  const O=S.ouv||{},y0=ouvYear(),fin=y+'-12-31';
  if(y<y0)return null;
  const E=entries(d=>!!d&&d>=y0+'-01-01'&&d<=fin);const bal={};E.forEach(e=>{bal[e.c]=r2((bal[e.c]||0)+e.de-e.cr)});
  const sum=re=>r2(Object.entries(bal).filter(([c])=>re.test(c)).reduce((s,[,v])=>s+v,0));
  const R={};let prior=0,isCum=0;for(let k=y0;k<=y;k++){const r=resultat(k);R[k]=r;isCum+=r.is;if(k<y)prior+=r.net}
  const cur=R[y];const sf=stockValue(fin);
  const grp=[['Personnel et organismes sociaux',/^4[23]/],['État : TVA et impôts',/^44/],['Associés',/^45/],['Compte d\'attente et virements internes',/^(46|47|58)/]];
  const G=grp.map(([l,re])=>{let v=sum(re);if(l.startsWith('État'))v=r2(v-isCum);return{l,v}});
  const banque=r2(num(O.banque)+sum(/^51/));const four=r2(-sum(/^40/)),cli=sum(/^41/);
  const ass=G.find(g=>g.l==='Associés');
  const A={'010':0,'012':0,'014':sum(/^20/),'016':-sum(/^280/),'028':r2(num(O.immoBrut)+sum(/^2[1-3]/)),'030':r2(num(O.immoAmort)-sum(/^28[1-3]/)),'040':r2(num(O.immoFin)+sum(/^2[67]/)),'050':0,'060':sf,'064':Math.max(0,sum(/^409/)),
    '068':r2(num(O.clients)+Math.max(0,cli)),'072':r2(num(O.autresCreances)+Math.max(0,-four)+G.filter(g=>g.v>0).reduce((s,g)=>s+g.v,0)),'080':0,'084':Math.max(0,banque),'092':Math.max(0,sum(/^486/)),'062':-sum(/^39/),'070':-sum(/^491/)};
  const P={'120':num(O.capital),'124':0,'126':num(O.reserveLegale),'130':0,'132':num(O.reserves),'134':r2(num(O.ran)+prior),'136':cur.net,'140':0,'154':Math.max(0,-sum(/^15/)),
    '156':r2(num(O.emprunts)-sum(/^16/)+Math.max(0,-banque)),'164':Math.max(0,-cli),'166':r2(num(O.fournisseurs)+Math.max(0,four)),
    '169':r2(num(O.cca)+Math.max(0,-(ass?ass.v:0))),'172':r2(num(O.cca)+num(O.autresDettes)+G.filter(g=>g.v<0).reduce((s,g)=>s-g.v,0)),'174':Math.max(0,-sum(/^487/))};
  A['044']=r2(A['014']+A['028']+A['040']);A['048']=r2(A['016']+A['030']);A['096']=r2(A['060']+A['064']+A['068']+A['072']+A['084']+A['092']);A['098']=r2(A['062']+A['070']);
  A['110']=r2(A['044']+A['096']);A['112']=r2(A['048']+A['098']);A.net=r2(A['110']-A['112']);
  P['142']=r2(P['120']+P['126']+P['132']+P['134']+P['136']);P['176']=r2(P['156']+P['164']+P['166']+P['172']+P['174']);P['180']=r2(P['142']+P['154']+P['176']);
  return{y,y0,A,P,G,cur,sf,banque,isCum,ecart:r2(A.net-P['180']),attente:sum(/^471/),ouv:ouvTotals()};
}
function liasseB(y){
  const E=entries(d=>inYear(d,y));const s=re=>r2(E.filter(e=>re.test(e.c)).reduce((a,e)=>a+e.de-e.cr,0));const R=resultat(y);
  const L={'210':-s(/^707/),'214':-s(/^70[1-5]/),'218':-s(/^70[68]/),'222':0,'224':0,'226':-s(/^74/),'230':-s(/^(75|78)/)};
  L['232']=r2(L['210']+L['214']+L['218']+L['226']+L['230']);
  Object.assign(L,{'234':s(/^607/),'236':R.vs,'238':s(/^60[12]/),'240':0,'242':s(/^(60[456]|60[89]|61|62)/),'244':s(/^63/),'250':s(/^64[1-4]/),'252':s(/^64[5-8]/),'254':s(/^681[12]/),'256':s(/^681[5-7]/),'262':s(/^65/)});
  L['264']=r2(['234','236','238','240','242','244','250','252','254','256','262'].reduce((a,k)=>a+L[k],0));
  L['270']=r2(L['232']-L['264']);L['280']=-s(/^76/);L['290']=-s(/^77/);L['294']=s(/^66/);L['300']=s(/^67/);L['306']=R.is;
  L['310']=r2(L['270']+L['280']+L['290']-L['294']-L['300']-L['306']);
  return{L,R,attente:R.att};
}
const LIB_A=[['010','Fonds commercial'],['014','Autres immobilisations incorporelles'],['028','Immobilisations corporelles'],['040','Immobilisations financières'],['044','Total I (actif immobilisé)'],['050','Matières premières, approvisionnements, en cours'],['060','Marchandises'],['064','Avances et acomptes versés sur commandes'],['068','Créances clients et comptes rattachés'],['072','Autres créances'],['080','Valeurs mobilières de placement'],['084','Disponibilités'],['092','Charges constatées d\'avance'],['096','Total II (actif circulant)'],['110','Total général (I + II)']];
const AMORT={'010':'012','014':'016','028':'030','040':'042','044':'048','050':'052','060':'062','064':'066','068':'070','072':'074','080':'082','084':'086','092':'094','096':'098','110':'112'};
const LIB_P=[['120','Capital social'],['124','Écarts de réévaluation'],['126','Réserve légale'],['130','Réserves réglementées'],['132','Autres réserves'],['134','Report à nouveau'],['136','Résultat de l\'exercice (bénéfice ou perte)'],['140','Provisions réglementées'],['142','Total I (capitaux propres)'],['154','Provisions pour risques et charges (Total II)'],['156','Emprunts et dettes assimilées'],['164','Avances et acomptes reçus sur commandes en cours'],['166','Fournisseurs et comptes rattachés'],['172','Autres dettes'],['169','dont comptes courants d\'associés'],['174','Produits constatés d\'avance'],['176','Total III (dettes)'],['180','Total général (I + II + III)']];
const LIB_B=[['210','Ventes de marchandises'],['214','Production vendue : biens'],['218','Production vendue : services'],['222','Production stockée'],['224','Production immobilisée'],['226','Subventions d\'exploitation reçues'],['230','Autres produits'],['232','Total des produits d\'exploitation hors TVA (I)'],['234','Achats de marchandises (y compris droits de douane)'],['236','Variation de stock (marchandises)'],['238','Achats de matières premières et autres approvisionnements'],['240','Variation de stock (matières premières)'],['242','Autres charges externes'],['244','Impôts, taxes et versements assimilés'],['250','Rémunérations du personnel'],['252','Charges sociales'],['254','Dotations aux amortissements'],['256','Dotations aux provisions'],['262','Autres charges'],['264','Total des charges d\'exploitation (II)'],['270','Résultat d\'exploitation (I − II)'],['280','Produits financiers (III)'],['290','Produits exceptionnels (IV)'],['294','Charges financières (V)'],['300','Charges exceptionnelles (VI)'],['306','Impôt sur les bénéfices (VII) (estimé)'],['310','Bénéfice ou perte']];
const euro0=v=>Math.round(v).toLocaleString('fr-FR').replace(/[  ]/g,' ');
function renderBilan(){
  const box=$('#bilanBox');if(!box)return;const B=bilanData(S.Y);$('#bilY').textContent=S.Y;
  if(!B){box.innerHTML=`<p class="hint">Le premier exercice suivi est ${ouvYear()} : pas de bilan avant.</p>`;$('#liasseBox').innerHTML='';return}
  const tot=k=>/^(044|096|110|142|176|180)$/.test(k);
  const la=LIB_A.map(([k,l])=>{const b=B.A[k]||0,a=B.A[AMORT[k]]||0;return`<tr${tot(k)?' class="q"':''}><td>${esc(l)}</td><td class="r">${esc(eur(b))}</td><td class="r">${a?esc(eur(a)):''}</td><td class="r">${esc(eur(r2(b-a)))}</td></tr>`}).join('');
  const lp=LIB_P.map(([k,l])=>`<tr${tot(k)?' class="q"':''}><td>${k==='169'?'<span style="padding-left:14px;opacity:.8">'+esc(l)+'</span>':esc(l)}</td><td class="r">${esc(eur(B.P[k]||0))}</td></tr>`).join('');
  const ok=Math.abs(B.ecart)<0.01,o=B.ouv;
  box.innerHTML=`<div class="g2" style="gap:24px"><div><h3>Actif</h3><div class="scroll"><table><thead><tr><th></th><th class="r">Brut</th><th class="r">Amort.</th><th class="r">Net</th></tr></thead><tbody>${la}</tbody></table></div></div><div><h3>Passif</h3><div class="scroll"><table><thead><tr><th></th><th class="r">Montant</th></tr></thead><tbody>${lp}</tbody></table></div></div></div>
  <p class="${ok?'hint':'hint bad'}">${ok?'Le bilan est équilibré : actif = passif = '+esc(eur(B.A.net))+'.':'Écart entre actif et passif : '+esc(eur(B.ecart))+'. '+(Math.abs(o.ecart)>=0.01?'Le bilan d\'ouverture n\'est pas équilibré (écart '+esc(eur(o.ecart))+') : complète-le avec le dernier bilan de ton expert-comptable.':'Il manque probablement des opérations (relevés bancaires non importés, bilan d\'ouverture incomplet).')}</p>
  ${B.attente?`<p class="hint bad">${esc(eur(Math.abs(B.attente)))} sont encore en compte d'attente (471) : classe-les dans l'onglet Banque, sinon ils restent dans « Autres créances » ou « Autres dettes ».</p>`:''}
  <p class="note">Banque au 31/12 d'après les écritures : ${esc(eur(B.banque))}${S.cfg.soldeBanque!==''&&S.cfg.soldeBanque!=null&&S.cfg.soldeDate?' · compare avec ton relevé Qonto du 31/12':''}. Stock de marchandises au coût moyen : ${esc(eur(B.sf))}. Impôt sur les sociétés estimé et pas encore réglé : compris dans « Autres dettes » s'il n'a pas été payé. Résultats des années précédentes ajoutés au report à nouveau tant que l'affectation n'est pas votée.</p>`;
  const L=liasseB(S.Y);const lb=LIB_B.map(([k,l])=>`<tr${/^(232|264|270|310)$/.test(k)?' class="q"':''}><td><b>${k}</b></td><td>${esc(l)}</td><td class="r">${esc(euro0(L.L[k]||0))}</td></tr>`).join('');
  const la2=LIB_A.map(([k,l])=>`<tr${tot(k)?' class="q"':''}><td><b>${k}${B.A[AMORT[k]]?' / '+AMORT[k]:''}</b></td><td>${esc(l)}</td><td class="r">${esc(euro0(B.A[k]||0))}${B.A[AMORT[k]]?' / '+esc(euro0(B.A[AMORT[k]])):''}</td></tr>`).join('');
  const lp2=LIB_P.map(([k,l])=>`<tr${tot(k)?' class="q"':''}><td><b>${k}</b></td><td>${esc(l)}</td><td class="r">${esc(euro0(B.P[k]||0))}</td></tr>`).join('');
  $('#liasseBox').innerHTML=`<div class="g2" style="gap:24px"><div><h3>2033-A · Bilan simplifié</h3><div class="scroll"><table><thead><tr><th>Ligne</th><th>Rubrique</th><th class="r">Montant (€)</th></tr></thead><tbody><tr><td colspan="3"><b>Actif</b> (brut / amortissements)</td></tr>${la2}<tr><td colspan="3"><b>Passif</b></td></tr>${lp2}</tbody></table></div></div>
  <div><h3>2033-B · Compte de résultat simplifié</h3><div class="scroll"><table><thead><tr><th>Ligne</th><th>Rubrique</th><th class="r">Montant (€)</th></tr></thead><tbody>${lb}</tbody></table></div></div></div>
  <p class="note">Montants arrondis à l'euro, comme sur la déclaration. Liasse du régime réel simplifié (formulaires 2033) : si ta société est au réel normal, ce sont les formulaires 2050 à 2059, demande à ton expert-comptable. Les tableaux 2033-C à 2033-G (immobilisations, provisions, résultat fiscal, effectifs) et les écritures d'inventaire (amortissements, charges à payer, produits constatés d'avance) restent à faire par ton expert-comptable. La liasse se dépose en ligne avec ton expert-comptable ou sur impots.gouv.fr.</p>`;
}
function ouvForm(){
  const O=S.ouv||{};const st=stockValue((ouvYear()-1)+'-12-31');
  open(`<h2>Bilan d'ouverture</h2><p class="hint">Les chiffres au 1er janvier du premier exercice suivi ici. Prends-les dans le dernier bilan fait par ton expert-comptable. Si la société vient d'être créée, mets seulement le capital et l'argent en banque. Le stock de départ vient des fiches produits : ${esc(eur(st))}.</p><form id="fOuv"><div class="g2">${OUV_F.map(([k,l,t])=>`<label>${esc(l)}<input id="o_${k}" inputmode="${t==='int'?'numeric':'decimal'}" value="${esc(k==='annee'?(O.annee||ouvYear()):(O[k]??''))}"></label>`).join('')}</div><p class="hint" id="o_chk"></p>
  <div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);
  $('#cx').onclick=close;
  const chk=()=>{const v={};OUV_F.forEach(([k])=>v[k]=num($('#o_'+k).value));const a=r2(v.immoBrut-v.immoAmort+v.immoFin+st+v.banque+v.clients+v.autresCreances),p=r2(v.capital+v.reserveLegale+v.reserves+v.ran+v.emprunts+v.fournisseurs+v.cca+v.autresDettes);$('#o_chk').className=Math.abs(a-p)<0.01?'hint':'hint bad';$('#o_chk').textContent='Actif '+eur(a)+' · passif '+eur(p)+(Math.abs(a-p)<0.01?' · équilibré':' · écart '+eur(a-p))};
  OUV_F.forEach(([k])=>$('#o_'+k).addEventListener('input',chk));chk();
  $('#fOuv').addEventListener('submit',async e=>{e.preventDefault();const b={};OUV_F.forEach(([k,,t])=>{const v=$('#o_'+k).value.trim();b[k]=t==='int'?(parseInt(v)||''):(v===''?'':num(v))});if(await safe(()=>db.doc('config/ouverture').set(b))){close();toast('Bilan d\'ouverture enregistré')}});
}
function liasseRows(){const B=bilanData(S.Y),L=liasseB(S.Y);const rows=[['Formulaire','Ligne','Rubrique','Montant (€)']];if(B){LIB_A.forEach(([k,l])=>{rows.push(['2033-A actif brut',k,l,Math.round(B.A[k]||0)]);if(B.A[AMORT[k]])rows.push(['2033-A actif amortissements',AMORT[k],l,Math.round(B.A[AMORT[k]])])});LIB_P.forEach(([k,l])=>rows.push(['2033-A passif',k,l,Math.round(B.P[k]||0)]))}LIB_B.forEach(([k,l])=>rows.push(['2033-B',k,l,Math.round(L.L[k]||0)]));return rows}
function liassePdf(){
  if(!window.jspdf){toast('Le générateur PDF n\'a pas chargé, recharge la page');return}
  const P=new window.jspdf.jsPDF({unit:'mm',format:'a4'});const c=S.cfg;let y=16;
  const head=t=>{P.setFont('helvetica','bold');P.setFontSize(13);P.text(t,14,y);y+=6;P.setFont('helvetica','normal');P.setFontSize(9);P.text((c.nom||'')+(c.siret?' · SIRET '+c.siret:'')+' · exercice clos le 31/12/'+S.Y,14,y);y+=8};
  const row=(k,l,v,b)=>{if(y>282){P.addPage();y=16}P.setFont('helvetica',b?'bold':'normal');P.setFontSize(9);P.text(String(k),14,y);P.text(P.splitTextToSize(String(l),130)[0],28,y);P.text(String(v),196,y,{align:'right'});y+=5.2};
  const tot=k=>/^(044|096|110|142|176|180|232|264|270|310)$/.test(k);
  head('2033-A · Bilan simplifié (préparation)');const B=bilanData(S.Y);
  if(B){row('','ACTIF','Brut / Amort.',true);LIB_A.forEach(([k,l])=>row(k,l,euro0(B.A[k]||0)+(B.A[AMORT[k]]?' / '+euro0(B.A[AMORT[k]]):''),tot(k)));y+=3;row('','PASSIF','',true);LIB_P.forEach(([k,l])=>row(k,l,euro0(B.P[k]||0),tot(k)))}
  P.addPage();y=16;head('2033-B · Compte de résultat simplifié (préparation)');const L=liasseB(S.Y);LIB_B.forEach(([k,l])=>row(k,l,euro0(L.L[k]||0),tot(k)));
  y+=6;P.setFontSize(8);P.text(P.splitTextToSize('Document de préparation établi à partir de la comptabilité tenue dans le logiciel. À faire vérifier et compléter par l\'expert-comptable (écritures d\'inventaire, tableaux 2033-C à 2033-G) avant le dépôt.',180),14,y);
  save('liasse-2033-'+S.Y+'.pdf',P.output('arraybuffer'));
}
/* ---------- social : retraite et prévoyance, visites médicales, cartes BTP, registre du personnel ---------- */
const VIS_T=['Visite d\'information et de prévention (embauche)','Examen médical d\'aptitude (embauche, poste à risque)','Renouvellement du suivi','Visite intermédiaire (poste à risque)','Visite de reprise','Visite de pré-reprise','Visite de mi-carrière','Visite de fin de carrière','Visite à la demande'];
const SUIVI={vip:['Suivi classique (VIP)',60],vipa:['Suivi adapté (travail de nuit, handicap, moins de 18 ans…)',36],sir:['Suivi renforcé (poste à risque)',24]};
const addMonths=(d,m)=>{const[y,mo,da]=d.split('-').map(Number);const x=new Date(Date.UTC(y,mo-1+m,da));return x.toISOString().slice(0,10)};
const daysTo=d=>Math.round((Date.parse(d)-Date.parse(today()))/864e5);
const actif=s=>!s.sortie||s.sortie>=today();
function visState(s){
  const V=[...(s.visites||[])].sort((a,b)=>String(b.date).localeCompare(String(a.date)));const last=V[0];const su=SUIVI[s.suivi]||SUIVI.vip;
  let due,why;
  if(last){due=last.prochaine||addMonths(last.date,su[1]);why='Prochaine visite'}
  else if(s.entree){due=s.suivi==='sir'?s.entree:addMonths(s.entree,3);why=s.suivi==='sir'?'Examen d\'aptitude avant la prise de poste':'Visite d\'information et de prévention dans les 3 mois après l\'embauche'}
  else{due='';why='Date d\'entrée à renseigner'}
  const d=due?daysTo(due):null;const tag=!actif(s)?'<span class="tag">Parti</span>':d==null?'<span class="tag">À compléter</span>':d<0?`<span class="tag no">En retard de ${-d} j</span>`:d<=60?`<span class="tag no">Dans ${d} j</span>`:'<span class="tag ok">À jour</span>';
  let mc='';if(s.naissance&&actif(s)){const y45=+s.naissance.slice(0,4)+45;if(y45>=+today().slice(0,4)&&!V.some(v=>/mi-carrière/.test(v.type)))mc='Visite de mi-carrière à prévoir en '+y45+' (45 ans, sauf autre âge fixé par ta branche).'}
  return{last,due,why,tag,mc,d,su}}
function payDetail(y){
  const M={};S.pay.filter(p=>p.mois&&+p.mois.slice(0,4)===y).forEach(p=>{const m=M[p.mois]||(M[p.mois]={mois:p.mois,ret:[0,0],comp:[0,0],prev:[0,0],mut:[0,0],sans:0});
    const LL=p.detail&&(p.detail.lignes||p.detail.L);if(!LL){m.sans++;return}
    LL.forEach(l=>{const s=num(l.s),q=num(l.p);if(l.g==='Retraite'){if(/^Sécurité sociale/.test(l.lab)){m.ret[0]+=s;m.ret[1]+=q}else{m.comp[0]+=s;m.comp[1]+=q}}else if(/prévoyance/i.test(l.lab)){m.prev[0]+=s;m.prev[1]+=q}else if(/mutuelle/i.test(l.lab)){m.mut[0]+=s;m.mut[1]+=q}})});
  return Object.values(M).sort((a,b)=>a.mois.localeCompare(b.mois))}
const SOC_F=[['retraite','Caisse de retraite complémentaire (Agirc-Arrco)'],['retraiteNum','N° d\'adhérent retraite'],['prevoyance','Organisme de prévoyance'],['prevoyanceNum','N° de contrat prévoyance'],['mutuelle','Mutuelle d\'entreprise'],['mutuelleNum','N° de contrat mutuelle'],['sante','Service de prévention et de santé au travail'],['santeTel','Téléphone du service de santé au travail'],['btp','Salariés sur des chantiers du BTP (oui ou non)']];
function renderSocial(){
  if(!$('#sv_retraite'))return;const C=S.soc||{};
  // retraite et prévoyance
  const D=payDetail(S.Y);const T={ret:[0,0],comp:[0,0],prev:[0,0],mut:[0,0]};D.forEach(m=>['ret','comp','prev','mut'].forEach(k=>{T[k][0]+=m[k][0];T[k][1]+=m[k][1]}));
  const cell=a=>`<td class="r">${esc(eur(r2(a[0])))}</td><td class="r">${esc(eur(r2(a[1])))}</td>`;
  const orgs=[['Retraite complémentaire',C.retraite,C.retraiteNum],['Prévoyance',C.prevoyance,C.prevoyanceNum],['Mutuelle',C.mutuelle,C.mutuelleNum],['Santé au travail',C.sante,C.santeTel]];
  $('#sv_retraite').innerHTML=`<div class="bar-actions"><h2 style="margin:0">Retraite et prévoyance ${S.Y}</h2><button class="btn g" id="socBtn">Organismes</button></div>
  <div class="g2" style="gap:12px;margin-bottom:18px">${orgs.map(([l,n,x])=>`<div class="tile" style="border:1px solid var(--line)"><small>${esc(l)}</small><div style="font-weight:600">${n?esc(n):'<span class="bad">À renseigner</span>'}</div><small>${esc(x||'')}</small></div>`).join('')}</div>
  ${D.length?`<div class="scroll"><table><thead><tr><th rowspan="2">Mois</th><th colspan="2" class="r">Vieillesse Sécurité sociale (URSSAF)</th><th colspan="2" class="r">Retraite complémentaire</th><th colspan="2" class="r">Prévoyance</th><th colspan="2" class="r">Mutuelle</th></tr><tr><th class="r">Salarié</th><th class="r">Employeur</th><th class="r">Salarié</th><th class="r">Employeur</th><th class="r">Salarié</th><th class="r">Employeur</th><th class="r">Salarié</th><th class="r">Employeur</th></tr></thead><tbody>${D.map(m=>`<tr><td><b>${esc(MOIS[+m.mois.slice(5)-1])}</b>${m.sans?' <span class="tag">'+m.sans+' bulletin(s) recopié(s) sans détail</span>':''}</td>${cell(m.ret)}${cell(m.comp)}${cell(m.prev)}${cell(m.mut)}</tr>`).join('')}<tr class="q"><td>Total ${S.Y}</td>${cell(T.ret)}${cell(T.comp)}${cell(T.prev)}${cell(T.mut)}</tr></tbody></table></div>`:`<div class="empty"><strong>Aucun bulletin en ${S.Y}</strong>Les cotisations de retraite et de prévoyance apparaissent ici dès que tu fais un bulletin depuis la fiche d'un salarié.</div>`}
  <p class="note">Ces cotisations sont déclarées chaque mois par la DSN. La vieillesse de la Sécurité sociale est payée à l'URSSAF ; la retraite complémentaire à ta caisse Agirc-Arrco ; la prévoyance et la mutuelle à leurs organismes. Les taux de prévoyance se règlent dans la fiche de chaque salarié.</p>`;
  $('#socBtn').onclick=socForm;
  // visites médicales
  const A=S.sal.filter(actif).concat(S.sal.filter(s=>!actif(s)));
  $('#sv_visites').innerHTML=`<div class="bar-actions"><h2 style="margin:0">Suivi des visites médicales</h2><button class="btn" id="visNew"${S.sal.length?'':' disabled'}>Ajouter une visite</button></div>
  ${S.sal.length?`<div class="scroll"><table class="stack"><thead><tr><th>Salarié</th><th>Suivi</th><th>Dernière visite</th><th>À faire</th><th>Pour le</th><th>État</th><th></th></tr></thead><tbody>${A.map(s=>{const v=visState(s);return`<tr><td data-l="Salarié"><b>${esc(s.nom)}</b></td><td data-l="Suivi">${esc(v.su[0])}</td><td data-l="Dernière visite">${v.last?esc(frDate(v.last.date))+'<br><small>'+esc(v.last.type)+(v.last.avis?' · '+esc(v.last.avis):'')+'</small>':'Aucune'}</td><td data-l="À faire">${esc(v.why)}${v.mc?'<br><small>'+esc(v.mc)+'</small>':''}</td><td data-l="Pour le">${v.due?esc(frDate(v.due)):'—'}</td><td data-l="État">${v.tag}</td><td class="acts"><button class="btn g s" data-vis="${esc(s.id)}">Historique</button></td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty"><strong>Aucun salarié</strong>Crée d\'abord la fiche du salarié dans Paie.</div>'}
  <p class="note">Rappels du Code du travail : visite d'information et de prévention dans les 3 mois après l'embauche, renouvelée au plus tous les 5 ans (3 ans en suivi adapté) ; poste à risque : examen d'aptitude avant l'embauche, puis une visite au moins tous les 2 ans (visite intermédiaire) et un examen complet au plus tous les 4 ans ; visite de reprise après un congé maternité, une maladie professionnelle, un accident du travail d'au moins 30 jours ou une maladie d'au moins 60 jours. La date proposée se modifie si le médecin du travail en fixe une autre. Le type de suivi se règle dans la fiche du salarié.</p>`;
  $('#visNew').onclick=()=>visForm();
  // cartes BTP
  $('#sv_btp').innerHTML=`<div class="bar-actions"><h2 style="margin:0">Cartes BTP</h2></div>
  ${S.sal.length?`<div class="scroll"><table class="stack"><thead><tr><th>Salarié</th><th>N° de carte</th><th>Demandée le</th><th>Reçue le</th><th>Fin de validité</th><th>État</th><th></th></tr></thead><tbody>${A.map(s=>{const c=s.carte||{};const d=c.expiration?daysTo(c.expiration):null;
    const tag=!actif(s)?(c.numero&&!c.desactivee?'<span class="tag no">Salarié parti : désactive la carte</span>':'<span class="tag">Parti</span>'):!c.numero?(c.demande?'<span class="tag">Demandée</span>':'<span class="tag no">Pas de carte</span>'):d!=null&&d<0?'<span class="tag no">Expirée</span>':d!=null&&d<=60?`<span class="tag no">Expire dans ${d} j</span>`:'<span class="tag ok">Valide</span>';
    return`<tr><td data-l="Salarié"><b>${esc(s.nom)}</b></td><td data-l="N° de carte">${esc(c.numero||'—')}</td><td data-l="Demandée le">${esc(frDate(c.demande)||'—')}</td><td data-l="Reçue le">${esc(frDate(c.recue)||'—')}</td><td data-l="Fin de validité">${esc(frDate(c.expiration)||'—')}</td><td data-l="État">${tag}</td><td class="acts"><button class="btn g s" data-btp="${esc(s.id)}">Modifier</button></td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty"><strong>Aucun salarié</strong>Crée d\'abord la fiche du salarié dans Paie.</div>'}
  <p class="note">La carte d'identification professionnelle du BTP est obligatoire pour chaque salarié qui travaille sur un chantier du bâtiment ou des travaux publics (pose de sprinklers comprise), et pour les intérimaires et salariés détachés. Elle se demande en ligne sur cartebtp.fr après la déclaration d'embauche, et se désactive au départ du salarié.</p>`;
  // registre
  const R=regRows();
  $('#sv_registre').innerHTML=`<div class="bar-actions"><h2 style="margin:0">Registre unique du personnel</h2><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="regPdf">Registre (PDF)</button><button class="btn g" id="regCsv">Registre (.csv)</button></div></div>
  ${R.length?`<div class="scroll"><table class="stack"><thead><tr>${REG_H.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${R.map(r=>`<tr>${r.map((c,i)=>`<td data-l="${esc(REG_H[i])}">${c?esc(c):'<span class="bad">à compléter</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:'<div class="empty"><strong>Registre vide</strong>Chaque salarié créé dans Paie y est inscrit dans l\'ordre des embauches.</div>'}
  <p class="note">Obligatoire dès le premier salarié (articles L1221-13 et D1221-23 du Code du travail), stagiaires compris. Les salariés y sont inscrits dans l'ordre des embauches, les mentions ne s'effacent pas, et chaque ligne se conserve 5 ans après le départ du salarié. Complète dans la fiche du salarié : sexe, date de naissance, nationalité, type de contrat et, pour un salarié étranger, son titre de travail.</p>`;
  $('#regPdf').onclick=regPdf;$('#regCsv').onclick=()=>save('registre-du-personnel.csv',csvOf([REG_H].concat(R)));
}
const REG_H=['N°','Nom et prénoms','Sexe','Nationalité','Date de naissance','Emploi','Qualification','Type de contrat','Entrée','Sortie','Titre de travail (étranger)'];
function regRows(){return[...S.sal].sort((a,b)=>String(a.entree||'9').localeCompare(String(b.entree||'9'))||String(a.nom).localeCompare(String(b.nom))).map((s,i)=>{const fr=/^fran/i.test(s.nationalite||'');return[String(i+1),s.nom||'',s.sexe||'',s.nationalite||'',frDate(s.naissance)||'',s.emploi||'',s.classification||'',s.contrat||'',frDate(s.entree)||'',frDate(s.sortie)||(s.entree?'—':''),fr?'—':[s.titreType,s.titreNum].filter(Boolean).join(' n° ')||(s.nationalite?'':'')]}).map(r=>{if(r[10]===''&&/^(fran|allem|belg|ital|espa|portug)/i.test(r[3]))r[10]='—';return r})}
function regPdf(){
  if(!window.jspdf){toast('Le générateur PDF n\'a pas chargé, recharge la page');return}
  const P=new window.jspdf.jsPDF({unit:'mm',format:'a4',orientation:'landscape'}),c=S.cfg;const W=[8,40,10,22,20,30,28,24,18,18,58];let y=14;
  const head=()=>{P.setFont('helvetica','bold');P.setFontSize(12);P.text('Registre unique du personnel',10,y);P.setFont('helvetica','normal');P.setFontSize(8.5);P.text((c.nom||'')+(c.siret?' · SIRET '+c.siret:'')+(c.adresse?' · '+String(c.adresse).replace(/\n/g,' '):'')+' · édité le '+frDate(today()),10,y+5);y+=12;P.setFont('helvetica','bold');P.setFontSize(7.5);let x=10;REG_H.forEach((h,i)=>{P.text(P.splitTextToSize(h,W[i]-1),x,y);x+=W[i]});y+=7;P.line(10,y-4,287,y-4);P.setFont('helvetica','normal')};
  head();regRows().forEach(r=>{const cells=r.map((v,i)=>P.splitTextToSize(String(v||''),W[i]-1));const h=Math.max(...cells.map(c=>c.length))*3.6+1.5;if(y+h>200){P.addPage();y=14;head()}let x=10;cells.forEach((cl,i)=>{P.text(cl,x,y);x+=W[i]});y+=h;P.setDrawColor(200);P.line(10,y-3,287,y-3)});
  P.setFontSize(7.5);P.text('Articles L1221-13 et D1221-23 du Code du travail. Mentions à conserver 5 ans après le départ du salarié.',10,205);
  save('registre-du-personnel.pdf',P.output('arraybuffer'));
}
function socForm(){const C=S.soc||{};
  open(`<h2>Organismes sociaux</h2><form id="fSoc"><div class="g2">${SOC_F.map(([k,l])=>`<label>${esc(l)}<input id="c_${k}" value="${esc(C[k]??'')}"></label>`).join('')}</div><div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);
  $('#cx').onclick=close;$('#fSoc').addEventListener('submit',async e=>{e.preventDefault();const b={};SOC_F.forEach(([k])=>b[k]=$('#c_'+k).value.trim());if(await safe(()=>db.doc('config/social').set(b))){close();toast('Organismes enregistrés')}});
}
const salSave=(s,patch)=>{const{id,...rest}=s;return safe(()=>db.doc('salaries/'+id).set({...rest,...patch}))};
function visForm(sid){
  const s0=S.sal.find(s=>s.id===sid)||S.sal.find(actif)||S.sal[0];if(!s0)return;
  const hist=s=>{const V=[...(s.visites||[])].sort((a,b)=>String(b.date).localeCompare(String(a.date)));return V.length?`<div class="scroll"><table><thead><tr><th>Date</th><th>Type</th><th>Avis</th><th>Prochaine</th><th></th></tr></thead><tbody>${V.map(v=>`<tr><td>${esc(frDate(v.date))}</td><td>${esc(v.type)}</td><td>${esc(v.avis||'')}</td><td>${esc(frDate(v.prochaine)||'')}</td><td><button class="btn g s" type="button" data-vdel="${esc(v.k)}">Retirer</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="hint">Aucune visite enregistrée.</p>'};
  open(`<h2>Visite médicale</h2><form id="fVis"><div class="g2"><label>Salarié<select id="v_s">${S.sal.map(s=>`<option value="${esc(s.id)}"${s.id===s0.id?' selected':''}>${esc(s.nom)}</option>`).join('')}</select></label><label>Date de la visite<input id="v_d" type="date" required value="${today()}"></label><label>Type<select id="v_t">${VIS_T.map(t=>`<option>${esc(t)}</option>`).join('')}</select></label><label>Avis (aptitude, aménagement…)<input id="v_a"></label><label>Prochaine visite<input id="v_p" type="date"></label></div><p class="hint" id="v_h"></p><div id="v_hist"></div>
  <div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer la visite</button><button class="btn g" type="button" id="cx">Fermer</button></div></form>`);
  const cur=()=>S.sal.find(s=>s.id===$('#v_s').value);
  const upd=()=>{const s=cur(),su=SUIVI[s.suivi]||SUIVI.vip;const d=$('#v_d').value;if(d&&!/reprise|demande/i.test($('#v_t').value))$('#v_p').value=addMonths(d,su[1]);else $('#v_p').value='';$('#v_h').textContent='Suivi : '+su[0]+'. Date proposée modifiable.';$('#v_hist').innerHTML=hist(s)};
  ['#v_s','#v_d','#v_t'].forEach(q=>$(q).addEventListener('change',upd));upd();$('#cx').onclick=close;
  $('#v_hist').addEventListener('click',async e=>{const k=e.target.dataset.vdel;if(!k)return;const s=cur();if(await salSave(s,{visites:(s.visites||[]).filter(v=>v.k!==k)})){toast('Visite retirée');setTimeout(upd,1700)}});
  $('#fVis').addEventListener('submit',async e=>{e.preventDefault();const s=cur();const v={k:Math.random().toString(36).slice(2,10),date:$('#v_d').value,type:$('#v_t').value,avis:$('#v_a').value.trim(),prochaine:$('#v_p').value};if(await salSave(s,{visites:[...(s.visites||[]),v]})){close();toast('Visite enregistrée')}});
}
function btpForm(sid){const s=S.sal.find(x=>x.id===sid);if(!s)return;const c=s.carte||{};
  open(`<h2>Carte BTP · ${esc(s.nom)}</h2><form id="fBtp"><div class="g2"><label>N° de carte<input id="k_n" value="${esc(c.numero||'')}"></label><label>Demandée le<input id="k_d" type="date" value="${esc(c.demande||'')}"></label><label>Reçue le<input id="k_r" type="date" value="${esc(c.recue||'')}"></label><label>Fin de validité (si indiquée)<input id="k_e" type="date" value="${esc(c.expiration||'')}"></label><label style="display:flex;gap:8px;align-items:center"><input id="k_x" type="checkbox" style="width:auto"${c.desactivee?' checked':''}> Carte désactivée (salarié parti)</label></div>
  <div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);
  $('#cx').onclick=close;$('#fBtp').addEventListener('submit',async e=>{e.preventDefault();if(await salSave(s,{carte:{numero:$('#k_n').value.trim(),demande:$('#k_d').value,recue:$('#k_r').value,expiration:$('#k_e').value,desactivee:$('#k_x').checked}})){close();toast('Carte BTP enregistrée')}});
}
function setSub(v){document.querySelectorAll('#socSeg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.sv===v));document.querySelectorAll('[data-sv]').forEach(d=>{if(d.tagName!=='BUTTON')d.hidden=d.dataset.sv!==v});try{localStorage.setItem('sub',v)}catch(e){}}

/* ---------- import d'une DSN (fichier déposé sur net-entreprises, produit par EBP ou un autre logiciel) ---------- */
const DSN_NAT={'01':'CDI','02':'CDD','03':'Intérim','07':'CDI intermittent','08':'CDD d\'usage','09':'CDD','10':'CDD','29':'Stage','32':'CDD','50':'Mandataire social','60':'Contrat d\'engagement','80':'Mandat social','81':'Mandat d\'élu','89':'Volontariat','90':'Autre','91':'CDI de chantier','92':'CDI de chantier','93':'Ligne de service'};
const dsnDate=v=>/^\d{8}$/.test(v||'')?v.slice(4,8)+'-'+v.slice(2,4)+'-'+v.slice(0,2):'';
function parseDsn(text){
  const L=text.split(/\r?\n/).map(l=>l.match(/^(S\d{2}\.G\d{2}\.\d{2}\.\d{3}),'(.*)'\s*$/)).filter(Boolean).map(m=>[m[1],m[2]]);
  if(!L.length)return null;
  const get=c=>{const x=L.find(([k])=>k===c);return x?x[1]:''};
  const out={mois:'',siren:get('S21.G00.06.001'),nature:get('S20.G00.05.001'),ind:[]};
  const md=get('S20.G00.05.005');if(/^\d{8}$/.test(md))out.mois=md.slice(4,8)+'-'+md.slice(2,4);
  let cur=null,rem=null;
  L.forEach(([k,v])=>{
    if(k==='S21.G00.30.001'){cur={nir:v,nom:'',prenoms:'',sexe:'',naissance:'',contrats:[],vers:[],rem:[]};out.ind.push(cur);return}
    if(!cur)return;
    if(k==='S21.G00.30.002')cur.nom=v;else if(k==='S21.G00.30.004')cur.prenoms=v;else if(k==='S21.G00.30.005')cur.sexe=v==='01'?'Homme':v==='02'?'Femme':'';else if(k==='S21.G00.30.006')cur.naissance=dsnDate(v);
    else if(k==='S21.G00.40.001')cur.contrats.push({debut:dsnDate(v)});
    else if(k.startsWith('S21.G00.40.')&&cur.contrats.length){const c=cur.contrats[cur.contrats.length-1];if(k.endsWith('.006'))c.emploi=v;if(k.endsWith('.007'))c.nature=v;if(k.endsWith('.013'))c.quotite=num(v);if(k.endsWith('.014'))c.modalite=v}
    else if(k==='S21.G00.62.001'&&cur.contrats.length)cur.contrats[cur.contrats.length-1].fin=dsnDate(v);
    else if(k==='S21.G00.50.001')cur.vers.push({date:dsnDate(v)});
    else if(k.startsWith('S21.G00.50.')&&cur.vers.length){const x=cur.vers[cur.vers.length-1];if(k.endsWith('.002'))x.rnf=num(v);if(k.endsWith('.004'))x.net=num(v);if(k.endsWith('.006'))x.tauxPas=num(v);if(k.endsWith('.009'))x.pas=num(v)}
    else if(k==='S21.G00.51.001'){rem={debut:dsnDate(v)};cur.rem.push(rem)}
    else if(k.startsWith('S21.G00.51.')&&rem){if(k.endsWith('.002'))rem.fin=dsnDate(v);if(k.endsWith('.011'))rem.type=v;if(k.endsWith('.012'))rem.heures=num(v);if(k.endsWith('.013'))rem.montant=num(v)}
  });
  return out;
}
async function importDsn(file){
  let buf=await file.arrayBuffer(),text=new TextDecoder('utf-8').decode(buf);if(text.includes('\ufffd'))text=new TextDecoder('iso-8859-1').decode(buf);
  const D=parseDsn(text);if(!D||!D.ind.length){toast('Ce fichier n\'est pas une DSN lisible');return}
  const mySiren=String(S.cfg.siret||'').replace(/\D/g,'').slice(0,9);
  if(mySiren&&D.siren&&D.siren!==mySiren&&!confirm2)return toast('Cette DSN est celle du SIREN '+D.siren+', pas de cette société ('+mySiren+')');
  const res=[];
  for(const p of D.ind){
    const nom=(p.nom+' '+p.prenoms).trim();const c=p.contrats[p.contrats.length-1]||{};
    let sal=S.sal.find(s=>p.nir&&String(s.secu||'').replace(/\s/g,'')===p.nir)||S.sal.find(s=>String(s.nom||'').toLowerCase().replace(/\s+/g,' ')===nom.toLowerCase());
    const fiche={nom:sal?sal.nom:nom,secu:p.nir,sexe:p.sexe,naissance:p.naissance,entree:(sal&&sal.entree)||c.debut||'',emploi:(sal&&sal.emploi)||c.emploi||'',contrat:(sal&&sal.contrat)||((DSN_NAT[c.nature]||'')+(c.modalite==='20'&&DSN_NAT[c.nature]?' à temps partiel':''))};
    if(c.fin)fiche.sortie=c.fin;
    const v0=p.vers[p.vers.length-1]||{};if(v0.tauxPas!=null)fiche.pas=v0.tauxPas;
    const R=p.rem.filter(r=>!D.mois||String(r.debut).slice(0,7)===D.mois||String(r.fin).slice(0,7)===D.mois);
    const brut=r2(R.filter(r=>r.type==='001').reduce((s,r)=>s+r.montant,0));const base=R.find(r=>r.type==='010');const h=(R.find(r=>r.type==='002'&&r.heures)||base||{}).heures;
    if(h)fiche.heures=h;if(base)fiche.salaireBase=base.montant;else if(brut)fiche.salaireBase=brut;
    let id;if(sal){const{id:sid,...old}=sal;if(!await safe(()=>db.doc('salaries/'+sid).set({...old,...fiche})))return;id=sid;sal={...sal,...fiche}}
    else{const r=await safe(()=>db.collection('salaries').add({heures:TX().heuresMois,...fiche}));if(!r)return;id=r.id;sal={id,heures:TX().heuresMois,...fiche}}
    if(!D.mois||!brut){res.push(nom+' : fiche mise à jour, pas de salaire dans la DSN');continue}
    const v={mois:D.mois,hs25:0,hs50:0,prime:r2(brut-num(sal.salaireBase)),absence:0,datePaie:v0.date||endOfMonth(D.mois)};
    if(v.prime<0){v.absence=-v.prime;v.prime=0}
    const B=calcBulletin(sal,v);const ecart=v0.net!=null?r2(B.net-v0.net):null;
    const old=S.pay.find(x=>x.salId===id&&x.mois===D.mois);
    const body={mois:D.mois,salarie:sal.nom,salId:id,brut:B.brut,net:B.net,pas:B.pas,cotSal:B.cotSal,cotPat:B.cotPat,genere:true,datePaie:v.datePaie,variables:v,detail:B,tauxMaj:TX().maj,dsn:{fichier:file.name,net:v0.net??null,pas:v0.pas??null,rnf:v0.rnf??null,brut}};
    if(!await safe(()=>old?db.doc('paie/'+old.id).set(body):db.collection('paie').add(body)))return;
    res.push(nom+' : brut '+eur(brut)+', net calculé '+eur(B.net)+(ecart==null?'':ecart===0?' = net déclaré':' (net déclaré '+eur(v0.net)+', écart '+eur(ecart)+')'));
  }
  open(`<h2>DSN de ${esc(D.mois?MOIS[+D.mois.slice(5)-1]+' '+D.mois.slice(0,4):'')}</h2><p class="hint">Les fiches salariés sont mises à jour et les bulletins sont faits d'après la DSN. Télécharge chaque bulletin avec le bouton PDF de la liste.</p><ul>${res.map(r=>`<li>${esc(r)}</li>`).join('')}</ul><p class="note">S'il y a un écart, c'est souvent un taux propre à ta convention ou à ton contrat de prévoyance : vérifie-les dans la fiche du salarié et dans les paramètres de paie.</p><button class="btn" id="cx">Fermer</button>`);$('#cx').onclick=close;
}
const confirm2=false;
