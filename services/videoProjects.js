// services/videoProjects.js
// Projet de chaque vidéo : son texte, ses voix, son apparence. Gardé à côté du fichier MP4,
// il permet de modifier la vidéo sans tout refaire (et sans repayer les voix).
//
// Tout est à plat dans DATA_DIR/projets : « <vidéo>.json » et « <vidéo>_1.mp3 »… où
// <vidéo> est le nom du fichier MP4 sans son extension.

import fs from 'fs';
import path from 'path';
import { audioExtension, audioSeconds } from './audioDuration.js';

/** Fichiers d'un projet (exportés et importés avec les vidéos). */
export const PROJECT_FILE = /^[A-Za-z0-9_-]+\.(json|mp3|wav)$/;
const VIDEO_NAME = /^[A-Za-z0-9_-]+$/;

/** Nom d'une vidéo de ClearDoc d'après son adresse (« /data/videos/x.mp4 » → « x »), ou null. */
export function videoName(url) {
  const base = path.basename(String(url || '').split('?')[0], '.mp4');
  return VIDEO_NAME.test(base) ? base : null;
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Voix gardée : fichier, durée et instants des mots (null : à répartir à l'estime). */
function cleanAudio(a) {
  if (!a || !PROJECT_FILE.test(String(a.file)) || /\.json$/.test(a.file) || !finite(a.seconds) || a.seconds <= 0) return null;
  const words = Array.isArray(a.words) && a.words.length && a.words.every((w) => typeof w?.text === 'string' && finite(w.start) && finite(w.end)) ? a.words : null;
  return { file: a.file, seconds: a.seconds, words };
}

export function createVideoProjects(dir) {
  const jsonOf = (name) => path.join(dir, `${name}.json`);

  /** Projet d'une vidéo, ou null (vidéo plus ancienne, fichier abîmé). Les voix dont le fichier manque sont à refaire. */
  function read(name) {
    if (!VIDEO_NAME.test(name || '')) return null;
    let p;
    try { p = JSON.parse(fs.readFileSync(jsonOf(name), 'utf-8')); } catch { return null; }
    if (!p || !Array.isArray(p.scenes) || !p.scenes.length) return null;
    const scenes = p.scenes.filter((s) => s && typeof s.voix === 'string' && s.voix).map((s) => {
      const audio = cleanAudio(s.audio);
      return { ...s, audio: audio && fs.existsSync(path.join(dir, audio.file)) ? audio : null };
    });
    return scenes.length ? { title: String(p.title || ''), look: p.look || {}, scenes } : null;
  }

  /** Garde le projet d'une vidéo terminée ; `soundDir` : où sont ses voix pour l'instant. */
  function save(name, { title, look, scenes }, soundDir) {
    fs.mkdirSync(dir, { recursive: true });
    for (const s of scenes) fs.copyFileSync(path.join(soundDir, s.audio.file), path.join(dir, s.audio.file));
    fs.writeFileSync(jsonOf(name), JSON.stringify({ version: 1, title, look, scenes }));
  }

  function remove(name) {
    if (!VIDEO_NAME.test(name || '') || !fs.existsSync(dir)) return;
    const own = new RegExp(`^${name}(\\.json|_\\d+\\.(mp3|wav))$`);
    for (const f of fs.readdirSync(dir)) if (own.test(f)) fs.rmSync(path.join(dir, f), { force: true });
  }

  return { dir, read, save, remove, has: (name) => Boolean(read(name)) };
}

/**
 * Voix de chaque scène, dans `dir`. Une scène qui a déjà sa voix (`audio`, dans `from`) la
 * garde ; les autres sont lues par `speak` ({ audio, words }, words null sans instants).
 */
export async function recordVoices({ scenes, name, dir, speak, from = null, onVoice = () => {} }) {
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  for (const [i, scene] of scenes.entries()) {
    let audio;
    if (scene.audio && from) {
      const file = `${name}_${i + 1}${path.extname(scene.audio.file)}`;
      fs.copyFileSync(path.join(from, scene.audio.file), path.join(dir, file));
      audio = { ...scene.audio, file };
    } else {
      onVoice(i);
      const { audio: sound, words } = await speak(scene.voix);
      const file = `${name}_${i + 1}.${audioExtension(sound)}`;
      fs.writeFileSync(path.join(dir, file), sound);
      // Fichier illisible : durée estimée à 128 kbps.
      const seconds = Math.max(audioSeconds(sound) || sound.length / (128 * 1024 / 8), words?.length ? words.at(-1).end : 0);
      audio = { file, seconds, words: words?.length ? words : null };
    }
    out.push({ ...scene, audio });
  }
  return out;
}
