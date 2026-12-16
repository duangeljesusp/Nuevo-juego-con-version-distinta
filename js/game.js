'use strict';
// ============================================================
//  Alas de Eternia - lógica del juego y dibujo del mundo
// ============================================================

const cv = $('#game'), ctx = cv.getContext('2d');
let W = 0, H = 0;
function resize() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
addEventListener('resize', resize); resize();

const G = {
  state: 'menu', p: null, map: null, mapImg: null,
  monsters: [], drops: [], proj: [], texts: [], fx: [], labels: [],
  mouse: { x: 0, y: 0, down: false }, hold: false, cam: { x: 0, y: 0 }, keys: {},
  selGem: null, forgeSel: null, sellMode: false,
  t: 0, saveT: 0, deadT: 0, portalCd: 0, potCd: 0, hurt: 0, npcTarget: null, portalWarn: -9
};
let ST = {}; // estadísticas derivadas del jugador

// ------------------------------------------------------------
//  Jugador
// ------------------------------------------------------------
function newPlayer(name, cls, sex) {
  const c = CLASSES[cls];
  const s = (sex === 'm' || sex === 'f') ? sex : (cls === 'arquera' ? 'f' : 'm');
  const p = {
    id: makeCharId(),
    name, cls, sex: s, level: 1, exp: 0, points: 0, stats: { ...c.base }, hp: 1, mp: 1, zen: 300,
    inv: [], eq: { weapon: null, helm: null, armor: null, boots: null, wings: null }, mapId: 'ciudad', x: 20, y: 20
  };
  p.eq.weapon = makeEquip('weapon', 0, { wtype: c.weapon });
  p.eq.armor = makeEquip('armor', 0, { cls });
  p.inv.push(
    makePotion('hp', 10),
    makePotion('mp', 6),
    makeEquip('helm', 0, { cls }),
    makeEquip('boots', 0, { cls })
  );
  return p;
}

function calc(p) {
  const c = CLASSES[p.cls], s = p.stats;
  let maxHp = 50 + s.vit * c.hpPerVit + p.level * c.hpPerLvl;
  const maxMp = 20 + s.ene * c.mpPerEne + p.level;
  let min, max;
  if (p.cls === 'caballero') { min = s.str / 6; max = s.str / 4; }
  else if (p.cls === 'hechicero') { min = s.ene / 9; max = s.ene / 4; }
  else { min = s.agi / 7 + s.str / 14; max = s.agi / 4 + s.str / 8; }
  let def = s.agi / 3, hpPct = 0, crit = 5, dmgMult = 1, absorb = 0;
  const w = p.eq.weapon;
  if (w) { const b = itemStats(w); min += b.min; max += b.max; if (w.luck) crit += 5; if (w.exc) dmgMult += 0.15; }
  for (const k of ['helm', 'armor', 'boots']) {
    const it = p.eq[k]; if (!it) continue;
    def += itemStats(it).def; if (it.exc) hpPct += 5; if (it.luck) crit += 1;
  }
  if (p.eq.wings) { const ws = itemStats(p.eq.wings); def += ws.def; dmgMult += ws.dmg; absorb += ws.absorb; }
  maxHp *= 1 + hpPct / 100;
  return {
    maxHp: Math.round(maxHp), maxMp: Math.round(maxMp),
    minDmg: Math.round(min), maxDmg: Math.round(Math.max(min, max)),
    def: Math.round(def), crit, dmgMult, absorb: Math.min(0.6, absorb),
    atkDelay: clamp(1.0 - s.agi * c.speedK / 2000, 0.28, 1.0),
    dodge: clamp(s.agi / 12, 0, 25)
  };
}

function refresh() {
  const p = G.p; ST = calc(p);
  p.hp = clamp(p.hp, 0, ST.maxHp); p.mp = clamp(p.mp, 0, ST.maxMp);
  UI.dirty = true;
}

function expNeed(l) { return Math.floor(60 * Math.pow(l, 1.75) + 40); }

function gainExp(n) {
  const p = G.p; if (p.level >= MAX_LEVEL) return;
  p.exp += n; let up = false;
  while (p.level < MAX_LEVEL && p.exp >= expNeed(p.level)) { p.exp -= expNeed(p.level); p.level++; p.points += 5; up = true; }
  if (up) {
    refresh(); p.hp = ST.maxHp; p.mp = ST.maxMp;
    Sfx.play('level'); G.fx.push({ type: 'levelup', x: p.x, y: p.y, t: 0, life: 1.4 });
    UI.msg(`¡Subiste a nivel ${p.level}! Tienes ${p.points} puntos para repartir (tecla C).`, 'good');
  }
}

// ------------------------------------------------------------
//  Inventario
// ------------------------------------------------------------
function addItem(it) {
  const p = G.p;
  if (it.kind === 'gem' || it.kind === 'potion') {
    const ex = p.inv.find(o => o.kind === it.kind && o.gem === it.gem && o.pot === it.pot);
    if (ex) { ex.qty += it.qty; UI.dirty = true; return true; }
  }
  if (p.inv.length >= INV_MAX) { UI.msg('Inventario lleno.', 'warn'); return false; }
  p.inv.push(it); UI.dirty = true; return true;
}
function countGem(g) { const it = G.p.inv.find(o => o.kind === 'gem' && o.gem === g); return it ? it.qty : 0; }
function consumeGem(g, n) {
  const p = G.p, it = p.inv.find(o => o.kind === 'gem' && o.gem === g); if (!it) return;
  it.qty -= n; if (it.qty <= 0) p.inv.splice(p.inv.indexOf(it), 1); UI.dirty = true;
}
function removeItem(it) {
  const p = G.p, i = p.inv.indexOf(it);
  if (i >= 0) { p.inv.splice(i, 1); }
  else for (const k in p.eq) if (p.eq[k] === it) p.eq[k] = null;
  UI.dirty = true;
}

