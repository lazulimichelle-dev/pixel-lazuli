import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Scissors,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Cloud,
  Copy,
  Feather,
  Download,
  Eraser,
  Eye,
  Film,
  GitFork,
  Hand,
  Layers,
  Maximize2,
  Minus,
  Brush,
  Mountain,
  Move,
  PaintBucket,
  Paintbrush,
  Pause,
  Pen,
  Pencil,
  PencilLine,
  Pipette,
  SprayCan,
  Blend,
  Droplets,
  Highlighter,
  Palette,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Spline,
  Square,
  Trash2,
  Triangle,
  AlertTriangle,
  Loader2,
  RotateCw,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AnimationFrame,
  AnimationScene,
  ArtworkMode,
  DrawingTool,
  StudioPreferences,
  StudioProject,
  SceneElement,
  RigPoint,
} from '../../types/studio';
import { createBlankDataUrl, createId, generateThumbnailDataUrl, loadImage } from '../../utils/canvasHelpers';
import {
  canExportMp4,
  canExportVideo,
  exportFrameAsPng,
  exportSceneAsGif,
  exportSceneAsMp4,
  exportSceneAsWebM,
  sanitizeFilename,
} from '../../utils/exporters';
import { DrawingCanvas, DrawingCanvasHandle } from './DrawingCanvas';
import {
  BezierUiSummary,
  ULTRA_FINE_DEFAULT,
  ULTRA_FINE_MAX,
  ULTRA_FINE_MIN,
  ULTRA_FINE_PRESETS,
  ULTRA_FINE_STEP,
} from './bezierHelpers';
import { ColorBrushSheet, StudioActionsSheet } from './StudioControlsModal';
import { CreativeAssistantPanel } from './CreativeAssistantPanel';
import { CutoutStudio } from './CutoutStudio';
import { ElementPixelEditor } from './ElementPixelEditor';
import { RIGGED_CHARACTER_TEMPLATES, createRiggedTemplateElements } from '../../utils/riggedCharacterTemplates';
import {
  createRecordingSession,
  deleteRecordingSession,
  getFinishedRecording,
  getLatestRecordingSessionForProject,
  getRecordingSession,
  getRecordingSnapshotBlob,
  listRecordingSnapshotHeaders,
  RecordingSession,
  requestPersistentRecordingStorage,
  saveFinishedRecordingChunked,
  updateRecordingSession,
} from '../../services/storage/recordingStore';
import {
  decodeBlobToImageSource,
  encodeTimelineToStandardMp4,
  findBestH264EncoderConfig,
  Mp4TimelineItem,
} from '../../utils/mp4Builder';

function formatRecordingDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

interface StudioWorkspaceProps {
  project: StudioProject;
  preferences: StudioPreferences;
  availableCharacters: StudioProject[];
  onSaveProject: (updated: StudioProject) => Promise<void>;
  onUpdatePreferences: (patch: Partial<StudioPreferences>) => void;
  onExitStudio: () => void;
}

