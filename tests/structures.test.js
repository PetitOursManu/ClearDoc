/**
 * Tests de la phase 2 : structures, admins de structure, contenu par structure,
 * code d'accès, fiches de paie multiples, PDF protégés, gestion des comptes.
 * Même câblage que server.js, base SQLite en mémoire.
 *
 * Lancer : npm test
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { createAuth } from '../server/auth.js';
import {
  migrateAccounts, provisionBoardAccount, rolesFor, fieldsFor, accountValues, SESSION_COOKIE,
} from '../server/accounts.js';
import { migrateKosmyBoard } from '../server/kosmyBoard.js';
import { createAdminActions, AdminActionError } from '../server/adminActions.js';
import {
  migrateStructures, createStructureAccess, adminScope, setAccountStructures, ACCESS_COOKIE, CODE_THROTTLE,
} from '../server/structures.js';
import { createContentRouter, createUploadsGuard } from '../server/routes/content.js';
import { createAccountsRouter } from '../server/routes/accounts.js';
import { createUploaders, uploadsStaticOptions } from '../server/uploads.js';
import { VISITOR_COOKIE } from '../server/visitor.js';

const SECRET = 'test-secret-for-cleardoc-structures-0123456789';
const PASSWORD = 'phrase de passe solide';
const CODE = 'Bienvenue 2027';

const SCHEMA = `
  CREATE TABLE documents (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
    image_path TEXT DEFAULT NULL, category TEXT NOT NULL DEFAULT 'autres', keywords TEXT NOT NULL DEFAULT '[]',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, video_url TEXT DEFAULT NULL);
  CREATE TABLE categories (id TEXT PRIMARY KEY, title TEXT NOT NULL);
  CREATE TABLE admin_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE login_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, success INTEGER NOT NULL DEFAULT 0,
    ip TEXT, logged_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE payslip_zones (id TEXT PRIMARY KEY, document_id TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
    width REAL NOT NULL, height REAL NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE payslip_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE pdf_files (id TEXT PRIMARY KEY, name TEXT NOT NULL, filename TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE company_pdfs (company_id TEXT NOT NULL, pdf_id TEXT NOT NULL, PRIMARY KEY (company_id, pdf_id));
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at DATETIME);
`;

let app;

function startApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-structures-'));
  const uploadsDir = path.join(dir, 'uploads');
  fs.mkdirSync(uploadsDir);
  const db = new Database(':memory:');
  db.exec(SCHEMA);
  migrateKosmyBoard(db);
  migrateAccounts(db);
  migrateStructures(db);
  migrateStructures(db); // idempotente

  const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value || null;
  const setSetting = (k, v) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, String(v));
  const delSetting = (k) => db.prepare('DELETE FROM settings WHERE key = ?').run(k);
  const actions = createAdminActions({
    db, getSetting, setSetting, delSetting, uploadsDir, videosDir: dir,
    watermarkPath: path.join(dir, 'watermark.png'), remotionDir: path.join(dir, 'no-remotion'),
  });
  const auth = createAuth({ db, jwtSecret: SECRET, secure: false });
  const access = createStructureAccess({ db, jwtSecret: SECRET, secure: false });
  const { imageUpload, pdfUpload } = createUploaders(uploadsDir);
  const sendActionError = (res, err) => {
    if (err instanceof AdminActionError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  };

  const ex = express();
  ex.set('trust proxy', 'loopback');
  ex.use(express.json());
  ex.use(cookieParser());
  ex.use('/uploads', createUploadsGuard({ db, sessions: auth.sessions, access }));
  ex.use('/uploads', express.static(uploadsDir, uploadsStaticOptions));
  ex.use(auth.createAuthRouter());
  ex.use(createContentRouter({
    db, actions, sessions: auth.sessions, access, requireAuth: auth.requireAuth, requireFullAdmin: auth.requireFullAdmin,
    imageUpload, pdfUpload, uploadsDir, sendActionError,
  }));
  ex.use(createAccountsRouter({ db, requireFullAdmin: auth.requireFullAdmin, sessions: auth.sessions }));
  ex.use((err, _req, res, next) => (err?.clientMessage ? res.status(400).json({ error: err.clientMessage }) : next(err)));
  ex.post('/api/categories', auth.requireFullAdmin, (req, res) => res.status(201).json(actions.createCategory(req.body.title)));

  return new Promise((resolve) => {
    const server = http.createServer(ex).listen(0, '127.0.0.1', () => {
      resolve({
        db, actions, uploadsDir, base: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((r) => server.close(r)).then(() => fs.rmSync(dir, { recursive: true, force: true })),
      });
    });
  });
}

/* ---------------- Outils ---------------- */

function cookiesFrom(res) {
  const out = {};
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

/** Requête HTTP ; `jar` : objet des cookies, mis à jour avec ceux reçus. */
async function call(pathname, { method = 'GET', body, jar, ip = '203.0.113.10', form } = {}) {
  const headers = { 'x-forwarded-for': ip };
  if (jar) headers.cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(app.base + pathname, { method, headers, body: payload });
  if (jar) Object.assign(jar, cookiesFrom(res));
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* texte */ }
  return { status: res.status, json, text };
}

async function loginAs(username) {
  const jar = {};
  const r = await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD }, jar, ip: `198.51.100.${username.length}` });
  assert.equal(r.status, 200, `connexion de ${username}`);
  return jar;
}

const pdfForm = (fields) => {
  const form = new FormData();
  form.append('pdf', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'doc.pdf');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
};

let ids;

