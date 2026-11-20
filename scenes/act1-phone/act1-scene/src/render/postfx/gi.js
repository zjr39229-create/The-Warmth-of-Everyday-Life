import * as THREE from 'three';
import { CFG } from '../../config.js';

const ROW = 512;
const SPLIT_BINS = 8;

function emptyBounds() {
  return { low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity], count: 0 };
}

function extendBounds(bounds, other, count = 1) {
  for (let axis = 0; axis < 3; axis++) {
    bounds.low[axis] = Math.min(bounds.low[axis], other.low[axis]);
    bounds.high[axis] = Math.max(bounds.high[axis], other.high[axis]);
  }
  bounds.count += count;
}

function areaCost({ low, high, count }) {
  if (!count) return 0;
  const width = high[0] - low[0], height = high[1] - low[1], depth = high[2] - low[2];
  return count * (width * height + width * depth + height * depth);
}

function splitGeometry(items, minCenter, span) {
  let bestCost = Infinity, bestAxis = -1, bestBin = -1;
  const binOf = (item, axis) => Math.min(SPLIT_BINS - 1,
    Math.floor((item.center[axis] - minCenter[axis]) * SPLIT_BINS / span[axis]));
  for (let axis = 0; axis < 3; axis++) {
    if (span[axis] < 1e-8) continue;
    const bins = Array.from({ length: SPLIT_BINS }, emptyBounds);
    for (const item of items) extendBounds(bins[binOf(item, axis)], item);
    const suffix = emptyBounds(), rightCost = new Float64Array(SPLIT_BINS);
    for (let bin = SPLIT_BINS - 1; bin > 0; bin--) {
      extendBounds(suffix, bins[bin], bins[bin].count);
      rightCost[bin] = areaCost(suffix);
    }
    const prefix = emptyBounds();
    for (let bin = 0; bin < SPLIT_BINS - 1; bin++) {
      extendBounds(prefix, bins[bin], bins[bin].count);
      if (Math.min(prefix.count, items.length - prefix.count) < Math.max(1, items.length / 16)) continue;
      const cost = areaCost(prefix) + rightCost[bin + 1];
      if (cost < bestCost) {
        bestCost = cost;
        bestAxis = axis;
        bestBin = bin;
      }
    }
  }
  if (bestAxis >= 0) {
    const left = [], right = [];
    for (const item of items) (binOf(item, bestAxis) <= bestBin ? left : right).push(item);
    return [left, right];
  }
  const axis = span.indexOf(Math.max(...span));
  items.sort((first, second) => first.center[axis] - second.center[axis]);
  const middle = items.length >> 1;
  return [items.slice(0, middle), items.slice(middle)];
}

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
      const [left, right] = splitGeometry(items, minCenter, span);
      write(left);
      write(right);
    }
    data[offset + 3] = count;
  };
  if (primitives.length) write(primitives);
  return { data, height, count };
}


const VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }
`;

const SURFACE = /* glsl */`
uniform sampler2D tDepth;
uniform mat4 uInvViewProj, uViewProj;
uniform vec3 uEye;
uniform vec2 uPixel;
vec3 pointAt(vec2 uv,float depth) {
  vec4 world=uInvViewProj*vec4(uv*2.-1.,depth*2.-1.,1.);
  return world.xyz/world.w;
}
vec3 positionAt(vec2 uv) { return pointAt(uv,textureLod(tDepth,uv,0.).r); }
vec3 surfaceNormal(vec2 uv,vec3 p) {
  vec3 l=p-positionAt(uv-vec2(uPixel.x,0.)),r=positionAt(uv+vec2(uPixel.x,0.))-p;
  vec3 b=p-positionAt(uv-vec2(0.,uPixel.y)),t=positionAt(uv+vec2(0.,uPixel.y))-p;
  vec3 n=cross(dot(l,l)<dot(r,r)?l:r,dot(b,b)<dot(t,t)?b:t);
  if(dot(n,n)<1e-16) return normalize(uEye-p);
  return normalize(dot(n,uEye-p)<0.? -n:n);
}
float viewDepth(vec3 point) {
  return (uViewProj*vec4(point,1.)).w;
}
`;

const TRACE = /* glsl */`
precision highp float;
varying vec2 vUv;
layout(location=0) out vec4 diffuse;
layout(location=1) out vec4 surface;
${SURFACE}
uniform sampler2D tBoxes;
uniform vec3 uSun, uSunColor, uSky, uOrbPosition, uOrbColor;
uniform int uNodes, uSamples;
uniform float uRadius, uIntensity, uAO, uNight, uSequence;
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
bool trace(vec3 pos, vec3 dir, float limit, bool anyHit, out float best, out vec3 normal, out float emitter) {
  best = limit;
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
    // Window panes emit and transmit light; solid geometry casts the shadows.
    if (anyHit && abs(high.w) > 2.5) { node++; continue; }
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
  return best < limit;
}