function equip(it) {
  const p = G.p, slot = it.kind; if (!(slot in p.eq)) return;
  if (slot === 'weapon' && it.wtype !== CLASSES[p.cls].weapon) { UI.msg(`Solo un ${WEAPON_CLASS[it.wtype]} puede usar esa arma.`, 'warn'); return; }
  if (SLOTS[slot] && it.cls && it.cls !== p.cls) { UI.msg(`Solo un ${CLASSES[it.cls].name} puede usar ese equipo.`, 'warn'); return; }
  const req = itemReq(it);
  if (p.level < req) { UI.msg(`Necesitas nivel ${req} para usar ${itemName(it)}.`, 'warn'); return; }
  p.inv.splice(p.inv.indexOf(it), 1);
  if (p.eq[slot]) p.inv.push(p.eq[slot]);
  p.eq[slot] = it; refresh(); Sfx.play('click');
}
function unequip(slot) {
  const p = G.p; if (!p.eq[slot]) return;
  if (p.inv.length >= INV_MAX) { UI.msg('Inventario lleno.', 'warn'); return; }
  p.inv.push(p.eq[slot]); p.eq[slot] = null; refresh(); Sfx.play('click');
}

function usePotion(t) {
  const p = G.p; if (G.potCd > 0 || p.hp <= 0) return;
  const it = p.inv.find(o => o.kind === 'potion' && o.pot === t);
  if (!it) { UI.msg(`No tienes ${POTIONS[t].name}. Cómprala con Lira en Vaelor.`, 'warn'); return; }
  G.potCd = 0.4;
  if (t === 'hp') p.hp = Math.min(ST.maxHp, p.hp + ST.maxHp * 0.35);
  else p.mp = Math.min(ST.maxMp, p.mp + ST.maxMp * 0.4);
  it.qty--; if (it.qty <= 0) p.inv.splice(p.inv.indexOf(it), 1);
  Sfx.play('potion'); UI.dirty = true;
}

// Gemas aplicadas directamente sobre un objeto
function applyGem(gemItem, target) {
  if (!isEquip(target)) { UI.msg('Las gemas solo se aplican sobre equipo.', 'warn'); return; }
  const g = gemItem.gem;
  if (g === 'caos') { UI.msg('La Gema del Caos se usa en la Forja de Morgo el Alquimista (Vaelor).', 'warn'); G.selGem = null; return; }
  if (g === 'bendicion') {
    if (target.lvl >= 6) { UI.msg('La Gema de Bendición funciona de +0 a +6. Ahora usa la Gema del Alma.', 'warn'); return; }
    target.lvl++; UI.msg(`¡Éxito! ${itemName(target)}`, 'good'); Sfx.play('success');
  } else if (g === 'alma') {
    if (target.lvl < 6 || target.lvl >= 9) { UI.msg('La Gema del Alma funciona de +6 a +9.', 'warn'); return; }
    if (Math.random() < (target.luck ? 0.75 : 0.5)) { target.lvl++; UI.msg(`¡Éxito! ${itemName(target)}`, 'good'); Sfx.play('success'); }
    else { target.lvl--; UI.msg(`Falló... el objeto bajó a +${target.lvl}.`, 'bad'); Sfx.play('fail'); }
  } else if (g === 'vida') {
    if (target.add >= 4) { UI.msg('La Opción adicional ya está al máximo.', 'warn'); return; }
    if (Math.random() < 0.5) { target.add++; UI.msg(`¡Opción adicional +${target.add * 4}!`, 'good'); Sfx.play('success'); }
    else { UI.msg('La Gema de Vida se rompió sin efecto.', 'bad'); Sfx.play('fail'); }
  }
  consumeGem(g, 1);
  if (countGem(g) <= 0) G.selGem = null;
  refresh();
}

// ------------------------------------------------------------
//  Forja del Caos
// ------------------------------------------------------------
function findWings0() {
  const p = G.p;
  if (p.eq.wings && p.eq.wings.tier === 0) return p.eq.wings;
  return p.inv.find(o => o.kind === 'wings' && o.tier === 0) || null;
}
function forgeRecipes(it) {
  const R = [];
  const zen = G.p.zen;
  // 1. Mejora +10..+13
  {
    const ok = it && isEquip(it) && it.lvl >= 9 && it.lvl < 13;
    const n = it ? Math.max(1, it.lvl - 8) : 1;
    const cost = 10000 * n, chance = ok ? clamp(60 - (it.lvl - 9) * 10 + (it.luck ? 15 : 0), 10, 90) : 0;
    const need = [['caos', 1], ['bendicion', n], ['alma', n]];
    R.push({ id: 'up', name: 'Mejora superior (+10 a +13)', ok, chance, cost, need,
      req: 'Objeto +9 o más.', fail: 'Si falla, el objeto se destruye.' });
  }
  // 2. Alas del Alba
  {
    const ok = it && isEquip(it) && it.kind !== 'wings' && it.lvl >= 4;
    const chance = ok ? Math.min(85, 20 + it.lvl * 6 + (it.exc ? 15 : 0) + (it.luck ? 5 : 0)) : 0;
    R.push({ id: 'wings1', name: 'Crear Alas del Alba', ok, chance, cost: 15000, need: [['caos', 1]],
      req: 'Objeto +4 o más (mejor si es Excelente o tiene Suerte).', fail: 'Si falla, se pierde el objeto.' });
  }
  // 3. Alas del Fénix
  {
    const w = findWings0();
    const ok = it && isEquip(it) && it.kind !== 'wings' && it.lvl >= 7 && !!w;
    const chance = ok ? Math.min(70, 25 + (it.lvl - 7) * 8 + (it.exc ? 10 : 0)) : 0;
    R.push({ id: 'wings2', name: 'Crear Alas del Fénix', ok, chance, cost: 60000, need: [['caos', 3]],
      req: 'Alas del Alba + objeto +7 o más.', fail: 'Si falla, pierdes el objeto pero conservas tus alas.' });
  }
  for (const r of R) {
    r.missing = [];
    for (const [g, q] of r.need) if (countGem(g) < q) r.missing.push(`${q}× ${GEMS[g].name}`);
    if (zen < r.cost) r.missing.push(`${r.cost.toLocaleString('es')} zen`);
  }
  return R;
}
function forgeCombine(id) {
  const it = G.forgeSel; const r = forgeRecipes(it).find(x => x.id === id);
  if (!r || !r.ok || r.missing.length) return;
  const p = G.p;
  p.zen -= r.cost; for (const [g, q] of r.need) consumeGem(g, q);
  const win = Math.random() * 100 < r.chance;
  if (id === 'up') {
    if (win) { it.lvl++; UI.msg(`¡La Forja brilla! ${itemName(it)}`, 'good'); Sfx.play('success'); }
    else { removeItem(it); G.forgeSel = null; UI.msg('La Forja del Caos falló. El objeto se destruyó.', 'bad'); Sfx.play('fail'); }
  } else if (id === 'wings1') {
    removeItem(it); G.forgeSel = null;
    if (win) { addItem(makeWings(0)); UI.msg('¡Has creado las Alas del Alba!', 'good'); Sfx.play('success'); Sfx.play('gem'); }
    else { UI.msg('La Forja del Caos falló. Perdiste el objeto.', 'bad'); Sfx.play('fail'); }
  } else if (id === 'wings2') {
    removeItem(it); G.forgeSel = null;
    if (win) {
      const w = findWings0(); removeItem(w); addItem(makeWings(1));
      UI.msg('¡Has creado las Alas del Fénix!', 'good'); Sfx.play('success'); Sfx.play('gem');
    } else { UI.msg('La Forja del Caos falló. Tus alas siguen intactas.', 'bad'); Sfx.play('fail'); }
  }
  refresh(); save();
}

