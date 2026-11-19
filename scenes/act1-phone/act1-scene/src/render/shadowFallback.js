import * as THREE from 'three';

export function createShadowFallback(renderer) {
  const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  depthTexture.compareFunction = THREE.AlwaysCompare;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;
  const target = new THREE.WebGLRenderTarget(1, 1, { depthTexture });
  renderer.initRenderTarget?.(target);
  return target;
}
