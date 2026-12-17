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
  const frameDuration = Math.max(100, Math.round((1000 / Math.max(1, fps)) * speedMultiplier));
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];

  const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
  const drawFrame = async (frame: AnimationFrame) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    await drawFrameComposition(ctx, frame, width, height);
    track.requestFrame?.();
    await wait(frameDuration * (frame.durationMultiplier || 1));
  };

  try {
    await new Promise<void>(async (resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error('Falha ao gravar o vídeo.'));
      recorder.onstop = () => resolve();

      // If manual frame capture is unavailable, use a timed stream as a safe fallback.
      if (!track.requestFrame) {
        stream.getTracks().forEach((mediaTrack) => mediaTrack.stop());
        const timedStream = canvas.captureStream(Math.max(1, fps));
        const timedRecorder = new MediaRecorder(timedStream, { mimeType });
        timedRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        timedRecorder.onerror = () => reject(new Error('Falha ao gravar o vídeo.'));
        timedRecorder.onstop = () => {
          timedStream.getTracks().forEach((mediaTrack) => mediaTrack.stop());
          resolve();
        };
        timedRecorder.start();
        try {
          for (const frame of scene.frames) await drawFrame(frame);
          timedRecorder.stop();
        } catch (error) {
          timedRecorder.stop();
          reject(error);
        }
        return;
      }

      recorder.start();
      try {
        for (const frame of scene.frames) await drawFrame(frame);
        recorder.stop();
      } catch (error) {
        recorder.stop();
        reject(error);
      }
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
