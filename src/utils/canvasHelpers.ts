import { AnimationFrame, SceneElement } from '../types/studio';

export function createId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createBlankDataUrl(width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.toDataURL('image/png');
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:/i.test(src) && typeof window !== 'undefined' && !src.startsWith(window.location.origin)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = async () => {
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch {
          // Some browsers throw on decode() for SVG data URLs even when ready to draw.
        }
      }
      resolve(img);
    };
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Composites an animation frame (with optional background color) into a target canvas.
 */
export async function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  frame: AnimationFrame,
  width: number,
  height: number,
  backgroundColor: string
): Promise<void> {
  ctx.clearRect(0, 0, width, height);
  if (backgroundColor && backgroundColor !== 'transparent') {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, width, height);
  }
  if (frame.imageDataUrl) {
    try {
      const img = await loadImage(frame.imageDataUrl);
      ctx.drawImage(img, 0, 0, width, height);
    } catch {
      // Ignore corrupt/empty data URLs gracefully
    }
  }
}

/**
 * Generates a small thumbnail (max 240px) with background for project cards.
 */
export async function generateThumbnailDataUrl(
  frame: AnimationFrame,
  width: number,
  height: number,
  backgroundColor: string
): Promise<string> {
  const maxDim = 240;
  const scale = Math.min(maxDim / width, maxDim / height, 1);
  const tw = Math.max(1, Math.round(width * scale));
  const th = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d');
  if (!ctx) return frame.imageDataUrl || '';

  if (backgroundColor && backgroundColor !== 'transparent') {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, tw, th);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, tw, th);
  }

  if (frame.imageDataUrl) {
    try {
      const img = await loadImage(frame.imageDataUrl);
      ctx.drawImage(img, 0, 0, tw, th);
    } catch {
      // Ignore an invalid base image but still render independent layers.
    }
  }

  for (const element of (frame.elements || []) as SceneElement[]) {
    if (!element.visible || !element.imageDataUrl) continue;
    try {
      const image = await loadImage(element.imageDataUrl);
      const pivotX = element.pivotX ?? 0.5;
      const pivotY = element.pivotY ?? 0.5;
      const boxW = Math.max(1, element.width * scale);
      const boxH = Math.max(1, element.height * scale);
      const natW = image.naturalWidth || image.width || boxW;
      const natH = image.naturalHeight || image.height || boxH;
      const containScale = natW > 0 && natH > 0 ? Math.min(boxW / natW, boxH / natH) : 1;
      const drawW = natW > 0 && natH > 0 ? natW * containScale : boxW;
      const drawH = natW > 0 && natH > 0 ? natH * containScale : boxH;
      const offsetX = (boxW - drawW) / 2;
      const offsetY = (boxH - drawH) / 2;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, element.opacity ?? 1));
      ctx.translate((element.x + pivotX * element.width) * scale, (element.y + pivotY * element.height) * scale);
      ctx.rotate(((element.rotation || 0) * Math.PI) / 180);
      ctx.drawImage(image, -pivotX * boxW + offsetX, -pivotY * boxH + offsetY, drawW, drawH);
      ctx.restore();
    } catch {
      // Skip only the invalid layer; keep the rest of the preview.
    }
  }
  return canvas.toDataURL('image/png');
}

/**
 * Fast scanline flood fill on Canvas 2D ImageData.
 */
export function floodFillImageData(
  imageData: ImageData,
  startX: number,
  startY: number,
  fillHex: string,
  fillAlpha = 255,
  tolerance = 32
): boolean {
  const { width, height, data } = imageData;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return false;

  const cleanHex = fillHex.replace('#', '');
  const fullHex =
    cleanHex.length === 3
      ? cleanHex
          .split('')
          .map((c) => c + c)
          .join('')
      : cleanHex;
  const fr = parseInt(fullHex.slice(0, 2), 16) || 0;
  const fg = parseInt(fullHex.slice(2, 4), 16) || 0;
  const fb = parseInt(fullHex.slice(4, 6), 16) || 0;
  const fa = Math.max(0, Math.min(255, Math.round(fillAlpha)));

  const startIdx = (sy * width + sx) * 4;
  const tr = data[startIdx];
  const tg = data[startIdx + 1];
  const tb = data[startIdx + 2];
  const ta = data[startIdx + 3];

  if (
    Math.abs(tr - fr) <= 2 &&
    Math.abs(tg - fg) <= 2 &&
    Math.abs(tb - fb) <= 2 &&
    Math.abs(ta - fa) <= 2
  ) {
    return false;
  }

  const matchesTarget = (idx: number) => {
    const dr = Math.abs(data[idx] - tr);
    const dg = Math.abs(data[idx + 1] - tg);
    const db = Math.abs(data[idx + 2] - tb);
    const da = Math.abs(data[idx + 3] - ta);
    return dr <= tolerance && dg <= tolerance && db <= tolerance && da <= tolerance;
  };

  const visited = new Uint8Array(width * height);
  const stack: number[] = [sx, sy];

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    let lx = x;

    while (lx >= 0 && !visited[y * width + lx] && matchesTarget((y * width + lx) * 4)) {
      lx--;
    }
    lx++;

    let spanAbove = false;
    let spanBelow = false;

    while (lx < width && !visited[y * width + lx] && matchesTarget((y * width + lx) * 4)) {
      const pIdx = y * width + lx;
      const dIdx = pIdx * 4;
      visited[pIdx] = 1;
      data[dIdx] = fr;
      data[dIdx + 1] = fg;
      data[dIdx + 2] = fb;
      data[dIdx + 3] = fa;

      if (y > 0) {
        const upIdx = (y - 1) * width + lx;
        const upMatches = !visited[upIdx] && matchesTarget(upIdx * 4);
        if (!spanAbove && upMatches) {
          stack.push(lx, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatches) {
          spanAbove = false;
        }
      }

      if (y < height - 1) {
        const downIdx = (y + 1) * width + lx;
        const downMatches = !visited[downIdx] && matchesTarget(downIdx * 4);
        if (!spanBelow && downMatches) {
          stack.push(lx, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatches) {
          spanBelow = false;
        }
      }

      lx++;
    }
  }

  return true;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}
