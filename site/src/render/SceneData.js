// Reads the compact 24-byte-per-point binaries produced by tools/prepare_scene.py.
// Layout: pos f32x3 | color u8x3 | logScale u8x3 | quat i8x4 | opacity u8 | seed u8

const STRIDE = 24;

export async function loadScene(url, onBytes) {
  const res = await fetch(url, {
    cache: "force-cache",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`无法载入粒子场景 ${url} (${res.status})`);
  const buf = await res.arrayBuffer();
  if (onBytes) onBytes(buf.byteLength);
  return decodeScene(buf);
}

export function decodeScene(buf) {
  const n = buf.byteLength / STRIDE;
  if (!Number.isInteger(n) || n < 1 || n > 300000)
    throw new Error(`粒子场景长度异常: ${buf.byteLength}`);

  const positions = new Float32Array(n * 3);
  const colors = new Uint8Array(n * 3);
  const scales = new Uint8Array(n * 3);
  const rots = new Int8Array(n * 4);
  const opacity = new Uint8Array(n);
  const seed = new Uint8Array(n);
  const dv = new DataView(buf);

  for (let i = 0, o = 0; i < n; i++, o += STRIDE) {
    positions[i * 3] = dv.getFloat32(o, true);
    positions[i * 3 + 1] = dv.getFloat32(o + 4, true);
    positions[i * 3 + 2] = dv.getFloat32(o + 8, true);
    if (
      ![positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]].every(
        Number.isFinite,
      )
    )
      throw new Error(`粒子坐标异常: ${i}`);
    colors[i * 3] = dv.getUint8(o + 12);
    colors[i * 3 + 1] = dv.getUint8(o + 13);
    colors[i * 3 + 2] = dv.getUint8(o + 14);
    scales[i * 3] = dv.getUint8(o + 15);
    scales[i * 3 + 1] = dv.getUint8(o + 16);
    scales[i * 3 + 2] = dv.getUint8(o + 17);
    rots[i * 4] = dv.getInt8(o + 18);
    rots[i * 4 + 1] = dv.getInt8(o + 19);
    rots[i * 4 + 2] = dv.getInt8(o + 20);
    rots[i * 4 + 3] = dv.getInt8(o + 21);
    opacity[i] = dv.getUint8(o + 22);
    seed[i] = dv.getUint8(o + 23);
  }

  return { count: n, positions, colors, scales, rots, opacity, seed };
}
