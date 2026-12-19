/**
 * Services d'IA des vidéos : un pour écrire le texte, un pour la voix. L'admin peut en
 * préparer plusieurs (chacun garde sa clé, son modèle, sa voix) et passer de l'un à l'autre.
 *
 * Réglages : JSON dans `settings` (clé VIDEO_AI), clés d'API à part, en écriture seule.
 * Les anciens réglages (AI_API_KEY, AI_API_BASE_URL, AI_MODEL, ELEVENLABS_*) restent ceux de
 * leur service : ils peuvent venir des variables d'environnement ou de Kosmy Board.
 */
import { PROVIDERS, AgentError, callModel, cleanBaseUrl, isWebModel } from './agent.js';
import { wordsFromAlignment } from '../services/videoStudio.js';
import { audioSeconds } from '../services/audioDuration.js';
import { FAL_MODELS, falInput, falWords, isFalModel, readFalModel } from './falVoice.js';

const SETTINGS_KEY = 'VIDEO_AI';
const CATALOG_TTL = 60 * 60 * 1000;
/** Fiches publiques des modèles de Fal (l'adresse des appels est celle du service). */
const FAL_CATALOG = 'https://api.fal.ai/v1/models';
/** Fiches complètes rendues au plus par demande. */
const FAL_PAGE = 10;

export class VideoAiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Services pour écrire le texte : les mêmes que ceux de Cleary. */
export const TEXT_PROVIDERS = PROVIDERS;

const OPENAI_VOICES = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];

/**
 * Services de voix. `timed` : donne l'instant de chaque mot (sous-titres exacts).
 * `voiceOfModel` : la voix par défaut n'existe que pour le modèle par défaut.
 */
export const VOICE_PROVIDERS = {
  elevenlabs: {
    label: 'ElevenLabs', baseUrl: 'https://api.elevenlabs.io/v1', timed: true,
    model: 'eleven_multilingual_v2', voice: 'O31r762Gb3WFygrEOGh0',
    models: ['eleven_multilingual_v2', 'eleven_v4', 'eleven_v4_turbo', 'eleven_v3', 'eleven_turbo_v2_5', 'eleven_flash_v2_5'],
  },
  openrouter: {
    label: 'OpenRouter (Voxtral, Gemini, ElevenLabs…)', baseUrl: 'https://openrouter.ai/api/v1',
    model: 'mistralai/voxtral-mini-tts-3-0', voice: 'fr_marie_neutral',
  },
  fal: {
    label: 'Fal.ai (Inworld, ElevenLabs, Gemini, MiniMax…)', baseUrl: 'https://fal.run',
    model: 'fal-ai/inworld-tts', voice: 'Hélène (fr)', voiceOfModel: true,
  },
  mistral: { label: 'Mistral AI (Voxtral)', baseUrl: 'https://api.mistral.ai/v1', model: 'voxtral-mini-tts-2603', voice: '', models: ['voxtral-mini-tts-2603'] },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini-tts', voice: 'marin', models: ['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd'] },
  custom: { label: 'Autre service compatible OpenAI', baseUrl: '', model: '', voice: '', noKey: true },
};

const KINDS = { text: { providers: TEXT_PROVIDERS, fallback: 'deepseek' }, voice: { providers: VOICE_PROVIDERS, fallback: 'elevenlabs' } };
/** Services dont l'adresse se règle ; celle des autres est fixe. */
const OWN_ADDRESS = ['custom', 'ollama'];
const trimUrl = (v) => String(v || '').trim().replace(/\/+$/, '');
const clean = (v, max = 160) => String(v ?? '').trim().slice(0, max);

/** Service auquel se rapportent les anciens réglages AI_*. */
function legacyTextProvider(getSetting) {
  const base = trimUrl(getSetting('AI_API_BASE_URL'));
  if (!base) return 'deepseek';
  return Object.keys(TEXT_PROVIDERS).find((id) => TEXT_PROVIDERS[id].baseUrl === base) || 'custom';
}

