
const $=s=>document.querySelector(s);
if(window.__VPS)document.body.classList.add('vps');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r2=n=>Math.round((+n||0)*100)/100;
const eur=n=>r2(n).toLocaleString('fr-FR',{style:'currency',currency:'EUR'});
const num=v=>{if(typeof v==='number')return v;v=String(v??'').replace(/[\s  €]/g,'');const c=v.lastIndexOf(','),d=v.lastIndexOf('.');if(c>=0&&d>=0)v=c>d?v.replace(/\./g,'').replace(',','.'):v.replace(/,/g,'');else if(c>=0)v=(v.match(/,/g).length>1)?v.replace(/,/g,''):v.replace(',','.');return parseFloat(v)||0};
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
const addDays=(s,k)=>{const[y,m,d]=s.split('-').map(Number);const t=new Date(y,m-1,d+k);return t.getFullYear()+'-'+pad(t.getMonth()+1)+'-'+pad(t.getDate())};
const frDate=s=>s?s.split('-').reverse().join('/'):'';
const MOIS=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const TYPES={import:'Import Chine',france:'Achat France / UE',frais:'Frais (transitaire, transport…)'};
const S={cfg:{},taux:{},inv:[],buy:[],bank:[],cli:[],dev:[],pay:[],prod:[],pieces:[],sal:[],docs:[],immos:[],odinv:[],ouv:{},soc:{},tab:'accueil',Y:new Date().getFullYear(),Q:Math.floor(new Date().getMonth()/3)+1};
let db=null,assets=null,downloads=null,canWrite=true;

