/**
 * Routes des blocs « Informations » : lecture publique (contenu commun + celui de
 * la structure choisie si elle est ouverte au visiteur), écriture par les admins
 * de la structure (comptes `admin` pour les blocs communs).
 */
import express from 'express';
import { SESSION_COOKIE } from '../accounts.js';
import { adminScope } from '../structures.js';
import { BlockError } from '../infoBlocks.js';
import { ScheduleError } from '../schedule.js';

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {ReturnType<import('../infoBlocks.js').createInfoBlocks>} o.blocks
 * @param {object} o.sessions
 * @param {object} o.access  createStructureAccess(…)
 * @param {import('express').RequestHandler} o.requireAuth
 */
export function createInfoRouter({ db, blocks, sessions, access, requireAuth }) {
  const router = express.Router();
  const companyRow = (id) => (typeof id === 'string' && id ? db.prepare('SELECT * FROM companies WHERE id = ?').get(id) : null);
  const optionalScope = (req) => {
    const s = sessions.read(req.cookies?.[SESSION_COOKIE]);
    return s ? adminScope(db, s.account) : null;
  };
  const canManage = (req, structureId) => {
    const scope = (req.scope ||= adminScope(db, req.account));
    return structureId ? scope.has(structureId) : scope.full;
  };
  const fail = (res, err) => {
    if (err instanceof BlockError || err instanceof ScheduleError) return res.status(400).json({ error: err.message });
    console.error('[info-blocks]', err);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  };
  const forbidden = (res) => res.status(403).json({ error: 'Vous ne gérez pas ces informations' });

  router.get('/api/info-blocks', (req, res) => {
    try {
      const company = companyRow(req.query.structure);
      const locked = Boolean(company) && !access.canView(req, company, optionalScope(req));
      const ids = company && !locked ? [company.id] : [];
      // Les dates de programmation restent dans l'admin.
      const list = blocks.list(ids, { onlyVisible: true }).map(({ showFrom: _from, showUntil: _until, ...b }) => b);
      res.json({
        common: list.filter((b) => !b.structureId),
        own: list.filter((b) => b.structureId),
        nextChange: blocks.nextListChange(ids),
        ...(locked ? { locked: true } : {}),
      });
    } catch (err) { fail(res, err); }
  });

  router.get('/api/admin/info-blocks', requireAuth, (req, res) => {
    try {
      const scope = adminScope(db, req.account);
      const list = scope.full ? blocks.listAll() : blocks.list(scope.structureIds, { common: true });
      res.json({ blocks: list.map((b) => ({ ...b, editable: canManage(req, b.structureId) })) });
    } catch (err) { fail(res, err); }
  });

  router.post('/api/info-blocks', requireAuth, (req, res) => {
    try {
      const body = req.body || {};
      const structureId = body.structureId || null;
      if (!canManage(req, structureId)) return forbidden(res);
      res.status(201).json(blocks.create({ ...body, structureId }));
    } catch (err) { fail(res, err); }
  });

  router.patch('/api/info-blocks/:id', requireAuth, (req, res) => {
    try {
      const block = blocks.get(req.params.id);
      if (!block) return res.status(404).json({ error: 'Bloc introuvable' });
      if (!canManage(req, block.structureId)) return forbidden(res);
      res.json(blocks.update(block.id, req.body || {}));
    } catch (err) { fail(res, err); }
  });

  router.delete('/api/info-blocks/:id', requireAuth, (req, res) => {
    try {
      const block = blocks.get(req.params.id);
      if (!block) return res.status(404).json({ error: 'Bloc introuvable' });
      if (!canManage(req, block.structureId)) return forbidden(res);
      blocks.remove(block.id);
      res.json({ ok: true, id: block.id });
    } catch (err) { fail(res, err); }
  });

  router.post('/api/info-blocks/reorder', requireAuth, (req, res) => {
    try {
      const structureId = req.body?.structureId || null;
      if (!canManage(req, structureId)) return forbidden(res);
      blocks.reorder(structureId, req.body?.ids);
      res.json({ ok: true });
    } catch (err) { fail(res, err); }
  });

  return router;
}
