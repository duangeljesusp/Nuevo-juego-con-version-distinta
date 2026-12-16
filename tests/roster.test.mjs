import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const sandbox = {};
vm.runInNewContext(
  fs.readFileSync(new URL('../js/roster.js', import.meta.url), 'utf8') +
    '\n;globalThis.__exports = { MAX_CHARS, makeCharId, serializeChar, parseRoster, canCreateChar, upsertCharInRoster, removeCharFromRoster };',
  sandbox
);
const {
  MAX_CHARS,
  parseRoster,
  canCreateChar,
  upsertCharInRoster,
  removeCharFromRoster
} = sandbox.__exports;

const CLASSES = { caballero: {}, hechicero: {}, arquera: {} };

const mkChar = (id, name, cls = 'caballero', sex = 'm', level = 1) => ({
  id, name, cls, sex, level, exp: 0, points: 0,
  stats: { str: 20, agi: 15, vit: 20, ene: 10 },
  hp: 100, mp: 30, zen: 300, inv: [], eq: {}, mapId: 'ciudad'
});

test('MAX_CHARS is 5', () => {
  assert.equal(MAX_CHARS, 5);
});

test('migrates legacy v1 single-character save into v2 roster slot 1', () => {
  const legacy = JSON.stringify({
    v: 1,
    uid: 1234,
    p: { name: 'Aldric', cls: 'arquera', level: 8, exp: 50, points: 5, stats: {}, hp: 90, mp: 40, zen: 500, inv: [], eq: {}, mapId: 'bosque' }
  });
  const roster = parseRoster(legacy, CLASSES);
  assert.equal(roster.v, 2);
  assert.equal(roster.uid, 1234);
  assert.equal(roster.chars.length, 1);
  assert.equal(roster.chars[0].name, 'Aldric');
  assert.equal(roster.chars[0].sex, 'f');
  assert.ok(roster.chars[0].id);
});

test('allows creating and saving up to 5 distinct characters and blocks the 6th', () => {
  let roster = parseRoster(null, CLASSES);
  for (let i = 1; i <= 5; i++) {
    const check = canCreateChar(roster, `Heroe${i}`);
    assert.equal(check.ok, true);
    const res = upsertCharInRoster(roster, mkChar(`id_${i}`, `Heroe${i}`, i % 2 ? 'caballero' : 'hechicero', i % 2 ? 'm' : 'f', i), 1000 + i);
    assert.equal(res.ok, true);
    roster = res.roster;
  }
  assert.equal(roster.chars.length, 5);

  const check6 = canCreateChar(roster, 'Heroe6');
  assert.equal(check6.ok, false);
  assert.equal(check6.reason, 'full');

  const res6 = upsertCharInRoster(roster, mkChar('id_6', 'Heroe6'), 1006);
  assert.equal(res6.ok, false);
  assert.equal(res6.reason, 'full');
  assert.equal(res6.roster.chars.length, 5);
});

test('updating an existing character when roster is full succeeds in place', () => {
  let roster = parseRoster(null, CLASSES);
  for (let i = 1; i <= 5; i++) {
    roster = upsertCharInRoster(roster, mkChar(`id_${i}`, `Heroe${i}`), 1000).roster;
  }
  const updated = mkChar('id_3', 'Heroe3', 'caballero', 'f', 12);
  const res = upsertCharInRoster(roster, updated, 1500);
  assert.equal(res.ok, true);
  assert.equal(res.roster.chars.length, 5);
  assert.equal(res.roster.chars[2].level, 12);
  assert.equal(res.roster.chars[2].sex, 'f');
  assert.equal(res.roster.uid, 1500);
});

test('validates short and duplicate names and frees slot after removal', () => {
  let roster = parseRoster(null, CLASSES);
  assert.equal(canCreateChar(roster, 'ab').reason, 'short');
  roster = upsertCharInRoster(roster, mkChar('id_1', 'Lyra', 'arquera', 'f'), 1000).roster;
  assert.equal(canCreateChar(roster, 'lyra').reason, 'duplicate');

  roster = removeCharFromRoster(roster, 'id_1');
  assert.equal(roster.chars.length, 0);
  assert.equal(canCreateChar(roster, 'Lyra').ok, true);
});
