/**
 * Les comptes de ClearDoc (table admin_users) : leur état, les sessions, la
 * connexion par mot de passe, et la création / mise à jour / désactivation par
 * Kosmy Board (protocole kosmy.board-users.v1, voir server/kosmyBoardUsers.js).
 *
 * Dans ClearDoc, tout compte est administrateur : le site public se lit sans
 * compte, et un compte sert à administrer. Un compte peut être :
 *   - désactivé (`disabled`) : plus aucune connexion (mot de passe, Kosmy Board,
 *     admin dans le Board), et ses sessions ouvertes sont refusées ;
 *   - privé de la génération de vidéos (`can_generate_videos`), qui consomme les
 *     crédits des API d'IA et de voix de l'instance.
 * Un compte créé par Kosmy Board n'a pas de mot de passe : on s'y connecte par le Board.
 *
 * Rôle d'un compte (colonne `role`) : `admin` (tous les droits) ; `structure_admin`
 * (ses structures seulement) arrive avec la phase 2.
 *
 * Sessions enregistrées en base (`admin_sessions`) : la déconnexion coupe vraiment
 * la session, un changement de mot de passe coupe toutes les autres. Chaque session
 * garde la version de session du compte (`sv`) : la désactivation l'augmente, ce
 * qui ferme toutes les sessions ouvertes, même après une réactivation.
 * Inactivité : 1 h. Durée maximale : 12 h.
 */
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

export const SESSION_COOKIE = 'authToken';
export const SESSION_IDLE_MS = 60 * 60 * 1000;
export const SESSION_MAX_MS = 12 * 60 * 60 * 1000;
/** Une session active n'est prolongée qu'au plus une fois par période (moins d'écritures). */
const SESSION_RENEW_AFTER_MS = 5 * 60 * 1000;

/** Rôles enregistrés sur les comptes (colonne `role`). */
export const ACCOUNT_ROLES = Object.freeze({
  /** Tous les droits sur ClearDoc. */
  ADMIN: 'admin',
  /** Ses structures seulement (phase 2). */
  STRUCTURE_ADMIN: 'structure_admin',
});

export const BCRYPT_COST = 12;

/* ============================================================
 * Base de données
 * ============================================================ */

