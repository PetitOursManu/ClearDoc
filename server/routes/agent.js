/**
 * Routes de Cleary.
 *
 *   GET  /api/agent/config         ce que l'interface doit savoir (activé, nom, accueil, dictée, sprites)
 *   POST /api/agent/chat           { message, history, structureId, page } → { answer, mood, sources }
 *   POST /api/agent/transcribe     dictée vocale (champ « audio »)
 *   GET / PUT /api/admin/agent     réglages (comptes admin ; clés masquées, en écriture seule)
 *   POST /api/admin/agent/test     essai avec une vraie question
 */
import express from 'express';
import multer from 'multer';
import { SESSION_COOKIE } from '../accounts.js';
import { adminScope } from '../structures.js';
import {
  AGENT_KEY, AGENT_STT_KEY, AgentError, PROVIDERS, STT_PROVIDERS, UNKNOWN, agentReady, callModel, collectCorpus,
  contextMessage, describePage, effectiveChat, effectiveStt, isCited, pointsToPage, readAgentSettings, retrieve, saveAgentSettings,
  systemPrompt, tokens, transcribe,
} from '../agent.js';
import { createCounter, visitorId } from '../visitor.js';
import { readSiteSettings } from './admin.js';

export const UNKNOWN_ANSWER = 'Je ne trouve pas la réponse dans les informations de ClearDoc. Essayez avec d’autres mots, ou regardez la liste des explications. Pour une question sur votre situation personnelle, adressez-vous au service paie de votre structure.';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Une adresse IP peut être celle de tout un établissement : limite par heure multipliée. */
export const IP_FACTOR = 10;

/**
 * @param {object} o
 * @param {import('better-sqlite3').Database} o.db
 * @param {(key: string) => string | null} o.getSetting
 * @param {(key: string, value: string) => void} o.setSetting
 * @param {object} o.sessions
 * @param {object} o.access
 * @param {import('express').RequestHandler} o.requireFullAdmin
 * @param {boolean} [o.secure]  cookie Secure même sans HTTPS détecté (production)
 * @param {typeof fetch} [o.fetchImpl]
 * @param {() => number} [o.now]
 */
