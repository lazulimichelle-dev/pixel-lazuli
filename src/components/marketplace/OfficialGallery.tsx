import React, { useCallback, useEffect, useState } from 'react';
import { Download, ImagePlus, Loader2, PackageCheck, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

type Asset = {
  id: string; title: string; description: string; asset_type: string;
  asset_format: 'illustration' | 'rigged'; object_path: string;
  preview_path: string | null; mime_type: string; status: 'draft' | 'published' | 'removed';
  metadata: Record<string, unknown>;
};
type Props = {
  onCreateComposition: (items: Array<{ title: string; imageDataUrl: string; kind: 'character' | 'background' }>) => void;
};

const BUCKET = 'marketplace-assets';

export const OfficialGallery: React.FC<Props> = ({ onCreateComposition }) => {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [downloadUrls, setDownloadUrls] = useState<Record<string, string>>({});
  const [isAdmin, setIsAdmin] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assetType, setAssetType] = useState('character');
  const [assetFormat, setAssetFormat] = useState<'illustration' | 'rigged'>('illustration');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<File | null>(null);

  const loadAssets = useCallback(async () => {
    if (!supabase) { setError('Conexão com o Supabase não configurada.'); setLoading(false); return; }
    setLoading(true); setError('');
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user ?? null;
    setUserId(user?.id ?? null);
    setIsAdmin(user?.app_metadata?.role === 'admin');
    const client = supabase;
    const query = client.from('marketplace_assets').select('*').order('created_at', { ascending: false });
    const { data, error: queryError } = await query;
    if (queryError) { setError('Não foi possível carregar a galeria: ' + queryError.message); setLoading(false); return; }
    const rows = ((data ?? []) as Asset[]).filter((item) => item.status === 'published' || (user?.app_metadata?.role === 'admin' && item.status === 'draft'));
    setAssets(rows);
    const previewEntries = await Promise.all(rows.map(async (item) => {
      const path = item.preview_path || item.object_path;
      const { data: signed } = await client.storage.from(BUCKET).createSignedUrl(path, 3600);
      return [item.id, signed?.signedUrl ?? ''] as const;
    }));
    const downloadEntries = await Promise.all(rows.filter((item) => item.asset_format === 'rigged').map(async (item) => {
      const { data: signed } = await supabase!.storage.from(BUCKET).createSignedUrl(item.object_path, 3600);
      return [item.id, signed?.signedUrl ?? ''] as const;
    }));
    setPreviewUrls(Object.fromEntries(previewEntries));
    setDownloadUrls(Object.fromEntries(downloadEntries));
    setLoading(false);
  }, []);

  useEffect(() => { void loadAssets(); }, [loadAssets]);

  const publishAsset = async (asset: Asset, status: 'published' | 'draft') => {
    if (!supabase || !isAdmin) return;
    setError(''); setNotice('');
    const { error: updateError } = await supabase.from('marketplace_assets').update({ status, updated_at: new Date().toISOString() }).eq('id', asset.id);
    if (updateError) { setError(updateError.message); return; }
    setNotice(status === 'published' ? 'Recurso publicado para todos os usuários.' : 'Recurso retirado da galeria pública.');
    await loadAssets();
  };

  const deleteAsset = async (asset: Asset) => {
    if (!supabase || !isAdmin || !window.confirm('Excluir permanentemente este recurso?')) return;
    setError(''); setNotice('');
    const paths = [asset.object_path, asset.preview_path].filter((value): value is string => Boolean(value));
    const { error: storageError } = await supabase.storage.from(BUCKET).remove([...new Set(paths)]);
    if (storageError) { setError('Falha ao remover arquivo: ' + storageError.message); return; }
    const { error: rowError } = await supabase.from('marketplace_assets').delete().eq('id', asset.id);
    if (rowError) { setError(rowError.message); return; }
    setNotice('Recurso excluído.'); await loadAssets();
  };

  const uploadAsset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !userId || !isAdmin || !file || !title.trim()) return;
    const allowedImageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    const isRiggedJson = assetFormat === 'rigged' && (file.type === 'application/json' || file.name.toLowerCase().endsWith('.json'));
    const isAllowedImage = assetFormat === 'illustration' && allowedImageTypes.includes(file.type);
    if (!isRiggedJson && !isAllowedImage) { setError(assetFormat === 'rigged' ? 'O pacote articulado precisa ser um arquivo JSON.' : 'Use uma imagem PNG, JPG, WEBP ou GIF.'); return; }
    if (file.size > 20 * 1024 * 1024 || (preview && preview.size > 10 * 1024 * 1024)) {
      setError('Arquivo principal: até 20 MB. Prévia: até 10 MB.'); return;
    }
    if (assetFormat === 'rigged' && !preview) { setError('Para um pacote articulado, envie também uma imagem de prévia.'); return; }
    setSaving(true); setError(''); setNotice('');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-');
    const objectPath = userId + '/' + crypto.randomUUID() + '-' + safeName;
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(objectPath, file, { contentType: isRiggedJson ? 'application/json' : file.type, upsert: false });
    if (uploadError) { setError(uploadError.message); setSaving(false); return; }
    let previewPath: string | null = null;
    if (preview) {
      previewPath = userId + '/' + crypto.randomUUID() + '-' + preview.name.replace(/[^a-zA-Z0-9._-]/g, '-');
      const { error: previewError } = await supabase.storage.from(BUCKET).upload(previewPath, preview, { contentType: preview.type || 'image/png', upsert: false });
      if (previewError) {
        await supabase.storage.from(BUCKET).remove([objectPath]);
        setError(previewError.message); setSaving(false); return;
      }
    }
    const { error: insertError } = await supabase.from('marketplace_assets').insert({
      owner_id: userId, title: title.trim(), description: description.trim(),
      asset_type: assetType, object_path: objectPath, preview_path: previewPath,
      mime_type: isRiggedJson ? 'application/json' : file.type, file_size_bytes: file.size,
      asset_format: assetFormat, metadata: { original_file_name: file.name },
      license: 'personal-use', status: 'draft',
    });
    if (insertError) {
      await supabase.storage.from(BUCKET).remove([objectPath, ...(previewPath ? [previewPath] : [])]);
      setError(insertError.message); setSaving(false); return;
    }
    setTitle(''); setDescription(''); setFile(null); setPreview(null);
    setNotice('Recurso enviado como rascunho. Revise e publique na lista abaixo.');
    setSaving(false); await loadAssets();
  };

  const importAsset = async (asset: Asset) => {
    const url = previewUrls[asset.id];
    if (!url || asset.asset_format !== 'illustration') return;
    setError('');
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Não foi possível baixar a imagem da galeria.');
      const blob = await response.blob();
      const imageDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Imagem inválida.'));
        reader.onerror = () => reject(new Error('Falha ao preparar a imagem.'));
        reader.readAsDataURL(blob);
      });
      onCreateComposition([{ title: asset.title, imageDataUrl, kind: asset.asset_type === 'background' ? 'background' : 'character' }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao importar recurso.');
    }
  };

  return (
    <section className="space-y-5 rounded-3xl border border-indigo-500/25 bg-white p-5 dark:bg-[#0E172C]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-300"><PackageCheck className="h-5 w-5" /><span className="text-xs font-bold uppercase tracking-wider">Acervo oficial</span></div><h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">Galeria Pixel Lazúli</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Recursos publicados pela administração para toda a comunidade.</p></div>
        <button type="button" onClick={() => void loadAssets()} className="flex min-h-10 items-center gap-2 rounded-xl border px-3 text-sm dark:border-slate-700"><RefreshCw className="h-4 w-4" /> Atualizar</button>
      </div>
      {notice && <p role="status" className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}

      {isAdmin && <form onSubmit={uploadAsset} className="space-y-3 rounded-2xl border border-indigo-400/30 bg-indigo-50/70 p-4 dark:bg-indigo-500/5">
        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><ShieldCheck className="h-4 w-4 text-indigo-600" /> Painel de administração</div>
        <p className="text-xs text-slate-500 dark:text-slate-400">Envie novos personagens, cenários, objetos ou pacotes articulados. Tudo entra como rascunho até você publicar.</p>
        <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Nome do recurso" className="min-h-11 w-full rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-[#10182E] dark:text-white" />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descrição e instruções de uso" rows={2} className="w-full rounded-xl border bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#10182E] dark:text-white" />
        <div className="grid gap-3 sm:grid-cols-2">
          <select value={assetType} onChange={(e) => setAssetType(e.target.value)} className="min-h-11 rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-[#10182E] dark:text-white"><option value="character">Personagem</option><option value="background">Cenário</option><option value="object">Objeto</option><option value="template">Modelo</option><option value="animation">Animação</option><option value="brush">Pincel</option></select>
          <select value={assetFormat} onChange={(e) => setAssetFormat(e.target.value as 'illustration' | 'rigged')} className="min-h-11 rounded-xl border bg-white px-3 text-sm dark:border-slate-700 dark:bg-[#10182E] dark:text-white"><option value="illustration">Ilustração pronta</option><option value="rigged">Pacote articulado (rigged)</option></select>
        </div>
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Arquivo do recurso (imagem PNG/JPG/WEBP/GIF ou pacote articulado JSON)<input type="file" accept={assetFormat === 'rigged' ? '.json,application/json' : 'image/png,image/jpeg,image/webp,image/gif'} required onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" /></label>
        {assetFormat === 'rigged' && <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Imagem de prévia do personagem<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" required onChange={(e) => setPreview(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" /></label>}
        <button disabled={saving || !file || !title.trim()} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} Enviar para revisão</button>
      </form>}

      {loading ? <div className="py-8 text-center text-sm text-slate-500">Carregando galeria...</div> : assets.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-slate-500 dark:border-slate-700">Ainda não há recursos oficiais publicados.</div> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {assets.map((asset) => <article key={asset.id} className="overflow-hidden rounded-2xl border dark:border-slate-700">
          <div className="flex aspect-[16/10] items-center justify-center bg-slate-100 dark:bg-[#080F20]">{previewUrls[asset.id] ? <img src={previewUrls[asset.id]} alt={asset.title} className="h-full w-full object-contain" /> : <span className="text-sm text-slate-400">Prévia indisponível</span>}</div>
          <div className="space-y-2 p-4"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-indigo-500/10 px-2 py-1 text-[10px] font-bold uppercase text-indigo-600">{asset.asset_format === 'rigged' ? 'Articulado' : 'Ilustração'}</span>{asset.status === 'draft' && <span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-600">Rascunho</span>}</div><h3 className="font-bold text-slate-900 dark:text-white">{asset.title}</h3><p className="text-xs text-slate-500 dark:text-slate-400">{asset.description}</p>
            <div className="flex flex-wrap gap-2">
              {asset.asset_format === 'illustration' && asset.status === 'published' && <button type="button" onClick={() => void importAsset(asset)} className="min-h-10 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white">Usar na cena</button>}
              {asset.asset_format === 'rigged' && downloadUrls[asset.id] && <a href={downloadUrls[asset.id]} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-xs font-semibold dark:border-slate-700"><Download className="h-4 w-4" /> Baixar pacote</a>}
              {isAdmin && <><button type="button" onClick={() => void publishAsset(asset, asset.status === 'published' ? 'draft' : 'published')} className="min-h-10 rounded-lg border px-3 text-xs font-semibold dark:border-slate-700">{asset.status === 'published' ? 'Retirar' : 'Publicar'}</button><button type="button" onClick={() => void deleteAsset(asset)} className="flex min-h-10 items-center gap-1 rounded-lg border border-rose-300 px-3 text-xs font-semibold text-rose-600"><Trash2 className="h-3.5 w-3.5" /> Excluir</button></>}
            </div>
          </div>
        </article>)}
      </div>}
    </section>
  );
};
