// Every user-facing string. Values are strings with {placeholders}, or
// {helper, solo} pairs when the wording depends on who is holding the camera.

const EN = {
  // Check labels (checklist)
  'label.face': 'Face found',
  'label.single': 'One person',
  'label.framing': 'Framing',
  'label.resolution': 'Resolution',
  'label.yaw': 'Facing the camera',
  'label.pitch': 'Chin level',
  'label.roll': 'Head straight',
  'label.eyes': 'Eyes open',
  'label.mouth': 'Mouth closed',
  'label.smile': 'Neutral expression',
  'label.gaze': 'Looking at the lens',
  'label.light': 'Even light on face',
  'label.exposure': 'Exposure',
  'label.background': 'Plain white background',
  'label.color': 'Color photo',
  'label.edited': 'Unedited photo',
  'label.sharp': 'Sharp focus',
  'label.still': 'Holding still',
  'label.distance': 'Camera distance',

  // Check messages
  'face.none': {
    helper: 'No face found yet — point the camera at their face and move a little closer',
    solo: 'No face found yet — face the camera and come a little closer',
  },
  'single.many': 'Only one person should be in the photo',
  'frame.too-close': { helper: 'Move the camera back a little', solo: 'Step back a little' },
  'frame.room-above': {
    helper: 'Aim the camera a little higher',
    solo: 'Move down a little, or tilt the camera up',
  },
  'frame.room-below': {
    helper: 'Aim the camera a little lower',
    solo: 'Move up a little, or tilt the camera down',
  },
  'frame.room-left': { helper: 'Aim the camera a little to the left', solo: 'Move a little to your left' },
  'frame.room-right': { helper: 'Aim the camera a little to the right', solo: 'Move a little to your right' },
  'frame.composition': { helper: 'Leave more space above their head', solo: 'Leave more space above your head' },
  'res.low': { helper: 'Move the camera closer', solo: 'Come a little closer' },
  'res.marginal': {
    helper: 'Move the camera a little closer for a sharper photo',
    solo: 'Come a little closer for a sharper photo',
  },
  'pose.yaw': { helper: 'Ask them to turn their head slightly to their {dir}', solo: 'Turn your head slightly to your {dir}' },
  'pose.pitch.up': { helper: 'Ask them to raise their chin slightly', solo: 'Raise your chin slightly' },
  'pose.pitch.down': { helper: 'Ask them to lower their chin slightly', solo: 'Lower your chin slightly' },
  'pose.roll': {
    helper: 'Ask them to straighten their head — tilt it slightly toward their {dir} shoulder',
    solo: 'Straighten your head — tilt it slightly toward your {dir} shoulder',
  },
  'eyes.closed': { helper: 'Ask them to open both eyes', solo: 'Open both eyes' },
  'eyes.narrow': { helper: 'Ask them to open their eyes a little wider', solo: 'Open your eyes a little wider' },
  'mouth.open': { helper: 'Ask them to close their mouth', solo: 'Close your mouth' },
  'mouth.slight': { helper: 'Ask them to keep their lips gently closed', solo: 'Keep your lips gently closed' },
  'expr.smile': { helper: 'Ask them to relax their face — neutral expression, no smile', solo: 'Relax your face — neutral expression, no smile' },
  'expr.slight': { helper: 'Ask them to relax their smile — neutral expression', solo: 'Relax your smile — keep a neutral expression' },
  'gaze.away': { helper: 'Ask them to look straight into the camera lens', solo: 'Look straight into the camera lens' },
  'gaze.down': { helper: 'Ask them to look into the lens, not down', solo: 'Look into the camera lens, not at the screen' },
  'light.uneven': {
    helper: 'Their {side} side is in shadow — turn them toward the light, or add light on that side',
    solo: 'Your {side} side is in shadow — face the light, or add light on that side',
  },
  'light.slight': { helper: 'Light is a little uneven — their {side} side is darker', solo: 'Light is a little uneven — your {side} side is darker' },
  'exp.dark': { helper: 'Too dark — add more light in front of them', solo: 'Too dark — add more light in front of you' },
  'exp.dim': { helper: 'A bit dark — more light in front of them would help', solo: 'A bit dark — more light in front of you would help' },
  'exp.bright': { helper: 'Their face is overexposed — soften or move the light', solo: 'Your face is overexposed — soften or move the light' },
  'exp.glare': { helper: 'Some glare on their face — soften the light', solo: 'Some glare on your face — soften the light' },
  'bg.dark': { helper: 'Background too dark — they need a white wall behind them, with light on it', solo: 'Background too dark — stand in front of a white wall and light it' },
  'bg.dim': { helper: 'Background looks grey — add light on the wall behind them', solo: 'Background looks grey — add light on the wall behind you' },
  'bg.color': 'Background has a color tint — use a plain white or off-white wall',
  'bg.tint': 'Background is slightly tinted — a whiter wall is safer',
  'bg.shadow': { helper: 'Shadow on the wall behind them — ask them to step away from the wall', solo: 'Shadow on the wall behind you — step away from the wall' },
  'bg.shadow.light': { helper: 'Faint shadow behind them — ask them to step a little further from the wall', solo: 'Faint shadow behind you — step a little further from the wall' },
  'bg.busy': { helper: 'Background must be plain — remove objects or patterns behind them', solo: 'Background must be plain — remove objects or patterns behind you' },
  'bg.uneven': { helper: 'The wall behind them is unevenly lit — light it more evenly', solo: 'The wall behind you is unevenly lit — light it more evenly' },
  'bg.uneven.light': { helper: 'The wall behind them is a little unevenly lit', solo: 'The wall behind you is a little unevenly lit' },
  'bg.busy.light': { helper: 'Background isn\'t quite plain — check for objects or texture behind them', solo: 'Background isn\'t quite plain — check for objects or texture behind you' },
  'sharp.blurry': { helper: 'Photo is blurry — hold the camera still and let it focus', solo: 'Photo is blurry — hold still and let the camera focus' },
  'sharp.soft': 'Slightly soft — hold still',
  'still.moving': { helper: 'Hold still, both of you', solo: 'Hold still' },
  'dist.close': { helper: 'The camera is very close to their face, which distorts it — move back if you can', solo: 'You\'re very close to the camera, which distorts faces — move it back if you can' },

  // Live screen
  'live.starting': 'Starting the camera…',
  'live.looking': 'Looking good so far',
  'live.holdStill': 'Hold still…',
  'live.readyAuto': 'Perfect — hold still',
  'live.readyManual': 'Looks good — take the photo',

  // Start screen and errors
  'engine.ready': 'Face analysis is ready.',
  'engine.unsupported': 'This browser is too old for on-device face analysis. Use a current Chrome, Edge, Firefox or Safari (16.4 or later).',
  'engine.failed': 'Face analysis could not start in this browser. Try a current Chrome, Edge, Firefox or Safari.',
  'busy.loading': 'Loading face analysis…',
  'busy.measuring': 'Measuring your photo…',
  'busy.opening': 'Opening the photo…',
  'notice.noLive': 'Live camera isn’t available here.',
  'notice.http': 'Browsers only allow the camera on pages opened from a file on this computer or from an https:// address. You can still check a photo taken with your camera app.',
  'notice.unsupported': 'This browser doesn’t give web pages access to the camera. You can still check a photo taken with your camera app.',
  'notice.decode.title': 'That photo couldn’t be opened.',
  'notice.decode': 'Use a JPEG or PNG file. iPhone HEIC photos open in Safari; in other browsers, export them as JPEG first.',
  'camera.denied.title': 'Camera access is blocked.',
  'camera.denied': 'Allow the camera for this page in your browser’s settings and try again, or check a photo instead.',
  'camera.none.title': 'No camera found.',
  'camera.none': 'Connect a camera, or check a photo taken with another device.',
  'camera.busy.title': 'The camera is busy.',
  'camera.busy': 'Close other apps or tabs that are using the camera, then try again.',
  'camera.unsupported.title': 'Live camera isn’t available here.',
  'camera.unsupported': 'This browser doesn’t give web pages access to the camera. You can still check a photo taken with your camera app.',
  'camera.failed.title': 'The camera couldn’t start.',
  'camera.failed': 'Try again, pick another camera, or check a photo instead.',
  'dialog.default': 'Take a new photo with your device’s camera app, or choose one you already have. It gets the same checks and the official crop.',
  'dialog.noLive': 'Live guidance isn’t available, but you can take a photo with your camera app and this page will check and crop it.',

  // Review screen
  'fact.head': 'Head height',
  'fact.eye': 'Eye height',
  'fact.size': 'Image size',
  'fact.detail': 'Photo detail',
  'fact.allowed': 'allowed {range}',
  'fact.noUpscale': 'no enlarging needed',
  'fact.upscaled': 'enlarged; a closer photo has more detail',
  'fact.file': 'File size',
  'fact.compression': 'Compression',
  'fact.format': 'Format',
  'verdict.retake': 'Retake recommended: {reason}',
  'verdict.layout': 'Retake: the head can’t be framed to the official layout in this photo.',
  'verdict.cutoff': 'Retake: the top of the head is cut off. Leave space above the hair.',
  'verdict.lowres': 'Retake closer: the head area has only {px} pixels, and the photo needs at least 600.',
  'verdict.file': 'The file is outside the 240 kB limit at this size. Choose a smaller image size.',
  'fact.top': 'Space above head',
  'fact.topCut': 'top of head cut off',
  'fact.centre': 'Off-centre by',
  'fact.offCentre': 'off-centre by {pct}%',
  'fact.nearLimit': 'close to the limit',
  'image.gray': 'The photo must be in color',
  'image.transparent': 'This photo has a transparent (removed) background. Use an unedited photo.',
  'engine.failed.title': 'Face analysis isn’t available in this browser.',
  'analyze.failed.title': 'This photo couldn’t be analysed.',
  'analyze.failed': 'Try again, or try a different photo. If it keeps happening, use a current Chrome, Edge, Firefox or Safari.',
  'verdict.notes': 'Usable. Check the notes below before you upload.',
  'verdict.ok': 'Ready to upload.',
  'verdict.noFace': 'No face found in this photo. Use a photo where you face the camera.',
  'file.preparing': 'Preparing the file…',
  'file.note': '{name}, {kb} kB',
  'file.error': 'This browser couldn’t create the JPEG file.',

  // Directions
  'dir.left': 'left',
  'dir.right': 'right',
};

let table = EN;

/** Translate key with {vars}; mode picks the helper/solo variant. */
export function t(key, vars = {}, mode = 'solo') {
  let s = table[key] ?? EN[key] ?? key;
  if (s && typeof s === 'object') s = s[mode] ?? s.solo;
  return String(s).replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    return v === undefined ? `{${k}}` : String(table[`dir.${v}`] ?? v);
  });
}

/** Register a translation table (missing keys fall back to English). */
export function useStrings(dict) {
  table = { ...EN, ...dict };
}

export { EN };
