/**
 * Tests de la connexion admin : sessions révocables, rôles, limitation des
 * tentatives, changement de mot de passe. Base SQLite en mémoire, horloge simulée.
 *
 * Lancer : npm test
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createAuth, passwordProblem, THROTTLE } from '../server/auth.js';
import {
  migrateAccounts, disableBoardAccount, ACCOUNT_ROLES, SESSION_COOKIE, SESSION_IDLE_MS, SESSION_MAX_MS,
} from '../server/accounts.js';
import { trustProxySetting } from '../server/security.js';

const SECRET = 'test-secret-for-cleardoc-auth-0123456789';
const PASSWORD = 'phrase de passe solide';
const MIN = 60 * 1000;

let server;
let base;
let db;
let clock;

function startApp() {
  db = new Database(':memory:');
  db.exec(`CREATE TABLE login_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL,
           success INTEGER NOT NULL DEFAULT 0, ip TEXT, logged_at DATETIME DEFAULT CURRENT_TIMESTAMP);
           CREATE TABLE admin_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
           password_hash TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  db.exec('ALTER TABLE admin_users ADD COLUMN kosmy_board_sub TEXT DEFAULT NULL; ALTER TABLE admin_users ADD COLUMN kosmy_board_issuer TEXT DEFAULT NULL');
  migrateAccounts(db);
  const hash = bcrypt.hashSync(PASSWORD, 4);
  db.prepare('INSERT INTO admin_users (id, username, password_hash, role) VALUES (?, ?, ?, ?)')
    .run('a1', 'admin', hash, ACCOUNT_ROLES.ADMIN);
  db.prepare('INSERT INTO admin_users (id, username, password_hash, role) VALUES (?, ?, ?, ?)')
    .run('a2', 'structure', hash, ACCOUNT_ROLES.STRUCTURE_ADMIN);

  clock = { t: Date.UTC(2026, 11, 18, 9, 0, 0) };
  const auth = createAuth({ db, jwtSecret: SECRET, secure: false, now: () => clock.t });

  const app = express();
  app.set('trust proxy', trustProxySetting(''));
  app.use(express.json());
  app.use(cookieParser());
  app.use(auth.createAuthRouter());
  app.get('/api/private', auth.requireAuth, (req, res) => res.json({ ok: true, admin: req.admin }));
  app.get('/api/owner', auth.requireFullAdmin, (_req, res) => res.json({ ok: true }));

  return new Promise((resolve) => {
    server = http.createServer(app).listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
}

/** Valeur du cookie de session dans une réponse, ou null. */
function sessionCookie(res) {
  const line = (res.headers.getSetCookie?.() || []).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  if (!line) return null;
  const value = line.split(';')[0].slice(SESSION_COOKIE.length + 1);
  return value || null;
}

function call(path, { method = 'GET', body, cookie, ip } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = `${SESSION_COOKIE}=${cookie}`;
  if (ip) headers['x-forwarded-for'] = ip;
  return fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

const login = (username = 'admin', password = PASSWORD, ip = '203.0.113.1') =>
  call('/api/auth/login', { method: 'POST', body: { username, password }, ip });

async function loginCookie(username = 'admin', ip) {
  const res = await login(username, PASSWORD, ip);
  assert.equal(res.status, 200);
  const cookie = sessionCookie(res);
  assert.ok(cookie);
  return cookie;
}

before(startApp);
after(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  db.exec('DELETE FROM admin_sessions; DELETE FROM login_throttle; DELETE FROM login_logs;');
  db.prepare('UPDATE admin_users SET password_hash = ?, disabled = 0').run(bcrypt.hashSync(PASSWORD, 4));
  db.prepare("UPDATE admin_users SET role = 'structure_admin' WHERE id = 'a2'").run();
  db.prepare("UPDATE admin_users SET role = 'admin' WHERE id = 'a1'").run();
  db.prepare("DELETE FROM admin_users WHERE id NOT IN ('a1', 'a2')").run();
  clock.t = Date.UTC(2026, 11, 18, 9, 0, 0);
});

