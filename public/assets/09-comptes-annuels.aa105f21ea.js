/* ---------- comptes annuels (présentation expert-comptable) et plaquette bancaire ---------- */
const pdfT=s=>String(s??'').replace(/[\u2212\u2013\u2014]/g,'-').replace(/[\u202f\u00a0\u2009]/g,' ').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/\u2026/g,'...').replace(/[^\x00-\xff€œŒ'"]/g,'');
const n0=v=>{if(v==null||v==='')return'';const r=Math.round(v);if(!r)return'';return(r<0?'-':'')+Math.abs(r).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' ')};
const pctS=(a,b)=>!b||!a?'':(Math.abs(b)<1?'':(((a-b)/Math.abs(b))*100).toFixed(2).replace('.',','));
/* chiffres détaillés d'une année (bilan au 31/12 et compte de résultat) */
function annualData(y){
  const O=S.ouv||{},y0=ouvYear();
  if(y<y0-1)return null;
  if(y===y0-1){ // bilan d'ouverture = bilan au 31/12 de l'année précédente
    const st=stockValue(y+'-12-31');
    return{y,ouverture:true,A:{immoIncB:0,immoIncA:0,depStock:0,depCli:0,immoCorpB:num(O.immoBrut),immoCorpA:num(O.immoAmort),immoFin:num(O.immoFin),stock:st,avances:0,clients:num(O.clients),fournDeb:0,personnelD:0,sociauxD:0,etatIsD:0,etatTvaD:0,autresD:num(O.autresCreances),dispo:num(O.banque),cca:0},
      P:{capital:num(O.capital),resLeg:num(O.reserveLegale),autresRes:num(O.reserves),ran:num(O.ran),resultat:0,emprunts:num(O.emprunts),decouverts:0,associes:num(O.cca),avancesRecues:0,fournisseurs:num(O.fournisseurs),personnel:0,sociaux:0,etatIs:0,etatTva:0,autresImpots:0,autresDettes:num(O.autresDettes),pca:0,provisions:0},CR:null};
  }
  const fin=y+'-12-31';
  const E=entries(d=>!!d&&d>=y0+'-01-01'&&d<=fin);const bal={};E.forEach(e=>{bal[e.c]=r2((bal[e.c]||0)+e.de-e.cr)});
  const sum=re=>r2(Object.entries(bal).filter(([c])=>re.test(c)).reduce((s,[,v])=>s+v,0));
  let prior=0,isCum=0;const R={};for(let k=y0;k<=y;k++){const r=resultat(k);R[k]=r;isCum+=r.is;if(k<y)prior+=r.net}
  const pos=v=>Math.max(0,r2(v)),neg=v=>Math.max(0,r2(-v));
  const banque=r2(num(O.banque)+sum(/^5[13]/));
  const g42=sum(/^42/),g43=sum(/^43/),g44=sum(/^44/),g455=sum(/^45/),g47=sum(/^(47|58)/),g401=sum(/^40(?!9)/),g411=sum(/^41(?!9)/)+sum(/^419/);
  const A={immoIncB:sum(/^20/),immoIncA:-sum(/^280/),immoCorpB:r2(num(O.immoBrut)+sum(/^2[1-3]/)),immoCorpA:r2(num(O.immoAmort)-sum(/^28[1-3]/)),depStock:-sum(/^39/),depCli:-sum(/^491/),immoFin:r2(num(O.immoFin)+sum(/^2[67]/)),stock:stockValue(fin),avances:pos(sum(/^409/)),
    clients:r2(num(O.clients)+pos(g411)),fournDeb:pos(g401),personnelD:pos(g42),sociauxD:pos(g43),etatIsD:0,etatTvaD:pos(g44),autresD:r2(num(O.autresCreances)+pos(g455)+pos(g47)+pos(sum(/^46/))),dispo:pos(banque),cca:pos(sum(/^486/))};
  const P={capital:num(O.capital),resLeg:num(O.reserveLegale),autresRes:num(O.reserves),ran:r2(num(O.ran)+prior),resultat:R[y].net,
    emprunts:r2(num(O.emprunts)-sum(/^16/)),decouverts:neg(banque),associes:r2(num(O.cca)+neg(g455)),avancesRecues:neg(g411),fournisseurs:r2(num(O.fournisseurs)+neg(g401)),
    personnel:neg(g42),sociaux:neg(g43),etatIs:r2(isCum),etatTva:neg(g44),autresImpots:0,autresDettes:r2(num(O.autresDettes)+neg(g47)+neg(sum(/^46/))),pca:neg(sum(/^487/)),provisions:neg(sum(/^15/))};
  // compte de résultat
  const Ey=entries(d=>inYear(d,y));const s=re=>r2(Ey.filter(e=>re.test(e.c)).reduce((a,e)=>a+e.de-e.cr,0));
  const ventes=-s(/^707/),prodServ=-s(/^70[1-68]/);
  const exportHT=Math.min(ventes,r2(S.inv.filter(f=>inYear(f.date,y)&&num(f.taux)===0).reduce((a,f)=>a+invT(f).ht,0)));
  const CR={ventes,ventesFr:r2(ventes-exportHT),ventesEx:exportHT,prodServ,ca:r2(ventes+prodServ),prodStockee:0,subv:-s(/^74/),reprises:-s(/^78/),autresProd:-s(/^75/),
    achatsMarch:s(/^607/),varStock:R[y].vs,achatsMP:s(/^60[12]/),varMP:0,externes:s(/^(60[3-689]|61|62)/)-s(/^603/),impots:s(/^63/),salaires:s(/^64[1-4]/),charSoc:s(/^64[5-8]/),dotations:s(/^681/),autresCh:s(/^65/),
    prodFin:-s(/^76/),chFin:s(/^66/),prodExc:-s(/^77/),chExc:s(/^67/),is:R[y].is,att:R[y].att};
  CR.prodExpl=r2(CR.ca+CR.prodStockee+CR.subv+CR.reprises+CR.autresProd);
  CR.chExpl=r2(CR.achatsMarch+CR.varStock+CR.achatsMP+CR.varMP+CR.externes+CR.impots+CR.salaires+CR.charSoc+CR.dotations+CR.autresCh);
  CR.resExpl=r2(CR.prodExpl-CR.chExpl);CR.resFin=r2(CR.prodFin-CR.chFin);CR.rcai=r2(CR.resExpl+CR.resFin);CR.resExc=r2(CR.prodExc-CR.chExc);
  CR.totProd=r2(CR.prodExpl+CR.prodFin+CR.prodExc);CR.totCh=r2(CR.chExpl+CR.chFin+CR.chExc+CR.is);CR.net=r2(CR.totProd-CR.totCh);
  P.resultat=CR.net;
  const eff=S.sal.filter(x=>(!x.entree||x.entree<=fin)&&(!x.sortie||x.sortie>=fin)).length;
  return{y,A,P,CR,eff,R:R[y]};
}
function annualTotals(D){if(!D)return null;const A=D.A,P=D.P;
  const immoNet=r2(A.immoIncB-A.immoIncA+A.immoCorpB-A.immoCorpA+A.immoFin),circB=r2(A.stock+A.avances+A.clients+A.fournDeb+A.personnelD+A.sociauxD+A.etatIsD+A.etatTvaD+A.autresD+A.dispo+A.cca),circ=r2(circB-A.depStock-A.depCli);
  const cp=r2(P.capital+P.resLeg+P.autresRes+P.ran+P.resultat),prov=r2(P.provisions||0),dettes=r2(P.emprunts+P.decouverts+P.associes+P.avancesRecues+P.fournisseurs+P.personnel+P.sociaux+P.etatIs+P.etatTva+P.autresImpots+P.autresDettes+P.pca);
  return{immoB:r2(A.immoIncB+A.immoCorpB+A.immoFin),immoA:r2(A.immoIncA+A.immoCorpA),immoNet,circB,circDep:r2(A.depStock+A.depCli),circ,actif:r2(immoNet+circ),cp,prov,dettes,passif:r2(cp+prov+dettes),ecart:r2(immoNet+circ-cp-prov-dettes)}}
function coInfo(){const c=S.cfg||{};const siren=String(c.siret||'').replace(/\D/g,'').slice(0,9);return{nom:c.nom||'Ma société',forme:c.forme||'',adr:[c.adr,c.ville].filter(Boolean).join(' '),adr1:c.adr||'',ville:c.ville||'',siren:siren?siren.replace(/(\d{3})(\d{3})(\d{3})/,'$1 $2 $3'):'',rcs:c.rcs||'',naf:c.naf||''}}

/* ===== comptes annuels ===== */
function comptesPdf(){
  if(!window.jspdf){toast('Le générateur PDF n\'a pas chargé, recharge la page');return}
  const y=S.Y,N=annualData(y);if(!N||N.ouverture){toast('Pas de comptes pour '+y+' : le premier exercice suivi est '+ouvYear());return}
  const M=annualData(y-1),TN=annualTotals(N),TM=annualTotals(M),co=coInfo(),ed=frDate(today());
  const P=new window.jspdf.jsPDF({unit:'mm',format:'a4'});let page=0,yy=0;const X=15,W=180;
  const txt=(s,x,y,o)=>P.text(pdfT(s),x,y,o);
  const head=title=>{if(page)P.addPage();page++;P.setDrawColor(120);P.setLineWidth(0.2);P.setLineDashPattern([0.8,0.8],0);P.rect(X,10,W,8);P.setLineDashPattern([],0);P.setFont('helvetica','normal');P.setFontSize(9);P.setTextColor(0);txt(co.nom,X+3,15.3);txt(co.adr,X+W/2,15.3,{align:'center'});txt(ed,X+W-3,15.3,{align:'right'});
    P.setFont('helvetica','bold');P.setFontSize(14);txt(title,105,27,{align:'center'});P.setFont('helvetica','normal');P.setFontSize(7.5);txt('Présenté en Euros',X+W,31,{align:'right'});P.setFontSize(8);txt('Page '+page,X+W,289,{align:'right'});txt(co.nom+' · comptes établis à partir de la comptabilité tenue dans le logiciel',X,289);yy=33};
  // tableau générique
  const table=(cols,hdr,rows)=>{ // cols: largeurs (1re = libellé)
    const x0=X,hH=12;const xs=[x0];cols.forEach(w=>xs.push(xs[xs.length-1]+w));
    P.setLineWidth(0.3);P.setDrawColor(0);P.rect(x0,yy,W,hH);
    P.setFont('helvetica','bold');P.setFontSize(10);txt(hdr.title,x0+cols[0]/2,yy+7,{align:'center'});P.setFontSize(6.5);
    hdr.groups.forEach(g=>{const gx=xs[g.from],gw=xs[g.to+1]-xs[g.from];P.line(gx,yy,gx,yy+hH);g.lines.forEach((l,i)=>{P.setFont('helvetica',i===1?'bold':'normal');txt(l,gx+gw/2,yy+3.2+i*2.9,{align:'center'})})});
    yy+=hH+2;P.setFont('helvetica','normal');P.setFontSize(6.5);const sub=hdr.sub;const sy=yy;P.rect(xs[1],sy,W-cols[0],4);sub.forEach((t,i)=>{txt(t,xs[i+1]+cols[i+1]/2,sy+2.9,{align:'center'});if(i)P.line(xs[i+1],sy,xs[i+1],sy+4)});yy+=5;
    const top=yy;
    rows.forEach(r=>{const h=r.sp?2.5:4.4;if(r.sp){yy+=h;return}
      const b=r.k==='t'||r.k==='h';P.setFont('helvetica',r.k==='h'?'bolditalic':b?'bold':'normal');P.setFontSize(r.k==='h'?8.5:7.6);
      if(r.k==='t'){P.setLineWidth(0.3);P.line(x0,yy,x0+W,yy)}
      txt((r.i?'   '.repeat(r.i):'')+r.l,r.k==='t'?xs[1]-2:x0+1.5,yy+3.1,r.k==='t'?{align:'right'}:undefined);
      (r.v||[]).forEach((v,i)=>{if(v!==''&&v!=null)txt(typeof v==='number'?n0(v):v,xs[i+2]-1.5,yy+3.1,{align:'right'})});
      yy+=h;if(r.k==='t'){P.line(x0,yy,x0+W,yy)}});
    P.setLineWidth(0.3);P.rect(x0,top,W,yy-top);for(let i=1;i<xs.length-1;i++)P.line(xs[i],top,xs[i],yy);yy+=4};
  // ---- page de garde
  page++;P.setFont('helvetica','bold');P.setFontSize(13);txt((co.forme&&/^(sas|sarl|sasu|eurl|sa|sci|snc)\b/i.test(co.forme)?co.forme.split(' ')[0].toUpperCase()+' ':'')+co.nom.toUpperCase(),105,45,{align:'center'});
  P.setFont('helvetica','normal');P.setFontSize(11);let gy=52;[co.forme&&co.forme.replace(/^(sas|sarl|sasu|eurl|sa)\b\s*/i,m=>({sas:'Société par actions simplifiée ',sasu:'Société par actions simplifiée unipersonnelle ',sarl:'Société à responsabilité limitée ',eurl:'Entreprise unipersonnelle à responsabilité limitée ',sa:'Société anonyme '})[m.trim().toLowerCase()]||m),co.adr1&&'Siège social : '+co.adr1,co.ville,co.siren&&co.siren+' RCS '+(co.rcs||'')].filter(Boolean).forEach(l=>{txt(l,105,gy,{align:'center'});gy+=6});
  P.setLineWidth(0.4);P.rect(X,gy+12,W,14);P.setFont('helvetica','bold');P.setFontSize(12);txt('COMPTES DE L\'EXERCICE CLOS LE 31 DÉCEMBRE '+y,105,gy+21,{align:'center'});
  P.setFontSize(11);txt('Certifiés conformes',105,215,{align:'center'});txt('LE PRÉSIDENT',105,221,{align:'center'});P.line(91,222,119,222);
  P.setFont('helvetica','italic');P.setFontSize(8);P.setTextColor(90);txt('Comptes établis à partir de la comptabilité tenue dans le logiciel, à faire valider par l\'expert-comptable avant approbation et dépôt.',105,280,{align:'center'});P.setTextColor(0);
  // ---- bilan actif
  head('Bilan');const A=N.A,Am=M&&M.A;const netM=k=>Am?(k==='immoCorp'?Am.immoCorpB-Am.immoCorpA:Am[k]):'';
  const aRow=(l,b,a,km,o={})=>{const net=r2(b-(a||0));const pm=typeof km==='number'?km:(km?netM(km):'');return{l,v:[b||'',a||'',net||'',pm===''?'':pm,pm===''&&!net?'':(r2(net-(pm||0))||'')],...o}};
  const hA={title:'ACTIF',groups:[{from:1,to:3,lines:['Exercice clos le','31/12/'+y,'(12 mois)']},{from:4,to:4,lines:['Exercice précédent','31/12/'+(y-1),M?(M.ouverture?'(ouverture)':'(12 mois)'):'']},{from:5,to:5,lines:['','Variation','']}],sub:['Brut','Amort.prov.','Net','Net','']};
  table([70,22,22,22,22,22],hA,[
    {l:'Capital souscrit non appelé',v:[]},{l:'Actif immobilisé',k:'h'},
    {l:'Frais d\'établissement',v:[]},aRow('Concessions, brevets, droits similaires',A.immoIncB,A.immoIncA,Am?r2(Am.immoIncB-Am.immoIncA):''),{l:'Fonds commercial',v:[]},{l:'Autres immobilisations incorporelles',v:[]},
    {l:'Terrains',v:[]},{l:'Constructions',v:[]},{l:'Installations techniques, matériel et outillage industriels',v:[]},aRow('Autres immobilisations corporelles',A.immoCorpB,A.immoCorpA,'immoCorp'),{l:'Immobilisations en cours',v:[]},
    {l:'Participations',v:[]},{l:'Prêts',v:[]},aRow('Autres immobilisations financières',A.immoFin,0,'immoFin'),
    {l:'TOTAL (I)',k:'t',v:[TN.immoB,TN.immoA,TN.immoNet,TM?TM.immoNet:'',TM?r2(TN.immoNet-TM.immoNet):'']},
    {l:'Actif circulant',k:'h'},{l:'Matières premières, approvisionnements',v:[]},{l:'En-cours de production de biens et services',v:[]},{l:'Produits intermédiaires et finis',v:[]},
    aRow('Marchandises',A.stock,A.depStock,Am?r2(Am.stock-Am.depStock):''),aRow('Avances et acomptes versés sur commandes',A.avances,0,'avances'),aRow('Clients et comptes rattachés',A.clients,A.depCli,Am?r2(Am.clients-Am.depCli):''),
    {l:'Autres créances',v:[]},aRow('Fournisseurs débiteurs',A.fournDeb,0,'fournDeb',{i:1}),aRow('Personnel',A.personnelD,0,'personnelD',{i:1}),aRow('Organismes sociaux',A.sociauxD,0,'sociauxD',{i:1}),aRow('État, impôts sur les bénéfices',A.etatIsD,0,'etatIsD',{i:1}),aRow('État, taxes sur le chiffre d\'affaires',A.etatTvaD,0,'etatTvaD',{i:1}),aRow('Autres',A.autresD,0,'autresD',{i:1}),
    {l:'Capital souscrit et appelé, non versé',v:[]},{l:'Valeurs mobilières de placement',v:[]},aRow('Disponibilités',A.dispo,0,'dispo'),aRow('Charges constatées d\'avance',A.cca,0,'cca'),
    {l:'TOTAL (II)',k:'t',v:[TN.circB,TN.circDep||'',TN.circ,TM?TM.circ:'',TM?r2(TN.circ-TM.circ):'']},
    {l:'Charges à répartir sur plusieurs exercices (III)',v:[]},{l:'Écarts de conversion actif (IV)',v:[]},
    {l:'TOTAL ACTIF (I à IV)',k:'t',v:[r2(TN.immoB+TN.circB),r2(TN.immoA+TN.circDep)||'',TN.actif,TM?TM.actif:'',TM?r2(TN.actif-TM.actif):'']}]);
  // ---- bilan passif
  head('Bilan (suite)');const Pp=N.P,Pm=M&&M.P;const pRow=(l,k,o={})=>{const v=Pp[k],m=Pm?Pm[k]:'';return{l,v:[v||'',m===''?'':(m||''),Pm&&(v||m)?(r2(v-m)||''):''],...o}};
  const hP={title:'PASSIF',groups:[{from:1,to:1,lines:['Exercice clos le','31/12/'+y,'(12 mois)']},{from:2,to:2,lines:['Exercice précédent','31/12/'+(y-1),M?(M.ouverture?'(ouverture)':'(12 mois)'):'']},{from:3,to:3,lines:['','Variation','']}],sub:['','','']};
  const ecartRow=Math.abs(TN.ecart)>=1?[{l:'Écart à justifier (opérations manquantes ou bilan d\'ouverture incomplet)',v:[TN.ecart,'','']}]:[];
  table([114,22,22,22],hP,[
    {l:'Capitaux propres',k:'h'},pRow('Capital social ou individuel','capital'),{l:'Primes d\'émission, de fusion, d\'apport',v:[]},{l:'Écarts de réévaluation',v:[]},pRow('Réserve légale','resLeg'),{l:'Réserves statutaires ou contractuelles',v:[]},{l:'Réserves réglementées',v:[]},pRow('Autres réserves','autresRes'),pRow('Report à nouveau','ran'),pRow('Résultat de l\'exercice','resultat'),{l:'Subventions d\'investissement',v:[]},{l:'Provisions réglementées',v:[]},
    {l:'TOTAL (I)',k:'t',v:[TN.cp,TM?TM.cp:'',TM?r2(TN.cp-TM.cp):'']},
    {l:'Produits des émissions de titres participatifs',v:[]},{l:'Avances conditionnées',v:[]},{l:'TOTAL (II)',k:'t',v:[]},
    {l:'Provisions pour risques et charges',k:'h'},pRow('Provisions pour risques et charges','provisions'),{l:'TOTAL (III)',k:'t',v:[TN.prov||'',TM?TM.prov||'':'','']},
    {l:'Emprunts et dettes',k:'h'},{l:'Emprunts obligataires',v:[]},{l:'Emprunts et dettes auprès des établissements de crédit',v:[]},pRow('Emprunts','emprunts',{i:1}),pRow('Découverts, concours bancaires','decouverts',{i:1}),
    {l:'Emprunts et dettes financières diverses',v:[]},pRow('Associés','associes',{i:1}),pRow('Avances et acomptes reçus sur commandes en cours','avancesRecues'),pRow('Dettes fournisseurs et comptes rattachés','fournisseurs'),
    {l:'Dettes fiscales et sociales',v:[]},pRow('Personnel','personnel',{i:1}),pRow('Organismes sociaux','sociaux',{i:1}),pRow('État, impôts sur les bénéfices (estimés)','etatIs',{i:1}),pRow('État, taxes sur le chiffre d\'affaires','etatTva',{i:1}),pRow('Autres impôts, taxes et assimilés','autresImpots',{i:1}),
    {l:'Dettes sur immobilisations et comptes rattachés',v:[]},pRow('Autres dettes','autresDettes'),pRow('Produits constatés d\'avance','pca'),...ecartRow,
    {l:'TOTAL (IV)',k:'t',v:[r2(TN.dettes+(ecartRow.length?TN.ecart:0)),TM?TM.dettes:'',TM?r2(TN.dettes-TM.dettes):'']},
    {l:'Écarts de conversion passif (V)',v:[]},
    {l:'TOTAL PASSIF (I à V)',k:'t',v:[r2(TN.passif+(ecartRow.length?TN.ecart:0)),TM?TM.passif:'',TM?r2(TN.passif-TM.passif):'']}]);
  // ---- compte de résultat
  const C=N.CR,Cm=M&&M.CR;const cRow=(l,k,o={})=>{const v=typeof k==='number'?k:C[k],m=Cm?(typeof o.m==='number'?o.m:Cm[k]):'';return{l,v:[v||'',m===''?'':(m||''),Cm&&(v||m)?(r2(v-m)||''):'',Cm?pctS(v,m):''],...o}};
  head('Compte de résultat');
  // tableau du chiffre d'affaires
  {const hC={title:'',groups:[{from:1,to:3,lines:['Exercice clos le','31/12/'+y,'(12 mois)']},{from:4,to:4,lines:['Exercice précédent','31/12/'+(y-1),Cm?'(12 mois)':'']},{from:5,to:5,lines:['Variation','absolue','']}],sub:['France','Exportations','Total','Total','']};
   table([70,22,22,22,22,22],hC,[{l:'Ventes de marchandises',v:[C.ventesFr,C.ventesEx,C.ventes,Cm?Cm.ventes:'',Cm?r2(C.ventes-Cm.ventes):'']},{l:'Production vendue biens',v:[]},{l:'Production vendue services',v:[C.prodServ,'',C.prodServ,Cm?Cm.prodServ:'',Cm?r2(C.prodServ-Cm.prodServ):'']},
     {l:'Chiffre d\'affaires net',k:'t',v:[r2(C.ventesFr+C.prodServ),C.ventesEx,C.ca,Cm?Cm.ca:'',Cm?r2(C.ca-Cm.ca):'']}])}
  const hR={title:'',groups:[{from:1,to:1,lines:['Exercice clos le','31/12/'+y,'(12 mois)']},{from:2,to:2,lines:['Exercice précédent','31/12/'+(y-1),Cm?'(12 mois)':'']},{from:3,to:3,lines:['Variation','absolue','']},{from:4,to:4,lines:['','%','']}],sub:['','','','']};
  table([92,22,22,22,22],hR,[
    cRow('Production stockée','prodStockee'),{l:'Production immobilisée',v:[]},cRow('Subventions d\'exploitation','subv'),cRow('Reprises sur amortissements et provisions, transferts de charges','reprises'),cRow('Autres produits','autresProd'),
    {...cRow('Total des produits d\'exploitation (I)','prodExpl'),k:'t'},
    cRow('Achats de marchandises (y compris droits de douane)','achatsMarch'),cRow('Variation de stock (marchandises)','varStock'),cRow('Achats de matières premières et autres approvisionnements','achatsMP'),cRow('Variation de stock (matières premières)','varMP'),
    cRow('Autres achats et charges externes','externes'),cRow('Impôts, taxes et versements assimilés','impots'),cRow('Salaires et traitements','salaires'),cRow('Charges sociales','charSoc'),cRow('Dotations aux amortissements et provisions','dotations'),cRow('Autres charges','autresCh'),
    {...cRow('Total des charges d\'exploitation (II)','chExpl'),k:'t'},{...cRow('RÉSULTAT D\'EXPLOITATION (I - II)','resExpl'),k:'t'},
    cRow('Produits financiers (III)','prodFin'),cRow('Charges financières (IV)','chFin'),{...cRow('RÉSULTAT FINANCIER (III - IV)','resFin'),k:'t'},
    {...cRow('RÉSULTAT COURANT AVANT IMPÔT','rcai'),k:'t'}]);
  head('Compte de résultat (suite)');
  table([92,22,22,22,22],hR,[
    cRow('Produits exceptionnels','prodExc'),{...cRow('Total des produits exceptionnels (V)','prodExc'),k:'t'},cRow('Charges exceptionnelles','chExc'),{...cRow('Total des charges exceptionnelles (VI)','chExc'),k:'t'},
    {...cRow('RÉSULTAT EXCEPTIONNEL (V - VI)','resExc'),k:'t'},{l:'Participation des salariés',v:[]},cRow('Impôts sur les bénéfices (estimés)','is'),
    {...cRow('Total des produits','totProd'),k:'t'},{...cRow('Total des charges','totCh'),k:'t'},{...cRow('RÉSULTAT NET','net'),k:'t'}]);
  // ---- annexe
  const annexeHead=t=>{head('Annexe '+y);P.setLineWidth(0.5);P.roundedRect(X,yy,W,14,1.5,1.5);P.setFont('helvetica','bold');P.setFontSize(9);txt(co.nom,X+3,yy+5);P.setFontSize(12);txt('ANNEXE',105,yy+6,{align:'center'});P.setFont('helvetica','normal');P.setFontSize(7);txt('Période du 01/01/'+y+' au 31/12/'+y,X+3,yy+11);txt('Aux comptes annuels présentée en euros',105,yy+11,{align:'center'});yy+=20;if(t){P.setLineWidth(0.3);P.rect(X+8,yy,W-16,6);P.setFont('helvetica','bold');P.setFontSize(9);txt(t,X+10,yy+4.3);yy+=11}};
  const para=(s,o={})=>{P.setFont('helvetica',o.b?'bold':'normal');P.setFontSize(o.size||9);P.splitTextToSize(pdfT(s),W-24-(o.ind||0)).forEach(l=>{P.text(l,X+12+(o.ind||0),yy);yy+=4.4});yy+=o.after??2.5};
  annexeHead('PRÉAMBULE');
  para('Au bilan avant répartition de l\'exercice clos le 31/12/'+y+' dont le total est de '+eur(TN.actif)+' et au compte de résultat de l\'exercice dégageant un '+(C.net>=0?'bénéfice':'déficit')+' de '+eur(Math.abs(C.net))+', présenté sous forme de liste.');
  para('L\'exercice a une durée de 12 mois, recouvrant la période du 01/01/'+y+' au 31/12/'+y+'.');para('Les notes et tableaux ci-après font partie intégrante des comptes annuels.');
  yy+=2;P.setLineWidth(0.3);P.rect(X+8,yy,W-16,6);P.setFont('helvetica','bold');P.setFontSize(9);txt('1 - RÈGLES ET MÉTHODES COMPTABLES',X+10,yy+4.3);yy+=11;
  para('Les conventions générales comptables ont été appliquées dans le respect du principe de prudence, conformément aux hypothèses de base : continuité de l\'exploitation, permanence des méthodes comptables d\'un exercice à l\'autre, indépendance des exercices, et conformément aux règles générales d\'établissement et de présentation des comptes annuels.');
  para('La méthode de base retenue pour l\'évaluation des éléments inscrits en comptabilité est la méthode des coûts historiques.');
  para('1.1 - Stocks',{b:true,after:0.5});para('Les stocks de marchandises sont évalués au coût moyen unitaire pondéré. La valeur brute comprend le prix d\'achat, les droits de douane et les frais accessoires.');
  para('1.2 - Créances et dettes',{b:true,after:0.5});para('Les créances et les dettes sont valorisées à leur valeur nominale. Une dépréciation est pratiquée lorsque la valeur d\'inventaire est inférieure à la valeur comptable.');
  para('1.3 - Impôt sur les sociétés',{b:true,after:0.5});para('L\'impôt sur les bénéfices est une estimation calculée au taux réduit de 15 % jusqu\'au plafond prévu par la loi, puis au taux normal de 25 %.');
  para('1.4 - Écritures d\'inventaire',{b:true,after:0.5});para('Les amortissements, provisions, charges à payer, produits à recevoir et charges ou produits constatés d\'avance sont à compléter par l\'expert-comptable lors de l\'arrêté des comptes.');
  // échéances
  annexeHead('2 - ÉTAT DES ÉCHÉANCES DES CRÉANCES ET DES DETTES');
  const ech=(hd,rows)=>{const cols=[108,24,24,24];table(cols,{title:hd,groups:[{from:1,to:1,lines:['','Montant brut','']},{from:2,to:2,lines:['','À un an au plus','']},{from:3,to:3,lines:['','À plus d\'un an','']}],sub:['','','']},rows)};
  const cr=[['Autres immobilisations financières',A.immoFin,0,A.immoFin],['Clients et comptes rattachés',A.clients],['Personnel et comptes rattachés',A.personnelD],['Sécurité sociale, autres organismes sociaux',A.sociauxD],['État : T.V.A.',A.etatTvaD],['Groupe, associés et débiteurs divers',r2(A.autresD+A.fournDeb)],['Charges constatées d\'avance',A.cca]].map(([l,v,a,b])=>({l,v:[v||'',(a??v)||'',b||'']}));
  ech('ÉTAT DES CRÉANCES',[...cr,{l:'TOTAL GÉNÉRAL',k:'t',v:[r2(cr.reduce((s,r)=>s+num(r.v[0]),0)),r2(cr.reduce((s,r)=>s+num(r.v[1]),0)),A.immoFin||'']}]);
  const dt=[['Emprunts auprès des établissements de crédit',Pp.emprunts,'',Pp.emprunts?'à préciser':''],['Découverts bancaires',Pp.decouverts],['Fournisseurs et comptes rattachés',Pp.fournisseurs],['Personnel et comptes rattachés',Pp.personnel],['Sécurité sociale et autres organismes sociaux',Pp.sociaux],['État : impôts sur les bénéfices',Pp.etatIs],['État : T.V.A.',Pp.etatTva],['Groupe et associés',Pp.associes],['Autres dettes',r2(Pp.autresDettes+Pp.avancesRecues)],['Produits constatés d\'avance',Pp.pca]].map(([l,v,a,b])=>({l,v:[v||'',a===''?'':(v||''),b||'']}));
  ech('ÉTAT DES DETTES',[...dt,{l:'TOTAL GÉNÉRAL',k:'t',v:[r2(dt.reduce((s,r)=>s+num(r.v[0]),0)),r2(dt.reduce((s,r)=>s+num(typeof r.v[1]==='number'?r.v[1]:0),0)),'']}]);
  // résultats des derniers exercices
  annexeHead('3 - RÉSULTATS DES DERNIERS EXERCICES');
  const ys=[];for(let k=y;k>=Math.max(ouvYear(),y-4);k--)ys.push(k);const DY=ys.map(k=>k===y?N:annualData(k));
  table([90,...ys.map(()=>90/ys.length)],{title:'Nature des indications',groups:ys.map((k,i)=>({from:i+1,to:i+1,lines:['','31/12/'+k,'12 mois']})),sub:ys.map(()=>'')},[
    {l:'I - Situation financière en fin d\'exercice',k:'h'},{l:'Capital social',v:DY.map(d=>d.P.capital)},
    {l:'II - Résultat global des opérations effectives',k:'h'},{l:'Chiffre d\'affaires hors taxes',v:DY.map(d=>d.CR.ca)},{l:'Bénéfice avant impôt, amortissements et provisions',v:DY.map(d=>r2(d.CR.net+d.CR.is+d.CR.dotations))},{l:'Impôt sur les bénéfices',v:DY.map(d=>d.CR.is)},{l:'Bénéfice après impôt, amortissements et provisions',v:DY.map(d=>d.CR.net)},
    {l:'III - Personnel',k:'h'},{l:'Nombre de salariés au 31 décembre',v:DY.map(d=>String(d.eff))},{l:'Montant de la masse salariale',v:DY.map(d=>d.CR.salaires)},{l:'Sommes versées au titre des avantages sociaux',v:DY.map(d=>d.CR.charSoc)}]);
  // affectation
  P.addPage();page++;P.setFont('helvetica','bold');P.setFontSize(12);txt(co.nom.toUpperCase(),105,30,{align:'center'});P.setFont('helvetica','normal');P.setFontSize(10);let ay=36;[co.forme,co.adr1&&'Siège social : '+co.adr1,co.ville,co.siren&&co.siren+' RCS '+co.rcs].filter(Boolean).forEach(l=>{txt(l,105,ay,{align:'center'});ay+=5});
  P.setFont('helvetica','bolditalic');P.setFontSize(11);txt('PROJET D\'AFFECTATION DU RÉSULTAT DE L\'EXERCICE CLOS',105,ay+14,{align:'center'});txt('LE 31 DÉCEMBRE '+y+' PRÉSENTÉ AUX ASSOCIÉS',105,ay+20,{align:'center'});P.line(40,ay+21,170,ay+21);
  yy=ay+34;const res=C.net,cap=Pp.capital,legMax=r2(cap*0.1),leg=res>0?Math.min(r2(res*0.05),Math.max(0,r2(legMax-Pp.resLeg))):0;
  if(res>0){para('L\'assemblée générale, sur proposition du Président, décide d\'affecter le bénéfice de l\'exercice clos le 31 décembre '+y+', s\'élevant à la somme de '+eur(res)+', comme suit :');
    const L=[['Réserve légale',leg],['Report à nouveau (ou autres réserves, ou dividendes, selon la décision des associés)',r2(res-leg)]].filter(x=>x[1]>0);
    yy+=2;L.forEach(([l,v])=>{P.setFont('helvetica','normal');P.setFontSize(9.5);P.text(pdfT(l),X+12,yy,{maxWidth:120});P.text(pdfT(eur(v)),X+W-12,yy,{align:'right'});yy+=8});P.setFont('helvetica','bold');P.text('Total',X+12,yy);P.text(pdfT(eur(res)),X+W-12,yy,{align:'right'});yy+=10;
    if(leg>0)para('La réserve légale reçoit 5 % du bénéfice tant qu\'elle n\'atteint pas le dixième du capital social (article L232-10 du Code de commerce).');}
  else para('L\'assemblée générale, sur proposition du Président, décide d\'affecter la perte de l\'exercice clos le 31 décembre '+y+', s\'élevant à '+eur(Math.abs(res))+', en totalité au compte « Report à nouveau ».');
  para('Conformément aux dispositions de l\'article 243 bis du Code général des impôts, l\'assemblée générale prend acte des dividendes distribués au titre des trois derniers exercices (à compléter).');
  P.setFont('helvetica','italic');P.setFontSize(8);P.setTextColor(90);txt('Projet à adapter et à faire valider par l\'expert-comptable avant l\'assemblée.',105,270,{align:'center'});P.setTextColor(0);
  save('comptes-annuels-'+y+'.pdf',P.output('arraybuffer'));
}

/* ===== plaquette de présentation pour la banque ===== */
function plaquetteForm(){
  const c=S.cfg||{};
  open(`<h2>Plaquette pour la banque</h2><p class="hint">Quelques lignes pour présenter ta société (gardées pour la prochaine fois). Les chiffres viennent de ta comptabilité ${S.Y}.</p><form id="fPlq">
  <label>Présentation de l'activité<textarea id="q_pres" rows="4" placeholder="Ex. : importation et distribution de sprinklers et d'équipements de protection incendie auprès des installateurs…">${esc(c.presentation||'')}</textarea></label>
  <div class="g2"><label>Dirigeant<input id="q_dir" value="${esc(c.dirigeant||'')}" placeholder="Prénom Nom, Président"></label><label>Date de création<input id="q_crea" type="date" value="${esc(c.creation||'')}"></label></div>
  <label>Objet de la demande (facultatif)<input id="q_obj" value="${esc(c.demande||'')}" placeholder="Ex. : ligne de crédit de 50 000 € pour financer le stock"></label>
  <div style="display:flex;gap:10px"><button class="btn" type="submit">Créer la plaquette</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);
  $('#cx').onclick=close;
  $('#fPlq').addEventListener('submit',async e=>{e.preventDefault();const b={...S.cfg,presentation:$('#q_pres').value.trim(),dirigeant:$('#q_dir').value.trim(),creation:$('#q_crea').value,demande:$('#q_obj').value.trim()};
    if(!(typeof ME!=='undefined'&&ME.lecture))await safe(()=>db.doc('config/societe').set(b));Object.assign(S.cfg,b);close();plaquettePdf()});
}
function sigOf(C){const mc=r2(C.ventes-C.achatsMarch-C.varStock),prod=r2(C.prodServ+C.prodStockee),conso=r2(C.achatsMP+C.varMP+C.externes),va=r2(mc+prod-conso),ebe=r2(va+C.subv-C.impots-C.salaires-C.charSoc);
  return{ventes:C.ventes,mc,prod,conso,va,ebe,rex:C.resExpl,rcai:C.rcai,rexc:C.resExc,is:C.is,net:C.net,caf:r2(C.net+C.dotations),ca:C.ca,perso:r2(C.salaires+C.charSoc)}}
function plaquettePdf(){
  if(!window.jspdf){toast('Le générateur PDF n\'a pas chargé, recharge la page');return}
  const y=S.Y,N=annualData(y);if(!N||N.ouverture){toast('Pas de chiffres pour '+y);return}
  const M=annualData(y-1),hasM=M&&!M.ouverture,TN=annualTotals(N),TM=M?annualTotals(M):null,co=coInfo(),c=S.cfg||{},G=sigOf(N.CR),Gm=hasM?sigOf(M.CR):null;
  const P=new window.jspdf.jsPDF({unit:'mm',format:'a4'});const txt=(s,x,yy,o)=>P.text(pdfT(s),x,yy,o);
  const NAVY=[20,33,61],GREEN=[43,182,115],INK=[28,32,40],MUT=[110,116,128],LINE=[225,228,234],SOFT=[244,246,249];
  const fill=c=>P.setFillColor(...c),col=c=>P.setTextColor(...c),draw=c=>P.setDrawColor(...c);
  const eurK=v=>{const a=Math.abs(v);return(v<0?'-':'')+(a>=1e6?(a/1e6).toFixed(2).replace('.',',')+' M€':a>=1e4?Math.round(a/1e3).toLocaleString('fr-FR')+' k€':Math.round(a).toLocaleString('fr-FR')+' €')};
  const evo=(a,b)=>b==null||!b?null:(a-b)/Math.abs(b)*100;
  let page=0;
  const frame=(title,kicker)=>{P.addPage();page++;fill(NAVY);P.rect(0,0,210,24,'F');fill(GREEN);P.rect(0,24,210,1.2,'F');col([255,255,255]);P.setFont('helvetica','bold');P.setFontSize(15);txt(title,15,15.5);P.setFont('helvetica','normal');P.setFontSize(8.5);col([190,200,220]);txt(kicker||co.nom,195,15.5,{align:'right'});
    col(MUT);P.setFontSize(7.5);txt(co.nom+' · Dossier financier '+y,15,289);txt(String(page+1),195,289,{align:'right'});draw(LINE);P.setLineWidth(0.3);P.line(15,284,195,284);col(INK)};
  const h2=(s,yy)=>{P.setFont('helvetica','bold');P.setFontSize(11.5);col(NAVY);txt(s,15,yy);fill(GREEN);P.rect(15,yy+1.8,10,0.9,'F');col(INK)};
  // ---- couverture
  fill(NAVY);P.rect(0,0,210,190,'F');fill(GREEN);P.rect(15,58,24,2,'F');
  col([190,200,220]);P.setFont('helvetica','normal');P.setFontSize(11);txt('DOSSIER DE PRÉSENTATION FINANCIÈRE',15,50);
  col([255,255,255]);P.setFont('helvetica','bold');const nm=P.splitTextToSize(pdfT(co.nom),180);P.setFontSize(nm[0].length>18?30:38);P.text(nm.slice(0,2),15,80);
  P.setFont('helvetica','normal');P.setFontSize(14);col([210,220,235]);txt('Exercice clos le 31 décembre '+y,15,80+nm.slice(0,2).length*14);
  // chiffres clés sur la couverture
  const cov=[['Chiffre d\'affaires',eurK(G.ca)],['Résultat net',eurK(G.net)],['Trésorerie',eurK(r2(N.A.dispo-N.P.decouverts))]];
  cov.forEach(([l,v],i)=>{const x=15+i*61;fill([32,48,84]);P.roundedRect(x,140,57,32,2,2,'F');col([170,185,210]);P.setFontSize(8.5);txt(l.toUpperCase(),x+5,150);col([255,255,255]);P.setFont('helvetica','bold');P.setFontSize(17);txt(v,x+5,163);P.setFont('helvetica','normal')});
  col(INK);P.setFontSize(10);let cy=206;
  [['Forme',co.forme],['SIREN',co.siren&&(co.siren+(co.rcs?' · RCS '+co.rcs:''))],['Siège',co.adr],['Activité',co.naf&&'Code APE '+co.naf],['Dirigeant',c.dirigeant],['Création',c.creation&&frDate(c.creation)]].filter(x=>x[1]).forEach(([l,v])=>{col(MUT);P.setFontSize(8.5);txt(l.toUpperCase(),15,cy);col(INK);P.setFontSize(10.5);txt(v,50,cy);cy+=8});
  col(MUT);P.setFontSize(8);txt('Document établi le '+frDate(today())+' à partir de la comptabilité de la société. Chiffres non audités.',15,284);
  // ---- page 2 : l'entreprise et chiffres clés
  frame('L\'entreprise en bref','Exercice '+y);let yy=38;
  if(c.presentation){h2('Activité',yy);yy+=9;P.setFont('helvetica','normal');P.setFontSize(10);const L=P.splitTextToSize(pdfT(c.presentation),180).slice(0,8);P.text(L,15,yy);yy+=L.length*4.8+6}
  if(c.demande){fill([233,248,240]);const L=P.splitTextToSize(pdfT(c.demande),164).slice(0,3);P.roundedRect(15,yy-4,180,8+L.length*4.8,2,2,'F');fill(GREEN);P.rect(15,yy-4,1.5,8+L.length*4.8,'F');P.setFont('helvetica','bold');P.setFontSize(8.5);col(NAVY);txt('OBJET DE LA DEMANDE',21,yy+1);P.setFont('helvetica','normal');P.setFontSize(10);col(INK);P.text(L,21,yy+6);yy+=L.length*4.8+12}
  h2('Chiffres clés '+y,yy);yy+=7;
  const kpi=[['Chiffre d\'affaires HT',G.ca,Gm&&Gm.ca],['Marge commerciale',G.mc,Gm&&Gm.mc],['Excédent brut d\'exploitation',G.ebe,Gm&&Gm.ebe],['Résultat net',G.net,Gm&&Gm.net],['Capitaux propres',TN.cp,TM&&TM.cp],['Trésorerie nette',r2(N.A.dispo-N.P.decouverts),M?r2(M.A.dispo-M.P.decouverts):null]];
  kpi.forEach(([l,v,m],i)=>{const x=15+(i%3)*61,ky=yy+Math.floor(i/3)*30;fill(SOFT);P.roundedRect(x,ky,57,26,2,2,'F');col(MUT);P.setFontSize(7.8);P.setFont('helvetica','normal');txt(l,x+4,ky+7);col(INK);P.setFont('helvetica','bold');P.setFontSize(15);txt(eurK(v),x+4,ky+16);
    const e=m!=null&&hasM?evo(v,m):null;if(e!=null&&isFinite(e)){P.setFontSize(8);col(e>=0?GREEN:[214,69,65]);txt((e>=0?'+':'')+e.toFixed(1).replace('.',',')+' % vs '+(y-1),x+4,ky+22.5)}else{P.setFontSize(7.5);col(MUT);P.setFont('helvetica','normal');txt(hasM?'':'premier exercice suivi',x+4,ky+22.5)}});
  yy+=66;
  // graphique CA mensuel
  h2('Chiffre d\'affaires mois par mois',yy);yy+=8;const mo=N.R.months.map(m=>m.ca),mx=Math.max(1,...mo),ch=52,bw=11.2,gx=20;
  draw(LINE);P.setLineWidth(0.2);for(let k=0;k<=4;k++){const ly=yy+ch-ch*k/4;P.line(gx,ly,195,ly);col(MUT);P.setFontSize(6.5);P.setFont('helvetica','normal');if(k)txt(mx>=1e4?Math.round(mx*k/4000).toLocaleString('fr-FR')+' k€':Math.round(mx*k/4)+' €',gx-1,ly-0.8,{align:'right'})}
  mo.forEach((v,i)=>{const h=Math.max(0,v)/mx*ch,x=gx+4+i*14.4;fill(v===Math.max(...mo)?GREEN:NAVY);if(h>0)P.rect(x,yy+ch-h,bw,h,'F');col(MUT);P.setFontSize(7);txt(MOIS[i].slice(0,3)+'.',x+bw/2,yy+ch+4.5,{align:'center'})});
  yy+=ch+12;
  // répartition des charges
  if(yy<240){h2('Où va le chiffre d\'affaires',yy);yy+=8;const C=N.CR,ca=Math.max(1,G.ca);
    const parts=[['Achats de marchandises',r2(C.achatsMarch+C.varStock)],['Charges externes',C.externes],['Personnel',G.perso],['Impôts et taxes',C.impots],['Résultat net',Math.max(0,G.net)]].filter(p=>p[1]>0);
    let x=15;parts.forEach(([l,v],i)=>{const w=Math.max(0.5,v/ca*180);fill([NAVY,[60,90,150],[120,150,200],[180,195,220],GREEN][i%5]);P.rect(x,yy,Math.min(w,195-x),7,'F');x+=w});yy+=12;
    parts.forEach(([l,v],i)=>{const lx=15+(i%3)*61,ly=yy+Math.floor(i/3)*6;fill([NAVY,[60,90,150],[120,150,200],[180,195,220],GREEN][i%5]);P.rect(lx,ly-2.6,3,3,'F');col(INK);P.setFontSize(8);txt(l+' · '+Math.round(v/ca*100)+' %',lx+5,ly)})}
  // ---- page 3 : rentabilité
  frame('Rentabilité','Soldes intermédiaires de gestion');yy=38;h2('Soldes intermédiaires de gestion',yy);yy+=8;
  const sig=[['Ventes de marchandises',G.ventes,Gm&&Gm.ventes],['Marge commerciale',G.mc,Gm&&Gm.mc,1],['Production vendue',G.prod,Gm&&Gm.prod],['Consommations externes',G.conso,Gm&&Gm.conso],['Valeur ajoutée',G.va,Gm&&Gm.va,1],['Charges de personnel',G.perso,Gm&&Gm.perso],['Excédent brut d\'exploitation (EBE)',G.ebe,Gm&&Gm.ebe,1],['Résultat d\'exploitation',G.rex,Gm&&Gm.rex,1],['Résultat courant avant impôt',G.rcai,Gm&&Gm.rcai],['Impôt sur les sociétés (estimé)',G.is,Gm&&Gm.is],['Résultat net',G.net,Gm&&Gm.net,1],['Capacité d\'autofinancement',G.caf,Gm&&Gm.caf,1]];
  const th=(cols,yy)=>{fill(NAVY);P.rect(15,yy,180,7,'F');col([255,255,255]);P.setFont('helvetica','bold');P.setFontSize(8);cols.forEach(([t,x,a])=>txt(t,x,yy+4.8,a?{align:'right'}:undefined))};
  th([['',17],[String(y),128,1],['% CA',148,1],[hasM?String(y-1):'',172,1],[hasM?'Évolution':'',193,1]],yy);yy+=7;
  sig.forEach(([l,v,m,b],i)=>{if(i%2){fill(SOFT);P.rect(15,yy,180,6.4,'F')}P.setFont('helvetica',b?'bold':'normal');P.setFontSize(8.8);col(b?NAVY:INK);txt(l,17,yy+4.4);col(INK);txt(n0(v)||'0',128,yy+4.4,{align:'right'});col(MUT);txt(G.ca?(v/G.ca*100).toFixed(1).replace('.',',')+' %':'',148,yy+4.4,{align:'right'});col(INK);
    if(hasM){txt(n0(m)||'0',172,yy+4.4,{align:'right'});const e=evo(v,m);if(e!=null&&isFinite(e)){col(e>=0?GREEN:[214,69,65]);txt((e>=0?'+':'')+e.toFixed(1).replace('.',',')+' %',193,yy+4.4,{align:'right'})}}yy+=6.4});
  yy+=10;h2('Indicateurs',yy);yy+=8;
  const caTTC=r2(N.CR.ventesFr*1.2+N.CR.ventesEx+N.CR.prodServ*1.2),achTTC=r2((N.CR.achatsMarch+N.CR.externes)*1.2);
  const dettesCT=r2(TN.dettes-N.P.emprunts),bfr=r2(N.A.stock+N.A.clients+N.A.avances+N.A.fournDeb+N.A.personnelD+N.A.sociauxD+N.A.etatTvaD+N.A.autresD+N.A.cca-N.P.fournisseurs-N.P.personnel-N.P.sociaux-N.P.etatIs-N.P.etatTva-N.P.autresImpots-N.P.autresDettes-N.P.avancesRecues-N.P.pca);
  const ratios=[['Taux de marge commerciale',G.ventes?(G.mc/G.ventes*100).toFixed(1).replace('.',',')+' %':'-','Marge sur les ventes de marchandises'],['EBE / chiffre d\'affaires',G.ca?(G.ebe/G.ca*100).toFixed(1).replace('.',',')+' %':'-','Rentabilité de l\'exploitation'],['Rentabilité nette',G.ca?(G.net/G.ca*100).toFixed(1).replace('.',',')+' %':'-','Résultat net / chiffre d\'affaires'],
    ['Autonomie financière',TN.actif?(TN.cp/TN.actif*100).toFixed(0)+' %':'-','Capitaux propres / total du bilan'],['Liquidité générale',dettesCT?(TN.circ/dettesCT).toFixed(2).replace('.',','):'-','Actif circulant / dettes à court terme'],['Besoin en fonds de roulement',eurK(bfr),'Stock + créances - dettes d\'exploitation'],
    ['Délai de paiement clients',caTTC?Math.round(N.A.clients/caTTC*360)+' jours':'-','Créances clients / CA TTC × 360'],['Délai de paiement fournisseurs',achTTC?Math.round(N.P.fournisseurs/achTTC*360)+' jours':'-','Dettes fournisseurs / achats TTC × 360'],['Endettement financier',TN.cp>0?(r2(N.P.emprunts+N.P.decouverts)/TN.cp*100).toFixed(0)+' %':'-','Emprunts et découverts / capitaux propres']];
  ratios.forEach(([l,v,d],i)=>{const x=15+(i%3)*61,ky=yy+Math.floor(i/3)*27;draw(LINE);P.setLineWidth(0.3);P.roundedRect(x,ky,57,23,2,2,'S');fill(GREEN);P.rect(x,ky+4,1.2,8,'F');col(MUT);P.setFont('helvetica','normal');P.setFontSize(7.6);txt(l,x+4,ky+6.5);col(NAVY);P.setFont('helvetica','bold');P.setFontSize(14);txt(v,x+4,ky+14.5);col(MUT);P.setFont('helvetica','normal');P.setFontSize(6.6);P.text(P.splitTextToSize(pdfT(d),50),x+4,ky+19.5)});
  // ---- page 4 : structure financière
  frame('Structure financière','Bilan au 31/12/'+y);yy=38;h2('Bilan simplifié',yy);yy+=8;
  const AS=[['Immobilisations nettes',TN.immoNet],['Stock de marchandises',N.A.stock],['Créances clients',N.A.clients],['Autres créances',r2(TN.circ-N.A.stock-N.A.clients-N.A.dispo)],['Trésorerie',N.A.dispo]];
  const PS=[['Capitaux propres',TN.cp],['Emprunts et découverts',r2(N.P.emprunts+N.P.decouverts)],['Dettes fournisseurs',N.P.fournisseurs],['Dettes fiscales et sociales',r2(N.P.personnel+N.P.sociaux+N.P.etatIs+N.P.etatTva+N.P.autresImpots)],['Autres dettes',r2(N.P.associes+N.P.autresDettes+N.P.avancesRecues+N.P.pca+Math.max(0,TN.ecart))]];
  const tot=Math.max(1,TN.actif,TN.passif),H=120,colsA=[NAVY,[60,90,150],[120,150,200],[180,195,220],GREEN],colsP=[GREEN,NAVY,[60,90,150],[120,150,200],[180,195,220]];
  const stack=(x,arr,cl,lab)=>{col(MUT);P.setFont('helvetica','bold');P.setFontSize(8);txt(lab,x+20,yy-1.5,{align:'center'});let sy=yy;arr.forEach(([l,v],i)=>{if(v<=0)return;const h=v/tot*H;fill(cl[i]);P.rect(x,sy,40,h,'F');if(h>7){col(i===0||cl[i]===NAVY||cl[i][0]===60?[255,255,255]:INK);P.setFont('helvetica','bold');P.setFontSize(7.5);txt(Math.round(v/tot*100)+' %',x+20,sy+h/2+1.3,{align:'center'})}sy+=h})};
  stack(15,AS,colsA,'ACTIF');stack(60,PS,colsP,'PASSIF');
  const leg=(x,arr,cl)=>{let ly=yy+3;arr.forEach(([l,v],i)=>{fill(cl[i]);P.rect(x,ly-2.6,3,3,'F');col(INK);P.setFont('helvetica','normal');P.setFontSize(8.5);txt(l,x+5,ly);P.setFont('helvetica','bold');txt(n0(v)||'0',195,ly,{align:'right'});ly+=6});return ly};
  col(NAVY);P.setFont('helvetica','bold');P.setFontSize(9);txt('Actif',108,yy-1.5);let ly=leg(108,AS,colsA);draw(LINE);P.line(108,ly-3,195,ly-3);col(INK);P.setFont('helvetica','bold');P.setFontSize(8.5);txt('Total actif',113,ly+1);txt(n0(TN.actif),195,ly+1,{align:'right'});
  yy=ly+12;col(NAVY);P.setFontSize(9);txt('Passif',108,yy-1.5);ly=leg(108,PS,colsP);P.line(108,ly-3,195,ly-3);col(INK);P.setFont('helvetica','bold');P.setFontSize(8.5);txt('Total passif',113,ly+1);txt(n0(TN.actif),195,ly+1,{align:'right'});
  yy=38+8+H+14;h2('Équilibre financier',yy);yy+=8;
  const fr=r2(TN.cp+N.P.emprunts-TN.immoNet),tn=r2(N.A.dispo-N.P.decouverts);
  [['Fonds de roulement',fr,'Ressources stables - immobilisations'],['Besoin en fonds de roulement',bfr,'Financement du cycle d\'exploitation'],['Trésorerie nette',tn,'Fonds de roulement - BFR']].forEach(([l,v,d],i)=>{const x=15+i*61;fill(i===2?[233,248,240]:SOFT);P.roundedRect(x,yy,57,24,2,2,'F');col(MUT);P.setFont('helvetica','normal');P.setFontSize(7.8);txt(l,x+4,yy+6.5);col(i===2?GREEN:NAVY);P.setFont('helvetica','bold');P.setFontSize(15);txt(eurK(v),x+4,yy+15);col(MUT);P.setFont('helvetica','normal');P.setFontSize(6.8);txt(d,x+4,yy+20.5)});
  // ---- page 5 : comptes résumés
  frame('Comptes résumés','Bilan et compte de résultat');yy=38;
  const two=(title,rows)=>{h2(title,yy);yy+=7;th([['',17],[String(y),160,1],[hasM||M?String(y-1)+(M&&M.ouverture?' (ouv.)':''):'',193,1]],yy);yy+=7;rows.forEach(([l,v,m,b],i)=>{if(i%2){fill(SOFT);P.rect(15,yy,180,5.8,'F')}P.setFont('helvetica',b?'bold':'normal');P.setFontSize(8.5);col(b?NAVY:INK);txt(l,17,yy+4);col(INK);txt(n0(v)||'0',160,yy+4,{align:'right'});if(m!=null&&m!=='')txt(n0(m)||'0',193,yy+4,{align:'right'});yy+=5.8});yy+=7};
  two('Bilan au 31 décembre',[['Immobilisations nettes',TN.immoNet,TM&&TM.immoNet],['Stock',N.A.stock,M&&M.A.stock],['Créances clients',N.A.clients,M&&M.A.clients],['Autres créances',r2(TN.circ-N.A.stock-N.A.clients-N.A.dispo),TM&&r2(TM.circ-M.A.stock-M.A.clients-M.A.dispo)],['Disponibilités',N.A.dispo,M&&M.A.dispo],['Total actif',TN.actif,TM&&TM.actif,1],
    ['Capitaux propres',TN.cp,TM&&TM.cp,1],['dont résultat de l\'exercice',N.P.resultat,M&&!M.ouverture?M.P.resultat:''],['Emprunts et découverts',r2(N.P.emprunts+N.P.decouverts),M&&r2(M.P.emprunts+M.P.decouverts)],['Dettes fournisseurs',N.P.fournisseurs,M&&M.P.fournisseurs],['Dettes fiscales et sociales',r2(N.P.personnel+N.P.sociaux+N.P.etatIs+N.P.etatTva),M&&r2(M.P.personnel+M.P.sociaux+M.P.etatIs+M.P.etatTva)],['Autres dettes',r2(N.P.associes+N.P.autresDettes+N.P.avancesRecues+N.P.pca),M&&r2(M.P.associes+M.P.autresDettes+M.P.avancesRecues+M.P.pca)],['Total passif',TN.passif,TM&&TM.passif,1]]);
  const C=N.CR,Cm=hasM?M.CR:null;
  two('Compte de résultat',[['Chiffre d\'affaires',C.ca,Cm&&Cm.ca,1],['Achats de marchandises et variation de stock',r2(C.achatsMarch+C.varStock),Cm&&r2(Cm.achatsMarch+Cm.varStock)],['Autres achats et charges externes',C.externes,Cm&&Cm.externes],['Impôts et taxes',C.impots,Cm&&Cm.impots],['Salaires et charges sociales',r2(C.salaires+C.charSoc),Cm&&r2(Cm.salaires+Cm.charSoc)],['Dotations et autres charges',r2(C.dotations+C.autresCh),Cm&&r2(Cm.dotations+Cm.autresCh)],['Résultat d\'exploitation',C.resExpl,Cm&&Cm.resExpl,1],['Résultat financier et exceptionnel',r2(C.resFin+C.resExc),Cm&&r2(Cm.resFin+Cm.resExc)],['Impôt sur les sociétés (estimé)',C.is,Cm&&Cm.is],['Résultat net',C.net,Cm&&Cm.net,1]]);
  col(MUT);P.setFont('helvetica','italic');P.setFontSize(7.5);P.text(P.splitTextToSize(pdfT('Chiffres issus de la comptabilité de la société au '+frDate(today())+', avant écritures d\'inventaire de l\'expert-comptable. Les comptes annuels détaillés sont disponibles sur demande.'),180),15,Math.min(yy+2,276));
  save('plaquette-'+(co.nom||'societe').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'-'+y+'.pdf',P.output('arraybuffer'));
}