function seed() {
  const { db, actions } = app;
  for (const t of ['documents', 'payslip_zones', 'payslip_models', 'companies', 'pdf_files', 'company_pdfs',
    'admin_users', 'admin_structures', 'admin_sessions', 'login_throttle', 'login_logs', 'categories']) {
    db.prepare(`DELETE FROM ${t}`).run();
  }
  const hash = bcrypt.hashSync(PASSWORD, 4);
  const insert = db.prepare('INSERT INTO admin_users (id, username, password_hash, role) VALUES (?, ?, ?, ?)');
  insert.run('u-chef', 'chef', hash, 'admin');
  insert.run('u-alice', 'alice', hash, 'structure_admin');
  insert.run('u-bob', 'bob', hash, 'structure_admin');

  const s1 = actions.createCompany('Crèche Les Lutins').id;
  const s2 = actions.createCompany('EHPAD Les Tilleuls', { visibility: 'code', accessCode: CODE }).id;
  const s3 = actions.createCompany('Centre social').id;
  db.prepare('INSERT INTO admin_structures (admin_id, company_id) VALUES (?, ?), (?, ?)').run('u-alice', s1, 'u-bob', s2);

  const d0 = actions.createDocument({ title: 'Salaire de base' }).id;
  const d1 = actions.createDocument({ title: 'Prime crèche', structureId: s1 }).id;
  const d2 = actions.createDocument({ title: 'Prime de nuit EHPAD', structureId: s2 }).id;
  const def = actions.createModel({ name: 'Fiche de paie' }).id;
  ids = { s1, s2, s3, d0, d1, d2, def };
}

before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(seed);

/* ---------------- Tests ---------------- */

describe('explications par structure', () => {
  test('visiteur : communes seulement, ou communes + celles d\'une structure publique', async () => {
    const common = await call('/api/documents');
    assert.deepEqual(common.json.items.map((d) => d.title), ['Salaire de base']);
    const s1 = await call(`/api/documents?structure=${ids.s1}`);
    assert.deepEqual(s1.json.items.map((d) => d.title).sort(), ['Prime crèche', 'Salaire de base']);
    assert.equal(s1.json.locked, undefined);
  });

  test('structure protégée : verrouillée sans code, ouverte avec le bon code (cookie 30 jours)', async () => {
    const jar = {};
    const locked = await call(`/api/documents?structure=${ids.s2}`, { jar });
    assert.equal(locked.json.locked, true);
    assert.deepEqual(locked.json.items.map((d) => d.title), ['Salaire de base']);
    assert.equal((await call(`/api/documents/${ids.d2}`, { jar })).status, 403);

    assert.equal((await call(`/api/companies/${ids.s2}/unlock`, { method: 'POST', body: { code: 'faux' }, jar })).status, 401);
    // Espaces et majuscules ignorés.
    const ok = await call(`/api/companies/${ids.s2}/unlock`, { method: 'POST', body: { code: '  bienvenue 2027 ' }, jar });
    assert.equal(ok.status, 200);
    assert.ok(jar[ACCESS_COOKIE]);

    const open = await call(`/api/documents?structure=${ids.s2}`, { jar });
    assert.equal(open.json.locked, undefined);
    assert.ok(open.json.items.some((d) => d.title === 'Prime de nuit EHPAD'));
    assert.equal((await call(`/api/documents/${ids.d2}`, { jar })).status, 200);
  });

  test('nouveau code : l\'accès des visiteurs qui avaient l\'ancien est refermé', async () => {
    const jar = {};
    await call(`/api/companies/${ids.s2}/unlock`, { method: 'POST', body: { code: CODE }, jar });
    app.actions.updateCompany(ids.s2, { accessCode: 'Nouveau code 2028' });
    assert.equal((await call(`/api/documents/${ids.d2}`, { jar })).status, 403);
  });

  const tryCode = (code, jar, ip = '192.0.2.77', id = ids.s2) => call(`/api/companies/${id}/unlock`, { method: 'POST', body: { code }, jar, ip });

  test(`code : ${CODE_THROTTLE.max} erreurs dans un navigateur puis 15 minutes de blocage, sans gêner les collègues`, async () => {
    const jar = {};
    for (let i = 0; i < CODE_THROTTLE.max; i++) assert.equal((await tryCode(`faux ${i}`, jar)).status, 401);
    assert.ok(jar[VISITOR_COOKIE]);
    assert.equal((await tryCode(CODE, jar)).status, 429);
    assert.equal((await tryCode(CODE, {})).status, 200, 'même adresse IP, autre navigateur');
  });

  test('code : un bon code oublie les erreurs d’avant', async () => {
    const jar = {};
    for (let i = 0; i < CODE_THROTTLE.max - 1; i++) await tryCode('faux', jar);
    assert.equal((await tryCode(CODE, jar)).status, 200);
    for (let i = 0; i < CODE_THROTTLE.max - 1; i++) assert.equal((await tryCode('faux', jar)).status, 401);
  });

  test(`code : sans cookie, ${CODE_THROTTLE.ipMax} erreurs par adresse et par structure`, async () => {
    for (let i = 0; i < CODE_THROTTLE.ipMax; i++) assert.equal((await tryCode('faux', undefined)).status, 401);
    assert.equal((await tryCode(CODE, undefined)).status, 429);
    assert.equal((await tryCode(CODE, undefined, '192.0.2.78')).status, 200, 'autre adresse');
    app.actions.updateCompany(ids.s3, { visibility: 'code', accessCode: 'autre code' });
    assert.equal((await tryCode('autre code', undefined, '192.0.2.77', ids.s3)).status, 200, 'autre structure');
  });

  test('vue admin : un admin de structure voit les communes (en lecture) et les siennes', async () => {
    const r = await call('/api/documents?scope=admin', { jar: await loginAs('alice') });
    const byTitle = Object.fromEntries(r.json.items.map((d) => [d.title, d.editable]));
    assert.deepEqual(byTitle, { 'Salaire de base': false, 'Prime crèche': true });
    const all = await call('/api/documents?scope=admin', { jar: await loginAs('chef') });
    assert.equal(all.json.items.length, 3);
    assert.ok(all.json.items.every((d) => d.editable));
    assert.equal((await call('/api/documents?scope=admin')).status, 401);
  });

  test('un admin de structure n\'écrit que dans ses structures', async () => {
    const jar = await loginAs('alice');
    assert.equal((await call('/api/documents', { method: 'POST', body: { title: 'x' }, jar })).status, 403);
    assert.equal((await call('/api/documents', { method: 'POST', body: { title: 'x', structureId: ids.s2 }, jar })).status, 403);
    const created = await call('/api/documents', { method: 'POST', body: { title: 'Prime des Lutins', structureId: ids.s1 }, jar });
    assert.equal(created.status, 201);
    assert.equal(created.json.structureId, ids.s1);

    assert.equal((await call(`/api/documents/${ids.d0}`, { method: 'PUT', body: { title: 'piraté' }, jar })).status, 403);
    assert.equal((await call(`/api/documents/${ids.d2}`, { method: 'PUT', body: { title: 'piraté' }, jar })).status, 403);
    assert.equal((await call(`/api/documents/${ids.d1}`, { method: 'PUT', body: { title: 'Prime crèche 2027' }, jar })).status, 200);
    // Déplacer vers le commun ou une autre structure : refusé.
    assert.equal((await call(`/api/documents/${ids.d1}`, { method: 'PUT', body: { structureId: null }, jar })).status, 403);
    assert.equal((await call(`/api/documents/${ids.d1}`, { method: 'PUT', body: { structureId: ids.s2 }, jar })).status, 403);
    assert.equal((await call(`/api/documents/${ids.d2}`, { method: 'DELETE', jar })).status, 403);
    assert.equal((await call('/api/categories', { method: 'POST', body: { title: 'Maison' }, jar })).status, 403);

    assert.equal(app.db.prepare('SELECT title FROM documents WHERE id = ?').get(ids.d0).title, 'Salaire de base');
  });

  test('un compte admin écrit partout', async () => {
    const jar = await loginAs('chef');
    assert.equal((await call(`/api/documents/${ids.d2}`, { method: 'PUT', body: { title: 'Prime de nuit' }, jar })).status, 200);
    assert.equal((await call(`/api/documents/${ids.d1}`, { method: 'PUT', body: { structureId: null }, jar })).status, 200);
    assert.equal((await call('/api/documents', { method: 'POST', body: { title: 'Commune' }, jar })).status, 201);
  });
});

