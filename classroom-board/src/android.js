// Only the packaged WebView serves this HTTPS origin. The app transfers a
// message port to the main document after it loads, with this exact origin.
export const android = typeof location !== "undefined" &&
  location.origin === "https://appassets.androidplatform.net";

let channel;
if (android) {
  channel = new Promise(resolve => {
    function connect(event) {
      if (event.data !== "mini-board-android" || !event.ports[0]) return;
      window.removeEventListener("message", connect);
      const port = event.ports[0];
      port.onmessage = receive;
      resolve(port);
    }
    window.addEventListener("message", connect);
  });
}
const waiting = new Map();
let serial = 0;
function receive({ data }) {
  const { id, result, error } = JSON.parse(data);
  const callback = waiting.get(id);
  if (callback) callback(result, error);
}

function request(action, args = {}) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(null, "Android did not respond. Reopen Mini-Board and try again."), 15000);
    function finish(result, error) {
      waiting.delete(id);
      clearTimeout(timer);
      if (error) reject(new Error(error));
      else resolve(result);
    }
    waiting.set(id, finish);
    channel.then(port => {
      if (waiting.has(id)) port.postMessage(JSON.stringify({ id, action, ...args }));
    }).catch(() => finish(null, "Could not reach Android."));
  });
}

// Acknowledge each small chunk before sending the next. Never create a
// base64 string for the full lesson on a low-memory board.
async function transfer(file, action, args) {
  const transfer = await request("begin", { size: file.size });
  try {
    const step = 192 * 1024;
    for (let offset = 0; offset < file.size; offset += step) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = () => reject(new Error("Could not read the export."));
        reader.readAsDataURL(file.slice(offset, offset + step));
      });
      await request("chunk", { transfer, data });
    }
    return await request(action, { transfer, ...args });
  } catch (error) {
    request("cancel", { transfer }).catch(() => {});
    throw error;
  }
}

export function androidNotes(path, method, body, title) {
  const params = new URLSearchParams(path.split("?")[1]);
  if (method === "GET") return request("status");
  if (body) return transfer(body, "share", { title, address: params.get("address") });
  return request(method === "DELETE" ? "stop" : "renew", { session: params.get("session") });
}

export function downloadFile(file, name) {
  if (android) return transfer(file, "save", { name, type: file.type });
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