describe('connexion', () => {
  test('identifiants corrects : cookie httpOnly SameSite=Strict, rôle renvoyé', async () => {
    const res = await login();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, username: 'admin' });
    const line = res.headers.getSetCookie().find((c) => c.startsWith(SESSION_COOKIE));
    assert.match(line, /HttpOnly/i);
    assert.match(line, /SameSite=Strict/i);

    const me = await call('/api/auth/me', { cookie: sessionCookie(res) });
    assert.deepEqual(await me.json(), {
      ok: true, username: 'admin', role: 'admin', canGenerateVideos: true, hasPassword: true, structureIds: [],
    });
  });

  test('mauvais mot de passe et identifiant inconnu : même réponse', async () => {
    const wrong = await login('admin', 'pas le bon');
    const unknown = await login('personne', 'pas le bon', '203.0.113.2');
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(await wrong.json(), await unknown.json());
    assert.equal(db.prepare('SELECT COUNT(*) n FROM login_logs WHERE success = 0').get().n, 2);
  });

  test('champs manquants ou trop longs refusés', async () => {
    assert.equal((await call('/api/auth/login', { method: 'POST', body: {} })).status, 400);
    assert.equal((await login('admin', 'x'.repeat(500))).status, 401);
  });

  test('la déconnexion révoque vraiment la session', async () => {
    const cookie = await loginCookie();
    assert.equal((await call('/api/private', { cookie })).status, 200);
    assert.equal((await call('/api/auth/logout', { method: 'POST', cookie })).status, 200);
    // Le même jeton, rejoué, ne vaut plus rien.
    assert.equal((await call('/api/private', { cookie })).status, 401);
    assert.equal((await call('/api/auth/me', { cookie })).status, 401);
  });

  test('jeton falsifié, non signé ou d\'une session inconnue : refusé', async () => {
    const cookie = await loginCookie();
    const { sid } = jwt.decode(cookie);
    const forged = jwt.sign({ sid, uid: 'a1' }, 'autre-secret');
    const unsigned = jwt.sign({ sid, uid: 'a1' }, null, { algorithm: 'none' });
    const unknown = jwt.sign({ sid: 'inconnue', uid: 'a1' }, SECRET);
    const otherUser = jwt.sign({ sid, uid: 'a2' }, SECRET);
    for (const bad of [forged, unsigned, unknown, otherUser, 'nimporte-quoi']) {
      assert.equal((await call('/api/private', { cookie: bad })).status, 401);
    }
  });
});

describe('durée des sessions', () => {
  test('inactive plus d\'une heure : expirée', async () => {
    const cookie = await loginCookie();
    clock.t += SESSION_IDLE_MS + 1;
    assert.equal((await call('/api/private', { cookie })).status, 401);
  });

  test('une activité prolonge la session', async () => {
    const cookie = await loginCookie();
    clock.t += 40 * MIN;
    assert.equal((await call('/api/private', { cookie })).status, 200);
    clock.t += 40 * MIN; // 80 min après la connexion, 40 min après la dernière activité
    assert.equal((await call('/api/private', { cookie })).status, 200);
  });

  test('la vérification périodique (/me) ne prolonge pas la session', async () => {
    const cookie = await loginCookie();
    clock.t += 40 * MIN;
    assert.equal((await call('/api/auth/me', { cookie })).status, 200);
    clock.t += 40 * MIN;
    assert.equal((await call('/api/auth/me', { cookie })).status, 401);
  });

  test('12 heures au maximum, même active', async () => {
    const cookie = await loginCookie();
    for (let elapsed = 0; elapsed < SESSION_MAX_MS - 30 * MIN; elapsed += 30 * MIN) {
      clock.t += 30 * MIN;
      assert.equal((await call('/api/private', { cookie })).status, 200);
    }
    clock.t += 31 * MIN;
    assert.equal((await call('/api/private', { cookie })).status, 401);
  });
});

