/* ---------- sécurité du compte : double authentification, appareils, journal des connexions ---------- */
async function secJson(u,o){const r=await fetch(u,Object.assign({credentials:'same-origin'},o||{}));const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.message||'Action impossible');return j}
const secPost=(u,b)=>secJson(u,{method:'POST',headers:{'Content-Type':'application/json','x-compta':'1'},body:JSON.stringify(b||{})});
async function renderSecu(){
  const box=$('#secBox');if(!box||!window.__VPS)return;let st;try{st=await secJson('/api/securite')}catch(e){return}
  box.hidden=false;
  $('#secBody').innerHTML=!st.totpDispo?`<div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn g" type="button" id="secOut">Déconnecter tous mes autres appareils</button>${(typeof ME!=='undefined'&&(ME.role==='admin'||ME.role==='superadmin'))?'<button class="btn g" type="button" id="secLog">Journal des connexions</button>':''}</div>`:`<p>${st.totp?`<span class="tag ok">Double authentification active</span> Il reste ${st.secours} code${st.secours>1?'s':''} de secours.`:'<span class="tag no">Double authentification désactivée</span> Avec elle, ton mot de passe seul ne suffit plus pour entrer : il faut aussi le code de ton téléphone.'}</p>
  <div style="display:flex;gap:10px;flex-wrap:wrap">${st.totp?'<button class="btn g" type="button" id="secOff">Désactiver</button>':'<button class="btn" type="button" id="secOn">Activer la double authentification</button>'}<button class="btn g" type="button" id="secOut">Déconnecter tous mes autres appareils</button>${(typeof ME!=='undefined'&&(ME.role==='admin'||ME.role==='superadmin'))?'<button class="btn g" type="button" id="secLog">Journal des connexions</button>':''}</div>`;
  if($('#secOn'))$('#secOn').onclick=secSetup;
  if($('#secOff'))$('#secOff').onclick=()=>{open(`<h2>Désactiver la double authentification</h2><form id="fSo"><label>Code de ton application ou code de secours<input id="so_c" required autocomplete="one-time-code"></label><div style="display:flex;gap:10px"><button class="btn" type="submit">Désactiver</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);$('#cx').onclick=close;
    $('#fSo').addEventListener('submit',async e=>{e.preventDefault();try{await secPost('/api/securite/totp/disable',{code:$('#so_c').value});close();toast('Double authentification désactivée');renderSecu()}catch(err){toast(err.message)}})};
  $('#secOut').onclick=async()=>{try{await secPost('/api/securite/deconnexion');toast('Tous tes autres appareils sont déconnectés')}catch(err){toast(err.message)}};
  if($('#secLog'))$('#secLog').onclick=async()=>{let L=[];try{L=await secJson('/api/securite/journal')}catch(e){toast(e.message);return}
    const ko=L.filter(x=>!x.ok).length;
    open(`<h2>Journal des connexions</h2><p class="hint">Les 300 derniers événements. ${ko?ko+' échec'+(ko>1?'s':'')+' de connexion.':'Aucun échec de connexion.'} Une adresse que tu ne connais pas ? Change le mot de passe concerné et déconnecte tous les appareils.</p><div class="scroll" style="max-height:60vh"><table><thead><tr><th>Date</th><th>Compte</th><th>Résultat</th><th>Adresse IP</th><th>Appareil</th></tr></thead><tbody>${L.map(x=>`<tr><td>${esc(new Date(x.t).toLocaleString('fr-FR'))}</td><td>${esc(x.login)}</td><td>${x.ok?`<span class="tag ok">${esc(x.motif||'connexion')}</span>`:`<span class="tag no">échec : ${esc(x.motif||'')}</span>`}</td><td>${esc(x.ip)}</td><td style="font-size:12px">${esc(String(x.ua||'').slice(0,70))}</td></tr>`).join('')}</tbody></table></div><button class="btn" id="cx">Fermer</button>`);$('#cx').onclick=close};
}
async function secSetup(){let s;try{s=await secPost('/api/securite/totp/start')}catch(e){toast(e.message);return}
  open(`<h2>Activer la double authentification</h2><ol style="padding-left:20px;margin:0 0 12px"><li>Installe une application d'authentification sur ton téléphone : Google Authenticator, Microsoft Authenticator ou Authy.</li><li>Scanne ce code, ou ajoute un compte à la main avec la clé ci-dessous.</li><li>Tape le code à 6 chiffres affiché par l'application.</li></ol>
  <div id="qr" style="display:flex;justify-content:center;margin:8px 0"></div><p style="text-align:center;font:600 15px ui-monospace,monospace;letter-spacing:1px;word-break:break-all">${esc(s.secret.replace(/(.{4})/g,'$1 ').trim())}</p><p style="text-align:center"><a href="${esc(s.uri)}">Ouvrir dans l'application (sur le téléphone)</a></p>
  <form id="fSt"><label>Code à 6 chiffres<input id="st_c" inputmode="numeric" autocomplete="one-time-code" required maxlength="6"></label><div style="display:flex;gap:10px"><button class="btn" type="submit">Activer</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);
  $('#cx').onclick=close;
  addScript('https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js').then(()=>{if(window.QRCode&&$('#qr'))new window.QRCode($('#qr'),{text:s.uri,width:180,height:180,correctLevel:window.QRCode.CorrectLevel.M})}).catch(()=>{});
  $('#fSt').addEventListener('submit',async e=>{e.preventDefault();try{const r=await secPost('/api/securite/totp/confirm',{code:$('#st_c').value});
    open(`<h2>Double authentification active</h2><p>Garde ces <b>codes de secours</b> en lieu sûr (imprimés ou dans un coffre-fort de mots de passe). Chacun sert une seule fois si tu perds ton téléphone. Ils ne seront plus affichés.</p><pre style="font:600 16px ui-monospace,monospace;background:#f4f4f4;padding:12px;border-radius:6px;columns:2">${r.secours.map(esc).join('\n')}</pre><div style="display:flex;gap:10px"><button class="btn" id="dlc">Télécharger les codes</button><button class="btn g" id="cx">J'ai noté mes codes</button></div>`);
    $('#dlc').onclick=()=>save('codes-de-secours-ma-compta.txt','Codes de secours Ma compta (un seul usage chacun)\n\n'+r.secours.join('\n')+'\n');$('#cx').onclick=()=>{close();renderSecu()}}catch(err){toast(err.message)}});
}
/* ---------- plusieurs sociétés (version serveur) ---------- */
async function loadSocietes(){
  const sel=$('#socSel');if(!window.__VPS||!sel)return;
  try{const r=await fetch('/api/societes',{credentials:'same-origin'});if(!r.ok)return;const L=await r.json();const cur=window.__societe||'main';
    sel.innerHTML=L.map(x=>`<option value="${esc(x.id)}"${x.id===cur?' selected':''}>${esc(x.nom)}</option>`).join('')+'<option value="__new">+ Ajouter une société</option>';
    const me=L.find(x=>x.id===cur);if(me)document.title=me.nom+' · Ma compta';
  }catch(e){}
}
function socAddForm(){
  open(`<h2>Ajouter une société</h2><p class="hint">Elle aura sa propre comptabilité, ses factures, sa banque et sa paie. Elle s'ouvre dans un nouvel onglet : complète ensuite l'onglet Société avec son SIRET.</p><form id="fSocAdd"><label>Nom de la société<input id="sa_nom" required></label><div style="display:flex;gap:10px"><button class="btn" type="submit">Créer et ouvrir</button><button class="btn g" type="button" id="cx">Annuler</button></div></form>`);
  $('#cx').onclick=()=>{close();loadSocietes()};
  $('#fSocAdd').addEventListener('submit',async e=>{e.preventDefault();const w=window.open('about:blank','_blank');try{const r=await fetch('/api/societes',{method:'POST',headers:{'Content-Type':'application/json','x-compta':'1'},credentials:'same-origin',body:JSON.stringify({nom:$('#sa_nom').value.trim()})});const j=await r.json();if(!r.ok)throw new Error(j.message||'Création impossible');close();loadSocietes();if(w)w.location='/?s='+j.id;else location.href='/?s='+j.id}catch(err){if(w)w.close();toast(err.message||'Création impossible')}});
}
$('#socSel').addEventListener('change',e=>{const v=e.target.value,cur=window.__societe||'main';if(v==='__new'){e.target.value=cur;socAddForm();return}if(v!==cur){window.open('/?s='+v,'_blank');e.target.value=cur}});
$('#socAdd').onclick=socAddForm;
$('#ouvBtn').onclick=ouvForm;
$('#immoAdd').onclick=()=>immoForm();$('#odAdd').onclick=()=>odForm();
document.querySelector('section[data-v=export]').addEventListener('click',e=>{const t=e.target.closest('[data-imp],[data-ime],[data-imb],[data-ode]');if(!t)return;e.preventDefault();const d=t.dataset;
  if(d.ime)immoForm(d.ime);if(d.imb)immoForm(null,d.imb);if(d.ode)odForm(d.ode);
  if(d.imp){const im=S.immos.find(x=>x.id===d.imp);const P0=plan(im);open(`<h2>Plan d'amortissement · ${esc(im.libelle)}</h2><p class="hint">${esc(im.compte+' · '+eur(num(im.valeur))+' HT · '+(amortissable(im)?im.duree+' ans '+(im.mode==='degressif'?'dégressif (coefficient '+String(coefDeg(num(im.duree))).replace('.',',')+')':'linéaire, prorata à partir du '+frDate(im.dateService||im.dateAcq)):'non amortie'))}</p>${P0.length?`<div class="scroll"><table><thead><tr><th>Exercice</th><th class="r">Base</th><th class="r">Dotation</th><th class="r">Cumul</th><th class="r">Valeur nette</th></tr></thead><tbody>${P0.map(r=>`<tr${r.y===S.Y?' class="q"':''}><td>${r.y}</td><td class="r">${esc(eur(r.base))}</td><td class="r">${esc(eur(r.dot))}</td><td class="r">${esc(eur(r.cum))}</td><td class="r">${esc(eur(r.vnc))}</td></tr>`).join('')}</tbody></table></div>`:''}<button class="btn" id="cx">Fermer</button>`);$('#cx').onclick=close}});
$('#docAdd').onclick=()=>docForm();$('#docZipAtt').onclick=()=>docZip('att');$('#docZipAll').onclick=()=>docZip('tout');
document.querySelector('section[data-v=docs]').addEventListener('click',e=>{const t=e.target.closest('[data-dnew],[data-dedit],[data-dadd]');if(!t)return;e.preventDefault();if(t.dataset.dnew)docForm({replace:t.dataset.dnew});else if(t.dataset.dedit)docForm({edit:t.dataset.dedit});else docForm({type:t.dataset.dadd})});
$('#c_naf').addEventListener('input',renderCcn);
{const sync=()=>{const v=$('#expDoc').value,fec=v==='fec',pdfOnly=v==='comptes'||v==='plaquette';$('#expFmt').disabled=fec||pdfOnly;if(pdfOnly)$('#expFmt').value='pdf';$('#expHint').textContent=pdfOnly?(v==='comptes'?'Présentation comme celle d\'un expert-comptable : page de garde, bilan actif et passif détaillés avec l\'année précédente, compte de résultat, annexe et projet d\'affectation du résultat. En PDF.':'Dossier soigné pour ton banquier : chiffres clés, graphiques, rentabilité, ratios et structure financière. En PDF.'):fec?'Le FEC est toujours un fichier texte (.txt), au format demandé par l\'administration fiscale.':({journal:'Journal de la période choisie en haut de l\'écran (trimestre ou année).',ventes:'Ventes de la période choisie en haut de l\'écran (trimestre ou année).',achats:'Achats de la période choisie en haut de l\'écran (trimestre ou année).',banque:'Mouvements de la période choisie en haut de l\'écran (trimestre ou année).'})[$('#expDoc').value]||'Pour l\'année choisie en haut de l\'écran.'};$('#expDoc').addEventListener('change',sync);sync();
 $('#expGo').onclick=()=>doExport($('#expDoc').value,$('#expDoc').value==='fec'?'csv':$('#expFmt').value)}
$('#dsnFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)try{await importDsn(f)}catch(err){console.error(err);toast('Lecture de la DSN impossible')}});
$('#socSeg').addEventListener('click',e=>{const v=e.target.dataset.sv;if(v)setSub(v)});
try{const v=localStorage.getItem('sub');if(v&&document.querySelector('#socSeg [data-sv="'+v+'"]'))setSub(v)}catch(e){}
loadSocietes();
let ME={role:'admin',lecture:false};
async function loadMe(){if(!window.__VPS)return;try{const r=await fetch('/api/moi',{credentials:'same-origin'});if(!r.ok)return;ME=await r.json();
  const sup=ME.role==='admin'||ME.role==='superadmin';document.body.classList.toggle('notadmin',!sup);$('#accBox').hidden=!sup;
  if(ME.lecture&&!$('#roBan')){const d=document.createElement('div');d.id='roBan';d.className='status';d.textContent='Accès en lecture seule ('+(ME.role==='comptable'?'comptable':'client')+') : tu peux consulter et télécharger, pas modifier.';$('main .wrap').prepend(d)}
  if(sup)loadAcc()}catch(e){}}
const ROLE_LAB={client:'Client',comptable:'Comptable',superadmin:'Super admin'};
async function loadAcc(){try{const [U,L]=await Promise.all([fetch('/api/utilisateurs').then(r=>r.json()),fetch('/api/societes').then(r=>r.json())]);ACC={U,L};
  const nom=id=>(L.find(x=>x.id===id)||{}).nom||'société supprimée';const d=v=>v?new Date(v).toLocaleDateString('fr-FR'):'—';
  const orph=L.filter(x=>x.id!=='main'&&!U.some(u=>u.role!=='superadmin'&&u.societes.includes(x.id)));
  $('#accList').innerHTML=(U.length?`<div class="scroll"><table class="stack"><thead><tr><th>Compte</th><th>Rôle</th><th>Sociétés</th><th>Créé le</th><th>Dernière connexion</th><th></th></tr></thead><tbody>${U.sort((a,b)=>String(b.cree).localeCompare(String(a.cree))).map(u=>`<tr><td data-l="Compte"><b>${esc(u.nom||u.login)}</b><div style="font-size:12px;color:var(--mut)">${esc(u.login)}${u.inscrit?' · inscrit lui-même':''}</div></td><td data-l="Rôle">${u.role==='superadmin'?'<span class="tag ok">Super admin</span>':esc(ROLE_LAB[u.role]||u.role)}${u.lecture&&u.role!=='superadmin'?' <span class="tag">lecture seule</span>':''}</td><td data-l="Sociétés">${u.role==='superadmin'?'Toutes':u.societes.length?u.societes.map(id=>`<a href="/?s=${encodeURIComponent(id)}" target="_blank" rel="noopener">${esc(nom(id))}</a>`).join(', '):'<span class="bad">aucune</span>'}</td><td data-l="Créé le">${esc(d(u.cree))}</td><td data-l="Dernière connexion">${esc(d(u.derniere))}</td><td class="acts"><button class="btn g s" type="button" data-acc="${esc(u.login)}">Modifier</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="hint">Aucun compte pour l\'instant.</p>')
  +`<p class="hint" style="margin-top:10px">${L.length} société${L.length>1?'s':''} en tout${orph.length?' · sans compte client : '+orph.map(x=>esc(x.nom)).join(', '):''}.</p>`}catch(e){}}
let ACC={U:[],L:[]};
function accForm(login){const u=ACC.U.find(x=>x.login===login);const n=!u;const cur=window.__societe||'main';
  open(`<h2>${n?'Donner un accès':'Accès de '+esc(u.login)}</h2><form id="fAcc"><div class="g2"><label>Nom<input id="u_n" value="${esc(u?u.nom||'':'')}"></label><label>E-mail ou identifiant<input id="u_l" required autocapitalize="none" value="${esc(u?u.login:'')}"${n?'':' readonly'}></label><label>${n?'Mot de passe (10 caractères au moins)':'Nouveau mot de passe (laisse vide pour garder l\'actuel)'}<input id="u_p" type="text" autocomplete="new-password"${n?' required minlength="10"':''}></label><label>Rôle<select id="u_r"><option value="client"${u&&u.role==='client'?' selected':''}>Client : voit seulement son dossier</option><option value="comptable"${u&&u.role==='comptable'?' selected':''}>Comptable</option><option value="superadmin"${u&&u.role==='superadmin'?' selected':''}>Super admin : voit toutes les sociétés et tous les comptes</option></select></label><label style="display:flex;gap:8px;align-items:center;margin-top:24px"><input id="u_ro" type="checkbox" style="width:auto"${u&&u.lecture?' checked':''}> Lecture seule (consulter et télécharger, sans modifier)</label></div>
  <fieldset style="border:1px solid var(--line);border-radius:8px;padding:10px 14px;margin:0 0 14px"><legend>Sociétés qu'il peut ouvrir</legend>${ACC.L.map(x=>`<label style="display:flex;gap:8px;align-items:center;font-weight:400;margin:6px 0"><input type="checkbox" style="width:auto" value="${esc(x.id)}"${(u?u.societes.includes(x.id):x.id===cur)?' checked':''}> ${esc(x.nom)}${x.siret?' · '+esc(x.siret):''}</label>`).join('')}</fieldset>
  <p class="hint">Communique-lui l'adresse de ton logiciel, son identifiant et son mot de passe. Il choisit « Identifiant » sur la page de connexion.</p>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between"><div style="display:flex;gap:10px"><button class="btn" type="submit">Enregistrer</button><button class="btn g" type="button" id="cx">Annuler</button></div>${n?'':'<button class="btn g" type="button" id="u_del">Retirer l\'accès</button>'}</div></form>`);
  $('#cx').onclick=close;
  if(!n)$('#u_del').onclick=async()=>{const r=await fetch('/api/utilisateurs/'+encodeURIComponent(u.login),{method:'DELETE',headers:{'x-compta':'1'}});if(r.ok){close();toast('Accès retiré');loadAcc()}};
  $('#fAcc').addEventListener('submit',async e=>{e.preventDefault();const body={nom:$('#u_n').value.trim(),login:$('#u_l').value.trim().toLowerCase(),password:$('#u_p').value,role:$('#u_r').value,lecture:$('#u_ro').checked,societes:[...document.querySelectorAll('#fAcc fieldset input:checked')].map(i=>i.value)};
    const r=await fetch('/api/utilisateurs',{method:'POST',headers:{'Content-Type':'application/json','x-compta':'1'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok){toast(j.message||'Enregistrement impossible');return}close();toast('Accès enregistré');loadAcc()});
}
$('#accNew').onclick=()=>accForm();
$('#accList').addEventListener('click',e=>{const l=e.target.dataset.acc;if(l)accForm(l)});
loadMe().then(renderSecu);
function setTab(t){S.tab=t;document.querySelectorAll('#tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.t===t));document.querySelectorAll('[data-v]').forEach(s=>s.hidden=s.dataset.v!==t);try{localStorage.setItem('tab',t)}catch(e){}}
$('#tabs').addEventListener('click',e=>{const t=e.target.dataset.t;if(t)setTab(t)});
const ys=$('#perY');for(let y=S.Y+1;y>=S.Y-3;y--)ys.insertAdjacentHTML('beforeend',`<option${y===S.Y?' selected':''}>${y}</option>`);
$('#perQ').value=S.Q;
$('#perQ').onchange=()=>{S.Q=+$('#perQ').value;render()};ys.onchange=()=>{S.Y=+ys.value;render()};
$('#newInv').onclick=()=>invForm();$('#newBuy').onclick=()=>buyForm();$('#newDev').onclick=()=>invForm(null,'devis');$('#newCli').onclick=()=>cliForm();$('#newProd').onclick=()=>prodForm();$('#newPay').onclick=()=>payForm();$('#newSal').onclick=()=>salForm();$('#tauxBtn').onclick=()=>tauxForm();
$('#pcFile').addEventListener('change',e=>{const f=[...e.target.files];e.target.value='';addPieces(f)});
const dz=$('#pcDrop');['dragenter','dragover'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.add('over')}));['dragleave','drop'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.remove('over')}));dz.addEventListener('drop',e=>{if(e.dataTransfer&&e.dataTransfer.files.length)addPieces(e.dataTransfer.files)});
$('#vSeg').addEventListener('click',e=>{const v=e.target.closest('[data-sv]');if(!v)return;$('#vSeg').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b===v));document.querySelectorAll('[data-sp]').forEach(p=>p.hidden=p.dataset.sp!==v.dataset.sv)});
document.addEventListener('click',async e=>{const d=e.target.dataset;if(!d)return;
  if(d.pdf)pdf(S.inv.find(f=>f.id===d.pdf));
  if(d.ei)invForm(S.inv.find(f=>f.id===d.ei));
  if(d.eb)buyForm(S.buy.find(a=>a.id===d.eb));
  if(d.ed)invForm(S.dev.find(x=>x.id===d.ed),'devis');
  if(d.dpdf)pdf(S.dev.find(x=>x.id===d.dpdf),true);
  if(d.tofac){e.target.disabled=true;await devisToFacture(S.dev.find(x=>x.id===d.tofac))}
  if(d.ec)cliForm(S.cli.find(x=>x.id===d.ec));
  if(d.ep)prodForm(S.prod.find(x=>x.id===d.ep));
  if(d.epay)payForm(S.pay.find(x=>x.id===d.epay));
  if(d.rel)relForm(S.inv.find(x=>x.id===d.rel));
  if(d.bul)bulForm(S.sal.find(x=>x.id===d.bul));
  if(d.esal)salForm(S.sal.find(x=>x.id===d.esal));
  if(d.vis)visForm(d.vis);
  if(d.btp)btpForm(d.btp);
  if(d.bpdf){const x=S.pay.find(p=>p.id===d.bpdf);const sal=S.sal.find(z=>z.id===x.salId)||{nom:x.salarie};if(x&&x.detail)bulletinPdf(sal,x.variables,x.detail)}
  if(d.pedit)pieceForm(S.pieces.find(x=>x.id===d.pedit));
  if(d.pach){e.target.disabled=true;await pieceToAchat(S.pieces.find(x=>x.id===d.pach));toast('Achat créé avec sa facture')}
  if(d.pre){const p=S.pieces.find(x=>x.id===d.pre);e.target.disabled=true;const r=await readPiece(p);await safe(()=>db.doc('pieces/'+p.id).update(r));const np={...p,...r};let msg=r.status==='lue'?'Document relu':r.err;if(!p.bankId){const b=(r.iaPaiement&&S.bank.find(x=>x.id===r.iaPaiement&&!x.justif))||matchBank(np);if(b){await attachPiece(np,b);msg='Document relu et rattaché au paiement du '+frDate(b.date)}else msg+=' · aucun paiement correspondant trouvé'}toast(msg)}
  if(d.pdel){const p=S.pieces.find(x=>x.id===d.pdel);if(!e.target.dataset.c){e.target.dataset.c=1;e.target.textContent='Confirmer';return}if(p.bankId){const b=S.bank.find(x=>x.id===p.bankId);if(b&&b.justif&&b.justif.pieceId===p.id)await safe(()=>db.doc('banque/'+b.id).update({justif:null}))}await safe(()=>db.doc('pieces/'+p.id).delete());toast('Document retiré')}
  if(d.go){e.preventDefault();setTab(d.go)}
  if(d.pay){await safe(()=>db.doc('factures/'+d.pay).update({payee:true,datePaiement:today()}));}
  if(d.unl){const b=S.bank.find(x=>x.id===d.unl);await safe(()=>db.doc('banque/'+b.id).update({lien:null}));if(b.lien&&b.lien.type==='inv'&&b.lien.id)await safe(()=>db.doc('factures/'+b.lien.id).update({payee:false,datePaiement:''}))}
});
document.addEventListener('click',async e=>{const d=e.target.dataset;if(!d)return;
  if(d.okl){const v=pickOf(d.okl);e.target.disabled=true;if(!await linkBank(d.okl,v))e.target.disabled=false}
  if(e.target.id==='okAll'){const sug=renderBank.sug||{};const ids=Object.keys(sug).filter(id=>pickVal(pickOf(id)));e.target.disabled=true;e.target.textContent='Validation…';let n=0;
    for(let i=0;i<ids.length;i+=10){const r=await Promise.all(ids.slice(i,i+10).map(id=>linkBank(id,pickOf(id)||sug[id])));n+=r.filter(Boolean).length;if(r.some(x=>!x))break}
    toast(n+' ligne'+(n>1?'s':'')+' classée'+(n>1?'s':''))}
});
document.addEventListener('change',async e=>{const jb=e.target.dataset&&e.target.dataset.jb;if(jb&&e.target.files.length){await addPieces(e.target.files,jb);return}
  const pb=e.target.dataset&&e.target.dataset.pb;if(pb&&e.target.value){const p=S.pieces.find(x=>x.id===pb),b=S.bank.find(x=>x.id===e.target.value);if(p&&b){await attachPiece(p,b);toast('Facture rattachée')}return}
  const ds=e.target.dataset&&e.target.dataset.dst;if(ds){await safe(()=>db.doc('devis/'+ds).update({statut:e.target.value}));return}const id=e.target.dataset&&(e.target.dataset.pick||e.target.dataset.pickc);if(!id||!e.target.value)return;if(e.target.dataset.pick&&!pickVal(e.target.value))return;await linkBank(id,e.target.value)});
