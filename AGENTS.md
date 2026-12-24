# Repository Guidelines

## Project Overview

`explainer-video` (v4.0.0, MIT, `doorlessai/explainer-video`) turns a topic, script or GitHub repo into a deterministic 1080p MP4 drawn entirely in code (Canvas 2D + SVG + Three.js; no image/video-generation API). It ships 132 style templates ("styles") that imitate YouTube channels and developer-launch looks, each native to 16:9 (1920x1080) and 9:16 (1080x1920), plus neural TTS, procedural Foley/BGM and -14 LUFS mastering.

Surfaces: npm CLI (`explainer-video` bin -> `core/cli.mjs`), Agent Skill (`skills/explainer-video/`), Antigravity/Claude Code/Cursor plugin manifests, a stdio MCP "Studio" server, and a GitHub Pages gallery (`docs/`).

- Making a video for a user: follow `skills/explainer-video/SKILL.md` (5 steps, mandatory readcheck gate). This file is for changing the repo itself.
- `docs/ARCHITECTURE.md` matches the pipeline below. `docs/CONTRIBUTING.md` (wrong demo length and station names) and `docs/CHANGELOG.md` (`[1.0.0]` lists 32 styles; nothing between 1.0.0 and 4.0.0) are stale: trust code and this file over them.

## Architecture & Data Flow

```text
styles/<id>/demo/index.html    one self-contained ES-module HTML film (other HTML needs the same page globals)
  import { ExplainerStage } from "/core/runtime/stage.js"      absolute URL, served from the repo root
  new ExplainerStage({ id, duration, fps, ... }).start((t, st) => { /* frame = f(t) */ })
  -> page globals: READY, DUR, EV, EXPLAINER_META, seekTo(t), __EXPLAINER_READCHECK__(t)

core/cli.mjs -> core/build-film.mjs      sequential orchestrator
  1. core/render/readcheck.mjs           QA gate; throws on failure (build-film --skip-qa bypasses; cli.mjs cannot)
  2. core/audio/tts_align.py             voice + .srt, only if the demo has `narration` and voice is on
  3. core/audio/mix_master.py            BGM + SFX events + sidechain ducking -> -14 LUFS wav (synth_audio.py makes beds/SFX)
  4. core/render/render-video.mjs        static server (server.mjs, 127.0.0.1:<ephemeral>, root = repo)
                                         + system Chrome via Playwright (browser.mjs) on ?aspect=...&capture=1
                                         per frame: seekTo(i/fps) -> JPEG screenshot -> ffmpeg stdin (libx264 or NVENC) -> AAC mux (-shortest)
core/cli.mjs <owner/repo|URL|.>  -> core/repo-ingest.mjs -> base64url ?payload= -> core/runtime/repo-payload.js
                                    (only macbook-3d-showcase, github-3d-skyline, cli-terminal-launch read it;
                                     any other --style silently renders macbook)
core/mcp/server.mjs              hand-rolled JSON-RPC over stdio: open_explainer_studio, list_explainer_styles, get_style_spec (cannot render)
core/scripts/*.mjs               generators for committed artifacts (catalog, 9 READMEs, docs/ site)
```

Patterns to preserve:

- **Time is the only input.** Renderers never play in real time: `?capture=1` disables the rAF loop and HUD (`core/runtime/stage.js`), and the renderer calls `seekTo(t)` once per frame. Wall-clock or randomness inside a scene makes renders non-reproducible.
- **One file per style, discovery by convention.** No registry: styles are found by scanning `styles/*/style.json` (`core/scripts/build-catalog.mjs`, `core/mcp/server.mjs`). Adding a directory registers it; derived files are regenerated.
- **No build step.** Plain ESM shipped as-is. Bare `three` resolves via an import map to `/node_modules/three/build/three.module.js`; the runtime imports the same URL, so there is one THREE instance.
- **Generated artifacts are committed** (table below). Edit the source or generator, then rerun it.
- **Node orchestrates; Python and ffmpeg do the media work** through subprocesses (`execFileSync`; frames piped to ffmpeg stdin).
- **MCP is hand-written** (no SDK). Its stdout is reserved for JSON-RPC. A handler that throws is answered as `-32700 Parse error` with `id: null`; return `isError` results instead.