/** Migration idempotente : nom, e-mail, langue, état et restrictions de chaque compte. */
export function migrateAccounts(db) {
  const cols = db.prepare('PRAGMA table_info(admin_users)').all().map((c) => c.name);
  const add = (name, def) => {
    if (!cols.includes(name)) db.exec(`ALTER TABLE admin_users ADD COLUMN ${name} ${def}`);
  };
  add('display_name', 'TEXT DEFAULT NULL');
  add('email', 'TEXT DEFAULT NULL');
  add('locale', 'TEXT DEFAULT NULL');
  add('disabled', 'INTEGER NOT NULL DEFAULT 0');
  add('session_version', 'INTEGER NOT NULL DEFAULT 0');
  add('can_generate_videos', 'INTEGER NOT NULL DEFAULT 1');
  // Les comptes d'avant les rôles ont tous les droits.
  add('role', `TEXT NOT NULL DEFAULT '${ACCOUNT_ROLES.ADMIN}'`);
  add('password_changed_at', 'DATETIME DEFAULT NULL');
  // Dernière structure reçue de Kosmy Board : sert à voir si le Board l'a vraiment changée.
  add('board_structure', 'TEXT DEFAULT NULL');
  db.prepare("UPDATE admin_users SET role = ? WHERE role = 'owner'").run(ACCOUNT_ROLES.ADMIN);

  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_sessions (
      id TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      session_version INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      ip TEXT,
      user_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS admin_sessions_admin ON admin_sessions (admin_id);
    CREATE TABLE IF NOT EXISTS login_throttle (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      first_at INTEGER NOT NULL,
      blocked_until INTEGER
    );
    DROP TABLE IF EXISTS login_attempts;
  `);
  const sessionCols = db.prepare('PRAGMA table_info(admin_sessions)').all().map((c) => c.name);
  if (!sessionCols.includes('session_version')) {
    db.exec('ALTER TABLE admin_sessions ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0');
  }
}

export const isActive = (account) => Boolean(account) && !account.disabled;
/** Un compte créé par Kosmy Board n'a pas de mot de passe (hash vide). */
export const hasPassword = (account) => Boolean(account?.password_hash);
export const canGenerateVideos = (account) => isActive(account) && account.can_generate_videos !== 0;
/** Tous les droits : compte actif de rôle `admin`. */
export const isFullAdmin = (account) => isActive(account) && roleOf(account) === ACCOUNT_ROLES.ADMIN;

/* ============================================================
 * Sessions (en base, cookie httpOnly SameSite=Strict)
 * ============================================================ */

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {string} o.jwtSecret
 * @param {boolean} [o.secure]  cookie Secure même sans HTTPS détecté (production)
 * @param {() => number} [o.now]
 */
export function createAdminSessions({ db, jwtSecret, secure = process.env.NODE_ENV === 'production', now = Date.now }) {
  const cookieOptions = (req, maxAge) => ({
    httpOnly: true,
    secure: secure || Boolean(req?.secure),
    sameSite: 'strict',
    path: '/',
    ...(maxAge !== undefined ? { maxAge } : {}),
  });

  function prune(t) {
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ? OR created_at <= ?').run(t, t - SESSION_MAX_MS);
  }

  /** Enregistre une session et renvoie son jeton (sans poser de cookie). */
  function issue(account, req) {
    const t = now();
    prune(t);
    const sid = crypto.randomBytes(24).toString('base64url');
    db.prepare(`INSERT INTO admin_sessions (id, admin_id, session_version, created_at, last_seen_at, expires_at, ip, user_agent)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(sid, account.id, account.session_version || 0, t, t, t + SESSION_IDLE_MS,
        req?.ip || req?.socket?.remoteAddress || null, String(req?.get?.('user-agent') || '').slice(0, 200) || null);
    return jwt.sign({ sid, uid: account.id }, jwtSecret, { algorithm: 'HS256', expiresIn: Math.floor(SESSION_MAX_MS / 1000) });
  }

  /** Ouvre la session (mot de passe ou Kosmy Board) et pose le cookie. */
  function open(res, account) {
    res.cookie(SESSION_COOKIE, issue(account, res.req), cookieOptions(res.req, SESSION_IDLE_MS));
  }

  /**
   * La session valide désignée par le jeton, avec son compte relu en base ; null si
   * le jeton est absent, invalide, si la session est fermée ou expirée, si le compte
   * n'existe plus ou est désactivé, ou si sa version de session a changé.
   */
  function find(token) {
    if (!token || typeof token !== 'string') return null;
    let payload;
    try {
      payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return null;
    }
    if (typeof payload?.sid !== 'string' || typeof payload?.uid !== 'string') return null;
    const session = db.prepare('SELECT * FROM admin_sessions WHERE id = ? AND admin_id = ?').get(payload.sid, payload.uid);
    if (!session) return null;
    const t = now();
    const account = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(session.admin_id);
    if (session.expires_at <= t || session.created_at + SESSION_MAX_MS <= t || !isActive(account)
        || session.session_version !== (account.session_version || 0)) {
      db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(session.id);
      return null;
    }
    return { token, session, account };
  }

  const describe = ({ session, account }) => ({
    id: account.id, username: account.username, role: roleOf(account), sid: session.id, account,
  });

  /** Lecture seule (aucune prolongation) : { id, username, role, sid, account } ou null. */
  function read(token) {
    const found = find(token);
    return found ? describe(found) : null;
  }

  /** Prolonge une session active et renouvelle son cookie. */
  function touch(req, res, { token, session }) {
    const t = now();
    if (t - session.last_seen_at < SESSION_RENEW_AFTER_MS) return;
    const expiresAt = Math.min(t + SESSION_IDLE_MS, session.created_at + SESSION_MAX_MS);
    db.prepare('UPDATE admin_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?').run(t, expiresAt, session.id);
    res.cookie(SESSION_COOKIE, token, cookieOptions(req, expiresAt - t));
  }

  function clearCookie(req, res) {
    res.clearCookie(SESSION_COOKIE, cookieOptions(req));
  }

  function requireAuth(req, res, next) {
    const found = find(req.cookies?.[SESSION_COOKIE]);
    if (!found) {
      clearCookie(req, res);
      return res.status(401).json({ error: 'Non authentifié' });
    }
    touch(req, res, found);
    const { account, ...admin } = describe(found);
    req.admin = admin;
    req.account = account;
    next();
  }

  /** Session d'un compte qui a tous les droits (rôle admin). */
  function requireFullAdmin(req, res, next) {
    requireAuth(req, res, () => {
      if (!isFullAdmin(req.account)) {
        return res.status(403).json({ error: 'Réservé aux administrateurs principaux' });
      }
      next();
    });
  }

  /** Ferme la session désignée par ce jeton. */
  function close(token) {
    const found = find(token);
    if (found) db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(found.session.id);
  }

  /** Ferme toutes les sessions d'un compte (sauf `exceptSid`). */
  function closeAll(accountId, exceptSid = null) {
    db.prepare('DELETE FROM admin_sessions WHERE admin_id = ? AND id IS NOT ?').run(accountId, exceptSid);
  }

  return { open, issue, read, requireAuth, requireFullAdmin, close, closeAll, clearCookie };
}

