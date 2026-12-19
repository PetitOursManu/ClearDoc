/**
 * Services d'IA des vidéos : plusieurs fournisseurs pour le texte et la voix, anciens
 * réglages repris, clés jamais montrées, durée réelle des sons, texte relu par l'admin.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import Database from 'better-sqlite3';
import { createVideoAi, describeVideoAi, saveVideoAi, VideoAiError } from '../server/videoAi.js';
import { createVideoAiRouter } from '../server/routes/videoAi.js';
import { FAL_MODELS, falWords } from '../server/falVoice.js';
import { audioExtension, audioSeconds } from '../services/audioDuration.js';
import { framesOf, normalizeClassicScenes, parseModelJson, writeVideoScript } from '../services/videoGenerator.js';
import { timeScenes, FPS } from '../services/videoStudio.js';
import { recordVoices } from '../services/videoProjects.js';

/** Son MP3 factice : `frames` trames à 64 kbps, 24 kHz (MPEG 2), comme en renvoient certains services. */
function mp3(frames) {
  const frame = Buffer.alloc(Math.floor((72 * 64000) / 24000));
  frame.set([0xff, 0xf3, 0x84]);
  return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 10]), Buffer.alloc(10, 0xff), ...Array.from({ length: frames }, () => frame)]);
}
function wav(seconds, rate = 24000) {
  const b = Buffer.alloc(44 + seconds * rate * 2);
  b.write('RIFF', 0); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.write('data', 36); b.writeUInt32LE(seconds * rate * 2, 40);
  return b;
}

function store(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { map: m, getSetting: (k) => m.get(k) || null, setSetting: (k, v) => m.set(k, String(v)) };
}
const answer = (body, { status = 200, type = 'application/json' } = {}) => new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });
/** Faux services : note les appels, répond selon l'adresse. */
function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, headers: options.headers, body: options.body ? JSON.parse(options.body) : null });
    const found = Object.entries(routes).find(([part]) => url.includes(part));
    if (!found) throw new TypeError('fetch failed');
    return typeof found[1] === 'function' ? found[1](calls.at(-1)) : found[1].clone();
  };
  return { calls, fetchImpl };
}
const chat = (content) => answer({ choices: [{ message: { content }, finish_reason: 'stop' }] });

describe('réglages', () => {
  test('anciens réglages repris tels quels, clés masquées', () => {
    const s = store({ AI_API_KEY: 'sk-ancienne-1234', AI_MODEL: 'deepseek-chat', ELEVENLABS_API_KEY: 'xi-5678', ELEVENLABS_VOICE_ID: 'ma-voix' });
    const v = describeVideoAi(s.getSetting, {});
    assert.deepEqual([v.text.provider, v.text.ready, v.text.providers.deepseek.key], ['deepseek', true, '***1234']);
    assert.deepEqual([v.voice.provider, v.voice.ready, v.voice.providers.elevenlabs.voice], ['elevenlabs', true, 'ma-voix']);
    assert.doesNotMatch(JSON.stringify(v), /sk-ancienne|xi-5678/);
    assert.equal(describeVideoAi(store({ AI_API_BASE_URL: 'https://openrouter.ai/api/v1/' }).getSetting, {}).text.provider, 'openrouter');
    const own = describeVideoAi(store({ AI_API_BASE_URL: 'https://ia.exemple.fr/v1', AI_API_KEY: 'k' }).getSetting, {}).text;
    assert.deepEqual([own.provider, own.providers.custom.baseUrl], ['custom', 'https://ia.exemple.fr/v1']);
  });

  test('plusieurs services prêts : chacun garde sa clé et son modèle quand on change', () => {
    const s = store({ AI_API_KEY: 'sk-deepseek', ELEVENLABS_API_KEY: 'xi-1' });
    saveVideoAi({ text: { provider: 'openrouter', model: 'google/gemma-4-31b-it', key: 'sk-or' }, voice: { provider: 'mistral', voice: 'marie', key: 'sk-mi' } }, s);
    let v = saveVideoAi({ text: { provider: 'deepseek', key: '***seek' }, voice: { provider: 'elevenlabs' } }, s);
    assert.deepEqual([v.text.provider, v.voice.provider], ['deepseek', 'elevenlabs']);
    assert.equal(s.getSetting('AI_API_KEY'), 'sk-deepseek', 'clé masquée renvoyée : inchangée');
    v = saveVideoAi({ text: { provider: 'openrouter' } }, s);
    assert.deepEqual([v.text.ready, v.text.providers.openrouter.model, v.voice.provider], [true, 'google/gemma-4-31b-it', 'elevenlabs']);
    assert.equal(v.voice.providers.mistral.voice, 'marie');
    assert.equal(s.getSetting('AI_API_KEY'), 'sk-deepseek');
    assert.doesNotMatch(s.getSetting('VIDEO_AI'), /sk-|xi-/, 'les clés ne sont jamais dans le réglage exporté');
  });

  test('refus : service inconnu, modèle qui cherche sur le web, adresse http publique', () => {
    const s = store();
    for (const bad of [{ text: { provider: 'nope' } }, { voice: { provider: '__proto__' } }, { text: { provider: 'openrouter', model: 'x/y:online' } }, { voice: { provider: 'custom', baseUrl: 'http://voix.exemple.fr/v1' } }]) {
      assert.throws(() => saveVideoAi(bad, s), VideoAiError);
    }
    assert.equal(s.map.size, 0, 'rien d’écrit');
    assert.equal(saveVideoAi({ voice: { provider: 'custom', baseUrl: 'http://kokoro:8880/v1', model: 'kokoro', voice: 'ff_siwis' } }, s).voice.ready, true);
  });
});