float rotation(vec2 pixel) {
  return fract(52.9829189 * fract(dot(pixel,vec2(.06711056,.00583715))) + uSequence*.61803399);
}
void main() {
  diffuse=vec4(0.,0.,0.,1.);
  surface=vec4(0.);
  float depth=texture2D(tDepth,vUv).r;
  if (depth>=.999999 || uNodes==0) return;
  vec3 p=pointAt(vUv,depth);
  float coverage=1.-smoothstep(16.,23.,length(uEye-p));
  if (coverage<=0.) return;

  vec3 n=surfaceNormal(vUv,p);
  surface=vec4(n,viewDepth(p));
  vec3 tangent=normalize(cross(abs(n.y)<.96? vec3(0.,1.,0.):vec3(1.,0.,0.),n));
  vec3 bitangent=cross(n,tangent);
  vec3 irradiance=vec3(0.);
  float occlusion=0.;
  float u=rotation(gl_FragCoord.xy);
  float theta=u*6.2831853;
  vec3 origin=p+.018*n;
  for (int i=0;i<8;i++) {
    if (i>=uSamples) break;
    float r=(float(i)+.14+.72*u)/float(uSamples);
    float angle=float(i)*2.39996323+theta;
    vec3 ray=sqrt(r)*(tangent*cos(angle)+bitangent*sin(angle))+n*sqrt(1.-r);
    float distance, emitter;
    vec3 hitNormal;
    if (!trace(origin,ray,uRadius,false,distance,hitNormal,emitter)) continue;
    vec3 hit=origin+ray*distance+hitNormal*.018;
    float facingSun=max(0.,dot(hitNormal,uSun));
    vec3 energy=uSky*.012;
    float blockedAt, shadowEmitter;
    vec3 shadowNormal;
    if (facingSun > .001) {
      trace(hit,uSun,15.,true,blockedAt,shadowNormal,shadowEmitter);
      if (blockedAt>=15.) energy+=uSunColor*(facingSun*.13);
    }
    if (emitter>1.5) energy+=mix(uSunColor*.56+uSky*.36,uSky*.15,uNight);
    else if (emitter>.5) energy+=vec3(.26,.24,.20);
    vec3 orbDelta=uOrbPosition-hit;
    float orbDistance=length(orbDelta);
    if (orbDistance>.22 && orbDistance<7. && dot(uOrbColor,uOrbColor)>.00001) {
      vec3 direction=orbDelta/orbDistance;
      float facing=max(0.,dot(hitNormal,direction));
      if (facing>.02) {
        float reach=orbDistance-.14;
        trace(hit,direction,reach,true,blockedAt,shadowNormal,shadowEmitter);
        if (blockedAt>=reach) energy+=uOrbColor*facing*(1.-smoothstep(4.5,7.,orbDistance))/(1.+orbDistance*orbDistance);
      }
    }
    irradiance+=energy*(1.-smoothstep(uRadius*.23,uRadius,distance));
    occlusion+=1.-smoothstep(.06,1.22,distance);
  }
  float scale=coverage/float(uSamples);
  diffuse=vec4(irradiance*scale*uIntensity,1.-occlusion*scale*uAO);
}
`;

const ACCUMULATE = /* glsl */`
precision highp float;
varying vec2 vUv;
${SURFACE}
uniform sampler2D tCurrent, tSurface, tPrevSurface, tHistory;
uniform mat4 uPrevViewProj, uPrevInvViewProj;
uniform vec2 uTracePixel;
uniform vec2 uDepthProjection;
uniform float uHistory;
void main() {
  vec4 sampleNow=texture2D(tCurrent,vUv);
  gl_FragColor=sampleNow;
  vec4 geometry=texture2D(tSurface,vUv);
  if (uHistory<=0. || geometry.w<=0.) return;
  vec3 point=positionAt(vUv);
  vec4 previous=uPrevViewProj*vec4(point,1.);
  if (previous.w<=0.) return;
  vec2 uv=previous.xy/previous.w*.5+.5;
  if (any(lessThan(uv,uTracePixel*.5)) || any(greaterThan(uv,1.-uTracePixel*.5))) return;
  uv=(floor(uv/uTracePixel)+.5)*uTracePixel;
  vec4 old=texture2D(tPrevSurface,uv);
  if (old.w<=0.) return;
  float oldNdcZ=uDepthProjection.x-uDepthProjection.y/old.w;
  vec4 oldWorld=uPrevInvViewProj*vec4(uv*2.-1.,oldNdcZ,1.);
  vec3 difference=oldWorld.xyz/oldWorld.w-point;
  // A matching floor or wall can span unequal eye depths at a grazing angle.
  // Reject against its plane and then bound how far that sample can travel.
  float samePlane=1.-smoothstep(.015,.041,abs(dot(difference,geometry.xyz)));
  float tolerance=.027+.005*previous.w;
  float proximity=1.-smoothstep(.085+.015*previous.w,.15+.036*previous.w,length(difference));
  float sameNormal=smoothstep(.91,.992,dot(old.xyz,geometry.xyz));
  float agreement=samePlane*proximity*sameNormal;
  if (agreement<=0.) return;

  vec4 low=sampleNow, high=sampleNow;
  for (int i=0;i<4;i++) {
    vec2 stepUv=i<2? vec2(i==0?1.:-1.,0.):vec2(0.,i==2?1.:-1.);
    vec2 tap=vUv+stepUv*uTracePixel;
    vec4 s=textureLod(tSurface,tap,0.);
    if (abs(s.w-geometry.w)>tolerance*2. || dot(s.xyz,geometry.xyz)<.92) continue;
    vec4 value=textureLod(tCurrent,tap,0.);
    low=min(low,value); high=max(high,value);
  }
  vec4 range=.32*(high-low)+vec4(.009,.009,.009,.032);
  vec4 accumulated=clamp(texture2D(tHistory,uv),low-range,high+range);
  gl_FragColor=mix(sampleNow,accumulated,uHistory*agreement);
}
`;

const RESOLVE = /* glsl */`
precision highp float;
varying vec2 vUv;
${SURFACE}
uniform sampler2D tLight,tSurface;
uniform vec2 uTraceSize;
void main() {
  gl_FragColor=vec4(0.,0.,0.,1.);
  float depth=texture2D(tDepth,vUv).r;
  if (depth>=.999999) return;
  vec3 p=pointAt(vUv,depth);
  if (dot(p-uEye,p-uEye)>529.) return;
  vec3 n=surfaceNormal(vUv,p);
  float z=viewDepth(p);
  vec2 center=vUv*uTraceSize-.5;
  vec4 sum=vec4(0.);
  float weight=0.;
  // Nearest valid half-res texel, used only when every tap is rejected (see below).
  vec4 fallback=vec4(0.);
  float fallbackDelta=1e9;
  for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) {
    vec2 pixel=floor(center+.5)+vec2(float(x),float(y));
    vec2 uv=(pixel+.5)/uTraceSize;
    vec4 other=textureLod(tSurface,uv,0.);
    if (other.w>0.) {
      float depthDelta=abs(other.w-z);
      if (depthDelta<fallbackDelta) { fallbackDelta=depthDelta; fallback=textureLod(tLight,uv,0.); }
    }
    float sameNormal=smoothstep(.87,.99,dot(n,other.xyz));
    if (other.w<=0. || sameNormal<=0.) continue;
    vec3 delta=positionAt(uv)-p;
    float plane=abs(dot(delta,n));
    float samePlane=1.-smoothstep(.012,.033,plane);
    float sameDepth=1.-smoothstep(.06+.013*z,.16+.048*z,abs(other.w-z));
    vec2 k=pixel-center;
    float w=exp(-dot(k,k)*.75)*sameNormal*samePlane*sameDepth;
    sum+=textureLod(tLight,uv,0.)*w;
    weight+=w;
  }
  // A half-resolution texel is missing on the other side of a silhouette or across a thin
  // trim; the plane/normal/depth checks then reject every tap. The old fade-to-zero turned
  // such pixels into "no AO / no indirect light", which punched a dotted hole along every
  // thin edge (the bright dashes that read as speckles on door frames, props and wall
  // grooves). Use the normalised average of the taps that do agree, and fall back to the
  // nearest valid texel when none agree, so contact occlusion stays continuous.
  gl_FragColor = weight>1e-5 ? sum/weight : fallback;
}
`;

export class GIPass {
  constructor(renderer) {
    this.renderer=renderer;
    this.intensity=1;
    this.radius=4.5;
    this.aoStrength=.55;
    this.samples=8;
    this.chunks=[];
    this.scene=new THREE.Scene();
    this.camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));
    const uniform=(value)=>({value});
    this.surface={
      tDepth:uniform(null),uInvViewProj:uniform(new THREE.Matrix4()),uViewProj:uniform(new THREE.Matrix4()),
      uEye:uniform(new THREE.Vector3()),uPixel:uniform(new THREE.Vector2()),
    };
    this.trace=new THREE.ShaderMaterial({
      vertexShader:VERT,fragmentShader:TRACE,depthTest:false,depthWrite:false,glslVersion:THREE.GLSL3,
      uniforms:{
        ...this.surface,tBoxes:uniform(null),uNodes:uniform(0),uSamples:uniform(8),
        uSun:uniform(new THREE.Vector3()),uSunColor:uniform(new THREE.Color()),uSky:uniform(new THREE.Color()),
        uOrbPosition:uniform(new THREE.Vector3()),uOrbColor:uniform(new THREE.Color(0,0,0)),
        uRadius:uniform(4.5),uIntensity:uniform(1),uAO:uniform(.55),uNight:uniform(0),uSequence:uniform(0),
      },
    });
    this.accumulate=new THREE.ShaderMaterial({
      vertexShader:VERT,fragmentShader:ACCUMULATE,depthTest:false,depthWrite:false,
      uniforms:{
        ...this.surface,tCurrent:uniform(null),tSurface:uniform(null),tPrevSurface:uniform(null),
        tHistory:uniform(null),uPrevViewProj:uniform(new THREE.Matrix4()),uPrevInvViewProj:uniform(new THREE.Matrix4()),
        uDepthProjection:uniform(new THREE.Vector2()),uTracePixel:uniform(new THREE.Vector2()),uHistory:uniform(0),
      },
    });
    this.resolve=new THREE.ShaderMaterial({
      vertexShader:VERT,fragmentShader:RESOLVE,depthTest:false,depthWrite:false,
      uniforms:{...this.surface,tLight:uniform(null),tSurface:uniform(null),uTraceSize:uniform(new THREE.Vector2())},
    });
    this.mesh=new THREE.Mesh(geometry,this.trace);
    this.mesh.frustumCulled=false;
    this.scene.add(this.mesh);
    this._prevEye=new THREE.Vector3();
    this._prevSun=new THREE.Vector3();
    this.resize(2,2);
  }

  resize(width,height) {
    const w=Math.max(1,Math.ceil(width*.5)),h=Math.max(1,Math.ceil(height*.5));
    this.disposeTargets();
    const target=(x,y,count=1)=>new THREE.WebGLRenderTarget(x,y,{
      count,type:THREE.HalfFloatType,depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,
    });
    this.capture=[target(w,h,2),target(w,h,2)];
    this.history=[target(w,h),target(w,h)];
    this.rt=target(width,height);
    this.surface.uPixel.value.set(1/width,1/height);
    this.accumulate.uniforms.uTracePixel.value.set(1/w,1/h);
    this.resolve.uniforms.uTraceSize.value.set(w,h);
    this._frame=0;
    this._valid=false;
  }

  updateGeometry(eye) {
    const column=Math.floor(eye.x/CFG.chunk),floor=Math.floor(eye.y/CFG.floorH);
    const chunks=[];
    for (let x=column-1;x<=column+1;x++) {
      for (let y=floor-2;y<=floor+2;y++) {
        const record=this.world?.chunks.get(this.world.key(x,0,y));
        if (record?.lightGeometry?.length) chunks.push(record);
      }
    }
    if (this.dataTexture && chunks.length===this.chunks.length && chunks.every((chunk,i)=>chunk===this.chunks[i])) return;
    const {data,height,count}=packLightGeometry(chunks.flatMap((record)=>record.lightGeometry));
    this.dataTexture?.dispose();
    this.dataTexture=new THREE.DataTexture(data,ROW,height,THREE.RGBAFormat,THREE.FloatType);
    this.dataTexture.needsUpdate=true;
    this.trace.uniforms.tBoxes.value=this.dataTexture;
    this.trace.uniforms.uNodes.value=count;
    this.chunks=chunks;
    this._valid=false;
  }

  render(sceneRT,camera,state,orb) {
    const surface=this.surface, u=this.trace.uniforms, a=this.accumulate.uniforms, r=this.resolve.uniforms;
    const eye=surface.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    this.updateGeometry(eye);
    surface.tDepth.value=sceneRT.depthTexture;
    surface.uInvViewProj.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    surface.uViewProj.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    u.uSun.value.copy(state.dir.dir);
    u.uSunColor.value.copy(state.dir.color).multiplyScalar(state.dir.directionalIntensity);
    u.uSky.value.copy(state.fogGlow);
    u.uNight.value=state.night;
    u.uRadius.value=this.radius;
    u.uSamples.value=this.samples;
    u.uIntensity.value=this.intensity;
    u.uAO.value=this.aoStrength;
    u.uSequence.value=this._frame%32;
    if (orb?.intensity>.02) {
      orb.getWorldPosition(u.uOrbPosition.value);
      u.uOrbColor.value.copy(orb.color).multiplyScalar(Math.min(.9,orb.intensity*.042));
    } else {
      u.uOrbColor.value.setRGB(0,0,0);
    }

    const current=this._frame%2, prev=1-current;
    const target=this.capture[current], history=this.history[current];
    this.draw(this.trace,target);
    a.tCurrent.value=target.textures[0];
    a.tSurface.value=target.textures[1];
    a.tPrevSurface.value=this.capture[prev].textures[1];
    a.tHistory.value=this.history[prev].texture;
    const continuous=this._valid && eye.distanceToSquared(this._prevEye)<2.25
      && this._prevSun.dot(u.uSun.value)>.9996 && Math.abs(this._prevNight-state.night)<.08;
    a.uHistory.value=continuous? .86:0;
    this.draw(this.accumulate,history);
    r.tLight.value=history.texture;
    r.tSurface.value=target.textures[1];
    this.draw(this.resolve,this.rt);

    a.uPrevViewProj.value.copy(surface.uViewProj.value);
    a.uPrevInvViewProj.value.copy(surface.uInvViewProj.value);
    const { near, far }=camera;
    a.uDepthProjection.value.set((far+near)/(far-near),2*far*near/(far-near));
    this._prevEye.copy(eye);
    this._prevSun.copy(u.uSun.value);
    this._prevNight=state.night;
    this._valid=true;
    this._frame++;
  }

  draw(material,target) {
    this.mesh.material=material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene,this.camera);
  }

  get texture() { return this.rt.texture; }

  disposeTargets() {
    this.rt?.dispose();
    this.capture?.forEach(target=>target.dispose());
    this.history?.forEach(target=>target.dispose());
  }

  dispose() {
    this.disposeTargets();
    this.trace.dispose();
    this.resolve.dispose();
    this.accumulate.dispose();
    this.mesh.geometry.dispose();
    this.dataTexture?.dispose();
  }
}
