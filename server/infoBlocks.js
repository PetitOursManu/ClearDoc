/**
 * « Informations et documents » : blocs de contenu d'une structure (ou communs à
 * toutes), mis en page librement par ses admins.
 *
 * Chaque bloc a un type, un contenu (JSON) et un style (JSON). Tout est revérifié
 * ici : textes riches nettoyés, adresses http(s) / mailto / tel seulement, couleurs
 * #rrggbb, polices, tailles et animations prises dans des listes fermées.
 */
import { v4 as uuidv4 } from 'uuid';
import { sanitizeRichHtml } from './security.js';
import { cleanPeriod, isShown, nextChange } from './schedule.js';

export const BLOCK_TYPES = ['text', 'links', 'image', 'callout', 'contact', 'button', 'divider'];
export const FONTS = ['nunito', 'fredoka', 'merriweather', 'playfair', 'caveat', 'lexend'];
export const ANIMATIONS = ['none', 'fade-up', 'fade-in', 'zoom-in', 'slide-left', 'slide-right', 'bounce-in', 'float', 'pulse'];
export const BACKGROUNDS = ['none', 'card', 'cream', 'peach', 'sage', 'sky', 'sand', 'ink', 'custom', 'gradient'];
const SIZES = ['sm', 'md', 'lg', 'xl'];
const ALIGNS = ['left', 'center', 'right'];
const WIDTHS = ['full', 'half', 'third', 'two-thirds'];
const RADII = ['none', 'md', 'xl', 'full'];
const SHADOWS = ['none', 'soft', 'strong'];
const TONES = ['info', 'success', 'warning', 'tip'];

const HEX = /^#[0-9a-fA-F]{6}$/;

export class BlockError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const pick = (v, list, fallback) => (list.includes(v) ? v : fallback);
const color = (v) => (typeof v === 'string' && HEX.test(v) ? v : null);

