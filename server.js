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
const COLLECTIONS = ['factures', 'achats', 'banque', 'config', 'clients', 'devis', 'paie', 'produits', 'pieces'];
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

function backupDaily() {
  const d = new Date();
  const name = `db-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const f = path.join(BACKUPS, name);
  if (!fs.existsSync(f) && fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, f);
}
function persist() {
  db.version++;
  backupDaily();
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, DB_FILE);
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
  if (keyOf(b.libelle).split(' ').filter(w => w.length > 3 && !GENERIC.has(w)).some(w => tx.includes(w))) s += 40;
  if (p.date) { const d = days(b.date, p.date); if (d < -7 || d > 60) return null; s += 20 - Math.min(20, Math.abs(d) / 2); }
  return s;
}
function reconcile() {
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
  if (n) { persist(); console.log(`Rapprochement : ${n} facture(s) rattachée(s) à la banque`); }
  return n;
}
let recT = null;
const scheduleReconcile = () => { clearTimeout(recT); recT = setTimeout(() => { try { reconcile(); } catch (e) { console.error(e); } }, 400); };
setInterval(() => { try { reconcile(); } catch (e) { console.error(e); } }, 3600e3);

// ---------- lecture des photos et PDF scannés (OCR Tesseract, sur le serveur, sans IA) ----------
const run = (cmd, args, ms) => new Promise((ok, ko) => execFile(cmd, args, { timeout: ms, maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => e ? ko(Object.assign(e, { stderr: err })) : ok(out)));
async function ocrFile(f) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-'));
  try {
    let imgs = [f];
    if (/\.pdf$/i.test(f)) {
      await run('pdftoppm', ['-r', '250', '-png', '-f', '1', '-l', '3', f, path.join(tmp, 'p')], 60000);
      imgs = fs.readdirSync(tmp).filter(n => n.endsWith('.png')).sort().map(n => path.join(tmp, n));
    }
    let text = '';
    for (const im of imgs) text += await run('tesseract', [im, 'stdout', '-l', 'fra+eng', '--psm', '4'], 90000) + '\n';
    return text;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- sessions ----------
const SECRET_FILE = path.join(DATA, '.secret');
if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = fs.readFileSync(SECRET_FILE, 'utf8').trim();
const SESSION_DAYS = 30;
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('hex');
function makeToken() { const exp = Date.now() + SESSION_DAYS * 864e5; return exp + '.' + sign(String(exp)); }
function validToken(t) {
  if (!t) return false;
  const [exp, sig] = t.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = Buffer.from(sign(exp)), got = Buffer.from(sig);
  return good.length === got.length && crypto.timingSafeEqual(good, got);
}
function cookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; }
function passwordOk(p) {
  const a = crypto.createHash('sha256').update(String(p)).digest(), b = crypto.createHash('sha256').update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}
const attempts = new Map(); // limite les essais de mot de passe par IP
function tooMany(ip) {
  const now = Date.now(), a = (attempts.get(ip) || []).filter(t => now - t < 15 * 60e3);
  attempts.set(ip, a);
  return a.length >= 10;
}

// ---------- utilitaires HTTP ----------
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' };
function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, SEC_HEADERS, extra));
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
const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.heic': 'image/heic', '.gif': 'image/gif' };

const loginPage = (err) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ma compta · connexion</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#b8f5d0;font:16px/1.5 system-ui,sans-serif;color:#0b0b0b}form{background:#fff;padding:32px;border-radius:10px;width:min(360px,92vw)}h1{margin:0 0 16px;font-size:28px}input{display:block;width:100%;box-sizing:border-box;font-size:16px;padding:10px;margin:6px 0 16px;border:1.5px solid #ccc;border-radius:6px}button{width:100%;font:600 16px system-ui;padding:12px;border:0;border-radius:6px;background:#0b0b0b;color:#fff;cursor:pointer}.e{color:#c4261d;margin:0 0 12px}</style></head>
<body><form method="post" action="/login"><h1>Ma compta</h1>${err ? `<p class="e">${err}</p>` : ''}<label>Mot de passe<input type="password" name="password" autofocus required autocomplete="current-password"></label><button>Se connecter</button></form></body></html>`;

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
      rcs: et.libelle_commune ? et.libelle_commune : '', ferme: et.etat_administratif === 'F' || e.etat_administratif === 'C'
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
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
    const secure = req.headers['x-forwarded-proto'] === 'https';

    if (p === '/health') return send(res, 200, { ok: true });
    if (p === '/login' && req.method === 'GET') return send(res, 200, loginPage(''), 'text/html; charset=utf-8');
    if (p === '/login' && req.method === 'POST') {
      if (tooMany(ip)) return send(res, 429, loginPage('Trop d\'essais. Réessaie dans 15 minutes.'), 'text/html; charset=utf-8');
      const body = new URLSearchParams((await readBody(req, 10000)).toString());
      if (!passwordOk(body.get('password') || '')) { attempts.get(ip).push(Date.now()); return send(res, 401, loginPage('Mot de passe incorrect.'), 'text/html; charset=utf-8'); }
      attempts.delete(ip);
      res.writeHead(303, Object.assign({ Location: '/', 'Set-Cookie': `compta=${makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}` }, SEC_HEADERS));
      return res.end();
    }
    if (p === '/logout') { res.writeHead(303, { Location: '/login', 'Set-Cookie': 'compta=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }); return res.end(); }

    if (!validToken(cookies(req).compta)) {
      if (p.startsWith('/api/') || p.startsWith('/_blob/')) return send(res, 401, { error: 'login' });
      res.writeHead(303, { Location: '/login' }); return res.end();
    }

    // protection CSRF : toute écriture doit venir de la page elle-même
    if (req.method !== 'GET' && req.headers['x-compta'] !== '1') return send(res, 403, { error: 'forbidden' });

    if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), 'text/html; charset=utf-8');

    if (p === '/api/all' && req.method === 'GET') return send(res, 200, db);
    let mo = p.match(/^\/api\/ocr\/([a-f0-9]{32}\.[a-z0-9]{1,5})$/);
    if (mo && req.method === 'GET') {
      const f = path.join(UPLOADS, mo[1]);
      if (!fs.existsSync(f)) return send(res, 404, { error: 'not_found', message: 'Fichier introuvable' });
      if (/\.heic$/i.test(f)) return send(res, 415, { error: 'heic', message: 'Photo au format HEIC : règle ton téléphone en « Le plus compatible » (JPEG)' });
      try { return send(res, 200, { text: await ocrFile(f) }); }
      catch (e) { return send(res, e.code === 'ENOENT' ? 501 : 500, { error: e.code === 'ENOENT' ? 'no_ocr' : 'ocr', message: e.code === 'ENOENT' ? 'La lecture des photos n\'est pas installée sur le serveur (redéploie avec le nouveau Dockerfile)' : 'Lecture impossible' }); }
    }
    if (p === '/api/rapprocher' && req.method === 'POST') return send(res, 200, { rattachees: reconcile() });

    let m = p.match(/^\/api\/doc\/([a-z]+)\/([^/]+)$/);
    if (m) {
      const col = m[1], id = decodeURIComponent(m[2]);
      if (!COLLECTIONS.includes(col) || !ID_RE.test(id)) return send(res, 400, { error: 'invalid_argument' });
      if (req.method === 'DELETE') { delete db[col][id]; persist(); return send(res, 200, { ok: true, version: db.version }); }
      const data = JSON.parse((await readBody(req, 512 * 1024)).toString() || '{}');
      if (!data || typeof data !== 'object' || Array.isArray(data)) return send(res, 400, { error: 'invalid_argument' });
      if (req.method === 'PUT') db[col][id] = data;
      else if (req.method === 'PATCH') { if (!db[col][id]) return send(res, 400, { error: 'invalid_argument' }); db[col][id] = merge(db[col][id], data); }
      else return send(res, 405, { error: 'method' });
      persist();
      if (col === 'pieces' || col === 'banque') scheduleReconcile();
      return send(res, 200, { ok: true, version: db.version });
    }

    if (p === '/api/upload' && req.method === 'POST') {
      const name = decodeURIComponent(req.headers['x-filename'] || 'fichier');
      const ext = (path.extname(name).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || [''])[0];
      if (!MIME[ext]) return send(res, 400, { error: 'unsupported_type', message: 'Seuls les PDF et les images sont acceptés.' });
      const buf = await readBody(req, MAX_UPLOAD);
      const id = crypto.randomBytes(16).toString('hex') + ext;
      fs.writeFileSync(path.join(UPLOADS, id), buf, { mode: 0o600 });
      return send(res, 200, { id, url: '/_blob/' + id, sizeBytes: buf.length });
    }

    if (p === '/api/entreprise' && req.method === 'GET') return entreprise(res, url.searchParams.get('q'));

    m = p.match(/^\/_blob\/([a-f0-9]{32}\.[a-z0-9]{1,5})$/);
    if (m && req.method === 'GET') {
      const f = path.join(UPLOADS, m[1]);
      if (!fs.existsSync(f)) return send(res, 404, 'Introuvable', 'text/plain; charset=utf-8');
      return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream', { 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=86400' });
    }

    send(res, 404, 'Introuvable', 'text/plain; charset=utf-8');
  } catch (e) {
    if (e.message === 'too_large') return send(res, 413, { error: 'too_large', message: 'Fichier trop lourd (20 Mo maximum).' });
    console.error(e);
    send(res, 500, { error: 'server', message: 'Erreur serveur : ' + (e.code || e.message) });
  }
});
server.listen(PORT, HOST, () => console.log(`Ma compta tourne sur http://${HOST}:${PORT} (données dans ${DATA})`));
