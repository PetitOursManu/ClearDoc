// services/videoStudio.js
// Moteur vidéo « Studio 2027 » de ClearDoc : scènes variées, Cleary animé (bouche
// synchronisée sur la voix), sous-titres mot à mot, transitions @remotion/transitions,
// format paysage ou vertical, palette et polices de la refonte.
//
// Comme le moteur classique, ce module n'importe pas `remotion` : il écrit le code
// TSX d'une composition. Tous les textes viennent de l'IA et sont injectés avec
// JSON.stringify, jamais interpolés dans le code.

import fs from 'fs';
import path from 'path';
import { slugify, toPascalCase, mp3ToFrames } from './videoGenerator.js';

export const FPS = 30;
export const FORMATS = { landscape: { width: 1920, height: 1080 }, portrait: { width: 1080, height: 1920 } };
export const TRANSITION_STYLES = ['doux', 'dynamique', 'creatif'];
const TRANSITION_FRAMES = 18;
const TAIL_FRAMES = 24; // silence après chaque voix-off (> durée des transitions)

export const SCENE_TYPES = ['intro', 'idee', 'chiffre', 'ligne', 'etapes', 'resume'];
const ICONS = {
  wallet: 'Wallet', coins: 'Coins', banknote: 'Banknote', receipt: 'Receipt', percent: 'Percent',
  calculator: 'Calculator', calendar: 'Calendar', building: 'Building2', briefcase: 'Briefcase',
  file: 'FileText', 'piggy-bank': 'PiggyBank', 'trending-up': 'TrendingUp', 'trending-down': 'TrendingDown',
  shield: 'ShieldCheck', info: 'Info', check: 'CheckCircle2', 'hand-coins': 'HandCoins', user: 'User',
  clock: 'Clock', scale: 'Scale', chart: 'BarChart3', heart: 'Heart', sun: 'Sun',
};

/* ============================================================
 * 1. Scènes (IA compatible OpenAI)
 * ============================================================ */

export function studioPrompt(titre, description) {
  return `Tu prépares une courte vidéo pédagogique (40 à 80 secondes) qui explique une ligne de fiche de paie à des salariés de tous âges, pas forcément à l'aise avec les chiffres.

TITRE : ${titre}
EXPLICATION : ${description}

Découpe en 3 à 5 scènes. Types possibles :
- "intro" : présente le sujet (toujours la 1re scène)
- "idee" : une idée simple, avec une icône
- "chiffre" : un nombre clé d'exemple (montant, taux, durée)
- "ligne" : montre la ligne sur une fiche de paie d'exemple (libellé + montant d'exemple)
- "etapes" : 2 à 4 étapes ou éléments courts
- "resume" : ce qu'il faut retenir (toujours la dernière scène)

Pour chaque scène :
- "type" : un des types ci-dessus
- "titre" : 2 à 5 mots
- "voix" : la voix-off, 2 à 3 phrases simples et chaleureuses (vouvoiement), sans sigle non expliqué
- "ecran" : l'idée clé affichée, 8 mots au plus
- "icone" : un mot parmi ${Object.keys(ICONS).join(', ')}
- "chiffre" et "suffixe" : seulement pour "chiffre" et "ligne" (ex. 1980.5 et "€"), sinon null et ""
- "libelle" : seulement pour "ligne", le libellé tel qu'il apparaît sur une fiche de paie
- "etapes" : seulement pour "etapes" et "resume", 2 à 4 textes de 6 mots au plus

Règles : les chiffres sont des exemples (le dire une fois) ; aucun lien, aucune adresse de site ; aucun message politique ou jugement ; rester factuel et rassurant.

Réponds UNIQUEMENT en JSON : {"scenes":[{"type":"intro","titre":"…","voix":"…","ecran":"…","icone":"info","chiffre":null,"suffixe":"","libelle":"","etapes":[]}]}`;
}