const fields={nom:'c_nom',forme:'c_forme',adr:'c_adr',ville:'c_ville',siret:'c_siret',tvai:'c_tvai',rcs:'c_rcs',iban:'c_iban',mail:'c_mail',pref:'c_pref',next:'c_next',delai:'c_delai',prefDevis:'c_prefD',nextDevis:'c_nextD',soldeBanque:'c_solde',soldeDate:'c_soldeD',isReduit:'c_isR',isPlafond:'c_isP',naf:'c_naf',convention:'c_conv'};
const DEF={next:1,delai:30,pref:'F',prefDevis:'D',nextDevis:1,isReduit:'oui',isPlafond:42500};
const fillCo=()=>{for(const k in fields){const el=$('#'+fields[k]);if(document.activeElement!==el)el.value=S.cfg[k]??(DEF[k]??'')}try{renderCcn()}catch(e){}};
$('#coForm').addEventListener('submit',async e=>{e.preventDefault();const c={...S.cfg};for(const k in fields)c[k]=$('#'+fields[k]).value.trim();c.next=Math.max(1,parseInt(c.next)||1);c.nextDevis=Math.max(1,parseInt(c.nextDevis)||1);c.delai=parseInt(c.delai)||0;c.isPlafond=num(c.isPlafond)||42500;if(await safe(()=>db.doc('config/societe').set(c))){toast('Informations enregistrées');setTimeout(loadSocietes,600)}});