describe('structures', () => {
  test('liste publique : jamais le code, verrou selon le visiteur', async () => {
    const r = await call('/api/companies');
    const s2 = r.json.companies.find((c) => c.id === ids.s2);
    assert.equal(s2.visibility, 'code');
    assert.equal(s2.locked, true);
    assert.equal(s2.accessCode, undefined);
    assert.doesNotMatch(JSON.stringify(r.json), new RegExp(CODE));
    // L'admin qui gère la structure la voit ouverte.
    const bob = await call('/api/companies', { jar: await loginAs('bob') });
    assert.equal(bob.json.companies.find((c) => c.id === ids.s2).locked, false);
  });

  test('un admin de structure règle la sienne (couleur, code), pas les autres', async () => {
    const jar = await loginAs('alice');
    const own = await call(`/api/companies/${ids.s1}`, {
      method: 'PATCH', jar, body: { color: '#f97316', visibility: 'code', accessCode: 'Lutins 2027' },
    });
    assert.equal(own.status, 200);
    assert.equal(own.json.accessCode, 'Lutins 2027');
    assert.equal((await call(`/api/companies/${ids.s2}`, { method: 'PATCH', jar, body: { color: '#000000' } })).status, 403);
    assert.equal((await call('/api/companies', { method: 'POST', jar, body: { name: 'Nouvelle' } })).status, 403);
    assert.equal((await call(`/api/companies/${ids.s1}`, { method: 'DELETE', jar })).status, 403);
    const list = await call('/api/admin/companies', { jar });
    assert.deepEqual(list.json.companies.map((c) => c.id), [ids.s1]);
  });

  test('image de la structure : une image envoyée ici seulement, visible de tous, jamais effacée par erreur', async () => {
    const jar = await loginAs('alice');
    const set = (imageUrl) => call(`/api/companies/${ids.s1}`, { method: 'PATCH', jar, body: { imageUrl } });
    for (const bad of ['/uploads/planning.pdf', '/uploads/page.html', 'https://ailleurs.example/suivi.png', 'javascript:alert(1)', '/uploads/../x.png']) {
      assert.equal((await set(bad)).status, 400, bad);
    }
    assert.equal((await call(`/api/companies/${ids.s2}`, { method: 'PATCH', jar, body: { imageUrl: '/uploads/creche.webp' } })).status, 403);

    const file = path.join(app.uploadsDir, 'creche.webp');
    fs.writeFileSync(file, 'x');
    assert.equal((await set('/uploads/creche.webp')).json.imageUrl, '/uploads/creche.webp');
    await call(`/api/companies/${ids.s1}`, { method: 'PATCH', jar, body: { color: '#f97316' } });
    const shown = async () => (await call('/api/companies')).json.companies.find((c) => c.id === ids.s1).imageUrl;
    assert.equal(await shown(), '/uploads/creche.webp', 'gardée quand on change autre chose');

    const doc = await call('/api/documents', { method: 'POST', jar, body: { title: 'T', structureId: ids.s1, imageUrl: '/uploads/creche.webp' } });
    assert.equal((await call(`/api/documents/${doc.json.id}`, { method: 'DELETE', jar })).status, 200);
    assert.equal(fs.existsSync(file), true, 'encore utilisée par la structure');

    // Image programmée : visible pendant sa période seulement, toujours dans l'admin.
    const period = (imageFrom, imageUntil) => call(`/api/companies/${ids.s1}`, { method: 'PATCH', jar, body: { imageFrom, imageUntil } });
    const [past, soon, later] = [-3600_000, 3600_000, 7200_000].map((d) => new Date(Date.now() + d).toISOString());
    const planned = await period(soon, later);
    assert.deepEqual([planned.json.imageUrl, planned.json.imageFrom], ['/uploads/creche.webp', soon]);
    assert.equal(await shown(), null);
    const list = (await call('/api/companies')).json;
    assert.equal(list.nextChange, soon);
    assert.equal('imageFrom' in list.companies[0], false);
    assert.equal((await period(past, soon)).status, 200);
    assert.equal(await shown(), '/uploads/creche.webp');
    assert.equal((await period(soon, past)).status, 400);
    await period(null, null);

    assert.equal((await set(null)).json.imageUrl, null);
    assert.equal(await shown(), null);
  });

  test('protéger sans code, ou un code trop court : refusé', async () => {
    const jar = await loginAs('chef');
    assert.equal((await call(`/api/companies/${ids.s3}`, { method: 'PATCH', jar, body: { visibility: 'code' } })).status, 400);
    assert.equal((await call(`/api/companies/${ids.s3}`, { method: 'PATCH', jar, body: { visibility: 'code', accessCode: 'ab' } })).status, 400);
    assert.equal((await call(`/api/companies/${ids.s3}`, { method: 'PATCH', jar, body: { color: 'rouge' } })).status, 400);
  });

  test('supprimer une structure qui a encore du contenu : refusé ; vide : accepté', async () => {
    const jar = await loginAs('chef');
    const refused = await call(`/api/companies/${ids.s1}`, { method: 'DELETE', jar });
    assert.equal(refused.status, 409);
    assert.equal((await call(`/api/companies/${ids.s3}`, { method: 'DELETE', jar })).status, 200);
  });
});

