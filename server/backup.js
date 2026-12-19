/**
 * Export et import de toutes les données de ClearDoc, pour les remettre sur un
 * autre ClearDoc (ou garder une sauvegarde).
 *
 * Archive .zip :
 *   cleardoc-export.json   format, version, date, options, et les lignes de chaque table
 *   files/uploads/…        images et PDF envoyés
 *   files/videos/…         vidéos publiées
 *   files/branding/…       filigrane des vidéos
 *
 * Les fichiers sont copiés sans compression et en flux (jamais une vidéo entière
 * en mémoire). Par défaut, ni les comptes ni les clés d'API ne sont exportés.
 *
 * L'archive importée est traitée comme une donnée extérieure : chemins vérifiés
 * (pas de « ../ »), extensions et tailles limitées, tables et colonnes connues
 * seulement, HTML et blocs nettoyés à nouveau. Avant de remplacer quoi que ce
 * soit, une sauvegarde complète de l'instance est écrite dans data/backups/.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { once } from 'events';
import { Zip, ZipPassThrough, ZipDeflate, Unzip, UnzipInflate, strToU8 } from 'fflate';
import { sanitizeRichHtml } from './security.js';
import { cleanContent, cleanStyle, BLOCK_TYPES } from './infoBlocks.js';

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

/**
 * Écrit l'archive dans `out` (réponse HTTP ou fichier), en respectant la vitesse
 * de l'écriture. Renvoie le résumé.
 */
export async function writeExport(db, dirs, out, options = {}) {
  const tables = collectTables(db, options);
  const files = listFiles(dirs);
  const manifest = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    options: { accounts: Boolean(options.accounts), secrets: Boolean(options.secrets) },
    counts: Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.length])),
    files: files.length,
    tables,
  };

  let failed = null;
  const zip = new Zip((err, chunk, final) => {
    if (err) { failed = err; return; }
    out.write(Buffer.from(chunk));
    if (final) out.end();
  });
  const drain = async () => { if (out.writableNeedDrain) await once(out, 'drain'); };

  const m = new ZipDeflate(MANIFEST, { level: 6 });
  zip.add(m);
  m.push(strToU8(JSON.stringify(manifest)), true);
  await drain();

  for (const f of files) {
    const entry = new ZipPassThrough(f.entry);
    zip.add(entry);
    for await (const chunk of fs.createReadStream(f.full, { highWaterMark: 256 * 1024 })) {
      entry.push(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
      await drain();
    }
    entry.push(new Uint8Array(0), true);
    await drain();
  }
  zip.end();
  if (failed) throw failed;
  return { counts: manifest.counts, files: files.length };
}

/** Sauvegarde complète (comptes et clés compris) dans data/backups/. */
export async function writeBackupFile(db, dirs, backupsDir, label = 'sauvegarde') {
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(backupsDir, `${label}-${stamp}.zip`);
  const out = fs.createWriteStream(file);
  const done = once(out, 'finish');
  await writeExport(db, dirs, out, { accounts: true, secrets: true });
  await done;
  return file;
}

/* ============================================================
 * Import
 * ============================================================ */

const MAX_MANIFEST_BYTES = 256 * 1024 * 1024;

/** Nom de fichier sûr d'une entrée « files/<dossier>/<nom> », ou null. */
export function safeEntry(name) {
  const m = /^files\/(uploads|videos|branding)\/([^/\\]+)$/.exec(name);
  if (!m) return null;
  const [, dir, file] = m;
  if (file === '.' || file === '..' || file.includes('\0') || !FILE_DIRS[dir].test(file)) return null;
  return { dir, file };
}

/**
 * Lit une archive (flux) : écrit ses fichiers dans `stagingDir/<dossier>/` et
 * renvoie le manifeste. Limites : `maxBytes` décompressés au total.
 */
