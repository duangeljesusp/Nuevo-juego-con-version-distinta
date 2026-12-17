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
  monsters: [], drops: [], proj: [], texts: [], fx: [], labels: [], pending: [], pet: null,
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
  const bf = p.buffs || {};
  if (bf.vigor > 0) maxHp *= 1.2 + s.vit / 1000;
  if (bf.bosque > 0) def = def * 1.25 + 5;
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
  G.drops = []; G.proj = []; G.fx = []; G.texts = []; G.pending = []; G.pet = null;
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

// ------------------------------------------------------------
//  Poderes por clase (CLASS_SKILLS en data.js)
// ------------------------------------------------------------
function skillsOf(p) { return CLASS_SKILLS[p.cls] || []; }
function mainStat(p) { return p.cls === 'caballero' ? p.stats.str : p.cls === 'hechicero' ? p.stats.ene : p.stats.agi; }
function skillRoll(s) {
  const r = roll(s.mult || 1);
  r.d += mainStat(G.p) * (s.k || 0) * ST.dmgMult;
  return r;
}
function hitArea(x, y, rad, s, extra) {
  let n = 0;
  for (const m of G.monsters) if (!m.dead && Math.hypot(m.x - x, m.y - y) <= rad + (m.d.size || 0.8) * 0.3) {
    if (extra) extra(m);
    hitMonster(m, skillRoll(s)); n++;
  }
  return n;
}
// distancia de m al segmento (x0,y0)-(x1,y1)
function segDist(m, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
  const t = clamp(((m.x - x0) * dx + (m.y - y0) * dy) / L2, 0, 1);
  return Math.hypot(m.x - (x0 + dx * t), m.y - (y0 + dy * t));
}
function aimPoint(range) {
  const p = G.p, w = s2w(G.mouse.x, G.mouse.y);
  let tx = w.x, ty = w.y; const d = Math.hypot(tx - p.x, ty - p.y);
  if (d > range) { tx = p.x + (tx - p.x) / d * range; ty = p.y + (ty - p.y) / d * range; }
  if (d < 0.01) { tx = p.x + Math.cos(p.dir || 0); ty = p.y + Math.sin(p.dir || 0); }
  return { x: tx, y: ty };
}
function selectSkill(i) {
  const p = G.p, s = skillsOf(p)[i]; if (!s) return;
  if (p.level < s.lvl) { UI.msg(`${s.name} se desbloquea a nivel ${s.lvl}.`, 'warn'); return; }
  p.selSkill = i; UI.dirty = true; Sfx.play('click');
}
function castSkill(i) {
  const p = G.p; if (G.state !== 'play' || p.hp <= 0) return;
  const list = skillsOf(p);
  if (i == null) i = p.selSkill || 0;
  const s = list[i]; if (!s) return;
  if (!p.cds) p.cds = [];
  if (p.level < s.lvl) { UI.msg(`${s.name} se desbloquea a nivel ${s.lvl}.`, 'warn'); return; }
  if (G.map.def.safe) { UI.msg('No puedes usar habilidades en la ciudad.', 'warn'); return; }
  if ((p.cds[i] || 0) > 0) return;
  if (p.mp < s.mana) { UI.msg('Maná insuficiente. Usa una Poción Azul (E).', 'warn'); return; }
  p.mp -= s.mana; p.cds[i] = s.cd; p.skillCd = Math.max(p.skillCd || 0, 0.25); p.anim = 0.35; p.selSkill = i;
  const w = s2w(G.mouse.x, G.mouse.y);
  const a0 = Math.atan2(w.y - p.y, w.x - p.x);
  p.dir = a0;
  const col = s.color;
  switch (s.type) {
    case 'cone': {
      G.fx.push({ type: 'slash', x: p.x, y: p.y, dir: a0, r: s.range, col, t: 0, life: 0.4 });
      for (const m of G.monsters) {
        if (m.dead) continue;
        const d = dist(p, m); if (d > s.range + 0.3) continue;
        let da = Math.atan2(m.y - p.y, m.x - p.x) - a0; da = Math.atan2(Math.sin(da), Math.cos(da));
        if (Math.abs(da) <= s.arc / 2 || d < 0.8) hitMonster(m, skillRoll(s));
      }
      Sfx.play('slash'); break;
    }
    case 'dash': {
      const x0 = p.x, y0 = p.y; let x1 = x0, y1 = y0;
      for (let k = 1; k <= 30; k++) {
        const nx = x0 + Math.cos(a0) * s.range * k / 30, ny = y0 + Math.sin(a0) * s.range * k / 30;
        if (!walkable(nx, ny)) break; x1 = nx; y1 = ny;
      }
      for (const m of G.monsters) if (!m.dead && segDist(m, x0, y0, x1, y1) <= s.width) hitMonster(m, skillRoll(s));
      p.x = x1; p.y = y1; p.mx = null; p.target = null;
      G.fx.push({ type: 'dash', x: x0, y: y0, x1, y1, col, t: 0, life: 0.5 });
      Sfx.play('dash'); break;
    }
    case 'spin': {
      G.fx.push({ type: 'whirl', follow: true, x: p.x, y: p.y, r: s.radius, col, t: 0, life: 0.6 });
      hitArea(p.x, p.y, s.radius, s);
      Sfx.play('whirl'); break;
    }
    case 'quake': {
      const t = aimPoint(s.range);
      G.fx.push({ type: 'quake', x: t.x, y: t.y, r: s.radius, col, t: 0, life: 1.0 });
      hitArea(t.x, t.y, s.radius, s, m => { m.stunT = s.stun; });
      Sfx.play('quake'); break;
    }
    case 'pierce': {
      const x1 = p.x + Math.cos(a0) * s.range, y1 = p.y + Math.sin(a0) * s.range;
      for (const m of G.monsters) if (!m.dead && segDist(m, p.x, p.y, x1, y1) <= s.width) hitMonster(m, skillRoll(s));
      G.fx.push({ type: 'pierce', x: p.x, y: p.y, dir: a0, len: s.range, col, t: 0, life: 0.5 });
      Sfx.play('pierce'); break;
    }
    case 'buff': {
      if (!p.buffs) p.buffs = {};
      p.buffs[s.buff] = s.dur;
      if (s.buff === 'vigor') { const old = ST.maxHp; refresh(); p.hp += ST.maxHp - old; }
      if (s.buff === 'egida') G.fx.push({ type: 'shield', follow: true, x: p.x, y: p.y, col, t: 0, life: s.dur, buff: 'egida' });
      G.fx.push({ type: 'pillar', follow: true, x: p.x, y: p.y, col, t: 0, life: 1.4 });
      UI.msg(`${s.name} activo durante ${s.dur} s.`, 'good');
      Sfx.play('buff'); break;
    }
    case 'bolt': {
      G.proj.push({ x: p.x, y: p.y, vx: Math.cos(a0) * 11, vy: Math.sin(a0) * 11, dmg: null, skill: s, col, kind: 'fire', aoe: s.radius, life: s.range / 11 });
      Sfx.play('fire'); break;
    }
    case 'wave': {
      G.proj.push({ x: p.x, y: p.y, vx: Math.cos(a0) * 8, vy: Math.sin(a0) * 8, skill: s, col, kind: 'wave', pierce: true, hit: new Set(), width: s.width, life: s.range / 8, ground: true });
      Sfx.play('wave'); break;
    }
    case 'frost': {
      const t = aimPoint(s.range);
      G.fx.push({ type: 'frost', x: t.x, y: t.y, r: s.radius, col, t: 0, life: 1.2 });
      hitArea(t.x, t.y, s.radius, s, m => { m.slowT = s.slow; });
      Sfx.play('ice'); break;
    }
    case 'meteor': {
      const t = aimPoint(s.range);
      for (let k = 0; k < s.count; k++) {
        const a = Math.random() * 6.28, r = k === 0 ? 0 : rand(0.6, s.radius);
        const mx = t.x + Math.cos(a) * r, my = t.y + Math.sin(a) * r, delay = k * 0.18;
        G.fx.push({ type: 'meteor', x: mx, y: my, col, t: -delay, life: 0.55 });
        G.pending.push({ t: delay + 0.55, x: mx, y: my, r: 1.4, s, fx: 'blast', col, sfx: 'boom' });
      }
      Sfx.play('meteor'); break;
    }
    case 'spirits': {
      if (!p.buffs) p.buffs = {};
      p.buffs.spirits = s.dur; G.spiritSkill = s; G.spiritTick = 0;
      G.fx.push({ type: 'spirits', follow: true, x: p.x, y: p.y, r: s.radius, col, t: 0, life: s.dur });
      Sfx.play('spirit'); break;
    }
    case 'multi': {
      for (let k = 0; k < s.count; k++) {
        const a = a0 + (k - (s.count - 1) / 2) * s.spread;
        G.proj.push({ x: p.x, y: p.y, vx: Math.cos(a) * 15, vy: Math.sin(a) * 15, skill: s, col, kind: 'arrow', glow: true, life: 0.62 });
      }
      Sfx.play('arrow3'); break;
    }
    case 'icearrow': {
      G.proj.push({ x: p.x, y: p.y, vx: Math.cos(a0) * 15, vy: Math.sin(a0) * 15, skill: s, col, kind: 'icearrow', slow: s.slow, life: 0.65 });
      Sfx.play('ice'); break;
    }
    case 'pierceArrow': {
      G.proj.push({ x: p.x, y: p.y, vx: Math.cos(a0) * 17, vy: Math.sin(a0) * 17, skill: s, col, kind: 'parrow', pierce: true, hit: new Set(), life: s.range / 17 });
      Sfx.play('pierce'); break;
    }
    case 'heal': {
      if (!p.buffs) p.buffs = {};
      const amt = Math.round(ST.maxHp * 0.25 + p.stats.ene * 2);
      p.hp = Math.min(ST.maxHp, p.hp + amt); p.buffs.bosque = s.dur; refresh();
      addText(p.x, p.y, `+${amt}`, '#69f0ae', 16, -60);
      G.fx.push({ type: 'heal', follow: true, x: p.x, y: p.y, col, t: 0, life: 1.6 });
      Sfx.play('heal'); break;
    }
    case 'rain': {
      const t = aimPoint(s.range);
      G.fx.push({ type: 'rain', x: t.x, y: t.y, r: s.radius, col, t: 0, life: 1.6 });
      for (let k = 0; k < s.ticks; k++) G.pending.push({ t: 0.25 + k * 0.22, x: t.x, y: t.y, r: s.radius, s });
      Sfx.play('rain'); break;
    }
    case 'summon': {
      G.pet = { x: p.x - 0.8, y: p.y + 0.4, t: s.dur, life: s.dur, atkCd: 0, target: null, dir: 0, moving: false, s, born: 0 };
      G.fx.push({ type: 'pillar', x: G.pet.x, y: G.pet.y, col, t: 0, life: 1.2 });
      UI.msg('Un lobo espectral responde a tu llamada.', 'good');
      Sfx.play('summon'); break;
    }
  }
}

