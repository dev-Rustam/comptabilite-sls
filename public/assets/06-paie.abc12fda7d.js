/* ---------- bulletins de paie (calcul des cotisations, taux modifiables) ---------- */
const TAUX_DEF={maj:'2026-06-01',smicH:12.31,smicJanAn:21876.40,pmss:4005,heuresMois:151.67,effectif:1,at:1.50,
  malPat:13,vplSal:6.90,vplPat:8.55,vdpSal:0.40,vdpPat:2.11,afPat:5.25,chomPat:4.00,agsPat:0.25,csaPat:0.30,fnalPat:0.10,
  t1Sal:3.15,t1Pat:4.72,ceg1Sal:0.86,ceg1Pat:1.29,t2Sal:8.64,t2Pat:12.95,ceg2Sal:1.08,ceg2Pat:1.62,cetSal:0.14,cetPat:0.21,
  formPat:0.55,apprPat:0.68,dialPat:0.016,csgD:6.80,csgND:2.40,crds:0.50,assietteCsg:98.25,
  rgTmin:0.02,rgTdelta:0.3781,rgP:1.75,rgSmicCourant:1,hsRedSal:11.31,hsDeducPat:1.50,cfpBulletin:0};
const TAUX_LAB={maj:'Taux à jour au',smicH:'SMIC horaire brut (€)',smicJanAn:'SMIC annuel pour la réduction générale (€)',pmss:'Plafond mensuel de la Sécurité sociale (€)',heuresMois:'Heures mensuelles à temps plein',effectif:'Nombre de salariés de la société',at:'Taux accident du travail de ta société (%)',
  malPat:'Maladie (employeur %)',vplSal:'Vieillesse plafonnée (salarié %)',vplPat:'Vieillesse plafonnée (employeur %)',vdpSal:'Vieillesse déplafonnée (salarié %)',vdpPat:'Vieillesse déplafonnée (employeur %)',afPat:'Allocations familiales (employeur %)',chomPat:'Assurance chômage (employeur %)',agsPat:'AGS (employeur %)',csaPat:'Contribution solidarité autonomie (employeur %)',fnalPat:'FNAL (employeur %)',
  t1Sal:'Retraite complémentaire T1 (salarié %)',t1Pat:'Retraite complémentaire T1 (employeur %)',ceg1Sal:'CEG T1 (salarié %)',ceg1Pat:'CEG T1 (employeur %)',t2Sal:'Retraite complémentaire T2 (salarié %)',t2Pat:'Retraite complémentaire T2 (employeur %)',ceg2Sal:'CEG T2 (salarié %)',ceg2Pat:'CEG T2 (employeur %)',cetSal:'CET (salarié %)',cetPat:'CET (employeur %)',
  formPat:'Formation professionnelle (employeur %)',apprPat:'Taxe d\'apprentissage (employeur %)',dialPat:'Dialogue social (employeur %)',csgD:'CSG déductible (%)',csgND:'CSG non déductible (%)',crds:'CRDS (%)',assietteCsg:'Assiette CSG/CRDS (% du brut)',
  rgTmin:'Réduction générale : Tmin',rgTdelta:'Réduction générale : Tdelta',rgP:'Réduction générale : exposant P',rgSmicCourant:'Réduction générale avec le SMIC en vigueur (1 = oui, comme les logiciels de paie du marché ; 0 = SMIC gelé au 1er janvier)',cfpBulletin:'Afficher formation professionnelle et taxe d\'apprentissage sur le bulletin (1 = oui, 0 = non)',hsRedSal:'Réduction salariale heures sup (%)',hsDeducPat:'Déduction patronale heures sup (€/heure)'};
