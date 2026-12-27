export const ULTRA_FINE_MIN = 0.2;
export const ULTRA_FINE_MAX = 4.0;
export const ULTRA_FINE_STEP = 0.1;
export const ULTRA_FINE_DEFAULT = 0.6;
export const ULTRA_FINE_PRESETS = [0.3, 0.6, 1.0, 1.8, 3.0] as const;

export function clampUltraFineSize(size: number): number {
  const rounded = Math.round(size * 10) / 10;
  return Math.max(ULTRA_FINE_MIN, Math.min(ULTRA_FINE_MAX, rounded));
}

/**
 * Computes stroke width for Lápis Ultrafino without clamping to >= 1 px,
 * keeping delicate sub-pixel/hairline strokes clearly thinner than regular pencils.
 */
export function computeUltraFineWidth(
  size: number,
  pressure = 0.5,
  pointerType: string = 'touch'
): number {
  const base = clampUltraFineSize(size);
  if (pointerType === 'pen' && pressure > 0) {
    return base * (0.85 + Math.min(1, pressure) * 0.3);
  }
  return base;
}

export interface BezierPoint {
  x: number;
  y: number;
}

export interface BezierNode {
  x: number;
  y: number;
  /** Incoming control handle (absolute canvas coordinates). */
  inHandle: BezierPoint | null;
  /** Outgoing control handle (absolute canvas coordinates). */
  outHandle: BezierPoint | null;
}

export interface BezierPathState {
  nodes: BezierNode[];
  closed: boolean;
  filled: boolean;
}

export interface BezierUiSummary {
  nodeCount: number;
  closed: boolean;
  filled: boolean;
}

export type BezierHandleKind = 'in' | 'out';

export interface BezierHandleHit {
  nodeIndex: number;
  kind: BezierHandleKind;
}

export const EMPTY_BEZIER_STATE: BezierPathState = {
  nodes: [],
  closed: false,
  filled: false,
};

export function createBezierNode(x: number, y: number): BezierNode {
  return { x, y, inHandle: null, outHandle: null };
}

export function summarizeBezierState(state: BezierPathState): BezierUiSummary {
  return {
    nodeCount: state.nodes.length,
    closed: state.closed,
    filled: state.closed && state.filled,
  };
}

/** Computes symmetric control handles when dragging out from a newly placed anchor. */
export function computeMirroredHandles(
  anchor: BezierPoint,
  dragPoint: BezierPoint
): { inHandle: BezierPoint; outHandle: BezierPoint } {
  const dx = dragPoint.x - anchor.x;
  const dy = dragPoint.y - anchor.y;
  return {
    outHandle: { x: anchor.x + dx, y: anchor.y + dy },
    inHandle: { x: anchor.x - dx, y: anchor.y - dy },
  };
}

/** Moves an anchor node along with its directional handles. */
export function translateBezierNode(node: BezierNode, nextX: number, nextY: number): BezierNode {
  const dx = nextX - node.x;
  const dy = nextY - node.y;
  return {
    x: nextX,
    y: nextY,
    inHandle: node.inHandle ? { x: node.inHandle.x + dx, y: node.inHandle.y + dy } : null,
    outHandle: node.outHandle ? { x: node.outHandle.x + dx, y: node.outHandle.y + dy } : null,
  };
}

export function undoLastBezierNode(state: BezierPathState): BezierPathState {
  if (state.nodes.length === 0) return EMPTY_BEZIER_STATE;
  const nodes = state.nodes.slice(0, -1);
  if (nodes.length < 3) {
    return { nodes, closed: false, filled: false };
  }
  return { ...state, nodes };
}

export function toggleBezierClosed(state: BezierPathState): BezierPathState {
  if (state.closed) {
    return { ...state, closed: false, filled: false };
  }
  if (state.nodes.length < 3) {
    return state;
  }
  return { ...state, closed: true };
}

export function toggleBezierFilled(state: BezierPathState): BezierPathState {
  if (!state.closed || state.nodes.length < 3) {
    return { ...state, filled: false };
  }
  return { ...state, filled: !state.filled };
}

export function hitTestBezierHandle(
  nodes: BezierNode[],
  pt: BezierPoint,
  hitRadius: number
): BezierHandleHit | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node.outHandle && Math.hypot(pt.x - node.outHandle.x, pt.y - node.outHandle.y) <= hitRadius) {
      return { nodeIndex: i, kind: 'out' };
    }
    if (node.inHandle && Math.hypot(pt.x - node.inHandle.x, pt.y - node.inHandle.y) <= hitRadius) {
      return { nodeIndex: i, kind: 'in' };
    }
  }
  return null;
}

