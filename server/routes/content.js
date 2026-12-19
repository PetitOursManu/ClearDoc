/**
 * Routes du contenu de ClearDoc, avec les droits par structure :
 * explications, structures (et leur code d'accès), fiches de paie interactives,
 * documents PDF.
 *
 * - Lecture publique : le contenu commun, et celui d'une structure si elle est
 *   publique ou si le visiteur a donné son code (les admins qui la gèrent la voient).
 * - Écriture : un compte `admin` partout ; un `structure_admin` seulement sur le
 *   contenu de ses structures (jamais sur le contenu commun). Tout est vérifié ici,
 *   côté serveur, quelle que soit l'interface.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import multer from 'multer';
import { AdminActionError, parseCompany } from '../adminActions.js';
import { SESSION_COOKIE } from '../accounts.js';
import { adminScope, isProtected } from '../structures.js';
import { looksLikePdf } from '../uploads.js';
import { nextChange } from '../schedule.js';
import { buildPayslipFile, fileSlug, readPayslipFile } from '../payslipFile.js';
import { appBaseUrl } from '../kosmyBoard.js';

/** Fiche importée : gardée en mémoire le temps de la lire (image de 10 Mo au plus, en base64 dans la page). */
const payslipFileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 16 * 1024 * 1024, files: 1, fields: 8, fieldSize: 256 * 1024 } });

class Forbidden extends AdminActionError {
  constructor(message = 'Vous ne gérez pas ce contenu') {
    super(403, 'forbidden', message);
  }
}

/** Codes d'accès : sans espaces autour, sans distinction de majuscules. */
const normalizeCode = (v) => String(v ?? '').trim().toLocaleLowerCase('fr');

