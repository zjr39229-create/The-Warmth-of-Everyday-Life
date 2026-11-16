import * as THREE from "three";
import { ParticleField } from "./ParticleField.js";
import { loadScene } from "./SceneData.js";
import { config } from "../config";
import type { FocusState } from "../app/story";

export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(44, 1, 0.04, 720);
  private corridor = new THREE.Group();
  private field = new ParticleField();
  private disposed = false;
  ready = false;
  private loading?: Promise<void>;
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.camera.position.set(0, 0, 0.001);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x545866, 3));
    const material = new THREE.MeshStandardMaterial({
      color: 0xdadce0,
      roughness: 1,
    });
    for (let i = 0; i < 8; i++) {
      for (const x of [-3, 3]) {
        const pillar = new THREE.Mesh(
          new THREE.BoxGeometry(0.35, 5, 0.6),
          material,
        );
        pillar.position.set(x, 0, -3 - i * 4);
        this.corridor.add(pillar);
      }
    }
    const floor = new THREE.Mesh(new THREE.BoxGeometry(7, 0.2, 40), material);
    floor.position.set(0, -2.3, -18);
    this.corridor.add(floor);
    this.scene.add(this.corridor, ...this.field.meshes);
    this.resize();
  }
  load(): Promise<void> {
    if (this.ready) return Promise.resolve();
    if (this.loading) return this.loading;
    this.loading = loadScene(config.scene, undefined)
      .then((data) => {
        if (this.disposed) return;
        this.field.setScene(data);
        this.field.setQuality(0.65);
        this.ready = true;
      })
      .finally(() => {
        this.loading = undefined;
      });
    return this.loading;
  }
  render(
    market: boolean,
    yaw: number,
    pitch: number,
    focus: FocusState,
    dt: number,
    time: number,
    reduced: boolean,
    sceneTime: number,
  ): void {
    this.corridor.visible = !market;
    this.field.mesh.visible = market && this.ready;
    this.field.meshB.visible = false;
    this.renderer.setClearColor(market ? 0x170e09 : 0x9a9da6);
    const reveal = reduced ? 1 : Math.min(1, sceneTime / 2);
    this.camera.rotation.set(
      market ? pitch - 0.18 * (1 - reveal) : 0,
      market ? yaw : 0,
      0,
      "YXZ",
    );
    this.field.setFade(market ? reveal : 1);
    this.camera.position.z = market || reduced ? 0.001 : -((time * 0.25) % 2);
    this.field.update(dt, this.camera, time);
    this.field.uniforms.uIdle.value = reduced ? 0 : 0.025;
    this.field.uniforms.uFocusYaw.value = yaw;
    this.field.uniforms.uFocusStrength.value = focus.id ? focus.strength : 0;
    this.renderer.render(this.scene, this.camera);
  }
  resize(): void {
    const width = innerWidth,
      height = innerHeight;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.field.setPixelRatio(this.renderer.getPixelRatio(), width, height);
  }
  dispose(): void {
    this.disposed = true;
    this.field.geo.dispose();
    this.field.materialA.dispose();
    this.field.materialB.dispose();
    const materials = new Set<THREE.Material>();
    this.corridor.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        materials.add(object.material as THREE.Material);
      }
    });
    materials.forEach((material) => material.dispose());
    this.renderer.dispose();
  }
}
