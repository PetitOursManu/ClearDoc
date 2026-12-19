/**
 * Protections transverses du serveur ClearDoc :
 * - en-têtes de sécurité (CSP, anti-iframe, nosniff, HSTS) ;
 * - CORS limité aux origines déclarées ;
 * - nettoyage du HTML riche (descriptions) avant enregistrement ;
 * - erreurs serveur sans détail technique pour le navigateur.
 */
import sanitizeHtml from './sanitizeHtml.js';

/* ============================================================
 * Proxy de confiance
 * ============================================================ */

/**
 * Valeur de `trust proxy` pour Express.
 * Par défaut : seuls les proxys d'adresses privées ou locales (Traefik de
 * Coolify, nginx sur la même machine…) sont crus. Un visiteur venu d'Internet
 * ne peut donc pas se faire passer pour une autre IP avec X-Forwarded-For.
 * TRUST_PROXY peut valoir un nombre de proxys (« 1 »), true/false, ou une liste
 * d'adresses / sous-réseaux.
 */
export function trustProxySetting(value = process.env.TRUST_PROXY) {
  if (value === undefined || value === '') return 'loopback, linklocal, uniquelocal';
  if (/^\d+$/.test(value)) return Number(value);
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

/* ============================================================
 * En-têtes de sécurité
 * ============================================================ */

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // 'unsafe-inline' : les descriptions riches utilisent des attributs style.
  "style-src 'self' 'unsafe-inline'",
  // https: : images d'une description données par adresse, logo hébergé.
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

/** Fichiers servis tels quels (PDF, images, vidéos) : pas de CSP, qui gênerait la visionneuse PDF. */
const RAW_FILE_PREFIXES = ['/uploads/', '/data/'];

export function securityHeaders() {
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // Micro autorisé pour la future dictée vocale de l'agent, sur ce site seulement.
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), microphone=(self)');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    if (!RAW_FILE_PREFIXES.some((p) => req.path.startsWith(p))) {
      res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    }
    next();
  };
}

/* ============================================================
 * CORS
 * ============================================================ */

/**
 * Origines autorisées à appeler l'API avec le cookie de session (CORS_ORIGINS,
 * séparées par des virgules). Vide par défaut : le site et l'API sont servis par
 * le même serveur, aucune autre origine n'en a besoin.
 */
export function allowedCorsOrigins(value = process.env.CORS_ORIGINS) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/* ============================================================
 * HTML riche
 * ============================================================ */

// Valeur CSS sans fonction dangereuse ni sortie de la déclaration.
const SAFE_CSS_VALUE = /^(?!.*(?:expression|javascript:|vbscript:|url\s*\(|@import|behavior|-moz-binding|\\))[^<>{};]*$/i;

const STYLE_PROPERTIES = [
  'color', 'background-color', 'background',
  'font-size', 'font-weight', 'font-style', 'font-family', 'font-variant',
  'text-align', 'text-decoration', 'text-decoration-line', 'text-decoration-color', 'text-decoration-style',
  'text-transform', 'text-indent', 'line-height', 'letter-spacing', 'word-spacing', 'white-space', 'vertical-align',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-color', 'border-style', 'border-width', 'border-radius', 'border-collapse', 'border-spacing',
  'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height',
  'gap', 'row-gap', 'column-gap', 'flex', 'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis',
  'justify-content', 'align-items', 'align-self', 'align-content', 'grid-template-columns', 'grid-column',
  'list-style-type', 'opacity', 'box-shadow', 'overflow', 'float', 'clear', 'table-layout', 'object-fit',
];

// Pas de `position`, `z-index`, `inset`… : un contenu ne doit jamais pouvoir
// recouvrir l'interface (faux bouton, fausse page de connexion).
const ALLOWED_STYLES = Object.fromEntries(STYLE_PROPERTIES.map((p) => [p, [SAFE_CSS_VALUE]]));
ALLOWED_STYLES.display = [/^(block|inline|inline-block|flex|inline-flex|grid|table|table-row|table-cell|list-item|none)$/];

const RICH_HTML_OPTIONS = {
  allowedTags: [
    'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'span', 'section', 'article',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'mark', 'small', 'sub', 'sup',
    'code', 'pre', 'blockquote', 'q', 'cite', 'abbr',
    'ul', 'ol', 'li', 'a', 'img', 'figure', 'figcaption', 'details', 'summary',
    'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    '*': ['style', 'title', 'dir', 'lang', 'data-*'],
    a: ['href', 'target', 'rel', 'name'],
    img: ['src', 'alt', 'width', 'height', 'loading'],
    th: ['colspan', 'rowspan', 'colwidth', 'align'],
    td: ['colspan', 'rowspan', 'colwidth', 'align'],
    col: ['span', 'width'],
    ol: ['start', 'type'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowProtocolRelative: false,
  allowedStyles: { '*': ALLOWED_STYLES },
  transformTags: {
    a: (tagName, attribs) => {
      const out = { ...attribs };
      if (out.target && out.target !== '_blank' && out.target !== '_self') delete out.target;
      if (out.target === '_blank') out.rel = 'noopener noreferrer';
      return { tagName, attribs: out };
    },
  },
};

/** HTML d'une description : balises, attributs, adresses et styles sûrs uniquement. */
export function sanitizeRichHtml(html) {
  if (typeof html !== 'string' || !html) return '';
  return sanitizeHtml(html, RICH_HTML_OPTIONS);
}

/**
 * Nettoie une fois les descriptions déjà enregistrées. L'original de chaque
 * description modifiée est gardé dans `documents_sanitize_backup`.
 */
export function migrateSanitizeDescriptions(db) {
  const DONE_KEY = 'MIGRATION_SANITIZE_HTML_V1';
  if (db.prepare('SELECT value FROM settings WHERE key = ?').get(DONE_KEY)) return 0;
  db.exec(`CREATE TABLE IF NOT EXISTS documents_sanitize_backup (
    id TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    backed_up_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  let changed = 0;
  db.transaction(() => {
    const update = db.prepare('UPDATE documents SET description = ? WHERE id = ?');
    const backup = db.prepare('INSERT OR REPLACE INTO documents_sanitize_backup (id, description) VALUES (?, ?)');
    for (const row of db.prepare('SELECT id, description FROM documents').all()) {
      const clean = sanitizeRichHtml(row.description);
      if (clean !== row.description) {
        backup.run(row.id, row.description);
        update.run(clean, row.id);
        changed++;
      }
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, '1')").run(DONE_KEY);
  })();
  return changed;
}

/* ============================================================
 * Erreurs
 * ============================================================ */

export const GENERIC_SERVER_ERROR = 'Erreur interne du serveur';

/** Erreur imprévue : détail dans les journaux du serveur, message générique pour le navigateur. */
export function sendServerError(res, err) {
  console.error('[server]', err);
  if (!res.headersSent) res.status(500).json({ error: GENERIC_SERVER_ERROR });
}
