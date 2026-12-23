// 15 original fictional arcade cars — stats, signature traits, and procedural visual specs.
// Speeds are in m/s (1 m/s = 3.6 km/h; e.g. 95 m/s = 342 km/h, nitro pushes 400+ km/h).
export const CARS = [
  {
    id: 'vanta-gt',
    name: 'Vanta GT',
    style: 'Grand Tourer',
    trait: 'Balanced & rock-steady at high speed',
    stats: { topSpeed: 88, accel: 34, handling: 0.82, drift: 0.82, nitroCap: 100, weight: 1.05, airControl: 0.80 },
    mods: { stability: 1.15 },
    visual: { body: 'gt', primary: '#1e293b', secondary: '#38bdf8', wheelScale: 1.0, wing: 'lip', cabin: 'sleek', sound: 'v8' },
  },
  {
    id: 'kestrel-rs',
    name: 'Kestrel RS',
    style: 'Lightweight Track Coupe',
    trait: 'Razor-sharp handling, lower top speed',
    stats: { topSpeed: 81, accel: 37, handling: 1.05, drift: 0.92, nitroCap: 95, weight: 0.82, airControl: 0.90 },
    mods: { cornerGrip: 1.18 },
    visual: { body: 'coupe', primary: '#facc15', secondary: '#111827', wheelScale: 0.95, wing: 'gt', cabin: 'low', sound: 'i4' },
  },
  {
    id: 'brute-69',
    name: 'Brute 69',
    style: 'Retro Muscle',
    trait: 'Huge launch, heavy & slidey; +40% knockdown nitro',
    stats: { topSpeed: 87, accel: 43, handling: 0.68, drift: 0.98, nitroCap: 105, weight: 1.45, airControl: 0.65 },
    mods: { knockdownBonus: 1.4, ramForce: 1.35 },
    visual: { body: 'muscle', primary: '#dc2626', secondary: '#fef2f2', wheelScale: 1.08, wing: 'none', cabin: 'boxy', sound: 'muscle' },
  },
  {
    id: 'halcyon-e1',
    name: 'Halcyon E1',
    style: 'Electric Hypercar',
    trait: 'Instant torque launch, quiet whine, compact nitro tank',
    stats: { topSpeed: 93, accel: 48, handling: 0.88, drift: 0.80, nitroCap: 78, weight: 1.10, airControl: 0.82 },
    mods: { launchBoost: 1.25 },
    visual: { body: 'hyper', primary: '#e2e8f0', secondary: '#06b6d4', wheelScale: 1.02, wing: 'active', cabin: 'teardrop', sound: 'electric' },
  },
  {
    id: 'sparrow-r',
    name: 'Sparrow R',
    style: 'Hot Hatch',
    trait: 'Tiny, agile, and 25% more nitro-efficient',
    stats: { topSpeed: 80, accel: 38, handling: 1.00, drift: 0.94, nitroCap: 90, weight: 0.78, airControl: 0.95 },
    mods: { nitroDrainMult: 0.75 },
    visual: { body: 'hatch', primary: '#22c55e', secondary: '#0f172a', wheelScale: 0.92, wing: 'roof', cabin: 'hatch', sound: 'i4' },
  },
  {
    id: 'raptor-x',
    name: 'Raptor X',
    style: 'Mid-Engine Supercar',
    trait: 'Blistering top speed & sharp turn-in',
    stats: { topSpeed: 96, accel: 39, handling: 0.92, drift: 0.85, nitroCap: 100, weight: 0.98, airControl: 0.84 },
    mods: { turnIn: 1.15 },
    visual: { body: 'super', primary: '#f97316', secondary: '#18181b', wheelScale: 1.02, wing: 'twin', cabin: 'mid', sound: 'v10' },
  },
  {
    id: 'dune-fang',
    name: 'Dune Fang',
    style: 'Rally AWD',
    trait: 'Unstoppable grip on ice/sand & best landing recovery',
    stats: { topSpeed: 84, accel: 40, handling: 0.90, drift: 0.95, nitroCap: 100, weight: 1.12, airControl: 0.88 },
    mods: { offroadGrip: 1.45, landingRecovery: 1.4 },
    visual: { body: 'rally', primary: '#2563eb', secondary: '#facc15', wheelScale: 1.14, wing: 'rally', cabin: 'tall', sound: 'rally' },
  },
  {
    id: 'needle',
    name: 'Needle',
    style: 'Open-Cockpit Barchetta',
    trait: 'Featherweight, twitchy, unmatched mid-air control',
    stats: { topSpeed: 89, accel: 41, handling: 0.96, drift: 0.84, nitroCap: 90, weight: 0.68, airControl: 1.35 },
    mods: { airControlMult: 1.45 },
    visual: { body: 'barchetta', primary: '#ec4899', secondary: '#fdf2f8', wheelScale: 0.94, wing: 'low', cabin: 'open', sound: 'v10' },
  },
  {
    id: 'gladius',
    name: 'Gladius',
    style: '80s Wedge Supercar',
    trait: 'Long sweeping drifts; drifting charges nitro 35% faster',
    stats: { topSpeed: 91, accel: 36, handling: 0.80, drift: 1.06, nitroCap: 105, weight: 1.00, airControl: 0.78 },
    mods: { driftNitroMult: 1.35 },
    visual: { body: 'wedge', primary: '#a855f7', secondary: '#22d3ee', wheelScale: 1.0, wing: 'wedge', cabin: 'wedge', sound: 'v12' },
  },
  {
    id: 'specter-z',
    name: 'Specter-Z',
    style: 'Stealth Concept Hypercar',
    trait: 'Floaty low-drag glide & +35% stunt nitro',
    stats: { topSpeed: 95, accel: 39, handling: 0.86, drift: 0.86, nitroCap: 105, weight: 0.90, airControl: 1.12 },
    mods: { gravityMult: 0.86, stuntNitroMult: 1.35 },
    visual: { body: 'stealth', primary: '#0f172a', secondary: '#34d399', wheelScale: 1.02, wing: 'fin', cabin: 'fighter', sound: 'v12' },
  },
  {
    id: 'ronin-86',
    name: 'Ronin 86',
    style: 'Drift Coupe',
    trait: 'Best drift handling & +45% drift-nitro charge',
    stats: { topSpeed: 84, accel: 36, handling: 0.94, drift: 1.18, nitroCap: 100, weight: 0.92, airControl: 0.86 },
    mods: { driftNitroMult: 1.45, driftControl: 1.25 },
    visual: { body: 'coupe', primary: '#f8fafc', secondary: '#ef4444', wheelScale: 0.96, wing: 'ducktail', cabin: 'retro', sound: 'i4' },
  },
  {
    id: 'comet-ss',
    name: 'Comet SS',
    style: 'Drag-Spec Monster',
    trait: 'Enormous top speed & raw thrust, heavy cornering',
    stats: { topSpeed: 104, accel: 46, handling: 0.62, drift: 0.70, nitroCap: 110, weight: 1.30, airControl: 0.62 },
    mods: { nitroPowerMult: 1.12 },
    visual: { body: 'drag', primary: '#b91c1c', secondary: '#fbbf24', wheelScale: 1.12, wing: 'drag', cabin: 'low', sound: 'muscle' },
  },
  {
    id: 'nova-lmp',
    name: 'Nova LMP',
    style: 'Prototype Racer',
    trait: 'Massive downforce sticks to corners; heavy in the air',
    stats: { topSpeed: 98, accel: 41, handling: 1.02, drift: 0.78, nitroCap: 100, weight: 0.95, airControl: 0.60 },
    mods: { downforce: 1.35, gravityMult: 1.18 },
    visual: { body: 'lmp', primary: '#38bdf8', secondary: '#f8fafc', wheelScale: 1.0, wing: 'lmp', cabin: 'bubble', sound: 'v10' },
  },
  {
    id: 'tempest-cabrio',
    name: 'Tempest Cabrio',
    style: 'Open Roadster',
    trait: 'Oversized 140% nitro tank, well-rounded chassis',
    stats: { topSpeed: 89, accel: 37, handling: 0.86, drift: 0.88, nitroCap: 140, weight: 0.96, airControl: 0.88 },
    mods: { startNitro: 0.5 },
    visual: { body: 'roadster', primary: '#14b8a6', secondary: '#fef08a', wheelScale: 1.0, wing: 'lip', cabin: 'open', sound: 'v8' },
  },
  {
    id: 'aurora-x',
    name: 'Aurora X',
    style: 'Turbine Hypercar',
    trait: 'Longest nitro burn & top-end surge, heavier drain on Lv3',
    stats: { topSpeed: 100, accel: 40, handling: 0.84, drift: 0.84, nitroCap: 130, weight: 1.04, airControl: 0.85 },
    mods: { nitroDrainMult: 0.82, lv3DrainMult: 1.25, nitroPowerMult: 1.1 },
    visual: { body: 'hyper', primary: '#6366f1', secondary: '#f472b6', wheelScale: 1.04, wing: 'active', cabin: 'fighter', sound: 'turbine' },
  },
];

