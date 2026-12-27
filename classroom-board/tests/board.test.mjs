import test from "node:test";
import assert from "node:assert/strict";
import { blankBoard, packBoard, unpackBoard, zoomAt } from "../src/boardDocument.js";
import { activePen, defaultPenSettings, inkLayers, strokeStyle } from "../src/penStyles.js";
import { boards } from "../src/boardThemes.js";

function lesson() {
  const ink = [{ x: -4.25, y: 6 }, { x: 2, y: 11 }];
  ink.pen = "Purple";
  const equation = { x: 15, y: 42, size: 30, latex: "x+1=y", original: [ink] };
  const answer = { x: 15, y: 160, size: 26, latex: "x=y-1" };
  return {
    slides: [[ink], [], [equation, answer]], slide: 2, view: { x: -7, y: 81, scale: 1.25 },
    theme: "Green", pen: "White", showGrid: false,
  };
}

test("zoom preserves the point under the cursor after panning and at both limits", () => {
  const before = lesson().view;
  for (const [factor, scale] of [[1.2, 1.5], [10, 4], [0.01, 0.25]]) {
    const after = zoomAt(before, factor, 245, 160);
    assert.equal(after.scale, scale);
    assert.ok(Math.abs((245 - after.x) / scale - (245 - before.x) / before.scale) < 1e-8);
    assert.ok(Math.abs((160 - after.y) / scale - (160 - before.y) / before.scale) < 1e-8);
    if (factor !== 1.2) assert.equal(zoomAt(after, factor, 5, 6), after);
  }
});

test("backups and database records preserve pen identity, original ink, answers and blank slides", () => {
  for (const board of [blankBoard(), lesson()]) {
    const data = packBoard(board);
    assert.deepEqual(unpackBoard(JSON.parse(JSON.stringify(data))), board);
    assert.deepEqual(unpackBoard(structuredClone(data)), board);
  }
});

test("reject other exports and malformed backups before replacing the open board", () => {
  for (const data of [null, {}, { format: "board-samples-v1", samples: [] }]) {
    assert.throws(() => unpackBoard(data), /Mini-Board/);
  }
  for (const modify of [
    b => { b.format = "mini-board-v2"; },
    b => { b.slide = 3; },
    b => { b.slides = []; },
    b => { b.view.scale = 0; },
    b => { b.view.x = Infinity; },
    b => { b.theme = "constructor"; },
    b => { b.pen = "yellow"; },
    b => { b.showGrid = "true"; },
    b => { b.slides[0][0].points = []; },
    b => { b.slides[0][0].pen = null; },
    b => { b.slides[0][0].penType = "constructor"; b.slides[0][0].width = 4; },
    b => { b.slides[0][0].penType = "Marker"; b.slides[0][0].width = 999; },
    b => { b.slides[0][0].penType = "Highlighter"; b.slides[0][0].pen = "Black"; b.slides[0][0].width = 20; },
    b => { b.penSettings = { ...defaultPenSettings, type: "other" }; },
    b => { b.penSettings = { ...defaultPenSettings, widths: { Classic: -1 } }; },
    b => { b.penSettings = { ...defaultPenSettings, highlight: "unknown" }; },
    b => { b.slides[2][0].original[0].points[0].x = NaN; },
    b => { b.slides[2][0].size = -1; },
    b => { b.slides[2][1].latex = {}; },
  ]) {
    const data = packBoard(lesson());
    modify(data);
    assert.throws(() => unpackBoard(data), /Mini-Board/);
  }
});

test("each pen keeps its style and annotations stay out of the reader", () => {
  const board = lesson();
  const [legacy] = board.slides[0];
  assert.deepEqual(strokeStyle(legacy, boards.White), { color: boards.White.ink.Purple, weight: 3 });
  const settings = { type: "Highlighter", widths: { Marker: 10, Highlighter: 24 }, highlight: "Yellow" };
  board.penSettings = settings;
  const ink = type => Object.assign([{ x: 10, y: 10 }, { x: 55, y: 10 }],
    activePen("Blue", { ...settings, type }));
  const marker = ink("Marker"), highlight = ink("Highlighter"), dashed = ink("Dashed");
  board.slides[0].push(marker, highlight, dashed);
  board.slides[2][0].original.push(marker);
  const packed = JSON.parse(JSON.stringify(packBoard(board)));
  assert.equal(packed.slides[0][2].pen, "Green"); // readable by earlier v1 boards
  assert.equal(packed.slides[0][2].highlight, "Yellow");
  const restored = unpackBoard(packed);
  assert.deepEqual(restored, board);
  const layers = inkLayers(restored.slides[0]);
  assert.deepEqual(layers.strokes, [legacy, marker, dashed]);
  assert.deepEqual(layers.highlights, [highlight]);
  assert.equal(highlight.pen, "Yellow");
  assert.equal(strokeStyle(highlight, boards.Green).opacity, 0.45);
  assert.equal(strokeStyle(marker, boards.Black, 1.5).weight, 15);
  assert.deepEqual(strokeStyle(dashed, boards.White, 2).dash, [18, 14]);
});
