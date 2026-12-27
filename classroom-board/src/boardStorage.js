import { blankBoard, BOARD_FORMAT, packSlide, unpackBoard } from "./boardDocument.js";

// The header sorts first. The remaining keys are zero-based slide numbers.
// One transaction covers the header and all changed slides.
const STORE = "lesson";
const HEADER = -1;
const CONFLICT = "Another tab saved a newer board. Download this copy before reloading.";
const FAILED = "Board changes could not be saved. Download a copy or retry.";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mini-board", 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onblocked = () => { blocked = true; reject(); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function load(db) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function commit(db, revision, previous, board) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const read = store.get(HEADER);
    let conflict = false;
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(conflict ? CONFLICT : FAILED);
    read.onsuccess = () => {
      // Reading and comparing inside the write transaction prevents a stale
      // tab from silently replacing work just saved by another teacher.
      if ((read.result?.revision ?? 0) !== revision) {
        conflict = true;
        tx.abort();
        return;
      }
      const { slides, ...settings } = board;
      store.put({ ...settings, count: slides.length, format: BOARD_FORMAT, revision: revision + 1 }, HEADER);
      slides.forEach((items, i) => {
        if (!revision || items !== previous.slides[i]) store.put(packSlide(items), i);
      });
      for (let i = slides.length; i < previous.slides.length; i++) store.delete(i);
    };
  });
}

function session(db, initial, revision) {
  let saved = initial, latest = initial, writing = false, holding = false, conflict = false;
  let report;

  async function flush() {
    holding = false;
    if (writing || latest === saved || conflict) return;
    writing = true;
    report({ message: "Saving…" });
    try {
      // Coalesce changes that arrived while writing a large slide.
      while (latest !== saved && !holding) {
        const next = latest;
        await commit(db, revision, saved, next);
        revision++;
        saved = next;
      }
      if (saved === latest) report({ message: "Saved on this device" });
    } catch (error) {
      conflict = error === CONFLICT;
      report({ error: conflict ? CONFLICT : FAILED, retry: !conflict });
    } finally {
      writing = false;
    }
  }

  return {
    initial,
    status: { message: revision ? "Saved on this device" : "Autosave on" },
    update(board, onStatus, dragging) {
      if (conflict || (!report && Object.keys(initial).every(key => board[key] === initial[key]))) return;
      latest = board;
      report = onStatus;
      holding = dragging;
      if (!holding) flush();
    },
    flush,
  };
}

export async function openBoard() {
  let db;
  try {
    db = await openDatabase();
    const entries = await load(db);
    if (!entries.length) return session(db, blankBoard(), 0);
    const [header, ...slides] = entries;
    if (header.count !== slides.length || !Number.isSafeInteger(header.revision) || header.revision < 1) {
      throw new Error("Incomplete board");
    }
    // Include defaults missing from older lessons in the first change comparison.
    const initial = { ...blankBoard(), ...unpackBoard({ ...header, slides }) };
    return session(db, initial, header.revision);
  } catch {
    // Never let a blank fallback replace a board we couldn't read.
    db?.close();
    return {
      initial: blankBoard(),
      status: { error: "Board storage unavailable. Autosave is off. Download a copy to keep your work." },
      update() {},
      flush() {},
    };
  }
}
