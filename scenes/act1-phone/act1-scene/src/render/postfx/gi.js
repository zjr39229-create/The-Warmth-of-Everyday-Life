import * as THREE from 'three';
import { CFG } from '../../config.js';
import { createShadowFallback } from '../shadowFallback.js';

const ROW = 512;

export function packLightGeometry(geometry) {
  const primitives = geometry.map(([x, y, z, hx, hy, hz, yaw, emission]) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const wx = Math.abs(c) * hx + Math.abs(s) * hz;
    const wz = Math.abs(s) * hx + Math.abs(c) * hz;
    return { center: [x, y, z], size: [hx, hy, hz], low: [x - wx, y - hy, z - wz],
      high: [x + wx, y + hy, z + wz], c, s, emission };
  });
  const height = Math.max(1, Math.ceil(Math.max(0, 2 * primitives.length - 1) * 4 / ROW));
  const data = new Float32Array(ROW * height * 4);
  let count = 0;
  const write = (items) => {
    const node = count++;
    const offset = node * 16;
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    const minCenter = [...low], maxCenter = [...high];
    for (const item of items) {
      for (let axis = 0; axis < 3; axis++) {
        low[axis] = Math.min(low[axis], item.low[axis]);
        high[axis] = Math.max(high[axis], item.high[axis]);
        minCenter[axis] = Math.min(minCenter[axis], item.center[axis]);
        maxCenter[axis] = Math.max(maxCenter[axis], item.center[axis]);
      }
    }
    data.set(low, offset);
    data.set(high, offset + 4);
    if (items.length === 1) {
      const { center, size, c, s, emission } = items[0];
      // A negative leaf tag stores an axis-aligned box entirely in the first two texels.
      const aligned = Math.abs(s) < 1e-8 || Math.abs(c) < 1e-8;
      data[offset + 7] = (aligned ? -1 : 1) * (emission + 1);
      data.set([...center, c, ...size, s], offset + 8);
    } else {
      const span = maxCenter.map((value, axis) => value - minCenter[axis]);
      const axis = span.indexOf(Math.max(...span));
      items.sort((first, second) => first.center[axis] - second.center[axis]);
      const mid = items.length >> 1;
      write(items.slice(0, mid));
      write(items.slice(mid));
    }
    data[offset + 3] = count;
  };
  if (primitives.length) write(primitives);
  return { data, height, count };
}

const VERT = /* glsl */`
varying vec2 vUv;
void main(){vUv = uv; gl_Position = vec4(position.xy,0.,1.);}
`;

const FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth, tBoxes;
uniform highp sampler2DShadow tShadow;
uniform mat4 uInvViewProj, uShadow;
uniform vec3 uEye, uSun, uSunColor, uSky;
uniform vec2 uPixel;
uniform int uNodes, uSamples;
uniform float uRadius, uIntensity, uAO, uHasShadow, uNight;

