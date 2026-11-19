// 行为注册表：props.json 里的 "motion": { "name": "walk", "params": {...} } 按名字找实现。
// 加一种行为 = 写一个类（有 apply(sk, inst, dt) 即可）+ 在这里加一行。
import { WalkMotion } from './walk.js';
import { SitMotion } from './sit.js';
import { StirMotion } from './stir.js';
import { StandMotion } from './stand.js';
import { LoiterMotion } from './loiter.js';

export function createMotion(name, params = {}) {
  switch (name) {
    case 'walk': return new WalkMotion(params);
    case 'sit': return new SitMotion(params);
    case 'stir': return new StirMotion(params);
    case 'stand': return new StandMotion(params);
    case 'loiter': return new LoiterMotion(params);
    default:
      console.warn(`[rig] 未知 motion "${name}"`);
      return null;
  }
}
