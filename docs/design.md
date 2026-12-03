# U.S. Visa Photo Helper — design

Approved 2026-11-30. Short design; the implementation plan is in `docs/plan.md`.

## Intent

Let people take a U.S. visa photo themselves, at home, that meets the State
Department rules the first time: live guidance while framing the shot, an
automatic compliant crop, and a JPEG ready for the DS-160 upload (plus a 4×6
print sheet).

## Hard constraints (from the user)

- **No server.** The deliverable is one HTML file opened from disk
  (`file://`). No install, no backend, no build step for the person using it.
- **Real-time guidance** during capture.
- **Cameras on iPhone, Android, Windows and Mac.**

## Consequences of those constraints

- Browsers refuse to load a page's own model/WASM files from `file://`, so every
  asset (app code, MediaPipe WASM, face-landmark and segmentation models, fonts)
  is embedded in the single HTML file (gzip + base64, decoded at start-up).
- iOS does not run scripts in a local HTML file, and Android is inconsistent.
  Phones are supported two ways:
  1. as the computer's camera (Continuity Camera on macOS, Phone Link on
     Windows 11) — the desktop page lists them like any webcam;
  2. by opening the *same file* from any https address (static hosting, no
     server code). All processing still happens on the phone.
- Where live camera access is unavailable (non-secure context, permission
  denied, no camera), the page falls back to the device's own camera app /
  an existing photo via `<input type="file" capture>`, with the same checks
  and crop applied afterwards.

## Approaches considered

| Approach | Verdict |
|---|---|
| Local HTTPS server (Python) serving the app to phones on the LAN | Ruled out by the user ("don't use a server"). |
| Folder of HTML + separate model/WASM files | Doesn't work from `file://`: `fetch` of local files is blocked. |
| Native camera app only, check afterwards | No real-time guidance. Kept only as the fallback. |
| **Single self-contained HTML with embedded models** | **Chosen.** Works from disk on desktop, and unchanged when hosted for phones. |

## Official requirements encoded (`src/rules.js`)

From travel.state.gov "Photos" (visa) page as known; the page was behind a bot
check during the build, so these must be re-checked against it.

- Color, last 6 months, plain white/off-white background, full face directly
  facing the camera, neutral expression, both eyes open.
- No eyeglasses; no hat/head covering unless daily religious wear (full face
  visible, no shadows); no headphones/wireless devices; everyday clothing, no
  uniforms (except daily religious clothing); hearing devices allowed.
- Head height (chin → top of hair): **50–69 %** of image height.
- Eye height (bottom of image → eye line): **56–69 %** of image height.
- Digital file: square, **600–1200 px**, JPEG, sRGB 24-bit, **≤ 240 kB**,
  compression ratio **≤ 20:1** (so ≥ W·H·3/20 bytes; ≥ 54 kB at 600×600).
- Print: 2×2 in (51×51 mm); 600 px at 300 ppi.
- No retouching: the tool only crops and resizes. No background replacement.

## What the app does

1. **Start screen** — what you need (white wall, light, no glasses…), privacy
   note (nothing leaves the device), mode choice: *someone is helping me*
   (rear camera, on-screen guidance) or *I'm alone* (front camera on a stand,
   spoken guidance, hands-free auto-capture). Buttons: start camera, or use
   the camera app / an existing photo.
2. **Live screen** — camera preview; the would-be 2×2 crop drawn around the
   head (green when valid); a small preview of the final photo; one primary
   instruction at a time; a checklist that updates continuously; optional
   voice; auto-capture after holding still for ~1 s with a 3-2-1 countdown;
   manual shutter; camera picker / flip; zoom when the device supports it.
3. **Review screen** — the final photo (unmirrored) with the official template
   overlay, measured head and eye percentages, file facts, quality checks from
   the still, a confirm-yourself checklist (glasses, hats, headphones,
   uniform, hair over eyes), two sliders (head size, eye height) bounded to the
   official ranges, downloads (photo JPEG, 4×6 print sheet), retake.

## Analysis (all on-device)

- MediaPipe Tasks Vision: Face Landmarker (478 landmarks, blendshapes,
  transformation matrix) and the Selfie Segmenter (person mask). WASM SIMD
  build only (Chrome/Edge 91+, Firefox 89+, Safari 16.4+).
- Live frames are analysed on a downscaled canvas (~640 px); the captured
  still is re-analysed at higher resolution for the final crop.
- Measurements: eye line (iris centres), chin (landmark 152), top of head from
  the person mask above the forehead (fallback: forehead + 33 % of face
  height), pose (yaw/pitch/roll), blendshapes (blink, jaw open, smile, gaze),
  face lighting balance and clipping, background brightness / tint /
  uniformity / clutter / shadow from mask-excluded pixels, sharpness
  (Laplacian variance of the face), motion between frames, crop resolution,
  rough camera distance from iris size.
- **Crop solver**: choose head ratio *r* and eye ratio *e* nearest the centre
  of the official ranges, subject to: crop inside the frame, a margin above
  the head, crop ≥ 600 native pixels. Infeasibility drives the framing
  instructions (step back, aim higher, …).
- **Export**: largest JPEG quality that keeps the file ≤ 240 000 bytes, and
  ≥ the 20:1 floor; JFIF density set so the photo prints at 2×2 in.

## Non-goals / anti-goals

- No background replacement, skin smoothing or any other retouching (would
  risk rejection).
- No uploads, analytics, accounts or network access at runtime.
- Not affiliated with, and must not look like, the U.S. Department of State.
- No pretending to detect what can't be detected reliably (glasses, hats,
  uniforms): those are a checklist the person confirms.

## Calls made by the builder (correctable)

- English UI; all strings in one module so translations can be added.
- Default output 600×600 (accepted by DS-160 and required by the DV lottery);
  larger sizes up to 1200 px selectable.
- Print sheet: 6×4 in landscape at 300 ppi with two photos and cut marks.
- Source in `~/code/misc/visa_photo`, built with Node + esbuild into
  `dist/us-visa-photo.html`; the person using it only needs that file.