export const LIVERY_COLORS = [
  { id: 'stock',    label: 'Factory',  primary: null,      secondary: null },
  { id: 'cobalt',   label: 'Cobalt',   primary: '#1d4ed8', secondary: '#38bdf8' },
  { id: 'crimson',  label: 'Crimson',  primary: '#dc2626', secondary: '#fef08a' },
  { id: 'volt',     label: 'Volt',     primary: '#16a34a', secondary: '#bef264' },
  { id: 'sunset',   label: 'Sunset',   primary: '#ea580c', secondary: '#f8fafc' },
  { id: 'obsidian', label: 'Obsidian', primary: '#1e1b4b', secondary: '#e879f9' },
];

export const LIVERY_STRIPES = [
  { id: 'twin',    label: 'Twin Stripes' },
  { id: 'chevron', label: 'Aero Chevron' },
  { id: 'clean',   label: 'Stealth Clean' },
];

export const CAR_TRAIT_ICONS = {
  'vanta-gt': '⚖', 'kestrel-rs': '🎯', 'brute-69': '💥', 'halcyon-e1': '⚡',
  'sparrow-r': '🍃', 'raptor-x': '🦅', 'dune-fang': '🏔', 'needle': '🪶',
  'gladius': '🗡', 'specter-z': '👻', 'ronin-86': '🌀', 'comet-ss': '☄',
  'nova-lmp': '🏁', 'tempest-cabrio': '⛽', 'aurora-x': '🚀',
};

export function resolveCarLivery(car, livery) {
  const col = LIVERY_COLORS.find((c) => c.id === livery?.colorId) || LIVERY_COLORS[0];
  return {
    primary: col.primary || car.visual.primary,
    secondary: col.secondary || car.visual.secondary,
    stripe: livery?.stripe || 'twin',
  };
}

export function getCarById(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}
