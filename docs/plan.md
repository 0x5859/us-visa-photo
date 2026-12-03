# U.S. Visa Photo Helper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One self-contained HTML file that guides a person, live, to a U.S.-visa-compliant photo and exports a compliant JPEG and a 4×6 print sheet.

**Architecture:** Vanilla ES modules in `src/`, bundled by esbuild into one IIFE and inlined, together with gzip+base64 copies of the MediaPipe WASM, the two models and two fonts, into `dist/us-visa-photo.html` by `build.mjs`. Pure logic (rules, crop solver, checks, guidance, export math, pixel statistics) is DOM-free and unit-tested with `node --test`; browser behaviour is tested with Playwright against the built file over `file://`.

**Tech Stack:** JavaScript (ES2022), MediaPipe Tasks Vision 1.2.3 (Face Landmarker, Image Segmenter / selfie segmenter), esbuild, Node 24 test runner, Playwright (system Chrome + Playwright WebKit/Firefox), fonts Inter + JetBrains Mono (fontsource variable).

**Spec:** `docs/design.md`

## Global Constraints

- Output is a single file `dist/us-visa-photo.html`; it must work opened from `file://` (no fetch of sibling files, no ES-module `src=`, no network).
- Head height (chin → top of hair) 50–69 % of image height; eye height (bottom → eye line) 56–69 %.
- JPEG, square, 600–1200 px, sRGB 24-bit, ≤ 240 000 bytes, compression ratio ≤ 20:1 (bytes ≥ W·H·3/20).
- Print: 2×2 in at 300 ppi; sheet 6×4 in landscape = 1800×1200 px.
- Never alter pixels beyond crop/resize; never pad with synthetic background.
- Nothing leaves the device; no analytics; no external URLs at runtime.
- Not branded as, or styled to imitate, the U.S. Department of State; visible "not affiliated" note.
- Fonts: Inter (UI), JetBrains Mono (numbers/readouts), embedded as base64 woff2.
- All user-facing strings in `src/strings.js`.

## Review Focus

