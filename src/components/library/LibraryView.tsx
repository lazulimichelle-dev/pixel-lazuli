import React from 'react';
import { Download, Monitor, Moon, Sun, Upload } from 'lucide-react';
import { StudioPreferences, StudioProject, ThemePreference } from '../../types/studio';
import { exportProjectsBackupJson } from '../../utils/exporters';
import { futureCreativeAssistant, futureSupabaseConfig } from '../../services/futureIntegrations';

interface LibraryViewProps {
  projects: StudioProject[];
  preferences: StudioPreferences;
  onUpdatePreferences: (patch: Partial<StudioPreferences>) => void;
  onImportBackup: (projects: StudioProject[]) => Promise<void>;
  onOpenProject: (project: StudioProject) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  projects,
  preferences,
  onUpdatePreferences,
  onImportBackup,
  onOpenProject,
}) => {
  const characters = projects.filter((p) => p.category === 'character');

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (Array.isArray(parsed.projects)) {
          await onImportBackup(parsed.projects);
        }
      } catch {
        // ignore malformed json
      }
    };
    reader.readAsText(file);
  };

  const themeOptions: { id: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dark', label: 'Escuro (Padrão)', icon: Moon },
    { id: 'light', label: 'Claro', icon: Sun },
    { id: 'system', label: 'Sistema', icon: Monitor },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          Biblioteca e Preferências do Estúdio
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
          Acesse seus personagens reutilizáveis, faça backup local dos projetos e ajuste a aparência do Pixel Lazúli.
        </p>
      </div>

      {/* Reusable Characters Library */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Recursos e Personagens Salvos
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {characters.length} disponíveis para reutilização
          </span>
        </div>

        {characters.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Personagens criados aparecem aqui para serem reutilizados em qualquer cena ou episódio.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {characters.map((char) => (
              <button
                key={char.id}
                type="button"
                onClick={() => onOpenProject(char)}
                className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10182E] p-3 text-left hover:border-blue-500 transition-colors"
              >
                <div className="aspect-square rounded-xl bg-slate-100 dark:bg-[#0B1122] overflow-hidden mb-2 flex items-center justify-center p-2">
                  {char.thumbnailDataUrl && (
                    <img
                      src={char.thumbnailDataUrl}
                      alt={char.title}
                      className="w-full h-full object-contain"
                    />
                  )}
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {char.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {char.scenes[0]?.frames.length || 1} quadros
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Theme & Local Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10182E] p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Aparência do Estúdio
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {themeOptions.map((opt) => {
              const Icon = opt.icon;
              const active = preferences.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdatePreferences({ theme: opt.id })}
                  className={`min-h-[48px] px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10182E] p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Backup Local e Segurança dos Projetos
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Todos os seus desenhos, personagens e animações são salvos localmente no navegador. Exporte uma cópia de segurança quando desejar.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => exportProjectsBackupJson(projects)}
              className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Exportar Backup (.json)</span>
            </button>
            <label className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer transition-colors">
              <Upload className="w-4 h-4 text-blue-500" />
              <span>Restaurar Backup</span>
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleImportJson}
              />
            </label>
          </div>
        </section>
      </div>

      {/* Honest Architecture Status for Future Integrations */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10182E] p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Expansões Futuras Preparadas
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              Sincronização em Nuvem (Supabase)
            </p>
            <p>
              {futureSupabaseConfig.isConfigured()
                ? 'Configuração detectada.'
                : 'Modo local ativo. Estrutura de repositório preparada para autenticação e armazenamento remoto futuro sem bloquear o uso gratuito offline.'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              Assistente Criativo com IA (Opcional)
            </p>
            <p>
              {futureCreativeAssistant.isConnected()
                ? 'Conectado.'
                : 'Desconectado nesta primeira etapa. Desenho e animação manual funcionam integralmente sem depender de IA ou créditos.'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
