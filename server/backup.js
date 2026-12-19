/**
 * Export et import de toutes les données de ClearDoc, pour les remettre sur un
 * autre ClearDoc (ou garder une sauvegarde).
 *
 * Archive .zip :
 *   files/uploads/…        images et PDF envoyés
 *   files/videos/…         vidéos publiées
 *   files/projets/…        texte et voix de chaque vidéo, pour pouvoir la modifier
 *   files/branding/…       filigrane des vidéos
 *   cleardoc-export.json   format, version, date, options, les lignes de chaque table, et
 *                          la taille et l'empreinte (SHA-256) de chaque fichier
 *
 * Les fichiers sont copiés sans compression et en flux (jamais une vidéo entière
 * en mémoire). Par défaut, ni les comptes ni les clés d'API ne sont exportés.
 * L'archive se lit par son répertoire central (jamais en cherchant des signatures dans
 * les données), et chaque fichier est comparé à son empreinte avant l'import.
 *
 * L'archive importée est traitée comme une donnée extérieure : chemins vérifiés
 * (pas de « ../ »), extensions et tailles limitées, tables et colonnes connues
 * seulement, HTML et blocs nettoyés à nouveau. Avant de remplacer quoi que ce
 * soit, une sauvegarde complète de l'instance est écrite dans data/backups/. Base et
 * fichiers changent ensemble : en cas d'erreur, tout revient comme avant.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import yazl from 'yazl';
import yauzl from 'yauzl';
import { sanitizeRichHtml } from './security.js';
import { cleanContent, cleanStyle, BLOCK_TYPES } from './infoBlocks.js';
import { PROJECT_FILE } from '../services/videoProjects.js';

export const EXPORT_FORMAT = 'cleardoc-export';
export const EXPORT_VERSION = 1;
const MANIFEST = 'cleardoc-export.json';

/** Tables du contenu, dans l'ordre d'import. */
const CONTENT_TABLES = [
  'categories', 'descriptions', 'companies', 'documents', 'pdf_files', 'company_pdfs',
  'payslip_settings', 'payslip_models', 'payslip_zones', 'info_blocks', 'settings',
];
const ACCOUNT_TABLES = ['admin_users', 'admin_structures'];

/** Dossiers de fichiers exportés, et ce qu'ils peuvent contenir. */
const FILE_DIRS = {
  uploads: /\.(jpe?g|png|gif|webp|pdf)$/i,
  videos: /\.mp4$/i,
  projets: PROJECT_FILE,
  branding: /^watermark\.png$/i,
};

/** Réglages jamais exportés (propres à l'instance ou temporaires). */
const NEVER_EXPORTED = (key) => /^MIGRATION_/.test(key) || key === 'VIDEO_PENDING';
/** Réglages secrets : seulement sur demande. */
export const isSecretKey = (key) => /KEY|SECRET|TOKEN|PASSWORD/i.test(key);

export class BackupError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const tableExists = (db, t) => Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(t));
const columnsOf = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);

/** Lignes à exporter. */
function collectTables(db, { accounts = false, secrets = false } = {}) {
  const tables = {};
  for (const t of [...CONTENT_TABLES, ...(accounts ? ACCOUNT_TABLES : [])]) {
    if (!tableExists(db, t)) continue;
    let rows = db.prepare(`SELECT * FROM ${t}`).all();
    if (t === 'settings') rows = rows.filter((r) => !NEVER_EXPORTED(r.key) && (secrets || !isSecretKey(r.key)));
    tables[t] = rows;
  }
  return tables;
}

function listFiles(dirs) {
  const out = [];
  for (const [name, allowed] of Object.entries(FILE_DIRS)) {
    const dir = dirs[name];
    if (!dir || !fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      if (allowed.test(f) && fs.statSync(full).isFile()) out.push({ entry: `files/${name}/${f}`, full });
    }
  }
  return out;
}

/** Laisse passer les données en calculant leur taille et leur empreinte. */
function measure(done) {
  const hash = crypto.createHash('sha256');
  let size = 0;
  return new Transform({
    transform(chunk, _enc, next) { hash.update(chunk); size += chunk.length; next(null, chunk); },
    flush(next) { done({ size, sha256: hash.digest('hex') }); next(); },
  });
}

/**
 * Écrit l'archive dans `out` (réponse HTTP ou fichier), en respectant la vitesse
 * de l'écriture. Échoue proprement si `out` se ferme (téléchargement annulé, disque
 * plein). Renvoie le résumé.
 */