## Key Directories

| Path | Purpose |
|---|---|
|`core/runtime/`|Browser modules demos import (only `stage.js` by all; tests load `motion.js` in Node, so keep it DOM-free): `stage.js` (stage, aspect presets, globals, readcheck registry), `motion.js` (RNG/noise/easing/springs), `cinema.js` + `cinema-fx.js` (acts, cuts, captions), `physical-world.js` + `three-helpers.js` (Three.js), `primitives.js`, `sketch-fx.js`, `shaders.js`, `player.js` (preview HUD), `repo-payload.js`|
| `core/render/` | `render-video.mjs` (capture + encode + WebP/poster), `readcheck.mjs` (QA), `browser.mjs` (Chrome discovery, target -> URL), `server.mjs` (static server, Python resolution) |
| `core/audio/` | `tts_align.py`, `synth_audio.py`, `mix_master.py`, `openspeaker-tts.mjs` (paid TTS, needs `--allow-network`) |
| `core/mcp/` | `server.mjs` + `studio-app.html` (MCP app UI) |
| `core/scripts/` | `build-catalog`, `build-gallery`, `build-readmes`, `i18n-packs` (locale text), `build-readme-assets`, `build-launch-trailer` |
|`core/tests/`|`run-all-tests.mjs`, the single custom test runner|
|`core/trailer/`|launch-trailer HTML sources (`build:gallery` copies them to `docs/trailer/`)|
| `styles/<id>/` | exactly `style.json` + `STYLE.md` + `demo/index.html` (132 dirs); `styles/INDEX.md` is generated |
| `skills/explainer-video/` | Agent Skill: `SKILL.md`, `references/*.md` (director playbook, retention hooks, dual-aspect QA, TTS, thumbnails), `scripts/` (`thumbnail.mjs` + test, `quick-render.sh`) |
| `docs/` | GitHub Pages root (`.nojekyll`): mostly generated, plus docs |
| `plugin.json`, `mcp_config.json`, `.claude-plugin/`, `.cursor-plugin/` | plugin and MCP manifests |

Generated files: never hand-edit.

| Generated | By | Edit instead |
|---|---|---|
| `styles/INDEX.md`, `skills/explainer-video/references/style-catalog.md` | `npm run build:catalog` | `styles/*/style.json` |
|`README.md`, `docs/i18n/README.*.md` (9 locales)|`build:readmes`|`core/scripts/build-readmes.mjs`, `i18n-packs.mjs`, `styles/*/style.json`|
|`docs/index.html`, `styles-data.js`, `sitemap.xml`, `robots.txt`, `runtime/`, `vendor/`, `demos/`, `trailer/*.html`|`build:gallery`|`core/scripts/build-gallery.mjs`, `i18n-packs.mjs`, `core/runtime/`, `core/trailer/*.html`, `styles/*/` (demo, `style.json`, embedded `STYLE.md`)|
|`docs/cards/*.webp`, `docs/readme/stations/*`, `docs/readme/cover-*`|`build:cards`|the demos. Existing cards are skipped (delete the `.webp`, or `-- --force` for all); banners and covers are rewritten every run|

- Hand-maintained under `docs/`: `*.md`, `thumbnails/**` (no generator), `logo.svg`, `og-cover.png`, `readme/sponsors/`, `readme/trailer-hero.webp`, `trailer/launch-trailer-16x9.mp4`.
- Order: cards -> catalog -> gallery -> readmes (gallery and readmes read card availability from `docs/cards`).
- After touching `core/runtime/*`, a demo, `STYLE.md` or `style.json`, run `build:gallery`; the local gallery iframes `docs/demos/`, not `styles/*/demo`. No test compares the copies. `docs/runtime` differs from `core/runtime` only by two rewritten `three` import lines; files deleted from `core/runtime` linger in `docs/runtime`. Without `node_modules` it still reports success but vendors nothing; every run rewrites the `sitemap.xml` `lastmod`.

## Development Commands

