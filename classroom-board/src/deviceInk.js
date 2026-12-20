// The device build loads the model once in a worker, off the drawing thread.
let worker, nextId = 0;
const pending = new Map();

function startWorker() {
  const target = new Worker(new URL("./inkWorker.js", import.meta.url), { type: "module" });
  target.onmessage = ({ data }) => {
    const request = pending.get(data.id);
    if (!request) return;
    request.finish();
    if (data.error) request.reject(new Error(data.error));
    else request.resolve(data.result);
  };
  target.onerror = () => {
    for (const request of pending.values()) {
      request.finish();
      request.reject(new Error("Could not start the on-device recognizer."));
    }
    target.terminate();
    worker = null;
  };
  return target;
}

export function recognize(strokes, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    worker ??= startWorker();
    const id = nextId++;
    function finish() {
      pending.delete(id);
      signal?.removeEventListener("abort", abort);
    }
    function abort() {
      finish();
      reject(signal.reason);
      if (!pending.size) {
        worker.terminate();
        worker = null;
      }
    }
    pending.set(id, { resolve, reject, finish });
    signal?.addEventListener("abort", abort, { once: true });
    worker.postMessage({ id, strokes });
  });
}