/** Hash de comparaison quand le compte n'a pas de mot de passe : même temps de réponse. */
let dummyHash = null;
const getDummyHash = () => {
  dummyHash ||= bcrypt.hashSync(crypto.randomBytes(18).toString('base64'), BCRYPT_COST);
  return dummyHash;
};

/**
 * Connexion par mot de passe. { account } si elle réussit ; sinon
 * { error: 'invalid' } (inconnu, mauvais mot de passe, ou compte sans mot de
 * passe) ou { error: 'disabled' } (bon mot de passe, compte désactivé).
 */
export async function checkPassword(db, username, password) {
  const account = db.prepare('SELECT * FROM admin_users WHERE username = ?').get(username);
  const usable = Boolean(account) && hasPassword(account);
  let ok = false;
  try {
    // Toujours une comparaison bcrypt, même sans compte : même temps de réponse.
    ok = await bcrypt.compare(String(password), usable ? account.password_hash : getDummyHash());
  } catch {
    ok = false;
  }
  if (!usable || !ok) return { error: 'invalid' };
  if (!isActive(account)) return { error: 'disabled' };
  return { account };
}

/* ============================================================
 * Rôles et restrictions proposés à Kosmy Board
 * ============================================================ */

/**
 * Les rôles de ClearDoc : `admin` (tous les droits) et `structure_admin` (le contenu
 * de sa structure). Le second n'est proposé au Board que s'il existe des structures.
 */
export const ROLES = [{ value: 'admin', admin: true }, { value: 'structure_admin' }];
export const DEFAULT_ROLE = 'admin';
const ADMIN_ROLES = new Set(ROLES.filter((r) => r.admin).map((r) => r.value));

/** Le rôle d'un compte (colonne `role`, `admin` par défaut). */
export const roleOf = (account) => account?.role || DEFAULT_ROLE;

/** Les restrictions qu'applique ClearDoc, avec leur colonne et leur valeur par défaut. */
export const FIELDS = [
  { name: 'canGenerateVideos', type: 'checkbox', column: 'can_generate_videos', value: true },
];

/** Structures existantes (id, nom), pour le choix proposé au Board. */
function structureOptions(db) {
  if (!db) return [];
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'companies'").get();
  return exists ? db.prepare('SELECT id, name FROM companies ORDER BY name').all() : [];
}

/** Les rôles proposés au Board. */
export function rolesFor(db) {
  return structureOptions(db).length ? ROLES : ROLES.filter((r) => r.value !== ACCOUNT_ROLES.STRUCTURE_ADMIN);
}

/** Les restrictions proposées au Board, dont la structure d'un admin de structure. */
export function fieldsFor(db) {
  const options = structureOptions(db);
  if (!options.length) return FIELDS;
  return [...FIELDS, {
    name: 'structure', type: 'select', value: options[0].id, roles: [ACCOUNT_ROLES.STRUCTURE_ADMIN],
    options: options.map((c) => ({ value: c.id, label: c.name })),
  }];
}

/** Les valeurs des restrictions d'un compte, au format du protocole. */
export function accountValues(account, db = null) {
  const out = {};
  for (const f of fieldsFor(db)) {
    if (f.name === 'structure') {
      const first = account?.id
        ? db.prepare('SELECT company_id FROM admin_structures WHERE admin_id = ? LIMIT 1').get(account.id)?.company_id
        : null;
      out.structure = f.options.some((o) => o.value === first) ? first : f.value;
      continue;
    }
    const v = account?.[f.column];
    out[f.name] = f.type === 'checkbox' ? (v === undefined || v === null ? f.value : v !== 0) : v ?? f.value;
  }
  return out;
}

/* ============================================================
 * Création / mise à jour / désactivation par Kosmy Board
 * ============================================================ */

