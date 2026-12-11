// ============================================================================
//  AetherForge — configuration, balance and content data
// ============================================================================

export const SUPABASE_URL = 'https://lubgxdkteahfdyexxmph.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_q_U-KPtI7BLrSVHw3XkkkQ_OFOPUppT';

export const WORLD = { w: 2800, h: 1900 };
export const VIEW = { w: 1280, h: 720 };

export const PALETTES = {
  verdant: {
    sky: ['#06141a', '#0c2a28', '#153f31'],
    glow: '#7dffd4', accent: '#8ff0b8', fog: 'rgba(60,140,110,0.10)',
    ground: '#0e2a20', groundHi: '#1b4230', path: '#265440',
    ridges: ['#04201c', '#072a22', '#0a342a'],
  },
  ember: {
    sky: ['#190707', '#3a0f0a', '#5c1d0b'],
    glow: '#ffb45e', accent: '#ff8a4d', fog: 'rgba(255,110,50,0.09)',
    ground: '#24100b', groundHi: '#3c1a10', path: '#4d2314',
    ridges: ['#220a06', '#310d07', '#431109'],
  },
  frost: {
    sky: ['#071019', '#0e2233', '#16374b'],
    glow: '#9fe6ff', accent: '#bfe9ff', fog: 'rgba(140,200,255,0.10)',
    ground: '#11242f', groundHi: '#1d3d4e', path: '#264a5e',
    ridges: ['#0a1a24', '#0d2431', '#113040'],
  },
  abyss: {
    sky: ['#0b0716', '#170e2b', '#241443'],
    glow: '#c39bff', accent: '#9d7bff', fog: 'rgba(160,120,255,0.10)',
    ground: '#150f2b', groundHi: '#241a45', path: '#2f2357',
    ridges: ['#0c0719', '#140c29', '#1c1138'],
  },
  astral: {
    sky: ['#050a1c', '#0b1538', '#12235c'],
    glow: '#ffe9a6', accent: '#ffd36e', fog: 'rgba(255,220,140,0.08)',
    ground: '#0e1531', groundHi: '#182149', path: '#202c5e',
    ridges: ['#070c20', '#0a1230', '#0f1a45'],
  },
};

export const TITLES = ['Wanderer', 'Hollowbane', 'Cinderbreaker', 'Rimecarver', 'Voidwalker', 'Aetherforged'];

// ------------------------------------------------------------------- forge --
export const FORGE = {
  weapon: { max: 20, baseCost: 28, growth: 1.52, dmgPerLevel: 3.2, label: 'Tempering' },
  crit: { max: 10, baseCost: 46, growth: 1.5, per: 0.03, label: 'Ember Rune · crit' },
  swift: { max: 10, baseCost: 52, growth: 1.52, per: 0.025, label: 'Gale Rune · speed' },
  vital: { max: 10, baseCost: 58, growth: 1.55, per: 9, label: 'Vital Rune · life' },
  flask: { max: 3, baseCost: 120, growth: 2.1, label: 'Flask Binding' },
  aspects: [
    { id: 'flame', name: 'Flame Aspect', cost: 180, desc: 'Strikes sear: +6 burn damage over 3s.', color: '#ff9d5c' },
    { id: 'frost', name: 'Frost Aspect', cost: 320, desc: 'Strikes chill: slows foes by 35% for 2.5s.', color: '#9fe6ff' },
    { id: 'void', name: 'Void Aspect', cost: 640, desc: 'Strikes siphon: heal 12% of damage dealt.', color: '#c39bff' },
  ],
};

export const forgeCost = (base, growth, level) => Math.round(base * Math.pow(growth, level));

// ---------------------------------------------------------------- monsters --
// hp/dmg are archetype baselines; areas scale them.
export const MONSTERS = {
  thornling: { name: 'Thornling', hp: 34, dmg: 8, speed: 52, xp: 9, coins: [2, 5], r: 17, kind: 'chaser', color: '#7ce0a8' },
  duskwolf: { name: 'Duskwolf', hp: 46, dmg: 11, speed: 88, xp: 12, coins: [3, 6], r: 19, kind: 'dash', color: '#9aa7b8' },
  wisp: { name: 'Ember Wisp', hp: 30, dmg: 9, speed: 62, xp: 11, coins: [3, 7], r: 14, kind: 'ranged', color: '#ffb45e', proj: '#ff8a4d' },
  brute: { name: 'Cinder Brute', hp: 120, dmg: 20, speed: 38, xp: 26, coins: [7, 13], r: 28, kind: 'brute', color: '#b3552e' },
  frostwraith: { name: 'Frostwraith', hp: 64, dmg: 14, speed: 70, xp: 20, coins: [5, 10], r: 20, kind: 'blink', color: '#9fe6ff' },
  voidling: { name: 'Voidling', hp: 58, dmg: 15, speed: 64, xp: 18, coins: [5, 11], r: 17, kind: 'chaser', color: '#c39bff' },
  gazer: { name: 'Gazer', hp: 72, dmg: 13, speed: 34, xp: 22, coins: [6, 12], r: 21, kind: 'burst', color: '#ffd36e' },
  starling: { name: 'Starling', hp: 84, dmg: 18, speed: 80, xp: 28, coins: [7, 14], r: 18, kind: 'dash', color: '#ffe9a6' },
};

