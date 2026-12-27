import { AnimationFrame, AnimationScene, SceneElement, StudioProject } from '../types/studio';
import { loadImage } from './canvasHelpers';
import { encodeAnimatedGif, GifFrameInput } from './gifEncoder';
import { encodeTimelineToStandardMp4, hasWebCodecsH264, normalizeEvenDimensions } from './mp4Builder';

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
  const boxWidth = Math.max(1, numeric(element.width, image.naturalWidth || image.width || 100));
  const boxHeight = Math.max(1, numeric(element.height, image.naturalHeight || image.height || 100));
  const rotation = numeric(element.rotation, 0);
  const opacity = Math.max(0, Math.min(1, numeric(element.opacity, 1)));
  const pivotX = numeric(element.pivotX, 0.5);
  const pivotY = numeric(element.pivotY, 0.5);

  const scaledW = boxWidth * scaleX;
  const scaledH = boxHeight * scaleY;

  // Match CSS `object-fit: contain` inside the element's bounding box
  const natW = image.naturalWidth || image.width || scaledW;
  const natH = image.naturalHeight || image.height || scaledH;
  const containScale = natW > 0 && natH > 0 ? Math.min(scaledW / natW, scaledH / natH) : 1;
  const drawW = natW > 0 && natH > 0 ? natW * containScale : scaledW;
  const drawH = natW > 0 && natH > 0 ? natH * containScale : scaledH;
  const containOffsetX = (scaledW - drawW) / 2;
  const containOffsetY = (scaledH - drawH) / 2;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate((x + pivotX * boxWidth) * scaleX, (y + pivotY * boxHeight) * scaleY);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(
    image,
    -pivotX * scaledW + containOffsetX,
    -pivotY * scaledH + containOffsetY,
    drawW,
    drawH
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
  if (frame.layers?.length) {
    for (const layer of frame.layers) {
      if (!layer.visible || !layer.imageDataUrl) continue;
      try {
        const layerImg = await loadImage(layer.imageDataUrl);
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, numeric(layer.opacity, 1)));
        ctx.drawImage(layerImg, 0, 0, width, height);
        ctx.restore();
      } catch {
        // Ignore broken optional layer without blocking remaining artwork.
      }
    }
  }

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
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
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
    try {
      const img = await loadImage(frameImageDataUrl);
      ctx.drawImage(img, 0, 0, width, height);
    } catch {
      // Continue drawing elements even if base frame image is empty.
    }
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
    pollId = window.setInterval(checkState, 40);
    timeoutId = window.setTimeout(
      () => finish(new Error('O navegador não confirmou o início da gravação. Feche outras abas e tente novamente.')),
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

async function waitForAnimationFrame(): Promise<number> {
  return await withTimeout(
    new Promise<number>((resolve) => requestAnimationFrame((ts) => resolve(ts))),
    3000,
    'O navegador demorou para preparar um quadro da animação.'
  );
}

/**
 * Pre-renders every frame (background + drawing + independent scene elements)
 * into complete offscreen canvases before starting MediaRecorder.
 * This ensures SVG characters and raster strokes are fully decoded and prevents
 * blank frames caused by asynchronous image loading during live capture.
 */
async function preRenderSceneFrames(
  scene: AnimationScene,
  targetWidth: number,
  targetHeight: number,
  scaleX: number,
  scaleY: number,
  onProgress?: (message: string) => void
): Promise<HTMLCanvasElement[]> {
  const bg = scene.backgroundColor === 'transparent' ? '#FFFFFF' : scene.backgroundColor;
  const rendered: HTMLCanvasElement[] = [];

  for (let i = 0; i < scene.frames.length; i++) {
    onProgress?.(`Preparando quadro ${i + 1} de ${scene.frames.length}...`);
    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = targetWidth;
    frameCanvas.height = targetHeight;
    const fCtx = frameCanvas.getContext('2d', { alpha: false });
    if (!fCtx) throw new Error('Canvas 2D indisponível');

    fCtx.imageSmoothingEnabled = true;
    fCtx.imageSmoothingQuality = 'high';
    fCtx.fillStyle = bg;
    fCtx.fillRect(0, 0, targetWidth, targetHeight);

    await withTimeout(
      drawFrameComposition(fCtx, scene.frames[i], targetWidth, targetHeight, scaleX, scaleY),
      20000,
      'Uma imagem ou personagem demorou demais para ser preparado.'
    );
    rendered.push(frameCanvas);
  }

  return rendered;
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

  // Video encoders (VP8/VP9/H264) require even dimensions
  const exportWidth = Math.max(2, Math.round(width) & ~1);
  const exportHeight = Math.max(2, Math.round(height) & ~1);
  const scaleX = exportWidth / Math.max(1, width);
  const scaleY = exportHeight / Math.max(1, height);

  const renderedFrames = await preRenderSceneFrames(
    scene,
    exportWidth,
    exportHeight,
    scaleX,
    scaleY,
    onProgress
  );

  // Mount the recording canvas inside the visible DOM render tree with its exact
  // export pixel layout scaled down visually so Chromium/Android compositors never
  // drop frames or introduce aspect/mipmap cropping during captureStream().
  const canvas = document.createElement('canvas');
  canvas.width = exportWidth;
  canvas.height = exportHeight;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'fixed';
  canvas.style.left = '0';
  canvas.style.top = '0';
  canvas.style.width = `${exportWidth}px`;
  canvas.style.height = `${exportHeight}px`;
  canvas.style.transform = 'scale(0.005)';
  canvas.style.transformOrigin = 'top left';
  canvas.style.opacity = '0.01';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '-1';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    canvas.remove();
    throw new Error('Canvas 2D indisponível');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let recorderError: Error | null = null;
  let recorderErrorHandler: ((event: Event) => void) | null = null;
  let rafId = 0;

  try {
    // Paint frame 0 before creating stream and wait for compositor frames
    ctx.drawImage(renderedFrames[0], 0, 0, exportWidth, exportHeight);
    await waitForAnimationFrame();
    await waitForAnimationFrame();

    try {
      stream = canvas.captureStream(30);
    } catch {
      throw new Error('Este navegador não conseguiu preparar a captura do canvas.');
    }

    const videoTrack = stream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;

    if (!videoTrack) {
      throw new Error('Não foi possível iniciar a captura de vídeo neste navegador.');
    }

    const mimeCandidates = [
      'video/webm;codecs=vp8',
      'video/webm;codecs=vp9',
      'video/webm',
      'video/mp4',
    ];
    const mimeType = mimeCandidates.find((candidate) => {
      try {
        return typeof MediaRecorder.isTypeSupported !== 'function' ||
          MediaRecorder.isTypeSupported(candidate);
      } catch {
        return false;
      }
    });

    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      } catch (firstError) {
        try {
          recorder = new MediaRecorder(stream);
        } catch {
          const detail = firstError instanceof Error ? ' ' + firstError.message : '';
          throw new Error('Não foi possível criar um gravador de vídeo compatível.' + detail);
        }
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

    const safeSpeed = Math.max(1, numeric(speedMultiplier, 1));
    const baseFrameDuration = 1000 / Math.max(1, numeric(fps, 12));
    const frameDurations = scene.frames.map((frame) => {
      const raw = baseFrameDuration * safeSpeed * Math.max(0.1, numeric(frame.durationMultiplier, 1));
      return scene.frames.length === 1 ? Math.max(1200, raw) : Math.max(60, raw);
    });

    onProgress?.('Iniciando o gravador de vídeo...');
    try {
      activeRecorder.start(250);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Erro desconhecido';
      throw new Error('O navegador recusou o início da gravação: ' + detail);
    }

    await waitForRecorderStart(activeRecorder, 12000);

    // Continuously paint the active pre-rendered frame via requestAnimationFrame
    // so captureStream(30) always feeds live non-blank pixels into MediaRecorder.
    let activeIdx = 0;
    const renderLoop = () => {
      if (recorderError || activeRecorder.state !== 'recording') return;
      ctx.drawImage(renderedFrames[activeIdx], 0, 0, exportWidth, exportHeight);
      // Explicit requestFrame ensures Chromium marks canvas dirty even when frame content repeats
      videoTrack.requestFrame?.();
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    const waitMs = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

    for (let index = 0; index < renderedFrames.length; index++) {
      activeIdx = index;
      ctx.drawImage(renderedFrames[index], 0, 0, exportWidth, exportHeight);
      videoTrack.requestFrame?.();
      onProgress?.(`Gravando quadro ${index + 1} de ${renderedFrames.length}...`);

      await waitMs(frameDurations[index]);
      if (recorderError) throw recorderError;
      if (videoTrack.readyState !== 'live') {
        throw new Error('A captura de vídeo foi interrompida pelo navegador.');
      }
    }

    onProgress?.('Finalizando e preparando o arquivo...');
    await waitMs(300);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (recorderError) throw recorderError;

    const stopWaiter = createRecorderEventWaiter(
      activeRecorder,
      'stop',
      15000,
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
    const blob = new Blob(chunks, { type: outputMimeType });
    if (blob.size < 1024) {
      throw new Error('O navegador não conseguiu gravar os quadros. Tente exportar como GIF animado.');
    }

    return blob;
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    if (recorder) {
      if (recorderErrorHandler) recorder.removeEventListener('error', recorderErrorHandler);
      if (recorder.state !== 'inactive') {
        const cleanupWaiter = createRecorderEventWaiter(
          recorder,
          'stop',
          3000,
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
    canvas.remove();
  }
}

export function canExportMp4(): boolean {
  return hasWebCodecsH264();
}

export async function exportSceneAsMp4(
  scene: AnimationScene,
  width: number,
  height: number,
  fps: number,
  speedMultiplier = 1,
  onProgress?: (message: string) => void
): Promise<Blob> {
  if (!scene.frames.length) throw new Error('Adicione pelo menos um quadro antes de exportar.');

  const { width: exportWidth, height: exportHeight } = normalizeEvenDimensions(width, height);
  const scaleX = exportWidth / Math.max(1, width);
  const scaleY = exportHeight / Math.max(1, height);

  const safeFps = Math.max(1, numeric(fps, 12));
  const safeSpeed = Math.max(1, numeric(speedMultiplier, 1));
  const baseFrameDurationMs = 1000 / safeFps;
  const frameDurationsMs = scene.frames.map((frame) => {
    const raw = baseFrameDurationMs * safeSpeed * Math.max(0.1, numeric(frame.durationMultiplier, 1));
    return scene.frames.length === 1 ? Math.max(1200, raw) : Math.max(34, raw);
  });

  const renderedFrames = await preRenderSceneFrames(
    scene,
    exportWidth,
    exportHeight,
    scaleX,
    scaleY,
    onProgress
  );

  let cursorMs = 0;
  const items = renderedFrames.map((canvas, index) => {
    const timestampMs = cursorMs;
    cursorMs += frameDurationsMs[index];
    return {
      timestampMs,
      loadImage: async () => canvas,
    };
  });

  const { blob } = await encodeTimelineToStandardMp4({
    items,
    totalDurationMs: Math.max(1_000, cursorMs),
    width: exportWidth,
    height: exportHeight,
    backgroundColor: scene.backgroundColor,
    onProgress: (_pct, msg) => onProgress?.(msg),
  });

  return blob;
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