export async function writeExport(db, dirs, out, options = {}) {
  const tables = collectTables(db, options);
  const files = listFiles(dirs);
  const counts = Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.length]));
  const fileList = [];
  let reading = null;

  const zip = new yazl.ZipFile();
  zip.on('error', (err) => zip.outputStream.destroy(err));
  for (const f of files) {
    zip.addReadStreamLazy(f.entry, { compress: false }, (cb) => {
      reading = fs.createReadStream(f.full, { highWaterMark: 256 * 1024 });
      const tap = measure((m) => fileList.push({ path: f.entry, ...m }));
      for (const s of [reading, tap]) s.on('error', (err) => zip.outputStream.destroy(err));
      cb(null, reading.pipe(tap));
    });
  }
  // En dernier : les empreintes sont connues une fois les fichiers écrits.
  zip.addReadStreamLazy(MANIFEST, { compress: true }, (cb) => {
    const manifest = {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      options: { accounts: Boolean(options.accounts), secrets: Boolean(options.secrets) },
      counts,
      files: files.length,
      fileList,
      tables,
    };
    const t = new Transform({ transform(chunk, _enc, next) { next(null, chunk); } });
    t.end(Buffer.from(JSON.stringify(manifest)));
    cb(null, t);
  });
  zip.end();

  try {
    await pipeline(zip.outputStream, out);
  } catch (err) {
    reading?.destroy();
    throw err;
  }
  return { counts, files: files.length };
}

/** Fichier en cours d'écriture : jamais montré comme une sauvegarde. */
export const PARTIAL = '.partial';

/**
 * Sauvegarde complète (comptes et clés compris) dans data/backups/. Le fichier ne prend
 * son nom qu'une fois complet ; en cas d'erreur, rien ne reste.
 */
export async function writeBackupFile(db, dirs, backupsDir, label = 'sauvegarde') {
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(backupsDir, `${label}-${stamp}-${crypto.randomBytes(3).toString('hex')}.zip`);
  const partial = file + PARTIAL;
  try {
    await writeExport(db, dirs, fs.createWriteStream(partial, { flags: 'wx', mode: 0o600 }), { accounts: true, secrets: true });
    fs.renameSync(partial, file);
  } catch (err) {
    fs.rmSync(partial, { force: true });
    throw err;
  }
  return file;
}

/* ============================================================
 * Import
 * ============================================================ */

const MAX_MANIFEST_BYTES = 256 * 1024 * 1024;

/** Nom de fichier sûr d'une entrée « files/<dossier>/<nom> », ou null. */
export function safeEntry(name) {
  const m = /^files\/([a-z]+)\/([^/\\]+)$/.exec(name);
  if (!m || !Object.hasOwn(FILE_DIRS, m[1])) return null;
  const [, dir, file] = m;
  if (file === '.' || file === '..' || file.includes('\0') || !FILE_DIRS[dir].test(file)) return null;
  return { dir, file };
}

const openZip = (zipPath) => new Promise((resolve, reject) => {
  yauzl.open(zipPath, { lazyEntries: true, autoClose: false, decodeStrings: false }, (err, zip) => (err ? reject(err) : resolve(zip)));
});

/** Entrée suivante du répertoire central, ou null à la fin. */
const nextEntry = (zip) => new Promise((resolve, reject) => {
  const off = () => { zip.off('entry', onEntry); zip.off('end', onEnd); zip.off('error', onError); };
  const onEntry = (e) => { off(); resolve(e); };
  const onEnd = () => { off(); resolve(null); };
  const onError = (e) => { off(); reject(e); };
  zip.on('entry', onEntry);
  zip.on('end', onEnd);
  zip.on('error', onError);
  zip.readEntry();
});

const entryStream = (zip, entry) => new Promise((resolve, reject) => {
  zip.openReadStream(entry, (err, stream) => (err ? reject(err) : resolve(stream)));
});

/**
 * Lit une archive : écrit ses fichiers dans `stagingDir/<dossier>/` et renvoie le
 * manifeste, une fois chaque fichier vérifié. Limite : `maxBytes` décompressés au total.
 */
