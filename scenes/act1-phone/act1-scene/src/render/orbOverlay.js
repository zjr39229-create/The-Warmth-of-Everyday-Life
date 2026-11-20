import { Color, Vector3 } from 'three';

export class OrbOverlay {
  constructor({ enabled = true } = {}) {
    this.enabled = enabled;
    this.name = 'orbOverlay';
    this.position = new Vector3();
    this.view = new Vector3();
    this.ndc = new Vector3();
    this.coreColor = new Color();
    this.visible = false;
    this.occluded = false;
    this.intensity = 0;
    this.coreWorld = 0.125;
    this.projection = { ndcX: 0, ndcY: 0, ndcZ: 0, dist: 0 };
    this.stats = { draws: 0, skipped: 0, occluded: 0, occludedFrames: 0 };
  }

  setOrb(x, y, z, intensity, visible) {
    this.position.set(x, y, z);
    this.intensity = intensity;
    this.visible = visible;
  }

  setOccluded(occluded) { this.occluded = occluded; }

  project(camera) {
    camera.updateMatrixWorld();
    this.view.copy(this.position).applyMatrix4(camera.matrixWorldInverse);
    this.ndc.copy(this.view).applyMatrix4(camera.projectionMatrix);
    this.projection.ndcX = this.ndc.x;
    this.projection.ndcY = this.ndc.y;
    this.projection.ndcZ = this.ndc.z;
    this.projection.dist = -this.view.z;
    return this.projection;
  }

  snapshot() {
    return { enabled: this.enabled, name: this.name, visible: this.visible,
      occluded: this.occluded, intensity: +this.intensity.toFixed(3), stats: { ...this.stats } };
  }
}
