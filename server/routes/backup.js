/**
 * Routes d'export / import (comptes `admin` seulement).
 *
 *   GET    /api/admin/export?accounts=1&secrets=1   archive .zip (téléchargement)
 *   POST   /api/admin/import                        envoi d'une archive → résumé (rien n'est encore remplacé)
 *   POST   /api/admin/import/:id/apply              remplacement (après une sauvegarde automatique)
 *   DELETE /api/admin/import/:id                    abandon
 *   GET    /api/admin/backups                       sauvegardes automatiques
 *   GET / DELETE /api/admin/backups/:name           télécharger / supprimer une sauvegarde
 */
import fs from 'fs';
import path from 'path';
import express from 'express';
import multer from 'multer';
import {
  BackupError, PARTIAL, applyImport, isImportId, newImportId, readArchive, summarize, writeBackupFile, writeExport,
} from '../backup.js';

const BACKUP_NAME = /^[a-z-]+-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}(-[0-9a-f]{6})?\.zip$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {string} o.dataDir
 * @param {{ uploads: string, videos: string, branding: string }} o.dirs
 * @param {import('express').RequestHandler} o.requireFullAdmin
 * @param {number} [o.maxUploadMb]
 */
export function createBackupRouter({ db, dataDir, dirs, requireFullAdmin, maxUploadMb = 2048 }) {
  const router = express.Router();
  const tmpDir = path.join(dataDir, 'import-tmp');
  const stagingRoot = path.join(dataDir, 'import-staging');
  const backupsDir = path.join(dataDir, 'backups');
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(stagingRoot, { recursive: true });

  // Imports abandonnés depuis plus d'un jour : nettoyés au démarrage.
  for (const root of [tmpDir, stagingRoot]) {
    for (const f of fs.readdirSync(root)) {
      const full = path.join(root, f);
      try { if (Date.now() - fs.statSync(full).mtimeMs > DAY_MS) fs.rmSync(full, { recursive: true, force: true }); } catch { /* ignoré */ }
    }
  }

  // Sauvegardes interrompues par un arrêt du serveur.
  if (fs.existsSync(backupsDir)) {
    for (const f of fs.readdirSync(backupsDir)) if (f.endsWith(PARTIAL)) fs.rmSync(path.join(backupsDir, f), { force: true });
  }

  /** Import en cours de remplacement : un seul à la fois, jamais le même deux fois. */
  let applying = null;

  const upload = multer({
    dest: tmpDir,
    limits: { fileSize: maxUploadMb * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, /\.zip$/i.test(file.originalname)),
  });

  const fail = (res, err) => {
    if (err instanceof BackupError) return res.status(err.status).json({ error: err.message });
    if (err?.code === 'ENOSPC') return res.status(507).json({ error: 'Plus assez de place sur le disque du serveur : rien n’a été changé' });
    console.error('[backup]', err);
    if (!res.headersSent) res.status(500).json({ error: 'Erreur interne du serveur' });
  };

  router.get('/api/admin/export', requireFullAdmin, async (req, res) => {
    const options = { accounts: req.query.accounts === '1', secrets: req.query.secrets === '1' };
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="cleardoc-export-${day}.zip"`);
    res.setHeader('Cache-Control', 'no-store');
    try {
      await writeExport(db, dirs, res, options);
      console.log(`[backup] export par ${req.admin.username} (comptes : ${options.accounts}, clés : ${options.secrets})`);
    } catch (err) {
      if (err?.code === 'ERR_STREAM_PREMATURE_CLOSE') console.log('[backup] export interrompu par le navigateur');
      else console.error('[backup] export failed:', err);
      res.destroy();
    }
  });

  router.post('/api/admin/import', requireFullAdmin, (req, res) => {
    upload.single('archive')(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg = uploadErr.code === 'LIMIT_FILE_SIZE' ? `Archive trop lourde (${maxUploadMb} Mo au plus)` : 'Envoi refusé';
        return res.status(400).json({ error: msg });
      }
      if (!req.file) return res.status(400).json({ error: 'Envoyez une archive .zip de ClearDoc' });
      const id = newImportId();
      const staging = path.join(stagingRoot, id);
      try {
        const { manifest, files } = await readArchive(req.file.path, path.join(staging, 'files'));
        fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest));
        res.json({ importId: id, ...summarize(manifest, files) });
      } catch (err) {
        fs.rmSync(staging, { recursive: true, force: true });
        fail(res, err);
      } finally {
        fs.rmSync(req.file.path, { force: true });
      }
    });
  });

  router.post('/api/admin/import/:id/apply', requireFullAdmin, async (req, res) => {
    const { id } = req.params;
    if (applying) return res.status(409).json({ error: 'Un import est déjà en cours : attendez qu’il se termine, puis rechargez la page' });
    const staging = path.join(stagingRoot, id);
    if (!isImportId(id) || !fs.existsSync(path.join(staging, 'manifest.json'))) {
      return res.status(404).json({ error: 'Import introuvable ou expiré : renvoyez l’archive' });
    }
    applying = id;
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(staging, 'manifest.json'), 'utf-8'));
      const backup = await writeBackupFile(db, dirs, backupsDir, 'avant-import');
      const result = applyImport(db, manifest, path.join(staging, 'files'), dirs);
      fs.rmSync(staging, { recursive: true, force: true });
      console.log(`[backup] import appliqué par ${req.admin.username} ; sauvegarde : ${path.basename(backup)}`);
      res.json({ ok: true, ...result, backup: path.basename(backup) });
    } catch (err) {
      fail(res, err);
    } finally {
      applying = null;
    }
  });

  router.delete('/api/admin/import/:id', requireFullAdmin, (req, res) => {
    if (applying === req.params.id) return res.status(409).json({ error: 'Cet import est en cours : il ne peut plus être annulé' });
    if (isImportId(req.params.id)) fs.rmSync(path.join(stagingRoot, req.params.id), { recursive: true, force: true });
    res.json({ ok: true });
  });

  router.get('/api/admin/backups', requireFullAdmin, (_req, res) => {
    const list = fs.existsSync(backupsDir)
      ? fs.readdirSync(backupsDir).filter((f) => BACKUP_NAME.test(f)).map((f) => {
        const st = fs.statSync(path.join(backupsDir, f));
        return { name: f, size: st.size, createdAt: st.mtime.toISOString() };
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];
    res.json({ backups: list });
  });

  router.post('/api/admin/backups', requireFullAdmin, async (_req, res) => {
    try {
      const file = await writeBackupFile(db, dirs, backupsDir, 'sauvegarde');
      res.status(201).json({ ok: true, name: path.basename(file) });
    } catch (err) { fail(res, err); }
  });

  router.get('/api/admin/backups/:name', requireFullAdmin, (req, res) => {
    if (!BACKUP_NAME.test(req.params.name)) return res.status(404).json({ error: 'Sauvegarde introuvable' });
    const file = path.join(backupsDir, req.params.name);
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Sauvegarde introuvable' });
    res.download(file, req.params.name);
  });

  router.delete('/api/admin/backups/:name', requireFullAdmin, (req, res) => {
    if (!BACKUP_NAME.test(req.params.name)) return res.status(404).json({ error: 'Sauvegarde introuvable' });
    fs.rmSync(path.join(backupsDir, req.params.name), { force: true });
    res.json({ ok: true });
  });

  return router;
}
