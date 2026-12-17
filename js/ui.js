'use strict';
// ============================================================
//  Alas de Eternia - interfaz (HUD, paneles, menú)
// ============================================================


// ============================================================
//  Opciones gráficas (se guardan en localStorage si está disponible)
// ============================================================
const OPT_KEY = 'alas_de_eternia_opciones_v1';
const GameOpts = {
  q: null, presets: null,
  load() {
    try { const j = JSON.parse(localStorage.getItem(OPT_KEY) || 'null'); return j && typeof j === 'object' ? j : null; }
    catch (e) { return null; }
  },
  save() {
    if (!this.q) return;
    const { preset, res, shadows, post, view, ao, fps } = this.q;
    try { localStorage.setItem(OPT_KEY, JSON.stringify({ preset, res, shadows, post, view, ao, fps })); } catch (e) { /* sin almacenamiento (iframe/Page): solo esta sesión */ }
  },
  attach(q, presets) { this.q = q; this.presets = presets; this.render(); },
  set(patch) {
    if (!window.R3 || !this.q) return;
    if (patch.preset && patch.preset !== 'custom' && this.presets[patch.preset]) patch = { ...this.presets[patch.preset], preset: patch.preset };
    else if (!('preset' in patch) && !('fps' in patch)) patch.preset = 'custom';
    R3.applyOptions(patch); this.save(); this.render();
  },
  render() {
    const el = document.getElementById('opts-body'); if (!el || !this.q) return;
    const q = this.q, sel = (v, opts) => opts.map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${t}</option>`).join('');
    el.innerHTML = `
      <label class="opt"><span>Calidad</span><select data-opt="preset">${sel(q.preset, [['baja', 'Baja'], ['media', 'Media'], ['alta', 'Alta'], ['ultra', 'Ultra'], ['custom', 'Personalizada']])}</select></label>
      <label class="opt"><span>Resolución <b>${Math.round(q.res * 100)}%</b></span><input type="range" min="50" max="100" step="5" value="${Math.round(q.res * 100)}" data-opt="res"></label>
      <label class="opt"><span>Sombras</span><select data-opt="shadows">${sel(q.shadows, [['off', 'Desactivadas'], ['baja', 'Bajas'], ['alta', 'Altas (suaves)']])}</select></label>
      <label class="opt"><span>Postprocesado (bloom, color, suavizado)</span><input type="checkbox" data-opt="post"${q.post ? ' checked' : ''}></label>
      <label class="opt"><span>Oclusión ambiental (SSAO)</span><input type="checkbox" data-opt="ao"${q.ao ? ' checked' : ''}${q.post ? '' : ' disabled'}></label>
      <label class="opt"><span>Distancia de visión <b>${Math.round(q.view * 100)}%</b></span><input type="range" min="60" max="150" step="5" value="${Math.round(q.view * 100)}" data-opt="view"></label>
      <label class="opt"><span>Mostrar FPS</span><input type="checkbox" data-opt="fps"${q.fps ? ' checked' : ''}></label>
      <p class="opt-note">Los cambios se aplican al instante. Baja la resolución o las sombras si el juego va lento.</p>`;
  },
  bind() {
    const el = document.getElementById('opts-body'); if (!el) return;
    const on = e => {
      const t = e.target, k = t.dataset && t.dataset.opt; if (!k) return;
      let v = t.type === 'checkbox' ? t.checked : t.value;
      if (k === 'res' || k === 'view') { v = +v / 100; if (e.type === 'input') { const b = t.parentElement.querySelector('b'); if (b) b.textContent = Math.round(v * 100) + '%'; } }
      if (e.type === 'input' && t.type === 'range') { if (window.R3) R3.applyOptions({ [k]: v, preset: 'custom' }); return; }
      this.set({ [k]: v });
    };
    el.addEventListener('change', on); el.addEventListener('input', on);
  }
};
window.GameOpts = GameOpts;

const UI = {
  dirty: true,
  open: {},

  msg(text, type = 'info') {
    const log = $('#log'), el = document.createElement('div');
    el.className = 'msg ' + type; el.innerHTML = text;
    log.appendChild(el);
    while (log.children.length > 7) log.removeChild(log.firstChild);
    setTimeout(() => el.classList.add('fade'), 7000);
  },

  // ---------- paneles ----------
  openPanel(id) {
    this.open[id] = true; $('#panel-' + id).classList.remove('hidden');
    if ((id === 'shop' || id === 'forge')) { this.open.inv = true; $('#panel-inv').classList.remove('hidden'); }
    if (id !== 'forge') G.forgeSel = G.forgeSel;
    if (id === 'shop') G.sellMode = false;
    this.dirty = true; Sfx.play('click');
  },
  closePanel(id) {
    this.open[id] = false; const el = $('#panel-' + id); if (el) el.classList.add('hidden');
    if (id === 'forge') G.forgeSel = null;
    if (id === 'shop') G.sellMode = false;
    this.dirty = true;
  },
  toggle(id) { this.open[id] ? this.closePanel(id) : this.openPanel(id); },
  closeAll() { for (const id of ['char', 'inv', 'shop', 'forge', 'guide', 'opts', 'credits']) this.closePanel(id); },

  // ---------- refresco por frame ----------
  tick() {
    const p = G.p; if (!p) return;
    const hpK = clamp(p.hp / ST.maxHp, 0, 1), mpK = clamp(p.mp / ST.maxMp, 0, 1);
    $('#hp-fill').style.height = (hpK * 100) + '%';
    $('#mp-fill').style.height = (mpK * 100) + '%';
    $('#hp-txt').textContent = `${Math.ceil(p.hp)}/${ST.maxHp}`;
    $('#mp-txt').textContent = `${Math.floor(p.mp)}/${ST.maxMp}`;
    const need = expNeed(p.level);
    $('#exp-fill').style.width = (p.level >= MAX_LEVEL ? 100 : p.exp / need * 100) + '%';
    $('#exp-txt').textContent = `Nivel ${p.level} · EXP ${Math.floor(p.exp).toLocaleString('es')} / ${need.toLocaleString('es')} (${(p.exp / need * 100).toFixed(1)}%)`;
    this.tickSkills(p);
    const hpPot = p.inv.find(o => o.kind === 'potion' && o.pot === 'hp'), mpPot = p.inv.find(o => o.kind === 'potion' && o.pot === 'mp');
    $('#pot-hp-n').textContent = hpPot ? hpPot.qty : 0;
    $('#pot-mp-n').textContent = mpPot ? mpPot.qty : 0;
    $('#btn-char').classList.toggle('alert', p.points > 0);
    if (p.zen !== this._zen || p.level !== this._lvl) { this._zen = p.zen; this._lvl = p.level; this.dirty = true; }
    if (this.dirty) { this.dirty = false; this.renderPanels(); }
    $('#gemcursor').classList.toggle('hidden', !G.selGem);
    if (G.selGem) $('#gemcursor').innerHTML = `${itemIconHTML(G.selGem)} ${GEMS[G.selGem.gem].name}: clic en un objeto`;
  },
  // barra de poderes (teclas 1-6, clic derecho = seleccionado)
  tickSkills(p) {
    const bar = $('#skillbar'); if (!bar) return;
    const list = CLASS_SKILLS[p.cls] || [], sig = p.cls + '|' + p.level + '|' + (p.selSkill || 0);
    if (bar._sig !== sig) {
      bar._sig = sig;
      bar.innerHTML = list.map((s, i) => {
        const lock = p.level < s.lvl;
        return `<div class="sk ${lock ? 'lock' : ''} ${(p.selSkill || 0) === i ? 'sel' : ''}" data-skill="${i}" style="--sc:${s.color}"
          title="${s.name} · nivel ${s.lvl} · ${s.mana} maná · ${s.cd} s\n${s.desc}${lock ? '\n(Se desbloquea a nivel ' + s.lvl + ')' : ''}">
          <span class="ic">${s.icon}</span><div class="cd"></div><kbd>${i + 1}</kbd>${lock ? `<small>${s.lvl}</small>` : ''}</div>`;
      }).join('');
      bar._els = [...bar.children];
    }
    list.forEach((s, i) => {
      const el = bar._els[i]; if (!el) return;
      const cd = (p.cds && p.cds[i]) || 0;
      el.firstElementChild.nextElementSibling.style.height = (clamp(cd / s.cd, 0, 1) * 100) + '%';
      el.classList.toggle('nomana', p.mp < s.mana);
    });
  },
  moveFloat(e) {
    const gc = $('#gemcursor'); gc.style.left = (e.clientX + 16) + 'px'; gc.style.top = (e.clientY + 16) + 'px';
    const tt = $('#tooltip');
    if (!tt.classList.contains('hidden')) {
      const r = tt.getBoundingClientRect();
      let x = e.clientX + 18, y = e.clientY + 18;
      if (x + r.width > innerWidth) x = e.clientX - r.width - 12;
      if (y + r.height > innerHeight) y = innerHeight - r.height - 6;
      tt.style.left = x + 'px'; tt.style.top = y + 'px';
    }
  },

  renderPanels() {
    if (this.open.char) this.renderChar();
    if (this.open.inv) this.renderInv();
    if (this.open.shop) this.renderShop();
    if (this.open.forge) this.renderForge();
    if (this.open.guide) this.renderGuide();
  },

  slotEl(it, extraClass = '') {
    const el = document.createElement('div');
    el.className = 'slot ' + extraClass;
    if (it) {
      el._item = it;
      el.innerHTML = `<span class="ico">${itemIconHTML(it)}</span>` +
        (it.lvl > 0 ? `<span class="lv">+${it.lvl}</span>` : '') +
        (it.qty > 1 ? `<span class="qty">${it.qty}</span>` : '');
      el.style.borderColor = itemColor(it);
      if (it.exc) el.classList.add('exc');
      if (G.forgeSel === it) el.classList.add('sel');
      if (G.selGem === it) el.classList.add('sel');
    }
    return el;
  },

  // ---------- personaje ----------
  renderChar() {
    const p = G.p, c = CLASSES[p.cls], b = $('#char-body');
    const names = { str: 'Fuerza', agi: 'Agilidad', vit: 'Vitalidad', ene: 'Energía' };
    const help = {
      str: p.cls === 'caballero' ? 'Daño físico' : 'Requisito de equipo',
      agi: 'Velocidad de ataque, defensa' + (p.cls === 'arquera' ? ', daño' : ''),
      vit: 'Vida máxima', ene: p.cls === 'hechicero' ? 'Daño mágico, maná' : 'Maná'
    };
    const sexTxt = p.sex === 'f' ? '♀ Mujer' : '♂ Hombre';
    let h = `<div class="ch-head"><b>${this.esc(p.name)}</b><span>${c.icon} ${c.name} · ${sexTxt} · Nivel ${p.level}</span></div>`;
    h += `<div class="ch-points ${p.points ? 'on' : ''}">Puntos libres: <b>${p.points}</b> <small>(Shift+clic = 10)</small></div>`;
    for (const k of ['str', 'agi', 'vit', 'ene']) {
      h += `<div class="stat"><span class="sn">${names[k]}</span><b>${p.stats[k]}</b>` +
        `<button data-stat="${k}" ${p.points ? '' : 'disabled'}>+</button><small>${help[k]}</small></div>`;
    }
    h += `<div class="derived">
      <div><span>Daño</span><b>${Math.round(ST.minDmg * ST.dmgMult)} ~ ${Math.round(ST.maxDmg * ST.dmgMult)}</b></div>
      <div><span>Defensa</span><b>${ST.def}</b></div>
      <div><span>Vida</span><b>${ST.maxHp}</b></div>
      <div><span>Maná</span><b>${ST.maxMp}</b></div>
      <div><span>Crítico</span><b>${ST.crit}%</b></div>
      <div><span>Esquiva</span><b>${ST.dodge.toFixed(0)}%</b></div>
      <div><span>Ataques/seg</span><b>${(1 / ST.atkDelay).toFixed(2)}</b></div>
      <div><span>Absorción</span><b>${Math.round(ST.absorb * 100)}%</b></div>
      <div><span>Zen</span><b>${p.zen.toLocaleString('es')}</b></div>
      <div><span>Poder (clic der.)</span><b>${(CLASS_SKILLS[p.cls][p.selSkill || 0] || c.skill).name}</b></div></div>`;
    const bf = p.buffs || {}, act = Object.keys(bf).filter(k => bf[k] > 0);
    h += `<div class="sk-list"><h4>Poderes${act.length ? ' · activos: ' + act.length : ''}</h4>`;
    (CLASS_SKILLS[p.cls] || []).forEach((s, i) => {
      const lock = p.level < s.lvl;
      h += `<div class="sk-row ${lock ? 'lock' : ''} ${(p.selSkill || 0) === i ? 'sel' : ''}" data-skill="${i}">
        <span class="si">${s.icon}</span><div><b>${i + 1}. ${s.name}</b> <span class="meta">· Nv ${s.lvl} · ${s.mana} maná · ${s.cd} s${lock ? ' · 🔒' : ''}</span>
        <p>${s.desc}</p></div></div>`;
    });
    h += `</div>`;
    b.innerHTML = h;
  },

  // ---------- inventario ----------
  renderInv() {
    const p = G.p, eqEl = $('#equip'), grid = $('#inv-grid');
    eqEl.innerHTML = '';
    const cs = CLASS_SLOTS[p.cls] || SLOTS;
    const labels = { weapon: 'Arma', helm: cs.helm.name, armor: cs.armor.name, boots: cs.boots.name, wings: 'Alas' };
    for (const k of ['weapon', 'helm', 'armor', 'boots', 'wings']) {
      const wrap = document.createElement('div'); wrap.className = 'eqslot';
      const el = this.slotEl(p.eq[k], 'eq'); el.dataset.eq = k;
      if (!p.eq[k]) el.innerHTML = `<span class="ph">${labels[k]}</span>`;
      wrap.appendChild(el); eqEl.appendChild(wrap);
    }
    grid.innerHTML = '';
    for (let i = 0; i < INV_MAX; i++) { const el = this.slotEl(p.inv[i]); el.dataset.inv = i; grid.appendChild(el); }
    $('#inv-zen').textContent = p.zen.toLocaleString('es') + ' zen';
    let hint = 'Clic: equipar / usar · Gemas: clic en la gema y luego en el objeto';
    if (this.open.shop) hint = G.sellMode ? 'MODO VENDER: clic en un objeto para venderlo' : 'Activa "Vender" en la tienda para vender objetos';
    if (this.open.forge) hint = 'Clic en un objeto para ponerlo en la Forja del Caos';
    $('#inv-hint').textContent = hint;
  },
  clickInvItem(it, eqSlot) {
    const p = G.p; if (!it) return;
    if (G.selGem && G.selGem !== it) { applyGem(G.selGem, it); return; }
    if (eqSlot) {
      if (this.open.forge) { G.forgeSel = null; UI.msg('Desequipa el objeto para usarlo en la Forja.', 'warn'); return; }
      unequip(eqSlot); return;
    }
    if (this.open.shop && G.sellMode) {
      const v = itemValue(it); removeItem(it); p.zen += v; Sfx.play('buy');
      UI.msg(`Vendiste ${itemName(it)} por ${v.toLocaleString('es')} zen.`, 'info'); this.dirty = true; return;
    }
    if (this.open.forge && isEquip(it)) { G.forgeSel = it; Sfx.play('click'); this.dirty = true; return; }
    if (it.kind === 'gem') {
      if (G.selGem === it) { G.selGem = null; } else { G.selGem = it; UI.msg(`${GEMS[it.gem].name} seleccionada. Haz clic en el objeto a mejorar.`, 'info'); }
      this.dirty = true; return;
    }
    if (it.kind === 'potion') { usePotion(it.pot); return; }
    if (isEquip(it)) equip(it);
  },

  // ---------- tienda ----------
  shopList() {
    const p = G.p, cls = p.cls, wt = CLASSES[cls].weapon;
    const out = [
      { item: makePotion('hp', 1), price: 40 }, { item: makePotion('hp', 10), price: 380 },
      { item: makePotion('mp', 1), price: 30 }, { item: makePotion('mp', 10), price: 280 },
      { item: makeEquip('weapon', 0, { wtype: wt }), price: 120 }, { item: makeEquip('weapon', 1, { wtype: wt }), price: 2600 }
    ];
    const armorPrices = [
      [90, 140, 80],
      [1800, 2600, 1500],
      [8500, 12000, 7500],
      [26000, 36000, 22000],
      [70000, 95000, 60000]
    ];
    for (let t = 0; t < 5; t++) {
      const [ph, pa, pb] = armorPrices[t];
      out.push(
        { item: makeEquip('helm', t, { cls }), price: ph },
        { item: makeEquip('armor', t, { cls }), price: pa },
        { item: makeEquip('boots', t, { cls }), price: pb }
      );
    }
    return out;
  },
  renderShop() {
    if (!this._shop || this._shopCls !== G.p.cls) { this._shop = this.shopList(); this._shopCls = G.p.cls; }
    const list = $('#shop-list'); list.innerHTML = '';
    this._shop.forEach((e, i) => {
      const row = document.createElement('div'); row.className = 'shop-row';
      const sl = this.slotEl(e.item); sl._price = `Precio: ${e.price.toLocaleString('es')} zen`;
      row.appendChild(sl);
      const req = itemReq(e.item);
      const info = document.createElement('div'); info.className = 'shop-info';
      info.innerHTML = `<span style="color:${itemColor(e.item)}">${itemName(e.item)}</span><small>${e.price.toLocaleString('es')} zen${req > 1 ? ` · Nv. ${req}` : ''}</small>`;
      row.appendChild(info);
      const btn = document.createElement('button'); btn.textContent = 'Comprar'; btn.dataset.buy = i;
      if (G.p.zen < e.price) btn.disabled = true;
      row.appendChild(btn); list.appendChild(row);
    });
    $('#sell-toggle').classList.toggle('on', G.sellMode);
    $('#sell-toggle').textContent = G.sellMode ? 'Vender: ACTIVADO' : 'Vender: desactivado';
  },
  buy(i) {
    const e = this._shop[i], p = G.p; if (!e || p.zen < e.price) return;
    const it = JSON.parse(JSON.stringify(e.item)); it.id = uid++;
    if (!addItem(it)) return;
    p.zen -= e.price; Sfx.play('buy'); UI.msg(`Compraste ${itemName(it)}.`, 'info'); this.dirty = true;
  },

  // ---------- forja ----------
  renderForge() {
    const box = $('#forge-slot'); box.innerHTML = '';
    const it = G.forgeSel && (G.p.inv.includes(G.forgeSel) ? G.forgeSel : null);
    if (!it) G.forgeSel = null;
    const el = this.slotEl(it, 'big'); if (!it) el.innerHTML = '<span class="ph">Objeto</span>';
    box.appendChild(el);
    $('#forge-name').innerHTML = it ? `<span style="color:${itemColor(it)}">${itemName(it)}</span>` : 'Elige un objeto de tu inventario';
    const gems = ['bendicion', 'alma', 'vida', 'caos'].map(g => `<span class="gem-ico" style="--c:${GEMS[g].color}"></span>${countGem(g)}`).join(' &nbsp; ');
    $('#forge-gems').innerHTML = `Tus gemas: ${gems} &nbsp; · &nbsp; ${G.p.zen.toLocaleString('es')} zen`;
    const R = forgeRecipes(it), list = $('#forge-recipes'); list.innerHTML = '';
    for (const r of R) {
      const div = document.createElement('div'); div.className = 'recipe' + (r.ok ? ' ok' : '');
      const need = r.need.map(([g, q]) => `${q}× ${GEMS[g].name}`).join(', ') + ` · ${r.cost.toLocaleString('es')} zen`;
      div.innerHTML = `<div class="rn">${r.name}${r.ok ? `<span class="chance">${r.chance}% de éxito</span>` : ''}</div>
        <small>${r.req}</small><small>Necesita: ${need}</small><small class="warnline">${r.fail}</small>
        ${r.ok && r.missing.length ? `<small class="miss">Te falta: ${r.missing.join(', ')}</small>` : ''}`;
      const btn = document.createElement('button'); btn.textContent = 'Combinar'; btn.dataset.forge = r.id;
      btn.disabled = !r.ok || r.missing.length > 0;
      div.appendChild(btn); list.appendChild(div);
    }
  },

  // ---------- guía ----------
  renderGuide() {
    const p = G.p, L = p.level;
    let goal;
    if (L < 6) goal = 'Ve al portal del norte (Bosque de Lunaverde) y caza Arañas cerca de la entrada.';
    else if (L < 10) goal = 'Adéntrate en el bosque: los Lobos Jóvenes dan buena experiencia.';
    else if (L < 15) goal = 'Caza Goblins en lo profundo del bosque. A nivel 15 se abre el portal del este.';
    else if (L < 25) goal = 'Entra a las Cavernas de Ceniza (portal este) y caza Esqueletos.';
    else if (L < 40) goal = 'Gólems y Brujos de Ceniza te esperan al fondo de las cavernas. A nivel 40 se abre el portal del sur.';
    else if (L < 70) goal = 'Explora las Ruinas Heladas: Yetis y Espectros.';
    else goal = 'Derrota al Rey Escarcha en lo más profundo de las Ruinas Heladas.';
    const tips = [];
    if (p.points > 0) tips.push(`Tienes <b>${p.points}</b> puntos sin repartir. Abre tu personaje con <b>C</b>.`);
    if (!p.eq.wings) tips.push('Meta grande: crear las <b>Alas del Alba</b> con Morgo (objeto +4 o más + Gema del Caos + 15.000 zen).');
    const w = p.eq.weapon;
    if (w && w.lvl < 6) tips.push('Usa Gemas de Bendición sobre tu arma para subirla hasta +6 sin riesgo.');
    $('#guide-body').innerHTML = `
      <div class="goal"><b>Objetivo actual</b><br>${goal}</div>
      ${tips.length ? '<div class="tips">' + tips.map(t => `<div>• ${t}</div>`).join('') + '</div>' : ''}
      <h4>Controles</h4>
      <div class="keys">
        <div><kbd>WASD</kbd> o <kbd>Clic izq.</kbd> moverse · clic izq. atacar · recoger · hablar</div>
        <div><kbd>1</kbd>–<kbd>6</kbd> lanzan tus poderes · <kbd>Clic der.</kbd> lanza el poder seleccionado (clic en la barra para elegirlo). Se desbloquean al subir de nivel (ver <kbd>C</kbd>).</div>
        <div><kbd>Q</kbd> poción roja · <kbd>E</kbd> poción azul · <kbd>Espacio</kbd> recoger lo más cercano</div>
        <div><kbd>←</kbd> / <kbd>→</kbd> o botón central: girar cámara · <kbd>C</kbd> personaje · <kbd>I</kbd> inventario · <kbd>H</kbd> guía · <kbd>M</kbd> sonido · <kbd>Esc</kbd> cerrar</div>
      </div>
      <h4>Gemas</h4>
      <div class="keys">${Object.values(GEMS).map(g => `<div><span class="gem-ico" style="--c:${g.color}"></span> <b style="color:${g.color}">${g.name}</b>: ${g.desc}</div>`).join('')}</div>
      <h4>Colores de los objetos</h4>
      <div class="keys"><div><span style="color:#fff">Blanco</span> normal · <span style="color:#82b1ff">Azul</span> +4 a +6 · <span style="color:#ffd54f">Dorado</span> +7 o más · <span style="color:#76ff03">Verde</span> Excelente</div>
      <div>Desde +7 tu arma empieza a brillar. ¡A +11 brilla con todos los colores!</div></div>`;
  },

  esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  },

  renderRoster() {
    const roster = loadRoster();
    const chars = roster.chars;
    const slotsEl = $('#roster-slots');
    const countEl = $('#roster-count');
    const divEl = $('#roster-divider');
    const nameIn = $('#name-input');
    const createBtn = $('#create-btn');
    const delBox = $('#delete-confirm');
    this._pendingDeleteId = null;
    if (delBox) delBox.classList.add('hidden');
    if (countEl) countEl.textContent = `${chars.length} / ${MAX_CHARS}`;
    if (slotsEl) {
      let html = '';
      for (let i = 0; i < MAX_CHARS; i++) {
        const ch = chars[i];
        if (ch) {
          const c = CLASSES[ch.cls];
          const sexTxt = ch.sex === 'f' ? '♀' : '♂';
          const safeName = this.esc(ch.name);
          const safeId = this.esc(ch.id);
          html += `<div class="rslot used" style="--cc:${c.color}">
            <button type="button" class="rdel" data-del-char="${safeId}" title="Borrar personaje" aria-label="Borrar a ${safeName}">✕</button>
            <div class="rico">${c.icon}</div>
            <div class="rname" title="${safeName}">${safeName}</div>
            <div class="rmeta">${c.name} ${sexTxt}<br>Nivel ${ch.level}</div>
            <button type="button" class="rplay" data-play-char="${safeId}" aria-label="Jugar con ${safeName}">Jugar</button>
          </div>`;
        } else {
          html += `<button type="button" class="rslot empty" data-empty-slot="${i + 1}" aria-label="Espacio libre ${i + 1}">
            <span>+</span><small>Espacio libre</small>
          </button>`;
        }
      }
      slotsEl.innerHTML = html;
    }
    const left = MAX_CHARS - chars.length;
    const full = left <= 0;
    if (divEl) {
      divEl.classList.toggle('full', full);
      divEl.textContent = full
        ? `Límite de ${MAX_CHARS} personajes alcanzado · borra uno para crear otro`
        : `Crear personaje nuevo (${left} ${left === 1 ? 'espacio libre' : 'espacios libres'})`;
    }
    if (nameIn) nameIn.disabled = full;
    if (createBtn) {
      createBtn.disabled = full;
      createBtn.textContent = full ? `Límite (${MAX_CHARS}/${MAX_CHARS})` : 'Entrar a Eternia';
    }
  },

  // ---------- menú ----------
  initMenu() {
    let chosen = 'caballero';
    let chosenSex = 'm';
    const cards = $('#class-cards');
    cards.innerHTML = Object.entries(CLASSES).map(([k, c]) => `
      <div class="ccard ${k === chosen ? 'sel' : ''}" data-cls="${k}" style="--cc:${c.color}">
        <div class="cicon">${c.icon}</div><b>${c.name}</b><p>${c.desc}</p>
        <small>Stat principal: ${c.main}<br>Poderes: ${CLASS_SKILLS[k].slice(0, 3).map(x => x.name).join(', ')}…</small></div>`).join('');
    const syncPreview = () => {
      window.__menuSel = { cls: chosen, sex: chosenSex };
      const pn = $('#preview-name'); if (pn) pn.textContent = `${CLASSES[chosen].name} · ${chosenSex === 'f' ? 'Mujer' : 'Hombre'}`;
    };
    const sexRow = $('#sex-select');
    const syncSexUI = () => {
      if (!sexRow) return;
      sexRow.querySelectorAll('.sex-btn').forEach(b => b.classList.toggle('sel', b.dataset.sex === chosenSex));
    };
    syncSexUI(); syncPreview();
    this.renderRoster();
    GameOpts.bind();
    const bo = $('#btn-opts-menu'); if (bo) bo.onclick = () => { Sfx.init(); this.toggle('opts'); };
    const bc = $('#btn-credits'); if (bc) bc.onclick = () => { Sfx.init(); this.toggle('credits'); };

    const delBox = $('#delete-confirm'), delMsg = $('#delete-msg');
    const clearDelete = () => { this._pendingDeleteId = null; if (delBox) delBox.classList.add('hidden'); };

    cards.addEventListener('click', e => {
      const c = e.target.closest('.ccard'); if (!c) return;
      chosen = c.dataset.cls; cards.querySelectorAll('.ccard').forEach(x => x.classList.toggle('sel', x === c));
      chosenSex = chosen === 'arquera' ? 'f' : 'm';
      syncSexUI(); syncPreview();
      $('#name-err').textContent = ''; clearDelete(); Sfx.init(); Sfx.play('click');
    });
    if (sexRow) {
      sexRow.addEventListener('click', e => {
        const b = e.target.closest('.sex-btn'); if (!b) return;
        chosenSex = b.dataset.sex === 'f' ? 'f' : 'm';
        syncSexUI(); syncPreview();
        clearDelete(); Sfx.init(); Sfx.play('click');
      });
    }
    const slotsEl = $('#roster-slots');
    if (slotsEl) {
      slotsEl.addEventListener('click', e => {
        const playBtn = e.target.closest('[data-play-char]');
        if (playBtn) {
          Sfx.init(); Sfx.play('click');
          const roster = loadRoster();
          const ch = roster.chars.find(x => x.id === playBtn.dataset.playChar);
          if (ch) { uid = Math.max(uid, roster.uid || 1000); startGame(ch); }
          return;
        }
        const delBtn = e.target.closest('[data-del-char]');
        if (delBtn) {
          Sfx.init(); Sfx.play('click');
          const roster = loadRoster();
          const ch = roster.chars.find(x => x.id === delBtn.dataset.delChar);
          if (!ch) return;
          this._pendingDeleteId = ch.id;
          delMsg.textContent = `¿Seguro que quieres borrar a "${ch.name}" (${CLASSES[ch.cls].name}, nivel ${ch.level})? Esta acción no se puede deshacer.`;
          delBox.classList.remove('hidden');
          return;
        }
        if (e.target.closest('[data-empty-slot]')) {
          Sfx.init(); clearDelete();
          const inp = $('#name-input'); if (inp && !inp.disabled) inp.focus();
        }
      });
    }
    $('#delete-yes').onclick = () => {
      Sfx.init();
      if (!this._pendingDeleteId) return;
      deleteSavedChar(this._pendingDeleteId);
      clearDelete();
      $('#name-err').textContent = '';
      this.renderRoster();
      Sfx.play('click');
    };
    $('#delete-no').onclick = () => { Sfx.init(); clearDelete(); Sfx.play('click'); };

    $('#create-btn').onclick = () => {
      Sfx.init(); clearDelete();
      const roster = loadRoster();
      const check = canCreateChar(roster, $('#name-input').value);
      if (!check.ok) { $('#name-err').textContent = check.msg; return; }
      $('#name-err').textContent = '';
      uid = Math.max(uid, roster.uid || 1000);
      startGame(newPlayer(check.name, chosen, chosenSex));
    };
    $('#name-input').addEventListener('input', () => { $('#name-err').textContent = ''; clearDelete(); });
    $('#name-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('#create-btn').click(); });

    // eventos de la interfaz (delegación)
    document.addEventListener('click', e => {
      const t = e.target;
      const close = t.closest('[data-close]'); if (close) { this.closePanel(close.dataset.close); return; }
      const st = t.closest('[data-stat]');
      if (st && !st.disabled) {
        const p = G.p, n = Math.min(p.points, e.shiftKey ? 10 : 1);
        if (n > 0) { p.stats[st.dataset.stat] += n; p.points -= n; refresh(); Sfx.play('click'); }
        return;
      }
      const buy = t.closest('[data-buy]'); if (buy) { this.buy(+buy.dataset.buy); return; }
      const fg = t.closest('[data-forge]'); if (fg) { forgeCombine(fg.dataset.forge); return; }
      if (t.closest('#sell-toggle')) { G.sellMode = !G.sellMode; this.dirty = true; Sfx.play('click'); return; }
      const slot = t.closest('.slot');
      if (slot && slot._item && slot.closest('#panel-inv')) { this.clickInvItem(slot._item, slot.dataset.eq); $('#tooltip').classList.add('hidden'); return; }
      if (slot && slot.closest('#forge-slot') && G.forgeSel) { G.forgeSel = null; this.dirty = true; return; }
      const sk = t.closest('[data-skill]');
      if (sk && G.p) { selectSkill(+sk.dataset.skill); return; }
      const hb = t.closest('[data-hud]');
      if (hb) {
        const a = hb.dataset.hud;
        if (a === 'hp') usePotion('hp'); else if (a === 'mp') usePotion('mp'); else if (a === 'skill') castSkill();
        else if (a === 'menu') { Sfx.play('click'); returnToMenu(); }
        else this.toggle(a);
      }
    });
    document.addEventListener('mouseover', e => {
      const slot = e.target.closest('.slot'), tt = $('#tooltip');
      if (slot && slot._item) {
        const price = slot._price || (this.open.shop && G.sellMode ? `Se vende por ${itemValue(slot._item).toLocaleString('es')} zen` : null);
        tt.innerHTML = itemTooltip(slot._item, price); tt.classList.remove('hidden'); this.moveFloat(e);
      } else tt.classList.add('hidden');
    });
    // paneles arrastrables
    document.querySelectorAll('.panel .ph-title').forEach(h => {
      h.addEventListener('mousedown', e => {
        const pnl = h.parentElement, r = pnl.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
        const mv = ev => { pnl.style.left = (ev.clientX - ox) + 'px'; pnl.style.top = (ev.clientY - oy) + 'px'; pnl.style.right = 'auto'; };
        const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
        addEventListener('mousemove', mv); addEventListener('mouseup', up);
      });
    });
  }
};
