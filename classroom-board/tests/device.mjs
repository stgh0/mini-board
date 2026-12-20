import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

// The portable build must work without the desktop recognizer or internet.
const origin = new URL(process.argv[2] || "http://127.0.0.1:8030").origin;
assert.equal(new URL(origin).hostname, "127.0.0.1");
const browser = await chromium.launch({ channel: process.env.BOARD_BROWSER || "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 },
    hasTouch: true, serviceWorkers: "block" });
  const issues = [], loaded = new Set();
  page.on("pageerror", error => issues.push(error.message));
  page.on("console", message => { if (message.type() === "error") issues.push(message.text()); });
  await page.context().route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname === "/read") {
      issues.push(url.href);
      return route.abort();
    }
    loaded.add(url.pathname);
    // Reproduce WebView's inability to intercept new network requests from
    // the worker. The document must pass all recognition assets to it.
    if (url.pathname.startsWith("/assets/inkWorker-")) {
      const response = await route.fetch();
      return route.fulfill({ response, headers: {
        ...response.headers(),
        "content-security-policy": "default-src 'none'; script-src blob: 'wasm-unsafe-eval'; connect-src blob:",
      } });
    }
    return route.continue();
  });
  await page.goto(origin);
  const tap = name => page.getByRole("button", { name, exact: true }).tap();
  await tap("Slides");
  await tap("Review handwriting");
  assert.ok(loaded.has("/assets/inter.css"));
  assert.ok(await page.evaluate(() => [...document.fonts].some(face =>
    face.family === "Inter" && face.status === "loaded")));
  const data = await readFile(new URL("../../ink-server/data/board-samples-cleaned.json", import.meta.url));
  await page.locator("input[type=file]").setInputFiles({
    name: "samples.json", mimeType: "application/json", buffer: data,
  });
  await tap("Run check");
  await page.getByText("10/10 checked").or(page.getByRole("alert")).waitFor({ timeout: 90000 });
  assert.deepEqual(issues, []);
  assert.equal(await page.getByRole("alert").count(), 0);
  for (const asset of ["ink.onnx", "vocab.json", "ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"])
    assert.ok(loaded.has("/device/" + asset));
  const download = page.waitForEvent("download");
  await tap("Save results");
  const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
  // These are the bundled checkpoint's raw predictions, including its three errors.
  const expected = JSON.parse(data).samples.map(s => s.label);
  expected[5] = "sinx^+crs^{2}x=1";
  expected[7] = String.raw`|\begin{matrix}2&3\\1&1\end{matrix}|=2-3=1`;
  expected[8] = String.raw`\sum_{n=1}^{1}n=\frac{n(n+1)}{2}=55`;
  assert.deepEqual(report.results.map(result => result.prediction), expected);
  assert.equal(report.complete, true);
  assert.equal(report.recognizer, "Portable");
  assert.equal(report.exactMatches, 7);
  assert.equal(report.tokenErrors, 16);
  assert.equal(report.expectedTokens, 168);
  assert.equal(report.issueCounts.highScore, 3);
  assert.deepEqual(report.results[7].edits, [{ type: "missing", expected: "-", actual: null }]);
  console.log("All 10 device predictions match the desktop model. No /read or external requests.");
} finally {
  await browser.close();
}
