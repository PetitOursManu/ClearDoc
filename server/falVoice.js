/**
 * Voix de Fal.ai.
 *
 * Fal réunit les modèles de plusieurs éditeurs, et chacun garde ses propres champs : le
 * texte s'appelle « text » ici, « prompt » là, la voix est parfois rangée dans un objet…
 * Fal publie la description (OpenAPI) de chaque modèle : on la lit pour remplir les bons
 * champs et proposer les bonnes voix, sans liste à tenir à jour ici.
 *
 * Ce fichier ne fait aucun appel : voir `falSpeech` dans videoAi.js.
 */
import { wordsFromAlignment } from '../services/videoStudio.js';

/** Modèles proposés : ils parlent français et lisent au moins 1 200 caractères (une scène). */
export const FAL_MODELS = [
  'fal-ai/inworld-tts',
  'fal-ai/kokoro/french',
  'elevenlabs/tts/eleven-v4',
  'elevenlabs/tts/eleven-v4-turbo',
  'fal-ai/elevenlabs/tts/eleven-v3',
  'fal-ai/elevenlabs/tts/multilingual-v2',
  'fal-ai/elevenlabs/tts/turbo-v2.5',
  'google/gemini-3.8-flash-tts',
  'fal-ai/gemini-tts',
  'fal-ai/minimax/speech-2.8-hd',
  'fal-ai/minimax/speech-2.8-turbo',
  'xai/tts/v1',
];

/** « éditeur/modèle/variante » : rien qui puisse sortir de l'adresse de Fal. */
export const isFalModel = (id) => /^[a-z0-9][\w-]*(\/[a-z0-9][\w.-]*)+$/i.test(id);

const STYLE = 'Voix chaleureuse et posée, en français de France, au rythme d’une explication.';
const FRENCH_VALUES = ['fr', 'fr-FR', 'French', 'French (France)', 'french'];
const FRENCH_VOICE = /(^|[^a-z])(fr|french)([^a-z]|$)/i;

function deref(doc, schema) {
  let s = schema;
  for (let i = 0; i < 10 && s?.$ref; i += 1) {
    s = s.$ref.split('/').slice(1).reduce((a, k) => a?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], doc);
  }
  return s || {};
}

/** Un champ, tel qu'utilisable : un champ facultatif s'écrit « anyOf [type, null] ». */
function field(doc, schema) {
  const s = deref(doc, schema);
  const inner = (s.anyOf || s.allOf || []).map((x) => deref(doc, x)).find((x) => x.type !== 'null');
  return inner ? { ...inner, default: s.default ?? inner.default, examples: s.examples ?? inner.examples } : s;
}

/** Le champ de la voix, où qu'il soit : `path` pour l'écrire, `spec` pour le décrire. */
function voiceField(doc, input) {
  const voice = input.voice;
  if (voice?.properties?.name) return { path: ['voice', 'name'], spec: field(doc, voice.properties.name) };
  if (voice) return { path: ['voice'], spec: voice };
  const id = input.voice_setting?.properties?.voice_id;
  return id ? { path: ['voice_setting', 'voice_id'], spec: field(doc, id) } : null;
}

/**
 * Ce qu'il faut savoir d'un modèle, d'après la fiche publiée par Fal ; null s'il ne
 * transforme pas un texte en voix.
 */
export function readFalModel(entry) {
  const doc = entry?.openapi;
  const post = Object.values(doc?.paths || {}).map((p) => p.post).find((p) => p?.requestBody);
  const schema = post && deref(doc, post.requestBody.content?.['application/json']?.schema);
  if (!schema?.properties) return null;
  const input = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, field(doc, v)]));
  const textKey = ['text', 'prompt', 'transcript'].find((k) => input[k]);
  if (!textKey) return null;

  const voice = voiceField(doc, input);
  const { spec } = voice || {};
  // La voix par défaut d'abord ; sans liste fermée, les exemples de la fiche.
  const known = spec ? [spec.default, spec.const, ...(spec.enum || spec.examples || [])] : [];
  const ids = [...new Set(known.filter((v) => typeof v === 'string' && v))];
  const allFrench = /\/french$/i.test(entry.endpoint_id);
  const voices = ids.map((id) => ({ id, label: id, french: allFrench || FRENCH_VOICE.test(id) }));
  return {
    id: entry.endpoint_id,
    label: entry.metadata?.display_name || entry.endpoint_id,
    active: (entry.metadata?.status || 'active') === 'active',
    input,
    required: schema.required || [],
    textKey,
    voicePath: voice?.path || null,
    voices,
    defaultVoice: (voices.find((v) => v.french) || voices.find((v) => v.id === spec?.default) || voices[0])?.id || '',
  };
}

/** Ce qu'on envoie au modèle pour lire ce texte en français. `missing` : champs qu'on ne sait pas remplir. */
export function falInput(model, { text, voice }) {
  const { input, textKey } = model;
  const body = { [textKey]: text };
  if (voice && model.voicePath) {
    const [outer, inner] = model.voicePath;
    body[outer] = inner ? { [inner]: voice } : voice;
  }
  for (const key of ['language', 'language_code', 'language_boost']) {
    if (!input[key]) continue;
    const value = input[key].enum ? FRENCH_VALUES.find((v) => input[key].enum.includes(v)) : 'fr';
    // Eleven Multilingual v2 reconnaît la langue seul, et refuse qu'on la lui impose.
    if (value && !/multilingual-v2$/.test(model.id)) body[key] = value;
  }
  const format = ['url', 'mp3'].find((f) => input.output_format?.enum?.includes(f));
  if (format) body.output_format = format;
  if (input.timestamps?.type === 'boolean') body.timestamps = true;
  const style = ['style_instructions', 'instruction'].find((k) => input[k]);
  if (style) body[style] = STYLE;
  return { body, missing: model.required.filter((k) => body[k] === undefined), maxLength: input[textKey].maxLength || Infinity };
}

/**
 * Instants des mots donnés par les modèles ElevenLabs de Fal, ou null. Leur forme n'est pas
 * décrite par Fal (lettres par morceaux, ou mots) : au moindre doute, null, et les
 * sous-titres sont calés à l'estime.
 */
export function falWords(timestamps) {
  const parts = (Array.isArray(timestamps) ? timestamps : [timestamps])
    .map((t) => t?.alignment || t?.normalized_alignment || t).filter((t) => t && typeof t === 'object');
  if (!parts.length) return null;
  let words;
  if (parts.every((p) => Array.isArray(p.characters))) {
    // Morceaux réunis avant de former les mots : une coupure peut tomber au milieu de l'un d'eux.
    const join = (k) => parts.flatMap((p) => p[k] || []);
    words = wordsFromAlignment({
      characters: join('characters'),
      character_start_times_seconds: join('character_start_times_seconds'),
      character_end_times_seconds: join('character_end_times_seconds'),
    });
  } else {
    words = parts.map((p) => ({ text: String(p.word ?? p.text ?? '').trim(), start: p.start, end: p.end })).filter((w) => w.text);
  }
  const sound = words.length > 0 && words.every((w, i) => Number.isFinite(w.start) && Number.isFinite(w.end)
    && w.end >= w.start && w.start >= (words[i - 1]?.start ?? 0));
  return sound && words.at(-1).end > 0 ? words : null;
}
