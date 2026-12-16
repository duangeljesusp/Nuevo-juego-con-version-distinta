'use strict';
// ============================================================
//  Alas de Eternia - gestión de hasta 5 personajes guardados
// ============================================================

const MAX_CHARS = 5;

function makeCharId() {
  return 'ch_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function serializeChar(p) {
  return {
    id: p.id || makeCharId(),
    name: p.name,
    cls: p.cls,
    sex: (p.sex === 'm' || p.sex === 'f') ? p.sex : (p.cls === 'arquera' ? 'f' : 'm'),
    level: p.level,
    exp: p.exp,
    points: p.points,
    stats: { ...p.stats },
    hp: p.hp,
    mp: p.mp,
    zen: p.zen,
    inv: p.inv,
    eq: p.eq,
    mapId: p.mapId
  };
}

function normalizeChar(c, validClasses, idx) {
  if (!c || !c.name || !validClasses[c.cls]) return null;
  const copy = { ...c };
  if (!copy.id) copy.id = 'ch_legacy_' + idx + '_' + String(copy.name).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (copy.sex !== 'm' && copy.sex !== 'f') copy.sex = copy.cls === 'arquera' ? 'f' : 'm';
  return copy;
}

function parseRoster(raw, validClasses) {
  const empty = { v: 2, uid: 1000, chars: [] };
  if (!raw) return empty;
  let d = raw;
  if (typeof raw === 'string') {
    try { d = JSON.parse(raw); } catch (e) { return empty; }
  }
  if (!d || typeof d !== 'object') return empty;
  const baseUid = Number.isFinite(d.uid) ? d.uid : 1000;
  // Formato v2 (lista de hasta 5 personajes)
  if (Array.isArray(d.chars)) {
    const chars = [];
    for (let i = 0; i < d.chars.length && chars.length < MAX_CHARS; i++) {
      const nc = normalizeChar(d.chars[i], validClasses, i);
      if (nc) chars.push(nc);
    }
    return { v: 2, uid: baseUid, chars };
  }
  // Migración automática desde formato v1 (un único personaje guardado)
  if (d.p) {
    const nc = normalizeChar(d.p, validClasses, 0);
    if (nc) return { v: 2, uid: baseUid, chars: [nc] };
  }
  return empty;
}

function canCreateChar(roster, rawName) {
  const chars = (roster && Array.isArray(roster.chars)) ? roster.chars : [];
  if (chars.length >= MAX_CHARS) {
    return { ok: false, reason: 'full', msg: `Ya tienes el máximo de ${MAX_CHARS} personajes. Borra uno para crear otro.` };
  }
  const name = String(rawName || '').trim().slice(0, 14);
  if (name.length < 3) {
    return { ok: false, reason: 'short', msg: 'El nombre debe tener al menos 3 letras.' };
  }
  const lower = name.toLowerCase();
  if (chars.some(c => String(c.name || '').trim().toLowerCase() === lower)) {
    return { ok: false, reason: 'duplicate', msg: `Ya existe un personaje llamado "${name}". Elige otro nombre.` };
  }
  return { ok: true, name };
}

function upsertCharInRoster(roster, player, currentUid) {
  const base = roster && Array.isArray(roster.chars)
    ? { v: 2, uid: Math.max(roster.uid || 1000, currentUid || 1000), chars: roster.chars.slice(0, MAX_CHARS) }
    : { v: 2, uid: currentUid || 1000, chars: [] };
  const saved = serializeChar(player);
  const idx = base.chars.findIndex(c => c.id === saved.id);
  if (idx >= 0) {
    base.chars[idx] = saved;
    return { ok: true, roster: base, char: saved };
  }
  if (base.chars.length >= MAX_CHARS) {
    return { ok: false, reason: 'full', roster: base };
  }
  base.chars.push(saved);
  return { ok: true, roster: base, char: saved };
}

function removeCharFromRoster(roster, id) {
  const base = roster && Array.isArray(roster.chars)
    ? { v: 2, uid: roster.uid || 1000, chars: roster.chars.filter(c => c.id !== id) }
    : { v: 2, uid: 1000, chars: [] };
  return base;
}