```bash
npm ci                           # first: three@0.170 (served as /node_modules/three) + playwright-core (no browser download); `npm install` rewrites the stale lockfile
npm run serve                    # 127.0.0.1:4173 (-- --port N): /docs/index.html gallery, /styles/<id>/demo/index.html stage; / is 404. `gallery` = same
node core/cli.mjs list           # list templates
node core/cli.mjs render <style-id|file.html> --out out/x.mp4 [--aspect 16:9|9:16|both] [--fps N] [--voice] [--silent]
node core/cli.mjs <owner/repo|URL|.> [--style macbook|skyline|cli]     # repo -> launch video
node core/build-film.mjs <style-id|html> --out out/x.mp4 [--aspect 16:9|9:16] [--fps N] [--no-voice] [--bgm NAME] [--skip-qa] [--webp f] [--poster f]
node core/render/render-video.mjs <target> --out f.mp4 [--aspect --fps --duration --scale --webp --poster --audio]   # raw capture, no QA or mix
node core/render/readcheck.mjs <style-id|html|dir>[?query] --aspect both   # QA gate: JSON report, exit 1 on fail
node core/mcp/server.mjs         # MCP stdio server; not `npm run mcp` (npm's banner on stdout breaks JSON-RPC)
npm run build:cards && npm run build:catalog && npm run build:gallery && npm run build:readmes   # regenerate artifacts, in this order
npm run trailer                  # out/showcase/launch-trailer-16x9.mp4 (reuses clips cached in $TMPDIR/explainer-sizzle-cache-v6, so demo edits can be ignored)
npm test                         # full suite (heavy; see Testing & QA)
npm run test:thumbnails          # pure-Node thumbnail tests
```

- In the CLI, voice is opt-in (`--voice`); in `build-film.mjs` it is on unless `--no-voice`. CLI `--silent` or `--duration` bypasses `build-film`: no readcheck, no audio. `--webp` with `--aspect both` writes both aspects to one path (second overwrites).
- Default output, relative to the cwd: `render`/style-id mode `./out/<slug>-16x9.mp4` (or `-9x16`); repo mode `./out/<name>-launch.mp4` (aspect suffix only with `both`).
- Spell aspects exactly `16:9`/`9:16`. Only `cli.mjs` and `readcheck.mjs` expand `both`; `build-film`/`render-video` silently render 16:9.
- No linter, formatter, type-checker or CI is configured; don't add one unasked.

## Code Conventions & Common Patterns

### Formatting and naming (habitual; nothing enforces it: match the file you edit)
- `core/**` `.mjs`/`.js`: 2-space indent, double quotes, semicolons, trailing commas, `node:` import specifiers, header comment naming the file.
- `skills/explainer-video/scripts/*.mjs` and `docs/thumbnails/**` (except `gallery.js`/`tryout.js`: 2 spaces, semicolons): 1-space indent, single quotes, no semicolons. Python (`core/audio`): 4 spaces, `argparse` CLIs. LF endings (`.gitattributes`).
- camelCase functions (`drawX`, `createX`, `buildX`); `PascalCase` classes/namespaces (`ExplainerStage`, `Easing`, `PhysicalMaterials`); `UPPER_SNAKE` constants; `_private` members; UPPER page globals; snake_case MCP tool names; `build:<thing>` npm scripts. Style ids are kebab-case and identical in the directory name, `style.json` `id` and `ExplainerStage({ id })`.
- Commits: `type(scope): subject`, scope optional (`feat`, `fix`, `docs`, `chore`; also `polish`, `seo`, `style` in history). No PR template.

