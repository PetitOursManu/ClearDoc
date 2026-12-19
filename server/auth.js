/**
 * Connexion à l'administration de ClearDoc par mot de passe : routes
 * /api/auth/*, limitation des tentatives et règles des mots de passe.
 * Les comptes et les sessions sont dans server/accounts.js.
 *
 * - Tentatives : 5 échecs par adresse IP, 20 par identifiant (depuis n'importe
 *   quelle adresse), puis 15 min de blocage.
 * - Un essai est compté avant la comparaison du mot de passe, puis rendu s'il est
 *   juste : des essais envoyés en même temps ne passent pas sous la limite.
 * - Même réponse et même temps que l'identifiant existe ou non.
 */
import express from 'express';
import bcrypt from 'bcryptjs';
import {
  BCRYPT_COST, SESSION_COOKIE, createAdminSessions, checkPassword, canGenerateVideos, hasPassword,
} from './accounts.js';
import { adminScope } from './structures.js';

export const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 200;
const USERNAME_MAX_LENGTH = 100;

export const THROTTLE = Object.freeze({
  ipMax: 5,
  userMax: 20,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
});

/** Message d'erreur si le mot de passe ne convient pas, sinon null. */
export function passwordProblem(password, username = '') {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return `Le mot de passe doit faire au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) return `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`;
  if (username && password.toLowerCase() === String(username).toLowerCase()) {
    return 'Le mot de passe ne doit pas être identique à l\'identifiant.';
  }
  return null;
}

export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_COST);

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db  migrée par migrateAccounts
 * @param {string} o.jwtSecret
 * @param {boolean} [o.secure]  cookie Secure même sans HTTPS détecté (production)
 * @param {() => number} [o.now]
 */
export function createAuth(o) {
  const { db } = o;
  const now = o.now || Date.now;
  const sessions = createAdminSessions({
    db, jwtSecret: o.jwtSecret, secure: o.secure ?? process.env.NODE_ENV === 'production', now,
  });

  const clientIp = (req) => req?.ip || req?.socket?.remoteAddress || '';
  const ipKey = (req) => `ip:${clientIp(req)}`;
  const userKey = (username) => `user:${username.toLowerCase()}`;

  /* ---------- Limitation des tentatives ---------- */

  function isBlocked(key) {
    const t = now();
    const row = db.prepare('SELECT * FROM login_throttle WHERE key = ?').get(key);
    if (!row) return false;
    if (row.blocked_until && row.blocked_until > t) return true;
    if (row.blocked_until || row.first_at + THROTTLE.windowMs <= t) {
      db.prepare('DELETE FROM login_throttle WHERE key = ?').run(key);
    }
    return false;
  }

  function recordFailure(key, max) {
    const t = now();
    const row = db.prepare('SELECT * FROM login_throttle WHERE key = ?').get(key);
    const fresh = !row || row.first_at + THROTTLE.windowMs <= t;
    const count = fresh ? 1 : row.count + 1;
    db.prepare(`INSERT INTO login_throttle (key, count, first_at, blocked_until) VALUES (?, ?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET count = excluded.count, first_at = excluded.first_at,
                blocked_until = excluded.blocked_until`)
      .run(key, count, fresh ? t : row.first_at, count >= max ? t + THROTTLE.blockMs : null);
  }

  /** Retire un essai compté d'avance (mot de passe juste, ou erreur du serveur). */
  function releaseAttempt(key, max) {
    db.prepare(`UPDATE login_throttle SET count = MAX(count - 1, 0),
                blocked_until = CASE WHEN count - 1 < ? THEN NULL ELSE blocked_until END WHERE key = ?`).run(max, key);
  }

  const clearThrottle = (key) => db.prepare('DELETE FROM login_throttle WHERE key = ?').run(key);

  function logLogin(req, username, success) {
    db.prepare('INSERT INTO login_logs (username, success, ip) VALUES (?, ?, ?)')
      .run(String(username).slice(0, USERNAME_MAX_LENGTH), success ? 1 : 0, clientIp(req));
  }

  const tooMany = (res) => res.status(429).json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' });

  /* ---------- Routes ---------- */

  function createAuthRouter() {
    const router = express.Router();

    router.post('/api/auth/login', async (req, res) => {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!username || !password) {
        return res.status(400).json({ error: 'Identifiant et mot de passe requis' });
      }
      if (username.length > USERNAME_MAX_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
        return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect' });
      }
      if (isBlocked(ipKey(req)) || isBlocked(userKey(username))) return tooMany(res);
      recordFailure(ipKey(req), THROTTLE.ipMax);
      recordFailure(userKey(username), THROTTLE.userMax);
      const release = () => {
        releaseAttempt(ipKey(req), THROTTLE.ipMax);
        releaseAttempt(userKey(username), THROTTLE.userMax);
      };
      try {
        // Un compte créé par Kosmy Board n'a pas de mot de passe : il se connecte par le Board.
        const { account, error } = await checkPassword(db, username, password);
        if (error === 'disabled') {
          release();
          logLogin(req, username, false);
          return res.status(403).json({ error: 'Ce compte est désactivé.' });
        }
        if (!account) {
          logLogin(req, username, false);
          return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect' });
        }
        clearThrottle(ipKey(req));
        clearThrottle(userKey(username));
        logLogin(req, account.username, true);
        sessions.open(res, account);
        res.json({ ok: true, username: account.username });
      } catch (err) {
        release();
        console.error('[auth] login failed:', err);
        res.status(500).json({ error: 'Erreur interne du serveur' });
      }
    });

    router.post('/api/auth/logout', (req, res) => {
      sessions.close(req.cookies?.[SESSION_COOKIE]);
      sessions.clearCookie(req, res);
      res.json({ ok: true });
    });

    // Lecture sans prolongation : la vérification périodique de l'interface
    // ne doit pas garder ouverte une session inactive.
    router.get('/api/auth/me', (req, res) => {
      const s = sessions.read(req.cookies?.[SESSION_COOKIE]);
      if (!s) {
        sessions.clearCookie(req, res);
        return res.status(401).json({ error: 'Non authentifié' });
      }
      res.json({
        ok: true,
        username: s.username,
        role: s.role,
        canGenerateVideos: canGenerateVideos(s.account),
        hasPassword: hasPassword(s.account),
        // Structures gérées par un admin de structure (vide pour un compte admin : il gère tout).
        structureIds: adminScope(db, s.account).structureIds,
      });
    });

    router.post('/api/auth/password', sessions.requireAuth, async (req, res) => {
      const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const next = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (isBlocked(ipKey(req))) return tooMany(res);
      const account = req.account;
      if (!hasPassword(account)) {
        return res.status(400).json({ error: 'Ce compte se connecte par Kosmy Board : il n\'a pas de mot de passe.' });
      }
      recordFailure(ipKey(req), THROTTLE.ipMax);
      try {
        if (!current || current.length > PASSWORD_MAX_LENGTH || !(await bcrypt.compare(current, account.password_hash))) {
          return res.status(400).json({ error: 'Mot de passe actuel incorrect' });
        }
        releaseAttempt(ipKey(req), THROTTLE.ipMax);
        const problem = passwordProblem(next, account.username);
        if (problem) return res.status(400).json({ error: problem });
        if (next === current) return res.status(400).json({ error: 'Le nouveau mot de passe doit être différent de l\'actuel.' });

        db.prepare('UPDATE admin_users SET password_hash = ?, password_changed_at = CURRENT_TIMESTAMP WHERE id = ?')
          .run(await hashPassword(next), account.id);
        // Toutes les sessions de ce compte sont coupées, puis une nouvelle est ouverte ici.
        sessions.closeAll(account.id);
        sessions.open(res, account);
        res.json({ ok: true });
      } catch (err) {
        console.error('[auth] password change failed:', err);
        res.status(500).json({ error: 'Erreur interne du serveur' });
      }
    });

    return router;
  }

  return {
    openAdminSession: sessions.open,
    readAdminSession: sessions.read,
    requireAuth: sessions.requireAuth,
    requireFullAdmin: sessions.requireFullAdmin,
    sessions,
    logLogin,
    createAuthRouter,
  };
}
