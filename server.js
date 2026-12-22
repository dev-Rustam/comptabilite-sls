// Ma compta — serveur autonome (Node.js 18+, aucune dépendance à installer)
// Démarrage : COMPTA_PASSWORD='ton-mot-de-passe' node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { execFile } = require('child_process');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '127.0.0.1';
const PASSWORD = process.env.COMPTA_PASSWORD || '';
const DATA = path.resolve(process.env.COMPTA_DATA || path.join(__dirname, 'data'));
const PUBLIC = path.join(__dirname, 'public');
const UPLOADS = path.join(DATA, 'justificatifs');
const BACKUPS = path.join(DATA, 'sauvegardes');
const DB_FILE = path.join(DATA, 'db.json');
const COLLECTIONS = ['factures', 'achats', 'banque', 'config', 'clients', 'devis', 'paie', 'produits', 'pieces', 'salaries', 'documents', 'immos', 'odinv'];
const MAX_UPLOAD = 20 * 1024 * 1024;

if (PASSWORD.length < 10) {
  console.error('Erreur : définis un mot de passe d\'au moins 10 caractères dans COMPTA_PASSWORD.');
  process.exit(1);
}
try {
  for (const d of [DATA, UPLOADS, BACKUPS]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.accessSync(DATA, fs.constants.W_OK);
} catch (e) {
  console.error(`Erreur : impossible d'écrire dans ${DATA} (${e.code}). Vérifie le stockage persistant monté sur ce chemin.`);
  process.exit(1);
}

// ---------- stockage ----------
let db = { version: 0 };
for (const c of COLLECTIONS) db[c] = {};
if (fs.existsSync(DB_FILE)) db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));

