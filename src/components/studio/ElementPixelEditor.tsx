import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, Minus, PaintBucket, Pencil, Pen, Redo2, Square, Circle, Triangle, Undo2, X } from 'lucide-react';
import { DrawingTool } from '../../types/studio';
import { DrawingCanvas, DrawingCanvasHandle } from './DrawingCanvas';

interface ElementPixelEditorProps {
  elementId: string;
  elementName: string;
  imageDataUrl: string;
  onClose: () => void;
  onSave: (imageDataUrl: string) => void;
}

const EDIT_TOOLS: { id: DrawingTool; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'brush', label: 'Pincel', icon: Pen },
  { id: 'pencil', label: 'Lápis', icon: Pencil },
  { id: 'eraser', label: 'Borracha', icon: Eraser },
  { id: 'marker', label: 'Marcador', icon: Minus },
  { id: 'fill', label: 'Balde', icon: PaintBucket },
  { id: 'line', label: 'Linha', icon: Minus },
  { id: 'rect', label: 'Retângulo', icon: Square },
  { id: 'circle', label: 'Círculo', icon: Circle },
  { id: 'triangle', label: 'Triângulo', icon: Triangle },
];

export const ElementPixelEditor: React.FC<ElementPixelEditorProps> = ({
  elementId, elementName, imageDataUrl, onClose, onSave,
}) => {
  const canvasRef = useRef<DrawingCanvasHandle>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [tool, setTool] = useState<DrawingTool>('eraser');
  const [color, setColor] = useState('#FFFFFF');
  const [strokeSize, setStrokeSize] = useState(12);
  const [opacity, setOpacity] = useState(1);
  const [editedImage, setEditedImage] = useState(imageDataUrl);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [zoom, setZoom] = useState(100);

  useEffect(() => {
    const image = new Image();
    image.onload = () => setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
    image.src = imageDataUrl;
  }, [imageDataUrl]);

  return (
    <div className="fixed inset-0 z-[95] flex flex-col bg-[#070B16] text-slate-100">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-700 px-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold">Editar figura · {elementName}</h2>
          <p className="text-[10px] text-slate-400">Edite somente esta camada. O restante da cena fica preservado.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar sem salvar" className="rounded-xl p-2 text-slate-300 hover:bg-slate-800"><X className="h-5 w-5" /></button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-800 bg-[#0D1428] px-2 py-2">
          {EDIT_TOOLS.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} type="button" title={item.label} aria-label={item.label} onClick={() => setTool(item.id)} className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${tool === item.id ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}><Icon className="h-4 w-4" /><span>{item.label}</span></button>;
          })}
          <div className="mx-1 h-7 w-px shrink-0 bg-slate-700" />
          <button type="button" disabled={!canUndo} onClick={() => canvasRef.current?.undo()} title="Desfazer" className="min-h-10 min-w-10 rounded-lg text-slate-200 hover:bg-slate-800 disabled:opacity-30"><Undo2 className="mx-auto h-4 w-4" /></button>
          <button type="button" disabled={!canRedo} onClick={() => canvasRef.current?.redo()} title="Refazer" className="min-h-10 min-w-10 rounded-lg text-slate-200 hover:bg-slate-800 disabled:opacity-30"><Redo2 className="mx-auto h-4 w-4" /></button>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-slate-800 bg-[#0A1020] px-3 py-2">
          <label className="flex items-center gap-2 text-[11px] text-slate-300">Cor <input type="color" value={color} onChange={(event) => setColor(event.target.value)} className="h-8 w-10 rounded border border-slate-600 bg-transparent" /></label>
          <label className="flex min-w-28 flex-1 items-center gap-2 text-[11px] text-slate-300">Tamanho <input type="range" min="1" max="96" value={strokeSize} onChange={(event) => setStrokeSize(Number(event.target.value))} className="min-w-16 flex-1 accent-blue-500" /><span className="w-6 text-right">{strokeSize}</span></label>
          <label className="flex min-w-24 items-center gap-2 text-[11px] text-slate-300">Opacidade <input type="range" min="10" max="100" value={Math.round(opacity * 100)} onChange={(event) => setOpacity(Number(event.target.value) / 100)} className="w-20 accent-blue-500" /></label>
          <button type="button" onClick={() => canvasRef.current?.zoomBy(1.2)} className="rounded-lg px-2 py-1 text-xs text-slate-300 hover:bg-slate-800">+ Zoom</button>
          <button type="button" onClick={() => canvasRef.current?.resetView()} className="rounded-lg px-2 py-1 text-xs text-slate-300 hover:bg-slate-800">{zoom}% · Ajustar</button>
        </div>
        <main className="min-h-0 flex-1">
          {dimensions ? (
            <DrawingCanvas
              ref={canvasRef}
              frameId={`element-edit-${elementId}`}
              frameImageDataUrl={imageDataUrl}
              onionSkinEnabled={false}
              onionSkinPrevOpacity={0}
              onionSkinNextOpacity={0}
              width={dimensions.width}
              height={dimensions.height}
              backgroundColor="transparent"
              tool={tool}
              color={color}
              strokeSize={strokeSize}
              stabilizer={0}
              opacity={opacity}
              isPlaying={false}
              onFrameChange={setEditedImage}
              onPickColor={setColor}
              onHistoryStateChange={(undo, redo) => { setCanUndo(undo); setCanRedo(redo); }}
              onZoomChange={setZoom}
            />
          ) : <div className="flex h-full items-center justify-center text-sm text-slate-400">Abrindo imagem…</div>}
        </main>
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-800 bg-[#0D1428] p-3">
        <p className="text-[11px] text-slate-400">Use dois dedos para aproximar e mover a imagem.</p>
        <button type="button" disabled={!dimensions} onClick={() => onSave(editedImage)} className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"><Check className="h-4 w-4" />Salvar edição</button>
      </footer>
    </div>
  );
};