vec4 nodeData(int node, int slot) {
  int index = node * 4 + slot;
  return texelFetch(tBoxes, ivec2(index % 512, index / 512), 0);
}
vec3 safeInv(vec3 dir) {
  return mix(vec3(-1.0), vec3(1.0), step(vec3(0.0), dir)) / max(abs(dir), vec3(1e-7));
}
vec2 interval(vec3 p, vec3 inv, vec3 low, vec3 high) {
  vec3 a = (low - p) * inv, b = (high - p) * inv;
  vec3 front = min(a, b), back = max(a, b);
  return vec2(max(front.x, max(front.y, front.z)), min(back.x, min(back.y, back.z)));
}
vec3 localDir(vec3 dir, float c, float s) {
  return vec3(c * dir.x - s * dir.z, dir.y, s * dir.x + c * dir.z);
}
bool trace(vec3 pos, vec3 dir, bool anyHit, out float best, out vec3 normal, out float emitter) {
  best = uRadius;
  normal = vec3(0.0);
  emitter = 0.0;
  vec3 inv = safeInv(dir);
  int node = 0;
  for (int iteration = 0; iteration < 384; iteration++) {
    if (node >= uNodes) break;
    vec4 low = nodeData(node, 0), high = nodeData(node, 1);
    float padding = high.w < 0. ? 0. : .0001;
    vec2 span = interval(pos, inv, low.xyz-padding, high.xyz+padding);
    if (span.y < max(0.0, span.x) || span.x >= best) {
      node = int(low.w);
      continue;
    }
    if (high.w < 0.) {
      best = max(0.,span.x);
      if (anyHit || span.x <= 0.) return span.x > 0.;
      vec3 surface = pos + dir * best;
      vec3 edge = min(abs(surface-low.xyz),abs(surface-high.xyz));
      normal = edge.x <= min(edge.y,edge.z) ? vec3(-sign(dir.x),0.,0.)
        : edge.y <= edge.z ? vec3(0.,-sign(dir.y),0.) : vec3(0.,0.,-sign(dir.z));
      emitter = -high.w-1.;
    } else if (high.w > 0.) {
      vec4 center = nodeData(node,2), extent = nodeData(node,3);
      vec3 o = localDir(pos - center.xyz, center.w, extent.w);
      vec3 d = localDir(dir, center.w, extent.w);
      vec2 hit = interval(o, safeInv(d), -extent.xyz, extent.xyz);
      if (hit.y >= max(0., hit.x) && hit.x < best) {
        if (hit.x <= 0.0) {
          best = 0.0;
          return false;
        }
        best = hit.x;
        if (anyHit) return true;
        vec3 surface = o + d * best;
        vec3 edge = abs(abs(surface) - extent.xyz);
        vec3 n = edge.x <= min(edge.y, edge.z) ? vec3(sign(surface.x),0.,0.)
          : edge.y <= edge.z ? vec3(0.,sign(surface.y),0.) : vec3(0.,0.,sign(surface.z));
        normal = localDir(n, center.w, -extent.w);
        emitter = high.w - 1.0;
      }
    }
    node++;
  }
  if (node < uNodes) {
    best = 0.0;
    return false;
  }
  return best < uRadius;
}
vec3 worldPoint(vec2 uv, float depth) {
  vec4 world = uInvViewProj * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return world.xyz / world.w;
}
vec3 pointAt(vec2 uv) { return worldPoint(uv, texture2D(tDepth,uv).r); }
float sampleRotation(vec2 pixel) {
  return 6.2831853 * fract(52.9829189 * fract(dot(pixel,vec2(.06711056,.00583715))));
}
float visibility(vec3 point) {
  if (uHasShadow < 0.5) return 0.0;
  vec3 uvz = (uShadow * vec4(point, 1.0)).xyz;
  if (any(lessThan(uvz, vec3(0.0))) || any(greaterThan(uvz,vec3(1.0)))) return 0.0;
  return texture(tShadow, uvz);
}
void main(){
  float depth = texture2D(tDepth, vUv).r;
  if (depth >= 0.999999 || uNodes == 0) {gl_FragColor=vec4(0.,0.,0.,1.);return;}
  vec3 P = worldPoint(vUv,depth);
  float coverage = 1.0 - smoothstep(16.0,23.0,length(uEye-P));
  if (coverage <= 0.0) {gl_FragColor=vec4(0.,0.,0.,1.);return;}
  vec3 right = pointAt(vUv + vec2(uPixel.x,0.)) - P, left = P - pointAt(vUv - vec2(uPixel.x,0.));
  vec3 top = pointAt(vUv + vec2(0.,uPixel.y)) - P, bottom = P - pointAt(vUv - vec2(0.,uPixel.y));
  vec3 n = cross(dot(right,right) < dot(left,left) ? right : left, dot(top,top) < dot(bottom,bottom) ? top : bottom);
  float nn = length(n);
  if (nn < 1e-10) {gl_FragColor=vec4(0.,0.,0.,1.);return;}
  n /= nn;
  n *= dot(n,uEye-P) < 0.0 ? -1.0 : 1.0;
  vec3 tangent = normalize(cross(abs(n.y) < .96 ? vec3(0.,1.,0.) : vec3(1.,0.,0.),n));
  vec3 bitangent = cross(n,tangent);
  vec3 result = vec3(0.0);
  float ambientOcclusion = 0.0;
  for (int sampleIndex = 0; sampleIndex < 16; sampleIndex++) {
    if (sampleIndex >= uSamples) break;
    float r = (float(sampleIndex) + .5) / float(uSamples);
    float angle = float(sampleIndex) * 2.39996323 + sampleRotation(gl_FragCoord.xy);
    vec3 ray = sqrt(r) * (tangent * cos(angle) + bitangent * sin(angle)) + n * sqrt(1.0-r);
    float distanceToHit, emitter;
    vec3 hitNormal;
    vec3 origin = P + .003 * n;
    if (trace(origin, ray, false, distanceToHit, hitNormal, emitter)) {
      vec3 hit = origin + ray * distanceToHit + hitNormal * .01;
      float lit = max(dot(hitNormal,uSun),0.0);
      vec3 energy = uSky * .012;
      if (lit > .001) {
        float vis = visibility(hit);
        if (vis > 0.0) {
          float shadowDistance, shadowEmitter;
          vec3 shadowNormal;
          trace(hit, uSun, true, shadowDistance, shadowNormal, shadowEmitter);
          if (shadowDistance >= uRadius) energy += uSunColor * (lit * vis * .14);
        }
      }
      if (emitter > 1.5) energy += mix(uSunColor * .56 + uSky * .36, uSky * .15,uNight);
      else if (emitter > .5) energy += vec3(.26,.24,.20);
      result += energy * (1.0 - smoothstep(uRadius * .23, uRadius, distanceToHit));
      ambientOcclusion += 1.0 - smoothstep(.06,1.22,distanceToHit);
    }
  }
  gl_FragColor = vec4(result * (coverage * uIntensity / float(uSamples)), 1.0 - coverage * ambientOcclusion * uAO / float(uSamples));
}
`;

const RESOLVE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth,tRaw;
uniform mat4 uInvViewProj;
uniform vec2 uPixel;
uniform float uStride;
vec3 pointAt(vec2 uv) {
  float d = texture2D(tDepth,uv).r;
  vec4 world=uInvViewProj*vec4(uv*2.0-1.0,d*2.0-1.0,1.0);
  return world.xyz/world.w;
}
void main() {
  vec3 point = pointAt(vUv);
  vec3 left=point-pointAt(vUv-vec2(uPixel.x,0.)),right=pointAt(vUv+vec2(uPixel.x,0.))-point;
  vec3 down=point-pointAt(vUv-vec2(0.,uPixel.y)),up=pointAt(vUv+vec2(0.,uPixel.y))-point;
  vec3 n=cross(dot(left,left)<dot(right,right)?left:right,dot(down,down)<dot(up,up)?down:up);
  float magnitude=length(n);
  vec4 sum=texture2D(tRaw,vUv);
  float weight=1.;
  if (magnitude > 1e-8) {
    n /= magnitude;
    for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){
      if (x==0 && y==0) continue;
      vec2 tap=vec2(float(x),float(y));
      vec2 uv=vUv+tap*uPixel*uStride;
      vec3 offset=pointAt(uv)-point;
      float sq=dot(offset,offset);
      float plane=abs(dot(offset,n));
      float w=(1.-smoothstep(.012,.035,plane))*(1.-smoothstep(.008,.035,sq)) * exp(-dot(tap,tap)*.16);
      sum += texture2D(tRaw,uv)*w;
      weight += w;
    }
  }
  gl_FragColor=sum/weight;
}
`;