/** Refus prévu : statut HTTP, code du protocole, clé du message (traduit par l'appelant). */
export class AccountError extends Error {
  constructor(status, code, key, params = {}) {
    super(key);
    this.status = status;
    this.code = code;
    this.key = key;
    this.params = params;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCALE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*$/;

const cleanName = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 100) : null);
const cleanEmail = (v) => {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return e && e.length <= 254 && EMAIL.test(e) ? e : null;
};
const cleanLocale = (v) => (typeof v === 'string' && v.length <= 35 && LOCALE.test(v.trim()) ? v.trim() : null);

/**
 * Valeurs reçues du Board, revérifiées une à une : un champ absent garde la
 * valeur actuelle (ou la valeur par défaut pour un nouveau compte).
 */
export function cleanValues(raw, current, db = null) {
  const out = accountValues(current, db);
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new AccountError(422, 'invalid', 'values');
  for (const f of fieldsFor(db)) {
    if (!Object.hasOwn(raw, f.name)) continue;
    const v = raw[f.name];
    if (f.type === 'checkbox' && typeof v !== 'boolean') {
      throw new AccountError(422, 'invalid', 'checkbox', { field: f.name });
    }
    if (f.type === 'select' && !f.options.some((o) => o.value === v)) {
      throw new AccountError(422, 'invalid', 'select', { field: f.name });
    }
    out[f.name] = v;
  }
  return out;
}

/** Le compte relié à ce compte du Board (par `sub` et émetteur), désactivé ou non. */
export function linkedAccount(db, issuer, sub) {
  if (typeof sub !== 'string' || !sub) return null;
  return db.prepare('SELECT * FROM admin_users WHERE kosmy_board_issuer = ? AND kosmy_board_sub = ?').get(issuer, sub) || null;
}

/** Les comptes reliés au Board d'émetteur `issuer`. */
export function linkedAccounts(db, issuer, limit = 500) {
  return db.prepare(`SELECT * FROM admin_users WHERE kosmy_board_sub IS NOT NULL AND kosmy_board_issuer = ?
                     ORDER BY created_at, username LIMIT ?`).all(issuer, limit);
}

const activeAdminCount = (db) => db.prepare('SELECT * FROM admin_users WHERE disabled = 0').all()
  .filter((a) => ADMIN_ROLES.has(roleOf(a))).length;

/** Identifiant libre, tiré de l'e-mail ou du nom (« alice@exemple.fr », « alice@exemple.fr-2 »…). */
function uniqueUsername(db, ...candidates) {
  const raw = candidates.find((c) => typeof c === 'string' && c.trim()) || 'compte';
  const root = raw.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9._@+-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'compte';
  const taken = db.prepare('SELECT 1 FROM admin_users WHERE username = ?');
  for (let i = 1; ; i += 1) {
    const username = i === 1 ? root : `${root}-${i}`;
    if (!taken.get(username)) return username;
  }
}

/**
 * Structure d'un admin de structure géré par le Board. Le Board renvoie la même
 * valeur à chaque connexion : la liste réglée dans ClearDoc n'est remplacée que si
 * cette valeur a changé. Aucune structure n'est jamais choisie à sa place.
 */
function applyBoardStructure(db, account, received) {
  const current = db.prepare(`SELECT s.company_id FROM admin_structures s JOIN companies c ON c.id = s.company_id
                              WHERE s.admin_id = ?`).all(account.id).map((r) => r.company_id);
  if (!received) {
    if (!current.length) throw new AccountError(422, 'invalid', 'structureRequired');
    return;
  }
  const unchanged = account.board_structure ? account.board_structure === received : current.includes(received);
  if (!current.length || !unchanged) {
    db.prepare('DELETE FROM admin_structures WHERE admin_id = ?').run(account.id);
    db.prepare('INSERT INTO admin_structures (admin_id, company_id) VALUES (?, ?)').run(account.id, received);
  }
  db.prepare('UPDATE admin_users SET board_structure = ? WHERE id = ?').run(received, account.id);
}

/**
 * Crée, relie ou met à jour le compte de la personne `sub`, avec son rôle et ses
 * restrictions, et le réactive s'il était désactivé. Appelée par un PUT du Board
 * (`me` : le `sub` de la personne qui agit) et à la connexion quand l'ID token
 * porte `kosmy_board_access` (`atLogin` : jamais de liaison par l'e-mail).
 *
 * @returns {{ status: 'created' | 'linked' | 'updated', account: string, reactivated: boolean }}
 */