const TX=()=>({...TAUX_DEF,...(S.taux||{})});
function calcBulletin(sal,v){
  const T=TX(),H=num(sal.heures||T.heuresMois),th=num(sal.tauxHoraire)||(num(sal.salaireBase)/H),prorata=Math.min(1,H/T.heuresMois);
  const base=r2(num(sal.salaireBase)||th*H),hs25=r2(num(v.hs25)*th*1.25),hs50=r2(num(v.hs50)*th*1.5),prime=r2(num(v.prime)),abs=r2(num(v.absence));
  const brut=r2(base+hs25+hs50+prime-abs),hsTot=r2(hs25+hs50),hsH=num(v.hs25)+num(v.hs50);
  const pmss=T.pmss,T1=Math.min(brut,pmss),T2=Math.max(0,Math.min(brut,8*pmss)-pmss),L=[];
  const mut=num(sal.mutuelleSal),mutP=num(sal.mutuellePat),prevS=r2(num(sal.prevSal)+brut*num(sal.prevSalPct)/100),prevP=r2(num(sal.prevPat)+brut*num(sal.prevPatPct)/100);
  const add=(g,lab,bse,ts,tp,ms,mp)=>{const s=ms!=null?ms:r2(bse*ts/100),p=mp!=null?mp:r2(bse*tp/100);if(s||p)L.push({g,lab,base:bse,ts,tp,s,p})};
  add('Santé','Sécurité sociale - Maladie, maternité, invalidité, décès',brut,0,T.malPat);
  if(mut||mutP)add('Santé','Complémentaire santé (mutuelle)',null,null,null,mut,mutP);
  if(prevS||prevP)L.push({g:'Santé',lab:'Complémentaire incapacité, invalidité, décès (prévoyance)',base:num(sal.prevSalPct)||num(sal.prevPatPct)?brut:null,ts:num(sal.prevSalPct)||null,tp:num(sal.prevPatPct)||null,s:prevS,p:prevP});
  add('Accidents du travail','Accidents du travail - maladies professionnelles',brut,0,num(sal.at||T.at));
  add('Retraite','Sécurité sociale plafonnée',T1,T.vplSal,T.vplPat);
  add('Retraite','Sécurité sociale déplafonnée',brut,T.vdpSal,T.vdpPat);
  add('Retraite','Complémentaire Tranche 1 (Agirc-Arrco et CEG)',T1,r2(T.t1Sal+T.ceg1Sal),r2(T.t1Pat+T.ceg1Pat),r2(T1*T.t1Sal/100)+r2(T1*T.ceg1Sal/100),r2(T1*T.t1Pat/100)+r2(T1*T.ceg1Pat/100));
  if(T2>0){add('Retraite','Complémentaire Tranche 2 (Agirc-Arrco et CEG)',T2,r2(T.t2Sal+T.ceg2Sal),r2(T.t2Pat+T.ceg2Pat),r2(T2*T.t2Sal/100)+r2(T2*T.ceg2Sal/100),r2(T2*T.t2Pat/100)+r2(T2*T.ceg2Pat/100));add('Retraite','CET',T1+T2,T.cetSal,T.cetPat)}
  add('Famille','Allocations familiales',brut,0,T.afPat);
  {const bc=Math.min(brut,4*pmss);add('Assurance chômage','Assurance chômage (dont AGS)',bc,0,r2(T.chomPat+T.agsPat),null,r2(bc*T.chomPat/100)+r2(bc*T.agsPat/100))}
  const eff=num(T.effectif)||1;
  {const parts=[r2(brut*T.csaPat/100),r2((eff<50?T1:brut)*(eff<50?T.fnalPat:0.50)/100),r2(brut*T.dialPat/100)];
   if(num(T.cfpBulletin)){parts.push(r2(brut*(eff<11?T.formPat:1)/100),r2(brut*T.apprPat/100))}
   if(eff>=11&&prevP)parts.push(r2(prevP*0.08));
   const tot=r2(parts.reduce((a,b)=>a+b,0));if(tot)L.push({g:'Autres contributions dues par l\'employeur',lab:'Autres contributions dues par l\'employeur (CSA, FNAL, dialogue social'+(num(T.cfpBulletin)?', formation, apprentissage':'')+(eff>=11&&prevP?', forfait social':'')+')',base:null,ts:null,tp:null,s:0,p:tot})}
  const bCsg=r2(brut*T.assietteCsg/100+prevP+mutP);
  add('CSG/CRDS','CSG déductible de l\'impôt sur le revenu',bCsg,T.csgD,0);
  add('CSG/CRDS','CSG/CRDS non déductible de l\'impôt sur le revenu',bCsg,T.csgND+T.crds,0);
  // exonérations
  if(hsTot>0)L.push({g:'Exonérations et allègements',lab:'Réduction de cotisations salariales sur heures supplémentaires',base:hsTot,ts:T.hsRedSal,tp:null,s:-r2(hsTot*T.hsRedSal/100),p:0});
  if(hsH>0&&eff<20)L.push({g:'Exonérations et allègements',lab:'Déduction forfaitaire patronale heures supplémentaires',base:hsH,ts:null,tp:null,s:0,p:-r2(hsH*T.hsDeducPat)});
  const smicMois=(num(T.rgSmicCourant)?T.smicH*T.heuresMois:T.smicJanAn/12)*(prorata),ratio=brut>0?(3*smicMois)/brut:0;
  if(brut>0&&ratio>1){let c=T.rgTmin+T.rgTdelta*Math.pow(0.5*(ratio-1),T.rgP);c=Math.min(c,T.rgTmin+T.rgTdelta);c=Math.round(c*10000)/10000;
    const patURSSAF=L.filter(l=>l.g!=='Exonérations et allègements'&&!/Complémentaire santé|Prévoyance|Formation|apprentissage|dialogue|Forfait social|CET|Tranche 2/.test(l.lab)).reduce((s2,l)=>s2+l.p,0);
    L.push({g:'Exonérations et allègements',lab:'Réduction générale dégressive (coefficient '+String(c).replace('.',',')+')',base:brut,ts:null,tp:null,s:0,p:-Math.min(r2(brut*c),r2(patURSSAF))})}
  const cotSal=r2(L.reduce((s2,l)=>s2+l.s,0)),cotPat=r2(L.reduce((s2,l)=>s2+l.p,0));
  const netAvant=r2(brut-cotSal);
  const nonDed=r2(bCsg*(T.csgND+T.crds)/100);
  const hsExo=r2(hsTot-(hsTot>0?hsTot*T.hsRedSal/100:0));
  const netImp=r2(Math.max(0,netAvant+nonDed+mutP-hsExo));
  const pasT=num(sal.pas),pas=r2(netImp*pasT/100);
  const netSocial=r2(brut+mutP-cotSal);
  return{brut,base,hs25,hs50,prime,abs,heures:H,tauxH:r2(th),lignes:L,cotSal,cotPat,netAvant,netImp,pasT,pas,net:r2(netAvant-pas),netSocial,cout:r2(brut+cotPat),pmss:T.pmss};
}
function renderSalaries(){
  const box=$('#salList');if(!box)return;
  box.innerHTML=S.sal.length?`<div class="scroll"><table class="stack"><thead><tr><th>Salarié</th><th>Emploi</th><th class="r">Salaire de base</th><th class="r">Heures</th><th class="r">Taux d'impôt</th><th></th></tr></thead><tbody>${S.sal.map(x=>`<tr><td data-l="Salarié"><b>${esc(x.nom)}</b></td><td data-l="Emploi">${esc(x.emploi||'')}</td><td class="r" data-l="Salaire de base">${esc(eur(num(x.salaireBase)))}</td><td class="r" data-l="Heures">${esc(String(x.heures||TX().heuresMois).replace('.',','))}</td><td class="r" data-l="Impôt">${esc(String(num(x.pas)).replace('.',','))} %</td><td class="acts"><button class="btn s" data-bul="${esc(x.id)}">Faire le bulletin</button><button class="btn g s" data-esal="${esc(x.id)}">Modifier</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty"><strong>Aucun salarié</strong>Crée la fiche de ton salarié pour générer ses bulletins de paie.</div>';
  const T=TX();$('#tauxInfo').textContent='Taux de cotisations à jour au '+frDate(T.maj)+' · SMIC '+eur(T.smicH)+' de l\'heure · plafond de la Sécurité sociale '+eur(T.pmss)+' par mois.';
}
function salForm(x){
  const n=!x;x=x||{heures:TX().heuresMois,pas:0};
  const F=[['nom','Nom et prénom','text'],['emploi','Emploi','text'],['classification','Classification / coefficient','text'],['entree','Date d\'entrée','date'],['sortie','Date de sortie','date'],['contrat','Type de contrat','sel:CDI|CDI à temps partiel|CDD|CDD à temps partiel|Apprentissage|Contrat de professionnalisation|Stage|Intérim|Mise à disposition'],['statut','Statut','sel:noncadre=Non-cadre (ouvrier, employé, ETAM)|cadre=Cadre'],['sexe','Sexe','sel:|Femme|Homme'],['naissance','Date de naissance','date'],['nationalite','Nationalité','text'],['titreType','Salarié étranger hors UE : type de titre de travail','text'],['titreNum','Numéro du titre de travail','text'],['suivi','Suivi médical','sel:vip=Suivi classique (VIP)|vipa=Suivi adapté (nuit, handicap, moins de 18 ans…)|sir=Suivi renforcé (poste à risque)'],['secu','N° de Sécurité sociale','text'],['salaireBase','Salaire de base mensuel brut (€)','dec'],['heures','Heures par mois','dec'],['pas','Taux d\'impôt à la source (%) donné par les impôts','dec'],['mutuelleSal','Mutuelle part salarié (€/mois)','dec'],['mutuellePat','Mutuelle part employeur (€/mois)','dec'],['prevSalPct','Prévoyance part salarié (% du brut)','dec'],['prevPatPct','Prévoyance part employeur (% du brut)','dec'],['prevSal','Prévoyance part salarié en plus (€/mois)','dec'],['prevPat','Prévoyance part employeur en plus (€/mois)','dec']];
  open(`<h2>${n?'Nouveau salarié':esc(x.nom)}</h2><form id="fSal"><div class="g2">${F.map(([k,l,t])=>t.startsWith('sel:')?`<label>${l}<select id="s_${k}">${t.slice(4).split('|').map(o=>{const[v,lab]=o.includes('=')?o.split('='):[o,o];return`<option value="${esc(v)}"${String(x[k]??'')===v?' selected':''}>${esc(lab||'—')}</option>`}).join('')}</select></label>`:`<label>${l}<input id="s_${k}" ${t==='date'?'type="date"':t==='dec'?'inputmode="decimal"':''} value="${esc(x[k]??'')}"${k==='nom'?' required':''}></label>`).join('')}</div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">${n?'Créer':'Enregistrer'}</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="del">Supprimer</button>'}</div></form>`);
  $('#cx').onclick=close;delBtn('salaries',x.id,'Salarié supprimé');
  $('#fSal').addEventListener('submit',async e=>{e.preventDefault();const b={};F.forEach(([k,,t])=>{const v=$('#s_'+k).value.trim();b[k]=t==='dec'?num(v):v});if(!b.heures)b.heures=TX().heuresMois;
    if(b.salaireBase&&b.heures&&b.salaireBase/b.heures*TX().heuresMois/TX().heuresMois<TX().smicH-0.005)toast('Attention : salaire horaire sous le SMIC ('+eur(TX().smicH)+')');
    if(n&&!num(b.prevSalPct)&&!num(b.prevPatPct)){const r=b.statut==='cadre'?S.cfg.prevCa:S.cfg.prevNc;if(r){b.prevSalPct=r[0];b.prevPatPct=r[1]}}
    const{id:_i,...old}=x;if(await safe(()=>n?db.collection('salaries').add(b):db.doc('salaries/'+x.id).set({...old,...b}))){close();toast(n?'Salarié créé':'Fiche enregistrée')}});
}
function bulForm(sal){
  const m0=today().slice(0,7);let v={mois:m0,hs25:0,hs50:0,prime:0,absence:0,datePaie:endOfMonth(m0)};
  open(`<h2>Bulletin de paie · ${esc(sal.nom)}</h2><div class="g3"><label>Mois<input id="b2_m" type="month" value="${m0}"></label><label>Heures sup à 25 %<input id="b2_h25" inputmode="decimal" value="0"></label><label>Heures sup à 50 %<input id="b2_h50" inputmode="decimal" value="0"></label><label>Prime (€ brut)<input id="b2_pr" inputmode="decimal" value="0"></label><label>Retenue absence (€)<input id="b2_ab" inputmode="decimal" value="0"></label><label>Date de paiement<input id="b2_dp" type="date" value="${endOfMonth(m0)}"></label></div>
  <div id="b2_prev"></div><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px"><button class="btn" id="b2_ok">Enregistrer et télécharger le bulletin</button><button class="btn g" id="cx">Annuler</button></div>`);
  const draw=()=>{v={mois:$('#b2_m').value,hs25:num($('#b2_h25').value),hs50:num($('#b2_h50').value),prime:num($('#b2_pr').value),absence:num($('#b2_ab').value),datePaie:$('#b2_dp').value};const B=calcBulletin(sal,v);
    $('#b2_prev').innerHTML=`<div class="scroll" style="max-height:48vh;overflow:auto;margin-top:8px"><table><thead><tr><th>Élément</th><th class="r">Base</th><th class="r">Taux sal.</th><th class="r">Part salarié</th><th class="r">Taux empl.</th><th class="r">Part employeur</th></tr></thead><tbody><tr><td><b>Salaire brut</b></td><td></td><td></td><td class="r"><b>${esc(eur(B.brut))}</b></td><td></td><td></td></tr>${B.lignes.map(l=>`<tr><td>${esc(l.lab)}</td><td class="r">${l.base!=null?esc(eur(l.base)):''}</td><td class="r">${l.ts!=null&&l.s?esc(String(l.ts).replace('.',','))+' %':''}</td><td class="r">${l.s?esc(eur(-l.s)):''}</td><td class="r">${l.tp!=null&&l.p?esc(String(l.tp).replace('.',','))+' %':''}</td><td class="r">${l.p?esc(eur(l.p)):''}</td></tr>`).join('')}
    <tr class="q"><td>Total des cotisations</td><td></td><td></td><td class="r">${esc(eur(-B.cotSal))}</td><td></td><td class="r">${esc(eur(B.cotPat))}</td></tr>
    <tr><td>Montant net social</td><td></td><td></td><td class="r">${esc(eur(B.netSocial))}</td><td></td><td></td></tr><tr><td>Net à payer avant impôt</td><td></td><td></td><td class="r">${esc(eur(B.netAvant))}</td><td></td><td></td></tr><tr><td>Net imposable</td><td></td><td></td><td class="r">${esc(eur(B.netImp))}</td><td></td><td></td></tr><tr><td>Impôt sur le revenu prélevé à la source (base ${esc(eur(B.netImp))}, taux ${esc(String(B.pasT).replace('.',','))} %)</td><td></td><td></td><td class="r">${esc(eur(-B.pas))}</td><td></td><td></td></tr>
    <tr class="q"><td><b>Net payé au salarié</b></td><td></td><td></td><td class="r"><b>${esc(eur(B.net))}</b></td><td>Coût employeur</td><td class="r"><b>${esc(eur(B.cout))}</b></td></tr></tbody></table></div>`};
  draw();['#b2_m','#b2_h25','#b2_h50','#b2_pr','#b2_ab','#b2_dp'].forEach(i=>$(i).addEventListener('input',draw));$('#b2_m').addEventListener('change',()=>{$('#b2_dp').value=endOfMonth($('#b2_m').value);draw()});
  $('#cx').onclick=close;
  $('#b2_ok').onclick=async()=>{const B=calcBulletin(sal,v);if(S.pay.some(p=>p.salId===sal.id&&p.mois===v.mois)&&!$('#b2_ok').dataset.c){$('#b2_ok').dataset.c=1;$('#b2_ok').textContent='Ce mois existe déjà : remplacer ?';return}
    const old=S.pay.find(p=>p.salId===sal.id&&p.mois===v.mois);const body={mois:v.mois,salarie:sal.nom,salId:sal.id,brut:B.brut,net:B.net,pas:B.pas,cotSal:B.cotSal,cotPat:B.cotPat,genere:true,datePaie:v.datePaie,variables:v,detail:B,tauxMaj:TX().maj};
    if(!await safe(()=>old?db.doc('paie/'+old.id).set(body):db.collection('paie').add(body)))return;close();bulletinPdf(sal,v,B);toast('Bulletin enregistré dans la paie')};
}
function bulletinPdf(sal,v,B){
  if(!window.jspdf){toast('Le générateur PDF n\'a pas chargé, recharge la page');return}
  const P=new window.jspdf.jsPDF({unit:'mm',format:'a4'}),c=S.cfg,E=n=>r2(n).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).replace(/[  ]/g,' ');
  const mo=MOIS[+v.mois.slice(5,7)-1]+' '+v.mois.slice(0,4);
  P.setFont('helvetica','bold');P.setFontSize(15);P.text('BULLETIN DE PAIE',15,16);P.setFontSize(10);P.text('Période : '+mo+' (du 01/'+v.mois.slice(5,7)+' au '+frDate(endOfMonth(v.mois)).slice(0,5)+')',195,16,{align:'right'});P.setFont('helvetica','normal');P.text('Paiement le '+frDate(v.datePaie)+' par virement',195,21,{align:'right'});
  P.setFontSize(8.5);P.setFont('helvetica','bold');P.text('Employeur',15,27);P.text('Salarié',115,27);P.setFont('helvetica','normal');
  [c.nom,[c.adr,c.ville].filter(Boolean).join(' '),c.siret?'SIRET '+c.siret:'',c.naf?'Code APE '+c.naf:'',c.convention?'Convention collective : '+c.convention:'Convention collective : aucune'].filter(Boolean).forEach((l,i)=>P.text(String(l),15,32+i*4));
  [sal.nom,sal.emploi?'Emploi : '+sal.emploi:'',sal.classification?'Classification : '+sal.classification:'',sal.entree?'Entrée le '+frDate(sal.entree):'',sal.secu?'N° SS : '+sal.secu:''].filter(Boolean).forEach((l,i)=>P.text(String(l),115,32+i*4));
  let y=56;const row=(a,b,ts,s,tp,p,bold)=>{P.setFont('helvetica',bold?'bold':'normal');const t=P.splitTextToSize(a,70);P.text(t,15,y);if(b!=null&&b!=='')P.text(String(b),110,y,{align:'right'});if(ts)P.text(ts,128,y,{align:'right'});if(s)P.text(s,150,y,{align:'right'});if(tp)P.text(tp,170,y,{align:'right'});if(p)P.text(p,195,y,{align:'right'});y+=Math.max(4.2,t.length*3.8)};
  P.setFillColor(184,245,208);P.rect(14,y-4,182,6,'F');row('Élément','Base','Taux','Part salarié','Taux','Part employeur',true);y+=1;
  row('Salaire de base ('+String(B.heures).replace('.',',')+' h à '+E(B.tauxH)+' €)',E(B.heures*B.tauxH),'',E(B.base));
  if(B.hs25)row('Heures supplémentaires à 25 % ('+v.hs25+' h)','','',E(B.hs25));if(B.hs50)row('Heures supplémentaires à 50 % ('+v.hs50+' h)','','',E(B.hs50));
  if(B.prime)row('Prime','','',E(B.prime));if(B.abs)row('Absence','','','-'+E(B.abs));
  row('SALAIRE BRUT','','',E(B.brut),'','',true);y+=1;
  let g='';B.lignes.forEach(l=>{if(l.g!==g){g=l.g;P.setFontSize(8);P.setTextColor(90);row(g.toUpperCase());P.setTextColor(0);P.setFontSize(8.5)}row(l.lab,l.base!=null?E(l.base):'',l.ts!=null&&l.s?String(l.ts).replace('.',',')+' %':'',l.s?E(-l.s):'',l.tp!=null&&l.p?String(l.tp).replace('.',',')+' %':'',l.p?E(l.p):'');if(y>270){P.addPage();y=20}});
  y+=1;P.line(15,y-3,195,y-3);row('TOTAL DES COTISATIONS ET CONTRIBUTIONS','','',E(-B.cotSal),'',E(B.cotPat),true);
  y+=2;row('Net à payer avant impôt sur le revenu','','',E(B.netAvant),'','',true);
  row('Impôt sur le revenu prélevé à la source (base '+E(B.netImp)+')','',String(B.pasT).replace('.',',')+' %',E(-B.pas));
  P.setFillColor(184,245,208);P.rect(14,y-4,182,7,'F');P.setFontSize(10.5);row('NET PAYÉ','','',E(B.net)+' EUR','','',true);P.setFontSize(8.5);
  y+=2;row('Montant net social','','',E(B.netSocial));row('Total versé par l\'employeur (coût total)','','','','',E(B.cout));
  const al=B.lignes.filter(l=>l.g==='Exonérations et allègements').reduce((s2,l)=>s2+l.p+l.s,0);if(al)row('Allègements de cotisations','','','','',E(al));
  P.setFontSize(7.5);P.setTextColor(80);y=Math.max(y+6,272);
  P.text(P.splitTextToSize('Dans votre intérêt et pour vous aider à faire valoir vos droits, conservez ce bulletin de paie sans limitation de durée. Rubrique dédiée au bulletin de paie sur le portail www.service-public.fr. Taux de cotisations à jour au '+frDate(TX().maj)+'.',180),15,y);
  save('Bulletin '+sal.nom+' '+v.mois+'.pdf',P.output('arraybuffer'));
}
function tauxForm(){
  const T=TX();open(`<h2>Paramètres de paie</h2><p class="hint">Valeurs officielles en vigueur. Elles sont vérifiées deux fois par mois ; si un taux change, tu reçois les nouvelles valeurs à saisir ici.</p><form id="fTx"><div class="g2">${Object.keys(TAUX_DEF).map(k=>`<label>${esc(TAUX_LAB[k]||k)}<input id="tx_${k}" ${k==='maj'?'type="date"':'inputmode="decimal"'} value="${esc(T[k])}"></label>`).join('')}</div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div><button class="btn g" type="button" id="txReset">Revenir aux valeurs par défaut</button></div></form>`);
  $('#cx').onclick=close;$('#txReset').onclick=async()=>{if(await safe(()=>db.doc('config/taux').set({...TAUX_DEF}))){close();toast('Valeurs par défaut remises')}};
  $('#fTx').addEventListener('submit',async e=>{e.preventDefault();const b={};Object.keys(TAUX_DEF).forEach(k=>{const v=$('#tx_'+k).value.trim();b[k]=k==='maj'?v:num(v)});if(await safe(()=>db.doc('config/taux').set(b))){close();toast('Paramètres de paie enregistrés')}});
}