// ------------------------------------------------------------
//  Mapas y monstruos
// ------------------------------------------------------------
function tileAt(x, y) {
  const n = G.map.n, ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= n || iy >= n) return 4;
  return G.map.tiles[iy * n + ix];
}
function walkable(x, y) { return tileAt(x, y) < 3; }

function moveToward(e, tx, ty, speed, dt) {
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
  if (d < 0.05) return true;
  const s = Math.min(d, speed * dt), nx = e.x + dx / d * s, ny = e.y + dy / d * s;
  e.dir = Math.atan2(dy, dx);
  if (walkable(nx, ny)) { e.x = nx; e.y = ny; }
  else if (walkable(nx, e.y)) e.x = nx;
  else if (walkable(e.x, ny)) e.y = ny;
  else return true;
  return d <= s + 0.001;
}

function loadMap(id) {
  const def = MAPS[id], p = G.p;
  p.mapId = id;
  G.map = genMap(id); R3.buildMap(G.map);
  p.x = def.spawn.x + 0.5; p.y = def.spawn.y + 0.5;
  p.target = null; p.pick = null; p.mx = null; G.npcTarget = null;
  G.drops = []; G.proj = []; G.fx = []; G.texts = [];
  G.monsters = [];
  const list = def.monsters || [];
  list.forEach(([type, count], band) => { for (let i = 0; i < count; i++) G.monsters.push(newMonster(type, band, list.length)); });
  G.portalCd = 1.2;
  $('#mapname').textContent = def.name + (def.safe ? ' · zona segura' : '');
  UI.msg(`Entraste a ${def.name}.`, 'info');
  UI.closePanel('shop'); UI.closePanel('forge');
}

function bandPos(band, nb) {
  const def = G.map.def, n = G.map.n, sp = def.spawn, maxD = n * 0.9;
  const d0 = 10 + band * (maxD - 10) / nb, d1 = 10 + (band + 1) * (maxD - 10) / nb;
  for (let k = 0; k < 400; k++) {
    const a = Math.random() * Math.PI * 2, d = rand(d0, d1);
    const x = sp.x + Math.cos(a) * d, y = sp.y + Math.sin(a) * d;
    if (x > 3 && y > 3 && x < n - 3 && y < n - 3 && walkable(x, y)) return { x, y };
  }
  for (let k = 0; k < 500; k++) {
    const x = rand(3, n - 3), y = rand(3, n - 3);
    if (walkable(x, y) && Math.hypot(x - sp.x, y - sp.y) > 10) return { x, y };
  }
  return { x: sp.x + 6, y: sp.y };
}

function newMonster(type, band, nb) {
  const d = MONSTERS[type], pos = bandPos(band, nb);
  return {
    id: uid++, type, d, band, nb, x: pos.x, y: pos.y, hx: pos.x, hy: pos.y,
    hp: d.hp, maxHp: d.hp, dead: false, respawn: 0, atkCd: 0, aggro: false,
    wx: pos.x, wy: pos.y, wt: rand(0, 3), hitFlash: 0, anim: Math.random() * 10, dir: 0
  };
}
function respawnMonster(m) {
  const pos = bandPos(m.band, m.nb);
  Object.assign(m, { x: pos.x, y: pos.y, hx: pos.x, hy: pos.y, hp: m.maxHp, dead: false, aggro: false, wx: pos.x, wy: pos.y });
}

function travel(to) { loadMap(to); save(); }

// ------------------------------------------------------------
//  Combate
// ------------------------------------------------------------
function roll(mult) {
  const crit = Math.random() * 100 < ST.crit;
  const base = crit ? ST.maxDmg * 1.2 : rand(ST.minDmg, ST.maxDmg);
  return { d: base * ST.dmgMult * mult, crit };
}
function addText(x, y, txt, col, size = 14, oy = 0) { G.texts.push({ x, y, txt, col, size, oy, t: 0, life: 1.1 }); }