/** Noms des réglages d'un service : anciens noms s'ils lui appartiennent, sinon les siens. */
function settingNames(getSetting, kind, provider) {
  if (kind === 'voice' && provider === 'elevenlabs') return { key: 'ELEVENLABS_API_KEY', voice: 'ELEVENLABS_VOICE_ID' };
  if (kind === 'text' && provider === legacyTextProvider(getSetting)) {
    return { key: 'AI_API_KEY', model: 'AI_MODEL', ...(provider === 'custom' ? { baseUrl: 'AI_API_BASE_URL' } : {}) };
  }
  return { key: `VIDEO_${kind.toUpperCase()}_KEY_${provider.toUpperCase()}` };
}

function readStored(getSetting) {
  try {
    const v = JSON.parse(getSetting(SETTINGS_KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** Réglages effectifs d'un service (valeurs par défaut comprises). */
function resolve(getSetting, kind, provider, stored = readStored(getSetting)) {
  const p = KINDS[kind].providers[provider];
  const own = stored[kind]?.options?.[provider] || {};
  const names = settingNames(getSetting, kind, provider);
  const value = (field) => clean((names[field] && getSetting(names[field])) || own[field] || '', field === 'baseUrl' ? 300 : 160);
  const model = value('model') || p.model;
  return {
    provider,
    key: getSetting(names.key) || '',
    keyName: names.key,
    noKey: Boolean(p.noKey),
    model,
    baseUrl: OWN_ADDRESS.includes(provider) ? trimUrl(value('baseUrl') || p.baseUrl) : p.baseUrl,
    ...(kind === 'voice' ? { voice: value('voice') || (p.voiceOfModel && model !== p.model ? '' : p.voice) } : {}),
  };
}

const currentProvider = (getSetting, kind, stored = readStored(getSetting)) => {
  const chosen = stored[kind]?.provider;
  if (KINDS[kind].providers[chosen]) return chosen;
  return kind === 'text' ? legacyTextProvider(getSetting) : KINDS[kind].fallback;
};

const isReady = (c) => Boolean(c.baseUrl && c.model && (c.noKey || c.key));
const mask = (v) => (v ? `***${v.slice(-4)}` : '');

/** Vue de l'admin : chaque service avec ses réglages, jamais une clé en clair. */
export function describeVideoAi(getSetting, env = process.env) {
  const stored = readStored(getSetting);
  const view = (kind) => {
    const provider = currentProvider(getSetting, kind, stored);
    return {
      provider,
      ready: isReady(resolve(getSetting, kind, provider, stored)),
      providers: Object.fromEntries(Object.entries(KINDS[kind].providers).map(([id, p]) => {
        const c = resolve(getSetting, kind, id, stored);
        return [id, {
          label: p.label, key: mask(c.key), keyFromEnv: Boolean(env[c.keyName]), noKey: c.noKey, ready: isReady(c),
          model: c.model, defaultModel: p.model, ownAddress: OWN_ADDRESS.includes(id), baseUrl: c.baseUrl,
          ...(kind === 'voice' ? { voice: c.voice, defaultVoice: p.voice, timed: Boolean(p.timed) } : {}),
        }];
      })),
    };
  };
  return { text: view('text'), voice: view('voice') };
}

/**
 * Enregistre le service choisi et ses réglages. `input` : { text?, voice? }, chacun avec
 * { provider, model, baseUrl, voice, key }. Une clé vide ou masquée reste inchangée.
 */
export function saveVideoAi(input, { getSetting, setSetting }) {
  const stored = readStored(getSetting);
  const writes = [];
  for (const kind of ['text', 'voice']) {
    const change = input?.[kind];
    if (!change || typeof change !== 'object') continue;
    const { provider } = change;
    if (typeof provider !== 'string' || !Object.hasOwn(KINDS[kind].providers, provider)) throw new VideoAiError('Service inconnu');
    const names = settingNames(getSetting, kind, provider);
    const options = { ...(stored[kind]?.options?.[provider] || {}) };
    const put = (field, value) => {
      // Une valeur vide ne peut pas s'écrire sous l'ancien nom : la valeur par défaut prend le relais.
      if (names[field]) writes.push([names[field], value]);
      else options[field] = value;
    };
    if (change.model !== undefined) {
      const model = clean(change.model);
      if (kind === 'text' && isWebModel(model)) throw new VideoAiError('Ce modèle cherche sur le web : le texte doit venir des explications de ClearDoc');
      put('model', model);
    }
    if (kind === 'voice' && change.voice !== undefined) put('voice', clean(change.voice));
    if (OWN_ADDRESS.includes(provider) && change.baseUrl !== undefined) {
      try { put('baseUrl', cleanBaseUrl(change.baseUrl, { allowHttpLocal: provider === 'ollama' })); } catch (err) { throw new VideoAiError(err.message); }
    }
    if (typeof change.key === 'string' && change.key.trim() && !change.key.startsWith('***')) writes.push([names.key, change.key.trim()]);
    stored[kind] = { provider, options: { ...(stored[kind]?.options || {}), [provider]: options } };
  }
  for (const [key, value] of writes) setSetting(key, value);
  setSetting(SETTINGS_KEY, JSON.stringify(stored));
  return describeVideoAi(getSetting);
}

/* ============================================================
 * Appels
 * ============================================================ */

async function refuse(res, label) {
  const raw = await res.text().catch(() => '');
  let detail = raw;
  try {
    const j = JSON.parse(raw);
    // Fal : une liste d'erreurs, chacune avec le champ en cause.
    if (Array.isArray(j?.detail)) detail = j.detail.map((d) => [d?.loc?.at(-1), d?.msg].filter(Boolean).join(' : ')).join(' ; ') || raw;
    else detail = j?.error?.message || j?.detail?.message || j?.message || j?.detail || j?.error || raw;
  } catch { /* texte brut */ }
  return new VideoAiError(`${label} a refusé (${res.status}) : ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300)}${res.status === 401 ? ' (vérifiez la clé)' : ''}`, 502);
}

/**
 * @param {object} o
 * @param {(key: string) => string | null} o.getSetting
 * @param {typeof fetch} [o.fetchImpl]
 * @param {number} [o.retryDelay]  attente avant le nouvel essai demandé par Fal (ms)
 */
export function createVideoAi({ getSetting, fetchImpl = fetch, now = Date.now, retryDelay = 2000 }) {
  let catalog = null;

  async function call(url, options, label, timeoutMs = 90000) {
    let res;
    try {
      res = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new VideoAiError(err?.name === 'TimeoutError' ? `${label} ne répond pas` : `${label} est injoignable`, 502);
    }
    return res;
  }

  const config = (kind) => {
    const c = resolve(getSetting, kind, currentProvider(getSetting, kind));
    if (!isReady(c)) {
      const what = kind === 'text' ? 'd’écriture' : 'de voix';
      throw new VideoAiError(`Le service ${what} n’est pas réglé : ajoutez sa clé dans « IA et voix »`);
    }
    return c;
  };

  /** Texte écrit par l'IA choisie. */
  async function writeText(prompt, { temperature = 0.6, maxTokens = 3000 } = {}) {
    const c = config('text');
    try {
      return await callModel({
        settings: {
          name: 'ClearDoc', provider: c.provider, baseUrl: c.baseUrl, model: c.model, temperature, maxTokens,
          // OpenRouter sait couper la réflexion ; ailleurs, on laisse de la place à un modèle qui réfléchirait.
          thinking: c.provider !== 'openrouter',
        },
        apiKey: c.key,
        system: 'Tu écris des vidéos pédagogiques sur la fiche de paie, uniquement à partir du texte fourni. Tu réponds exactement dans le format demandé.',
        messages: [{ role: 'user', content: prompt }],
        fetchImpl,
        timeoutMs: 120000,
      });
    } catch (err) {
      if (err instanceof AgentError) throw new VideoAiError(err.message, err.status);
      throw err;
    }
  }

  async function elevenLabs(c, text) {
    const expressive = /^eleven_v[34]/.test(c.model);
    const options = {
      method: 'POST',
      headers: { 'xi-api-key': c.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        model_id: c.model,
        voice_settings: expressive ? { stability: 0.5 } : { stability: 0.5, similarity_boost: 0.75, style: 0.3, use_speaker_boost: true },
      }),
    };
    const url = `${c.baseUrl}/text-to-speech/${encodeURIComponent(c.voice)}`;
    const timed = await call(`${url}/with-timestamps`, options, 'ElevenLabs');
    if (timed.ok) {
      const data = await timed.json();
      const words = wordsFromAlignment(data.alignment || data.normalized_alignment);
      return { audio: Buffer.from(String(data.audio_base64 || ''), 'base64'), words: words.length ? words : null };
    }
    // Repli : voix sans horodatage, les mots seront répartis à l'estime.
    const plain = await call(url, options, 'ElevenLabs');
    if (!plain.ok) throw await refuse(plain, 'ElevenLabs');
    return { audio: Buffer.from(await plain.arrayBuffer()), words: null };
  }

  /** Format « OpenAI » (/audio/speech) : OpenRouter, OpenAI, Mistral et services compatibles. */
  async function openAiSpeech(c, text) {
    const label = VOICE_PROVIDERS[c.provider].label;
    let { voice } = c;
    // Mistral n'a pas de voix par défaut : la première voix française de sa liste.
    if (!voice && c.provider === 'mistral') voice = (await listVoices('mistral')).models[0]?.voices[0]?.id || '';
    let format = 'mp3';
    if (c.provider === 'openrouter') {
      const formats = (await speechCatalog().catch(() => [])).find((m) => m.id === c.model)?.formats;
      if (formats && !formats.includes('mp3')) format = 'wav';
    }
    const res = await call(`${c.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(c.key ? { Authorization: `Bearer ${c.key}` } : {}), ...(c.provider === 'openrouter' ? { 'X-Title': 'ClearDoc' } : {}) },
      body: JSON.stringify({
        model: c.model,
        input: text,
        ...(voice ? { [c.provider === 'mistral' ? 'voice_id' : 'voice']: voice } : {}),
        response_format: format,
        ...(c.provider === 'openai' && /^gpt-/.test(c.model) ? { instructions: 'Voix chaleureuse et posée, en français de France, au rythme d’une explication.' } : {}),
      }),
    }, label);
    if (!res.ok) throw await refuse(res, label);
    if (/json/.test(res.headers?.get?.('content-type') || '')) {
      const data = await res.json();
      if (typeof data?.audio_data !== 'string') throw new VideoAiError(`${label} n’a pas renvoyé de son`, 502);
      return { audio: Buffer.from(data.audio_data, 'base64'), words: null };
    }
    return { audio: Buffer.from(await res.arrayBuffer()), words: null };
  }

  const falModels = new Map();

  /** Fiches de ces modèles de Fal (publiques, gardées une heure) ; un modèle inconnu est absent. */
  async function readFalModels(ids) {
    const fresh = (id) => falModels.has(id) && now() - falModels.get(id).at < CATALOG_TTL;
    const read = async (list) => {
      const query = list.map((id) => `endpoint_id=${encodeURIComponent(id)}`).join('&');
      const res = await call(`${FAL_CATALOG}?${query}&expand=openapi-3.0`, {}, 'Fal.ai', 20000);
      if (res.status === 404) return false;
      if (!res.ok) throw await refuse(res, 'Fal.ai');
      for (const entry of (await res.json())?.models || []) falModels.set(entry.endpoint_id, { at: now(), model: readFalModel(entry) });
      return true;
    };
    const wanted = ids.filter((id) => !fresh(id));
    const groups = [];
    for (let i = 0; i < wanted.length; i += FAL_PAGE) groups.push(wanted.slice(i, i + FAL_PAGE));
    await Promise.all(groups.map(async (group) => {
      // Un seul modèle retiré par Fal fait refuser toute la demande : on les relit alors un par un.
      if (!(await read(group)) && group.length > 1) await Promise.all(group.map((id) => read([id])));
    }));
    return ids.map((id) => falModels.get(id)?.model).filter(Boolean);
  }

  /** Fal.ai : le modèle rend l'adresse d'un fichier, à télécharger ensuite. */
  async function falSpeech(c, text) {
    if (!isFalModel(c.model)) throw new VideoAiError('Modèle de Fal.ai invalide : attendu « éditeur/modèle », par exemple fal-ai/inworld-tts');
    const [model] = await readFalModels([c.model]);
    if (!model) throw new VideoAiError(`Fal.ai n’a pas de modèle de voix « ${c.model} »`);
    const { body, missing, maxLength } = falInput(model, { text, voice: c.voice || model.defaultVoice });
    if (missing.length) throw new VideoAiError(`Le modèle ${model.label} ne lit pas un simple texte (il demande aussi : ${missing.join(', ')}). Choisissez-en un autre.`);
    if (text.length > maxLength) throw new VideoAiError(`Le modèle ${model.label} lit ${maxLength} caractères au plus à la fois : raccourcissez la scène ou choisissez un autre modèle`);
    const send = () => call(`${c.baseUrl}/${c.model}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${c.key}`,
        // Ni le texte ni le son ne restent chez Fal : l'explication peut être réservée à une structure.
        'X-Fal-Store-IO': '0',
        'X-Fal-Object-Lifecycle-Preference': '{"expiration_duration_seconds":3600}',
      },
      body: JSON.stringify(body),
    }, 'Fal.ai');
    let res = await send();
    // Fal signale lui-même une panne passagère (serveur qui démarre, trop de demandes) : un seul nouvel essai.
    if (!res.ok && res.headers?.get?.('x-fal-needs-retry') === '1') {
      await new Promise((r) => setTimeout(r, retryDelay));
      res = await send();
    }
    if (!res.ok) throw await refuse(res, 'Fal.ai');
    const data = await res.json().catch(() => null);
    const url = String(data?.audio?.url || '');
    let audio;
    if (/^data:audio\/[^,]*;base64,/.test(url)) audio = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    else {
      if (!/^https:\/\//.test(url)) throw new VideoAiError('Fal.ai n’a pas renvoyé de son', 502);
      // Sans la clé : le fichier est sur un autre serveur.
      const file = await call(url, {}, 'Fal.ai');
      if (!file.ok) throw await refuse(file, 'Fal.ai');
      audio = Buffer.from(await file.arrayBuffer());
    }
    if (audio.length && !audioSeconds(audio)) throw new VideoAiError(`Le modèle ${model.label} a renvoyé un son dans un format non géré (MP3 ou WAV attendu)`, 502);
    return { audio, words: falWords(data.timestamps) };
  }

  /** Voix d'un texte : { audio, words } ; `words` est null si le service ne donne pas les instants. */
  async function speak(text) {
    const c = config('voice');
    const speech = { elevenlabs: elevenLabs, fal: falSpeech }[c.provider] || openAiSpeech;
    const out = await speech(c, text);
    if (!out.audio.length) throw new VideoAiError(`${VOICE_PROVIDERS[c.provider].label} a renvoyé un son vide`, 502);
    return out;
  }

  /** Modèles de voix d'OpenRouter utilisables ici (liste publique, gardée une heure). */
  async function speechCatalog() {
    if (catalog && now() - catalog.at < CATALOG_TTL) return catalog.models;
    const res = await call(`${VOICE_PROVIDERS.openrouter.baseUrl}/audio/speech/models`, {}, 'OpenRouter', 20000);
    if (!res.ok) throw await refuse(res, 'OpenRouter');
    const models = ((await res.json())?.data || []).map((m) => {
      const params = (m.output_modalities || []).find((x) => x?.type === 'speech')?.supported_parameters || {};
      return { id: String(m.id), label: String(m.name || m.id), formats: params.response_format?.values || ['mp3'], voices: (params.voice?.values || []).map(String) };
    }).filter((m) => m.formats.includes('mp3') || m.formats.includes('wav'));
    catalog = { at: now(), models };
    return models;
  }

  const isFrench = (v) => /(^|[-_])fr([-_]|$)/i.test(v || '');
  /** Voix françaises d'abord, et parmi elles une voix posée plutôt que « sad » ou « angry ». */
  const rank = (v) => (v.french ? 2 : 0) + (/neutral/i.test(`${v.id} ${v.label}`) ? 1 : 0);
  const frenchFirst = (list) => [...list].sort((a, b) => rank(b) - rank(a));

  /** Modèles et voix proposés pour un service : { models: [{ id, label, voices }] }. */
  async function listVoices(provider) {
    if (!Object.hasOwn(VOICE_PROVIDERS, provider)) throw new VideoAiError('Service inconnu');
    const p = VOICE_PROVIDERS[provider];
    if (provider === 'openrouter') {
      const models = (await speechCatalog()).map((m) => ({
        id: m.id, label: m.label, voices: frenchFirst(m.voices.map((v) => ({ id: v, label: v, french: isFrench(v) }))),
      }));
      return { models: models.sort((a, b) => Number(b.voices[0]?.french || false) - Number(a.voices[0]?.french || false)) };
    }
    if (provider === 'fal') {
      // Un modèle choisi à la main est proposé aussi, avec ses voix.
      const own = resolve(getSetting, 'voice', 'fal').model;
      const ids = [...new Set([...FAL_MODELS, ...(isFalModel(own) ? [own] : [])])];
      return { models: (await readFalModels(ids)).filter((m) => m.active || m.id === own).map((m) => ({ id: m.id, label: m.label, voices: frenchFirst(m.voices) })) };
    }
    const withVoices = (voices) => ({ models: (p.models || []).map((id) => ({ id, label: id, voices })) });
    if (provider === 'openai') return withVoices(OPENAI_VOICES.map((id) => ({ id, label: id, french: false })));
    const c = resolve(getSetting, 'voice', provider);
    if (!c.key || provider === 'custom') return withVoices([]);
    if (provider === 'elevenlabs') {
      const res = await call(`${c.baseUrl}/voices`, { headers: { 'xi-api-key': c.key } }, 'ElevenLabs', 20000);
      if (!res.ok) throw await refuse(res, 'ElevenLabs');
      return withVoices(frenchFirst(((await res.json())?.voices || []).map((v) => ({
        id: String(v.voice_id), label: [v.name, v.labels?.gender, v.labels?.accent].filter(Boolean).join(' · '), french: /^(fr|french)/i.test(v.labels?.language || v.labels?.accent || ''),
      }))));
    }
    const res = await call(`${c.baseUrl}/audio/voices?limit=100`, { headers: { Authorization: `Bearer ${c.key}` } }, 'Mistral AI', 20000);
    if (!res.ok) throw await refuse(res, 'Mistral AI');
    const data = await res.json();
    return withVoices(frenchFirst((data?.items || data?.data || data?.voices || []).map((v) => {
      const id = String(v.id || v.voice_id || v.slug);
      return { id, label: String(v.name || v.slug || id), french: isFrench(v.slug) || (v.languages || []).some((l) => /^fr/i.test(l)) };
    })));
  }

  const ready = () => ({ text: isReady(resolve(getSetting, 'text', currentProvider(getSetting, 'text'))), voice: isReady(resolve(getSetting, 'voice', currentProvider(getSetting, 'voice'))) });

  return { writeText, speak, listVoices, ready };
}