/** Scènes nettoyées (types, longueurs, icônes, nombres). */
export function normalizeScenes(raw) {
  const list = Array.isArray(raw?.scenes) ? raw.scenes : [];
  const out = list.slice(0, 6).map((s, i) => {
    let type = SCENE_TYPES.includes(s?.type) ? s.type : 'idee';
    const chiffre = typeof s?.chiffre === 'number' && Number.isFinite(s.chiffre) ? s.chiffre : null;
    if ((type === 'chiffre' || type === 'ligne') && chiffre === null) type = 'idee';
    const etapes = Array.isArray(s?.etapes) ? s.etapes.map((e) => String(e).trim().slice(0, 60)).filter(Boolean).slice(0, 4) : [];
    if (type === 'etapes' && etapes.length < 2) type = 'idee';
    const voix = String(s?.voix || '').trim().slice(0, 600);
    return {
      id: slugify(`scene${i + 1}`),
      type,
      titre: String(s?.titre || `Partie ${i + 1}`).trim().slice(0, 60),
      voix,
      ecran: String(s?.ecran || s?.titre || '').trim().slice(0, 80),
      icone: ICONS[s?.icone] ? s.icone : 'info',
      chiffre,
      suffixe: chiffre !== null ? String(s?.suffixe || '').slice(0, 6) : '',
      decimals: chiffre !== null && !Number.isInteger(chiffre) ? 2 : 0,
      libelle: String(s?.libelle || s?.titre || '').trim().slice(0, 60),
      etapes,
    };
  }).filter((s) => s.voix);
  if (out.length) {
    out[0].type = 'intro';
    if (out.length > 1 && out[out.length - 1].type !== 'resume') {
      const last = out[out.length - 1];
      if (last.type === 'idee') last.type = 'resume';
    }
  }
  return out;
}

export async function generateStudioScenes({ titre, description, apiKey, baseUrl, model, fetchImpl = fetch }) {
  if (!apiKey) throw new Error('Clé API IA manquante (AI_API_KEY)');
  const url = `${(baseUrl || 'https://api.deepseek.com/v1').replace(/\/$/, '')}/chat/completions`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: model || 'deepseek-chat',
      max_tokens: 2000,
      temperature: 0.6,
      messages: [{ role: 'user', content: studioPrompt(titre, description) }],
    }),
  });
  if (!res.ok) throw new Error(`Erreur API IA (${res.status}): ${(await res.text().catch(() => '')).slice(0, 300)}`);
  const data = await res.json();
  let content = String(data?.choices?.[0]?.message?.content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed;
  try { parsed = JSON.parse(content); } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Réponse IA non lisible');
    parsed = JSON.parse(m[0]);
  }
  const scenes = normalizeScenes(parsed);
  if (!scenes.length) throw new Error('Aucune scène générée par l’IA');
  return scenes;
}

/* ============================================================
 * 2. Voix-off avec horodatage des mots (ElevenLabs)
 * ============================================================ */

/** Mots et instants (secondes) à partir de l'alignement caractère par caractère d'ElevenLabs. */
export function wordsFromAlignment(alignment) {
  const chars = alignment?.characters || [];
  const starts = alignment?.character_start_times_seconds || [];
  const ends = alignment?.character_end_times_seconds || [];
  const words = [];
  let cur = null;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (/\s/.test(c)) {
      if (cur) { words.push(cur); cur = null; }
      continue;
    }
    if (!cur) cur = { text: '', start: starts[i] ?? 0, end: ends[i] ?? 0 };
    cur.text += c;
    cur.end = ends[i] ?? cur.end;
  }
  if (cur) words.push(cur);
  return words;
}

/** Instants estimés (sans horodatage) : mots répartis selon leur longueur. */
export function estimateWords(text, durationSec) {
  const parts = String(text).split(/\s+/).filter(Boolean);
  const total = parts.reduce((n, w) => n + w.length + 1, 0) || 1;
  let t = 0;
  return parts.map((w) => {
    const d = ((w.length + 1) / total) * durationSec;
    const word = { text: w, start: t, end: t + d };
    t += d;
    return word;
  });
}

