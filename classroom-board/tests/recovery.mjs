import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const origin = new URL(process.argv[2] || "http://127.0.0.1:8011").origin;
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname));
const browser = await chromium.launch({ channel: process.env.BOARD_BROWSER || "chrome" });
try {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 720 } });
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on("page", tab => {
    tab.on("pageerror", e => errors.push(e.message));
    tab.on("console", msg => {
      if (msg.type() === "error" || msg.type() === "warning") errors.push(msg.text());
    });
  });
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push(route.request().url());
    return route.abort();
  });
  const open = async () => {
    const tab = await context.newPage();
    await tab.goto(origin);
    assert.equal(tab.url(), origin + "/");
    assert.equal(await tab.title(), "Classroom board");
    await tab.locator("canvas").waitFor();
    assert.equal(await tab.locator("vite-error-overlay").count(), 0);
    return tab;
  };
  let page = await open();
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const stroke = async ([start, ...points]) => {
    await page.mouse.move(...start);
    await page.mouse.down();
    for (const point of points) await page.mouse.move(...point, { steps: 5 });
    await page.mouse.up();
  };
  const saved = async () => {
    await click("Board");
    await page.getByText("Saved on this device").waitFor();
    await click("Close settings");
  };
  const backup = async () => {
    await click("Board");
    const download = page.waitForEvent("download");
    await click("Save a copy");
    const file = await download;
    return JSON.parse(await readFile(await file.path(), "utf8"));
  };
  const restore = async (data, type, accept = true) => {
    await click("Board");
    const picker = page.waitForEvent("filechooser");
    await click("Open board");
    const dialog = page.waitForEvent("dialog");
    const upload = (await picker).setFiles({
      name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
    });
    const prompt = await dialog;
    assert.equal(prompt.type(), type);
    await (accept ? prompt.accept() : prompt.dismiss());
    await upload;
  };

  await click("Pen");
  await click("Marker");
  const width = () => page.getByRole("slider", { name: "Pen width" });
  await width().press("ArrowRight");
  await click("Purple pen");
  await stroke([[95,90],[150,145]]);
  await stroke([[150,90],[95,145]]);
  await click("Pen");
  await click("Highlighter");
  await click("Yellow pen");
  await stroke([[90,117],[155,117]]);
  await click("Select");
  await stroke([[65,60],[175,60],[175,170],[65,170],[65,60]]);
  await click("Type equation");
  await page.getByRole("textbox").fill("x");
  await click("Confirm sample");
  await click("Replace with neat equation");
  const samples = await page.evaluate(() => localStorage.getItem("board-samples"));
  assert.equal(JSON.parse(samples)[0].strokes.length, 2, "Exclude the highlight from training samples");
  await click("Slides");
  await click("Add slide");
  await click("Board");
  await click("Green");
  await page.getByRole("switch", { name: "Grid" }).click();
  await click("Pen");
  await click("Dashed");
  await click("Blue pen");
  await stroke([[150,130],[200,180],[250,130]]);
  await click("Zoom");
  await click("Zoom in");
  await click("Pan");
  await stroke([[310,250],[340,260]]);
  await saved();
  const expected = await backup();
  assert.equal(expected.format, "mini-board-v1");
  assert.equal(expected.slides[0][0].penType, "Highlighter");
  assert.equal(expected.slides[0][1].original[0].pen, "Purple");
  assert.equal(expected.slides[0][1].original[0].width, 9);
  assert.equal(expected.slides[1][0].penType, "Dashed");
  assert.equal(expected.slides[1][0].pen, "Blue");
  assert.equal(expected.view.scale, 1.0625);
  // Zoom 25% around the center of the viewport, then pan by (30, 10).
  assert.ok(Math.abs(expected.view.x + 130) < 0.01 && Math.abs(expected.view.y + 80) < 0.01);
  assert.equal(expected.showGrid, false);
  assert.equal(expected.theme, "Green");
  assert.equal(expected.slide, 1);
  assert.equal(expected.slides.length, 2);
  assert.ok(!("samples" in expected));

  await page.reload();
  assert.deepEqual(await backup(), expected);
  await click("Pen");
  assert.equal(await button("Dashed").getAttribute("aria-pressed"), "true");
  await click("Marker");
  assert.equal(await width().inputValue(), "9");
  await click("Dashed");
  await click("Close settings");
  await saved();
  await page.close();
  page = await open();
  assert.deepEqual(await backup(), expected);
  await click("Slides");
  await page.getByText("2 / 2").waitFor();
  await click("Previous slide");
  await page.locator("mjx-container svg").first().waitFor();
  await click("Next slide");
  await click("Close settings");
  await saved();

  // A stale board in another tab must never replace the primary tab's work.
  const stale = await open();
  await click("Board");
  await click("Clear slide");
  await saved();
  await stale.getByRole("button", { name: "Slides" }).click();
  await stale.getByRole("button", { name: "Add slide" }).click();
  await stale.getByRole("alert").getByText(/Another tab/).waitFor();
  await stale.close();
  await page.reload();
  const cleared = await backup();
  assert.equal(cleared.slides[1].length, 0);
  assert.equal(cleared.slides.length, 2);
  await restore(JSON.parse(samples), "alert");
  await restore(expected, "confirm", false);
  assert.deepEqual(await backup(), cleared);
  await restore(expected, "confirm");
  await saved();
  assert.deepEqual(await backup(), expected);
  await click("Undo");
  await saved();
  assert.deepEqual(await backup(), cleared);
  await restore(expected, "confirm");
  await saved();
  await page.reload();
  assert.deepEqual(await backup(), expected);
  assert.equal(await page.evaluate(() => localStorage.getItem("board-samples")), samples);

  // Simulate a failed storage write in this disposable browser profile only.
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[1] === "readwrite") {
        IDBDatabase.prototype.transaction = transaction;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      return transaction.apply(this, args);
    };
  });
  await click("Slides");
  await click("Add slide");
  await page.getByRole("alert").waitFor();
  const check = await open();
  await check.getByRole("button", { name: "Slides" }).click();
  await check.getByText("2 / 2").waitFor();
  await check.close();
  await click("Retry");
  await saved();
  await page.reload();
  assert.equal((await backup()).slides.length, 3);

  // A damaged lesson must not be silently replaced with a blank new one.
  const storedHeader = corrupt => new Promise((resolve, reject) => {
    const open = indexedDB.open("mini-board");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("lesson", corrupt ? "readwrite" : "readonly");
      const store = tx.objectStore("lesson");
      if (corrupt) store.put({ count: 100, revision: 42 }, -1);
      const header = store.get(-1);
      tx.oncomplete = () => { db.close(); resolve(header.result); };
      tx.onabort = () => reject(tx.error);
    };
  });
  const damaged = await page.evaluate(storedHeader, true);
  await page.reload();
  await page.getByRole("alert").getByText(/Autosave is off/).waitFor();
  await click("Slides");
  await click("Add slide");
  assert.equal((await backup()).slides.length, 2);
  assert.deepEqual(await page.evaluate(storedHeader, false), damaged);
  assert.equal(await page.evaluate(() => localStorage.getItem("board-samples")), samples);
  assert.deepEqual(errors, []);
  console.log("Passed reload, reopen, ink, equations, backup, restore, undo, tab conflicts, write failures and damaged storage.");
} finally {
  await browser.close();
}
