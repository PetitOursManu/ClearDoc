/**
 * Services d'IA des vidéos (comptes admin) : choix du service d'écriture et de voix,
 * essais, voix proposées, et texte d'une vidéo à relire avant de la créer.
 */
import express from 'express';
import { canGenerateVideos } from '../accounts.js';
import { VideoAiError, describeVideoAi, saveVideoAi } from '../videoAi.js';
import { writeVideoScript } from '../../services/videoGenerator.js';
import { resolveLook } from '../../services/videoLook.js';
import { isWav } from '../../services/audioDuration.js';

const SAMPLE = 'Bonjour ! Le net à payer, c’est la somme que vous recevez sur votre compte à la fin du mois.';

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {(key: string) => string | null} o.getSetting
 * @param {(key: string, value: string) => void} o.setSetting
 * @param {ReturnType<import('../videoAi.js').createVideoAi>} o.ai
 * @param {import('express').RequestHandler} o.requireFullAdmin
 */
export function createVideoAiRouter({ db, getSetting, setSetting, ai, requireFullAdmin }) {
  const router = express.Router();

  const run = (handler) => async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof VideoAiError) return res.status(err.status).json({ error: err.message });
      console.error('[video-ai]', err);
      res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  };

  /** Essais et textes consomment les crédits des services : même droit que la génération. */
  const mayGenerate = (req, res, next) => (canGenerateVideos(req.account)
    ? next()
    : res.status(403).json({ error: 'Votre compte n’est pas autorisé à générer des vidéos.' }));

  router.get('/api/admin/video-ai', requireFullAdmin, run((_req, res) => res.json(describeVideoAi(getSetting))));

  router.put('/api/admin/video-ai', requireFullAdmin, run((req, res) => res.json(saveVideoAi(req.body, { getSetting, setSetting }))));

  router.get('/api/admin/video-ai/voices', requireFullAdmin, run(async (req, res) => {
    res.json(await ai.listVoices(String(req.query.provider || '')));
  }));

  router.post('/api/admin/video-ai/test-text', requireFullAdmin, mayGenerate, run(async (_req, res) => {
    const started = Date.now();
    const text = await ai.writeText('Explique en une phrase simple et chaleureuse ce qu’est le net à payer. Réponds seulement avec cette phrase.', { maxTokens: 300 });
    res.json({ text: text.slice(0, 600), ms: Date.now() - started });
  }));

  router.post('/api/admin/video-ai/test-voice', requireFullAdmin, mayGenerate, run(async (_req, res) => {
    const { audio } = await ai.speak(SAMPLE);
    res.set('Content-Type', isWav(audio) ? 'audio/wav' : 'audio/mpeg').set('Cache-Control', 'no-store').send(audio);
  }));

  router.post('/api/admin/videos/script/:documentId', requireFullAdmin, mayGenerate, run(async (req, res) => {
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.documentId);
    if (!doc) return res.status(404).json({ error: 'Explication introuvable' });
    try {
      res.json({ scenes: await writeVideoScript({ doc, ai, engine: resolveLook(req.body, getSetting).engine }) });
    } catch (err) {
      // Réponse de l'IA inutilisable : le message est fait pour l'admin.
      throw err instanceof VideoAiError ? err : new VideoAiError(err.message, 502);
    }
  }));

  return router;
}
