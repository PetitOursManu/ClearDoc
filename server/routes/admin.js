/**
 * Panneau d'administration : options du site, tableau de bord, journal des
 * connexions, sessions du compte.
 *
 * Options du site (JSON dans `settings`, clé SITE_SETTINGS) : lues par tout le
 * monde (l'interface publique en dépend), modifiées par les comptes `admin`.
 */
import express from 'express';
import { adminScope } from '../structures.js';
import { isUploadedImage } from '../uploads.js';

const SITE_KEY = 'SITE_SETTINGS';
const YEAR = /^\d{4}(\s*[-–]\s*\d{4})?$/;

/** Options du site : valeur par défaut et contrôle de chaque valeur reçue. */
export const SITE_FIELDS = {
  showLanguageToggle: { default: true, type: 'boolean' },
  showThemeToggle: { default: true, type: 'boolean' },
  showGithubLink: { default: true, type: 'boolean' },
  githubUrl: { default: 'https://github.com/PetitOursManu/ClearDoc', type: 'url' },
  showPayslipPage: { default: true, type: 'boolean' },
  showInfoPage: { default: true, type: 'boolean' },
  showAgent: { default: true, type: 'boolean' },
  showVideoDisclaimer: { default: true, type: 'boolean' },
  /** 'auto' (année en cours) ou une année / une période (« 2024-2027 »). */
  footerYear: { default: 'auto', type: 'year' },
  footerText: { default: 'ClearDoc. Tous droits réservés.', type: 'text', max: 200 },
  siteSubtitle: { default: 'Comprendre ma fiche de paie', type: 'text', max: 120 },
  defaultLanguage: { default: 'fr', type: 'enum', values: ['fr', 'en'] },
  /** Image de la page d'accueil ; vide : l'exemple de fiche de paie dessiné par ClearDoc. */
  homeImage: { default: '', type: 'image' },
  /** Description de cette image pour les lecteurs d'écran ; vide : image décorative. */
  homeImageAlt: { default: '', type: 'text', max: 200 },
  /** Cleary posée sur l'image d'accueil. */
  showHomeMascot: { default: true, type: 'boolean' },
};

export class SiteSettingsError extends Error {}

function cleanValue(name, field, v) {
  switch (field.type) {
    case 'boolean':
      if (typeof v !== 'boolean') throw new SiteSettingsError(`« ${name} » : oui ou non attendu`);
      return v;
    case 'url': {
      const s = String(v ?? '').trim();
      if (!s) return '';
      let u;
      try { u = new URL(s); } catch { throw new SiteSettingsError('Adresse invalide'); }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new SiteSettingsError('Adresse http(s) attendue');
      return u.href.slice(0, 300);
    }
    case 'year': {
      const s = String(v ?? '').trim();
      if (s === '' || s === 'auto') return 'auto';
      if (!YEAR.test(s)) throw new SiteSettingsError('Année : « auto », « 2027 » ou « 2024-2027 »');
      return s.replace(/\s*[-–]\s*/, '-');
    }
    case 'text':
      return String(v ?? '').slice(0, field.max || 200);
    case 'image':
      if (!v) return '';
      if (!isUploadedImage(v)) throw new SiteSettingsError('Image invalide : envoyez une image JPG, PNG, GIF ou WebP');
      return v;
    case 'enum':
      if (!field.values.includes(v)) throw new SiteSettingsError(`« ${name} » : valeur inconnue`);
      return v;
    default:
      return v;
  }
}

export function readSiteSettings(db) {
  let stored = {};
  try {
    stored = JSON.parse(db.prepare('SELECT value FROM settings WHERE key = ?').get(SITE_KEY)?.value || '{}');
  } catch {
    stored = {};
  }
  const out = {};
  for (const [name, field] of Object.entries(SITE_FIELDS)) {
    out[name] = stored[name] !== undefined ? stored[name] : field.default;
    // Réglages importés d'une archive : jamais une image d'ailleurs.
    if (field.type === 'image' && !isUploadedImage(out[name])) out[name] = '';
  }
  return out;
}

/** Enregistre les options connues (les autres sont ignorées). */
export function saveSiteSettings(db, values = {}) {
  const current = readSiteSettings(db);
  for (const [name, v] of Object.entries(values || {})) {
    const field = SITE_FIELDS[name];
    if (field) current[name] = cleanValue(name, field, v);
  }
  db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)')
    .run(SITE_KEY, JSON.stringify(current));
  return current;
}

/** Année affichée dans le pied de page. */
export const footerYearOf = (settings, now = new Date()) =>
  (settings.footerYear === 'auto' ? String(now.getFullYear()) : settings.footerYear);

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {object} o.actions  createAdminActions(…)
 * @param {object} o.sessions  createAdminSessions(…)
 * @param {import('express').RequestHandler} o.requireAuth
 * @param {import('express').RequestHandler} o.requireFullAdmin
 */
