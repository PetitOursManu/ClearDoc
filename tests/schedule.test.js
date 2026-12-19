/**
 * Contenu programmé : période d'affichage vérifiée, blocs et images montrés
 * seulement pendant leur période, aux visiteurs comme à Cleary.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { cleanPeriod, isShown, nextChange, ScheduleError } from '../server/schedule.js';
import { createInfoBlocks, migrateInfoBlocks } from '../server/infoBlocks.js';
import { collectCorpus } from '../server/agent.js';

const at = (iso) => Date.parse(iso);

describe('période', () => {
  test('heures de n’importe quel fuseau gardées en UTC ; fin après le début', () => {
    assert.deepEqual(cleanPeriod('2026-12-24T09:00:00+01:00', ''), { from: '2026-12-24T08:00:00.000Z', until: null });
    assert.deepEqual(cleanPeriod(null, undefined), { from: null, until: null });
    assert.throws(() => cleanPeriod('2026-12-25T00:00:00Z', '2026-12-24T00:00:00Z'), ScheduleError);
    assert.throws(() => cleanPeriod('2026-12-25T00:00:00Z', '2026-12-25T00:00:00Z'), ScheduleError);
    // Sans fuseau, l'heure dépendrait du serveur : refusée.
    for (const bad of ['2026-12-24T09:00', 'demain', '2026-13-45T09:00:00Z', 12345, {}]) assert.throws(() => cleanPeriod(bad, null), ScheduleError);
  });

  test('affiché du début compris à la fin non comprise', () => {
    const [from, until] = ['2026-12-24T08:00:00.000Z', '2026-12-26T08:00:00.000Z'];
    assert.equal(isShown(from, until, at(from) - 1), false);
    assert.equal(isShown(from, until, at(from)), true);
    assert.equal(isShown(from, until, at(until)), false);
    assert.equal(isShown(null, null, 0), true);
  });

  test('prochain changement : le plus proche à venir', () => {
    const periods = [{ from: '2026-12-24T08:00:00.000Z', until: '2026-12-26T08:00:00.000Z' }, { from: null, until: '2026-12-25T08:00:00.000Z' }];
    assert.equal(nextChange(periods, at('2026-12-24T09:00:00Z')), '2026-12-25T08:00:00.000Z');
    assert.equal(nextChange(periods, at('2027-01-01T00:00:00Z')), null);
  });
});

describe('blocs d’informations', () => {
  function setup(now) {
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT, description TEXT);
      CREATE TABLE categories (id TEXT PRIMARY KEY, title TEXT);
      CREATE TABLE documents (id TEXT PRIMARY KEY, title TEXT, description TEXT, category TEXT, keywords TEXT, structure_id TEXT);
      CREATE TABLE info_blocks (id TEXT PRIMARY KEY, structure_id TEXT, type TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '{}', style TEXT NOT NULL DEFAULT '{}', visible INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0, created_at DATETIME, updated_at DATETIME);
      INSERT INTO info_blocks (id, type, title, content) VALUES ('ancien', 'text', 'Ancien bloc', '{"html":"<p>déjà là</p>"}');
    `);
    migrateInfoBlocks(db);
    migrateInfoBlocks(db);
    return { db, blocks: createInfoBlocks(db, { now: () => now.value }) };
  }
  const titles = (blocks) => blocks.list([], { onlyVisible: true }).map((b) => b.title);

  test('apparaît puis disparaît ; les anciens blocs restent affichés', () => {
    const now = { value: at('2026-12-23T12:00:00Z') };
    const { db, blocks } = setup(now);
    const b = blocks.create({
      type: 'callout', title: 'Fermeture', subtitle: '  Le 24 décembre ', content: { html: '<p>Service paie fermé</p>' },
      showFrom: '2026-12-24T07:00:00Z', showUntil: '2026-12-25T07:00:00Z',
    });
    assert.equal(b.subtitle, 'Le 24 décembre');
    const asked = () => collectCorpus(db, { now: now.value }).some((d) => /Service paie fermé/.test(d.text));

    assert.deepEqual([titles(blocks), asked()], [['Ancien bloc'], false]);
    assert.equal(blocks.nextListChange([]), '2026-12-24T07:00:00.000Z');
    now.value = at('2026-12-24T12:00:00Z');
    assert.deepEqual([titles(blocks).sort(), asked()], [['Ancien bloc', 'Fermeture'], true]);
    assert.match(collectCorpus(db, { now: now.value }).find((d) => d.title === 'Fermeture').text, /Le 24 décembre/);
    assert.equal(blocks.nextListChange([]), '2026-12-25T07:00:00.000Z');
    now.value = at('2026-12-25T07:00:00Z');
    assert.deepEqual([titles(blocks), asked(), blocks.nextListChange([])], [['Ancien bloc'], false, null]);
    assert.equal(blocks.listAll().length, 2, 'l’admin voit toujours tout');
  });

  test('modifier le texte garde la période ; la retirer rend le bloc permanent ; période à l’envers refusée', () => {
    const now = { value: at('2026-12-23T12:00:00Z') };
    const { blocks } = setup(now);
    const { id } = blocks.create({ type: 'text', title: 'Fêtes', content: { html: '<p>ok</p>' }, showFrom: '2026-12-24T07:00:00Z' });
    assert.equal(blocks.update(id, { title: 'Bonnes fêtes' }).showFrom, '2026-12-24T07:00:00.000Z');
    assert.throws(() => blocks.update(id, { showUntil: '2026-12-01T00:00:00Z' }), ScheduleError);
    assert.equal(blocks.get(id).showUntil, null);
    blocks.update(id, { showFrom: null, showUntil: null });
    assert.ok(titles(blocks).includes('Bonnes fêtes'));
  });
});
