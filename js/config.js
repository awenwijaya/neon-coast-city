'use strict';
/* NEON COAST CITY - global configuration constants. No modules, global CFG. */
var CFG = {
  TILE: 32,
  WORLD_W: 224,
  WORLD_H: 204,
  SEED: 20261216,

  // Day/night: seconds for one full day cycle.
  DAY_LENGTH: 360,

  COLORS: {
    grass: '#0d3527',
    park: '#155c33',
    sand: '#e6d29b',
    water: '#0a2c4a',
    waterDeep: '#071f36',
    road: '#191922',
    roadLine: '#e8c34a',
    sidewalk: '#34343f',
    building: '#20203a',
    buildingAlt: '#28284a',
    neonA: '#ff2d95',
    neonB: '#00e5ff',
    neonC: '#b026ff',
    neonD: '#39ff14',
    sky: '#07070f'
  },

  PLAYER: {
    WALK: 52,       // jog (5.2 m/s; 10 world units = 1 m)
    SPRINT: 86,
    RADIUS: 10,
    MAXHP: 100,
    PUNCH_RANGE: 28,
    PUNCH_CD: 0.35,
    PUNCH_DAMAGE: 34
  },

  // Vehicle archetypes: speed / handling / mass differences.
  VEH: {
    compact: { len: 34, wid: 18, maxSpeed: 215, accel: 250, brake: 430, reverse: 95,  steer: 2.7, grip: 0.87, mass: 1.0, hp: 80,  color: '#4da3ff' },
    sedan:   { len: 40, wid: 20, maxSpeed: 255, accel: 300, brake: 470, reverse: 100, steer: 2.3, grip: 0.85, mass: 1.2, hp: 100, color: '#9aa7b5' },
    sports:  { len: 42, wid: 20, maxSpeed: 345, accel: 430, brake: 540, reverse: 115, steer: 2.9, grip: 0.80, mass: 1.0, hp: 70,  color: '#ff4d6d' },
    truck:   { len: 56, wid: 26, maxSpeed: 180, accel: 200, brake: 380, reverse: 70,  steer: 1.7, grip: 0.90, mass: 2.4, hp: 170, color: '#ffb84d' },
    police:  { len: 42, wid: 20, maxSpeed: 305, accel: 370, brake: 500, reverse: 105, steer: 2.6, grip: 0.84, mass: 1.3, hp: 130, color: '#eef2f5' }
  },

  // Physics
  FRICTION: 0.986,
  DRIFT_FRICTION: 0.958,
  COLLIDE_BOUNCE: 0.45,
  LANE_OFFSET: 15,

  // Wanted system
  WANTED: {
    DECAY_DELAY: 15,
    DECAY_RATE: 0.4,
    HEAT: { pedestrian: 1.3, cop: 2.2, carjack: 0.9, copCar: 1.6, property: 0.4 },
    // heat needed to reach star level i (index = stars 0..5)
    STAR_THRESH: [0, 2, 4.5, 7.5, 11, 15],
    MAX_COPS: [0, 1, 2, 3, 4, 6],
    ROADBLOCK_AT: 3
  },

  PED_COUNT: 58,
  TRAFFIC_COUNT: 30,

  CAM: { LERP: 0.09, ZOOM_BASE: 1.0, ZOOM_MIN: 0.74 },

  MISSION_CASH: [250, 400, 600, 850, 1100],

  // Multiplayer (split screen + online). server/server.js reads these too.
  MP: {
    PROTO: 2,              // bump when the wire format changes
    PORT: 8080,            // default server port
    SEND_HZ: 20,           // player state updates per second
    INTERP_MS: 120,        // other players are drawn this far in the past (smooths jitter)
    MAX_PLAYERS: 16,       // per room
    PUNCH_DAMAGE: 14,      // player vs player
    CAR_HIT_SPEED: 60,     // a car this fast knocks a player down
    CAR_HIT_MIN: 18,
    CAR_HIT_MAX: 95,
    SPLIT_COLORS: ['#1fa3a8', '#ff4f8b'],
    COLORS: ['#1fa3a8', '#ff4f8b', '#ffc857', '#8f6bff', '#39d353', '#ff7a29', '#29b6ff', '#f2f2f2',
             '#e63946', '#a0e426', '#ff9ec4', '#c08552', '#5ee7ff', '#b4a7ff', '#ffd27a', '#9aa7b5'],
    PREFS_KEY: 'ncc_mp_v1' // last name / server / room
  },

  SAVE_KEY: '***',
  FIXED_DT: 1 / 60,
  MAX_FRAME_TIME: 0.25
};

if (typeof module !== 'undefined' && module.exports) { module.exports = CFG; }