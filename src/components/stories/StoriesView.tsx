import React, { useState } from 'react';
import { BookOpen, Film, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { StoryDialogueLine, StoryEpisode, StorySceneItem, StudioProject } from '../../types/studio';
import { createId } from '../../utils/canvasHelpers';

interface StoriesViewProps {
  stories: StudioProject[];
  characters: StudioProject[];
  onCreateStory: (title: string, logline: string) => void;
  onUpdateStory: (project: StudioProject) => Promise<void>;
  onRequestDelete: (project: StudioProject) => void;
  onOpenStoryCanvas: (project: StudioProject) => void;
}

export const StoriesView: React.FC<StoriesViewProps> = ({
  stories,
  characters,
  onCreateStory,
  onUpdateStory,
  onRequestDelete,
  onOpenStoryCanvas,
}) => {
  const [titleInput, setTitleInput] = useState('');
  const [loglineInput, setLoglineInput] = useState('');
  const [selectedStoryId, setSelectedStoryId] = useState<string>(stories[0]?.id || '');

  const [newEpTitle, setNewEpTitle] = useState('');
  const [newSceneTitle, setNewSceneTitle] = useState('');
  const [newSceneSetting, setNewSceneSetting] = useState('');
  const [activeEpisodeId, setActiveEpisodeId] = useState<string>('');
  const [dialogueSpeaker, setDialogueSpeaker] = useState('');
  const [dialogueLine, setDialogueLine] = useState('');

  const selectedStory = stories.find((s) => s.id === selectedStoryId) || stories[0];
  const seasons = selectedStory?.storyData?.seasons || [];
  const firstSeason = seasons[0];
  const episodes = firstSeason?.episodes || [];
  const activeEpisode: StoryEpisode | undefined =
    episodes.find((ep) => ep.id === activeEpisodeId) || episodes[0];

  const handleAddSeason = async () => {
    if (!selectedStory || !selectedStory.storyData) return;
    const nextNum = selectedStory.storyData.seasons.length + 1;
    const updated: StudioProject = {
      ...selectedStory,
      storyData: {
        ...selectedStory.storyData,
        seasons: [
          ...selectedStory.storyData.seasons,
          {
            id: createId('sea'),
            number: nextNum,
            title: `Temporada ${nextNum}`,
            episodes: [],
          },
        ],
      },
    };
    await onUpdateStory(updated);
  };

  const handleAddEpisode = async (seasonId: string) => {
    if (!selectedStory || !selectedStory.storyData) return;
    const epTitle = newEpTitle.trim() || `Episódio ${(firstSeason?.episodes.length || 0) + 1}`;
    const newEp: StoryEpisode = {
      id: createId('ep'),
      number: (firstSeason?.episodes.length || 0) + 1,
      title: epTitle,
      synopsis: '',
      scenes: [],
    };
    const updated: StudioProject = {
      ...selectedStory,
      storyData: {
        ...selectedStory.storyData,
        seasons: selectedStory.storyData.seasons.map((s) =>
          s.id === seasonId ? { ...s, episodes: [...s.episodes, newEp] } : s
        ),
      },
    };
    await onUpdateStory(updated);
    setNewEpTitle('');
    setActiveEpisodeId(newEp.id);
  };

  const handleAddSceneToEpisode = async (seasonId: string, episodeId: string) => {
    if (!selectedStory || !selectedStory.storyData) return;
    const sc: StorySceneItem = {
      id: createId('sscn'),
      title: newSceneTitle.trim() || 'Nova Cena',
      setting: newSceneSetting.trim() || 'Cenário Principal',
      summary: '',
      characterIds: [],
      dialogues: [],
    };
    const updated: StudioProject = {
      ...selectedStory,
      storyData: {
        ...selectedStory.storyData,
        seasons: selectedStory.storyData.seasons.map((s) =>
          s.id === seasonId
            ? {
                ...s,
                episodes: s.episodes.map((ep) =>
                  ep.id === episodeId ? { ...ep, scenes: [...ep.scenes, sc] } : ep
                ),
              }
            : s
        ),
      },
    };
    await onUpdateStory(updated);
    setNewSceneTitle('');
    setNewSceneSetting('');
  };

  const handleAddDialogue = async (seasonId: string, episodeId: string, sceneId: string) => {
    if (!selectedStory || !selectedStory.storyData || !dialogueLine.trim()) return;
    const line: StoryDialogueLine = {
      id: createId('dlg'),
      characterName: dialogueSpeaker.trim() || 'Narrador',
      line: dialogueLine.trim(),
    };
    const updated: StudioProject = {
      ...selectedStory,
      storyData: {
        ...selectedStory.storyData,
        seasons: selectedStory.storyData.seasons.map((s) =>
          s.id === seasonId
            ? {
                ...s,
                episodes: s.episodes.map((ep) =>
                  ep.id === episodeId
                    ? {
                        ...ep,
                        scenes: ep.scenes.map((sc) =>
                          sc.id === sceneId
                            ? { ...sc, dialogues: [...sc.dialogues, line] }
                            : sc
                        ),
                      }
                    : ep
                ),
              }
            : s
        ),
      },
    };
    await onUpdateStory(updated);
    setDialogueLine('');
  };

  const handleToggleRecurringCharacter = async (charId: string) => {
    if (!selectedStory || !selectedStory.storyData) return;
    const current = selectedStory.storyData.recurringCharacterIds;
    const next = current.includes(charId)
      ? current.filter((id) => id !== charId)
      : [...current, charId];
    await onUpdateStory({
      ...selectedStory,
      storyData: {
        ...selectedStory.storyData,
        recurringCharacterIds: next,
      },
    });
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          Histórias e Séries
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
          Organize universos narrativos completos com temporadas, episódios, cenários, diálogos e elenco recorrente.
        </p>
      </div>

      {/* Create New Story Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onCreateStory(
            titleInput.trim() || `Série Lazúli ${stories.length + 1}`,
            loglineInput.trim() || 'Uma nova aventura animada criada no Pixel Lazúli.'
          );
          setTitleInput('');
          setLoglineInput('');
        }}
        className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800/90 rounded-2xl p-3"
      >
        <input
          type="text"
          value={titleInput}
          onChange={(e) => setTitleInput(e.target.value)}
          placeholder="Título da história ou série"
          className="sm:col-span-4 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
        />
        <input
          type="text"
          value={loglineInput}
          onChange={(e) => setLoglineInput(e.target.value)}
          placeholder="Sinopse curta ou premissa"
          className="sm:col-span-5 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
        />
        <button
          type="submit"
          className="sm:col-span-3 min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Criar história</span>
        </button>
      </form>

      {stories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-blue-500 mx-auto" />
          <p className="text-base font-semibold text-slate-800 dark:text-slate-200">
            Nenhuma história criada ainda
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Comece criando sua primeira animação curta ou série com episódios acima.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Stories List */}
          <div className="lg:col-span-4 space-y-3">
            {stories.map((story) => {
              const active = selectedStory?.id === story.id;
              const epCount =
                story.storyData?.seasons.reduce((acc, s) => acc + s.episodes.length, 0) || 0;
              return (
                <div
                  key={story.id}
                  className={`rounded-2xl border p-4 bg-white dark:bg-[#10182E] transition-colors ${
                    active
                      ? 'border-blue-500 ring-1 ring-blue-500/30'
                      : 'border-slate-200 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedStoryId(story.id)}
                    className="w-full text-left"
                  >
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                      {story.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {story.storyData?.logline}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                      {story.storyData?.seasons.length || 1} temporada · {epCount} episódios
                    </p>
                  </button>
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenStoryCanvas(story)}
                      className="min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Abrir Storyboard</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestDelete(story)}
                      aria-label={`Excluir ${story.title}`}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Story Universe Editor */}
          {selectedStory && selectedStory.storyData && (
            <div className="lg:col-span-8 bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800/90 rounded-2xl p-5 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {selectedStory.title}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    {selectedStory.storyData.logline}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddSeason}
                  className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                >
                  + Temporada
                </button>
              </div>

              {/* Elenco Recorrente */}
              <div className="space-y-2.5">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Personagens recorrentes da série
                </span>
                {characters.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Crie personagens na aba Personagens para vinculá-los a esta história.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {characters.map((char) => {
                      const linked = selectedStory.storyData!.recurringCharacterIds.includes(char.id);
                      return (
                        <button
                          key={char.id}
                          type="button"
                          onClick={() => handleToggleRecurringCharacter(char.id)}
                          className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors ${
                            linked
                              ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {char.thumbnailDataUrl && (
                            <img
                              src={char.thumbnailDataUrl}
                              alt=""
                              className="w-5 h-5 rounded object-contain bg-white"
                            />
                          )}
                          <span>{char.title}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Temporada / Episódios */}
              {firstSeason && (
                <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {firstSeason.title}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {firstSeason.episodes.length} episódios
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newEpTitle}
                      onChange={(e) => setNewEpTitle(e.target.value)}
                      placeholder="Título do novo episódio"
                      className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddEpisode(firstSeason.id)}
                      className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      + Episódio
                    </button>
                  </div>

                  {episodes.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {episodes.map((ep) => (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => setActiveEpisodeId(ep.id)}
                          className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                            activeEpisode?.id === ep.id
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          Ep. {ep.number}: {ep.title}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeEpisode && (
                    <div className="space-y-4 bg-slate-50 dark:bg-[#0B1122] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={newSceneTitle}
                          onChange={(e) => setNewSceneTitle(e.target.value)}
                          placeholder="Nome da cena"
                          className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white outline-none"
                        />
                        <input
                          type="text"
                          value={newSceneSetting}
                          onChange={(e) => setNewSceneSetting(e.target.value)}
                          placeholder="Cenário (ex: Floresta Azul)"
                          className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddSceneToEpisode(firstSeason.id, activeEpisode.id)}
                          className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                        >
                          + Adicionar Cena
                        </button>
                      </div>

                      {activeEpisode.scenes.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Adicione cenas e diálogos para estruturar este episódio.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {activeEpisode.scenes.map((sc, sIdx) => (
                            <div
                              key={sc.id}
                              className="rounded-xl bg-white dark:bg-[#10182E] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                                    Cena {sIdx + 1}: {sc.title}
                                  </h4>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Cenário: {sc.setting}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onOpenStoryCanvas(selectedStory)}
                                  className="min-h-[36px] px-3 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 text-xs font-semibold hover:bg-blue-600/25"
                                >
                                  Animar cena
                                </button>
                              </div>

                              {/* Dialogues */}
                              {sc.dialogues.length > 0 && (
                                <div className="space-y-1.5 pl-3 border-l border-slate-200 dark:border-slate-700">
                                  {sc.dialogues.map((d) => (
                                    <p key={d.id} className="text-xs text-slate-700 dark:text-slate-300">
                                      <strong className="text-slate-900 dark:text-white">
                                        {d.characterName}:
                                      </strong>{' '}
                                      {d.line}
                                    </p>
                                  ))}
                                </div>
                              )}

                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  value={dialogueSpeaker}
                                  onChange={(e) => setDialogueSpeaker(e.target.value)}
                                  placeholder="Personagem"
                                  className="sm:w-36 min-h-[38px] px-3 rounded-lg bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white outline-none"
                                />
                                <input
                                  type="text"
                                  value={dialogueLine}
                                  onChange={(e) => setDialogueLine(e.target.value)}
                                  placeholder="Escrever fala ou ação..."
                                  className="flex-1 min-h-[38px] px-3 rounded-lg bg-slate-50 dark:bg-[#0A1022] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleAddDialogue(firstSeason.id, activeEpisode.id, sc.id)
                                  }
                                  className="min-h-[38px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center justify-center gap-1.5"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>Fala</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
