/**
 * Pure TypeScript Animated GIF89a Encoder.
 * Works offline on Android mobile and desktop browsers without WASM or external servers.
 */

export interface GifFrameInput {
  rgba: Uint8ClampedArray;
  delayCs: number; // delay in 1/100ths of a second
}

function writeString(buf: number[], str: string): void {
  for (let i = 0; i < str.length; i++) {
    buf.push(str.charCodeAt(i) & 0xff);
  }
}

function writeShortLE(buf: number[], val: number): void {
  buf.push(val & 0xff, (val >> 8) & 0xff);
}

/**
 * Builds a 256-color global palette:
 * 216 web-safe 6x6x6 RGB cube + 40 fine grayscale & lapis-blue accents.
 */
function buildGlobalPalette(): Uint8Array {
  const palette = new Uint8Array(256 * 3);
  let idx = 0;

  // 6x6x6 uniform color cube (216 colors)
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette[idx * 3] = Math.round((r * 255) / 5);
        palette[idx * 3 + 1] = Math.round((g * 255) / 5);
        palette[idx * 3 + 2] = Math.round((b * 255) / 5);
        idx++;
      }
    }
  }

  // 40 extra ramp colors (grayscale + studio lapis blues)
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i * 255) / 39);
    palette[idx * 3] = v;
    palette[idx * 3 + 1] = v;
    palette[idx * 3 + 2] = v;
    idx++;
  }

  return palette;
}

function quantizeFrame(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const totalPixels = width * height;
  const indices = new Uint8Array(totalPixels);

  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];

    // Near-grayscale check for smooth anti-aliased strokes
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    if (maxC - minC <= 6) {
      const gray = Math.round((r + g + b) / 3);
      indices[i] = 216 + Math.min(39, Math.round((gray * 39) / 255));
    } else {
      const rq = Math.round((r * 5) / 255);
      const gq = Math.round((g * 5) / 255);
      const bq = Math.round((b * 5) / 255);
      indices[i] = rq * 36 + gq * 6 + bq;
    }
  }

  return indices;
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): number[] {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let maxCodeForSize = (1 << codeSize) - 1;

  // Dictionary stored as flat map using numeric key: (prefix << 8) | suffix
  let dict = new Map<number, number>();
  const resetDict = () => {
    dict = new Map<number, number>();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
    maxCodeForSize = (1 << codeSize) - 1;
  };

  const bytes: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const emitCode = (code: number) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  emitCode(clearCode);

  if (indices.length === 0) {
    emitCode(eoiCode);
    if (bitCount > 0) bytes.push(bitBuffer & 0xff);
    return bytes;
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const suffix = indices[i];
    const key = (prefix << 8) | suffix;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      emitCode(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > maxCodeForSize && codeSize < 12) {
          codeSize++;
          maxCodeForSize = (1 << codeSize) - 1;
        }
      } else {
        emitCode(clearCode);
        resetDict();
      }
      prefix = suffix;
    }
  }

  emitCode(prefix);
  emitCode(eoiCode);
  if (bitCount > 0) {
    bytes.push(bitBuffer & 0xff);
  }

  return bytes;
}

export function encodeAnimatedGif(
  width: number,
  height: number,
  frames: GifFrameInput[]
): Blob {
  const out: number[] = [];
  const palette = buildGlobalPalette();

  // Header
  writeString(out, 'GIF89a');

  // Logical Screen Descriptor
  writeShortLE(out, width);
  writeShortLE(out, height);
  // Global Color Table flag (1), Color Res (7), Sort (0), Size of GCT (7 => 256 colors)
  out.push(0xf7);
  out.push(0x00); // Background color index
  out.push(0x00); // Pixel aspect ratio

  // Global Color Table (256 * 3 bytes)
  for (let i = 0; i < palette.length; i++) {
    out.push(palette[i]);
  }

  // Netscape 2.0 Application Extension for infinite loop
  out.push(0x21, 0xff, 0x0b);
  writeString(out, 'NETSCAPE2.0');
  out.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const frame of frames) {
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04);
    out.push(0x04); // Disposal method: do not dispose (overwrite full frame)
    writeShortLE(out, Math.max(2, frame.delayCs));
    out.push(0x00); // Transparent color index (unused)
    out.push(0x00); // Block terminator

    // Image Descriptor
    out.push(0x2c);
    writeShortLE(out, 0);
    writeShortLE(out, 0);
    writeShortLE(out, width);
    writeShortLE(out, height);
    out.push(0x00); // No local color table

    // LZW Image Data
    const minCodeSize = 8;
    out.push(minCodeSize);
    const indices = quantizeFrame(frame.rgba, width, height);
    const lzwBytes = lzwEncode(indices, minCodeSize);

    // Write in sub-blocks of max 255 bytes
    for (let i = 0; i < lzwBytes.length; i += 255) {
      const chunkLen = Math.min(255, lzwBytes.length - i);
      out.push(chunkLen);
      for (let j = 0; j < chunkLen; j++) {
        out.push(lzwBytes[i + j]);
      }
    }
    out.push(0x00); // Block terminator
  }

  // Trailer
  out.push(0x3b);

  return new Blob([new Uint8Array(out)], { type: 'image/gif' });
}
