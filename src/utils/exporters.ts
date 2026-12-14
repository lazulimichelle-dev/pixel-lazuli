import { AnimationScene, StudioProject } from '../types/studio';
import { loadImage } from './canvasHelpers';
import { encodeAnimatedGif, GifFrameInput } from './gifEncoder';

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
  filename: string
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
  filename: string
): Promise<void> {
  const maxDim = 480;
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
    if (frame.imageDataUrl) {
      try {
        const img = await loadImage(frame.imageDataUrl);
        ctx.drawImage(img, 0, 0, gw, gh);
      } catch {
        // ignore missing frame
      }
    }
    const imgData = ctx.getImageData(0, 0, gw, gh);
    const delayCs = Math.max(2, Math.round((100 / Math.max(1, fps)) * (frame.durationMultiplier || 1)));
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
  filename: string
): Promise<void> {
  if (!canExportVideo()) {
    throw new Error('Gravação de vídeo WebM não suportada neste navegador.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const bg = scene.backgroundColor === 'transparent' ? '#FFFFFF' : scene.backgroundColor;

  const images = await Promise.all(
    scene.frames.map(async (frame) => {
      if (!frame.imageDataUrl) return null;
      try {
        return await loadImage(frame.imageDataUrl);
      } catch {
        return null;
      }
    })
  );

  await new Promise<void>((resolve, reject) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      triggerBlobDownload(blob, `${sanitizeFilename(filename)}.webm`);
      resolve();
    };
    recorder.onerror = (e) => reject(e);

    recorder.start();

    let idx = 0;
    const frameMs = Math.max(40, Math.round(1000 / Math.max(1, fps)));
    const drawNext = () => {
      if (idx >= scene.frames.length) {
        setTimeout(() => recorder.stop(), frameMs);
        return;
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);
      const img = images[idx];
      if (img) ctx.drawImage(img, 0, 0, width, height);
      const mult = scene.frames[idx].durationMultiplier || 1;
      idx++;
      setTimeout(drawNext, frameMs * mult);
    };

    drawNext();
  });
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