export async function readArchive(zipPath, stagingDir, { maxBytes = 8 * 1024 ** 3 } = {}) {
  fs.mkdirSync(stagingDir, { recursive: true });
  const written = new Map();
  let manifestText = null;
  let total = 0;
  let zip = null;
  try {
    zip = await openZip(zipPath);
    for (let entry = await nextEntry(zip); entry; entry = await nextEntry(zip)) {
      const name = entry.fileName.toString('utf-8');
      if (name === MANIFEST && manifestText === null) {
        if (entry.uncompressedSize > MAX_MANIFEST_BYTES) throw new BackupError('Archive trop grande');
        const chunks = [];
        for await (const chunk of await entryStream(zip, entry)) chunks.push(chunk);
        manifestText = Buffer.concat(chunks).toString('utf-8');
        continue;
      }
      const target = safeEntry(name);
      if (!target) continue; // entrée inconnue : ignorée (jamais écrite)
      // Taille annoncée : yauzl refuse ensuite une entrée qui en contient plus.
      total += entry.uncompressedSize;
      if (total > maxBytes) throw new BackupError('Archive trop grande une fois décompressée');
      const dir = path.join(stagingDir, target.dir);
      fs.mkdirSync(dir, { recursive: true });
      let measured = null;
      await pipeline(
        await entryStream(zip, entry),
        measure((m) => { measured = m; }),
        fs.createWriteStream(path.join(dir, target.file), { flags: 'wx' }),
      );
      written.set(name, measured);
    }
  } catch (err) {
    if (err instanceof BackupError) throw err;
    if (err?.code === 'ENOSPC') throw new BackupError('Plus assez de place sur le disque du serveur', 507);
    console.error('[backup] archive illisible :', err?.message);
    throw new BackupError('Archive illisible ou incomplète');
  } finally {
    zip?.close();
  }
  if (manifestText === null) throw new BackupError('Ce n’est pas une archive ClearDoc (cleardoc-export.json manquant)');

  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch {
    throw new BackupError('cleardoc-export.json illisible');
  }
  if (manifest?.format !== EXPORT_FORMAT) throw new BackupError('Ce n’est pas une archive ClearDoc');
  if (manifest.version > EXPORT_VERSION) throw new BackupError('Archive faite par une version plus récente de ClearDoc');
  if (!manifest.tables || typeof manifest.tables !== 'object') throw new BackupError('Archive sans données');
  for (const f of Array.isArray(manifest.fileList) ? manifest.fileList : []) {
    const got = written.get(f?.path);
    if (!got || got.size !== f.size || got.sha256 !== f.sha256) {
      throw new BackupError(`Archive abîmée : « ${path.posix.basename(String(f?.path))} » est incomplet ou a changé`);
    }
  }
  return { manifest, files: written.size };
}

/** Résumé d'une archive avant import. */
export function summarize(manifest, files) {
  const counts = {};
  for (const [t, rows] of Object.entries(manifest.tables)) if (Array.isArray(rows)) counts[t] = rows.length;
  return {
    exportedAt: manifest.exportedAt || null,
    accounts: Boolean(manifest.tables.admin_users),
    secrets: Boolean(manifest.options?.secrets),
    counts,
    files,
  };
}

/** Une ligne importée, nettoyée selon sa table (contenu riche, blocs). */
function cleanRow(table, row) {
  const r = { ...row };
  if ((table === 'documents' || table === 'descriptions') && typeof r.description === 'string') {
    r.description = sanitizeRichHtml(r.description);
  }
  if (table === 'info_blocks') {
    if (!BLOCK_TYPES.includes(r.type)) return null;
    try {
      r.content = JSON.stringify(cleanContent(r.type, JSON.parse(r.content || '{}')));
      r.style = JSON.stringify(cleanStyle(JSON.parse(r.style || '{}')));
    } catch {
      return null;
    }
  }
  if (table === 'settings' && (typeof r.key !== 'string' || NEVER_EXPORTED(r.key))) return null;
  return r;
}

/** Réglages qui n'ont de sens qu'avec leur clé : jamais mélangés avec la clé d'une autre instance. */
const KOSMY_KEYS = ['KOSMY_BOARD_ISSUER', 'KOSMY_BOARD_CLIENT_ID'];
const AI_KEYS = ['AI_API_BASE_URL', 'AI_MODEL'];
/** Services des vidéos : jamais l'adresse d'une archive avec une clé d'ici. */
const VIDEO_AI_KEY = /^(VIDEO_(TEXT|VOICE)_KEY_[A-Z]+|AI_API_KEY|ELEVENLABS_API_KEY)$/;
const AGENT_PARTS = [
  { secret: 'AGENT_API_KEY', fields: ['provider', 'baseUrl', 'model', 'thinking'] },
  { secret: 'AGENT_STT_API_KEY', fields: ['sttProvider', 'sttBaseUrl', 'sttModel'] },
];

const parseObject = (text) => {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};

/**
 * Réglages à importer. Quand l'archive n'a pas une clé, les réglages qui vont avec
 * restent ceux d'ici : la connexion Kosmy Board toujours (elle est propre à l'adresse
 * du site), les services d'IA si une clé est déjà en place ici.
 */
