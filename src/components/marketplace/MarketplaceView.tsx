import React, { useMemo, useState } from 'react';
import { Bookmark, Check, Filter, Search, ShoppingBag, Sparkles, WandSparkles } from 'lucide-react';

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
  { id: 'lapis-aprendiz', name: 'Lápis, o Aprendiz', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Personagem demonstrativo em estilo vetorial, pronto para abrir como projeto editável.', tag: 'Gratuito', color: 'from-blue-500 to-indigo-800', emoji: '💧', usable: true },
  { id: 'nina-estrela', name: 'Nina Estrela', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Personagem demonstrativo para experimentar o fluxo de criação.', tag: 'Gratuito', color: 'from-fuchsia-500 to-violet-800', emoji: '⭐', usable: true },
  { id: ' robo-tico', name: 'Tico Robô', creator: 'Pixel Lazúli', category: 'Personagens', description: 'Um pequeno robô de exemplo para seus primeiros projetos.', tag: 'Gratuito', color: 'from-cyan-500 to-slate-800', emoji: '🤖', usable: true },
  { id: 'floresta-magica', name: 'Floresta Mágica', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Referência visual de cenário. A integração como fundo editável será adicionada em uma próxima etapa.', tag: 'Prévia', color: 'from-emerald-500 to-teal-900', emoji: '🌳', usable: false },
  { id: 'cidade-lazuli', name: 'Cidade Lazúli', creator: 'Pixel Lazúli', category: 'Cenários', description: 'Coleção demonstrativa de cenário urbano.', tag: 'Prévia', color: 'from-sky-500 to-indigo-900', emoji: '🏙️', usable: false },
  { id: 'kit-estrelas', name: 'Kit de Estrelas', creator: 'Pixel Lazúli', category: 'Objetos', description: 'Elementos decorativos demonstrativos.', tag: 'Prévia', color: 'from-amber-400 to-orange-700', emoji: '✨', usable: false },
  { id: 'passo-a-passo', name: 'Ciclo de caminhada', creator: 'Pixel Lazúli', category: 'Movimentos', description: 'Referência de movimento. Presets de animação serão disponibilizados em uma etapa futura.', tag: 'Em breve', color: 'from-violet-500 to-blue-900', emoji: '🚶', usable: false },
];

const CATEGORIES: MarketCategory[] = ['Todos', 'Personagens', 'Cenários', 'Objetos', 'Movimentos'];
const SAVED_KEY = 'pixel_lazuli_market_saved_v1';

function makeCharacterSvg(item: MarketItem): string {
  const art = item.id === 'lapis-aprendiz'
    ? '<path d="M160 82 C95 145 90 215 112 270 C135 330 265 330 288 270 C310 215 225 120 160 82Z" fill="#2563EB" stroke="#0F172A" stroke-width="9"/><ellipse cx="137" cy="205" rx="10" ry="14" fill="#0F172A"/><ellipse cx="203" cy="205" rx="10" ry="14" fill="#0F172A"/><path d="M145 238 Q170 265 195 238" fill="none" stroke="#0F172A" stroke-width="8" stroke-linecap="round"/>'
    : item.id === 'nina-estrela'
      ? '<path d="M170 75 L196 142 L268 148 L213 196 L230 267 L170 230 L110 267 L127 196 L72 148 L144 142Z" fill="#F0ABFC" stroke="#701A75" stroke-width="9"/><circle cx="150" cy="180" r="7" fill="#3B0764"/><circle cx="190" cy="180" r="7" fill="#3B0764"/><path d="M151 205 Q170 224 189 205" fill="none" stroke="#3B0764" stroke-width="7" stroke-linecap="round"/>'
      : '<rect x="92" y="100" width="156" height="170" rx="35" fill="#67E8F9" stroke="#164E63" stroke-width="10"/><rect x="125" y="145" width="25" height="30" rx="10" fill="#164E63"/><rect x="190" y="145" width="25" height="30" rx="10" fill="#164E63"/><path d="M140 215 H200" stroke="#164E63" stroke-width="9" stroke-linecap="round"/><path d="M170 100 V65 M145 65 H195" stroke="#164E63" stroke-width="8" stroke-linecap="round"/>';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 340"><rect width="340" height="340" rx="28" fill="#F8FAFC"/><circle cx="170" cy="170" r="132" fill="#DBEAFE"/>${art}</svg>`)}`;
}

interface MarketplaceViewProps {
  onCreateCharacter: (title: string, imageDataUrl: string) => void;
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({ onCreateCharacter }) => {
  const [category, setCategory] = useState<MarketCategory>('Todos');
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch { return []; }
  });
  const [notice, setNotice] = useState('');

  const visibleItems = useMemo(() => ITEMS.filter((item) => {
    const matchesCategory = category === 'Todos' || item.category === category;
    const text = query.trim().toLocaleLowerCase('pt-BR');
    const matchesQuery = !text || `${item.name} ${item.creator} ${item.description}`.toLocaleLowerCase('pt-BR').includes(text);
    return matchesCategory && matchesQuery;
  }), [category, query]);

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
          <p className="mt-2 max-w-xl text-sm sm:text-base leading-relaxed text-blue-100/85">Personagens, cenários e recursos para inspirar suas histórias. Explore a coleção e leve personagens compatíveis direto para o estúdio.</p>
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
              {item.usable ? <button type="button" onClick={() => onCreateCharacter(item.name, makeCharacterSvg(item))} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500"><WandSparkles className="h-4 w-4" /> Abrir cópia no estúdio</button> : <button type="button" onClick={() => { toggleSaved(item.id); setNotice('Recurso salvo na sua coleção local. A integração deste tipo de recurso com o estúdio ainda está em desenvolvimento.'); }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"><Bookmark className="h-4 w-4" /> {isSaved ? 'Salvar novamente' : 'Guardar na coleção'}</button>}
              {isSaved && <p className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"><Check className="h-3.5 w-3.5" /> Na sua coleção neste dispositivo</p>}
            </div>
          </article>;
        })}
      </div>}

      <section className="rounded-2xl border border-dashed border-blue-400/40 bg-blue-50/60 p-5 dark:bg-blue-500/5">
        <div className="flex items-start gap-3"><ShoppingBag className="mt-0.5 h-5 w-5 text-blue-600 dark:text-blue-400" /><div><h3 className="font-semibold text-slate-900 dark:text-white">Espaço do Criador</h3><p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">Estamos preparando a publicação de recursos por artistas. Nesta versão, o catálogo é demonstrativo: ainda não há contas de criadores, publicação pública, vendas ou pagamentos.</p></div></div>
      </section>
    </div>
  );
};