describe('limitation des tentatives', () => {
  test(`${THROTTLE.ipMax} échecs depuis une IP : bloquée, même avec le bon mot de passe`, async () => {
    for (let i = 0; i < THROTTLE.ipMax; i++) assert.equal((await login('admin', 'faux', '198.51.100.7')).status, 401);
    assert.equal((await login('admin', PASSWORD, '198.51.100.7')).status, 429);
    // Une autre IP n'est pas touchée.
    assert.equal((await login('admin', PASSWORD, '198.51.100.8')).status, 200);
  });

  test('essais envoyés en même temps : la limite tient', async () => {
    const codes = (await Promise.all(Array.from({ length: 20 }, () => login('admin', 'mauvais mot de passe', '203.0.113.44')))).map((r) => r.status);
    assert.equal(codes.filter((c) => c === 401).length, THROTTLE.ipMax);
    assert.equal(codes.filter((c) => c === 429).length, 20 - THROTTLE.ipMax);
  });

  test('le 5e essai, juste, passe encore ; un compte désactivé ne consomme pas d’essai', async () => {
    for (let i = 0; i < THROTTLE.ipMax - 1; i++) await login('admin', 'mauvais mot de passe', '203.0.113.45');
    assert.equal((await login('admin', PASSWORD, '203.0.113.45')).status, 200);
    db.prepare("UPDATE admin_users SET disabled = 1 WHERE id = 'a1'").run();
    for (let i = 0; i < THROTTLE.ipMax + 2; i++) assert.equal((await login('admin', PASSWORD, '203.0.113.46')).status, 403);
  });

  test('le blocage se lève après 15 minutes', async () => {
    for (let i = 0; i < THROTTLE.ipMax; i++) await login('admin', 'faux', '198.51.100.9');
    assert.equal((await login('admin', PASSWORD, '198.51.100.9')).status, 429);
    clock.t += THROTTLE.blockMs + 1;
    assert.equal((await login('admin', PASSWORD, '198.51.100.9')).status, 200);
  });

  test(`${THROTTLE.userMax} échecs sur un identifiant depuis des IP différentes : identifiant bloqué`, async () => {
    for (let i = 0; i < THROTTLE.userMax; i++) {
      assert.equal((await login('admin', 'faux', `192.0.2.${i + 1}`)).status, 401);
    }
    assert.equal((await login('admin', PASSWORD, '192.0.2.200')).status, 429);
    // Un autre compte reste accessible.
    assert.equal((await login('structure', PASSWORD, '192.0.2.201')).status, 200);
  });

  test('une connexion réussie remet le compteur de l\'IP à zéro', async () => {
    for (let i = 0; i < THROTTLE.ipMax - 1; i++) await login('admin', 'faux', '198.51.100.20');
    assert.equal((await login('admin', PASSWORD, '198.51.100.20')).status, 200);
    for (let i = 0; i < THROTTLE.ipMax - 1; i++) await login('admin', 'faux', '198.51.100.20');
    assert.equal((await login('admin', PASSWORD, '198.51.100.20')).status, 200);
  });
});

