// services/videoMaker.js
// Fabrication des vidéos : texte (IA ou admin) → voix → mise en scène → rendu, et
// modification d'une vidéo existante à partir de son projet (services/videoProjects.js).
//
// Chaque vidéo a son propre fichier : une nouvelle version ne remplace celle que voient
// les visiteurs qu'une fois validée.

import fs from 'fs';
import path from 'path';
import { generateTSX, normalizeClassicScenes, prepareWorkspace, renderVideo, resolveTheme, restageClassicScenes, slugify, stripHtml, updateRoot, writeVideoScript } from './videoGenerator.js';
import { FORMATS, generateStudioTSX, normalizeScenes, restageStudioScenes } from './videoStudio.js';
import { pngSize, resolveLook, studioLayout } from './videoLook.js';
import { recordVoices } from './videoProjects.js';

/** Ce qu'on refait d'une vidéo : rien d'autre que l'apparence, ce qui s'affiche, ou tout. */
export const REMAKE_MODES = ['garder', 'affichage', 'tout'];

const sameText = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();

/**
 * @param {object} o
 * @param {string} o.dataDir
 * @param {(key: string) => string | null} o.getSetting
 * @param {{ writeText: Function, speak: Function }} o.ai  createVideoAi(…)
 * @param {{ dir: string, status: () => object }} o.videoEngine  createVideoEngine(…)
 * @param {ReturnType<import('./videoProjects.js').createVideoProjects>} o.projects
 * @param {typeof renderVideo} [o.render]
 * @param {() => number} [o.now]
 */