function hitMonster(m, r) {
  if (m.dead) return;
  const dmg = Math.max(1, Math.round(r.d - m.d.def * 0.6));
  m.hp -= dmg; m.hitFlash = 0.12; m.aggro = true;
  addText(m.x, m.y, r.crit ? `${dmg}!` : `${dmg}`, r.crit ? '#4fc3f7' : '#ffeb3b', r.crit ? 19 : 14, -30 * (m.d.size || 0.8));
  if (m.hp <= 0) killMonster(m);
}

function attack(m) {
  const p = G.p, c = CLASSES[p.cls];
  p.atkCd = ST.atkDelay; p.anim = 0.25; p.dir = Math.atan2(m.y - p.y, m.x - p.x);
  const r = roll(1);
  if (c.ranged) {
    G.proj.push({ x: p.x, y: p.y, target: m, dmg: r, col: c.proj, kind: p.cls === 'arquera' ? 'arrow' : 'orb', speed: 13, life: 2 });
    Sfx.play(p.cls === 'arquera' ? 'swing' : 'magic');
  } else { hitMonster(m, r); Sfx.play('hit'); }
}

function castSkill() {
  const p = G.p; if (G.state !== 'play' || p.hp <= 0) return;
  const s = CLASSES[p.cls].skill;
  if (G.map.def.safe) { UI.msg('No puedes usar habilidades en la ciudad.', 'warn'); return; }
  if (p.skillCd > 0) return;
  if (p.mp < s.mana) { UI.msg('Maná insuficiente. Usa una Poción Azul (W).', 'warn'); return; }
  p.mp -= s.mana; p.skillCd = s.cd; p.anim = 0.35;
  const w = s2w(G.mouse.x, G.mouse.y);
  p.dir = Math.atan2(w.y - p.y, w.x - p.x);
  if (s.type === 'spin') {
    G.fx.push({ type: 'ring', x: p.x, y: p.y, r: s.radius, col: s.color, t: 0, life: 0.45 });
    for (const m of G.monsters) if (!m.dead && dist(p, m) <= s.radius) hitMonster(m, roll(s.mult));
    Sfx.play('hit'); Sfx.play('swing');
  } else if (s.type === 'nova') {
    let tx = w.x, ty = w.y; const d = Math.hypot(tx - p.x, ty - p.y);
    if (d > s.range) { tx = p.x + (tx - p.x) / d * s.range; ty = p.y + (ty - p.y) / d * s.range; }
    G.fx.push({ type: 'nova', x: tx, y: ty, r: s.radius, col: s.color, t: 0, life: 0.55 });
    for (const m of G.monsters) if (!m.dead && Math.hypot(m.x - tx, m.y - ty) <= s.radius) hitMonster(m, roll(s.mult));
    Sfx.play('magic');
  } else if (s.type === 'multi') {
    const a0 = Math.atan2(w.y - p.y, w.x - p.x);
    for (let i = 0; i < s.count; i++) {
      const a = a0 + (i - (s.count - 1) / 2) * 0.17;
      G.proj.push({ x: p.x, y: p.y, vx: Math.cos(a) * 14, vy: Math.sin(a) * 14, dmg: roll(s.mult), col: s.color, kind: 'arrow', life: 0.6 });
    }
    Sfx.play('swing');
  }
}

function monsterHit(m) {
  const p = G.p;
  if (Math.random() * 100 < ST.dodge) { addText(p.x, p.y, 'Esquivado', '#b0bec5', 12, -55); return; }
  const r = rand(m.d.dmg[0], m.d.dmg[1]);
  const dmg = Math.max(1, Math.round((r - ST.def * 0.5) * (1 - ST.absorb)));
  p.hp -= dmg; G.hurt = 0.25;
  addText(p.x, p.y, `-${dmg}`, '#ff5252', 14, -55);
  Sfx.play('hurt');
  if (p.hp <= 0) playerDie();
}

function killMonster(m) {
  m.dead = true; m.respawn = m.d.boss ? 90 : rand(8, 14);
  const p = G.p; if (p.target === m) p.target = null;
  const diff = p.level - m.d.lvl, mult = diff > 10 ? Math.max(0.1, 1 - (diff - 10) * 0.06) : 1;
  const exp = Math.max(1, Math.round(m.d.exp * mult * EXP_RATE));
  addText(m.x, m.y, `+${exp} EXP`, '#b2ff59', 12, -50);
  gainExp(exp);
  if (m.d.boss) UI.msg(`¡${p.name} derrotó al ${m.d.name}!`, 'good');
  dropLoot(m);
}

function randomEquip(L, boss) {
  let tier = 0;
  for (let i = TIER_REQ.length - 1; i >= 0; i--) if (L + 5 >= TIER_REQ[i]) { tier = i; break; }
  if (!boss && tier > 0 && Math.random() < 0.3) tier--;
  const kinds = ['weapon', 'helm', 'armor', 'boots'], kind = kinds[randi(0, 3)];
  const maxL = Math.min(6, Math.floor(L / 12));
  const o = {
    lvl: randi(0, maxL), luck: Math.random() < 0.25, exc: Math.random() < (boss ? 0.35 : 0.04),
    add: Math.random() < 0.3 ? randi(1, Math.min(2, 1 + Math.floor(L / 40))) : 0
  };
  if (kind === 'weapon') {
    const types = ['espada', 'baculo', 'arco'];
    o.wtype = Math.random() < 0.55 ? CLASSES[G.p.cls].weapon : types[randi(0, 2)];
  } else if (SLOTS[kind]) {
    const classes = Object.keys(CLASSES);
    o.cls = Math.random() < 0.65 ? G.p.cls : classes[randi(0, classes.length - 1)];
  }
  return makeEquip(kind, tier, o);
}

