import * as THREE from 'three';
import { CFG, sunTToElev } from './config.js';

// ---------------------------------------------------------------------------
// Time-of-day lighting palette. Everything is driven by sun elevation only.
// Colors are authored in sRGB hex, interpolated in linear space.
// ---------------------------------------------------------------------------
const KEYS = [
  { // deep night
    e: -18,
    sun: 0x8fb0ff, sunI: 0.000,
    moon: 0x9db8ff, moonI: 1.25,
    skyTop: 0x04060d, skyMid: 0x0a1020, skyHorizon: 0x18233b,
    cloudLit: 0x3a4a6b, cloudDark: 0x131926,
    fog: 0x2a3550, fogGlow: 0x3d4d72, fogSigma: 0.038, fogFall: 0.038,
    ambSky: 0x36486e, ambGround: 0x14161f, ambI: 0.3,
    win: 0x9dc0ff, winI: 0.55,
    lampPower: 0.62, lampColor: 0xe9f0ff, lampI: 2.2,
    exposure: 0.9, bloom: 1.15, star: 1.0, haze: 0.55,
    skySat: 0.55,
  },
  { // blue hour
    e: -6,
    sun: 0xff7040, sunI: 0.000,
    moon: 0xa8beff, moonI: 0.75,
    skyTop: 0x0c1430, skyMid: 0x1b2a55, skyHorizon: 0x4a4870,
    cloudLit: 0x6f5f86, cloudDark: 0x232135,
    fog: 0x4a4a68, fogGlow: 0x6a6480, fogSigma: 0.040, fogFall: 0.03,
    ambSky: 0x51608c, ambGround: 0x1f2029, ambI: 0.3,
    win: 0xb8c8ff, winI: 0.7,
    lampPower: 0.95, lampColor: 0xf4f2ff, lampI: 4.8,
    exposure: 0.9, bloom: 1.15, star: 0.65, haze: 0.75,
    skySat: 0.72,
  },
  { // first light
    e: -1,
    sun: 0xff8a42, sunI: 1.6,
    moon: 0xa8beff, moonI: 0.12,
    skyTop: 0x23305c, skyMid: 0x54507c, skyHorizon: 0xb87370,
    cloudLit: 0xc08a7a, cloudDark: 0x4a3e52,
    fog: 0x9c7a80, fogGlow: 0xb58c88, fogSigma: 0.040, fogFall: 0.028,
    ambSky: 0x7a80a8, ambGround: 0x4a3c3a, ambI: 0.176,
    win: 0xffe6d0, winI: 1.26,
    lampPower: 0.8, lampColor: 0xfff0dd, lampI: 4.8,
    exposure: 1.242, bloom: 1.45, star: 0.15, haze: 0.95,
    skySat: 0.9,
  },
  { // sunrise
    e: 2.5,
    sun: 0xffa251, sunI: 3.4,
    moon: 0xa8beff, moonI: 0.0,
    skyTop: 0x5374a6, skyMid: 0xb08aa0, skyHorizon: 0xffa268,
    cloudLit: 0xffb98c, cloudDark: 0x7a6678,
    fog: 0xd8a07e, fogGlow: 0xf0b489, fogSigma: 0.043, fogFall: 0.026,
    ambSky: 0xc4bfae, ambGround: 0xbb8f6e, ambI: 0.26,
    win: 0xfff0e0, winI: 1.93,
    lampPower: 0.55, lampColor: 0xfff2e2, lampI: 4.8,
    exposure: 1.104, bloom: 1.55, star: 0.0, haze: 1.0,
    skySat: 1.0,
  },
  { // golden morning
    e: 8,
    sun: 0xffbd72, sunI: 5.4,
    moon: 0xa8beff, moonI: 0.0,
    skyTop: 0x7796c4, skyMid: 0xb8c4d8, skyHorizon: 0xffd8a8,
    cloudLit: 0xffe2c0, cloudDark: 0x9aa0b0,
    fog: 0xe9d9bd, fogGlow: 0xdfe6ef, fogSigma: 0.036, fogFall: 0.028,
    ambSky: 0xdcd6c2, ambGround: 0xcfae86, ambI: 0.28,
    win: 0xffeccd, winI: 2.5,
    lampPower: 0.4, lampColor: 0xfff4e4, lampI: 5.0,
    exposure: 0.994, bloom: 1.3, star: 0.0, haze: 0.9,
    skySat: 0.95,
  },
  { // late morning
    e: 20,
    sun: 0xffd7a2, sunI: 6.0,
    moon: 0xa8beff, moonI: 0.0,
    skyTop: 0x86aede, skyMid: 0xc4d6e8, skyHorizon: 0xf8ead7,
    cloudLit: 0xfff2e0, cloudDark: 0xb4bcc8,
    fog: 0xeae2d7, fogGlow: 0xe4ebf2, fogSigma: 0.03, fogFall: 0.03,
    ambSky: 0xe8e2d2, ambGround: 0xd8bf9e, ambI: 0.30,
    win: 0xfff1d8, winI: 2.9,
    lampPower: 0.34, lampColor: 0xfff8ee, lampI: 5.2,
    exposure: 0.920, bloom: 1.15, star: 0.0, haze: 0.8,
    skySat: 0.85,
  },
  { // high sun
    e: 45,
    sun: 0xffe3bb, sunI: 6.6,
    moon: 0xa8beff, moonI: 0.0,
    skyTop: 0x7cabe2, skyMid: 0xbcd4ec, skyHorizon: 0xeef0ef,
    cloudLit: 0xfffbf4, cloudDark: 0xc2c8ce,
    fog: 0xeae8e3, fogGlow: 0xeaf0f6, fogSigma: 0.028, fogFall: 0.032,
    ambSky: 0xf0e8d4, ambGround: 0xdcc2a0, ambI: 0.31,
    win: 0xfff3dd, winI: 3.2,
    lampPower: 0.26, lampColor: 0xfffbf4, lampI: 5.2,
    exposure: 0.874, bloom: 1.05, star: 0.0, haze: 0.65,
    skySat: 0.7,
  },
  { // blazing noon
    e: 78,
    sun: 0xffeccd, sunI: 7.0,
    moon: 0xa8beff, moonI: 0.0,
    skyTop: 0x6ea6e4, skyMid: 0xb2d2f0, skyHorizon: 0xf2f4f2,
    cloudLit: 0xffffff, cloudDark: 0xc8cdd2,
    fog: 0xecebe7, fogGlow: 0xffffff, fogSigma: 0.028, fogFall: 0.034,
    ambSky: 0xf4ecd8, ambGround: 0xe0c7a4, ambI: 0.32,
    win: 0xfff5e2, winI: 3.45,
    lampPower: 0.22, lampColor: 0xfffdf6, lampI: 5.2,
    exposure: 0.846, bloom: 1.0, star: 0.0, haze: 0.55,
    skySat: 0.55,
  },
];

