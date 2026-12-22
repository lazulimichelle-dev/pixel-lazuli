import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { DrawingTool, SceneElement } from '../../types/studio';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { floodFillImageData, loadImage, rgbToHex } from '../../utils/canvasHelpers';

export interface DrawingCanvasHandle {
  undo: () => void;
  redo: () => void;
  clearCanvas: () => void;
  importImageUrl: (url: string) => Promise<void>;
  resetView: () => void;
  zoomBy: (factor: number) => void;
  getImageDataUrl: () => string;
  startCleanRecording: () => Promise<boolean>;
  stopCleanRecording: () => Promise<Blob>;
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
  stabilizer?: number;
  opacity: number;
  isPlaying: boolean;
  onFrameChange: (newDataUrl: string) => void;
  onPickColor: (hex: string) => void;
  onHistoryStateChange: (canUndo: boolean, canRedo: boolean) => void;
  onZoomChange: (zoomPercent: number) => void;
}

interface Point {
  x: number;
  y: number;
  pressure: number;
}

interface CleanRecordingSnapshot {
  dataUrl: string;
  timestamp: number;
}

type CleanRecordingSession = {
  mode: 'snapshots';
  frameId: string;
  startedAt: number;
  snapshots: CleanRecordingSnapshot[];
  captureSnapshot: () => void;
  videoConfig: VideoEncoderConfig;
  audioConfig: AudioEncoderConfig;
  outputWidth: number;
  outputHeight: number;
};

