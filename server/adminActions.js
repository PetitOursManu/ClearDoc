/**
 * Fonctions de l'administration de ClearDoc.
 *
 * Les routes de l'admin (server.js) et l'admin dans Kosmy Board
 * (server/kosmyBoardAdmin.js) passent toutes les deux par ces fonctions :
 * mêmes règles, mêmes effets, mêmes messages d'erreur.
 *
 * Une erreur prévue (introuvable, saisie refusée, conflit) est une
 * AdminActionError : `status` HTTP, `code` stable (traduit par l'admin dans le
 * Board) et `message` en français (renvoyé tel quel par les routes de l'admin).
 */
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { sanitizeRichHtml } from './security.js';
import { imageKind, isUploadedImage, uploadName } from './uploads.js';
import { cleanPeriod, isShown, ScheduleError } from './schedule.js';
import { STUDIO_PACKAGES } from '../services/videoStudio.js';

export class AdminActionError extends Error {
  /**
   * @param {number} status statut HTTP
   * @param {string} code code court et stable
   * @param {string} message message en français
   * @param {Record<string, string | number>} [params] valeurs du message
   */
  constructor(status, code, message, params = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.params = params;
  }
}

/** Réglages lisibles et modifiables depuis Admin > Génération vidéo. */
export const SETTINGS_KEYS = [
  'AI_API_KEY', 'AI_API_BASE_URL', 'AI_MODEL', 'ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID',
  'VIDEO_THEME', 'VIDEO_ACCENT_COLOR', 'VIDEO_WATERMARK_POSITION', 'VIDEO_WATERMARK_SIZE',
  'VIDEO_QUALITY', 'VIDEO_BG_MODE', 'VIDEO_BG_COLOR1', 'VIDEO_BG_COLOR2', 'VIDEO_BG_ANGLE',
  'VIDEO_ENGINE', 'VIDEO_FORMAT', 'VIDEO_CAPTIONS', 'VIDEO_MASCOT', 'VIDEO_TRANSITIONS',
];

/** Un réglage secret (clé d'API) : jamais renvoyé en clair. */
export const isSecretSetting = (key) => key.includes('KEY');

const ZONE_SELECT = `
  SELECT pz.id, pz.model_id, pz.document_id, pz.x, pz.y, pz.width, pz.height, pz.created_at,
         d.title as document_title, m.name as model_name,
         (d.id IS NULL OR (d.structure_id IS NOT NULL AND d.structure_id IS NOT m.structure_id)) as blocked
  FROM payslip_zones pz
  LEFT JOIN documents d ON pz.document_id = d.id
  LEFT JOIN payslip_models m ON pz.model_id = m.id
`;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
/** Adresse d'un fichier envoyé sur ce serveur (/uploads/…), ou null. */
const uploadPath = (v) => (typeof v === 'string' && /^\/uploads\/[A-Za-z0-9._-]+$/.test(v) ? v : null);
const ACCESS_CODE = /^[\p{L}\p{N} _-]{4,64}$/u;

/**
 * Structure telle que la voit l'interface. `withCode` (vue admin) : avec le code d'accès
 * et les dates de l'image ; sinon l'image n'apparaît que pendant sa période.
 */
export function parseCompany(row, { withCode = false } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    color: row.color || null,
    logoUrl: row.logo_path || null,
    imageUrl: isUploadedImage(row.image_path) && (withCode || isShown(row.image_from, row.image_until)) ? row.image_path : null,
    visibility: row.visibility === 'code' && row.access_code ? 'code' : 'public',
    sortOrder: row.sort_order || 0,
    created_at: row.created_at,
    ...(withCode ? { accessCode: row.access_code || '', imageFrom: row.image_from || null, imageUntil: row.image_until || null } : {}),
  };
}

export function parseModel(row) {
  if (!row) return null;
  return {
    id: row.id,
    structureId: row.structure_id || null,
    name: row.name,
    imageUrl: row.image_path || null,
    sortOrder: row.sort_order || 0,
    created_at: row.created_at,
  };
}

