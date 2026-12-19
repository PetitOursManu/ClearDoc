/**
 * Limites d'usage des visiteurs (codes d'accès, questions à Cleary).
 *
 * Les salariés d'un même établissement partagent souvent une seule adresse IP :
 * on compte donc par navigateur (cookie anonyme, effacé à la fermeture), avec une
 * limite par adresse bien plus haute pour arrêter un robot qui jetterait le cookie.
 */
import crypto from 'crypto';

export const VISITOR_COOKIE = 'cdVisitor';
const VISITOR_ID = /^[A-Za-z0-9_-]{22}$/;
const KEEP_MS = 2 * 24 * 60 * 60 * 1000;

/** Identifiant anonyme de ce navigateur ; créé (cookie de session) s'il n'en a pas. */
export function visitorId(req, res, { secure = false } = {}) {
  const current = req.cookies?.[VISITOR_COOKIE];
  if (typeof current === 'string' && VISITOR_ID.test(current)) return current;
  const id = crypto.randomBytes(16).toString('base64url');
  res.cookie(VISITOR_COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: secure || Boolean(req.secure), path: '/' });
  return id;
}

/** Compteurs d'échecs ou d'usage dans la table login_throttle. */
export function createCounter(db, now = Date.now) {
  const get = (key) => db.prepare('SELECT * FROM login_throttle WHERE key = ?').get(key);
  const isFresh = (row, windowMs, t) => !row || row.first_at + windowMs <= t;

  /** Les compteurs anciens ne servent plus : la table ne grossit pas sans fin. */
  function prune(t) {
    db.prepare('DELETE FROM login_throttle WHERE first_at < ? AND (blocked_until IS NULL OR blocked_until < ?)').run(t - KEEP_MS, t);
  }

  /** Bloqué, ou limite atteinte dans la période en cours ? */
  function reached(key, max, windowMs) {
    const t = now();
    const row = get(key);
    if (row?.blocked_until) return row.blocked_until > t;
    return !isFresh(row, windowMs, t) && row.count >= max;
  }

  /** Compte une fois ; `blockMs` : bloque pendant cette durée quand `max` est atteint. */
  function add(key, max, windowMs, blockMs = 0) {
    const t = now();
    const row = get(key);
    const fresh = isFresh(row, windowMs, t) || Boolean(row.blocked_until && row.blocked_until <= t);
    if (fresh) prune(t);
    const count = fresh ? 1 : row.count + 1;
    db.prepare(`INSERT INTO login_throttle (key, count, first_at, blocked_until) VALUES (?, ?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET count = excluded.count, first_at = excluded.first_at,
                blocked_until = excluded.blocked_until`)
      .run(key, count, fresh ? t : row.first_at, blockMs && count >= max ? t + blockMs : null);
  }

  const clear = (key) => db.prepare('DELETE FROM login_throttle WHERE key = ?').run(key);

  return { reached, add, clear };
}