describe('fiches de paie multiples', () => {
  test('migration : l\'ancienne fiche unique (image + zones) devient la fiche par défaut', () => {
    const db = new Database(':memory:');
    db.exec(SCHEMA);
    db.prepare("INSERT INTO payslip_settings (key, value) VALUES ('model_image_path', '/uploads/ancienne.png')").run();
    db.prepare("INSERT INTO documents (id, title) VALUES ('d', 'Net à payer')").run();
    db.prepare("INSERT INTO payslip_zones (id, document_id, x, y, width, height) VALUES ('z', 'd', 1, 2, 3, 4)").run();
    migrateStructures(db);
    migrateStructures(db);
    const models = db.prepare('SELECT * FROM payslip_models').all();
    assert.equal(models.length, 1);
    assert.equal(models[0].structure_id, null);
    assert.equal(models[0].image_path, '/uploads/ancienne.png');
    assert.equal(db.prepare("SELECT model_id FROM payslip_zones WHERE id = 'z'").get().model_id, models[0].id);
  });

  test('une structure sans fiche voit les fiches par défaut ; avec, les siennes', async () => {
    const jar = await loginAs('alice');
    const cadre = await call('/api/payslip-models', { method: 'POST', jar, body: { name: 'Cadre', structureId: ids.s1 } });
    assert.equal(cadre.status, 201);
    await call('/api/payslip-models', { method: 'POST', jar, body: { name: 'Non-cadre', structureId: ids.s1 } });

    const s1 = await call(`/api/payslip-models?structure=${ids.s1}`);
    assert.equal(s1.json.own, true);
    assert.deepEqual(s1.json.models.map((m) => m.name), ['Cadre', 'Non-cadre']);
    const s3 = await call(`/api/payslip-models?structure=${ids.s3}`);
    assert.equal(s3.json.own, false);
    assert.deepEqual(s3.json.models.map((m) => m.name), ['Fiche de paie']);
  });

  test('fiches d\'une structure protégée : fiches par défaut en attendant le code', async () => {
    app.actions.createModel({ name: 'Soignant', structureId: ids.s2 });
    const locked = await call(`/api/payslip-models?structure=${ids.s2}`);
    assert.equal(locked.json.locked, true);
    assert.deepEqual(locked.json.models.map((m) => m.name), ['Fiche de paie']);
    const jar = {};
    await call(`/api/companies/${ids.s2}/unlock`, { method: 'POST', body: { code: CODE }, jar });
    const open = await call(`/api/payslip-models?structure=${ids.s2}`, { jar });
    assert.deepEqual(open.json.models.map((m) => m.name), ['Soignant']);
  });

  test('droits : fiches par défaut aux comptes admin, fiches d\'une structure à ses admins', async () => {
    const alice = await loginAs('alice');
    assert.equal((await call('/api/payslip-models', { method: 'POST', jar: alice, body: { name: 'x' } })).status, 403);
    assert.equal((await call('/api/payslip-models', { method: 'POST', jar: alice, body: { name: 'x', structureId: ids.s2 } })).status, 403);
    assert.equal((await call(`/api/payslip-models/${ids.def}`, { method: 'PATCH', jar: alice, body: { name: 'x' } })).status, 403);
    assert.equal((await call(`/api/payslip-models/${ids.def}`, { method: 'DELETE', jar: alice })).status, 403);
    assert.equal((await call('/api/payslip-zones', {
      method: 'POST', jar: alice, body: { model_id: ids.def, document_id: ids.d0, x: 1, y: 1, width: 5, height: 5 },
    })).status, 403);
    const list = await call('/api/admin/payslip-models', { jar: alice });
    assert.deepEqual(list.json.models.map((m) => [m.name, m.editable]), [['Fiche de paie', false]]);
  });

  test('zones : une explication commune ou de la même structure seulement', async () => {
    const jar = await loginAs('alice');
    const model = (await call('/api/payslip-models', { method: 'POST', jar, body: { name: 'Cadre', structureId: ids.s1 } })).json;
    const zone = (body) => call('/api/payslip-zones', { method: 'POST', jar, body: { model_id: model.id, x: 1, y: 1, width: 5, height: 5, ...body } });
    assert.equal((await zone({ document_id: ids.d2 })).status, 400);
    const z1 = await zone({ document_id: ids.d1 });
    assert.equal(z1.status, 201);
    assert.equal((await zone({ document_id: ids.d0 })).status, 201);
    assert.equal((await call(`/api/payslip-zones/${z1.json.id}`, { method: 'PUT', jar, body: { document_id: ids.d2 } })).status, 400);

    const bob = await loginAs('bob');
    assert.equal((await call(`/api/payslip-zones/${z1.json.id}`, { method: 'DELETE', jar: bob })).status, 403);
    assert.equal((await call(`/api/payslip-zones/${z1.json.id}`, { method: 'DELETE', jar })).status, 200);
  });

  test('la fiche par défaut supprimée ne revient pas au redémarrage', () => {
    app.db.prepare("INSERT OR REPLACE INTO payslip_settings (key, value) VALUES ('model_image_path', '/uploads/ancienne.png')").run();
    migrateStructures(app.db);
    for (const m of app.actions.listModels()) app.actions.deleteModel(m.id);
    migrateStructures(app.db);
    assert.equal(app.actions.listModels().length, 0);
  });

  test('explication devenue propre à une autre structure : zone cachée aux visiteurs, rendue si elle redevient commune', async () => {
    const zone = app.actions.createZone({ model_id: ids.def, document_id: ids.d0, x: 1, y: 1, width: 2, height: 2 });
    const publicZones = async () => (await call('/api/payslip-models')).json.models[0].zones.length;
    assert.equal(await publicZones(), 1);
    app.actions.updateDocument(ids.d0, { structureId: ids.s2 });
    assert.equal(await publicZones(), 0);
    const zonesFor = async (jar) => (await call(`/api/payslip-zones?model=${ids.def}`, { jar })).json.zones;
    assert.deepEqual(await zonesFor(), []);
    assert.deepEqual(await zonesFor(await loginAs('alice')), [], 'un admin d’une autre structure ne voit pas le titre');
    assert.deepEqual((await zonesFor(await loginAs('chef'))).map((z) => [z.id, z.blocked, z.document_title]), [[zone.id, true, 'Salaire de base']]);
    app.actions.updateDocument(ids.d0, { structureId: null });
    assert.equal(await publicZones(), 1);
  });

  test('supprimer une explication supprime ses zones', async () => {
    const zone = app.actions.createZone({ model_id: ids.def, document_id: ids.d0, x: 1, y: 1, width: 2, height: 2 });
    app.actions.deleteDocument(ids.d0);
    assert.equal(app.db.prepare('SELECT * FROM payslip_zones WHERE id = ?').get(zone.id), undefined);
  });
});

