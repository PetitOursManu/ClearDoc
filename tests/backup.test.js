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
import { Writable } from 'node:stream';
import { safeEntry, applyImport, writeBackupFile } from '../server/backup.js';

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
  A.db.prepare("INSERT INTO companies (id, name, visibility, access_code, image_path) VALUES ('c1', 'Lutins', 'code', 'Bienvenue 2027', '/uploads/photo.png')").run();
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
    assert.equal(B.db.prepare("SELECT image_path FROM companies WHERE id = 'c1'").get().image_path, '/uploads/photo.png');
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

describe('intégrité des fichiers', () => {
  test('un fichier qui contient des signatures ZIP revient à l’identique', async () => {
    const C = await instance('c');
    const D = await instance('d');
    const contents = {};
    for (const [name, sig] of Object.entries({ descripteur: [0x50, 0x4b, 7, 8], entree: [0x50, 0x4b, 3, 4], repertoire: [0x50, 0x4b, 1, 2], fin: [0x50, 0x4b, 5, 6] })) {
      contents[`${name}.mp4`] = Buffer.concat([Buffer.alloc(70000, 7), Buffer.from(sig), Buffer.alloc(70000, 9)]);
      fs.writeFileSync(path.join(C.dirs.videos, `${name}.mp4`), contents[`${name}.mp4`]);
    }
    const { status } = await importInto(D, await exportFrom(C));
    assert.equal(status, 200);
    for (const [name, data] of Object.entries(contents)) assert.ok(fs.readFileSync(path.join(D.dirs.videos, name)).equals(data), name);
    await C.close();
    await D.close();
  });

  test('archive abîmée ou coupée : refusée avant tout remplacement', async () => {
    const zip = await exportFrom(A);
    const before = fs.readdirSync(B.dirs.uploads);
    const damaged = Buffer.from(zip);
    damaged[damaged.indexOf('PNGDATA')] ^= 1;
    const r = await importInto(B, damaged, { apply: false });
    assert.equal(r.status, 400);
    assert.match(r.preview.error, /photo\.png/);
    assert.equal((await importInto(B, zip.subarray(0, zip.length - 40), { apply: false })).status, 400);
    assert.deepEqual(fs.readdirSync(B.dirs.uploads), before);
  });

  test('le même import lancé deux fois : un seul passe, les fichiers restent', async () => {
    const C = await instance('c2');
    const { preview, cookie } = await importInto(C, await exportFrom(A), { apply: false });
    const url = `${C.base}/api/admin/import/${preview.importId}/apply`;
    const codes = (await Promise.all([1, 2].map(() => fetch(url, { method: 'POST', headers: { cookie } })))).map((r) => r.status).sort();
    assert.deepEqual(codes, [200, 409]);
    assert.equal((await fetch(url, { method: 'POST', headers: { cookie } })).status, 404);
    assert.deepEqual(fs.readdirSync(C.dirs.uploads).sort(), ['photo.png', 'planning.pdf']);
    await C.close();
  });

  test('échec pendant le remplacement : base et fichiers reviennent comme avant', async () => {
    const C = await instance('c3');
    C.db.prepare("INSERT INTO categories (id, title) VALUES ('ici', 'Ici')").run();
    fs.writeFileSync(path.join(C.dirs.uploads, 'ici.png'), 'ici');
    const staging = path.join(C.dir, 'staging', 'files');
    fs.mkdirSync(path.join(staging, 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(staging, 'uploads', 'neuf.png'), 'neuf');
    fs.writeFileSync(path.join(C.dir, 'pas-un-dossier'), '');
    const broken = { ...C.dirs, videos: path.join(C.dir, 'pas-un-dossier', 'videos') };
    assert.throws(() => applyImport(C.db, { tables: { categories: [{ id: 'neuve', title: 'Neuve' }] } }, staging, broken));
    assert.deepEqual(C.db.prepare('SELECT id FROM categories').all(), [{ id: 'ici' }]);
    assert.deepEqual(fs.readdirSync(C.dirs.uploads), ['ici.png']);
    assert.deepEqual(fs.readdirSync(path.join(staging, 'uploads')), ['neuf.png']);
    await C.close();
  });
});

describe('réglages liés à une clé', () => {
  test('sans les clés : connexion Kosmy Board et services d’IA d’ici gardés ensemble', async () => {
    const C = await instance('c4');
    const D = await instance('d4');
    const put = (inst, values) => { for (const [k, v] of Object.entries(values)) inst.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v); };
    const get = (k) => D.db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value;
    put(C, {
      KOSMY_BOARD_ISSUER: 'https://ancien', KOSMY_BOARD_CLIENT_ID: 'ancien', KOSMY_BOARD_CLIENT_SECRET: 's1',
      VIDEO_AI: '{"text":{"provider":"custom","options":{"custom":{"baseUrl":"https://ailleurs/v1"}}}}', AI_API_KEY: 'k1', AI_API_BASE_URL: 'https://ia-ancienne/v1', AGENT_API_KEY: 'k2',
      AGENT_SETTINGS: JSON.stringify({ name: 'Cleo', provider: 'custom', baseUrl: 'https://agent-ancien/v1', sttProvider: 'openai' }),
    });
    put(D, {
      KOSMY_BOARD_ISSUER: 'https://neuf', KOSMY_BOARD_CLIENT_ID: 'neuf', KOSMY_BOARD_CLIENT_SECRET: 's2',
      VIDEO_AI: '{"text":{"provider":"openrouter"}}', AI_API_KEY: 'k3', AI_API_BASE_URL: 'https://ia-neuve/v1', AGENT_API_KEY: 'k4', AGENT_SETTINGS: JSON.stringify({ provider: 'mistral' }),
    });
    assert.equal((await importInto(D, await exportFrom(C))).status, 200);
    assert.equal(get('KOSMY_BOARD_CLIENT_ID'), 'neuf');
    assert.equal(get('KOSMY_BOARD_ISSUER'), 'https://neuf');
    assert.equal(get('AI_API_BASE_URL'), 'https://ia-neuve/v1');
    assert.equal(get('VIDEO_AI'), '{"text":{"provider":"openrouter"}}', 'service des vidéos gardé avec sa clé');
    const agent = JSON.parse(get('AGENT_SETTINGS'));
    assert.equal(agent.provider, 'mistral');
    assert.equal(agent.baseUrl, undefined, 'la clé d’ici ne part jamais vers l’adresse de l’archive');
    assert.equal(agent.name, 'Cleo');
    assert.equal(agent.sttProvider, 'openai', 'pas de clé de dictée ici : réglage importé');

    assert.equal((await importInto(D, await exportFrom(C, '?secrets=1'))).status, 200);
    assert.deepEqual([get('KOSMY_BOARD_CLIENT_ID'), get('KOSMY_BOARD_CLIENT_SECRET'), get('AI_API_BASE_URL')], ['ancien', 's1', 'https://ia-ancienne/v1']);
    await C.close();
    await D.close();
  });
});

describe('sauvegardes', () => {
  test('disque plein : erreur rendue, aucun fichier incomplet, pas d’erreur perdue', async (t) => {
    const dir = path.join(B.dir, 'backups-plein');
    const lost = [];
    const onLost = (e) => lost.push(e);
    process.on('unhandledRejection', onLost);
    t.mock.method(fs, 'createWriteStream', (p) => {
      fs.writeFileSync(p, 'début');
      return new Writable({ write(_c, _e, cb) { setImmediate(() => cb(Object.assign(new Error('plein'), { code: 'ENOSPC' }))); } });
    });
    await assert.rejects(writeBackupFile(B.db, B.dirs, dir), { code: 'ENOSPC' });
    await new Promise((r) => setTimeout(r, 50));
    process.off('unhandledRejection', onLost);
    assert.deepEqual(lost, []);
    assert.deepEqual(fs.readdirSync(dir), []);
  });

  test('deux sauvegardes dans la même seconde : deux fichiers', async () => {
    const dir = path.join(B.dir, 'backups-double');
    const names = await Promise.all([1, 2].map(() => writeBackupFile(B.db, B.dirs, dir)));
    assert.notEqual(names[0], names[1]);
    assert.equal(fs.readdirSync(dir).length, 2);
  });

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