export async function generateTimedAudio({ scenes, slug, apiKey, voiceId, audioDir, fetchImpl = fetch }) {
  if (!apiKey) throw new Error('Clé API ElevenLabs manquante (ELEVENLABS_API_KEY)');
  fs.mkdirSync(audioDir, { recursive: true });
  const voice = voiceId || 'O31r762Gb3WFygrEOGh0';
  const out = [];
  for (const scene of scenes) {
    const filename = `${slug}_${scene.id}.mp3`;
    const filepath = path.join(audioDir, filename);
    const body = JSON.stringify({
      text: scene.voix,
      model_id: 'eleven_multilingual_v2',
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3, use_speaker_boost: true },
    });
    const headers = { 'xi-api-key': apiKey, 'Content-Type': 'application/json' };
    let words = null;
    let duration = null;
    const timed = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/with-timestamps`, { method: 'POST', headers, body });
    if (timed.ok) {
      const data = await timed.json();
      fs.writeFileSync(filepath, Buffer.from(String(data.audio_base64 || ''), 'base64'));
      words = wordsFromAlignment(data.alignment || data.normalized_alignment);
      duration = words.length ? words[words.length - 1].end : null;
    } else {
      // Repli : voix sans horodatage, mots répartis à l'estime.
      const plain = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${voice}`, { method: 'POST', headers, body });
      if (!plain.ok) throw new Error(`Erreur ElevenLabs (${plain.status}): ${(await plain.text().catch(() => '')).slice(0, 300)}`);
      fs.writeFileSync(filepath, Buffer.from(await plain.arrayBuffer()));
    }
    const frames = duration ? Math.ceil(duration * FPS) + TAIL_FRAMES : mp3ToFrames(filepath, FPS, TAIL_FRAMES);
    if (!words) words = estimateWords(scene.voix, (frames - TAIL_FRAMES) / FPS);
    out.push({ ...scene, filename, frames, words });
  }
  return out;
}

/* ============================================================
 * 3. Composition Remotion (TSX)
 * ============================================================ */

/** Durée totale : scènes moins les chevauchements des transitions. */
export const studioDuration = (scenes) =>
  scenes.reduce((n, s) => n + s.frames, 0) - Math.max(0, scenes.length - 1) * TRANSITION_FRAMES;

