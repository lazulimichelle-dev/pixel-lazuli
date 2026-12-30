import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DrawingTool, SceneElement } from '../../types/studio';
import { floodFillImageData, loadImage, rgbToHex } from '../../utils/canvasHelpers';
import {
  appendRecordingSnapshot,
  RecordingSession,
  updateRecordingSession,
} from '../../services/storage/recordingStore';
import { normalizeEvenDimensions } from '../../utils/mp4Builder';
import {
  BezierHandleKind,
  BezierPathState,
  BezierUiSummary,
  computeMirroredHandles,
  computeUltraFineWidth,
  createBezierNode,
  EMPTY_BEZIER_STATE,
  hitTestBezierAnchor,
  hitTestBezierHandle,
  rasterizeBezierPath,
  renderBezierPreview,
  summarizeBezierState,
  toggleBezierClosed,
  toggleBezierFilled,
  translateBezierNode,
  ULTRA_FINE_DEFAULT,
  undoLastBezierNode,
} from './bezierHelpers';

export interface DrawingCanvasHandle {
  undo: () => void;
  redo: () => void;
  clearCanvas: () => void;
  importImageUrl: (url: string) => Promise<void>;
  resetView: () => void;
  zoomBy: (factor: number) => void;
  getImageDataUrl: () => string;
  startCleanRecording: (session: RecordingSession, resume?: boolean) => Promise<boolean>;
  pauseCleanRecording: () => Promise<{ elapsedMs: number; snapshotCount: number } | null>;
  getRecordingStats: () => { active: boolean; elapsedMs: number; snapshotCount: number };
  undoBezierPoint: () => void;
  toggleCloseBezierPath: () => void;
  toggleFillBezierPath: () => void;
  confirmBezierPath: () => boolean;
  cancelBezierPath: () => void;
}

interface DrawingCanvasProps {
  frameId: string;
  frameImageDataUrl: string;
  sceneElements?: SceneElement[];
  selectedElementId?: string | null;
  onSelectElement?: (id: string | null) => void;
  onMoveElement?: (id: string, x: number, y: number) => void;
  onTransformElement?: (id: string, patch: Pick<SceneElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>) => void;
  prevFrameImageDataUrl?: string;
  nextFrameImageDataUrl?: string;
  prevFrameElements?: SceneElement[];
  nextFrameElements?: SceneElement[];
  onionSkinEnabled: boolean;
  onionSkinPrevOpacity: number;
  onionSkinNextOpacity: number;
  width: number;
  height: number;
  backgroundColor: string;
  tool: DrawingTool;
  color: string;
  strokeSize: number;
  ultraFineSize?: number;
  stabilizer?: number;
  opacity: number;
  isPlaying: boolean;
  onFrameChange: (newDataUrl: string) => void;
  onPickColor: (hex: string) => void;
  onHistoryStateChange: (canUndo: boolean, canRedo: boolean) => void;
  onZoomChange: (zoomPercent: number) => void;
  onBezierStateChange?: (summary: BezierUiSummary) => void;
  onRecordingStatsChange?: (stats: { elapsedMs: number; snapshotCount: number }) => void;
  onRecordingError?: (message: string) => void;
}

interface Point {
  x: number;
  y: number;
  pressure: number;
}

interface ActiveCaptureController {
  sessionId: string;
  targetFrameId: string;
  lockedBackgroundColor: string;
  outputWidth: number;
  outputHeight: number;
  accumulatedMs: number;
  visibleStartAt: number | null;
  lastTimestampMs: number;
  nextSeq: number;
  savedCount: number;
  lastSignature: string | null;
  lastSourceHash: string | null;
  capturing: boolean;
  pendingCapture: boolean;
  pendingForce: boolean;
  writeQueue: Promise<void>;
  strokeIntervalId: number | null;
  compositionIntervalId: number | null;
  layerDebounceId: number | null;
  disposed: boolean;
  getElapsedMs: () => number;
  capture: (force?: boolean) => Promise<void>;
  stopAndFlush: () => Promise<{ elapsedMs: number; snapshotCount: number }>;
  detachOnly: () => void;
}

function encodeCanvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const tryFormat = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 3_000);
      try {
        canvas.toBlob(
          (blob) => {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              resolve(blob);
            }
          },
          type,
          quality
        );
      } catch {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(null);
        }
      }
    });

  return (async () => {
    const webp = await tryFormat('image/webp', 0.88);
    if (webp && webp.size > 0) return webp;
    const jpeg = await tryFormat('image/jpeg', 0.9);
    if (jpeg && jpeg.size > 0) return jpeg;
    const png = await tryFormat('image/png');
    if (png && png.size > 0) return png;
    throw new Error('Não foi possível capturar a imagem do quadro.');
  })();
}