const toast=t=>{const e=$('#toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,3200)};
const inQ=d=>{if(!d)return false;const[y,m]=d.split('-').map(Number);return y===S.Y&&(!S.Q||Math.ceil(m/3)===S.Q)};
const perLab=()=>S.Q?S.Q+(S.Q===1?'er':'e')+' trimestre '+S.Y:'année '+S.Y;
const inM=(d,y,m)=>{if(!d)return false;const[a,b]=d.split('-').map(Number);return a===y&&b===m};
const invT=f=>{if(f.totaux&&f.totaux.ttc!=null)return{ht:r2(f.totaux.ht),tva:r2(f.totaux.tva),ttc:r2(f.totaux.ttc)};const ht=r2((f.lignes||[]).reduce((s,l)=>s+num(l.qte)*num(l.pu),0));const tva=r2(ht*num(f.taux??20)/100);return{ht,tva,ttc:r2(ht+tva)}};
const buyT=a=>{const ht=num(a.ht),tva=num(a.tva),droits=num(a.droits),auto=a.type==='import'?r2(num(a.tvaImport)):0;return{ht,tva,droits,auto,base:a.type==='import'?num(a.base):0,paye:r2(ht+tva+droits),cout:r2(ht+droits)}};

/* ---------- TVA ---------- */
const VAT_SALE=20;const bankSale=b=>{const m=num(b.montant);if(!(m>0)||!b.lien||b.lien.type!=='other'||b.lien.id!=='ventes')return null;const ht=r2(m/(1+VAT_SALE/100));return{ht,tva:r2(m-ht)}};
const pieceOf=b=>S.pieces.find(p=>p.bankId===b.id&&p.sens!=='vente')||(b.justif&&b.justif.pieceId?S.pieces.find(p=>p.id===b.justif.pieceId):null);
const pieceTva=(b,p)=>{p=p||pieceOf(b);const t=p&&!p.achatId?num(p.tva):0;return t>0&&t<=-num(b.montant)*0.2/1.2+0.05?r2(t):0};
const bankTva=b=>{if(!(num(b.montant)<0)||!b.lien||b.lien.type!=='other'||!CATS[b.lien.id]||!/^(60|61|62|2[0-3])/.test(CATS[b.lien.id][1]))return 0;if(num(b.tva)>0&&b.justif)return r2(num(b.tva));return pieceTva(b)};
function tvaAttente(y,q){const inQq=d=>!!d&&+d.slice(0,4)===y&&(!q||Math.ceil(+d.slice(5,7)/3)===q);let nc=0,nl=0,a=0,c=0;
  S.bank.forEach(b=>{if(!inQq(b.date)||!(num(b.montant)<0)||bankTva(b)||(b.lien&&b.lien.type==='buy'))return;const t=pieceTva(b);if(t&&(!b.lien||b.lien.type==='other'&&(b.lien.id==='autre'||!CATS[b.lien.id]||!/^6/.test(CATS[b.lien.id][1])))){nc+=t;c++}});
  S.pieces.forEach(p=>{if(p.bankId||p.sens==='vente'||p.achatId||!(num(p.tva)>0)||!inQq(p.date))return;if(S.buy.some(x=>x.pieceId===p.id))return;nl+=num(p.tva);a++});
  return{nc:r2(nc),c,nl:r2(nl),a}}
function tvaAttenteTxt(y,q){const w=tvaAttente(y,q);const L=[];if(w.c)L.push(eur(w.nc)+' de TVA sur '+w.c+' paiement'+(w.c>1?'s qui ont leur':' qui a sa')+' facture mais pas de catégorie : classe-les dans l\'onglet Banque (fournitures, carburant…) pour la déduire');if(w.a)L.push(eur(w.nl)+' de TVA sur '+w.a+' justificatif'+(w.a>1?'s':'')+' pas encore relié'+(w.a>1?'s':'')+' à un paiement : relie-'+(w.a>1?'les':'le')+' dans l\'onglet Justificatifs');return L.join('. ')}
function tvaMonth(y,m){
  const o={ventesHT:0,coll:0,ded:0,base:0,auto:0};
  S.inv.forEach(f=>{if(inM(f.date,y,m)){const t=invT(f);o.ventesHT+=t.ht;o.coll+=t.tva}});
  S.buy.forEach(a=>{if(inM(a.date,y,m)){const t=buyT(a);o.ded+=t.tva;o.base+=t.base;o.auto+=t.auto}});
  S.bank.forEach(b=>{if(inM(b.date,y,m)){o.ded+=bankTva(b);const v=bankSale(b);if(v){o.ventesHT+=v.ht;o.coll+=v.tva}}});
  for(const k in o)o[k]=r2(o[k]);o.net=r2(o.coll+o.auto-o.ded-o.auto);return o;
}
function tvaQ(y,q){const o={ventesHT:0,coll:0,ded:0,base:0,auto:0,net:0};for(let m=q?q*3-2:1;m<=(q?q*3:12);m++){const t=tvaMonth(y,m);for(const k in o)o[k]=r2(o[k]+t[k])}return o}

/* ---------- render ---------- */
function render(){
  $('#coName').textContent=S.cfg.nom?(S.cfg.nom+(S.cfg.siret?' · SIRET '+S.cfg.siret:'')):"Société à renseigner dans l'onglet Société";
  renderHome();renderInv();renderBuy();renderBank();renderTva();renderExport();renderDevis();renderClients();renderRelances();renderStock();renderPaie();renderResultat();renderCompta();renderPieces();renderSalaries();renderBilan();renderSocial();renderSalesJustif();renderDocs();renderImmos();scheduleAutoSales();
  const nl=S.inv.filter(f=>!f.payee&&f.echeance&&f.echeance<today()).length;$('#relN').textContent=nl?'('+nl+')':'';
}
function renderHome(){
  const t=tvaQ(S.Y,S.Q);
  $('#hLab').textContent=(t.net<0?'Crédit de TVA':'TVA à payer')+' · '+perLab();
  $('#hTva').textContent=eur(Math.abs(t.net));
  $('#hSub').textContent='Collectée '+eur(t.coll)+' − déductible '+eur(t.ded)+'. Import autoliquidé : '+eur(t.auto)+' dû et déduit, donc 0 € à payer.'+(tvaAttenteTxt(S.Y,S.Q)?' En attente : '+tvaAttenteTxt(S.Y,S.Q)+'.':'');
  const nm=S.Q*3+1,ny=nm>12?S.Y+1:S.Y;
  $('#hDue').textContent=S.Q?'À déclarer et payer en '+MOIS[(nm-1)%12]+' '+ny+', à la date de ton calendrier fiscal.':'Total de l\'année : la TVA se déclare et se paie chaque trimestre (choisis un trimestre pour voir l\'échéance).';
  const ms=(S.Q?[S.Q*3-2,S.Q*3-1,S.Q*3]:[1,2,3,4,5,6,7,8,9,10,11,12]).map(m=>({m,...tvaMonth(S.Y,m)}));
  const mx=Math.max(1,...ms.map(x=>Math.max(x.coll,x.ded)));
  $('#hBars').innerHTML=ms.map(x=>`<div class="mrow"><div><b>${MOIS[x.m-1]}</b><div style="font-size:13px;color:var(--mut)">net ${esc(eur(x.net))}</div></div><div class="bars"><div class="bar"><i style="width:${x.coll/mx*100}%"></i><span>${esc(eur(x.coll))}</span></div><div class="bar d"><i style="width:${x.ded/mx*100}%"></i><span>${esc(eur(x.ded))}</span></div></div></div>`).join('');
  const impay=S.inv.filter(f=>!f.payee),aEnc=impay.reduce((s,f)=>s+invT(f).ttc,0);
  const late=impay.filter(f=>f.echeance&&f.echeance<today());
  const nonRap=S.bank.filter(b=>!b.lien&&inQ(b.date));
  const sansJ=S.buy.filter(a=>!a.justif&&inQ(a.date));
  const cout=S.buy.filter(a=>inQ(a.date)).reduce((s,a)=>s+buyT(a).cout,0);
  $('#hTiles').innerHTML=[
    ['Ventes HT '+(S.Q?'du trimestre':'de l\'année'),eur(t.ventesHT)],['Achats et droits HT',eur(cout)],
    ['Reste à encaisser',eur(aEnc),late.length?late.length+' en retard':impay.length+' facture'+(impay.length>1?'s':'')],
    ['Lignes banque à rapprocher',nonRap.length,S.Q?'ce trimestre':'cette année'],
    ['Résultat estimé '+S.Y,eur(resultat(S.Y).res),'avant impôt']
  ].map(([l,v,s])=>`<div class="tile"><small>${esc(l)}</small><div class="num">${esc(v)}</div>${s?`<small>${esc(s)}</small>`:''}</div>`).join('');
  const todo=[];
  if(!S.cfg.nom)todo.push('Remplis les informations de ta société pour tes factures.');
  if(late.length)todo.push(`<span class="bad">${late.length} facture${late.length>1?'s':''} en retard de paiement</span> : relance tes clients.`);
  if(sansJ.length)todo.push(`${sansJ.length} achat${sansJ.length>1?'s':''} sans justificatif ${S.Q?'ce trimestre':'cette année'}.`);
  if(nonRap.length)todo.push(`${nonRap.length} ligne${nonRap.length>1?'s':''} de banque à relier à une facture ou un achat.`);
  if(!S.bank.some(b=>inQ(b.date)))todo.push('Importe ton relevé bancaire '+(S.Q?'du trimestre.':'de l\'année.'));
  {const K=checks();if(K.miss.length)todo.push(`<a href="#" data-go="pieces" style="color:inherit">${K.miss.length} dépense${K.miss.length>1?'s':''} de ${S.Y} sans facture</a> : dépose tes factures dans Justificatifs.`)}
  {const {A,miss}=docAlerts();if(A.length)todo.push(A.length+' document'+(A.length>1?'s':'')+' à mettre à jour ('+A.slice(0,3).map(x=>x.d.nom).join(', ')+(A.length>3?'…':'')+') : onglet Documents.');if(S.docs.length&&miss.length)todo.push('Document manquant : '+miss.map(k=>DOC_T[k].l).join(', ')+'.')}
  if(!todo.length)todo.push('Tout est à jour pour '+(S.Q?'ce trimestre':'cette année')+'. Tu peux envoyer l\'export à ton comptable.');
  $('#hTodo').innerHTML=todo.map(t=>'<li>'+t+'</li>').join('');
}
function renderInv(){
  const L=S.inv.filter(f=>inQ(f.date)).sort((a,b)=>(b.date+b.numero).localeCompare(a.date+a.numero));
  if(!L.length){$('#invList').innerHTML=`<div class="empty"><strong>Aucune facture ce trimestre</strong>Crée ta première facture : elle sera numérotée automatiquement et téléchargeable en PDF.</div>`;return}
  $('#invList').innerHTML=`<div class="scroll"><table class="stack"><thead><tr><th>N°</th><th>Date</th><th>Client</th><th class="r">HT</th><th class="r">TVA</th><th class="r">TTC</th><th>Statut</th><th></th></tr></thead><tbody>${L.map(f=>{const t=invT(f);const late=!f.payee&&f.echeance&&f.echeance<today();return`<tr><td data-l="N°"><b>${esc(f.numero)}</b>${f.importee?'<div style="font-size:12px;color:var(--mut)">importée</div>':''}</td><td data-l="Date">${esc(frDate(f.date))}</td><td data-l="Client">${esc(f.client)}</td><td class="r" data-l="HT">${esc(eur(t.ht))}</td><td class="r" data-l="TVA">${esc(eur(t.tva))}</td><td class="r" data-l="TTC"><b>${esc(eur(t.ttc))}</b></td><td data-l="Statut">${f.payee?`<span class="tag ok">Payée ${esc(frDate(f.datePaiement))}</span>`:late?'<span class="tag no">En retard</span>':'<span class="tag">À encaisser</span>'}</td><td class="acts">${f.fichier?`<a class="btn g s" href="/_blob/${encodeURIComponent(f.fichier.id)}" target="_blank" rel="noopener">Voir</a>`:`<button class="btn g s" data-pdf="${esc(f.id)}">PDF</button>`}<button class="btn g s" data-ei="${esc(f.id)}">Modifier</button>${f.payee?'':`<button class="btn g s" data-pay="${esc(f.id)}">Payée</button>`}</td></tr>`}).join('')}</tbody></table></div>`;
}
function renderBuy(){
  const L=S.buy.filter(a=>inQ(a.date)).sort((a,b)=>b.date.localeCompare(a.date));
  if(!L.length){$('#buyList').innerHTML=`<div class="empty"><strong>Aucun achat ce trimestre</strong>Ajoute tes imports de Chine (avec le relevé de la douane), tes achats en France et tes frais de transitaire.</div>`;return}
  $('#buyList').innerHTML=`<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Type</th><th>Fournisseur</th><th class="r">HT</th><th class="r">Droits</th><th class="r">TVA payée</th><th class="r">TVA autoliq.</th><th>Justificatif</th><th></th></tr></thead><tbody>${L.map(a=>{const t=buyT(a);return`<tr><td data-l="Date">${esc(frDate(a.date))}</td><td data-l="Type">${esc(TYPES[a.type]||a.type)}</td><td data-l="Fournisseur"><b>${esc(a.fournisseur)}</b>${a.libelle?`<div style="color:var(--mut);font-size:13px">${esc(a.libelle)}</div>`:''}</td><td class="r" data-l="HT">${esc(eur(t.ht))}</td><td class="r" data-l="Droits">${t.droits?esc(eur(t.droits)):'—'}</td><td class="r" data-l="TVA payée">${esc(eur(t.tva))}</td><td class="r" data-l="TVA autoliq.">${t.auto?esc(eur(t.auto)):'—'}</td><td data-l="Justificatif">${a.justif?`<a href="/_blob/${encodeURIComponent(a.justif.id)}" target="_blank" rel="noopener">${esc(a.justif.name||'Voir')}</a>`:'<span class="tag no">Manquant</span>'}</td><td class="acts"><button class="btn g s" data-eb="${esc(a.id)}">Modifier</button></td></tr>`}).join('')}</tbody></table></div>`;
}
function candidates(b){
  const amt=Math.abs(num(b.montant));const ok=(x,d)=>Math.abs(x-amt)<0.011;
  const used=new Set(S.bank.filter(x=>x.lien).map(x=>x.lien.id));
  if(num(b.montant)>0)return S.inv.filter(f=>!used.has(f.id)&&ok(invT(f).ttc)).map(f=>({type:'inv',id:f.id,lab:'Facture '+f.numero+' · '+f.client}));
  return S.buy.filter(a=>!used.has(a.id)&&(ok(buyT(a).paye)||ok(buyT(a).ht)||ok(buyT(a).droits))).map(a=>({type:'buy',id:a.id,lab:(TYPES[a.type]||'')+' · '+a.fournisseur}));
}
const CATS={ventes:['Vente de marchandises (encaissement)','707'],fourn:['Petit matériel et fournitures','6063'],marchandises:['Achat de marchandises','607'],carbu:['Carburant','6061'],peage:['Péages et parking','6251'],deplac:['Voyages et déplacements','6251'],repas:['Repas et restaurants','6256'],vehic:['Entretien du véhicule','61551'],assur:['Assurances','616'],loyer:['Loyer','6132'],energie:['Électricité et énergie','6061'],telecom:['Téléphone et internet','626'],abo:['Logiciels et abonnements','651'],frais:['Frais bancaires','627'],salaire:['Salaires (TESE)','421'],social:['URSSAF et cotisations','431'],impots:['Impôts et TVA','445'],perso:["Apport ou retrait d'associé",'455'],interne:['Virement entre tes comptes','580'],autre:['Autre (à voir avec le comptable)','471']};
const RULES=[
  [/\bqonto\b/i,m=>Math.abs(m)>=10?'abo':'frais'],
  [/frais|commission|cotisation carte|agios/i,'frais'],
  [/urssaf|retraite|pr[ée]voyance|malakoff|humanis/i,'social'],
  [/dgfip|imp[oô]t|\bsie\b|tr[ée]sor public/i,'impots'],
  [/leroy|merlin|castorama|tecnomat|brico|amazon|\bppg\b|d[ée]co|\bbut\b|encre|manomano|ikea|joybuy|darty|boulanger|cdiscount|aliexpress|point\.p|cedeo|wurth|würth|rexel/i,'fourn'],
  [/norauto|feu vert|midas|speedy|garage|auto(?:s)?\b|maximinauto|pneu/i,'vehic'],
  [/^total\b|totalenergies stat|esso|shell|\bbp\b|avia|s\/s|station|carbur|dyneff/i,'carbu'],
  [/sanef|ulys|vinci autoroute|aprr|asf\b|cofiroute|parking|indigo|saemes|p[ée]age/i,'peage'],
  [/etihad|air ?france|emirates|lufthansa|trip\.?com|booking|airbnb|h[oô]tel|didi|uber|ubr\*|taxi|g7|sncf|ouigo|a[ée]roport|beijing rail|rail tr|bike|whsmith/i,'deplac'],
  [/restaurant|resto|kfc|mcdonal|burger|pizza|sushi|starbucks|traiteur|brasserie|caf[ée]\b/i,'repas'],
  [/maaf|axa|allianz|\bmma\b|macif|matmut|generali|hiscox|assur/i,'assur'],
  [/\bsci\b|loyer|foncia|nexity/i,'loyer'],
  [/\bedf\b|engie|eni\b|ekwateur|veolia|suez|eau de/i,'energie'],
  [/orange|\bsfr\b|bouygues|free ?mobile|free telecom|sosh|red by/i,'telecom'],
  [/adobe|illustrator|google|microsoft|apple\.com|ovh|canva|notion|dropbox|openai|anthropic|claude/i,'abo'],
  [/weixin|alipay|wechat|\bant\*/i,'deplac'],
  [/la poste|laposte|colissimo|chronopost|dhl|ups\b|fedex/i,'telecom'],
];

