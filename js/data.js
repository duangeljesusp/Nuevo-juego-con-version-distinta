'use strict';
// ============================================================
//  Alas de Eternia - datos del juego (clases, items, monstruos, mapas)
//  Ajusta aquí el balance sin tocar la lógica.
// ============================================================

const TW = 64, TH = 32;          // tamaño de un tile isométrico en píxeles
const EXP_RATE = 2;              // multiplicador de experiencia
const MAX_LEVEL = 150;
const INV_MAX = 40;
const SAVE_KEY = 'alas_de_eternia_save_v1';

const CLASSES = {
  caballero: {
    name: 'Caballero', icon: '⚔️', color: '#c0392b',
    desc: 'Guerrero cuerpo a cuerpo. Mucha vida y defensa. Ideal para empezar.',
    base: { str: 28, agi: 20, vit: 25, ene: 10 },
    hpPerVit: 3, hpPerLvl: 2, mpPerEne: 1, speedK: 6,
    range: 1.5, ranged: false, weapon: 'espada',
    main: 'Fuerza',
    skill: { name: 'Golpe Giratorio', mana: 12, cd: 2.2, type: 'spin', radius: 2.3, mult: 1.7, color: '#ff7043',
      desc: 'Daña a todos los enemigos a tu alrededor.' }
  },
  hechicero: {
    name: 'Hechicero', icon: '🔮', color: '#5e35b1',
    desc: 'Mago a distancia. Frágil, pero arrasa grupos con magia de área.',
    base: { str: 18, agi: 18, vit: 15, ene: 30 },
    hpPerVit: 1.5, hpPerLvl: 1, mpPerEne: 2.5, speedK: 5,
    range: 6, ranged: true, proj: '#7fd3ff', weapon: 'baculo',
    main: 'Energía',
    skill: { name: 'Nova Arcana', mana: 22, cd: 2.8, type: 'nova', radius: 2.6, mult: 2.3, range: 7, color: '#7c4dff',
      desc: 'Explosión mágica donde apuntes con el ratón.' }
  },
  arquera: {
    name: 'Arquera', icon: '🏹', color: '#2e7d32',
    desc: 'Ataca desde lejos y muy rápido. Su daño crece con la Agilidad.',
    base: { str: 22, agi: 25, vit: 20, ene: 15 },
    hpPerVit: 2, hpPerLvl: 1.5, mpPerEne: 1.5, speedK: 7,
    range: 7, ranged: true, proj: '#f5e6a3', weapon: 'arco',
    main: 'Agilidad',
    skill: { name: 'Lluvia de Flechas', mana: 14, cd: 1.8, type: 'multi', count: 5, mult: 1.2, color: '#ffe082',
      desc: 'Dispara 5 flechas en abanico hacia el ratón.' }
  }
};

// ----- Equipo -----
const TIER_REQ = [1, 12, 30, 55, 85];
const WEAPONS = {
  espada: ['Espada Corta', 'Espada de Hierro', 'Hoja Rúnica', 'Mandoble del Ocaso', 'Filo del Dragón'],
  baculo: ['Vara de Aprendiz', 'Báculo de Roble', 'Cetro Arcano', 'Báculo del Vacío', 'Báculo del Dragón'],
  arco:   ['Arco Corto', 'Arco de Tejo', 'Arco Élfico', 'Arco del Viento', 'Arco del Dragón']
};
const WEAPON_CLASS = { espada: 'Caballero', baculo: 'Hechicero', arco: 'Arquera' };
const WEAPON_DMG = [[3, 7], [8, 14], [16, 26], [28, 42], [44, 64]];
const WEAPON_ICON = { espada: '🗡️', baculo: '🪄', arco: '🏹' };

const ARMOR_SETS = ['Cuero', 'Bronce', 'Escamas', 'Placas', 'Dragón'];
const ARMOR_DEF = [2, 5, 10, 17, 26];
const TIER_COLOR = ['#8d6e63', '#b87333', '#43a047', '#b0bec5', '#c62828'];
const SLOTS = {
  helm:  { name: 'Yelmo',    mult: 1.0, icon: '⛑️' },
  armor: { name: 'Armadura', mult: 1.5, icon: '🥋' },
  boots: { name: 'Botas',    mult: 0.8, icon: '👢' }
};

const WINGS = [
  { name: 'Alas del Alba',  dmg: 0.12, absorb: 0.12, def: 10, req: 20, color: '#e3f2fd' },
  { name: 'Alas del Fénix', dmg: 0.25, absorb: 0.25, def: 25, req: 60, color: '#ff8a65' }
];

const GEMS = {
  bendicion: { name: 'Gema de Bendición', color: '#b388ff', price: 9000,
    desc: 'Sube un objeto de +0 a +6. Éxito 100%.' },
  alma:      { name: 'Gema del Alma', color: '#ffd740', price: 7000,
    desc: 'Sube un objeto de +6 a +9. Éxito 50% (75% con Suerte). Si falla, baja un nivel.' },
  vida:      { name: 'Gema de Vida', color: '#40c4ff', price: 8000,
    desc: 'Agrega o mejora la Opción adicional (máx. +16). Éxito 50%.' },
  caos:      { name: 'Gema del Caos', color: '#ff5252', price: 6000,
    desc: 'Ingrediente de la Forja del Caos: alas y mejoras de +10 en adelante.' }
};

