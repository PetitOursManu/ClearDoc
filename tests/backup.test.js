/**
 * Tests de l'export / import : aller-retour complet entre deux instances,
 * options (comptes, clés), archive piégée, sauvegarde automatique, droits.
 *
 * Lancer : npm test
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import { createAuth } from '../server/auth.js';
import { migrateAccounts } from '../server/accounts.js';
import { migrateKosmyBoard } from '../server/kosmyBoard.js';
import { migrateStructures } from '../server/structures.js';
import { migrateInfoBlocks, createInfoBlocks } from '../server/infoBlocks.js';
import { createBackupRouter } from '../server/routes/backup.js';
import { safeEntry } from '../server/backup.js';

const SECRET = 'test-secret-for-cleardoc-backup-0123456789';
const PASSWORD = 'phrase de passe solide';
const SCHEMA = `
  CREATE TABLE documents (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
    image_path TEXT, category TEXT NOT NULL DEFAULT 'autres', keywords TEXT NOT NULL DEFAULT '[]',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, video_url TEXT);
  CREATE TABLE categories (id TEXT PRIMARY KEY, title TEXT NOT NULL);
  CREATE TABLE descriptions (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '');
  CREATE TABLE admin_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE login_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, success INTEGER NOT NULL DEFAULT 0, ip TEXT, logged_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE payslip_zones (id TEXT PRIMARY KEY, document_id TEXT NOT NULL, x REAL, y REAL, width REAL, height REAL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE payslip_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE pdf_files (id TEXT PRIMARY KEY, name TEXT NOT NULL, filename TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE company_pdfs (company_id TEXT NOT NULL, pdf_id TEXT NOT NULL, PRIMARY KEY (company_id, pdf_id));
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
`;

/** Une instance de ClearDoc minimale (base + dossiers + routes d'export). */
async function instance(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `cleardoc-${name}-`));
  const dirs = { uploads: path.join(dir, 'uploads'), videos: path.join(dir, 'videos'), branding: path.join(dir, 'branding') };
  Object.values(dirs).forEach((d) => fs.mkdirSync(d));
  const db = new Database(':memory:');
  db.exec(SCHEMA);
  migrateKosmyBoard(db);
  migrateAccounts(db);
  migrateStructures(db);
  migrateInfoBlocks(db);
  db.prepare("INSERT INTO admin_users (id, username, password_hash, role) VALUES (?, ?, ?, 'admin')").run(`${name}-admin`, `chef-${name}`, bcrypt.hashSync(PASSWORD, 4));
  db.prepare("INSERT INTO admin_users (id, username, password_hash, role) VALUES (?, ?, ?, 'structure_admin')").run(`${name}-s`, `alice-${name}`, bcrypt.hashSync(PASSWORD, 4));
  const auth = createAuth({ db, jwtSecret: SECRET, secure: false });
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json());
  app.use(cookieParser());
  app.use(auth.createAuthRouter());
  app.use(createBackupRouter({ db, dataDir: dir, dirs, requireFullAdmin: auth.requireFullAdmin, maxUploadMb: 50 }));
  const server = await new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (username) => {
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
    return res.headers.getSetCookie().find((c) => c.startsWith('authToken=')).split(';')[0];
  };
  return { db, dir, dirs, base, login, user: `chef-${name}`, close: () => new Promise((r) => server.close(r)).then(() => fs.rmSync(dir, { recursive: true, force: true })) };
}

let A;
let B;

before(async () => {
  A = await instance('a');
  B = await instance('b');
  // Contenu de A
  A.db.prepare("INSERT INTO categories (id, title) VALUES ('salaire', 'Salaire')").run();
  A.db.prepare("INSERT INTO companies (id, name, visibility, access_code) VALUES ('c1', 'Lutins', 'code', 'Bienvenue 2027')").run();
  A.db.prepare("INSERT INTO documents (id, title, description, structure_id, image_path) VALUES ('d1', 'Prime', '<p>ok</p>', 'c1', '/uploads/photo.png')").run();
  A.db.prepare("INSERT INTO pdf_files (id, name, filename, structure_id) VALUES ('p1', 'Planning', '/uploads/planning.pdf', 'c1')").run();
  A.db.prepare("INSERT INTO company_pdfs (company_id, pdf_id) VALUES ('c1', 'p1')").run();
  A.db.prepare("INSERT INTO admin_structures (admin_id, company_id) VALUES ('a-s', 'c1')").run();
  A.db.prepare("INSERT INTO settings (key, value) VALUES ('AI_API_KEY', 'sk-secret-a'), ('VIDEO_THEME', 'noir'), ('VIDEO_PENDING', '{}'), ('MIGRATION_X', '1')").run();
  createInfoBlocks(A.db).create({ structureId: 'c1', type: 'contact', title: 'Paie', content: { name: 'Service paie', phone: '0102030405' } });
  fs.writeFileSync(path.join(A.dirs.uploads, 'photo.png'), Buffer.from('PNGDATA'));
  fs.writeFileSync(path.join(A.dirs.uploads, 'planning.pdf'), Buffer.from('%PDF-1.4 test'));
  fs.writeFileSync(path.join(A.dirs.videos, 'video.mp4'), Buffer.alloc(300 * 1024, 7)); // plus gros qu'un morceau de lecture
  fs.writeFileSync(path.join(A.dirs.uploads, 'note.txt'), 'pas exporté');
  // Contenu de B, qui doit disparaître
  B.db.prepare("INSERT INTO categories (id, title) VALUES ('ancienne', 'Ancienne')").run();
  B.db.prepare("INSERT INTO settings (key, value) VALUES ('AI_API_KEY', 'sk-secret-b')").run();
  fs.writeFileSync(path.join(B.dirs.uploads, 'ancienne.png'), 'old');
});
after(async () => { await A.close(); await B.close(); });