### Scene contract (every `styles/*/demo/index.html`)
1. **Frame = pure function of `t` (seconds).** No `Math.random`, `Date.now`, `new Date`, `performance.now`, timers or rAF in a demo. Use `createRng(seed)` (Mulberry32), `hashSeed`, `noise2D(x, y, seed)`, `sceneWindow(t, start, end)` from `core/runtime/motion.js` and `resolveScene(t, scenes)` from `cinema.js`. Only `Math.random(` and `Date.now(` are regex-checked by tests; the rest is on you.
2. **Both aspects.** Size from `st.W`/`st.H`, branch on `st.isPortrait`, keep text inside `st.safe` (`{x,y,w,h,left,right,top,bottom}`; insets 16:9 x96/top72/bottom92, 9:16 x72/top140/bottom220).
3. **Register text.** Draw via `st.drawText`/`drawChip`/`drawParagraph` (or `[data-rc]` nodes inside `st.domLayer`) so readcheck sees it; `decorative: true` exempts watermarks. Wrap beats in `st.useCamera({ zoom, x, y, shake, t }, fn)`.
4. **Paint your own background.** The stage clears to transparent every frame; `meta.bg` is stored but never drawn. The 2D canvas sits above `glContainer`/`domLayer`, so an opaque fill hides them: set `stage.wrapper.style.background` for those scenes.
5. **Audio metadata** on the stage options: `events: [{ t, sfx, gain, pan }]`, `bgm`, `narration` (`st.meta.bgm = ...` also works). Valid BGM beds = keys of `CHORD_PROGRESSIONS` in `core/audio/synth_audio.py`; SFX names are in its `--sfx` help.
   - Unknown names fall back silently (`editorial_pulse`, `stamp`); several committed demos use such names (`sub_hit`, `ping`, `type_tick`, `kinetic_drums`, `minimal_zen`), don't copy them.
   - `style.json` `bgm`/`fps` are catalog metadata only: audio uses the demo's `meta.bgm` (unset = `editorial_pulse`, `"none"` = no bed), fps comes from `--fps`.
   - Narration voice: `st.meta.lang` = `en` (default), `en-female`, `zh` or `zh-female`; any other value gets the English voice (the constructor drops `lang`, and `build-film` passes no `--voice` to TTS). Keep narration shorter than `duration`: the mux cuts the rest.