function sameCode(a, b) {
  const x = crypto.createHash('sha256').update(normalizeCode(a)).digest();
  const y = crypto.createHash('sha256').update(normalizeCode(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {ReturnType<import('../adminActions.js').createAdminActions>} o.actions
 * @param {object} o.sessions  createAdminSessions(…)
 * @param {object} o.access  createStructureAccess(…)
 * @param {import('express').RequestHandler} o.requireAuth
 * @param {import('express').RequestHandler} o.requireFullAdmin
 * @param {import('multer').Multer} o.imageUpload
 * @param {import('multer').Multer} o.pdfUpload
 * @param {string} o.uploadsDir
 * @param {(res, err) => void} o.sendActionError
 */
export function createContentRouter(o) {
  const { db, actions, sessions, access, requireAuth, requireFullAdmin, imageUpload, pdfUpload, uploadsDir, sendActionError } = o;
  const router = express.Router();

  /** Ce qu'administre le compte de la requête (après requireAuth). */
  const scopeOf = (req) => (req.scope ||= adminScope(db, req.account));
  /** Admin éventuellement connecté sur une route publique (sans prolonger sa session). */
  const optionalScope = (req) => {
    const s = sessions.read(req.cookies?.[SESSION_COOKIE]);
    return s ? adminScope(db, s.account) : null;
  };
  const companyRow = (id) => (typeof id === 'string' && id ? db.prepare('SELECT * FROM companies WHERE id = ?').get(id) : null);

  /** Exécute une action ; une erreur prévue garde son statut et son message. */
  const run = (fn) => (req, res, next) => {
    try {
      const out = fn(req, res, next);
      if (out && typeof out.then === 'function') out.catch((err) => sendActionError(res, err));
    } catch (err) {
      sendActionError(res, err);
    }
  };

  /** requireAuth puis `fn` (erreurs prévues renvoyées avec leur statut). */
  const authThen = (req, res, fn) => requireAuth(req, res, () => run(fn)(req, res));

  /** Le compte gère-t-il ce contenu (structure_id vide = commun : comptes admin seulement) ? */
  const canManage = (req, structureId) => (structureId ? scopeOf(req).has(structureId) : scopeOf(req).full);
  const mustManage = (req, structureId, message) => {
    if (!canManage(req, structureId)) throw new Forbidden(message);
  };

  /* ============================================================
   * Explications (lignes de paie)
   * ============================================================ */

  router.get('/api/documents', (req, res, next) => {
    // Vue admin : tout ce que le compte gère (communes comprises, en lecture pour un admin de structure).
    if (req.query.scope === 'admin') {
      return authThen(req, res, () => {
        const scope = scopeOf(req);
        const items = scope.full
          ? actions.listDocuments()
          : actions.listDocuments({ common: true, structureIds: scope.structureIds });
        res.json({ _fromServer: true, items: items.map((d) => ({ ...d, editable: canManage(req, d.structureId) })) });
      });
    }
    return run(() => {
      const company = companyRow(req.query.structure);
      const locked = Boolean(company) && !access.canView(req, company, optionalScope(req));
      const items = actions.listDocuments({ common: true, structureIds: company && !locked ? [company.id] : [] });
      res.json({ _fromServer: true, items, ...(locked ? { locked: true } : {}) });
    })(req, res, next);
  });

  router.get('/api/documents/:id', run((req, res) => {
    const doc = actions.getDocument(req.params.id);
    if (doc.structureId && !access.canView(req, companyRow(doc.structureId), optionalScope(req))) {
      return res.status(403).json({ error: 'Contenu réservé à une structure', locked: true, structureId: doc.structureId });
    }
    res.json({ _fromServer: true, ...doc });
  }));

  router.post('/api/documents', requireAuth, run((req, res) => {
    const body = req.body || {};
    const target = body.structureId ?? body.structure_id ?? null;
    mustManage(req, target || null, 'Choisissez une de vos structures pour cette explication');
    res.status(201).json({ _fromServer: true, ...actions.createDocument(body) });
  }));

  router.put('/api/documents/:id', requireAuth, run((req, res) => {
    const existing = actions.getDocument(req.params.id);
    mustManage(req, existing.structureId);
    const body = req.body || {};
    const moving = body.structureId !== undefined || body.structure_id !== undefined;
    if (moving) mustManage(req, (body.structureId ?? body.structure_id) || null, 'Vous ne pouvez pas déplacer cette explication là');
    res.json({ _fromServer: true, ...actions.updateDocument(req.params.id, body) });
  }));

  router.delete('/api/documents/:id', requireAuth, run((req, res) => {
    mustManage(req, actions.getDocument(req.params.id).structureId);
    res.json(actions.deleteDocument(req.params.id));
  }));

  /* ============================================================
   * Structures
   * ============================================================ */

  router.get('/api/companies', run((req, res) => {
    const scope = optionalScope(req);
    const rows = actions.listCompanies();
    const companies = rows.map((row) => ({
      ...parseCompany(row),
      locked: isProtected(row) && !access.canView(req, row, scope),
    }));
    const periods = rows.filter((r) => r.image_path).map((r) => ({ from: r.image_from, until: r.image_until }));
    res.json({ _fromServer: true, companies, nextChange: nextChange(periods) });
  }));

  router.get('/api/admin/companies', requireAuth, run((req, res) => {
    const scope = scopeOf(req);
    const rows = actions.listCompanies().filter((r) => scope.full || scope.has(r.id));
    res.json({
      _fromServer: true,
      companies: rows.map((r) => ({ ...parseCompany(r, { withCode: true }), content: actions.companyContent(r.id) })),
    });
  }));

  router.post('/api/companies', requireFullAdmin, run((req, res) => {
    const { name, ...fields } = req.body || {};
    res.status(201).json({ _fromServer: true, ...parseCompany(actions.createCompany(name, fields), { withCode: true }) });
  }));

  router.patch('/api/companies/:id', requireAuth, run((req, res) => {
    actions.getCompany(req.params.id);
    mustManage(req, req.params.id, 'Vous ne gérez pas cette structure');
    const fields = { ...(req.body || {}) };
    // L'ordre d'affichage de toutes les structures appartient aux comptes admin.
    if (!scopeOf(req).full) delete fields.sortOrder;
    res.json({ _fromServer: true, ...parseCompany(actions.updateCompany(req.params.id, fields), { withCode: true }) });
  }));

  router.delete('/api/companies/:id', requireFullAdmin, run((req, res) => {
    res.json(actions.deleteCompany(req.params.id));
  }));

  /** Code d'accès d'une structure protégée : déverrouille son contenu pour ce navigateur (30 jours). */
  router.post('/api/companies/:id/unlock', run((req, res) => {
    const company = companyRow(req.params.id);
    if (!company) return res.status(404).json({ error: 'Structure introuvable' });
    if (!isProtected(company)) return res.json({ ok: true });
    if (access.codeBlocked(req, res, company.id)) return res.status(429).json({ error: 'Trop d\'essais. Réessayez dans 15 minutes.' });
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    if (!code || code.length > 100 || !sameCode(code, company.access_code)) {
      access.codeFailed(req, res, company.id);
      return res.status(401).json({ error: 'Code incorrect' });
    }
    access.codeAccepted(req, res, company.id);
    access.grant(req, res, company);
    res.json({ ok: true });
  }));

  /* ============================================================
   * Fiches de paie interactives
   * ============================================================ */

  /** Fiches d'une structure (les siennes, sinon celles par défaut), avec leurs zones. */
  router.get('/api/payslip-models', run((req, res) => {
    const company = companyRow(req.query.structure);
    const { own, models } = actions.modelsForStructure(company?.id || null);
    if (own && !access.canView(req, company, optionalScope(req))) {
      // Fiches réservées : on montre les fiches par défaut en attendant le code.
      return res.json({ _fromServer: true, own: false, locked: true, models: actions.modelsForStructure(null).models });
    }
    res.json({ _fromServer: true, own, models });
  }));

  router.get('/api/admin/payslip-models', requireAuth, run((req, res) => {
    const scope = scopeOf(req);
    const models = scope.full ? actions.listModels() : actions.listModels({ defaults: true, structureIds: scope.structureIds });
    res.json({ _fromServer: true, models: models.map((m) => ({ ...m, editable: canManage(req, m.structureId) })) });
  }));

  router.post('/api/payslip-models', requireAuth, run((req, res) => {
    const structureId = req.body?.structureId || null;
    mustManage(req, structureId, 'Choisissez une de vos structures pour cette fiche');
    res.status(201).json({ _fromServer: true, ...actions.createModel({ name: req.body?.name, structureId }) });
  }));

  const loadModel = run((req, _res, next) => {
    const model = actions.getModel(req.params.id);
    mustManage(req, model.structure_id);
    req.model = model;
    next();
  });

  router.patch('/api/payslip-models/:id', requireAuth, loadModel, run((req, res) => {
    const { name, sortOrder } = req.body || {};
    res.json({ _fromServer: true, ...actions.updateModel(req.params.id, { name, sortOrder }) });
  }));

  router.post('/api/payslip-models/:id/image', requireAuth, loadModel, imageUpload.single('image'), run((req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu' });
    res.json({ _fromServer: true, ...actions.updateModel(req.params.id, { imageUrl: `/uploads/${req.file.filename}` }) });
  }));

  router.delete('/api/payslip-models/:id', requireAuth, loadModel, run((req, res) => {
    res.json(actions.deleteModel(req.params.id));
  }));

  /**
   * Télécharger une fiche que le compte voit dans l'admin (par défaut, ou de ses structures) :
   * `?only=image` l'image seule, sinon la page HTML avec ses blocs et leurs liens.
   */
  router.get('/api/payslip-models/:id/export', requireAuth, run((req, res) => {
    const row = actions.getModel(req.params.id);
    if (row.structure_id && !canManage(req, row.structure_id)) throw new Forbidden('Vous ne gérez pas cette fiche');
    const { model, image, blocks } = actions.payslipExport(row.id, { full: scopeOf(req).full });
    res.set('Cache-Control', 'no-store');
    if (req.query.only === 'image') {
      res.attachment(`${fileSlug(model.name)}.${image.ext}`);
      return res.type(image.mime).send(image.buffer);
    }
    res.attachment(`${fileSlug(model.name)}.html`);
    res.type('html').send(buildPayslipFile({ name: model.name, image, blocks, site: appBaseUrl(req) }));
  }));

  /**
   * Importer une fiche (page téléchargée de ClearDoc, ou image seule) dans une nouvelle fiche.
   * `dryRun=1` : rien n'est créé, on renvoie les blocs et l'explication retrouvée pour chacun.
   * `links` (JSON) : pour chaque bloc, l'explication choisie (vide : bloc écarté).
   */
  router.post('/api/payslip-models/import', requireAuth, payslipFileUpload.single('file'), run((req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu' });
    const structureId = req.body?.structureId || null;
    mustManage(req, structureId, 'Choisissez une de vos structures pour cette fiche');
    const file = readPayslipFile(req.file.buffer, req.file.originalname);
    if (req.body?.dryRun === '1') {
      const blocks = actions.matchPayslipBlocks(file.blocks, structureId)
        .map(({ title, documentId, documentTitle, sure }) => ({ title, documentId, documentTitle, sure }));
      return res.json({ _fromServer: true, name: file.name, blocks });
    }
    let links = null;
    if (req.body?.links) {
      try { links = JSON.parse(req.body.links); } catch { links = undefined; }
      if (!Array.isArray(links)) return res.status(400).json({ error: 'Choix des explications illisible' });
    }
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name : file.name;
    res.status(201).json({ _fromServer: true, ...actions.importModel({ name, structureId, image: file.image, blocks: file.blocks, links }) });
  }));

  /**
   * Zones d'une fiche (`?model=`), sinon de la première fiche par défaut. Le compte qui
   * gère la fiche voit aussi celles qui ne marchent plus (`blocked`), pour les corriger.
   */
  router.get('/api/payslip-zones', run((req, res) => {
    let modelId = typeof req.query.model === 'string' ? req.query.model : null;
    const scope = optionalScope(req);
    let manages = Boolean(scope?.full);
    if (modelId) {
      const model = actions.getModel(modelId);
      if (model.structure_id && !access.canView(req, companyRow(model.structure_id), scope)) {
        return res.status(403).json({ error: 'Contenu réservé à une structure', locked: true });
      }
      manages ||= Boolean(scope?.has(model.structure_id));
    } else {
      modelId = actions.modelsForStructure(null).models[0]?.id;
    }
    const zones = modelId ? actions.listZones(modelId, { openOnly: !manages }) : [];
    // Le titre d'une explication réservée à une autre structure ne se montre qu'aux comptes admin.
    res.json({ _fromServer: true, zones: zones.map((z) => (z.blocked && !scope?.full ? { ...z, document_title: 'Explication réservée à une autre structure' } : z)) });
  }));

  const loadZoneModel = run((req, _res, next) => {
    const zone = db.prepare('SELECT * FROM payslip_zones WHERE id = ?').get(req.params.id);
    if (!zone) throw new AdminActionError(404, 'zone_not_found', 'Zone non trouvée');
    const model = zone.model_id ? db.prepare('SELECT * FROM payslip_models WHERE id = ?').get(zone.model_id) : null;
    mustManage(req, model?.structure_id || null);
    next();
  });

  router.post('/api/payslip-zones', requireAuth, run((req, res) => {
    const modelId = req.body?.model_id || req.body?.modelId;
    const model = modelId ? actions.getModel(modelId) : null;
    mustManage(req, model?.structure_id || null);
    res.status(201).json({ _fromServer: true, ...actions.createZone(req.body || {}) });
  }));

  router.put('/api/payslip-zones/:id', requireAuth, loadZoneModel, run((req, res) => {
    res.json({ _fromServer: true, ...actions.updateZone(req.params.id, req.body || {}) });
  }));

  router.delete('/api/payslip-zones/:id', requireAuth, loadZoneModel, run((req, res) => {
    res.json(actions.deleteZone(req.params.id));
  }));

  // Ancienne fiche unique : image de la première fiche par défaut.
  router.get('/api/payslip-settings', run((_req, res) => {
    res.json({ _fromServer: true, model_image_path: actions.payslipModelImage() });
  }));

  router.post('/api/payslip-settings/image', requireFullAdmin, imageUpload.single('image'), run((req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu' });
    const model = actions.setDefaultModelImage(`/uploads/${req.file.filename}`);
    res.json({ _fromServer: true, model_image_path: model.imageUrl });
  }));

  /* ============================================================
   * Documents PDF des structures
   * ============================================================ */

  const getPdf = (id) => db.prepare('SELECT * FROM pdf_files WHERE id = ?').get(id);
  /** Un admin voit les PDF communs et ceux de ses structures. */
  const canSeePdf = (req, pdf) => !pdf.structure_id || canManage(req, pdf.structure_id);

  router.get('/api/pdf-files', (req, res, next) => {
    const companyId = typeof req.query.company_id === 'string' ? req.query.company_id : '';
    if (companyId) {
      return run(() => {
        const company = companyRow(companyId);
        if (!company) return res.status(404).json({ error: 'Structure introuvable' });
        if (!access.canView(req, company, optionalScope(req))) {
          return res.status(403).json({ error: 'Contenu réservé à une structure', locked: true });
        }
        res.json({ _fromServer: true, pdfs: actions.listPdfFiles(companyId) });
      })(req, res, next);
    }
    // La liste complète est réservée aux admins.
    return authThen(req, res, () => {
      const scope = scopeOf(req);
      const pdfs = scope.full ? actions.listPdfFiles() : actions.listPdfFilesFor(scope.structureIds);
      res.json({ _fromServer: true, pdfs: pdfs.map((p) => ({ ...p, editable: canManage(req, p.structure_id) })) });
    });
  });

  router.post('/api/pdf-files/upload', requireAuth, pdfUpload.single('pdf'), run((req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu' });
    const structureId = req.body?.structureId || null;
    const stored = path.join(uploadsDir, req.file.filename);
    if (!canManage(req, structureId)) {
      fs.rmSync(stored, { force: true });
      throw new Forbidden('Choisissez une de vos structures pour ce document');
    }
    if (!looksLikePdf(stored)) {
      fs.rmSync(stored, { force: true });
      return res.status(400).json({ error: 'Ce fichier n\'est pas un PDF' });
    }
    const name = req.body?.name?.trim() || path.basename(req.file.originalname, path.extname(req.file.originalname));
    res.status(201).json({
      _fromServer: true,
      ...actions.createPdfFile({ name, filename: `/uploads/${req.file.filename}`, structureId }),
    });
  }));

  const loadPdf = run((req, _res, next) => {
    const pdf = getPdf(req.params.id);
    if (!pdf) throw new AdminActionError(404, 'pdf_not_found', 'Fichier non trouvé');
    mustManage(req, pdf.structure_id);
    next();
  });

  router.patch('/api/pdf-files/:id', requireAuth, loadPdf, run((req, res) => {
    res.json({ _fromServer: true, ...actions.renamePdfFile(req.params.id, req.body?.name) });
  }));

  router.delete('/api/pdf-files/:id', requireAuth, loadPdf, run((req, res) => {
    res.json(actions.deletePdfFile(req.params.id));
  }));

  router.get('/api/company-pdfs', requireAuth, run((req, res) => {
    const scope = scopeOf(req);
    res.json({ _fromServer: true, assignments: actions.listAssignments(scope.full ? null : scope.structureIds) });
  }));

  router.post('/api/company-pdfs', requireAuth, run((req, res) => {
    const { company_id, pdf_id } = req.body || {};
    mustManage(req, company_id || null, 'Vous ne gérez pas cette structure');
    const pdf = getPdf(pdf_id);
    if (pdf && !canSeePdf(req, pdf)) throw new Forbidden('Ce document appartient à une autre structure');
    res.status(201).json(actions.assignPdf(company_id, pdf_id));
  }));

  router.delete('/api/company-pdfs/:company_id/:pdf_id', requireAuth, run((req, res) => {
    mustManage(req, req.params.company_id, 'Vous ne gérez pas cette structure');
    res.json(actions.unassignPdf(req.params.company_id, req.params.pdf_id));
  }));

  return router;
}

/**
 * Nom du fichier demandé sous /uploads, tel que le serveur de fichiers le lira
 * (adresse décodée, « // », « . » et « .. » résolus) ; null si elle est illisible.
 * Sous Windows, « a.pdf. » ou « a.pdf::$DATA » ouvrent aussi a.pdf : refusés.
 */
function requestedUpload(rawPath) {
  let p;
  try { p = decodeURIComponent(rawPath); } catch { return null; }
  if (/[\0:]/.test(p)) return null;
  p = path.posix.normalize(p.replace(/\\/g, '/'));
  return /[. ]$/.test(p) ? null : p.replace(/^\/+/, '');
}

/**
 * Garde des PDF envoyés (/uploads/…) : un PDF d'une structure protégée ne s'ouvre
 * qu'avec son code, ou pour un admin qui le gère. Les autres fichiers passent.
 */
export function createUploadsGuard({ db, sessions, access }) {
  return (req, res, next) => {
    const name = requestedUpload(req.path);
    if (!name) return res.status(404).type('text').send('Fichier introuvable');
    // NOCASE : certains disques ouvrent le même fichier quelle que soit la casse.
    const pdf = db.prepare('SELECT * FROM pdf_files WHERE filename = ? COLLATE NOCASE').get(`/uploads/${name}`);
    if (!pdf) return next();
    const s = sessions.read(req.cookies?.[SESSION_COOKIE]);
    const scope = s ? adminScope(db, s.account) : null;
    if (scope && (scope.full || !pdf.structure_id || scope.has(pdf.structure_id))) return next();
    const companies = db.prepare(`SELECT c.* FROM companies c JOIN company_pdfs cp ON cp.company_id = c.id
                                  WHERE cp.pdf_id = ?`).all(pdf.id);
    if (companies.some((c) => access.canView(req, c, scope))) return next();
    res.status(403).type('text').send('Document réservé : entrez le code de la structure sur ClearDoc.');
  };
}