export function createVideoMaker({ dataDir, getSetting, ai, videoEngine, projects, render = renderVideo, now = Date.now }) {
  let busy = false;

  /** Un seul rendu à la fois (mémoire et processeur du serveur), sur un moteur complet. */
  async function alone(job) {
    if (busy) throw new Error('Une vidéo est déjà en cours de création. Patientez quelques minutes.');
    // Vérifié avant de dépenser les crédits des services d'IA.
    const state = videoEngine.status();
    if (state.installing) throw new Error('Le moteur vidéo est en cours d’installation. Réessayez dans quelques minutes.');
    if (!state.installed) throw new Error('Le moteur vidéo n’est pas installé : installez-le dans l’onglet « Moteur ».');
    if (state.missing.length) throw new Error(`Il manque ${state.missing.join(', ')} : mettez le moteur à jour dans l’onglet « Moteur ».`);
    busy = true;
    try { return await job(); } finally { busy = false; }
  }

  /** Voix manquantes, mise en scène, rendu ; le projet n'est gardé qu'avec une vidéo réussie. */
  async function build({ doc, look, scenes, send }) {
    const title = doc.title || 'Document';
    const name = `${slugify(title).slice(0, 60)}_${now().toString(36)}`;
    const watermarkPath = path.join(dataDir, 'branding', 'watermark.png');
    const work = prepareWorkspace(videoEngine.dir, look.logo ? watermarkPath : null);

    const toRead = scenes.filter((s) => !s.audio).length;
    send('audio', toRead ? 'Voix-off…' : 'Voix-off gardée', 40);
    const voiced = await recordVoices({
      scenes, name, dir: work.audioDir, speak: ai.speak, from: projects.dir,
      onVoice: (i) => send('audio', `Voix-off de la scène ${i + 1} sur ${scenes.length}…`, 40 + Math.round((i / scenes.length) * 20)),
    });

    send('tsx', 'Mise en scène…', 65);
    const logo = work.watermark ? pngSize(watermarkPath) || { width: 2, height: 1 } : null;
    const common = { titre: title, scenes: voiced, slug: name, videosDir: work.videosCodeDir, look };
    const { componentName } = look.engine === 'studio'
      ? generateStudioTSX({ ...common, layout: studioLayout(look, FORMATS[look.format], logo) })
      : generateTSX({ ...common, theme: resolveTheme(look.theme, look.accent, { mode: look.bgMode, color1: look.bgColor1, color2: look.bgColor2, angle: look.bgAngle }), logo: Boolean(logo) });
    updateRoot({ videosDir: work.videosCodeDir, rootPath: work.rootPath });

    send('render', 'Création de la vidéo (quelques minutes)…', 72);
    await render({ componentName, engineDir: videoEngine.dir, publicDir: work.publicDir, output: path.join(dataDir, 'videos', `${name}.mp4`), quality: look.quality });
    projects.save(name, { title, look, scenes: voiced }, work.audioDir);
    fs.rmSync(work.root, { recursive: true, force: true });
    return { videoUrl: `/data/videos/${name}.mp4`, name };
  }

  const normalizer = (look) => (look.engine === 'studio' ? normalizeScenes : normalizeClassicScenes);

  async function write({ doc, look, send }) {
    send('ai', 'Écriture du texte avec l’IA…', 20);
    return writeVideoScript({ doc, ai, engine: look.engine });
  }

  /** Nouvelle vidéo. `script` : scènes relues par l'admin ; sans elles, l'IA écrit le texte. */
  const create = ({ doc, look: asked, script, send }) => alone(async () => {
    const look = resolveLook(asked, getSetting);
    let scenes;
    if (script) {
      // Ordre et types choisis par l'admin. Une voix nommée par le navigateur est ignorée : elles sont toutes à lire.
      scenes = normalizer(look)({ scenes: script.map((s) => ({ ...s, audio: null })) }, { edited: true });
      if (!scenes.length) throw new Error('Le texte relu est vide');
    } else scenes = await write({ doc, look, send });
    send('ai', `${scenes.length} scènes prêtes`, 35);
    return build({ doc, look, scenes, send });
  });

  /**
   * Nouvelle version d'une vidéo.
   *
   * - « garder » : apparence, ordre et textes choisis par l'admin ; une voix n'est refaite
   *   que si son texte a changé ;
   * - « affichage » : en plus, l'IA refait ce qui s'affiche, d'après les voix gardées ;
   * - « tout » : l'IA réécrit le texte, et toutes les voix sont refaites.
   *
   * `scenes` : celles du projet, réordonnées, retirées ou corrigées ; `source` dit de
   * laquelle chacune vient.
   */
  const remake = ({ doc, name, mode, look: asked, scenes: edited, send }) => alone(async () => {
    if (!REMAKE_MODES.includes(mode)) throw new Error('Choix inconnu');
    const project = projects.read(name);
    if (mode !== 'tout' && !project) throw new Error('Le projet de cette vidéo n’a pas été gardé : il faut la refaire entièrement.');
    const look = resolveLook(asked, (key) => getSetting(key));
    if (mode === 'tout') {
      const scenes = await write({ doc, look, send });
      send('ai', `${scenes.length} scènes prêtes`, 35);
      return build({ doc, look, scenes, send });
    }

    const list = Array.isArray(edited) && edited.length ? edited : project.scenes.map((s, source) => ({ ...s, source }));
    // Les voix viennent du projet seulement, et chacune ne sert qu'une fois : jamais un fichier nommé par le navigateur.
    const withVoice = list.slice(0, 8).map((s) => {
      const from = Number.isInteger(s?.source) ? project.scenes[s.source] : null;
      const kept = from?.audio && sameText(from.voix, s.voix);
      return { ...s, voix: kept ? from.voix : s?.voix, audio: kept ? from.audio : null };
    });
    let scenes = normalizer(look)({ scenes: withVoice }, { edited: true });
    if (!scenes.length) throw new Error('Gardez au moins une section avec un texte pour la voix');
    if (mode === 'affichage') {
      send('ai', 'L’IA refait ce qui s’affiche, sans toucher aux voix…', 20);
      const restage = look.engine === 'studio' ? restageStudioScenes : restageClassicScenes;
      scenes = await restage({ titre: doc.title || 'Document', description: stripHtml(doc.description), scenes, writeText: ai.writeText });
    }
    send('ai', `${scenes.length} scènes prêtes`, 35);
    return build({ doc, look, scenes, send });
  });

  return { create, remake, busy: () => busy };
}