let t0=null;try{t0=localStorage.getItem('tab')}catch(e){}
setTab(t0&&document.querySelector(`[data-v="${t0}"]`)?t0:'accueil');fillCo();render();

(async()=>{
  const C=window.claude;if(!C||!C.use){$('#loading').textContent='Ouvre cette page dans Claude pour enregistrer tes données.';return}
  [db,assets,downloads]=await Promise.all([C.use('db'),C.use('assets').catch(()=>null),C.use('downloads').catch(()=>null)]);
  if(!db){$('#loading').textContent='Tes données ne sont pas accessibles dans cette vue (connecte-toi pour les voir).';return}
  const timer=setTimeout(()=>{$('#loading').textContent='Les données mettent du temps à arriver…'},10000);
  let pending=14;const ready=s=>{if(!s.metadata||!s.metadata.fromCache){if(--pending<=0){clearTimeout(timer);$('#loading').hidden=true}}};
  const err=()=>{clearTimeout(timer);$('#loading').hidden=false;$('#loading').textContent='Connexion aux données perdue. Les chiffres affichés peuvent être anciens.'};
  const sub=(col,key)=>{let first=true;db.collection(col).onSnapshot(s=>{S[key]=s.docs.map(d=>({id:d.id,...d.data()}));render();if(first&&!s.metadata.fromCache){first=false;ready(s)}},err)};
  setTimeout(()=>{if(S.pieces.length)autoReread()},4000);
  sub('factures','inv');sub('achats','buy');sub('banque','bank');sub('clients','cli');sub('devis','dev');sub('paie','pay');sub('produits','prod');sub('pieces','pieces');sub('salaries','sal');sub('documents','docs');sub('immos','immos');sub('odinv','odinv');
  let ct=true;db.doc('config/taux').onSnapshot(s=>{S.taux=s.exists?{...s.data()}:{};render();if(ct&&!s.metadata.fromCache){ct=false;ready(s)}},err);
  db.doc('config/ouverture').onSnapshot(s=>{S.ouv=s.exists?{...s.data()}:{};render()},()=>{});
  db.doc('config/social').onSnapshot(s=>{S.soc=s.exists?{...s.data()}:{};render()},()=>{});
  let cf=true;db.doc('config/societe').onSnapshot(s=>{S.cfg=s.exists?{...s.data()}:{};fillCo();render();if(cf&&!s.metadata.fromCache){cf=false;ready(s)}},err);
})();