async function exportFrom(inst, query = '') {
  const cookie = await inst.login(inst.user);
  const res = await fetch(`${inst.base}/api/admin/export${query}`, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /cleardoc-export-\d{4}-\d{2}-\d{2}\.zip/);
  return Buffer.from(await res.arrayBuffer());
}

async function importInto(inst, zip, { apply = true } = {}) {
  const cookie = await inst.login(inst.user);
  const form = new FormData();
  form.append('archive', new Blob([zip], { type: 'application/zip' }), 'export.zip');
  const res = await fetch(`${inst.base}/api/admin/import`, { method: 'POST', headers: { cookie }, body: form });
  const preview = await res.json();
  if (res.status !== 200 || !apply) return { status: res.status, preview, cookie };
  const r = await fetch(`${inst.base}/api/admin/import/${preview.importId}/apply`, { method: 'POST', headers: { cookie } });
  return { status: r.status, preview, result: await r.json(), cookie };
}

describe('export', () => {
  test('réservé aux comptes admin', async () => {
    const cookie = await A.login('alice-a');
    assert.equal((await fetch(`${A.base}/api/admin/export`, { headers: { cookie } })).status, 403);
    assert.equal((await fetch(`${A.base}/api/admin/export`)).status, 401);
  });
});

describe('aller-retour A → B', () => {
  test('sans comptes ni clés : contenu et fichiers remplacés, comptes et clés de B gardés', async () => {
    const zip = await exportFrom(A);
    const { status, preview, result } = await importInto(B, zip);
    assert.equal(status, 200, JSON.stringify(result));
    assert.equal(preview.accounts, false);
    assert.equal(preview.secrets, false);
    assert.equal(preview.counts.documents, 1);
    assert.equal(preview.files, 3);

    assert.deepEqual(B.db.prepare('SELECT id FROM categories').all().map((r) => r.id), ['salaire']);
    assert.equal(B.db.prepare("SELECT access_code FROM companies WHERE id = 'c1'").get().access_code, 'Bienvenue 2027');
    assert.equal(B.db.prepare("SELECT title FROM info_blocks").get().title, 'Paie');
    assert.equal(B.db.prepare("SELECT value FROM settings WHERE key = 'AI_API_KEY'").get().value, 'sk-secret-b', 'clé de B gardée');
    assert.equal(B.db.prepare("SELECT value FROM settings WHERE key = 'VIDEO_THEME'").get().value, 'noir');
    assert.equal(B.db.prepare("SELECT value FROM settings WHERE key = 'MIGRATION_X'").get(), undefined);
    assert.ok(B.db.prepare("SELECT 1 FROM admin_users WHERE username = 'chef-b'").get(), 'comptes de B gardés');

    assert.deepEqual(fs.readdirSync(B.dirs.uploads).sort(), ['photo.png', 'planning.pdf']);
    assert.equal(fs.statSync(path.join(B.dirs.videos, 'video.mp4')).size, 300 * 1024);
    assert.ok(result.backup.startsWith('avant-import-'));
    assert.ok(fs.existsSync(path.join(B.dir, 'backups', result.backup)), 'sauvegarde automatique écrite');
  });

  test('avec comptes et clés : comptes remplacés, sessions fermées', async () => {
    const zip = await exportFrom(A, '?accounts=1&secrets=1');
    const { status, preview, result, cookie } = await importInto(B, zip);
    assert.equal(status, 200);
    assert.equal(preview.accounts, true);
    assert.equal(result.accountsReplaced, true);
    assert.equal(B.db.prepare("SELECT value FROM settings WHERE key = 'AI_API_KEY'").get().value, 'sk-secret-a');
    assert.ok(B.db.prepare("SELECT 1 FROM admin_users WHERE username = 'chef-a'").get());
    assert.equal(B.db.prepare("SELECT 1 FROM admin_users WHERE username = 'chef-b'").get(), undefined);
    assert.deepEqual(B.db.prepare('SELECT admin_id, company_id FROM admin_structures').all(), [{ admin_id: 'a-s', company_id: 'c1' }]);
    assert.equal((await fetch(`${B.base}/api/admin/backups`, { headers: { cookie } })).status, 401, 'session fermée');
    // Le compte importé se connecte sur B avec son mot de passe.
    assert.ok((await B.login('chef-a')).startsWith('authToken='));
    B.user = 'chef-a';
  });
});