function dropLoot(m) {
  const L = m.d.lvl, boss = !!m.d.boss, out = [];
  const rolls = boss ? 8 : 1;
  for (let r = 0; r < rolls; r++) {
    if (Math.random() < 0.45) out.push({ zen: Math.round(L * rand(6, 14) + 5) });
    if (Math.random() < (boss ? 0.9 : 0.11)) out.push({ item: randomEquip(L, boss) });
    if (Math.random() < 0.09) out.push({ item: makePotion(Math.random() < 0.6 ? 'hp' : 'mp') });
    const gm = boss ? 6 : 1 + L / 80, gr = Math.random();
    if (gr < 0.020 * gm) out.push({ item: makeGem('bendicion') });
    else if (gr < 0.035 * gm) out.push({ item: makeGem('alma') });
    else if (gr < 0.047 * gm) out.push({ item: makeGem('caos') });
    else if (gr < 0.055 * gm) out.push({ item: makeGem('vida') });
  }
  out.forEach((dd, i) => {
    const a = Math.random() * 6.28, rr = i ? rand(0.4, 1.3) : 0;
    let x = m.x + Math.cos(a) * rr, y = m.y + Math.sin(a) * rr;
    if (!walkable(x, y)) { x = m.x; y = m.y; }
    G.drops.push({ id: uid++, x, y, t: 0, ...dd });
    if (dd.item && dd.item.kind === 'gem') {
      Sfx.play('gem'); G.fx.push({ type: 'beam', x, y, col: GEMS[dd.item.gem].color, t: 0, life: 1.6 });
    } else if (dd.item && (dd.item.exc || dd.item.lvl >= 4)) Sfx.play('drop');
  });
}

function pickup(dr) {
  const i = G.drops.indexOf(dr); if (i < 0) return;
  if (dr.zen) { G.p.zen += dr.zen; Sfx.play('zen'); addText(dr.x, dr.y, `+${dr.zen} zen`, '#ffd54f', 12, -20); }
  else {
    const name = itemName(dr.item), col = itemColor(dr.item);
    if (!addItem(dr.item)) return;
    UI.msg(`Recogiste: <span style="color:${col}">${name}</span>`, 'item'); Sfx.play('click');
  }
  G.drops.splice(i, 1);
}
function pickNearest() {
  let best = null, bd = 4;
  for (const d of G.drops) { const dd = dist(G.p, d); if (dd < bd) { bd = dd; best = d; } }
  if (best) { G.p.pick = best; G.p.target = null; }
}

function playerDie() {
  const p = G.p; p.hp = 0; G.state = 'dead'; G.deadT = 4;
  p.target = null; p.mx = null; p.pick = null;
  const loss = Math.floor(expNeed(p.level) * 0.04); p.exp = Math.max(0, p.exp - loss);
  Sfx.play('die');
  $('#death-info').textContent = `Perdiste ${loss.toLocaleString('es')} de experiencia. Reaparecerás en Vaelor...`;
  $('#death').classList.remove('hidden');
}

// ------------------------------------------------------------
//  Actualización
// ------------------------------------------------------------
function updatePlayer(dt) {
  const p = G.p;
  p.atkCd -= dt; p.skillCd -= dt; p.anim = Math.max(0, (p.anim || 0) - dt);
  const spd = 4.2 * (p.eq.wings ? 1.2 : 1);
  let moving = false;
  const kw = (G.keys.w ? 1 : 0) - (G.keys.s ? 1 : 0);
  const kd = (G.keys.d ? 1 : 0) - (G.keys.a ? 1 : 0);
  if (G.hold && G.mouse.down && !kw && !kd) { const w = s2w(G.mouse.x, G.mouse.y); p.mx = w.x; p.my = w.y; }

  if (kw || kd) {
    p.target = null; p.pick = null; p.mx = null; G.npcTarget = null; G.hold = false;
    const yaw = window.R3 && R3.yaw ? R3.yaw() : Math.PI / 4;
    const fx = -Math.sin(yaw), fy = -Math.cos(yaw);
    const rx = Math.cos(yaw), ry = -Math.sin(yaw);
    let vx = fx * kw + rx * kd, vy = fy * kw + ry * kd;
    const vl = Math.hypot(vx, vy) || 1;
    vx /= vl; vy /= vl;
    moveToward(p, p.x + vx, p.y + vy, spd, dt);
    moving = true;
  } else if (p.target) {
    const m = p.target;
    if (m.dead) p.target = null;
    else {
      const d = dist(p, m), range = CLASSES[p.cls].range;
      if (d > range) { moveToward(p, m.x, m.y, spd, dt); moving = true; }
      else if (p.atkCd <= 0) attack(m);
    }
  } else if (p.pick) {
    if (!G.drops.includes(p.pick)) p.pick = null;
    else if (dist(p, p.pick) < 0.7) { pickup(p.pick); p.pick = null; }
    else { moveToward(p, p.pick.x, p.pick.y, spd, dt); moving = true; }
  } else if (G.npcTarget) {
    const n = G.npcTarget;
    if (Math.hypot(p.x - n.x - 0.5, p.y - n.y - 0.5) < 1.8) { UI.openPanel(n.panel); G.npcTarget = null; }
    else { moveToward(p, n.x + 0.5, n.y + 0.5, spd, dt); moving = true; }
  } else if (p.mx != null) {
    const arrived = moveToward(p, p.mx, p.my, spd, dt); moving = !arrived;
    if (arrived && !(G.hold && G.mouse.down)) p.mx = null;
  }
  p.moving = moving; if (moving) p.walk = (p.walk || 0) + dt * 11;

  for (const dr of G.drops) if (dr.zen && dist(p, dr) < 0.6) { pickup(dr); break; }

  G.portalCd -= dt;
  if (G.portalCd <= 0) for (const pt of G.map.def.portals) {
    if (Math.hypot(p.x - pt.x - 0.5, p.y - pt.y - 0.5) < 0.9) {
      if (p.level < (pt.req || 1)) {
        if (G.t - G.portalWarn > 2.5) { UI.msg(`Necesitas nivel ${pt.req} para entrar a ${MAPS[pt.to].name}.`, 'warn'); G.portalWarn = G.t; }
      } else { Sfx.play('portal'); travel(pt.to); return; }
    }
  }
  const regen = G.map.def.safe ? 0.06 : 0.006;
  p.hp = Math.min(ST.maxHp, p.hp + ST.maxHp * regen * dt);
  p.mp = Math.min(ST.maxMp, p.mp + ST.maxMp * 0.025 * dt);
}

