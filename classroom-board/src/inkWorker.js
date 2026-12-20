import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import { splitLines, features, decode } from "./inkFeatures";

const assets = self.location.origin + "/device/";
env.wasm.numThreads = 1;
env.wasm.wasmPaths = assets;
let model;

function load() {
  return Promise.all([
    InferenceSession.create(assets + "ink.onnx", { executionProviders: ["wasm"] }),
    fetch(assets + "vocab.json").then(response => response.json()),
  ]);
}

self.onmessage = async ({ data: { id, strokes } }) => {
  try {
    model ??= load();
    const [session, vocabulary] = await model;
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
    model = null;
    self.postMessage({ id, error: error.message });
  }
};
