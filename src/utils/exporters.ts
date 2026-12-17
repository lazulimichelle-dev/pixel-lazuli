import { AnimationFrame, AnimationScene, SceneElement, StudioProject } from '../types/studio';
import { loadImage } from './canvasHelpers';
import { encodeAnimatedGif, GifFrameInput } from './gifEncoder';

async function drawFrameComposition(ctx: CanvasRenderingContext2D, frame: AnimationFrame, width: number, height: number, scaleX = 1, scaleY = 1): Promise<void> {
  if (frame.imageDataUrl) {
    try { const base = await loadImage(frame.imageDataUrl); ctx.drawImage(base, 0, 0, width, height); } catch { /* keep independent layers */ }
  }
  for (const element of (frame.elements || []) as SceneElement[]) {
    if (!element.visible || !element.imageDataUrl) continue;
    try {
      const image = await loadImage(element.imageDataUrl);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, element.opacity));
      const pivotX = element.pivotX ?? 0.5;
      const pivotY = element.pivotY ?? 0.5;
      ctx.translate((element.x + pivotX * element.width) * scaleX, (element.y + pivotY * element.height) * scaleY);
      ctx.rotate((element.rotation * Math.PI) / 180);
      ctx.drawImage(image, (-pivotX * element.width) * scaleX, (-pivotY * element.height) * scaleY, element.width * scaleX, element.height * scaleY);
      ctx.restore();
    } catch { /* skip invalid asset */ }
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
    if (!element.visible) continue;
    const image = await loadImage(element.imageDataUrl);
    ctx.save();
    ctx.globalAlpha = element.opacity;
    const pivotX = element.pivotX ?? 0.5;
    const pivotY = element.pivotY ?? 0.5;
    ctx.translate(element.x + pivotX * element.width, element.y + pivotY * element.height);
    ctx.rotate((element.rotation * Math.PI) / 180);
    ctx.drawImage(image, -pivotX * element.width, -pivotY * element.height, element.width, element.height);
    ctx.restore();
  }

  canvas.toBlob((blob) => {
    if (blob) {
      triggerBlobDownload(blob, `${sanitizeFilename(filename)}.png`);
    }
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
    const delayCs = Math.max(2, Math.round((100 / Math.max(1, fps)) * (frame.durationMultiplier || 1) * speedMultiplier));
    gifFrames.push({
      rgba: imgData.data,
      delayCs,
    });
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
  const safeSpeed = Math.max(1, speedMultiplier || 1);
  const baseFrameDuration = 1000 / Math.max(1, fps);
  // Let the browser capture the canvas continuously. Manual requestFrame capture
  // is unreliable in some Android WebView/Chrome versions and can produce a
  // nearly empty, one-second recording even when the drawing loop takes longer.
  const captureFps = 30;
  const stream = canvas.captureStream(captureFps);
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];

  const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
  const drawFrame = async (frame: AnimationFrame) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    await drawFrameComposition(ctx, frame, width, height);
    const duration = baseFrameDuration * safeSpeed * Math.max(0.1, frame.durationMultiplier || 1);
    await wait(duration);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error('Falha ao gravar o vídeo.'));
      recorder.onstop = () => resolve();

      // Small periodic chunks are more reliable for short animations on mobile.
      recorder.start(250);
      void (async () => {
        try {
          for (const frame of scene.frames) await drawFrame(frame);
          recorder.stop();
        } catch (error) {
          if (recorder.state !== 'inactive') recorder.stop();
          reject(error);
        }
      })();
    });

    const blob = new Blob(chunks, { type: 'video/webm' });
    if (!blob.size) throw new Error('O vídeo exportado ficou vazio.');
    triggerBlobDownload(blob, `${sanitizeFilename(filename)}.webm`);
  } finally {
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
