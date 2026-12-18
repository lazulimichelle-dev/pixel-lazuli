import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Brush,
  Copy,
  Film,
  FolderOpen,
  Home,
  Palette,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  AppSection,
  ProjectCategory,
  StudioPreferences,
  StudioProject,
} from './types/studio';
import {
  deleteProjectById,
  duplicateProject,
  ensureStarterProjects,
  claimLegacyProjects,
  listAllProjects,
  loadPreferences,
  savePreferences,
  saveProject,
} from './services/storage/localDatabase';
import { createBlankDataUrl, createId, generateThumbnailDataUrl } from './utils/canvasHelpers';
import { StudioWorkspace } from './components/studio/StudioWorkspace';
import { CharactersView } from './components/characters/CharactersView';
import { StoriesView } from './components/stories/StoriesView';
import { LibraryView } from './components/library/LibraryView';
import { MarketplaceView } from './components/marketplace/MarketplaceView';
import { NewProjectModal } from './components/modals/NewProjectModal';
import { AccountPanel } from './components/auth/AccountPanel';
import { supabase } from './lib/supabase';
import { InstallAppButton } from './components/InstallAppButton';

type FilterTab = 'all' | ProjectCategory;

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'animation', label: 'Animações' },
  { id: 'drawing', label: 'Desenhos' },
  { id: 'character', label: 'Personagens' },
  { id: 'story', label: 'Histórias' },
];

function formatCategoryLabel(cat: ProjectCategory): string {
  switch (cat) {
    case 'animation':
      return 'Animação 2D';
    case 'drawing':
      return 'Desenho';
    case 'character':
      return 'Personagem';
    case 'story':
      return 'História';
  }
}

