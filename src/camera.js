// Camera access with friendly error codes.

export class CameraError extends Error {
  constructor(code, cause) {
    super(code);
    this.code = code; // 'unsupported' | 'denied' | 'none' | 'busy' | 'failed'
    this.cause = cause;
  }
}

export const cameraSupported = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false;

const isTouchDevice = () => navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

function mapError(e) {
  switch (e?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new CameraError('denied', e);
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new CameraError('none', e);
    case 'NotReadableError':
    case 'AbortError':
      return new CameraError('busy', e);
    case 'TypeError':
      return new CameraError('unsupported', e);
    default:
      return new CameraError('failed', e);
  }
}

/**
 * Opens a camera. Phones ask for 4K (more pixels for the crop at a distance);
 * desktops ask for 1080p, which webcams deliver at full frame rate.
 * @returns {stream, track, settings, facing: 'user'|'environment'|undefined}
 */
export async function openCamera({ facing = 'user', deviceId } = {}) {
  if (!cameraSupported()) throw new CameraError('unsupported');
  const size = isTouchDevice() ? { width: { ideal: 3840 }, height: { ideal: 2160 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const pick = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } };
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...pick, ...size, frameRate: { ideal: 30 } } });
  } catch (e) {
    if (e?.name !== 'OverconstrainedError' && e?.name !== 'NotReadableError') throw mapError(e);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? pick : true });
    } catch (e2) {
      throw mapError(e2);
    }
  }
  const track = stream.getVideoTracks()[0];
  const settings = track.getSettings?.() ?? {};
  return { stream, track, settings, facing: settings.facingMode || undefined };
}

export async function listCameras() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'videoinput');
  } catch {
    return [];
  }
}

export function stopStream(stream) {
  for (const t of stream?.getTracks?.() ?? []) t.stop();
}

/** Zoom range when the browser exposes it (mostly Chrome on Android). */
export function zoomCapability(track) {
  const caps = track?.getCapabilities?.();
  const z = caps?.zoom;
  return z && z.max > z.min ? { min: z.min, max: z.max, step: z.step || 0.1 } : null;
}