/* ---------- import de factures de vente ---------- */
function csvRows(text){text=text.replace(/^﻿/,'');const first=text.split(/\r?\n/).find(l=>l.trim())||'';const sep=[';',',','\t'].sort((a,b)=>first.split(b).length-first.split(a).length)[0];
  const rows=[];let row=[],cur='',q=false;for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'){if(text[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}else if(c==='"')q=true;else if(c===sep){row.push(cur);cur=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cur);rows.push(row);row=[];cur=''}else cur+=c}if(cur||row.length){row.push(cur);rows.push(row)}return rows.filter(r=>r.some(c=>c.trim()))}
const toISO=v=>{v=String(v||'').trim();let m=v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);if(m)return(m[3].length===2?'20'+m[3]:m[3])+'-'+pad(m[2])+'-'+pad(m[1]);m=v.match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[0]:''};
const guessRate=(ht,tva)=>{if(!ht)return 20;const r=tva/ht*100;return[20,10,5.5,0].reduce((a,b)=>Math.abs(b-r)<Math.abs(a-r)?b:a)};
function saleDoc(o){const ht=o.ht!=null?r2(o.ht):(o.ttc!=null?r2(o.ttc-(o.tva||0)):0),tva=o.tva!=null?r2(o.tva):(o.ttc!=null?r2(o.ttc-ht):0),ttc=o.ttc!=null?r2(o.ttc):r2(ht+tva);
  return{numero:o.numero,client:o.client||'Client à compléter',clientSiret:o.clientSiret||'',clientTva:'',clientAdr:'',date:o.date||today(),echeance:o.echeance||'',taux:guessRate(ht,tva),lignes:[{desc:'Facture importée'+(o.numero?' n° '+o.numero:''),qte:1,pu:ht,pid:null}],totaux:{ht,tva,ttc},payee:!!o.payee,datePaiement:o.payee?(o.date||''):'',importee:true,...(o.fichier?{fichier:o.fichier}:{})}}