// ---------- plusieurs sociétés : une base par société (la première reste db.json) ----------
const SOC_DIR = path.join(DATA, 'societes');
fs.mkdirSync(SOC_DIR, { recursive: true, mode: 0o700 });
const stores = { main: { id: 'main', db, file: DB_FILE } };
const SOC_RE = /^[a-z0-9]{6,24}$/;
function emptyDb() { const d = { version: 0 }; for (const c of COLLECTIONS) d[c] = {}; return d; }
for (const f of fs.readdirSync(SOC_DIR)) {
  const m = f.match(/^([a-z0-9]{6,24})\.json$/); if (!m) continue;
  try { stores[m[1]] = { id: m[1], db: Object.assign(emptyDb(), JSON.parse(fs.readFileSync(path.join(SOC_DIR, f), 'utf8'))), file: path.join(SOC_DIR, f) }; } catch (e) { console.error('Base illisible : ' + f); }
}
const storeOf = id => (!id || id === 'main') ? stores.main : (SOC_RE.test(id) && stores[id]) || null;
function socList() { return Object.values(stores).map(st => ({ id: st.id, nom: ((st.db.config || {}).societe || {}).nom || st.db.nomProvisoire || 'Société sans nom', siret: ((st.db.config || {}).societe || {}).siret || '' })); }
function createSoc(nom) {
  const id = crypto.randomBytes(6).toString('hex');
  const st = { id, db: Object.assign(emptyDb(), { nomProvisoire: String(nom || '').slice(0, 120) }), file: path.join(SOC_DIR, id + '.json') };
  stores[id] = st; persist(st); return id;
}
function backupDaily(st) {
  const d = new Date();
  const name = `${st.id === 'main' ? 'db' : 'societe-' + st.id}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const f = path.join(BACKUPS, name);
  if (!fs.existsSync(f) && fs.existsSync(st.file)) fs.copyFileSync(st.file, f);
}
function persist(st = stores.main) {
  st.db.version++;
  backupDaily(st);
  const tmp = st.file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(st.db), { mode: 0o600 });
  fs.renameSync(tmp, st.file);
}
function merge(a, b) {
  const o = Object.assign({}, a);
  for (const k of Object.keys(b)) {
    const v = b[k];
    o[k] = v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? merge(o[k], v) : v;
  }
  return o;
}

// ---------- rapprochement automatique (le serveur fait concorder factures et banque) ----------
const keyOf = s => String(s || '').toLowerCase().replace(/\d+/g, ' ').replace(/[^a-zà-ÿ]+/g, ' ').trim().split(' ').filter(w => w.length > 1).slice(0, 3).join(' ');
const days = (a, b) => Math.round((new Date(a) - new Date(b)) / 864e5);
const GENERIC = new Set(['adeo','sas','sarl','sa','france','paiement','carte','prlv','sepa','vir','virement','recu','emis','the','les','des','pour','services','service','eur','www','com','cb']);
function scoreBank(p, b) {
  const amt = Math.round(-Number(b.montant) * 100) / 100, tx = (p.texte || '') + ' ' + String(p.fournisseur || '').toLowerCase();
  let s = 0;
  if (p.ttc && Math.abs(amt - p.ttc) < 0.011) s += 100;
  else if ((p.montants || []).some(v => Math.abs(v - amt) < 0.011)) s += 60;
  else if (Number(p.tva) > 0 && [0.2, 0.1, 0.055].some(r => Math.abs(amt * r / (1 + r) - Number(p.tva)) < 0.03)) s += 45;
  else return null;
  const txs = tx.replace(/\s+/g, '');
  if (keyOf(b.libelle).split(' ').filter(w => w.length > 3 && !GENERIC.has(w)).some(w => tx.includes(w) || txs.includes(w))) s += 40;
  if (p.date) { const d = days(b.date, p.date); if (d < -7 || d > 60) return null; s += 20 - Math.min(20, Math.abs(d) / 2); }
  return s;
}
function reconcile(st = stores.main) {
  const db = st.db;
  const P = db.pieces || {}, B = db.banque || {};
  const used = new Set(Object.values(P).filter(p => p.bankId).map(p => p.bankId));
  let n = 0;
  for (const [pid, p] of Object.entries(P)) {
    if (p.bankId || p.sens === 'vente' || !(p.status === 'lue' || p.status === 'a_saisir')) continue;
    const C = [];
    for (const [bid, b] of Object.entries(B)) {
      if (!(Number(b.montant) < 0) || used.has(bid) || b.justif) continue;
      const sc = scoreBank(p, b); if (sc != null) C.push({ bid, sc });
    }
    C.sort((a, b) => b.sc - a.sc);
    const best = C[0];
    if (!best || best.sc < 100) continue;
    const exact = p.ttc && Math.abs(-Number(B[best.bid].montant) - p.ttc) < 0.011;
    if (C[1] && C[1].sc >= best.sc - 5 && !exact) continue;
    const b = B[best.bid], amt = Math.round(-Number(b.montant) * 100) / 100;
    p.bankId = best.bid;
    if (!exact) { p.ttc = amt; p.ht = Math.round((amt - Number(p.tva || 0)) * 100) / 100; p.status = 'lue'; p.err = ''; }
    if (!p.date) p.date = b.date;
    b.justif = { id: p.fileId, name: p.name, pieceId: pid };
    used.add(best.bid); n++;
  }
  if (n) { persist(st); console.log(`Rapprochement : ${n} facture(s) rattachée(s) à la banque`); }
  return n;
}
// ---------- connexion Qonto (API officielle, clé dans les variables d'environnement) ----------
const QONTO_BASE = (process.env.QONTO_BASE || 'https://thirdparty.qonto.com').replace(/\/$/, '');
const QONTO_AUTH = process.env.QONTO_LOGIN && process.env.QONTO_SECRET_KEY ? process.env.QONTO_LOGIN.trim() + ':' + process.env.QONTO_SECRET_KEY.trim() : '';
const parisDate = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso).slice(0, 10) : new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); };
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const amt = v => v == null ? null : r2(typeof v === 'object' ? v.value : v);
async function qget(pathq, tries = 3) {
  const r = await fetch(QONTO_BASE + pathq, { headers: { Authorization: QONTO_AUTH, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (r.status === 429 && tries > 1) { await new Promise(ok => setTimeout(ok, 1000 * (Number(r.headers.get('retry-after')) || 5))); return qget(pathq, tries - 1); }
  if (!r.ok) { const t = await r.text().catch(() => ''); const e = new Error(`Qonto ${r.status} sur ${pathq.split('?')[0]}${t ? ' : ' + t.slice(0, 200) : ''}`); e.status = r.status; throw e; }
  return r.json();
}
async function qpages(pathq, key) {
  const out = []; let page = 1;
  for (let i = 0; i < 100; i++) {
    const j = await qget(pathq + (pathq.includes('?') ? '&' : '?') + 'per_page=100&page=' + page);
    out.push(...(j[key] || []));
    const next = j.meta && j.meta.next_page; if (!next) break; page = next;
  }
  return out;
}
const EXT = { 'application/xml': '.xml', 'text/xml': '.xml', 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic' };
async function qdownload(attId) {
  const a = (await qget('/v2/attachments/' + encodeURIComponent(attId))).attachment;
  if (!a || !a.url) throw new Error('pièce jointe sans lien');
  const r = await fetch(a.url, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('téléchargement ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const ext = EXT[(a.file_content_type || '').toLowerCase()] || (path.extname(a.file_name || '').toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || ['.pdf'])[0];
  const id = crypto.randomBytes(16).toString('hex') + ext;
  fs.writeFileSync(path.join(UPLOADS, id), buf, { mode: 0o600 });
  return { fileId: id, name: a.file_name || ('justificatif' + ext), mime: a.file_content_type || '' };
}
let qState = { running: false };
async function qontoSync(full) {
  if (!QONTO_AUTH) return { ok: false, error: 'Qonto n\'est pas connecté : ajoute QONTO_LOGIN et QONTO_SECRET_KEY dans Coolify.' };
  if (qState.running) return { ok: false, error: 'Synchronisation déjà en cours' };
  qState.running = true;
  const conf = Object.assign({}, db.config.qonto || {});
  const res = { nouvelles: 0, misesAJour: 0, justificatifs: 0, factures: 0, erreurs: [] };
  const started = new Date().toISOString();
  try {
    const accounts = (await qget('/v2/bank_accounts')).bank_accounts || [];
    const act = accounts.filter(a => a.status !== 'closed' && !a.is_external_account);
    // index des lignes déjà présentes (import CSV) pour ne pas créer de doublons
    const byQ = {}, loose = {};
    for (const [id, b] of Object.entries(db.banque)) { if (b.qontoId) byQ[b.qontoId] = id; else { const k = b.date + '|' + r2(b.montant); (loose[k] = loose[k] || []).push(id); } }
    const since = !full && conf.lastSync ? new Date(new Date(conf.lastSync).getTime() - 3 * 864e5).toISOString() : null;
    const from = new Date(new Date().getFullYear() - 1, 0, 1).toISOString();
    for (const acc of act) {
      const q = '/v2/transactions?bank_account_id=' + encodeURIComponent(acc.id) + '&status[]=completed&includes[]=vat_details' + (since ? '&updated_at_from=' + encodeURIComponent(since) : '&settled_at_from=' + encodeURIComponent(from)) + '&sort_by=settled_at:asc';
      const txs = await qpages(q, 'transactions');
      for (const t of txs) {
        const montant = r2((t.side === 'debit' ? -1 : 1) * Math.abs(Number(t.amount)));
        const date = parisDate(t.settled_at || t.emitted_at);
        const libelle = String(t.clean_counterparty_name || t.label || t.reference || 'Opération Qonto').slice(0, 140);
        const tva = t.vat_rate !== -1 && Number(t.vat_amount) ? r2(Math.abs(t.vat_amount)) : 0;
        let id = byQ[t.id];
        if (!id) { const k = date + '|' + montant; const L = loose[k]; if (L && L.length) id = L.shift(); }
        const fields = { date, montant, libelle, qontoId: t.id, tva, operation: t.operation_type || '', note: t.note || '' };
        if (id) { db.banque[id] = Object.assign({}, db.banque[id], fields); res.misesAJour++; }
        else { id = 'q' + String(t.id).replace(/[^A-Za-z0-9-]/g, '').slice(0, 60); db.banque[id] = Object.assign({ lien: null }, fields); res.nouvelles++; }
        byQ[t.id] = id;
        // justificatifs déjà joints dans Qonto
        for (const attId of (t.attachment_ids || [])) {
          if (Object.values(db.pieces).some(p => p.qontoAttachmentId === attId)) continue;
          try {
            const f = await qdownload(attId);
            const pid = 'pq' + crypto.randomBytes(8).toString('hex');
            const ttc = Math.abs(montant);
            db.pieces[pid] = { ...f, ajoute: parisDate(new Date().toISOString()), status: 'lue', err: '', sens: montant < 0 ? 'achat' : 'vente', fournisseur: libelle, numero: '', date, ttc, tva, ht: r2(ttc - tva), fiable: true, par: 'Qonto', bankId: id, qontoAttachmentId: attId, texte: '', montants: [ttc] };
            if (!db.banque[id].justif) db.banque[id].justif = { id: f.fileId, name: f.name, pieceId: pid };
            res.justificatifs++;
          } catch (e) { res.erreurs.push('Justificatif ' + attId + ' : ' + e.message); }
        }
      }
    }
    // factures fournisseurs (dont factures électroniques reçues dans Qonto)
    try {
      const sq = '/v2/supplier_invoices' + (since ? '?filter[updated_at_from]=' + encodeURIComponent(since) : '');
      const invs = await qpages(sq, 'supplier_invoices');
      for (const s of invs) {
        if (['discarded', 'rejected'].includes(s.status) || s.is_attachment_non_financial) continue;
        const existing = Object.entries(db.pieces).find(([, p]) => p.qontoInvoiceId === s.id || (s.attachment_id && p.qontoAttachmentId === s.attachment_id));
        const ttc = amt(s.total_amount), tva = amt(s.total_tax_amount), ht = amt(s.total_amount_excluding_taxes);
        const info = { qontoInvoiceId: s.id, fournisseur: String(s.supplier_name || s.issuer_name || '').slice(0, 80), numero: String(s.invoice_number || '').slice(0, 40), date: s.issue_date || '', echeance: s.due_date || '', ttc, tva: tva || 0, ht: ht != null ? ht : (ttc != null ? r2(ttc - (tva || 0)) : null), sens: s.is_credit_note ? 'avoir' : 'achat', par: s.is_einvoice ? 'facture électronique (Qonto)' : 'Qonto', fiable: ttc != null, status: ttc != null ? 'lue' : 'a_saisir', err: ttc != null ? '' : 'Montant absent dans Qonto' };
        let pid;
        if (existing) { pid = existing[0]; db.pieces[pid] = Object.assign({}, db.pieces[pid], info); }
        else {
          const att = s.attachment_id || s.display_attachment_id; if (!att) continue;
          try { const f = await qdownload(att); pid = 'pq' + crypto.randomBytes(8).toString('hex'); db.pieces[pid] = { ...f, ajoute: parisDate(new Date().toISOString()), bankId: null, qontoAttachmentId: att, texte: (info.fournisseur + ' ' + info.numero).toLowerCase(), montants: ttc != null ? [ttc] : [], ...info }; res.factures++; }
          catch (e) { res.erreurs.push('Facture ' + (s.invoice_number || s.id) + ' : ' + e.message); continue; }
        }
        const p = db.pieces[pid];
        if (!p.bankId) for (const m of (s.matched_transactions || [])) { const bid = byQ[m.transaction_id]; if (bid && !db.banque[bid].justif) { p.bankId = bid; db.banque[bid].justif = { id: p.fileId, name: p.name, pieceId: pid }; break; } }
      }
    } catch (e) { res.erreurs.push(e.status === 403 ? 'Factures fournisseurs : la clé API n\'y a pas accès' : 'Factures fournisseurs : ' + e.message); }
    // solde du compte pour la trésorerie
    const bal = act.filter(a => a.balance != null).reduce((s, a) => s + Number(a.balance), 0);
    if (act.some(a => a.balance != null)) db.config.societe = Object.assign({}, db.config.societe, { soldeBanque: r2(bal), soldeDate: parisDate(new Date().toISOString()) });
    db.config.qonto = { lastSync: started, comptes: act.map(a => ({ nom: a.name, iban: a.iban ? String(a.iban).slice(0, 4) + '…' + String(a.iban).slice(-4) : '', solde: a.balance != null ? Number(a.balance) : null })), dernier: res, error: '' };
    persist(); reconcile();
    console.log('Synchro Qonto :', JSON.stringify(res));
    return { ok: true, ...res };
  } catch (e) {
    db.config.qonto = Object.assign({}, conf, { error: e.status === 401 ? 'Clé Qonto refusée : vérifie QONTO_LOGIN et QONTO_SECRET_KEY' : e.message, lastTry: started });
    persist();
    console.error('Synchro Qonto en échec :', e.message);
    return { ok: false, error: db.config.qonto.error };
  } finally { qState.running = false; }
}
if (QONTO_AUTH) { setTimeout(() => qontoSync().catch(() => {}), 15000); setInterval(() => qontoSync().catch(() => {}), 30 * 60e3); }

// ---------- lecture par IA en secours (Claude, facturé à l'usage via ANTHROPIC_API_KEY) ----------
const AI_KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const AI_MODEL = (process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5').trim();
const CAT_KEYS = 'fourn (petit matériel), marchandises, carbu (carburant), peage, deplac (déplacements), repas, vehic (entretien véhicule), assur, loyer, energie, telecom (téléphone, internet, poste), abo (logiciels et abonnements), frais (frais bancaires), autre';
async function aiRead(fileId, st = stores.main) {
  const db = st.db;
  if (!AI_KEY) { const e = new Error('IA non configurée'); e.code = 'no_key'; throw e; }
  const f = path.join(UPLOADS, fileId);
  if (!fs.existsSync(f)) throw new Error('fichier introuvable');
  const ext = path.extname(f).toLowerCase();
  let block;
  if (ext === '.pdf') block = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(f).toString('base64') } };
  else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
    try {
      const out = path.join(tmp, 'p.jpg');
      try { await run('convert', [f + '[0]', '-auto-orient', '-resize', '1568x1568>', '-quality', '85', out], 60000); }
      catch (e) { if (ext === '.heic') throw new Error('photo HEIC illisible sur ce serveur'); fs.copyFileSync(f, out); }
      const mt = fs.existsSync(out) && fs.readFileSync(out).slice(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : (MIME[ext] || 'image/jpeg');
      block = { type: 'image', source: { type: 'base64', media_type: mt, data: fs.readFileSync(out).toString('base64') } };
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  const soc = (db.config.societe || {});
  const pays = Object.entries(db.banque).filter(([, b]) => Number(b.montant) < 0 && !b.justif).sort((a, b) => String(b[1].date).localeCompare(String(a[1].date))).slice(0, 120)
    .map(([id, b]) => id + ' | ' + b.date + ' | ' + String(b.libelle).slice(0, 50) + ' | ' + Math.abs(Number(b.montant)).toFixed(2));
  const prompt = `Tu lis une facture, un ticket de caisse ou un reçu pour la comptabilité de la société française ${soc.nom || ''}${soc.siret ? ' (SIRET ' + soc.siret + ')' : ''}, qui importe et revend des sprinklers.
Voici ses paiements bancaires encore sans justificatif (id | date | libellé | montant en €) :
${pays.join('\n') || '(aucun)'}

Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"fournisseur":"nom commercial de l'émetteur","numero":"numéro de facture ou de ticket, sinon ''","date":"AAAA-MM-JJ ou ''","ht":nombre ou null,"tva":nombre ou null,"ttc":nombre ou null,"sens":"achat" si c'est une dépense de la société, "vente" si la facture est émise par la société,"categorie":"une clé parmi : ${CAT_KEYS}","paiement_id":"l'id du paiement ci-dessus qui correspond à ce document (même montant TTC, date proche, même commerçant même si le libellé bancaire est différent, par exemple ADEO*TECNOMAT pour Tecnomat), sinon null","confiance":"haute", "moyenne" ou "basse"}
Montants en euros avec un point décimal. Le TTC est le total réellement payé (ignore un « reste à payer 0,00 »).`;
  const r = await fetch((process.env.ANTHROPIC_BASE || 'https://api.anthropic.com') + '/v1/messages', { method: 'POST', signal: AbortSignal.timeout(90000),
    headers: { 'x-api-key': AI_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 600, messages: [{ role: 'user', content: [block, { type: 'text', text: prompt }] }] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(r.status === 401 ? 'Clé ANTHROPIC_API_KEY refusée' : r.status === 400 && /credit/i.test(JSON.stringify(j)) ? 'Crédit épuisé sur ton compte Anthropic' : 'IA : ' + ((j.error && j.error.message) || r.status)); e.status = r.status; throw e; }
  const t = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  const m = t.match(/\{[\s\S]*\}/); if (!m) throw new Error('réponse de l\'IA illisible');
  const o = JSON.parse(m[0]);
  if (o.paiement_id && !db.banque[o.paiement_id]) o.paiement_id = null;
  o.usage = j.usage || null;
  return o;
}

let recT = null;
const recTs = {};
const scheduleReconcile = st => { clearTimeout(recTs[st.id]); recTs[st.id] = setTimeout(() => { try { reconcile(st); } catch (e) { console.error(e); } }, 400); };
setInterval(() => { for (const st of Object.values(stores)) { try { reconcile(st); } catch (e) { console.error(e); } } }, 3600e3);

// ---------- lecture des photos et PDF scannés (OCR Tesseract, sur le serveur, sans IA) ----------
const run = (cmd, args, ms) => new Promise((ok, ko) => execFile(cmd, args, { timeout: ms, maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => e ? ko(Object.assign(e, { stderr: err })) : ok(out)));
const amountsIn = t => (t.match(/\d{1,3}(?:[ .]?\d{3})*[,.]\d{2}\b/g) || []).length;
const kwIn = t => (t.match(/total|ttc|tva|montant|payer|facture|ticket|carte/gi) || []).length;
async function ocrImage(img) {
  const a = await run('tesseract', [img, 'stdout', '-l', 'fra+eng', '--psm', '4'], 90000).catch(() => '');
  const b = await run('tesseract', [img, 'stdout', '-l', 'fra+eng', '--psm', '6'], 90000).catch(() => '');
  return a + '\n' + b;
}
async function ocrPhoto(f, tmp) {
  // nettoyage de la photo : orientation du téléphone, gris, taille utile, contraste ; puis essais de rotation si besoin
  let base = f, prepped = false;
  try {
    base = path.join(tmp, 'base.png');
    await run('convert', [f + '[0]', '-auto-orient', '-colorspace', 'Gray', '-resize', '3000x3000>', '-resize', '1800x1800<', base], 60000);
    prepped = true;
  } catch (e) { base = f; }
  let best = { text: await ocrImage(base).catch(() => ''), score: -1 };
  best.score = amountsIn(best.text) * 3 + kwIn(best.text);
  if (prepped && best.score < 10) {
    const tries = [['up', ['-resize', '160%']], ['lvl', ['-level', '10%,85%']], ['r180', ['-rotate', '180']], ['r90', ['-rotate', '90']], ['r270', ['-rotate', '270']], ['bw', ['-lat', '35x35-6%']], ['r180u', ['-rotate', '180', '-resize', '160%']], ['r90u', ['-rotate', '90', '-resize', '160%']], ['r270u', ['-rotate', '270', '-resize', '160%']]];
    for (const [tag, args] of tries) {
      const out = path.join(tmp, tag + '.png');
      try { await run('convert', [base, ...args, out], 30000); } catch (e) { continue; }
      const text = await ocrImage(out).catch(() => '');
      const score = amountsIn(text) * 3 + kwIn(text);
      if (score > best.score) best = { text, score };
      if (best.score >= 14) break;
    }
  }
  return best.text;
}
async function ocrFile(f) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-'));
  try {
    if (/\.pdf$/i.test(f)) {
      await run('pdftoppm', ['-r', '250', '-png', '-f', '1', '-l', '3', f, path.join(tmp, 'p')], 60000);
      let text = '';
      for (const im of fs.readdirSync(tmp).filter(n => n.endsWith('.png')).sort()) text += await ocrPhoto(path.join(tmp, im), tmp) + '\n';
      return text;
    }
    return await ocrPhoto(f, tmp);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- sessions ----------
const SECRET_FILE = path.join(DATA, '.secret');
if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = fs.readFileSync(SECRET_FILE, 'utf8').trim();
const SESSION_DAYS = 30;
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('hex');
// ---------- utilisateurs : l'administrateur voit tout, les autres seulement les sociétés autorisées ----------
const USERS_FILE = path.join(DATA, 'utilisateurs.json');
let users = {};
try { if (fs.existsSync(USERS_FILE)) users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); } catch (e) { console.error('utilisateurs.json illisible'); }
const saveUsers = () => { const t = USERS_FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(users), { mode: 0o600 }); fs.renameSync(t, USERS_FILE); };
const LOGIN_RE = /^[a-z0-9][a-z0-9._@-]{2,60}$/;
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
function checkUser(login, pw) {
  const u = users[login]; if (!u) { hashPw(pw, 'x'.repeat(32)); return null; }
  const a = Buffer.from(hashPw(pw, u.salt), 'hex'), b = Buffer.from(u.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? login : null;
}
const b64 = v => Buffer.from(v).toString('base64url');
// ---------- sécurité : double authentification (TOTP), générations de session, journal des connexions ----------
const SEC_FILE = path.join(DATA, 'securite.json');
let sec = { admin: { gen: 1 } };
try { if (fs.existsSync(SEC_FILE)) sec = JSON.parse(fs.readFileSync(SEC_FILE, 'utf8')); } catch (e) { console.error('securite.json illisible'); }
const saveSec = () => { const t = SEC_FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(sec), { mode: 0o600 }); fs.renameSync(t, SEC_FILE); };
const acct = login => login === 'admin' ? (sec.admin = sec.admin || { gen: 1 }) : users[login];
const TOTP_ON = process.env.COMPTA_2FA === '1';   // double authentification : désactivée pour l'instant, réactivable
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = buf => { let bits = 0, val = 0, out = ''; for (const x of buf) { val = (val << 8) | x; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) out += B32[(val << (5 - bits)) & 31]; return out; };
const b32dec = str => { let bits = 0, val = 0; const out = []; for (const ch of String(str).replace(/=+$/, '').toUpperCase()) { const i = B32.indexOf(ch); if (i < 0) continue; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
function hotp(secret, counter) { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(counter)); const h = crypto.createHmac('sha1', b32dec(secret)).update(b).digest(); const o = h[h.length - 1] & 15; return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0'); }
function checkTotp(a, code, secret) {
  code = String(code || '').replace(/\s/g, ''); secret = secret || (a.totp && a.totp.secret);
  if (!secret || !/^\d{6}$/.test(code)) return false;
  const step = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) { const st = step + d; if (st <= (a.totp && a.totp.last || 0)) continue; const x = Buffer.from(hotp(secret, st)), y = Buffer.from(code); if (crypto.timingSafeEqual(x, y)) { if (a.totp) a.totp.last = st; return true; } }
  return false;
}
function useRecovery(a, code) { const h = crypto.createHash('sha256').update(String(code || '').replace(/[\s-]/g, '').toUpperCase()).digest('hex'); const L = (a.totp && a.totp.recovery) || []; const i = L.indexOf(h); if (i < 0) return false; L.splice(i, 1); return true; }
const persistAcct = login => login === 'admin' ? saveSec() : saveUsers();
const LOG_FILE = path.join(DATA, 'connexions.log');
function logLogin(ev) { try { if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2e6) fs.renameSync(LOG_FILE, LOG_FILE + '.1'); fs.appendFileSync(LOG_FILE, JSON.stringify(Object.assign({ t: new Date().toISOString() }, ev)) + '\n', { mode: 0o600 }); } catch (e) {} }
function makeToken(login = 'admin') { const exp = Date.now() + SESSION_DAYS * 864e5; const a = acct(login) || {}; const body = exp + '.' + b64(login) + '.' + (a.gen || 1); return body + '.' + sign(body); }
const makePre = login => { const body = (Date.now() + 5 * 60e3) + '.' + b64(login) + '.pre'; return body + '.' + sign(body); };
function preUser(t) { const p = String(t || '').split('.'); if (p.length !== 4 || p[2] !== 'pre' || Number(p[0]) < Date.now()) return null; const body = p.slice(0, 3).join('.'); const g = Buffer.from(sign(body)), x = Buffer.from(p[3]); return g.length === x.length && crypto.timingSafeEqual(g, x) ? Buffer.from(p[1], 'base64url').toString() : null; }
function tokenUser(t) {
  if (!t) return null;
  const parts = t.split('.');
  let exp, login, body, sig;
  let gen;
  if (parts.length === 4 && parts[2] !== 'pre') { exp = parts[0]; login = Buffer.from(parts[1], 'base64url').toString(); gen = Number(parts[2]); body = parts.slice(0, 3).join('.'); sig = parts[3]; }
  else return null;
  if (!exp || !sig || Number(exp) < Date.now()) return null;
  const good = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (!(good.length === got.length && crypto.timingSafeEqual(good, got))) return null;
  const a0 = acct(login); if (!a0 || (a0.gen || 1) !== gen) return null;
  if (login === 'admin') return { login: 'admin', role: 'admin', societes: null, lecture: false };
  const u = users[login]; if (!u) return null;
  return { login, role: u.role, societes: u.role === 'superadmin' ? null : (u.societes || []), lecture: u.role === 'superadmin' ? false : !!u.lecture };
}
const validToken = t => !!tokenUser(t);
const isSuper = u => !!u && (u.role === 'admin' || u.role === 'superadmin');
const canSee = (u, id) => isSuper(u) || (u.societes || []).includes(id || 'main');
function cookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; }
function passwordOk(p) {
  const a = crypto.createHash('sha256').update(String(p)).digest(), b = crypto.createHash('sha256').update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}
const attempts = new Map(); // limite les essais par adresse IP et par compte (15 minutes)
function tooMany(key, max = 10) {
  const now = Date.now(), a = (attempts.get(key) || []).filter(t => now - t < 15 * 60e3);
  attempts.set(key, a);
  return a.length >= max;
}
const fail = key => { if (!attempts.has(key)) attempts.set(key, []); attempts.get(key).push(Date.now()); };
const pause = ms => new Promise(r => setTimeout(r, ms));
const hits = new Map(); // freine les rafales de requêtes (900 par minute et par IP)
setInterval(() => hits.clear(), 60e3).unref();

// ---------- utilitaires HTTP ----------
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Permitted-Cross-Domain-Policies': 'none' };
const CSP_PAGE = "default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' https://recherche-entreprises.api.gouv.fr https://cdnjs.cloudflare.com; worker-src 'self' blob: https://cdnjs.cloudflare.com; frame-src 'self' blob:; object-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const CSP_LOGIN = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  const h = Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, SEC_HEADERS, extra);
  if (res.__https) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (/^text\/html/.test(type) && !h['Content-Security-Policy']) h['Content-Security-Policy'] = CSP_LOGIN;
  res.writeHead(code, h);
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.heic': 'image/heic', '.heif': 'image/heic', '.gif': 'image/gif', '.xml': 'text/plain; charset=utf-8', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel' };
const ATTACH = new Set(['.docx', '.xlsx', '.doc', '.xls']);
function contentOk(ext, b) {  // le contenu doit correspondre à l'extension (un faux PDF est refusé)
  const h = b.subarray(0, 16), s = h.toString('latin1');
  switch (ext) {
    case '.pdf': return b.subarray(0, 1024).toString('latin1').includes('%PDF-');
    case '.png': return h[0] === 0x89 && s.slice(1, 4) === 'PNG';
    case '.jpg': case '.jpeg': return h[0] === 0xff && h[1] === 0xd8;
    case '.gif': return s.startsWith('GIF8');
    case '.webp': return s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP';
    case '.heic': case '.heif': return s.slice(4, 8) === 'ftyp';
    case '.xml': return /^\s*(\ufeff)?\s*</.test(b.subarray(0, 200).toString('utf8'));
    case '.docx': case '.xlsx': return s.startsWith('PK');
    case '.doc': case '.xls': return h[0] === 0xd0 && h[1] === 0xcf;
    default: return false;
  }
}
// propriétaire de chaque fichier déposé : un client ne peut pas ouvrir les fichiers d'une autre société
const OWN_FILE = path.join(DATA, 'fichiers-societes.json');
let owners = {};
try { if (fs.existsSync(OWN_FILE)) owners = JSON.parse(fs.readFileSync(OWN_FILE, 'utf8')); } catch (e) {}
const saveOwners = () => { const t = OWN_FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(owners), { mode: 0o600 }); fs.renameSync(t, OWN_FILE); };

const codePage = (err) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ma compta · code de sécurité</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#b8f5d0;font:16px/1.5 system-ui,sans-serif;color:#0b0b0b}form{background:#fff;padding:32px;border-radius:10px;width:min(360px,92vw)}h1{margin:0 0 8px;font-size:26px}input{display:block;width:100%;box-sizing:border-box;font-size:22px;letter-spacing:4px;text-align:center;padding:10px;margin:6px 0 16px;border:1.5px solid #ccc;border-radius:6px}button{width:100%;font:600 16px system-ui;padding:12px;border:0;border-radius:6px;background:#0b0b0b;color:#fff;cursor:pointer}.e{color:#c4261d;margin:0 0 12px}p{color:#444;font-size:14px}a{color:#0b0b0b}</style></head>
<body><form method="post" action="/login/code"><h1>Code de sécurité</h1><p>Ouvre ton application d'authentification (Google Authenticator, Microsoft Authenticator…) et tape le code à 6 chiffres. Tu peux aussi utiliser un code de secours.</p>${err ? `<p class="e">${err}</p>` : ''}<input name="code" inputmode="numeric" autocomplete="one-time-code" autofocus required maxlength="14"><button>Valider</button><p><a href="/login">Recommencer</a></p></form></body></html>`;
const SIGNUP_ON = process.env.COMPTA_INSCRIPTION !== '0';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const signupPage = (err, v = {}) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ma compta · créer un compte</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#b8f5d0;font:16px/1.5 system-ui,sans-serif;color:#0b0b0b}form{background:#fff;padding:32px;border-radius:10px;width:min(420px,92vw);margin:24px 0}h1{margin:0 0 6px;font-size:28px}input{display:block;width:100%;box-sizing:border-box;font-size:16px;padding:10px;margin:6px 0 14px;border:1.5px solid #ccc;border-radius:6px}button{width:100%;font:600 16px system-ui;padding:12px;border:0;border-radius:6px;background:#0b0b0b;color:#fff;cursor:pointer}.e{color:#c4261d;margin:0 0 12px}p{color:#444;font-size:14px}a{color:#0b0b0b}small{color:#666}</style></head>
<body><form method="post" action="/inscription"><h1>Créer un compte</h1><p>Ton compte et ta société sont créés tout de suite. Ta comptabilité n'est visible que par toi et par les super administrateurs.</p>${err ? `<p class="e">${esc(err)}</p>` : ''}
<label>Ton nom<input name="nom" required maxlength="120" autocomplete="name" value="${esc(v.nom)}"></label>
<label>E-mail (ce sera ton identifiant)<input name="email" type="email" required maxlength="120" autocomplete="email" autocapitalize="none" value="${esc(v.email)}"></label>
<label>Mot de passe <small>(10 caractères au moins)</small><input name="password" type="password" required minlength="10" autocomplete="new-password"></label>
<label>Confirme le mot de passe<input name="password2" type="password" required minlength="10" autocomplete="new-password"></label>
<label>Nom de ta société<input name="societe" required maxlength="120" value="${esc(v.societe)}"></label>
<label>SIRET <small>(facultatif)</small><input name="siret" inputmode="numeric" maxlength="17" value="${esc(v.siret)}"></label>
<button>Créer mon compte</button><p><a href="/login">J'ai déjà un compte</a></p></form></body></html>`;
const loginPage = (err) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ma compta · connexion</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#b8f5d0;font:16px/1.5 system-ui,sans-serif;color:#0b0b0b}form{background:#fff;padding:32px;border-radius:10px;width:min(360px,92vw)}h1{margin:0 0 16px;font-size:28px}input{display:block;width:100%;box-sizing:border-box;font-size:16px;padding:10px;margin:6px 0 16px;border:1.5px solid #ccc;border-radius:6px}button{width:100%;font:600 16px system-ui;padding:12px;border:0;border-radius:6px;background:#0b0b0b;color:#fff;cursor:pointer}.e{color:#c4261d;margin:0 0 12px}</style></head>
<body><form method="post" action="/login"><h1>Ma compta</h1>${err ? `<p class="e">${err}</p>` : ''}<label>E-mail ou identifiant <small>(vide pour l'administrateur principal)</small><input name="login" autocomplete="username" autocapitalize="none"></label><label>Mot de passe<input type="password" name="password" required autocomplete="current-password"></label><button>Se connecter</button>${SIGNUP_ON ? '<p style="text-align:center;margin:16px 0 0"><a href="/inscription" style="color:#0b0b0b">Créer un compte</a></p>' : ''}</form></body></html>`;

// ---------- annuaire des entreprises (recherche-entreprises.api.gouv.fr, gratuit, sans clé) ----------
const FORMES = { '5710': 'SAS', '5720': 'SASU', '5499': 'SARL', '5498': 'EURL', '5599': 'SA', '5505': 'SA', '5485': 'SARL', '6540': 'SCI', '1000': 'Entrepreneur individuel', '5202': 'SNC' };
const tvaFr = siren => 'FR' + String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0') + siren;
async function entreprise(res, q) {
  q = String(q || '').replace(/\D/g, '');
  if (q.length !== 9 && q.length !== 14) return send(res, 400, { error: 'invalid', message: 'Tape un SIREN (9 chiffres) ou un SIRET (14 chiffres).' });
  try {
    const r = await fetch('https://recherche-entreprises.api.gouv.fr/search?per_page=1&q=' + q, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
    if (r.status === 429) return send(res, 429, { error: 'busy', message: 'Trop de recherches d\'un coup, réessaie dans quelques secondes.' });
    if (!r.ok) return send(res, 502, { error: 'upstream', message: 'L\'annuaire des entreprises ne répond pas, réessaie plus tard.' });
    const j = await r.json();
    const e = (j.results || []).find(x => x.siren === q.slice(0, 9));
    if (!e) return send(res, 404, { error: 'not_found', message: 'Aucune entreprise trouvée avec ce numéro (ou ses informations ne sont pas publiques).' });
    const et = (q.length === 14 && (e.matching_etablissements || []).find(x => x.siret === q)) || e.siege || {};
    const ville = [et.code_postal, et.libelle_commune].filter(Boolean).join(' ');
    let adresse = String(et.adresse || '');
    if (et.code_postal) adresse = adresse.split(' ' + et.code_postal)[0];
    const tva = (e.tva && typeof e.tva === 'object' && (e.tva.tva_intracommunautaire || e.tva.numero)) || tvaFr(e.siren);
    send(res, 200, {
      nom: e.nom_raison_sociale || e.nom_complet || '', siren: e.siren, siret: et.siret || '',
      adresse: adresse.trim(), ville, tva: String(tva), forme: FORMES[e.nature_juridique] || '',
      rcs: et.libelle_commune ? et.libelle_commune : '', naf: et.activite_principale || e.activite_principale || '', idcc: [...new Set([...(et.liste_idcc || []), ...((e.complements || {}).liste_idcc || [])])], creation: e.date_creation || '', dirigeant: ((e.dirigeants || []).find(d => d.nom && !/NON-DIFFUSIBLE/.test(d.nom)) || {}).nom ? [((e.dirigeants || []).find(d => d.nom && !/NON-DIFFUSIBLE/.test(d.nom))).prenoms, ((e.dirigeants || []).find(d => d.nom && !/NON-DIFFUSIBLE/.test(d.nom))).nom].filter(Boolean).join(' ') : '', ferme: et.etat_administratif === 'F' || e.etat_administratif === 'C'
    });
  } catch (err) {
    send(res, 502, { error: 'upstream', message: 'L\'annuaire des entreprises ne répond pas, réessaie plus tard.' });
  }
}

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    // adresse réelle : la dernière ajoutée par le proxy de Coolify (la première peut être inventée par l'attaquant)
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
    const ip = xff.length ? xff[xff.length - 1] : req.socket.remoteAddress;
    const secure = req.headers['x-forwarded-proto'] === 'https';
    res.__https = secure;
    const hn = (hits.get(ip) || 0) + 1; hits.set(ip, hn);
    if (hn > 900) return send(res, 429, { error: 'rate', message: 'Trop de requêtes, réessaie dans une minute.' }, 'application/json; charset=utf-8', { 'Retry-After': '60' });
    const ua = String(req.headers['user-agent'] || '').slice(0, 160);
    const cookieOpts = `; HttpOnly; SameSite=Strict; Path=/${secure ? '; Secure' : ''}`;
    const openSession = who => { logLogin({ ip, login: who, ok: true, ua }); if (users[who]) { users[who].derniere = new Date().toISOString(); saveUsers(); } res.writeHead(303, Object.assign({ Location: '/', 'Set-Cookie': [`compta=${makeToken(who)}${cookieOpts}; Max-Age=${SESSION_DAYS * 86400}`, `pre=${cookieOpts}; Max-Age=0`] }, SEC_HEADERS)); return res.end(); };

    if (p === '/health') return send(res, 200, { ok: true });
    if (p === '/login' && req.method === 'GET') return send(res, 200, loginPage(''), 'text/html; charset=utf-8');
    if (p === '/login' && req.method === 'POST') {
      const body = new URLSearchParams((await readBody(req, 10000)).toString());
      const lg = String(body.get('login') || '').trim().toLowerCase() || 'admin';
      if (tooMany(ip) || tooMany('compte:' + lg, 20)) { logLogin({ ip, login: lg, ok: false, motif: 'bloqué', ua }); return send(res, 429, loginPage('Trop d\'essais. Réessaie dans 15 minutes.'), 'text/html; charset=utf-8'); }
      const who = lg === 'admin' ? (passwordOk(body.get('password') || '') ? 'admin' : null) : checkUser(lg, body.get('password') || '');
      if (!who) { fail(ip); fail('compte:' + lg); logLogin({ ip, login: lg, ok: false, motif: 'mot de passe', ua }); await pause(600); return send(res, 401, loginPage('Identifiant ou mot de passe incorrect.'), 'text/html; charset=utf-8'); }
      const a = acct(who);
      if (TOTP_ON && a && a.totp && a.totp.enabled) { res.writeHead(303, Object.assign({ Location: '/login/code', 'Set-Cookie': `pre=${makePre(who)}${cookieOpts}; Max-Age=300` }, SEC_HEADERS)); return res.end(); }
      attempts.delete(ip); return openSession(who);
    }
    if (p === '/inscription') {
      if (!SIGNUP_ON) { res.writeHead(303, { Location: '/login' }); return res.end(); }
      if (req.method === 'GET') return send(res, 200, signupPage(''), 'text/html; charset=utf-8');
      if (req.method !== 'POST') return send(res, 405, 'Méthode', 'text/plain; charset=utf-8');
      if (tooMany('inscription:' + ip, 5) || tooMany('inscription:tous', 60)) return send(res, 429, signupPage('Trop de comptes créés depuis cette connexion. Réessaie plus tard.'), 'text/html; charset=utf-8');
      const b = new URLSearchParams((await readBody(req, 10000)).toString());
      const v = { nom: String(b.get('nom') || '').trim().slice(0, 120), email: String(b.get('email') || '').trim().toLowerCase(), societe: String(b.get('societe') || '').trim().slice(0, 120), siret: String(b.get('siret') || '').replace(/\D/g, '').slice(0, 14) };
      const pw = String(b.get('password') || '');
      let err = '';
      if (!v.nom || !v.societe) err = 'Indique ton nom et le nom de ta société.';
      else if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(v.email) || !LOGIN_RE.test(v.email)) err = 'Adresse e-mail invalide.';
      else if (users[v.email] || v.email === 'admin') err = 'Un compte existe déjà avec cet e-mail.';
      else if (pw.length < 10) err = 'Le mot de passe doit faire 10 caractères au moins.';
      else if (pw !== String(b.get('password2') || '')) err = 'Les deux mots de passe ne sont pas identiques.';
      else if (pw.toLowerCase().includes(v.email.split('@')[0]) || /^(.)\1+$/.test(pw) || /^(0123456789|1234567890|azertyuiop|motdepasse)/i.test(pw)) err = 'Mot de passe trop facile à deviner.';
      if (err) { fail('inscription:' + ip); return send(res, 400, signupPage(err, v), 'text/html; charset=utf-8'); }
      const sidN = createSoc(v.societe); const st = storeOf(sidN);
      st.db.config.societe = { nom: v.societe, siret: v.siret }; persist(st);
      const salt = crypto.randomBytes(16).toString('hex');
      users[v.email] = { role: 'client', nom: v.nom, societes: [sidN], lecture: false, salt, hash: hashPw(pw, salt), gen: 1, cree: new Date().toISOString(), derniere: '', inscrit: true };
      saveUsers(); fail('inscription:' + ip); fail('inscription:tous');
      logLogin({ ip, login: v.email, ok: true, motif: 'compte créé (' + v.societe + ')', ua });
      logLogin({ ip, login: v.email, ok: true, ua }); users[v.email].derniere = new Date().toISOString(); saveUsers();
      res.writeHead(303, Object.assign({ Location: '/?s=' + sidN, 'Set-Cookie': `compta=${makeToken(v.email)}${cookieOpts}; Max-Age=${SESSION_DAYS * 86400}` }, SEC_HEADERS)); return res.end();
    }
    if (p === '/login/code') {
      const who = preUser(cookies(req).pre);
      if (!who) { res.writeHead(303, { Location: '/login' }); return res.end(); }
      if (req.method === 'GET') return send(res, 200, codePage(''), 'text/html; charset=utf-8');
      if (tooMany(ip) || tooMany('compte:' + who, 20)) return send(res, 429, codePage('Trop d\'essais. Réessaie dans 15 minutes.'), 'text/html; charset=utf-8');
      const code = new URLSearchParams((await readBody(req, 2000)).toString()).get('code');
      const a = acct(who);
      if (a && (checkTotp(a, code) || useRecovery(a, code))) { persistAcct(who); attempts.delete(ip); return openSession(who); }
      fail(ip); fail('compte:' + who); logLogin({ ip, login: who, ok: false, motif: 'code', ua }); await pause(600);
      return send(res, 401, codePage('Code incorrect.'), 'text/html; charset=utf-8');
    }
    if (p === '/logout') { res.writeHead(303, { Location: '/login', 'Set-Cookie': `compta=${cookieOpts}; Max-Age=0` }); return res.end(); }

    const user = tokenUser(cookies(req).compta);
    if (!user) {
      if (p.startsWith('/api/') || p.startsWith('/_blob/')) return send(res, 401, { error: 'login' });
      if (cookies(req).compta) res.setHeader('Set-Cookie', `compta=${cookieOpts}; Max-Age=0`);
      res.writeHead(303, { Location: '/login' }); return res.end();
    }

    // protection CSRF : toute écriture doit venir de la page elle-même
    if (req.method !== 'GET' && req.headers['x-compta'] !== '1') return send(res, 403, { error: 'forbidden' });

    if ((p === '/' || p === '/index.html') && !isSuper(user) && !canSee(user, url.searchParams.get('s') || 'main')) {
      const first = (user.societes || []).find(id => storeOf(id));
      if (!first) return send(res, 403, loginPage('Aucune société ne t\'est encore ouverte. Demande l\'accès à l\'administrateur.'), 'text/html; charset=utf-8');
      res.writeHead(303, { Location: '/?s=' + first }); return res.end();
    }
    // fichiers de l'application (code et styles), envoyés seulement après la connexion
    const ma = p.match(/^\/assets\/([0-9a-z-]+\.[0-9a-f]{10}\.(js|css))$/);
    if (ma && req.method === 'GET') {
      const f = path.join(PUBLIC, 'assets', ma[1]);
      if (!fs.existsSync(f)) return send(res, 404, 'Introuvable', 'text/plain; charset=utf-8');
      return send(res, 200, fs.readFileSync(f), ma[2] === 'js' ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8', { 'Cache-Control': 'private, max-age=31536000, immutable' });
    }
    if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), 'text/html; charset=utf-8', { 'Content-Security-Policy': CSP_PAGE });

    const sid = req.headers['x-societe'] || url.searchParams.get('s') || 'main';
    const st = storeOf(sid);
    if (p.startsWith('/api/securite')) {
      const a = acct(user.login);
      if (p === '/api/securite' && req.method === 'GET') return send(res, 200, { login: user.login, totpDispo: TOTP_ON, totp: TOTP_ON && !!(a.totp && a.totp.enabled), secours: ((a.totp && a.totp.recovery) || []).length });
      const b = req.method === 'POST' ? JSON.parse((await readBody(req, 4000)).toString() || '{}') : {};
      if (p.startsWith('/api/securite/totp') && !TOTP_ON) return send(res, 400, { error: 'off', message: 'La double authentification est désactivée pour l\'instant.' });
      if (p === '/api/securite/totp/start' && req.method === 'POST') {
        if (a.totp && a.totp.enabled) return send(res, 400, { error: 'deja', message: 'La double authentification est déjà active.' });
        a.totpPending = b32enc(crypto.randomBytes(20)); persistAcct(user.login);
        const label = encodeURIComponent('Ma compta:' + user.login);
        return send(res, 200, { secret: a.totpPending, uri: `otpauth://totp/${label}?secret=${a.totpPending}&issuer=${encodeURIComponent('Ma compta')}&algorithm=SHA1&digits=6&period=30` });
      }
      if (p === '/api/securite/totp/confirm' && req.method === 'POST') {
        if (!a.totpPending || !checkTotp({}, b.code, a.totpPending)) return send(res, 400, { error: 'code', message: 'Code incorrect : vérifie l\'heure de ton téléphone et réessaie.' });
        const codes = Array.from({ length: 10 }, () => crypto.randomBytes(5).toString('hex').toUpperCase().replace(/(.{5})(.{5})/, '$1-$2'));
        a.totp = { enabled: true, secret: a.totpPending, last: 0, recovery: codes.map(c => crypto.createHash('sha256').update(c.replace('-', '')).digest('hex')) };
        delete a.totpPending; a.gen = (a.gen || 1) + 1; persistAcct(user.login); logLogin({ ip, login: user.login, ok: true, motif: 'double authentification activée', ua });
        res.setHeader('Set-Cookie', `compta=${makeToken(user.login)}${cookieOpts}; Max-Age=${SESSION_DAYS * 86400}`);
        return send(res, 200, { ok: true, secours: codes });
      }
      if (p === '/api/securite/totp/disable' && req.method === 'POST') {
        if (!(a.totp && a.totp.enabled) || !(checkTotp(a, b.code) || useRecovery(a, b.code))) return send(res, 400, { error: 'code', message: 'Code incorrect.' });
        delete a.totp; persistAcct(user.login); logLogin({ ip, login: user.login, ok: true, motif: 'double authentification désactivée', ua });
        return send(res, 200, { ok: true });
      }
      if (p === '/api/securite/deconnexion' && req.method === 'POST') {
        a.gen = (a.gen || 1) + 1; persistAcct(user.login); logLogin({ ip, login: user.login, ok: true, motif: 'tous les appareils déconnectés', ua });
        res.setHeader('Set-Cookie', `compta=${makeToken(user.login)}${cookieOpts}; Max-Age=${SESSION_DAYS * 86400}`);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/securite/journal' && req.method === 'GET') {
        if (!isSuper(user)) return send(res, 403, { error: 'forbidden' });
        let L = []; try { L = fs.readFileSync(LOG_FILE, 'utf8').trim().split('\n').slice(-300).reverse().map(l => JSON.parse(l)); } catch (e) {}
        return send(res, 200, L);
      }
      return send(res, 404, { error: 'not_found' });
    }
    if (p === '/api/moi' && req.method === 'GET') return send(res, 200, { login: user.login, role: user.role, lecture: user.lecture });
    if (p === '/api/societes' && req.method === 'GET') return send(res, 200, socList().filter(x => canSee(user, x.id)));
    if (p.startsWith('/api/utilisateurs')) {
      if (!isSuper(user)) return send(res, 403, { error: 'forbidden', message: 'Réservé aux super administrateurs' });
      if (req.method === 'GET') return send(res, 200, Object.entries(users).map(([login, u]) => ({ login, nom: u.nom || '', role: u.role, societes: u.societes || [], lecture: !!u.lecture, cree: u.cree || '', derniere: u.derniere || '', inscrit: !!u.inscrit })));
      if (req.method === 'POST') {
        const b = JSON.parse((await readBody(req, 20000)).toString() || '{}');
        const login = String(b.login || '').trim().toLowerCase();
        if (!LOGIN_RE.test(login) || login === 'admin') return send(res, 400, { error: 'invalid', message: 'Identifiant : 3 caractères au moins, lettres minuscules, chiffres, point, tiret ou @' });
        const old = users[login];
        if (!old && String(b.password || '').length < 10) return send(res, 400, { error: 'invalid', message: 'Mot de passe : 10 caractères au moins' });
        if (b.password && String(b.password).length < 10) return send(res, 400, { error: 'invalid', message: 'Mot de passe : 10 caractères au moins' });
        const u = { role: ['comptable', 'superadmin'].includes(b.role) ? b.role : 'client', nom: String(b.nom ?? (old && old.nom) ?? '').slice(0, 120), societes: (Array.isArray(b.societes) ? b.societes : []).filter(id => storeOf(id)), lecture: b.role === 'superadmin' ? false : !!b.lecture, cree: (old && old.cree) || new Date().toISOString(), derniere: (old && old.derniere) || '', inscrit: !!(old && old.inscrit) };
        if (old && old.role !== u.role) u.gen = (old.gen || 1) + 1;
        if (b.password) { u.salt = crypto.randomBytes(16).toString('hex'); u.hash = hashPw(b.password, u.salt); u.gen = ((old && old.gen) || 1) + 1; } else { u.salt = old.salt; u.hash = old.hash; u.gen = u.gen || old.gen || 1; }
        if (old && old.totp) u.totp = old.totp;
        users[login] = u; saveUsers(); return send(res, 200, { ok: true });
      }
      const dm = p.match(/^\/api\/utilisateurs\/([^/]+)$/);
      if (req.method === 'DELETE' && dm) { const lgd = decodeURIComponent(dm[1]); if (lgd === user.login) return send(res, 400, { error: 'self', message: 'Tu ne peux pas supprimer ton propre compte.' }); delete users[lgd]; saveUsers(); return send(res, 200, { ok: true }); }
      return send(res, 405, { error: 'method' });
    }
    if (p === '/api/societes' && req.method === 'POST' && !isSuper(user)) return send(res, 403, { error: 'forbidden', message: 'Seul un super administrateur peut ajouter une société' });
    if (p.startsWith('/api/') && p !== '/api/societes' && p !== '/api/entreprise' && p !== '/api/upload') {
      if (!st) return send(res, 404, { error: 'societe', message: 'Société introuvable' });
      if (!canSee(user, st.id)) return send(res, 403, { error: 'forbidden', message: 'Tu n\'as pas accès à cette société' });
    }
    if (user.lecture && req.method !== 'GET') return send(res, 403, { error: 'read_only', message: 'Accès en lecture seule' });
    if (p === '/api/societes' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 10000)).toString() || '{}');
      if (Object.keys(stores).length >= 50) return send(res, 400, { error: 'limit', message: '50 sociétés au maximum' });
      return send(res, 200, { id: createSoc(b.nom) });
    }
    const db = st && st.db;
    if (p === '/api/all' && req.method === 'GET') return send(res, 200, db);
    let mo = p.match(/^\/api\/ocr\/([a-f0-9]{32}\.[a-z0-9]{1,5})$/);
    if (mo && req.method === 'GET') {
      const f = path.join(UPLOADS, mo[1]);
      if (!fs.existsSync(f)) return send(res, 404, { error: 'not_found', message: 'Fichier introuvable' });
      try { return send(res, 200, { text: await ocrFile(f) }); }
      catch (e) { return send(res, e.code === 'ENOENT' ? 501 : 500, { error: e.code === 'ENOENT' ? 'no_ocr' : 'ocr', message: e.code === 'ENOENT' ? 'La lecture des photos n\'est pas installée sur le serveur (redéploie avec le nouveau Dockerfile)' : 'Lecture impossible' }); }
    }
    if (p === '/api/rapprocher' && req.method === 'POST') return send(res, 200, { rattachees: reconcile(st) });
    if (p === '/api/ia' && req.method === 'GET') return send(res, 200, { configure: !!AI_KEY, modele: AI_MODEL });
    if (p === '/api/ia/lire' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 10000)).toString() || '{}');
      if (!/^[a-f0-9]{32}\.[a-z0-9]{1,5}$/.test(String(b.fileId || ''))) return send(res, 400, { error: 'invalid', message: 'Fichier invalide' });
      try { return send(res, 200, await aiRead(b.fileId, st)); }
      catch (e) { return send(res, e.code === 'no_key' ? 501 : 502, { error: e.code || 'ia', message: e.message }); }
    }
    if (p === '/api/qonto' && req.method === 'GET') return send(res, 200, { configure: !!QONTO_AUTH && st.id === 'main', enCours: qState.running, ...(db.config.qonto || {}) });
    if (p === '/api/qonto/sync' && req.method === 'POST') return send(res, 200, st.id !== 'main' ? { ok: false, error: 'La synchronisation Qonto est réglée pour la société principale' } : await qontoSync(url.searchParams.get('full') === '1'));

    let m = p.match(/^\/api\/doc\/([a-z]+)\/([^/]+)$/);
    if (m) {
      const col = m[1], id = decodeURIComponent(m[2]);
      if (!COLLECTIONS.includes(col) || !ID_RE.test(id)) return send(res, 400, { error: 'invalid_argument' });
      if (req.method === 'DELETE') { delete db[col][id]; persist(st); return send(res, 200, { ok: true, version: db.version }); }
      const data = JSON.parse((await readBody(req, 512 * 1024)).toString() || '{}');
      if (!data || typeof data !== 'object' || Array.isArray(data)) return send(res, 400, { error: 'invalid_argument' });
      if (req.method === 'PUT') db[col][id] = data;
      else if (req.method === 'PATCH') { if (!db[col][id]) return send(res, 400, { error: 'invalid_argument' }); db[col][id] = merge(db[col][id], data); }
      else return send(res, 405, { error: 'method' });
      persist(st);
      if (col === 'pieces' || col === 'banque') scheduleReconcile(st);
      return send(res, 200, { ok: true, version: db.version });
    }

    if (p === '/api/upload' && req.method === 'POST') {
      const name = decodeURIComponent(req.headers['x-filename'] || 'fichier');
      const ext = (path.extname(name).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || [''])[0];
      if (!MIME[ext]) return send(res, 400, { error: 'unsupported_type', message: 'Seuls les PDF, les images et les factures électroniques XML sont acceptés.' });
      if (user.lecture) return send(res, 403, { error: 'read_only', message: 'Accès en lecture seule' });
      const sidU = req.headers['x-societe'] || 'main';
      if (!storeOf(sidU) || !canSee(user, sidU)) return send(res, 403, { error: 'forbidden' });
      const buf = await readBody(req, MAX_UPLOAD);
      if (!contentOk(ext, buf)) return send(res, 400, { error: 'unsupported_type', message: 'Le contenu du fichier ne correspond pas à son extension.' });
      const id = crypto.randomBytes(16).toString('hex') + ext;
      fs.writeFileSync(path.join(UPLOADS, id), buf, { mode: 0o600 });
      owners[id] = storeOf(sidU).id; saveOwners();
      return send(res, 200, { id, url: '/_blob/' + id, sizeBytes: buf.length });
    }

    if (p === '/api/entreprise' && req.method === 'GET') return entreprise(res, url.searchParams.get('q'));

    m = p.match(/^\/_blob\/([a-f0-9]{32}\.[a-z0-9]{1,5})$/);
    if (m && req.method === 'GET') {
      const f = path.join(UPLOADS, m[1]);
      if (!fs.existsSync(f)) return send(res, 404, 'Introuvable', 'text/plain; charset=utf-8');
      const own = owners[m[1]];
      if (!isSuper(user) && !(own ? canSee(user, own) : canSee(user, 'main'))) return send(res, 404, 'Introuvable', 'text/plain; charset=utf-8');
      const ext = path.extname(f), extra = { 'Content-Disposition': ATTACH.has(ext) ? 'attachment' : 'inline', 'Cache-Control': 'private, max-age=86400' };
      if (ext !== '.pdf') extra['Content-Security-Policy'] = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";
      return send(res, 200, fs.readFileSync(f), MIME[ext] || 'application/octet-stream', extra);
    }

    send(res, 404, 'Introuvable', 'text/plain; charset=utf-8');
  } catch (e) {
    if (e.message === 'too_large') return send(res, 413, { error: 'too_large', message: 'Fichier trop lourd (20 Mo maximum).' });
    console.error(e);
    send(res, 500, { error: 'server', message: 'Erreur serveur, réessaie.' });
  }
});
server.headersTimeout = 20000; server.requestTimeout = 120000; server.keepAliveTimeout = 5000;
server.listen(PORT, HOST, () => console.log(`Ma compta tourne sur http://${HOST}:${PORT} (données dans ${DATA})`));
