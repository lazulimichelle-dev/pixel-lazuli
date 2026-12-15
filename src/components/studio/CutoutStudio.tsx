import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, ImagePlus, RotateCcw, Scissors, Sparkles, Trash2, X } from 'lucide-react';

interface CutoutStudioProps {
  onClose: () => void;
  onSavePart: (dataUrl: string, name: string) => Promise<void> | void;
}

type Point = { x: number; y: number };
type Rect = { x: number; y: number; width: number; height: number };

export const CutoutStudio: React.FC<CutoutStudioProps> = ({ onClose, onSavePart }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const originalRef = useRef<string>('');
  const processedRef = useRef<string>('');
  const dragStartRef = useRef<Point | null>(null);
  const [fileName, setFileName] = useState('personagem');
  const [partName, setPartName] = useState('Parte 1');
  const [tolerance, setTolerance] = useState(34);
  const [selection, setSelection] = useState<Rect | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Importe uma imagem para começar.');
  const [hasImage, setHasImage] = useState(false);
  const [removed, setRemoved] = useState(false);

  const drawPreview = () => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);
    if (selection && selection.width > 1 && selection.height > 1) {
      ctx.save();
      ctx.fillStyle = 'rgba(8, 13, 27, .42)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.clearRect(selection.x, selection.y, selection.width, selection.height);
      ctx.drawImage(image, selection.x, selection.y, selection.width, selection.height, selection.x, selection.y, selection.width, selection.height);
      ctx.strokeStyle = '#78A5FF';
      ctx.lineWidth = Math.max(2, canvas.width / 500);
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(selection.x, selection.y, selection.width, selection.height);
      ctx.restore();
    }
  };

  useEffect(() => { drawPreview(); }, [hasImage, selection, removed]);

  const loadDataUrl = (dataUrl: string) => {
    const image = new Image();
    image.onload = () => {
      imageRef.current = image;
      processedRef.current = dataUrl;
      setSelection(null);
      setHasImage(true);
      setRemoved(false);
      drawPreview();
      setMessage('Arraste sobre a imagem para selecionar uma parte. Sem seleção, salva a imagem inteira.');
    };
    image.onerror = () => setMessage('Não foi possível abrir essa imagem.');
    image.src = dataUrl;
  };

  const importFile = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setMessage('Escolha um arquivo de imagem.'); return; }
    if (file.size > 12 * 1024 * 1024) { setMessage('A imagem deve ter até 12 MB.'); return; }
    setFileName(file.name.replace(/\\.[^.]+$/, '') || 'imagem');
    setPartName(file.name.replace(/\\.[^.]+$/, '') || 'Parte 1');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        originalRef.current = reader.result;
        loadDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const removeBackground = () => {
    const image = imageRef.current;
    if (!image) return;
    setBusy(true);
    window.setTimeout(() => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas indisponível');
        ctx.drawImage(image, 0, 0);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const { data, width, height } = frame;
        const seed = [data[0], data[1], data[2]];
        const visited = new Uint8Array(width * height);
        const stack: number[] = [];
        const maxDistance = tolerance * Math.sqrt(3);
        const add = (x: number, y: number) => {
          if (x < 0 || y < 0 || x >= width || y >= height) return;
          const p = y * width + x;
          if (visited[p]) return;
          visited[p] = 1;
          const i = p * 4;
          const distance = Math.sqrt((data[i] - seed[0]) ** 2 + (data[i + 1] - seed[1]) ** 2 + (data[i + 2] - seed[2]) ** 2);
          if (data[i + 3] > 0 && distance <= maxDistance) stack.push(p);
        };
        for (let x = 0; x < width; x++) { add(x, 0); add(x, height - 1); }
        for (let y = 0; y < height; y++) { add(0, y); add(width - 1, y); }
        while (stack.length) {
          const p = stack.pop()!;
          const i = p * 4;
          data[i + 3] = 0;
          const x = p % width;
          const y = Math.floor(p / width);
          add(x + 1, y); add(x - 1, y); add(x, y + 1); add(x, y - 1);
        }
        ctx.putImageData(frame, 0, 0);
        const url = canvas.toDataURL('image/png');
        processedRef.current = url;
        loadDataUrl(url);
        setRemoved(true);
        setMessage('Fundo removido nas áreas conectadas à borda. Ajuste a tolerância se necessário.');
      } catch {
        setMessage('Não foi possível processar a imagem. Tente um PNG ou JPG menor.');
      } finally { setBusy(false); }
    }, 20);
  };

  const resetImage = () => {
    if (originalRef.current) loadDataUrl(originalRef.current);
    setSelection(null);
    setRemoved(false);
    setMessage('Imagem original restaurada.');
  };

  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvas.width, (event.clientX - rect.left) * canvas.width / rect.width)),
      y: Math.max(0, Math.min(canvas.height, (event.clientY - rect.top) * canvas.height / rect.height)),
    };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointFromEvent(event);
    dragStartRef.current = point;
    setDragging(true);
    setSelection({ x: point.x, y: point.y, width: 1, height: 1 });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const point = pointFromEvent(event);
    const start = dragStartRef.current;
    setSelection({ x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) });
  };

  const handlePointerUp = () => { setDragging(false); dragStartRef.current = null; };

  const savePart = async () => {
    const image = imageRef.current;
    if (!image) return;
    setBusy(true);
    try {
      const rect = selection && selection.width > 4 && selection.height > 4
        ? selection
        : { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };
      const x = Math.max(0, Math.floor(rect.x));
      const y = Math.max(0, Math.floor(rect.y));
      const width = Math.max(1, Math.min(image.naturalWidth - x, Math.ceil(rect.width)));
      const height = Math.max(1, Math.min(image.naturalHeight - y, Math.ceil(rect.height)));
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponível');
      ctx.drawImage(image, x, y, width, height, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/png');
      await onSavePart(dataUrl, partName.trim() || fileName || 'Recorte');
      setPartName((current) => current === 'Parte 1' ? 'Parte 2' : current + ' (cópia)');
      setSelection(null);
      setMessage('Peça salva como elemento independente no projeto. Você pode recortar outra parte.');
    } catch {
      setMessage('Não foi possível salvar essa peça.');
    } finally { setBusy(false); }
  };

  const downloadPng = () => {
    const image = imageRef.current;
    if (!image) return;
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(image, 0, 0);
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = (partName.trim() || fileName || 'recorte') + '.png';
    link.click();
  };

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-[#070B16] text-slate-100">
      <header className="flex min-h-14 items-center justify-between border-b border-slate-700 px-3 sm:px-5">
        <div className="flex items-center gap-2"><Scissors className="h-5 w-5 text-blue-300" /><div><h2 className="text-sm font-bold">Recortar e Montar</h2><p className="text-[10px] text-slate-400">Ferramentas locais · sem IA · sem créditos</p></div></div>
        <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-300 hover:bg-slate-800" aria-label="Fechar"><X className="h-5 w-5" /></button>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_320px]">
        <main className="flex min-h-[45vh] flex-col items-center justify-center gap-3 p-3 sm:p-5">
          {!hasImage ? (
            <label className="flex min-h-64 w-full max-w-xl cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-blue-400/50 bg-blue-500/5 p-8 text-center">
              <ImagePlus className="h-10 w-10 text-blue-300" /><span className="font-semibold">Importar imagem para recortar</span><span className="text-xs text-slate-400">PNG, JPG ou WEBP · até 12 MB</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => importFile(e.target.files?.[0])} />
            </label>
          ) : (
            <>
              <div className="flex w-full items-center justify-between gap-2 text-xs text-slate-400"><span>{fileName}</span><button type="button" onClick={() => { setHasImage(false); setSelection(null); }} className="text-blue-300">Trocar imagem</button></div>
              <div className="canvas-checkerboard flex max-h-[58vh] max-w-full items-center justify-center overflow-hidden rounded-xl border border-slate-700 p-2">
                <canvas ref={canvasRef} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} style={{ touchAction: 'none' }} className="max-h-[54vh] max-w-full h-auto w-auto cursor-crosshair rounded-sm" />
              </div>
              <p className="text-center text-xs text-slate-400">Toque e arraste para marcar o recorte. A área selecionada será salva com fundo transparente.</p>
            </>
          )}
        </main>
        <aside className="flex flex-col gap-4 border-t border-slate-800 bg-[#0D1428] p-4 lg:border-l lg:border-t-0">
          <div><h3 className="mb-2 text-sm font-semibold">1. Remover fundo</h3><p className="mb-3 text-xs leading-relaxed text-slate-400">Remove pixels parecidos com a cor do canto superior esquerdo, conectados às bordas. Melhor para fundos lisos.</p><label className="mb-2 block text-xs text-slate-300">Tolerância: {tolerance}</label><input type="range" min="5" max="100" value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="w-full accent-blue-500" /><button type="button" disabled={!hasImage || busy} onClick={removeBackground} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-semibold hover:bg-blue-500 disabled:opacity-40"><Sparkles className="h-4 w-4" />{busy ? 'Processando…' : 'Remover fundo automaticamente'}</button>{removed && <button type="button" onClick={resetImage} className="mt-2 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 text-xs text-slate-300"><RotateCcw className="h-4 w-4" />Restaurar original</button>}</div>
          <div className="border-t border-slate-800 pt-4"><h3 className="mb-2 text-sm font-semibold">2. Salvar recorte</h3><label className="mb-1 block text-xs text-slate-400">Nome da peça</label><input value={partName} onChange={(e) => setPartName(e.target.value)} className="mb-3 min-h-10 w-full rounded-xl border border-slate-700 bg-[#080F20] px-3 text-sm text-white outline-none focus:border-blue-500" placeholder="Ex.: Cabeça" /><button type="button" disabled={!hasImage || busy} onClick={savePart} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-semibold hover:bg-emerald-500 disabled:opacity-40"><Check className="h-4 w-4" />Salvar peça no projeto</button><button type="button" disabled={!hasImage} onClick={downloadPng} className="mt-2 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 text-xs text-slate-300 disabled:opacity-40"><Download className="h-4 w-4" />Baixar PNG transparente</button><button type="button" disabled={!hasImage} onClick={() => setSelection(null)} className="mt-2 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 text-xs text-slate-300 disabled:opacity-40"><Trash2 className="h-4 w-4" />Limpar seleção</button></div>
          <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs leading-relaxed text-slate-300">{message}</div>
        </aside>
      </div>
    </div>
  );
};
