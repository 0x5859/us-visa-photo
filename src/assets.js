// Binary assets are embedded in the HTML as
//   <script type="application/octet-stream" id="…" data-gz>base64</script>
// because a page opened from disk cannot fetch sibling files.

function base64ToBytes(b64) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(b64);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Decoded bytes of an embedded asset; the base64 text is released afterwards. */
export async function loadAsset(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing embedded asset "${id}"`);
  const bytes = base64ToBytes(el.textContent.trim());
  const out = 'gz' in el.dataset ? await gunzip(bytes) : bytes;
  el.remove();
  return out;
}

export async function loadText(id) {
  return new TextDecoder().decode(await loadAsset(id));
}
