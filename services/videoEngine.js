// services/videoEngine.js
// Moteur vidéo : Remotion, son navigateur et les paquets des scènes.
//
// Il est installé dans le dossier des données (DATA_DIR/moteur-video) et non avec le
// programme : un déploiement de ClearDoc remplace le programme, jamais les données.
//
// Une mise à jour est installée à côté, essayée avec une vraie petite vidéo, puis prend
// la place de l'ancienne. Si quelque chose échoue, l'ancienne version reste en service.

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { prepareWorkspace, renderVideo, updateRoot } from './videoGenerator.js';
import { FORMATS, generateStudioTSX, normalizeScenes, STUDIO_PACKAGES } from './videoStudio.js';
import { resolveLook, studioLayout } from './videoLook.js';
import { recordVoices } from './videoProjects.js';

/** Remotion 5 changera sa licence et son fonctionnement : ClearDoc reste sur la version qu'il connaît. */
export const REMOTION_MAJOR = 4;
const REGISTRY = 'https://registry.npmjs.org/remotion';
const LATEST_TTL = 60 * 60 * 1000;
/** Paquets de ClearDoc utilisés par les scènes, à la version demandée par son package.json. */
const SCENE_PACKAGES = ['react', 'react-dom', 'lucide-react', '@fontsource/fredoka', '@fontsource/nunito'];

const STABLE = /^(\d+)\.(\d+)\.(\d+)$/;
const parts = (v) => (STABLE.exec(String(v || '')) || []).slice(1).map(Number);

/** `a` est-elle plus récente que `b` ? (versions stables seulement) */
export function isNewer(a, b) {
  const [x, y] = [parts(a), parts(b)];
  if (!x.length || !y.length) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch { return null; } };

