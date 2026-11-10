// Global world / look configuration.
export const CFG = {
  // world metrics (meters)
  chunk: 24,
  floorH: 4.2,
  slab: 0.3,
  floors: 5,          // walkable indoor floors: 0..4
  roofF: 5,           // open roof level
  storey: 4.2,

  // corridor
  corrHalf: 1.55,     // corridor inner half width (3.1 m)
  corrH: 3.35,        // interior ceiling height
  wall: 0.28,

  // building footprint (local z, relative to chunk centre)
  buildS: -1.83,      // outer face of the south facade
  buildN: 11.9,       // outer face of the north facade
  buildDepth: 13.73,
  southWallCenter: -1.69,
  northRoomWallCenter: 1.69,
  northFacadeCenter: 11.76,

  doorW: 1.55,
  doorH: 2.25,

  // streaming: only the cz=0 building row exists. Everything else is sky/fog.
  loadRadiusXZ: 5,
  keepRadiusXZ: 6,
  chunksPerFrame: 3,
  genBudgetMs: 5.0,

  // sky / sun
  sunAzimuthDeg: 168,
  moonAzimuthDeg: 172,
  moonElevDeg: 30,
  initialSunT: 0.30,

  // spawn：四层（顶层）的教室。x/z 是死字段（Player 只用 cx/cz 的区块中心），
  // 真正的落点在 main.js 里用 setPose 摆进教室。
  spawn: { cx: 0, cz: 0, f: 4, x: 0, z: 0, yaw: Math.PI, pitch: -0.55 },

  // rendering
  maxInternalWidth: 1440,
  minInternalWidth: 900,
  pixelRatioCap: 1,
  fov: 58,
  eyeHeight: 1.62,
};

export const ELEV_MIN = -18;
export const ELEV_MAX = 78;

export function sunTToElev(t) {
  const s = t * t * (3 - 2 * t) * 0.22 + t * 0.78; // slight ease so midday band is wider
  return ELEV_MIN + (ELEV_MAX - ELEV_MIN) * s;
}
