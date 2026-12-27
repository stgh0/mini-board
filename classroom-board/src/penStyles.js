import { boards, inkColor } from "./boardThemes.js";

// Widths are in board coordinates, just like the saved points.
export const penTypes = {
  Classic: { min: 1, width: 3, max: 8 },
  Marker: { min: 4, width: 8, max: 16 },
  Highlighter: { min: 8, width: 20, max: 32 },
  Dashed: { min: 1, width: 3, max: 8 },
};
export const defaultPenSettings = { type: "Classic", widths: {}, highlight: "Yellow" };

const highlights = {
  Yellow: "#ffcd00", Blue: "#229cff", Pink: "#ff5098", Green: "#31d16e", Purple: "#a56cf6",
};
const darkHighlights = {
  Yellow: "#ffe85b", Blue: "#65c9ff", Pink: "#ff86c7", Green: "#87f5a8", Purple: "#dbb6ff",
};

export function palette(board, type) {
  if (type !== "Highlighter") return board.ink;
  return board === boards.White ? highlights : darkHighlights;
}

export function activePen(pen, { type, widths, highlight }) {
  return {
    pen: type === "Highlighter" ? highlight : pen,
    penType: type,
    width: widths[type] ?? penTypes[type].width,
  };
}

// Legacy strokes have only a color. Keep the original round 3-unit line.
export function strokeStyle({ pen, penType = "Classic", width = penTypes[penType].width }, board, scale = 1) {
  const weight = width * scale;
  if (penType === "Highlighter") {
    return { color: palette(board, penType)[pen], weight, opacity: 0.45 };
  }
  const style = { color: inkColor(board, pen), weight };
  if (penType === "Dashed") {
    style.dash = [(6 + width) * scale, (4 + width) * scale];
  }
  return style;
}

// Annotations sit under the writing and are never sent to the math reader.
export function inkLayers(items) {
  const highlights = [], strokes = [], equations = [];
  for (const item of items) {
    if (!Array.isArray(item)) equations.push(item);
    else if (item.penType === "Highlighter") highlights.push(item);
    else strokes.push(item);
  }
  return { highlights, strokes, equations };
}

export function drawLine(ctx, points, { color, weight, opacity, dash }) {
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.lineCap = ctx.lineJoin = "round";
  if (opacity) ctx.globalAlpha = opacity;
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  // The initial zero-length segment also paints a dot for a single tap.
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  if (dash) ctx.setLineDash([]);
  if (opacity) ctx.globalAlpha = 1;
}
