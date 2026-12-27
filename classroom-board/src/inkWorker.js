import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import { splitLines, features, decode } from "./inkFeatures";

env.wasm.numThreads = 1;
let model, weights, vocabulary;

self.onmessage = async ({ data }) => {
  if (data.wasm) {
    // Both paths must be explicit. A blob URL cannot resolve a relative
    // .wasm path from import.meta.url in the runtime module.
    env.wasm.wasmPaths = {
      mjs: URL.createObjectURL(new Blob([data.runtime], { type: "text/javascript" })),
      wasm: URL.createObjectURL(new Blob([data.wasm], { type: "application/wasm" })),
    };
    weights = new Uint8Array(data.model);
    vocabulary = JSON.parse(new TextDecoder().decode(data.vocabulary));
    return;
  }
  const { id, strokes } = data;
  try {
    model ??= InferenceSession.create(weights, { executionProviders: ["wasm"] }).finally(() => {
      for (const url of Object.values(env.wasm.wasmPaths)) URL.revokeObjectURL(url);
      weights = undefined;
    });
    const session = await model;
    const results = [];
    for (const line of splitLines(strokes)) {
      const points = features(line);
      const ink = new Tensor("float32", points, [1, points.length / 6, 6]);
      const { logits } = await session.run({ ink });
      results.push(decode(logits.data, vocabulary));
      logits.dispose();
      ink.dispose();
    }
    self.postMessage({ id, result: {
      latex: results.map(row => row.latex.trim()).filter(Boolean).join("\n"),
      score: results.length === 1 ? results[0].score : null,
    } });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