describe('fiche de paie : téléchargement et import', () => {
  // Une vraie image PNG de 1 × 1 pixel.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const fileForm = (content, filename, fields = {}) => {
    const form = new FormData();
    form.append('file', new Blob([content]), filename);
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return form;
  };
  /** Fiche « Cadre » de la crèche : un bloc commun, un bloc de la crèche. */
  function cadre() {
    fs.writeFileSync(path.join(app.uploadsDir, 'cadre.png'), PNG);
    const model = app.actions.createModel({ name: 'Cadre', structureId: ids.s1 });
    app.actions.updateModel(model.id, { imageUrl: '/uploads/cadre.png' });
    app.actions.createZone({ model_id: model.id, document_id: ids.d0, x: 10, y: 20, width: 30, height: 4 });
    app.actions.createZone({ model_id: model.id, document_id: ids.d1, x: 10, y: 30, width: 30, height: 4 });
    return model;
  }
  const exportOf = async (id, jar, query = '') => {
    const res = await fetch(`${app.base}/api/payslip-models/${id}/export${query}`, {
      headers: { cookie: Object.entries(jar || {}).map(([k, v]) => `${k}=${v}`).join('; '), 'x-forwarded-for': '203.0.113.40' },
    });
    return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
  };

  test('télécharger : la page HTML (image, blocs, liens) ou l’image seule, avec les droits de l’admin', async () => {
    const model = cadre();
    const alice = await loginAs('alice');
    const page = await exportOf(model.id, alice);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(page.headers.get('content-disposition'), /attachment; filename="fiche-de-paie-cadre\.html"/);
    const html = page.buffer.toString('utf8');
    assert.match(html, new RegExp(`/explications#${ids.d0}"`));
    assert.match(html, /Prime crèche/);
    assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
    assert.ok(html.includes(PNG.toString('base64')));

    const image = await exportOf(model.id, alice, '?only=image');
    assert.equal(image.status, 200);
    assert.match(image.headers.get('content-disposition'), /fiche-de-paie-cadre\.png/);
    assert.ok(image.buffer.equals(PNG));

    assert.equal((await exportOf(model.id, await loginAs('bob'))).status, 403, 'fiche d’une autre structure');
    assert.equal((await exportOf(model.id, {})).status, 401, 'visiteur');
    assert.equal((await exportOf(ids.def, await loginAs('bob'))).status, 400, 'fiche par défaut sans image : message clair');
  });

  test('un titre piégé reste du texte, et revient tel quel à l’import', async () => {
    const model = cadre();
    const trap = 'Net </script><script>alert(1)</script> & « payé »';
    app.actions.updateDocument(ids.d0, { title: trap });
    const html = (await exportOf(model.id, await loginAs('chef'))).buffer.toString('utf8');
    assert.ok(!html.includes('<script>alert'));
    assert.equal(html.match(/<script/g).length, 1, 'seul le bloc de données');
    const read = await call('/api/payslip-models/import', { method: 'POST', jar: await loginAs('chef'), form: fileForm(html, 'f.html', { dryRun: '1', structureId: ids.s1 }) });
    assert.equal(read.json.blocks[0].title, trap);
    assert.equal(read.json.blocks[0].documentId, ids.d0);
  });

  test('importer : explications retrouvées, choix de l’admin, nouvelle fiche avec image et zones', async () => {
    const model = cadre();
    const chef = await loginAs('chef');
    const html = (await exportOf(model.id, chef)).buffer;

    // Pour le centre social, « Prime crèche » (propre à la crèche) n'est pas retrouvée.
    const preview = await call('/api/payslip-models/import', { method: 'POST', jar: chef, form: fileForm(html, 'f.html', { dryRun: '1', structureId: ids.s3 }) });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.name, 'Cadre');
    assert.deepEqual(preview.json.blocks.map((b) => [b.title, b.documentId, b.sure]), [['Salaire de base', ids.d0, true], ['Prime crèche', null, false]]);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM payslip_models').get().n, 2, 'l’aperçu ne crée rien');

    const done = await call('/api/payslip-models/import', {
      method: 'POST', jar: chef, form: fileForm(html, 'f.html', { structureId: ids.s3, name: 'Cadre (copie)', links: JSON.stringify([ids.d0, '']) }),
    });
    assert.equal(done.status, 201);
    assert.equal(done.json.zones, 1);
    assert.equal(done.json.skipped, 1);
    assert.equal(done.json.model.name, 'Cadre (copie)');
    assert.equal(done.json.model.structureId, ids.s3);
    const stored = path.join(app.uploadsDir, done.json.model.imageUrl.replace('/uploads/', ''));
    assert.ok(fs.readFileSync(stored).equals(PNG));
    const zones = app.actions.listZones(done.json.model.id);
    assert.deepEqual(zones.map((z) => [z.document_id, z.x, z.y, z.width, z.height]), [[ids.d0, 10, 20, 30, 4]]);

    // L'admin de la crèche importe pour la crèche : les deux blocs sont retrouvés seuls.
    const alice = await loginAs('alice');
    const own = await call('/api/payslip-models/import', { method: 'POST', jar: alice, form: fileForm(html, 'f.html', { structureId: ids.s1 }) });
    assert.equal(own.status, 201);
    assert.equal(own.json.zones, 2);
    assert.equal((await call('/api/payslip-models/import', { method: 'POST', jar: alice, form: fileForm(html, 'f.html', { structureId: ids.s2 }) })).status, 403);
    assert.equal((await call('/api/payslip-models/import', { method: 'POST', jar: alice, form: fileForm(html, 'f.html') })).status, 403, 'fiche par défaut : comptes admin');
  });

  test('retrouver par le titre quand l’identifiant change ; titre différent : à vérifier', async () => {
    const model = cadre();
    const chef = await loginAs('chef');
    const html = (await exportOf(model.id, chef)).buffer.toString('utf8');
    const other = html.replaceAll(ids.d0, 'id-d-un-autre-clearDoc');
    const a = await call('/api/payslip-models/import', { method: 'POST', jar: chef, form: fileForm(other, 'f.html', { dryRun: '1', structureId: ids.s1 }) });
    assert.deepEqual([a.json.blocks[0].documentId, a.json.blocks[0].sure], [ids.d0, true]);
    const renamed = html.replace('"title":"Salaire de base"', '"title":"Ancien nom"');
    const b = await call('/api/payslip-models/import', { method: 'POST', jar: chef, form: fileForm(renamed, 'f.html', { dryRun: '1', structureId: ids.s1 }) });
    assert.deepEqual([b.json.blocks[0].documentId, b.json.blocks[0].sure, b.json.blocks[0].documentTitle], [ids.d0, false, 'Salaire de base']);
  });

  test('image seule : nouvelle fiche sans bloc ; fichier inconnu ou abîmé refusé sans rien laisser', async () => {
    const chef = await loginAs('chef');
    const img = await call('/api/payslip-models/import', { method: 'POST', jar: chef, form: fileForm(PNG, 'Fiche_apprenti.png') });
    assert.equal(img.status, 201);
    assert.equal(img.json.model.name, 'Fiche apprenti');
    assert.equal(img.json.zones, 0);

    const model = cadre();
    const html = (await exportOf(model.id, chef)).buffer.toString('utf8');
    const before = fs.readdirSync(app.uploadsDir).length;
    const text = await call('/api/payslip-models/import', { method: 'POST', jar: chef, form: fileForm('bonjour', 'notes.txt') });
    assert.equal(text.status, 400);
    assert.match(text.json.error, /Fichier non reconnu/);
    const broken = html.replace(/"blocks":\[/, '"blocks":[{oups');
    assert.equal((await call('/api/payslip-models/import', { method: 'POST', jar: chef, form: fileForm(broken, 'f.html') })).status, 400);
    // Un bloc lié à l'explication d'une autre structure : refusé, ni fiche ni image ajoutée.
    const count = app.db.prepare('SELECT COUNT(*) AS n FROM payslip_models').get().n;
    const files = fs.readdirSync(app.uploadsDir).length;
    const wrong = await call('/api/payslip-models/import', { method: 'POST', jar: chef, form: fileForm(html, 'f.html', { structureId: ids.s1, links: JSON.stringify([ids.d2, ids.d1]) }) });
    assert.equal(wrong.status, 400);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM payslip_models').get().n, count);
    assert.equal(fs.readdirSync(app.uploadsDir).length, files);
    assert.equal(files, before, 'aucun fichier laissé par les envois refusés');
  });
});