function settingsToImport(db, rows) {
  const valid = rows.filter((r) => r && typeof r === 'object' && typeof r.key === 'string');
  const inArchive = (key) => valid.some((r) => r.key === key && r.value);
  const local = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
  const keepLocal = (key) => !inArchive(key) && Boolean(process.env[key] || local(key));
  return valid.flatMap((r) => {
    if (KOSMY_KEYS.includes(r.key) && !inArchive('KOSMY_BOARD_CLIENT_SECRET')) return [];
    if (AI_KEYS.includes(r.key) && keepLocal('AI_API_KEY')) return [];
    if (r.key === 'VIDEO_AI' && !valid.some((x) => VIDEO_AI_KEY.test(x.key) && x.value)
      && [...Object.keys(process.env), ...db.prepare("SELECT key FROM settings WHERE value != ''").all().map((x) => x.key)].some((k) => VIDEO_AI_KEY.test(k))) return [];
    if (r.key !== 'AGENT_SETTINGS') return [r];
    const next = parseObject(r.value);
    const here = parseObject(local('AGENT_SETTINGS'));
    for (const { secret, fields } of AGENT_PARTS) {
      if (!keepLocal(secret)) continue;
      for (const f of fields) {
        if (here[f] === undefined) delete next[f];
        else next[f] = here[f];
      }
    }
    return [{ ...r, value: JSON.stringify(next) }];
  });
}

/** Déplace un fichier, même vers un autre volume. */
function moveFile(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    fs.copyFileSync(from, to);
    fs.rmSync(from);
  }
}

/**
 * Remplace les fichiers actuels par ceux de `stagingDir` ; les actuels sont mis de côté.
 * Si un déplacement échoue, tout est remis en place. `undo` fait de même plus tard.
 */
function swapFiles(stagingDir, dirs) {
  const moves = [];
  const undo = () => {
    for (const [from, to] of moves.reverse()) moveFile(to, from);
    moves.length = 0;
  };
  const move = (from, to) => { moveFile(from, to); moves.push([from, to]); };
  let count = 0;
  try {
    for (const name of Object.keys(FILE_DIRS)) {
      const to = dirs[name];
      if (!to) continue;
      const from = path.join(stagingDir, name);
      const aside = path.join(`${stagingDir}-previous`, name);
      fs.mkdirSync(to, { recursive: true });
      fs.mkdirSync(aside, { recursive: true });
      for (const f of fs.readdirSync(to)) if (FILE_DIRS[name].test(f)) move(path.join(to, f), path.join(aside, f));
      if (!fs.existsSync(from)) continue;
      for (const f of fs.readdirSync(from)) {
        move(path.join(from, f), path.join(to, f));
        count += 1;
      }
    }
  } catch (err) {
    undo();
    throw err;
  }
  return { count, undo };
}

/**
 * Remplace les données par celles de l'archive et les fichiers par ceux de
 * `stagingDir`, ensemble : si l'un échoue, rien ne change. Sans comptes dans
 * l'archive, les comptes actuels restent ; sans clés, les clés actuelles restent.
 */
export function applyImport(db, manifest, stagingDir, dirs) {
  const tables = manifest.tables;
  const withAccounts = Array.isArray(tables.admin_users);
  const order = [...CONTENT_TABLES, ...(withAccounts ? ACCOUNT_TABLES : [])];
  const imported = {};
  let swap = null;

  const replace = db.transaction(() => {
    for (const t of order) {
      if (!tableExists(db, t) || !Array.isArray(tables[t])) continue;
      const cols = new Set(columnsOf(db, t));
      const rows = t === 'settings' ? settingsToImport(db, tables[t]) : tables[t];
      if (t === 'settings') {
        // Clés absentes de l'archive (secrets non exportés…) : gardées.
        const del = db.prepare('DELETE FROM settings WHERE key = ?');
        for (const r of rows) del.run(r.key);
        db.prepare("DELETE FROM settings WHERE key = 'VIDEO_PENDING'").run();
      } else {
        db.prepare(`DELETE FROM ${t}`).run();
      }
      let n = 0;
      for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = cleanRow(t, raw);
        if (!row) continue;
        const keys = Object.keys(row).filter((k) => cols.has(k));
        if (!keys.length) continue;
        db.prepare(`INSERT OR REPLACE INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
          .run(...keys.map((k) => {
            const v = row[k];
            return v === null || ['string', 'number', 'bigint'].includes(typeof v) ? v : JSON.stringify(v);
          }));
        n += 1;
      }
      imported[t] = n;
    }
    if (withAccounts) {
      // Sessions de l'instance : les comptes ont changé, tout le monde se reconnecte.
      if (tableExists(db, 'admin_sessions')) db.prepare('DELETE FROM admin_sessions').run();
    } else if (tableExists(db, 'admin_structures')) {
      // Comptes gardés : on retire leurs liens vers des structures qui n'existent plus.
      db.prepare('DELETE FROM admin_structures WHERE company_id NOT IN (SELECT id FROM companies)').run();
    }
    swap = swapFiles(stagingDir, dirs);
  });

  try {
    replace();
  } catch (err) {
    swap?.undo();
    throw err;
  }
  return { imported, files: swap.count, accountsReplaced: withAccounts };
}

/** Identifiant d'import (nom de dossier sûr). */
export const newImportId = () => crypto.randomBytes(12).toString('hex');
export const isImportId = (id) => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id);
