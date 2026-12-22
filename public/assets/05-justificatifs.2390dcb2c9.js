/* ---------- justificatifs : lecture des factures, rapprochement, contrôles (règles fixes, sans IA) ---------- */
async function pdfText(buf){const lib=await loadPdfJs();const doc=await lib.getDocument({data:buf}).promise;let t='';for(let i=1;i<=Math.min(doc.numPages,6);i++){const pg=await doc.getPage(i);const tc=await pg.getTextContent();const rows=[];tc.items.forEach(it=>{const s=it.str.trim();if(!s)return;const y=Math.round(it.transform[5]);let r=rows.find(r=>Math.abs(r.y-y)<=3);if(!r){r={y,items:[]};rows.push(r)}r.items.push({s,x:it.transform[4]})});rows.sort((a,b)=>b.y-a.y).forEach(r=>{t+=r.items.sort((a,b)=>a.x-b.x).map(i=>i.s).join(' ')+'\n'})}return t}
function regexRead(txt){
  txt=txt.replace(/(\d)\s*[,.]\s*(\d{2})\b/g,'$1,$2').replace(/€/g,' €');
  const N=s=>num(String(s).replace(/\s/g,''));const lines=txt.split('\n').map(l=>l.trim()).filter(Boolean);
  const find=re=>{let m,last=null;const g=new RegExp(re.source,'gi');while((m=g.exec(txt)))last=m;return last};
  const AM='(\\d{1,3}(?:[ .\\u00a0\\u202f]?\\d{3})*,\\d{2})';
  const cand=re=>[...txt.matchAll(new RegExp(re.source+'[^\\d\\n]{0,30}'+AM,'gi'))].map(m=>N(m[1])).filter(v=>v>0);
  const strong=cand(/(?:total\s*ttc|net\s*[àa]\s*payer|montant\s*ttc|total\s*[àa]\s*payer|[àa]\s*payer|montant\s*d[uû]|total\s*eur|carte\s*bancaire|\bcb\b)/),weak=cand(/total/);
  const htM=find(new RegExp('(?:total\\s*ht|montant\\s*ht|sous[- ]total|base\\s*ht)[^\\d\\n]{0,30}'+AM));
  const tvaM=find(new RegExp('(?:total\\s*tva|montant\\s*tva|dont\\s*tva)[^\\d\\n]{0,25}'+AM))||find(new RegExp('(?<!taux\\s{0,3})tva\\s*(?:20|20,0+)?\\s*%?[^\\d\\n]{0,12}'+AM));
  const dM=txt.match(/\b(\d{2})[\/.-](\d{2})[\/.-]\s?(\d{4})\b/)||txt.match(/\b(\d{2})[\/.-](\d{2})[\/.:\s-]{1,3}(\d{4})\b/)||txt.match(/\b(\d{2})[\/.-](\d{2})[\/.-](\d{2})\b/);const nM=txt.match(/(?:facture|invoice|n°\s*facture|ticket)\s*(?:n°|no|#|:)?\s*([A-Z0-9][A-Z0-9\-\/]{2,})/i);
  let tva0=tvaM?N(tvaM[1]):null,tab=null;
  for(let k=0;k<lines.length-1&&!tab;k++)if(/tva/i.test(lines[k])&&/ttc/i.test(lines[k])){const v=[...lines[k+1].matchAll(new RegExp(AM,'g'))].map(m=>N(m[1]));if(v.length>=3)tab={ht:v[v.length-3],tva:v[v.length-2],ttc:v[v.length-1]};else if(v.length===2)tab={tva:v[0],ttc:v[1]}}
  if(tva0!=null&&/exon[ée]r|tva\s*non\s*applicable|art(icle)?\.?\s*293\s*b/i.test(txt)&&!/total\s*tva[^\d\n]{0,25}[1-9]/i.test(txt))tva0=0;
  if(tab&&(tva0==null||Math.abs(tab.ttc*0.2/1.2-tab.tva)<0.05))tva0=tab.tva;const fits=v=>tva0>0&&[0.2,0.1,0.055].some(r=>Math.abs(v*r/(1+r)-tva0)<0.03);
  const all0=[...txt.matchAll(new RegExp(AM,'g'))].map(m=>N(m[1])).filter(v=>v>0&&v<1e6);
  const all=all0;
  let ttcV=(tab&&fits(tab.ttc)?tab.ttc:null)??[...strong,...weak].find(fits)??all0.find(fits)??(strong.length?strong[strong.length-1]:weak.length?Math.max(...weak):null);
  const ttc=ttcV,tva=tva0,ht=htM?N(htM[1]):(ttc!=null&&tva!=null?r2(ttc-tva):null);
  const y=dM?(dM[3].length===2?'20'+dM[3]:dM[3]):'';
  return{sens:'achat',fournisseur:(lines.map(l=>l.split(/\s+(?:facture|invoice|date|n°|no\.|devis|document)\b/i)[0].trim()).find(l=>(l.match(/[a-zà-ÿ]/gi)||[]).length>=3&&!/(\brue\b|avenue|\bbd\b|boulevard|chemin|cedex|\b\d{5}\b|siret|siren|t[ée]l|tva|client|commande|www|@|d[ée]signation|montant|quantit|prix|total|article|page|date|facture|document|ticket|bienvenue|merci)/i.test(l)&&(l.replace(/[^0-9]/g,'').length<l.length/4))||'').replace(/[^\wÀ-ÿ&' .-]/g,'').trim().slice(0,60),numero:nM?nM[1]:'',date:dM?y+'-'+dM[2]+'-'+dM[1]:'',ht,tva:tva??0,ttc,guess:all.length?Math.max(...all):null,montants:[...new Set(all)].slice(0,60),devise:'EUR',description:'',categorie:'',fiable:false};
}
async function ocrText(p){const r=await fetch('/api/ocr/'+encodeURIComponent(p.fileId),{credentials:'same-origin',headers:{'x-compta':'1'}});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.message||'lecture impossible');return j.text||''}
/* factures électroniques : XML UBL, XML CII et Factur-X (XML caché dans le PDF) */
function parseEInvoice(xmlText){
  let d;try{d=new DOMParser().parseFromString(xmlText,'application/xml')}catch(e){return null}
  if(!d||d.getElementsByTagName('parsererror').length)return null;
  const all=(n,root=d)=>[...root.getElementsByTagNameNS('*',n)];const one=(n,root=d)=>all(n,root)[0]||null;const tx=e=>e?e.textContent.trim():'';
  const within=(path,root=d)=>{if(!root)return null;let cur=[root];for(const n of path){cur=cur.flatMap(c=>[...c.children].filter(x=>x.localName===n));if(!cur.length)return null}return cur[0]};
  const n=v=>{const x=parseFloat(String(v).replace(',','.'));return isFinite(x)?r2(x):null};
  const d8=v=>{v=String(v||'').trim();return/^\d{8}$/.test(v)?v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8):/^\d{4}-\d{2}-\d{2}/.test(v)?v.slice(0,10):''};
  const root=d.documentElement.localName;let o=null;
  if(root==='CrossIndustryInvoice'){
    const sum=one('SpecifiedTradeSettlementHeaderMonetarySummation');const seller=one('SellerTradeParty'),buyer=one('BuyerTradeParty');
    const taxes=sum?all('TaxTotalAmount',sum):[];const cur=tx(one('InvoiceCurrencyCode'))||'EUR';const tax=taxes.find(t=>!t.getAttribute('currencyID')||t.getAttribute('currencyID')===cur)||taxes[0];
    o={format:'CII',numero:tx(within(['ExchangedDocument','ID'],d.documentElement)),type:tx(within(['ExchangedDocument','TypeCode'],d.documentElement)),date:d8(tx(one('DateTimeString',one('IssueDateTime')||d))),
      echeance:d8(tx(one('DateTimeString',one('DueDateDateTime')||d.createElement('x')))),fournisseur:tx(within(['Name'],seller)),siren:tx(one('ID',one('SpecifiedLegalOrganization',seller||d)||d.createElement('x'))),
      client:tx(within(['Name'],buyer)),clientSiren:tx(one('ID',one('SpecifiedLegalOrganization',buyer||d)||d.createElement('x'))),ht:n(tx(one('TaxBasisTotalAmount',sum||d))),tva:n(tx(tax)),ttc:n(tx(one('GrandTotalAmount',sum||d))),devise:cur};
  }else if(root==='Invoice'||root==='CreditNote'){
    const top=d.documentElement;const kid=(n,r=top)=>[...r.children].find(x=>x.localName===n)||null;
    const sup=within(['AccountingSupplierParty','Party'],top),cus=within(['AccountingCustomerParty','Party'],top),mon=kid('LegalMonetaryTotal'),taxT=kid('TaxTotal');
    const name=pa=>pa?tx(within(['PartyLegalEntity','RegistrationName'],pa)||within(['PartyName','Name'],pa)):'';
    o={format:'UBL',numero:tx(kid('ID')),type:root==='CreditNote'?'381':tx(kid('InvoiceTypeCode')),date:d8(tx(kid('IssueDate'))),echeance:d8(tx(kid('DueDate'))),fournisseur:name(sup),siren:sup?tx(within(['PartyLegalEntity','CompanyID'],sup)):'',client:name(cus),clientSiren:cus?tx(within(['PartyLegalEntity','CompanyID'],cus)):'',
      ht:mon?n(tx(kid('TaxExclusiveAmount',mon))):null,tva:taxT?n(tx(kid('TaxAmount',taxT))):null,ttc:mon?n(tx(kid('TaxInclusiveAmount',mon))??tx(kid('PayableAmount',mon))):null,devise:tx(kid('DocumentCurrencyCode'))||'EUR'};
  }
  if(!o||o.ttc==null)return null;
  const me=String(S.cfg.siret||'').replace(/\D/g,'').slice(0,9),sir=v=>String(v||'').replace(/\D/g,'').slice(-9);
  o.sens=me&&sir(o.siren)===me?'vente':'achat';if(o.type==='381')o.sens=o.sens==='vente'?'vente':'avoir';
  if(o.tva==null)o.tva=o.ht!=null?r2(o.ttc-o.ht):0;if(o.ht==null)o.ht=r2(o.ttc-o.tva);
  return o;
}
async function inflate(u8){try{const ds=new DecompressionStream('deflate');const w=ds.writable.getWriter();w.write(u8).catch(()=>{});w.close().catch(()=>{});return new Uint8Array(await new Response(ds.readable).arrayBuffer())}catch(e){return null}}
async function rawPdfXml(buf){
  const u8=new Uint8Array(buf);const s=new TextDecoder('latin1').decode(u8);const isX=t=>/CrossIndustryInvoice|urn:oasis:names:specification:ubl:schema:xsd:(Invoice|CreditNote)/.test(t);
  if(isX(s)){const m=s.match(/<\?xml[\s\S]*?<\/(?:\w+:)?(?:CrossIndustryInvoice|Invoice|CreditNote)>/);if(m)return m[0]}
  const re=/stream\r?\n/g;let m,n=0;
  while((m=re.exec(s))&&n<300){n++;const st=m.index+m[0].length;const en=s.indexOf('endstream',st);if(en<0)break;if(en-st>4e6)continue;
    const hdr=s.slice(Math.max(0,m.index-400),m.index);if(!/FlateDecode/.test(hdr))continue;
    const out=await inflate(u8.subarray(st,en));if(!out)continue;const t=new TextDecoder('utf-8').decode(out);if(isX(t))return t}
  return null}
async function pdfEmbeddedXml(buf){
  try{const lib=await loadPdfJs();const doc=await lib.getDocument({data:buf.slice(0)}).promise;if(doc.getAttachments){let at=await doc.getAttachments();if(at){const L=at instanceof Map?[...at.values()]:Object.values(at);const a=L.find(x=>/\.xml$/i.test(x.filename||x.rawFilename||''));if(a&&a.content)return new TextDecoder('utf-8').decode(a.content)}}}catch(e){}
  return rawPdfXml(buf)}
const fromEInvoice=(e,how)=>({status:'lue',err:'',sens:e.sens,fournisseur:String(e.sens==='vente'?e.client:e.fournisseur).slice(0,80),numero:String(e.numero||'').slice(0,40),date:e.date,echeance:e.echeance||'',ht:e.ht,tva:e.tva,ttc:e.ttc,description:'Facture électronique '+e.format,categorie:'',fiable:true,par:how,texte:(e.fournisseur+' '+e.client+' '+e.numero).toLowerCase(),montants:[e.ttc,e.ht].filter(v=>v!=null)});
async function readPiece(p,file){
  const isXml=/xml/i.test(p.mime||'')||/\.xml$/i.test(p.name);
  if(isXml){try{const t=file?await file.text():await (await fetch('/_blob/'+encodeURIComponent(p.fileId))).text();const e=parseEInvoice(t);if(e)return fromEInvoice(e,'facture électronique (XML '+e.format+')')}catch(e){}return{status:'a_saisir',err:'XML non reconnu (ni UBL, ni CII)'}}
  if(/pdf/i.test(p.mime||'')||/\.pdf$/i.test(p.name)){try{const buf=file?await file.arrayBuffer():await (await fetch('/_blob/'+encodeURIComponent(p.fileId))).arrayBuffer();const x=await pdfEmbeddedXml(buf);const e=x&&parseEInvoice(x);if(e)return fromEInvoice(e,'Factur-X (XML dans le PDF)')}catch(e){}}
  const r=await readPieceText(p,file);
  if(IA.on&&(r.status!=='lue'||!matchBank({...p,...r}))){const a=await iaRead(p).catch(e=>({err:e.message}));if(a&&!a.err)return a;if(r.status!=='lue'&&a&&a.err)r.err=r.err+' · IA : '+a.err}
  return r;
}
const IA={on:false};
async function iaRead(p){const r=await fetch('/api/ia/lire',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','x-compta':'1'},body:JSON.stringify({fileId:p.fileId})});const o=await r.json().catch(()=>({}));if(!r.ok)throw new Error(o.message||'IA indisponible');
  const ttc=o.ttc!=null?r2(num(o.ttc)):null,tva=o.tva!=null?r2(num(o.tva)):0;
  return{status:ttc!=null?'lue':'a_saisir',err:ttc!=null?'':'Montant non trouvé par l\'IA',sens:o.sens==='vente'?'vente':'achat',fournisseur:String(o.fournisseur||'').slice(0,80),numero:String(o.numero||'').slice(0,40),date:/^\d{4}-\d{2}-\d{2}$/.test(o.date||'')?o.date:'',ht:o.ht!=null?r2(num(o.ht)):(ttc!=null?r2(ttc-tva):null),tva,ttc,categorie:CATS[o.categorie]?o.categorie:'',fiable:o.confiance==='haute',par:'IA (Claude)',iaPaiement:o.paiement_id||null,texte:String((o.fournisseur||'')+' '+(o.numero||'')).toLowerCase(),montants:ttc!=null?[ttc]:[]}}
if(window.__VPS)fetch('/api/ia',{credentials:'same-origin'}).then(r=>r.json()).then(j=>{IA.on=!!j.configure;renderPieces()}).catch(()=>{});
async function readPieceText(p,file){
  const isPdf=/pdf/i.test(p.mime||'')||/\.pdf$/i.test(p.name);let txt='',how='lecture du PDF';
  try{if(isPdf){let buf=null;if(file)buf=await file.arrayBuffer();else{const r=await fetch('/_blob/'+encodeURIComponent(p.fileId));if(r.ok)buf=await r.arrayBuffer()}if(buf)txt=await pdfText(buf)}}catch(e){}
  if(!txt.trim()){
    if(!window.__VPS)return{status:'a_saisir',err:isPdf?'PDF scanné : tape le montant':'Photo : tape le montant'};
    try{txt=await ocrText(p);how=isPdf?'lecture du scan':'lecture de la photo'}catch(e){return{status:'a_saisir',err:e.message+' : tape le montant'}}
  }
  const data=txt.trim()?regexRead(txt):null;
  if(!data)return{status:'a_saisir',err:'Texte illisible : tape le montant'};
  const extra={texte:txt.toLowerCase().replace(/\s+/g,' ').slice(0,4000),montants:data.montants||[]};
  if(data.ttc==null)return{status:'a_saisir',err:'Montant non trouvé : tape-le',fournisseur:data.fournisseur,numero:data.numero,date:data.date,ttcGuess:data.guess??null,...extra};
  const ttc=r2(num(data.ttc)),tva=r2(num(data.tva)),ht=data.ht==null?r2(ttc-tva):r2(num(data.ht));
  return{status:'lue',err:'',sens:'achat',fournisseur:String(data.fournisseur||'').slice(0,80),numero:String(data.numero||'').slice(0,40),date:data.date||'',ht,tva,ttc,description:'',categorie:'',fiable:false,par:how,...extra};
}
const daysBetween=(a,b)=>Math.round((new Date(a)-new Date(b))/864e5);
function bankJustified(b){if(b.justif)return true;if(!b.lien)return false;if(b.lien.type==='inv')return true;if(b.lien.type==='buy'){const a=S.buy.find(x=>x.id===b.lien.id);return!!(a&&a.justif)}return['interne','perso','salaire','social','impots','frais'].includes(b.lien.id)}
const needsJustif=b=>num(b.montant)<0&&!(b.lien&&b.lien.type==='other'&&(['interne','perso','salaire','social','impots','frais'].includes(b.lien.id)||(CATS[b.lien.id]&&/^(1|4[2-5]|58|63|64|66|69)/.test(CATS[b.lien.id][1]))));
const GENERIC=new Set(['adeo','sas','sarl','sa','france','paiement','carte','prlv','sepa','vir','virement','recu','emis','the','les','des','pour','services','service','eur','www','com','cb']);
function scoreBank(p,b){
  const amt=r2(-num(b.montant));const tx=(p.texte||'')+' '+String(p.fournisseur||'').toLowerCase();let s=0,why=[];
  if(p.ttc&&Math.abs(amt-p.ttc)<0.011){s+=100;why.push('même montant')}
  else if((p.montants||[]).some(v=>Math.abs(v-amt)<0.011)){s+=60;why.push('montant présent sur la facture')}
  else if(num(p.tva)>0&&[0.2,0.1,0.055].some(r=>Math.abs(amt*r/(1+r)-num(p.tva))<0.03)){s+=45;why.push('montant cohérent avec la TVA')}
  else return null;
  const words=keyOf(b.libelle).split(' ').filter(w=>w.length>3&&!GENERIC.has(w));
  const txs=tx.replace(/\s+/g,'');if(words.some(w=>tx.includes(w)||txs.includes(w))){s+=40;why.push('fournisseur reconnu')}
  else if(p.texte){const L=learnedWords(),k=keyOf(b.libelle);if(wordsOf(p.texte).some(w=>L[w]===k)){s+=35;why.push('déjà vu chez ce fournisseur')}}
  if(p.date){const d=daysBetween(b.date,p.date);if(d<-7||d>60)return null;s+=20-Math.min(20,Math.abs(d)/2)}
  return{b,s,why};
}
const STOP=new Set('total ttc tva montant payer facture ticket carte bancaire merci visite euros vente client caisse date heure magasin numero adresse france paris rue avenue boulevard siret siren capital code points fidelite solde ancien nouveau remise promo quantite prix article articles taux exonere sous reglement paiement commande livraison votre notre vous nous cette page document conserver avec pour dans sans plus www http https mail email tel telephone fax service compte acquis retrouvez informations espace mon toutes'.split(' '));
const wordsOf=t=>[...new Set(String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').match(/[a-z]{4,}/g)||[])].filter(w=>!STOP.has(w));
function learnedWords(){const by={};S.pieces.filter(p=>p.bankId&&p.texte).forEach(p=>{const b=S.bank.find(x=>x.id===p.bankId);if(!b)return;const k=keyOf(b.libelle);if(!k)return;wordsOf(p.texte).forEach(w=>{(by[w]=by[w]||new Set()).add(k)})});
  const M={};for(const[w,ks]of Object.entries(by))if(ks.size===1)M[w]=[...ks][0];return M}
function suggestPayments(p,dateFilter){
  const L=learnedWords(),pw=wordsOf((p.texte||'')+' '+(p.fournisseur||'')),pws=pw.join('');const used=new Set(S.pieces.filter(x=>x.bankId&&x.id!==p.id).map(x=>x.bankId));
  const amts=[p.ttc,p.ttcGuess,...(p.montants||[])].filter(v=>v>0);
  return S.bank.filter(b=>num(b.montant)<0&&!used.has(b.id)&&!b.justif).map(b=>{const amt=r2(-num(b.montant));let s=0;const why=[];
    if(p.ttc&&Math.abs(amt-p.ttc)<0.011){s+=100;why.push('même montant')}else if(amts.some(v=>Math.abs(v-amt)<0.011)){s+=60;why.push('montant lu sur l\'image')}else if(num(p.tva)>0&&[0.2,0.1,0.055].some(r=>Math.abs(amt*r/(1+r)-num(p.tva))<0.03)){s+=40;why.push('cohérent avec la TVA lue')}
    const bw=keyOf(b.libelle).split(' ').filter(w=>w.length>3&&!GENERIC.has(w));if(bw.some(w=>pw.includes(w)||pws.includes(w))){s+=45;why.push('nom lu sur l\'image')}
    const k=keyOf(b.libelle),lw=pw.filter(w=>L[w]===k);if(lw.length){s+=35;why.push('« '+lw[0]+' » déjà vu chez ce fournisseur')}
    const dref=dateFilter||p.date;if(dref){const d=Math.abs(daysBetween(b.date,dref));if(d===0){s+=30;why.push('payé le même jour')}else if(d<=3){s+=20;why.push('payé à '+d+' jour'+(d>1?'s':''))}else if(d<=10)s+=8;else if(dateFilter)return null}
    return s>0?{b,s,why}:null}).filter(Boolean).sort((a,b)=>b.s-a.s||a.b.date.localeCompare(b.b.date)).slice(0,10);
}
function matchBank(p,all){
  if(p.sens==='vente')return null;
  const used=new Set(S.pieces.filter(x=>x.bankId&&x.id!==p.id).map(x=>x.bankId));
  const C=S.bank.filter(b=>num(b.montant)<0&&!used.has(b.id)&&!b.justif).map(b=>scoreBank(p,b)).filter(Boolean).sort((a,b)=>b.s-a.s);
  if(all)return C;
  if(!C.length)return null;const best=C[0];
  if(best.s<100)return null;if(C[1]&&C[1].s>=best.s-5&&!(p.ttc&&Math.abs(-num(best.b.montant)-p.ttc)<0.011))return null;
  return best.b;
}
const badName=n=>!n||/document|facture|page|^[^a-zà-ÿ]*$/i.test(n)||(n.replace(/[^0-9]/g,'').length>n.length/3);
async function attachPiece(p,b){
  const amt=r2(-num(b.montant)),u={bankId:b.id};
  if(!p.ttc||Math.abs(p.ttc-amt)>=0.011){u.ttc=amt;u.ht=r2(amt-num(p.tva));u.status='lue';u.err=''}
  if(badName(p.fournisseur))u.fournisseur=b.libelle.replace(/^[A-Z]{2,5}\*/,'').slice(0,60);
  if(!p.date)u.date=b.date;
  Object.assign(p,u);await safe(()=>db.doc('pieces/'+p.id).update(u));
  await safe(()=>db.doc('banque/'+b.id).update({justif:{id:p.fileId,name:p.name,pieceId:p.id}}));
}
async function pieceToAchat(p){
  if(p.achatId)return;const body={type:'france',cat:p.categorie&&p.categorie!=='marchandises'?p.categorie:'',date:p.date||today(),fournisseur:p.fournisseur||p.name,libelle:[p.numero?'Facture '+p.numero:'',p.description].filter(Boolean).join(' · '),ht:num(p.ht),tva:num(p.tva),droits:0,base:0,tvaImport:0,justif:{id:p.fileId,name:p.name},produits:[]};
  const id='a'+p.id.slice(0,18);if(!await safe(()=>db.doc('achats/'+id).set(body)))return;
  await safe(()=>db.doc('pieces/'+p.id).update({achatId:id}));
  if(p.bankId)await safe(()=>db.doc('banque/'+p.bankId).update({lien:{type:'buy',id}}));
}
let reading=0,rereadDone=false;
async function autoReread(){if(rereadDone||!db)return;rereadDone=true;
  const L=S.pieces.filter(p=>!p.bankId&&p.sens!=='vente'&&p.texte==null&&p.fileId).slice(0,30);
  for(const p of L){const r=await readPiece(p);await safe(()=>db.doc('pieces/'+p.id).update(r));const np={...p,...r};const b=matchBank(np);if(b)await attachPiece(np,b)}
  if(L.length)toast(L.length+' ancienne'+(L.length>1?'s':'')+' facture'+(L.length>1?'s':'')+' relue'+(L.length>1?'s':'')+' avec la nouvelle lecture');renderPieces()}
async function addPieces(files,bankId){
  files=[...files].filter(f=>/pdf|image|xml/.test(f.type)||/\.(pdf|jpe?g|png|webp|heic|xml)$/i.test(f.name));
  if(!files.length){toast('Choisis des PDF, des photos ou des factures électroniques XML');return}
  if(!assets){toast('L\'envoi de fichiers n\'est pas disponible dans cette vue');return}
  let done=0,ok=0,matched=0;reading+=files.length;renderPieces();
  const one=async f=>{
    let up;try{up=await assets.upload(!window.__VPS&&/\.xml$/i.test(f.name)?new File([await f.text()],f.name.replace(/\.xml$/i,'.txt'),{type:'text/plain'}):f)}catch(e){toast((e&&e.message)||'Envoi impossible : '+f.name);done++;return}
    const pid='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
    const p={fileId:up.id,name:f.name,mime:f.type||(/\.xml$/i.test(f.name)?'application/xml':''),ajoute:today(),status:'a_lire',bankId:bankId||null};
    await safe(()=>db.doc('pieces/'+pid).set(p));p.id=pid;
    const r=await readPiece(p,f);Object.assign(p,r);await safe(()=>db.doc('pieces/'+pid).update(r));
    const iaB=r.iaPaiement&&S.bank.find(x=>x.id===r.iaPaiement&&!x.justif);
    if(bankId){const b=S.bank.find(x=>x.id===bankId);if(b){await attachPiece(p,b);matched++}}
    else if(iaB){await attachPiece(p,iaB);matched++}
    else{const b=matchBank(p);if(b){await attachPiece(p,b);matched++}}
        if(r.status==='lue')ok++;done++;reading--;toast(`Factures : ${done} / ${files.length} traitées · ${matched} rattachée${matched>1?'s':''} à la banque`);renderPieces();
  };
  const q=[...files];await Promise.all([0,1].map(async()=>{while(q.length)await one(q.shift())}));
  toast(`${ok} facture${ok>1?'s':''} lue${ok>1?'s':''} sur ${files.length} · ${matched} rattachée${matched>1?'s':''} à une ligne de banque`);
}
function checks(){
  const t=today(),C=[];const add=(lvl,txt,go,n)=>{if(n)C.push({lvl,txt,go,n})};
  const exp=S.bank.filter(b=>inYear(b.date)&&needsJustif(b));const miss=exp.filter(b=>!bankJustified(b));
  add('bad',`${miss.length} dépense${miss.length>1?'s':''} sans facture en ${S.Y} (${eur(miss.reduce((s,b)=>s-num(b.montant),0))})`,'pieces',miss.length);
  const unc=S.bank.filter(b=>inYear(b.date)&&!b.lien);add('bad',`${unc.length} ligne${unc.length>1?'s':''} de banque non classée${unc.length>1?'s':''}`,'banque',unc.length);
  const orph=S.pieces.filter(p=>p.status==='lue'&&p.sens!=='vente'&&!p.bankId);add('warn',`${orph.length} facture${orph.length>1?'s':''} reçue${orph.length>1?'s':''} sans paiement trouvé dans la banque`,'pieces',orph.length);
  const err=S.pieces.filter(p=>p.status==='erreur'||p.status==='a_saisir');add('warn',`${err.length} document${err.length>1?'s':''} dont il faut taper le montant`,'pieces',err.length);
  const linkedBuy=new Set(S.bank.filter(b=>b.lien&&b.lien.type==='buy').map(b=>b.lien.id));const unpaidBuy=S.buy.filter(a=>inYear(a.date)&&!linkedBuy.has(a.id)&&daysBetween(t,a.date)>30);add('warn',`${unpaidBuy.length} achat${unpaidBuy.length>1?'s':''} saisi${unpaidBuy.length>1?'s':''} sans paiement relié en banque depuis plus de 30 jours`,'achats',unpaidBuy.length);
  const linkedInv=new Set(S.bank.filter(b=>b.lien&&b.lien.type==='inv').map(b=>b.lien.id));const paidNoBank=S.inv.filter(f=>f.payee&&!linkedInv.has(f.id));add('warn',`${paidNoBank.length} facture${paidNoBank.length>1?'s':''} client marquée${paidNoBank.length>1?'s':''} payée${paidNoBank.length>1?'s':''} sans encaissement retrouvé en banque`,'ventes',paidNoBank.length);
  const late=S.inv.filter(f=>!f.payee&&f.echeance&&f.echeance<t);add('bad',`${late.length} facture${late.length>1?'s':''} client en retard de paiement`,'ventes',late.length);
  const seen={};let dup=0;S.bank.filter(b=>inYear(b.date)).forEach(b=>{const k=b.date+'|'+b.montant+'|'+b.libelle;seen[k]=(seen[k]||0)+1;if(seen[k]===2)dup++});add('warn',`${dup} paiement${dup>1?'s':''} en double possible${dup>1?'s':''} (même jour, même montant, même libellé)`,'banque',dup);
  const pk={};let dupP=0;S.pieces.filter(p=>p.status==='lue'&&p.numero).forEach(p=>{const k=keyOf(p.fournisseur)+'|'+p.numero;pk[k]=(pk[k]||0)+1;if(pk[k]===2)dupP++});add('warn',`${dupP} facture${dupP>1?'s':''} déposée${dupP>1?'s':''} deux fois`,'pieces',dupP);
  const badTva=S.buy.filter(a=>inYear(a.date)&&a.type!=='import'&&num(a.ht)>0&&num(a.tva)>num(a.ht)*0.205);add('warn',`${badTva.length} achat${badTva.length>1?'s':''} avec une TVA supérieure à 20 %`,'achats',badTva.length);
  const noJ=S.buy.filter(a=>inYear(a.date)&&!a.justif);add('warn',`${noJ.length} achat${noJ.length>1?'s':''} saisi${noJ.length>1?'s':''} sans justificatif`,'achats',noJ.length);
  const payNo=S.pay.filter(x=>x.mois&&+x.mois.slice(0,4)===S.Y&&!S.bank.some(b=>num(b.montant)<0&&Math.abs(-num(b.montant)-payT(x).net)<0.011&&b.date.slice(0,7)>=x.mois&&b.date<=addDays(endOfMonth(x.mois),20)));add('warn',`${payNo.length} salaire${payNo.length>1?'s':''} sans virement retrouvé`,'paie',payNo.length);
  const att=resultat(S.Y).att;
  return{C,miss,exp,att};
}
function renderPieces(){
  if(!$('#pcStatus'))return;
  const st=window.__VPS?'Les PDF et les photos sont lus automatiquement par ton serveur (montant, TVA, date, fournisseur) puis rattachés à ta banque.'+(IA.on?' Quand la lecture classique échoue, l\'IA (Claude) prend le relais et compare avec tes paiements.':'')+' Vérifie les montants marqués « à vérifier ».':'Les PDF sont lus automatiquement et rattachés à ta banque. Pour une photo ou un PDF scanné, tape juste le montant.';
  $('#pcStatus').textContent=st+(reading>0?' · '+reading+' en cours de lecture…':'');
  const K=checks();const tot=K.exp.length,ok=tot-K.miss.length,pct=tot?Math.round(ok/tot*100):100;
  $('#pcNum').textContent=pct+' %';$('#pcSub').textContent=`${ok} dépense${ok>1?'s':''} justifiée${ok>1?'s':''} sur ${tot} en ${S.Y} · il manque ${K.miss.length} facture${K.miss.length>1?'s':''} pour ${eur(K.miss.reduce((s,b)=>s-num(b.montant),0))}`;
  $('#pcBar').style.width=pct+'%';
  $('#pcChecks').innerHTML=K.C.length?K.C.map(c=>`<li class="${c.lvl==='bad'?'bad':''}"><a href="#" data-go="${c.go}" style="color:inherit">${esc(c.txt)}</a></li>`).join(''):'<li>Tout concorde : rien à signaler.</li>';
  const M=[...K.miss].sort((a,b)=>num(a.montant)-num(b.montant));
  $('#pcMiss').innerHTML=M.length?`<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Dépense</th><th class="r">Montant</th><th></th></tr></thead><tbody>${M.slice(0,200).map(b=>`<tr><td data-l="Date">${esc(frDate(b.date))}</td><td data-l="Dépense">${esc(b.libelle)}${b.lien?` <span class="tag">${esc(lienLab(b.lien))}</span>`:''}</td><td class="r" data-l="Montant"><b>${esc(eur(num(b.montant)))}</b></td><td class="acts"><label class="btn g s" style="margin:0">Joindre la facture<input type="file" data-jb="${esc(b.id)}" accept="application/pdf,image/*,.xml,application/xml,text/xml" hidden></label></td></tr>`).join('')}</tbody></table></div>${M.length>200?'<p class="hint">Les 200 plus grosses sont affichées.</p>':''}`:'<div class="empty"><strong>Aucune facture ne manque</strong>Toutes les dépenses de l\'année ont leur justificatif.</div>';
  const P=[...S.pieces].sort((a,b)=>(b.date||b.ajoute||'').localeCompare(a.date||a.ajoute||''));
  $('#pcList').innerHTML=P.length?`<div class="scroll"><table class="stack"><thead><tr><th>Document</th><th>Fournisseur</th><th>Date</th><th class="r">TTC</th><th class="r">TVA</th><th>Paiement en banque</th><th></th></tr></thead><tbody>${P.map(p=>{const b=p.bankId&&S.bank.find(x=>x.id===p.bankId);const cand=!b&&p.sens!=='vente'?matchBank(p,true).slice(0,8).map(c=>c.b):[];
    return`<tr><td data-l="Document"><a href="/_blob/${encodeURIComponent(p.fileId)}" target="_blank" rel="noopener">${esc(p.name)}</a>${p.par?`<div style="font-size:12px;color:var(--mut)">lu par ${esc(p.par)}${p.fiable===false?' · à vérifier':''}</div>`:''}</td><td data-l="Fournisseur">${p.status==='a_lire'?'<span class="tag">Lecture…</span>':p.status==='erreur'||p.status==='a_saisir'?`<span class="tag no">${esc(p.err||'À compléter')}</span>`:esc(p.fournisseur)+(p.numero?`<div style="font-size:12px;color:var(--mut)">n° ${esc(p.numero)}</div>`:'')}</td><td data-l="Date">${esc(frDate(p.date))}</td><td class="r" data-l="TTC">${p.ttc==null?'—':esc(eur(p.ttc))}</td><td class="r" data-l="TVA">${p.tva?esc(eur(p.tva)):'—'}</td><td data-l="Paiement">${b?`<span class="tag ok">${esc(frDate(b.date))} · ${esc(b.libelle.slice(0,24))}</span>`:cand.length?`<select data-pb="${esc(p.id)}" style="margin:0;width:auto;max-width:100%"><option value="">Rattacher à…</option>${cand.map(x=>`<option value="${esc(x.id)}">${esc(frDate(x.date)+' · '+x.libelle.slice(0,28))}</option>`).join('')}</select>`:p.sens==='vente'?'<span class="tag">Facture de vente</span>':'<span class="tag no">Non trouvé</span>'}${p.achatId?' <span class="tag ok">Achat créé</span>':''}</td><td class="acts"><button class="btn ${p.status==='a_saisir'?'':'g '}s" data-pedit="${esc(p.id)}">${p.status==='a_saisir'?'Taper le montant':'Corriger'}</button>${p.status==='lue'&&!p.achatId&&p.sens!=='vente'?`<button class="btn g s" data-pach="${esc(p.id)}">Créer l'achat</button>`:''}${p.status!=='a_lire'?`<button class="btn g s" data-pre="${esc(p.id)}">Relire</button>`:''}<button class="btn g s" data-pdel="${esc(p.id)}">Retirer</button></td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty"><strong>Aucune facture déposée</strong>Dépose tes factures d\'achat : elles seront lues et rattachées à ta banque automatiquement.</div>';
}
function pieceForm(p){
  open(`<h2>Corriger : ${esc(p.name)}</h2><p class="hint"><a href="/_blob/${encodeURIComponent(p.fileId)}" target="_blank" rel="noopener">Ouvrir le document</a>${p.texte?'':' · aucun texte lu sur ce document'}${IA.on?' · <button type="button" class="btn g s" id="q_ia">Lire avec l\'IA</button>':''}</p>
  <div class="box" style="margin:0 0 16px;padding:14px"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:end;justify-content:space-between"><h3 style="margin:0">Paiements de ta banque qui correspondent</h3><label style="margin:0">Voir les paiements du<input id="q_fd" type="date" value="${esc(p.date)}" style="width:auto"></label></div><div id="q_sug" style="margin-top:10px"></div></div>
  <form id="fPc"><div class="g2"><label>Fournisseur<input id="q_f" value="${esc(p.fournisseur)}"></label><label>N° de facture<input id="q_n" value="${esc(p.numero)}"></label><label>Date<input id="q_d" type="date" value="${esc(p.date)}"></label><label>Catégorie<select id="q_c"><option value="">—</option>${SHORT.map(k=>[k,CATS[k]]).map(([k,[l]])=>`<option value="${k}"${p.categorie===k?' selected':''}>${esc(l)}</option>`).join('')}</select></label><label>HT<input id="q_h" inputmode="decimal" value="${esc(p.ht??'')}"></label><label>TVA<input id="q_t" inputmode="decimal" value="${esc(p.tva??'')}"></label><label>TTC<input id="q_ttc" inputmode="decimal" value="${esc(p.ttc??'')}" placeholder="${p.ttcGuess?'peut-être '+esc(p.ttcGuess):''}"></label><label>Type<select id="q_s"><option value="achat">Dépense</option><option value="vente"${p.sens==='vente'?' selected':''}>Facture de vente</option><option value="autre"${p.sens==='autre'?' selected':''}>Autre document</option></select></label></div>
  <div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);
  $('#cx').onclick=close;
  let chosen=null;
  const draw=()=>{const fd=$('#q_fd').value;const L=suggestPayments({...p,ttc:$('#q_ttc').value.trim()?num($('#q_ttc').value):p.ttc,tva:$('#q_t').value.trim()?num($('#q_t').value):p.tva,date:$('#q_d').value||p.date},fd&&fd!==p.date?fd:null);
    $('#q_sug').innerHTML=L.length?`<div class="scroll"><table class="stack"><tbody>${L.map((c,k)=>`<tr${chosen===c.b.id?' style="background:var(--mint);color:#0b0b0b"':''}><td data-l="Date">${esc(frDate(c.b.date))}</td><td data-l="Paiement"><b>${esc(c.b.libelle)}</b><div style="font-size:12px;color:var(--mut)">${esc(c.why.join(' · ')||'même période')}</div></td><td class="r" data-l="Montant">${esc(eur(num(c.b.montant)))}</td><td class="acts"><button type="button" class="btn ${k===0?'':'g '}s" data-pick2="${esc(c.b.id)}">C'est celui-là</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="hint" style="margin:0">Aucun paiement sans facture ne correspond. Choisis une autre date ci-dessus, ou tape le montant.</p>'};
  draw();['#q_fd','#q_d','#q_ttc','#q_t'].forEach(id=>$(id).addEventListener('change',draw));
  const qia=$('#q_ia');if(qia)qia.onclick=async()=>{qia.disabled=true;qia.textContent='L\'IA lit le document…';try{const a=await iaRead(p);if(a.fournisseur)$('#q_f').value=a.fournisseur;if(a.numero)$('#q_n').value=a.numero;if(a.date)$('#q_d').value=a.date;if(a.ttc!=null)$('#q_ttc').value=String(a.ttc).replace('.',',');if(a.tva!=null)$('#q_t').value=String(a.tva).replace('.',',');if(a.ht!=null)$('#q_h').value=String(a.ht).replace('.',',');if(a.categorie)$('#q_c').value=a.categorie;
    Object.assign(p,{texte:(p.texte||'')+' '+a.texte,montants:[...(p.montants||[]),...a.montants]});if(a.iaPaiement){chosen=a.iaPaiement;const b=S.bank.find(x=>x.id===chosen);if(b)$('#q_fd').value=b.date}draw();toast(a.iaPaiement?'L\'IA a trouvé le paiement correspondant : vérifie et enregistre':'L\'IA a lu le document, choisis le paiement')}catch(e){toast(e.message)}qia.disabled=false;qia.textContent='Lire avec l\'IA'};
  $('#q_sug').addEventListener('click',async e=>{const id=e.target.dataset&&e.target.dataset.pick2;if(!id)return;const b=S.bank.find(x=>x.id===id);if(!b)return;chosen=id;
    const amt=r2(-num(b.montant));$('#q_f').value=b.libelle.replace(/^[A-Z]{2,5}\*/,'').trim();$('#q_d').value=b.date;$('#q_ttc').value=amt.toFixed(2).replace('.',',');
    const tv=num($('#q_t').value);if(!(tv>0&&tv<amt))$('#q_t').value=b.tva?String(b.tva).replace('.',','):'';$('#q_h').value=r2(amt-num($('#q_t').value)).toFixed(2).replace('.',',');
    if(!$('#q_c').value&&b.lien&&b.lien.type==='other')$('#q_c').value=b.lien.id;draw();toast('Fournisseur, date et montant repris du paiement. Vérifie la TVA puis enregistre.')});
  $('#fPc').addEventListener('submit',async e=>{e.preventDefault();const u={status:'lue',err:'',fournisseur:$('#q_f').value.trim(),numero:$('#q_n').value.trim(),date:$('#q_d').value,categorie:$('#q_c').value,ht:num($('#q_h').value),tva:num($('#q_t').value),ttc:$('#q_ttc').value.trim()===''?null:num($('#q_ttc').value),sens:$('#q_s').value,fiable:true,par:p.par||'toi'};
    if(!await safe(()=>db.doc('pieces/'+p.id).update(u)))return;close();const np={...p,...u};
    if(!np.bankId){const b=chosen?S.bank.find(x=>x.id===chosen):matchBank(np);if(b){await attachPiece(np,b);toast('Rattachée au paiement du '+frDate(b.date)+' · '+b.libelle)}else toast('Enregistré, mais aucun paiement correspondant')}else toast('Enregistré')});
}