export class GIPass {
  constructor(renderer) {
    this.renderer = renderer;
    this.intensity = 1;
    this.radius = 4.5;
    this.aoStrength = 0.55;
    this.samples = 16;
    this.chunks = [];
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));
    this.fallback = createShadowFallback(renderer);
    this.emptyShadow = this.fallback.depthTexture;
    const uniform = (value) => ({ value });
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tDepth: uniform(null), tBoxes: uniform(null), tShadow: uniform(this.emptyShadow),
        uInvViewProj: uniform(new THREE.Matrix4()), uShadow: uniform(new THREE.Matrix4()),
        uEye: uniform(new THREE.Vector3()), uSun: uniform(new THREE.Vector3()), uSunColor: uniform(new THREE.Color()),
        uSky: uniform(new THREE.Color()), uPixel: uniform(new THREE.Vector2()), uNodes: uniform(0),
        uSamples: uniform(16), uRadius: uniform(4.5), uIntensity: uniform(1), uAO: uniform(.55),
        uHasShadow: uniform(0), uNight: uniform(0),
      },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.filter = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: RESOLVE, depthTest: false, depthWrite: false,
      uniforms: {
        tRaw: uniform(null), tDepth: this.material.uniforms.tDepth,
        uInvViewProj: this.material.uniforms.uInvViewProj, uPixel: this.material.uniforms.uPixel, uStride: uniform(1),
      },
    });
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.resize(2,2);
  }

  resize(width,height) {
    this.rt?.dispose();
    this.raw?.dispose();
    this.spatial?.dispose();
    const target = () => new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    this.raw = target();
    this.spatial = target();
    this.rt = target();
    this.material.uniforms.uPixel.value.set(1 / width, 1 / height);
  }

  updateGeometry(eye) {
    const column = Math.floor(eye.x / CFG.chunk);
    const floor = Math.floor(eye.y / CFG.floorH);
    const chunks = [];
    for (let x = column - 1; x <= column + 1; x++) {
      for (let y = floor - 2; y <= floor + 2; y++) {
        const record = this.world?.chunks.get(this.world.key(x, 0, y));
        if (record?.lightGeometry?.length) chunks.push(record);
      }
    }
    if (this.dataTexture && chunks.length === this.chunks.length && chunks.every((chunk, index) => chunk === this.chunks[index])) return;
    const { data, height, count } = packLightGeometry(chunks.flatMap((record) => record.lightGeometry));
    this.dataTexture?.dispose();
    this.dataTexture = new THREE.DataTexture(data, ROW, height, THREE.RGBAFormat, THREE.FloatType);
    this.dataTexture.needsUpdate = true;
    this.material.uniforms.tBoxes.value = this.dataTexture;
    this.material.uniforms.uNodes.value = count;
    this.chunks = chunks;
  }

  render(sceneRT, camera, state, engine) {
    const u = this.material.uniforms;
    u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    this.updateGeometry(u.uEye.value);
    u.tDepth.value = sceneRT.depthTexture;
    u.uInvViewProj.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    const light = engine && (engine.sun.castShadow ? engine.sun : engine.moon);
    const shadow = light?.shadow.map?.depthTexture;
    u.tShadow.value = shadow || this.emptyShadow;
    if (shadow) u.uShadow.value.copy(light.shadow.matrix);
    u.uHasShadow.value = Number(!!shadow);
    u.uSun.value.copy(state.dir.dir);
    u.uSunColor.value.copy(state.dir.color).multiplyScalar(state.dir.directionalIntensity);
    u.uSky.value.copy(state.fogGlow);
    u.uNight.value = state.night;
    u.uRadius.value = this.radius;
    u.uSamples.value = this.samples;
    u.uIntensity.value = this.intensity;
    u.uAO.value = this.aoStrength;
    this.mesh.material = this.material;
    this.renderer.setRenderTarget(this.raw);
    this.renderer.render(this.scene,this.camera);
    this.mesh.material = this.filter;
    this.filter.uniforms.tRaw.value = this.raw.texture;
    this.filter.uniforms.uStride.value = 1;
    this.renderer.setRenderTarget(this.spatial);
    this.renderer.render(this.scene,this.camera);
    this.filter.uniforms.tRaw.value = this.spatial.texture;
    this.filter.uniforms.uStride.value = 3;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene,this.camera);
  }

  get texture() { return this.rt.texture; }

  dispose() {
    this.rt.dispose();
    this.raw.dispose();
    this.spatial.dispose();
    this.filter.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
    this.dataTexture?.dispose();
    this.fallback.dispose();
  }
}