export function hitTestBezierAnchor(
  nodes: BezierNode[],
  pt: BezierPoint,
  hitRadius: number
): number | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (Math.hypot(pt.x - node.x, pt.y - node.y) <= hitRadius) {
      return i;
    }
  }
  return null;
}

export function traceBezierPath(
  ctx: Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'bezierCurveTo' | 'closePath'>,
  state: BezierPathState
): boolean {
  const { nodes, closed } = state;
  if (nodes.length < 2) return false;

  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y);

  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1];
    const curr = nodes[i];
    const cp1 = prev.outHandle ?? prev;
    const cp2 = curr.inHandle ?? curr;
    ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, curr.x, curr.y);
  }

  if (closed && nodes.length >= 3) {
    const last = nodes[nodes.length - 1];
    const first = nodes[0];
    const cp1 = last.outHandle ?? last;
    const cp2 = first.inHandle ?? first;
    ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, first.x, first.y);
    ctx.closePath();
  }

  return true;
}

export interface BezierRenderStyle {
  color: string;
  strokeSize: number;
  opacity: number;
}

/**
 * Renders the finalized Bézier path cleanly onto the active drawing canvas.
 * Never draws anchors, handles, or UI guides.
 */
export function rasterizeBezierPath(
  ctx: CanvasRenderingContext2D,
  state: BezierPathState,
  style: BezierRenderStyle
): boolean {
  if (state.nodes.length < 2) return false;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = style.color;
  ctx.fillStyle = style.color;
  ctx.globalAlpha = style.opacity;
  ctx.lineWidth = Math.max(0.5, style.strokeSize);

  const traced = traceBezierPath(ctx, state);
  if (traced) {
    if (state.closed && state.filled && state.nodes.length >= 3) {
      ctx.fill();
    }
    ctx.stroke();
  }
  ctx.restore();
  return traced;
}

/**
 * Renders the live Bézier curve preview + zoom-compensated anchor points and directional handles
 * onto the non-destructive overlay preview canvas.
 */
export function renderBezierPreview(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: BezierPathState,
  style: BezierRenderStyle,
  uiScale: number
): void {
  ctx.clearRect(0, 0, width, height);
  if (state.nodes.length === 0) return;

  const scale = Math.max(0.25, uiScale);
  const guideWidth = Math.max(1, 1.5 * scale);
  const handleRadius = Math.max(3, 5.5 * scale);
  const anchorRadius = Math.max(3.5, 6.5 * scale);
  const ringWidth = Math.max(1, 2 * scale);

  // 1. Path stroke & optional fill preview
  if (state.nodes.length >= 2) {
    rasterizeBezierPath(ctx, state, style);
  }

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  // 2. Directional handle lines & knobs
  state.nodes.forEach((node) => {
    const drawHandle = (handle: BezierPoint) => {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.9)';
      ctx.lineWidth = guideWidth;
      ctx.moveTo(node.x, node.y);
      ctx.lineTo(handle.x, handle.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(handle.x, handle.y, handleRadius, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = ringWidth;
      ctx.strokeStyle = '#7C3AED';
      ctx.stroke();
    };

    if (node.inHandle) drawHandle(node.inHandle);
    if (node.outHandle) drawHandle(node.outHandle);
  });

  // 3. Anchor points (first highlighted emerald when closable, last highlighted lazúli blue)
  const canCloseOnFirst = state.nodes.length >= 3 && !state.closed;
  const lastIndex = state.nodes.length - 1;

  state.nodes.forEach((node, index) => {
    const isFirst = index === 0;
    const isLast = index === lastIndex;
    const fill = isFirst && canCloseOnFirst ? '#10B981' : isLast ? '#2563EB' : '#FFFFFF';
    const stroke = isFirst && canCloseOnFirst ? '#ECFDF5' : isLast ? '#E0F2FE' : '#1D4ED8';

    ctx.beginPath();
    if (isLast && !state.closed) {
      ctx.arc(node.x, node.y, anchorRadius * 1.15, 0, Math.PI * 2);
    } else if (isFirst && canCloseOnFirst) {
      ctx.arc(node.x, node.y, anchorRadius * 1.25, 0, Math.PI * 2);
    } else {
      ctx.arc(node.x, node.y, anchorRadius, 0, Math.PI * 2);
    }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = ringWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  });

  ctx.restore();
}
