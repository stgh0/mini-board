import { boards } from "./boardThemes.js";
import { defaultPenSettings, palette, penTypes } from "./penStyles.js";

export const START_VIEW = { scale: 0.85, x: 0, y: 0 };
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;
export const BOARD_FORMAT = "mini-board-v1";

// Keep the same board point under the canvas-relative anchor, even at the limits.
export function zoomAt(view, factor, x, y) {
  const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.scale * factor));
  if (scale === view.scale) return view;
  const ratio = scale / view.scale;
  return { scale, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio };
}

export function blankBoard() {
  return { slides: [[]], slide: 0, theme: "White", pen: "Black", penSettings: defaultPenSettings,
    showGrid: true, view: START_VIEW };
}

// The canvas attaches the pen to an array. JSON omits named properties on
// arrays, so make the pen explicit for both visible and replaced strokes.
function packStroke(points) {
  const { pen, penType, width } = points;
  // Earlier v1 readers reject unknown colors. Give them a visible fallback
  // for the two new shades and retain the real color for this version.
  if (penType === "Highlighter" && (pen === "Yellow" || pen === "Pink")) {
    return { pen: pen === "Yellow" ? "Green" : "Red", highlight: pen, penType, width, points };
  }
  return penType === undefined ? { pen, points } : { pen, penType, width, points };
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
const types = new Set(Object.keys(penTypes));
const highlights = new Set(Object.keys(palette(boards.White, "Highlighter")));

function checkWidth(type, width) {
  check(types.has(type) && Number.isInteger(width) &&
    width >= penTypes[type].min && width <= penTypes[type].max);
}

function unpackPenSettings(settings) {
  const { type, widths, highlight } = settings ?? {};
  check(types.has(type) && highlights.has(highlight) &&
    widths && typeof widths === "object" && !Array.isArray(widths));
  for (const [key, value] of Object.entries(widths)) checkWidth(key, value);
  return { type, widths: { ...widths }, highlight };
}

function position(point) {
  check(Number.isFinite(point?.x) && Number.isFinite(point.y)
    && Math.abs(point.x) < 1e8 && Math.abs(point.y) < 1e8);
  return { x: point.x, y: point.y };
}

function unpackStroke(stroke) {
  check(Array.isArray(stroke?.points) && stroke.points.length);
  const highlighter = stroke.penType === "Highlighter";
  const color = highlighter ? stroke.highlight ?? stroke.pen : stroke.pen;
  check((highlighter ? highlights : pens).has(color));
  if (stroke.highlight !== undefined) check(highlighter && pens.has(stroke.pen));
  const points = stroke.points.map(position);
  points.pen = color;
  if (stroke.penType !== undefined || stroke.width !== undefined) {
    checkWidth(stroke.penType, stroke.width);
    points.penType = stroke.penType;
    points.width = stroke.width;
  }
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
  check(Number.isFinite(view?.scale) && view.scale >= MIN_ZOOM && view.scale <= MAX_ZOOM);
  const board = { slides: slides.map(unpackSlide), slide, theme, pen, showGrid,
    view: { ...position(view), scale: view.scale } };
  if (data.penSettings !== undefined) board.penSettings = unpackPenSettings(data.penSettings);
  return board;
}