describe('archive refusée ou piégée', () => {
  function zipOf(entries) {
    return new Promise((resolve) => {
      const parts = [];
      const z = new Zip((err, chunk, final) => { parts.push(Buffer.from(chunk)); if (final) resolve(Buffer.concat(parts)); });
      for (const [name, data] of entries) {
        const f = new ZipPassThrough(name);
        z.add(f);
        f.push(typeof data === 'string' ? strToU8(data) : data, true);
      }
      z.end();
    });
  }

  test('chemins hors des dossiers prévus : jamais écrits', () => {
    for (const bad of ['files/uploads/../../evil.js', '../x.png', 'files/uploads/a/b.png', 'files/videos/x.exe', 'files/branding/autre.png', 'files/uploads/..']) {
      assert.equal(safeEntry(bad), null, bad);
    }
    assert.deepEqual(safeEntry('files/uploads/a.png'), { dir: 'uploads', file: 'a.png' });
  });

  test('pas une archive ClearDoc, ou version future : refusée sans rien toucher', async () => {
    const before = B.db.prepare('SELECT COUNT(*) n FROM categories').get().n;
    const notOurs = await zipOf([['readme.txt', 'bonjour']]);
    assert.equal((await importInto(B, notOurs, { apply: false })).status, 400);
    const future = await zipOf([['cleardoc-export.json', JSON.stringify({ format: 'cleardoc-export', version: 99, tables: {} })]]);
    assert.equal((await importInto(B, future, { apply: false })).status, 400);
    assert.equal(B.db.prepare('SELECT COUNT(*) n FROM categories').get().n, before);
  });

  test('contenu dangereux nettoyé, entrées piégées ignorées, tables inconnues ignorées', async () => {
    const manifest = {
      format: 'cleardoc-export', version: 1, tables: {
        documents: [{ id: 'x', title: 'X', description: '<p onclick="steal()">texte<script>1</script></p>', category: 'autres', keywords: '[]' }],
        info_blocks: [{ id: 'b', type: 'links', title: 'L', content: JSON.stringify({ items: [{ label: 'bad', url: 'javascript:alert(1)' }] }), style: '{}' },
          { id: 'b2', type: 'button', title: 'B', content: JSON.stringify({ label: 'Ok', url: '/explications' }), style: JSON.stringify({ font: 'comic' }) }],
        sqlite_master: [{ name: 'evil' }],
        admin_sessions: [{ id: 'forged', admin_id: 'x' }],
      },
    };
    const zip = await zipOf([
      ['cleardoc-export.json', JSON.stringify(manifest)],
      ['files/uploads/../../../escape.png', 'x'],
      ['files/uploads/ok.png', 'ok'],
    ]);
    const { status } = await importInto(B, zip);
    assert.equal(status, 200);
    assert.equal(B.db.prepare("SELECT description FROM documents WHERE id = 'x'").get().description, '<p>texte</p>');
    assert.equal(B.db.prepare("SELECT id FROM info_blocks").all().map((r) => r.id).join(), 'b2', 'bloc au lien dangereux écarté');
    assert.equal(JSON.parse(B.db.prepare("SELECT style FROM info_blocks WHERE id = 'b2'").get().style).font, 'nunito');
    assert.equal(B.db.prepare("SELECT COUNT(*) n FROM admin_sessions WHERE id = 'forged'").get().n, 0);
    assert.ok(!fs.existsSync(path.join(B.dir, '..', 'escape.png')));
    assert.ok(!fs.existsSync(path.join(path.dirname(B.dir), 'escape.png')));
    assert.deepEqual(fs.readdirSync(B.dirs.uploads), ['ok.png']);
  });
});

describe('sauvegardes', () => {
  test('liste et téléchargement réservés, noms vérifiés', async () => {
    const cookie = await B.login('chef-a');
    const created = await (await fetch(`${B.base}/api/admin/backups`, { method: 'POST', headers: { cookie } })).json();
    assert.ok(created.name.startsWith('sauvegarde-'));
    const list = await (await fetch(`${B.base}/api/admin/backups`, { headers: { cookie } })).json();
    assert.ok(list.backups.some((b) => b.name === created.name));
    assert.equal((await fetch(`${B.base}/api/admin/backups/${created.name}`, { headers: { cookie } })).status, 200);
    assert.equal((await fetch(`${B.base}/api/admin/backups/..%2F..%2Fcleardoc.db`, { headers: { cookie } })).status, 404);
  });
});
