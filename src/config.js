export const GAME_CONFIG = Object.freeze({
  title: 'Night House',
  version: '1.0.0',
  floorHeight: 4.2,
  player: {
    walkSpeed: 3.15,
    runSpeed: 5.35,
    crouchSpeed: 1.65,
    radius: 0.34,
    standingHeight: 1.72,
    crouchHeight: 1.08,
    interactionDistance: 2.25,
    mouseSensitivity: 0.0022,
    batterySeconds: 360,
    flashlightIntensity: 90,
  },
  killer: {
    patrolSpeed: 1.35,
    chaseSpeed: 3.75,
    visionDistance: 12.5,
    visionAngle: 64,
    hearingRange: 11,
    captureDistance: 1.05,
    searchSeconds: 13,
  },
  difficulty: {
    easy: { speed: 0.8, vision: 0.78, hearing: 0.72, search: 0.7, battery: 1.5 },
    normal: { speed: 1, vision: 1, hearing: 1, search: 1, battery: 1 },
    hard: { speed: 1.18, vision: 1.2, hearing: 1.25, search: 1.35, battery: 0.68 },
  },
  noise: {
    crouch: 1.7,
    walk: 4.3,
    run: 9.5,
    door: 6,
    generator: 18,
    droppedItem: 10,
  },
  graphics: {
    low: { pixelRatio: 1, shadows: false },
    medium: { pixelRatio: 1.35, shadows: true },
    high: { pixelRatio: 1.75, shadows: true },
  },
  lighting: {
    roomIntensityScale: 48,
    unpoweredScale: 0.22,
    ambientIntensity: 0.28,
    moonIntensity: 0.5,
  },
});

export const DEFAULT_SETTINGS = Object.freeze({
  masterVolume: 0.7,
  sfxVolume: 0.8,
  musicVolume: 0.45,
  sensitivity: GAME_CONFIG.player.mouseSensitivity,
  vhsIntensity: 0.65,
  quality: 'medium',
  shadows: true,
  headBob: true,
});

export const ITEM_DEFINITIONS = Object.freeze({
  energyKey: { name: 'Chave da energia', shortName: 'Chave energia', color: 0xa76f32 },
  fuse: { name: 'Fusível de porcelana', shortName: 'Fusível', color: 0xe0d6ba },
  masterKey: { name: 'Chave principal', shortName: 'Chave mestra', color: 0xc3a253 },
  vhsTape: { name: 'Fita VHS — 14/10', shortName: 'Fita VHS', color: 0x252525, optional: true },
  photograph: { name: 'Fotografia rasgada', shortName: 'Foto', color: 0xd5c7a6, optional: true },
  diaryPage: { name: 'Página do diário', shortName: 'Diário', color: 0xc8b78f, optional: true },
});
