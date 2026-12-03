# Visa Photo Booth

Take a U.S. visa photo at home. The page watches the camera and tells you, one step at a time, how to stand, where to look and how to fix the light. When everything checks out it takes the photo and crops it to the official 2 × 2 inch layout, and saves a JPEG that meets the digital-upload rules (for the DS-160 or the DV lottery) plus a 4 × 6 in print sheet.

It is **one HTML file**: `dist/us-visa-photo.html` (about 9 MB). No server, no install, no account. It works offline, and the camera image and photo never leave the device.

**Use it online:** https://0x5859.github.io/us-visa-photo/ (works on phones, including iPhone, because it is served over https). The same file is downloadable from there, or build it yourself (below), and it runs from disk on a computer.

> Not affiliated with the U.S. Department of State. Requirements can change, so compare against the official page before you submit:
> https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html

## Using it on a computer (Windows or Mac)

1. Double-click `us-visa-photo.html` to open it in Chrome, Edge, Firefox or Safari (Safari 16.4 or later).
2. Choose who is taking the photo:
   - **Someone is helping me**: they hold the camera about 1 m (3 ft) away and follow the on-screen tips, which talk to them ("Ask them to turn their head…").
   - **I'm on my own**: prop the device at eye level; tips are spoken and the photo is taken automatically once you hold still for a moment.
3. Click **Start camera** and allow camera access.
4. Follow the instruction at the top of the screen until the crop marks turn green. With **Auto** on, a 3-2-1 countdown takes the photo; you can also press the shutter (or Space) at any time.
5. On the review screen, check the verdict and the measurements, tick the confirmations (no glasses, no hat or headphones, everyday clothes, hair off the face), then **Download photo**. The head-size and eye-height sliders stay inside the official ranges and stop at the edge of the original photo: the app never pads the picture or cuts off the top of the head. The default is 600 × 600 px, which the DS-160 and DV lottery both accept.

Already have a photo? Use **Check a photo instead**. It gets the same checks and the same crop. A photo that is already a compliant square of 600–1200 px is checked as it is, not re-cropped.

## Using a phone's camera

Browsers only give web pages the camera on a computer-local file or an `https://` address. iPhones don't run scripts in HTML files opened from the Files app, so the file can't run straight from an iPhone. There are three ways to use a phone anyway:

- **Phone as the computer's camera** (best image quality, no hosting):
  - **Mac + iPhone:** Continuity Camera (macOS 13+, iOS 16+). Put the iPhone on a stand near the Mac and pick it in the camera list on the live screen.
  - **Windows 11 + Android:** Phone Link → *Use as a connected camera*.
- **Open it from a web address.** Use https://0x5859.github.io/us-visa-photo/, or put `us-visa-photo.html` on any static HTTPS host and open that address on the phone. For example, upload it to a GitHub repository with Pages enabled, or drag it onto Netlify Drop. There is still no server code, and the processing still happens on the phone.
- **Camera app fallback.** Wherever the live camera isn't allowed, the page offers **Take a photo** (the phone's own camera app) and checks and crops the result. Android can sometimes open the file from a file manager in Chrome; if it can't use the live camera there, it falls back to this.

## What it checks

Measured automatically, live and again on the final photo:

| Check | Rule |
|---|---|
| Head height (chin to top of hair) | 50–69% of the image height (1–1⅜ in on a 2 in photo) |
| Eye height (bottom edge to eye line) | 56–69% of the image height (1⅛–1⅜ in) |
| Framing | the whole crop fits inside the camera image, with space above the hair; nothing is padded or invented |
| Resolution | the crop uses at least 600 camera pixels, so the photo isn't enlarged |
| Facing the camera, chin level, head straight | turn ≤ 6°, nod ≤ 8°, tilt ≤ 4° pass (warnings up to 10°, 12°, 7°) |
| Eyes open, mouth closed, neutral expression | MediaPipe face blendshapes |
| Looking at the lens | warns when the eyes look away, e.g. at the screen |
| Even light on the face, exposure | left/right brightness ratio, blown-out highlights, very dark faces |
| Background | plain white or off-white: brightness, color tint, objects or patterns (edges), uneven light, shadow next to you |
| Sharpness, holding still, one person, camera distance | blur, movement, extra faces, very close cameras (distortion) |
| Color, unedited | grayscale photos and photos with a transparent (removed) background fail |
| Space above the head, centring | the top of the hair must be inside the photo; an off-centre head is flagged |