function updateSkills(dt) {
  const p = G.p;
  if (p.cds) for (let i = 0; i < p.cds.length; i++) if (p.cds[i] > 0) p.cds[i] -= dt;
  if (p.buffs) for (const k of Object.keys(p.buffs)) {
    p.buffs[k] -= dt;
    if (p.buffs[k] <= 0) {
      delete p.buffs[k];
      if (k === 'vigor' || k === 'bosque') refresh();
      const nm = { vigor: 'Vigor del Coloso', egida: 'Égida de Maná', bosque: 'Bendición del Bosque' }[k];
      if (nm) UI.msg(`${nm} se ha disipado.`, 'info');
    }
  }
  if (p.buffs && p.buffs.spirits > 0 && G.spiritSkill) {
    G.spiritTick -= dt;
    if (G.spiritTick <= 0) { G.spiritTick = G.spiritSkill.tick; hitArea(p.x, p.y, G.spiritSkill.radius, G.spiritSkill); }
  }
  for (let i = G.pending.length - 1; i >= 0; i--) {
    const e = G.pending[i]; e.t -= dt; if (e.t > 0) continue;
    G.pending.splice(i, 1);
    hitArea(e.x, e.y, e.r, e.s);
    if (e.fx) G.fx.push({ type: e.fx, x: e.x, y: e.y, r: e.r, col: e.col, t: 0, life: 0.6 });
    if (e.sfx) Sfx.play(e.sfx);
  }
  const pet = G.pet;
  if (pet) {
    pet.t -= dt; pet.born += dt; pet.atkCd -= dt;
    if (pet.t <= 0 || G.map.def.safe) { G.fx.push({ type: 'pillar', x: pet.x, y: pet.y, col: pet.s.color, t: 0, life: 0.8 }); G.pet = null; return; }
    if (pet.target && (pet.target.dead || dist(pet.target, p) > 9)) pet.target = null;
    if (!pet.target) {
      let best = null, bd = 6.5;
      for (const m of G.monsters) if (!m.dead) { const d = dist(m, p); if (d < bd) { bd = d; best = m; } }
      pet.target = best;
    }
    pet.moving = false;
    if (pet.target) {
      const m = pet.target, d = dist(pet, m);
      if (d > 1.0) { moveToward(pet, m.x, m.y, 5.2, dt); pet.moving = true; }
      else { pet.dir = Math.atan2(m.y - pet.y, m.x - pet.x); if (pet.atkCd <= 0) { pet.atkCd = 0.85; pet.bite = 0.3; hitMonster(m, skillRoll(pet.s)); Sfx.play('hit'); } }
    } else if (dist(pet, p) > 2.0) { moveToward(pet, p.x - 0.8, p.y + 0.5, 5.0, dt); pet.moving = true; }
    pet.bite = Math.max(0, (pet.bite || 0) - dt);
  }
}

