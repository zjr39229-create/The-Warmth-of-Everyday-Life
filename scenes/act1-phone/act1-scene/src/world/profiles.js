import * as THREE from 'three';

const placement = new THREE.Object3D();

export function placeProfile(ctx, mat, geometry, x, y, z, options = {}) {
  const { yaw = 0, pitch = 0, roll = 0, sx = 1, sy = 1, sz = 1 } = options;
  placement.position.set(x,y,z);
  placement.rotation.set(pitch,yaw,roll,'YXZ');
  placement.scale.set(sx,sy,sz);
  placement.updateMatrix();
  ctx.geo(mat, geometry, placement.matrix);
}

function indexed(positions, indices, normals) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  if (normals) geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  else geo.computeVertexNormals();
  return geo;
}

// A pressed or edge-banded panel. Radii are in metres so that a long desk
// catches the same narrow line of light as a single chair seat.
export function softPanel(width, height, depth, radius, bevel) {
  const r = Math.min(radius, width * .48, depth * .48);
  const b = Math.min(bevel, r * .85, height * .48);
  const pos = [], normals = [], indices = [];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const sections = [[b,-height/2,0,-1], [0,-height/2+b,1,0],
    [0,height/2-b,1,0], [b,height/2,0,1]];
  for (const [inset, y, horizontal, vertical] of sections) {
    corners.forEach(([sx, sz], corner) => {
      for (let step = 0; step <= 3; step++) {
        const theta = (corner + step / 3) * Math.PI / 2;
        const nx = Math.cos(theta), nz = Math.sin(theta);
        pos.push(sx * (width/2-r) + nx*(r-inset), y, sz*(depth/2-r) + nz*(r-inset));
        normals.push(horizontal*nx, vertical, horizontal*nz);
      }
    });
  }
  const ring = corners.length * 4;
  for (let i = 0; i < ring; i++) {
    const j = (i + 1) % ring;
    for (let k = 0; k < 3; k++) {
      const a = k * ring + i, c = k * ring + j;
      indices.push(a, a+ring, c, c, a+ring, c+ring);
    }
    if (i > 0 && i < ring-1) indices.push(0,i,j, 3*ring,3*ring+j,3*ring+i);
  }
  return indexed(pos, indices, normals);
}

// Cross section ordered from the underside up and back toward the axis.
export function turned(profile, sides = 24) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides);
}

// Both sides of a sheet get their own normals. This also makes back-facing
// curtain folds and blades cast shadows with ordinary single-sided materials.
function sheet(columns, rows, sample) {
  const pos = [], indices = [];
  for (const face of [1, -1]) {
    const offset = pos.length / 3;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        pos.push(...sample(i/columns, j/rows, face));
        if (i === columns || j === rows) continue;
        const a = offset + j*(columns+1)+i, b = a+1, c = a+columns+1, d = c+1;
        if (face > 0) indices.push(a,b,c, b,d,c);
        else indices.push(a,c,b, b,c,d);
      }
    }
  }
  return indexed(pos, indices);
}

export function gatheredCloth(width, height, folds, seed) {
  return sheet(folds*8, 5, (u, v, face) => {
    const phase = u*folds*Math.PI*2 + .28*Math.sin(4*u + seed)*(1-v);
    const hem = .042 + .024*Math.cos(phase) + .016*Math.sin(6*u + seed);
    const reach = (1-v)*(1-v);
    return [(u-.5)*width*(.79+.21*reach), hem + v*(height-hem),
      (.009+.073*(1-v*v))*Math.cos(phase) + .027*reach*Math.sin(7*u+seed) + face*.002];
  });
}

// Lanceolate leaf with a folded midrib, tapered tip and arched stem.
export const leafBlade = sheet(4, 7, (u, v, face) => {
  const width = .012 + .14*Math.pow(Math.sin(Math.PI*v), .9);
  const across = 2*u-1;
  return [across*width, v*.86 + .18*Math.sin(v*Math.PI),
    .58*v*v + Math.abs(across)*width*.45 + face*.0015];
});