// ------------------------------------------------------------------ bosses --
export const BOSSES = {
  hollowmaw: {
    name: 'Hollowmaw', epithet: 'Root of Sorrow', hp: 720, dmg: 16, r: 62, xp: 160, reward: 150,
    hue: '#7ce0a8', attacks: ['rootSpikes', 'charge', 'summonThorns', 'slamRing'],
    summon: 'thornling', phaseAt: [0.66, 0.33], speed: 42,
  },
  cindermaw: {
    name: 'Cindermaw', epithet: 'the Ashen Hound', hp: 1150, dmg: 22, r: 58, xp: 260, reward: 240,
    hue: '#ff9d5c', attacks: ['leapSlam', 'fireRing', 'emberSpray', 'charge'], summon: 'wisp',
    phaseAt: [0.6], speed: 60,
  },
  rimewarden: {
    name: 'Rimewarden Sylth', epithet: 'the Cruel Winter', hp: 1700, dmg: 27, r: 66, xp: 380, reward: 320,
    hue: '#9fe6ff', attacks: ['iceVolley', 'blizzard', 'slamRing', 'charge'], summon: 'frostwraith',
    phaseAt: [0.66, 0.33], speed: 46,
  },
  hollowking: {
    name: 'Nul, the Hollow King', epithet: 'Sovereign of the Rift', hp: 2400, dmg: 32, r: 70, xp: 540, reward: 450,
    hue: '#c39bff', attacks: ['beamSweep', 'voidPools', 'teleportSlam', 'radialShot'], summon: 'voidling',
    phaseAt: [0.7, 0.4], speed: 50,
  },
  aetherwyrm: {
    name: 'Aetherwyrm Aurix', epithet: 'the First Flame', hp: 3600, dmg: 38, r: 84, xp: 800, reward: 640,
    hue: '#ffd36e', attacks: ['breath', 'meteorRain', 'starRing', 'diveBomb'], summon: 'starling',
    phaseAt: [0.66, 0.33], speed: 56, final: true,
  },
};

// ------------------------------------------------------------------- areas --
export const AREAS = [
  {
    id: 'verdant-hollow', name: 'Verdant Hollow', subtitle: 'Where the Aether first took root',
    palette: 'verdant', music: 'hollow', level: 1, boss: 'hollowmaw', scale: 1,
    ambient: 'leaves', props: ['tree', 'rock', 'shrine', 'chest'],
    monsters: [['thornling', 6], ['duskwolf', 3], ['wisp', 1]], cap: 9,
    bestiary: 'Soft, living ground. Thornlings sleep beneath the moss until a wanderer stirs them.',
  },
  {
    id: 'ember-wastes', name: 'Ember Wastes', subtitle: 'Ash remembers every oath',
    palette: 'ember', music: 'ember', level: 4, boss: 'cindermaw', scale: 1.45,
    ambient: 'embers', props: ['rock', 'obsidian', 'shrine', 'chest'],
    monsters: [['wisp', 4], ['brute', 2], ['duskwolf', 2]], cap: 10,
    bestiary: 'A sea of cinders. Cinder Brutes are old forge-wardens gone mad.',
  },
  {
    id: 'frostveil-peaks', name: 'Frostveil Peaks', subtitle: 'Silence, sharpened into glass',
    palette: 'frost', music: 'frost', level: 7, boss: 'rimewarden', scale: 1.9,
    ambient: 'snow', props: ['ice', 'rock', 'shrine', 'chest'],
    monsters: [['frostwraith', 5], ['brute', 2], ['gazer', 1]], cap: 10,
    bestiary: 'Breath of the mountain made flesh. Frostwraiths were pilgrims who froze mid-prayer.',
  },
  {
    id: 'abyssal-rift', name: 'Abyssal Rift', subtitle: 'The wound beneath the world',
    palette: 'abyss', music: 'abyss', level: 10, boss: 'hollowking', scale: 2.45,
    ambient: 'motes', props: ['crystal', 'rock', 'shrine', 'chest'],
    monsters: [['voidling', 5], ['gazer', 3], ['frostwraith', 2]], cap: 11,
    bestiary: 'Nothing grows here, yet something watches. Voidlings are echoes of discarded names.',
  },
  {
    id: 'astral-spire', name: 'Astral Spire', subtitle: 'The forge where stars are born',
    palette: 'astral', music: 'spire', level: 14, boss: 'aetherwyrm', scale: 3.1,
    ambient: 'stars', props: ['crystal', 'astral', 'shrine', 'chest'],
    monsters: [['starling', 5], ['gazer', 3], ['voidling', 2]], cap: 11,
    bestiary: 'The last height. The Aetherwyrm has guarded the First Flame since before names existed.',
  },
];
export const areaById = (id) => AREAS.find((a) => a.id === id) || AREAS[0];
export const areaIndex = (id) => AREAS.findIndex((a) => a.id === id);

// ---------------------------------------------------------------- xp curve --
export const xpNext = (level) => Math.round(46 + level * 34 + Math.pow(level, 1.65) * 7);
export const maxHpFor = (level, vital) => 100 + (level - 1) * 12 + (vital || 0) * FORGE.vital.per;
export const swordDamage = (level, forge) =>
  Math.round((14 + (forge.weapon || 0) * FORGE.weapon.dmgPerLevel + level * 0.9) * 10) / 10;

// ------------------------------------------------------------------- tips --
export const TIPS = [
  'Press <b>H</b> to call for help — a fellow wanderer may answer.',
  'AetherCoins buy tempering at the Forge. The Forge waits in every safe camp (press <b>F</b>).',
  'Every area hides a boss. Break it, and the next road opens.',
  'Dash with <b>Shift</b> — it slips through blows for a heartbeat.',
  'Drink from your flask with <b>E</b>. Shrines refill it.',
  'Slain wanderers can call the Aether for rescue. Answer another\'s call to earn coins and renown.',
  'Challenge a wanderer to an Aether Duel from the Roster (<b>R</b>).',
];

export const CHAT_CHANNEL = 'hearth'; // global chat channel tag
export const HEARTBEAT_MS = 4200;
export const CLEANUP_MS = 60000;
