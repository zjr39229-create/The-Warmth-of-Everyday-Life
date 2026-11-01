import * as THREE from 'three';

const quadVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const brightFrag = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = max(max(c.r, c.g), c.b);
  float k = smoothstep(uThreshold, uThreshold + 0.22, l);
  gl_FragColor = vec4(c * k, 1.0);
}
`;

const blurFrag = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
  sum += texture2D(tDiffuse, vUv + uDir * 1.3846).rgb * 0.316216;
  sum += texture2D(tDiffuse, vUv - uDir * 1.3846).rgb * 0.316216;
  sum += texture2D(tDiffuse, vUv + uDir * 3.2941).rgb * 0.070270;
  sum += texture2D(tDiffuse, vUv - uDir * 3.2941).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

const postFrag = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uRes;
uniform float uTime;
uniform float uAngle;
uniform float uFade;
uniform float uExposure;
uniform float uBloom;
uniform float uGrain;
uniform float uRadial;
uniform vec2 uRadialCenter;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float bayer4(vec2 p) {
  mat4 bm = mat4(
    0.0, 8.0, 2.0, 10.0,
    12.0, 4.0, 14.0, 6.0,
    3.0, 11.0, 1.0, 9.0,
    15.0, 7.0, 13.0, 5.0
  );
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  return bm[x][y] / 16.0;
}

void main() {
  vec2 uv = vUv;
  vec2 d = uv - 0.5;
  float rr = length(d);

  vec3 base = texture2D(tScene, uv).rgb;

  // off-axis radial smear: source colours are pulled along the lens radius
  if (uRadial > 0.01) {
    vec2 rc = uv - uRadialCenter;
    float dist = length(rc);
    vec2 dir = rc / max(dist, 1e-5);
    float amt = uRadial * 0.055 * smoothstep(0.02, 0.72, dist);
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    for (int i = 0; i < 8; i++) {
      float f = float(i) / 7.0;
      vec2 suv = uv - dir * amt * f;
      float w = 1.0 - f * 0.72;
      acc += texture2D(tScene, suv).rgb * w;
      wsum += w;
    }
    base = acc / wsum;
  }

  // radial chromatic pull grows as the fixed camera swings off the source axis
  float ca = (0.0005 + uAngle * 0.0028) * (0.35 + rr * 2.2);
  vec2 off = normalize(d + vec2(1e-6)) * ca;
  vec3 col = base;
  col.r = mix(base.r, texture2D(tScene, uv + off).r, 0.7);
  col.b = mix(base.b, texture2D(tScene, uv - off).b, 0.7);

  vec3 bloom = texture2D(tBloom, uv).rgb;
  col += bloom * vec3(1.0, 0.70, 0.46) * (uBloom + uAngle * 0.16);

  // warm film grade
  col = pow(max(col, 0.0), vec3(0.82, 0.88, 0.96));
  col *= uExposure;
  col *= vec3(1.055, 1.0, 0.93);
  col += vec3(0.03, 0.021, 0.012);
  // a warm paper floor keeps the empty grain gaps from reading as dead black
  col += vec3(0.014, 0.009, 0.005) * (0.55 + 0.45 * uv.y);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 1.07);
  col = (col - 0.5) * 1.045 + 0.5;

  // photocopied paper + ink grain
  float n = hash21(gl_FragCoord.xy * 1.31 + uTime * 41.0);
  float fiber = hash21(floor(uv * vec2(320.0, 210.0)) + 7.0);
  col += (n - 0.5) * uGrain;
  col *= 0.985 + fiber * 0.03;

  // a whisper of vignette and edge falloff
  float vig = smoothstep(0.92, 0.24, rr * 1.22);
  col *= mix(0.55, 1.0, vig);
  col *= 1.0 - 0.12 * smoothstep(0.35, 0.95, abs(d.y) * 2.0) * (1.0 - vig);

  // subtle dithering keeps large dark fields alive
  col += (bayer4(gl_FragCoord.xy) - 0.5) / 255.0;

  col *= uFade;

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    this.scale = 1.0;

    const opts = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      colorSpace: THREE.NoColorSpace,
    };
    this.rtScene = new THREE.WebGLRenderTarget(2, 2, opts);
    this.rtBright = new THREE.WebGLRenderTarget(2, 2, { ...opts, depthBuffer: false });
    this.rtBlur = new THREE.WebGLRenderTarget(2, 2, { ...opts, depthBuffer: false });

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene = new THREE.Scene();
    this.quad = new THREE.Mesh(this.quadGeo, null);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    this.brightMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 0.62 } },
      vertexShader: quadVert,
      fragmentShader: brightFrag,
      depthTest: false,
      depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: quadVert,
      fragmentShader: blurFrag,
      depthTest: false,
      depthWrite: false,
    });
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rtScene.texture },
        tBloom: { value: this.rtBright.texture },
        uRes: { value: new THREE.Vector2(1920, 1080) },
        uTime: { value: 0 },
        uAngle: { value: 0 },
        uFade: { value: 1 },
        uExposure: { value: 1.3 },
        uBloom: { value: 0.42 },
        uGrain: { value: 0.032 },
        uRadial: { value: 0 },
        uRadialCenter: { value: new THREE.Vector2(0.5, 0.5) },
      },
      vertexShader: quadVert,
      fragmentShader: postFrag,
      depthTest: false,
      depthWrite: false,
    });

    this.black = new THREE.Color(0x0b0806);
  }

  setSize(width, height, dpr) {
    const w = Math.max(2, Math.floor(width * dpr * this.scale));
    const h = Math.max(2, Math.floor(height * dpr * this.scale));
    this.rtScene.setSize(w, h);
    this.rtBright.setSize(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)));
    this.rtBlur.setSize(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)));
    this.postMat.uniforms.uRes.value.set(w, h);
    this.width = w;
    this.height = h;
  }

  setScale(scale, width, height, dpr) {
    this.scale = scale;
    this.setSize(width, height, dpr);
  }

  _blit(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(scene, camera, time, angle, radial = 0, radialCenter = null) {
    const r = this.renderer;
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);

    this.brightMat.uniforms.tDiffuse.value = this.rtScene.texture;
    this._blit(this.brightMat, this.rtBright);

    this.blurMat.uniforms.tDiffuse.value = this.rtBright.texture;
    this.blurMat.uniforms.uDir.value.set(1.4 / this.width, 0);
    this._blit(this.blurMat, this.rtBlur);

    this.blurMat.uniforms.tDiffuse.value = this.rtBlur.texture;
    this.blurMat.uniforms.uDir.value.set(0, 1.4 / this.height);
    this._blit(this.blurMat, this.rtBright);

    this.postMat.uniforms.uTime.value = time;
    this.postMat.uniforms.uAngle.value = angle;
    this.postMat.uniforms.uRadial.value = radial;
    if (radialCenter) this.postMat.uniforms.uRadialCenter.value.copy(radialCenter);
    this.postMat.uniforms.tScene.value = this.rtScene.texture;
    this.postMat.uniforms.tBloom.value = this.rtBright.texture;
    this._blit(this.postMat, null);
  }
}
