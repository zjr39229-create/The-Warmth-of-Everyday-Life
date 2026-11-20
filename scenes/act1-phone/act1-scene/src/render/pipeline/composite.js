import { GLSL_SANITIZE_FN } from './graph.js';

/**
 * 合成 pass（v2）—— scene + GI + fog -> 一张满分辨率 HDR。
 *
 * 与 v1 的差别（都是为了消灭「边缘串珠亮斑」）
 *   1) v1 直接把 ½ 分辨率的 GI 用线性插值读进满分辨率：一个亮的 GI 纹素会被插值扩散到
 *      相邻的暗像素上，沿着明暗交界形成一串孤立亮点。v2 在同一个片元里取满分辨率 scene
 *      的 3×3 邻域，把 GI 的**加性贡献**夹到「本地最亮值」以内：GI 只能填充暗部，
 *      永远不会把某个像素抬得比它周围的直接光照更亮。物理上这就是「环境光遮蔽/GI
 *      不能凭空造出比本地光照更强的能量」。
 *   2) 输出前 `sanitizeColor`：NaN/Inf/负值不进入后续 pass。
 *   3) fog 是体积积分（光柱是合法的高亮），不能按上面的规则夹；它由 fog.js 自己
 *      保证在 ½ 分辨率下没有孤立高光（box 平均的降采样 + 深度加权），这里只做消毒。
 */

const COMP_V2_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tFog;
uniform sampler2D tGI;
uniform vec2 uSceneTexel;
uniform float uFogEnabled;
uniform float uGIAmount;
uniform float uAOAmount;
uniform float uAmbientCeiling;
uniform float uGIClampK;   // 加性 GI 上限 = 本地 scene 亮度 * K（<1 允许 GI 主导极暗处但有限）

${GLSL_SANITIZE_FN}

// 满分辨率 scene 的 3×3 最大亮度：给 ½ 分辨率 GI 设一个「不得超越本地直接光照」的天花板。
float sceneLocalMax(vec2 uv) {
  float m = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec3 s = texture2D(tScene, uv + vec2(float(x), float(y)) * uSceneTexel).rgb;
      m = max(m, dot(max(s, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722)));
    }
  }
  return m;
}

void main(){
  vec2 uv = vUv;
  vec3 col = max(vec3(0.0), texture2D(tScene, uv).rgb);

  vec4 gi = texture2D(tGI, uv);
  vec3 giCol = gi.rgb;
  // 单色化一点，避免彩色 GI 在边缘形成彩色串珠
  giCol = mix(vec3(dot(giCol, vec3(0.299, 0.587, 0.114))), giCol, 0.55);
  float giCap = sceneLocalMax(uv) * uGIClampK + uAmbientCeiling;
  float giLum = dot(giCol, vec3(0.2126, 0.7152, 0.0722));
  if (giLum > 1e-5 && giLum > giCap) giCol *= giCap / giLum;

  // 接触遮蔽只削减「可能来自环境补光」的那部分能量；乘整个 HDR 会把阳光边缘描成亮线。
  col = max(vec3(0.0), col - min(col, vec3(uAmbientCeiling)) * (1.0 - gi.a) * uAOAmount) + giCol * uGIAmount;

  if (uFogEnabled > 0.5) {
    vec4 fg = texture2D(tFog, uv);
    col = col * fg.a + fg.rgb;
  }

  gl_FragColor = vec4(sanitizeColor(col), 1.0);
}
`;

export function createCompositeMaterial(THREE) {
  return new THREE.ShaderMaterial({
    name: 'pipeline.composite',
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: COMP_V2_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tFog: { value: null },
      tGI: { value: null },
      uSceneTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uFogEnabled: { value: 1 },
      uGIAmount: { value: 0.55 },
      uAOAmount: { value: 1.0 },
      uAmbientCeiling: { value: 0.2 },
      // 3.0：允许 GI 在极暗处把自己抬到「本地直接光照的 3 倍 + 环境上限」以内。
      // 小于 1 会把暗部补光掐掉（v1 的暗场观感会变），所以取一个宽松但有限的值。
      uGIClampK: { value: 3.0 },
    },
  });
}