const TOOL_ITEMS: { id: DrawingTool; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'select', label: 'Selecionar / mover', icon: Move },
  { id: 'brush', label: 'Pincel', icon: Brush },
  { id: 'pencil', label: 'Lápis', icon: Pencil },
  { id: 'ultraFinePencil', label: 'Lápis Ultrafino', icon: Feather },
  { id: 'coloredPencil', label: 'Lápis de cor', icon: PencilLine },
  { id: 'crayon', label: 'Giz de cera', icon: Palette },
  { id: 'spray', label: 'Spray', icon: SprayCan },
  { id: 'charcoal', label: 'Carvão', icon: Mountain },
  { id: 'softBrush', label: 'Esfumar', icon: Blend },
  { id: 'softShade', label: 'Sombreado leve', icon: Cloud },
  { id: 'watercolor', label: 'Aquarela', icon: Droplets },
  { id: 'paintBrush', label: 'Pincel de pintura', icon: Paintbrush },
  { id: 'marker', label: 'Marcador', icon: Highlighter },
  { id: 'eraser', label: 'Borracha', icon: Eraser },
  { id: 'fill', label: 'Preencher', icon: PaintBucket },
  { id: 'bezier', label: 'Caneta Bézier', icon: Spline },
  { id: 'line', label: 'Linha', icon: Minus },
  { id: 'rect', label: 'Retângulo', icon: Square },
  { id: 'circle', label: 'Círculo', icon: Circle },
  { id: 'triangle', label: 'Triângulo', icon: Triangle },
  { id: 'eyedropper', label: 'Conta-gotas', icon: Pipette },
  { id: 'pan', label: 'Mover Tela', icon: Hand },
  { id: 'rig', label: 'Modo Articular', icon: GitFork },
];

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({
  project,
  preferences,
  availableCharacters,
  onSaveProject,
  onUpdatePreferences,
  onExitStudio,
}) => {
  const [draft, setDraft] = useState<StudioProject>(project);
  const [activeSceneId, setActiveSceneId] = useState<string>(project.scenes[0]?.id || '');
  const [activeFrameId, setActiveFrameId] = useState<string>(project.scenes[0]?.frames[0]?.id || '');

  const [tool, setTool] = useState<DrawingTool>('brush');
  const [canvasRevision, setCanvasRevision] = useState(0);
  const [color, setColor] = useState<string>(preferences.recentColors[0] || '#2563EB');
  const [strokeSize, setStrokeSize] = useState<number>(8);
  const [toolOpacity, setToolOpacity] = useState<Partial<Record<DrawingTool, number>>>({});
  const opacity = toolOpacity[tool] ?? 1;
  const setOpacity = useCallback(
    (nextOpacity: number) => {
      setToolOpacity((prev) => ({
        ...prev,
        [tool]: nextOpacity,
      }));
    },
    [tool]
  );
  const [ultraFineSize, setUltraFineSize] = useState<number>(ULTRA_FINE_DEFAULT);
  const [bezierState, setBezierState] = useState<BezierUiSummary>({
    nodeCount: 0,
    closed: false,
    filled: false,
  });

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);

  const [isPlaying, setIsPlaying] = useState(false);
  const [previewTheater, setPreviewTheater] = useState(false);
  const [timelineExpanded, setTimelineExpanded] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);
  const [cutoutOpen, setCutoutOpen] = useState(false);
  const [pixelEditorOpen, setPixelEditorOpen] = useState(false);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [stabilizer, setStabilizer] = useState(0);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [cropRect, setCropRect] = useState({ x: 0, y: 0, width: 50, height: 50 });
  const cropPreviewRef = useRef<HTMLDivElement>(null);
  const cropDragRef = useRef<{ mode: 'new' | 'move' | 'resize'; startX: number; startY: number; initial: typeof cropRect } | null>(null);

  const [rigPointDraft, setRigPointDraft] = useState({ name: 'Articulação', kind: 'joint' as RigPoint['kind'], x: 50, y: 50 });

  const [colorSheetOpen, setColorSheetOpen] = useState(false);
  const [actionsSheetOpen, setActionsSheetOpen] = useState(false);
  const [scenesMenuOpen, setScenesMenuOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const [savingState, setSavingState] = useState<'saved' | 'saving'>('saved');
  const [exportingLabel, setExportingLabel] = useState<string | null>(null);
  const [webmDownload, setWebmDownload] = useState<{ url: string; filename: string } | null>(null);
  const [webmExportError, setWebmExportError] = useState<string | null>(null);
  const [recordingPhase, setRecordingPhase] = useState<'idle' | 'recording' | 'finalizing' | 'ready' | 'error'>('idle');
  const [recordingSession, setRecordingSession] = useState<RecordingSession | null>(null);
  const [recoverableSession, setRecoverableSession] = useState<RecordingSession | null>(null);
  const [recordingStats, setRecordingStats] = useState<{ elapsedMs: number; snapshotCount: number }>({
    elapsedMs: 0,
    snapshotCount: 0,
  });
  const [recordingProgress, setRecordingProgress] = useState<{ percent: number; message: string } | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [readyDurationSec, setReadyDurationSec] = useState<number | null>(null);
  const [readyQualityLabel, setReadyQualityLabel] = useState<string | null>(null);
  const [confirmDiscardAction, setConfirmDiscardAction] = useState<
    'new-recording' | 'discard-current' | 'discard-recovery' | null
  >(null);
  const [cleanRecordingUrl, setCleanRecordingUrl] = useState<string | null>(null);
  const [cleanRecordingFilename, setCleanRecordingFilename] = useState<string>('');
  const [exportSpeed, setExportSpeed] = useState(5);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  const canvasHandleRef = useRef<DrawingCanvasHandle>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  const finalizingLockRef = useRef(false);
  const startingLockRef = useRef(false);
  const cleanRecordingUrlRef = useRef<string | null>(null);
  cleanRecordingUrlRef.current = cleanRecordingUrl;

  useEffect(() => {
    return () => {
      if (webmDownload?.url) URL.revokeObjectURL(webmDownload.url);
    };
  }, [webmDownload?.url]);

  useEffect(() => {
    return () => {
      if (cleanRecordingUrlRef.current) URL.revokeObjectURL(cleanRecordingUrlRef.current);
    };
  }, []);

  // Sync when opening a different project
  useEffect(() => {
    setDraft(project);
    const sId = project.scenes[0]?.id || '';
    const fId = project.scenes[0]?.frames[0]?.id || '';
    setActiveSceneId(sId);
    setActiveFrameId(fId);
    setIsPlaying(false);
  }, [project.id]);

  // Detect saved/recoverable recording sessions in IndexedDB when opening a project.
  useEffect(() => {
    let cancelled = false;
    const loadSavedRecording = async () => {
      try {
        const latest = await getLatestRecordingSessionForProject(project.id);
        if (cancelled) return;
        if (!latest) {
          setRecoverableSession(null);
          setRecordingSession(null);
          setRecordingPhase('idle');
          setRecordingError(null);
          setReadyDurationSec(null);
          setReadyQualityLabel(null);
          setCleanRecordingFilename('');
          setCleanRecordingUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
          });
          return;
        }

        if (latest.status === 'ready') {
          const finished = await getFinishedRecording(latest.id);
          if (cancelled) return;
          if (finished && finished.blob && finished.blob.size > 0) {
            const url = URL.createObjectURL(finished.blob);
            setCleanRecordingUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return url;
            });
            setCleanRecordingFilename(finished.filename);
            setReadyDurationSec(finished.durationSec);
            setRecordingSession(latest);
            setRecordingStats({ elapsedMs: latest.elapsedMs, snapshotCount: latest.snapshotCount });
            setRecordingPhase('ready');
            setRecoverableSession(null);
            setRecordingError(null);
            return;
          }
          // Ready record missing blob: fall back to snapshots so user can re-finalize safely.
          if (latest.snapshotCount > 0) {
            setRecoverableSession({
              ...latest,
              status: 'error',
              lastError: 'O arquivo final não foi encontrado. Seus quadros continuam salvos — tente gerar de novo.',
            });
            setRecordingSession(null);
            setRecordingPhase('idle');
            return;
          }
        } else if (latest.snapshotCount > 0) {
          const interruptedFinalizing = latest.status === 'finalizing';
          const recoveryError = interruptedFinalizing
            ? 'A geração anterior foi interrompida antes de concluir. Seus quadros continuam salvos!'
            : latest.lastError || null;
          setRecoverableSession({
            ...latest,
            lastError: recoveryError || undefined,
          });
          setRecordingSession(null);
          setRecordingPhase('idle');
          setRecordingError(recoveryError);
        } else {
          // Stale empty session with no video blob and no snapshots: start clean.
          setRecoverableSession(null);
          setRecordingSession(null);
          setRecordingPhase('idle');
          setRecordingError(null);
          setReadyDurationSec(null);
          setReadyQualityLabel(null);
          setCleanRecordingFilename('');
          setCleanRecordingUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
          });
          void deleteRecordingSession(latest.id).catch(() => {});
        }
      } catch {
        // Non-fatal: IndexedDB unavailable in restricted mode.
      }
    };
    void loadSavedRecording();
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  // Keep live MM:SS timer moving smoothly during active recording.
  useEffect(() => {
    if (recordingPhase !== 'recording') return;
    const id = window.setInterval(() => {
      const stats = canvasHandleRef.current?.getRecordingStats();
      if (stats?.active) {
        setRecordingStats({ elapsedMs: stats.elapsedMs, snapshotCount: stats.snapshotCount });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [recordingPhase]);

  const activeScene: AnimationScene = useMemo(() => {
    return draft.scenes.find((s) => s.id === activeSceneId) || draft.scenes[0];
  }, [draft.scenes, activeSceneId]);

  const activeFrameIndex = useMemo(() => {
    const idx = activeScene.frames.findIndex((f) => f.id === activeFrameId);
    return idx >= 0 ? idx : 0;
  }, [activeScene, activeFrameId]);

  const activeFrame: AnimationFrame = activeScene.frames[activeFrameIndex] || activeScene.frames[0];
  const sceneElements = activeFrame.elements || [];
  const selectedElement = sceneElements.find((element) => element.id === selectedElementId) || sceneElements[sceneElements.length - 1];
  const prevFrame = activeFrameIndex > 0 ? activeScene.frames[activeFrameIndex - 1] : undefined;
  const nextFrame =
    activeFrameIndex < activeScene.frames.length - 1
      ? activeScene.frames[activeFrameIndex + 1]
      : undefined;

  const isElementOutOfBounds = useCallback(
    (element: SceneElement) =>
      element.visible &&
      (element.x < -1 ||
        element.y < -1 ||
        element.x + element.width > draft.width + 1 ||
        element.y + element.height > draft.height + 1),
    [draft.width, draft.height]
  );

  const currentFrameHasOutOfBounds = useMemo(
    () => sceneElements.some(isElementOutOfBounds),
    [sceneElements, isElementOutOfBounds]
  );

  const outOfBoundsFrameCount = useMemo(
    () =>
      activeScene.frames.filter((frm) =>
        (frm.elements || []).some(isElementOutOfBounds)
      ).length,
    [activeScene.frames, isElementOutOfBounds]
  );

  const showToast = useCallback((msg: string) => {
    setFeedbackToast(msg);
    window.setTimeout(() => {
      setFeedbackToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const persistDraft = useCallback(
    (nextDraft: StudioProject, immediate = false) => {
      setDraft(nextDraft);
      setSavingState('saving');
      if (saveTimeoutRef.current) {
        window.clearTimeout(saveTimeoutRef.current);
      }
      const runSave = async () => {
        const firstScene = nextDraft.scenes[0];
        const firstFrame = firstScene?.frames[0];
        const thumb = firstFrame
          ? await generateThumbnailDataUrl(
              firstFrame,
              nextDraft.width,
              nextDraft.height,
              firstScene?.backgroundColor || '#F8FAFC'
            )
          : '';
        const withThumb: StudioProject = { ...nextDraft, thumbnailDataUrl: thumb };
        await onSaveProject(withThumb);
        setSavingState('saved');
      };

      if (immediate) {
        void runSave();
      } else {
        saveTimeoutRef.current = window.setTimeout(() => {
          void runSave();
        }, 450);
      }
    },
    [onSaveProject]
  );

  // Playback loop via requestAnimationFrame
  useEffect(() => {
    if (!isPlaying || activeScene.frames.length <= 1) return;
    let rafId = 0;
    let lastSwitch = performance.now();
    let curIdx = activeFrameIndex;

    const tick = (now: number) => {
      const frame = activeScene.frames[curIdx] || activeScene.frames[0];
      const frameDurationMs = (1000 / Math.max(1, draft.fps)) * (frame?.durationMultiplier || 1);
      if (now - lastSwitch >= frameDurationMs) {
        curIdx = (curIdx + 1) % activeScene.frames.length;
        setActiveFrameId(activeScene.frames[curIdx].id);
        lastSwitch = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, activeScene.frames, draft.fps, activeFrameIndex]);

  const handleColorSelect = (hex: string) => {
    const normalized = hex.toUpperCase();
    setColor(normalized);
    const nextRecent = [
      normalized,
      ...preferences.recentColors.filter((c) => c.toUpperCase() !== normalized),
    ].slice(0, 10);
    onUpdatePreferences({ recentColors: nextRecent });
  };

  const handleFrameDataChange = useCallback(
    (newDataUrl: string) => {
      setDraft((prev) => {
        const nextScenes = prev.scenes.map((scene) => {
          if (scene.id !== activeScene.id) return scene;
          return {
            ...scene,
            frames: scene.frames.map((frm) =>
              frm.id === activeFrame.id ? { ...frm, imageDataUrl: newDataUrl } : frm
            ),
          };
        });
        const nextDraft = { ...prev, scenes: nextScenes };
        persistDraft(nextDraft, false);
        return nextDraft;
      });
    },
    [activeScene.id, activeFrame.id, persistDraft]
  );

  const handleAddFrame = () => {
    setIsPlaying(false);
    const newFrame: AnimationFrame = {
      id: createId('frm'),
      name: `Quadro ${activeScene.frames.length + 1}`,
      durationMultiplier: 1,
      imageDataUrl: createBlankDataUrl(draft.width, draft.height),
    };
    const nextScenes = draft.scenes.map((sc) => {
      if (sc.id !== activeScene.id) return sc;
      const frames = [...sc.frames];
      frames.splice(activeFrameIndex + 1, 0, newFrame);
      return { ...sc, frames };
    });
    persistDraft({ ...draft, scenes: nextScenes }, true);
    setActiveFrameId(newFrame.id);
  };

  const handleDuplicateFrame = () => {
    setIsPlaying(false);
    const copy: AnimationFrame = {
      ...activeFrame,
      layers: activeFrame.layers ? JSON.parse(JSON.stringify(activeFrame.layers)) : undefined,
      elements: activeFrame.elements ? JSON.parse(JSON.stringify(activeFrame.elements)) : undefined,
      id: createId('frm'),
      name: `${activeFrame.name} (cópia)`,
    };
    const nextScenes = draft.scenes.map((sc) => {
      if (sc.id !== activeScene.id) return sc;
      const frames = [...sc.frames];
      frames.splice(activeFrameIndex + 1, 0, copy);
      return { ...sc, frames };
    });
    persistDraft({ ...draft, scenes: nextScenes }, true);
    setActiveFrameId(copy.id);
    showToast('Quadro duplicado');
  };

  const handleDeleteFrame = () => {
    if (activeScene.frames.length <= 1) {
      showToast('A cena precisa ter pelo menos 1 quadro.');
      return;
    }
    setIsPlaying(false);
    const nextFrames = activeScene.frames.filter((f) => f.id !== activeFrame.id);
    const nextActive = nextFrames[Math.min(activeFrameIndex, nextFrames.length - 1)];
    const nextScenes = draft.scenes.map((sc) =>
      sc.id === activeScene.id ? { ...sc, frames: nextFrames } : sc
    );
    persistDraft({ ...draft, scenes: nextScenes }, true);
    setActiveFrameId(nextActive.id);
  };

  const handleMoveFrame = (direction: -1 | 1) => {
    const targetIdx = activeFrameIndex + direction;
    if (targetIdx < 0 || targetIdx >= activeScene.frames.length) return;
    setIsPlaying(false);
    const frames = [...activeScene.frames];
    const [removed] = frames.splice(activeFrameIndex, 1);
    frames.splice(targetIdx, 0, removed);
    const nextScenes = draft.scenes.map((sc) =>
      sc.id === activeScene.id ? { ...sc, frames } : sc
    );
    persistDraft({ ...draft, scenes: nextScenes }, true);
  };

  const handleAddScene = () => {
    setIsPlaying(false);
    const newFrm: AnimationFrame = {
      id: createId('frm'),
      name: 'Quadro 1',
      durationMultiplier: 1,
      imageDataUrl: createBlankDataUrl(draft.width, draft.height),
    };
    const newScene: AnimationScene = {
      id: createId('scn'),
      title: `Cena ${draft.scenes.length + 1}`,
      backgroundColor: activeScene.backgroundColor,
      frames: [newFrm],
    };
    persistDraft({ ...draft, scenes: [...draft.scenes, newScene] }, true);
    setActiveSceneId(newScene.id);
    setActiveFrameId(newFrm.id);
    setScenesMenuOpen(false);
    showToast(`${newScene.title} criada`);
  };

  const addSceneElement = useCallback(async (imageDataUrl: string, name: string, kind: SceneElement['kind']) => {
    const image = await loadImage(imageDataUrl);
    const natW = image.naturalWidth || image.width || draft.width;
    const natH = image.naturalHeight || image.height || draft.height;
    const targetRatio = kind === 'imported' ? 0.92 : 0.65;
    const scale =
      kind === 'imported'
        ? Math.min((draft.width * targetRatio) / natW, (draft.height * targetRatio) / natH)
        : Math.min((draft.width * targetRatio) / natW, (draft.height * targetRatio) / natH, 1);
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));
    const element: SceneElement = {
      id: createId('elm'), name, kind, imageDataUrl,
      x: Math.round((draft.width - width) / 2),
      y: Math.round((draft.height - height) / 2),
      width, height, rotation: 0, opacity: 1, visible: true, locked: false,
    };
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({
        ...frame, elements: [...(frame.elements || []), element],
      })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, true);
    setSelectedElementId(element.id);
    showToast(`${name} adicionado como camada independente`);
  }, [draft, activeScene.id, activeFrame.id, persistDraft, showToast]);

  const handleImportFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      showToast('Escolha uma imagem PNG, JPG, WEBP ou GIF.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showToast('Imagem muito grande. Use um arquivo de até 8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') void addSceneElement(reader.result, file.name.replace(/\.[^.]+$/, '') || 'Imagem importada', 'imported');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCutoutPart = async (imageDataUrl: string, name: string) => {
    await addSceneElement(imageDataUrl, name, 'character');
    setSelectedElementId(null);
    setLayersOpen(true);
    showToast(`Peça “${name}” salva como camada independente.`);
  };

  const handleStampCharacter = async (imageDataUrl: string) => {
    await addSceneElement(imageDataUrl, 'Personagem do Market', 'character');
  };

  const handleInsertRiggedTemplate = (templateId: string) => {
    const template = RIGGED_CHARACTER_TEMPLATES.find((item) => item.id === templateId);
    if (!template) { showToast('Modelo não encontrado.'); return; }
    const scale = Math.min((draft.width * 0.62) / 300, (draft.height * 0.72) / 420, 1.4);
    const width = 300 * scale;
    const height = 420 * scale;
    const elements = createRiggedTemplateElements(
      template,
      scale,
      Math.round((draft.width - width) / 2),
      Math.round((draft.height - height) / 2),
    );
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({
        ...frame,
        elements: [...(frame.elements || []), ...elements],
      })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, true);
    setSelectedElementId(elements[0]?.id || null);
    setLayersOpen(true);
    setTool('rig');
    showToast(`${template.name} inserido! As partes já estão conectadas. Selecione uma parte para testar.`);
  };

  const flattenSceneElements = async () => {
    const visibleElements = sceneElements.filter((element) => element.visible);
    if (!visibleElements.length) return;

    const canvas = document.createElement('canvas');
    canvas.width = draft.width;
    canvas.height = draft.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível preparar a área de desenho.');

    if (activeFrame.imageDataUrl) {
      const baseImage = new Image();
      baseImage.src = activeFrame.imageDataUrl;
      await new Promise<void>((resolve, reject) => {
        baseImage.onload = () => resolve();
        baseImage.onerror = () => reject(new Error('Não foi possível carregar o desenho atual.'));
      });
      ctx.drawImage(baseImage, 0, 0, draft.width, draft.height);
    }

    for (const element of visibleElements) {
      const image = await loadImage(element.imageDataUrl);
      const pivotX = element.pivotX ?? 0.5;
      const pivotY = element.pivotY ?? 0.5;
      const boxW = Math.max(1, element.width);
      const boxH = Math.max(1, element.height);
      const natW = image.naturalWidth || image.width || boxW;
      const natH = image.naturalHeight || image.height || boxH;
      const containScale = natW > 0 && natH > 0 ? Math.min(boxW / natW, boxH / natH) : 1;
      const drawW = natW > 0 && natH > 0 ? natW * containScale : boxW;
      const drawH = natW > 0 && natH > 0 ? natH * containScale : boxH;
      const offsetX = (boxW - drawW) / 2;
      const offsetY = (boxH - drawH) / 2;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, element.opacity ?? 1));
      ctx.translate(element.x + pivotX * boxW, element.y + pivotY * boxH);
      ctx.rotate((element.rotation * Math.PI) / 180);
      ctx.drawImage(image, -pivotX * boxW + offsetX, -pivotY * boxH + offsetY, drawW, drawH);
      ctx.restore();
    }

    const flattenedImage = canvas.toDataURL('image/png');
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({
        ...frame,
        imageDataUrl: flattenedImage,
        elements: [],
      })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, true);
    setSelectedElementId(null);
    setLayersOpen(false);
    setCanvasRevision((revision) => revision + 1);
  };

  const activateTool = async (nextTool: DrawingTool) => {
    const toolsThatPaintOnTheWholeArtwork: DrawingTool[] = [
      'brush', 'pencil', 'ultraFinePencil', 'coloredPencil', 'crayon', 'spray', 'charcoal', 'softBrush', 'softShade', 'watercolor', 'paintBrush', 'marker', 'eraser', 'fill', 'bezier', 'line', 'rect', 'circle', 'triangle', 'eyedropper',
    ];
    if (toolsThatPaintOnTheWholeArtwork.includes(nextTool) && sceneElements.length > 0) {
      try {
        await flattenSceneElements();
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Não foi possível integrar o personagem ao desenho.');
        return;
      }
    }
    setTool(nextTool);
  };

  const updateSceneElement = (id: string, patch: Partial<SceneElement>, immediate = true) => {
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({
        ...frame,
        elements: (frame.elements || []).map((element) => element.id === id ? { ...element, ...patch } : element),
      })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, immediate);
  };

  const fitElementToFrame = async (element: SceneElement) => {
    try {
      const img = await loadImage(element.imageDataUrl);
      const natW = img.naturalWidth || img.width || element.width || draft.width;
      const natH = img.naturalHeight || img.height || element.height || draft.height;
      const containScale = Math.min(draft.width / natW, draft.height / natH);
      const width = Math.max(20, Math.round(natW * containScale));
      const height = Math.max(20, Math.round(natH * containScale));
      updateSceneElement(
        element.id,
        {
          x: Math.round((draft.width - width) / 2),
          y: Math.round((draft.height - height) / 2),
          width,
          height,
          rotation: 0,
        },
        true
      );
      showToast('Camada enquadrada inteira no quadro.');
    } catch {
      const containScale = Math.min(draft.width / Math.max(1, element.width), draft.height / Math.max(1, element.height), 1);
      const width = Math.max(20, Math.round(element.width * containScale));
      const height = Math.max(20, Math.round(element.height * containScale));
      updateSceneElement(
        element.id,
        {
          x: Math.round((draft.width - width) / 2),
          y: Math.round((draft.height - height) / 2),
          width,
          height,
          rotation: 0,
        },
        true
      );
      showToast('Camada enquadrada no quadro.');
    }
  };

  const fitAllOutOfBoundsElementsInScene = async () => {
    let adjustedFrames = 0;
    const nextFrames = await Promise.all(
      activeScene.frames.map(async (frm) => {
        const els = frm.elements || [];
        if (!els.some(isElementOutOfBounds)) return frm;
        adjustedFrames += 1;
        const fittedEls = await Promise.all(
          els.map(async (elm) => {
            if (!isElementOutOfBounds(elm)) return elm;
            try {
              const img = await loadImage(elm.imageDataUrl);
              const natW = img.naturalWidth || img.width || elm.width || draft.width;
              const natH = img.naturalHeight || img.height || elm.height || draft.height;
              const containScale = Math.min(draft.width / natW, draft.height / natH);
              const width = Math.max(20, Math.round(natW * containScale));
              const height = Math.max(20, Math.round(natH * containScale));
              return {
                ...elm,
                x: Math.round((draft.width - width) / 2),
                y: Math.round((draft.height - height) / 2),
                width,
                height,
                rotation: 0,
              };
            } catch {
              const containScale = Math.min(draft.width / Math.max(1, elm.width), draft.height / Math.max(1, elm.height), 1);
              const width = Math.max(20, Math.round(elm.width * containScale));
              const height = Math.max(20, Math.round(elm.height * containScale));
              return {
                ...elm,
                x: Math.round((draft.width - width) / 2),
                y: Math.round((draft.height - height) / 2),
                width,
                height,
                rotation: 0,
              };
            }
          })
        );
        return { ...frm, elements: fittedEls };
      })
    );
    if (!adjustedFrames) {
      showToast('Todos os quadros já estão bem enquadrados.');
      return;
    }
    const nextScenes = draft.scenes.map((sc) =>
      sc.id === activeScene.id ? { ...sc, frames: nextFrames } : sc
    );
    persistDraft({ ...draft, scenes: nextScenes }, true);
    showToast(`Enquadramento ajustado em ${adjustedFrames} ${adjustedFrames === 1 ? 'quadro' : 'quadros'}.`);
  };

  const getElementWorldPoint = (element: SceneElement, pointId?: string) => {
    const point = element.rigPoints?.find((item) => item.id === pointId);
    const px = element.pivotX ?? 0.5;
    const py = element.pivotY ?? 0.5;
    const pointX = point?.x ?? px;
    const pointY = point?.y ?? py;
    const originX = element.x + px * element.width;
    const originY = element.y + py * element.height;
    const localX = (pointX - px) * element.width;
    const localY = (pointY - py) * element.height;
    const angle = (element.rotation * Math.PI) / 180;
    return {
      x: originX + localX * Math.cos(angle) - localY * Math.sin(angle),
      y: originY + localX * Math.sin(angle) + localY * Math.cos(angle),
    };
  };

  // Move/rotate a parent while keeping each child pivot attached to a chosen
  // joint on that parent. Descendants follow recursively (shoulder -> arm -> forearm -> hand).
  const transformElementWithChildren = (id: string, patch: Partial<SceneElement>) => {
    const root = sceneElements.find((element) => element.id === id);
    if (!root) return;
    const nextById = new Map<string, SceneElement>();
    const updatedRoot = { ...root, ...patch };
    nextById.set(id, updatedRoot);
    const deltaAngle = ((updatedRoot.rotation - root.rotation) * Math.PI) / 180;

    const carryChildren = (oldParent: SceneElement, newParent: SceneElement, angle: number, depth: number) => {
      if (depth > sceneElements.length) return;
      sceneElements.filter((element) => element.parentId === oldParent.id).forEach((child) => {
        const oldAttachment = getElementWorldPoint(oldParent, child.parentJointId);
        const newAttachment = getElementWorldPoint(newParent, child.parentJointId);
        const childPivotX = child.pivotX ?? 0.5;
        const childPivotY = child.pivotY ?? 0.5;
        const movedChild: SceneElement = {
          ...child,
          x: newAttachment.x - childPivotX * child.width,
          y: newAttachment.y - childPivotY * child.height,
          rotation: child.rotation + (angle * 180) / Math.PI,
        };
        nextById.set(child.id, movedChild);
        carryChildren(child, movedChild, angle, depth + 1);
      });
    };
    carryChildren(root, updatedRoot, deltaAngle, 0);

    const nextElements = sceneElements.map((element) => nextById.get(element.id) || element);
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({ ...frame, elements: nextElements })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, false);
  };

  const setSelectedElementParent = (parentId: string) => {
    if (!selectedElement) return;
    if (!parentId) {
      updateSceneElement(selectedElement.id, { parentId: undefined, parentJointId: undefined }, true);
      showToast('Ligação removida. A camada voltou a ser independente.');
      return;
    }
    if (parentId === selectedElement.id) {
      showToast('Uma camada não pode ser filha dela mesma.');
      return;
    }
    let cursor = sceneElements.find((element) => element.id === parentId);
    while (cursor) {
      if (cursor.id === selectedElement.id) {
        showToast('Essa ligação criaria um ciclo. Escolha outra camada.');
        return;
      }
      cursor = sceneElements.find((element) => element.id === cursor?.parentId);
    }
    const parent = sceneElements.find((element) => element.id === parentId);
    if (!parent) return;
    const firstJoint = parent.rigPoints?.find((point) => point.kind !== 'deform');
    const attachment = getElementWorldPoint(parent, firstJoint?.id);
    const childPivotX = selectedElement.pivotX ?? 0.5;
    const childPivotY = selectedElement.pivotY ?? 0.5;
    transformElementWithChildren(selectedElement.id, {
      parentId,
      parentJointId: firstJoint?.id,
      x: attachment.x - childPivotX * selectedElement.width,
      y: attachment.y - childPivotY * selectedElement.height,
    });
    showToast('Parte conectada ao ponto principal. Ela acompanhará a articulação.');
  };

  const setSelectedElementParentJoint = (pointId: string) => {
    if (!selectedElement?.parentId) return;
    const parent = sceneElements.find((element) => element.id === selectedElement.parentId);
    if (!parent) return;
    const attachment = getElementWorldPoint(parent, pointId || undefined);
    const childPivotX = selectedElement.pivotX ?? 0.5;
    const childPivotY = selectedElement.pivotY ?? 0.5;
    transformElementWithChildren(selectedElement.id, {
      parentJointId: pointId || undefined,
      x: attachment.x - childPivotX * selectedElement.width,
      y: attachment.y - childPivotY * selectedElement.height,
    });
    showToast(pointId ? 'Parte presa à articulação escolhida.' : 'Parte presa ao pivô principal.');
  };

  const addRigPoint = () => {
    if (!selectedElement) { showToast('Selecione uma camada primeiro.'); return; }
    const point: RigPoint = { id: createId('rig'), name: rigPointDraft.name.trim() || 'Ponto', kind: rigPointDraft.kind, x: Math.max(0, Math.min(100, rigPointDraft.x)) / 100, y: Math.max(0, Math.min(100, rigPointDraft.y)) / 100 };
    updateSceneElement(selectedElement.id, { rigPoints: [...(selectedElement.rigPoints || []), point] }, true);
    showToast(point.kind === 'fixed' ? 'Ponto fixo criado' : point.kind === 'joint' ? 'Articulação criada' : 'Ponto de deformação criado');
  };

  const setRigPointAsPivot = (point: RigPoint) => {
    if (!selectedElement) return;
    // Changing a CSS rotation origin normally makes an already-rotated layer jump.
    // Compensate its translation so the artwork keeps the same visible pose.
    const oldX = selectedElement.pivotX ?? 0.5;
    const oldY = selectedElement.pivotY ?? 0.5;
    const deltaX = (oldX - point.x) * selectedElement.width;
    const deltaY = (oldY - point.y) * selectedElement.height;
    const radians = (selectedElement.rotation * Math.PI) / 180;
    const rotatedX = deltaX * Math.cos(radians) - deltaY * Math.sin(radians);
    const rotatedY = deltaX * Math.sin(radians) + deltaY * Math.cos(radians);
    updateSceneElement(selectedElement.id, {
      x: selectedElement.x + deltaX - rotatedX,
      y: selectedElement.y + deltaY - rotatedY,
      pivotX: point.x,
      pivotY: point.y,
    }, true);
    showToast('Pivô definido: ' + point.name);
  };

  const cropPointFromEvent = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = cropPreviewRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100)),
    };
  };
  const beginCropDrag = (event: React.PointerEvent<HTMLDivElement>, mode: 'new' | 'move' | 'resize') => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = cropPointFromEvent(event);
    cropDragRef.current = { mode, startX: point.x, startY: point.y, initial: { ...cropRect } };
    if (mode === 'new') setCropRect({ x: point.x, y: point.y, width: 1, height: 1 });
  };
  const updateCropDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    const point = cropPointFromEvent(event);
    const dx = point.x - drag.startX;
    const dy = point.y - drag.startY;
    if (drag.mode === 'new') {
      setCropRect({ x: Math.min(drag.startX, point.x), y: Math.min(drag.startY, point.y), width: Math.max(1, Math.abs(dx)), height: Math.max(1, Math.abs(dy)) });
    } else if (drag.mode === 'move') {
      const x = Math.max(0, Math.min(100 - drag.initial.width, drag.initial.x + dx));
      const y = Math.max(0, Math.min(100 - drag.initial.height, drag.initial.y + dy));
      setCropRect({ ...drag.initial, x, y });
    } else {
      const width = Math.max(1, Math.min(100 - drag.initial.x, drag.initial.width + dx));
      const height = Math.max(1, Math.min(100 - drag.initial.y, drag.initial.height + dy));
      setCropRect({ ...drag.initial, width, height });
    }
  };
  const endCropDrag = () => { cropDragRef.current = null; };

  const cropSelectedElement = async () => {
    if (!selectedElement) { showToast('Selecione uma imagem para recortar.'); return; }
    try {
      const image = new Image(); image.src = selectedElement.imageDataUrl;
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Falha ao abrir imagem')); });
      const x = Math.max(0, Math.min(99, cropRect.x)) / 100;
      const y = Math.max(0, Math.min(99, cropRect.y)) / 100;
      const w = Math.max(1, Math.min(100 - x * 100, cropRect.width)) / 100;
      const h = Math.max(1, Math.min(100 - y * 100, cropRect.height)) / 100;
      const sx = Math.round(x * image.naturalWidth), sy = Math.round(y * image.naturalHeight);
      const sw = Math.max(1, Math.min(image.naturalWidth - sx, Math.round(w * image.naturalWidth)));
      const sh = Math.max(1, Math.min(image.naturalHeight - sy, Math.round(h * image.naturalHeight)));
      const canvas = document.createElement('canvas'); canvas.width = sw; canvas.height = sh;
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas indisponível');
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
      const piece: SceneElement = { ...selectedElement, id: createId('cut'), name: selectedElement.name + ' - recorte', imageDataUrl: canvas.toDataURL('image/png'), x: selectedElement.x + x * selectedElement.width, y: selectedElement.y + y * selectedElement.height, width: w * selectedElement.width, height: h * selectedElement.height, rotation: selectedElement.rotation, pivotX: 0.5, pivotY: 0.5, rigPoints: [] };
      const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({ ...scene, frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({ ...frame, elements: [...(frame.elements || []), piece] })) }));
      persistDraft({ ...draft, scenes: nextScenes }, true); setSelectedElementId(piece.id);
      showToast('Parte recortada como camada independente. O original foi preservado.');
    } catch (error) { showToast(error instanceof Error ? error.message : 'Não foi possível recortar a imagem.'); }
  };
  const moveSceneElementToEdge = (id: string, edge: 'back' | 'front') => {
    const items = [...sceneElements];
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return;
    const [element] = items.splice(index, 1);
    if (edge === 'back') items.unshift(element); else items.push(element);
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({ ...frame, elements: items })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, true);
    setSelectedElementId(id);
  };

  const moveSceneElement = (id: string, direction: -1 | 1) => {
    const items = [...sceneElements];
    const index = items.findIndex((item) => item.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target], items[index]];
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({ ...frame, elements: items })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, true);
  };

  const removeSceneElement = (id: string) => {
    const nextElements = sceneElements
      .filter((element) => element.id !== id)
      .map((element) => element.parentId === id ? { ...element, parentId: undefined, parentJointId: undefined } : element);
    const nextScenes = draft.scenes.map((scene) => scene.id !== activeScene.id ? scene : ({
      ...scene,
      frames: scene.frames.map((frame) => frame.id !== activeFrame.id ? frame : ({ ...frame, elements: nextElements })),
    }));
    persistDraft({ ...draft, scenes: nextScenes }, true);
    if (selectedElementId === id) setSelectedElementId(null);
    showToast('Camada removida. As partes filhas foram liberadas.');
  };

  const getExportSceneSnapshot = useCallback((): AnimationScene => {
    const liveDataUrl = canvasHandleRef.current?.getImageDataUrl();
    if (!liveDataUrl) return activeScene;
    return {
      ...activeScene,
      frames: activeScene.frames.map((frame) =>
        frame.id === activeFrame.id ? { ...frame, imageDataUrl: liveDataUrl } : frame
      ),
    };
  }, [activeScene, activeFrame.id]);

  const handleExportPng = async (includeBg: boolean) => {
    setIsPlaying(false);
    const liveDataUrl = canvasHandleRef.current?.getImageDataUrl() || activeFrame.imageDataUrl;
    await exportFrameAsPng(
      liveDataUrl,
      draft.width,
      draft.height,
      activeScene.backgroundColor,
      includeBg,
      `${draft.title}-${activeFrame.name}`,
      activeFrame.elements || []
    );
    showToast('PNG exportado com sucesso');
  };

  const handleExportGif = async () => {
    try {
      setIsPlaying(false);
      setExportingLabel('Gerando GIF animado...');
      const exportScene = getExportSceneSnapshot();
      await exportSceneAsGif(exportScene, draft.width, draft.height, draft.fps, draft.title, exportSpeed);
      showToast('Animação GIF exportada');
    } catch {
      showToast('Erro ao gerar GIF');
    } finally {
      setExportingLabel(null);
    }
  };

  const handleExportMp4 = async () => {
    try {
      setIsPlaying(false);
      setWebmExportError(null);
      setWebmDownload((previous) => {
        if (previous?.url) URL.revokeObjectURL(previous.url);
        return null;
      });
      setExportingLabel('Preparando vídeo MP4 (H.264 + AAC)...');
      const exportScene = getExportSceneSnapshot();
      const blob = await exportSceneAsMp4(
        exportScene,
        draft.width,
        draft.height,
        draft.fps,
        exportSpeed,
        setExportingLabel
      );
      const filename = `${sanitizeFilename(draft.title)}.mp4`;
      const url = URL.createObjectURL(blob);
      setWebmDownload((previous) => {
        if (previous?.url) URL.revokeObjectURL(previous.url);
        return { url, filename };
      });
      showToast('Vídeo MP4 pronto! Confira a prévia e toque em “Baixar vídeo”.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha desconhecida ao gerar o vídeo MP4.';
      setWebmExportError(message);
      showToast(message);
    } finally {
      setExportingLabel(null);
    }
  };

  const handleExportWebm = async () => {
    try {
      setIsPlaying(false);
      setWebmExportError(null);
      setWebmDownload((previous) => {
        if (previous?.url) URL.revokeObjectURL(previous.url);
        return null;
      });
      setExportingLabel('Preparando vídeo WebM...');
      const exportScene = getExportSceneSnapshot();
      const blob = await exportSceneAsWebM(
        exportScene,
        draft.width,
        draft.height,
        draft.fps,
        exportSpeed,
        setExportingLabel
      );
      const ext = blob.type.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
      const filename = `${sanitizeFilename(draft.title)}.${ext}`;
      const url = URL.createObjectURL(blob);
      setWebmDownload((previous) => {
        if (previous?.url) URL.revokeObjectURL(previous.url);
        return { url, filename };
      });
      showToast('Vídeo pronto! Confira a prévia e toque em “Baixar vídeo”.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha desconhecida ao gerar o vídeo.';
      setWebmExportError(message);
      showToast(message);
    } finally {
      setExportingLabel(null);
    }
  };

  const hasSavedOrRecoverableRecording = useCallback(() => {
    if (cleanRecordingUrl) return true;
    if (recordingPhase === 'error' && recordingSession && recordingSession.snapshotCount > 0) {
      return true;
    }
    if (recoverableSession && recoverableSession.snapshotCount > 0) return true;
    return false;
  }, [cleanRecordingUrl, recordingPhase, recordingSession, recoverableSession]);

  const startNewRecordingSession = useCallback(
    async (replaceExisting: boolean) => {
      if (finalizingLockRef.current || startingLockRef.current) return;
      startingLockRef.current = true;
      setIsPlaying(false);
      setRecordingError(null);

      const hasPreserved = !replaceExisting && hasSavedOrRecoverableRecording();
      let created: RecordingSession | null = null;

      try {
        // Probe H.264 support BEFORE touching or discarding any previous recording.
        const encoderSupport = await findBestH264EncoderConfig(draft.width, draft.height);
        if (!encoderSupport) {
          showToast(
            hasPreserved
              ? 'Este navegador não disponibilizou codificação H.264 (MP4). A gravação anterior foi preservada.'
              : 'Este navegador não disponibilizou codificação H.264 (MP4).'
          );
          return;
        }

        if (replaceExisting) {
          const idsToDelete = new Set<string>();
          if (recordingSession?.id) idsToDelete.add(recordingSession.id);
          if (recoverableSession?.id) idsToDelete.add(recoverableSession.id);
          for (const id of idsToDelete) {
            try {
              await deleteRecordingSession(id);
            } catch {
              // Continue creating the new session after explicit user confirmation.
            }
          }
          setCleanRecordingUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
          });
          setCleanRecordingFilename('');
          setReadyDurationSec(null);
          setReadyQualityLabel(null);
          setRecoverableSession(null);
          setRecordingSession(null);
          setRecordingPhase('idle');
        }

        void requestPersistentRecordingStorage();

        created = await createRecordingSession({
          id: createId('rec'),
          projectId: draft.id,
          projectTitle: draft.title,
          width: encoderSupport.width,
          height: encoderSupport.height,
          backgroundColor: activeScene.backgroundColor,
          sourceFrameId: activeFrame.id,
          sourceSceneId: activeScene.id,
        });
        const started = await canvasHandleRef.current?.startCleanRecording(created, false);
        if (!started) {
          await deleteRecordingSession(created.id).catch(() => {});
          created = null;
          if (!hasPreserved) {
            setRecordingPhase('idle');
            setRecordingSession(null);
            setRecordingError(null);
            setRecordingProgress(null);
          }
          showToast(
            hasPreserved
              ? 'Não foi possível iniciar a gravação. A gravação anterior foi preservada.'
              : 'Não foi possível iniciar a gravação agora. Tente novamente.'
          );
          return;
        }
        setRecordingSession(created);
        setRecordingStats({ elapsedMs: 0, snapshotCount: 1 });
        setRecordingPhase('recording');
        setRecordingProgress(null);
        showToast('Gravação iniciada (somente a camada deste desenho). Referências não entram no vídeo.');
      } catch (err) {
        if (created) {
          await deleteRecordingSession(created.id).catch(() => {});
        }
        if (!hasPreserved) {
          setRecordingPhase('idle');
          setRecordingSession(null);
          setRecordingProgress(null);
        }
        showToast(
          err instanceof Error
            ? err.message
            : 'Não foi possível iniciar a gravação no armazenamento local.'
        );
      } finally {
        startingLockRef.current = false;
      }
    },
    [
      activeFrame.id,
      activeScene.backgroundColor,
      activeScene.id,
      draft.height,
      draft.id,
      draft.title,
      draft.width,
      hasSavedOrRecoverableRecording,
      recoverableSession?.id,
      recordingSession?.id,
      showToast,
    ]
  );

  const handleRequestStartRecording = useCallback(() => {
    if (finalizingLockRef.current || startingLockRef.current) return;
    if (recordingPhase === 'finalizing' || recordingPhase === 'recording') return;
    if (hasSavedOrRecoverableRecording()) {
      setConfirmDiscardAction('new-recording');
      return;
    }
    void startNewRecordingSession(false);
  }, [hasSavedOrRecoverableRecording, recordingPhase, startNewRecordingSession]);

  const handleResumeRecoverableRecording = useCallback(
    async (session: RecordingSession) => {
      if (finalizingLockRef.current) return;
      setIsPlaying(false);
      setRecordingError(null);
      try {
        const resumed = await canvasHandleRef.current?.startCleanRecording(session, true);
        if (!resumed) {
          showToast('Não foi possível retomar a gravação. Você ainda pode tentar finalizar e baixar.');
          return;
        }
        const updated = await updateRecordingSession(session.id, {
          status: 'recording',
          lastError: undefined,
        });
        const active = updated || { ...session, status: 'recording' as const, lastError: undefined };
        setRecordingSession(active);
        setRecoverableSession(null);
        setRecordingStats({ elapsedMs: active.elapsedMs, snapshotCount: active.snapshotCount });
        setRecordingPhase('recording');
        showToast('Gravação retomada! Continue desenhando normalmente.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Erro ao retomar a gravação.');
      }
    },
    [showToast]
  );

  const handleFinalizeRecording = useCallback(
    async (explicitSession?: RecordingSession) => {
      if (finalizingLockRef.current) return;
      finalizingLockRef.current = true;
      setIsPlaying(false);

      let targetSession: RecordingSession | null =
        explicitSession || recordingSession || recoverableSession;
      if (!targetSession) {
        finalizingLockRef.current = false;
        showToast('Nenhuma gravação encontrada para finalizar.');
        return;
      }

      setRecordingPhase('finalizing');
      setRecordingError(null);
      setRecordingProgress({ percent: 1, message: 'Preparando quadros...' });
      // Allow the browser to paint the progress indicator immediately on tap.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

      try {
        let flushedStats: { elapsedMs: number; snapshotCount: number } | null = null;
        if (!explicitSession) {
          flushedStats = (await canvasHandleRef.current?.pauseCleanRecording()) || null;
        }

        const latestFromDb = await getRecordingSession(targetSession.id);
        if (latestFromDb) targetSession = latestFromDb;

        const safeElapsedMs = Math.max(
          targetSession.elapsedMs || 0,
          flushedStats?.elapsedMs || 0
        );
        await updateRecordingSession(targetSession.id, {
          status: 'finalizing',
          elapsedMs: safeElapsedMs,
          lastError: undefined,
        });

        setRecordingProgress({ percent: 4, message: 'Preparando quadros salvos...' });
        const headers = await listRecordingSnapshotHeaders(targetSession.id);
        if (!headers.length) {
          throw new Error(
            'Nenhum quadro foi encontrado no armazenamento local para esta gravação.'
          );
        }

        const totalDurationMs = Math.max(
          safeElapsedMs,
          headers[headers.length - 1].timestampMs,
          1_000
        );

        const items: Mp4TimelineItem[] = headers.map((header) => ({
          timestampMs: header.timestampMs,
          loadImage: async () => {
            const snap = await getRecordingSnapshotBlob(header.id);
            if (!snap || !snap.blob) {
              throw new Error('Um quadro salvo da gravação não pôde ser lido do dispositivo.');
            }
            return decodeBlobToImageSource(snap.blob);
          },
        }));

        const { blob, chunks, totalSizeBytes, durationSec, quality } =
          await encodeTimelineToStandardMp4({
            items,
            totalDurationMs,
            width: targetSession.width,
            height: targetSession.height,
            backgroundColor: targetSession.backgroundColor,
            onProgress: (percent, message) => {
              setRecordingProgress({ percent: Math.min(94, percent), message });
            },
          });

        const filename = `${sanitizeFilename(targetSession.projectTitle || draft.title)}-processo.mp4`;
        setRecordingProgress({ percent: 95, message: 'Salvando vídeo no dispositivo...' });
        await saveFinishedRecordingChunked({
          sessionId: targetSession.id,
          chunks,
          totalSizeBytes,
          filename,
          durationSec,
          onProgress: (written, total) => {
            const savePct = Math.min(99, 95 + Math.round((written / Math.max(1, total)) * 4));
            setRecordingProgress({
              percent: savePct,
              message: `Salvando vídeo no dispositivo... (${written}/${total})`,
            });
          },
        });

        const objectUrl = URL.createObjectURL(blob);
        setCleanRecordingUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return objectUrl;
        });
        setCleanRecordingFilename(filename);
        setReadyDurationSec(durationSec);
        setReadyQualityLabel(quality.label);
        setRecordingProgress({ percent: 100, message: 'Vídeo MP4 pronto para baixar!' });
        await new Promise<void>((resolve) => window.setTimeout(resolve, 60));

        setRecordingSession({ ...targetSession, status: 'ready', elapsedMs: totalDurationMs, lastError: undefined });
        setRecordingStats({ elapsedMs: totalDurationMs, snapshotCount: headers.length });
        setRecoverableSession(null);
        setRecordingPhase('ready');
        setRecordingProgress(null);
        showToast(
          `MP4 pronto (${formatRecordingDuration(durationSec * 1000)} · ${quality.width}×${quality.height})! Toque em Baixar gravação.`
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Falha ao finalizar o vídeo MP4. Seus quadros continuam salvos.';
        setRecordingError(message);
        setRecordingProgress(null);
        if (targetSession) {
          await updateRecordingSession(targetSession.id, {
            status: 'error',
            lastError: message,
          }).catch(() => {});
          setRecordingSession({ ...targetSession, status: 'error', lastError: message });
        }
        setRecordingPhase('error');
        showToast(message);
      } finally {
        finalizingLockRef.current = false;
      }
    },
    [draft.title, recoverableSession, recordingSession, showToast]
  );

  const handleConfirmDiscard = useCallback(async () => {
    const action = confirmDiscardAction;
    setConfirmDiscardAction(null);
    if (!action) return;

    if (action === 'new-recording') {
      await startNewRecordingSession(true);
      return;
    }

    const sessionToRemove = action === 'discard-recovery' ? recoverableSession : recordingSession;
    if (sessionToRemove?.id) {
      try {
        await deleteRecordingSession(sessionToRemove.id);
      } catch {
        showToast('Não foi possível remover a gravação salva.');
        return;
      }
    }

    if (action === 'discard-recovery') {
      setRecoverableSession(null);
      setRecordingError(null);
      showToast('Gravação recuperável descartada.');
      return;
    }

    setCleanRecordingUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCleanRecordingFilename('');
    setReadyDurationSec(null);
    setReadyQualityLabel(null);
    setRecordingSession(null);
    setRecordingError(null);
    setRecordingProgress(null);
    setRecordingStats({ elapsedMs: 0, snapshotCount: 0 });
    setRecordingPhase('idle');
    showToast('Gravação descartada.');
  }, [confirmDiscardAction, recoverableSession, recordingSession, showToast, startNewRecordingSession]);

  const handleArtworkModeChange = (mode: ArtworkMode) => {
    persistDraft(
      {
        ...draft,
        artworkMode: mode,
        originalPreserved: mode === 'original',
      },
      true
    );
    showToast(
      mode === 'original'
        ? 'Modo Original ativo: traço manual 100% preservado'
        : 'Modo preparado para comparação opcional'
    );
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#080D1B] text-slate-100 overflow-hidden select-none">
      {/* Top Studio Header Bar */}
      <header className="h-11 sm:h-12 shrink-0 px-1.5 sm:px-3 border-b border-slate-800/90 bg-[#0D1428]/95 backdrop-blur-md flex items-center justify-between gap-1 sm:gap-2 z-30">
        <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-1 max-w-[160px] sm:max-w-none sm:flex-none">
          <button
            type="button"
            onClick={async () => {
              await persistDraft(draft, true);
              onExitStudio();
            }}
            aria-label="Voltar ao início"
            className="min-h-[36px] min-w-[36px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          <input
            type="text"
            value={draft.title}
            onChange={(e) => persistDraft({ ...draft, title: e.target.value })}
            aria-label="Nome do projeto"
            className="min-w-0 flex-1 sm:flex-none sm:w-48 bg-transparent hover:bg-slate-800/50 focus:bg-slate-800/80 rounded-lg px-1.5 py-1 text-xs sm:text-sm font-semibold text-white outline-none border border-transparent focus:border-blue-500/60 truncate"
          />

          {/* Scene Selector */}
          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => setScenesMenuOpen((v) => !v)}
              className="min-h-[34px] px-2.5 rounded-lg bg-slate-800/70 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Film className="w-3.5 h-3.5 text-blue-400" />
              <span className="max-w-[120px] truncate">{activeScene.title}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>
            {scenesMenuOpen && (
              <div className="absolute left-0 mt-2 w-56 rounded-xl bg-[#111930] border border-slate-700/80 shadow-xl p-1.5 z-50">
                {draft.scenes.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setActiveSceneId(sc.id);
                      setActiveFrameId(sc.frames[0]?.id || '');
                      setScenesMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2 rounded-lg text-left text-xs font-medium flex items-center justify-between ${
                      sc.id === activeScene.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">{sc.title}</span>
                    <span className="font-mono-nums opacity-75">{sc.frames.length}q</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleAddScene}
                  className="w-full mt-1 px-3 py-2 rounded-lg text-left text-xs font-semibold text-blue-400 hover:bg-blue-500/10 flex items-center gap-1.5 border-t border-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nova cena</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Center Undo/Redo & Zoom */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            disabled={!canUndo || isPlaying}
            onClick={() => canvasHandleRef.current?.undo()}
            aria-label="Desfazer"
            className="min-h-[34px] min-w-[34px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800 disabled:opacity-30 transition-colors"
          >
            <Undo2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <button
            type="button"
            disabled={!canRedo || isPlaying}
            onClick={() => canvasHandleRef.current?.redo()}
            aria-label="Refazer"
            className="min-h-[34px] min-w-[34px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800 disabled:opacity-30 transition-colors"
          >
            <Redo2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          <div className="hidden sm:flex items-center gap-0.5 ml-1 pl-2 border-l border-slate-800">
            <button
              type="button"
              onClick={() => canvasHandleRef.current?.zoomBy(0.85)}
              aria-label="Diminuir zoom"
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => canvasHandleRef.current?.resetView()}
              className="min-h-[34px] px-2 rounded-lg text-xs font-mono-nums text-slate-300 hover:bg-slate-800"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() => canvasHandleRef.current?.zoomBy(1.18)}
              aria-label="Aumentar zoom"
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              void persistDraft(draft, true);
              showToast('Projeto salvo localmente');
            }}
            aria-label="Salvar projeto"
            className="hidden sm:flex min-h-[36px] px-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-200 items-center gap-1.5 transition-colors"
          >
            <Save className="w-3.5 h-3.5 text-blue-400" />
            <span>{savingState === 'saving' ? 'Salvando...' : 'Salvo'}</span>
          </button>

          <button type="button" onClick={() => setAssistantOpen(true)} aria-label="Minha Assistente IA" className="min-h-[34px] min-w-[34px] sm:min-h-[36px] px-2 sm:px-2.5 rounded-lg bg-violet-600/20 border border-violet-500/40 text-xs font-semibold text-violet-200 flex items-center justify-center gap-1.5"><Bot className="w-4 h-4"/><span className="hidden sm:inline">Minha IA</span></button>
          <button
            type="button"
            onClick={() => setActionsSheetOpen(true)}
            aria-label="Abrir biblioteca de personagens e importação"
            className="min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-[11px] sm:text-xs font-semibold text-white flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <GitFork className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Personagens</span>
            <span className="sm:hidden">Pers.</span>
          </button>
          <button
            type="button"
            onClick={() => setActionsSheetOpen(true)}
            aria-label="Abrir exportação e preservação"
            className="min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-[11px] sm:text-xs font-semibold text-white flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Exportar</span>
          </button>
        </div>
      </header>

      {/* Main Studio Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
        {/* Desktop Left Vertical Tool Dock */}
        <aside className="hidden lg:flex flex-col w-16 shrink-0 border-r border-slate-800/90 bg-[#0D1428] py-2 items-center gap-1 overflow-y-auto studio-scroll">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => void activateTool(item.id)}
                className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-5 h-5" />
              </button>
            );
          })}

          <div className="w-8 h-px bg-slate-800 my-1" />

          {/* Color & Stroke Trigger */}
          <button
            type="button"
            title="Cor e Traço"
            aria-label="Cor e Traço"
            onClick={() => setColorSheetOpen(true)}
            className="w-11 h-11 rounded-xl border border-slate-700 bg-slate-900 flex flex-col items-center justify-center gap-1 hover:border-blue-500 transition-colors shrink-0"
          >
            <span
              className="w-5 h-5 rounded-full border border-white/40"
              style={{ backgroundColor: color }}
            />
          </button>

          <button
            type="button"
            title="Limpar quadro"
            aria-label="Limpar quadro"
            onClick={() => setConfirmClearOpen(true)}
            className="w-11 h-11 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors shrink-0"
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </aside>

        {/* Center Canvas Viewport */}
        <main className="flex-1 min-w-0 min-h-0 relative flex flex-col">
          <div className="flex-1 min-h-0 relative">
            <DrawingCanvas
              ref={canvasHandleRef}
              frameId={`${activeFrame.id}:${canvasRevision}`}
              frameImageDataUrl={activeFrame.imageDataUrl}
              sceneElements={sceneElements}
              selectedElementId={selectedElementId}
              onSelectElement={setSelectedElementId}
              onMoveElement={(id, dx, dy) => {
                const item = sceneElements.find((element) => element.id === id);
                if (item) transformElementWithChildren(id, { x: item.x + dx, y: item.y + dy });
              }}
              onTransformElement={(id, patch) => transformElementWithChildren(id, patch)}
              stabilizer={stabilizer}
              prevFrameImageDataUrl={prevFrame?.imageDataUrl}
              nextFrameImageDataUrl={nextFrame?.imageDataUrl}
              prevFrameElements={prevFrame?.elements}
              nextFrameElements={nextFrame?.elements}
              onionSkinEnabled={preferences.onionSkinEnabled}
              onionSkinPrevOpacity={preferences.onionSkinPrevOpacity}
              onionSkinNextOpacity={preferences.onionSkinNextOpacity}
              width={draft.width}
              height={draft.height}
              backgroundColor={activeScene.backgroundColor}
              tool={tool}
              color={color}
              strokeSize={strokeSize}
              ultraFineSize={ultraFineSize}
              opacity={opacity}
              isPlaying={isPlaying}
              onFrameChange={handleFrameDataChange}
              onPickColor={(hex) => {
                handleColorSelect(hex);
                setTool('brush');
                showToast(`Cor capturada: ${hex}`);
              }}
              onHistoryStateChange={(u, r) => {
                setCanUndo(u);
                setCanRedo(r);
              }}
              onZoomChange={setZoomPercent}
              onBezierStateChange={setBezierState}
              onRecordingStatsChange={(stats) => setRecordingStats(stats)}
              onRecordingError={(msg) => {
                setRecordingError(msg);
                showToast(msg);
              }}
            />

            {/* Quick access to the simplified cutout workflow and scene layers. */}
            <div className="absolute left-3 top-3 z-20 flex flex-wrap gap-2">
              <button type="button" onClick={() => setCutoutOpen(true)} className="min-h-10 rounded-xl border border-blue-400/40 bg-blue-600 px-3 text-xs font-semibold text-white shadow-lg hover:bg-blue-500">
                <Scissors className="mr-2 inline h-4 w-4" /> Recortar e Montar
              </button>
              <button type="button" onClick={() => setLayersOpen((open) => !open)} className="min-h-10 rounded-xl border border-slate-700 bg-[#0D1428]/95 px-3 text-xs font-semibold text-slate-100 shadow-lg">
                <Layers className="mr-2 inline h-4 w-4 text-blue-300" /> Camadas ({sceneElements.length})
              </button>
              {currentFrameHasOutOfBounds && (
                <button
                  type="button"
                  onClick={() => {
                    const target = (selectedElement && isElementOutOfBounds(selectedElement))
                      ? selectedElement
                      : sceneElements.find(isElementOutOfBounds);
                    if (target) void fitElementToFrame(target);
                  }}
                  className="min-h-10 rounded-xl border border-amber-400/50 bg-amber-500 px-3 text-xs font-bold text-slate-950 shadow-lg hover:bg-amber-400"
                >
                  Enquadrar imagem no quadro
                </button>
              )}
              {layersOpen && (
                <div className="mt-2 w-[min(88vw,300px)] max-h-[62vh] overflow-y-auto rounded-2xl border border-slate-700 bg-[#0D1428]/[.97] p-3 shadow-2xl">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div><p className="text-sm font-bold text-white">Elementos da cena</p><p className="text-[11px] text-slate-400">A ordem vai do fundo para a frente.</p></div>
                    <button type="button" onClick={() => setLayersOpen(false)} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800">Fechar</button>
                  </div>
                  <label className="mb-3 flex min-h-10 cursor-pointer items-center justify-center rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500">
                    + Importar imagem
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) handleImportFile(file); event.currentTarget.value = ''; }} />
                  </label>
                  {sceneElements.length === 0 ? <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">Adicione personagens, cenários ou imagens para montar sua cena.</p> : (
                    <div className="space-y-1.5">
                      {[...sceneElements].reverse().map((element) => (
                        <div key={element.id} className={`rounded-xl border p-2 ${selectedElement?.id === element.id ? 'border-blue-500 bg-blue-500/10' : 'border-slate-800 bg-slate-900/70'}`}>
                          <div className="flex items-center gap-2">
                            <button type="button" onClick={() => setSelectedElementId(element.id)} className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-100">{element.name}</button>
                            <button type="button" title={element.visible ? 'Ocultar' : 'Mostrar'} onClick={() => updateSceneElement(element.id, { visible: !element.visible })} className="rounded p-1 text-slate-300 hover:bg-slate-700">{element.visible ? <Eye className="h-4 w-4" /> : <span className="text-xs">◌</span>}</button>
                            <button type="button" title={element.locked ? 'Desbloquear' : 'Bloquear'} onClick={() => updateSceneElement(element.id, { locked: !element.locked })} className="rounded p-1 text-slate-300 hover:bg-slate-700">{element.locked ? '🔒' : '🔓'}</button>
                          </div>
                          <div className="mt-1 flex items-center gap-1">
                            <button type="button" onClick={() => moveSceneElement(element.id, -1)} className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-300">− Camada</button>
                            <button type="button" onClick={() => moveSceneElement(element.id, 1)} className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-300">+ Camada</button>
                            <button type="button" onClick={() => moveSceneElementToEdge(element.id, 'back')} className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-300">Fundo</button>
                            <button type="button" onClick={() => moveSceneElementToEdge(element.id, 'front')} className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-300">Topo</button>
                            <button type="button" onClick={() => removeSceneElement(element.id)} className="ml-auto rounded p-1 text-rose-300 hover:bg-rose-500/10"><Trash2 className="h-3.5 w-3.5" /></button>
                          </div>
                        </div>
                      ))}
                      <div className="mt-3 border-t border-slate-800 pt-3 space-y-2">
                        <p className="text-xs font-semibold text-slate-200">Recortar parte da imagem</p>
                        <p className="text-[10px] leading-relaxed text-slate-400">Arraste na imagem para criar a seleção. Arraste dentro da caixa para mover; use a alça azul no canto para ajustar o tamanho.</p>
                        {selectedElement && (
                          <>
                            <div
                              ref={cropPreviewRef}
                              className="relative mx-auto w-full max-w-[260px] overflow-hidden rounded-lg border border-slate-600 bg-slate-800 touch-none select-none"
                              style={{ aspectRatio: `${selectedElement.width}/${selectedElement.height}` }}
                              onPointerDown={(event) => beginCropDrag(event, 'new')}
                              onPointerMove={updateCropDrag}
                              onPointerUp={endCropDrag}
                              onPointerCancel={endCropDrag}
                            >
                              <img src={selectedElement.imageDataUrl} alt="Prévia da imagem para recorte" draggable={false} className="absolute inset-0 h-full w-full object-contain pointer-events-none" />
                              <div className="absolute inset-0 bg-black/35 pointer-events-none" />
                              <div
                                className="absolute border-2 border-blue-300 bg-blue-400/10 shadow-[0_0_0_999px_rgba(0,0,0,.35)] cursor-move"
                                style={{ left: `${cropRect.x}%`, top: `${cropRect.y}%`, width: `${cropRect.width}%`, height: `${cropRect.height}%` }}
                                onPointerDown={(event) => beginCropDrag(event, 'move')}
                              >
                                <div className="absolute -left-1.5 -top-1.5 h-3.5 w-3.5 rounded-sm border-2 border-white bg-blue-500" />
                                <div
                                  className="absolute -bottom-2 -right-2 h-5 w-5 rounded-md border-2 border-white bg-blue-500 shadow-lg cursor-nwse-resize"
                                  onPointerDown={(event) => beginCropDrag(event, 'resize')}
                                />
                              </div>
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-slate-400"><span>Área selecionada</span><span>{Math.round(cropRect.width)}% × {Math.round(cropRect.height)}%</span></div>
                            <div className="grid grid-cols-2 gap-2">
                              <button type="button" onClick={() => setCropRect({ x: 0, y: 0, width: 50, height: 50 })} className="min-h-9 rounded-lg border border-slate-700 bg-slate-900 text-[11px] text-slate-300">Reiniciar seleção</button>
                              <button type="button" onClick={() => setCropRect({ x: 0, y: 0, width: 100, height: 100 })} className="min-h-9 rounded-lg border border-slate-700 bg-slate-900 text-[11px] text-slate-300">Imagem inteira</button>
                            </div>
                          </>
                        )}
                        <button type="button" disabled={!selectedElement || selectedElement.locked || cropRect.width < 2 || cropRect.height < 2} onClick={() => void cropSelectedElement()} className="w-full min-h-10 rounded-lg bg-amber-600/20 border border-amber-500/40 text-xs font-semibold text-amber-200 disabled:opacity-40">Recortar e criar camada</button>
                      </div>
                      <div className="mt-3 border-t border-slate-800 pt-3 space-y-2">
                        <p className="text-xs font-semibold text-slate-200">Pontos móveis e fixos</p>
                        <p className="text-[10px] text-slate-400">Crie pontos no ombro, cotovelo ou outro local. Toque em “Usar pivô” no ponto desejado; depois escolha Modo Articular e arraste o ponto laranja.</p>
                        <label className="block text-[10px] text-slate-400">Nome<input value={rigPointDraft.name} onChange={(e)=>setRigPointDraft(v=>({...v,name:e.target.value}))} className="mt-1 w-full rounded bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-white"/></label>
                        <div className="grid grid-cols-3 gap-1">
                          <label className="text-[10px] text-slate-400">Tipo<select value={rigPointDraft.kind} onChange={(e)=>setRigPointDraft(v=>({...v,kind:e.target.value as RigPoint['kind']}))} className="mt-1 w-full rounded bg-slate-900 border border-slate-700 px-1 py-1.5 text-xs text-white"><option value="fixed">Fixo</option><option value="joint">Articulação</option><option value="deform">Deformação</option></select></label>
                          <label className="text-[10px] text-slate-400">X %<input type="number" min={0} max={100} value={rigPointDraft.x} onChange={(e)=>setRigPointDraft(v=>({...v,x:Number(e.target.value)}))} className="mt-1 w-full rounded bg-slate-900 border border-slate-700 px-1 py-1.5 text-xs text-white"/></label>
                          <label className="text-[10px] text-slate-400">Y %<input type="number" min={0} max={100} value={rigPointDraft.y} onChange={(e)=>setRigPointDraft(v=>({...v,y:Number(e.target.value)}))} className="mt-1 w-full rounded bg-slate-900 border border-slate-700 px-1 py-1.5 text-xs text-white"/></label>
                        </div>
                        <button type="button" disabled={selectedElement.locked} onClick={addRigPoint} className="w-full min-h-9 rounded-lg bg-violet-600/20 border border-violet-500/40 text-xs font-semibold text-violet-200 disabled:opacity-40">Adicionar ponto</button>
                        {(selectedElement.rigPoints || []).map((point) => <div key={point.id} className="flex items-center gap-1 text-[10px] text-slate-300"><span className="flex-1 truncate">{point.name} · {point.kind==='fixed'?'fixo':point.kind==='joint'?'articulação':'deformação'}</span><button type="button" onClick={()=>setRigPointAsPivot(point)} className="rounded bg-slate-800 px-2 py-1">Usar pivô</button><button type="button" onClick={()=>updateSceneElement(selectedElement.id,{rigPoints:(selectedElement.rigPoints||[]).filter(p=>p.id!==point.id)})} className="text-rose-300 px-1">×</button></div>)}
                        <div className="mt-3 border-t border-slate-800 pt-3 space-y-2">
                          <p className="text-xs font-semibold text-slate-200">Conectar partes do personagem</p>
                          <p className="text-[10px] text-slate-400">Escolha o elemento principal. Ao mover ou girar o principal no quadro atual, esta parte acompanha o movimento. Isso também funciona com objetos e elementos do cenário.</p>
                          <select aria-label="Elemento principal" value={selectedElement.parentId || ''} onChange={(event) => setSelectedElementParent(event.target.value)} disabled={selectedElement.locked} className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-2 text-xs text-white">
                            <option value="">Sem elemento principal (independente)</option>
                            {sceneElements.filter((element) => element.id !== selectedElement.id).map((element) => <option key={element.id} value={element.id}>{element.name}</option>)}
                          </select>
                          {selectedElement.parentId && (
                            <>
                              <label className="block text-[10px] text-slate-400">Articulação de conexão no elemento principal
                                <select aria-label="Articulação de conexão" value={selectedElement.parentJointId || ''} onChange={(event) => setSelectedElementParentJoint(event.target.value)} className="mt-1 w-full rounded bg-slate-900 border border-slate-700 px-2 py-2 text-xs text-white">
                                  <option value="">Pivô principal</option>
                                  {(sceneElements.find((element) => element.id === selectedElement.parentId)?.rigPoints || []).filter((point) => point.kind !== 'deform').map((point) => <option key={point.id} value={point.id}>{point.name}</option>)}
                                </select>
                              </label>
                              <p className="text-[10px] text-emerald-300">O pivô desta parte fica preso à articulação escolhida. Ao girar o elemento principal, esta parte acompanha o ponto de conexão.</p>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedElement && (
                    <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                      <p className="text-xs font-semibold text-slate-200">Ajustar: {selectedElement.name}</p>
                      <button type="button" disabled={selectedElement.locked} onClick={() => void fitElementToFrame(selectedElement)} className="w-full min-h-10 rounded-lg bg-blue-600/20 border border-blue-500/40 text-xs font-semibold text-blue-200 hover:bg-blue-600/30 disabled:opacity-40">⤢ Encaixar inteiro no quadro</button>
                      <button type="button" disabled={selectedElement.locked} onClick={() => setPixelEditorOpen(true)} className="w-full min-h-10 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-xs font-semibold text-emerald-200 disabled:opacity-40">✎ Editar pixels da figura</button>
                      {([
                        { label: 'Horizontal', key: 'x', min: -draft.width, max: draft.width },
                        { label: 'Vertical', key: 'y', min: -draft.height, max: draft.height },
                        { label: 'Largura', key: 'width', min: 20, max: Math.max(draft.width * 2, Math.ceil(selectedElement.width)) },
                        { label: 'Altura', key: 'height', min: 20, max: Math.max(draft.height * 2, Math.ceil(selectedElement.height)) },
                        { label: 'Rotação', key: 'rotation', min: -180, max: 180 },
                        { label: 'Opacidade', key: 'opacity', min: 0, max: 1 },
                      ] as const).map((control) => (
                        <label key={control.key} className="block text-[11px] text-slate-400">
                          <span className="flex items-center justify-between">
                            <span>{control.label}</span>
                            <span className="font-mono-nums text-slate-300">
                              {control.key === 'opacity'
                                ? `${Math.round(selectedElement.opacity * 100)}%`
                                : control.key === 'rotation'
                                ? `${Math.round(selectedElement.rotation)}°`
                                : `${Math.round(selectedElement[control.key])}px`}
                            </span>
                          </span>
                          <input type="range" min={control.min} max={control.max} step={control.key === 'opacity' ? 0.05 : 1} value={selectedElement[control.key]} disabled={selectedElement.locked} onChange={(event) => updateSceneElement(selectedElement.id, { [control.key]: Number(event.target.value) })} className="mt-1 w-full accent-blue-500 disabled:opacity-30" />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="absolute bottom-3 left-3 z-10 rounded-xl border border-slate-700 bg-[#0D1428]/90 px-3 py-2">
              <label className="block text-[10px] font-semibold text-slate-300">Estabilizador de linha: {stabilizer}%</label>
              <input type="range" min={0} max={100} step={5} value={stabilizer} onChange={(event) => setStabilizer(Number(event.target.value))} className="w-36 accent-blue-500" />
            </div>

            {tool === 'rig' && (
              <div className="absolute bottom-16 left-1/2 z-20 -translate-x-1/2 max-w-[90%] rounded-xl border border-violet-400/40 bg-[#17112D]/95 px-3 py-2 text-center text-[11px] text-violet-100 shadow-xl">
                Modo Articular: selecione uma parte, escolha “Usar pivô” no ponto desejado e arraste o ponto laranja para girar só essa parte.
              </div>
            )}

            {tool === 'ultraFinePencil' && (
              <div className="absolute bottom-16 left-1/2 z-20 -translate-x-1/2 max-w-[96%] rounded-2xl border border-blue-400/40 bg-[#0D1428]/95 backdrop-blur-md px-3 py-2 shadow-xl flex flex-wrap items-center justify-center gap-2.5">
                <div className="flex items-center gap-2 text-xs text-slate-200">
                  <Feather className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span className="font-semibold whitespace-nowrap">Ultrafino</span>
                  <span className="font-mono-nums text-blue-300 w-11 text-right">
                    {ultraFineSize.toFixed(1)} px
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Espessura do Lápis Ultrafino"
                  min={ULTRA_FINE_MIN}
                  max={ULTRA_FINE_MAX}
                  step={ULTRA_FINE_STEP}
                  value={ultraFineSize}
                  onChange={(e) => setUltraFineSize(Number(e.target.value))}
                  className="w-28 sm:w-36 accent-blue-500 cursor-pointer"
                />
                <div className="flex items-center gap-1">
                  {ULTRA_FINE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setUltraFineSize(preset)}
                      className={`min-h-[32px] min-w-[34px] px-1.5 rounded-lg text-[11px] font-mono-nums border transition-colors ${
                        Math.abs(ultraFineSize - preset) < 0.05
                          ? 'border-blue-400 bg-blue-600 text-white'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {preset.toFixed(1)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tool === 'bezier' && (
              <div className="absolute bottom-16 left-1/2 z-20 -translate-x-1/2 max-w-[96%] rounded-2xl border border-blue-400/40 bg-[#0D1428]/95 backdrop-blur-md px-2.5 py-2 shadow-xl space-y-1.5">
                {bezierState.nodeCount === 0 && (
                  <p className="text-[11px] text-center text-slate-300 px-1">
                    Caneta Bézier: toque para criar pontos, arraste para curvar e dê duplo toque no último ponto para confirmar.
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setColorSheetOpen(true)}
                    title="Cor e espessura do traço"
                    aria-label="Cor e espessura do traço"
                    className="min-h-[38px] px-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:border-blue-400 flex items-center gap-1.5 text-xs text-slate-200"
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/40 shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="font-mono-nums">{strokeSize}px</span>
                  </button>

                  <button
                    type="button"
                    disabled={!bezierState.closed}
                    onClick={() => canvasHandleRef.current?.toggleFillBezierPath()}
                    title={
                      bezierState.closed
                        ? 'Alternar contorno ou preenchimento'
                        : 'Feche o caminho para preencher'
                    }
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1 transition-colors disabled:opacity-40 ${
                      bezierState.filled
                        ? 'border-violet-400 bg-violet-600 text-white'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <PaintBucket className="w-3.5 h-3.5" />
                    <span>{bezierState.filled ? 'Preenchido' : 'Contorno'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={bezierState.nodeCount === 0}
                    onClick={() => canvasHandleRef.current?.undoBezierPoint()}
                    title="Desfazer último ponto"
                    aria-label="Desfazer último ponto"
                    className="min-h-[38px] px-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-200 flex items-center gap-1"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Ponto</span>
                  </button>

                  <button
                    type="button"
                    disabled={bezierState.nodeCount < 3}
                    onClick={() => canvasHandleRef.current?.toggleCloseBezierPath()}
                    title={bezierState.closed ? 'Abrir caminho' : 'Fechar caminho'}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium transition-colors disabled:opacity-40 ${
                      bezierState.closed
                        ? 'border-emerald-400 bg-emerald-600/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {bezierState.closed ? 'Abrir' : 'Fechar'}
                  </button>

                  <button
                    type="button"
                    disabled={bezierState.nodeCount < 2}
                    onClick={() => {
                      canvasHandleRef.current?.confirmBezierPath();
                    }}
                    title="Confirmar e finalizar caminho"
                    className="min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirmar</span>
                  </button>

                  <button
                    type="button"
                    disabled={bezierState.nodeCount === 0}
                    onClick={() => canvasHandleRef.current?.cancelBezierPath()}
                    title="Cancelar caminho"
                    aria-label="Cancelar caminho"
                    className="min-h-[38px] px-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-40 text-xs font-medium text-rose-200 flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Cancelar</span>
                  </button>
                </div>
              </div>
            )}

            {/* Floating Mobile Zoom & View Controls */}
            <div className="sm:hidden absolute top-3 right-3 flex items-center gap-1 bg-[#0D1428]/90 backdrop-blur-md border border-slate-800 rounded-xl p-1">
              <button
                type="button"
                aria-label="Ajustar tela"
                onClick={() => canvasHandleRef.current?.resetView()}
                className="min-h-[38px] px-2.5 rounded-lg text-xs font-mono-nums text-slate-200 hover:bg-slate-800"
              >
                {zoomPercent}%
              </button>
              <button
                type="button"
                aria-label="Limpar quadro"
                onClick={() => setConfirmClearOpen(true)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-400"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            {/* Artwork Preservation Subtle Indicator */}
            <div className="pointer-events-none absolute top-3 left-3 hidden sm:flex items-center gap-2 bg-[#0D1428]/85 backdrop-blur-md border border-slate-800/90 rounded-lg px-2.5 py-1 text-xs text-slate-300">
              <span>{draft.artworkMode === 'original' ? 'Modo Original' : 'Modo Assistido'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-nums">
                {draft.width}×{draft.height}
              </span>
            </div>

            {/* Feedback Toast */}
            {feedbackToast && (
              <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 bg-blue-600 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-lg">
                {feedbackToast}
              </div>
            )}
          </div>

          {/* Mobile/Tablet Compact Tool Bar (Thumb-reachable!) */}
          <div className="lg:hidden shrink-0 border-t border-slate-800/90 bg-[#0D1428] px-1.5 py-1 flex items-center gap-1">
            <button
              type="button"
              aria-label="Cor e Espessura"
              onClick={() => setColorSheetOpen(true)}
              className="min-h-[36px] px-2 rounded-lg border border-slate-700 bg-slate-900 flex items-center gap-1.5 shrink-0"
            >
              <span
                className="w-4 h-4 rounded-full border border-white/40"
                style={{ backgroundColor: color }}
              />
              <span className="font-mono-nums text-[11px] text-slate-200">
                {tool === 'ultraFinePencil' ? `${ultraFineSize.toFixed(1)}px` : `${strokeSize}px`}
              </span>
            </button>

            <div className="flex-1 flex items-center gap-0.5 overflow-x-auto studio-scroll">
              {TOOL_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    onClick={() => void activateTool(item.id)}
                    className={`min-h-[36px] min-w-[36px] px-1.5 rounded-lg flex items-center justify-center gap-1 shrink-0 transition-colors ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800/80'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-[11px] font-medium whitespace-nowrap hidden sm:inline">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </main>

        {/* Desktop Right Quick Inspector (Color Swatches + Stroke Size + Scene Controls) */}
        <aside className="hidden xl:flex flex-col w-64 shrink-0 border-l border-slate-800/90 bg-[#0D1428] p-4 gap-5 overflow-y-auto studio-scroll">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Cor ativa</span>
              <button
                type="button"
                onClick={() => setColorSheetOpen(true)}
                className="text-xs font-medium text-blue-400 hover:text-blue-300"
              >
                Mais opções
              </button>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={color}
                onChange={(e) => handleColorSelect(e.target.value)}
                aria-label="Seletor de cor"
                className="w-11 h-11 rounded-xl border border-slate-700 bg-transparent cursor-pointer shrink-0"
              />
              <div className="grid grid-cols-5 gap-1.5 flex-1">
                {['#0F172A', '#FFFFFF', '#2563EB', '#38BDF8', '#7C3AED', '#EF4444', '#F59E0B', '#10B981', '#EC4899', '#94A3B8'].map(
                  (sw) => (
                    <button
                      key={sw}
                      type="button"
                      aria-label={`Cor ${sw}`}
                      onClick={() => handleColorSelect(sw)}
                      style={{ backgroundColor: sw }}
                      className={`w-7 h-7 rounded-lg border ${
                        color.toUpperCase() === sw
                          ? 'ring-2 ring-blue-500 border-white'
                          : 'border-slate-700'
                      }`}
                    />
                  )
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-800/80">
            {tool === 'ultraFinePencil' ? (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Espessura ultrafina</span>
                  <span className="font-mono-nums text-blue-400">{ultraFineSize.toFixed(1)} px</span>
                </div>
                <input
                  type="range"
                  min={ULTRA_FINE_MIN}
                  max={ULTRA_FINE_MAX}
                  step={ULTRA_FINE_STEP}
                  value={ultraFineSize}
                  onChange={(e) => setUltraFineSize(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Espessura</span>
                  <span className="font-mono-nums text-blue-400">{strokeSize} px</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={48}
                  value={strokeSize}
                  onChange={(e) => setStrokeSize(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </>
            )}
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-300">Opacidade</span>
              <span className="font-mono-nums text-blue-400">{Math.round(opacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
            <span className="text-xs font-semibold text-slate-300 block">Ferramentas da cena</span>
            <button
              type="button"
              onClick={() => setColorSheetOpen(true)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-800/70 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-2"
            >
              <SlidersHorizontal className="w-4 h-4 text-blue-400" />
              <span>Papel e paleta completa</span>
            </button>
            <button
              type="button"
              onClick={() => setActionsSheetOpen(true)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-800/70 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-2"
            >
              <Layers className="w-4 h-4 text-blue-400" />
              <span>Importar / Personagens</span>
            </button>
          </div>
        </aside>
      </div>

      {assistantOpen && <CreativeAssistantPanel project={draft} onClose={() => setAssistantOpen(false)} onAddImage={(dataUrl, name) => addSceneElement(dataUrl, name, 'imported')} />}
      {pixelEditorOpen && selectedElement && (
        <ElementPixelEditor
          elementId={selectedElement.id}
          elementName={selectedElement.name}
          imageDataUrl={selectedElement.imageDataUrl}
          onClose={() => setPixelEditorOpen(false)}
          onSave={(imageDataUrl) => {
            updateSceneElement(selectedElement.id, { imageDataUrl }, true);
            setPixelEditorOpen(false);
            showToast('Edição aplicada somente nesta camada.');
          }}
        />
      )}

      {/* Bottom 2D Frame-by-Frame Animation Timeline */}
      <section className="shrink-0 border-t border-slate-800 bg-[#0B1122]">
        {/* Recovery Banner for unfinished recordings detected in IndexedDB */}
        {recoverableSession && recordingPhase === 'idle' && (
          <div className="px-2 sm:px-4 py-2 border-b border-amber-500/30 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-100 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="break-words">
                {recoverableSession.status === 'finalizing' || recoverableSession.lastError
                  ? `${recoverableSession.lastError || 'A geração anterior foi interrompida.'} (${formatRecordingDuration(recoverableSession.elapsedMs)} · ${recoverableSession.snapshotCount} quadros salvos)`
                  : `Gravação anterior encontrada (${formatRecordingDuration(recoverableSession.elapsedMs)} · ${recoverableSession.snapshotCount} quadros salvos).`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => void handleFinalizeRecording(recoverableSession)}
                className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5"
              >
                {recoverableSession.status === 'finalizing' || recoverableSession.lastError ? (
                  <RotateCw className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>
                  {recoverableSession.status === 'finalizing' || recoverableSession.lastError
                    ? 'Tentar gerar de novo'
                    : 'Finalizar e baixar'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleResumeRecoverableRecording(recoverableSession)}
                className="min-h-[36px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
              >
                Continuar gravando
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscardAction('discard-recovery')}
                className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        {/* Finalizing Progress Strip */}
        {recordingPhase === 'finalizing' && recordingProgress && (
          <div className="px-2 sm:px-4 py-2 border-b border-blue-500/30 bg-blue-500/10 flex items-center gap-3 text-xs text-blue-100">
            <Loader2 className="w-4 h-4 animate-spin text-blue-400 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="truncate font-medium">{recordingProgress.message}</span>
                <span className="font-mono-nums font-semibold shrink-0">{recordingProgress.percent}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all duration-150"
                  style={{ width: `${Math.max(2, Math.min(100, recordingProgress.percent))}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Error Retry Strip (keeps saved snapshots intact!) */}
        {recordingPhase === 'error' && recordingError && (
          <div className="px-2 sm:px-4 py-2 border-b border-rose-500/30 bg-rose-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-rose-100 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="break-words">{recordingError}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleFinalizeRecording(recordingSession || undefined)}
                className="min-h-[36px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1.5"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Tentar gerar de novo</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscardAction('discard-current')}
                className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        {/* Ready-to-Download MP4 Banner (always visible across mobile & desktop) */}
        {recordingPhase === 'ready' && cleanRecordingUrl && (
          <div className="px-2 sm:px-4 py-2 border-b border-emerald-500/40 bg-emerald-500/15 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-100 min-w-0">
              <Download className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="font-semibold">
                Gravação MP4 pronta
                {readyDurationSec ? ` (${formatRecordingDuration(readyDurationSec * 1000)})` : ''}!
                {readyQualityLabel ? (
                  <span className="ml-1.5 font-normal text-emerald-200/90">
                    · {readyQualityLabel}
                  </span>
                ) : null}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={cleanRecordingUrl}
                download={cleanRecordingFilename || `${sanitizeFilename(draft.title)}-processo.mp4`}
                className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Baixar gravação</span>
              </a>
              <button
                type="button"
                aria-label="Fechar e descartar gravação"
                onClick={() => setConfirmDiscardAction('discard-current')}
                className="min-h-[38px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        {/* Timeline Control Strip */}
        <div className="px-1.5 sm:px-3 py-1 flex items-center justify-between gap-1 border-b border-slate-800/70 overflow-x-auto studio-scroll">
          <div className="flex items-center gap-1 flex-nowrap shrink-0">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className={`min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 rounded-lg font-semibold text-[11px] sm:text-xs flex items-center gap-1 transition-colors whitespace-nowrap ${
                isPlaying
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
              <span>{isPlaying ? 'Pausar' : 'Reproduzir'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdatePreferences({ onionSkinEnabled: !preferences.onionSkinEnabled })
              }
              title="Onion Skin (Papel vegetal)"
              className={`min-h-[34px] min-w-[34px] sm:min-h-[38px] px-1.5 sm:px-2.5 rounded-lg border text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                preferences.onionSkinEnabled
                  ? 'border-blue-500/60 bg-blue-500/15 text-blue-300'
                  : 'border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span className="hidden sm:inline">Onion Skin</span>
            </button>

            <div className="flex items-center gap-1 flex-nowrap shrink-0">
              {recordingPhase === 'recording' ? (
                <button
                  type="button"
                  title={
                    recordingSession?.sourceFrameId && activeFrame.id !== recordingSession.sourceFrameId
                      ? 'Gravando apenas o quadro do desenho — este quadro (referência) não entra no vídeo.'
                      : 'Gravando somente a camada deste desenho.'
                  }
                  onClick={() => void handleFinalizeRecording()}
                  className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
                  <span className="font-mono-nums">{formatRecordingDuration(recordingStats.elapsedMs)}</span>
                  <span className="hidden sm:inline font-mono-nums opacity-80">· {recordingStats.snapshotCount}q</span>
                  {recordingSession?.sourceFrameId && activeFrame.id !== recordingSession.sourceFrameId && (
                    <span className="px-1 py-0.5 rounded bg-black/25 text-[9px] font-medium">
                      só desenho
                    </span>
                  )}
                  <Square className="h-3 w-3 fill-current shrink-0" />
                  <span>Finalizar</span>
                </button>
              ) : recordingPhase === 'finalizing' ? (
                <button
                  type="button"
                  disabled
                  className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 rounded-lg bg-blue-600/70 text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 opacity-90 cursor-wait whitespace-nowrap"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span className="font-mono-nums">
                    Finalizando {recordingProgress?.percent ?? 0}%
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isPlaying}
                  onClick={handleRequestStartRecording}
                  className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                >
                  <span className="h-2 w-2 rounded-full bg-rose-500 shrink-0" />
                  <span className="hidden sm:inline">Gravar desenho</span>
                  <span className="sm:hidden">Gravar</span>
                </button>
              )}

              {cleanRecordingUrl && recordingPhase !== 'recording' && recordingPhase !== 'finalizing' && (
                <>
                  <a
                    href={cleanRecordingUrl}
                    download={cleanRecordingFilename || `${sanitizeFilename(draft.title)}-processo.mp4`}
                    className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">
                      Baixar gravação
                      {readyDurationSec ? ` (${formatRecordingDuration(readyDurationSec * 1000)})` : ''}
                    </span>
                    <span className="sm:hidden">
                      Baixar
                      {readyDurationSec ? ` (${formatRecordingDuration(readyDurationSec * 1000)})` : ''}
                    </span>
                  </a>
                  <button
                    type="button"
                    aria-label="Descartar gravação pronta"
                    title="Descartar gravação"
                    onClick={() => setConfirmDiscardAction('discard-current')}
                    className="min-h-[34px] min-w-[32px] sm:min-h-[38px] sm:min-w-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-800 rounded-lg px-1.5 min-h-[34px] sm:min-h-[38px]">
              <span className="text-[10px] text-slate-400">FPS</span>
              <select
                aria-label="Quadros por segundo (FPS)"
                value={draft.fps}
                onChange={(e) => persistDraft({ ...draft, fps: Number(e.target.value) }, true)}
                className="bg-transparent text-[11px] font-mono-nums font-semibold text-blue-300 outline-none cursor-pointer"
              >
                {[1, 2, 4, 6, 8, 10, 12, 16, 24].map((f) => (
                  <option key={f} value={f} className="bg-[#0D1428] text-slate-100">
                    {f}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIsPlaying(true);
                setPreviewTheater(true);
              }}
              title="Pré-visualizar animação"
              aria-label="Pré-visualizar animação"
              className="min-h-[34px] min-w-[34px] sm:min-h-[38px] sm:min-w-[38px] px-1.5 sm:px-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1"
            >
              <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span className="hidden md:inline text-xs font-medium">Prévia</span>
            </button>

            <button
              type="button"
              onClick={() => setTimelineExpanded((v) => !v)}
              aria-label={timelineExpanded ? 'Recolher linha do tempo' : 'Expandir linha do tempo'}
              className="min-h-[34px] min-w-[34px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
            >
              {timelineExpanded ? (
                <ChevronDown className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <ChevronUp className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </button>
          </div>
        </div>

        {/* Frames Strip */}
        {timelineExpanded && (
          <div className="px-1.5 sm:px-3 py-1.5 flex items-center gap-1.5 sm:gap-2 overflow-x-auto studio-scroll">
            {activeScene.frames.map((frm, idx) => {
              const selected = frm.id === activeFrame.id;
              return (
                <div
                  key={frm.id}
                  className={`shrink-0 flex flex-col gap-0.5 transition-transform ${
                    selected ? 'scale-[1.02]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setActiveFrameId(frm.id);
                    }}
                    className={`relative w-14 h-10 sm:w-20 sm:h-14 rounded-lg border-2 overflow-hidden transition-colors ${
                      selected
                        ? 'border-blue-500 ring-2 ring-blue-500/30'
                        : 'border-slate-800 hover:border-slate-600'
                    }`}
                    style={{
                      backgroundColor:
                        activeScene.backgroundColor === 'transparent'
                          ? '#1E293B'
                          : activeScene.backgroundColor,
                    }}
                  >
                    <div
                      className="absolute inset-0 flex items-center justify-center overflow-hidden"
                      aria-label={`Prévia de ${frm.name}`}
                    >
                      <div
                        className="relative overflow-hidden"
                        style={{
                          aspectRatio: `${draft.width} / ${draft.height}`,
                          height: draft.width / draft.height >= 1.45 ? 'auto' : '100%',
                          width: draft.width / draft.height >= 1.45 ? '100%' : 'auto',
                          maxWidth: '100%',
                          maxHeight: '100%',
                        }}
                      >
                        {frm.imageDataUrl && (
                          <img
                            src={frm.imageDataUrl}
                            alt=""
                            className="absolute inset-0 w-full h-full object-fill"
                          />
                        )}
                        {(frm.elements || []).filter((element) => element.visible && element.imageDataUrl).map((element) => (
                          <img
                            key={element.id}
                            src={element.imageDataUrl}
                            alt=""
                            draggable={false}
                            className="absolute pointer-events-none"
                            style={{
                              left: `${(element.x / draft.width) * 100}%`,
                              top: `${(element.y / draft.height) * 100}%`,
                              width: `${(element.width / draft.width) * 100}%`,
                              height: `${(element.height / draft.height) * 100}%`,
                              opacity: element.opacity ?? 1,
                              transform: `rotate(${element.rotation || 0}deg)`,
                              transformOrigin: `${(element.pivotX ?? 0.5) * 100}% ${(element.pivotY ?? 0.5) * 100}%`,
                              objectFit: 'contain',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                    <span className="absolute bottom-0.5 left-1 px-1 rounded bg-slate-950/75 text-[9px] font-mono-nums text-slate-200">
                      {idx + 1}
                    </span>
                  </button>
                </div>
              );
            })}

            {/* Frame Actions */}
            <div className="shrink-0 flex items-center gap-1 pl-0.5">
              <button
                type="button"
                onClick={handleAddFrame}
                title="Novo quadro"
                className="w-12 h-10 sm:w-16 sm:h-14 rounded-lg border border-dashed border-blue-500/50 bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 flex flex-col items-center justify-center gap-0.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span className="text-[9px] sm:text-[10px] font-medium leading-none">Quadro</span>
              </button>

              <div className="flex items-center gap-0.5 sm:flex-col sm:gap-1">
                <div className="flex items-center gap-0.5 sm:gap-1">
                  <button
                    type="button"
                    disabled={activeFrameIndex === 0}
                    onClick={() => handleMoveFrame(-1)}
                    aria-label="Mover quadro para esquerda"
                    className="w-8 h-9 sm:w-9 sm:h-6 rounded-lg bg-slate-800/80 hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center text-slate-200"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={activeFrameIndex >= activeScene.frames.length - 1}
                    onClick={() => handleMoveFrame(1)}
                    aria-label="Mover quadro para direita"
                    className="w-8 h-9 sm:w-9 sm:h-6 rounded-lg bg-slate-800/80 hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center text-slate-200"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-0.5 sm:gap-1">
                  <button
                    type="button"
                    onClick={handleDuplicateFrame}
                    title="Duplicar quadro"
                    aria-label="Duplicar quadro"
                    className="w-8 h-9 sm:w-9 sm:h-6 rounded-lg bg-slate-800/80 hover:bg-slate-800 flex items-center justify-center text-slate-200"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={activeScene.frames.length <= 1}
                    onClick={handleDeleteFrame}
                    title="Excluir quadro"
                    aria-label="Excluir quadro"
                    className="w-8 h-9 sm:w-9 sm:h-6 rounded-lg bg-slate-800/80 hover:bg-rose-500/20 hover:text-rose-400 disabled:opacity-30 flex items-center justify-center text-slate-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Modals & Sheets */}
      {cutoutOpen && <CutoutStudio onClose={() => setCutoutOpen(false)} onSavePart={handleSaveCutoutPart} />}

      <ColorBrushSheet
        open={colorSheetOpen}
        onClose={() => setColorSheetOpen(false)}
        color={color}
        onColorChange={handleColorSelect}
        recentColors={preferences.recentColors}
        strokeSize={strokeSize}
        onStrokeSizeChange={setStrokeSize}
        isUltraFine={tool === 'ultraFinePencil'}
        ultraFineSize={ultraFineSize}
        onUltraFineSizeChange={setUltraFineSize}
        opacity={opacity}
        onOpacityChange={setOpacity}
        backgroundColor={activeScene.backgroundColor}
        onBackgroundColorChange={(bg) => {
          const nextScenes = draft.scenes.map((sc) =>
            sc.id === activeScene.id ? { ...sc, backgroundColor: bg } : sc
          );
          persistDraft({ ...draft, scenes: nextScenes }, true);
        }}
      />

      <StudioActionsSheet
        open={actionsSheetOpen}
        onClose={() => setActionsSheetOpen(false)}
        project={draft}
        currentFrameUrl={activeFrame.imageDataUrl}
        onChangeArtworkMode={handleArtworkModeChange}
        onExportPng={handleExportPng}
        onExportGif={handleExportGif}
        onExportWebm={handleExportWebm}
        onExportMp4={handleExportMp4}
        canVideo={canExportVideo()}
        canMp4={canExportMp4()}
        exportingLabel={exportingLabel}
        videoDownloadUrl={webmDownload?.url || null}
        videoFilename={webmDownload?.filename || null}
        videoExportError={webmExportError}
        onDismissVideoStatus={() => {
          setWebmExportError(null);
          setWebmDownload((previous) => {
            if (previous?.url) URL.revokeObjectURL(previous.url);
            return null;
          });
        }}
        exportSpeed={exportSpeed}
        onExportSpeedChange={setExportSpeed}
        onImportImageFile={handleImportFile}
        availableCharacters={availableCharacters}
        onStampCharacter={handleStampCharacter}
        onInsertRiggedTemplate={handleInsertRiggedTemplate}
        outOfBoundsFrameCount={outOfBoundsFrameCount}
        onFitOutOfBoundsElements={() => void fitAllOutOfBoundsElementsInScene()}
      />

      {/* Clear Canvas Confirmation */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setConfirmClearOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#111930] border border-slate-800 rounded-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-white">Limpar quadro atual?</h3>
            <p className="text-sm text-slate-400">
              Isso apaga os traços do {activeFrame.name}. Você ainda poderá desfazer logo em seguida.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm font-medium text-slate-200 hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  canvasHandleRef.current?.clearCanvas();
                  setConfirmClearOpen(false);
                }}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold text-white"
              >
                Limpar quadro
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Discard / Replace Recording Modal */}
      {confirmDiscardAction && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setConfirmDiscardAction(null)}
        >
          <div
            className="w-full max-w-sm bg-[#111930] border border-slate-800 rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-white">
              {confirmDiscardAction === 'new-recording'
                ? 'Substituir gravação anterior?'
                : 'Descartar gravação salva?'}
            </h3>
            <p className="text-sm text-slate-300">
              {confirmDiscardAction === 'new-recording'
                ? 'Existe uma gravação anterior salva neste projeto. Iniciar uma nova gravação vai descartar os quadros anteriores permanentemente.'
                : 'Todos os quadros salvos desta gravação serão removidos do armazenamento local.'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardAction(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm font-medium text-slate-200 hover:bg-slate-700"
              >
                Manter gravação
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDiscard()}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold text-white"
              >
                {confirmDiscardAction === 'new-recording' ? 'Descartar e gravar' : 'Descartar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Theater Preview Overlay */}
      {previewTheater && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 gap-5"
          onClick={() => {
            setIsPlaying(false);
            setPreviewTheater(false);
          }}
        >
          <div
            className="relative rounded-2xl overflow-hidden border border-slate-700 shadow-2xl flex items-center justify-center"
            style={{
              aspectRatio: `${draft.width} / ${draft.height}`,
              width: `min(92vw, 48rem, calc(72vh * ${draft.width} / ${draft.height}))`,
              backgroundColor:
                activeScene.backgroundColor === 'transparent'
                  ? '#0F172A'
                  : activeScene.backgroundColor,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {activeFrame.imageDataUrl && (
              <img
                src={activeFrame.imageDataUrl}
                alt={activeFrame.name}
                className="absolute inset-0 w-full h-full object-fill"
              />
            )}
            {(activeFrame.elements || []).filter((element) => element.visible).map((element) => (
              <img
                key={element.id}
                src={element.imageDataUrl}
                alt={element.name}
                draggable={false}
                className="pointer-events-none absolute"
                style={{
                  left: `${(element.x / draft.width) * 100}%`,
                  top: `${(element.y / draft.height) * 100}%`,
                  width: `${(element.width / draft.width) * 100}%`,
                  height: `${(element.height / draft.height) * 100}%`,
                  opacity: element.opacity,
                  transform: `rotate(${element.rotation}deg)`,
                  transformOrigin: `${(element.pivotX ?? 0.5) * 100}% ${(element.pivotY ?? 0.5) * 100}%`,
                  objectFit: 'contain',
                }}
              />
            ))}
          </div>
          <div
            className="flex items-center gap-3 bg-[#111930] border border-slate-800 rounded-2xl px-4 py-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center gap-2"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{isPlaying ? 'Pausar' : 'Reproduzir'}</span>
            </button>
            <span className="text-xs font-mono-nums text-slate-300">
              Quadro {activeFrameIndex + 1}/{activeScene.frames.length} · {draft.fps} FPS
            </span>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setPreviewTheater(false);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-200"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
