/**
 * Vidéos des explications (comptes admin) :
 *
 *   GET    /api/admin/videos                       vidéos publiées
 *   GET    /api/admin/videos/pending               vidéo à valider, rendu en cours ?
 *   GET    /api/admin/videos/project?video=…       projet d'une vidéo, pour la modifier
 *   POST   /api/admin/videos/generate/:documentId  { look, script }               (SSE)
 *   POST   /api/admin/videos/remake/:documentId    { videoUrl, mode, look, scenes } (SSE)
 *   POST   /api/admin/videos/publish/:documentId   { videoUrl }
 *   POST   /api/admin/videos/discard               { videoUrl }
 *   DELETE /api/admin/videos/:documentId
 */
import express from 'express';
import { canGenerateVideos } from '../accounts.js';
import { resolveLook } from '../../services/videoLook.js';
import { videoName } from '../../services/videoProjects.js';

/** Flux d'avancement (server-sent events) ; la page peut être fermée, le travail continue. */
export function openSse(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const write = (payload) => { if (!res.destroyed) res.write(`data: ${JSON.stringify(payload)}\n\n`); };
  // Garde la connexion ouverte pendant un long silence : un proxy la couperait.
  const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': ping\n\n'); }, 15000);
  return { write, close: () => { clearInterval(heartbeat); res.end(); } };
}

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {(key: string) => string | null} o.getSetting
 * @param {ReturnType<import('../adminActions.js').createAdminActions>} o.actions
 * @param {ReturnType<import('../../services/videoMaker.js').createVideoMaker>} o.maker
 * @param {ReturnType<import('../../services/videoProjects.js').createVideoProjects>} o.projects
 * @param {import('express').RequestHandler} o.requireFullAdmin
 * @param {(res, err) => void} o.sendActionError
 */
export function createVideosRouter({ db, getSetting, actions, maker, projects, requireFullAdmin, sendActionError }) {
  const router = express.Router();
  const run = (fn) => (req, res) => { try { res.json(fn(req)); } catch (err) { sendActionError(res, err); } };
  const docRow = (id) => db.prepare('SELECT * FROM documents WHERE id = ?').get(id);

  router.get('/api/admin/videos', requireFullAdmin, run(() => ({ videos: actions.listVideos() })));

  router.get('/api/admin/videos/pending', requireFullAdmin, run(() => ({ pending: actions.getPendingVideo(), rendering: maker.busy() })));

  /** `project` null : vidéo créée avant que ClearDoc garde les projets ; elle se refait entièrement. */
  router.get('/api/admin/videos/project', requireFullAdmin, run((req) => {
    const project = projects.read(videoName(req.query.video));
    if (!project) return { project: null };
    return {
      project: {
        look: resolveLook(project.look, getSetting),
        scenes: project.scenes.map(({ audio, ...scene }, source) => ({ ...scene, source, seconds: audio ? Math.round(audio.seconds * 10) / 10 : null })),
      },
    };
  }));

  /** Une création ou une nouvelle version : avancement, puis la vidéo à valider. */
  const produce = (start) => async (req, res) => {
    const sse = openSse(res);
    try {
      // Restriction du compte (réglée depuis les utilisateurs de Kosmy Board).
      if (!canGenerateVideos(req.account)) throw new Error('Votre compte n’est pas autorisé à créer des vidéos.');
      const doc = docRow(req.params.documentId);
      if (!doc) throw new Error('Explication introuvable');
      const { videoUrl } = await start(req, doc, (step, message, progress) => sse.write({ step, message, progress }));
      // Jamais publiée d'elle-même : l'admin la valide après l'avoir regardée.
      actions.setPendingVideo({ documentId: doc.id, title: doc.title, videoUrl });
      sse.write({ step: 'done', message: 'Vidéo prête à valider', progress: 100, done: true, videoUrl });
    } catch (err) {
      sse.write({ error: err.message });
    } finally {
      sse.close();
    }
  };

  router.post('/api/admin/videos/generate/:documentId', requireFullAdmin, produce((req, doc, send) => {
    const { look, script } = req.body || {};
    return maker.create({ doc, look, script: Array.isArray(script) ? script : undefined, send });
  }));

  router.post('/api/admin/videos/remake/:documentId', requireFullAdmin, produce((req, doc, send) => {
    const { videoUrl, mode, look, scenes } = req.body || {};
    const name = videoName(videoUrl);
    const pending = actions.getPendingVideo();
    const own = name && [doc.video_url, pending?.documentId === doc.id && pending.videoUrl].some((url) => url && videoName(url) === name);
    if (!own) throw new Error('Cette vidéo n’est plus celle de l’explication : rechargez la page');
    return maker.remake({ doc, name, mode, look, scenes, send });
  }));

  router.post('/api/admin/videos/publish/:documentId', requireFullAdmin, run((req) => actions.publishVideo(req.params.documentId, req.body?.videoUrl)));
  router.post('/api/admin/videos/discard', requireFullAdmin, run((req) => actions.discardVideo(req.body?.videoUrl)));
  router.delete('/api/admin/videos/:documentId', requireFullAdmin, run((req) => actions.deleteVideo(req.params.documentId)));

  return router;
}
