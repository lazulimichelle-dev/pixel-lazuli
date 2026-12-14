import React, { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  Download,
  HardDrive,
  Monitor,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import { StudioPreferences, StudioProject, ThemePreference } from '../../types/studio';
import { exportProjectsBackupJson } from '../../utils/exporters';
import { futureCreativeAssistant, futureSupabaseConfig } from '../../services/futureIntegrations';
import { formatStorageBytes, getStorageOverview, StorageOverview } from '../../services/storage/storageOverview';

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
  const [storageOverview, setStorageOverview] = useState<StorageOverview | null>(null);
  const [refreshingStorage, setRefreshingStorage] = useState(true);

  const refreshStorage = useCallback(async () => {
    setRefreshingStorage(true);
    try {
      const overview = await getStorageOverview(projects);
      setStorageOverview(overview);
    } finally {
      setRefreshingStorage(false);
    }
  }, [projects]);

  useEffect(() => {
    void refreshStorage();
  }, [refreshStorage]);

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
      } finally {
        e.target.value = '';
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
          Biblioteca e Meu Espaço
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
          Organize suas criações, acompanhe onde seus arquivos estão guardados e faça cópias de segurança.
        </p>
      </div>

      {/* Creator space and honest storage status */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Meu Espaço</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Visão do armazenamento disponível nesta versão.</p>
          </div>
          <button
            type="button"
            onClick={() => void refreshStorage()}
            disabled={refreshingStorage}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshingStorage ? 'animate-spin' : ''}`} />
            Atualizar espaço
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          <article className="rounded-2xl border border-blue-200 dark:border-blue-500/30 bg-blue-50/70 dark:bg-blue-500/10 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-500/20 flex items-center justify-center">
                <HardDrive className="w-5 h-5 text-blue-700 dark:text-blue-300" />
              </div>
              <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">ATIVO</span>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Neste aparelho</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Projetos guardados neste navegador, usando IndexedDB.</p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-blue-200/70 dark:border-blue-400/20">
              <div>
                <p className="text-lg font-bold text-slate-900 dark:text-white">{storageOverview?.projectCount ?? projects.length}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">projetos</p>
              </div>
              <div>
                <p className="text-lg font-bold text-slate-900 dark:text-white">{formatStorageBytes(storageOverview?.projectBytes ?? null)}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">tamanho estimado</p>
              </div>
            </div>
          </article>

          <article className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10182E] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                <Cloud className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </div>
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-300">NÃO CONECTADA</span>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Minha nuvem pessoal</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Google Drive e outros serviços poderão guardar seus projetos na sua própria conta.</p>
            </div>
            <p className="pt-2 border-t border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400">
              Conexão segura por autorização oficial ainda será implementada. Nenhuma conta está conectada.
            </p>
          </article>

          <article className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10182E] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-xl bg-violet-100 dark:bg-violet-500/15 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-violet-700 dark:text-violet-300" />
              </div>
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-300">PLANEJADA</span>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Nuvem Pixel Lazúli</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Sincronização entre aparelhos e armazenamento privado da conta.</p>
            </div>
            <p className="pt-2 border-t border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400">
              Depende de uma infraestrutura exclusiva do Pixel Lazúli. Não está ativa nesta versão.
            </p>
          </article>
        </div>

        {storageOverview?.originUsageBytes !== null && storageOverview?.originUsageBytes !== undefined && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Uso estimado deste site no navegador</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Inclui dados do Pixel Lazúli e outros dados deste mesmo site; não é uma medição exclusiva dos projetos.</p>
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">{formatStorageBytes(storageOverview.originUsageBytes)} <span className="text-slate-400 font-normal">/ {formatStorageBytes(storageOverview.originQuotaBytes)}</span></p>
          </div>
        )}
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Importante: os projetos locais podem ser apagados se os dados do navegador forem limpos ou se o aparelho for perdido. Exporte backups regularmente. A estimativa de tamanho dos projetos é aproximada.
        </p>
      </section>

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

      {/* Honest architecture status */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10182E] p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Conexões e publicações
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-200">Nuvem e sincronização</p>
            <p>
              {futureSupabaseConfig.isConfigured()
                ? 'Variáveis de configuração detectadas. A sincronização ainda precisa de autenticação, políticas de acesso e armazenamento exclusivos.'
                : 'Modo local ativo. A integração remota será configurada somente em uma infraestrutura própria do Pixel Lazúli.'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-200">Galeria pública e Lazúli Market</p>
            <p>O catálogo atual é demonstrativo. Publicação de criações de usuários, licenças e vendas ainda não estão ativadas.</p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-200">Assistente Criativo com IA</p>
            <p>
              {futureCreativeAssistant.isConnected()
                ? 'Conectado.'
                : 'Desconectado nesta versão. Desenho e animação manual continuam independentes de IA e créditos.'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-200">Privacidade</p>
            <p>Arquivos privados não serão publicados sem uma ação clara de autorização do criador.</p>
          </div>
        </div>
      </section>
    </div>
  );
};