async function importVentes(files){
  files=[...files];if(!files.length)return;let ok=0,skip=0,bad=0;const have=new Set(S.inv.map(f=>f.numero));
  const save=async d=>{if(!d.numero)d.numero='IMP-'+(d.date||today()).replace(/-/g,'')+'-'+Math.random().toString(36).slice(2,6).toUpperCase();if(have.has(d.numero)){skip++;return}have.add(d.numero);if(await safe(()=>db.collection('factures').add(d))){ok++;upsertClient(d)}};
  for(const f of files){
    if(/\.csv$/i.test(f.name)||f.type==='text/csv'){const rows=csvRows(await f.text());const hi=rows.findIndex(r=>r.some(c=>/fact|num|n°/i.test(c))&&r.some(c=>/ttc|total|montant|ht/i.test(c)));if(hi<0){bad++;continue}
      const H=rows[hi].map(c=>c.trim().toLowerCase());const col=re=>H.findIndex(h=>re.test(h));const cN=col(/n°|num|facture/),cD=col(/^date|date (de )?facture|émission|emission/),cC=col(/client|raison|nom/),cH=col(/\bht\b|hors/),cT=col(/tva/),cTT=(()=>{const i=col(/ttc/);return i>=0?i:H.findIndex(h=>/total|montant/.test(h)&&!/\bht\b|hors|tva/.test(h))})(),cE=col(/[ée]ch[ée]ance/),cP=col(/pay[ée]|r[ée]gl|statut/);
      for(const r of rows.slice(hi+1)){const g=i=>i>=0?(r[i]||'').trim():'';const ttc=cTT>=0&&g(cTT)?num(g(cTT)):null,ht=cH>=0&&g(cH)?num(g(cH)):null,tva=cT>=0&&g(cT)?num(g(cT)):null;if(ttc==null&&ht==null)continue;
        await save(saleDoc({numero:g(cN),date:toISO(g(cD)),client:g(cC),ht,tva,ttc,echeance:toISO(g(cE)),payee:/oui|pay|r[ée]gl|yes|true|1/i.test(g(cP))}))}continue}
    if(!assets){bad++;continue}
    let up;try{up=await assets.upload(!window.__VPS&&/\.xml$/i.test(f.name)?new File([await f.text()],f.name.replace(/\.xml$/i,'.txt'),{type:'text/plain'}):f)}catch(e){bad++;continue}
    const fichier={id:up.id,name:f.name};let e=null;
    if(/xml/i.test(f.type)||/\.xml$/i.test(f.name))e=parseEInvoice(await f.text());else if(/\.pdf$/i.test(f.name)||/pdf/.test(f.type)){const x=await pdfEmbeddedXml(await f.arrayBuffer());if(x)e=parseEInvoice(x)}
    if(e){await save(saleDoc({numero:e.numero,date:e.date,echeance:e.echeance,client:e.client,clientSiret:String(e.clientSiren||'').replace(/\D/g,''),ht:e.ht,tva:e.tva,ttc:e.ttc,fichier}));continue}
    const r=await readPiece({fileId:up.id,name:f.name,mime:f.type},f);
    if(r.status==='lue')await save(saleDoc({numero:r.numero,date:r.date,ht:r.ht,tva:r.tva,ttc:r.ttc,fichier}));
    else await save(saleDoc({numero:'',date:r.date||today(),ht:0,tva:0,ttc:0,fichier,client:'À compléter (montant non lu)'}));
  }
  toast(`${ok} facture${ok>1?'s':''} importée${ok>1?'s':''}${skip?' · '+skip+' déjà présente'+(skip>1?'s':''):''}${bad?' · '+bad+' fichier'+(bad>1?'s':'')+' non reconnu'+(bad>1?'s':''):''}. Vérifie le client et les montants.`);
}
$('#impVentes').addEventListener('change',e=>{const f=[...e.target.files];e.target.value='';importVentes(f)});

