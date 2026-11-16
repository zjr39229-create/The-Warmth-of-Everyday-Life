import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { decodeScene } from "../src/render/SceneData.js";

test("rejects truncated, empty and nonfinite scene data", () => {
  for (const size of [0, 23, 25])
    assert.throws(() => decodeScene(new ArrayBuffer(size)));
  const buffer = new ArrayBuffer(24);
  new DataView(buffer).setFloat32(0, NaN, true);
  assert.throws(() => decodeScene(buffer));
});
test("bundled scene matches its documented point format", () => {
  const bytes = readFileSync(
    new URL("../public/assets/scenes/changsha_taiping.bin", import.meta.url),
  );
  const scene = decodeScene(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
  assert.equal(scene.count, 300000);
  assert.equal(scene.positions.length, scene.count * 3);
  assert.ok(scene.colors.some((value: number) => value > 0));
});
