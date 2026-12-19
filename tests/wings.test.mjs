import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// v0.5.5: receta de alas (1 Joya del Caos + arma +6 o más)
const sb = {};
vm.runInNewContext(fs.readFileSync(new URL('../js/data.js', import.meta.url), 'utf8') +
  '\n;globalThis.__x = { WINGS, GEMS, WINGS_RECIPE, wingsRecipeOk, wingsChance, wingsResultTier };', sb);
const { WINGS, GEMS, WINGS_RECIPE, wingsRecipeOk, wingsChance, wingsResultTier } = sb.__x;
const weapon = lvl => ({ kind: 'weapon', tier: 1, lvl });

test('la receta pide 1 Joya del Caos', () => {
  assert.equal(WINGS_RECIPE.gem, 'caos'); assert.equal(WINGS_RECIPE.gems, 1);
  assert.equal(GEMS.caos.name, 'Joya del Caos');
});
test('solo armas +6 o más', () => {
  assert.equal(wingsRecipeOk(weapon(5)), false);
  assert.equal(wingsRecipeOk(weapon(6)), true);
  assert.equal(wingsRecipeOk({ kind: 'armor', lvl: 9 }), false);
  assert.equal(wingsRecipeOk(null), false);
  assert.equal(wingsChance(weapon(5)), 0);
});
test('éxito 60 % base, +1 % por nivel sobre +6, máx. 75 %', () => {
  assert.equal(wingsChance(weapon(6)), 60);
  assert.equal(wingsChance(weapon(7)), 61);
  assert.equal(wingsChance(weapon(9)), 63);
  assert.equal(wingsChance(weapon(13)), 67);
  assert.equal(wingsChance(weapon(30)), 75);
});
test('resultado: alas existentes (Alba/Fénix)', () => {
  assert.equal(WINGS[wingsResultTier(0)].name, 'Alas del Alba');
  assert.equal(WINGS[wingsResultTier(0.99)].name, 'Alas del Fénix');
  for (let i = 0; i < 50; i++) assert.ok(WINGS[wingsResultTier()]);
});