/* ---------- Qonto ---------- */
const ago=iso=>{const m=Math.round((Date.now()-new Date(iso))/60000);return m<1?'à l\'instant':m<60?'il y a '+m+' min':m<1440?'il y a '+Math.round(m/60)+' h':'le '+frDate(iso.slice(0,10))};
async function qontoStatus(){if(!window.__VPS)return;try{const r=await fetch('/api/qonto',{credentials:'same-origin'});const j=await r.json();const st=$('#qStatus'),bt=$('#qSync');
  if(!j.configure){st.innerHTML='Pas encore connectée. Dans Qonto : <b>Paramètres › Intégrations et partenariats › Clé API</b>, puis ajoute <b>QONTO_LOGIN</b> et <b>QONTO_SECRET_KEY</b> dans les variables de Coolify et redéploie. Tes paiements, justificatifs et factures fournisseurs arriveront alors tout seuls.';bt.hidden=true;return}
  bt.hidden=false;bt.disabled=!!j.enCours;bt.textContent=j.enCours?'Synchronisation…':'Synchroniser maintenant';
  const d=j.dernier;st.textContent=j.error?'Erreur : '+j.error:j.lastSync?`Connectée · synchronisée ${ago(j.lastSync)}${(j.comptes||[]).length?' · '+j.comptes.map(c=>c.nom+(c.solde!=null?' : '+eur(c.solde):'')).join(' · '):''}${d?` · dernière synchro : ${d.nouvelles} nouvelle(s) opération(s), ${d.justificatifs} justificatif(s), ${d.factures} facture(s) fournisseur`:''}. Synchronisation automatique toutes les 30 minutes.`:'Connectée · première synchronisation en cours…';
  if(j.enCours)setTimeout(qontoStatus,4000)}catch(e){}}
$('#qSync').onclick=async()=>{const bt=$('#qSync');bt.disabled=true;bt.textContent='Synchronisation…';try{const r=await fetch('/api/qonto/sync',{method:'POST',credentials:'same-origin',headers:{'x-compta':'1'}});const j=await r.json();toast(j.ok?`Qonto : ${j.nouvelles} nouvelle(s) opération(s), ${j.justificatifs} justificatif(s), ${j.factures} facture(s) fournisseur${j.erreurs&&j.erreurs.length?' · '+j.erreurs.length+' erreur(s)':''}`:'Qonto : '+j.error);if(window.__refresh)window.__refresh()}catch(e){toast('Qonto injoignable')}qontoStatus()};
setTimeout(qontoStatus,800);setInterval(qontoStatus,120000);

/* ---------- events ---------- */