const MAX_HISTORY = 30;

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
      stabilizer = 25,
      opacity,
      isPlaying,
      onFrameChange,
      onPickColor,
      onHistoryStateChange,
      onZoomChange,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const previewCanvasRef = useRef<HTMLCanvasElement>(null);
    const cleanRecordingRef = useRef<CleanRecordingSession | null>(null);
    const currentFrameIdRef = useRef(frameId);
    currentFrameIdRef.current = frameId;
    useEffect(() => () => {
      // Discard only the in-memory capture session if the editor unmounts.
      // The finished Blob is owned by StudioWorkspace and remains downloadable.
      cleanRecordingRef.current = null;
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
    const shapeStartRef = useRef<Point | null>(null);
    const snapshotBeforeStrokeRef = useRef<ImageData | null>(null);
    const dragElementRef = useRef<{ pointerId: number; id: string; lastX: number; lastY: number } | null>(null);
    const elementPinchStartRef = useRef<{ id: string; dist: number; midX: number; midY: number; x: number; y: number; width: number; height: number; rotation: number; angle: number } | null>(null);
    const rigDragRef = useRef<{ pointerId: number; id: string; pivotX: number; pivotY: number; startAngle: number; startRotation: number } | null>(null);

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
        if (sliced.length > MAX_HISTORY) {
          sliced.shift();
        }
        historyRef.current = sliced;
        historyIdxRef.current = sliced.length - 1;
        emitHistoryFlags();
      },
      [emitHistoryFlags]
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

      // Always redraw during playback, or when switching frames
      if (!isPlaying && loadedFrameKeyRef.current === frameId) {
        return;
      }

      let cancelled = false;
      loadedFrameKeyRef.current = '';
      ctx.clearRect(0, 0, width, height);
      const load = async () => {
        if (frameImageDataUrl) {
          try {
            const img = await loadImage(frameImageDataUrl);
            if (cancelled) return;
            ctx.drawImage(img, 0, 0, width, height);
          } catch {
            // ignore
          }
        }
        if (cancelled) return;

        if (!isPlaying) {
          loadedFrameKeyRef.current = frameId;
          const initialSnap = ctx.getImageData(0, 0, width, height);
          historyRef.current = [initialSnap];
          historyIdxRef.current = 0;
          emitHistoryFlags();
        }
      };

      void load();
      return () => {
        cancelled = true;
      };
    }, [frameId, frameImageDataUrl, width, height, isPlaying, emitHistoryFlags]);

    const commitCurrentCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const url = canvas.toDataURL('image/png');
      onFrameChange(url);
      // Save a real process checkpoint after each committed edit (stroke, shape,
      // fill, undo/redo, clear or import), not merely repeated copies of the last frame.
      cleanRecordingRef.current?.captureSnapshot();
    }, [onFrameChange]);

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
          emitHistoryFlags();
          commitCurrentCanvas();
        },
        clearCanvas: () => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.clearRect(0, 0, width, height);
          pushHistory(ctx.getImageData(0, 0, width, height));
          commitCurrentCanvas();
        },
        importImageUrl: async (url: string) => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          const img = await loadImage(url);
          const scale = Math.min((width * 0.9) / img.width, (height * 0.9) / img.height, 1);
          const dw = img.width * scale;
          const dh = img.height * scale;
          const dx = (width - dw) / 2;
          const dy = (height - dh) / 2;
          ctx.drawImage(img, dx, dy, dw, dh);
          pushHistory(ctx.getImageData(0, 0, width, height));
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
        startCleanRecording: async () => {
          const source = canvasRef.current;
          if (!source || loadedFrameKeyRef.current !== frameId || cleanRecordingRef.current) return false;
          if (
            typeof VideoEncoder === 'undefined' ||
            typeof AudioEncoder === 'undefined' ||
            typeof VideoFrame === 'undefined' ||
            typeof AudioData === 'undefined'
          ) return false;

          const outputWidth = width + (width % 2);
          const outputHeight = height + (height % 2);

          // Probe both required codecs before telling the user that recording started.
          let videoConfig: VideoEncoderConfig | null = null;
          for (const codec of ['avc1.42E01E', 'avc1.42001f', 'avc1.4d001f']) {
            try {
              const candidate: VideoEncoderConfig = {
                codec,
                width: outputWidth,
                height: outputHeight,
                bitrate: Math.max(1_500_000, Math.min(6_000_000, outputWidth * outputHeight * 4)),
                framerate: 30,
                hardwareAcceleration: 'no-preference',
                avc: { format: 'avc' },
              };
              const support = await VideoEncoder.isConfigSupported(candidate);
              if (support.supported) {
                videoConfig = support.config || candidate;
                break;
              }
            } catch {
              // Try the next H.264 profile.
            }
          }
          if (!videoConfig) return false;

          const audioCandidate: AudioEncoderConfig = {
            codec: 'mp4a.40.2',
            sampleRate: 48_000,
            numberOfChannels: 1,
            bitrate: 64_000,
          };
          let audioConfig: AudioEncoderConfig;
          try {
            const audioSupport = await AudioEncoder.isConfigSupported(audioCandidate);
            if (!audioSupport.supported) return false;
            audioConfig = audioSupport.config || audioCandidate;
          } catch {
            return false;
          }

          const visibleElements = sceneElements.filter((item) => item.visible && item.imageDataUrl);
          let decodedImages: Array<{ item: SceneElement; image: HTMLImageElement }>;
          try {
            decodedImages = await Promise.all(
              visibleElements.map(async (item) => ({ item, image: await loadImage(item.imageDataUrl) }))
            );
          } catch {
            return false;
          }

          if (
            currentFrameIdRef.current !== frameId ||
            loadedFrameKeyRef.current !== frameId ||
            canvasRef.current !== source
          ) return false;

          const output = document.createElement('canvas');
          output.width = outputWidth;
          output.height = outputHeight;
          const context = output.getContext('2d');
          if (!context) return false;

          const renderSnapshot = () => {
            context.clearRect(0, 0, outputWidth, outputHeight);
            if (backgroundColor !== 'transparent') {
              context.fillStyle = backgroundColor;
              context.fillRect(0, 0, outputWidth, outputHeight);
            }
            context.drawImage(source, 0, 0, outputWidth, outputHeight);

            decodedImages.forEach(({ item, image }) => {
              const pivotX = item.pivotX ?? 0.5;
              const pivotY = item.pivotY ?? 0.5;
              const naturalWidth = image.naturalWidth || image.width || item.width;
              const naturalHeight = image.naturalHeight || image.height || item.height;
              const containScale = Math.min(item.width / naturalWidth, item.height / naturalHeight);
              const drawWidth = naturalWidth * containScale;
              const drawHeight = naturalHeight * containScale;
              const offsetX = (item.width - drawWidth) / 2;
              const offsetY = (item.height - drawHeight) / 2;

              context.save();
              context.globalAlpha = Math.max(0, Math.min(1, item.opacity ?? 1));
              context.translate(item.x + pivotX * item.width, item.y + pivotY * item.height);
              context.rotate(((item.rotation || 0) * Math.PI) / 180);
              context.drawImage(
                image,
                -pivotX * item.width + offsetX,
                -pivotY * item.height + offsetY,
                drawWidth,
                drawHeight
              );
              context.restore();
            });

            return output.toDataURL('image/png');
          };

          const startedAt = performance.now();
          const snapshots: CleanRecordingSnapshot[] = [];
          const captureSnapshot = () => {
            const active = cleanRecordingRef.current;
            if (!active || active.frameId !== currentFrameIdRef.current) return;
            const dataUrl = renderSnapshot();
            const timestamp = Math.max(0, Math.round((performance.now() - startedAt) * 1000));
            if (snapshots[snapshots.length - 1]?.dataUrl === dataUrl) return;
            snapshots.push({ dataUrl, timestamp });
          };

          cleanRecordingRef.current = {
            mode: 'snapshots',
            frameId,
            startedAt,
            snapshots,
            captureSnapshot,
            videoConfig,
            audioConfig,
            outputWidth,
            outputHeight,
          };
          // The first checkpoint is the exact canvas state at the moment recording starts.
          captureSnapshot();
          return snapshots.length > 0;
        },
        stopCleanRecording: async () => {
          const active = cleanRecordingRef.current;
          if (!active || active.mode !== 'snapshots') {
            throw new Error('Nenhuma gravação está em andamento.');
          }

          // Capture the last committed state before beginning finalization.
          active.captureSnapshot();
          const durationUs = Math.max(1_000_000, Math.round((performance.now() - active.startedAt) * 1000));
          const frameDurationUs = Math.round(1_000_000 / 30);
          const frameCount = Math.max(30, Math.ceil((durationUs * 30) / 1_000_000));
          const finalDurationUs = Math.round((frameCount * 1_000_000) / 30);
          const target = new ArrayBufferTarget();
          const muxer = new Muxer({
            target,
            video: {
              codec: 'avc',
              width: active.outputWidth,
              height: active.outputHeight,
              frameRate: 30,
            },
            audio: {
              codec: 'aac',
              numberOfChannels: 1,
              sampleRate: 48_000,
            },
            fastStart: 'in-memory',
            firstTimestampBehavior: 'strict',
          });

          let videoEncoder: VideoEncoder | null = null;
          let audioEncoder: AudioEncoder | null = null;
          const encoderErrorState: { error: Error | null } = { error: null };

          try {
            const decodedSnapshots = await Promise.all(
              active.snapshots.map(async (snapshot) => ({
                timestamp: snapshot.timestamp,
                image: await loadImage(snapshot.dataUrl),
              }))
            );
            if (!decodedSnapshots.length) throw new Error('A gravação não contém quadros do processo.');

            videoEncoder = new VideoEncoder({
              output: (chunk, metadata) => muxer.addVideoChunk(chunk, metadata),
              error: (error) => {
                encoderErrorState.error = error instanceof Error ? error : new Error('Falha ao codificar o vídeo H.264.');
              },
            });
            audioEncoder = new AudioEncoder({
              output: (chunk, metadata) => muxer.addAudioChunk(chunk, metadata),
              error: (error) => {
                encoderErrorState.error = error instanceof Error ? error : new Error('Falha ao codificar a faixa AAC silenciosa.');
              },
            });
            videoEncoder.configure(active.videoConfig);
            audioEncoder.configure(active.audioConfig);

            let snapshotIndex = 0;
            for (let index = 0; index < frameCount; index += 1) {
              if (encoderErrorState.error) throw encoderErrorState.error;
              const timestamp = Math.round((index * 1_000_000) / 30);
              while (
                snapshotIndex + 1 < decodedSnapshots.length &&
                decodedSnapshots[snapshotIndex + 1].timestamp <= timestamp
              ) snapshotIndex += 1;

              const frame = new VideoFrame(decodedSnapshots[snapshotIndex].image, {
                timestamp,
                duration: frameDurationUs,
              });
              try {
                videoEncoder.encode(frame, { keyFrame: index === 0 || index % 60 === 0 });
              } finally {
                frame.close();
              }
              while (videoEncoder.encodeQueueSize > 8) {
                await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
                if (encoderErrorState.error) throw encoderErrorState.error;
              }
            }

            // A silent AAC track is deliberately encoded alongside the video so
            // mobile/social players receive a conventional MP4 with both tracks.
            const totalAudioFrames = Math.ceil((finalDurationUs * 48_000) / 1_000_000);
            for (let offset = 0; offset < totalAudioFrames; offset += 1_024) {
              if (encoderErrorState.error) throw encoderErrorState.error;
              const numberOfFrames = Math.min(1_024, totalAudioFrames - offset);
              const silence = new Float32Array(numberOfFrames);
              const audioData = new AudioData({
                format: 'f32',
                sampleRate: 48_000,
                numberOfFrames,
                numberOfChannels: 1,
                timestamp: Math.round((offset / 48_000) * 1_000_000),
                data: silence,
              });
              try {
                audioEncoder.encode(audioData);
              } finally {
                audioData.close();
              }
              while (audioEncoder.encodeQueueSize > 8) {
                await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
                if (encoderErrorState.error) throw encoderErrorState.error;
              }
            }

            await Promise.all([videoEncoder.flush(), audioEncoder.flush()]);
            if (encoderErrorState.error) throw encoderErrorState.error;
            muxer.finalize();
            const blob = new Blob([target.buffer], { type: 'video/mp4' });
            if (blob.size < 1_024) throw new Error('O MP4 gerado ficou vazio.');
            return blob;
          } finally {
            if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close();
            if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
            cleanRecordingRef.current = null;
          }
        },
      }),
      [frameId, width, height, frameImageDataUrl, sceneElements, backgroundColor, commitCurrentCanvas, emitHistoryFlags, pushHistory, fitCanvasToContainer, onZoomChange]
    );

    const clientToCanvasPoint = (clientX: number, clientY: number, pressure: number): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0, pressure };
      const rect = canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * width;
      const y = ((clientY - rect.top) / rect.height) * height;
      return { x, y, pressure };
    };

    const applyStrokeStyle = (ctx: CanvasRenderingContext2D, activeTool: DrawingTool, pressure = 0.5) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (activeTool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.globalAlpha = 1;
        ctx.lineWidth = strokeSize * 1.4;
      } else if (activeTool === 'pencil') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.globalAlpha = Math.max(0.15, opacity * 0.88);
        const factor = pressure > 0 ? 0.65 + pressure * 0.7 : 1;
        ctx.lineWidth = Math.max(1, strokeSize * 0.75 * factor);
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
            ctx.globalAlpha = opacity * (0.18 + randomA * 0.32);
            ctx.beginPath();
            ctx.arc(point.x + Math.cos(angle) * distance, point.y + Math.sin(angle) * distance, 0.55 + randomB * 1.15, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      } else if (activeTool === 'crayon') {
        ctx.globalAlpha = opacity * 0.78;
        ctx.lineWidth = Math.max(2, strokeSize * 1.05);
        tracePath();
        // Fine irregular pigment flecks create a wax-crayon paper texture.
        const grainCount = Math.min(900, stablePoints.length * Math.max(4, Math.round(strokeSize * 0.8)));
        for (let i = 0; i < grainCount; i++) {
          const point = stablePoints[i % stablePoints.length];
          const seed = (i + 1) * 127.1;
          const a = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const b = ((Math.sin(seed * 2.17) * 24634.6345) % 1 + 1) % 1;
          ctx.globalAlpha = opacity * (0.12 + a * 0.22);
          ctx.beginPath();
          ctx.arc(point.x + (a - 0.5) * strokeSize * 1.7, point.y + (b - 0.5) * strokeSize * 1.7, 0.45 + a * 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'coloredPencil') {
        ctx.lineWidth = Math.max(1, strokeSize * 0.62);
        ctx.globalAlpha = opacity * 0.32;
        tracePath(-0.65, -0.45);
        tracePath(0.35, 0.35);
        ctx.globalAlpha = opacity * 0.48;
        tracePath();
      } else if (activeTool === 'charcoal') {
        ctx.globalAlpha = opacity * 0.72;
        ctx.lineWidth = Math.max(2, strokeSize * 1.35);
        ctx.shadowColor = color;
        ctx.shadowBlur = Math.max(1, strokeSize * 0.32);
        tracePath();
        ctx.shadowBlur = 0;
        const flecks = Math.min(500, stablePoints.length * 5);
        for (let i = 0; i < flecks; i++) {
          const point = stablePoints[i % stablePoints.length];
          const seed = (i + 1) * 53.17;
          const a = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
          const b = ((Math.sin(seed * 1.9) * 24634.6345) % 1 + 1) % 1;
          ctx.globalAlpha = opacity * 0.2;
          ctx.beginPath();
          ctx.arc(point.x + (a - 0.5) * strokeSize * 1.8, point.y + (b - 0.5) * strokeSize * 1.8, 0.6 + a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'softBrush') {
        ctx.globalAlpha = opacity * 0.42;
        ctx.lineWidth = Math.max(3, strokeSize * 1.65);
        ctx.shadowColor = color;
        ctx.shadowBlur = Math.max(4, strokeSize * 0.9);
        tracePath();
      } else if (activeTool === 'watercolor') {
        ctx.globalAlpha = opacity * 0.2;
        ctx.lineWidth = Math.max(2, strokeSize * 1.55);
        ctx.shadowColor = color;
        ctx.shadowBlur = Math.max(1, strokeSize * 0.25);
        tracePath(-0.5, 0.35);
        ctx.globalAlpha = opacity * 0.3;
        ctx.shadowBlur = 0;
        ctx.lineWidth = Math.max(2, strokeSize * 1.2);
        tracePath(0.35, -0.25);
      } else if (activeTool === 'paintBrush') {
        ctx.globalAlpha = opacity;
        ctx.lineWidth = Math.max(2, strokeSize * 1.8);
        tracePath();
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

      // Two fingers on a selected object transform that object, not the paper.
      if (pointersRef.current.size === 2) {
        // Cancel any single-finger accidental stroke start
        if (isDrawingRef.current && snapshotBeforeStrokeRef.current) {
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext('2d', { willReadFrequently: true });
          if (ctx) ctx.putImageData(snapshotBeforeStrokeRef.current, 0, 0);
          isDrawingRef.current = false;
          pointsRef.current = [];
        }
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
        const hitRadius = Math.max(22 * (width / rect.width), 22 * (height / rect.height));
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
        const px = Math.max(0, Math.min(width - 1, Math.floor(pt.x)));
        const py = Math.max(0, Math.min(height - 1, Math.floor(pt.y)));
        const pixel = ctx.getImageData(px, py, 1, 1).data;
        if (pixel[3] > 10) {
          onPickColor(rgbToHex(pixel[0], pixel[1], pixel[2]));
        } else if (backgroundColor !== 'transparent') {
          onPickColor(backgroundColor);
        }
        return;
      }

      if (tool === 'fill') {
        const imgData = ctx.getImageData(0, 0, width, height);
        const changed = floodFillImageData(imgData, pt.x, pt.y, color, Math.round(opacity * 255), 34);
        if (changed) {
          ctx.putImageData(imgData, 0, 0);
          pushHistory(ctx.getImageData(0, 0, width, height));
          commitCurrentCanvas();
        }
        return;
      }

      snapshotBeforeStrokeRef.current = ctx.getImageData(0, 0, width, height);
      isDrawingRef.current = true;

      if (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'triangle') {
        shapeStartRef.current = pt;
      } else {
        pointsRef.current = [pt];
        drawSmoothPath(ctx, pointsRef.current, tool);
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

      if (!isDrawingRef.current || isPlaying) return;

      const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
      const pt = clientToCanvasPoint(e.clientX, e.clientY, pressure);

      if (
        (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'triangle') &&
        shapeStartRef.current
      ) {
        const preview = previewCanvasRef.current;
        const pCtx = preview?.getContext('2d');
        if (pCtx && preview) {
          pCtx.clearRect(0, 0, width, height);
          drawShapeOnCtx(pCtx, tool, shapeStartRef.current, pt);
        }
        return;
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (!ctx || !snapshotBeforeStrokeRef.current) return;

      pointsRef.current.push(pt);
      // Restore snapshot and redraw smooth quadratic stroke so opacity & curves stay clean
      ctx.putImageData(snapshotBeforeStrokeRef.current, 0, 0);
      drawSmoothPath(ctx, pointsRef.current, tool);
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

      if (!isDrawingRef.current) return;
      isDrawingRef.current = false;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      if (
        (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'triangle') &&
        shapeStartRef.current
      ) {
        const pt = clientToCanvasPoint(e.clientX, e.clientY, 0.5);
        drawShapeOnCtx(ctx, tool, shapeStartRef.current, pt);
        shapeStartRef.current = null;
        const pCtx = previewCanvasRef.current?.getContext('2d');
        pCtx?.clearRect(0, 0, width, height);
      }

      pointsRef.current = [];
      snapshotBeforeStrokeRef.current = null;
      pushHistory(ctx.getImageData(0, 0, width, height));
      commitCurrentCanvas();
    };

    // A browser may cancel or release touch pointers when the user interacts
    // with surrounding controls. Always clear transient gesture state so the
    // next pencil/brush stroke can start without refreshing the page.
    const cancelActivePointer = (e: React.PointerEvent<HTMLDivElement>) => {
      pointersRef.current.delete(e.pointerId);
      pointersRef.current.clear();
      pinchStartRef.current = null;
      elementPinchStartRef.current = null;
      rigDragRef.current = null;
      dragElementRef.current = null;
      isDrawingRef.current = false;
      isPanningRef.current = false;
      pointsRef.current = [];
      shapeStartRef.current = null;
      const preview = previewCanvasRef.current?.getContext('2d');
      preview?.clearRect(0, 0, width, height);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (ctx && snapshotBeforeStrokeRef.current) {
        ctx.putImageData(snapshotBeforeStrokeRef.current, 0, 0);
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
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
          className="relative shrink-0 shadow-[0_20px_60px_rgba(0,0,0,0.65)] ring-1 ring-blue-400/20 rounded-sm overflow-hidden transition-transform duration-75 ease-out will-change-transform"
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
            width={width}
            height={height}
            className="absolute inset-0 w-full h-full block"
          />

          {/* Shape Preview Overlay Canvas */}
          <canvas
            ref={previewCanvasRef}
            width={width}
            height={height}
            className="pointer-events-none absolute inset-0 w-full h-full block"
          />
        </div>
      </div>
    );
  }
);
