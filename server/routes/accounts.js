/**
 * Gestion des comptes depuis ClearDoc (comptes `admin` seulement) : créer un
 * compte (admin ou admin de structure), lui donner ses structures, le désactiver,
 * lui donner un nouveau mot de passe, le supprimer.
 *
 * Garde-fous : on ne se retire pas ses propres droits, on ne se désactive pas, on
 * ne se supprime pas ; ClearDoc garde toujours au moins un compte `admin` actif.
 */
import crypto from 'crypto';
import express from 'express';
import { ACCOUNT_ROLES, hasPassword, isActive, roleOf } from '../accounts.js';
import { accountStructureIds, setAccountStructures } from '../structures.js';
import { hashPassword, passwordProblem } from '../auth.js';

const USERNAME = /^[\p{L}\p{N}._@+-]{2,100}$/u;
const ROLE_VALUES = new Set(Object.values(ACCOUNT_ROLES));

class AccountRouteError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {import('express').RequestHandler} o.requireFullAdmin
 * @param {object} o.sessions  createAdminSessions(…)
 */
export function createAccountsRouter({ db, requireFullAdmin, sessions }) {
  const router = express.Router();
  const byId = (id) => db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id);

  function describe(a) {
    const lastLogin = db.prepare('SELECT MAX(logged_at) AS t FROM login_logs WHERE username = ? AND success = 1').get(a.username)?.t;
    return {
      id: a.id,
      username: a.username,
      displayName: a.display_name || null,
      email: a.email || null,
      role: roleOf(a),
      active: isActive(a),
      hasPassword: hasPassword(a),
      kosmyLinked: Boolean(a.kosmy_board_sub),
      canGenerateVideos: a.can_generate_videos !== 0,
      structureIds: accountStructureIds(db, a.id),
      createdAt: a.created_at,
      lastLoginAt: lastLogin || null,
    };
  }

  const activeFullAdmins = () => db.prepare('SELECT COUNT(*) AS n FROM admin_users WHERE disabled = 0 AND role = ?')
    .get(ACCOUNT_ROLES.ADMIN).n;

  function cleanStructureIds(raw) {
    if (raw === undefined) return undefined;
    if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string')) throw new AccountRouteError(400, 'Structures illisibles');
    const known = new Set(db.prepare('SELECT id FROM companies').all().map((r) => r.id));
    const ids = [...new Set(raw)].filter((id) => known.has(id));
    if (ids.length !== new Set(raw).size) throw new AccountRouteError(400, 'Structure introuvable');
    return ids;
  }

  /** Coupe toutes les sessions du compte (version de session augmentée). */
  function closeSessions(id) {
    db.prepare('UPDATE admin_users SET session_version = session_version + 1 WHERE id = ?').run(id);
    sessions.closeAll(id);
  }

  const handle = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof AccountRouteError) return res.status(err.status).json({ error: err.message });
      console.error('[accounts]', err);
      res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  };

  router.get('/api/admin/accounts', requireFullAdmin, handle((_req, res) => {
    const rows = db.prepare('SELECT * FROM admin_users ORDER BY role, username').all();
    res.json({ accounts: rows.map(describe) });
  }));

  router.post('/api/admin/accounts', requireFullAdmin, handle(async (req, res) => {
    const body = req.body || {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    if (!USERNAME.test(username)) {
      throw new AccountRouteError(400, 'Identifiant : 2 à 100 lettres, chiffres, points, tirets, @ ou +');
    }
    if (db.prepare('SELECT 1 FROM admin_users WHERE username = ?').get(username)) {
      throw new AccountRouteError(409, 'Cet identifiant est déjà utilisé');
    }
    const role = body.role ?? ACCOUNT_ROLES.STRUCTURE_ADMIN;
    if (!ROLE_VALUES.has(role)) throw new AccountRouteError(400, 'Rôle inconnu');
    const structureIds = cleanStructureIds(body.structureIds) || [];
    if (role === ACCOUNT_ROLES.STRUCTURE_ADMIN && structureIds.length === 0) {
      throw new AccountRouteError(400, 'Choisissez au moins une structure pour un admin de structure');
    }
    const problem = passwordProblem(body.password, username);
    if (problem) throw new AccountRouteError(400, problem);

    const id = crypto.randomUUID();
    const displayName = typeof body.displayName === 'string' && body.displayName.trim() ? body.displayName.trim().slice(0, 100) : null;
    const hash = await hashPassword(body.password);
    db.transaction(() => {
      db.prepare(`INSERT INTO admin_users (id, username, password_hash, role, display_name, can_generate_videos)
                  VALUES (?, ?, ?, ?, ?, ?)`)
        .run(id, username, hash, role, displayName, body.canGenerateVideos === false ? 0 : 1);
      setAccountStructures(db, id, structureIds);
    })();
    res.status(201).json({ account: describe(byId(id)) });
  }));

  router.patch('/api/admin/accounts/:id', requireFullAdmin, handle((req, res) => {
    const target = byId(req.params.id);
    if (!target) throw new AccountRouteError(404, 'Compte introuvable');
    const body = req.body || {};
    const self = target.id === req.admin.id;

    const role = body.role === undefined ? roleOf(target) : body.role;
    if (!ROLE_VALUES.has(role)) throw new AccountRouteError(400, 'Rôle inconnu');
    const disabled = body.active === undefined ? Boolean(target.disabled) : !body.active;
    const structureIds = cleanStructureIds(body.structureIds);
    const finalStructures = structureIds ?? accountStructureIds(db, target.id);

    if (self && role !== ACCOUNT_ROLES.ADMIN) throw new AccountRouteError(409, 'Vous ne pouvez pas vous retirer vos propres droits');
    if (self && disabled) throw new AccountRouteError(409, 'Vous ne pouvez pas désactiver votre propre compte');
    const wasFullAdmin = isActive(target) && roleOf(target) === ACCOUNT_ROLES.ADMIN;
    const staysFullAdmin = !disabled && role === ACCOUNT_ROLES.ADMIN;
    if (wasFullAdmin && !staysFullAdmin && activeFullAdmins() <= 1) {
      throw new AccountRouteError(409, 'ClearDoc doit garder au moins un administrateur actif');
    }
    if (role === ACCOUNT_ROLES.STRUCTURE_ADMIN && finalStructures.length === 0) {
      throw new AccountRouteError(400, 'Choisissez au moins une structure pour un admin de structure');
    }

    const displayName = body.displayName === undefined ? target.display_name
      : (typeof body.displayName === 'string' && body.displayName.trim() ? body.displayName.trim().slice(0, 100) : null);
    const canGenerateVideos = body.canGenerateVideos === undefined ? target.can_generate_videos : (body.canGenerateVideos ? 1 : 0);

    db.transaction(() => {
      db.prepare('UPDATE admin_users SET role = ?, disabled = ?, display_name = ?, can_generate_videos = ? WHERE id = ?')
        .run(role, disabled ? 1 : 0, displayName, canGenerateVideos, target.id);
      if (structureIds !== undefined) setAccountStructures(db, target.id, structureIds);
      if (disabled && !target.disabled) closeSessions(target.id);
    })();
    res.json({ account: describe(byId(target.id)) });
  }));

  /** Nouveau mot de passe pour un autre compte : toutes ses sessions sont fermées. */
  router.post('/api/admin/accounts/:id/password', requireFullAdmin, handle(async (req, res) => {
    const target = byId(req.params.id);
    if (!target) throw new AccountRouteError(404, 'Compte introuvable');
    if (target.id === req.admin.id) {
      throw new AccountRouteError(409, 'Pour votre propre compte, passez par « Mon compte »');
    }
    const problem = passwordProblem(req.body?.password, target.username);
    if (problem) throw new AccountRouteError(400, problem);
    const hash = await hashPassword(req.body.password);
    db.transaction(() => {
      db.prepare('UPDATE admin_users SET password_hash = ?, password_changed_at = CURRENT_TIMESTAMP WHERE id = ?').run(hash, target.id);
      closeSessions(target.id);
    })();
    res.json({ ok: true });
  }));

  router.delete('/api/admin/accounts/:id', requireFullAdmin, handle((req, res) => {
    const target = byId(req.params.id);
    if (!target) throw new AccountRouteError(404, 'Compte introuvable');
    if (target.id === req.admin.id) throw new AccountRouteError(409, 'Vous ne pouvez pas supprimer votre propre compte');
    if (isActive(target) && roleOf(target) === ACCOUNT_ROLES.ADMIN && activeFullAdmins() <= 1) {
      throw new AccountRouteError(409, 'ClearDoc doit garder au moins un administrateur actif');
    }
    db.transaction(() => {
      sessions.closeAll(target.id);
      db.prepare('DELETE FROM admin_structures WHERE admin_id = ?').run(target.id);
      db.prepare('DELETE FROM admin_users WHERE id = ?').run(target.id);
    })();
    res.json({ ok: true, id: target.id });
  }));

  return router;
}
