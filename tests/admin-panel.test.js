/**
 * Tests du panneau d'administration : options du site, tableau de bord,
 * journal des connexions, sessions du compte.
 *
 * Lancer : npm test
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { createAuth } from '../server/auth.js';
import { migrateAccounts } from '../server/accounts.js';
import { migrateKosmyBoard } from '../server/kosmyBoard.js';
import { migrateStructures } from '../server/structures.js';
import { createAdminActions } from '../server/adminActions.js';
import { createAdminRouter, footerYearOf, readSiteSettings } from '../server/routes/admin.js';

const SECRET = 'test-secret-for-cleardoc-admin-panel-0123456789';
const PASSWORD = 'phrase de passe solide';
let base;
let server;
let db;

before(async () => {
  db = new Database(':memory:');
  db.exec(`
    CREATE TABLE documents (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      image_path TEXT, category TEXT NOT NULL DEFAULT 'autres', keywords TEXT NOT NULL DEFAULT '[]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, video_url TEXT);
    CREATE TABLE admin_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE login_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, success INTEGER NOT NULL DEFAULT 0,
      ip TEXT, logged_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE payslip_zones (id TEXT PRIMARY KEY, document_id TEXT NOT NULL, x REAL, y REAL, width REAL, height REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE pdf_files (id TEXT PRIMARY KEY, name TEXT NOT NULL, filename TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE company_pdfs (company_id TEXT NOT NULL, pdf_id TEXT NOT NULL, PRIMARY KEY (company_id, pdf_id));
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at DATETIME);
  `);
  migrateKosmyBoard(db);
  migrateAccounts(db);
  migrateStructures(db);
  const hash = bcrypt.hashSync(PASSWORD, 4);
  db.prepare("INSERT INTO admin_users (id, username, password_hash, role) VALUES ('a', 'chef', ?, 'admin'), ('s', 'alice', ?, 'structure_admin')").run(hash, hash);
  db.prepare("INSERT INTO companies (id, name) VALUES ('c1', 'Lutins')").run();
  db.prepare("INSERT INTO admin_structures (admin_id, company_id) VALUES ('s', 'c1')").run();
  db.prepare("INSERT INTO documents (id, title, structure_id) VALUES ('d0', 'Commune', NULL), ('d1', 'Lutins', 'c1')").run();

  const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value || null;
  const actions = createAdminActions({
    db, getSetting, setSetting: () => {}, delSetting: () => {}, uploadsDir: '.', videosDir: '.', watermarkPath: './w.png', remotionDir: './none',
  });
  const auth = createAuth({ db, jwtSecret: SECRET, secure: false });
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json());
  app.use(cookieParser());
  app.use(auth.createAuthRouter());
  app.use(createAdminRouter({ db, actions, sessions: auth.sessions, requireAuth: auth.requireAuth, requireFullAdmin: auth.requireFullAdmin }));
  await new Promise((r) => { server = http.createServer(app).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

async function login(username, ip = '203.0.113.5') {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ username, password: PASSWORD }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie().find((c) => c.startsWith('authToken=')).split(';')[0];
}

const call = (path, { method = 'GET', body, cookie } = {}) => fetch(base + path, {
  method,
  headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

describe('options du site', () => {
  test('lecture publique avec valeurs par défaut et année affichée', async () => {
    const s = await (await call('/api/site-settings')).json();
    assert.equal(s.showLanguageToggle, true);
    assert.equal(s.footerYear, 'auto');
    assert.equal(s.footerYearShown, String(new Date().getFullYear()));
  });

  test('modifiées par un compte admin seulement, valeurs vérifiées', async () => {
    const alice = await login('alice');
    assert.equal((await call('/api/admin/site-settings', { method: 'PUT', cookie: alice, body: { showLanguageToggle: false } })).status, 403);
    const chef = await login('chef');
    const ok = await call('/api/admin/site-settings', {
      method: 'PUT', cookie: chef, body: { showLanguageToggle: false, footerYear: '2024 – 2027', inconnu: 1 },
    });
    assert.equal(ok.status, 200);
    const saved = await ok.json();
    assert.equal(saved.showLanguageToggle, false);
    assert.equal(saved.footerYearShown, '2024-2027');
    assert.equal(readSiteSettings(db).inconnu, undefined);
    assert.equal((await call('/api/admin/site-settings', { method: 'PUT', cookie: chef, body: { footerYear: 'demain' } })).status, 400);
    assert.equal((await call('/api/admin/site-settings', { method: 'PUT', cookie: chef, body: { githubUrl: 'javascript:alert(1)' } })).status, 400);
    assert.equal((await call('/api/admin/site-settings', { method: 'PUT', cookie: chef, body: { showGithubLink: 'oui' } })).status, 400);
  });

  test('image d’accueil : une image envoyée ici seulement, retirable', async () => {
    const cookie = await login('chef');
    const put = (body) => call('/api/admin/site-settings', { method: 'PUT', cookie, body });
    const shown = async () => (await (await call('/api/site-settings')).json());
    assert.equal((await shown()).homeImage, '');
    assert.equal((await shown()).showHomeMascot, true);
    for (const homeImage of ['https://ailleurs.example/x.png', '/uploads/fiche.pdf', 'javascript:alert(1)', { a: 1 }]) {
      assert.equal((await put({ homeImage })).status, 400);
    }
    assert.equal((await put({ homeImage: '/uploads/accueil.webp', homeImageAlt: 'Deux collègues', showHomeMascot: false })).status, 200);
    assert.deepEqual((({ homeImage, homeImageAlt, showHomeMascot }) => ({ homeImage, homeImageAlt, showHomeMascot }))(await shown()),
      { homeImage: '/uploads/accueil.webp', homeImageAlt: 'Deux collègues', showHomeMascot: false });
    assert.equal((await put({ homeImage: '' })).status, 200);
    assert.equal((await shown()).homeImage, '');

    // Archive importée avec une image d'ailleurs : ignorée, et les options restent modifiables.
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('SITE_SETTINGS', ?)").run(JSON.stringify({ homeImage: 'https://ailleurs.example/x.png' }));
    assert.equal((await shown()).homeImage, '');
    assert.equal((await put(await shown())).status, 200);
  });

  test('année du pied de page', () => {
    assert.equal(footerYearOf({ footerYear: 'auto' }, new Date('2027-03-01')), '2027');
    assert.equal(footerYearOf({ footerYear: '2026' }), '2026');
  });
});

describe('tableau de bord', () => {
  test('chiffres selon le compte', async () => {
    const chef = await (await call('/api/admin/overview', { cookie: await login('chef') })).json();
    assert.equal(chef.full, true);
    assert.equal(chef.ownDocuments, 1);
    assert.equal(chef.accounts, 2);
    assert.ok(chef.warnings.some((w) => w.code === 'no_default_payslip'));
    const alice = await (await call('/api/admin/overview', { cookie: await login('alice') })).json();
    assert.equal(alice.full, false);
    assert.equal(alice.structures, 1);
    assert.equal(alice.accounts, null);
  });
});

describe('journal et sessions', () => {
  test('journal des connexions réservé aux comptes admin', async () => {
    await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.9' },
      body: JSON.stringify({ username: 'chef', password: 'faux' }),
    });
    assert.equal((await call('/api/admin/login-logs', { cookie: await login('alice') })).status, 403);
    const r = await (await call('/api/admin/login-logs?failures=1', { cookie: await login('chef') })).json();
    assert.ok(r.logs.length >= 1);
    assert.ok(r.logs.every((l) => l.success === false));
    assert.ok(r.failuresLastDay >= 1);
  });

  test('fermer ses autres sessions garde la session courante', async () => {
    const other = await login('chef', '198.51.100.1');
    const current = await login('chef', '198.51.100.2');
    const list = await (await call('/api/auth/sessions', { cookie: current })).json();
    assert.ok(list.sessions.some((s) => s.current));
    const r = await (await call('/api/auth/sessions/close-others', { method: 'POST', cookie: current })).json();
    assert.ok(r.closed >= 1);
    assert.equal((await call('/api/auth/me', { cookie: other })).status, 401);
    assert.equal((await call('/api/auth/me', { cookie: current })).status, 200);
  });
});