export function generateStudioTSX({ titre, scenes, slug, videosDir, options = {} }) {
  fs.mkdirSync(videosDir, { recursive: true });
  const componentName = toPascalCase(slug);
  const format = FORMATS[options.format] ? options.format : 'landscape';
  const { width, height } = FORMATS[format];
  const totalFrames = studioDuration(scenes);
  const data = scenes.map((s) => ({
    type: s.type, titre: s.titre, ecran: s.ecran, icone: s.icone, chiffre: s.chiffre, suffixe: s.suffixe,
    decimals: s.decimals, libelle: s.libelle, etapes: s.etapes, frames: s.frames, file: s.filename,
    words: (s.words || []).map((w) => ({ t: w.text, s: Math.round(w.start * FPS), e: Math.max(Math.round(w.end * FPS), Math.round(w.start * FPS) + 1) })),
  }));
  const config = {
    captions: options.captions !== false,
    mascot: options.mascot !== false,
    transitions: TRANSITION_STYLES.includes(options.transitions) ? options.transitions : 'dynamique',
    watermark: Boolean(options.watermark?.enabled),
    watermarkCorner: options.watermark?.position || 'bottom-right',
    accent: /^#[0-9a-fA-F]{6}$/.test(options.accent || '') ? options.accent : '#E8744F',
  };
  const icons = [...new Set(Object.values(ICONS))];

  const tsx = `// Généré automatiquement par ClearDoc (moteur Studio 2027) — ne pas éditer à la main.
import React, { useEffect, useState } from 'react';
import {
  AbsoluteFill, Audio, Img, staticFile, useCurrentFrame, useVideoConfig, interpolate, spring, Easing,
  delayRender, continueRender,
} from 'remotion';
import { TransitionSeries, linearTiming, springTiming } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import { slide } from '@remotion/transitions/slide';
import { wipe } from '@remotion/transitions/wipe';
import { flip } from '@remotion/transitions/flip';
import { clockWipe } from '@remotion/transitions/clock-wipe';
import { useAudioData, visualizeAudio } from '@remotion/media-utils';
import { ${icons.join(', ')} } from 'lucide-react';
import '@fontsource/fredoka/600.css';
import '@fontsource/nunito/700.css';

const ICONS: Record<string, React.FC<any>> = { ${Object.entries(ICONS).map(([k, v]) => `${JSON.stringify(k)}: ${v}`).join(', ')} };
const SCENES = ${JSON.stringify(data)};
const TITLE = ${JSON.stringify(String(titre || ''))};
const CONFIG = ${JSON.stringify(config)};
const T = ${TRANSITION_FRAMES};

const C = { cream: '#FFF8EE', peach: '#FFD9BF', sage: '#B9CDB4', sky: '#BFD8EC', ink: '#2B3446', coral: CONFIG.accent, sand: '#EADBC6', forest: '#3F7A5C' };
const TINTS = [C.peach, C.sky, C.sage, C.sand];
const DISPLAY = "'Fredoka', 'Nunito', sans-serif";
const BODY = "'Nunito', sans-serif";
const clamp = { extrapolateLeft: 'clamp' as const, extrapolateRight: 'clamp' as const };
const fmt = (v: number, d: number) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Attendre les polices avant la première image. */
const useFonts = () => {
  const [handle] = useState(() => delayRender('Polices ClearDoc'));
  useEffect(() => { document.fonts.ready.then(() => continueRender(handle)); }, [handle]);
};

const usePortrait = () => {
  const { width, height } = useVideoConfig();
  return height > width;
};

/** Fond crème avec de grandes formes douces qui dérivent lentement. */
const Background: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const blobs = [
    { c: C.peach, x: 0.12, y: 0.2, r: 0.42, sp: 0.011 },
    { c: C.sky, x: 0.86, y: 0.18, r: 0.36, sp: 0.009 },
    { c: C.sage, x: 0.78, y: 0.88, r: 0.46, sp: 0.007 },
  ];
  return (
    <AbsoluteFill style={{ background: C.cream, overflow: 'hidden' }}>
      {blobs.map((b, i) => {
        const size = Math.max(width, height) * b.r;
        const dx = Math.sin(frame * b.sp + i) * 40;
        const dy = Math.cos(frame * b.sp * 1.3 + i) * 30;
        return <div key={i} style={{ position: 'absolute', left: width * b.x - size / 2 + dx, top: height * b.y - size / 2 + dy, width: size, height: size, borderRadius: '42% 58% 55% 45% / 48% 40% 60% 52%', background: b.c, opacity: 0.55, filter: 'blur(4px)' }} />;
      })}
    </AbsoluteFill>
  );
};

/** Cleary : bouche qui suit la voix, yeux qui clignent, léger balancement. */
const Cleary: React.FC<{ file?: string; mood?: string; size: number }> = ({ file, mood = 'smile', size }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const audio = useAudioData(file ? staticFile('audio/' + file) : '');
  let open = 0;
  if (audio && file) {
    const v = visualizeAudio({ fps, frame, audioData: audio, numberOfSamples: 16 });
    open = Math.min(1, (v.slice(0, 6).reduce((a, b) => a + b, 0) / 6) * 9);
  }
  const blink = frame % 96 > 90;
  const bob = Math.sin(frame / 14) * 6;
  const enter = spring({ frame, fps, config: { damping: 12, stiffness: 120 } });
  const eyeH = blink ? 1.5 : 7;
  const happy = mood === 'happy';
  return (
    <svg viewBox="0 0 112 132" width={size} height={size * 1.18} style={{ transform: \`translateY(\${bob + (1 - enter) * 80}px) rotate(\${Math.sin(frame / 30) * 3}deg)\`, overflow: 'visible' }}>
      <g strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="56" cy="134" rx="34" ry="6" fill={C.ink} opacity="0.12" />
        <path d="M14 10 h62 l22 22 v90 a6 6 0 0 1 -6 6 h-78 a6 6 0 0 1 -6 -6 v-106 a6 6 0 0 1 6 -6z" fill="#fff" stroke={C.ink} strokeWidth="4" />
        <path d="M76 10 v18 a4 4 0 0 0 4 4 h18" fill={C.peach} stroke={C.ink} strokeWidth="4" />
        <path d="M24 98 h42 M24 108 h56 M24 118 h34" stroke={C.sand} strokeWidth="5" />
        <ellipse cx="40" cy="50" rx="7" ry={eyeH} fill={C.ink} />
        <ellipse cx="72" cy="50" rx="7" ry={eyeH} fill={C.ink} />
        {!blink && <circle cx="42.5" cy="47.5" r="2.2" fill="#fff" />}
        {!blink && <circle cx="74.5" cy="47.5" r="2.2" fill="#fff" />}
        <circle cx="29" cy="64" r="5" fill={C.peach} />
        <circle cx="83" cy="64" r="5" fill={C.peach} />
        <path d={\`M42 70 q14 \${happy ? 14 : 4 + open * 16} 28 0 \${open > 0.05 || happy ? 'q-14 ' + (2 + open * 6) + ' -28 0z' : ''}\`} fill={open > 0.05 || happy ? C.coral : 'none'} stroke={C.ink} strokeWidth="4" />
      </g>
    </svg>
  );
};

/** Sous-titres : le mot prononcé est surligné. */
const Captions: React.FC<{ words: { t: string; s: number; e: number }[] }> = ({ words }) => {
  const frame = useCurrentFrame();
  const portrait = usePortrait();
  if (!CONFIG.captions || !words.length) return null;
  const idx = words.findIndex((w) => frame >= w.s && frame < w.e);
  const current = idx >= 0 ? idx : words.findIndex((w) => w.s > frame) - 1;
  const per = portrait ? 5 : 8;
  const start = Math.max(0, Math.floor(Math.max(current, 0) / per) * per);
  const line = words.slice(start, start + per);
  if (frame > words[words.length - 1].e + 6) return null;
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: portrait ? 150 : 64, display: 'flex', justifyContent: 'center', padding: '0 60px' }}>
      <div style={{ background: 'rgba(43,52,70,0.88)', borderRadius: 28, padding: portrait ? '20px 30px' : '16px 32px', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0 14px', maxWidth: portrait ? 940 : 1500 }}>
        {line.map((w, i) => {
          const k = start + i;
          const active = k === current;
          const past = k < current;
          const pop = active ? interpolate(frame - w.s, [0, 4], [1.12, 1], clamp) : 1;
          return <span key={k} style={{ fontFamily: BODY, fontWeight: 700, fontSize: portrait ? 52 : 46, color: active ? C.peach : past ? '#fff' : 'rgba(255,255,255,0.55)', transform: \`scale(\${pop})\`, display: 'inline-block' }}>{w.t}</span>;
        })}
      </div>
    </div>
  );
};

/** Mots qui montent un à un (titres). */
const Kinetic: React.FC<{ text: string; size: number; color?: string; delay?: number }> = ({ text, size, color = C.ink, delay = 0 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 0.28em', fontFamily: DISPLAY, fontWeight: 600, fontSize: size, lineHeight: 1.08, color }}>
      {text.split(/\\s+/).map((w, i) => {
        const p = spring({ frame: frame - delay - i * 4, fps, config: { damping: 14, stiffness: 140 } });
        return <span key={i} style={{ display: 'inline-block', opacity: p, transform: \`translateY(\${(1 - p) * 40}px)\` }}>{w}</span>;
      })}
    </div>
  );
};

/** Trait de surligneur dessiné sous un texte. */
const Highlighter: React.FC<{ width: number; delay?: number }> = ({ width, delay = 10 }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame - delay, [0, 18], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  return <div style={{ height: 22, width: width * p, background: C.peach, borderRadius: 12, marginTop: -26, marginLeft: -6, zIndex: -1, position: 'relative' }} />;
};

const IconCard: React.FC<{ name: string; tint: string; size: number }> = ({ name, tint, size }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const Icon = ICONS[name] || ICONS.info;
  const s = spring({ frame, fps, config: { damping: 10, stiffness: 110 } });
  return (
    <div style={{ width: size, height: size, borderRadius: size * 0.28, background: tint, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: \`scale(\${s}) rotate(\${(1 - s) * -12}deg)\` }}>
      <Icon size={size * 0.48} color={C.ink} strokeWidth={1.8} />
    </div>
  );
};

const Counter: React.FC<{ value: number; decimals: number; suffix: string; size: number; delay?: number }> = ({ value, decimals, suffix, size, delay = 8 }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame - delay, [0, 40], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  return <span style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: size, color: C.ink, fontVariantNumeric: 'tabular-nums' }}>{fmt(value * p, decimals)}{suffix ? ' ' + suffix : ''}</span>;
};

/** Mise en page commune : contenu + Cleary + sous-titres. */
const Frame: React.FC<{ scene: any; index: number; children: React.ReactNode }> = ({ scene, index, children }) => {
  const portrait = usePortrait();
  const mood = scene.type === 'intro' || scene.type === 'resume' ? 'happy' : 'smile';
  return (
    <AbsoluteFill>
      <Audio src={staticFile('audio/' + scene.file)} />
      <AbsoluteFill style={{ padding: portrait ? '160px 80px 520px' : '110px 150px 200px', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start', gap: 36 }}>
        <div style={{ fontFamily: BODY, fontWeight: 700, fontSize: portrait ? 34 : 30, color: C.coral, letterSpacing: 2, textTransform: 'uppercase' }}>
          {index === 0 ? 'ClearDoc' : \`\${index} / \${SCENES.length - 1}\`}
        </div>
        {children}
      </AbsoluteFill>
      {CONFIG.mascot && (
        <div style={portrait ? { position: 'absolute', left: '50%', bottom: 300, transform: 'translateX(-50%)' } : { position: 'absolute', right: 110, bottom: 150 }}>
          <Cleary file={scene.file} mood={mood} size={portrait ? 230 : 250} />
        </div>
      )}
      <Captions words={scene.words} />
    </AbsoluteFill>
  );
};

const Scene: React.FC<{ scene: any; index: number }> = ({ scene, index }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const portrait = usePortrait();
  const big = portrait ? 96 : 104;
  const tint = TINTS[index % TINTS.length];
  const maxW = portrait ? 920 : 1180;

  if (scene.type === 'intro') {
    return (
      <Frame scene={scene} index={index}>
        <div style={{ maxWidth: maxW }}><Kinetic text={TITLE} size={portrait ? 104 : 120} /></div>
        <Highlighter width={Math.min(maxW, TITLE.length * (portrait ? 34 : 40))} delay={16} />
        <div style={{ fontFamily: BODY, fontWeight: 700, fontSize: portrait ? 46 : 44, color: C.ink, opacity: interpolate(frame, [20, 36], [0, 0.85], clamp), maxWidth: maxW }}>{scene.ecran}</div>
      </Frame>
    );
  }

  if (scene.type === 'chiffre') {
    const ring = interpolate(frame - 8, [0, 40], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
    const R = portrait ? 230 : 210;
    return (
      <Frame scene={scene} index={index}>
        <Kinetic text={scene.titre} size={portrait ? 72 : 76} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 60, flexDirection: portrait ? 'column' : 'row' }}>
          <svg width={R * 2} height={R * 2} viewBox={\`0 0 \${R * 2} \${R * 2}\`}>
            <circle cx={R} cy={R} r={R - 20} fill={tint} />
            <circle cx={R} cy={R} r={R - 20} fill="none" stroke={C.coral} strokeWidth={18} strokeLinecap="round" strokeDasharray={2 * Math.PI * (R - 20)} strokeDashoffset={2 * Math.PI * (R - 20) * (1 - ring)} transform={\`rotate(-90 \${R} \${R})\`} />
            <foreignObject x={0} y={0} width={R * 2} height={R * 2}>
              <div style={{ width: R * 2, height: R * 2, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 40 }}>
                <Counter value={scene.chiffre} decimals={scene.decimals} suffix={scene.suffixe} size={portrait ? 82 : 76} />
              </div>
            </foreignObject>
          </svg>
          <div style={{ fontFamily: BODY, fontWeight: 700, fontSize: portrait ? 46 : 44, color: C.ink, maxWidth: portrait ? 900 : 640 }}>{scene.ecran}</div>
        </div>
      </Frame>
    );
  }

  if (scene.type === 'ligne') {
    const card = spring({ frame, fps, config: { damping: 16, stiffness: 100 } });
    const sweep = interpolate(frame - 22, [0, 20], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
    const rows = [['Salaire de base', '1 980,00'], [scene.libelle, null], ['Cotisations salariales', '− 452,18'], ['Net à payer', '1 587,82']];
    const W = portrait ? 920 : 1040;
    return (
      <Frame scene={scene} index={index}>
        <Kinetic text={scene.titre} size={portrait ? 72 : 76} />
        <div style={{ width: W, background: '#fff', borderRadius: 36, padding: '34px 44px', boxShadow: '0 30px 80px rgba(43,52,70,0.14)', transform: \`translateY(\${(1 - card) * 120}px) rotate(\${(1 - card) * -4 - 1}deg)\`, opacity: card }}>
          <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 36, color: C.ink, marginBottom: 14 }}>Bulletin de salaire — exemple</div>
          {rows.map(([label, value], i) => {
            const hit = value === null;
            return (
              <div key={i} style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', padding: '18px 14px', borderBottom: i < 3 ? \`3px dashed \${C.sand}\` : 'none', fontFamily: BODY, fontWeight: 700, fontSize: portrait ? 36 : 34, color: C.ink }}>
                {hit && <div style={{ position: 'absolute', left: 0, top: 6, bottom: 6, width: \`\${sweep * 100}%\`, background: C.peach, borderRadius: 16 }} />}
                <span style={{ position: 'relative' }}>{label}</span>
                <span style={{ position: 'relative' }}>{hit ? <Counter value={scene.chiffre} decimals={scene.decimals} suffix={scene.suffixe} size={portrait ? 36 : 34} delay={26} /> : value + ' €'}</span>
              </div>
            );
          })}
        </div>
      </Frame>
    );
  }

  if (scene.type === 'etapes' || scene.type === 'resume') {
    const items = scene.etapes.length ? scene.etapes : [scene.ecran];
    const span = Math.max(20, (scene.frames - 40) / items.length);
    return (
      <Frame scene={scene} index={index}>
        <Kinetic text={scene.titre} size={portrait ? 80 : 84} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, maxWidth: maxW }}>
          {items.map((it: string, i: number) => {
            const p = spring({ frame: frame - 14 - i * span * 0.55, fps, config: { damping: 14, stiffness: 120 } });
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 26, opacity: p, transform: \`translateX(\${(1 - p) * -60}px)\` }}>
                <div style={{ width: 78, height: 78, borderRadius: 26, background: scene.type === 'resume' ? C.sage : TINTS[i % TINTS.length], display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: DISPLAY, fontSize: 40, color: C.ink, flexShrink: 0 }}>
                  {scene.type === 'resume' ? '✓' : i + 1}
                </div>
                <div style={{ fontFamily: BODY, fontWeight: 700, fontSize: portrait ? 50 : 48, color: C.ink }}>{it}</div>
              </div>
            );
          })}
        </div>
      </Frame>
    );
  }

  return (
    <Frame scene={scene} index={index}>
      <div style={{ display: 'flex', alignItems: portrait ? 'flex-start' : 'center', gap: 56, flexDirection: portrait ? 'column' : 'row' }}>
        <IconCard name={scene.icone} tint={tint} size={portrait ? 230 : 250} />
        <div style={{ maxWidth: portrait ? 920 : 900 }}>
          <Kinetic text={scene.titre} size={portrait ? 80 : 84} delay={6} />
          <div style={{ marginTop: 28, fontFamily: BODY, fontWeight: 700, fontSize: portrait ? 50 : 48, color: C.ink, opacity: interpolate(frame, [18, 34], [0, 0.9], clamp) }}>{scene.ecran}</div>
        </div>
      </div>
    </Frame>
  );
};

/** Transition entre deux scènes, selon le style choisi. */
const presentationFor = (i: number, width: number, height: number) => {
  if (CONFIG.transitions === 'doux') return fade();
  if (CONFIG.transitions === 'creatif') return [clockWipe({ width, height }), flip({ direction: 'from-right' }), wipe({ direction: 'from-top-left' })][i % 3];
  return [slide({ direction: 'from-right' }), wipe({ direction: 'from-left' }), slide({ direction: 'from-bottom' })][i % 3];
};

export const ${componentName}: React.FC = () => {
  useFonts();
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: C.cream }}>
      <Background />
      <TransitionSeries>
        {SCENES.map((scene: any, i: number) => (
          <React.Fragment key={i}>
            <TransitionSeries.Sequence durationInFrames={scene.frames}>
              <Scene scene={scene} index={i} />
            </TransitionSeries.Sequence>
            {i < SCENES.length - 1 && (
              <TransitionSeries.Transition
                presentation={presentationFor(i, width, height) as any}
                timing={CONFIG.transitions === 'doux' ? linearTiming({ durationInFrames: T }) : springTiming({ durationInFrames: T, config: { damping: 200 } })}
              />
            )}
          </React.Fragment>
        ))}
      </TransitionSeries>
      {CONFIG.watermark && (
        <Img src={staticFile('branding/watermark.png')} style={{ position: 'absolute', height: 120, opacity: 0.9, objectFit: 'contain', ...(CONFIG.watermarkCorner.startsWith('top') ? { top: 48 } : { bottom: 48 }), ...(CONFIG.watermarkCorner.endsWith('left') ? { left: 48 } : { right: 48 }) }} />
      )}
    </AbsoluteFill>
  );
};

export const ${componentName}Meta = {
  id: ${JSON.stringify(componentName)},
  durationInFrames: ${totalFrames},
  fps: ${FPS},
  width: ${width},
  height: ${height},
  title: TITLE,
  slug: ${JSON.stringify(slug)},
};
`;
  fs.writeFileSync(path.join(videosDir, `${slug}.tsx`), tsx, 'utf-8');
  return { componentName, totalFrames, width, height };
}

/** Paquets Remotion du moteur Studio (même version que `remotion`). */
export const STUDIO_PACKAGES = ['remotion', '@remotion/cli', '@remotion/transitions', '@remotion/media-utils'];