// Low sun and transmitted window light carry the amber. The diffuse sky fill
// has a wider spectrum, so plaster in shade still reads as white.
const interiorChroma = { sun: 1, moon: .32, ambSky: .56, ambGround: .44,
  win: .86, lampColor: .48, fog: .72, fogGlow: .70 };
// Precompute once so every light, its emissive mesh and its GI agree.
const CK = KEYS.map((k) => {
  const o = { ...k };
  for (const f of ['sun', 'moon', 'skyTop', 'skyMid', 'skyHorizon', 'cloudLit', 'cloudDark', 'fog', 'fogGlow', 'ambSky', 'ambGround', 'win', 'lampColor']) {
    const c = new THREE.Color(k[f]);
    if (f in interiorChroma) {
      const y = .2126*c.r + .7152*c.g + .0722*c.b;
      const chroma = interiorChroma[f];
      c.setRGB(y+(c.r-y)*chroma,y+(c.g-y)*chroma,y+(c.b-y)*chroma);
    }
    o[f] = c;
  }
  return o;
});

function lerpKey(a, b, t) {
  const o = {};
  for (const k in a) {
    if (k === 'e') continue;
    if (a[k] instanceof THREE.Color) o[k] = new THREE.Color().lerpColors(a[k], b[k], t);
    else o[k] = a[k] + (b[k] - a[k]) * t;
  }
  return o;
}