export function parseDocument(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    imageUrl: row.image_path || '',
    videoUrl: row.video_url || '',
    structureId: row.structure_id || null,
    category: row.category,
    keywords: JSON.parse(row.keywords || '[]'),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {(key: string) => string | null} o.getSetting  priorité env > base
 * @param {(key: string, value: string) => void} o.setSetting
 * @param {(key: string) => void} o.delSetting
 * @param {string} o.uploadsDir
 * @param {string} o.videosDir
 * @param {string} o.watermarkPath
 * @param {string} o.remotionDir  node_modules/remotion
 */
export function createAdminActions(o) {
  const { db, getSetting, setSetting, delSetting, uploadsDir, videosDir, watermarkPath, remotionDir } = o;
  const fail = (status, code, message, params) => { throw new AdminActionError(status, code, message, params); };
  const getDoc = (id) => db.prepare('SELECT * FROM documents WHERE id = ?').get(id);

  /* ---------- Lignes de paie (documents) ---------- */

  /**
   * Explications. Sans filtre : toutes. Avec `{ structureIds, common }` : les communes
   * (si `common`) et celles de ces structures.
   */
  function listDocuments(filter = null) {
    if (!filter) return db.prepare('SELECT * FROM documents ORDER BY created_at DESC').all().map(parseDocument);
    const ids = [...new Set(filter.structureIds || [])];
    const parts = [];
    if (filter.common) parts.push('structure_id IS NULL');
    if (ids.length) parts.push(`structure_id IN (${ids.map(() => '?').join(', ')})`);
    if (!parts.length) return [];
    return db.prepare(`SELECT * FROM documents WHERE ${parts.join(' OR ')} ORDER BY created_at DESC`)
      .all(...ids).map(parseDocument);
  }

  const companyRow = (id) => db.prepare('SELECT * FROM companies WHERE id = ?').get(id);

  /** structure_id d'un corps de requête : undefined (absent), null (commun) ou un id existant. */
  function structureIdFrom(body) {
    const raw = body.structureId !== undefined ? body.structureId : body.structure_id;
    if (raw === undefined) return undefined;
    if (raw === null || raw === '') return null;
    if (typeof raw !== 'string' || !companyRow(raw)) fail(400, 'structure_not_found', 'Structure introuvable');
    return raw;
  }

  function getDocument(id) {
    const row = getDoc(id);
    if (!row) fail(404, 'document_not_found', 'Document non trouvé');
    return parseDocument(row);
  }

  /**
   * Image d'une explication : envoyée sur ce serveur, ou adresse http(s). Jamais un
   * PDF ni un autre fichier (il serait effacé avec l'explication).
   */
  function imageFrom(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'string' && (isUploadedImage(value) || /^https?:\/\/\S+$/i.test(value))) return value;
    return fail(400, 'document_image_invalid', 'Image invalide : envoyez une image ou donnez une adresse https');
  }

  /** Un fichier envoyé sert-il encore quelque part ? */
  function uploadInUse(url) {
    const exists = (table) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    return [
      ['documents', 'image_path = @url OR instr(description, @url) > 0'],
      ['descriptions', 'instr(description, @url) > 0'],
      ['payslip_models', 'image_path = @url'],
      ['payslip_settings', 'value = @url'],
      ['companies', 'logo_path = @url OR image_path = @url'],
      ['pdf_files', 'filename = @url'],
      ['info_blocks', 'instr(content, @url) > 0'],
      ['settings', 'instr(value, @url) > 0'],
    ].some(([table, where]) => exists(table) && db.prepare(`SELECT 1 FROM ${table} WHERE ${where} LIMIT 1`).get({ url }));
  }

  function createDocument(body = {}) {
    const { id, title, description, image_path, imageUrl, category, keywords } = body;
    const docId = id || uuidv4();
    const imagePath = imageFrom(image_path || imageUrl);
    const keywordsStr = JSON.stringify(Array.isArray(keywords) ? keywords : []);
    const structureId = structureIdFrom(body) ?? null;

    db.prepare(`
      INSERT INTO documents (id, title, description, image_path, category, keywords, structure_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(docId, title || '', sanitizeRichHtml(description || ''), imagePath, category || 'autres', keywordsStr, structureId);

    return parseDocument(getDoc(docId));
  }

  /** Mise à jour partielle : un champ absent garde sa valeur. */
  function updateDocument(id, body = {}) {
    const existing = getDoc(id);
    if (!existing) fail(404, 'document_not_found', 'Document non trouvé');

    const { title, description, image_path, imageUrl, category, keywords } = body;
    const imageIn = image_path !== undefined ? image_path : imageUrl;
    // Une valeur inchangée est gardée telle quelle (anciennes explications).
    const imagePath = imageIn === undefined || (imageIn || null) === (existing.image_path || null)
      ? existing.image_path : imageFrom(imageIn);
    const keywordsStr = keywords !== undefined
      ? JSON.stringify(Array.isArray(keywords) ? keywords : [])
      : existing.keywords;
    const structureIn = structureIdFrom(body);
    const structureId = structureIn === undefined ? existing.structure_id : structureIn;

    db.prepare(`
      UPDATE documents SET
        title = ?,
        description = ?,
        image_path = ?,
        category = ?,
        keywords = ?,
        structure_id = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      title !== undefined ? title : existing.title,
      description !== undefined ? sanitizeRichHtml(description) : existing.description,
      imagePath,
      category !== undefined ? category : existing.category,
      keywordsStr,
      structureId,
      id
    );

    return parseDocument(getDoc(id));
  }

  /** Supprime la ligne, ses zones, et son image envoyée si rien d'autre ne l'utilise. */
  function deleteDocument(id) {
    const existing = getDoc(id);
    if (!existing) fail(404, 'document_not_found', 'Document non trouvé');

    db.transaction(() => {
      db.prepare('DELETE FROM payslip_zones WHERE document_id = ?').run(id);
      db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    })();
    if (isUploadedImage(existing.image_path) && !uploadInUse(existing.image_path)) {
      fs.rmSync(path.join(uploadsDir, uploadName(existing.image_path)), { force: true });
    }
    return { ok: true, id };
  }

  /* ---------- Catégories ---------- */

  function listCategories() {
    return db.prepare('SELECT * FROM categories ORDER BY id').all();
  }

  /** Nombre de lignes de paie rangées dans chaque catégorie. */
  function categoryUsage() {
    const out = new Map();
    for (const r of db.prepare('SELECT category, COUNT(*) as count FROM documents GROUP BY category').all()) {
      out.set(r.category, r.count);
    }
    return out;
  }

  function createCategory(title) {
    if (!title || typeof title !== 'string' || !title.trim()) {
      fail(400, 'category_title_required', 'Le titre de la catégorie est requis');
    }
    const catId = uuidv4();
    db.prepare('INSERT INTO categories (id, title) VALUES (?, ?)').run(catId, title.trim());
    return db.prepare('SELECT * FROM categories WHERE id = ?').get(catId);
  }

  function renameCategory(id, title) {
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) fail(404, 'category_not_found', 'Catégorie non trouvée');
    if (!title || typeof title !== 'string' || !title.trim()) {
      fail(400, 'category_title_required', 'Le titre de la catégorie est requis');
    }
    db.prepare('UPDATE categories SET title = ? WHERE id = ?').run(title.trim(), id);
    return db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  }

  /** Refusé tant qu'une ligne de paie utilise la catégorie. */
  function deleteCategory(id) {
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) fail(404, 'category_not_found', 'Catégorie non trouvée');

    const usageCount = db.prepare('SELECT COUNT(*) as count FROM documents WHERE category = ?').get(id);
    if (usageCount.count > 0) {
      fail(409, 'category_in_use',
        `Impossible de supprimer cette catégorie, elle est utilisée par ${usageCount.count} description(s)`,
        { count: usageCount.count });
    }

    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    return { ok: true, id };
  }

  /* ---------- Structures (companies) ---------- */

  function listCompanies() {
    return db.prepare('SELECT * FROM companies ORDER BY sort_order, name').all();
  }

  function getCompany(id) {
    const row = companyRow(id);
    if (!row) fail(404, 'company_not_found', 'Structure introuvable');
    return row;
  }

  function createCompany(name, fields = {}) {
    if (typeof name !== 'string' || !name.trim()) fail(400, 'company_name_required', 'Le nom est requis');
    const id = uuidv4();
    db.prepare('INSERT INTO companies (id, name) VALUES (?, ?)').run(id, name.trim().slice(0, 120));
    if (Object.keys(fields).length) updateCompany(id, fields);
    return companyRow(id);
  }

  /**
   * Présentation et accès d'une structure. Champs : name, description, color (#rrggbb),
   * logoUrl et imageUrl (/uploads/…), imageFrom et imageUntil (période d'affichage), visibility ('public' | 'code'), accessCode, sortOrder.
   * Un nouveau code d'accès referme l'accès des visiteurs qui avaient l'ancien.
   */
  function updateCompany(id, fields = {}) {
    const existing = getCompany(id);
    const next = { ...existing };
    if (fields.name !== undefined) {
      if (typeof fields.name !== 'string' || !fields.name.trim()) fail(400, 'company_name_required', 'Le nom est requis');
      next.name = fields.name.trim().slice(0, 120);
    }
    if (fields.description !== undefined) next.description = String(fields.description || '').slice(0, 500);
    if (fields.color !== undefined) {
      if (fields.color && !HEX_COLOR.test(fields.color)) fail(400, 'company_color_invalid', 'Couleur invalide (#rrggbb)');
      next.color = fields.color || null;
    }
    if (fields.logoUrl !== undefined) {
      if (fields.logoUrl && !uploadPath(fields.logoUrl)) fail(400, 'company_logo_invalid', 'Logo invalide');
      next.logo_path = fields.logoUrl || null;
    }
    if (fields.imageUrl !== undefined) {
      if (fields.imageUrl && !isUploadedImage(fields.imageUrl)) fail(400, 'company_image_invalid', 'Image invalide : envoyez une image JPG, PNG, GIF ou WebP');
      next.image_path = fields.imageUrl || null;
    }
    if (fields.imageFrom !== undefined || fields.imageUntil !== undefined) {
      try {
        const period = cleanPeriod(fields.imageFrom !== undefined ? fields.imageFrom : existing.image_from,
          fields.imageUntil !== undefined ? fields.imageUntil : existing.image_until);
        next.image_from = period.from;
        next.image_until = period.until;
      } catch (err) {
        if (err instanceof ScheduleError) fail(400, 'company_image_period_invalid', err.message);
        throw err;
      }
    }
    if (fields.sortOrder !== undefined) next.sort_order = Number.isFinite(+fields.sortOrder) ? Math.trunc(+fields.sortOrder) : 0;
    if (fields.accessCode !== undefined) {
      const code = String(fields.accessCode || '').trim();
      if (code && !ACCESS_CODE.test(code)) {
        fail(400, 'company_code_invalid', 'Le code d\'accès doit faire 4 à 64 lettres, chiffres, espaces ou tirets');
      }
      if ((code || null) !== (existing.access_code || null)) {
        next.access_code = code || null;
        next.access_version = (existing.access_version || 0) + 1;
      }
    }
    if (fields.visibility !== undefined) {
      if (!['public', 'code'].includes(fields.visibility)) fail(400, 'company_visibility_invalid', 'Visibilité invalide');
      next.visibility = fields.visibility;
    }
    if (next.visibility === 'code' && !next.access_code) {
      fail(400, 'company_code_required', 'Choisissez un code d\'accès pour protéger cette structure');
    }
    db.prepare(`UPDATE companies SET name = ?, description = ?, color = ?, logo_path = ?, image_path = ?, image_from = ?, image_until = ?, visibility = ?,
                access_code = ?, access_version = ?, sort_order = ? WHERE id = ?`)
      .run(next.name, next.description || '', next.color, next.logo_path, next.image_path, next.image_from, next.image_until, next.visibility,
        next.access_code, next.access_version || 0, next.sort_order || 0, id);
    return companyRow(id);
  }

  function renameCompany(id, name) {
    const existing = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
    if (!existing) fail(404, 'company_not_found', 'Entreprise non trouvée');
    if (typeof name !== 'string' || !name.trim()) fail(400, 'company_name_required', 'Le nom est requis');
    db.prepare('UPDATE companies SET name = ? WHERE id = ?').run(name.trim(), id);
    return db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
  }

  /** Ce qui appartient encore à la structure (explications, fiches de paie, documents). */
  function companyContent(id) {
    const n = (sql) => db.prepare(sql).get(id).n;
    const hasBlocks = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'info_blocks'").get();
    return {
      documents: n('SELECT COUNT(*) AS n FROM documents WHERE structure_id = ?'),
      models: n('SELECT COUNT(*) AS n FROM payslip_models WHERE structure_id = ?'),
      pdfs: n('SELECT COUNT(*) AS n FROM pdf_files WHERE structure_id = ?'),
      blocks: hasBlocks ? n('SELECT COUNT(*) AS n FROM info_blocks WHERE structure_id = ?') : 0,
    };
  }

  /**
   * Supprime la structure, ses assignations de PDF et les liens de ses admins.
   * Refusé tant qu'elle a son propre contenu (rien n'est effacé par surprise).
   */
  function deleteCompany(id) {
    const existing = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
    if (!existing) fail(404, 'company_not_found', 'Entreprise non trouvée');
    const c = companyContent(id);
    if (c.documents + c.models + c.pdfs + c.blocks > 0) {
      fail(409, 'company_not_empty',
        `Cette structure a encore ${c.documents} explication(s), ${c.models} fiche(s) de paie, ${c.pdfs} document(s) et ${c.blocks} bloc(s) d'informations : supprimez-les d'abord`,
        c);
    }
    db.transaction(() => {
      db.prepare('DELETE FROM company_pdfs WHERE company_id = ?').run(id);
      db.prepare('DELETE FROM admin_structures WHERE company_id = ?').run(id);
      db.prepare('DELETE FROM companies WHERE id = ?').run(id);
    })();
    return { ok: true, id };
  }

  /* ---------- Fichiers PDF et assignations ---------- */

  /** Les PDF que voit un admin de ces structures : bibliothèque commune + les leurs. */
  function listPdfFilesFor(structureIds) {
    const ids = [...new Set(structureIds || [])];
    const own = ids.length ? ` OR structure_id IN (${ids.map(() => '?').join(', ')})` : '';
    return db.prepare(`SELECT * FROM pdf_files WHERE structure_id IS NULL${own} ORDER BY name`).all(...ids);
  }

  const getPdf = (id) => db.prepare('SELECT * FROM pdf_files WHERE id = ?').get(id);

  /** Enregistre un PDF envoyé ; propre à une structure (elle lui est alors assignée) ou commun. */
  function createPdfFile({ name, filename, structureId = null }) {
    if (structureId && !companyRow(structureId)) fail(400, 'structure_not_found', 'Structure introuvable');
    const id = uuidv4();
    db.transaction(() => {
      db.prepare('INSERT INTO pdf_files (id, name, filename, structure_id) VALUES (?, ?, ?, ?)')
        .run(id, String(name || 'Document').slice(0, 200), filename, structureId);
      if (structureId) db.prepare('INSERT OR IGNORE INTO company_pdfs (company_id, pdf_id) VALUES (?, ?)').run(structureId, id);
    })();
    return getPdf(id);
  }

  function renamePdfFile(id, name) {
    if (!getPdf(id)) fail(404, 'pdf_not_found', 'Fichier non trouvé');
    if (typeof name !== 'string' || !name.trim()) fail(400, 'pdf_name_required', 'Le nom est requis');
    db.prepare('UPDATE pdf_files SET name = ? WHERE id = ?').run(name.trim().slice(0, 200), id);
    return getPdf(id);
  }

  function listPdfFiles(companyId) {
    if (companyId) {
      return db.prepare(`
        SELECT pf.* FROM pdf_files pf
        INNER JOIN company_pdfs cp ON cp.pdf_id = pf.id
        WHERE cp.company_id = ?
        ORDER BY pf.name
      `).all(companyId);
    }
    return db.prepare('SELECT * FROM pdf_files ORDER BY name').all();
  }

  /** Supprime le fichier sur le disque, ses assignations et sa fiche. */
  function deletePdfFile(id) {
    const existing = db.prepare('SELECT * FROM pdf_files WHERE id = ?').get(id);
    if (!existing) fail(404, 'pdf_not_found', 'Fichier non trouvé');
    const filePath = path.join(uploadsDir, path.basename(existing.filename));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    db.prepare('DELETE FROM company_pdfs WHERE pdf_id = ?').run(id);
    db.prepare('DELETE FROM pdf_files WHERE id = ?').run(id);
    return { ok: true, id };
  }

  /** Assignations ; seulement celles de ces structures si `structureIds` est donné. */
  function listAssignments(structureIds = null) {
    if (!structureIds) return db.prepare('SELECT company_id, pdf_id FROM company_pdfs').all();
    const ids = [...new Set(structureIds)];
    if (!ids.length) return [];
    return db.prepare(`SELECT company_id, pdf_id FROM company_pdfs WHERE company_id IN (${ids.map(() => '?').join(', ')})`)
      .all(...ids);
  }

  function assignPdf(companyId, pdfId) {
    if (!companyId || !pdfId) fail(400, 'assignment_required', 'company_id et pdf_id requis');
    if (!companyRow(companyId)) fail(404, 'company_not_found', 'Structure introuvable');
    const pdf = getPdf(pdfId);
    if (!pdf) fail(404, 'pdf_not_found', 'Fichier non trouvé');
    // Un PDF propre à une structure ne s'assigne qu'à elle.
    if (pdf.structure_id && pdf.structure_id !== companyId) {
      fail(409, 'pdf_owned', 'Ce document appartient à une autre structure');
    }
    db.prepare('INSERT OR IGNORE INTO company_pdfs (company_id, pdf_id) VALUES (?, ?)').run(companyId, pdfId);
    return { ok: true };
  }

  function unassignPdf(companyId, pdfId) {
    db.prepare('DELETE FROM company_pdfs WHERE company_id = ? AND pdf_id = ?').run(companyId, pdfId);
    return { ok: true };
  }

  /* ---------- Fiches de paie interactives (modèles et zones) ---------- */

  const getModelRow = (id) => db.prepare('SELECT * FROM payslip_models WHERE id = ?').get(id);

  function getModel(id) {
    const row = getModelRow(id);
    if (!row) fail(404, 'model_not_found', 'Fiche de paie introuvable');
    return row;
  }

  /**
   * Fiches de paie. Sans filtre : toutes. Avec `{ structureIds, defaults }` : les fiches
   * par défaut (si `defaults`) et celles de ces structures.
   */
  function listModels(filter = null) {
    const order = 'ORDER BY (structure_id IS NOT NULL), structure_id, sort_order, created_at';
    if (!filter) return db.prepare(`SELECT * FROM payslip_models ${order}`).all().map(parseModel);
    const ids = [...new Set(filter.structureIds || [])];
    const parts = [];
    if (filter.defaults) parts.push('structure_id IS NULL');
    if (ids.length) parts.push(`structure_id IN (${ids.map(() => '?').join(', ')})`);
    if (!parts.length) return [];
    return db.prepare(`SELECT * FROM payslip_models WHERE ${parts.join(' OR ')} ${order}`).all(...ids).map(parseModel);
  }

  /**
   * Les fiches qu'un visiteur de cette structure voit, avec leurs zones : celles de la
   * structure si elle en a, sinon les fiches par défaut.
   */
  function modelsForStructure(structureId) {
    let rows = structureId
      ? db.prepare('SELECT * FROM payslip_models WHERE structure_id = ? ORDER BY sort_order, created_at').all(structureId)
      : [];
    const own = rows.length > 0;
    if (!own) rows = db.prepare('SELECT * FROM payslip_models WHERE structure_id IS NULL ORDER BY sort_order, created_at').all();
    return {
      own,
      models: rows.map((r) => ({ ...parseModel(r), zones: listZones(r.id, { openOnly: true }) })),
    };
  }

  function createModel({ name, structureId = null } = {}) {
    if (typeof name !== 'string' || !name.trim()) fail(400, 'model_name_required', 'Le nom de la fiche est requis');
    if (structureId && !companyRow(structureId)) fail(400, 'structure_not_found', 'Structure introuvable');
    const id = uuidv4();
    const last = db.prepare('SELECT MAX(sort_order) AS m FROM payslip_models WHERE structure_id IS ?').get(structureId ?? null).m;
    db.prepare('INSERT INTO payslip_models (id, structure_id, name, sort_order) VALUES (?, ?, ?, ?)')
      .run(id, structureId ?? null, name.trim().slice(0, 80), (last ?? -1) + 1);
    return parseModel(getModelRow(id));
  }

  /** Nom, ordre ou image (/uploads/…) d'une fiche. */
  function updateModel(id, fields = {}) {
    const existing = getModel(id);
    let name = existing.name;
    if (fields.name !== undefined) {
      if (typeof fields.name !== 'string' || !fields.name.trim()) fail(400, 'model_name_required', 'Le nom de la fiche est requis');
      name = fields.name.trim().slice(0, 80);
    }
    const sortOrder = fields.sortOrder !== undefined && Number.isFinite(+fields.sortOrder)
      ? Math.trunc(+fields.sortOrder) : existing.sort_order;
    let imagePath = existing.image_path;
    if (fields.imageUrl !== undefined) {
      if (fields.imageUrl && !uploadPath(fields.imageUrl)) fail(400, 'model_image_invalid', 'Image invalide');
      imagePath = fields.imageUrl || null;
    }
    db.prepare('UPDATE payslip_models SET name = ?, sort_order = ?, image_path = ? WHERE id = ?').run(name, sortOrder, imagePath, id);
    return parseModel(getModelRow(id));
  }

  /** Supprime la fiche et ses zones. */
  function deleteModel(id) {
    getModel(id);
    db.transaction(() => {
      db.prepare('DELETE FROM payslip_zones WHERE model_id = ?').run(id);
      db.prepare('DELETE FROM payslip_models WHERE id = ?').run(id);
    })();
    return { ok: true, id };
  }

  /** Première fiche par défaut, créée (« Fiche de paie ») s'il n'y en a aucune. */
  function defaultModel(create = false) {
    const row = db.prepare('SELECT * FROM payslip_models WHERE structure_id IS NULL ORDER BY sort_order, created_at LIMIT 1').get();
    if (row || !create) return row || null;
    return getModelRow(createModel({ name: 'Fiche de paie' }).id);
  }

  /** Une zone ne renvoie qu'à une explication commune ou de la structure de sa fiche. */
  function checkZoneDocument(model, documentId) {
    const doc = getDoc(documentId);
    if (!doc) fail(404, 'document_not_found', 'Document non trouvé');
    if (doc.structure_id && doc.structure_id !== model.structure_id) {
      fail(400, 'zone_document_scope', 'Cette explication appartient à une autre structure');
    }
  }

  const parseZone = (z) => z && { ...z, blocked: Boolean(z.blocked) };

  /**
   * Zones d'une fiche, ou toutes. `blocked` : l'explication est devenue propre à une autre
   * structure ; avec `openOnly` (visiteurs), ces zones sont écartées. Elles reviennent
   * d'elles-mêmes si l'explication redevient commune.
   */
  function listZones(modelId, { openOnly = false } = {}) {
    const zones = (modelId
      ? db.prepare(`${ZONE_SELECT} WHERE pz.model_id = ? ORDER BY pz.created_at ASC`).all(modelId)
      : db.prepare(`${ZONE_SELECT} ORDER BY pz.created_at ASC`).all()).map(parseZone);
    return openOnly ? zones.filter((z) => !z.blocked) : zones;
  }

  function getZoneRow(id) {
    return db.prepare('SELECT * FROM payslip_zones WHERE id = ?').get(id);
  }

  function createZone(body = {}) {
    const { document_id, x, y, width, height } = body;
    if (!document_id) fail(400, 'zone_document_required', 'document_id requis');
    const modelId = body.model_id || body.modelId;
    const model = modelId ? getModel(modelId) : defaultModel(true);
    checkZoneDocument(model, document_id);
    const id = uuidv4();
    db.prepare('INSERT INTO payslip_zones (id, model_id, document_id, x, y, width, height) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, model.id, document_id, Number(x), Number(y), Number(width), Number(height));
    return parseZone(db.prepare(`${ZONE_SELECT} WHERE pz.id = ?`).get(id));
  }

  /** Mise à jour partielle : un champ absent garde sa valeur. */
  function updateZone(id, body = {}) {
    const existing = getZoneRow(id);
    if (!existing) fail(404, 'zone_not_found', 'Zone non trouvée');
    const { document_id, x, y, width, height } = body;
    if (document_id && document_id !== existing.document_id) {
      const model = existing.model_id ? getModelRow(existing.model_id) : null;
      checkZoneDocument(model || { structure_id: null }, document_id);
    }
    db.prepare('UPDATE payslip_zones SET document_id = ?, x = ?, y = ?, width = ?, height = ? WHERE id = ?')
      .run(
        document_id ?? existing.document_id,
        x !== undefined ? Number(x) : existing.x,
        y !== undefined ? Number(y) : existing.y,
        width !== undefined ? Number(width) : existing.width,
        height !== undefined ? Number(height) : existing.height,
        id
      );
    return parseZone(db.prepare(`${ZONE_SELECT} WHERE pz.id = ?`).get(id));
  }

  function deleteZone(id) {
    const existing = getZoneRow(id);
    if (!existing) fail(404, 'zone_not_found', 'Zone non trouvée');
    db.prepare('DELETE FROM payslip_zones WHERE id = ?').run(id);
    return { ok: true, id };
  }

  /**
   * De quoi télécharger une fiche : son image (lue sur le disque) et ses blocs.
   * Un bloc dont l'explication est supprimée, ou réservée à une autre structure, est
   * gardé sans lien ; le titre d'une explication réservée ne sort que pour un compte admin.
   */
  function payslipExport(id, { full = false } = {}) {
    const row = getModel(id);
    const file = uploadName(row.image_path);
    if (!file) fail(400, 'model_image_missing', 'Cette fiche n’a pas encore d’image');
    let buffer;
    try { buffer = fs.readFileSync(path.join(uploadsDir, file)); } catch { fail(404, 'model_image_missing', 'L’image de cette fiche est introuvable sur le serveur'); }
    const kind = imageKind(buffer);
    if (!kind) fail(400, 'model_image_invalid', 'L’image de cette fiche n’est pas une image lisible (PNG, JPEG, GIF ou WebP)');
    const blocks = listZones(id).map((z) => {
      const where = { x: z.x, y: z.y, width: z.width, height: z.height };
      if (!z.document_title) return { title: 'Explication supprimée', documentId: null, open: false, ...where };
      if (z.blocked && !full) return { title: 'Explication réservée à une autre structure', documentId: null, open: false, ...where };
      return { title: z.document_title, documentId: z.document_id, open: !z.blocked, ...where };
    });
    return { model: parseModel(row), image: { buffer, ...kind }, blocks };
  }

  const plainTitle = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

  /**
   * Retrouve l'explication de chaque bloc d'une fiche importée, parmi celles qu'une fiche
   * de cette structure peut ouvrir (communes, ou de la structure) : même identifiant et
   * même titre, sinon même titre (celle de la structure d'abord), sinon même identifiant.
   * `sure` : à faux, l'admin doit vérifier (titre différent, ou plusieurs au même titre).
   */
  function matchPayslipBlocks(blocks, structureId = null) {
    const docs = db.prepare('SELECT id, title, structure_id FROM documents WHERE structure_id IS NULL OR structure_id = ?').all(structureId ?? '');
    return blocks.map((b) => {
      const byId = b.documentId ? docs.find((d) => d.id === b.documentId) : null;
      const sameTitle = docs.filter((d) => plainTitle(d.title) === plainTitle(b.title))
        .sort((a, c) => Number(Boolean(c.structure_id)) - Number(Boolean(a.structure_id)));
      let doc = null;
      let sure = false;
      if (byId && plainTitle(byId.title) === plainTitle(b.title)) { doc = byId; sure = true; }
      else if (sameTitle.length) { doc = sameTitle[0]; sure = sameTitle.length === 1 || (Boolean(sameTitle[0].structure_id) && !sameTitle[1].structure_id); }
      else if (byId) doc = byId;
      return { ...b, documentId: doc?.id ?? null, documentTitle: doc?.title ?? null, sure };
    });
  }

  /**
   * Crée une fiche depuis un fichier lu par readPayslipFile : l'image est enregistrée,
   * puis la fiche et ses zones en une fois (rien ne reste si une étape échoue).
   * `links[i]` : explication choisie par l'admin pour le bloc i (vide : bloc écarté) ;
   * absent : celle retrouvée automatiquement.
   */
  function importModel({ name, structureId = null, image, blocks = [], links = null }) {
    if (!image || !imageKind(image.buffer)) fail(400, 'model_image_invalid', 'Image illisible (PNG, JPEG, GIF ou WebP)');
    const matched = matchPayslipBlocks(blocks, structureId);
    const filename = `${uuidv4()}.${imageKind(image.buffer).ext}`;
    const stored = path.join(uploadsDir, filename);
    fs.writeFileSync(stored, image.buffer);
    try {
      return db.transaction(() => {
        const model = createModel({ name, structureId });
        updateModel(model.id, { imageUrl: `/uploads/${filename}` });
        let zones = 0;
        matched.forEach((b, i) => {
          const chosen = Array.isArray(links) && links[i] !== undefined ? links[i] : b.documentId;
          if (typeof chosen !== 'string' || !chosen) return;
          createZone({ model_id: model.id, document_id: chosen, x: b.x, y: b.y, width: b.width, height: b.height });
          zones += 1;
        });
        return { model: parseModel(getModelRow(model.id)), zones, skipped: matched.length - zones };
      })();
    } catch (err) {
      fs.rmSync(stored, { force: true });
      throw err;
    }
  }

  /** Image de la première fiche par défaut (ancienne fiche unique). */
  function payslipModelImage() {
    return defaultModel()?.image_path || null;
  }

  /** Change l'image de la première fiche par défaut (créée s'il n'y en a pas). */
  function setDefaultModelImage(imageUrl) {
    return updateModel(defaultModel(true).id, { imageUrl });
  }

  /* ---------- Réglages (IA, voix, apparence des vidéos) ---------- */

  /** Valeurs des réglages, clés d'API masquées (4 derniers caractères seulement). */
  function readMaskedSettings() {
    const result = {};
    for (const key of SETTINGS_KEYS) {
      const val = getSetting(key);
      result[key] = val
        ? (isSecretSetting(key) ? '***' + val.slice(-4) : val)
        : '';
      // La valeur vient-elle des variables d'environnement (non modifiable en base) ?
      result[`${key}__fromEnv`] = Boolean(process.env[key]);
    }
    return result;
  }

  /** Enregistre les réglages connus. Valeur vide ou encore masquée (« *** ») : inchangée. */
  function saveSettings(values = {}) {
    for (const [key, value] of Object.entries(values)) {
      if (SETTINGS_KEYS.includes(key) && value && !String(value).startsWith('***')) {
        setSetting(key, String(value));
      }
    }
    return { success: true };
  }

  /* ---------- Vidéos ---------- */

  function remotionStatus() {
    const installed = fs.existsSync(remotionDir);
    let version = null;
    if (installed) {
      try {
        version = JSON.parse(fs.readFileSync(path.join(remotionDir, 'package.json'), 'utf-8')).version;
      } catch {
        // package.json illisible, on ignore
      }
    }
    // Paquets du moteur Studio 2027 absents (une mise à jour de Remotion les installe).
    const nodeModules = path.dirname(remotionDir);
    const missing = STUDIO_PACKAGES.filter((p) => !fs.existsSync(path.join(nodeModules, ...p.split('/'))));
    return { installed, version, missing };
  }

  function watermarkStatus() {
    const exists = fs.existsSync(watermarkPath);
    return {
      exists,
      url: exists ? `/data/branding/watermark.png?t=${fs.statSync(watermarkPath).mtimeMs}` : null,
      position: getSetting('VIDEO_WATERMARK_POSITION') || 'bottom-right',
      size: getSetting('VIDEO_WATERMARK_SIZE') || 'medium',
    };
  }

  function deleteWatermark() {
    if (fs.existsSync(watermarkPath)) fs.unlinkSync(watermarkPath);
    return { ok: true };
  }

  /** Lignes de paie qui ont une vidéo publiée. */
  function listVideos() {
    const rows = db.prepare(
      "SELECT id, title, video_url FROM documents WHERE video_url IS NOT NULL AND video_url != '' ORDER BY title ASC"
    ).all();
    return rows.map(r => ({ documentId: r.id, title: r.title, videoUrl: r.video_url }));
  }

  /**
   * Dernière vidéo générée mais pas encore validée, ou null.
   * Oublie celle dont le fichier a disparu ou qui a été publiée entre-temps.
   */
  function getPendingVideo() {
    const raw = getSetting('VIDEO_PENDING');
    if (!raw) return null;
    let p;
    try { p = JSON.parse(raw); } catch { delSetting('VIDEO_PENDING'); return null; }
    const base = path.basename(p.videoUrl || '');
    if (!base || !fs.existsSync(path.join(videosDir, base))) {
      delSetting('VIDEO_PENDING');
      return null;
    }
    const published = db.prepare('SELECT id FROM documents WHERE video_url = ?').get(`/data/videos/${base}`);
    if (published) { delSetting('VIDEO_PENDING'); return null; }
    return { documentId: p.documentId, title: p.title, videoUrl: `/data/videos/${base}`, createdAt: p.createdAt || null };
  }

  /** Publie une vidéo de data/videos sur la ligne de paie. */
  function publishVideo(documentId, videoUrl) {
    const doc = getDoc(documentId);
    if (!doc) fail(404, 'document_not_found', 'Document introuvable');
    if (!videoUrl || typeof videoUrl !== 'string') fail(400, 'video_url_required', 'videoUrl requis');

    // Sécurité : n'accepter qu'un fichier réellement présent dans data/videos (anti path-traversal)
    const base = path.basename(videoUrl);
    if (!fs.existsSync(path.join(videosDir, base))) fail(404, 'video_file_not_found', 'Fichier vidéo introuvable');

    const safeUrl = `/data/videos/${base}`;
    db.prepare('UPDATE documents SET video_url = ? WHERE id = ?').run(safeUrl, doc.id);
    // La vidéo en attente vient d'être publiée -> on l'oublie
    const pendingRaw = getSetting('VIDEO_PENDING');
    if (pendingRaw) {
      try { if (JSON.parse(pendingRaw).documentId === doc.id) delSetting('VIDEO_PENDING'); } catch { /* ignore */ }
    }
    return { ok: true, videoUrl: safeUrl };
  }

  /** Rejette (supprime) une vidéo générée mais pas publiée. */
  function discardVideo(videoUrl) {
    if (!videoUrl || typeof videoUrl !== 'string') fail(400, 'video_url_required', 'videoUrl requis');
    const base = path.basename(videoUrl);
    // Ne pas supprimer un fichier encore référencé par un document publié
    const used = db.prepare('SELECT id FROM documents WHERE video_url = ?').get(`/data/videos/${base}`);
    if (used) fail(409, 'video_published', 'Vidéo publiée : utilisez la suppression depuis la liste.');
    const filePath = path.join(videosDir, base);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    // Si c'était la vidéo en attente, on l'oublie
    const pendingRaw = getSetting('VIDEO_PENDING');
    if (pendingRaw) {
      try { if (path.basename(JSON.parse(pendingRaw).videoUrl || '') === base) delSetting('VIDEO_PENDING'); } catch { /* ignore */ }
    }
    return { ok: true };
  }

  /** Supprime la vidéo publiée d'une ligne de paie (fichier compris). */
  function deleteVideo(documentId) {
    const doc = getDoc(documentId);
    if (!doc) fail(404, 'document_not_found', 'Document introuvable');
    if (doc.video_url) {
      const filePath = path.join(videosDir, path.basename(doc.video_url));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    db.prepare('UPDATE documents SET video_url = NULL WHERE id = ?').run(doc.id);
    return { ok: true, id: doc.id };
  }

  return {
    listDocuments, getDocument, createDocument, updateDocument, deleteDocument,
    listCategories, categoryUsage, createCategory, renameCategory, deleteCategory,
    listCompanies, getCompany, createCompany, renameCompany, updateCompany, deleteCompany, companyContent,
    listPdfFiles, listPdfFilesFor, createPdfFile, renamePdfFile, deletePdfFile, listAssignments, assignPdf, unassignPdf,
    listModels, getModel, modelsForStructure, createModel, updateModel, deleteModel,
    listZones, createZone, updateZone, deleteZone, payslipModelImage, setDefaultModelImage,
    payslipExport, matchPayslipBlocks, importModel,
    readMaskedSettings, saveSettings,
    remotionStatus, watermarkStatus, deleteWatermark,
    listVideos, getPendingVideo, publishVideo, discardVideo, deleteVideo,
  };
}