function updateMonsters(dt) {
  const p = G.p, alive = p.hp > 0 && G.state === 'play';
  for (const m of G.monsters) {
    if (m.dead) { m.respawn -= dt; if (m.respawn <= 0) respawnMonster(m); continue; }
    m.atkCd -= dt; m.hitFlash = Math.max(0, m.hitFlash - dt); m.anim += dt;
    const d = m.d, dp = dist(m, p), dh = Math.hypot(m.x - m.hx, m.y - m.hy);
    const aggroR = d.aggroR || 5, range = (d.size || 0.8) * 0.6 + 0.8, spd = d.speed || 1.8;
    if (m.aggro && (dp > aggroR * 2.5 || dh > 16 || !alive)) m.aggro = false;
    if (alive && !m.aggro && dp < aggroR) m.aggro = true;
    if (m.aggro) {
      if (dp > range) { moveToward(m, p.x, p.y, spd, dt); m.moving = true; }
      else { m.moving = false; m.dir = Math.atan2(p.y - m.y, p.x - m.x); if (m.atkCd <= 0) { m.atkCd = d.boss ? 1.1 : 1.4; monsterHit(m); } }
    } else {
      m.wt -= dt;
      if (dh > 10) { m.wx = m.hx; m.wy = m.hy; }
      else if (m.wt <= 0) { m.wt = rand(2, 5); m.wx = m.hx + rand(-3, 3); m.wy = m.hy + rand(-3, 3); }
      const arrived = moveToward(m, m.wx, m.wy, spd * (dh > 10 ? 1.2 : 0.4), dt);
      m.moving = !arrived;
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.05 * dt);
    }
  }
}

function updateProjectiles(dt) {
  for (let i = G.proj.length - 1; i >= 0; i--) {
    const pr = G.proj[i]; pr.life -= dt; let done = pr.life <= 0;
    if (pr.target) {
      const m = pr.target;
      if (m.dead) done = true;
      else {
        const dx = m.x - pr.x, dy = m.y - pr.y, d = Math.hypot(dx, dy);
        if (d < 0.45) { hitMonster(m, pr.dmg); done = true; }
        else { pr.x += dx / d * pr.speed * dt; pr.y += dy / d * pr.speed * dt; pr.a = Math.atan2(dy, dx); }
      }
    } else {
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.a = Math.atan2(pr.vy, pr.vx);
      if (!walkable(pr.x, pr.y)) done = true;
      for (const m of G.monsters) if (!m.dead && Math.hypot(m.x - pr.x, m.y - pr.y) < 0.6) { hitMonster(m, pr.dmg); done = true; break; }
    }
    if (done) G.proj.splice(i, 1);
  }
}

function update(dt) {
  G.t += dt; G.potCd -= dt; G.hurt = Math.max(0, G.hurt - dt);
  if (G.state === 'dead') {
    G.deadT -= dt;
    if (G.deadT <= 0) {
      G.state = 'play'; $('#death').classList.add('hidden');
      G.p.hp = ST.maxHp; G.p.mp = ST.maxMp; loadMap('ciudad'); save();
    }
  } else updatePlayer(dt);
  updateMonsters(dt);
  updateProjectiles(dt);
  for (let i = G.texts.length - 1; i >= 0; i--) { G.texts[i].t += dt; if (G.texts[i].t > G.texts[i].life) G.texts.splice(i, 1); }
  for (let i = G.fx.length - 1; i >= 0; i--) { G.fx[i].t += dt; if (G.fx[i].t > G.fx[i].life) G.fx.splice(i, 1); }
  for (let i = G.drops.length - 1; i >= 0; i--) { G.drops[i].t += dt; if (G.drops[i].t > 120) G.drops.splice(i, 1); }
  G.saveT += dt; if (G.saveT > 10) { G.saveT = 0; save(); }
}

// ------------------------------------------------------------
//  Proyección (la da el motor 3D) y capa 2D superpuesta
// ------------------------------------------------------------
const MON_SCALE = 1.0;
const H_SHAPE = { spider: 0.8, beast: 1.25, humanoid: 1.95, golem: 2.4, ghost: 2.2, boss: 2.0 };
function monH(m) { return (H_SHAPE[m.d.shape] || 1.9) * (m.d.size || 0.8) * MON_SCALE; }
function w2s(x, y, h = 0) { return window.R3 ? R3.project(x, y, h) : { x: 0, y: 0, vis: false }; }
function s2w(sx, sy) { return window.R3 ? R3.unproject(sx, sy) : { x: G.p.x, y: G.p.y }; }

function pickAt(sx, sy) {
  for (const L of G.labels) if (sx >= L.x && sx <= L.x + L.w && sy >= L.y && sy <= L.y + L.h) return { type: 'drop', obj: L.drop };
  let best = null, bd = 1e9, type = null;
  const test = (obj, x, y, h, t) => {
    const a = w2s(x, y, 0), b = w2s(x, y, h); if (!a.vis) return;
    const cy = (a.y + b.y) / 2, r = Math.max(18, (a.y - b.y) * 0.6);
    const d = Math.hypot(sx - a.x, (sy - cy) * 0.75);
    if (d < r && d < bd) { bd = d; best = obj; type = t; }
  };
  if (G.map.def.npcs) for (const n of G.map.def.npcs) test(n, n.x + 0.5, n.y + 0.5, 1.9, 'npc');
  for (const m of G.monsters) if (!m.dead) test(m, m.x, m.y, monH(m), 'mon');
  return best ? { type, obj: best } : null;
}