/** Lance un programme ; sa sortie va à `log`. */
function runProgram(program, args, { cwd, log, shell = false }) {
  return new Promise((resolve, reject) => {
    const proc = spawn(program, args, { cwd, shell });
    let tail = '';
    const keep = (d) => { tail = (tail + d).slice(-600); log?.(d.toString()); };
    proc.stdout.on('data', keep);
    proc.stderr.on('data', keep);
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Commande terminée avec le code ${code} : ${tail.trim()}`))));
  });
}

/** Son WAV muet, pour l'essai. */
function silence(seconds, rate = 24000) {
  const data = Math.round(seconds * rate) * 2;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(data, 40);
  return b;
}

/** Vraie petite vidéo (1 seconde, petite taille) : scènes, transition, son, police et icônes. */
async function renderSample(engineDir) {
  const work = prepareWorkspace(engineDir);
  const scenes = normalizeScenes({ scenes: [
    { type: 'intro', titre: 'Essai du moteur', voix: 'Essai du moteur.' },
    { type: 'resume', titre: 'Terminé', voix: 'Le moteur fonctionne.' },
  ] });
  const voiced = await recordVoices({ scenes, name: 'essai', dir: work.audioDir, speak: async () => ({ audio: silence(0.5), words: null }) });
  const look = resolveLook({});
  const { componentName } = generateStudioTSX({ titre: 'Essai', scenes: voiced, slug: 'essai', videosDir: work.videosCodeDir, look, layout: studioLayout(look, FORMATS.landscape) });
  updateRoot({ videosDir: work.videosCodeDir, rootPath: work.rootPath });
  await renderVideo({
    componentName, engineDir, publicDir: work.publicDir, output: path.join(work.root, 'essai.mp4'),
    quality: 'light', extraArgs: ['--scale=0.25', '--frames=0-29'], timeoutMs: 10 * 60 * 1000,
  });
  fs.rmSync(work.root, { recursive: true, force: true });
}

/** Sous Windows, un antivirus tient parfois un dossier quelques instants. */
async function moveDir(from, to) {
  for (let i = 0; ; i += 1) {
    try { fs.renameSync(from, to); return; } catch (err) {
      if (i >= 10 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/**
 * @param {object} o
 * @param {string} o.dataDir  dossier des données (DATA_DIR)
 * @param {string} o.appDir   dossier de ClearDoc (son package.json donne la version des paquets des scènes)
 * @param {typeof fetch} [o.fetchImpl]
 * @param {typeof runProgram} [o.run]
 * @param {(engineDir: string) => Promise<void>} [o.tryOut]  essai avant de remplacer l'ancienne version
 */
export function createVideoEngine({ dataDir, appDir, fetchImpl = fetch, now = Date.now, run = runProgram, tryOut = renderSample }) {
  const dir = path.join(dataDir, 'moteur-video');
  const fresh = `${dir}.nouveau`;
  const old = `${dir}.ancien`;
  const packages = [...STUDIO_PACKAGES, ...SCENE_PACKAGES];
  let installing = false;
  let known = null;

  const remove = (target) => fs.promises.rm(target, { recursive: true, force: true, maxRetries: 5 });

  // Arrêt du serveur en pleine mise à jour : on remet l'ancienne version, et on jette les restes.
  if (!fs.existsSync(dir) && fs.existsSync(old)) fs.renameSync(old, dir);
  for (const left of [old, fresh]) if (fs.existsSync(left)) remove(left).catch(() => {});

  const sceneVersions = () => {
    const wanted = readJson(path.join(appDir, 'package.json'))?.dependencies || {};
    return Object.fromEntries(SCENE_PACKAGES.map((p) => [p, wanted[p] || 'latest']));
  };

  /** `missing` : paquets absents, ou à une autre version que celle que ClearDoc demande maintenant. */
  function status() {
    const version = readJson(path.join(dir, 'node_modules', 'remotion', 'package.json'))?.version || null;
    const installed = Boolean(version);
    const has = readJson(path.join(dir, 'package.json'))?.dependencies || {};
    const wanted = sceneVersions();
    const missing = packages.filter((p) => !fs.existsSync(path.join(dir, 'node_modules', ...p.split('/'))) || (wanted[p] && has[p] !== wanted[p]));
    return { installed, version, missing: installed ? missing : [], installing };
  }

  /** Dernière version utilisable de Remotion, et la version majeure suivante si elle est sortie. */
  async function latest() {
    if (known && now() - known.at < LATEST_TTL) return known.value;
    const get = async (url, headers = {}) => {
      const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`npm répond ${res.status}`);
      return res.json();
    };
    let version;
    let next = null;
    try {
      ({ version } = await get(`${REGISTRY}/latest`));
      if (parts(version)[0] !== REMOTION_MAJOR) {
        next = version;
        const all = Object.keys((await get(REGISTRY, { accept: 'application/vnd.npm.install-v1+json' })).versions || {});
        version = all.filter((v) => parts(v)[0] === REMOTION_MAJOR).reduce((best, v) => (!best || isNewer(v, best) ? v : best), null);
      }
    } catch (err) {
      throw new Error(`Impossible de connaître la dernière version de Remotion : ${err.message}`);
    }
    if (!STABLE.test(version || '')) throw new Error('Version de Remotion introuvable');
    known = { at: now(), value: { version, next } };
    return known.value;
  }

  /** Installe la dernière version, ou met à jour. `log` reçoit le journal. */
  async function install(log = () => {}) {
    if (installing) throw new Error('Une installation est déjà en cours');
    installing = true;
    const before = status();
    try {
      const { version } = await latest();
      log(`Remotion ${version}${before.installed ? ` (version actuelle : ${before.version})` : ''}`);
      await remove(fresh);
      fs.mkdirSync(fresh, { recursive: true });
      // Tous les paquets @remotion/* doivent avoir exactement la version de `remotion`.
      const dependencies = { ...Object.fromEntries(STUDIO_PACKAGES.map((p) => [p, version])), ...sceneVersions() };
      fs.writeFileSync(path.join(fresh, 'package.json'), JSON.stringify({ name: 'cleardoc-moteur-video', private: true, dependencies }, null, 2));

      log('1/3 Téléchargement de Remotion…');
      // Par le shell : sous Windows, npm est un fichier de commandes.
      await run('npm install --omit=dev --no-audit --no-fund --loglevel=error', [], { cwd: fresh, log, shell: true });
      log('2/3 Téléchargement du navigateur de rendu…');
      await run(process.execPath, [path.join(fresh, 'node_modules', '@remotion', 'cli', 'remotion-cli.js'), 'browser', 'ensure'], { cwd: fresh, log });
      log('3/3 Essai : création d’une petite vidéo…');
      await tryOut(fresh);

      await remove(old);
      if (fs.existsSync(dir)) await moveDir(dir, old);
      try {
        await moveDir(fresh, dir);
      } catch (err) {
        if (fs.existsSync(old)) await moveDir(old, dir);
        throw err;
      }
      await remove(old).catch(() => {});
      log(`Le moteur ${version} est prêt.`);
      return version;
    } catch (err) {
      await remove(fresh).catch(() => {});
      throw new Error(`${err.message}${before.installed ? ` — L’ancienne version (${before.version}) reste en service.` : ''}`);
    } finally {
      installing = false;
    }
  }

  async function uninstall() {
    if (installing) throw new Error('Une installation est en cours');
    await remove(dir);
  }

  return { dir, status, latest, install, uninstall };
}
