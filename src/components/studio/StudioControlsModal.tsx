import React from 'react';
import { Check, Lock, Sparkles, Upload, X } from 'lucide-react';
import { ArtworkMode, StudioProject } from '../../types/studio';
import { futureCreativeAssistant } from '../../services/futureIntegrations';
import { getRiggedTemplatePreview, RIGGED_CHARACTER_TEMPLATES } from '../../utils/riggedCharacterTemplates';
import {
  ULTRA_FINE_DEFAULT,
  ULTRA_FINE_MAX,
  ULTRA_FINE_MIN,
  ULTRA_FINE_PRESETS,
  ULTRA_FINE_STEP,
} from './bezierHelpers';

export const STUDIO_SWATCHES = [
  '#0F172A',
  '#FFFFFF',
  '#1E3A8A',
  '#2563EB',
  '#38BDF8',
  '#6366F1',
  '#7C3AED',
  '#EC4899',
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#10B981',
  '#14B8A6',
  '#94A3B8',
];

const PALETTE_FAMILIES: { label: string; colors: { hex: string; name?: string }[] }[] = [
  {
    label: 'Paleta Lazúli',
    colors: STUDIO_SWATCHES.map((hex) => ({ hex })),
  },
  {
    label: 'Marrons',
    colors: ['#3B2314', '#5C3A21', '#704020', '#8B5A2B', '#A67C52', '#C89B6D'].map((hex) => ({ hex })),
  },
  {
    label: 'Pele',
    colors: ['#FFE0BD', '#FFCD94', '#EAC086', '#D19A66', '#A9744F', '#7C4A2D'].map((hex) => ({ hex })),
  },
  {
    label: 'Cabelo',
    colors: [
      { hex: '#F7E7B4', name: 'Loiro claro' },
      { hex: '#EBCB8B', name: 'Loiro' },
      { hex: '#D9A441', name: 'Dourado' },
      { hex: '#B5521F', name: 'Ruivo' },
      { hex: '#1B1F2A', name: 'Preto azulado' },
    ],
  },
  {
    label: 'Vermelhos e rosas',
    colors: ['#7A1020', '#C9184A', '#FF4D6D', '#FF8FA3', '#FFC2D1'].map((hex) => ({ hex })),
  },
  {
    label: 'Azuis e roxos escuros',
    colors: ['#0B1026', '#14213D', '#1D3557', '#3A0CA3', '#7209B7'].map((hex) => ({ hex })),
  },
  {
    label: 'Cinzas',
    colors: ['#212529', '#495057', '#868E96', '#CED4DA', '#F1F3F5'].map((hex) => ({ hex })),
  },
];

const normalizeHexInput = (raw: string): string | null => {
  const cleaned = raw.trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{3}$/.test(cleaned)) {
    return (
      '#' +
      cleaned
        .split('')
        .map((ch) => ch + ch)
        .join('')
    );
  }
  if (/^[0-9A-F]{6}$/.test(cleaned)) {
    return '#' + cleaned;
  }
  return null;
};


const mixHexColors = (first: string, second: string, secondRatio: number) => {
  const parse = (hex: string) => {
    const clean = hex.replace('#', '');
    return [0, 2, 4].map((index) => parseInt(clean.slice(index, index + 2), 16));
  };
  const a = parse(first);
  const b = parse(second);
  const ratio = Math.max(0, Math.min(100, secondRatio)) / 100;
  return '#' + a.map((channel, index) =>
    Math.round(channel * (1 - ratio) + b[index] * ratio).toString(16).padStart(2, '0')
  ).join('').toUpperCase();
};

export const PAPER_BACKGROUNDS = [
  { label: 'Branco Estúdio', value: '#F8FAFC' },
  { label: 'Papel Quente', value: '#FEFCE8' },
  { label: 'Azul Noite', value: '#0F172A' },
  { label: 'Transparente', value: 'transparent' },
];