describe('appels', () => {
  const scenes = [{ id: 'scene1', voix: 'Le net à payer' }];

  test('OpenRouter : une seule clé pour le texte et la voix, réflexion coupée', async () => {
    const s = store();
    saveVideoAi({ text: { provider: 'openrouter', key: 'sk-or' }, voice: { provider: 'openrouter', key: 'sk-or' } }, s);
    const catalog = { data: [{ id: 'mistralai/voxtral-mini-tts-3-0', name: 'Voxtral', output_modalities: [{ type: 'speech', supported_parameters: { response_format: { values: ['mp3', 'pcm'] }, voice: { values: ['en_paul', 'fr_marie_sad', 'fr_marie_neutral'] } } }] },
      { id: 'x/pcm-seul', output_modalities: [{ type: 'speech', supported_parameters: { response_format: { values: ['pcm'] } } }] },
      { id: 'google/gemini-tts', output_modalities: [{ type: 'speech', supported_parameters: { response_format: { values: ['pcm', 'wav'] }, voice: { values: ['Kore'] } } }] }] };
    const { calls, fetchImpl } = fakeFetch({ '/chat/completions': chat('Bonjour'), '/speech/models': answer(catalog), '/audio/speech': ({ body }) => answer(body.response_format === 'wav' ? wav(1) : mp3(50), { type: 'audio/mpeg' }) });
    const ai = createVideoAi({ getSetting: s.getSetting, fetchImpl });
    assert.equal(await ai.writeText('x'), 'Bonjour');
    assert.deepEqual(calls[0].body.reasoning, { enabled: false });
    assert.equal(audioExtension((await ai.speak('Bonjour')).audio), 'mp3');
    const speech = calls.find((c) => c.url.endsWith('/audio/speech'));
    assert.deepEqual([speech.body.voice, speech.body.response_format, speech.headers.Authorization], ['fr_marie_neutral', 'mp3', 'Bearer sk-or']);

    const { models } = await ai.listVoices('openrouter');
    assert.deepEqual(models.map((m) => m.id), ['mistralai/voxtral-mini-tts-3-0', 'google/gemini-tts'], 'sans MP3 ni WAV : pas proposé ; voix françaises d’abord');
    assert.deepEqual(models[0].voices.map((v) => v.id), ['fr_marie_neutral', 'fr_marie_sad', 'en_paul'], 'une voix française posée d’abord');
    assert.equal(calls.filter((c) => c.url.endsWith('/speech/models')).length, 1, 'liste gardée en mémoire');

    saveVideoAi({ voice: { provider: 'openrouter', model: 'google/gemini-tts', voice: 'Kore' } }, s);
    assert.equal(audioExtension((await ai.speak('Bonjour')).audio), 'wav');
  });

  test('Mistral : son en base64, première voix française par défaut', async () => {
    const s = store();
    saveVideoAi({ voice: { provider: 'mistral', key: 'sk-mi' } }, s);
    const { calls, fetchImpl } = fakeFetch({
      '/audio/voices': answer({ items: [{ id: 'u1', name: 'Paul', languages: ['en'] }, { id: 'u2', name: 'Marie', languages: ['fr'] }] }),
      '/audio/speech': answer({ audio_data: mp3(10).toString('base64') }),
    });
    const { audio } = await createVideoAi({ getSetting: s.getSetting, fetchImpl }).speak('Bonjour');
    assert.equal(audio.equals(mp3(10)), true);
    assert.equal(calls.at(-1).body.voice_id, 'u2');
  });

  test('ElevenLabs : instants des mots, et repli sans eux', async () => {
    const s = store({ ELEVENLABS_API_KEY: 'xi' });
    const alignment = { characters: [...'Le net'], character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5], character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 2] };
    const ok = fakeFetch({ 'with-timestamps': answer({ audio_base64: mp3(5).toString('base64'), alignment }) });
    const timed = await createVideoAi({ getSetting: s.getSetting, fetchImpl: ok.fetchImpl }).speak('Le net');
    assert.deepEqual(timed.words.map((w) => w.text), ['Le', 'net']);
    assert.match(ok.calls[0].url, /text-to-speech\/O31r762Gb3WFygrEOGh0\/with-timestamps$/);
    const plain = fakeFetch({ 'with-timestamps': answer({}, { status: 404 }), 'text-to-speech': answer(mp3(5), { type: 'audio/mpeg' }) });
    assert.equal((await createVideoAi({ getSetting: s.getSetting, fetchImpl: plain.fetchImpl }).speak('Le net')).words, null);
  });

  test('erreurs lisibles : clé absente, refus du service, service injoignable', async () => {
    const speak = (s, routes) => createVideoAi({ getSetting: s.getSetting, fetchImpl: fakeFetch(routes).fetchImpl }).speak('x');
    await assert.rejects(speak(store(), {}), /pas réglé/);
    const s = store({ VIDEO_VOICE_KEY_OPENAI: 'sk', VIDEO_AI: '{"voice":{"provider":"openai"}}' });
    await assert.rejects(speak(s, { '/audio/speech': answer({ error: { message: 'Incorrect API key' } }, { status: 401 }) }), /OpenAI a refusé \(401\) : Incorrect API key/);
    await assert.rejects(speak(s, {}), /injoignable/);
    await assert.rejects(speak(s, { '/audio/speech': answer(Buffer.alloc(0), { type: 'audio/mpeg' }) }), /son vide/);
  });

  test('durée réelle du son, quel que soit le débit du service', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-voix-'));
    assert.equal(audioSeconds(mp3(125)).toFixed(3), '3.000');
    assert.equal(audioSeconds(wav(2)), 2);
    const [studio] = timeScenes(await recordVoices({ scenes, name: 'v', dir, speak: async () => ({ audio: mp3(125), words: null }) }));
    assert.equal(studio.frames, 3 * FPS + 24);
    assert.equal(studio.words.at(-1).end.toFixed(2), '3.00');
    const [classic] = await recordVoices({ scenes, name: 'c', dir, speak: async () => ({ audio: wav(2), words: null }) });
    assert.deepEqual([classic.audio.file, framesOf(classic.audio.seconds)], ['c_1.wav', 2 * 30 + 30]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('voix de Fal.ai', () => {
  /** Fiche d'un modèle comme la publie Fal : OpenAPI, champs derrière des « $ref ». */
  const sheet = (id, properties, required = []) => ({
    endpoint_id: id, metadata: { display_name: `Modèle ${id.split('/').at(-1)}`, status: 'active' },
    openapi: {
      paths: {
        [`/${id}/requests/{request_id}/status`]: { get: {} },
        [`/${id}`]: { post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Input' } } } } } },
      },
      components: { schemas: { Input: { type: 'object', properties, required }, VoiceSetting: { type: 'object', properties: { voice_id: { type: 'string', default: 'Wise_Woman', examples: ['Wise_Woman', 'Calm_Woman'] }, speed: { type: 'number' } } } } },
    },
  });
  const text = { type: 'string' };
  const eleven = { text, voice: { type: 'string', default: 'Rachel', examples: ['Aria', 'Rachel'] }, language_code: { anyOf: [{ type: 'string' }, { type: 'null' }] }, timestamps: { type: 'boolean', default: false } };
  const SHEETS = [
    sheet('fal-ai/inworld-tts', { text: { ...text, maxLength: 2000 }, voice: { type: 'string', enum: ['Craig (en)', 'Alain (fr)', 'Hélène (fr)'], default: 'Craig (en)' } }, ['text']),
    sheet('fal-ai/kokoro/french', { prompt: text, voice: { const: 'ff_siwis', type: 'string' } }, ['prompt', 'voice']),
    sheet('elevenlabs/tts/eleven-v4', eleven, ['text']),
    sheet('fal-ai/elevenlabs/tts/multilingual-v2', eleven, ['text']),
    sheet('fal-ai/minimax/speech-2.8-hd', { prompt: text, voice_setting: { $ref: '#/components/schemas/VoiceSetting' }, output_format: { type: 'string', enum: ['url', 'hex'], default: 'hex' }, language_boost: { anyOf: [{ type: 'string', enum: ['English', 'French'] }, { type: 'null' }] } }, ['prompt']),
    sheet('fal-ai/minimax/voice-clone', { text, audio_url: text }, ['audio_url']),
  ];
  /** Catalogue : au plus dix fiches, et tout est refusé si un seul modèle manque (comme le vrai). */
  const catalog = ({ url }) => {
    const ids = new URL(url).searchParams.getAll('endpoint_id');
    const models = ids.map((id) => SHEETS.find((s) => s.endpoint_id === id));
    if (ids.length > 10) return answer({ error: { message: 'limit' } }, { status: 400 });
    return models.every(Boolean) ? answer({ models }) : answer({ error: { message: 'Endpoint(s) not found' } }, { status: 404 });
  };
  const SOUND = 'https://v3b.fal.media/files/b/1/son.wav';
  const setup = (voice, routes = {}) => {
    const s = store();
    saveVideoAi({ voice: { provider: 'fal', key: 'id:secret', ...voice } }, s);
    const fake = fakeFetch({ 'api.fal.ai': catalog, 'fal.media': () => answer(wav(1), { type: 'audio/wav' }), 'fal.run': () => answer({ audio: { url: SOUND } }), ...routes });
    return { s, ...fake, ai: createVideoAi({ getSetting: s.getSetting, fetchImpl: fake.fetchImpl, retryDelay: 1 }) };
  };

  test('modèles et voix lus chez Fal, sans la clé ; un modèle retiré ne casse pas la liste', async () => {
    const { ai, calls } = setup({});
    const { models } = await ai.listVoices('fal');
    assert.ok(FAL_MODELS.length > SHEETS.length, 'des modèles de la liste manquent au catalogue');
    assert.deepEqual(models.map((m) => m.id), ['fal-ai/inworld-tts', 'fal-ai/kokoro/french', 'elevenlabs/tts/eleven-v4', 'fal-ai/elevenlabs/tts/multilingual-v2', 'fal-ai/minimax/speech-2.8-hd']);
    assert.deepEqual(models[0].voices.map((v) => [v.id, v.french]), [['Alain (fr)', true], ['Hélène (fr)', true], ['Craig (en)', false]]);
    assert.deepEqual(models[1].voices, [{ id: 'ff_siwis', label: 'ff_siwis', french: true }]);
    assert.deepEqual(models[4].voices.map((v) => v.id), ['Wise_Woman', 'Calm_Woman']);
    assert.ok(calls.every((c) => !c.headers?.Authorization));
  });

  test('voix par défaut : la clé va à Fal seulement, rien n’y est gardé, le son est téléchargé', async () => {
    const { ai, calls } = setup({});
    const out = await ai.speak('Le net à payer');
    assert.equal(out.audio.equals(wav(1)), true);
    assert.equal(out.words, null);
    const [sent, file] = [calls.find((c) => c.url.startsWith('https://fal.run/')), calls.at(-1)];
    assert.equal(sent.url, 'https://fal.run/fal-ai/inworld-tts');
    assert.deepEqual(sent.body, { text: 'Le net à payer', voice: 'Hélène (fr)' });
    assert.equal(sent.headers.Authorization, 'Key id:secret');
    assert.equal(sent.headers['X-Fal-Store-IO'], '0');
    assert.equal(file.url, SOUND);
    assert.equal(file.headers, undefined, 'la clé n’est pas donnée au serveur de fichiers');
  });

  test('chaque modèle reçoit ses propres champs, en français', async () => {
    const bodyOf = async (voice) => { const t = setup(voice); await t.ai.speak('Bonjour'); return t.calls.find((c) => c.url.startsWith('https://fal.run/')).body; };
    assert.deepEqual(await bodyOf({ model: 'fal-ai/kokoro/french' }), { prompt: 'Bonjour', voice: 'ff_siwis' });
    assert.deepEqual(await bodyOf({ model: 'fal-ai/minimax/speech-2.8-hd', voice: 'Calm_Woman' }), { prompt: 'Bonjour', voice_setting: { voice_id: 'Calm_Woman' }, language_boost: 'French', output_format: 'url' });
    assert.deepEqual(await bodyOf({ model: 'elevenlabs/tts/eleven-v4', voice: 'mon-id' }), { text: 'Bonjour', voice: 'mon-id', language_code: 'fr', timestamps: true });
    assert.deepEqual(await bodyOf({ model: 'fal-ai/elevenlabs/tts/multilingual-v2' }), { text: 'Bonjour', voice: 'Rachel', timestamps: true });
  });

  test('changer de modèle : la voix du modèle par défaut n’est pas reprise', () => {
    const { s } = setup({ model: 'fal-ai/kokoro/french' });
    const { fal } = describeVideoAi(s.getSetting, {}).voice.providers;
    assert.deepEqual([fal.voice, fal.defaultVoice, fal.ready], ['', 'Hélène (fr)', true]);
    assert.equal(saveVideoAi({ voice: { provider: 'fal', model: '' } }, s).voice.providers.fal.voice, 'Hélène (fr)');
  });

  test('instants des mots : par morceaux, par mots, ou rien au moindre doute', async () => {
    const part = (chars, at) => ({ characters: [...chars], character_start_times_seconds: [...chars].map((_, i) => at + i / 10), character_end_times_seconds: [...chars].map((_, i) => at + (i + 1) / 10) });
    const { ai } = setup({ model: 'elevenlabs/tts/eleven-v4' }, { 'fal.run': () => answer({ audio: { url: SOUND }, timestamps: [part('Le n', 0), part('et', 0.4)] }) });
    assert.deepEqual((await ai.speak('Le net')).words.map((w) => w.text), ['Le', 'net'], 'mot coupé entre deux morceaux');
    assert.deepEqual(falWords([{ word: 'Le', start: 0, end: 0.2 }, { word: 'net', start: 0.2, end: 0.6 }]).map((w) => w.text), ['Le', 'net']);
    for (const bad of [null, [], [{ x: 1 }], 'texte', [part('Le n', 1), part('et', 0)], [{ word: 'Le', start: '0', end: 1 }]]) assert.equal(falWords(bad), null);
  });

  test('panne passagère : un seul nouvel essai ; refus lisible avec le champ en cause', async () => {
    const busy = () => new Response('{"detail":"Runner unavailable"}', { status: 503, headers: { 'x-fal-needs-retry': '1' } });
    let n = 0;
    const once = setup({}, { 'fal.run': () => (n++ ? answer({ audio: { url: SOUND } }) : busy()) });
    assert.equal((await once.ai.speak('x')).audio.length > 0, true);
    const always = setup({}, { 'fal.run': busy });
    await assert.rejects(always.ai.speak('x'), /Fal\.ai a refusé \(503\) : Runner unavailable/);
    assert.equal(always.calls.filter((c) => c.url.startsWith('https://fal.run/')).length, 2);
    const invalid = setup({ voice: 'Inconnue' }, { 'fal.run': () => answer({ detail: [{ loc: ['body', 'voice'], msg: 'Input should be a valid voice', type: 'enum' }] }, { status: 422 }) });
    await assert.rejects(invalid.ai.speak('x'), /\(422\) : voice : Input should be a valid voice/);
    assert.equal(invalid.calls.filter((c) => c.url.startsWith('https://fal.run/')).length, 1);
  });

  test('modèle inutilisable ou son illisible : message clair, sans rien dépenser quand c’est possible', async () => {
    const speak = async (voice, said = 'x', routes = {}) => { const t = setup(voice, routes); try { await t.ai.speak(said); return 'ok'; } catch (err) { assert.ok(err instanceof VideoAiError); return [err.message, t.calls.some((c) => c.url.startsWith('https://fal.run/'))]; } };
    for (const [voice, said, expected] of [
      [{ model: '../../autre' }, 'x', /invalide/], [{ model: 'fal-ai/absent' }, 'x', /n’a pas de modèle de voix/],
      [{ model: 'fal-ai/minimax/voice-clone' }, 'x', /demande aussi : audio_url/], [{}, 'a'.repeat(2001), /2000 caractères au plus/],
    ]) {
      const [message, paid] = await speak(voice, said);
      assert.match(message, expected);
      assert.equal(paid, false);
    }
    assert.match((await speak({}, 'x', { 'fal.media': () => answer(Buffer.from('OggS'.repeat(50)), { type: 'audio/ogg' }) }))[0], /format non géré/);
    assert.match((await speak({}, 'x', { 'fal.run': () => answer({ audio: { url: 'http://interne/son.wav' } }) }))[0], /pas renvoyé de son/);
  });
});

describe('texte de la vidéo', () => {
  test('JSON entouré de texte accepté ; autre réponse : message clair', () => {
    assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(parseModelJson('Voici : {"a":1} Bonne journée'), { a: 1 });
    assert.throws(() => parseModelJson('Désolé'), /bon format/);
  });

  test('scènes relues du moteur classique bornées, identifiants jamais pris tels quels', () => {
    const [s] = normalizeClassicScenes({ scenes: [{ id: '../../x', titre: 'T', voix: 'a'.repeat(5000), chiffre: 'douze', icone: 'inconnue' }, { voix: '  ' }] });
    assert.deepEqual([s.id, s.voix.length, s.chiffre, s.icone], ['scene1', 1200, null, 'info']);
    assert.deepEqual(normalizeClassicScenes('x'), []);
  });

  test('écrit depuis l’explication, sans ses balises', async () => {
    let asked = '';
    const ai = { writeText: async (p) => { asked = p; return '{"scenes":[{"type":"intro","titre":"A","voix":"Bonjour."}]}'; } };
    const out = await writeVideoScript({ doc: { title: 'Net à payer', description: '<p>La <b>somme</b> reçue</p>' }, ai });
    assert.equal(out[0].voix, 'Bonjour.');
    assert.match(asked, /La somme reçue|La\s+somme\s+reçue/);
    assert.doesNotMatch(asked, /<b>/);
  });

  test('routes : compte sans droit de génération refusé, essai de voix envoyé comme un son', async () => {
    const db = new Database(':memory:');
    db.exec("CREATE TABLE documents (id TEXT, title TEXT, description TEXT); INSERT INTO documents VALUES ('d', 'Net', '<p>x</p>')");
    const s = store();
    const ai = { writeText: async () => 'pas du JSON', speak: async () => ({ audio: wav(1) }), listVoices: async () => ({ models: [] }) };
    let allowed = 1;
    const app = express();
    app.use(express.json());
    app.use(createVideoAiRouter({ db, ...s, ai, requireFullAdmin: (req, _res, next) => { req.account = { role: 'admin', disabled: 0, can_generate_videos: allowed }; next(); } }));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const post = (p) => fetch(`http://127.0.0.1:${server.address().port}${p}`, { method: 'POST' });
    const voice = await post('/api/admin/video-ai/test-voice');
    assert.equal(voice.headers.get('content-type'), 'audio/wav');
    const script = await post('/api/admin/videos/script/d');
    assert.deepEqual([script.status, /bon format/.test((await script.json()).error)], [502, true]);
    assert.equal((await post('/api/admin/videos/script/absent')).status, 404);
    allowed = 0;
    for (const p of ['/api/admin/video-ai/test-voice', '/api/admin/video-ai/test-text', '/api/admin/videos/script/d']) assert.equal((await post(p)).status, 403);
    await new Promise((r) => server.close(r));
  });
});
