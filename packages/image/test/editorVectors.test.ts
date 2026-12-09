/**
 * The shared `stapel.image-edit` vectors, run verbatim. The JSON files in
 * `fixtures/image-edit/` are byte copies of the Kotlin twin's
 * `stapel-kmp/substrate/stapel-image/src/commonTest/resources/image-edit/`, so
 * an edit written by either platform reads, transforms and sizes the same here.
 */
import { describe, expect, it } from "vitest";
import geometry from "./fixtures/image-edit/geometry.json";
import transforms from "./fixtures/image-edit/transforms.json";
import formatRead from "./fixtures/image-edit/format-read.json";
import renderVectors from "./fixtures/image-edit/render.json";
import {
  applyMatrix,
  arrowHead,
  clampCrop,
  cropHandleAt,
  decodeImageEdit,
  encodeImageEdit,
  exportPlan,
  FULL_HD_POLICY,
  fontSizeFor,
  grabRadius,
  imageEditFromJson,
  imageEditToJson,
  invertMatrix,
  isMeaningful,
  lineWidthFor,
  mirroredHorizontally,
  mirroredVertically,
  outlineColorFor,
  pictureToOutput,
  rotatedClockwise,
  rotatedCounterClockwise,
  scaleFactor,
  sourceToFrame,
  textBaselines,
  textBlockHeight,
  textOutlineWidth,
} from "../src/editor/index.js";
import type { CropHandle, EditShape, EditThickness, ImageEdit, TextShape } from "../src/editor/index.js";

const EPS = 0.01;

function near(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(EPS);
}

/** A shape read from a vector (through the reader, which is what a port must do). */
function readShape(json: unknown): EditShape | null {
  const edit = imageEditFromJson({
    format: "stapel.image-edit",
    version: 1,
    source: { width: 100000, height: 100000 },
    shapes: [json],
  });
  return edit.shapes[0] ?? null;
}

