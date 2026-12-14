import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Cloud, LogIn, LogOut, RefreshCw, ShieldCheck, UserPlus, X } from 'lucide-react';
import type { StudioProject } from '../../types/studio';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';

type Props = {
  projects: StudioProject[];
  onRestore: (projects: StudioProject[]) => Promise<void>;
  onImportLegacy: (userId: string) => Promise<number>;
};

type AuthMode = 'login' | 'signup' | 'reset';

export function AccountPanel({ projects, onRestore, onImportLegacy }: Props) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) setSession(data.session);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(''); setMessage('');
    try {
      if (mode === 'signup') {
        const { data, error: authError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: email.split('@')[0] },
          },
        });
        if (authError) throw authError;
        setMessage(data.session ? 'Conta criada e conectada.' : 'Conta criada. Confira seu e-mail para confirmar o cadastro.');
      } else if (mode === 'reset') {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        });
        if (authError) throw authError;
        setMessage('Enviamos as instruções de recuperação para seu e-mail, se ele estiver cadastrado.');
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
        setMessage('Login realizado.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir a solicitação.');
    } finally { setBusy(false); }
  }

  async function importLegacyProjects() {
    if (!session?.user) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const count = await onImportLegacy(session.user.id);
      setMessage(count > 0
        ? `${count} projeto(s) antigo(s) foram transferidos para esta conta.`
        : 'Não há projetos antigos aguardando importação neste dispositivo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível importar os projetos antigos.');
    } finally { setBusy(false); }
  }

  async function syncProjects() {
    if (!supabase || !session?.user) return;
    setBusy(true); setError(''); setMessage('');
    try {
      for (const project of projects) {
        const path = `${session.user.id}/${project.id}.json`;
        const file = new Blob([JSON.stringify(project)], { type: 'application/json' });
        const { error: uploadError } = await supabase.storage.from('user-project-files').upload(path, file, { upsert: true, contentType: 'application/json' });
        if (uploadError) throw uploadError;
        const { error: rowError } = await supabase.from('cloud_projects').upsert({
          owner_id: session.user.id,
          local_project_id: project.id,
          title: project.title,
          category: project.category,
          object_path: path,
          file_size_bytes: file.size,
          created_at: new Date(project.createdAt).toISOString(),
          updated_at: new Date(project.updatedAt).toISOString(),
        }, { onConflict: 'owner_id,local_project_id' });
        if (rowError) throw rowError;
      }
      setMessage(`${projects.length} projeto(s) enviados para sua nuvem privada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar os projetos.');
    } finally { setBusy(false); }
  }

  async function restoreProjects() {
    if (!supabase || !session?.user) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { data: rows, error: listError } = await supabase.from('cloud_projects').select('object_path').eq('owner_id', session.user.id);
      if (listError) throw listError;
      const restored: StudioProject[] = [];
      for (const row of rows ?? []) {
        const { data: file, error: downloadError } = await supabase.storage.from('user-project-files').download(row.object_path);
        if (downloadError) throw downloadError;
        const parsed = JSON.parse(await file.text()) as StudioProject;
        if (parsed?.id && parsed.title && Array.isArray(parsed.scenes)) restored.push(parsed);
      }
      await onRestore(restored);
      setMessage(`${restored.length} projeto(s) recuperados. Os projetos locais existentes foram preservados.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao recuperar os projetos.');
    } finally { setBusy(false); }
  }

  async function signOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
    else setMessage('Você saiu da conta. Os projetos dela ficam ocultos; os projetos locais sem conta continuam separados.');
  }

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((value) => !value)} className="min-h-[42px] px-3 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-200 text-xs font-semibold flex items-center gap-2 whitespace-nowrap">
        <ShieldCheck className="w-4 h-4" /> {session ? 'Minha conta' : 'Conta / Nuvem'}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-[min(92vw,360px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10182E] p-4 shadow-2xl text-slate-900 dark:text-white space-y-3">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-sm">Conta Pixel Lazúli</div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Fechar"><X className="w-4 h-4" /></button>
          </div>
          {!isSupabaseConfigured ? (
            <div className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              Para ativar o acesso, configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY nos Secrets do ambiente do aplicativo. A chave precisa ser publishable; nunca use service_role.
            </div>
          ) : session ? (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-all">Conectado como {session.user.email}</p>
              <button disabled={busy} onClick={importLegacyProjects} className="w-full min-h-10 rounded-xl border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50">Importar projetos antigos deste dispositivo</button>
              <button disabled={busy} onClick={syncProjects} className="w-full min-h-10 rounded-xl bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"><Cloud className="w-4 h-4" /> {busy ? 'Processando...' : 'Enviar projetos para minha nuvem'}</button>
              <button disabled={busy} onClick={restoreProjects} className="w-full min-h-10 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"><RefreshCw className="w-4 h-4" /> Recuperar projetos da nuvem</button>
              <button disabled={busy} onClick={signOut} className="w-full min-h-10 rounded-xl text-rose-600 text-xs font-semibold flex items-center justify-center gap-2"><LogOut className="w-4 h-4" /> Sair da conta</button>
            </>
          ) : (
            <>
              <div className="flex gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
                {(['login','signup','reset'] as AuthMode[]).map((item) => <button key={item} type="button" onClick={() => { setMode(item); setError(''); setMessage(''); }} className={`flex-1 py-2 rounded-lg text-[11px] font-semibold ${mode === item ? 'bg-white dark:bg-slate-700 shadow' : 'text-slate-500'}`}>{item === 'login' ? 'Entrar' : item === 'signup' ? 'Criar conta' : 'Recuperar'}</button>)}
              </div>
              <form onSubmit={submitAuth} className="space-y-2">
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Seu e-mail" className="w-full min-h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm" />
                {mode !== 'reset' && <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha (mínimo 8 caracteres)" className="w-full min-h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm" />}
                <button disabled={busy} className="w-full min-h-10 rounded-xl bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50">{mode === 'signup' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}{busy ? 'Aguarde...' : mode === 'signup' ? 'Criar minha conta' : mode === 'reset' ? 'Enviar recuperação' : 'Entrar'}</button>
              </form>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Se a confirmação de e-mail estiver ativada no Supabase, confirme seu endereço antes do primeiro login.</p>
            </>
          )}
          {message && <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400">{message}</p>}
          {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          <p className="text-[10px] text-slate-400">Projetos locais são separados por conta neste navegador. A nuvem é uma cópia privada; faça backups regularmente.</p>
        </div>
      )}
    </div>
  );
}
