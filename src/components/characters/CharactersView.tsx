import React, { useState } from 'react';
import { Copy, Plus, Trash2, Upload, UserCheck } from 'lucide-react';
import { StudioProject } from '../../types/studio';

interface CharactersViewProps {
  characters: StudioProject[];
  onCreateCharacter: (title: string, importedDataUrl?: string) => void;
  onOpenInStudio: (project: StudioProject) => void;
  onDuplicate: (project: StudioProject) => void;
  onRequestDelete: (project: StudioProject) => void;
  onUpdateProject: (project: StudioProject) => Promise<void>;
}

export const CharactersView: React.FC<CharactersViewProps> = ({
  characters,
  onCreateCharacter,
  onOpenInStudio,
  onDuplicate,
  onRequestDelete,
  onUpdateProject,
}) => {
  const [newName, setNewName] = useState('');
  const [selectedId, setSelectedId] = useState<string>(characters[0]?.id || '');
  const [newPartLabel, setNewPartLabel] = useState('');

  const selected = characters.find((c) => c.id === selectedId) || characters[0];

  const handleImportCharacterImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const cleanTitle = file.name.replace(/\.[^.]+$/, '') || 'Personagem Importado';
        onCreateCharacter(cleanTitle, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddPart = async () => {
    if (!selected || !newPartLabel.trim()) return;
    const existing = selected.characterData || {
      partsChecklist: ['Cabeça', 'Tronco', 'Braços', 'Pernas'],
      variants: [],
      defaultVariantId: '',
    };
    const updated: StudioProject = {
      ...selected,
      characterData: {
        ...existing,
        partsChecklist: [...existing.partsChecklist, newPartLabel.trim()],
      },
    };
    await onUpdateProject(updated);
    setNewPartLabel('');
  };

  const handleRemovePart = async (partIndex: number) => {
    if (!selected || !selected.characterData) return;
    const updated: StudioProject = {
      ...selected,
      characterData: {
        ...selected.characterData,
        partsChecklist: selected.characterData.partsChecklist.filter((_, idx) => idx !== partIndex),
      },
    };
    await onUpdateProject(updated);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            Meus Personagens
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Crie personagens do zero, desenhe expressões e poses em quadros separados e reutilize-os em suas cenas e séries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111930] hover:bg-slate-50 dark:hover:bg-slate-800/80 text-sm font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2 cursor-pointer transition-colors">
            <Upload className="w-4 h-4 text-blue-500" />
            <span>Importar desenho</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImportCharacterImage}
            />
          </label>
        </div>
      </div>

      {/* Quick Create Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const title = newName.trim() || `Personagem ${characters.length + 1}`;
          onCreateCharacter(title);
          setNewName('');
        }}
        className="flex flex-col sm:flex-row gap-2.5 bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800/90 rounded-2xl p-3"
      >
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Nome do novo personagem (ex: Luna, Guardiã Lazúli)"
          className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-blue-500"
        />
        <button
          type="submit"
          className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Desenhar personagem</span>
        </button>
      </form>

      {characters.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center space-y-2">
          <p className="text-base font-semibold text-slate-800 dark:text-slate-200">
            Nenhum personagem salvo ainda
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Crie seu primeiro personagem acima ou importe um desenho para organizar poses e expressões.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Character Grid */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {characters.map((char) => {
              const isSelected = selected?.id === char.id;
              const framesCount = char.scenes[0]?.frames.length || 1;
              return (
                <div
                  key={char.id}
                  className={`rounded-2xl border transition-colors overflow-hidden bg-white dark:bg-[#10182E] ${
                    isSelected
                      ? 'border-blue-500 ring-1 ring-blue-500/30'
                      : 'border-slate-200 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(char.id)}
                    className="w-full text-left"
                  >
                    <div className="aspect-[4/3] bg-slate-100 dark:bg-[#0B1122] overflow-hidden flex items-center justify-center p-3">
                      {char.thumbnailDataUrl ? (
                        <img
                          src={char.thumbnailDataUrl}
                          alt={char.title}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <UserCheck className="w-10 h-10 text-slate-400" />
                      )}
                    </div>
                    <div className="p-4 pb-2">
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                        {char.title}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {framesCount} {framesCount === 1 ? 'pose ou expressão' : 'poses e expressões'} ·{' '}
                        {char.artworkMode === 'original' ? 'Traço original' : 'Assistido'}
                      </p>
                    </div>
                  </button>
                  <div className="px-4 pb-3 pt-1 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenInStudio(char)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors"
                    >
                      Editar no Estúdio
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDuplicate(char)}
                        aria-label={`Duplicar ${char.title}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestDelete(char)}
                        aria-label={`Excluir ${char.title}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-500 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Character Detail & Anatomy/Variants Panel */}
          {selected && (
            <div className="lg:col-span-5 bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800/90 rounded-2xl p-5 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {selected.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Folha de expressões, poses e camadas do corpo
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenInStudio(selected)}
                  className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white shrink-0"
                >
                  Desenhar poses
                </button>
              </div>

              {/* Frames / Expressions Preview */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Poses e Expressões ({selected.scenes[0]?.frames.length || 0})
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(selected.scenes[0]?.frames || []).map((frm) => (
                    <button
                      key={frm.id}
                      type="button"
                      onClick={() => onOpenInStudio(selected)}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0A1022] p-2 hover:border-blue-500 transition-colors text-left"
                    >
                      <div className="aspect-square rounded-lg bg-white/90 overflow-hidden mb-1.5 flex items-center justify-center">
                        {frm.imageDataUrl && (
                          <img
                            src={frm.imageDataUrl}
                            alt={frm.name}
                            className="w-full h-full object-contain"
                          />
                        )}
                      </div>
                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate">
                        {frm.name}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Body Parts / Layers Checklist */}
              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Partes e elementos articuláveis
                </span>
                <div className="flex flex-wrap gap-2">
                  {(selected.characterData?.partsChecklist || ['Cabeça', 'Tronco', 'Braços', 'Pernas']).map(
                    (part, idx) => (
                      <div
                        key={`${part}-${idx}`}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300"
                      >
                        <span>{part}</span>
                        <button
                          type="button"
                          onClick={() => handleRemovePart(idx)}
                          aria-label={`Remover ${part}`}
                          className="text-slate-400 hover:text-rose-400 ml-1"
                        >
                          ×
                        </button>
                      </div>
                    )
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newPartLabel}
                    onChange={(e) => setNewPartLabel(e.target.value)}
                    placeholder="Adicionar parte (ex: Capa, Asas)"
                    className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddPart}
                    className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
                  >
                    Adicionar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