1. Phone in portrait (video H > W) or rotated mid-session — overlay, crop and checks follow the new dimensions. → Task 2 test `portrait frame crop`, Task 7 e2e `portrait camera`.
2. Front camera — preview mirrored, saved photo not; "move to your left/right" must be the subject's left/right in both modes. → Task 4 test `direction words`, Task 7 e2e `mirrored preview, unmirrored export`.
3. No live camera (http:// or `file://` on a phone, permission denied, no device, old browser without WASM SIMD / DecompressionStream) — clear message plus the camera-app/upload fallback, never a blank page. → Task 8 e2e `fallback when getUserMedia missing`, `permission denied`.
4. iPhone uploads: 4032×3024 JPEG with EXIF rotation, or HEIC on a browser that can't decode it — correct orientation, bounded memory, readable error. → Task 8 e2e `exif rotated upload`, `undecodable file`.
5. Head too close to the frame edge (hair touching the top, person too close) — instructions, never a crop that cuts the head or extends past the frame. → Task 2 tests `infeasible: needs room above`, `too close`.

---

### Task 1: Scaffold and vendored assets

**Files:**
- Create: `package.json`, `.gitignore`, `scripts/fetch-models.mjs`, `vendor/models/` (downloaded)

- [ ] **Step 1:** `npm init -y`; `npm i -D esbuild playwright @mediapipe/tasks-vision@1.2.3 @fontsource-variable/inter @fontsource-variable/jetbrains-mono` (pin exact versions in package.json).
- [ ] **Step 2:** `scripts/fetch-models.mjs` downloads to `vendor/models/`:
  `face_landmarker.task` ← `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
  `selfie_segmenter.tflite` ← `https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`;
  records SHA-256 in `vendor/models/SHA256SUMS`; on re-run verifies instead of re-downloading.
- [ ] **Step 3:** Verify: `node scripts/fetch-models.mjs` prints both files with sizes and "ok"; `ls node_modules/@mediapipe/tasks-vision/wasm` lists `vision_wasm_internal.{js,wasm}`.

### Task 2: Rules and crop solver

**Files:** Create `src/rules.js`, `src/crop.js`; Test `tests/unit/crop.test.mjs`

**Interfaces — Produces:**
- `RULES = { head:{min:0.50,max:0.69}, eye:{min:0.56,max:0.69}, px:{min:600,max:1200}, maxBytes:240000, maxCompression:20, printInches:2, printDpi:300 }`
- `cropFromRatios(head, r, e) → {left, top, side}` where `head = {topY, eyeY, chinY, centerX}` (frame px), `side = (chinY-topY)/r`, `top = eyeY-(1-e)*side`, `left = centerX-side/2`.
- `solveCrop(head, frame, opts?) → {ok, left, top, side, r, e, issues}`; `frame = {w,h}`; `issues ⊆ ['too-close','too-far','room-above','room-below','room-left','room-right']`. Grid search r∈[0.53,0.66], e∈[0.58,0.67] (safety margins inside the official range), step 0.0025, nearest to target (0.59, 0.625); feasible ⇔ crop inside frame and head-top margin ≥ 0.02·side and side ≥ 600. If none feasible, return the target crop with the issues it violates.

- [ ] **Step 1: failing tests** — `centred head in 1920×1080 → ok, r≈0.59, e≈0.625`; `crop always contains head top with margin`; `infeasible: needs room above` (topY=5 → issues includes 'room-above', ok=false); `too close` (head 900 px tall in 1080p → 'too-close'); `too far` (head 200 px → 'too-far'); `portrait frame crop` (1080×1920 frame works); `ratios of returned crop are within RULES`.
- [ ] **Step 2:** `node --test tests/unit` → FAIL (module missing). **Step 3:** implement. **Step 4:** PASS.

### Task 3: Measurements from landmarks, mask and pixels

**Files:** Create `src/measure.js`, `src/segment.js`, `src/pixels.js`; Test `tests/unit/measure.test.mjs`, `tests/unit/pixels.test.mjs`

**Interfaces — Produces:**
- `measureFace(landmarks, matrix, blendshapes, frame) → Face`; `landmarks` = MediaPipe normalized list (478); `Face = {eyeL, eyeR, eyeY, eyeMidX, ipd, irisPx, chinY, foreheadY, faceLeftX, faceRightX, centerX, yaw, pitch, roll, blend}` (frame px, degrees). Conventions: `yaw>0` subject turned to their left; `pitch>0` chin down; `roll>0` head tilted toward the subject's left shoulder. Landmark ids: iris 468/473, chin 152, forehead 10, cheeks 234/454, nose tip 1. Pose from the transformation matrix; axis convention confirmed empirically in Task 6.
- `estimateHeadTop(face) → y` = `foreheadY − 0.33·(chinY − foreheadY)`.
- `headTopFromMask(mask, size, roi, face) → y|null` — `mask` Float32Array size×size person probability, `roi = {x,y,side}` frame px; robust top (20th percentile of per-column first p>0.5 over the central 60 % of face width); null if not above forehead or > 0.6·face height above it.
- `backgroundStats(rgba, mask, size, region) → {meanL, chroma, std, edgeFrac, shadowRatio, n}` over pixels with p<0.2 inside `region` (ROI px).
- `faceLight(rgba, w, h, pts) → {meanL, ratio, darkerSide, clipFrac}` — `pts` = sample regions on each cheek/forehead side in ROI px; `darkerSide` in image terms ('left'|'right').
- `sharpness(gray, w, h) → number` (variance of 4-neighbour Laplacian).
- `estimateDistanceM(irisPx, frame) → number` — focal ≈ 0.78·max(w,h) px, iris 11.7 mm.

- [ ] **Step 1: failing tests** — `level eyes → roll 0`; `image-right eye lower → roll > 0`; `head top estimate above forehead`; `mask top found within tolerance` (synthetic disc mask); `mask without head returns null`; `white background → meanL>240, chroma<0.02`; `grey wall → meanL≈128`; `striped background → edgeFrac high`; `half-dark face → ratio>1.4, darkerSide`; `blurred texture has lower sharpness than sharp`.
- [ ] **Step 2–4:** fail → implement → pass.

### Task 4: Checks and guidance

**Files:** Create `src/config.js`, `src/checks.js`, `src/guidance.js`, `src/strings.js`; Test `tests/unit/checks.test.mjs`, `tests/unit/guidance.test.mjs`

**Interfaces:**
- Consumes: `Face`, `solveCrop` result, stats from Task 3.
- Produces: `evaluate(a, ctx) → Check[]`, `a = {faces, face, crop, bg, light, sharp, motion, distanceM}`, `ctx = {mode:'helper'|'solo'}`; `Check = {id, status:'pass'|'warn'|'fail'|'na', key, vars, blocking}`. Ids in priority order: `face, single, framing, resolution, yaw, pitch, roll, eyes, mouth, smile, gaze, light, exposure, background, sharp, still, distance`. Thresholds live in `THRESHOLDS` in `config.js` (yaw 6/10°, pitch 8/12°, roll 4/7°, blink 0.5/0.65, jawOpen 0.12/0.2, smile 0.3/0.5, gaze 0.45, light ratio 1.2/1.45, bg meanL 175/145, chroma 0.10/0.18, std 10/20, edgeFrac 0.02/0.06, shadow 0.93/0.85, distance warn < 0.45 m).
- `class Guide { update(checks, now) → {primary, ready, stableMs} }` — primary = first failing (then warning) check by priority, held ≥ 900 ms unless resolved; `ready` = no blocking fail and `still` passing; `stableMs` = time `ready` has been continuously true.
- `t(key, vars)` in `strings.js`; direction words resolved from subject's perspective (`yaw>0` → "turn your head slightly to your right").

- [ ] **Step 1: failing tests** — `all good → ready`; `no face → primary face`; `two faces → single fail`; `framing issue room-above → helper: aim higher / solo: move down`; `direction words` (centerX left of crop target in raw frame → solo says "move to your left"); `blink 0.8 → eyes fail`; `primary held 900 ms`; `warn doesn't block ready`.
- [ ] **Step 2–4:** fail → implement → pass.

### Task 5: Export math

**Files:** Create `src/export.js`; Test `tests/unit/export.test.mjs`

**Interfaces — Produces:**
- `byteWindow(side) → {min: ceil(side²·3/20), max: 240000}`
- `async encodeInWindow(encode, side) → {blob, quality, bytes, ratio, ok}` — `encode(q) → Promise<Blob>`; binary search q∈[0.5,1.0] (7 iterations) for the highest q with bytes ≤ max; `ok` iff min ≤ bytes ≤ max.
- `setJfifDensity(u8, dpi) → Uint8Array` — patch APP0 JFIF density (units=1) or insert an APP0 after SOI.
- `printSheetLayout() → {w:1800, h:1200, slots:[{x:225,y:300,size:600},{x:975,y:300,size:600}]}`

- [ ] **Step 1: failing tests** — `600 window = 54000..240000`; `1200 window min = 216000`; `encoder picks highest fitting quality` (fake encoder bytes = q·300000); `ok false when even q=1 is under min`; `JFIF patched to 300 dpi`; `APP0 inserted when missing`; `sheet slots are 2 in at 300 dpi and inside sheet`.
- [ ] **Step 2–4:** fail → implement → pass.

### Task 6: Embedded assets, vision runtime, single-file build

**Files:** Create `src/assets.js`, `src/vision.js`, `src/index.html`, `src/styles.css`, `build.mjs`; Test `tests/e2e/smoke.mjs`, `tests/e2e/fixtures.mjs`

**Interfaces — Produces:**
- Assets in the HTML as `<script type="application/octet-stream" id="a-…" data-gz>base64</script>`; `loadAsset(id) → Promise<Uint8Array>` (base64 decode, gunzip via DecompressionStream).
- `createVision() → Promise<Vision>`; `Vision = {detectVideo(source, tsMs), detectImage(source), segment(canvas256) → Float32Array(65536)}`; Face Landmarker GPU→CPU fallback, numFaces 2, blendshapes + matrices; segmenter CPU, confidence masks. WASM loader and binary passed as blob: URLs.
- `node build.mjs` → `dist/us-visa-photo.html` (prints size).
- `tests/e2e/fixtures.mjs` builds test images in `/tmp/visa_photo_test/` from a downloaded portrait: compliant (person composited on off-white), dark background, rotated 8°, blurred, half-shadowed, two faces, no face; and `.y4m` clips of each for Chrome's fake camera.

- [ ] **Step 1:** `smoke.mjs` (Playwright, system Chrome, `file://`) asserts: page shows start screen; `window.__visa.selfTest()` returns a face with 0.4<ipd/width… and a mask; no console errors. Run → FAIL.
- [ ] **Step 2:** implement assets/vision/build; **Step 3:** smoke PASS in Chrome, WebKit, Firefox.
- [ ] **Step 4:** pose-convention probe in smoke: face moved to upper-left vs lower-right flips matrix translation signs as expected; image rotated +8° yields roll > 0 per `measureFace`. Fix the matrix mapping in `measure.js` if not.

### Task 7: Live camera screen

**Files:** Create `src/camera.js`, `src/live.js`, `src/overlay.js`, `src/voice.js`, `src/capture.js`, `src/main.js`; Test `tests/unit/capture.test.mjs`, `tests/e2e/live.mjs`

**Interfaces:**
- `openCamera({facing, deviceId}) → {stream, video, track, settings}`; requests `width/height ideal 3840×2160`; `listCameras()`; `grabFrame(video) → HTMLCanvasElement` at native size.
- `AutoCapture` (pure): `update({ready, stableMs}, now) → {state:'idle'|'arming'|'countdown'|'fire', count}`; countdown 3 s after 800 ms stable; cancels if ready=false for 2 consecutive updates.
- Live loop: analysis canvas long side 640; landmarks every frame; segmentation + pixel stats every 200 ms; EMA α=0.4 on positions/angles; overlay draws crop square (green/amber/red), eye band, head-top/chin ticks; inset preview of the crop; primary message (aria-live) + checklist; voice per Guide changes (≥ 2.5 s apart, same message ≤ every 6 s).
- Capture: burst 5 frames, pick max sharpness with both blinks < 0.5, then `analyzeStill(canvas)` (Task 8).
- `main.js`: start screen (mode choice helper/solo, preparation tips, privacy and not-affiliated notes, start camera / use a photo), screen switching, camera picker + flip, zoom slider when `track.getCapabilities().zoom` exists, voice and auto-capture toggles, wake lock while live.

- [ ] **Step 1:** unit `capture.test.mjs`: `fires after 800 ms + 3 s`; `cancel on 2 bad frames`; `single glitch tolerated`. FAIL → implement → PASS.
- [ ] **Step 2:** e2e `live.mjs` with Chrome fake camera on the compliant clip: checklist reaches ready, countdown, review screen appears; dark-background clip shows background instruction and never fires; `portrait camera` clip (1080×1920) works; `mirrored preview, unmirrored export` (front camera: video CSS transform scaleX(-1), exported image matches source orientation).

### Task 8: Still analysis, review screen, export, fallback

**Files:** Create `src/still.js`, `src/review.js`; Modify `src/main.js`; Test `tests/e2e/review.mjs`

**Interfaces:**
- `analyzeStill(canvasOrBitmap) → {face, headTopY, crop, checks, source}` — landmarks on a ≤1600 px copy, segmentation on head ROI.
- Review renders crop at chosen size (600 default; 800/1000/1200 options), template overlay, measurements, checks, self-checklist, sliders `head` [0.50,0.69] and `eye` [0.56,0.69] (clamped to crops inside the image), downloads `us-visa-photo-600x600.jpg` and `us-visa-photo-print-4x6.jpg`.
- Fallback: `<input type=file accept="image/*" capture="user">` and plain picker; decode via `createImageBitmap(file, {imageOrientation:'from-image'})`, downscale to ≤ 4000 px long side.

- [ ] **Step 1:** e2e `review.mjs`: download is JPEG 600×600, 54 000 ≤ bytes ≤ 240 000, JFIF 300 dpi; re-analysing the download gives head 0.50–0.69, eye 0.56–0.69; sliders move the overlay and re-export; `fallback when getUserMedia missing` (delete `navigator.mediaDevices` → fallback panel visible); `permission denied` (init script rejecting NotAllowedError → message + fallback); `exif rotated upload` (orientation-6 JPEG → upright face found); `undecodable file` → readable error.
- [ ] **Step 2:** implement; **Step 3:** PASS in Chrome, WebKit, Firefox.

### Task 9: Cross-browser and visual verification

- [ ] Run all unit + e2e suites; screenshots of start, live (desktop + 390×844 phone viewport), review, in light and dark; inspect them.
- [ ] iOS Simulator (if available): open the built file through a temporary `localhost` static server, confirm load, model init, upload flow on iOS WebKit; confirm Files-app preview of a local HTML does not run scripts.

### Task 10: README

- [ ] `README.md`: what it is; how to open on Windows/Mac; how to use phones (Continuity Camera, Phone Link, static https hosting); requirements it checks and which it can't; privacy; building from source (`npm ci && node scripts/fetch-models.mjs && node build.mjs`, `npm test`); requirements re-check note.
