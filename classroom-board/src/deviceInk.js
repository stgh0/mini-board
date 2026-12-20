// The device build loads the model once in a worker, off the drawing thread.
let worker, nextId = 0;
const pending = new Map();

// Android WebView intercepts asset requests from the page, but not requests
// made inside a dedicated worker. Transfer the two large buffers exactly once.
async function loadAssets(target, signal) {
  async function read(name) {
    const response = await fetch("/device/" + name, { signal });
    if (!response.ok) throw new Error("Missing recognition asset: " + name);
    return response.arrayBuffer();
  }
  const [wasm, model, vocabulary, runtime] = await Promise.all([
    read("ort-wasm-simd-threaded.wasm"), read("ink.onnx"), read("vocab.json"),
    read("ort-wasm-simd-threaded.mjs"),
  ]);
  target.postMessage({ wasm, model, vocabulary, runtime }, [wasm, model, vocabulary, runtime]);
}

function startWorker() {
  const target = new Worker(new URL("./inkWorker.js", import.meta.url), { type: "module" });
  const controller = new AbortController();
  target.stop = () => {
    controller.abort();
    target.terminate();
    if (worker === target) worker = null;
  };
  target.ready = loadAssets(target, controller.signal);
  target.onmessage = ({ data }) => {
    const request = pending.get(data.id);
    if (!request) return;
    request.finish();
    if (data.error) {
      request.reject(new Error(data.error));
      if (!pending.size) target.stop();
    } else request.resolve(data.result);
  };
  target.onerror = () => {
    if (worker !== target) return;
    for (const request of pending.values()) {
      request.finish();
      request.reject(new Error("Could not start the on-device recognizer."));
    }
    target.stop();
  };
  return target;
}

export function recognize(strokes, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const target = worker ??= startWorker();
    const id = nextId++;
    function finish() {
      pending.delete(id);
      signal?.removeEventListener("abort", abort);
    }
    function abort() {
      finish();
      reject(signal.reason);
      if (!pending.size) target.stop();
    }
    pending.set(id, { resolve, reject, finish });
    signal?.addEventListener("abort", abort, { once: true });
    target.ready.then(() => {
      if (pending.has(id)) target.postMessage({ id, strokes });
    }).catch(error => {
      finish();
      target.stop();
      reject(error);
    });
  });
}