function formatRelativeDate(ts: number): string {
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Agora mesmo';
  if (diffMin < 60) return `Há ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Há ${diffHr} h`;
  return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export default function App() {
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [preferences, setPreferences] = useState<StudioPreferences>(() => loadPreferences(null));

  const [section, setSection] = useState<AppSection>('home');
  const [activeStudioProjectId, setActiveStudioProjectId] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newModalCategory, setNewModalCategory] = useState<ProjectCategory>('animation');
  const [deleteTarget, setDeleteTarget] = useState<StudioProject | null>(null);

  // Sync Dark / Light / System theme
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const prefersDark =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark =
        preferences.theme === 'dark' || (preferences.theme === 'system' && prefersDark);
      root.classList.toggle('dark', isDark);
    };
    applyTheme();
    if (preferences.theme === 'system' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
  }, [preferences.theme]);

  // Resolve the signed-in account before reading any local project data.
  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let mounted = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setUserId(session?.user.id ?? null);
        setAuthReady(true);
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setUserId(data.session?.user.id ?? null);
        setAuthReady(true);
      }
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Each account reads only its own IndexedDB partition. Clear the previous view before switching.
  useEffect(() => {
    if (!authReady) return;
    let mounted = true;
    setProjects([]);
    setLoading(true);
    setActiveStudioProjectId(null);
    setSection('home');
    setPreferences(loadPreferences(userId));
    ensureStarterProjects(userId)
      .then((loaded) => {
        if (mounted) {
          setProjects(loaded);
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [authReady, userId]);

  const handleUpdatePreferences = useCallback((patch: Partial<StudioPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next, userId);
      return next;
    });
  }, [userId]);

  const handleSaveProject = useCallback(async (updated: StudioProject) => {
    const saved = await saveProject(updated, userId);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === saved.id);
      const next = exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      return [...next].sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, [userId]);

  const handleCreateProject = useCallback(
    async (opts: {
      title: string;
      category: ProjectCategory;
      width: number;
      height: number;
      fps: number;
      initialImageUrl?: string;
      initialElements?: Array<{ title: string; imageDataUrl: string; kind: 'character' | 'background' }>;
      logline?: string;
    }) => {
      const now = Date.now();
      const firstFrameUrl = createBlankDataUrl(opts.width, opts.height);
      const thumb = await generateThumbnailDataUrl(
        {
          id: 'thumbnail',
          name: 'Thumbnail',
          durationMultiplier: 1,
          imageDataUrl: opts.initialImageUrl || firstFrameUrl,
        },
        opts.width,
        opts.height,
        '#F8FAFC'
      );

      const project: StudioProject = {
        id: createId('proj'),
        title: opts.title,
        category: opts.category,
        width: opts.width,
        height: opts.height,
        fps: opts.fps,
        artworkMode: 'original',
        originalPreserved: true,
        thumbnailDataUrl: thumb,
        scenes: [
          {
            id: createId('scn'),
            title: opts.category === 'character' ? 'Folha de Personagem' : 'Cena 1',
            backgroundColor: '#F8FAFC',
            frames: [
              {
                id: createId('frm'),
                name: opts.category === 'character' ? 'Pose Padrão' : 'Quadro 1',
                durationMultiplier: 1,
                imageDataUrl: firstFrameUrl,
                ...((opts.initialElements?.length || opts.initialImageUrl)
                  ? {
                      elements: opts.initialElements?.length
                        ? [
                            ...opts.initialElements.filter((item) => item.kind === 'background').map((item, index) => ({
                              id: createId('elm'),
                              name: item.title,
                              kind: 'background' as const,
                              imageDataUrl: item.imageDataUrl,
                              x: 0,
                              y: 0,
                              width: opts.width,
                              height: opts.height,
                              rotation: 0,
                              opacity: index === 0 ? 1 : 0.72,
                              visible: true,
                              locked: false,
                            })),
                            ...opts.initialElements.filter((item) => item.kind === 'character').map((item, index, all) => {
                              const size = Math.min(190, Math.round(opts.height * 0.52));
                              const gap = opts.width / (all.length + 1);
                              return {
                                id: createId('elm'),
                                name: item.title,
                                kind: 'character' as const,
                                imageDataUrl: item.imageDataUrl,
                                x: Math.round(gap * (index + 1) - size / 2),
                                y: Math.round(opts.height * 0.48 - size / 2),
                                width: size,
                                height: size,
                                rotation: 0,
                                opacity: 1,
                                visible: true,
                                locked: false,
                              };
                            }),
                          ]
                        : [{
                            id: createId('elm'),
                            name: opts.title,
                            kind: opts.category === 'character' ? 'character' as const : 'background' as const,
                            imageDataUrl: opts.initialImageUrl || '',
                            x: opts.category === 'character' ? Math.round((opts.width - Math.min(opts.width * 0.7, opts.height * 0.7)) / 2) : 0,
                            y: opts.category === 'character' ? Math.round((opts.height - Math.min(opts.width * 0.7, opts.height * 0.7)) / 2) : 0,
                            width: opts.category === 'character' ? Math.min(opts.width * 0.7, opts.height * 0.7) : opts.width,
                            height: opts.category === 'character' ? Math.min(opts.width * 0.7, opts.height * 0.7) : opts.height,
                            rotation: 0,
                            opacity: 1,
                            visible: true,
                            locked: false,
                          }],
                    }
                  : {}),
              },
            ],
          },
        ],
        ...(opts.category === 'character'
          ? {
              characterData: {
                partsChecklist: ['Cabeça', 'Tronco', 'Braços', 'Pernas', 'Expressões'],
                defaultVariantId: '',
                variants: [],
              },
            }
          : {}),
        ...(opts.category === 'story'
          ? {
              storyData: {
                logline: opts.logline || 'Uma nova série criada no Pixel Lazúli.',
                worldNotes: '',
                recurringCharacterIds: [],
                seasons: [
                  {
                    id: createId('sea'),
                    number: 1,
                    title: 'Temporada 1',
                    episodes: [
                      {
                        id: createId('ep'),
                        number: 1,
                        title: 'Episódio Piloto',
                        synopsis: '',
                        scenes: [],
                      },
                    ],
                  },
                ],
              },
            }
          : {}),
        createdAt: now,
        updatedAt: now,
      };

      const saved = await saveProject(project, userId);
      setProjects((prev) => [saved, ...prev]);

      if (opts.category === 'story') {
        setSection('stories');
      } else {
        setActiveStudioProjectId(saved.id);
        setSection('studio');
      }
    },
    [userId]
  );

  const handleDuplicate = useCallback(async (proj: StudioProject) => {
    const copy = await duplicateProject(proj, userId);
    setProjects((prev) => [copy, ...prev]);
  }, [userId]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    await deleteProjectById(deleteTarget.id, userId);
    setProjects((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    if (activeStudioProjectId === deleteTarget.id) {
      setActiveStudioProjectId(null);
      setSection('home');
    }
    setDeleteTarget(null);
  }, [deleteTarget, activeStudioProjectId, userId]);

  const handleImportBackup = useCallback(async (importedProjects: StudioProject[]) => {
    for (const proj of importedProjects) {
      if (proj && proj.id && proj.title && Array.isArray(proj.scenes)) {
        await saveProject(proj, userId);
      }
    }
    const refreshed = await listAllProjects(userId);
    setProjects(refreshed);
  }, [userId]);

  const handleImportLegacy = useCallback(async (targetUserId: string) => {
    const count = await claimLegacyProjects(targetUserId);
    if (targetUserId === userId) {
      const refreshed = await listAllProjects(targetUserId);
      setProjects(refreshed);
    }
    return count;
  }, [userId]);

  const openProjectInStudio = useCallback((proj: StudioProject) => {
    setActiveStudioProjectId(proj.id);
    setSection('studio');
  }, []);

  const characters = useMemo(
    () => projects.filter((p) => p.category === 'character'),
    [projects]
  );
  const stories = useMemo(
    () => projects.filter((p) => p.category === 'story'),
    [projects]
  );

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      const matchesTab = filterTab === 'all' || p.category === filterTab;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery = !q || p.title.toLowerCase().includes(q);
      return matchesTab && matchesQuery;
    });
  }, [projects, filterTab, searchQuery]);

  const activeStudioProject = useMemo(
    () => projects.find((p) => p.id === activeStudioProjectId) || null,
    [projects, activeStudioProjectId]
  );

  // Fullscreen Studio Canvas View
  if (section === 'studio' && activeStudioProject) {
    return (
      <StudioWorkspace
        project={activeStudioProject}
        preferences={preferences}
        availableCharacters={characters}
        onSaveProject={handleSaveProject}
        onUpdatePreferences={handleUpdatePreferences}
        onExitStudio={() => setSection('home')}
      />
    );
  }

  return (
    <div className="pl-app-shell min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#070B16] dark:text-slate-100 pb-20 md:pb-8 transition-colors">
      {/* Top Bar Contract: Brand wordmark — 4 nav links — 1 primary CTA */}
      <header className="pl-topbar sticky top-0 z-30 h-14 bg-white/90 dark:bg-[#0D1426]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#263653]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="font-display text-lg sm:text-xl font-bold tracking-tight text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <span className="pl-logo-mark w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white text-xs font-bold shadow-sm">
              PL
            </span>
            <span className="pl-brand-name text-slate-900 dark:text-white">Pixel Lazúli</span>
          </button>

          <nav className="pl-desktop-nav hidden md:flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
            <button
              type="button"
              onClick={() => setSection('home')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                section === 'home'
                  ? 'border-blue-500 text-slate-900 dark:text-white'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Início
            </button>
            <button
              type="button"
              onClick={() => setSection('characters')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                section === 'characters'
                  ? 'border-blue-500 text-slate-900 dark:text-white'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Personagens
            </button>
            <button
              type="button"
              onClick={() => setSection('stories')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                section === 'stories'
                  ? 'border-blue-500 text-slate-900 dark:text-white'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Histórias
            </button>
            <button
              type="button"
              onClick={() => setSection('library')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                section === 'library'
                  ? 'border-blue-500 text-slate-900 dark:text-white'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Biblioteca
            </button>
            <button
              type="button"
              onClick={() => setSection('marketplace')}
              className={`whitespace-nowrap shrink-0 py-2 px-3 rounded-full border-b-2 transition-all ${section === 'marketplace' ? 'border-blue-400 bg-blue-500/10 text-white shadow-[0_0_22px_rgba(59,130,246,0.16)]' : 'border-transparent text-slate-400 hover:text-white hover:bg-white/5'}`}
            >Lazúli Market</button>
          </nav>

          <AccountPanel projects={projects} onRestore={handleImportBackup} onImportLegacy={handleImportLegacy} />
          <button
            type="button"
            onClick={() => {
              setNewModalCategory('animation');
              setNewModalOpen(true);
            }}
            className="pl-primary-cta min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:brightness-110 active:scale-[0.98] shadow-lg shadow-blue-950/30 text-xs sm:text-sm font-semibold text-white flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Projeto</span>
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {section === 'home' && (
          <div className="space-y-10">
            {/* Studio Launchpad Hero */}
            <section className="pl-hero rounded-3xl bg-gradient-to-br from-[#0F1B3D] via-[#132048] to-[#1B1A4A] border border-blue-500/25 p-5 sm:p-8 text-white shadow-xl">
              <div className="max-w-2xl space-y-3">
                <h1 className="pl-hero-title text-2xl sm:text-4xl font-bold tracking-tight text-balance">
                  Desenhe, anime quadro a quadro e dê vida às suas histórias
                </h1>
                <p className="text-sm sm:text-base text-blue-100/80 leading-relaxed">
                  Um estúdio acessível para celular e computador. Seus desenhos manuais são preservados integralmente, com animação gratuita quadro a quadro.
                </p>
                <div className="pt-2">
                  <InstallAppButton />
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setNewModalCategory('drawing');
                    setNewModalOpen(true);
                  }}
                  className="pl-shortcut min-h-[68px] p-3.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-left flex items-center gap-3 transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-sky-500/25 text-sky-300 flex items-center justify-center shrink-0">
                    <Brush className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">Novo Desenho</p>
                    <p className="text-xs text-blue-100/70 truncate">Tela livre e pincéis</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setNewModalCategory('animation');
                    setNewModalOpen(true);
                  }}
                  className="pl-shortcut pl-shortcut-primary min-h-[68px] p-3.5 rounded-2xl bg-blue-600 hover:bg-blue-500 border border-blue-400/40 text-left flex items-center gap-3 transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-white/20 text-white flex items-center justify-center shrink-0">
                    <Film className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">Nova Animação</p>
                    <p className="text-xs text-blue-100 truncate">Linha do tempo 2D</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSection('characters')}
                  className="pl-shortcut min-h-[68px] p-3.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-left flex items-center gap-3 transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-indigo-500/25 text-indigo-300 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">Personagens</p>
                    <p className="text-xs text-blue-100/70 truncate">Poses e expressões</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSection('stories')}
                  className="pl-shortcut min-h-[68px] p-3.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-left flex items-center gap-3 transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl bg-violet-500/25 text-violet-300 flex items-center justify-center shrink-0">
                    <BookOpen className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">Histórias</p>
                    <p className="text-xs text-blue-100/70 truncate">Séries e episódios</p>
                  </div>
                </button>
              </div>
            </section>

            {/* Projects & Creations Hub */}
            <section className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-[#10182E] rounded-xl overflow-x-auto studio-scroll">
                  {FILTER_TABS.map((tab) => {
                    const active = filterTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilterTab(tab.id)}
                        className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full md:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar projeto..."
                    className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {loading ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  Carregando seus projetos do estúdio...
                </div>
              ) : filteredProjects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center space-y-3">
                  <Palette className="w-8 h-8 text-blue-500 mx-auto" />
                  <p className="text-base font-semibold text-slate-800 dark:text-slate-200">
                    Nenhum projeto encontrado nesta categoria
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setNewModalCategory(filterTab === 'all' ? 'animation' : filterTab);
                      setNewModalOpen(true);
                    }}
                    className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Criar agora</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {filteredProjects.map((proj) => {
                    const frameTotal = proj.scenes.reduce((acc, s) => acc + s.frames.length, 0);
                    return (
                      <article
                        key={proj.id}
                        className="pl-project-card group rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10182E] overflow-hidden flex flex-col transition-colors hover:border-blue-500/60"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            proj.category === 'story'
                              ? setSection('stories')
                              : openProjectInStudio(proj)
                          }
                          className="w-full text-left flex-1 flex flex-col"
                        >
                          <div className="pl-project-thumb aspect-[4/3] w-full bg-slate-100 dark:bg-[#0B1122] overflow-hidden flex items-center justify-center p-3">
                            {proj.thumbnailDataUrl ? (
                              <img
                                src={proj.thumbnailDataUrl}
                                alt={proj.title}
                                className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <Sparkles className="w-8 h-8 text-blue-400" />
                            )}
                          </div>

                          <div className="p-4 pb-2 space-y-1">
                            <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                              {proj.title}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {formatCategoryLabel(proj.category)} · {frameTotal}{' '}
                              {frameTotal === 1 ? 'quadro' : 'quadros'} ·{' '}
                              {formatRelativeDate(proj.updatedAt)}
                            </p>
                          </div>
                        </button>

                        <div className="px-4 pb-3 pt-2 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/80">
                          <button
                            type="button"
                            onClick={() =>
                              proj.category === 'story'
                                ? setSection('stories')
                                : openProjectInStudio(proj)
                            }
                            className="min-h-[40px] px-3.5 rounded-xl bg-blue-600/10 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white text-xs font-semibold transition-colors"
                          >
                            Abrir
                          </button>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDuplicate(proj)}
                              title="Duplicar projeto"
                              aria-label={`Duplicar ${proj.title}`}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(proj)}
                              title="Excluir projeto"
                              aria-label={`Excluir ${proj.title}`}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-500 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {section === 'characters' && (
          <CharactersView
            characters={characters}
            onCreateCharacter={(title, importedDataUrl) =>
              handleCreateProject({
                title,
                category: 'character',
                width: 640,
                height: 640,
                fps: 8,
                initialImageUrl: importedDataUrl,
              })
            }
            onOpenInStudio={openProjectInStudio}
            onDuplicate={handleDuplicate}
            onRequestDelete={setDeleteTarget}
            onUpdateProject={handleSaveProject}
          />
        )}

        {section === 'stories' && (
          <StoriesView
            stories={stories}
            characters={characters}
            onCreateStory={(title, logline) =>
              handleCreateProject({
                title,
                category: 'story',
                width: 800,
                height: 600,
                fps: 10,
                logline,
              })
            }
            onUpdateStory={handleSaveProject}
            onRequestDelete={setDeleteTarget}
            onOpenStoryCanvas={openProjectInStudio}
          />
        )}

        {section === 'marketplace' && (
          <MarketplaceView
            onCreateComposition={(items) => {
              const names = items.map((item) => item.title);
              void handleCreateProject({
                title: 'Minha animação - ' + names.slice(0, 3).join(', ') + (names.length > 3 ? ' +' + (names.length - 3) : ''),
                category: 'animation',
                width: 640,
                height: 420,
                fps: 8,
                initialElements: items,
                initialImageUrl: items.find((item) => item.kind === 'background')?.imageDataUrl || items[0]?.imageDataUrl,
              });
            }}
          />
        )}

        {section === 'library' && (
          <LibraryView
            projects={projects}
            preferences={preferences}
            onUpdatePreferences={handleUpdatePreferences}
            onImportBackup={handleImportBackup}
            onOpenProject={openProjectInStudio}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone) */}
      <nav
        aria-label="Navegação principal"
        className="pl-bottom-nav md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 dark:bg-[#0B1124]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {[
          { id: 'home' as AppSection, label: 'Início', icon: Home },
          { id: 'characters' as AppSection, label: 'Personagens', icon: Users },
          { id: 'stories' as AppSection, label: 'Histórias', icon: BookOpen },
          { id: 'library' as AppSection, label: 'Biblioteca', icon: FolderOpen },
          { id: 'marketplace' as AppSection, label: 'Market', icon: ShoppingBag },
        ].map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`pl-bottom-nav-item min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] sm:text-[11px] font-semibold tracking-tight leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* New Project Modal */}
      <NewProjectModal
        open={newModalOpen}
        defaultCategory={newModalCategory}
        onClose={() => setNewModalOpen(false)}
        onCreate={(opts) => {
          void handleCreateProject(opts);
        }}
      />

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#111930] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Excluir "{deleteTarget.title}"?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Esta ação remove permanentemente o projeto e todos os seus quadros salvos localmente.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold text-white"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
