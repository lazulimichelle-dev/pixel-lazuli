import { AnimationFrame, AnimationScene, SceneElement, StudioProject } from '../types/studio';
import { loadImage } from './canvasHelpers';
import { encodeAnimatedGif, GifFrameInput } from './gifEncoder';

function numeric(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isElementVisible(element: SceneElement): boolean {
  const value = (element as unknown as { visible?: unknown }).visible;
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

type RecorderLifecycleEvent = 'start' | 'stop';

function createRecorderEventWaiter(
  recorder: MediaRecorder,
  eventName: RecorderLifecycleEvent,
  timeoutMs: number,
  timeoutMessage: string
): { promise: Promise<void>; cancel: (error: Error) => void } {
  let cancelWait = (_error: Error) => {};

  const promise = new Promise<void>((resolve, reject) => {
    let settled = false;
    let timeoutId: number | undefined;

    const cleanup = () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      recorder.removeEventListener(eventName, onEvent);
      recorder.removeEventListener('error', onError);
    };

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };

    const onEvent = () => finish();
    const onError = (event: Event) => {
      const detail = (event as Event & { error?: DOMException }).error;
      finish(new Error(detail?.message || 'O navegador interrompeu a gravação do vídeo.'));
    };

    cancelWait = (error) => finish(error);
    recorder.addEventListener(eventName, onEvent);
    recorder.addEventListener('error', onError);
    timeoutId = window.setTimeout(() => finish(new Error(timeoutMessage)), timeoutMs);
  });

  return { promise, cancel: (error) => cancelWait(error) };
}

async function waitForRecorderStart(recorder: MediaRecorder, timeoutMs: number): Promise<void> {
  if (recorder.state === 'recording') return;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let timeoutId: number | undefined;
    let pollId: number | undefined;

    const cleanup = () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      if (pollId !== undefined) window.clearInterval(pollId);
      recorder.removeEventListener('start', onStart);
      recorder.removeEventListener('error', onError);
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    const onStart = () => finish();
    const onError = (event: Event) => {
      const detail = (event as Event & { error?: DOMException }).error;
      finish(new Error(detail?.message || 'O navegador interrompeu a inicialização da gravação.'));
    };
    const checkState = () => {
      if (recorder.state === 'recording') finish();
    };

    recorder.addEventListener('start', onStart);
    recorder.addEventListener('error', onError);
    pollId = window.setInterval(checkState, 50);
    timeoutId = window.setTimeout(
      () => finish(new Error('O Android não confirmou o início da gravação. Feche outras abas e tente novamente.')),
      timeoutMs
    );
    checkState();
  });
}

async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timeoutId: number | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_resolve, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

async function waitForCanvasPaint(): Promise<void> {
  await withTimeout(
    new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    2500,
    'O navegador demorou para preparar um quadro da animação.'
  );
}

