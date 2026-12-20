import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import jsQR from "jsqr";

// Use the isolated test service by default. To test a physical interface,
// explicitly supply both the teacher origin and its private classroom IP.
const origin = new URL(process.argv[2] || "http://127.0.0.1:8026").origin;
const address = process.argv[3] || "127.0.0.1";
assert.equal(new URL(origin).hostname, "127.0.0.1");
const browser = await chromium.launch({ channel: process.env.BOARD_BROWSER || "chrome" });
try {
  const teacher = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1168, height: 664 } });
  const student = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  let studentOrigin, noNetwork = true;
  for (const page of [teacher, student]) {
    page.setDefaultTimeout(10000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", msg => {
      if (["warning", "error"].includes(msg.type())) errors.push(msg.text());
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== (page === teacher ? origin : studentOrigin)) {
        errors.push("Unexpected request " + url.origin);
        return route.abort();
      }
      if (noNetwork && url.pathname === "/api/notes") {
        return route.fulfill({ json: { addresses: [], active: null } });
      }
      return route.continue();
    });
  }
  const button = name => teacher.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  const open = async () => { await click("Board"); await click("Export PDF & share"); };
  const download = async (page, action) => {
    const result = page.waitForEvent("download");
    await action();
    return readFile(await (await result).path());
  };
  const decode = async () => {
    const canvas = teacher.locator(".notes-sharing canvas");
    await teacher.waitForFunction(() => document.querySelector(".notes-sharing canvas")?.width === 840);
    const data = await canvas.evaluate(el => {
      const small = document.createElement("canvas");
      small.width = small.height = 420;
      const ctx = small.getContext("2d");
      ctx.drawImage(el, 0, 0, 420, 420);
      return Array.from(ctx.getImageData(0, 0, 420, 420).data);
    });
    const url = jsQR(new Uint8ClampedArray(data), 420, 420)?.data;
    assert.equal(url, await teacher.locator(".notes-link").textContent());
    assert.equal(new URL(url).hostname, address);
    return url;
  };
  await teacher.goto(origin);
  assert.equal(teacher.url(), origin + "/");
  assert.equal(await teacher.title(), "Classroom board");
  await teacher.locator("canvas").waitFor();
  assert.equal(await teacher.locator("vite-error-overlay").count(), 0);
  const data = {
    format: "mini-board-v1", theme: "Green", pen: "White", showGrid: true,
    view: { x: 0, y: 0, scale: 1 }, slide: 1,
    slides: [[
      { x: -1120, y: -720, size: 44, latex: "x^{2}-5x+6=0" },
      { x: -1120, y: -632, size: 42, latex: "(x-2)(x-3)=0" },
      { x: -1120, y: -544, size: 42, latex: "x=2,\\quad x=3" },
      { pen: "Green", highlight: "Yellow", penType: "Highlighter", width: 20, points: [{ x: -1120, y: -520 }, { x: -800, y: -520 }] },
      { pen: "Blue", penType: "Dashed", width: 4, points: [{ x: -1120, y: -476 }, { x: -993, y: -478 }, { x: -800, y: -474 }] },
    ], [{ x: 145, y: 100, size: 36, latex: "y=x^{2}-5x+6" },
      { x: 145, y: 180, size: 32, latex: "x=\\frac{5\\pm\\sqrt{25-24}}{2}" }]],
  };
  await click("Board");
  await teacher.getByLabel("Board backup").setInputFiles({
    name: "example.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
  await teacher.locator("mjx-container").first().waitFor();
  await open();
  await teacher.getByText(/Connect to classroom Wi-Fi/).waitFor();
  assert.ok(await button("Share by QR").isDisabled());
  await click("Current slide");
  await click("Portrait");
  const printed = await download(teacher, () => click("Download PDF"));
  const single = await PDFDocument.load(printed);
  assert.equal(single.getPageCount(), 1);
  assert.equal(single.getPage(0).getWidth(), 595);
  await click("Close");

  await click("Select");
  await teacher.mouse.move(110, 70);
  await teacher.mouse.down();
  for (const [x,y] of [[510,70],[510,166],[110,166],[110,70]]) await teacher.mouse.move(x, y, { steps: 6 });
  await teacher.mouse.up();
  await click("Plot graph");
  await button("Close graph").waitFor();
  noNetwork = false;
  const state = await teacher.evaluate(async () => (await fetch("/api/notes", {
    headers: { "X-Mini-Board": "notes" },
  })).json());
  assert.equal(state.active, null, "Leave any existing share untouched");
  assert.ok(state.addresses.includes(address), "Select the test server or explicitly specify a local address");
  await open();
  await teacher.getByLabel("Lesson title").fill("Quadratic equations");
  await click("Board colors");
  await teacher.getByLabel("Include grid").check();
  await teacher.getByText("Page 1 of 3").waitFor();
  await click("Next page");
  await click("Next page");
  await teacher.getByText("Page 3 of 3").waitFor();
  await click("Previous page");
  await click("Previous page");
  if (state.addresses.length > 1) await teacher.getByLabel("Classroom network").selectOption(address);
  const notes = await download(teacher, () => click("Download PDF"));
  const multi = await PDFDocument.load(notes);
  assert.equal(multi.getPageCount(), 3);
  assert.equal(multi.getPage(0).getWidth(), 842);
  assert.equal(multi.getTitle(), "Quadratic equations");
  await click("Share by QR");
  const url = await decode();
  for (const [width, height] of [[390,844], [1168,664]]) {
    await teacher.setViewportSize({ width, height });
    const qr = await teacher.locator(".notes-sharing canvas").boundingBox();
    assert.ok(qr.width >= 240 && qr.x >= 0 && qr.x + qr.width <= width &&
      qr.y >= 0 && qr.y + qr.height <= height, "The entire QR must fit on screen");
  }
  studentOrigin = new URL(url).origin;
  await student.goto(url);
  await student.getByRole("heading", { name: "Quadratic equations" }).waitFor();
  assert.ok(await student.evaluate(async () => {
    await document.fonts.ready;
    return getComputedStyle(document.body).fontFamily.startsWith("Inter") &&
      [...document.fonts].some(face => face.family === "Inter" && face.status === "loaded");
  }), "Student notes should carry their own offline copy of Inter");
  const copy = await download(student, () => student.getByRole("link", { name: /Download PDF/ }).tap());
  const received = await PDFDocument.load(copy);
  assert.equal(received.getPageCount(), 3);
  assert.equal(received.getTitle(), multi.getTitle());
  await teacher.getByText("1 download").waitFor();
  for (const path of ["/", "/docs", "/api/notes", "/read", "/health"]) {
    assert.equal((await student.request.get(studentOrigin + path)).status(), 404);
  }
  await click("Regenerate QR");
  await teacher.waitForFunction(old => document.querySelector(".notes-link")?.textContent !== old, url);
  const next = await decode();
  assert.notEqual(next, url);
  assert.equal((await student.request.get(url)).status(), 404);
  assert.equal((await student.request.get(url + "/download")).status(), 404);
  assert.equal((await student.request.get(next)).status(), 200);
  await click("Stop sharing");
  await button("Share by QR").waitFor();
  const accessible = await student.request.get(next, { timeout: 2000 }).then(r => r.ok(), () => false);
  assert.equal(accessible, false);
  assert.deepEqual(errors, []);
  console.log("Passed offline PDF, graph, slide selection, QR decode, student download, rotation and revocation.");
} finally {
  await browser.close();
}
