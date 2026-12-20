import { boards } from "./boardThemes.js";

export const START_VIEW = { scale: 0.85, x: 0, y: 0 };
export const BOARD_FORMAT = "mini-board-v1";

export function blankBoard() {
  return { slides: [[]], slide: 0, theme: "White", pen: "Black", showGrid: true, view: START_VIEW };
}

// The canvas attaches the pen to an array. JSON omits named properties on
// arrays, so make the pen explicit for both visible and replaced strokes.
function packStroke(points) {
  return { pen: points.pen, points };
}

export function packSlide(items) {
  return items.map(item => Array.isArray(item) ? packStroke(item)
    : { ...item, original: item.original?.map(packStroke) });
}

export function packBoard(board) {
  return { ...board, format: BOARD_FORMAT, slides: board.slides.map(packSlide) };
}

function check(ok) {
  if (!ok) throw new Error("This file is not a valid Mini-Board backup.");
}

const pens = new Set(Object.values(boards).flatMap(board => Object.keys(board.ink)));

function position(point) {
  check(Number.isFinite(point?.x) && Number.isFinite(point.y)
    && Math.abs(point.x) < 1e8 && Math.abs(point.y) < 1e8);
  return { x: point.x, y: point.y };
}

function unpackStroke(stroke) {
  check(pens.has(stroke?.pen) && Array.isArray(stroke.points) && stroke.points.length);
  const points = stroke.points.map(position);
  points.pen = stroke.pen;
  return points;
}

function unpackSlide(items) {
  check(Array.isArray(items));
  return items.map(item => {
    if (item?.points !== undefined) return unpackStroke(item);
    check(typeof item?.latex === "string" && item.latex.trim()
      && Number.isFinite(item.size) && item.size > 0 && item.size <= 56);
    const equation = { ...position(item), latex: item.latex, size: item.size };
    if (item.original !== undefined) {
      check(Array.isArray(item.original));
      equation.original = item.original.map(unpackStroke);
    }
    return equation;
  });
}

export function unpackBoard(data) {
  check(data?.format === BOARD_FORMAT);
  const { slides, slide, theme, pen, showGrid, view } = data;
  check(Array.isArray(slides) && Number.isInteger(slide) && slide >= 0 && slide < slides.length);
  check(Object.keys(boards).includes(theme) && pens.has(pen) && typeof showGrid === "boolean");
  check(Number.isFinite(view?.scale) && view.scale >= 0.25 && view.scale <= 4);
  return { slides: slides.map(unpackSlide), slide, theme, pen, showGrid,
    view: { ...position(view), scale: view.scale } };
}