function sample(elev) {
  if (elev <= CK[0].e) return lerpKey(CK[0], CK[0], 0);
  if (elev >= CK[CK.length - 1].e) return lerpKey(CK[CK.length - 1], CK[CK.length - 1], 0);
  for (let i = 0; i < CK.length - 1; i++) {
    if (elev >= CK[i].e && elev <= CK[i + 1].e) {
      const t = (elev - CK[i].e) / (CK[i + 1].e - CK[i].e);
      // smoothstep for buttery transitions
      const s = t * t * (3 - 2 * t);
      return lerpKey(CK[i], CK[i + 1], s);
    }
  }
  return lerpKey(CK[0], CK[0], 0);
}

const deg = Math.PI / 180;

export class Env {
  constructor() {
    this.sunT = CFG.initialSunT;
    this.elevation = sunTToElev(this.sunT);
    this.state = null;
    this.version = 0;
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.update(this.sunT, true);
  }

  setT(t) {
    this.sunT = Math.min(1, Math.max(0, t));
    this.update(this.sunT);
  }

  update(t, force = false) {
    this.sunT = t;
    const elev = sunTToElev(t);
    this.elevation = elev;
    const s = sample(elev);

    // active directional "celestial" source
    const sunAbove = elev > -0.8;
    const el = Math.max(elev, 0.5) * deg;
    const az = CFG.sunAzimuthDeg * deg;
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();

    const mEl = (CFG.moonElevDeg + (elev < 0 ? Math.min(0, elev) * 0.35 : 0)) * deg;
    const mAz = CFG.moonAzimuthDeg * deg;
    this.moonDir.set(Math.sin(mAz) * Math.cos(mEl), Math.sin(mEl), Math.cos(mAz) * Math.cos(mEl)).normalize();

    const sunW = THREE.MathUtils.smoothstep(elev, -1.0, 2.0);
    const moonW = 1 - sunW;

    let dirLight;
    if (sunAbove) {
      dirLight = { dir: this.sunDir, color: s.sun.clone(), I: s.sunI, casts: true };
    } else {
      dirLight = { dir: this.moonDir, color: s.moon.clone(), I: s.moonI, casts: true };
    }
    dirLight.dir = dirLight.dir.clone();
    dirLight.directionalIntensity = sunAbove ? s.sunI * sunW : s.moonI * moonW;
    dirLight.secondary = sunAbove
      ? { dir: this.moonDir.clone(), color: s.moon.clone(), I: s.moonI * moonW * 0.3 }
      : { dir: this.sunDir.clone(), color: s.sun.clone(), I: s.sunI * sunW * 0.3 };

    const winColor = s.win.clone().multiplyScalar(s.winI);
    const lampColor = s.lampColor.clone().multiplyScalar(s.lampI * s.lampPower);

    this.state = {
      elevation: elev,
      sunAbove,
      sunDir: this.sunDir,
      moonDir: this.moonDir,
      dir: dirLight,
      sunColor: s.sun.clone(),
      skyTop: s.skyTop,
      skyMid: s.skyMid,
      skyHorizon: s.skyHorizon,
      cloudLit: s.cloudLit,
      cloudDark: s.cloudDark,
      fogColor: s.fog,
      fogGlow: s.fogGlow,
      fogSigma: s.fogSigma,
      fogFalloff: s.fogFall,
      ambSky: s.ambSky,
      ambGround: s.ambGround,
      ambI: s.ambI * (1 + 5.4 * THREE.MathUtils.smoothstep(elev,-2,8)),
      windowColor: winColor,
      lampColor,
      lampPower: s.lampPower,
      exposure: s.exposure * (1 + .78 * THREE.MathUtils.smoothstep(elev,-2,8)),
      bloom: s.bloom,
      star: s.star,
      haze: s.haze,
      skySat: s.skySat,
      daylight: THREE.MathUtils.clamp((elev + 2) / 14, 0, 1),
      night: 1 - THREE.MathUtils.clamp((elev + 6) / 10, 0, 1),
    };
    this.version++;
  }
}

export const env = new Env();