describe('documents PDF', () => {
  test('un admin de structure envoie des PDF pour la sienne seulement', async () => {
    const jar = await loginAs('alice');
    const ok = await call('/api/pdf-files/upload', { method: 'POST', jar, form: pdfForm({ name: 'Règlement', structureId: ids.s1 }) });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.structure_id, ids.s1);
    assert.deepEqual(app.actions.listAssignments([ids.s1]).map((a) => a.pdf_id), [ok.json.id]);

    const before = fs.readdirSync(app.uploadsDir).length;
    assert.equal((await call('/api/pdf-files/upload', { method: 'POST', jar, form: pdfForm({ structureId: ids.s2 }) })).status, 403);
    assert.equal((await call('/api/pdf-files/upload', { method: 'POST', jar, form: pdfForm({}) })).status, 403);
    assert.equal(fs.readdirSync(app.uploadsDir).length, before, 'fichier refusé supprimé du disque');
  });

  test('une page HTML n\'est jamais acceptée ni affichée à la place d\'un PDF', async () => {
    const jar = await loginAs('alice');
    const send = (content, name) => {
      const form = new FormData();
      form.append('pdf', new Blob([content], { type: 'application/pdf' }), name);
      form.append('structureId', ids.s1);
      return call('/api/pdf-files/upload', { method: 'POST', jar, form });
    };
    const before = fs.readdirSync(app.uploadsDir).length;
    assert.equal((await send('<script>1</script>', 'piege.html')).status, 400);
    assert.equal((await send('<script>1</script>', 'piege.pdf')).status, 400);
    assert.equal(fs.readdirSync(app.uploadsDir).length, before);
    const ok = await send('%PDF-1.7 vrai', 'Planning.PDF');
    assert.match(ok.json.filename, /\.pdf$/);

    // Un ancien fichier inattendu déjà présent : téléchargé, jamais affiché.
    fs.writeFileSync(path.join(app.uploadsDir, 'ancien.html'), '<script>1</script>');
    const res = await fetch(`${app.base}/uploads/ancien.html`);
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
    assert.equal(res.headers.get('content-disposition'), 'attachment');
  });

  test('supprimer une explication n\'efface que sa propre image', async () => {
    const jar = await loginAs('alice');
    const file = (name) => path.join(app.uploadsDir, name);
    for (const f of ['autre.pdf', 'partagee.png', 'seule.png']) fs.writeFileSync(file(f), 'x');
    app.actions.createPdfFile({ name: 'Autre', filename: '/uploads/autre.pdf', structureId: ids.s2 });
    app.actions.createDocument({ title: 'Commune', imageUrl: '/uploads/partagee.png' });
    const create = (imageUrl) => call('/api/documents', { method: 'POST', jar, body: { title: 'T', structureId: ids.s1, imageUrl } });

    assert.equal((await create('/uploads/autre.pdf')).status, 400);
    assert.equal((await create('/uploads/../cleardoc.db')).status, 400);
    for (const name of ['partagee.png', 'seule.png']) {
      const doc = await create(`/uploads/${name}`);
      assert.equal(doc.status, 201);
      assert.equal((await call(`/api/documents/${doc.json.id}`, { method: 'PUT', jar, body: { imageUrl: '/uploads/autre.pdf' } })).status, 400);
      assert.equal((await call(`/api/documents/${doc.json.id}`, { method: 'DELETE', jar })).status, 200);
    }
    assert.deepEqual(['autre.pdf', 'partagee.png', 'seule.png'].map((f) => fs.existsSync(file(f))), [true, true, false]);
  });

  test('PDF protégé : une adresse écrite autrement ne contourne pas le code', async () => {
    app.actions.createPdfFile({ name: 'Paie', filename: '/uploads/garde.pdf', structureId: ids.s2 });
    fs.writeFileSync(path.join(app.uploadsDir, 'garde.pdf'), '%PDF-1.4');
    for (const p of ['garde.pdf', 'garde%2Epdf', '%67arde.pdf', '/garde.pdf', './garde.pdf', 'x/%2e%2e/garde.pdf', 'GARDE.PDF', 'garde.pdf%20', 'garde.pdf.', 'x%5C..%5Cgarde.pdf', 'garde.pdf::$DATA', 'garde%ZZ.pdf']) {
      const status = await new Promise((resolve, reject) => {
        http.get(`${app.base}/uploads/`, { path: `/uploads/${p}` }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
      });
      assert.ok(status >= 400, `${p} : ${status}`);
    }
  });

  test('PDF d\'une structure protégée : liste et fichier fermés sans code', async () => {
    const pdf = app.actions.createPdfFile({ name: 'Planning', filename: '/uploads/planning-test.pdf', structureId: ids.s2 });
    fs.writeFileSync(path.join(app.uploadsDir, 'planning-test.pdf'), '%PDF-1.4');

    assert.equal((await call(`/api/pdf-files?company_id=${ids.s2}`)).status, 403);
    assert.equal((await call('/uploads/planning-test.pdf')).status, 403);
    assert.equal((await call('/api/pdf-files')).status, 401, 'liste complète réservée aux admins');

    const jar = {};
    await call(`/api/companies/${ids.s2}/unlock`, { method: 'POST', body: { code: CODE }, jar });
    const list = await call(`/api/pdf-files?company_id=${ids.s2}`, { jar });
    assert.deepEqual(list.json.pdfs.map((p) => p.id), [pdf.id]);
    assert.equal((await call('/uploads/planning-test.pdf', { jar })).status, 200);
    // L'admin qui gère la structure l'ouvre ; un autre admin de structure non.
    assert.equal((await call('/uploads/planning-test.pdf', { jar: await loginAs('bob') })).status, 200);
    assert.equal((await call('/uploads/planning-test.pdf', { jar: await loginAs('alice') })).status, 403);
  });

  test('assignations : ses structures seulement, jamais le PDF d\'une autre', async () => {
    const shared = app.actions.createPdfFile({ name: 'Convention', filename: '/uploads/c.pdf' });
    const other = app.actions.createPdfFile({ name: 'Planning', filename: '/uploads/p.pdf', structureId: ids.s2 });
    const jar = await loginAs('alice');
    assert.equal((await call('/api/company-pdfs', { method: 'POST', jar, body: { company_id: ids.s1, pdf_id: shared.id } })).status, 201);
    assert.equal((await call('/api/company-pdfs', { method: 'POST', jar, body: { company_id: ids.s1, pdf_id: other.id } })).status, 403);
    assert.equal((await call('/api/company-pdfs', { method: 'POST', jar, body: { company_id: ids.s2, pdf_id: shared.id } })).status, 403);
    assert.equal((await call(`/api/company-pdfs/${ids.s2}/${other.id}`, { method: 'DELETE', jar })).status, 403);
    assert.equal((await call(`/api/pdf-files/${other.id}`, { method: 'DELETE', jar })).status, 403);
    assert.equal((await call(`/api/pdf-files/${shared.id}`, { method: 'DELETE', jar })).status, 403);
    const mine = await call('/api/pdf-files', { jar });
    assert.deepEqual(mine.json.pdfs.map((p) => [p.name, p.editable]), [['Convention', false]]);
  });
});