export function createAgentRouter({ db, getSetting, setSetting, sessions, access, requireFullAdmin, secure = process.env.NODE_ENV === 'production', fetchImpl = fetch, now = Date.now }) {
  const router = express.Router();
  const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, /^audio\//.test(file.mimetype) || /^video\/webm/.test(file.mimetype)),
  });

  const companyRow = (id) => (typeof id === 'string' && id ? db.prepare('SELECT * FROM companies WHERE id = ?').get(id) : null);
  const optionalScope = (req) => {
    const s = sessions.read(req.cookies?.[SESSION_COOKIE]);
    return s ? adminScope(db, s.account) : null;
  };
  const available = () => {
    const settings = readAgentSettings(db);
    return { settings, ok: agentReady(settings, getSetting) && readSiteSettings(db).showAgent };
  };
  const fail = (res, err, { visitor = false } = {}) => {
    if (err instanceof AgentError) return res.status(err.status).json({ error: visitor ? err.publicMessage : err.message });
    console.error('[agent]', err);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  };

  const counter = createCounter(db, now);

  /** Compte une demande ; true si la limite de cette période est déjà atteinte. */
  function overLimit(key, max, windowMs) {
    if (counter.reached(key, max, windowMs)) return true;
    counter.add(key, max, windowMs);
    return false;
  }

  /**
   * Limite par heure : par navigateur, et bien plus haute par adresse IP (partagée au
   * travail). Une demande refusée ne compte pas : elle n'use pas la part des collègues.
   */
  function tooManyQuestions(req, res, perHour) {
    const limits = [
      [`agent:v:${visitorId(req, res, { secure })}`, perHour],
      [`agent:ip:${req.ip}`, perHour * IP_FACTOR],
    ];
    if (limits.some(([key, max]) => counter.reached(key, max, HOUR))) return true;
    for (const [key, max] of limits) counter.add(key, max, HOUR);
    return false;
  }

  /** Historique nettoyé : 6 derniers messages, rôles alternés, commençant par la personne. */
  function cleanHistory(raw) {
    const list = (Array.isArray(raw) ? raw : []).slice(-6)
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));
    const out = [];
    for (const m of list) {
      if (!out.length && m.role !== 'user') continue;
      if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += `\n${m.content}`;
      else out.push(m);
    }
    if (out.length && out[out.length - 1].role === 'user') out.pop();
    return out;
  }

  /**
   * Question → réponse, avec les seuls extraits visibles par ce visiteur.
   * `page` : la page ouverte devant lui ({ kind, id }), `canView` ses droits sur une structure.
   */
  async function answer({ settings, message, history, structureIds, structureName, page = null, canView = () => false }) {
    const lastUser = [...history].reverse().find((m) => m.role === 'user')?.content || '';
    const corpus = collectCorpus(db, { structureIds });
    let snippets = retrieve(corpus, message);
    // Relance sans mot utile (« et ça ? », « pourquoi ? ») : on reprend la question précédente.
    // Une nouvelle question hors sujet, elle, ne récupère jamais le contexte d'avant.
    if (!snippets.length && lastUser && tokens(message).length === 0) snippets = retrieve(corpus, `${lastUser} ${message}`);
    const open = describePage(db, page, { corpus, canView, site: readSiteSettings(db) });
    const aboutPage = Boolean(open) && pointsToPage(message);
    const found = snippets;
    if (open?.extract && (open.always || aboutPage)) {
      snippets = [open.extract, ...found.filter((s) => s.url !== open.extract.url || s.kind !== open.extract.kind)];
    }
    if (!snippets.length) return { answer: UNKNOWN_ANSWER, mood: 'confused', sources: [], called: false };
    const text = await callModel({
      settings,
      apiKey: getSetting(AGENT_KEY) || '',
      system: systemPrompt(settings.name, structureName, open?.label),
      messages: [...history, { role: 'user', content: contextMessage(snippets, message) }],
      fetchImpl,
    });
    if (!text || text.replace(/[^A-Za-z]/g, '').toUpperCase().startsWith(UNKNOWN)) {
      return { answer: UNKNOWN_ANSWER, mood: 'confused', sources: [], called: true };
    }
    const sources = [];
    // Question sur la page ouverte : seulement les explications que la réponse cite.
    // Un lien vers la page déjà ouverte ne sert à rien.
    const candidates = aboutPage ? [...open.related, ...found].filter((s) => isCited(s.title, text)) : found;
    for (const s of candidates) {
      if (sources.length === 3) break;
      if (s.url !== open?.extract?.url && !sources.some((x) => x.url === s.url)) sources.push({ title: s.title, url: s.url, kind: s.kind });
    }
    return { answer: text.slice(0, 3000), mood: 'talk', sources, called: true };
  }

  router.get('/api/agent/config', (_req, res) => {
    const { settings, ok } = available();
    res.json({
      enabled: ok,
      name: settings.name,
      welcome: settings.welcome,
      stt: ok && settings.sttEnabled && Boolean(getSetting(AGENT_STT_KEY)),
      sprites: settings.sprites,
    });
  });

  router.post('/api/agent/chat', async (req, res) => {
    try {
      const { settings, ok } = available();
      if (!ok) return res.status(503).json({ error: `${settings.name} n’est pas disponible pour le moment.` });
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!message) return res.status(400).json({ error: 'Écrivez votre question' });
      if (message.length > 500) return res.status(400).json({ error: 'Question trop longue (500 caractères au plus)' });
      if (tooManyQuestions(req, res, settings.perHour)) {
        return res.status(429).json({ error: 'Vous avez posé beaucoup de questions : réessayez dans une heure.' });
      }
      if (overLimit(`agent:day:${new Date(now()).toISOString().slice(0, 10)}`, settings.perDay, DAY)) {
        return res.status(429).json({ error: `${settings.name} a beaucoup travaillé aujourd’hui : réessayez demain.` });
      }
      const company = companyRow(req.body?.structureId);
      const scope = optionalScope(req);
      const visible = company && access.canView(req, company, scope);
      const result = await answer({
        settings,
        message,
        history: cleanHistory(req.body?.history),
        structureIds: visible ? [company.id] : [],
        structureName: visible ? company.name : null,
        page: req.body?.page,
        canView: (id) => { const c = companyRow(id); return Boolean(c) && access.canView(req, c, scope); },
      });
      res.json({ answer: result.answer, mood: result.mood, sources: result.sources });
    } catch (err) { fail(res, err, { visitor: true }); }
  });

  router.post('/api/agent/transcribe', (req, res) => {
    const { settings, ok } = available();
    if (!ok || !settings.sttEnabled || !getSetting(AGENT_STT_KEY)) return res.status(503).json({ error: 'La dictée n’est pas disponible' });
    audioUpload.single('audio')(req, res, async (uploadErr) => {
      try {
        if (uploadErr) return res.status(400).json({ error: uploadErr.code === 'LIMIT_FILE_SIZE' ? 'Enregistrement trop long' : 'Enregistrement refusé' });
        if (!req.file) return res.status(400).json({ error: 'Aucun enregistrement reçu' });
        if (tooManyQuestions(req, res, settings.perHour)) {
          return res.status(429).json({ error: 'Vous avez posé beaucoup de questions : réessayez dans une heure.' });
        }
        const text = await transcribe({ settings, apiKey: getSetting(AGENT_STT_KEY), audio: req.file.buffer, mimetype: req.file.mimetype, fetchImpl });
        res.json({ text });
      } catch (err) { fail(res, err); }
    });
  });

  /* ---------- Admin ---------- */

  const mask = (v) => (v ? `***${v.slice(-4)}` : '');

  router.get('/api/admin/agent', requireFullAdmin, (_req, res) => {
    const settings = readAgentSettings(db);
    res.json({
      settings,
      apiKey: mask(getSetting(AGENT_KEY)),
      sttApiKey: mask(getSetting(AGENT_STT_KEY)),
      ready: agentReady(settings, getSetting),
      effective: { chat: effectiveChat(settings), stt: effectiveStt(settings) },
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, p]) => [k, { label: p.label, baseUrl: p.baseUrl, model: p.model, noKey: Boolean(p.noKey) }])),
      sttProviders: STT_PROVIDERS,
    });
  });

  router.put('/api/admin/agent', requireFullAdmin, (req, res) => {
    try {
      const settings = saveAgentSettings(db, req.body || {}, setSetting);
      res.json({ settings, ready: agentReady(settings, getSetting), apiKey: mask(getSetting(AGENT_KEY)), sttApiKey: mask(getSetting(AGENT_STT_KEY)) });
    } catch (err) { fail(res, err); }
  });

  router.post('/api/admin/agent/test', requireFullAdmin, async (req, res) => {
    try {
      const settings = { ...readAgentSettings(db), enabled: true };
      if (!agentReady(settings, getSetting)) return res.status(400).json({ error: 'Choisissez un fournisseur, un modèle et une clé d’API, puis enregistrez.' });
      const question = typeof req.body?.question === 'string' && req.body.question.trim() ? req.body.question.trim().slice(0, 500) : 'Qu’est-ce que le salaire de base ?';
      const started = now();
      const result = await answer({ settings, message: question, history: [], structureIds: [], structureName: null });
      res.json({ question, ...result, ms: now() - started, model: effectiveChat(settings).model });
    } catch (err) { fail(res, err); }
  });

  return router;
}
