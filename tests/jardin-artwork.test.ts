import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import manifest from "../packages/ui/artwork-manifest.json";

test("all responsive Jardin artwork together stays within the painting area limits", () => {
  const [width, height] = manifest.sourceSize;
  const visible = new Set<number>();
  const opaque = new Set<number>();
  assert.equal(manifest.assets.length, 12);
  for (const asset of manifest.assets) {
    const [left, top, right, bottom] = asset.sourceRect;
    assert.ok(left >= 0 && right <= width && top >= 0 && bottom <= height && left < right && top < bottom);
    assert.ok(asset.maximumPaintingOpacity > 0 && asset.maximumPaintingOpacity <= 1);
    const file = readFileSync(path.join(process.cwd(), "public/brand/jardin", asset.file));
    assert.equal(file.toString("ascii", 8, 12), "WEBP");
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      visible.add(y * width + x);
      if (asset.maximumPaintingOpacity > .70) opaque.add(y * width + x);
    }
  }
  assert.ok(visible.size / (width * height) <= manifest.maximumVisibleFraction);
  assert.ok(opaque.size / (width * height) <= manifest.maximumOpaqueFraction);
});
