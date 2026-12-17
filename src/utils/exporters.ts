import { AnimationFrame, AnimationScene, SceneElement, StudioProject } from '../types/studio';
import { loadImage } from './canvasHelpers';
import { encodeAnimatedGif, GifFrameInput } from './gifEncoder';

function numeric(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isElementVisible(element: SceneElement): boolean {
  const value = (element as SceneElement & { visible?: unknown }).visible;
  return value !== false && value !== 0 && value !== 'false' && value !== 'False';
}

async function drawSceneElement(
  ctx: CanvasRenderingContext2D,
  element: SceneElement,
  scaleX = 1,
  scaleY = 1
): Promise<void> {
  if (!isElementVisible(element) || !element.imageDataUrl) return;
  const image = await loadImage(element.imageDataUrl);
  const x = numeric(element.x, 0);
  const y = numeric(element.y, 0);
  const width = Math.max(1, numeric(element.width, image.naturalWidth || image.width));
  const height = Math.max(1, numeric(element.height, image.naturalHeight || image.height));
  const rotation = numeric(element.rotation, 0);
  const opacity = Math.max(0, Math.min(1, numeric(element.opacity, 1)));
  const pivotX = numeric(element.pivotX, 0.5);
  const pivotY = numeric(element.pivotY, 0.5);

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate((x + pivotX * width) * scaleX, (y + pivotY * height) * scaleY);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(
    image,
    -pivotX * width * scaleX,
    -pivotY * height * scaleY,
    width * scaleX,
    height * scaleY
  );
  ctx.restore();
}

async function drawFrameComposition(
  ctx: CanvasRenderingContext2D,
  frame: AnimationFrame,
  width: number,
  height: number,
  scaleX = 1,
  scaleY = 1
): Promise<void> {
  if (frame.imageDataUrl) {
    try {
      const base = await loadImage(frame.imageDataUrl);
      ctx.drawImage(base, 0, 0, width, height);
    } catch {
      // Keep independently stored scene elements visible if the base is unavailable.
    }
  }

  for (const element of (frame.elements || []) as SceneElement[]) {
    try {
      await drawSceneElement(ctx, element, scaleX, scaleY);
    } catch {
      // Skip a damaged element without losing the remaining composition.
    }
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'pixel-lazuli'
  );
}

export async function exportFrameAsPng(
  frameImageDataUrl: string,
  width: number,
  height: number,
  backgroundColor: string,
  includeBackground: boolean,
  filename: string,
  elements: SceneElement[] = []
): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (includeBackground && backgroundColor !== 'transparent') {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, width, height);
  }

  if (frameImageDataUrl) {
    const img = await loadImage(frameImageDataUrl);
    ctx.drawImage(img, 0, 0, width, height);
  }

  for (const element of elements) {
    try {
      await drawSceneElement(ctx, element);
    } catch {
      // Skip only the invalid imported element.
    }
  }

  canvas.toBlob((blob) => {
    if (blob) triggerBlobDownload(blob, `${sanitizeFilename(filename)}.png`);
  }, 'image/png');
}

export async function exportSceneAsGif(
  scene: AnimationScene,
  width: number,
  height: number,
  fps: number,
  filename: string,
  speedMultiplier = 1
): Promise<void> {
  const maxDim = 720;
  const scale = Math.min(maxDim / width, maxDim / height, 1);
  const gw = Math.max(1, Math.round(width * scale));
  const gh = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = gw;
  canvas.height = gh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D indisponível');

  const gifFrames: GifFrameInput[] = [];
  const bg = scene.backgroundColor === 'transparent' ? '#FFFFFF' : scene.backgroundColor;

  for (const frame of scene.frames) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, gw, gh);
    await drawFrameComposition(ctx, frame, gw, gh, scale, scale);
    const imgData = ctx.getImageData(0, 0, gw, gh);
    const delayCs = Math.max(
      2,
      Math.round((100 / Math.max(1, fps)) * numeric(frame.durationMultiplier, 1) * Math.max(1, speedMultiplier))
    );
    gifFrames.push({ rgba: imgData.data, delayCs });
  }

  const blob = encodeAnimatedGif(gw, gh, gifFrames);
  triggerBlobDownload(blob, `${sanitizeFilename(filename)}.gif`);
}

export function canExportVideo(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

export async function exportSceneAsWebM(
  scene: AnimationScene,
  width: number,
  height: number,
  fps: number,
  filename: string,
  speedMultiplier = 1
): Promise<void> {
  if (!canExportVideo()) {
    throw new Error('Gravação de vídeo WebM não suportada neste navegador.');
  }
  if (!scene.frames.length) throw new Error('Adicione pelo menos um quadro antes de exportar.');

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';
  const bg = scene.backgroundColor === 'transparent' ? '#FFFFFF' : scene.backgroundColor;
  const safeSpeed = Math.max(1, numeric(speedMultiplier, 1));
  const baseFrameDuration = 1000 / Math.max(1, fps);
  const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
  const nextPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  // Request frames only after the complete composition has been painted. This
  // avoids Android recording the initial blank canvas or dropping async layers.
  let stream = canvas.captureStream(0);
  let videoTrack = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  let manualCapture = typeof videoTrack?.requestFrame === 'function';
  if (!manualCapture) {
    stream.getTracks().forEach((track) => track.stop());
    stream = canvas.captureStream(30);
    videoTrack = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  }

  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  const started = new Promise<void>((resolve, reject) => {
    recorder.onstart = () => resolve();
    recorder.onerror = () => reject(new Error('Falha ao gravar o vídeo.'));
  });
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error('Falha ao finalizar o vídeo.'));
  });
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  try {
    recorder.start();
    await started;

    for (const frame of scene.frames) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);
      await drawFrameComposition(ctx, frame, width, height);
      await nextPaint();
      if (manualCapture) videoTrack?.requestFrame?.();

      const duration = baseFrameDuration * safeSpeed * Math.max(0.1, numeric(frame.durationMultiplier, 1));
      await wait(duration);
    }

    // Give the encoder time to flush the final requested frame before stopping.
    await wait(180);
    recorder.stop();
    await stopped;

    const blob = new Blob(chunks, { type: 'video/webm' });
    if (blob.size < 2048) {
      throw new Error('O navegador não conseguiu gravar os quadros. Tente novamente após reabrir o editor.');
    }
    triggerBlobDownload(blob, `${sanitizeFilename(filename)}.webm`);
  } finally {
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((mediaTrack) => mediaTrack.stop());
  }
}

export function exportProjectsBackupJson(projects: StudioProject[]): void {
  const payload = {
    app: 'Pixel Lazúli',
    exportedAt: new Date().toISOString(),
    projects,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  triggerBlobDownload(blob, `pixel-lazuli-backup-${new Date().toISOString().slice(0, 10)}.json`);
}
