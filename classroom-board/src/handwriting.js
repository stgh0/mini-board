import { android, downloadFile } from "./android.js";

const KEY = "board-samples";
const FORMAT = "board-samples-v1";
const onDevice = import.meta.env?.MODE === "device";
export const READ_TIMEOUT = onDevice ? 45000 : 15000;
export const READ_HELP = android
  ? "Check for an Android System WebView update and try a shorter selection."
  : onDevice
  ? "Keep the local board launcher running and use a browser with WebAssembly SIMD support."
  : "Check that ink-server is running.";

export function validateSamples(file) {
  if (file?.format !== FORMAT || !Array.isArray(file.samples)) {
    throw new Error("Choose a board-samples-v1 JSON export.");
  }
  const seen = new Set();
  for (const [index, sample] of file.samples.entries()) {
    const { id, label, strokes } = sample ?? {};
    if (typeof id !== "string" || !id.trim() || seen.has(id)) {
      throw new Error("Missing or duplicate ID at sample " + (index + 1) + ".");
    }
    seen.add(id);
    if (typeof label !== "string" || !label.trim() || /[\r\n]/.test(label) || label.length > 1024) {
      throw new Error(id + " needs a single line of LaTeX (up to 1,024 characters).");
    }
    // The CTC input budget is 768 frames. Resampling cannot reduce a line
    // below two frames per moving stroke, or one for a dot.
    let frames = 0;
    if (!Array.isArray(strokes) || !strokes.length) throw new Error(id + " has no strokes.");
    for (const stroke of strokes) {
      if (!Array.isArray(stroke) || !stroke.length ||
          !stroke.every(p => Array.isArray(p) && p.length === 2 &&
            p.every(n => Number.isFinite(n) && Math.abs(n) < 1e8))) {
        throw new Error(id + " has an empty stroke or invalid coordinates.");
      }
      frames += stroke.some(([x, y]) => x !== stroke[0][0] || y !== stroke[0][1]) ? 2 : 1;
    }
    if (frames > 768) throw new Error(id + " contains too many strokes for a single line.");
  }
  return file.samples;
}

export function loadSamples() {
  const items = JSON.parse(localStorage.getItem(KEY) ?? "[]");
  const samples = validateSamples({ format: FORMAT, samples: items });
  // Older boards used point-count|x|y internally and board-N for export.
  return samples.map((s, i) => s.id.includes("|") ? { ...s, id: "board-" + i } : s);
}

export function recordedPoints(source) {
  return source.map(stroke => stroke.map(({ x, y }) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
}

// Compare every point, including stroke order. Never transfer a correction
// from a similar looking expression to different handwriting.
function findInk(items, strokes) {
  const key = JSON.stringify(strokes);
  return items.find(sample => JSON.stringify(sample.strokes) === key);
}

export function verifiedText(source) {
  const item = findInk(loadSamples(), recordedPoints(source));
  return item?.verified === true ? item.label : null;
}

export function saveSample(strokes, label, { requireNew = false } = {}) {
  const items = loadSamples();
  const item = findInk(items, strokes);
  if (item) {
    if (requireNew) throw new Error("These strokes are already saved. Clear the pad and write a fresh example.");
    if (item.label !== label) item.originalLabel ??= item.label;
    item.label = label;
    item.verified = true;
  } else {
    if (items.length >= 200) {
      throw new Error("The 200-sample limit has been reached. Your existing samples are unchanged.");
    }
    let i = items.length;
    while (items.some(s => s.id === "board-" + i)) i++;
    items.push({ id: "board-" + i, strokes, label, verified: true });
  }
  validateSamples({ format: FORMAT, samples: items });
  localStorage.setItem(KEY, JSON.stringify(items));
  return items;
}

export function downloadSamples(items, filename = "board-samples.json") {
  const samples = items.map(({ id, label, strokes }) => ({ id, label, strokes }));
  downloadJson({ format: FORMAT, samples }, filename);
}

export function downloadJson(data, filename) {
  const file = new Blob([JSON.stringify(data)], { type: "application/json" });
  downloadFile(file, filename)?.catch(error => window.alert(error.message));
}

export async function readInk(strokes, signal) {
  if (onDevice) {
    const { recognize } = await import("./deviceInk");
    return recognize(strokes, signal);
  }
  const response = await fetch("/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ strokes }),
    signal,
    redirect: "error",
  });
  if (!response.ok) throw new Error("Local recognizer unavailable");
  const { lines } = await response.json();
  if (!Array.isArray(lines) || !lines.every(line => typeof line?.latex === "string")) {
    throw new Error("Unexpected response from the local recognizer.");
  }
  return {
    latex: lines.map(line => line.latex.trim()).filter(Boolean).join("\n"),
    score: lines.length === 1 && Number.isFinite(lines[0].confidence) ? lines[0].confidence : null,
  };
}

// Adjacent variables can be a product. Offer a choice only for a single
// ambiguous pair in plain algebra. Never rewrite the decoder's output.
export function repeatSuggestion(latex) {
  if (!/^[a-zA-Z0-9 +*/=^(){}._-]+$/.test(latex)) return null;
  const words = latex.match(/[a-zA-Z]{2,}/g);
  if (words?.length !== 1 || !/^([a-zA-Z])\1$/.test(words[0])) return null;
  const pair = words[0];
  return { pair, alternative: latex.replace(pair, pair[0]) };
}

// Keep in step with inkmodel.normalize_board_label and inkmodel.tokenize.
function tokens(latex) {
  return latex.replace(/\\(sin|cos|tan|cot|sec|csc|log|ln|exp|lim)(?![A-Za-z])/g, "$1")
    .match(/\\[A-Za-z]+|\\.|\S/g) ?? [];
}

export function compareReading(label, prediction) {
  const truth = tokens(label);
  const guess = tokens(prediction);
  // One row of Levenshtein distances, counting a missing token as one error.
  let row = Array.from({ length: truth.length + 1 }, (_, j) => j);
  for (const token of guess) {
    const next = [row[0] + 1];
    for (const [j, expected] of truth.entries()) {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(expected !== token)));
    }
    row = next;
  }
  return { exact: label === prediction, errors: row[truth.length], total: truth.length };
}