export async function exportSceneAsWebM(
  scene: AnimationScene,
  width: number,
  height: number,
  fps: number,
  speedMultiplier = 1,
  onProgress?: (message: string) => void
): Promise<Blob> {
  if (!canExportVideo()) {
    throw new Error('Gravação de vídeo WebM não suportada neste navegador.');
  }
  if (!scene.frames.length) throw new Error('Adicione pelo menos um quadro antes de exportar.');
  onProgress?.('Preparando os quadros da animação...');

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const bg = scene.backgroundColor === 'transparent' ? '#FFFFFF' : scene.backgroundColor;
  const safeSpeed = Math.max(1, numeric(speedMultiplier, 1));
  const baseFrameDuration = 1000 / Math.max(1, numeric(fps, 24));
  const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  const drawFrame = async (frame: AnimationFrame) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    await withTimeout(
      drawFrameComposition(ctx, frame, width, height),
      20000,
      'Uma imagem demorou demais para ser preparada. Verifique os elementos desta animação e tente novamente.'
    );
    await waitForCanvasPaint();
  };

  // Prepare the first complete frame before starting MediaRecorder. This avoids
  // exporting an initial blank frame on browsers that capture automatically.
  await drawFrame(scene.frames[0]);

  let stream: MediaStream | null = null;
  let videoTrack: (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  let manualCapture = false;

  // Prefer explicit frame requests when the browser supports them. Otherwise,
  // fall back to a regular 30 FPS canvas stream for Android/browser compatibility.
  try {
    const manualStream = canvas.captureStream(0);
    const manualTrack = manualStream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;

    if (typeof manualTrack?.requestFrame === 'function') {
      stream = manualStream;
      videoTrack = manualTrack;
      manualCapture = true;
    } else {
      manualStream.getTracks().forEach((track) => track.stop());
    }
  } catch {
    // Use the automatic capture fallback below.
  }

  if (!stream) {
    try {
      stream = canvas.captureStream(30);
      videoTrack = stream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
    } catch {
      throw new Error('Este navegador não conseguiu preparar a captura do canvas.');
    }
  }

  if (!videoTrack) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('Não foi possível iniciar a captura de vídeo neste navegador.');
  }

  let recorder: MediaRecorder | null = null;
  let recorderError: Error | null = null;
  let recorderErrorHandler: ((event: Event) => void) | null = null;

  try {
    const mimeCandidates = [
      'video/webm;codecs=vp8',
      'video/webm;codecs=vp9',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((candidate) => {
      try {
        return typeof MediaRecorder.isTypeSupported !== 'function' ||
          MediaRecorder.isTypeSupported(candidate);
      } catch {
        return false;
      }
    });

    // Some browsers report codec support but reject the explicit option at
    // construction time. Retry with the browser's default recorder.
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch (firstError) {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        const detail = firstError instanceof Error ? ' ' + firstError.message : '';
        throw new Error('Não foi possível criar um gravador WebM compatível.' + detail);
      }
    }

    const activeRecorder = recorder;
    const chunks: Blob[] = [];

    recorderErrorHandler = (event: Event) => {
      const detail = (event as Event & { error?: DOMException }).error;
      recorderError = new Error(detail?.message || 'Falha durante a gravação do vídeo.');
    };
    activeRecorder.addEventListener('error', recorderErrorHandler);
    activeRecorder.addEventListener('dataavailable', (event: Event) => {
      const data = (event as BlobEvent).data;
      if (data && data.size > 0) chunks.push(data);
    });

    onProgress?.('Iniciando o gravador de vídeo...');
    try {
      // Ask the browser to flush data periodically instead of buffering the
      // entire recording until the final stop event.
      activeRecorder.start(1000);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Erro desconhecido';
      throw new Error('O Android recusou o início da gravação: ' + detail);
    }

    // Some Android WebViews change recorder.state to "recording" without
    // reliably dispatching the "start" event. Observe both signals so the
    // export does not fail just because that event is missing.
    await waitForRecorderStart(activeRecorder, 12000);

    for (let index = 0; index < scene.frames.length; index += 1) {
      const frame = scene.frames[index];
      onProgress?.(`Gravando quadro ${index + 1} de ${scene.frames.length}...`);

      // The first frame was already painted before MediaRecorder started.
      if (index > 0) await drawFrame(frame);
      else await waitForCanvasPaint();

      if (recorderError) throw recorderError;
      if (videoTrack.readyState !== 'live') {
        throw new Error('A captura de vídeo foi interrompida pelo navegador.');
      }

      if (manualCapture) videoTrack.requestFrame?.();

      const duration =
        baseFrameDuration *
        safeSpeed *
        Math.max(0.1, numeric(frame.durationMultiplier, 1));

      await wait(duration);
      if (recorderError) throw recorderError;
    }

    onProgress?.('Finalizando e preparando o arquivo...');
    // Allow the encoder to flush the last frame before waiting for the stop event.
    await wait(250);
    if (recorderError) throw recorderError;

    const stopWaiter = createRecorderEventWaiter(
      activeRecorder, 'stop', 15000,
      'O navegador não conseguiu finalizar o vídeo. Tente novamente com menos quadros ou feche outras abas.'
    );

    try {
      activeRecorder.stop();
    } catch (error) {
      stopWaiter.cancel(error instanceof Error ? error : new Error('Não foi possível finalizar a gravação.'));
      await stopWaiter.promise.catch(() => undefined);
      throw error;
    }

    await stopWaiter.promise;
    if (recorderError) throw recorderError;

    const outputMimeType = activeRecorder.mimeType || mimeType || 'video/webm';
    if (!outputMimeType.toLowerCase().startsWith('video/webm')) {
      throw new Error('O navegador selecionou um formato diferente de WebM. Use outro navegador para exportar.');
    }

    const blob = new Blob(chunks, { type: outputMimeType });
    if (blob.size < 2048) {
      throw new Error('O navegador não conseguiu gravar os quadros. Tente novamente após reabrir o editor.');
    }

    return blob;
  } finally {
    if (recorder) {
      if (recorderErrorHandler) recorder.removeEventListener('error', recorderErrorHandler);

      // Do not leave a live recorder behind when drawing, startup, or encoding fails.
      if (recorder.state !== 'inactive') {
        const cleanupWaiter = createRecorderEventWaiter(
          recorder, 'stop', 3000,
          'A gravação foi interrompida durante a limpeza.'
        );
        try {
          recorder.stop();
          await cleanupWaiter.promise;
        } catch {
          cleanupWaiter.cancel(new Error('Limpeza da gravação concluída.'));
          await cleanupWaiter.promise.catch(() => undefined);
        }
      }
    }

    stream?.getTracks().forEach((track) => track.stop());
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