describe('rôles', () => {
  test('un sous-admin est connecté mais n\'a pas les droits de l\'admin principal', async () => {
    const cookie = await loginCookie('structure');
    const priv = await call('/api/private', { cookie });
    assert.equal(priv.status, 200);
    assert.equal((await priv.json()).admin.role, 'structure_admin');
    assert.equal((await call('/api/owner', { cookie })).status, 403);
  });

  test('le rôle est relu en base à chaque requête', async () => {
    const cookie = await loginCookie('structure');
    db.prepare("UPDATE admin_users SET role = 'admin' WHERE id = 'a2'").run();
    assert.equal((await call('/api/owner', { cookie })).status, 200);
  });

  test('compte supprimé : ses sessions ne valent plus rien', async () => {
    const cookie = await loginCookie('structure');
    db.prepare("DELETE FROM admin_users WHERE id = 'a2'").run();
    assert.equal((await call('/api/private', { cookie })).status, 401);
    db.prepare('INSERT INTO admin_users (id, username, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('a2', 'structure', bcrypt.hashSync(PASSWORD, 4), ACCOUNT_ROLES.STRUCTURE_ADMIN);
  });
});

describe('comptes gérés par Kosmy Board', () => {
  test('compte désactivé : bon mot de passe refusé (403), sessions ouvertes fermées', async () => {
    const cookie = await loginCookie('admin');
    db.prepare("UPDATE admin_users SET kosmy_board_sub = 'sub-a1', kosmy_board_issuer = 'https://kb.example/oidc' WHERE id = 'a1'").run();
    db.prepare("INSERT INTO admin_users (id, username, password_hash) VALUES ('a3', 'autre-admin', 'x')").run();
    assert.deepEqual(disableBoardAccount(db, { issuer: 'https://kb.example/oidc', sub: 'sub-a1' }), { status: 'disabled', account: 'admin' });
    assert.equal((await call('/api/private', { cookie })).status, 401);
    const again = await login('admin', PASSWORD, '203.0.113.60');
    assert.equal(again.status, 403);
    // Réactivé : les anciennes sessions restent fermées (version de session changée).
    db.prepare("UPDATE admin_users SET disabled = 0, kosmy_board_sub = NULL, kosmy_board_issuer = NULL WHERE id = 'a1'").run();
    assert.equal((await call('/api/private', { cookie })).status, 401);
    assert.equal((await login('admin', PASSWORD, '203.0.113.61')).status, 200);
  });

  test('compte sans mot de passe (créé par le Board) : connexion et changement de mot de passe refusés', async () => {
    db.prepare("INSERT INTO admin_users (id, username, password_hash) VALUES ('a4', 'board-only', '')").run();
    assert.equal((await login('board-only', 'peu importe', '203.0.113.70')).status, 401);
    const auth = createAuth({ db, jwtSecret: SECRET, secure: false, now: () => clock.t });
    const token = auth.sessions.issue(db.prepare("SELECT * FROM admin_users WHERE id = 'a4'").get());
    const me = await (await call('/api/auth/me', { cookie: token })).json();
    assert.equal(me.hasPassword, false);
    const res = await call('/api/auth/password', { method: 'POST', cookie: token, body: { currentPassword: '', newPassword: 'nouveau mot de passe' } });
    assert.equal(res.status, 400);
  });
});

describe('changement de mot de passe', () => {
  const change = (cookie, currentPassword, newPassword) =>
    call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword, newPassword } });

  test('refusé sans session, avec un mauvais mot de passe actuel ou un nouveau trop court', async () => {
    assert.equal((await change(null, PASSWORD, 'nouveau mot de passe')).status, 401);
    const cookie = await loginCookie();
    assert.equal((await change(cookie, 'faux', 'nouveau mot de passe')).status, 400);
    assert.equal((await change(cookie, PASSWORD, 'court')).status, 400);
    assert.equal((await change(cookie, PASSWORD, PASSWORD)).status, 400);
  });

  test('accepté : les autres sessions sont coupées, la session courante continue', async () => {
    const other = await loginCookie('admin', '203.0.113.50');
    const current = await loginCookie('admin', '203.0.113.51');
    const res = await change(current, PASSWORD, 'un tout nouveau mot de passe');
    assert.equal(res.status, 200);
    const renewed = sessionCookie(res);
    assert.ok(renewed);

    assert.equal((await call('/api/private', { cookie: other })).status, 401);
    assert.equal((await call('/api/private', { cookie: current })).status, 401);
    assert.equal((await call('/api/private', { cookie: renewed })).status, 200);

    assert.equal((await login('admin', PASSWORD, '203.0.113.52')).status, 401);
    assert.equal((await login('admin', 'un tout nouveau mot de passe', '203.0.113.53')).status, 200);
  });
});

describe('règles', () => {
  test('mot de passe : longueur minimale et différent de l\'identifiant', () => {
    assert.ok(passwordProblem('court'));
    assert.ok(passwordProblem('administrateur', 'Administrateur'));
    assert.equal(passwordProblem('une phrase assez longue', 'admin'), null);
  });

  test('proxy de confiance : seulement les adresses privées par défaut', () => {
    assert.equal(trustProxySetting(undefined), 'loopback, linklocal, uniquelocal');
    assert.equal(trustProxySetting('1'), 1);
    assert.equal(trustProxySetting('false'), false);
    assert.equal(trustProxySetting('10.0.0.1'), '10.0.0.1');
  });

  test('migration idempotente : comptes existants avec tous les droits', () => {
    const mem = new Database(':memory:');
    mem.exec("CREATE TABLE admin_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP); CREATE TABLE login_attempts (ip TEXT PRIMARY KEY);");
    mem.prepare("INSERT INTO admin_users (id, username, password_hash) VALUES ('x', 'ancien', 'h')").run();
    migrateAccounts(mem);
    migrateAccounts(mem);
    assert.equal(mem.prepare("SELECT role FROM admin_users WHERE id = 'x'").get().role, 'admin');
    assert.equal(mem.prepare("SELECT name FROM sqlite_master WHERE name = 'login_attempts'").get(), undefined);
  });
});
