/**
 * Les structures de ClearDoc (table `companies`) : ce qui leur appartient, qui
 * peut les administrer, et qui peut voir leur contenu.
 *
 * - Une structure est publique, ou protégée par un code d'accès que son admin
 *   donne aux salariés (`visibility` = 'code'). Changer le code augmente
 *   `access_version`, ce qui referme l'accès des visiteurs qui avaient l'ancien.
 * - Contenu propre à une structure : explications (`documents.structure_id`),
 *   fiches de paie (`payslip_models.structure_id`), documents PDF
 *   (`pdf_files.structure_id`). Vide = commun à toutes les structures.
 * - Un admin de structure (`structure_admin`) administre les structures de
 *   `admin_structures` ; un compte `admin` les administre toutes.
 */
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { ACCOUNT_ROLES, isActive, isFullAdmin, roleOf } from './accounts.js';
import { createCounter, visitorId } from './visitor.js';

export const VISIBILITY = Object.freeze({ PUBLIC: 'public', CODE: 'code' });

/** Cookie des structures déverrouillées par le visiteur (code d'accès). */
export const ACCESS_COOKIE = 'cdStructures';
const ACCESS_AUDIENCE = 'cleardoc-structure-access';
export const ACCESS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Essais de code, pour chaque structure : `max` par navigateur, `ipMax` par adresse
 * IP (souvent partagée par tout un établissement), puis blocage.
 */
export const CODE_THROTTLE = Object.freeze({ max: 10, ipMax: 50, windowMs: 15 * 60 * 1000, blockMs: 15 * 60 * 1000 });

/** Marque (payslip_settings) : l'ancienne fiche unique a été convertie en fiche par défaut. */
const CONVERTED_KEY = 'converted_to_models';

/* ============================================================
 * Base de données
 * ============================================================ */

function tableExists(db, table) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

function addColumns(db, table, columns) {
  if (!tableExists(db, table)) return;
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  for (const [name, def] of columns) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  }
}