interface ColorBrushSheetProps {
  open: boolean;
  onClose: () => void;
  color: string;
  onColorChange: (hex: string) => void;
  recentColors: string[];
  strokeSize: number;
  onStrokeSizeChange: (size: number) => void;
  isUltraFine?: boolean;
  ultraFineSize?: number;
  onUltraFineSizeChange?: (size: number) => void;
  opacity: number;
  onOpacityChange: (op: number) => void;
  backgroundColor: string;
  onBackgroundColorChange: (bg: string) => void;
}

export const ColorBrushSheet: React.FC<ColorBrushSheetProps> = ({
  open,
  onClose,
  color,
  onColorChange,
  recentColors,
  strokeSize,
  onStrokeSizeChange,
  isUltraFine = false,
  ultraFineSize = ULTRA_FINE_DEFAULT,
  onUltraFineSizeChange,
  opacity,
  onOpacityChange,
  backgroundColor,
  onBackgroundColorChange,
}) => {
  const [mixColorA, setMixColorA] = React.useState(color);
  const [mixColorB, setMixColorB] = React.useState('#FFFFFF');
  const [mixRatio, setMixRatio] = React.useState(50);
  const [hexInput, setHexInput] = React.useState(color.toUpperCase());
  const mixedColor = mixHexColors(mixColorA, mixColorB, mixRatio);

  React.useEffect(() => {
    setHexInput(color.toUpperCase());
  }, [color]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-[#111930] border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-5 space-y-5 max-h-[85vh] overflow-y-auto studio-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Cor, Traço e Papel
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Espessura */}
        {isUltraFine && onUltraFineSizeChange ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-300">Espessura ultrafina</span>
              <span className="font-mono-nums text-xs text-blue-600 dark:text-blue-400">
                {ultraFineSize.toFixed(1)} px
              </span>
            </div>
            <input
              type="range"
              min={ULTRA_FINE_MIN}
              max={ULTRA_FINE_MAX}
              step={ULTRA_FINE_STEP}
              value={ultraFineSize}
              onChange={(e) => onUltraFineSizeChange(Number(e.target.value))}
              className="w-full accent-blue-600 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="grid grid-cols-5 gap-2 pt-1">
              {ULTRA_FINE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onUltraFineSizeChange(preset)}
                  className={`min-h-[44px] rounded-xl border flex flex-col items-center justify-center gap-1 transition-colors ${
                    Math.abs(ultraFineSize - preset) < 0.05
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span
                    className="rounded-full bg-current"
                    style={{
                      width: `${Math.max(2, preset * 3)}px`,
                      height: `${Math.max(2, preset * 3)}px`,
                    }}
                  />
                  <span className="text-[10px] font-mono-nums">{preset.toFixed(1)}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-300">Espessura do traço</span>
              <span className="font-mono-nums text-xs text-blue-600 dark:text-blue-400">{strokeSize} px</span>
            </div>
            <input
              type="range"
              min={1}
              max={48}
              value={strokeSize}
              onChange={(e) => onStrokeSizeChange(Number(e.target.value))}
              className="w-full accent-blue-600 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="grid grid-cols-5 gap-2 pt-1">
              {[2, 6, 12, 22, 36].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onStrokeSizeChange(preset)}
                  className={`min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                    strokeSize === preset
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span
                    className="rounded-full bg-current"
                    style={{
                      width: `${Math.min(24, Math.max(4, preset * 0.7))}px`,
                      height: `${Math.min(24, Math.max(4, preset * 0.7))}px`,
                    }}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Opacidade */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-700 dark:text-slate-300">Opacidade</span>
            <span className="font-mono-nums text-xs text-blue-600 dark:text-blue-400">
              {Math.round(opacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={100}
            value={Math.round(opacity * 100)}
            onChange={(e) => onOpacityChange(Number(e.target.value) / 100)}
            className="w-full accent-blue-600 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
          />
        </div>

        {/* Cores */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Paleta Lazúli</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="text"
                aria-label="Código hexadecimal da cor"
                placeholder="#704020"
                maxLength={7}
                value={hexInput}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setHexInput(val);
                  const normalized = normalizeHexInput(val);
                  if (normalized && val.replace(/^#/, '').length === 6) {
                    onColorChange(normalized);
                  }
                }}
                onBlur={() => {
                  const normalized = normalizeHexInput(hexInput);
                  if (normalized) {
                    setHexInput(normalized);
                    onColorChange(normalized);
                  } else {
                    setHexInput(color.toUpperCase());
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const normalized = normalizeHexInput(hexInput);
                    if (normalized) {
                      setHexInput(normalized);
                      onColorChange(normalized);
                    }
                  }
                }}
                className="w-24 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 text-xs font-mono text-slate-900 dark:text-slate-100 uppercase outline-none focus:border-blue-500"
              />
              <label className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 cursor-pointer min-h-[44px] px-1">
                <span>Cor livre</span>
                <input
                  type="color"
                  value={normalizeHexInput(color) || '#000000'}
                  onChange={(e) => onColorChange(e.target.value.toUpperCase())}
                  className="w-8 h-8 rounded-lg border-0 bg-transparent cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="space-y-3">
            {PALETTE_FAMILIES.map((family) => (
              <div key={family.label} className="space-y-1.5">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {family.label}
                </p>
                <div className="grid grid-cols-7 gap-2">
                  {family.colors.map(({ hex, name }) => {
                    const active = color.toUpperCase() === hex.toUpperCase();
                    const isLight =
                      hex === '#FFFFFF' ||
                      hex === '#F59E0B' ||
                      hex === '#FFE0BD' ||
                      hex === '#FFCD94' ||
                      hex === '#EAC086' ||
                      hex === '#F7E7B4' ||
                      hex === '#EBCB8B' ||
                      hex === '#FFC2D1' ||
                      hex === '#CED4DA' ||
                      hex === '#F1F3F5';
                    return (
                      <button
                        key={`${family.label}-${hex}`}
                        type="button"
                        title={name ? `${name} (${hex})` : hex}
                        aria-label={name ? `Selecionar ${name} ${hex}` : `Selecionar cor ${hex}`}
                        onClick={() => onColorChange(hex)}
                        style={{ backgroundColor: hex }}
                        className={`min-h-[44px] rounded-xl border transition-transform active:scale-95 flex items-center justify-center ${
                          active
                            ? 'ring-2 ring-blue-500 ring-offset-2 ring-offset-white dark:ring-offset-[#111930] border-white/40'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {active && (
                          <Check className={`w-4 h-4 ${isLight ? 'text-slate-900' : 'text-white'}`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {recentColors.length > 0 && (
            <div className="pt-1">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">Cores recentes</p>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {recentColors.slice(0, 8).map((rc) => (
                  <button
                    key={rc}
                    type="button"
                    aria-label={`Cor recente ${rc}`}
                    onClick={() => onColorChange(rc)}
                    style={{ backgroundColor: rc }}
                    className="w-9 h-9 shrink-0 rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                ))}
              </div>
            </div>
          )}
        </div>


        {/* Misturador de cores */}
        <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Misturador de cores</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">Misture duas cores</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-xs text-slate-600 dark:text-slate-300">
              <input aria-label="Primeira cor da mistura" type="color" value={mixColorA} onChange={(e) => setMixColorA(e.target.value.toUpperCase())} className="w-10 h-10 rounded-lg bg-transparent border-0" />
              <span>Cor 1</span>
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-xs text-slate-600 dark:text-slate-300">
              <input aria-label="Segunda cor da mistura" type="color" value={mixColorB} onChange={(e) => setMixColorB(e.target.value.toUpperCase())} className="w-10 h-10 rounded-lg bg-transparent border-0" />
              <span>Cor 2</span>
            </label>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400"><span>Proporção da cor 2</span><span>{mixRatio}%</span></div>
            <input aria-label="Proporção da mistura" type="range" min={0} max={100} value={mixRatio} onChange={(e) => setMixRatio(Number(e.target.value))} className="w-full accent-blue-600" />
          </div>
          <div className="flex items-center gap-3">
            <span className="w-14 h-14 rounded-xl border border-slate-300 dark:border-slate-600 shrink-0" style={{ backgroundColor: mixedColor }} />
            <div className="min-w-0 flex-1"><p className="text-xs text-slate-500 dark:text-slate-400">Resultado</p><p className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-100">{mixedColor}</p></div>
            <button type="button" onClick={() => onColorChange(mixedColor)} className="min-h-[44px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white">Usar cor</button>
          </div>
        </div>

        {/* Fundo da Cena */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <span className="text-sm font-medium text-slate-700 dark:text-slate-300 block">
            Fundo da cena
          </span>
          <div className="grid grid-cols-2 gap-2">
            {PAPER_BACKGROUNDS.map((bg) => (
              <button
                key={bg.value}
                type="button"
                onClick={() => onBackgroundColorChange(bg.value)}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center gap-2.5 transition-colors ${
                  backgroundColor === bg.value
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-md border border-slate-300 dark:border-slate-600 shrink-0 ${
                    bg.value === 'transparent' ? 'canvas-checkerboard' : ''
                  }`}
                  style={bg.value !== 'transparent' ? { backgroundColor: bg.value } : undefined}
                />
                <span className="truncate">{bg.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

interface PreservationAndExportModalProps {
  open: boolean;
  onClose: () => void;
  project: StudioProject;
  currentFrameUrl: string;
  onChangeArtworkMode: (mode: ArtworkMode) => void;
  onExportPng: (includeBg: boolean) => void;
  onExportGif: () => void;
  onExportWebm: () => void;
  onExportMp4: () => void;
  canVideo: boolean;
  canMp4: boolean;
  exportingLabel: string | null;
  videoDownloadUrl: string | null;
  videoFilename: string | null;
  videoExportError: string | null;
  onDismissVideoStatus: () => void;
  exportSpeed: number;
  onExportSpeedChange: (speed: number) => void;
  onImportImageFile: (file: File) => void;
  availableCharacters: StudioProject[];
  onStampCharacter: (imageDataUrl: string) => void;
  onInsertRiggedTemplate: (templateId: string) => void;
  outOfBoundsFrameCount?: number;
  onFitOutOfBoundsElements?: () => void;
}

export const StudioActionsSheet: React.FC<PreservationAndExportModalProps> = ({
  open,
  onClose,
  project,
  onChangeArtworkMode,
  onExportPng,
  onExportGif,
  onExportWebm,
  onExportMp4,
  canVideo,
  canMp4,
  exportingLabel,
  videoDownloadUrl,
  videoFilename,
  videoExportError,
  onDismissVideoStatus,
  exportSpeed,
  onExportSpeedChange,
  onImportImageFile,
  availableCharacters,
  onStampCharacter,
  onInsertRiggedTemplate,
  outOfBoundsFrameCount = 0,
  onFitOutOfBoundsElements,
}) => {
  if (!open) return null;

  const isExportingVideo = Boolean(exportingLabel && (exportingLabel.includes('WebM') || exportingLabel.includes('MP4') || exportingLabel.includes('quadro')));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white dark:bg-[#111930] border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-5 space-y-5 max-h-[88vh] overflow-y-auto studio-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

        {(isExportingVideo || videoDownloadUrl || videoExportError) && (
          <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5" role="dialog" aria-modal="true" aria-live="polite">
            <div className="w-full max-w-sm rounded-2xl border border-blue-400/30 bg-white dark:bg-[#111930] p-5 shadow-2xl space-y-4">
              {isExportingVideo ? (
                <>
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 shrink-0 rounded-full border-4 border-blue-200 border-t-blue-600 animate-spin" />
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">Preparando seu vídeo</h3>
                      <p className="text-sm text-blue-600 dark:text-blue-300">{exportingLabel}</p>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Mantenha esta tela aberta enquanto os quadros são processados.</p>
                </>
              ) : videoDownloadUrl && videoFilename ? (
                <>
                  <div className="text-center space-y-1">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">Seu vídeo está pronto!</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400">Confira a prévia abaixo e toque para salvar no dispositivo.</p>
                  </div>
                  <video
                    src={videoDownloadUrl}
                    controls
                    autoPlay
                    loop
                    muted
                    playsInline
                    style={{ aspectRatio: `${project.width} / ${project.height}` }}
                    className="w-full max-h-56 mx-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 object-contain"
                  />
                  <a href={videoDownloadUrl} download={videoFilename} className="min-h-[54px] w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 text-base font-bold text-white flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/20">
                    <span aria-hidden="true">⬇</span>
                    Baixar vídeo ({videoFilename.toLowerCase().endsWith('.mp4') ? 'MP4' : 'WebM'})
                  </a>
                  <button type="button" onClick={() => { onDismissVideoStatus(); onClose(); }} className="w-full min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200">Fechar</button>
                </>
              ) : (
                <>
                  <div className="text-center space-y-2">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">Não foi possível gerar o vídeo</h3>
                    <p role="alert" className="text-sm leading-relaxed text-rose-600 dark:text-rose-300">{videoExportError}</p>
                  </div>
                  <button type="button" onClick={onDismissVideoStatus} className="w-full min-h-[48px] rounded-xl bg-blue-600 text-sm font-bold text-white">Entendi</button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Importar, Exportar e Preservação
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ações"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Importar Imagem & Personagens */}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Inserir no quadro atual
          </h4>
          <label className="w-full min-h-[48px] px-4 rounded-xl border border-dashed border-blue-400/50 bg-blue-50/50 dark:bg-blue-500/10 hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center justify-center gap-2.5 text-sm font-medium text-blue-700 dark:text-blue-300 cursor-pointer transition-colors">
            <Upload className="w-4 h-4" />
            <span>Importar imagem do dispositivo (PNG, JPG, SVG)</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onImportImageFile(file);
                  onClose();
                }
              }}
            />
          </label>

          <div className="space-y-3 rounded-xl border border-violet-400/30 bg-violet-50/70 dark:bg-violet-500/10 p-3">
            <div>
              <p className="text-sm font-semibold text-violet-800 dark:text-violet-200">Biblioteca ilustrada — prontos para animar</p>
              <p className="text-xs text-violet-700/80 dark:text-violet-200/70">Escolha uma miniatura para inserir o personagem completo. Cada peça entra em sua própria camada, com articulações e conexões preparadas.</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {RIGGED_CHARACTER_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => { onInsertRiggedTemplate(template.id); onClose(); }}
                  className="min-w-0 overflow-hidden rounded-xl border border-violet-200 dark:border-violet-400/20 bg-white dark:bg-[#0B1122] p-2 text-left hover:border-violet-500 hover:shadow-md transition-all focus:outline-none focus:ring-2 focus:ring-violet-500"
                >
                  <div className="h-32 rounded-lg bg-gradient-to-b from-violet-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center overflow-hidden">
                    <img src={getRiggedTemplatePreview(template)} alt={template.name} className="h-full w-full object-contain" />
                  </div>
                  <div className="pt-2">
                    <span className="text-[9px] uppercase tracking-wide font-bold text-violet-600 dark:text-violet-300">{template.category}</span>
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">{template.name}</p>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">{template.description}</p>
                    <span className="mt-2 inline-flex text-[10px] font-semibold text-violet-700 dark:text-violet-300">+ Inserir para animar</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {availableCharacters.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reutilizar personagem salvo neste quadro:
              </p>
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1 studio-scroll">
                {availableCharacters.map((char) => (
                  <button
                    key={char.id}
                    type="button"
                    onClick={() => {
                      if (char.thumbnailDataUrl) {
                        onStampCharacter(char.thumbnailDataUrl);
                        onClose();
                      }
                    }}
                    className="shrink-0 w-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1122] p-2 text-left hover:border-blue-500 transition-colors"
                  >
                    <div className="w-full h-14 rounded-lg bg-white/90 overflow-hidden mb-1.5 flex items-center justify-center">
                      {char.thumbnailDataUrl && (
                        <img
                          src={char.thumbnailDataUrl}
                          alt={char.title}
                          className="w-full h-full object-contain"
                        />
                      )}
                    </div>
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {char.title}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Exportação */}
        <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Exportar criação
          </h4>
          {exportingLabel && (
            <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">
              {exportingLabel}
            </p>
          )}
          {videoExportError && (
            <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {videoExportError}
            </p>
          )}
          {videoDownloadUrl && videoFilename && (
            <a
              href={videoDownloadUrl}
              download={videoFilename}
              className="min-h-[48px] w-full px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white flex items-center justify-center gap-2"
            >
              <span>Baixar vídeo {videoFilename.toLowerCase().endsWith('.mp4') ? 'MP4' : 'WebM'}</span>
            </a>
          )}
          {outOfBoundsFrameCount > 0 && onFitOutOfBoundsElements && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
              <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                <strong>{outOfBoundsFrameCount}</strong>{' '}
                {outOfBoundsFrameCount === 1
                  ? 'quadro tem imagem ampliada passando da borda do vídeo.'
                  : 'quadros têm imagens ampliadas passando da borda do vídeo.'}{' '}
                Você pode enquadrar tudo automaticamente para nada sair cortado.
              </p>
              <button
                type="button"
                onClick={onFitOutOfBoundsElements}
                className="min-h-[40px] w-full rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 transition-colors"
              >
                Ajustar enquadramento de todos os quadros
              </button>
            </div>
          )}
          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">Velocidade da exportação</span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">Deixe mais tempo para cada quadro aparecer.</span>
            </span>
            <select
              aria-label="Velocidade da exportação"
              value={exportSpeed}
              onChange={(event) => onExportSpeedChange(Number(event.target.value))}
              className="min-h-[40px] rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value={1}>Normal</option>
              <option value={2}>Lenta (2×)</option>
              <option value={5}>Bem lenta (5×)</option>
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onExportPng(true)}
              className="min-h-[46px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors text-left"
            >
              Exportar PNG (com fundo)
            </button>
            <button
              type="button"
              onClick={() => onExportPng(false)}
              className="min-h-[46px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors text-left"
            >
              Exportar PNG (transparente)
            </button>
            <button
              type="button"
              disabled={Boolean(exportingLabel)}
              onClick={onExportGif}
              className="min-h-[46px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-semibold text-white transition-colors text-left"
            >
              Exportar Animação GIF
            </button>
            {canMp4 && (
              <button
                type="button"
                disabled={Boolean(exportingLabel)}
                onClick={onExportMp4}
                className="min-h-[46px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-semibold text-white transition-colors text-left"
              >
                Exportar Vídeo MP4 (H.264 + AAC)
              </button>
            )}
            {canVideo && (
              <button
                type="button"
                disabled={Boolean(exportingLabel)}
                onClick={onExportWebm}
                className="min-h-[46px] px-4 rounded-xl border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 disabled:opacity-50 text-sm font-medium text-blue-700 dark:text-blue-300 transition-colors text-left sm:col-span-2"
              >
                Exportar Vídeo WebM
              </button>
            )}
          </div>
        </div>

        {/* Preservação do Desenho Original vs Modo IA Futuro */}
        <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Preservação do traço original
            </h4>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {project.originalPreserved ? 'Original protegido' : 'Modo assistido'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onChangeArtworkMode('original')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                project.artworkMode === 'original'
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                <Lock className="w-4 h-4 text-blue-500" />
                <span>Modo Original</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Preserva integralmente o seu desenho manual. Animação 100% livre, sem créditos ou alterações automáticas.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onChangeArtworkMode('ai-assisted')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                project.artworkMode === 'ai-assisted'
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <span>Aprimoramento Opcional</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {futureCreativeAssistant.isConnected()
                  ? 'Comparar original e versão articulada.'
                  : 'Arquitetura pronta para futura integração opcional de IA. Seu desenho original nunca é modificado sem autorização.'}
              </p>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