function monsterHit(m) {
  const p = G.p;
  if (Math.random() * 100 < ST.dodge) { addText(p.x, p.y, 'Esquivado', '#b0bec5', 12, -55); return; }
  const r = rand(m.d.dmg[0], m.d.dmg[1]);
  let dmg = Math.max(1, Math.round((r - ST.def * 0.5) * (1 - ST.absorb)));
  if (p.buffs && p.buffs.egida > 0 && p.mp > 0) { const a = Math.min(Math.round(dmg * 0.35), Math.floor(p.mp)); dmg -= a; p.mp -= a; }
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
  p.atkCd -= dt; p.skillCd -= dt; updateSkills(dt); if (G.state !== 'play') return; p.anim = Math.max(0, (p.anim || 0) - dt);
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
    if (m.slowT > 0) m.slowT -= dt;
    if (m.stunT > 0) { m.stunT -= dt; m.moving = false; continue; }
    const d = m.d, dp = dist(m, p), dh = Math.hypot(m.x - m.hx, m.y - m.hy);
    const aggroR = d.aggroR || 5, range = (d.size || 0.8) * 0.6 + 0.8, spd = (d.speed || 1.8) * (m.slowT > 0 ? 0.4 : 1);
    if (m.aggro && (dp > aggroR * 2.5 || dh > 16 || !alive)) m.aggro = false;
    if (alive && !m.aggro && dp < aggroR) m.aggro = true;
    if (m.aggro) {
      if (dp > range) { moveToward(m, p.x, p.y, spd, dt); m.moving = true; }
      else { m.moving = false; m.dir = Math.atan2(p.y - m.y, p.x - m.x); if (m.atkCd <= 0) { m.atkCd = (d.boss ? 1.1 : 1.4) * (m.slowT > 0 ? 1.6 : 1); monsterHit(m); } }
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

function projHit(pr, m) {
  const r = pr.dmg || skillRoll(pr.skill);
  hitMonster(m, r);
  if (pr.slow) { m.slowT = pr.slow; G.fx.push({ type: 'frost', x: m.x, y: m.y, r: 0.9, col: pr.col, t: 0, life: 0.7 }); }
}
function projEnd(pr) {
  if (pr.aoe) {
    hitArea(pr.x, pr.y, pr.aoe, pr.skill);
    G.fx.push({ type: 'blast', x: pr.x, y: pr.y, r: pr.aoe, col: pr.col, t: 0, life: 0.55 });
    Sfx.play('boom');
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
      if (!walkable(pr.x, pr.y) && !pr.ground) done = true;
      if (pr.pierce) {
        const wd = pr.width || 0.6;
        for (const m of G.monsters) if (!m.dead && !pr.hit.has(m) && Math.hypot(m.x - pr.x, m.y - pr.y) < wd) { pr.hit.add(m); projHit(pr, m); }
      } else {
        for (const m of G.monsters) if (!m.dead && Math.hypot(m.x - pr.x, m.y - pr.y) < 0.6) { if (!pr.aoe) projHit(pr, m); done = true; break; }
      }
    }
    if (done) { projEnd(pr); G.proj.splice(i, 1); }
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
  p.cds = []; p.buffs = {}; p.selSkill = 0; G.pet = null; G.pending = [];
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
  if (G.state === 'menu' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  const k = e.key.toLowerCase();
  if (k === 'w' || k === 'a' || k === 's' || k === 'd') G.keys[k] = true;
  else if (k === 'q') usePotion('hp');
  else if (k === 'e') usePotion('mp');
  else if (k >= '1' && k <= '6' && k.length === 1) castSkill(+k - 1);
  else if (k === 'c') UI.toggle('char');
  else if (k === 'i' || k === 'v') UI.toggle('inv');
  else if (k === 'h') UI.toggle('guide');
  else if (k === 'o') UI.toggle('opts');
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