describe('comptes', () => {
  test('réservé aux comptes admin', async () => {
    assert.equal((await call('/api/admin/accounts', { jar: await loginAs('alice') })).status, 403);
    assert.equal((await call('/api/admin/accounts')).status, 401);
  });

  test('créer un admin de structure : structures obligatoires, puis il se connecte et voit ses structures', async () => {
    const jar = await loginAs('chef');
    const noStructure = await call('/api/admin/accounts', {
      method: 'POST', jar, body: { username: 'claire', password: PASSWORD, role: 'structure_admin' },
    });
    assert.equal(noStructure.status, 400);
    const weak = await call('/api/admin/accounts', {
      method: 'POST', jar, body: { username: 'claire', password: 'court', role: 'structure_admin', structureIds: [ids.s3] },
    });
    assert.equal(weak.status, 400);
    const created = await call('/api/admin/accounts', {
      method: 'POST', jar, body: { username: 'claire', password: PASSWORD, role: 'structure_admin', structureIds: [ids.s3, ids.s1] },
    });
    assert.equal(created.status, 201);
    assert.deepEqual(created.json.account.structureIds.sort(), [ids.s1, ids.s3].sort());
    assert.equal((await call('/api/admin/accounts', {
      method: 'POST', jar, body: { username: 'claire', password: PASSWORD, role: 'admin' },
    })).status, 409);

    const claire = await loginAs('claire');
    const me = await call('/api/auth/me', { jar: claire });
    assert.equal(me.json.role, 'structure_admin');
    assert.deepEqual(me.json.structureIds.sort(), [ids.s1, ids.s3].sort());
  });

  test('garde-fous : pas soi-même, toujours un compte admin actif', async () => {
    const jar = await loginAs('chef');
    assert.equal((await call('/api/admin/accounts/u-chef', { method: 'PATCH', jar, body: { role: 'structure_admin', structureIds: [ids.s1] } })).status, 409);
    assert.equal((await call('/api/admin/accounts/u-chef', { method: 'PATCH', jar, body: { active: false } })).status, 409);
    assert.equal((await call('/api/admin/accounts/u-chef', { method: 'DELETE', jar })).status, 409);
    assert.equal((await call('/api/admin/accounts/u-chef/password', { method: 'POST', jar, body: { password: 'nouveau mot de passe' } })).status, 409);
  });

  test('désactiver ou changer le mot de passe d\'un compte ferme ses sessions', async () => {
    const chef = await loginAs('chef');
    const bob = await loginAs('bob');
    const alice = await loginAs('alice');
    assert.equal((await call('/api/admin/accounts/u-bob', { method: 'PATCH', jar: chef, body: { active: false } })).status, 200);
    assert.equal((await call('/api/auth/me', { jar: bob })).status, 401);
    assert.equal((await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: PASSWORD } })).status, 403);

    assert.equal((await call('/api/admin/accounts/u-alice/password', { method: 'POST', jar: chef, body: { password: 'nouveau mot de passe' } })).status, 200);
    assert.equal((await call('/api/auth/me', { jar: alice })).status, 401);
    const again = await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'nouveau mot de passe' }, ip: '198.51.100.99' });
    assert.equal(again.status, 200);
  });

  test('un admin de structure sans structure ne gère rien', async () => {
    app.db.prepare("DELETE FROM admin_structures WHERE admin_id = 'u-alice'").run();
    const scope = adminScope(app.db, app.db.prepare("SELECT * FROM admin_users WHERE id = 'u-alice'").get());
    assert.equal(scope.full, false);
    assert.deepEqual(scope.structureIds, []);
    const jar = await loginAs('alice');
    assert.equal((await call(`/api/documents/${ids.d1}`, { method: 'PUT', body: { title: 'x' }, jar })).status, 403);
  });
});

