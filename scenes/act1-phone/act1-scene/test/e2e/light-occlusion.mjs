import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { launchTestBrowser, newPage, SCENE_ROOT } from '../_browser.mjs';

const out = path.join(SCENE_ROOT, '.tmp', 'light-occlusion.html');
const result = await build({
  stdin: {
    resolveDir: SCENE_ROOT,
    contents: `
      import * as THREE from 'three';
      import {GIPass} from './src/render/postfx/gi.js';
      const renderer=new THREE.WebGLRenderer();
      const size=120;
      renderer.setSize(size,size);
      document.body.appendChild(renderer.domElement);
      const scene=new THREE.Scene();
      const floor=new THREE.Mesh(new THREE.PlaneGeometry(12,12),new THREE.MeshBasicMaterial());
      floor.rotation.x=-Math.PI/2;
      scene.add(floor);
      const camera=new THREE.PerspectiveCamera(54,1,.07,120);
      camera.position.set(0,1.5,2.5);
      camera.lookAt(0,0,0);
      const sceneRT=new THREE.WebGLRenderTarget(size,size);
      sceneRT.depthTexture=new THREE.DepthTexture(size,size,THREE.UnsignedIntType);
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene,camera);
      const state={dir:{dir:new THREE.Vector3(0,1,0),color:new THREE.Color(),directionalIntensity:0},fogGlow:new THREE.Color(0),night:0};
      const gi=new GIPass(renderer);
      gi.resize(size,size);
      const capture=new THREE.WebGLRenderTarget(size,size);
      const display=new THREE.ShaderMaterial({
        uniforms:{image:{value:gi.texture}},
        vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader:'varying vec2 vUv;uniform sampler2D image;void main(){gl_FragColor=vec4(texture2D(image,vUv).rgb*4.,1.);}',
        depthWrite:false,depthTest:false,
      });
      const lamp=[0,2,-2,3,2,.1,0,1];
      const blockingWall=[0,2,-.8,4,2,.008,0,0];
      const solve=(geometry)=>{
        gi.world={key:(x,y,z)=>[x,y,z].join(','),chunks:new Map([['0,0,0',{lightGeometry:geometry}]])};
        gi.render(sceneRT,camera,state,null);
        gi.mesh.material=display;
        renderer.setRenderTarget(capture);
        renderer.render(gi.scene,gi.camera);
        const read=new Uint8Array(20*20*4);
        renderer.readRenderTargetPixels(capture,50,50,20,20,read);
        if (read[3] !== 255) throw Error('unreadable capture');
        let light=0;
        for(let i=0;i<read.length;i+=4)light+=read[i];
        return light/(400*255*4);
      };
      window.lightTest={
        open:solve([lamp]), blocked:solve([lamp,blockingWall]),
        opening:solve([lamp,[3,2,-.8,2.75,2,.008,0,0],[-3,2,-.8,2.75,2,.008,0,0]]),
      };
      gi.dispose();
      display.dispose();
      capture.dispose();
      sceneRT.dispose();
      renderer.dispose();
    `,
  },
  bundle: true, write: false, format: 'iife', logLevel: 'warning',
});
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, `<!doctype html><body><script>${result.outputFiles[0].text}</script>`);
const browser = await launchTestBrowser();
try {
  const { page, errors } = await newPage(browser, { width: 160, height: 160, label: 'occlusion' });
  await page.goto(pathToFileURL(out).href);
  const values = await page.evaluate(() => window.lightTest);
  console.log(JSON.stringify(values), JSON.stringify(errors));
  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [] });
  assert.ok(values.open > .008, 'lamp visible to the receiver even outside the raster scene');
  assert.ok(values.opening > .001 && values.opening < values.open, 'real opening passes a fraction of the illumination');
  assert.ok(values.blocked < .0001, 'opaque 16 mm wall blocks all indirect light from the emitter');
} finally {
  await browser.close();
}
