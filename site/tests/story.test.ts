import { test } from "node:test";
import { strict as assert } from "node:assert";
import { canSend, nextStage, regionAt } from "../src/app/story.ts";

test("story completes in order and stays complete", () => {
  let stage = "corridor";
  for (const expected of [
    "blackout",
    "market",
    "ending",
    "complete",
    "complete",
  ]) {
    stage = nextStage(stage);
    assert.equal(stage, expected);
  }
});
test("Chinese composition and empty messages cannot submit", () => {
  assert.equal(canSend("好", true), false);
  assert.equal(canSend("  ", false), false);
  assert.equal(canSend("好，走吧", false), true);
});
test("center separates observation regions", () => {
  assert.equal(regionAt(0), null);
  assert.equal(regionAt(-0.1), "stall");
  assert.equal(regionAt(0.1), "street");
});