export function createAdminRouter({ db, actions, sessions, requireAuth, requireFullAdmin }) {
  const router = express.Router();

  /* ---------- Options du site ---------- */

  router.get('/api/site-settings', (_req, res) => {
    const settings = readSiteSettings(db);
    res.json({ ...settings, footerYearShown: footerYearOf(settings) });
  });

  router.put('/api/admin/site-settings', requireFullAdmin, (req, res) => {
    try {
      const settings = saveSiteSettings(db, req.body);
      res.json({ ...settings, footerYearShown: footerYearOf(settings) });
    } catch (err) {
      if (err instanceof SiteSettingsError) return res.status(400).json({ error: err.message });
      console.error('[site-settings]', err);
      res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  /* ---------- Tableau de bord ---------- */

  router.get('/api/admin/overview', requireAuth, (req, res) => {
    const scope = adminScope(db, req.account);
    const ids = scope.structureIds;
    const inIds = ids.map(() => '?').join(', ');
    const count = (sql, ...params) => db.prepare(sql).get(...params).n;
    const own = (table) => (scope.full
      ? count(`SELECT COUNT(*) AS n FROM ${table} WHERE structure_id IS NOT NULL`)
      : ids.length ? count(`SELECT COUNT(*) AS n FROM ${table} WHERE structure_id IN (${inIds})`, ...ids) : 0);

    const defaults = db.prepare('SELECT * FROM payslip_models WHERE structure_id IS NULL').all();
    const warnings = [];
    if (scope.full) {
      if (!defaults.length) warnings.push({ code: 'no_default_payslip', text: 'Aucune fiche de paie par défaut : la fiche interactive est vide pour les structures sans fiche propre.' });
      else if (defaults.some((m) => !m.image_path)) warnings.push({ code: 'payslip_without_image', text: 'Une fiche de paie par défaut n’a pas encore d’image.' });
      const pending = actions.getPendingVideo();
      if (pending) warnings.push({ code: 'pending_video', text: `Une vidéo attend d’être validée : « ${pending.title} ».` });
      const unprotected = db.prepare("SELECT COUNT(*) AS n FROM companies WHERE visibility = 'code' AND (access_code IS NULL OR access_code = '')").get().n;
      if (unprotected) warnings.push({ code: 'code_missing', text: 'Une structure réservée n’a pas de code d’accès.' });
    }
    const myModels = ids.length
      ? db.prepare(`SELECT * FROM payslip_models WHERE structure_id IN (${inIds})`).all(...ids)
      : [];
    if (myModels.some((m) => !m.image_path)) warnings.push({ code: 'own_payslip_without_image', text: 'Une de vos fiches de paie n’a pas encore d’image.' });

    res.json({
      full: scope.full,
      structures: scope.full ? count('SELECT COUNT(*) AS n FROM companies') : ids.length,
      sharedDocuments: count('SELECT COUNT(*) AS n FROM documents WHERE structure_id IS NULL'),
      ownDocuments: own('documents'),
      defaultPayslips: defaults.length,
      ownPayslips: own('payslip_models'),
      pdfs: scope.full ? count('SELECT COUNT(*) AS n FROM pdf_files') : own('pdf_files'),
      videos: count("SELECT COUNT(*) AS n FROM documents WHERE video_url IS NOT NULL AND video_url != ''"),
      accounts: scope.full ? count('SELECT COUNT(*) AS n FROM admin_users WHERE disabled = 0') : null,
      warnings,
    });
  });

  /* ---------- Journal des connexions (comptes admin) ---------- */

  router.get('/api/admin/login-logs', requireFullAdmin, (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const onlyFailures = req.query.failures === '1';
    const where = onlyFailures ? 'WHERE success = 0' : '';
    const rows = db.prepare(`SELECT id, username, success, ip, logged_at FROM login_logs ${where}
                             ORDER BY id DESC LIMIT ? OFFSET ?`).all(limit, offset);
    const total = db.prepare(`SELECT COUNT(*) AS n FROM login_logs ${where}`).get().n;
    const day = db.prepare("SELECT COUNT(*) AS n FROM login_logs WHERE success = 0 AND logged_at >= datetime('now', '-1 day')").get().n;
    res.json({ logs: rows.map((r) => ({ ...r, success: Boolean(r.success) })), total, failuresLastDay: day });
  });

  /* ---------- Mes sessions ---------- */

  router.get('/api/auth/sessions', requireAuth, (req, res) => {
    const rows = db.prepare(`SELECT id, created_at, last_seen_at, ip, user_agent FROM admin_sessions
                             WHERE admin_id = ? ORDER BY last_seen_at DESC`).all(req.admin.id);
    res.json({
      sessions: rows.map((r) => ({
        current: r.id === req.admin.sid,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
        ip: r.ip,
        userAgent: r.user_agent,
      })),
    });
  });

  /** Ferme les autres sessions du compte (autres appareils). */
  router.post('/api/auth/sessions/close-others', requireAuth, (req, res) => {
    const before = db.prepare('SELECT COUNT(*) AS n FROM admin_sessions WHERE admin_id = ?').get(req.admin.id).n;
    sessions.closeAll(req.admin.id, req.admin.sid);
    res.json({ ok: true, closed: Math.max(before - 1, 0) });
  });

  return router;
}