function hashCanvasSample(canvas: HTMLCanvasElement, sampleCtx: CanvasRenderingContext2D): string {
  const sampleW = sampleCtx.canvas.width;
  const sampleH = sampleCtx.canvas.height;
  sampleCtx.clearRect(0, 0, sampleW, sampleH);
  sampleCtx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const data = sampleCtx.getImageData(0, 0, sampleW, sampleH).data;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < data.length; i += 4) {
    const v = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    h1 ^= v;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= data[i + 3] ^ i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

function getBaseFrameId(frameKey: string): string {
  const sep = frameKey.indexOf(':');
  return sep >= 0 ? frameKey.slice(0, sep) : frameKey;
}

function getExpectedLoadedFrameKey(frameKey: string, canvas: HTMLCanvasElement | null): string {
  if (!canvas || !frameKey) return '';
  return `${frameKey}@${canvas.width}x${canvas.height}`;
}

async function waitWithTimeout(promise: Promise<void>, timeoutMs: number): Promise<void> {
  let timerId: number | undefined;
  try {
    await Promise.race([
      promise,
      new Promise<void>((_resolve, reject) => {
        timerId = window.setTimeout(
          () => reject(new Error('O salvamento dos quadros da gravação demorou demais.')),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timerId !== undefined) window.clearTimeout(timerId);
  }
}

const MAX_HISTORY = 30;
const MAX_BACKING_PIXELS = 2_400_000;
const SOFT_SHADE_PASS_ALPHA = 0.12;

function computeEffectiveDpr(logicalW: number, logicalH: number): number {
  const safeW = Math.max(1, logicalW);
  const safeH = Math.max(1, logicalH);
  const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const clampedDevice = Math.max(1, Math.min(2, deviceDpr));
  const maxDprForBudget = Math.sqrt(MAX_BACKING_PIXELS / (safeW * safeH));
  return Math.max(1, Math.min(clampedDevice, maxDprForBudget));
}

export const DrawingCanvas = React.forwardRef<DrawingCanvasHandle, DrawingCanvasProps>(
  function DrawingCanvas(
    {
      frameId,
      frameImageDataUrl,
      sceneElements = [],
      selectedElementId = null,
      onSelectElement,
      onMoveElement,
      onTransformElement,
      prevFrameImageDataUrl,
      nextFrameImageDataUrl,
      prevFrameElements = [],
      nextFrameElements = [],
      onionSkinEnabled,
      onionSkinPrevOpacity,
      onionSkinNextOpacity,
      width,
      height,
      backgroundColor,
      tool,
      color,
      strokeSize,
      ultraFineSize = ULTRA_FINE_DEFAULT,
      stabilizer = 0,
      opacity,
      isPlaying,
      onFrameChange,
      onPickColor,
      onHistoryStateChange,
      onZoomChange,
      onBezierStateChange,
      onRecordingStatsChange,
      onRecordingError,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const previewCanvasRef = useRef<HTMLCanvasElement>(null);
    const effectiveDpr = useMemo(() => computeEffectiveDpr(width, height), [width, height]);
    const backingWidth = Math.max(1, Math.round(width * effectiveDpr));
    const backingHeight = Math.max(1, Math.round(height * effectiveDpr));
    const scaleX = backingWidth / Math.max(1, width);
    const scaleY = backingHeight / Math.max(1, height);
    const maxHistory = backingWidth * backingHeight > 1_200_000 ? 15 : MAX_HISTORY;

    const setupLogicalTransform = useCallback(
      (ctx: CanvasRenderingContext2D | null | undefined) => {
        if (!ctx) return;
        ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
      },
      [scaleX, scaleY]
    );

    const clearCanvasPixels = useCallback((target: HTMLCanvasElement | null | undefined) => {
      if (!target) return;
      const tCtx = target.getContext('2d');
      if (!tCtx) return;
      tCtx.save();
      tCtx.setTransform(1, 0, 0, 1, 0, 0);
      tCtx.clearRect(0, 0, target.width, target.height);
      tCtx.restore();
    }, []);
    const cleanRecordingRef = useRef<ActiveCaptureController | null>(null);
    const currentFrameIdRef = useRef(frameId);
    const isPlayingRef = useRef(isPlaying);
    const backgroundColorRef = useRef(backgroundColor);
    const widthRef = useRef(width);
    const heightRef = useRef(height);
    const onRecordingStatsChangeRef = useRef(onRecordingStatsChange);
    const onRecordingErrorRef = useRef(onRecordingError);

    currentFrameIdRef.current = frameId;
    isPlayingRef.current = isPlaying;
    backgroundColorRef.current = backgroundColor;
    widthRef.current = width;
    heightRef.current = height;
    onRecordingStatsChangeRef.current = onRecordingStatsChange;
    onRecordingErrorRef.current = onRecordingError;

    useEffect(() => {
      return () => {
        // Never discard the IndexedDB recording session on unmount; only detach timers
        // and try to persist one final elapsed checkpoint for recovery.
        const active = cleanRecordingRef.current;
        if (active) {
          void active.capture(true).finally(() => {
            void updateRecordingSession(active.sessionId, {
              elapsedMs: active.getElapsedMs(),
              snapshotCount: active.savedCount,
            }).catch(() => {});
          });
          active.detachOnly();
          cleanRecordingRef.current = null;
        }
      };
    }, []);

    // Viewport pan & zoom
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [spacePressed, setSpacePressed] = useState(false);

    // History stacks per active frame
    const historyRef = useRef<ImageData[]>([]);
    const historyIdxRef = useRef<number>(-1);
    const loadedFrameKeyRef = useRef<string>('');

    // Active pointers for touch pinch-zoom & drawing
    const pointersRef = useRef<Map<number, { clientX: number; clientY: number }>>(new Map());
    const pinchStartRef = useRef<{
      dist: number;
      zoom: number;
      midX: number;
      midY: number;
      panX: number;
      panY: number;
    } | null>(null);

    const isDrawingRef = useRef(false);
    const isPanningRef = useRef(false);
    const panStartRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0 });
    const pointsRef = useRef<Point[]>([]);
    const activeStrokeModeRef = useRef<'direct' | 'preview' | 'preview-rebuild' | 'eraser-rebuild' | null>(null);
    const softShadeDabRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
    const previewCompositeAlphaRef = useRef<number>(1);
    const lastMidRef = useRef<{ x: number; y: number } | null>(null);
    const eraserRingRef = useRef<HTMLDivElement>(null);
    const shapeStartRef = useRef<Point | null>(null);
    const snapshotBeforeStrokeRef = useRef<ImageData | null>(null);
    const dragElementRef = useRef<{ pointerId: number; id: string; lastX: number; lastY: number } | null>(null);
    const elementPinchStartRef = useRef<{ id: string; dist: number; midX: number; midY: number; x: number; y: number; width: number; height: number; rotation: number; angle: number } | null>(null);
    const rigDragRef = useRef<{ pointerId: number; id: string; pivotX: number; pivotY: number; startAngle: number; startRotation: number } | null>(null);
    const lastPointerTypeRef = useRef<string>('touch');
    const bezierStateRef = useRef<BezierPathState>(EMPTY_BEZIER_STATE);
    const bezierDragRef = useRef<{
      pointerId: number;
      mode: 'create' | 'anchor' | 'handle';
      nodeIndex: number;
      handleKind?: BezierHandleKind;
      startX: number;
      startY: number;
      moved: boolean;
    } | null>(null);
    const lastTapLastAnchorRef = useRef<{ time: number; x: number; y: number } | null>(null);
    const onBezierStateChangeRef = useRef(onBezierStateChange);
    onBezierStateChangeRef.current = onBezierStateChange;

    const getUiScale = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return 1 / Math.max(0.2, zoom);
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return 1 / Math.max(0.2, zoom);
      return Math.max((canvas.width / scaleX) / rect.width, (canvas.height / scaleY) / rect.height);
    }, [scaleX, scaleY, zoom]);

    const redrawBezierPreview = useCallback(() => {
      const preview = previewCanvasRef.current;
      const pCtx = preview?.getContext('2d');
      if (!pCtx) return;
      setupLogicalTransform(pCtx);
      renderBezierPreview(
        pCtx,
        width,
        height,
        bezierStateRef.current,
        { color, strokeSize, opacity },
        getUiScale()
      );
    }, [width, height, color, strokeSize, opacity, getUiScale, setupLogicalTransform]);

    const updateBezierState = useCallback(
      (next: BezierPathState) => {
        bezierStateRef.current = next;
        onBezierStateChangeRef.current?.(summarizeBezierState(next));
        redrawBezierPreview();
      },
      [redrawBezierPreview]
    );

    const clearBezierPathState = useCallback(() => {
      bezierDragRef.current = null;
      lastTapLastAnchorRef.current = null;
      bezierStateRef.current = EMPTY_BEZIER_STATE;
      onBezierStateChangeRef.current?.(summarizeBezierState(EMPTY_BEZIER_STATE));
      clearCanvasPixels(previewCanvasRef.current);
    }, [clearCanvasPixels]);

    const emitHistoryFlags = useCallback(() => {
      onHistoryStateChange(
        historyIdxRef.current > 0,
        historyIdxRef.current >= 0 && historyIdxRef.current < historyRef.current.length - 1
      );
    }, [onHistoryStateChange]);

    const pushHistory = useCallback(
      (imgData: ImageData) => {
        const sliced = historyRef.current.slice(0, historyIdxRef.current + 1);
        sliced.push(imgData);
        if (sliced.length > maxHistory) {
          sliced.shift();
        }
        historyRef.current = sliced;
        historyIdxRef.current = sliced.length - 1;
        emitHistoryFlags();
      },
      [emitHistoryFlags, maxHistory]
    );

    const fitCanvasToContainer = useCallback(() => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const padding = rect.width < 640 ? 24 : 56;
      const availW = Math.max(120, rect.width - padding);
      const availH = Math.max(120, rect.height - padding);
      const fitScale = Math.min(availW / width, availH / height, 2.2);
      const clamped = Math.max(0.2, Math.min(4, fitScale));
      setZoom(clamped);
      setPan({ x: 0, y: 0 });
      onZoomChange(Math.round(clamped * 100));
    }, [width, height, onZoomChange]);

    // Auto-fit when container size or canvas dimensions change
    useEffect(() => {
      fitCanvasToContainer();
      const container = containerRef.current;
      if (!container || typeof ResizeObserver === 'undefined') return;
      let firstRun = true;
      const observer = new ResizeObserver(() => {
        if (firstRun) {
          firstRun = false;
          fitCanvasToContainer();
        }
      });
      observer.observe(container);
      return () => observer.disconnect();
    }, [fitCanvasToContainer]);

    // Keyboard spacebar pan support on desktop
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          e.code === 'Space' &&
          document.activeElement?.tagName !== 'INPUT' &&
          document.activeElement?.tagName !== 'TEXTAREA'
        ) {
          e.preventDefault();
          setSpacePressed(true);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') setSpacePressed(false);
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
      };
    }, []);

    // Load frame image before paint on frame changes, preventing a previous frame from being captured.
    useLayoutEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      // Always redraw during playback, or when switching frames / backing resolution
      if (!isPlaying && loadedFrameKeyRef.current === `${frameId}@${backingWidth}x${backingHeight}`) {
        setupLogicalTransform(ctx);
        return;
      }

      let cancelled = false;
      loadedFrameKeyRef.current = '';
      setupLogicalTransform(ctx);
      clearCanvasPixels(canvas);
      const load = async () => {
        if (frameImageDataUrl) {
          try {
            const img = await loadImage(frameImageDataUrl);
            if (cancelled) return;
            setupLogicalTransform(ctx);
            ctx.drawImage(img, 0, 0, width, height);
          } catch {
            // ignore
          }
        }
        if (cancelled) return;

        if (!isPlaying) {
          loadedFrameKeyRef.current = `${frameId}@${backingWidth}x${backingHeight}`;
          const initialSnap = ctx.getImageData(0, 0, canvas.width, canvas.height);
          historyRef.current = [initialSnap];
          historyIdxRef.current = 0;
          emitHistoryFlags();
        }
      };

      void load();
      return () => {
        cancelled = true;
      };
    }, [frameId, frameImageDataUrl, width, height, backingWidth, backingHeight, isPlaying, emitHistoryFlags, setupLogicalTransform, clearCanvasPixels]);

    const commitCurrentCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const url = canvas.toDataURL('image/png');
      onFrameChange(url);
      // Save a real process checkpoint after each committed edit (stroke, shape,
      // fill, undo/redo, clear or import), not merely repeated copies of the last frame.
      void cleanRecordingRef.current?.capture(true);
    }, [onFrameChange]);

    // Re-check drawing layer only when returning to the recorded frame (never trigger on
    // sceneElements / reference overlay visibility toggles).
    useEffect(() => {
      const active = cleanRecordingRef.current;
      if (!active || active.disposed) return;
      if (getBaseFrameId(frameId) !== active.targetFrameId) return;
      if (active.layerDebounceId !== null) window.clearTimeout(active.layerDebounceId);
      active.layerDebounceId = window.setTimeout(() => {
        active.layerDebounceId = null;
        void active.capture(false);
      }, 280);
    }, [frameId]);

    // Clear active Bézier preview safely when leaving the tool or switching frames.
    useEffect(() => {
      if (tool !== 'bezier') {
        if (bezierStateRef.current.nodes.length > 0 || bezierDragRef.current) {
          clearBezierPathState();
        }
        return;
      }
      redrawBezierPreview();
    }, [tool, color, strokeSize, opacity, zoom, redrawBezierPreview, clearBezierPathState]);

    useEffect(() => {
      if (tool !== 'eraser' || isPlaying) {
        if (eraserRingRef.current) eraserRingRef.current.style.display = 'none';
      }
    }, [tool, isPlaying]);

    useEffect(() => {
      if (bezierStateRef.current.nodes.length > 0 || bezierDragRef.current) {
        clearBezierPathState();
      }
    }, [frameId, clearBezierPathState]);

    const confirmBezierPathInternal = useCallback(() => {
      const current = bezierStateRef.current;
      if (current.nodes.length < 2) return false;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (!canvas || !ctx) return false;
      setupLogicalTransform(ctx);
      const drew = rasterizeBezierPath(ctx, current, { color, strokeSize, opacity });
      if (!drew) return false;
      clearBezierPathState();
      pushHistory(ctx.getImageData(0, 0, canvas.width, canvas.height));
      commitCurrentCanvas();
      return true;
    }, [color, strokeSize, opacity, clearBezierPathState, pushHistory, commitCurrentCanvas, setupLogicalTransform]);

    useImperativeHandle(
      ref,
      () => ({
        undo: () => {
          const canvas = canvasRef.current;
          if (!canvas || historyIdxRef.current <= 0) return;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          historyIdxRef.current -= 1;
          ctx.putImageData(historyRef.current[historyIdxRef.current], 0, 0);
          setupLogicalTransform(ctx);
          emitHistoryFlags();
          commitCurrentCanvas();
        },
        redo: () => {
          const canvas = canvasRef.current;
          if (!canvas || historyIdxRef.current >= historyRef.current.length - 1) return;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          historyIdxRef.current += 1;
          ctx.putImageData(historyRef.current[historyIdxRef.current], 0, 0);
          setupLogicalTransform(ctx);
          emitHistoryFlags();
          commitCurrentCanvas();
        },
        clearCanvas: () => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          clearCanvasPixels(canvas);
          setupLogicalTransform(ctx);
          pushHistory(ctx.getImageData(0, 0, canvas.width, canvas.height));
          commitCurrentCanvas();
        },
        importImageUrl: async (url: string) => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          const img = await loadImage(url);
          setupLogicalTransform(ctx);
          const scale = Math.min((width * 0.9) / img.width, (height * 0.9) / img.height, 1);
          const dw = img.width * scale;
          const dh = img.height * scale;
          const dx = (width - dw) / 2;
          const dy = (height - dh) / 2;
          ctx.drawImage(img, dx, dy, dw, dh);
          pushHistory(ctx.getImageData(0, 0, canvas.width, canvas.height));
          commitCurrentCanvas();
        },
        resetView: () => {
          fitCanvasToContainer();
        },
        zoomBy: (factor: number) => {
          setZoom((prev) => {
            const next = Math.max(0.2, Math.min(5, prev * factor));
            onZoomChange(Math.round(next * 100));
            return next;
          });
        },
        getImageDataUrl: () => {
          const canvas = canvasRef.current;
          return canvas ? canvas.toDataURL('image/png') : frameImageDataUrl;
        },
        startCleanRecording: async (session: RecordingSession, resume = false) => {
          const source = canvasRef.current;
          if (!source) return false;
          if (cleanRecordingRef.current) {
            const previous = cleanRecordingRef.current;
            cleanRecordingRef.current = null;
            try {
              await previous.stopAndFlush();
            } catch {
              previous.detachOnly();
            }
          }

          const { width: outputWidth, height: outputHeight } = normalizeEvenDimensions(
            session.width || widthRef.current,
            session.height || heightRef.current
          );

          const output = document.createElement('canvas');
          output.width = outputWidth;
          output.height = outputHeight;
          const context = output.getContext('2d', { alpha: false });
          if (!context) return false;
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = 'high';

          const sampleCanvas = document.createElement('canvas');
          sampleCanvas.width = 48;
          sampleCanvas.height = 48;
          const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

          const lockedFrameId =
            (resume && session.sourceFrameId) || session.sourceFrameId || getBaseFrameId(currentFrameIdRef.current);
          const lockedBg =
            !session.backgroundColor || session.backgroundColor === 'transparent'
              ? '#FFFFFF'
              : session.backgroundColor;

          // Wait briefly if the drawing frame is still finishing its initial image load.
          const loadWaitDeadline = Date.now() + 2_000;
          while (
            getBaseFrameId(currentFrameIdRef.current) === lockedFrameId &&
            loadedFrameKeyRef.current !==
              getExpectedLoadedFrameKey(currentFrameIdRef.current, canvasRef.current) &&
            Date.now() < loadWaitDeadline
          ) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
          }

          const controller: ActiveCaptureController = {
            sessionId: session.id,
            targetFrameId: lockedFrameId,
            lockedBackgroundColor: lockedBg,
            outputWidth,
            outputHeight,
            accumulatedMs: resume ? Math.max(0, session.elapsedMs || 0) : 0,
            visibleStartAt: document.visibilityState === 'hidden' ? null : Date.now(),
            lastTimestampMs: resume ? Math.max(0, session.elapsedMs || 0) : 0,
            nextSeq: resume ? Math.max(0, session.snapshotCount || 0) : 0,
            savedCount: resume ? Math.max(0, session.snapshotCount || 0) : 0,
            lastSignature: null,
            lastSourceHash: null,
            capturing: false,
            pendingCapture: false,
            pendingForce: false,
            writeQueue: Promise.resolve(),
            strokeIntervalId: null,
            compositionIntervalId: null,
            layerDebounceId: null,
            disposed: false,

            getElapsedMs: () => {
              const extra =
                controller.visibleStartAt !== null ? Math.max(0, Date.now() - controller.visibleStartAt) : 0;
              return Math.max(controller.lastTimestampMs, Math.round(controller.accumulatedMs + extra));
            },

            capture: async (force = false) => {
              if (controller.disposed) return;
              // Never record playback, other frames (such as reference frames),
              // or mid-load blank canvases during frame switches.
              if (isPlayingRef.current) return;
              if (getBaseFrameId(currentFrameIdRef.current) !== controller.targetFrameId) return;
              const liveCanvas = canvasRef.current;
              if (!liveCanvas) return;
              if (
                loadedFrameKeyRef.current !==
                getExpectedLoadedFrameKey(currentFrameIdRef.current, liveCanvas)
              ) {
                return;
              }

              if (controller.capturing) {
                controller.pendingCapture = true;
                controller.pendingForce = controller.pendingForce || force;
                return;
              }

              controller.capturing = true;
              try {
                const fillBg = controller.lockedBackgroundColor;
                const sourceHash = sampleCtx ? hashCanvasSample(liveCanvas, sampleCtx) : null;
                const fullSig = sourceHash ? `${fillBg}|${sourceHash}` : null;

                // Quick pre-check when not forced to avoid encoding identical idle frames.
                if (!force && fullSig && controller.lastSignature === fullSig) {
                  return;
                }

                const currentCanvas = canvasRef.current;
                if (!currentCanvas) return;

                // Double-check frame lock right before copying pixels from the drawing canvas.
                if (
                  controller.disposed ||
                  isPlayingRef.current ||
                  getBaseFrameId(currentFrameIdRef.current) !== controller.targetFrameId ||
                  loadedFrameKeyRef.current !==
                    getExpectedLoadedFrameKey(currentFrameIdRef.current, currentCanvas)
                ) {
                  return;
                }

                // Render ONLY the background color + user's drawing raster layer (`canvasRef`).
                // Reference images, imported layers, overlays, onion skin, and UI are NEVER drawn here.
                context.fillStyle = fillBg;
                context.fillRect(0, 0, outputWidth, outputHeight);
                context.drawImage(currentCanvas, 0, 0, outputWidth, outputHeight);

                const blob = await encodeCanvasBlob(output);
                if (controller.disposed) return;

                // Final safety check: reject snapshot if frame changed while encoding blob.
                if (getBaseFrameId(currentFrameIdRef.current) !== controller.targetFrameId) {
                  return;
                }

                const elapsedMs = controller.getElapsedMs();
                const seq = controller.nextSeq;
                controller.nextSeq += 1;
                controller.lastTimestampMs = elapsedMs;
                controller.lastSignature = fullSig;
                controller.lastSourceHash = sourceHash;

                // Queue progressive IndexedDB write sequentially so seq ordering stays intact.
                controller.writeQueue = controller.writeQueue
                  .then(async () => {
                    const updated = await appendRecordingSnapshot({
                      sessionId: controller.sessionId,
                      seq,
                      timestampMs: elapsedMs,
                      blob,
                    });
                    controller.savedCount = Math.max(controller.savedCount, updated.snapshotCount);
                    onRecordingStatsChangeRef.current?.({
                      elapsedMs: controller.getElapsedMs(),
                      snapshotCount: controller.savedCount,
                    });
                  })
                  .catch((err) => {
                    const msg =
                      err instanceof Error
                        ? err.message
                        : 'Falha ao salvar um quadro da gravação localmente.';
                    onRecordingErrorRef.current?.(msg);
                  });
              } finally {
                controller.capturing = false;
                if (controller.pendingCapture && !controller.disposed) {
                  const nextForce = controller.pendingForce;
                  controller.pendingCapture = false;
                  controller.pendingForce = false;
                  void controller.capture(nextForce);
                }
              }
            },

            detachOnly: () => {
              controller.disposed = true;
              if (controller.strokeIntervalId !== null) {
                window.clearInterval(controller.strokeIntervalId);
                controller.strokeIntervalId = null;
              }
              if (controller.compositionIntervalId !== null) {
                window.clearInterval(controller.compositionIntervalId);
                controller.compositionIntervalId = null;
              }
              if (controller.layerDebounceId !== null) {
                window.clearTimeout(controller.layerDebounceId);
                controller.layerDebounceId = null;
              }
              document.removeEventListener('visibilitychange', onVisibilityChange);
              window.removeEventListener('pagehide', onPageHide);
            },

            stopAndFlush: async () => {
              if (controller.visibleStartAt !== null) {
                controller.accumulatedMs += Math.max(0, Date.now() - controller.visibleStartAt);
                controller.visibleStartAt = null;
              }
              const finalElapsedMs = controller.getElapsedMs();

              // Wait briefly for any in-flight capture so the final forced capture can run.
              const waitDeadline = Date.now() + 2_500;
              while (controller.capturing && Date.now() < waitDeadline) {
                await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
              }
              if (!controller.disposed && !controller.capturing) {
                try {
                  await waitWithTimeout(controller.capture(true), 4_000);
                } catch {
                  // Continue finalizing with all already-saved snapshots.
                }
              }

              controller.detachOnly();

              try {
                await waitWithTimeout(controller.writeQueue, 5_000);
              } catch (err) {
                onRecordingErrorRef.current?.(
                  err instanceof Error ? err.message : 'Tempo esgotado ao salvar os quadros finais.'
                );
              }

              const safeElapsed = Math.max(finalElapsedMs, controller.lastTimestampMs);
              try {
                await waitWithTimeout(
                  updateRecordingSession(controller.sessionId, {
                    elapsedMs: safeElapsed,
                    snapshotCount: controller.savedCount,
                  }).then(() => {}),
                  3_000
                );
              } catch {
                // Non-fatal: finalize proceeds using already persisted snapshots.
              }

              return { elapsedMs: safeElapsed, snapshotCount: controller.savedCount };
            },
          };

          const onVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
              if (controller.visibleStartAt !== null) {
                controller.accumulatedMs += Math.max(0, Date.now() - controller.visibleStartAt);
                controller.visibleStartAt = null;
              }
              const elapsed = controller.getElapsedMs();
              void controller.capture(true).finally(() => {
                void updateRecordingSession(controller.sessionId, {
                  elapsedMs: elapsed,
                  snapshotCount: controller.savedCount,
                }).catch(() => {});
              });
            } else if (controller.visibleStartAt === null) {
              controller.visibleStartAt = Date.now();
            }
          };

          const onPageHide = () => {
            if (controller.visibleStartAt !== null) {
              controller.accumulatedMs += Math.max(0, Date.now() - controller.visibleStartAt);
              controller.visibleStartAt = null;
            }
            const elapsed = controller.getElapsedMs();
            void controller.capture(true);
            void updateRecordingSession(controller.sessionId, {
              elapsedMs: elapsed,
              snapshotCount: controller.savedCount,
            }).catch(() => {});
          };

          document.addEventListener('visibilitychange', onVisibilityChange);
          window.addEventListener('pagehide', onPageHide);

          // Capture smoothly during active strokes (every 750ms).
          controller.strokeIntervalId = window.setInterval(() => {
            if (isDrawingRef.current) {
              void controller.capture(true);
            }
          }, 750);

          // Periodic composition check & stats tick (catches any layer/frame/idle timing updates).
          controller.compositionIntervalId = window.setInterval(() => {
            void controller.capture(false);
            onRecordingStatsChangeRef.current?.({
              elapsedMs: controller.getElapsedMs(),
              snapshotCount: controller.savedCount,
            });
          }, 2_500);

          cleanRecordingRef.current = controller;

          // Capture the initial checkpoint immediately and confirm it persisted.
          try {
            await controller.capture(true);
            await waitWithTimeout(controller.writeQueue, 10_000);
          } catch {
            // Handled below via savedCount check and guaranteed cleanup.
          }
          if (controller.savedCount <= 0) {
            controller.detachOnly();
            if (cleanRecordingRef.current === controller) {
              cleanRecordingRef.current = null;
            }
            return false;
          }
          return true;
        },

        pauseCleanRecording: async () => {
          const active = cleanRecordingRef.current;
          if (!active) return null;
          cleanRecordingRef.current = null;
          return active.stopAndFlush();
        },

        getRecordingStats: () => {
          const active = cleanRecordingRef.current;
          if (!active) return { active: false, elapsedMs: 0, snapshotCount: 0 };
          return {
            active: true,
            elapsedMs: active.getElapsedMs(),
            snapshotCount: active.savedCount,
          };
        },

        undoBezierPoint: () => {
          lastTapLastAnchorRef.current = null;
          updateBezierState(undoLastBezierNode(bezierStateRef.current));
        },
        toggleCloseBezierPath: () => {
          lastTapLastAnchorRef.current = null;
          updateBezierState(toggleBezierClosed(bezierStateRef.current));
        },
        toggleFillBezierPath: () => {
          updateBezierState(toggleBezierFilled(bezierStateRef.current));
        },
        confirmBezierPath: () => confirmBezierPathInternal(),
        cancelBezierPath: () => {
          clearBezierPathState();
        },
      }),
      [
        width,
        height,
        frameImageDataUrl,
        commitCurrentCanvas,
        emitHistoryFlags,
        pushHistory,
        fitCanvasToContainer,
        onZoomChange,
        updateBezierState,
        confirmBezierPathInternal,
        clearBezierPathState,
      ]
    );

    const clientToCanvasPoint = (clientX: number, clientY: number, pressure: number): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0, pressure };
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0, pressure };
      // Convert once into logical canvas coordinates (matching ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0)).
      const x = ((clientX - rect.left) * (canvas.width / rect.width)) / scaleX;
      const y = ((clientY - rect.top) * (canvas.height / rect.height)) / scaleY;
      return { x, y, pressure };
    };

    const eraserDiameter = Math.max(2, strokeSize * 1.4);

    const applyEraserStyle = (ctx: CanvasRenderingContext2D) => {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.fillStyle = 'rgba(0,0,0,1)';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = eraserDiameter;
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      ctx.filter = 'none';
    };

    const eraseDot = (ctx: CanvasRenderingContext2D, pt: { x: number; y: number }) => {
      ctx.save();
      applyEraserStyle(ctx);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, eraserDiameter / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const eraseSegment = (
      ctx: CanvasRenderingContext2D,
      from: { x: number; y: number },
      to: { x: number; y: number }
    ) => {
      ctx.save();
      applyEraserStyle(ctx);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy);
      const r = eraserDiameter / 2;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      const step = Math.max(1, r * 0.5);
      if (dist > step) {
        const count = Math.ceil(dist / step);
        ctx.beginPath();
        for (let i = 0; i <= count; i++) {
          const t = i / count;
          const x = from.x + dx * t;
          const y = from.y + dy * t;
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(to.x, to.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const updateEraserRing = (pt: { x: number; y: number } | null) => {
      const ring = eraserRingRef.current;
      if (!ring) return;
      if (!pt || tool !== 'eraser' || isPlaying) {
        ring.style.display = 'none';
        return;
      }
      ring.style.display = 'block';
      ring.style.left = `${pt.x}px`;
      ring.style.top = `${pt.y}px`;
    };

    const applyStrokeStyle = (ctx: CanvasRenderingContext2D, activeTool: DrawingTool, pressure = 0.5) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (activeTool === 'eraser') {
        applyEraserStyle(ctx);
      } else if (activeTool === 'pencil') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.globalAlpha = opacity;
        const factor = pressure > 0 ? 0.72 + pressure * 0.56 : 1;
        ctx.lineWidth = Math.max(1, strokeSize * 0.8 * factor);
      } else if (activeTool === 'marker') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.globalAlpha = opacity;
        ctx.lineWidth = strokeSize * 1.25;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.globalAlpha = opacity;
        const factor = pressure > 0 ? 0.5 + pressure : 1;
        ctx.lineWidth = Math.max(1, strokeSize * factor);
      }
    };

    const drawShapeOnCtx = (
      ctx: CanvasRenderingContext2D,
      activeTool: DrawingTool,
      start: Point,
      end: Point
    ) => {
      ctx.save();
      applyStrokeStyle(ctx, activeTool, 0.5);
      ctx.beginPath();
      if (activeTool === 'line') {
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
      } else if (activeTool === 'rect') {
        ctx.rect(start.x, start.y, end.x - start.x, end.y - start.y);
      } else if (activeTool === 'circle') {
        const cx = (start.x + end.x) / 2;
        const cy = (start.y + end.y) / 2;
        const rx = Math.abs(end.x - start.x) / 2;
        const ry = Math.abs(end.y - start.y) / 2;
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      } else if (activeTool === 'triangle') {
        const topX = (start.x + end.x) / 2;
        ctx.moveTo(topX, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.lineTo(start.x, end.y);
        ctx.closePath();
      }
      ctx.stroke();
      ctx.restore();
    };

    const getSoftShadeRadius = () => {
      const blend = Math.min(1, Math.max(0, (strokeSize - 4) / 16));
      const factor = 0.55 + blend * 0.85;
      return Math.max(0.5, strokeSize * factor);
    };

    const getSoftShadeDab = (radius: number): HTMLCanvasElement => {
      const dabScale = radius < 8 ? 4 : 2;
      const size = Math.max(4, Math.ceil(radius * dabScale));
      const key = `${color}|${size}`;
      const cached = softShadeDabRef.current;
      if (cached && cached.key === key) return cached.canvas;

      const dab = document.createElement('canvas');
      dab.width = size;
      dab.height = size;
      const dCtx = dab.getContext('2d');
      if (dCtx) {
        const half = size / 2;
        const grad = dCtx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0, 'rgba(0,0,0,0.85)');
        grad.addColorStop(0.35, 'rgba(0,0,0,0.48)');
        grad.addColorStop(0.7, 'rgba(0,0,0,0.13)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        dCtx.fillStyle = grad;
        dCtx.fillRect(0, 0, size, size);
        dCtx.globalCompositeOperation = 'source-in';
        dCtx.fillStyle = color;
        dCtx.fillRect(0, 0, size, size);
      }
      softShadeDabRef.current = { key, canvas: dab };
      return dab;
    };

    const stampSoftShadeDot = (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      radius: number
    ) => {
      const dab = getSoftShadeDab(radius);
      ctx.drawImage(dab, x - radius, y - radius, radius * 2, radius * 2);
    };

    const stampSoftShadeSegment = (
      ctx: CanvasRenderingContext2D,
      from: { x: number; y: number },
      to: { x: number; y: number },
      radius: number
    ) => {
      const dab = getSoftShadeDab(radius);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy);
      const step = Math.max(0.4, radius * 0.28);
      const count = Math.max(1, Math.ceil(dist / step));
      const d = radius * 2;
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        ctx.drawImage(dab, from.x + dx * t - radius, from.y + dy * t - radius, d, d);
      }
    };

    const stampSoftShadeQuad = (
      ctx: CanvasRenderingContext2D,
      start: { x: number; y: number },
      ctrl: { x: number; y: number },
      end: { x: number; y: number },
      radius: number
    ) => {
      const dab = getSoftShadeDab(radius);
      const approxLen =
        Math.hypot(ctrl.x - start.x, ctrl.y - start.y) +
        Math.hypot(end.x - ctrl.x, end.y - ctrl.y);
      const step = Math.max(0.4, radius * 0.28);
      const count = Math.max(1, Math.ceil(approxLen / step));
      const d = radius * 2;
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        const u = 1 - t;
        const x = u * u * start.x + 2 * u * t * ctrl.x + t * t * end.x;
        const y = u * u * start.y + 2 * u * t * ctrl.y + t * t * end.y;
        ctx.drawImage(dab, x - radius, y - radius, d, d);
      }
    };

    const drawSmoothPath = (ctx: CanvasRenderingContext2D, pts: Point[], activeTool: DrawingTool) => {
      if (pts.length === 0) return;
      const radius = Math.round((stabilizer / 100) * 4);
      const stablePoints = radius < 1 ? pts : pts.map((point, index) => {
        const from = Math.max(0, index - radius);
        const to = Math.min(pts.length - 1, index + radius);
        const sample = pts.slice(from, to + 1);
        return {
          x: sample.reduce((sum, item) => sum + item.x, 0) / sample.length,
          y: sample.reduce((sum, item) => sum + item.y, 0) / sample.length,
          pressure: point.pressure,
        };
      });

      const tracePath = (offsetX = 0, offsetY = 0) => {
        ctx.beginPath();
        if (stablePoints.length === 1) {
          ctx.arc(stablePoints[0].x + offsetX, stablePoints[0].y + offsetY, Math.max(0.7, ctx.lineWidth / 2), 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.moveTo(stablePoints[0].x + offsetX, stablePoints[0].y + offsetY);
        for (let i = 1; i < stablePoints.length - 1; i++) {
          const midX = (stablePoints[i].x + stablePoints[i + 1].x) / 2;
          const midY = (stablePoints[i].y + stablePoints[i + 1].y) / 2;
          ctx.quadraticCurveTo(stablePoints[i].x + offsetX, stablePoints[i].y + offsetY, midX + offsetX, midY + offsetY);
        }
        const last = stablePoints[stablePoints.length - 1];
        ctx.lineTo(last.x + offsetX, last.y + offsetY);
        ctx.stroke();
      };

      ctx.save();
      if (activeTool === 'eraser') {
        applyEraserStyle(ctx);
        if (stablePoints.length === 1) {
          ctx.beginPath();
          ctx.arc(stablePoints[0].x, stablePoints[0].y, eraserDiameter / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          tracePath();
        }
        ctx.restore();
        return;
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (activeTool === 'spray') {
        const spread = Math.max(5, strokeSize * 2.1);
        const dotsPerPoint = Math.max(7, Math.min(26, Math.round(strokeSize * 1.1)));
        stablePoints.forEach((point, index) => {
          for (let dot = 0; dot < dotsPerPoint; dot++) {
            const seed = (index + 1) * 92821 + (dot + 1) * 68917;
            const randomA = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
            const randomB = ((Math.sin(seed * 1.73) * 24634.6345) % 1 + 1) % 1;
            const angle = randomA * Math.PI * 2;
            const distance = Math.sqrt(randomB) * spread;
            ctx.globalAlpha = opacity * (0.42 + randomA * 0.48);
            ctx.beginPath();
            ctx.arc(point.x + Math.cos(angle) * distance, point.y + Math.sin(angle) * distance, 0.6 + randomB * 1.25, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      } else if (activeTool === 'crayon') {
        ctx.globalAlpha = opacity;
        ctx.lineWidth = Math.max(2, strokeSize * 1.05);
        tracePath();
        const grainCount = Math.min(900, stablePoints.length * Math.max(4, Math.round(strokeSize * 0.8)));
        for (let i = 0; i < grainCount; i++) {
          const point = stablePoints[i % stablePoints.length];
          const seed = (i + 1) * 127.1;
          const a = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const b = ((Math.sin(seed * 2.17) * 24634.6345) % 1 + 1) % 1;
          ctx.globalAlpha = opacity * (0.55 + a * 0.35);
          ctx.beginPath();
          ctx.arc(point.x + (a - 0.5) * strokeSize * 1.5, point.y + (b - 0.5) * strokeSize * 1.5, 0.45 + a * 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'coloredPencil') {
        ctx.lineWidth = Math.max(1.2, strokeSize * 0.62);
        ctx.globalAlpha = opacity * 0.42;
        tracePath(-0.55, -0.35);
        tracePath(0.35, 0.35);
        ctx.lineWidth = Math.max(1.2, strokeSize * 0.75);
        ctx.globalAlpha = opacity;
        tracePath();
      } else if (activeTool === 'charcoal') {
        ctx.globalAlpha = opacity;
        ctx.lineWidth = Math.max(2, strokeSize * 1.35);
        tracePath();
        const flecks = Math.min(500, stablePoints.length * 5);
        for (let i = 0; i < flecks; i++) {
          const point = stablePoints[i % stablePoints.length];
          const seed = (i + 1) * 53.17;
          const a = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const b = ((Math.sin(seed * 1.9) * 24634.6345) % 1 + 1) % 1;
          ctx.globalAlpha = opacity * 0.45;
          ctx.beginPath();
          ctx.arc(point.x + (a - 0.5) * strokeSize * 1.65, point.y + (b - 0.5) * strokeSize * 1.65, 0.6 + a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'softBrush') {
        ctx.globalAlpha = opacity * 0.28;
        ctx.lineWidth = Math.max(3, strokeSize * 1.45);
        tracePath();
        ctx.globalAlpha = opacity;
        ctx.lineWidth = Math.max(2, strokeSize * 1.1);
        tracePath();
      } else if (activeTool === 'softShade') {
        ctx.globalAlpha = 1;
        const radius = getSoftShadeRadius();
        if (stablePoints.length === 1) {
          stampSoftShadeDot(ctx, stablePoints[0].x, stablePoints[0].y, radius);
        } else {
          for (let i = 1; i < stablePoints.length; i++) {
            stampSoftShadeSegment(ctx, stablePoints[i - 1], stablePoints[i], radius);
          }
        }
      } else if (activeTool === 'watercolor') {
        ctx.globalAlpha = opacity * 0.35;
        ctx.lineWidth = Math.max(3, strokeSize * 1.45);
        tracePath(-0.35, 0.25);
        ctx.globalAlpha = opacity;
        ctx.lineWidth = Math.max(2, strokeSize * 1.15);
        tracePath();
      } else if (activeTool === 'paintBrush') {
        ctx.globalAlpha = opacity;
        ctx.lineWidth = Math.max(2, strokeSize * 1.8);
        tracePath();
      } else if (activeTool === 'ultraFinePencil') {
        const latestPressure = stablePoints[stablePoints.length - 1].pressure;
        ctx.globalAlpha = opacity;
        ctx.lineWidth = computeUltraFineWidth(ultraFineSize, latestPressure, lastPointerTypeRef.current);
        if (stablePoints.length === 1) {
          ctx.beginPath();
          ctx.arc(stablePoints[0].x, stablePoints[0].y, Math.max(0.35, ctx.lineWidth / 2), 0, Math.PI * 2);
          ctx.fill();
        } else {
          tracePath();
        }
      } else {
        const latestPressure = stablePoints[stablePoints.length - 1].pressure;
        applyStrokeStyle(ctx, activeTool, latestPressure);
        if (stablePoints.length === 1) {
          ctx.beginPath();
          ctx.arc(stablePoints[0].x, stablePoints[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          tracePath();
        }
      }
      ctx.restore();
    };

    const drawStrokeDotAt = (
      ctx: CanvasRenderingContext2D,
      pt: Point,
      activeTool: DrawingTool,
      baseAlpha: number
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = activeTool === 'eraser' ? 'destination-out' : 'source-over';

      if (activeTool === 'spray') {
        const spread = Math.max(5, strokeSize * 2.1);
        const dots = Math.max(7, Math.min(26, Math.round(strokeSize * 1.1)));
        for (let dot = 0; dot < dots; dot++) {
          const seed = 92821 + (dot + 1) * 68917;
          const randomA = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const randomB = ((Math.sin(seed * 1.73) * 24634.6345) % 1 + 1) % 1;
          const angle = randomA * Math.PI * 2;
          const distance = Math.sqrt(randomB) * spread;
          ctx.globalAlpha = baseAlpha * (0.42 + randomA * 0.48);
          ctx.beginPath();
          ctx.arc(pt.x + Math.cos(angle) * distance, pt.y + Math.sin(angle) * distance, 0.6 + randomB * 1.25, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'softBrush') {
        ctx.globalAlpha = baseAlpha * 0.28;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.5, strokeSize * 0.725), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = baseAlpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, strokeSize * 0.55), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'softShade') {
        ctx.globalAlpha = baseAlpha;
        stampSoftShadeDot(ctx, pt.x, pt.y, getSoftShadeRadius());
      } else if (activeTool === 'ultraFinePencil') {
        ctx.globalAlpha = baseAlpha;
        const w = computeUltraFineWidth(ultraFineSize, pt.pressure, lastPointerTypeRef.current);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(0.35, w / 2), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'crayon') {
        ctx.globalAlpha = baseAlpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, strokeSize * 0.525), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'coloredPencil') {
        ctx.globalAlpha = baseAlpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(0.6, strokeSize * 0.375), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'charcoal') {
        ctx.globalAlpha = baseAlpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, strokeSize * 0.675), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'watercolor') {
        ctx.globalAlpha = baseAlpha * 0.35;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.5, strokeSize * 0.725), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = baseAlpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, strokeSize * 0.575), 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'paintBrush') {
        ctx.globalAlpha = baseAlpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, strokeSize * 0.9), 0, Math.PI * 2);
        ctx.fill();
      } else {
        applyStrokeStyle(ctx, activeTool, pt.pressure);
        ctx.globalAlpha = activeTool === 'eraser' ? 1 : baseAlpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(0.5, ctx.lineWidth / 2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawStrokeQuadSegment = (
      ctx: CanvasRenderingContext2D,
      startMid: { x: number; y: number },
      ctrlPt: Point,
      endMid: { x: number; y: number },
      activeTool: DrawingTool,
      pointIndex: number,
      baseAlpha: number
    ) => {
      const traceQuad = (offsetX = 0, offsetY = 0) => {
        ctx.beginPath();
        ctx.moveTo(startMid.x + offsetX, startMid.y + offsetY);
        ctx.quadraticCurveTo(ctrlPt.x + offsetX, ctrlPt.y + offsetY, endMid.x + offsetX, endMid.y + offsetY);
        ctx.stroke();
      };

      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = activeTool === 'eraser' ? 'destination-out' : 'source-over';

      if (activeTool === 'spray') {
        const spread = Math.max(5, strokeSize * 2.1);
        const dots = Math.max(7, Math.min(26, Math.round(strokeSize * 1.1)));
        for (let dot = 0; dot < dots; dot++) {
          const seed = (pointIndex + 1) * 92821 + (dot + 1) * 68917;
          const randomA = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const randomB = ((Math.sin(seed * 1.73) * 24634.6345) % 1 + 1) % 1;
          const angle = randomA * Math.PI * 2;
          const distance = Math.sqrt(randomB) * spread;
          ctx.globalAlpha = baseAlpha * (0.42 + randomA * 0.48);
          ctx.beginPath();
          ctx.arc(endMid.x + Math.cos(angle) * distance, endMid.y + Math.sin(angle) * distance, 0.6 + randomB * 1.25, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'crayon') {
        ctx.globalAlpha = baseAlpha;
        ctx.lineWidth = Math.max(2, strokeSize * 1.05);
        traceQuad();
        const grainCount = Math.max(4, Math.min(18, Math.round(strokeSize * 0.8)));
        for (let i = 0; i < grainCount; i++) {
          const seed = (pointIndex * 31 + i + 1) * 127.1;
          const a = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const b = ((Math.sin(seed * 2.17) * 24634.6345) % 1 + 1) % 1;
          ctx.globalAlpha = baseAlpha * (0.55 + a * 0.35);
          ctx.beginPath();
          ctx.arc(ctrlPt.x + (a - 0.5) * strokeSize * 1.5, ctrlPt.y + (b - 0.5) * strokeSize * 1.5, 0.45 + a * 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'coloredPencil') {
        ctx.lineWidth = Math.max(1.2, strokeSize * 0.62);
        ctx.globalAlpha = baseAlpha * 0.42;
        traceQuad(-0.55, -0.35);
        traceQuad(0.35, 0.35);
        ctx.lineWidth = Math.max(1.2, strokeSize * 0.75);
        ctx.globalAlpha = baseAlpha;
        traceQuad();
      } else if (activeTool === 'charcoal') {
        ctx.globalAlpha = baseAlpha;
        ctx.lineWidth = Math.max(2, strokeSize * 1.35);
        traceQuad();
        for (let i = 0; i < 5; i++) {
          const seed = (pointIndex * 11 + i + 1) * 53.17;
          const a = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const b = ((Math.sin(seed * 1.9) * 24634.6345) % 1 + 1) % 1;
          ctx.globalAlpha = baseAlpha * 0.45;
          ctx.beginPath();
          ctx.arc(ctrlPt.x + (a - 0.5) * strokeSize * 1.65, ctrlPt.y + (b - 0.5) * strokeSize * 1.65, 0.6 + a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'softBrush') {
        ctx.globalAlpha = baseAlpha * 0.28;
        ctx.lineWidth = Math.max(3, strokeSize * 1.45);
        traceQuad();
        ctx.globalAlpha = baseAlpha;
        ctx.lineWidth = Math.max(2, strokeSize * 1.1);
        traceQuad();
      } else if (activeTool === 'softShade') {
        ctx.globalAlpha = baseAlpha;
        stampSoftShadeQuad(ctx, startMid, ctrlPt, endMid, getSoftShadeRadius());
      } else if (activeTool === 'watercolor') {
        ctx.globalAlpha = baseAlpha * 0.35;
        ctx.lineWidth = Math.max(3, strokeSize * 1.45);
        traceQuad(-0.35, 0.25);
        ctx.globalAlpha = baseAlpha;
        ctx.lineWidth = Math.max(2, strokeSize * 1.15);
        traceQuad();
      } else if (activeTool === 'paintBrush') {
        ctx.globalAlpha = baseAlpha;
        ctx.lineWidth = Math.max(2, strokeSize * 1.8);
        traceQuad();
      } else if (activeTool === 'ultraFinePencil') {
        ctx.globalAlpha = baseAlpha;
        ctx.lineWidth = computeUltraFineWidth(ultraFineSize, ctrlPt.pressure, lastPointerTypeRef.current);
        traceQuad();
      } else {
        applyStrokeStyle(ctx, activeTool, ctrlPt.pressure);
        ctx.globalAlpha = activeTool === 'eraser' ? 1 : baseAlpha;
        traceQuad();
      }
      ctx.restore();
    };

    const resetPreviewCanvas = () => {
      const preview = previewCanvasRef.current;
      if (!preview) return;
      preview.style.opacity = '';
      if (tool !== 'bezier') {
        clearCanvasPixels(preview);
      }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (isPlaying) return;
      // Keep pointer capture resilient on touch devices. A stale pointer can
      // otherwise leave the canvas thinking a second finger is still active.
      try {
        if (!(e.currentTarget as HTMLDivElement).hasPointerCapture(e.pointerId)) {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        }
      } catch {
        // Continue drawing even if the browser cannot capture this pointer.
      }
      pointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      lastPointerTypeRef.current = e.pointerType || 'touch';

      // Two fingers on a selected object transform that object, not the paper.
      if (pointersRef.current.size === 2) {
        // Cancel any single-finger accidental stroke start
        if (isDrawingRef.current) {
          const mode = activeStrokeModeRef.current;
          if ((mode === 'direct' || mode === 'eraser-rebuild') && snapshotBeforeStrokeRef.current) {
            const canvas = canvasRef.current;
            const ctx = canvas?.getContext('2d', { willReadFrequently: true });
            if (ctx) ctx.putImageData(snapshotBeforeStrokeRef.current, 0, 0);
          }
          resetPreviewCanvas();
          activeStrokeModeRef.current = null;
          lastMidRef.current = null;
          previewCompositeAlphaRef.current = 1;
          isDrawingRef.current = false;
          pointsRef.current = [];
        }
        // Keep active Bézier path nodes intact when zooming/panning with two fingers.
        bezierDragRef.current = null;
        dragElementRef.current = null;
        const [p1, p2] = Array.from(pointersRef.current.values());
        const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
        const midX = (p1.clientX + p2.clientX) / 2;
        const midY = (p1.clientY + p2.clientY) / 2;
        const selected = tool === 'select' ? sceneElements.find((item) => item.id === selectedElementId && item.visible && !item.locked) : undefined;
        if (selected) {
          const mid = clientToCanvasPoint(midX, midY, 0.5);
          const margin = 36;
          const onElement =
            mid.x >= selected.x - margin &&
            mid.x <= selected.x + selected.width + margin &&
            mid.y >= selected.y - margin &&
            mid.y <= selected.y + selected.height + margin;
          if (onElement) {
            elementPinchStartRef.current = { id: selected.id, dist: Math.max(1, dist), midX: mid.x, midY: mid.y, x: selected.x, y: selected.y, width: selected.width, height: selected.height, rotation: selected.rotation, angle: Math.atan2(p2.clientY - p1.clientY, p2.clientX - p1.clientX) };
            pinchStartRef.current = null;
            return;
          }
        }
        elementPinchStartRef.current = null;
        pinchStartRef.current = {
          dist: Math.max(1, dist),
          zoom,
          midX,
          midY,
          panX: pan.x,
          panY: pan.y,
        };
        return;
      }

      if (pointersRef.current.size > 2) return;

      // Pan mode or middle mouse button or spacebar
      if (tool === 'pan' || spacePressed || e.button === 1) {
        isPanningRef.current = true;
        panStartRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          panX: pan.x,
          panY: pan.y,
        };
        return;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
      const pt = clientToCanvasPoint(e.clientX, e.clientY, pressure);

      if (tool === 'rig') {
        const target = sceneElements.find((item) => item.id === selectedElementId && item.visible && !item.locked);
        if (!target) {
          const hit = [...sceneElements].reverse().find((item) => item.visible && pt.x >= item.x && pt.x <= item.x + item.width && pt.y >= item.y && pt.y <= item.y + item.height);
          onSelectElement?.(hit?.id || null);
          return;
        }
        const pivotX = target.pivotX ?? 0.5;
        const pivotY = target.pivotY ?? 0.5;
        const activePivot = {
          x: target.x + pivotX * target.width,
          y: target.y + pivotY * target.height,
        };
        const rect = canvas.getBoundingClientRect();
        const hitRadius =
          rect.width > 0 && rect.height > 0
            ? Math.max(
                (22 * (canvas.width / rect.width)) / scaleX,
                (22 * (canvas.height / rect.height)) / scaleY
              )
            : 22;
        if (Math.hypot(pt.x - activePivot.x, pt.y - activePivot.y) > hitRadius) return;
        rigDragRef.current = {
          pointerId: e.pointerId,
          id: target.id,
          pivotX: activePivot.x,
          pivotY: activePivot.y,
          startAngle: Math.atan2(pt.y - activePivot.y, pt.x - activePivot.x),
          startRotation: target.rotation,
        };
        return;
      }

      if (tool === 'select') {
        const hit = [...sceneElements].reverse().find((item) =>
          item.visible && pt.x >= item.x && pt.x <= item.x + item.width && pt.y >= item.y && pt.y <= item.y + item.height
        );
        onSelectElement?.(hit?.id || null);
        if (hit && !hit.locked) {
          dragElementRef.current = { pointerId: e.pointerId, id: hit.id, lastX: pt.x, lastY: pt.y };
        }
        return;
      }

      if (tool === 'eyedropper') {
        const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(pt.x * scaleX)));
        const py = Math.max(0, Math.min(canvas.height - 1, Math.floor(pt.y * scaleY)));
        const pixel = ctx.getImageData(px, py, 1, 1).data;
        if (pixel[3] > 10) {
          onPickColor(rgbToHex(pixel[0], pixel[1], pixel[2]));
        } else if (backgroundColor !== 'transparent') {
          onPickColor(backgroundColor);
        }
        return;
      }

      if (tool === 'fill') {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const changed = floodFillImageData(
          imgData,
          pt.x * scaleX,
          pt.y * scaleY,
          color,
          Math.round(opacity * 255),
          34
        );
        if (changed) {
          ctx.putImageData(imgData, 0, 0);
          setupLogicalTransform(ctx);
          pushHistory(ctx.getImageData(0, 0, canvas.width, canvas.height));
          commitCurrentCanvas();
        }
        return;
      }

      if (tool === 'bezier') {
        const uiScale = getUiScale();
        const current = bezierStateRef.current;
        const handleHitRadius = Math.max(12, 22 * uiScale);
        const anchorHitRadius = Math.max(12, 20 * uiScale);

        // 1. Prioritize dragging directional handles.
        const handleHit = hitTestBezierHandle(current.nodes, pt, handleHitRadius);
        if (handleHit) {
          lastTapLastAnchorRef.current = null;
          bezierDragRef.current = {
            pointerId: e.pointerId,
            mode: 'handle',
            nodeIndex: handleHit.nodeIndex,
            handleKind: handleHit.kind,
            startX: pt.x,
            startY: pt.y,
            moved: false,
          };
          return;
        }

        // 2. Check existing anchor points (double-tap last confirms, tap first closes, drag moves).
        const anchorHit = hitTestBezierAnchor(current.nodes, pt, anchorHitRadius);
        if (anchorHit !== null) {
          const lastIdx = current.nodes.length - 1;
          if (anchorHit === lastIdx && current.nodes.length >= 2) {
            const now = Date.now();
            const prevTap = lastTapLastAnchorRef.current;
            if (
              prevTap &&
              now - prevTap.time <= 420 &&
              Math.hypot(pt.x - prevTap.x, pt.y - prevTap.y) <= anchorHitRadius * 1.4
            ) {
              confirmBezierPathInternal();
              return;
            }
          }
          bezierDragRef.current = {
            pointerId: e.pointerId,
            mode: 'anchor',
            nodeIndex: anchorHit,
            startX: pt.x,
            startY: pt.y,
            moved: false,
          };
          return;
        }

        // 3. Tap empty area: append a new anchor if path is still open.
        lastTapLastAnchorRef.current = null;
        if (!current.closed) {
          const newNode = createBezierNode(pt.x, pt.y);
          const nextNodes = [...current.nodes, newNode];
          updateBezierState({ ...current, nodes: nextNodes });
          bezierDragRef.current = {
            pointerId: e.pointerId,
            mode: 'create',
            nodeIndex: nextNodes.length - 1,
            startX: pt.x,
            startY: pt.y,
            moved: false,
          };
        }
        return;
      }

      setupLogicalTransform(ctx);
      snapshotBeforeStrokeRef.current =
        historyIdxRef.current >= 0 && historyRef.current[historyIdxRef.current]
          ? historyRef.current[historyIdxRef.current]
          : ctx.getImageData(0, 0, canvas.width, canvas.height);
      isDrawingRef.current = true;

      if (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'triangle') {
        shapeStartRef.current = pt;
        activeStrokeModeRef.current = null;
      } else {
        pointsRef.current = [pt];
        lastMidRef.current = { x: pt.x, y: pt.y };

        const isOpaqueDirect =
          tool === 'eraser' || (tool !== 'spray' && tool !== 'softShade' && opacity >= 0.99);
        const passPreviewAlpha = tool === 'softShade' ? SOFT_SHADE_PASS_ALPHA * opacity : opacity;

        if (tool === 'eraser') {
          activeStrokeModeRef.current = 'direct';
          previewCompositeAlphaRef.current = 1;
          updateEraserRing(pt);
          eraseDot(ctx, pt);
        } else if (stabilizer > 0) {
          const preview = previewCanvasRef.current;
          const pCtx = preview?.getContext('2d');
          if (preview && pCtx) {
            activeStrokeModeRef.current = 'preview-rebuild';
            const rebuildAlpha = tool === 'softShade' ? SOFT_SHADE_PASS_ALPHA * opacity : 1;
            previewCompositeAlphaRef.current = rebuildAlpha;
            preview.style.opacity = tool === 'softShade' ? String(rebuildAlpha) : '';
            clearCanvasPixels(preview);
            setupLogicalTransform(pCtx);
            drawSmoothPath(pCtx, pointsRef.current, tool);
          } else {
            activeStrokeModeRef.current = 'eraser-rebuild';
            drawSmoothPath(ctx, pointsRef.current, tool);
          }
        } else if (isOpaqueDirect) {
          activeStrokeModeRef.current = 'direct';
          previewCompositeAlphaRef.current = 1;
          drawStrokeDotAt(ctx, pt, tool, opacity);
        } else {
          const preview = previewCanvasRef.current;
          const pCtx = preview?.getContext('2d');
          if (preview && pCtx) {
            activeStrokeModeRef.current = 'preview';
            previewCompositeAlphaRef.current = passPreviewAlpha;
            preview.style.opacity = String(passPreviewAlpha);
            clearCanvasPixels(preview);
            setupLogicalTransform(pCtx);
            drawStrokeDotAt(pCtx, pt, tool, 1);
          } else {
            activeStrokeModeRef.current = 'direct';
            previewCompositeAlphaRef.current = 1;
            drawStrokeDotAt(ctx, pt, tool, passPreviewAlpha);
          }
        }
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      }

      // Pinch/rotate/translate the selected independent scene element.
      if (pointersRef.current.size === 2 && elementPinchStartRef.current) {
        const [p1, p2] = Array.from(pointersRef.current.values());
        const start = elementPinchStartRef.current;
        const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
        const mid = clientToCanvasPoint((p1.clientX + p2.clientX) / 2, (p1.clientY + p2.clientY) / 2, 0.5);
        const ratio = dist / start.dist;
        const nextWidth = Math.max(20, Math.min(width * 3, start.width * ratio));
        const nextHeight = Math.max(20, Math.min(height * 3, start.height * ratio));
        const angle = Math.atan2(p2.clientY - p1.clientY, p2.clientX - p1.clientX);
        const rotation = start.rotation + ((angle - start.angle) * 180) / Math.PI;
        onTransformElement?.(start.id, { width: nextWidth, height: nextHeight, x: start.x + (mid.x - start.midX) - (nextWidth - start.width) / 2, y: start.y + (mid.y - start.midY) - (nextHeight - start.height) / 2, rotation });
        return;
      }

      // Two-finger pinch zoom & pan
      if (pointersRef.current.size === 2 && pinchStartRef.current) {
        const [p1, p2] = Array.from(pointersRef.current.values());
        const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
        const midX = (p1.clientX + p2.clientX) / 2;
        const midY = (p1.clientY + p2.clientY) / 2;
        const ratio = dist / pinchStartRef.current.dist;
        const nextZoom = Math.max(0.2, Math.min(5, pinchStartRef.current.zoom * ratio));
        setZoom(nextZoom);
        onZoomChange(Math.round(nextZoom * 100));
        setPan({
          x: pinchStartRef.current.panX + (midX - pinchStartRef.current.midX),
          y: pinchStartRef.current.panY + (midY - pinchStartRef.current.midY),
        });
        return;
      }

      if (rigDragRef.current?.pointerId === e.pointerId) {
        const drag = rigDragRef.current;
        const pt = clientToCanvasPoint(e.clientX, e.clientY, 0.5);
        const angle = Math.atan2(pt.y - drag.pivotY, pt.x - drag.pivotX);
        const delta = ((angle - drag.startAngle) * 180) / Math.PI;
        onTransformElement?.(drag.id, {
          ...(() => {
            const item = sceneElements.find((element) => element.id === drag.id);
            return item ? { x: item.x, y: item.y, width: item.width, height: item.height } : { x: 0, y: 0, width: 1, height: 1 };
          })(),
          rotation: drag.startRotation + delta,
        });
        return;
      }

      if (dragElementRef.current?.pointerId === e.pointerId) {
        const pt = clientToCanvasPoint(e.clientX, e.clientY, 0.5);
        const drag = dragElementRef.current;
        onMoveElement?.(drag.id, pt.x - drag.lastX, pt.y - drag.lastY);
        drag.lastX = pt.x;
        drag.lastY = pt.y;
        return;
      }

      if (isPanningRef.current) {
        setPan({
          x: panStartRef.current.panX + (e.clientX - panStartRef.current.clientX),
          y: panStartRef.current.panY + (e.clientY - panStartRef.current.clientY),
        });
        return;
      }

      if (bezierDragRef.current?.pointerId === e.pointerId) {
        const drag = bezierDragRef.current;
        const pt = clientToCanvasPoint(e.clientX, e.clientY, 0.5);
        const uiScale = getUiScale();
        const dist = Math.hypot(pt.x - drag.startX, pt.y - drag.startY);
        if (dist > 4 * uiScale) {
          drag.moved = true;
        }
        const current = bezierStateRef.current;
        const target = current.nodes[drag.nodeIndex];
        if (!target) return;

        const nextNodes = [...current.nodes];
        if (drag.mode === 'create') {
          if (drag.moved) {
            const { inHandle, outHandle } = computeMirroredHandles(target, pt);
            nextNodes[drag.nodeIndex] = { ...target, inHandle, outHandle };
            updateBezierState({ ...current, nodes: nextNodes });
          }
        } else if (drag.mode === 'anchor') {
          if (drag.moved) {
            lastTapLastAnchorRef.current = null;
            nextNodes[drag.nodeIndex] = translateBezierNode(target, pt.x, pt.y);
            updateBezierState({ ...current, nodes: nextNodes });
          }
        } else if (drag.mode === 'handle' && drag.handleKind) {
          nextNodes[drag.nodeIndex] =
            drag.handleKind === 'out'
              ? { ...target, outHandle: { x: pt.x, y: pt.y } }
              : { ...target, inHandle: { x: pt.x, y: pt.y } };
          updateBezierState({ ...current, nodes: nextNodes });
        }
        return;
      }

      if (tool === 'eraser' && !isPlaying) {
        updateEraserRing(clientToCanvasPoint(e.clientX, e.clientY, 0.5));
      }

      if (!isDrawingRef.current || isPlaying) return;

      if (
        (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'triangle') &&
        shapeStartRef.current
      ) {
        const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
        const pt = clientToCanvasPoint(e.clientX, e.clientY, pressure);
        const preview = previewCanvasRef.current;
        const pCtx = preview?.getContext('2d');
        if (pCtx && preview) {
          clearCanvasPixels(preview);
          setupLogicalTransform(pCtx);
          drawShapeOnCtx(pCtx, tool, shapeStartRef.current, pt);
        }
        return;
      }

      const mode = activeStrokeModeRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (!ctx || !mode) return;

      const nativeEv = e.nativeEvent;
      const coalesced =
        typeof nativeEv.getCoalescedEvents === 'function' ? nativeEv.getCoalescedEvents() : [];
      const samples = coalesced.length > 0 ? coalesced : [nativeEv];

      if (tool === 'eraser') {
        for (let i = 0; i < samples.length; i++) {
          const ev = samples[i];
          const pt = clientToCanvasPoint(ev.clientX, ev.clientY, 1);
          const pts = pointsRef.current;
          const prev = pts[pts.length - 1];
          if (prev && prev.x === pt.x && prev.y === pt.y) continue;
          pts.push(pt);
          if (!prev) {
            eraseDot(ctx, pt);
          } else {
            eraseSegment(ctx, prev, pt);
          }
          lastMidRef.current = { x: pt.x, y: pt.y };
        }
        return;
      }

      if (mode === 'direct' || mode === 'preview') {
        const targetCtx =
          mode === 'preview' ? previewCanvasRef.current?.getContext('2d') : ctx;
        if (!targetCtx) return;
        const baseAlpha = mode === 'preview' ? 1 : opacity;

        for (let i = 0; i < samples.length; i++) {
          const ev = samples[i];
          const pressure =
            (ev.pointerType || e.pointerType) === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5;
          const pt = clientToCanvasPoint(ev.clientX, ev.clientY, pressure);
          const pts = pointsRef.current;
          const prev = pts[pts.length - 1];
          if (prev && prev.x === pt.x && prev.y === pt.y) continue;
          pts.push(pt);
          if (!prev) {
            lastMidRef.current = { x: pt.x, y: pt.y };
            drawStrokeDotAt(targetCtx, pt, tool, baseAlpha);
            continue;
          }
          const startMid = lastMidRef.current ?? { x: prev.x, y: prev.y };
          const endMid = { x: (prev.x + pt.x) / 2, y: (prev.y + pt.y) / 2 };
          drawStrokeQuadSegment(targetCtx, startMid, prev, endMid, tool, pts.length - 1, baseAlpha);
          lastMidRef.current = endMid;
        }
        return;
      }

      // Opt-in stabilizer > 0 modes
      for (let i = 0; i < samples.length; i++) {
        const ev = samples[i];
        const pressure =
          (ev.pointerType || e.pointerType) === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5;
        const pt = clientToCanvasPoint(ev.clientX, ev.clientY, pressure);
        const pts = pointsRef.current;
        const prev = pts[pts.length - 1];
        if (prev && prev.x === pt.x && prev.y === pt.y) continue;
        pts.push(pt);
      }

      if (mode === 'preview-rebuild') {
        const preview = previewCanvasRef.current;
        const pCtx = preview?.getContext('2d');
        if (preview && pCtx) {
          clearCanvasPixels(preview);
          setupLogicalTransform(pCtx);
          drawSmoothPath(pCtx, pointsRef.current, tool);
        }
      } else if (mode === 'eraser-rebuild' && snapshotBeforeStrokeRef.current) {
        ctx.putImageData(snapshotBeforeStrokeRef.current, 0, 0);
        setupLogicalTransform(ctx);
        drawSmoothPath(ctx, pointsRef.current, tool);
      }
    };

    const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
      pointersRef.current.delete(e.pointerId);
      if (rigDragRef.current?.pointerId === e.pointerId) rigDragRef.current = null;
      if (pointersRef.current.size < 2) {
        pinchStartRef.current = null;
        elementPinchStartRef.current = null;
      }

      if (dragElementRef.current?.pointerId === e.pointerId) {
        dragElementRef.current = null;
        return;
      }

      if (isPanningRef.current) {
        isPanningRef.current = false;
        return;
      }

      if (bezierDragRef.current?.pointerId === e.pointerId) {
        const drag = bezierDragRef.current;
        bezierDragRef.current = null;
        const current = bezierStateRef.current;
        if (drag.mode === 'anchor' && !drag.moved) {
          const lastIdx = current.nodes.length - 1;
          if (drag.nodeIndex === 0 && current.nodes.length >= 3 && !current.closed) {
            lastTapLastAnchorRef.current = null;
            updateBezierState({ ...current, closed: true });
          } else if (drag.nodeIndex === lastIdx && current.nodes.length >= 2) {
            const node = current.nodes[lastIdx];
            lastTapLastAnchorRef.current = { time: Date.now(), x: node.x, y: node.y };
          }
        }
        return;
      }

      if (!isDrawingRef.current) return;
      isDrawingRef.current = false;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const mode = activeStrokeModeRef.current;
      setupLogicalTransform(ctx);
      if (
        (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'triangle') &&
        shapeStartRef.current
      ) {
        const pt = clientToCanvasPoint(e.clientX, e.clientY, 0.5);
        drawShapeOnCtx(ctx, tool, shapeStartRef.current, pt);
        shapeStartRef.current = null;
        clearCanvasPixels(previewCanvasRef.current);
      } else if (tool === 'eraser' && mode === 'direct') {
        const pt = clientToCanvasPoint(e.clientX, e.clientY, 1);
        const pts = pointsRef.current;
        const prev = pts[pts.length - 1];
        if (prev && (prev.x !== pt.x || prev.y !== pt.y)) {
          eraseSegment(ctx, prev, pt);
        }
        if (e.pointerType === 'touch') {
          updateEraserRing(null);
        }
      } else if (mode === 'direct' || mode === 'preview') {
        const targetCtx =
          mode === 'preview' ? previewCanvasRef.current?.getContext('2d') : ctx;
        const pts = pointsRef.current;
        if (targetCtx && pts.length >= 2) {
          setupLogicalTransform(targetCtx);
          const last = pts[pts.length - 1];
          const startMid = lastMidRef.current ?? last;
          const baseAlpha = mode === 'preview' ? 1 : opacity;
          drawStrokeQuadSegment(targetCtx, startMid, last, last, tool, pts.length, baseAlpha);
        }
        if (mode === 'preview') {
          const preview = previewCanvasRef.current;
          if (preview) {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = previewCompositeAlphaRef.current;
            ctx.drawImage(preview, 0, 0);
            ctx.restore();
            preview.style.opacity = '';
            clearCanvasPixels(preview);
          }
        }
      } else if (mode === 'preview-rebuild') {
        const preview = previewCanvasRef.current;
        if (preview) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = previewCompositeAlphaRef.current;
          ctx.drawImage(preview, 0, 0);
          ctx.restore();
          preview.style.opacity = '';
          clearCanvasPixels(preview);
        }
      }

      activeStrokeModeRef.current = null;
      lastMidRef.current = null;
      previewCompositeAlphaRef.current = 1;
      pointsRef.current = [];
      snapshotBeforeStrokeRef.current = null;
      if (canvas) {
        pushHistory(ctx.getImageData(0, 0, canvas.width, canvas.height));
      }
      commitCurrentCanvas();
    };

    // A browser may cancel or release touch pointers when the user interacts
    // with surrounding controls. Always clear transient gesture state so the
    // next pencil/brush stroke can start without refreshing the page.
    const cancelActivePointer = (e: React.PointerEvent<HTMLDivElement>) => {
      const mode = activeStrokeModeRef.current;
      pointersRef.current.delete(e.pointerId);
      pointersRef.current.clear();
      pinchStartRef.current = null;
      elementPinchStartRef.current = null;
      rigDragRef.current = null;
      dragElementRef.current = null;
      bezierDragRef.current = null;
      isDrawingRef.current = false;
      isPanningRef.current = false;
      pointsRef.current = [];
      shapeStartRef.current = null;
      activeStrokeModeRef.current = null;
      lastMidRef.current = null;
      previewCompositeAlphaRef.current = 1;
      resetPreviewCanvas();
      updateEraserRing(null);
      if (mode === 'direct' || mode === 'eraser-rebuild') {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { willReadFrequently: true });
        if (ctx && snapshotBeforeStrokeRef.current) {
          ctx.putImageData(snapshotBeforeStrokeRef.current, 0, 0);
        }
      }
      snapshotBeforeStrokeRef.current = null;
    };

    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        setZoom((prev) => {
          const next = Math.max(0.2, Math.min(5, prev * factor));
          onZoomChange(Math.round(next * 100));
          return next;
        });
      }
    };

    const cursorClass =
      tool === 'pan' || spacePressed
        ? 'cursor-grab active:cursor-grabbing'
        : tool === 'eyedropper' || tool === 'fill'
        ? 'cursor-crosshair'
        : 'cursor-crosshair';

    return (
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={cancelActivePointer}
        onPointerLeave={() => updateEraserRing(null)}
        onLostPointerCapture={cancelActivePointer}
        onWheel={handleWheel}
        style={{ touchAction: 'none' }}
        className={`relative w-full h-full overflow-hidden flex items-center justify-center select-none bg-[#070B16] dark:bg-[#070B16] ${cursorClass}`}
      >
        {/* Subtle studio stage dot-grid */}
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.35) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />

        {/* Transformed paper & layers stack */}
        <div
          style={{
            width: `${width}px`,
            height: `${height}px`,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
          className="relative shrink-0 shadow-[0_20px_60px_rgba(0,0,0,0.65)] ring-1 ring-blue-400/20 rounded-sm overflow-hidden"
        >
          {/* Paper Backdrop */}
          <div
            className={`absolute inset-0 ${backgroundColor === 'transparent' ? 'canvas-checkerboard' : ''}`}
            style={backgroundColor !== 'transparent' ? { backgroundColor } : undefined}
          />

          {/* Subtle clipping warning border when a visible element extends outside canvas bounds */}
          {sceneElements.some(
            (item) =>
              item.visible &&
              (item.x < -1 ||
                item.y < -1 ||
                item.x + item.width > width + 1 ||
                item.y + item.height > height + 1)
          ) && (
            <div
              title="Há imagem saindo fora da borda do quadro"
              className="pointer-events-none absolute inset-0 z-20 border-2 border-dashed border-amber-400/70"
            />
          )}

          {/* Independent scene elements: ordered from back to front. */}
          {sceneElements.filter((item) => item.visible).map((item) => (
            <img
              key={item.id}
              src={item.imageDataUrl}
              alt={item.name}
              draggable={false}
              className={`pointer-events-none absolute ${selectedElementId === item.id ? 'ring-2 ring-blue-400 ring-offset-1 ring-offset-transparent' : ''}`}
              style={{
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                opacity: item.opacity,
                transform: `rotate(${item.rotation}deg)`,
                transformOrigin: `${(item.pivotX ?? 0.5) * 100}% ${(item.pivotY ?? 0.5) * 100}%`,
                zIndex: 2,
                objectFit: 'contain',
              }}
            />
          ))}

          {sceneElements.filter((item) => item.id === selectedElementId && item.visible).map((item) => {
            const px = item.pivotX ?? 0.5;
            const py = item.pivotY ?? 0.5;
            const ox = item.x + px * item.width;
            const oy = item.y + py * item.height;
            return <div key={item.id + '-pivot'} title="Pivô de rotação" className="pointer-events-none absolute z-10 h-4 w-4 rounded-full border-2 border-white bg-amber-500 shadow-lg" style={{ left: ox, top: oy, transform: 'translate(-50%, -50%)' }} />;
          })}
          {sceneElements.filter((item) => item.id === selectedElementId && item.visible).flatMap((item) => (item.rigPoints || []).map((point) => {
            const px = item.pivotX ?? 0.5;
            const py = item.pivotY ?? 0.5;
            const ox = item.x + px * item.width;
            const oy = item.y + py * item.height;
            const dx = (point.x - px) * item.width;
            const dy = (point.y - py) * item.height;
            const angle = (item.rotation * Math.PI) / 180;
            return <div key={point.id} title={point.name + ' · ' + point.kind} className="pointer-events-none absolute z-10 flex items-center justify-center rounded-full border-2 border-white shadow-lg" style={{ left: ox + dx * Math.cos(angle) - dy * Math.sin(angle), top: oy + dx * Math.sin(angle) + dy * Math.cos(angle), width: 16, height: 16, transform: 'translate(-50%, -50%)', backgroundColor: point.kind === 'fixed' ? '#F59E0B' : point.kind === 'joint' ? '#8B5CF6' : '#10B981' }} />;
          }))}
          {/* Onion Skin: previous frame composition, without editing its source data. */}
          {onionSkinEnabled && !isPlaying && (prevFrameImageDataUrl || prevFrameElements.some((item) => item.visible)) && (
            <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{ opacity: onionSkinPrevOpacity, filter: 'sepia(1) hue-rotate(175deg) saturate(2.4)' }}>
              {prevFrameImageDataUrl && <img src={prevFrameImageDataUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full object-fill" />}
              {prevFrameElements.filter((item) => item.visible).map((item) => (
                <img key={'onion-prev-' + item.id} src={item.imageDataUrl} alt="" draggable={false} className="absolute" style={{ left: item.x, top: item.y, width: item.width, height: item.height, opacity: item.opacity, transform: 'rotate(' + item.rotation + 'deg)', transformOrigin: ((item.pivotX ?? 0.5) * 100) + '% ' + ((item.pivotY ?? 0.5) * 100) + '%', objectFit: 'contain' }} />
              ))}
            </div>
          )}

          {/* Onion Skin: next frame composition, without editing its source data. */}
          {onionSkinEnabled && !isPlaying && (nextFrameImageDataUrl || nextFrameElements.some((item) => item.visible)) && (
            <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{ opacity: onionSkinNextOpacity, filter: 'sepia(1) hue-rotate(235deg) saturate(2.4)' }}>
              {nextFrameImageDataUrl && <img src={nextFrameImageDataUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full object-fill" />}
              {nextFrameElements.filter((item) => item.visible).map((item) => (
                <img key={'onion-next-' + item.id} src={item.imageDataUrl} alt="" draggable={false} className="absolute" style={{ left: item.x, top: item.y, width: item.width, height: item.height, opacity: item.opacity, transform: 'rotate(' + item.rotation + 'deg)', transformOrigin: ((item.pivotX ?? 0.5) * 100) + '% ' + ((item.pivotY ?? 0.5) * 100) + '%', objectFit: 'contain' }} />
              ))}
            </div>
          )}

          {/* Active Frame Canvas */}
          <canvas
            ref={canvasRef}
            width={backingWidth}
            height={backingHeight}
            style={{ touchAction: 'none' }}
            className="absolute inset-0 w-full h-full block"
          />

          {/* Shape Preview Overlay Canvas */}
          <canvas
            ref={previewCanvasRef}
            width={backingWidth}
            height={backingHeight}
            className="pointer-events-none absolute inset-0 w-full h-full block"
          />

          {/* Exact 1:1 Eraser Size Ring */}
          <div
            ref={eraserRingRef}
            aria-hidden="true"
            className="pointer-events-none absolute z-30 rounded-full border border-white shadow-[0_0_0_1px_rgba(15,23,42,0.85)]"
            style={{
              display: 'none',
              width: `${eraserDiameter}px`,
              height: `${eraserDiameter}px`,
              borderWidth: `${Math.max(1, 1.5 / Math.max(0.2, zoom))}px`,
              transform: 'translate(-50%, -50%)',
            }}
          />
        </div>
      </div>
    );
  }
);