You confirm these yourself, because they can't be detected reliably: no glasses; no hat or head covering (unless worn daily for religious reasons, with the full face visible); no headphones or earbuds; everyday clothes, not a uniform; hair not covering the eyes.

The digital file is a square JPEG of 600–1200 px, sRGB, 24-bit, at most 240 kB, with compression no higher than 20:1. That means at least 54 kB at 600 × 600 px. It is cropped and resized only, never retouched, and the background is never replaced. It carries no EXIF metadata, and its pixel density is set so it prints at exactly 2 × 2 in. The print sheet is 6 × 4 in at 300 ppi with two photos and cut marks: print it at 100% (actual size).

## Privacy

- All analysis runs in the browser with Google MediaPipe Tasks Vision **0.10.35**. That version is pinned deliberately: 1.x releases send usage metrics to Google.
- The page's Content-Security-Policy blocks every network connection (`connect-src blob: data:`), so nothing can be sent even by accident.
- Nothing is stored. Closing the tab discards the photo unless you downloaded it.

## Limits

- **Top of the head:** found by person segmentation. Very light hair against a white wall can confuse it. When the mask is unusable, the app estimates the head top from the face shape, which is less exact for big hairstyles.
- **Distance:** estimated from iris size and a typical camera field of view, so it is approximate.
- **Thresholds:** set for typical webcams and phone cameras, and tuned on test images, not on a large set of real applicants. The automated tests used Chrome and WebKit (Safari's engine) on macOS. Real phones and Firefox still need trying by hand.

## Building from source

Requirements: Node 20+ (tested with Node 24).

```bash
npm ci
npm run fetch-models   # downloads the two MediaPipe models, checks SHA-256
npm run build          # → dist/us-visa-photo.html
npm test               # unit tests (node --test)
```

Browser tests (`npm run test:e2e`) run the built file over `file://` in Google Chrome (fake camera fed from test clips) and in Playwright WebKit (`npx playwright install webkit`). They need two of MediaPipe's public test images in `/tmp/visa_photo_test/src/` (`portrait.jpg`, `mozart_square.jpg` from `https://storage.googleapis.com/mediapipe-assets/`), plus `ffmpeg` and `uv` to build fixtures.

| Path | What it is |
|---|---|
| `src/rules.js` | the official numbers |
| `src/config.js` | check thresholds |
| `src/crop.js` | crop solver (head and eye ratios, frame and resolution constraints) |
| `src/measure.js`, `segment.js`, `pixels.js` | face geometry, head top from the person mask, lighting/background/sharpness statistics |
| `src/checks.js`, `guidance.js`, `capture.js` | pass/warn/fail rules, the one instruction to show or speak, auto-capture timing |
| `src/vision.js`, `assets.js` | MediaPipe running from assets embedded in the HTML |
| `src/live.js`, `overlay.js`, `camera.js`, `voice.js` | live screen |
| `src/still.js`, `review.js`, `render.js`, `export.js` | final analysis, review screen, JPEG and print-sheet output |
| `src/strings.js` | every user-facing string (add a translation with `useStrings`) |
| `build.mjs` | bundles everything into the single HTML file |

## Licenses

MediaPipe Tasks Vision and its models: Apache License 2.0. Inter and JetBrains Mono: SIL Open Font License 1.1. Full texts and details are in [licenses/](licenses/README.md).