function label(s, x, y, col, font = 'bold 12px Segoe UI, sans-serif') {
  ctx.font = font; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.8)'; ctx.fillText(s, x + 1, y + 1);
  ctx.fillStyle = col; ctx.fillText(s, x, y);
}

function render() {
  ctx.clearRect(0, 0, W, H);
  if (!G.map || !G.p || !window.R3 || G.state === 'menu') return;
  const p = G.p;
  G.hover = G.state === 'play' ? pickAt(G.mouse.x, G.mouse.y) : null;

  for (const pt of G.map.def.portals) {
    const s = w2s(pt.x + 0.5, pt.y + 0.5, 3.0); if (!s.vis) continue;
    const locked = p.level < (pt.req || 1);
    const col = { ciudad: '#ffd54f', bosque: '#8bd48e', cavernas: '#ff8a65', ruinas: '#81d4fa' }[pt.to];
    label(`→ ${MAPS[pt.to].name}`, s.x, s.y, locked ? '#ff8a80' : col);
    if (pt.req > 1) label(`Nivel ${pt.req}+`, s.x, s.y + 14, locked ? '#ff8a80' : '#cfd8dc', '11px Segoe UI, sans-serif');
  }
  if (G.map.def.npcs) for (const n of G.map.def.npcs) {
    const s = w2s(n.x + 0.5, n.y + 0.5, 2.25); if (!s.vis) continue;
    label(n.name, s.x, s.y, '#80d8ff');
    label('!', s.x, s.y - 16 + Math.sin(G.t * 3) * 3, '#ffd54f', 'bold 18px sans-serif');
  }
  for (const m of G.monsters) {
    if (m.dead) continue;
    const d = m.d, hov = G.hover && G.hover.obj === m, tgt = p.target === m;
    if (!(hov || tgt || m.hp < m.maxHp || d.boss)) continue;
    const s = w2s(m.x, m.y, monH(m) + 0.35); if (!s.vis) continue;
    const bw = 44 * Math.max(1, d.size || 1);
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(s.x - bw / 2 - 1, s.y - 1, bw + 2, 6);
    ctx.fillStyle = '#e53935'; ctx.fillRect(s.x - bw / 2, s.y, bw * Math.max(0, m.hp / m.maxHp), 4);
    if (hov || tgt || d.boss) {
      const diff = d.lvl - p.level;
      label(`${d.name}  Nv ${d.lvl}`, s.x, s.y - 6, diff > 8 ? '#ff5252' : diff > 2 ? '#ffb74d' : diff < -10 ? '#9e9e9e' : '#ffffff');
    }
  }
  if (p.hp > 0) { const s = w2s(p.x, p.y, 2.3); if (s.vis) label(p.name, s.x, s.y, '#ffffff'); }

  G.labels = [];
  ctx.font = 'bold 12px Segoe UI, sans-serif'; ctx.textAlign = 'left';
  for (const d of G.drops) {
    const s = w2s(d.x, d.y, 0.5); if (!s.vis) continue;
    const txt = d.zen ? `${d.zen} Zen` : itemName(d.item), col = d.zen ? '#ffd54f' : itemColor(d.item);
    const w = ctx.measureText(txt).width + 10; let x = s.x - w / 2, y = s.y - 20;
    for (let tries = 0; tries < 6; tries++) {
      const hit = G.labels.some(L => x < L.x + L.w && x + w > L.x && y < L.y + L.h && y + 17 > L.y);
      if (!hit) break; y -= 18;
    }
    const hov = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + 17;
    ctx.fillStyle = hov ? 'rgba(40,40,70,0.9)' : 'rgba(0,0,0,0.65)'; ctx.fillRect(x, y, w, 17);
    if (d.item && d.item.kind === 'gem') { ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 16); }
    ctx.fillStyle = col; ctx.fillText(txt, x + 5, y + 13);
    G.labels.push({ x, y, w, h: 17, drop: d });
  }
  ctx.textAlign = 'center';
  for (const t of G.texts) {
    const s = w2s(t.x, t.y, -t.oy / 26 + 0.4), k = t.t / t.life; if (!s.vis) continue;
    ctx.globalAlpha = 1 - k * k; ctx.font = `bold ${t.size + 2}px Segoe UI, sans-serif`;
    ctx.fillStyle = '#000'; ctx.fillText(t.txt, s.x + 1, s.y - k * 40 + 1);
    ctx.fillStyle = t.col; ctx.fillText(t.txt, s.x, s.y - k * 40);
  }
  ctx.globalAlpha = 1;
  if (G.hurt > 0) {
    const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
    gr.addColorStop(0, 'rgba(255,0,0,0)'); gr.addColorStop(1, `rgba(255,0,0,${G.hurt})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  }
  cv.style.cursor = G.selGem ? 'copy' : G.hover ? (G.hover.type === 'mon' ? 'crosshair' : 'pointer') : 'default';
}

// ------------------------------------------------------------
//  Guardado (hasta 5 personajes)
// ------------------------------------------------------------
function loadRoster() {
  try { return parseRoster(localStorage.getItem(SAVE_KEY), CLASSES); }
  catch (e) { return { v: 2, uid: 1000, chars: [] }; }
}
function saveRoster(roster) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(roster)); } catch (e) { }
}
function save() {
  const p = G.p; if (!p) return;
  if (!p.id) p.id = makeCharId();
  const roster = loadRoster();
  const res = upsertCharInRoster(roster, p, uid);
  if (res.ok) saveRoster(res.roster);
}
function deleteSavedChar(id) {
  const updated = removeCharFromRoster(loadRoster(), id);
  saveRoster(updated);
  return updated;
}
function loadSave() {
  const r = loadRoster();
  return r.chars.length ? { v: 2, uid: r.uid, p: r.chars[0] } : null;
}

function startGame(p) {
  if (!window.R3) { $('#name-err').textContent = 'Cargando el motor 3D, espera un momento...'; return; }
  if (!p.id) p.id = makeCharId();
  // Compatibilidad con partidas anteriores sin sexo ni clase en armaduras
  if (p.sex !== 'm' && p.sex !== 'f') p.sex = p.cls === 'arquera' ? 'f' : 'm';
  for (const k of ['helm', 'armor', 'boots']) if (p.eq[k] && !p.eq[k].cls) p.eq[k].cls = p.cls;
  for (const it of p.inv) if (SLOTS[it.kind] && !it.cls) it.cls = p.cls;
  G.keys = {}; G.rot = 0; G.mouse.down = false; G.hold = false; G.dragRot = false;
  G.selGem = null; G.forgeSel = null; G.sellMode = false;
  UI.closeAll();
  const log = $('#log'); if (log) log.innerHTML = '';
  G.p = p; refresh(); if (p.hp <= 1) { p.hp = ST.maxHp; p.mp = ST.maxMp; }
  G.state = 'play';
  $('#death').classList.add('hidden');
  $('#menu').classList.add('hidden'); $('#hud').classList.remove('hidden');
  loadMap(MAPS[p.mapId] ? p.mapId : 'ciudad');
  UI.msg(`Bienvenido a Eternia, ${p.name}. Habla con Elina la Guía si es tu primera vez.`, 'good');
  save();
}

function returnToMenu() {
  if (G.state === 'menu') return;
  save();
  G.keys = {}; G.rot = 0; G.mouse.down = false; G.hold = false; G.dragRot = false;
  G.selGem = null; G.forgeSel = null; G.sellMode = false;
  UI.closeAll();
  G.state = 'menu';
  $('#hud').classList.add('hidden');
  $('#death').classList.add('hidden');
  $('#tooltip').classList.add('hidden');
  $('#gemcursor').classList.add('hidden');
  $('#menu').classList.remove('hidden');
  $('#name-input').value = '';
  $('#name-err').textContent = '';
  UI.renderRoster();
}

// ------------------------------------------------------------
//  Entrada
// ------------------------------------------------------------
cv.addEventListener('mousedown', e => {
  Sfx.init();
  if (G.state !== 'play') return;
  if (e.button === 1) { G.dragRot = true; e.preventDefault(); return; }
  if (e.button === 2) { castSkill(); return; }
  if (e.button !== 0) return;
  if (G.selGem) { G.selGem = null; UI.msg('Selección de gema cancelada.', 'info'); }
  G.mouse.down = true;
  const h = pickAt(e.clientX, e.clientY), p = G.p;
  p.target = null; p.pick = null; G.npcTarget = null; G.hold = false;
  if (h) {
    if (h.type === 'drop') p.pick = h.obj;
    else if (h.type === 'mon') p.target = h.obj;
    else if (h.type === 'npc') G.npcTarget = h.obj;
  } else {
    G.hold = true; const w = s2w(e.clientX, e.clientY); p.mx = w.x; p.my = w.y;
  }
});
addEventListener('mouseup', e => { G.mouse.down = false; G.hold = false; if (e.button === 1) G.dragRot = false; });
cv.addEventListener('wheel', e => { if (window.R3) R3.zoom(Math.sign(e.deltaY) * 1.2); e.preventDefault(); }, { passive: false });
cv.addEventListener('auxclick', e => e.preventDefault());
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'w' || k === 'a' || k === 's' || k === 'd') G.keys[k] = false;
  if (k === 'arrowleft' || k === 'arrowright') G.rot = 0;
});
addEventListener('blur', () => { G.keys = {}; G.rot = 0; G.mouse.down = false; G.hold = false; G.dragRot = false; });
addEventListener('mousemove', e => {
  if (G.dragRot && window.R3) R3.rotate(-(e.clientX - G.mouse.x) * 0.008);
  G.mouse.x = e.clientX; G.mouse.y = e.clientY; UI.moveFloat(e);
});
cv.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (G.state === 'menu' || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === 'w' || k === 'a' || k === 's' || k === 'd') G.keys[k] = true;
  else if (k === 'q') usePotion('hp');
  else if (k === 'e') usePotion('mp');
  else if (k === '1') castSkill();
  else if (k === 'c') UI.toggle('char');
  else if (k === 'i' || k === 'v') UI.toggle('inv');
  else if (k === 'h') UI.toggle('guide');
  else if (k === 'm') { Sfx.muted = !Sfx.muted; UI.msg(Sfx.muted ? 'Sonido desactivado.' : 'Sonido activado.', 'info'); }
  else if (k === ' ') { pickNearest(); e.preventDefault(); }
  else if (k === 'arrowleft') G.rot = -1;
  else if (k === 'arrowright') G.rot = 1;
  else if (k === 'escape') { G.selGem = null; UI.closeAll(); }
});

// ------------------------------------------------------------
//  Bucle principal
// ------------------------------------------------------------
let last = performance.now();
function loop(now) {
  const t = typeof now === 'number' ? now : performance.now();
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  const drew = (G.state === 'play' || G.state === 'dead') && !!window.R3;
  if (G.state === 'play' || G.state === 'dead') { update(dt); UI.tick(); if (window.R3) R3.render(dt); }
  render();
  if (drew && window.R3.isSoftwareGl) R3.afterDraw(() => loop(performance.now()));
  else requestAnimationFrame(loop);
}
addEventListener('beforeunload', save);
UI.initMenu();
requestAnimationFrame(loop);
