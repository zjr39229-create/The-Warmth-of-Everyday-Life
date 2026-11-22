// 行为注册表：props.json 里的 "motion": { "name": "walk", "params": {...} } 按名字找实现。
// 加一种行为 = 写一个类（有 apply(sk, inst, dt) 即可）+ 在这里加一行。
import { WalkMotion } from './walk.js';
import { GaitMotion } from './gait.js';
import { SitMotion } from './sit.js';
import { StirMotion } from './stir.js';
import { CookMotion } from './cook.js';
import { StandMotion } from './stand.js';
import { LoiterMotion } from './loiter.js';
import { SeatMotion } from './seat.js';
import { GrandmaMotion } from './grandma.js';

// `?gait=old`：把所有 gait 打成旧的 walk（正弦步态），用于同场 A/B。
// 一个模块级开关而不是每个 motion 各读一次 QS —— 注册表是唯一入口。
let GAIT_OLD = false;
export function setGaitForceOld(v) { GAIT_OLD = !!v; }
export function gaitForceOld() { return GAIT_OLD; }

export function createMotion(name, params = {}) {
  switch (name) {
    case 'walk': return new WalkMotion(params);
    case 'gait': return GAIT_OLD ? new WalkMotion(params) : new GaitMotion(params);
    case 'sit': return new SitMotion(params);
    case 'stir': return new StirMotion(params);
    case 'cook': return new CookMotion(params);
    case 'stand': return new StandMotion(params);
    case 'loiter': return new LoiterMotion(params);
    case 'seat': return new SeatMotion(params);
    case 'grandma': return new GrandmaMotion(params);
    default:
      console.warn(`[rig] 未知 motion "${name}"`);
      return null;
  }
}