describe('Kosmy Board : admins de structure', () => {
  test('le rôle et le choix de la structure sont proposés au Board', () => {
    assert.deepEqual(rolesFor(app.db).map((r) => r.value), ['admin', 'structure_admin']);
    const field = fieldsFor(app.db).find((f) => f.name === 'structure');
    assert.equal(field.type, 'select');
    assert.deepEqual(field.roles, ['structure_admin']);
    assert.equal(field.options.length, 3);
  });

  test('sans structure, le Board ne propose que le rôle admin', () => {
    const db = new Database(':memory:');
    assert.deepEqual(rolesFor(db).map((r) => r.value), ['admin']);
    assert.deepEqual(fieldsFor(db).map((f) => f.name), ['canGenerateVideos']);
  });

  test('un admin de structure donné par le Board administre la structure choisie', () => {
    const issuer = 'https://kb.example/oidc';
    const r = provisionBoardAccount(app.db, {
      issuer, sub: 'sub-dana', body: { name: 'Dana', email: 'dana@exemple.fr', role: 'structure_admin', values: { structure: ids.s3 } },
    });
    assert.equal(r.status, 'created');
    const dana = app.db.prepare("SELECT * FROM admin_users WHERE kosmy_board_sub = 'sub-dana'").get();
    assert.equal(dana.role, 'structure_admin');
    assert.deepEqual(adminScope(app.db, dana).structureIds, [ids.s3]);
    assert.equal(accountValues(dana, app.db).structure, ids.s3);
    assert.throws(() => provisionBoardAccount(app.db, {
      issuer, sub: 'sub-dana', body: { role: 'structure_admin', values: { structure: 'inconnue' } },
    }), /select/);
  });
});

describe('Kosmy Board : structures gardées d\'une connexion à l\'autre', () => {
  const issuer = 'https://kb.example/oidc';
  const signIn = (values) => provisionBoardAccount(app.db, { issuer, sub: 'sub-eve', body: { name: 'Eve', role: 'structure_admin', values }, atLogin: true });
  const eve = () => app.db.prepare("SELECT * FROM admin_users WHERE kosmy_board_sub = 'sub-eve'").get();
  const structures = () => adminScope(app.db, eve()).structureIds.sort();

  test('nouveau compte sans structure : refusé, jamais une structure au hasard', () => {
    assert.throws(() => signIn({ canGenerateVideos: true }), /structureRequired/);
    assert.throws(() => signIn(undefined), /structureRequired/);
    assert.equal(eve(), undefined);
  });

  test('la liste réglée dans ClearDoc reste tant que le Board ne change pas la structure', () => {
    signIn({ structure: ids.s1 });
    setAccountStructures(app.db, eve().id, [ids.s1, ids.s2]);
    signIn({ structure: ids.s1 });
    signIn({ canGenerateVideos: false });
    assert.deepEqual(structures(), [ids.s1, ids.s2].sort());
    setAccountStructures(app.db, eve().id, [ids.s2]);
    signIn({ structure: ids.s1 });
    assert.deepEqual(structures(), [ids.s2], 'une structure retirée dans ClearDoc ne revient pas');
    signIn({ structure: ids.s3 });
    assert.deepEqual(structures(), [ids.s3], 'changée dans le Board : appliquée');
  });
});

test('le cookie de session ne sert pas de cookie d\'accès (et inversement)', async () => {
  const chef = await loginAs('chef');
  const swapped = { [ACCESS_COOKIE]: chef[SESSION_COOKIE] };
  assert.equal((await call(`/api/documents/${ids.d2}`, { jar: swapped })).status, 403);
  const visitor = {};
  await call(`/api/companies/${ids.s2}/unlock`, { method: 'POST', body: { code: CODE }, jar: visitor });
  assert.equal((await call('/api/auth/me', { jar: { [SESSION_COOKIE]: visitor[ACCESS_COOKIE] } })).status, 401);
});
