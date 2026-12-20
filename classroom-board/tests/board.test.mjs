import test from "node:test";
import assert from "node:assert/strict";
import { blankBoard, packBoard, unpackBoard } from "../src/boardDocument.js";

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
    b => { b.slides[2][0].original[0].points[0].x = NaN; },
    b => { b.slides[2][0].size = -1; },
    b => { b.slides[2][1].latex = {}; },
  ]) {
    const data = packBoard(lesson());
    modify(data);
    assert.throws(() => unpackBoard(data), /Mini-Board/);
  }
});
