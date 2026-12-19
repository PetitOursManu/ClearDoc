/**
 * Modifier une vidéo : projet gardé avec elle, voix réutilisées, apparence, place des
 * textes et du logo, et jamais la vidéo publiée touchée avant validation.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import Database from 'better-sqlite3';
import { createAdminActions, AdminActionError } from '../server/adminActions.js';
import { createVideosRouter } from '../server/routes/videos.js';
import { safeEntry } from '../server/backup.js';
import { createVideoMaker } from '../services/videoMaker.js';
import { createVideoProjects, videoName } from '../services/videoProjects.js';
import { pngSize, resolveLook, studioLayout, LOOK_SETTINGS } from '../services/videoLook.js';
import { FORMATS, normalizeScenes } from '../services/videoStudio.js';

/** Son WAV muet. */
function wav(seconds, rate = 24000) {
  const b = Buffer.alloc(44 + Math.round(seconds * rate) * 2);
  b.write('RIFF', 0); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  return b;
}
/** En-tête d'un PNG de cette taille. */
const png = (width, height) => { const b = Buffer.alloc(33); b.write('\x89PNG\r\n\x1a\n', 0, 'latin1'); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20); return b; };

const SCRIPT = [
  { type: 'intro', titre: 'Le net', voix: 'Bonjour, parlons du net.', ecran: 'Ce que vous recevez', icone: 'wallet' },
  { type: 'chiffre', titre: 'Exemple', voix: 'Par exemple, 1 500 euros.', ecran: 'Un exemple', icone: 'coins', chiffre: 1500, suffixe: '€' },
  { type: 'resume', titre: 'À retenir', voix: 'C’est la somme versée.', ecran: 'À retenir', icone: 'check', etapes: ['Après cotisations', 'Versé'] },
];