/** Migration idempotente : structures, sous-admins, contenu par structure, fiches de paie multiples. */
export function migrateStructures(db) {
  addColumns(db, 'companies', [
    ['description', "TEXT NOT NULL DEFAULT ''"],
    ['color', 'TEXT DEFAULT NULL'],
    ['logo_path', 'TEXT DEFAULT NULL'],
    ['image_path', 'TEXT DEFAULT NULL'],
    ['image_from', 'TEXT DEFAULT NULL'],
    ['image_until', 'TEXT DEFAULT NULL'],
    ['visibility', `TEXT NOT NULL DEFAULT '${VISIBILITY.PUBLIC}'`],
    ['access_code', 'TEXT DEFAULT NULL'],
    ['access_version', 'INTEGER NOT NULL DEFAULT 0'],
    ['sort_order', 'INTEGER NOT NULL DEFAULT 0'],
  ]);
  addColumns(db, 'documents', [['structure_id', 'TEXT DEFAULT NULL']]);
  addColumns(db, 'pdf_files', [['structure_id', 'TEXT DEFAULT NULL']]);
  addColumns(db, 'payslip_zones', [['model_id', 'TEXT DEFAULT NULL']]);

  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_structures (
      admin_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      PRIMARY KEY (admin_id, company_id)
    );
    CREATE TABLE IF NOT EXISTS payslip_models (
      id TEXT PRIMARY KEY,
      structure_id TEXT DEFAULT NULL,
      name TEXT NOT NULL,
      image_path TEXT DEFAULT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // L'ancienne fiche unique (image + zones) devient la fiche par défaut « Fiche de paie ».
  if (tableExists(db, 'payslip_zones')) {
    const orphanZones = db.prepare('SELECT COUNT(*) AS n FROM payslip_zones WHERE model_id IS NULL').get().n;
    const oldImage = tableExists(db, 'payslip_settings')
      ? db.prepare("SELECT value FROM payslip_settings WHERE key = 'model_image_path'").get()?.value || null
      : null;
    const hasDefault = db.prepare('SELECT COUNT(*) AS n FROM payslip_models WHERE structure_id IS NULL').get().n > 0;
    // Une seule fois : une fiche par défaut supprimée ensuite ne doit pas revenir au redémarrage.
    const settings = tableExists(db, 'payslip_settings');
    const done = settings && Boolean(db.prepare('SELECT 1 FROM payslip_settings WHERE key = ?').get(CONVERTED_KEY));
    if ((orphanZones > 0 || (oldImage && !done)) && !hasDefault) {
      const id = uuidv4();
      db.transaction(() => {
        db.prepare('INSERT INTO payslip_models (id, structure_id, name, image_path, sort_order) VALUES (?, NULL, ?, ?, 0)')
          .run(id, 'Fiche de paie', oldImage);
        db.prepare('UPDATE payslip_zones SET model_id = ? WHERE model_id IS NULL').run(id);
      })();
    } else if (orphanZones > 0) {
      const first = db.prepare('SELECT id FROM payslip_models WHERE structure_id IS NULL ORDER BY sort_order, created_at LIMIT 1').get();
      db.prepare('UPDATE payslip_zones SET model_id = ? WHERE model_id IS NULL').run(first.id);
    }
    if (settings && !done) db.prepare("INSERT INTO payslip_settings (key, value) VALUES (?, '1')").run(CONVERTED_KEY);
  }
}

/* ============================================================
 * Droits des admins
 * ============================================================ */

/**
 * Ce que ce compte administre : tout (`full`), ou la liste de ses structures.
 * @returns {{ full: boolean, structureIds: string[], has: (id: string | null) => boolean }}
 */
export function adminScope(db, account) {
  if (isFullAdmin(account)) return { full: true, structureIds: [], has: () => true };
  const ids = isActive(account) && roleOf(account) === ACCOUNT_ROLES.STRUCTURE_ADMIN
    ? db.prepare(`SELECT s.company_id FROM admin_structures s JOIN companies c ON c.id = s.company_id
                  WHERE s.admin_id = ? ORDER BY c.sort_order, c.name`).all(account.id).map((r) => r.company_id)
    : [];
  const set = new Set(ids);
  return { full: false, structureIds: ids, has: (id) => Boolean(id) && set.has(id) };
}

/** Les structures d'un compte (ids). */
export function accountStructureIds(db, accountId) {
  return db.prepare('SELECT company_id FROM admin_structures WHERE admin_id = ?').all(accountId).map((r) => r.company_id);
}

/** Remplace les structures d'un compte (ids inconnus ignorés). */
export function setAccountStructures(db, accountId, ids) {
  const known = new Set(db.prepare('SELECT id FROM companies').all().map((r) => r.id));
  db.transaction(() => {
    db.prepare('DELETE FROM admin_structures WHERE admin_id = ?').run(accountId);
    const insert = db.prepare('INSERT OR IGNORE INTO admin_structures (admin_id, company_id) VALUES (?, ?)');
    for (const id of new Set(ids)) if (known.has(id)) insert.run(accountId, id);
  })();
}

/* ============================================================
 * Accès des visiteurs (code d'accès)
 * ============================================================ */

/** Une structure protégée est-elle bien configurée (code présent) ? */
export const isProtected = (company) => company?.visibility === VISIBILITY.CODE && Boolean(company.access_code);

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {string} o.jwtSecret
 * @param {boolean} [o.secure]
 * @param {() => number} [o.now]
 */
export function createStructureAccess({ db, jwtSecret, secure = process.env.NODE_ENV === 'production', now = Date.now }) {
  /** { [structureId]: access_version } des structures déverrouillées par ce visiteur. */
  function unlockedMap(req) {
    const token = req.cookies?.[ACCESS_COOKIE];
    if (!token || typeof token !== 'string') return {};
    try {
      const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'], audience: ACCESS_AUDIENCE });
      return payload?.s && typeof payload.s === 'object' && !Array.isArray(payload.s) ? payload.s : {};
    } catch {
      return {};
    }
  }

  /** Le visiteur peut-il voir le contenu propre à cette structure ? (admins : `scope`) */
  function canView(req, company, scope = null) {
    if (!company) return false;
    if (!isProtected(company)) return true;
    if (scope?.has(company.id)) return true;
    return unlockedMap(req)[company.id] === company.access_version;
  }

  /** Ajoute cette structure au cookie du visiteur (30 jours). */
  function grant(req, res, company) {
    const current = unlockedMap(req);
    // On ne garde que les structures encore protégées avec la même version.
    const keep = {};
    const rows = db.prepare('SELECT id, visibility, access_code, access_version FROM companies').all();
    for (const c of rows) {
      if (isProtected(c) && current[c.id] === c.access_version) keep[c.id] = c.access_version;
    }
    keep[company.id] = company.access_version;
    const token = jwt.sign({ s: keep }, jwtSecret, {
      algorithm: 'HS256', audience: ACCESS_AUDIENCE, expiresIn: Math.floor(ACCESS_TTL_MS / 1000),
    });
    res.cookie(ACCESS_COOKIE, token, {
      httpOnly: true,
      // Lax : le cookie suit un lien ouvert depuis un e-mail ou une affiche (QR code).
      sameSite: 'lax',
      secure: secure || Boolean(req.secure),
      path: '/',
      maxAge: ACCESS_TTL_MS,
    });
  }

  const counter = createCounter(db, now);
  const ipKey = (req, companyId) => `code:${companyId}:ip:${req.ip || ''}`;
  const browserKey = (req, res, companyId) => `code:${companyId}:v:${visitorId(req, res, { secure })}`;

  /** Trop d'essais ratés pour cette structure, depuis ce navigateur ou cette adresse ? */
  function codeBlocked(req, res, companyId) {
    const { max, ipMax, windowMs } = CODE_THROTTLE;
    return counter.reached(ipKey(req, companyId), ipMax, windowMs)
      || counter.reached(browserKey(req, res, companyId), max, windowMs);
  }

  function codeFailed(req, res, companyId) {
    const { max, ipMax, windowMs, blockMs } = CODE_THROTTLE;
    counter.add(ipKey(req, companyId), ipMax, windowMs, blockMs);
    counter.add(browserKey(req, res, companyId), max, windowMs, blockMs);
  }

  /** Bon code : les essais ratés de ce navigateur sont oubliés. */
  const codeAccepted = (req, res, companyId) => counter.clear(browserKey(req, res, companyId));

  return { unlockedMap, canView, grant, codeBlocked, codeFailed, codeAccepted };
}
