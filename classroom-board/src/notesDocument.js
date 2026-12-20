import { boards, inkColor } from "./boardThemes.js";

// Both the preview and PDF use page coordinates in points, measured from
// the top left. No viewport, selection highlight or toolbar enters a page.
const MARGIN = 28;
const TOP = 65;

export function pageSize(portrait) {
  return portrait ? [595, 842] : [842, 595];
}

export function pageList(lesson, all, graph) {
  const slides = all ? lesson.slides.map((_, index) => index) : [lesson.slide];
  return graph ? [...slides, "graph"] : slides;
}

export function fitBounds(box, width, height) {
  const w = box.right - box.left, h = box.bottom - box.top;
  const scale = Math.min(1.5, (width - 2 * MARGIN) / Math.max(1, w),
    (height - TOP - MARGIN) / Math.max(1, h));
  return {
    scale,
    x: (width - w * scale) / 2 - box.left * scale,
    y: TOP + (height - TOP - MARGIN - h * scale) / 2 - box.top * scale,
  };
}

function canvas(width, height) {
  const element = document.createElement("canvas");
  element.width = Math.max(1, Math.ceil(width));
  element.height = Math.max(1, Math.ceil(height));
  return element;
}

function header(width, title, color, label) {
  const image = canvas(width * 3, 102);
  const ctx = image.getContext("2d");
  ctx.scale(3, 3);
  ctx.fillStyle = color;
  const family = getComputedStyle(document.body).fontFamily;
  ctx.font = "600 16px " + family;
  ctx.fillText(title, 0, 22, width - 118);
  ctx.textAlign = "right";
  ctx.font = "12px " + family;
  ctx.fillText(label, width, 22);
  return { image, x: MARGIN, y: 11, width, height: 34 };
}

function formula(latex, size, color) {
  if (!window.MathJax?.tex2svg) throw new Error("Reopen the board to load the local equation renderer.");
  const svg = window.MathJax.tex2svg(latex).querySelector("svg");
  if (!svg) throw new Error("An equation could not be rendered. Check the slide and try again.");
  const { width, height } = svg.viewBox.baseVal;
  svg.style.color = color;
  return { svg, width: width * size / 1000, height: height * size / 1000 };
}

async function renderFormula({ svg, width, height }) {
  // Rasterize just the glyphs at print resolution. MathJax's local SVG
  // contains the glyph definitions, so this requires no external fonts.
  const resolution = Math.min(4, 4096 / width, 4096 / height);
  const image = canvas(width * resolution, height * resolution);
  svg.setAttribute("width", image.width);
  svg.setAttribute("height", image.height);
  const xml = new XMLSerializer().serializeToString(svg);
  const src = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    image.getContext("2d").drawImage(img, 0, 0);
    return image;
  } finally {
    URL.revokeObjectURL(src);
  }
}

function slideObjects(items, theme) {
  const objects = [];
  for (const item of items) {
    if (Array.isArray(item)) {
      objects.push({ points: item, color: inkColor(theme, item.pen) });
    } else {
      let y = item.y;
      for (const line of item.latex.split("\n").filter(l => l.trim())) {
        const math = formula(line, item.size, inkColor(theme));
        objects.push({ ...math, x: item.x, y });
        y += Math.max(math.height, item.size * 1.2) + 4;
      }
    }
  }
  return objects;
}

function graphObjects(graph, theme) {
  const labels = slideObjects([{ x: 0, y: 0, latex: graph.latex, size: 21 }], theme);
  const last = labels[labels.length - 1];
  const width = 500;
  return [...labels, { image: graph.image, x: 0, y: last ? last.y + last.height + 16 : 0,
    width, height: width * graph.image.height / graph.image.width }];
}

function bounds(objects) {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  function include(x, y) {
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
  }
  for (const object of objects) {
    if (object.points) {
      for (const point of object.points) include(point.x, point.y);
    } else {
      include(object.x, object.y);
      include(object.x + object.width, object.y + object.height);
    }
  }
  if (!objects.length) include(0, 0);
  return box;
}

export async function layoutPage(lesson, options, index, graph) {
  const [width, height] = pageSize(options.portrait);
  const theme = boards[options.original ? lesson.theme : "White"];
  const label = index === "graph" ? "Graph" : "Slide " + (index + 1);
  const objects = index === "graph" ? graphObjects(graph, theme) : slideObjects(lesson.slides[index], theme);
  const { scale, x, y } = fitBounds(bounds(objects), width, height);
  const lines = [], images = [header(width - 2 * MARGIN, options.title, inkColor(theme), label)];
  const line = (x1, y1, x2, y2, color, weight) =>
    lines.push({ points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], color, weight });
  line(MARGIN, 48, width - MARGIN, 48, theme.major, 1);
  if (options.grid && index !== "graph") {
    const step = Math.max(12, 38 * scale);
    for (let i = 0; MARGIN + i * step <= width - MARGIN; i++) {
      const col = MARGIN + i * step;
      line(col, TOP, col, height - MARGIN, i % 5 ? theme.grid : theme.major, 0.55);
    }
    for (let i = 0; TOP + i * step <= height - MARGIN; i++) {
      const row = TOP + i * step;
      line(MARGIN, row, width - MARGIN, row, i % 5 ? theme.grid : theme.major, 0.55);
    }
  }
  for (const object of objects) {
    if (object.points) {
      lines.push({ color: object.color, weight: Math.max(0.45, scale * 3),
        points: object.points.map(p => ({ x: x + scale * p.x, y: y + scale * p.y })) });
    } else {
      const size = { width: object.width * scale, height: object.height * scale };
      const image = object.image ?? await renderFormula({ svg: object.svg, ...size });
      images.push({ image, x: x + scale * object.x, y: y + scale * object.y, ...size });
    }
  }
  return { width, height, background: theme.background, lines, images };
}

export function paintPreview(element, layout) {
  const { width, height, background, lines, images } = layout;
  element.width = width * 2;
  element.height = height * 2;
  const ctx = element.getContext("2d");
  ctx.scale(2, 2);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const { color, weight, points } of lines) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.moveTo(points[0].x, points[0].y);
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  for (const item of images) ctx.drawImage(item.image, item.x, item.y, item.width, item.height);
}
