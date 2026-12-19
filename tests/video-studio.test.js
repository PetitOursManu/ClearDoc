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
  normalizeScenes, wordsFromAlignment, estimateWords, studioDuration, generateStudioTSX, generateTimedAudio, FPS,
} from '../services/videoStudio.js';
import { renderCommand } from '../services/videoGenerator.js';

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
      .map((s) => ({ ...s, filename: 'x.mp3', frames: 90, words: estimateWords(s.voix, 2) }));
    const r = generateStudioTSX({ titre: evil, scenes, slug: 'test_evil', videosDir: dir, options: { format: 'portrait', transitions: 'pas-un-style', accent: 'red;} body{' } });
    const code = fs.readFileSync(path.join(dir, 'test_evil.tsx'), 'utf-8');
    assert.equal(r.width, 1080);
    assert.equal(r.height, 1920);
    // Le titre n'apparaît que dans des littéraux JSON (guillemets échappés), jamais brut dans un gabarit.
    assert.ok(code.includes(`const TITLE = ${JSON.stringify(evil)};`));
    assert.doesNotMatch(code, /\n[^"\n]*\$\{process\.exit/);
    assert.match(code, /"transitions":"dynamique"/);
    assert.match(code, /"accent":"#E8744F"/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('dossier de données', () => {
  test('sons et vidéo dans DATA_DIR, pas dans data/ du projet', () => {
    const dataDir = path.join(os.tmpdir(), 'donnees-cleardoc');
    const { args, output } = renderCommand({ componentName: 'X', slug: 'prime_1', dataDir, quality: 'light' });
    assert.equal(output, path.join(dataDir, 'videos', 'prime_1.mp4'));
    assert.ok(args.includes(output));
    assert.ok(args.includes(`--public-dir=${dataDir}`));
    assert.ok(args.includes('--crf=28'));
  });
});

describe('voix-off', () => {
  const scenes = [{ id: 'scene1', voix: 'Le net', frames: 0 }];

  test('avec horodatage : fichier écrit, durée et mots exacts', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-audio-'));
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      return {
        ok: true,
        json: async () => ({
          audio_base64: Buffer.from('ID3fake').toString('base64'),
          alignment: { characters: 'Le net'.split(''), character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5], character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 2.0] },
        }),
      };
    };
    const [s] = await generateTimedAudio({ scenes, slug: 'v', apiKey: 'k', audioDir: dir, fetchImpl });
    assert.match(calls[0], /with-timestamps$/);
    assert.equal(fs.readFileSync(path.join(dir, s.filename), 'utf-8'), 'ID3fake');
    assert.equal(s.frames, Math.ceil(2.0 * FPS) + 24);
    assert.deepEqual(s.words.map((w) => w.text), ['Le', 'net']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('sans horodatage : repli sur la voix simple, mots estimés', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-audio-'));
    const fetchImpl = async (url) => (url.endsWith('with-timestamps')
      ? { ok: false, status: 404, text: async () => '' }
      : { ok: true, arrayBuffer: async () => new Uint8Array(32000).buffer });
    const [s] = await generateTimedAudio({ scenes, slug: 'v', apiKey: 'k', audioDir: dir, fetchImpl });
    assert.ok(s.frames > 24);
    assert.equal(s.words.length, 2);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
