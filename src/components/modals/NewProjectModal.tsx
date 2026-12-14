import React, { useState } from 'react';
import { X } from 'lucide-react';
import { ProjectCategory } from '../../types/studio';

interface NewProjectModalProps {
  open: boolean;
  defaultCategory?: ProjectCategory;
  onClose: () => void;
  onCreate: (opts: {
    title: string;
    category: ProjectCategory;
    width: number;
    height: number;
    fps: number;
  }) => void;
}

const FORMAT_PRESETS = [
  { label: 'Estúdio 4:3', desc: '800 × 600', width: 800, height: 600 },
  { label: 'Quadrado 1:1', desc: '640 × 640', width: 640, height: 640 },
  { label: 'Celular 9:16', desc: '540 × 960', width: 540, height: 960 },
  { label: 'Cinema 16:9', desc: '960 × 540', width: 960, height: 540 },
];

const CATEGORY_LABELS: { id: ProjectCategory; label: string }[] = [
  { id: 'animation', label: 'Animação 2D' },
  { id: 'drawing', label: 'Desenho Livre' },
  { id: 'character', label: 'Personagem' },
  { id: 'story', label: 'História / Série' },
];

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  open,
  defaultCategory = 'animation',
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ProjectCategory>(defaultCategory);
  const [formatIdx, setFormatIdx] = useState(0);
  const [fps, setFps] = useState(10);

  React.useEffect(() => {
    if (open) {
      setCategory(defaultCategory);
      setTitle('');
    }
  }, [open, defaultCategory]);

  if (!open) return null;

  const preset = FORMAT_PRESETS[formatIdx];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const fallbackName =
            category === 'drawing'
              ? 'Novo Desenho'
              : category === 'character'
              ? 'Novo Personagem'
              : category === 'story'
              ? 'Nova História'
              : 'Nova Animação';
          onCreate({
            title: title.trim() || fallbackName,
            category,
            width: preset.width,
            height: preset.height,
            fps,
          });
          onClose();
        }}
        className="w-full sm:max-w-md bg-white dark:bg-[#111930] border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-5 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Novo Projeto</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            Nome do projeto
          </label>
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Aventura no Céu Azul"
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
          />
        </div>

        <div className="space-y-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            Tipo de criação
          </span>
          <div className="grid grid-cols-2 gap-2">
            {CATEGORY_LABELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                  category === item.id
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {category !== 'story' && (
          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
              Formato da tela
            </span>
            <div className="grid grid-cols-2 gap-2">
              {FORMAT_PRESETS.map((fmt, idx) => (
                <button
                  key={fmt.label}
                  type="button"
                  onClick={() => setFormatIdx(idx)}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors ${
                    formatIdx === idx
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <p className="text-xs font-semibold">{fmt.label}</p>
                  <p className="text-[11px] font-mono-nums opacity-75">{fmt.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {category === 'animation' && (
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Velocidade inicial (FPS)
            </span>
            <select
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-xs font-mono-nums text-slate-900 dark:text-white"
            >
              {[6, 8, 10, 12, 16, 24].map((val) => (
                <option key={val} value={val}>
                  {val} FPS
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="submit"
          className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white transition-colors"
        >
          Criar e abrir no Estúdio
        </button>
      </form>
    </div>
  );
};
