// Builds dist/us-visa-photo.html: one self-contained file with the app, the
// MediaPipe runtime and models (gzip + base64) and the fonts (base64).
import { build, transform } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(root, f));
const MP = 'node_modules/@mediapipe/tasks-vision/wasm';
const FONTS = 'node_modules/@fontsource-variable';

const bundle = await build({
  entryPoints: [join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  charset: 'utf8',
  legalComments: 'none',
  target: ['chrome91', 'edge91', 'firefox102', 'safari16'],
});
const js = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const woff2 = (f) => `url(data:font/woff2;base64,${read(f).toString('base64')}) format('woff2')`;
const fontFaces =
  `@font-face{font-family:'Inter';font-style:normal;font-weight:100 900;font-display:swap;src:${woff2(`${FONTS}/inter/files/inter-latin-wght-normal.woff2`)}}` +
  `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:100 800;font-display:swap;src:${woff2(`${FONTS}/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2`)}}`;
const css = (await transform(read('src/styles.css').toString(), { loader: 'css', minify: true })).code;

const asset = (id, file) =>
  `<script type="application/octet-stream" id="${id}" data-gz>${gzipSync(read(file), { level: 9 }).toString('base64')}</script>`;
const assets = [
  asset('a-loader', `${MP}/vision_wasm_internal.js`),
  asset('a-wasm', `${MP}/vision_wasm_internal.wasm`),
  asset('a-face', 'vendor/models/face_landmarker.task'),
  asset('a-seg', 'vendor/models/selfie_segmenter.tflite'),
].join('\n');

// Function replacements: the bundle contains "$" sequences that string
// replacement patterns would interpret.
const html = read('src/index.html')
  .toString()
  .replace('<!--@STYLE-->', () => `<style>${fontFaces}${css}</style>`)
  .replace('<!--@ASSETS-->', () => assets)
  .replace('<!--@SCRIPT-->', () => `<script>${js}</script>`);

mkdirSync(join(root, 'dist'), { recursive: true });
const out = join(root, 'dist', 'us-visa-photo.html');
writeFileSync(out, html);
const mb = (n) => (n / 1048576).toFixed(2);
console.log(`dist/us-visa-photo.html  ${mb(Buffer.byteLength(html))} MB (app ${(js.length / 1024).toFixed(0)} kB, css ${(css.length / 1024).toFixed(0)} kB)`);