export function provisionBoardAccount(db, { issuer, sub, body, me = null, atLogin = false }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AccountError(400, 'invalid_request', 'body');
  if (typeof body.role !== 'string' || !rolesFor(db).some((r) => r.value === body.role)) {
    throw new AccountError(422, 'invalid', 'role');
  }
  const name = cleanName(body.name);
  const email = cleanEmail(body.email);
  const locale = cleanLocale(body.locale);

  return db.transaction(() => {
    let account = linkedAccount(db, issuer, sub);
    let status = 'updated';

    if (!account && !atLogin && email) {
      // Un compte non relié à ce Board qui porte cette adresse : on le relie (c'est un
      // administrateur de ClearDoc qui agit, il pourrait déjà tout faire de ce compte).
      // Un compte sans e-mail dont l'identifiant est cette adresse compte aussi.
      const sameEmail = db.prepare(`SELECT * FROM admin_users
        WHERE lower(email) = ? OR (email IS NULL AND lower(username) = ?) ORDER BY created_at`).all(email, email);
      const free = sameEmail.find((a) => !a.kosmy_board_sub || a.kosmy_board_issuer !== issuer);
      if (free) {
        db.prepare('UPDATE admin_users SET kosmy_board_sub = ?, kosmy_board_issuer = ? WHERE id = ?').run(sub, issuer, free.id);
        account = { ...free, kosmy_board_sub: sub, kosmy_board_issuer: issuer };
        status = 'linked';
      } else if (sameEmail.length) {
        throw new AccountError(409, 'conflict', 'emailTaken');
      }
    }

    const values = cleanValues(body.values, account, db);

    if (!account) {
      const id = crypto.randomUUID();
      // Sans mot de passe : on s'y connecte par le Board.
      db.prepare(`INSERT INTO admin_users (id, username, password_hash, kosmy_board_sub, kosmy_board_issuer)
                  VALUES (?, ?, '', ?, ?)`).run(id, uniqueUsername(db, email, name, `kosmy-${sub.slice(0, 8)}`), sub, issuer);
      account = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id);
      status = 'created';
    }

    // Ne pas se couper l'accès (aujourd'hui, tous les rôles de ClearDoc sont administrateurs).
    const losesAdmin = status !== 'created' && isActive(account)
      && ADMIN_ROLES.has(roleOf(account)) && !ADMIN_ROLES.has(body.role);
    if (losesAdmin && sub === me) throw new AccountError(409, 'conflict', 'selfDemote');
    if (losesAdmin && activeAdminCount(db) <= 1) throw new AccountError(409, 'conflict', 'lastAdmin');

    const reactivated = Boolean(account.disabled);
    const sets = ['display_name = ?', 'email = ?', 'locale = ?', 'disabled = 0', 'role = ?'];
    const params = [name ?? account.display_name, email ?? account.email, locale ?? account.locale, body.role];
    for (const f of FIELDS) {
      sets.push(`${f.column} = ?`);
      params.push(f.type === 'checkbox' ? (values[f.name] ? 1 : 0) : values[f.name]);
    }
    db.prepare(`UPDATE admin_users SET ${sets.join(', ')} WHERE id = ?`).run(...params, account.id);
    if (body.role === ACCOUNT_ROLES.STRUCTURE_ADMIN) {
      applyBoardStructure(db, account, Object.hasOwn(body.values || {}, 'structure') ? values.structure : null);
    }
    return { status, account: account.username, reactivated };
  })();
}

/**
 * Retire l'accès de la personne `sub` : son compte est désactivé (ses données
 * restent) et ses sessions sont fermées. Rien à faire s'il n'y a pas de compte
 * relié, ou s'il est déjà désactivé.
 *
 * @returns {{ status: 'disabled' | 'none', account?: string }}
 */
export function disableBoardAccount(db, { issuer, sub, me = null }) {
  return db.transaction(() => {
    const account = linkedAccount(db, issuer, sub);
    if (!account || !isActive(account)) return { status: 'none' };
    if (sub === me) throw new AccountError(409, 'conflict', 'selfDisable');
    if (ADMIN_ROLES.has(roleOf(account)) && activeAdminCount(db) <= 1) {
      throw new AccountError(409, 'conflict', 'lastAdmin');
    }
    db.prepare('UPDATE admin_users SET disabled = 1, session_version = session_version + 1 WHERE id = ?').run(account.id);
    return { status: 'disabled', account: account.username };
  })();
}