/** Adresse de lien autorisée (http, https, mailto, tel, ou une page du site). */
export function safeUrl(v, { allowEmpty = false } = {}) {
  const s = String(v ?? '').trim();
  if (!s) {
    if (allowEmpty) return '';
    throw new BlockError('Adresse manquante');
  }
  if (/^\/(?!\/)[\w\-./#?=&%]*$/.test(s)) return s.slice(0, 500);
  if (/^(mailto:|tel:)/i.test(s)) return s.slice(0, 300);
  let u;
  try { u = new URL(s); } catch { throw new BlockError(`Adresse invalide : ${s.slice(0, 60)}`); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new BlockError('Adresse http(s), mailto: ou tel: attendue');
  return u.href.slice(0, 500);
}

/** Image : envoyée sur ce serveur (/uploads/…) ou adresse https. */
function safeImage(v) {
  const s = String(v ?? '').trim();
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(s)) return s;
  if (/^https:\/\//i.test(s)) return safeUrl(s);
  throw new BlockError('Image : envoyez un fichier ou donnez une adresse https');
}

/** Contenu d'un bloc selon son type. */
export function cleanContent(type, raw = {}) {
  const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  switch (type) {
    case 'text':
      return { html: sanitizeRichHtml(String(c.html || '')) };
    case 'callout':
      return { html: sanitizeRichHtml(String(c.html || '')), tone: pick(c.tone, TONES, 'info') };
    case 'links': {
      const items = Array.isArray(c.items) ? c.items.slice(0, 30) : [];
      return {
        items: items.map((it) => ({
          label: text(it?.label, 120) || 'Lien',
          url: safeUrl(it?.url),
          description: text(it?.description, 200),
        })),
      };
    }
    case 'image':
      return {
        url: safeImage(c.url),
        alt: text(c.alt, 200),
        caption: text(c.caption, 300),
        link: safeUrl(c.link, { allowEmpty: true }),
      };
    case 'contact':
      return {
        name: text(c.name, 120),
        role: text(c.role, 120),
        phone: text(c.phone, 40).replace(/[^\d+().\s-]/g, ''),
        email: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(text(c.email, 200)) ? text(c.email, 200) : '',
        hours: text(c.hours, 200),
        note: text(c.note, 300),
      };
    case 'button':
      return { label: text(c.label, 80) || 'Ouvrir', url: safeUrl(c.url) };
    case 'divider':
      return { label: text(c.label, 80) };
    default:
      throw new BlockError('Type de bloc inconnu');
  }
}

/** Style d'un bloc : seulement des valeurs connues. */
export function cleanStyle(raw = {}) {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const background = pick(s.background, BACKGROUNDS, 'card');
  const out = {
    background,
    textColor: color(s.textColor),
    font: pick(s.font, FONTS, 'nunito'),
    titleFont: pick(s.titleFont, FONTS, 'fredoka'),
    size: pick(s.size, SIZES, 'md'),
    align: pick(s.align, ALIGNS, 'left'),
    width: pick(s.width, WIDTHS, 'full'),
    radius: pick(s.radius, RADII, 'xl'),
    shadow: pick(s.shadow, SHADOWS, 'none'),
    animation: pick(s.animation, ANIMATIONS, 'fade-up'),
    delay: Math.min(Math.max(Math.round(Number(s.delay) || 0), 0), 1500),
    emoji: Array.from(text(s.emoji, 16)).slice(0, 2).join(''),
  };
  if (background === 'custom') out.color = color(s.color) || '#FFD9BF';
  if (background === 'gradient') {
    out.color = color(s.color) || '#FFD9BF';
    out.color2 = color(s.color2) || '#BFD8EC';
    out.angle = Math.min(Math.max(Math.round(Number(s.angle) || 135), 0), 360);
  }
  return out;
}

export function parseBlock(row) {
  if (!row) return null;
  let content = {};
  let style = {};
  try { content = JSON.parse(row.content || '{}'); } catch { content = {}; }
  try { style = JSON.parse(row.style || '{}'); } catch { style = {}; }
  return {
    id: row.id,
    structureId: row.structure_id || null,
    type: row.type,
    title: row.title || '',
    subtitle: row.subtitle || '',
    content,
    style,
    visible: row.visible !== 0,
    showFrom: row.show_from || null,
    showUntil: row.show_until || null,
    sortOrder: row.sort_order || 0,
    updatedAt: row.updated_at,
  };
}

export function migrateInfoBlocks(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS info_blocks (
      id TEXT PRIMARY KEY,
      structure_id TEXT DEFAULT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '{}',
      style TEXT NOT NULL DEFAULT '{}',
      visible INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS info_blocks_structure ON info_blocks (structure_id, sort_order);
  `);
  const cols = db.prepare('PRAGMA table_info(info_blocks)').all().map((c) => c.name);
  for (const [name, def] of [['subtitle', "TEXT NOT NULL DEFAULT ''"], ['show_from', 'TEXT DEFAULT NULL'], ['show_until', 'TEXT DEFAULT NULL']]) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE info_blocks ADD COLUMN ${name} ${def}`);
  }
}

/** Opérations sur les blocs (les droits sont vérifiés par les routes). */
export function createInfoBlocks(db, { now = Date.now } = {}) {
  const get = (id) => db.prepare('SELECT * FROM info_blocks WHERE id = ?').get(id);

  /** `onlyVisible` : ni les blocs masqués, ni ceux hors de leur période d'affichage. */
  function list(structureIds, { common = true, onlyVisible = false, anyPeriod = false } = {}) {
    const ids = [...new Set(structureIds || [])];
    const parts = [];
    if (common) parts.push('structure_id IS NULL');
    if (ids.length) parts.push(`structure_id IN (${ids.map(() => '?').join(', ')})`);
    if (!parts.length) return [];
    const vis = onlyVisible ? ' AND visible = 1' : '';
    return db.prepare(`SELECT * FROM info_blocks WHERE (${parts.join(' OR ')})${vis}
                       ORDER BY (structure_id IS NOT NULL), sort_order, created_at`).all(...ids).map(parseBlock)
      .filter((b) => !onlyVisible || anyPeriod || isShown(b.showFrom, b.showUntil, now()));
  }

  /** Prochain changement d'affichage parmi ces blocs (début ou fin d'une période). */
  function nextListChange(structureIds) {
    return nextChange(list(structureIds, { onlyVisible: true, anyPeriod: true }).map((b) => ({ from: b.showFrom, until: b.showUntil })), now());
  }

  function listAll() {
    return db.prepare('SELECT * FROM info_blocks ORDER BY (structure_id IS NOT NULL), structure_id, sort_order, created_at')
      .all().map(parseBlock);
  }

  function create({ structureId = null, type, title, subtitle, content, style, visible = true, showFrom, showUntil }) {
    if (!BLOCK_TYPES.includes(type)) throw new BlockError('Type de bloc inconnu');
    if (structureId && !db.prepare('SELECT 1 FROM companies WHERE id = ?').get(structureId)) {
      throw new BlockError('Structure introuvable');
    }
    const period = cleanPeriod(showFrom, showUntil);
    const id = uuidv4();
    const last = db.prepare('SELECT MAX(sort_order) AS m FROM info_blocks WHERE structure_id IS ?').get(structureId ?? null).m;
    db.prepare(`INSERT INTO info_blocks (id, structure_id, type, title, subtitle, content, style, visible, show_from, show_until, sort_order)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, structureId ?? null, type, text(title, 160), text(subtitle, 300), JSON.stringify(cleanContent(type, content)),
        JSON.stringify(cleanStyle(style)), visible ? 1 : 0, period.from, period.until, (last ?? -1) + 1);
    return parseBlock(get(id));
  }

  function update(id, fields = {}) {
    const row = get(id);
    if (!row) return null;
    const block = parseBlock(row);
    const title = fields.title !== undefined ? text(fields.title, 160) : block.title;
    const content = fields.content !== undefined ? cleanContent(row.type, fields.content) : block.content;
    const style = fields.style !== undefined ? cleanStyle(fields.style) : block.style;
    const visible = fields.visible !== undefined ? (fields.visible ? 1 : 0) : (block.visible ? 1 : 0);
    const subtitle = fields.subtitle !== undefined ? text(fields.subtitle, 300) : block.subtitle;
    const period = fields.showFrom !== undefined || fields.showUntil !== undefined
      ? cleanPeriod(fields.showFrom !== undefined ? fields.showFrom : block.showFrom, fields.showUntil !== undefined ? fields.showUntil : block.showUntil)
      : { from: block.showFrom, until: block.showUntil };
    db.prepare(`UPDATE info_blocks SET title = ?, subtitle = ?, content = ?, style = ?, visible = ?, show_from = ?, show_until = ?,
                updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(title, subtitle, JSON.stringify(content), JSON.stringify(style), visible, period.from, period.until, id);
    return parseBlock(get(id));
  }

  function remove(id) {
    db.prepare('DELETE FROM info_blocks WHERE id = ?').run(id);
  }

  /** Nouvel ordre des blocs d'une même structure (ou des blocs communs). */
  function reorder(structureId, ids) {
    const rows = db.prepare('SELECT id FROM info_blocks WHERE structure_id IS ?').all(structureId ?? null).map((r) => r.id);
    const known = new Set(rows);
    if (!Array.isArray(ids) || ids.length !== rows.length || ids.some((x) => !known.has(x))) {
      throw new BlockError('Ordre incomplet ou blocs inconnus');
    }
    db.transaction(() => {
      const upd = db.prepare('UPDATE info_blocks SET sort_order = ? WHERE id = ?');
      ids.forEach((bid, i) => upd.run(i, bid));
    })();
  }

  return { get: (id) => parseBlock(get(id)), list, nextListChange, listAll, create, update, remove, reorder };
}