/** JSON values compared as values (numbers by value: 6 equals 6.0). */
function roundTrip(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

describe("geometry.json", () => {
  it("scaleFactor", () => {
    for (const v of geometry.scaleFactor) near(scaleFactor(v.frame), v.expect);
  });

  it("lineWidth and fontSize", () => {
    for (const v of geometry.lineWidth) {
      expect(lineWidthFor(v.thickness as EditThickness, v.frame), JSON.stringify(v)).toBe(v.expect);
    }
    for (const v of geometry.fontSize) {
      expect(fontSizeFor(v.thickness as EditThickness, v.frame), JSON.stringify(v)).toBe(v.expect);
    }
  });

  it("arrowHead", () => {
    for (const v of geometry.arrowHead) {
      const head = arrowHead(v.from, v.to, v.width);
      if (v.expect === null) {
        expect(head).toBeNull();
        continue;
      }
      expect(head).not.toBeNull();
      if (head === null) continue;
      near(head.left.x, v.expect.left.x);
      near(head.left.y, v.expect.left.y);
      near(head.right.x, v.expect.right.x);
      near(head.right.y, v.expect.right.y);
      near(head.length, v.expect.length);
    }
  });

  it("outline", () => {
    for (const v of geometry.outline) expect(outlineColorFor(v.color), v.color).toBe(v.expect);
  });

  it("meaningful", () => {
    for (const v of geometry.meaningful) {
      const shape = readShape(v.shape);
      // The reader drops what is not meaningful; a kept shape is judged directly.
      expect(shape !== null && isMeaningful(shape), JSON.stringify(v.shape)).toBe(v.expect);
    }
  });

  it("text baselines, block height, outline width", () => {
    for (const v of geometry.text) {
      const shape = readShape(v.shape) as TextShape;
      expect(shape.type).toBe("text");
      const baselines = textBaselines(shape);
      expect(baselines).toHaveLength(v.baselines.length);
      baselines.forEach((b, i) => near(b, v.baselines[i] as number));
      near(textBlockHeight(shape), v.blockHeight);
      near(textOutlineWidth(shape.size), v.outlineWidth);
    }
  });

  it("clampCrop", () => {
    for (const v of geometry.clampCrop) {
      const r = clampCrop(v.rect, v.frame);
      near(r.x, v.expect.x);
      near(r.y, v.expect.y);
      near(r.width, v.expect.width);
      near(r.height, v.expect.height);
    }
  });

  it("cropHandleAt", () => {
    for (const v of geometry.cropHandleAt) {
      expect(cropHandleAt(v.point, v.rect, v.radius), JSON.stringify(v)).toBe(v.expect as CropHandle | null);
    }
  });

  it("grabRadius", () => {
    for (const v of geometry.grabRadius) near(grabRadius(v.density, v.pixelsPerFramePixel), v.expect);
  });
});

describe("transforms.json", () => {
  const ops: Record<string, (e: ImageEdit) => ImageEdit> = {
    cw: rotatedClockwise,
    ccw: rotatedCounterClockwise,
    mirrorH: mirroredHorizontally,
    mirrorV: mirroredVertically,
  };

  for (const v of transforms.edits) {
    it(`edit: ${v.name}`, () => {
      let edit = imageEditFromJson(v.input);
      for (const op of v.ops) {
        const f = ops[op];
        expect(f, op).toBeDefined();
        if (f !== undefined) edit = f(edit);
      }
      expect(roundTrip(imageEditToJson(edit))).toEqual(roundTrip(v.expect));
    });
  }

  it("sourceToFrame", () => {
    for (const v of transforms.sourceToFrame) {
      const edit = imageEditFromJson({
        format: "stapel.image-edit",
        version: 1,
        source: v.source,
        quarterTurns: v.quarterTurns,
        mirrored: v.mirrored,
      });
      const p = applyMatrix(sourceToFrame(edit), v.point);
      near(p.x, v.expect.x);
      near(p.y, v.expect.y);
    }
  });
});

describe("format-read.json", () => {
  for (const v of formatRead.cases) {
    it(v.name, () => {
      const text = JSON.stringify(v.input);
      if (v.expect === "error") {
        expect(() => decodeImageEdit(text)).toThrow();
        return;
      }
      const edit = decodeImageEdit(text);
      expect(roundTrip(imageEditToJson(edit))).toEqual(roundTrip(v.expect));
      // The canonical output is a fixed point of read + write.
      const once = encodeImageEdit(edit);
      expect(encodeImageEdit(decodeImageEdit(once))).toBe(once);
    });
  }

  it("writes keys in the canonical order", () => {
    const first = formatRead.cases[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    const written = imageEditToJson(decodeImageEdit(JSON.stringify(first.input)));
    expect(Object.keys(written)).toEqual([
      "format",
      "version",
      "source",
      "quarterTurns",
      "mirrored",
      "crop",
      "shapes",
    ]);
  });
});

/**
 * render.json, the part that is math: the output size under the 1920 x 1080
 * policy at the 2048 working resolution, and — for every probe that names a
 * quadrant of the picture rather than a mark — that the output pixel maps back
 * to that quadrant of the upright source. Mark pixels and text ink need a real
 * canvas; the headless-Chromium check runs the same file for those.
 */
describe("render.json (plan)", () => {
  for (const v of renderVectors.cases) {
    it(v.name, () => {
      const edit = imageEditFromJson(v.edit);
      const plan = exportPlan(edit, FULL_HD_POLICY);
      expect(plan.output).toEqual(v.output);
      const src = renderVectors.sources[v.source as "small" | "large"];
      const back = invertMatrix(pictureToOutput(edit.source, edit.source, plan));
      for (const probe of v.probes) {
        const q = src.quadrants.indexOf(probe.color);
        if (q < 0) continue;
        const s = applyMatrix(back, { x: probe.x + 0.5, y: probe.y + 0.5 });
        const quadrant = (s.y < src.height / 2 ? 0 : 2) + (s.x < src.width / 2 ? 0 : 1);
        expect(quadrant, `${probe.why} at ${String(probe.x)},${String(probe.y)}`).toBe(q);
      }
    });
  }
});