6. **3D.** `createPhysicalWorld(preset, opts)` (`physical-world.js`), `createThreeStage(stage, opts)` (`three-helpers.js`); both throw without WebGL. `world.renderToStage(st)` and `drawPhysicalCaption(st, ...)` need `st.width`, but the stage exposes `W`/`H` (the caption otherwise draws nothing and readcheck still passes): alias with `Object.defineProperties(st, { width: { get: () => st.W }, height: { get: () => st.H } })`.
7. Set `duration`/`events` in the constructor options: `DUR`/`EV` globals are snapshotted at construction. `READY` flips on the first `seekTo` inside `start()`, so finish asset loading (top-level `await img.decode()`) before `.start()`.
8. Import the runtime by absolute URL (`/core/runtime/stage.js`), never from `docs/`, in static `from` clauses; three via `/node_modules/three/…` (bare `three` needs the demo's own import map). `build:gallery` rewrites only those forms: any other `/core/runtime/` or `/node_modules/` text in a demo (dynamic `import()`, comment) fails `npm test`.

To learn a style, read its `STYLE.md` (free-form design notes) and `style.json`, then grep or range-read the demo. Smallest reference demo: `styles/cyberpunk-glitch/demo/index.html` (5.7 KB; the median demo is ~32 KB; its `sub_hit` cues are invalid, use `sub_drop`). Never read these whole, and truncate grep output from them: demos with base64 lines (`finance-diorama-3d` 3.4 MB, `vox-halftone` 1.6 MB, `polity-year-morph` 307 KB, `casually-minimal-doodle`, `wealth-compounding`, `lemmino-noir-dossier`) and the generated `docs/styles-data.js` (~920 KB), `README.md` (~93 KB), `docs/index.html` (~86 KB).

### Code patterns
- **Runtime (`core/runtime`)**: named exports only, no async, no `throw`; only `createShaderBackdrop` degrades silently without WebGL. State is mutable fields on the `ExplainerStage` instance plus module caches keyed by seed. Helper signatures vary (first argument `stage`, `ctx`, `t` or a preset name; most end in `opts = {}`): check before calling.
- **Node (`core/*.mjs`, `render`, `scripts`)**: functions take one options object (`renderExplainer({ target, aspect, ... })`); async/await, lazy `await import()` for heavy modules. Browser jobs run through `withBrowser(job, shared)` (`browser.mjs`): a passed `browserInstance` is never closed, a browser it launches (none passed, or a stall retry) is closed in `finally`; load scenes with `openScene()` and call into them with `evaluateWithin()`. ffmpeg frame pipe uses `spawn` with `drain` backpressure; Python and muxing use `execFileSync`. Libraries throw `Error`; only entry points call `process.exit` (top-level `.catch -> console.error -> exit(1)`). `repo-ingest.mjs` deliberately swallows network/git errors and falls back to placeholder metadata, so a mistyped repo still renders. No DI container, no global store.
- **Repo-payload demos**: `bindRepoPayload(stage, defaults, onChange)` returns a getter; its built-in caption/narration update needs `stage.captions`, which `ExplainerStage` does not set. A new launch style also goes into `LAUNCH_COMPATIBLE_STYLES` in `core/cli.mjs`.
- `core/cli.mjs`, `core/mcp/server.mjs` (reads stdin), `core/scripts/build-launch-trailer.mjs` and `skills/explainer-video/scripts/thumbnail.mjs` run on import (no direct-run guard): never import them.

### Adding or changing a style
1. `styles/<kebab-id>/` with `style.json`, `STYLE.md`, `demo/index.html`. All 132 `style.json` carry `id station stationTitleEn stationTitleZh order titleEn titleZh taglineEn taglineZh palette bgm bestForEn bestForZh demoTitleEn demoTitleZh duration supports tech`; optional: `benchmarkChannel`, `fps`, `darkHorses`, `featured`/`featuredRank`. Tests enforce: unique `id`, both titles, `palette` >= 3 colors, `supports` exactly `["16:9","9:16"]`, STYLE.md and demo present, 132 styles, exactly 8 distinct `station` values, 100 styles with a `benchmarkChannel` (`name`, unique `handle` = `@name`, `url` = `https://www.youtube.com/<handle>`; any `referenceVideo` on youtube.com). By convention `order` is unique (1..N), `duration` is 18-24 s and the demo sets the same `bgm`.
2. `node core/render/readcheck.mjs <id> --aspect both` until `"passed": true`.
3. Regenerate: `build:cards` -> `build:catalog` -> `build:gallery` -> `build:readmes`.
4. Update hard-coded counts: `rg -n --hidden --no-unicode '\b132\b' core skills plugin.json .claude-plugin .cursor-plugin docs/thumbnails/*.html` (without `--no-unicode`, counts touching CJK text such as `132개` are missed; ignore the `core/trailer` pixel offset and the generated `style-catalog.md`). Tests also pin 100 benchmarks and 8 stations; "32 developer styles" (132 - 100) is in `SKILL.md` and `i18n-packs.mjs`.
5. Add the matching thumbnail case by hand (`docs/thumbnails/cases.js`, `frames/NNN.js`, `covers/NNN-<id>.jpg`, `proofs/NNN.jpg`, and its number in a `recipes.js` group, else `recipe()` throws). `thumbnail.test.mjs` requires case slugs to equal the ids in the generated `docs/styles-data.js`, so run `build:gallery` first.
6. `npm test` and `npm run test:thumbnails`.

Renaming or removing a style: ids are also hard-coded in `build-readme-assets.mjs` (hero covers; throws), `i18n-packs.mjs` `showcase` (tested) and `build-readmes.mjs` `README_TOP12_IDS` (silently dropped); `docs/cards/<id>.webp` is not pruned.

### Release and metadata
- Bump `4.0.0` together in `package.json`, `plugin.json`, `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json` and the hard-coded string in `core/cli.mjs`; no test checks they match, and the MCP `serverInfo.version` is a separate `1.0.0`. `package-lock.json` root version is stale (1.0.0). `.claude-plugin/*` still use `kaomei` URLs; the canonical org is `doorlessai`.
- Root `plugin.json` allows only a fixed key set and exactly 3 `suggestedPrompts`; `SKILL.md` must stay under 24,000 bytes; Renoise/OpenSpeaker sponsor blocks in `SKILL.md` and the generated READMEs are asserted by tests. Change these deliberately.
- i18n: `core/scripts/i18n-packs.mjs` (en, zh-CN, ja, ko, fr, pt-BR, tr, id, es) feeds both `build:gallery` and `build:readmes`. `README_PACKS` is complete only for en and zh-CN; other locales spread `{...en, ...override}`, so a missing key silently shows English. Each locale must contain "100+" in `pill`, `h1`, `search`, `studioLead` (tested).

## Important Files

- Entry points: `core/cli.mjs` (bin), `core/build-film.mjs`, `core/render/render-video.mjs`, `core/render/readcheck.mjs`, `core/render/server.mjs` (static server; `resolvePythonBin`), `core/mcp/server.mjs`.
- Contracts: `core/runtime/stage.js` (page globals, aspect presets, `st` API), `core/runtime/motion.js` (determinism helpers), `core/tests/run-all-tests.mjs` (style schema, manifest rules, hard-coded counts).
- Agent-facing docs: `skills/explainer-video/SKILL.md`, `skills/explainer-video/references/director-playbook.md` (pacing, retention, type budget), `references/dual-aspect-qa.md`, `styles/INDEX.md` (catalog).
- Config: `package.json`, `plugin.json`, `mcp_config.json` (`node ${PLUGIN_ROOT}/core/mcp/server.mjs`; the only MCP wiring, the Claude/Cursor manifests declare skills only), `.claude-plugin/`, `.cursor-plugin/plugin.json`, `.gitignore`, `.gitattributes`.

## Runtime/Tooling Preferences

- Node ESM (`"type": "module"`) + npm only (`package-lock.json` v3). Node >= 20 in practice (locked `playwright-core` 1.65.x requires it; the code itself needs >= 18.3). No Bun/pnpm/yarn, TypeScript or bundler.
- Dependencies: `playwright-core` (drives a local browser) and `three`. Nothing else: no MCP SDK, no arg-parsing library.
- System tools, not installed by npm: Chrome/Chromium/Edge (`CHROME_PATH`, silently ignored if missing, else per-OS paths, else Playwright's own Chromium), `ffmpeg` + `ffprobe` on `PATH` (no override), Python 3 with `numpy`, `scipy`, `Pillow`, `edge-tts` (listed in `environment.yml`; override interpreter with `EXPLAINER_PYTHON` or `PYTHON`; `build-launch-trailer.mjs` and `build-readme-assets.mjs` pick a Python with numpy/PIL). Audio steps take the first Python 3 without checking packages (only readcheck probes numpy/PIL), so set `EXPLAINER_PYTHON` for a venv. Per platform: offline TTS uses `say` (macOS) or `espeak-ng`; `thumbnail.mjs --jpeg` uses `swift` on macOS, headless Chrome elsewhere; trailer fonts come from macOS, Windows (also through WSL) or Liberation/DejaVu.
- On the WSL/RTX 5080 laptop, run renders, the trailer and tests inside the `explainer-video` conda env from `environment.yml` (`conda activate explainer-video` or `conda run -n explainer-video …`). Outside it `python3` is Homebrew's (no numpy), headless Chrome hangs on the WSLg display, and nothing uses the GPU.
- Env vars: `CHROME_PATH`, `EXPLAINER_CHROME_ARGS` (extra Chrome switches), `EXPLAINER_REQUIRE_GPU` (fail unless the WebGL renderer contains it, e.g. `NVIDIA`), `EXPLAINER_BROWSER_ATTEMPTS` (tries per page job when Chrome stalls, default 1), `EXPLAINER_ISOLATE_PAGES` (`1`: a Chrome per browser context; avoids the Mesa D3D12 WebGL teardown deadlock), `EXPLAINER_VIDEO_ENCODER` (`libx264` default, `h264_nvenc`), `EXPLAINER_PYTHON`/`PYTHON`, `EXPLAINER_STUDIO_HTML`, `GITHUB_TOKEN` (repo lookups), `OPENSPEAKER_API_KEY`. Nothing loads `.env`; never commit keys or `.env`.
- Renders run offline. Network is used only by edge-tts, repo/URL ingest (GitHub API, `gh`, page fetches) and OpenSpeaker (`--allow-network`). Write renders to `out/` (gitignored, like `renders/` and `tmp/`).
- `edge-tts` failures, including a missing module, fall back silently to `say`/`espeak-ng`, or to silence without them, so a voiced film can come out robotic or mute.

## Testing & QA

- **`npm test`** = `core/tests/run-all-tests.mjs`: custom sequential runner on `node:assert/strict`, 8 groups, fail-fast, no filter flags. Groups: motion/RNG repeatability; style schema + determinism regex; MCP over stdio; manifests, `SKILL.md` size, sponsor URLs; audio pipeline; readcheck on every style x both aspects; generated docs/READMEs/gallery; CLI + trailer.
  - Needs `npm ci`, Chrome with WebGL, ffmpeg, Python numpy/scipy/Pillow. Group 8 also asserts the git `origin` resolves to `doorlessai/explainer-video` and that `out/showcase/launch-trailer-16x9.mp4` exists (gitignored; built by `npm run trailer`). It therefore fails on forks and fresh clones: environmental, not a regression. On a fork it stops before the payload and trailer QA, so after runtime changes also run `node core/render/readcheck.mjs core/trailer/index.html --aspect both`.
  - New group: `async function testX()` with a `"\n[N/8] ..."` header, `assert.*(cond, "message")`, `pass("label")`; register in `main()` and update the hard-coded `/8`.
- **`npm run test:thumbnails`**: `node:test`, no dependencies, not part of `npm test`. One case: `node --test --test-name-pattern='<text>' skills/explainer-video/scripts/thumbnail.test.mjs`; the "Bundled illustrations" and "Filtered frame choices" cases also need `--test-name-pattern='One finished image'`.
- **readcheck** is the per-change gate (`--aspect both`). Sample counts differ (CLI 8; `render`/`build-film` gate 6, requested aspect only; `npm test` 6), so passing one does not guarantee another. Per aspect it loads `?aspect=...&capture=1` at 0.5x and fails on registered text within 14 px of a frame edge or beyond, two texts overlapping > 32% of the smaller box (`stamp` exempt), a blank frame (pixel std < 4.5) or frozen output (mean frame diff < 1.2). Raw `ctx.fillText`, `st.safe` margins and asynchronous page errors after load go unchecked; a load error or a throw at `t=0` fails with `Page error: …` (a `TimeoutError` means the scene hung). Fix and rerun until `"passed": true` (SKILL.md caps auto-repair at 3 passes).
- No coverage tooling, no CI (`.github/` absent), no pixel-level determinism check, no test that renders an MP4 (group 8 only checks the size of the pre-built trailer), checks loudness or compares `docs/` copies and manifest versions with their sources. Short real render: `node core/render/render-video.mjs <id> --out out/x.mp4 --duration 1 --fps 10`.

| You changed | Run |
|---|---|
| `core/runtime/*` | readcheck on affected styles -> `npm run build:gallery` -> `npm test` |
|`styles/<id>/demo/index.html`|`readcheck <id> --aspect both` -> `build:gallery` (+ delete `docs/cards/<id>.webp` and `build:cards` if the look changed) -> `npm test` (its group 2 is the only automated `Math.random(`/`Date.now(` check; readcheck skips it)|
|`render-video.mjs`, `build-film.mjs`, `cli.mjs`|short real render (above); `npm test` only runs their help/`list` output|
| `style.json`, added/removed style | full generator chain, update counts and `docs/thumbnails/cases.js` -> `npm test` + `npm run test:thumbnails` |
|generators, `i18n-packs.mjs`|run that generator (`i18n-packs.mjs`: `build:gallery` and `build:readmes`), review `git diff` -> `npm test`|
| `SKILL.md`, `core/audio`, `core/mcp`, manifests | `npm test` |
| `docs/thumbnails/**`, `thumbnail.mjs` | `npm run test:thumbnails` |
| `README.md` | don't edit; change `build-readmes.mjs`/`i18n-packs.mjs`, then `npm run build:readmes` |