describe('apparence', () => {
  test('valeur demandée, sinon réglage, sinon défaut ; rien d’inattendu ne passe', () => {
    const settings = { VIDEO_TEXT_SIZE: 'grand', VIDEO_CAPTIONS: '0', VIDEO_PALETTE: 'ciel' };
    const look = resolveLook({ textSize: 'tresgrand', palette: 'red;}', accent: 'javascript:x', engine: 'nope', bgAngle: '9999', captions: undefined }, (k) => settings[k] || null);
    assert.deepEqual([look.textSize, look.palette, look.accent, look.engine, look.bgAngle, look.captions], ['tresgrand', 'ciel', '#dc2626', 'studio', 360, false]);
    assert.deepEqual([resolveLook(null).captions, resolveLook({ captions: false }).captions], [true, false]);
    assert.ok(LOOK_SETTINGS.includes('VIDEO_CAPTION_LOGO'));
  });

  test('sous-titres et logo : s’écarter, passer devant ou derrière', () => {
    const place = (fields, logo = { width: 300, height: 120 }, format = 'landscape') => studioLayout(resolveLook({ format, ...fields }), FORMATS[format], logo);
    const usual = place({}, null);
    assert.deepEqual([usual.caption.width, usual.caption.edge, usual.logo], [1500, 64, null]);
    const beside = place({});
    assert.equal(beside.caption.width, 1920 - 2 * (48 + 300 + 24), 'moins larges : ils s’arrêtent avant le logo');
    assert.equal(beside.logo.behind, false);
    const above = place({}, { width: 800, height: 120 });
    assert.deepEqual([above.caption.width, above.caption.edge], [1500, 48 + 120 + 24], 'logo très large : ils passent au-dessus');
    assert.ok(above.bottom >= above.caption.edge + 120, 'les textes leur laissent la place');
    assert.deepEqual([place({ captionLogo: 'dessus' }).caption.width, place({ captionLogo: 'dessus' }).logo.behind], [1500, true]);
    assert.equal(place({ captionLogo: 'dessous' }).logo.behind, false);
    assert.equal(place({ wmPosition: 'top-right' }).caption.width, 1500, 'logo de l’autre côté : rien à faire');
    assert.equal(place({}, { width: 300, height: 120 }, 'portrait').caption.edge, 192);
    const right = place({ textH: 'droite', textSize: 'grand', captionPosition: 'haut' });
    assert.deepEqual([right.mascot.left, right.text, right.caption.top], [true, 1.15, true]);
    assert.deepEqual([usual.mascot.bottom, beside.mascot.bottom, right.mascot.bottom], [150, 192, 150], 'Cleary au-dessus du logo');
    const tall = place({ captionSize: 'grand' }, { width: 300, height: 120 }, 'portrait');
    assert.ok(tall.mascot.bottom >= tall.caption.edge + 175, 'Cleary au-dessus des sous-titres');
    assert.ok(right.top > 110);
  });

  test('taille d’un logo lue dans le fichier', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-png-'));
    fs.writeFileSync(path.join(dir, 'a.png'), png(640, 200));
    fs.writeFileSync(path.join(dir, 'b.png'), 'pas une image');
    assert.deepEqual(pngSize(path.join(dir, 'a.png')), { width: 640, height: 200 });
    assert.equal(pngSize(path.join(dir, 'b.png')), null);
    assert.equal(pngSize(path.join(dir, 'absent.png')), null);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('scènes modifiées : ordre et types de l’admin respectés', () => {
    const moved = [SCRIPT[1], SCRIPT[0], SCRIPT[2]];
    assert.deepEqual(normalizeScenes({ scenes: moved }, { edited: true }).map((s) => s.type), ['chiffre', 'intro', 'resume']);
    assert.equal(normalizeScenes({ scenes: moved })[0].type, 'intro', 'texte neuf : toujours une introduction d’abord');
    const classic = SCRIPT.map(({ titre, voix, ecran, icone }) => ({ titre, voix, ecran, icone }));
    assert.deepEqual(normalizeScenes({ scenes: classic }, { edited: true }).map((s) => s.type), ['intro', 'idee', 'resume'], 'venues du style classique');
  });
});

describe('projets', () => {
  test('nom d’une vidéo d’après son adresse', () => {
    assert.equal(videoName('/data/videos/net_a_payer_mabc.mp4?t=1'), 'net_a_payer_mabc');
    for (const bad of ['', null, '/data/videos/..', '/data/videos/a b.mp4']) assert.equal(videoName(bad), null);
  });

  test('export et import : seulement les fichiers d’un projet', () => {
    assert.deepEqual(safeEntry('files/projets/net_1.mp3'), { dir: 'projets', file: 'net_1.mp3' });
    assert.ok(safeEntry('files/projets/net.json'));
    for (const bad of ['files/projets/a.js', 'files/projets/../x.json', 'files/constructor/a.json', 'files/autre/a.json']) assert.equal(safeEntry(bad), null);
  });
});

describe('créer et modifier', () => {
  let root; let dataDir; let db; let actions; let projects; let maker; let base; let server;
  let spoken; let asked; let answers; let rendered; let failRender; let clock; let allowed;
  const settings = new Map();
  const file = (url) => path.join(dataDir, 'videos', path.basename(url));
  const codeOf = (i) => rendered[i].code;

  before(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-modifier-'));
    dataDir = path.join(root, 'data');
    db = new Database(':memory:');
    db.exec("CREATE TABLE documents (id TEXT PRIMARY KEY, title TEXT, description TEXT, video_url TEXT)");
    const getSetting = (k) => settings.get(k) ?? null;
    projects = createVideoProjects(path.join(dataDir, 'projets'));
    actions = createAdminActions({
      db, getSetting, setSetting: (k, v) => settings.set(k, v), delSetting: (k) => settings.delete(k),
      uploadsDir: root, videosDir: path.join(dataDir, 'videos'), watermarkPath: path.join(dataDir, 'branding', 'watermark.png'), videoProjects: projects,
    });
    maker = createVideoMaker({
      dataDir, getSetting, projects, now: () => ++clock,
      ai: {
        speak: async (text) => { spoken.push(text); return { audio: wav(1), words: null }; },
        writeText: async (prompt) => { asked.push(prompt); return JSON.stringify({ scenes: answers.shift() }); },
      },
      videoEngine: { dir: path.join(dataDir, 'moteur-video'), status: () => ({ installed: true, missing: [], installing: false }) },
      render: async ({ componentName, publicDir, output }) => {
        if (failRender) throw new Error('rendu impossible');
        const dir = path.join(path.dirname(publicDir), 'src', 'videos');
        const [tsx] = fs.readdirSync(dir);
        rendered.push({ componentName, code: fs.readFileSync(path.join(dir, tsx), 'utf-8'), sounds: fs.readdirSync(path.join(publicDir, 'audio')) });
        fs.mkdirSync(path.dirname(output), { recursive: true });
        fs.writeFileSync(output, `vidéo ${rendered.length}`);
      },
    });
    const app = express();
    app.use(express.json());
    app.use(createVideosRouter({
      db, getSetting, actions, maker, projects,
      requireFullAdmin: (req, _res, next) => { req.account = { role: 'admin', disabled: 0, can_generate_videos: allowed }; next(); },
      sendActionError: (res, err) => res.status(err instanceof AdminActionError ? err.status : 500).json({ error: err.message }),
    }));
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}/api/admin/videos`;
  });
  after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(root, { recursive: true, force: true }); });
  beforeEach(() => {
    [spoken, asked, answers, rendered, failRender, clock, allowed] = [[], [], [], [], false, 1000, 1];
    settings.clear();
    fs.rmSync(dataDir, { recursive: true, force: true });
    db.exec("DELETE FROM documents; INSERT INTO documents VALUES ('d1', 'Net à payer', '<p>La somme versée</p>', NULL), ('d2', 'Brut', '<p>x</p>', NULL)");
  });

  /** Appel d'une route qui avance par étapes : la dernière nouvelle. */
  async function run(route, body) {
    const res = await fetch(`${base}/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return (await res.text()).split('\n\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5))).at(-1);
  }
  const get = async (route) => (await fetch(`${base}/${route}`)).json();
  const post = async (route, body) => { const r = await fetch(`${base}/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); return r.json(); };

  test('changer l’apparence et l’ordre : aucune IA, aucune voix refaite', async () => {
    const first = await run('generate/d1', { look: { captionLogo: 'dessous' }, script: SCRIPT });
    assert.ok(first.done, JSON.stringify(first));
    assert.equal(spoken.length, 3);
    const { project } = await get(`project?video=${encodeURIComponent(first.videoUrl)}`);
    assert.deepEqual(project.scenes.map((s) => [s.titre, s.source, s.seconds]), [['Le net', 0, 1], ['Exemple', 1, 1], ['À retenir', 2, 1]]);
    assert.equal(project.scenes[0].audio, undefined, 'les fichiers du serveur ne sont pas montrés');
    assert.equal(project.look.captionLogo, 'dessous');

    const order = [project.scenes[2], project.scenes[0], project.scenes[1]];
    const next = await run('remake/d1', { videoUrl: first.videoUrl, mode: 'garder', look: { ...project.look, textSize: 'grand', textH: 'centre', palette: 'menthe' }, scenes: order });
    assert.ok(next.done, JSON.stringify(next));
    assert.deepEqual([spoken.length, asked.length], [3, 0]);
    assert.notEqual(next.videoUrl, first.videoUrl);
    assert.match(codeOf(1), /"text":1\.15,"h":"centre"/);
    assert.match(codeOf(1), /#F3FAF4/);
    assert.ok(codeOf(1).indexOf('À retenir') < codeOf(1).indexOf('Le net'), 'nouvel ordre');
    assert.equal(rendered[1].sounds.length, 3);
    assert.ok(!fs.existsSync(file(first.videoUrl)), 'l’essai remplacé, jamais publié, est supprimé');
    assert.equal((await get('pending')).pending.videoUrl, next.videoUrl);
  });

  test('dès la création : apparence et ordre choisis, sans voix fournie par le navigateur', async () => {
    settings.set('VIDEO_TEXT_SIZE', 'petit');
    const script = [{ ...SCRIPT[1], audio: { file: '../../cleardoc.db', seconds: 1 } }, SCRIPT[0], SCRIPT[2]];
    const made = await run('generate/d1', { look: { textV: 'bas', captionPosition: 'haut', palette: 'lavande' }, script });
    assert.ok(made.done, JSON.stringify(made));
    assert.deepEqual(spoken, [SCRIPT[1].voix, SCRIPT[0].voix, SCRIPT[2].voix]);
    assert.match(codeOf(0), /"text":0\.85,"h":"gauche","v":"bas"/, 'choix de cette vidéo, et réglages habituels pour le reste');
    assert.match(codeOf(0), /#FAF6FE/);
    const { project } = await get(`project?video=${encodeURIComponent(made.videoUrl)}`);
    assert.deepEqual(project.scenes.map((s) => s.type), ['chiffre', 'intro', 'resume']);
    assert.equal(settings.get('VIDEO_PALETTE'), undefined, 'les réglages habituels ne changent pas');
  });

  test('texte de voix corrigé : seule cette voix est refaite ; une section peut être retirée', async () => {
    const first = await run('generate/d1', { script: SCRIPT });
    const { project } = await get(`project?video=${encodeURIComponent(first.videoUrl)}`);
    spoken = [];
    const scenes = [project.scenes[0], { ...project.scenes[1], voix: 'Par exemple, 1 600 euros.', chiffre: 1600 }];
    assert.ok((await run('remake/d1', { videoUrl: first.videoUrl, mode: 'garder', look: project.look, scenes })).done);
    assert.deepEqual(spoken, ['Par exemple, 1 600 euros.']);
    assert.match(codeOf(1), /"chiffre":1600/);
    assert.equal(rendered[1].sounds.length, 2);
  });

  test('l’IA refait l’affichage : voix gardées mot pour mot', async () => {
    const first = await run('generate/d1', { script: SCRIPT });
    spoken = [];
    answers = [[{ type: 'intro', titre: 'Votre net', ecran: 'Nouveau', icone: 'heart', voix: 'texte inventé' }, { type: 'ligne', titre: 'Sur la fiche', libelle: 'Net', chiffre: 1500, suffixe: '€' }]];
    const next = await run('remake/d1', { videoUrl: first.videoUrl, mode: 'affichage' });
    assert.ok(next.done, JSON.stringify(next));
    assert.equal(spoken.length, 0);
    assert.match(asked[0], /ne change pas/);
    assert.match(asked[0], /2\. Par exemple, 1 500 euros\./);
    const { project } = await get(`project?video=${encodeURIComponent(next.videoUrl)}`);
    assert.deepEqual(project.scenes.map((s) => [s.titre, s.voix]), [['Votre net', SCRIPT[0].voix], ['Sur la fiche', SCRIPT[1].voix], ['À retenir', SCRIPT[2].voix]], 'scène oubliée par l’IA : gardée');
  });

  test('tout refaire : nouveau texte, nouvelles voix ; possible même sans projet', async () => {
    fs.mkdirSync(path.join(dataDir, 'videos'), { recursive: true });
    fs.writeFileSync(file('ancienne_d1.mp4'), 'ancienne');
    db.prepare("UPDATE documents SET video_url = '/data/videos/ancienne_d1.mp4' WHERE id = 'd1'").run();
    assert.deepEqual(await get('project?video=/data/videos/ancienne_d1.mp4'), { project: null });
    assert.match((await run('remake/d1', { videoUrl: '/data/videos/ancienne_d1.mp4', mode: 'garder' })).error, /refaire entièrement/);
    answers = [SCRIPT];
    const next = await run('remake/d1', { videoUrl: '/data/videos/ancienne_d1.mp4', mode: 'tout', look: { engine: 'classique' } });
    assert.ok(next.done, JSON.stringify(next));
    assert.equal(spoken.length, 3);
    assert.match(codeOf(0), /const THEME =/);
  });

  test('la vidéo publiée reste en ligne jusqu’à la validation, puis disparaît avec son projet', async () => {
    const first = await run('generate/d1', { script: SCRIPT });
    await post('publish/d1', { videoUrl: first.videoUrl });
    const next = await run('remake/d1', { videoUrl: first.videoUrl, mode: 'garder' });
    assert.equal(db.prepare("SELECT video_url FROM documents WHERE id = 'd1'").get().video_url, first.videoUrl);
    assert.equal(fs.readFileSync(file(first.videoUrl), 'utf-8'), 'vidéo 1', 'fichier publié intact');

    // Rejetée : la version publiée et son projet restent.
    await post('discard', { videoUrl: next.videoUrl });
    assert.ok(!fs.existsSync(file(next.videoUrl)) && projects.has(videoName(first.videoUrl)) && !projects.has(videoName(next.videoUrl)));
    assert.equal((await get('pending')).pending, null);

    const again = await run('remake/d1', { videoUrl: first.videoUrl, mode: 'garder' });
    await post('publish/d1', { videoUrl: again.videoUrl });
    assert.ok(!fs.existsSync(file(first.videoUrl)) && fs.existsSync(file(again.videoUrl)));
    assert.deepEqual(fs.readdirSync(projects.dir).filter((f) => f.endsWith('.json')), [`${videoName(again.videoUrl)}.json`]);
    await fetch(`${base}/d1`, { method: 'DELETE' });
    assert.deepEqual(fs.readdirSync(projects.dir), []);
  });

  test('échec du rendu : ce qui existait reste ; vidéo d’une autre explication refusée', async () => {
    const first = await run('generate/d1', { script: SCRIPT });
    failRender = true;
    assert.match((await run('remake/d1', { videoUrl: first.videoUrl, mode: 'garder' })).error, /rendu impossible/);
    assert.ok(fs.existsSync(file(first.videoUrl)));
    assert.equal((await get('pending')).pending.videoUrl, first.videoUrl);
    assert.equal((await get('pending')).rendering, false);
    assert.match((await run('remake/d2', { videoUrl: first.videoUrl, mode: 'garder' })).error, /rechargez/);
    allowed = 0;
    assert.match((await run('remake/d1', { videoUrl: first.videoUrl, mode: 'garder' })).error, /pas autorisé/);
  });

  test('voix choisies par le navigateur ignorées ; voix au fichier perdu refaite', async () => {
    const first = await run('generate/d1', { script: SCRIPT });
    const name = videoName(first.videoUrl);
    spoken = [];
    const forged = [{ ...SCRIPT[0], source: 9, audio: { file: '../../cleardoc.db', seconds: 1 } }];
    assert.ok((await run('remake/d1', { videoUrl: first.videoUrl, mode: 'garder', scenes: forged })).done);
    assert.deepEqual(spoken, [SCRIPT[0].voix]);
    assert.ok(!projects.has(name), 'essai remplacé');

    const second = await run('generate/d1', { script: SCRIPT });
    fs.rmSync(path.join(projects.dir, `${videoName(second.videoUrl)}_2.wav`));
    spoken = [];
    assert.ok((await run('remake/d1', { videoUrl: second.videoUrl, mode: 'garder' })).done);
    assert.deepEqual(spoken, [SCRIPT[1].voix]);
  });
});
