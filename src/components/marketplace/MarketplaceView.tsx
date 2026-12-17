import React, { useMemo, useState } from 'react';
import { OfficialGallery } from './OfficialGallery';
import { Bookmark, Check, Filter, Search, ShoppingBag, Sparkles, Users, X } from 'lucide-react';

type MarketCategory = 'Todos' | 'Personagens' | 'Cenários' | 'Objetos' | 'Movimentos';
type MarketItem = {
  id: string;
  name: string;
  creator: string;
  category: Exclude<MarketCategory, 'Todos'>;
  description: string;
  tag: string;
  color: string;
  emoji: string;
  usable: boolean;
};

const ITEMS: MarketItem[] = [
  { id: 'lapis-aprendiz', name: 'Lápis, o Aprendiz', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Personagem em arte SVG inserido como elemento independente. Pode mover, redimensionar e girar; as partes internas ainda não são camadas separadas.', tag: 'Gratuito', color: 'from-blue-500 to-indigo-800', emoji: '💧', usable: true },
  { id: 'nina-estrela', name: 'Nina Estrela', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Personagem em arte SVG como elemento independente, pronto para compor sua cena.', tag: 'Gratuito', color: 'from-fuchsia-500 to-violet-800', emoji: '⭐', usable: true },
  { id: 'robo-tico', name: 'Tico Robô', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Um pequeno robô companheiro para suas histórias.', tag: 'Gratuito', color: 'from-cyan-500 to-slate-800', emoji: '🤖', usable: true },
  { id: 'luna-raposa', name: 'Luna Raposa', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Uma raposinha curiosa para aventuras na floresta.', tag: 'Gratuito', color: 'from-orange-400 to-rose-700', emoji: '🦊', usable: true },
  { id: 'astro-nino', name: 'Astro Nino', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Pequeno explorador espacial com grandes sonhos.', tag: 'Gratuito', color: 'from-indigo-500 to-slate-950', emoji: '👨‍🚀', usable: true },
  { id: 'pipo-dragao', name: 'Pipo Dragão', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Dragãozinho amigável que adora fazer amigos.', tag: 'Gratuito', color: 'from-emerald-400 to-teal-900', emoji: '🐉', usable: true },
  { id: 'mimi-gatinha', name: 'Mimi Gatinha', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Uma gatinha artista para cenas divertidas.', tag: 'Gratuito', color: 'from-pink-400 to-violet-800', emoji: '🐱', usable: true },
  { id: 'floresta-magica', name: 'Floresta Encantada', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Bosque colorido com árvores, colinas e céu suave. Abra como base de um novo projeto.', tag: 'Gratuito', color: 'from-emerald-500 to-teal-900', emoji: '🌳', usable: true },
  { id: 'cidade-lazuli', name: 'Cidade das Nuvens', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Cidade fantástica com prédios, janelas e céu azul.', tag: 'Gratuito', color: 'from-sky-500 to-indigo-900', emoji: '🏙️', usable: true },
  { id: 'fundo-submarino', name: 'Reino Submarino', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Fundo oceânico com corais, bolhas e vida marinha.', tag: 'Gratuito', color: 'from-cyan-500 to-blue-950', emoji: '🐠', usable: true },
  { id: 'vale-doces', name: 'Vale dos Doces', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Um mundo alegre de montanhas coloridas e doces gigantes.', tag: 'Gratuito', color: 'from-pink-400 to-purple-800', emoji: '🍭', usable: true },
  { id: 'espaco-estrelado', name: 'Espaço Estrelado', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Céu espacial com planetas e estrelas para aventuras.', tag: 'Gratuito', color: 'from-violet-700 to-slate-950', emoji: '🪐', usable: true },
  { id: 'praia-tropical', name: 'Praia Tropical', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Areia, mar, coqueiros e um sol brilhante.', tag: 'Gratuito', color: 'from-amber-300 to-cyan-700', emoji: '🏝️', usable: true },
  { id: 'kit-estrelas', name: 'Kit de Estrelas', creator: 'Pixel Lazúli', category: 'Objetos', description: 'Elementos decorativos demonstrativos.', tag: 'Prévia', color: 'from-amber-400 to-orange-700', emoji: '✨', usable: false },
  { id: 'passo-a-passo', name: 'Ciclo de caminhada', creator: 'Pixel Lazúli', category: 'Movimentos', description: 'Referência de movimento. Presets de animação serão disponibilizados em uma etapa futura.', tag: 'Em breve', color: 'from-violet-500 to-blue-900', emoji: '🚶', usable: false },
];

const CATEGORIES: MarketCategory[] = ['Todos', 'Personagens', 'Cenários', 'Objetos', 'Movimentos'];
const SAVED_KEY = 'pixel_lazuli_market_saved_v1';

function makeCharacterSvg(item: MarketItem): string {
  if (item.category === 'Cenários') {
    const scenes: Record<string, string> = {
      'floresta-magica': '<rect width="640" height="420" fill="#BFE8FF"/><circle cx="510" cy="75" r="42" fill="#FFE28A"/><path d="M0 250 Q150 120 300 245 T640 220 V420 H0Z" fill="#7BCB87"/><path d="M0 310 Q180 220 360 315 T640 280 V420 H0Z" fill="#3D9B68"/><g fill="#23734D"><path d="M70 310 L115 90 L160 310Z"/><path d="M460 300 L515 65 L570 300Z"/><path d="M245 320 L285 145 L325 320Z"/></g><g fill="#65B96E"><circle cx="115" cy="125" r="58"/><circle cx="515" cy="105" r="65"/><circle cx="285" cy="170" r="48"/></g>',
      'cidade-lazuli': '<rect width="640" height="420" fill="#9BD8FF"/><circle cx="520" cy="72" r="38" fill="#FFE58A"/><path d="M0 330 L0 210 H95 V330 H125 V150 H230 V330 H265 V190 H355 V330 H390 V115 H505 V330 H540 V225 H640 V420 H0Z" fill="#596FC7"/><g fill="#FDE68A"><path d="M145 180h24v32h-24zM185 180h24v32h-24zM145 235h24v32h-24zM420 150h24v32h-24zM460 150h24v32h-24zM420 210h24v32h-24z"/></g><path d="M0 330H640V420H0Z" fill="#334A9B"/>',
      'fundo-submarino': '<rect width="640" height="420" fill="#087EAB"/><path d="M0 65 Q160 30 320 65 T640 65 V420 H0Z" fill="#19B8C9"/><path d="M0 350 Q160 300 320 350 T640 350 V420 H0Z" fill="#E8C77A"/><g fill="#F472B6"><path d="M70 355q-25-90 15-125q35 40 5 125zM125 355q-20-70 15-105q35 45 5 105z"/></g><g fill="none" stroke="#D5F7FF" stroke-width="8"><circle cx="120" cy="110" r="18"/><circle cx="500" cy="160" r="12"/><circle cx="420" cy="75" r="8"/></g><g fill="#FBBF24"><ellipse cx="360" cy="250" rx="42" ry="22"/><path d="M395 250l35-25v50z"/></g>',
      'vale-doces': '<rect width="640" height="420" fill="#FBCFE8"/><circle cx="530" cy="75" r="42" fill="#FFF1A8"/><path d="M0 300 Q120 140 250 300 T500 280 T640 300 V420 H0Z" fill="#C4B5FD"/><path d="M0 350 Q180 260 360 350 T640 330 V420 H0Z" fill="#F9A8D4"/><g stroke="#FFFFFF" stroke-width="10"><path d="M160 260l0-110" /><path d="M145 150l30-30 30 30-30 30z" fill="#F472B6"/><path d="M450 310l0-130" /><path d="M430 180l30-30 30 30-30 30z" fill="#A78BFA"/></g>',
      'espaco-estrelado': '<rect width="640" height="420" fill="#17133F"/><g fill="#FFF3B0"><circle cx="80" cy="70" r="5"/><circle cx="220" cy="120" r="4"/><circle cx="560" cy="80" r="6"/><circle cx="470" cy="300" r="4"/><circle cx="130" cy="300" r="5"/></g><circle cx="330" cy="205" r="95" fill="#8B5CF6"/><path d="M250 200q80-75 160 0q-80 75-160 0z" fill="#C4B5FD"/><ellipse cx="470" cy="160" rx="62" ry="22" fill="none" stroke="#F9A8D4" stroke-width="12"/><circle cx="470" cy="160" r="35" fill="#F472B6"/>',
      'praia-tropical': '<rect width="640" height="420" fill="#8BD8FF"/><circle cx="500" cy="80" r="48" fill="#FFD166"/><path d="M0 240 Q160 180 320 240 T640 220 V420 H0Z" fill="#27B6D2"/><path d="M0 310 Q180 250 360 320 T640 290 V420 H0Z" fill="#F7D794"/><path d="M120 310q35-150 5-210q80 25 95 100q-45-25-95-20" fill="#238B63"/><path d="M125 310l-10-150" stroke="#8B5A2B" stroke-width="16"/>',
    };
    const sceneArt = scenes[item.id] || scenes['floresta-magica'];
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">${sceneArt}</svg>`)}`;
  }
  const art = item.id === 'lapis-aprendiz'
    ? '<path d="M160 82 C95 145 90 215 112 270 C135 330 265 330 288 270 C310 215 225 120 160 82Z" fill="#2563EB" stroke="#0F172A" stroke-width="9"/><ellipse cx="137" cy="205" rx="10" ry="14" fill="#0F172A"/><ellipse cx="203" cy="205" rx="10" ry="14" fill="#0F172A"/><path d="M145 238 Q170 265 195 238" fill="none" stroke="#0F172A" stroke-width="8" stroke-linecap="round"/>'
    : item.id === 'nina-estrela'
      ? '<path d="M170 75 L196 142 L268 148 L213 196 L230 267 L170 230 L110 267 L127 196 L72 148 L144 142Z" fill="#F0ABFC" stroke="#701A75" stroke-width="9"/><circle cx="150" cy="180" r="7" fill="#3B0764"/><circle cx="190" cy="180" r="7" fill="#3B0764"/><path d="M151 205 Q170 224 189 205" fill="none" stroke="#3B0764" stroke-width="7" stroke-linecap="round"/>'
      : item.id === 'luna-raposa'
        ? '<path d="M105 145 L95 55 L165 105 L235 55 L225 145 Q250 260 165 285 Q80 260 105 145Z" fill="#FB923C" stroke="#7C2D12" stroke-width="10"/><path d="M125 190 Q165 240 205 190" fill="#FFF7ED"/><circle cx="140" cy="165" r="8" fill="#431407"/><circle cx="190" cy="165" r="8" fill="#431407"/><path d="M155 185l10 8 10-8" fill="#431407"/>'
        : item.id === 'astro-nino'
          ? '<circle cx="170" cy="175" r="105" fill="#E2E8F0" stroke="#475569" stroke-width="12"/><ellipse cx="170" cy="175" rx="72" ry="58" fill="#38BDF8" stroke="#0F172A" stroke-width="9"/><circle cx="145" cy="170" r="9" fill="#0F172A"/><circle cx="195" cy="170" r="9" fill="#0F172A"/><path d="M145 205 Q170 225 195 205" fill="none" stroke="#0F172A" stroke-width="8"/>'
          : item.id === 'pipo-dragao'
            ? '<path d="M100 145 L65 75 L145 110 L190 70 L235 115 L275 75 L245 170 Q250 280 170 290 Q90 280 100 145Z" fill="#34D399" stroke="#065F46" stroke-width="10"/><circle cx="140" cy="175" r="9" fill="#064E3B"/><circle cx="200" cy="175" r="9" fill="#064E3B"/><path d="M145 215 Q170 235 195 215" fill="none" stroke="#064E3B" stroke-width="8"/>'
            : item.id === 'mimi-gatinha'
              ? '<path d="M95 145 L100 65 L160 115 L220 65 L235 150 Q250 270 165 285 Q80 270 95 145Z" fill="#F9A8D4" stroke="#9D174D" stroke-width="10"/><path d="M125 175l25 8 M185 183l25-8" stroke="#831843" stroke-width="8" stroke-linecap="round"/><path d="M155 205 Q170 220 185 205" fill="none" stroke="#831843" stroke-width="7"/><path d="M100 205l-45-10 M100 220l-45 5 M230 205l45-10 M230 220l45 5" stroke="#831843" stroke-width="5"/>'
              : '<rect x="92" y="100" width="156" height="170" rx="35" fill="#67E8F9" stroke="#164E63" stroke-width="10"/><rect x="125" y="145" width="25" height="30" rx="10" fill="#164E63"/><rect x="190" y="145" width="25" height="30" rx="10" fill="#164E63"/><path d="M140 215 H200" stroke="#164E63" stroke-width="9" stroke-linecap="round"/><path d="M170 100 V65 M145 65 H195" stroke="#164E63" stroke-width="8" stroke-linecap="round"/>';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="260" height="300" viewBox="50 40 260 300">${art}</svg>`)}`;
}

interface MarketplaceViewProps {
  onCreateComposition: (items: Array<{ title: string; imageDataUrl: string; kind: 'character' | 'background' }>) => void;
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({ onCreateComposition }) => {
  const [category, setCategory] = useState<MarketCategory>('Todos');
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch { return []; }
  });
  const [notice, setNotice] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedItems = useMemo(() => ITEMS.filter((item) => selectedIds.includes(item.id) && item.usable), [selectedIds]);

  const visibleItems = useMemo(() => ITEMS.filter((item) => {
    const matchesCategory = category === 'Todos' || item.category === category;
    const text = query.trim().toLocaleLowerCase('pt-BR');
    const matchesQuery = !text || `${item.name} ${item.creator} ${item.description}`.toLocaleLowerCase('pt-BR').includes(text);
    return matchesCategory && matchesQuery;
  }), [category, query]);

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  };

  const startComposition = () => {
    const assets = selectedItems.map((item) => ({
      title: item.name,
      imageDataUrl: makeCharacterSvg(item),
      kind: item.category === 'Cenários' ? 'background' as const : 'character' as const,
    }));
    if (assets.length) onCreateComposition(assets);
  };

  const toggleSaved = (id: string) => {
    const next = saved.includes(id) ? saved.filter((value) => value !== id) : [...saved, id];
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  };

  return (
    <div className="space-y-7">
      <section className="relative overflow-hidden rounded-3xl border border-blue-500/25 bg-gradient-to-br from-[#0D1B3B] via-[#172554] to-[#312E81] p-6 sm:p-9 text-white">
        <div className="relative z-10 max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-blue-100"><Sparkles className="h-3.5 w-3.5" /> UNIVERSO DE CRIAÇÃO</div>
          <h1 className="mt-4 text-3xl sm:text-4xl font-bold tracking-tight">Lazúli Market</h1>
          <p className="mt-2 max-w-xl text-sm sm:text-base leading-relaxed text-blue-100/85">Selecione vários personagens e cenários e monte o elenco de uma única animação antes de abrir o estúdio.</p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs"><span className="rounded-lg bg-white/10 px-3 py-2">✦ Conteúdo demonstrativo</span><span className="rounded-lg bg-white/10 px-3 py-2">♡ Coleção pessoal</span><span className="rounded-lg bg-white/10 px-3 py-2">Sem pagamentos nesta fase</span></div>
        </div>
        <div className="absolute -right-8 -bottom-16 text-[180px] opacity-15 select-none">💎</div>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-xl font-bold text-slate-900 dark:text-white">Explore recursos</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Escolha algo para conhecer ou guardar na sua coleção.</p></div>
        <div className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar no Market..." className="min-h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#10182E] dark:text-white" /></div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 studio-scroll">
        {CATEGORIES.map((item) => <button key={item} onClick={() => setCategory(item)} className={`min-h-10 shrink-0 rounded-xl px-4 text-xs font-semibold transition-colors ${category === item ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-[#10182E] dark:text-slate-300'}`}>{item}</button>)}
        <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-slate-400"><Filter className="h-3.5 w-3.5" /> {visibleItems.length} itens</span>
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</div>}
      <section className="rounded-2xl border border-blue-500/30 bg-blue-50/70 p-4 dark:bg-blue-500/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white"><Users className="h-5 w-5" /></div>
            <div><h3 className="font-bold text-slate-900 dark:text-white">Montar uma cena</h3><p className="text-xs text-slate-600 dark:text-slate-300">{selectedItems.length} recurso(s) selecionado(s)</p></div>
          </div>
          <button type="button" disabled={!selectedItems.length} onClick={startComposition} className="min-h-11 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">Criar uma animação com os selecionados</button>
        </div>
        {selectedItems.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{selectedItems.map((item) => <span key={item.id} className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs text-slate-700 dark:bg-[#10182E] dark:text-slate-200">{item.name}<button type="button" onClick={() => toggleSelected(item.id)} aria-label={'Remover '+item.name}><X className="h-3.5 w-3.5" /></button></span>)}</div>}
      </section>

      {visibleItems.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500 dark:border-slate-700">Nenhum recurso encontrado. Tente outra busca.</div> : <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {visibleItems.map((item) => {
          const isSaved = saved.includes(item.id);
          return <article key={item.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10182E]">
            <div className={`relative flex aspect-[16/10] items-center justify-center bg-gradient-to-br ${item.color}`}>
              <div className="text-7xl drop-shadow-lg" aria-hidden="true">{item.emoji}</div>
              <span className="absolute left-3 top-3 rounded-full bg-black/30 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur">{item.tag}</span>
              <button type="button" onClick={() => toggleSaved(item.id)} aria-label={isSaved ? 'Remover da coleção' : 'Salvar na coleção'} className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur hover:bg-black/50"><Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} /></button>
            </div>
            <div className="space-y-3 p-4">
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">{item.category}</p><h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">{item.name}</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">por {item.creator}</p></div>
              <p className="min-h-10 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{item.description}</p>
              {item.usable ? <button type="button" onClick={() => toggleSelected(item.id)} className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${selectedIds.includes(item.id) ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white hover:bg-blue-500'}`}><Check className="h-4 w-4" /> {selectedIds.includes(item.id) ? 'Selecionado para a cena' : 'Selecionar para a cena'}</button> : <button type="button" onClick={() => { toggleSaved(item.id); setNotice('Recurso salvo na sua coleção local. A integração deste tipo de recurso com o estúdio ainda está em desenvolvimento.'); }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"><Bookmark className="h-4 w-4" /> {isSaved ? 'Salvar novamente' : 'Guardar na coleção'}</button>}
              {isSaved && <p className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"><Check className="h-3.5 w-3.5" /> Na sua coleção neste dispositivo</p>}
            </div>
          </article>;
        })}
      </div>}

      <OfficialGallery onCreateComposition={onCreateComposition} />

      <section className="rounded-2xl border border-dashed border-blue-400/40 bg-blue-50/60 p-5 dark:bg-blue-500/5">
        <div className="flex items-start gap-3"><ShoppingBag className="mt-0.5 h-5 w-5 text-blue-600 dark:text-blue-400" /><div><h3 className="font-semibold text-slate-900 dark:text-white">Espaço do Criador</h3><p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">Estamos preparando a publicação de recursos por artistas. Nesta versão, o catálogo é demonstrativo: ainda não há contas de criadores, publicação pública, vendas ou pagamentos.</p></div></div>
      </section>
    </div>
  );
};
