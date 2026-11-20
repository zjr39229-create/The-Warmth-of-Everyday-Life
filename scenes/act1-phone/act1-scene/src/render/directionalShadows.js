import { ShaderChunk } from 'three';

const receiver = /* glsl */`
vec4 cubicWeights(float t) {
  float a=1.-t, t2=t*t, t3=t2*t;
  return vec4(a*a*a, 4.-6.*t2+3.*t3, 1.+3.*t+3.*t2-3.*t3, t3)/6.;
}

float getShadow(sampler2DShadow map, vec2 mapSize, float intensity, float bias, float radius, vec4 coord) {
  vec3 p = coord.xyz / coord.w;
  // Convert screen derivatives into the receiver's depth slope in shadow space.
  // Comparing all taps at the central depth causes false contacts on grazing surfaces.
  vec3 dx = dFdx(p), dy = dFdy(p);
  float determinant = dx.x*dy.y - dx.y*dy.x;
  vec2 slope = vec2(0.);
  if (abs(determinant) > 1e-12) {
    slope = vec2(dy.y*dx.z - dx.y*dy.z, dx.x*dy.z - dy.x*dx.z) / determinant;
  }

  vec2 border=min(p.xy,1.-p.xy);
  float coverage=smoothstep(0.,.055,min(border.x,border.y));
  // Outside the shadow map (or behind its far plane) three reports "fully lit".
  // Returning 1-intensity — i.e. fully shadowed when intensity is 1 — put a hard dark
  // band at the frustum border where there is no occluder to justify it.
  if (coverage<=0. || p.z>=1.) return 1.;
  vec2 texel = 1. / mapSize;
  #ifdef USE_REVERSED_DEPTH_BUFFER
    p.z -= bias;
  #else
    p.z += bias;
  #endif
  vec2 position=p.xy*mapSize-.5;
  vec2 base=floor(position), fraction=position-base;
  vec4 wx=cubicWeights(fraction.x), wy=cubicWeights(fraction.y);
  float visibility=0.;
  // Evaluate each depth comparison at its texel center so hardware bilinear
  // PCF never mixes comparisons made at the wrong receiver depth.
  for (int y=0;y<4;y++) for (int x=0;x<4;x++) {
    vec2 tap=(base+vec2(float(x),float(y))-.5)*texel;
    float reference=p.z+clamp(dot(slope,tap-p.xy),-.0007,.0007);
    visibility+=texture(map,vec3(tap,reference))*wx[x]*wy[y];
  }
  // Fade the same way at the border: known-shadow inside, "lit" outside, so a moving
  // shadow camera cannot stamp a visible dark fringe onto the scene.
  return mix(1., mix(1., visibility, intensity), coverage);
}
`;

export function installDirectionalPCF() {
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes('cubicWeights')) return;
  // Three uses a different sampler and function for the orb's cubemap.
  const start = chunk.indexOf('float getShadow( sampler2DShadow shadowMap');
  const end = chunk.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', start);
  if (start >= 0 && end > start) {
    ShaderChunk.shadowmap_pars_fragment = chunk.slice(0,start) + receiver + chunk.slice(end);
  }
}
