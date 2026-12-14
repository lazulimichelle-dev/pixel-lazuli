import React, { useMemo, useState } from 'react';
import { Bot, KeyRound, Send, ShieldCheck, X } from 'lucide-react';
import type { StudioProject } from '../../types/studio';

type Provider = 'gemini' | 'openai';
type Message = { role: 'user' | 'assistant'; content: string };

function getContext(project: StudioProject): string {
  return JSON.stringify({
    project: project.title, category: project.category, canvas: [project.width, project.height], fps: project.fps,
    scenes: project.scenes.map((scene) => ({
      title: scene.title, frames: scene.frames.length,
      elements: (scene.frames[0]?.elements || []).map((e) => ({ name: e.name, kind: e.kind, visible: e.visible, x: Math.round(e.x), y: Math.round(e.y), width: Math.round(e.width), height: Math.round(e.height), rotation: e.rotation })),
    })),
    story: project.storyData ? { logline: project.storyData.logline, notes: project.storyData.worldNotes } : undefined,
  });
}

async function complete(provider: Provider, key: string, model: string, messages: Message[], context: string): Promise<string> {
  const system = 'Você é a Minha Assistente IA do Pixel Lazúli, secretária criativa especializada em roteiros, personagens, continuidade e animação 2D. Seja prática, didática e preserve a obra original. Você não pode editar arquivos nem executar ações; nunca diga que fez isso. Contexto do projeto autorizado pelo usuário: ' + context;
  if (provider === 'gemini') {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: { temperature: 0.7, maxOutputTokens: 1400 } }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || `Gemini respondeu com erro ${response.status}`);
    return data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('\n').trim() || 'A resposta veio vazia.';
  }
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, ...messages], temperature: 0.7 }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || `OpenAI respondeu com erro ${response.status}`);
  return data?.choices?.[0]?.message?.content?.trim() || 'A resposta veio vazia.';
}

export function CreativeAssistantPanel({ project, onClose }: { project: StudioProject; onClose: () => void }) {
  const [provider, setProvider] = useState<Provider>('gemini');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [apiKey, setApiKey] = useState('');
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const context = useMemo(() => getContext(project), [project]);
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || !apiKey.trim() || busy) return;
    const next: Message[] = [...messages, { role: 'user', content: text }];
    setMessages(next); setPrompt(''); setBusy(true); setError('');
    try { setMessages([...next, { role: 'assistant', content: await complete(provider, apiKey.trim(), model.trim(), next, context) }]); }
    catch (err) { setMessages(messages); setPrompt(text); setError(err instanceof Error ? err.message : 'Falha ao conectar.'); }
    finally { setBusy(false); }
  }
  return <div className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" role="dialog" aria-modal="true" aria-label="Minha Assistente IA">
    <section className="w-full max-w-2xl max-h-[94dvh] rounded-2xl border border-slate-700 bg-[#0D1428] text-slate-100 shadow-2xl flex flex-col overflow-hidden">
      <header className="p-4 border-b border-slate-700 flex items-center justify-between"><div className="flex items-center gap-3"><Bot className="text-violet-300 w-6 h-6"/><div><h2 className="font-bold">Minha Assistente IA</h2><p className="text-xs text-slate-400">Projeto: {project.title}</p></div></div><button onClick={onClose} aria-label="Fechar" className="min-w-10 min-h-10 flex items-center justify-center"><X/></button></header>
      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-slate-800">
        <label className="text-xs text-slate-300">Provedor<select value={provider} onChange={e=>{const p=e.target.value as Provider;setProvider(p);setModel(p==='gemini'?'gemini-2.5-flash':'gpt-4o-mini');}} className="mt-1 w-full min-h-10 rounded-lg bg-slate-900 border border-slate-700 px-3"><option value="gemini">Google Gemini</option><option value="openai">OpenAI</option></select></label>
        <label className="text-xs text-slate-300">Modelo<input value={model} onChange={e=>setModel(e.target.value)} className="mt-1 w-full min-h-10 rounded-lg bg-slate-900 border border-slate-700 px-3"/></label>
        <label className="sm:col-span-2 text-xs text-slate-300"><span className="flex items-center gap-1"><KeyRound className="w-3.5 h-3.5"/> Chave API pessoal</span><input type="password" autoComplete="off" value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder="Cole sua chave aqui (não será salva)" className="mt-1 w-full min-h-11 rounded-lg bg-slate-900 border border-slate-700 px-3"/></label>
        <p className="sm:col-span-2 text-[11px] leading-relaxed text-slate-400 flex gap-2"><ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400"/> A chave existe apenas na memória desta janela e é apagada ao fechá-la/atualizar. O contexto deste projeto e as mensagens são enviados diretamente ao provedor escolhido. O uso da API pode ser cobrado pelo provedor; assinatura ChatGPT/Gemini não significa API gratuita.</p>
      </div>
      <div className="flex-1 min-h-36 overflow-y-auto p-4 space-y-3">{messages.length===0?<p className="text-sm text-slate-300 text-center py-10">Peça ideias de roteiro, diálogos, personagens, poses, cenas ou planejamento de animação.</p>:messages.map((m,i)=><div key={i} className={`max-w-[90%] rounded-xl p-3 text-sm whitespace-pre-wrap ${m.role==='user'?'ml-auto bg-blue-600':'mr-auto bg-slate-800'}`}>{m.content}</div>)}{busy&&<p className="text-xs text-violet-300">Pensando…</p>}{error&&<p role="alert" className="text-xs text-rose-300">{error}</p>}</div>
      <form onSubmit={send} className="p-3 border-t border-slate-700 flex gap-2 items-end"><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} rows={2} placeholder={apiKey?'Escreva sua solicitação…':'Informe sua chave API para começar…'} className="flex-1 min-h-12 resize-none rounded-xl bg-slate-900 border border-slate-700 p-3 text-sm"/><button type="submit" disabled={!apiKey.trim()||!prompt.trim()||busy} className="min-h-12 min-w-12 rounded-xl bg-violet-600 disabled:opacity-40 flex items-center justify-center" aria-label="Enviar"><Send/></button></form>
    </section>
  </div>;
}
