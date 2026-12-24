/**
 * explainer-video · core/render/browser.mjs
 * Cross-platform local Chrome/Chromium discovery & Playwright-Core launcher.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, errors } from "playwright-core";
import { isInside } from "./server.mjs";

export function findChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const candidates = [];
  const platform = os.platform();

  if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    );
  } else if (platform === "linux") {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/snap/bin/chromium"
    );
  } else if (platform === "win32") {
    const pf = process.env["PROGRAMFILES"] || "C:\\Program Files";
    const pf86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
    const local = process.env["LOCALAPPDATA"] || "";
    candidates.push(
      path.join(pf, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(pf86, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(local, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(pf, "Microsoft\\Edge\\Application\\msedge.exe")
    );
  }

  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

export async function launchHeadlessBrowser() {
  const executablePath = findChromeExecutable();
  const launchOpts = {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--use-gl=angle",
      "--font-render-hinting=none",
      "--hide-scrollbars",
      "--mute-audio",
      // Machine-specific switches such as the GPU backend; Chrome keeps the last copy of a repeated one.
      ...(process.env.EXPLAINER_CHROME_ARGS || "").split(/\s+/).filter(Boolean),
    ],
  };
  if (executablePath) {
    launchOpts.executablePath = executablePath;
  }
  const launch = () => retryStalls(async () => {
    const browser = await chromium.launch(launchOpts);
    if (process.env.EXPLAINER_REQUIRE_GPU) {
      await assertGpu(browser, process.env.EXPLAINER_REQUIRE_GPU).catch(async (err) => {
        await browser.close();
        throw err;
      });
    }
    return browser;
  });
  return process.env.EXPLAINER_ISOLATE_PAGES ? isolatedBrowser(launch) : launch();
}

/**
 * Tearing down a WebGL page can deadlock Chrome's GPU process on Mesa D3D12, hanging the next page the same
 * browser loads. With EXPLAINER_ISOLATE_PAGES=1 every context gets its own Chrome, closed along with it.
 * Offers the Browser and BrowserContext methods this repo uses: newContext, newPage and close.
 */
function isolatedBrowser(launch) {
  const running = new Set();
  const newContext = async (options) => {
    const chrome = await launch();
    running.add(chrome);
    const context = await chrome.newContext(options);
    return {
      newPage: () => context.newPage(),
      close: () => {
        running.delete(chrome);
        return chrome.close();
      },
    };
  };
  return {
    newContext,
    newPage: async (options) => (await newContext(options)).newPage(),
    close: () => Promise.all([...running].map((chrome) => chrome.close())),
  };
}

/** Chrome drops to software rendering without an error, so check the renderer it actually got. */
async function assertGpu(browser, wanted) {
  const page = await browser.newPage();
  const probe = await page.waitForFunction(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    return gl ? gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL) : "no WebGL2";
  }, null, { polling: 100, timeout: 30000 });
  const renderer = await probe.jsonValue();
  // The page stays open: closing a WebGL page is what can deadlock Mesa D3D12 (see isolatedBrowser).
  if (!renderer.toLowerCase().includes(wanted.toLowerCase())) {
    throw new Error(`EXPLAINER_REQUIRE_GPU="${wanted}" but Chrome renders with: ${renderer}`);
  }
  console.error(`GPU renderer: ${renderer}`);
}

/**
 * Chrome stalls now and then on some GPU paths (seen with Mesa D3D12 under WSL), which surfaces as a
 * TimeoutError. Runs `task(attempt)` again then, up to EXPLAINER_BROWSER_ATTEMPTS times in total (default 1).
 */
async function retryStalls(task) {
  const attempts = Number(process.env.EXPLAINER_BROWSER_ATTEMPTS) || 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await task(attempt);
    } catch (err) {
      if (err.name !== "TimeoutError" || attempt >= attempts) throw err;
      console.error(`Chrome stalled (attempt ${attempt} of ${attempts}), retrying: ${err.message.split("\n")[0]}`);
    }
  }
}

/**
 * Loads a scene and waits until `ready` returns true. A scene that threw on the way fails with its own error:
 * that is a bug in the scene, not a stall, so it is not retried.
 */
export async function openScene(page, url, ready, { gotoTimeout = 30000, readyTimeout }) {
  const thrown = [];
  const record = (err) => thrown.push(err.message);
  page.on("pageerror", record);
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: gotoTimeout });
    await page.waitForFunction(ready, null, { timeout: readyTimeout });
  } catch (err) {
    throw thrown.length ? new Error(`Page error: ${thrown.join("; ")}`) : err;
  } finally {
    page.off("pageerror", record);
  }
}

/** Runs `job(browser)`; a stall is retried in a new browser. `shared` serves the first try and stays open. */
export function withBrowser(job, shared = null) {
  return retryStalls(async (attempt) => {
    const own = attempt > 1 || !shared;
    const browser = own ? await launchHeadlessBrowser() : shared;
    try {
      return await job(browser);
    } finally {
      if (own) await browser.close();
    }
  });
}

/** page.evaluate never times out by itself, so a wedged page would hang the render instead of being retried. */
export async function evaluateWithin(page, fn, arg, ms = 30000) {
  let timer;
  const stalled = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new errors.TimeoutError(`page.evaluate: no answer after ${ms / 1000}s`)), ms);
  });
  try {
    return await Promise.race([page.evaluate(fn, arg), stalled]);
  } finally {
    clearTimeout(timer);
  }
}

export function resolveTargetUrl(input, baseUrl, repoRoot) {
  const qIdx = input.indexOf("?");
  const cleanInput = qIdx >= 0 ? input.slice(0, qIdx) : input;
  const extraQuery = qIdx >= 0 ? input.slice(qIdx + 1) : "";

  // Accept style slug (e.g. "vox-halftone"), relative path, or directory containing index.html
  const styleDemo = path.join(repoRoot, "styles", cleanInput, "demo", "index.html");
  if (fs.existsSync(styleDemo)) {
    return {
      urlPath: `/styles/${cleanInput}/demo/index.html`,
      absHtml: styleDemo,
      extraMount: null,
      extraQuery,
    };
  }

  let abs = path.resolve(cleanInput);
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    if (fs.existsSync(path.join(abs, "demo", "index.html"))) {
      abs = path.join(abs, "demo", "index.html");
    } else {
      abs = path.join(abs, "index.html");
    }
  }

  if (!fs.existsSync(abs)) {
    throw new Error(`Target HTML or style not found: ${cleanInput}`);
  }

  const repoResolved = path.resolve(repoRoot);
  if (isInside(repoResolved, abs)) {
    const rel = path.relative(repoResolved, abs).split(path.sep).join("/");
    return { urlPath: `/${rel}`, absHtml: abs, extraMount: null, extraQuery };
  }

  const parentDir = path.dirname(abs);
  const fileName = path.basename(abs);
  return {
    urlPath: `/external/${fileName}`,
    absHtml: abs,
    extraMount: parentDir,
    extraQuery,
  };
}
