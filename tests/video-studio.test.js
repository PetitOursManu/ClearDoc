/**
 * Tests du moteur vidéo « Studio 2027 » (sans Remotion) : scènes nettoyées,
 * minutage des mots, durée avec transitions, code généré sans injection,
 * voix-off avec horodatage et repli.
 *
 * Lancer : npm test
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeScenes, wordsFromAlignment, estimateWords, studioDuration, generateStudioTSX, timeScenes, FORMATS, FPS,
} from '../services/videoStudio.js';
import { recordVoices } from '../services/videoProjects.js';
import { resolveLook, studioLayout } from '../services/videoLook.js';
import { prepareWorkspace, renderCommand } from '../services/videoGenerator.js';
import { createVideoEngine, isNewer } from '../services/videoEngine.js';

describe('scènes', () => {
  test('types vérifiés, première scène intro, dernière résumé, champs bornés', () => {
    const scenes = normalizeScenes({ scenes: [
      { type: 'chiffre', titre: 'A', voix: 'Bonjour.', chiffre: 12.5, suffixe: '€' },
      { type: 'inconnu', titre: 'B', voix: 'Texte.', icone: 'pas-une-icone' },
      { type: 'chiffre', titre: 'C', voix: 'Sans nombre.', chiffre: 'douze' },
      { type: 'etapes', titre: 'D', voix: 'Une seule étape.', etapes: ['un'] },
      { type: 'idee', titre: 'E', voix: 'Fin.' },
      { type: 'idee', titre: 'F', voix: '' },
    ] });
    assert.deepEqual(scenes.map((s) => s.type), ['intro', 'idee', 'idee', 'idee', 'resume']);
    assert.equal(scenes[1].icone, 'info');
    assert.equal(scenes.length, 5, 'scène sans voix écartée');
  });

  test('ligne et chiffre gardent leur nombre et leurs décimales', () => {
    const [intro, ligne] = normalizeScenes({ scenes: [{ type: 'intro', voix: 'a' }, { type: 'ligne', voix: 'b', chiffre: 120.5, suffixe: '€', libelle: 'Prime de nuit' }] });
    assert.equal(intro.type, 'intro');
    assert.equal(ligne.type, 'ligne');
    assert.equal(ligne.decimals, 2);
    assert.equal(ligne.libelle, 'Prime de nuit');
  });
});

describe('minutage', () => {
  test('mots à partir de l’alignement des caractères', () => {
    const text = 'Le net';
    const words = wordsFromAlignment({
      characters: text.split(''),
      character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5],
      character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
    });
    assert.deepEqual(words, [{ text: 'Le', start: 0, end: 0.2 }, { text: 'net', start: 0.3, end: 0.6 }]);
  });

  test('estimation sans horodatage : toute la durée, dans l’ordre', () => {
    const words = estimateWords('Bonjour à tous', 3);
    assert.equal(words.length, 3);
    assert.ok(Math.abs(words.at(-1).end - 3) < 1e-9);
    assert.ok(words.every((w, i) => i === 0 || w.start >= words[i - 1].end - 1e-9));
  });

  test('durée totale : scènes moins les transitions', () => {
    assert.equal(studioDuration([{ frames: 100 }, { frames: 100 }, { frames: 100 }]), 300 - 2 * 18);
    assert.equal(studioDuration([{ frames: 90 }]), 90);
  });
});

describe('code généré', () => {
  test('textes de l’IA jamais interprétés comme du code', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-studio-'));
    const evil = 'Titre `${process.exit(1)}` </script> "\' \\u2028';
    const scenes = normalizeScenes({ scenes: [{ type: 'intro', titre: evil, voix: evil, ecran: evil }] })
      .map((s) => ({ ...s, audio: { file: 'x.mp3', seconds: 2, words: null } }));
    const look = resolveLook({ format: 'portrait', transitions: 'pas-un-style', accent: 'red;} body{' });
    const r = generateStudioTSX({ titre: evil, scenes, slug: 'test_evil', videosDir: dir, look, layout: studioLayout(look, FORMATS.portrait) });
    const code = fs.readFileSync(path.join(dir, 'test_evil.tsx'), 'utf-8');
    assert.equal(r.width, 1080);
    assert.equal(r.height, 1920);
    // Le titre n'apparaît que dans des littéraux JSON (guillemets échappés), jamais brut dans un gabarit.
    assert.ok(code.includes(`const TITLE = ${JSON.stringify(evil)};`));
    assert.doesNotMatch(code, /\n[^"\n]*\$\{process\.exit/);
    assert.match(code, /"transitions":"dynamique"/);
    assert.match(code, /"accent":"#dc2626"/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('moteur vidéo', () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-moteur-'));
  const write = (file, content = '{}') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
  const APP = { dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1', 'lucide-react': '^0.446.0', '@fontsource/fredoka': '^5.3.1', '@fontsource/nunito': '^5.3.1' } };

  /** Moteur avec un faux npm : « installe » les paquets demandés dans le package.json du dossier. */
  function setup({ latest = '4.0.550', all = [], fail = null, tryOut = async () => {} } = {}) {
    const root = tmp();
    const [dataDir, appDir] = [path.join(root, 'data'), path.join(root, 'app')];
    fs.mkdirSync(dataDir);
    write(path.join(appDir, 'package.json'), JSON.stringify(APP));
    const o = { latest, fail, tryOut, commands: [] };
    const engine = () => createVideoEngine({
      dataDir, appDir, now: () => o.time ?? 0,
      fetchImpl: async (url) => (o.latest ? new Response(JSON.stringify(url.endsWith('/latest') ? { version: o.latest } : { versions: Object.fromEntries(all.map((v) => [v, {}])) })) : new Response('', { status: 503 })),
      run: async (program, args, { cwd, shell }) => {
        o.commands.push(shell ? program : args.slice(1).join(' '));
        if (o.fail) throw new Error(o.fail);
        if (!shell) return;
        for (const [name, version] of Object.entries(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'))).dependencies)) {
          write(path.join(cwd, 'node_modules', ...name.split('/'), 'package.json'), JSON.stringify({ version }));
        }
      },
      tryOut: (dir) => o.tryOut(dir),
    });
    return { o, root, dataDir, appDir, engine, clean: () => fs.rmSync(root, { recursive: true, force: true }) };
  }

  test('versions comparées comme des nombres', () => {
    assert.ok(isNewer('4.0.1000', '4.0.999'));
    assert.ok(!isNewer('4.0.9', '4.0.10'));
    assert.ok(!isNewer('4.1.0-alpha12', '4.0.550'), 'une version d’essai n’est jamais proposée');
  });

  test('installé avec les données : toujours là après un redéploiement', async () => {
    const t = setup();
    const first = t.engine();
    assert.deepEqual(first.status(), { installed: false, version: null, missing: [], installing: false });
    const tried = [];
    t.o.tryOut = async (dir) => { tried.push(path.basename(dir)); assert.equal(first.status().installing, true); };
    await first.install();
    assert.deepEqual(tried, ['moteur-video.nouveau'], 'essayé avant d’être mis en service');
    assert.equal(first.dir, path.join(t.dataDir, 'moteur-video'));
    assert.match(t.o.commands[0], /^npm install /);
    assert.equal(t.o.commands[1], 'browser ensure');
    // Redéploiement : nouveau programme, mêmes données.
    assert.deepEqual(t.engine().status(), { installed: true, version: '4.0.550', missing: [], installing: false });
    assert.deepEqual(fs.readdirSync(t.dataDir), ['moteur-video'], 'aucun reste');
    t.clean();
  });

  test('mise à jour : remplace l’ancienne ; un essai raté la laisse en service', async () => {
    const t = setup();
    const engine = t.engine();
    await engine.install();
    t.o.latest = '4.0.560';
    t.o.time = 2 * 60 * 60 * 1000;
    t.o.tryOut = async () => { throw new Error('rendu impossible'); };
    await assert.rejects(engine.install(), /rendu impossible.*ancienne version \(4\.0\.550\) reste en service/);
    assert.deepEqual([engine.status().version, engine.status().installing], ['4.0.550', false]);
    t.o.tryOut = async () => {};
    await engine.install();
    assert.equal(engine.status().version, '4.0.560');
    assert.deepEqual(fs.readdirSync(t.dataDir), ['moteur-video']);
    t.clean();
  });

  test('téléchargement raté, npm muet, deux installations à la fois : message clair', async () => {
    const t = setup({ fail: 'plus de place' });
    const engine = t.engine();
    await assert.rejects(engine.install(), (e) => /plus de place/.test(e.message) && !/ancienne version/.test(e.message));
    assert.deepEqual(fs.readdirSync(t.dataDir), []);
    t.o.fail = null;
    t.o.latest = null;
    t.o.time = 2 * 60 * 60 * 1000;
    await assert.rejects(engine.install(), /dernière version de Remotion/);
    t.o.latest = '4.0.550';
    let release;
    t.o.tryOut = () => new Promise((r) => { release = r; });
    const running = engine.install();
    await assert.rejects(engine.install(), /déjà en cours/);
    await assert.rejects(engine.uninstall(), /en cours/);
    while (!release) await new Promise((r) => setTimeout(r, 5));
    release();
    await running;
    await engine.uninstall();
    assert.equal(engine.status().installed, false);
    t.clean();
  });

  test('Remotion 5 sorti : on reste sur la plus récente des 4', async () => {
    const t = setup({ latest: '5.0.2', all: ['4.0.99', '4.0.600', '4.1.0-alpha3', '4.0.580', '5.0.2'] });
    assert.deepEqual(await t.engine().latest(), { version: '4.0.600', next: '5.0.2' });
    t.clean();
  });

  test('arrêt du serveur pendant l’échange : l’ancienne version est remise en place', async () => {
    const t = setup();
    await t.engine().install();
    fs.renameSync(path.join(t.dataDir, 'moteur-video'), path.join(t.dataDir, 'moteur-video.ancien'));
    fs.mkdirSync(path.join(t.dataDir, 'moteur-video.nouveau'));
    assert.equal(t.engine().status().version, '4.0.550');
    t.clean();
  });

  test('ClearDoc demande un autre paquet ou une autre version : mise à jour demandée', async () => {
    const t = setup();
    const engine = t.engine();
    await engine.install();
    write(path.join(t.appDir, 'package.json'), JSON.stringify({ dependencies: { ...APP.dependencies, 'lucide-react': '^0.500.0' } }));
    assert.deepEqual(engine.status().missing, ['lucide-react']);
    t.clean();
  });

  test('dossier de travail : seuls les sons et le filigrane, jamais la base ni les sauvegardes', () => {
    const root = tmp();
    write(path.join(root, 'watermark.png'), 'png');
    const engineDir = path.join(root, 'moteur-video');
    write(path.join(engineDir, 'rendu', 'src', 'videos', 'ancienne.tsx'), 'x');
    const work = prepareWorkspace(engineDir, path.join(root, 'watermark.png'));
    assert.equal(work.watermark, true);
    assert.deepEqual(fs.readdirSync(work.publicDir).sort(), ['audio', 'branding']);
    assert.deepEqual(fs.readdirSync(work.videosCodeDir), [], 'le code des vidéos d’avant est retiré');
    assert.equal(prepareWorkspace(engineDir, path.join(root, 'absent.png')).watermark, false);
    const args = renderCommand({ componentName: 'X', engineDir, publicDir: work.publicDir, output: path.join(root, 'videos', 'prime_1.mp4'), quality: 'light' });
    assert.ok(args[0].startsWith(path.join(engineDir, 'node_modules')));
    assert.ok(args.includes(path.join(root, 'videos', 'prime_1.mp4')));
    assert.ok(args.includes(`--public-dir=${work.publicDir}`));
    assert.ok(args.includes('--crf=28'));
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe('voix-off', () => {
  const scenes = [{ id: 'scene1', voix: 'Le net', frames: 0 }];

  test('avec horodatage : fichier écrit, durée et mots exacts', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-audio-'));
    const said = [];
    const speak = async (text) => {
      said.push(text);
      return {
        audio: Buffer.from('ID3fake'),
        words: wordsFromAlignment({ characters: 'Le net'.split(''), character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5], character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 2.0] }),
      };
    };
    const [s] = timeScenes(await recordVoices({ scenes, name: 'v', dir, speak }));
    assert.deepEqual(said, ['Le net']);
    assert.equal(fs.readFileSync(path.join(dir, s.audio.file), 'utf-8'), 'ID3fake');
    assert.equal(s.frames, Math.ceil(2.0 * FPS) + 24);
    assert.deepEqual(s.words.map((w) => w.text), ['Le', 'net']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('sans horodatage : mots estimés', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-audio-'));
    const [s] = timeScenes(await recordVoices({ scenes, name: 'v', dir, speak: async () => ({ audio: Buffer.alloc(32000), words: null }) }));
    assert.ok(s.frames > 24);
    assert.equal(s.words.length, 2);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