const POTIONS = {
  hp: { name: 'Poción Roja', color: '#e53935', price: 40, desc: 'Recupera 35% de la vida. Tecla Q.' },
  mp: { name: 'Poción Azul', color: '#1e88e5', price: 30, desc: 'Recupera 40% del maná. Tecla W.' }
};

// ----- Monstruos -----
// shape: spider | beast | humanoid | golem | ghost | boss
const MONSTERS = {
  arana:     { name: 'Araña del Bosque', lvl: 2,  hp: 30,   dmg: [2, 4],    def: 1,  exp: 12,   color: '#6d4c41', size: 0.6, speed: 1.6, shape: 'spider' },
  lobo:      { name: 'Lobo Joven',       lvl: 5,  hp: 60,   dmg: [4, 8],    def: 3,  exp: 28,   color: '#9e9e9e', size: 0.75, speed: 2.2, shape: 'beast' },
  goblin:    { name: 'Goblin',           lvl: 9,  hp: 110,  dmg: [7, 12],   def: 6,  exp: 55,   color: '#7cb342', size: 0.7, speed: 1.8, shape: 'humanoid' },
  esqueleto: { name: 'Esqueleto',        lvl: 16, hp: 220,  dmg: [14, 22],  def: 12, exp: 120,  color: '#e0e0e0', size: 0.85, speed: 1.8, shape: 'humanoid' },
  golem:     { name: 'Gólem de Piedra',  lvl: 24, hp: 420,  dmg: [20, 30],  def: 20, exp: 210,  color: '#8d6e63', size: 1.1, speed: 1.2, shape: 'golem' },
  brujo:     { name: 'Brujo de Ceniza',  lvl: 32, hp: 520,  dmg: [28, 40],  def: 24, exp: 300,  color: '#8e24aa', size: 0.9, speed: 1.6, shape: 'humanoid' },
  yeti:      { name: 'Yeti',             lvl: 45, hp: 1100, dmg: [45, 62],  def: 38, exp: 620,  color: '#e1f5fe', size: 1.2, speed: 1.6, shape: 'beast' },
  espectro:  { name: 'Espectro Helado',  lvl: 58, hp: 1500, dmg: [60, 80],  def: 46, exp: 900,  color: '#4dd0e1', size: 1.0, speed: 2.0, shape: 'ghost' },
  rey:       { name: 'Rey Escarcha',     lvl: 75, hp: 9000, dmg: [90, 130], def: 70, exp: 6000, color: '#1565c0', size: 1.8, speed: 1.5, shape: 'boss', boss: true, aggroR: 7 }
};

// ----- Mapas -----
const MAPS = {
  ciudad: {
    name: 'Vaelor', theme: 'city', size: 40, safe: true,
    spawn: { x: 20, y: 20 },
    monsters: [],
    portals: [
      { x: 20, y: 4,  to: 'bosque',   req: 1 },
      { x: 35, y: 20, to: 'cavernas', req: 15 },
      { x: 20, y: 35, to: 'ruinas',   req: 40 }
    ],
    npcs: [
      { id: 'mercader',   name: 'Lira la Mercader',    x: 14, y: 16, color: '#ffb74d', panel: 'shop' },
      { id: 'alquimista', name: 'Morgo el Alquimista', x: 14, y: 20, color: '#ab47bc', panel: 'forge' },
      { id: 'guia',       name: 'Elina la Guía',       x: 14, y: 24, color: '#4fc3f7', panel: 'guide' }
    ],
    fountain: { x: 25, y: 25 }
  },
  bosque: {
    name: 'Bosque de Lunaverde', theme: 'forest', size: 64,
    spawn: { x: 32, y: 58 },
    monsters: [['arana', 16], ['lobo', 14], ['goblin', 12]],
    portals: [{ x: 32, y: 61, to: 'ciudad', req: 1 }]
  },
  cavernas: {
    name: 'Cavernas de Ceniza', theme: 'cave', size: 64,
    spawn: { x: 6, y: 32 },
    monsters: [['esqueleto', 16], ['golem', 12], ['brujo', 12]],
    portals: [{ x: 3, y: 32, to: 'ciudad', req: 1 }]
  },
  ruinas: {
    name: 'Ruinas Heladas', theme: 'ice', size: 64,
    spawn: { x: 32, y: 6 },
    monsters: [['yeti', 16], ['espectro', 14], ['rey', 1]],
    portals: [{ x: 32, y: 3, to: 'ciudad', req: 1 }]
  }
};

const THEMES = {
  city:   { g: ['#6f6a60', '#7a756a'], path: '#9c9483', water: '#3d7fb8', tree: '#2e7d32', trunk: '#5d4037', rock: '#7d7d7d', treeShape: 'round' },
  forest: { g: ['#3d6b2b', '#467833'], path: '#8a7350', water: '#2a5d8a', tree: '#1b5e20', trunk: '#4e342e', rock: '#6b6b6b', treeShape: 'pine' },
  cave:   { g: ['#3e322b', '#473a31'], path: '#5e4b3c', water: '#c2410c', tree: '#6d5848', trunk: '#3e2c22', rock: '#5a5047', treeShape: 'spike' },
  ice:    { g: ['#c9d8e3', '#bacbd8'], path: '#94a3ad', water: '#4f86b3', tree: '#e3f2fd', trunk: '#78909c', rock: '#90a4ae', treeShape: 'pine' }
};