export async function readArchive(zipPath, stagingDir, { maxBytes = 8 * 1024 ** 3 } = {}) {
  fs.mkdirSync(stagingDir, { recursive: true });
  let manifestChunks = [];
  let manifestSize = 0;
  let manifestSeen = false;
  let total = 0;
  let fileCount = 0;
  let error = null;
  const unzip = new Unzip();
  unzip.register(UnzipInflate);

  unzip.onfile = (file) => {
    if (error) return;
    if (file.name === MANIFEST) {
      manifestSeen = true;
      file.ondata = (err, data) => {
        if (err) { error = err; return; }
        manifestSize += data.length;
        if (manifestSize > MAX_MANIFEST_BYTES) { error = new BackupError('Archive trop grande'); file.terminate(); return; }
        manifestChunks.push(data);
      };
      file.start();
      return;
    }
    const target = safeEntry(file.name);
    if (!target) return; // entrée inconnue : ignorée (jamais écrite)
    const dir = path.join(stagingDir, target.dir);
    fs.mkdirSync(dir, { recursive: true });
    const fd = fs.openSync(path.join(dir, target.file), 'w');
    fileCount += 1;
    file.ondata = (err, data, final) => {
      if (error) return;
      if (err) { error = err; fs.closeSync(fd); return; }
      total += data.length;
      if (total > maxBytes) { error = new BackupError('Archive trop grande une fois décompressée'); fs.closeSync(fd); file.terminate(); return; }
      if (data.length) fs.writeSync(fd, data);
      if (final) fs.closeSync(fd);
    };
    file.start();
  };

  for await (const chunk of fs.createReadStream(zipPath, { highWaterMark: 256 * 1024 })) {
    unzip.push(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    if (error) break;
  }
  if (!error) unzip.push(new Uint8Array(0), true);
  if (error) throw error instanceof BackupError ? error : new BackupError('Archive illisible');
  if (!manifestSeen) throw new BackupError('Ce n’est pas une archive ClearDoc (cleardoc-export.json manquant)');

  let manifest;
  try {
    manifest = JSON.parse(Buffer.concat(manifestChunks.map((c) => Buffer.from(c))).toString('utf-8'));
  } catch {
    throw new BackupError('cleardoc-export.json illisible');
  }
  manifestChunks = null;
  if (manifest?.format !== EXPORT_FORMAT) throw new BackupError('Ce n’est pas une archive ClearDoc');
  if (manifest.version > EXPORT_VERSION) throw new BackupError('Archive faite par une version plus récente de ClearDoc');
  if (!manifest.tables || typeof manifest.tables !== 'object') throw new BackupError('Archive sans données');
  return { manifest, files: fileCount };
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

/**
 * Remplace les données par celles de l'archive (une transaction) et les fichiers
 * par ceux de `stagingDir`. Sans comptes dans l'archive, les comptes actuels
 * restent ; sans clés, les clés actuelles restent.
 */
export function applyImport(db, manifest, stagingDir, dirs) {
  const tables = manifest.tables;
  const withAccounts = Array.isArray(tables.admin_users);
  const order = [...CONTENT_TABLES, ...(withAccounts ? ACCOUNT_TABLES : [])];
  const imported = {};

  db.transaction(() => {
    for (const t of order) {
      if (!tableExists(db, t) || !Array.isArray(tables[t])) continue;
      const cols = new Set(columnsOf(db, t));
      if (t === 'settings') {
        // Clés absentes de l'archive (secrets non exportés…) : gardées.
        const keys = tables[t].map((r) => r?.key).filter((k) => typeof k === 'string');
        const del = db.prepare('DELETE FROM settings WHERE key = ?');
        for (const k of keys) del.run(k);
        db.prepare("DELETE FROM settings WHERE key = 'VIDEO_PENDING'").run();
      } else {
        db.prepare(`DELETE FROM ${t}`).run();
      }
      let n = 0;
      for (const raw of tables[t]) {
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
  })();

  // Fichiers : chaque dossier présent dans l'archive remplace le dossier actuel.
  let files = 0;
  for (const name of Object.keys(FILE_DIRS)) {
    const from = path.join(stagingDir, name);
    const to = dirs[name];
    if (!to) continue;
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(to)) {
      if (FILE_DIRS[name].test(f)) fs.rmSync(path.join(to, f), { force: true });
    }
    if (!fs.existsSync(from)) continue;
    for (const f of fs.readdirSync(from)) {
      fs.renameSync(path.join(from, f), path.join(to, f));
      files += 1;
    }
  }
  return { imported, files, accountsReplaced: withAccounts };
}

/** Identifiant d'import (nom de dossier sûr). */
export const newImportId = () => crypto.randomBytes(12).toString('hex');
export const isImportId = (id) => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id);
