// Mirrors split_lines, featurize and the CTC decoder in ink-server/inkmodel.py.
const f32 = Math.fround;

export function splitLines(strokes) {
  const boxes = [];
  strokes.forEach((stroke, index) => {
    if (!stroke.length) return;
    let top = Infinity, bottom = -Infinity;
    for (const [, y] of stroke) {
      top = Math.min(top, f32(y));
      bottom = Math.max(bottom, f32(y));
    }
    boxes.push({ top, bottom, index });
  });
  if (!boxes.length) return [];
  const heights = boxes.map(b => b.bottom - b.top).sort((a, b) => a - b);
  const pos = (heights.length - 1) * 0.75;
  const lower = heights[Math.floor(pos)], upper = heights[Math.ceil(pos)];
  const slack = 0.4 * (lower + (pos % 1) * (upper - lower));
  const lines = [];
  let end = -Infinity;
  for (const box of boxes.sort((a, b) => a.top - b.top)) {
    if (box.top > end + slack) lines.push([]);
    end = Math.max(end, box.bottom);
    lines[lines.length - 1].push(box.index);
  }
  return lines.map(row => row.sort((a, b) => a - b).map(i => strokes[i]));
}

export function features(strokes) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const stroke of strokes) {
    for (const [x, y] of stroke) {
      left = Math.min(left, f32(x));
      right = Math.max(right, f32(x));
      top = Math.min(top, f32(y));
      bottom = Math.max(bottom, f32(y));
    }
  }
  const scale = f32(Math.max(f32(bottom - top), f32(right - left) / 20, 1e-3));
  const paths = strokes.map(stroke => {
    const points = stroke.map(([x, y]) => [f32(f32(f32(x) - left) / scale), f32(f32(f32(y) - top) / scale)]);
    const distances = [0];
    for (let i = 1; i < points.length; i++) {
      const dx = f32(points[i][0] - points[i - 1][0]);
      const dy = f32(points[i][1] - points[i - 1][1]);
      distances.push(f32(distances[i - 1] + f32(Math.hypot(dx, dy))));
    }
    return { points, distances, length: distances[distances.length - 1] };
  });
  if (paths.reduce((n, p) => n + (p.length ? 2 : 1), 0) > 768) throw new Error("Too many strokes.");
  let step = 0.015;
  const count = path => path.length ? Math.max(2, Math.ceil(path.length / step) + 1) : 1;
  const frames = () => paths.reduce((sum, path) => sum + count(path), 0);
  while (frames() > 768) step *= 1.15;
  const output = new Float32Array(frames() * 6);
  let offset = 0;
  for (const path of paths) {
    const { points, distances, length } = path;
    const n = count(path);
    let segment = 0, prevX, prevY;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : (i * length) / (n - 1);
      while (segment + 1 < points.length && distances[segment + 1] <= t) segment++;
      const [x0, y0] = points[segment], next = points[segment + 1];
      const ratio = next ? (t - distances[segment]) / (distances[segment + 1] - distances[segment]) : 0;
      const x = next ? x0 + ratio * (next[0] - x0) : x0;
      const y = next ? y0 + ratio * (next[1] - y0) : y0;
      output.set([x / 10, y, i ? (x - prevX) / step : 0, i ? (y - prevY) / step : 0,
        Number(i === 0), Number(i === n - 1)], offset);
      offset += 6;
      prevX = x;
      prevY = y;
    }
  }
  return output;
}

export function decode(logits, vocabulary) {
  const width = vocabulary.length + 1;
  let previous = 0, last = "", text = "", confidence = 0, count = 0;
  for (let i = 0; i < logits.length; i += width) {
    let best = 0;
    for (let j = 1; j < width; j++) if (logits[i + j] > logits[i + best]) best = j;
    if (best && best !== previous) {
      const token = vocabulary[best - 1];
      if (/^\\[A-Za-z]+$/.test(last) && /^[A-Za-z]/.test(token)) text += " ";
      text += token;
      last = token;
      let sum = 0;
      for (let j = 0; j < width; j++) sum += Math.exp(logits[i + j] - logits[i + best]);
      confidence += 1 / sum;
      count++;
    }
    previous = best;
  }
  const latex = text.replace(/(^|[^A-Za-z\\])(sin|cos|tan|cot|sec|csc|log|ln|exp|lim)(?![A-Za-z])/g, "$1\\$2");
  return { latex, score: count ? Math.round(1000 * confidence / count) / 1000 : 0 };
}
