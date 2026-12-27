import { Muxer, StreamTarget } from 'mp4-muxer';

export const MP4_FPS = 30;
export const MP4_AUDIO_SAMPLE_RATE = 48_000;
export const MP4_AUDIO_CHANNELS = 1;
export const MP4_AUDIO_FRAME_SAMPLES = 1_024;
export const MP4_PAGE_SIZE = 1024 * 1024; // 1 MiB immutable Blob pages

// Verified ISO/IEC 14496-3 AAC-LC 48 kHz mono silent raw access unit (SCE + TERM)
// and matching AudioSpecificConfig (MPEG-4 Audio Object Type 2, 48 kHz, 1 channel).
const SILENT_AAC_FRAME = new Uint8Array([0x01, 0x18, 0x20, 0x07]);
const AAC_LC_48K_MONO_ASC = new Uint8Array([0x11, 0x88, 0x56, 0xe5, 0x00]);

const BT709_LIMITED_COLOR_SPACE: VideoColorSpaceInit = {
  primaries: 'bt709',
  transfer: 'bt709',
  matrix: 'bt709',
  fullRange: false,
};

export interface Mp4TimelineItem {
  timestampMs: number;
  loadImage: () => Promise<CanvasImageSource & { close?: () => void }>;
}

export interface Mp4VerificationReport {
  durationSec: number;
  videoDurationSec: number;
  audioDurationSec: number;
  moovBeforeMdat: boolean;
  hasMoof: boolean;
  hasVideoTrack: boolean;
  hasAudioTrack: boolean;
  topLevelBoxes: string[];
}

export interface Mp4QualityProfile {
  width: number;
  height: number;
  bitrate: number;
  reduced: boolean;
  label: string;
}

export function normalizeEvenDimensions(width: number, height: number): { width: number; height: number } {
  return {
    width: Math.max(2, Math.round(width) & ~1),
    height: Math.max(2, Math.round(height) & ~1),
  };
}

export function detectMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  if (typeof window !== 'undefined' && navigator.maxTouchPoints > 1 && window.innerWidth <= 900) {
    return true;
  }
  return false;
}

/**
 * Selects a memory-safe resolution and H.264 bitrate based on video length and device class,
 * keeping 2D artwork crisp while preventing Android Chrome renderer OOM crashes on long recordings.
 */
export function selectSafeMp4Profile(params: {
  rawWidth: number;
  rawHeight: number;
  durationMs: number;
  isMobile?: boolean;
}): Mp4QualityProfile {
  const { rawWidth, rawHeight, durationMs } = params;
  const isMobile = params.isMobile ?? detectMobileDevice();
  const durationSec = Math.max(1, durationMs / 1_000);
  const srcW = Math.max(2, Math.round(rawWidth));
  const srcH = Math.max(2, Math.round(rawHeight));
  const longest = Math.max(srcW, srcH);

  let maxLongest: number;
  let minBitrate: number;
  let maxBitrate: number;
  let bitsPerPixel: number;

  if (isMobile) {
    if (durationSec >= 600) {
      maxLongest = 720;
      minBitrate = 550_000;
      maxBitrate = 850_000;
      bitsPerPixel = 1.3;
    } else if (durationSec >= 240) {
      maxLongest = 854;
      minBitrate = 700_000;
      maxBitrate = 1_100_000;
      bitsPerPixel = 1.5;
    } else if (durationSec >= 90) {
      maxLongest = 960;
      minBitrate = 900_000;
      maxBitrate = 1_600_000;
      bitsPerPixel = 1.8;
    } else {
      maxLongest = 1280;
      minBitrate = 1_200_000;
      maxBitrate = 2_500_000;
      bitsPerPixel = 2.2;
    }
  } else if (durationSec >= 600) {
    maxLongest = 960;
    minBitrate = 800_000;
    maxBitrate = 1_500_000;
    bitsPerPixel = 1.6;
  } else if (durationSec >= 180) {
    maxLongest = 1280;
    minBitrate = 1_100_000;
    maxBitrate = 2_400_000;
    bitsPerPixel = 2.0;
  } else {
    maxLongest = 1920;
    minBitrate = 1_800_000;
    maxBitrate = 4_500_000;
    bitsPerPixel = 3.0;
  }

  const scale = longest > maxLongest ? maxLongest / longest : 1;
  const { width, height } = normalizeEvenDimensions(srcW * scale, srcH * scale);
  const rawBitrate = Math.round(width * height * bitsPerPixel);
  const bitrate = Math.max(minBitrate, Math.min(maxBitrate, rawBitrate));
  const reduced = width < srcW - 1 || height < srcH - 1 || (isMobile && durationSec >= 240);
  const mbps = (bitrate / 1_000_000).toFixed(1).replace('.', ',');
  const label = reduced
    ? `${width}×${height} · ${mbps} Mbps (qualidade segura para evitar travamentos)`
    : `${width}×${height} · ${mbps} Mbps`;

  return { width, height, bitrate, reduced, label };
}

/**
 * Streaming paged MP4 writer for mp4-muxer's StreamTarget + reserved fastStart.
 * Keeps ONLY the tiny mutable header pages (ftyp + reserved moov + mdat header) and
 * the single active 1 MiB tail page in RAM. Every completed body page is immediately
 * frozen into an immutable Blob part so there is NEVER a 2x/3x ArrayBuffer spike at 100%.
 */
export class PagedMp4Store {
  private readonly pageSize: number;
  private readonly mutableHeaderPages: number;
  private mutablePages = new Map<number, Uint8Array>();
  private frozenPages = new Map<number, Blob>();
  private activeTailPageIndex = -1;
  private maxPos = 0;

  constructor(reservedHeaderBytes: number, pageSize = MP4_PAGE_SIZE) {
    this.pageSize = pageSize;
    // Keep enough header pages mutable to allow mp4-muxer to patch mdat & write moov at finalize().
    this.mutableHeaderPages = Math.max(
      1,
      Math.ceil((Math.max(0, reservedHeaderBytes) + 256 * 1024) / pageSize)
    );
  }

  private getOrCreateMutablePage(pageIndex: number): Uint8Array {
    let page = this.mutablePages.get(pageIndex);
    if (page) return page;
    if (this.frozenPages.has(pageIndex)) {
      throw new Error('O gravador tentou alterar uma parte já finalizada do vídeo MP4.');
    }
    page = new Uint8Array(this.pageSize);
    this.mutablePages.set(pageIndex, page);
    return page;
  }

  private freezePage(pageIndex: number): void {
    if (pageIndex < this.mutableHeaderPages) return;
    const page = this.mutablePages.get(pageIndex);
    if (!page) return;
    this.mutablePages.delete(pageIndex);
    this.frozenPages.set(pageIndex, new Blob([page as unknown as BlobPart], { type: 'video/mp4' }));
  }

  write(data: Uint8Array, position: number): void {
    if (data.byteLength === 0) return;
    let srcOffset = 0;
    let destPos = position;

    while (srcOffset < data.byteLength) {
      const pageIndex = Math.floor(destPos / this.pageSize);
      const offsetInPage = destPos - pageIndex * this.pageSize;
      const copyLen = Math.min(this.pageSize - offsetInPage, data.byteLength - srcOffset);

      if (pageIndex >= this.mutableHeaderPages) {
        if (this.activeTailPageIndex >= this.mutableHeaderPages && pageIndex > this.activeTailPageIndex) {
          this.freezePage(this.activeTailPageIndex);
        }
        if (pageIndex > this.activeTailPageIndex) {
          this.activeTailPageIndex = pageIndex;
        }
      }

      const page = this.getOrCreateMutablePage(pageIndex);
      page.set(data.subarray(srcOffset, srcOffset + copyLen), offsetInPage);

      srcOffset += copyLen;
      destPos += copyLen;
    }

    if (destPos > this.maxPos) {
      this.maxPos = destPos;
    }
  }

  getTotalBytes(): number {
    return this.maxPos;
  }

  finalize(): { chunks: Blob[]; blob: Blob; totalSizeBytes: number } {
    const totalSize = this.maxPos;
    if (totalSize <= 0) {
      this.dispose();
      return { chunks: [], blob: new Blob([], { type: 'video/mp4' }), totalSizeBytes: 0 };
    }

    const totalPages = Math.ceil(totalSize / this.pageSize);
    const chunks: Blob[] = [];

    for (let i = 0; i < totalPages; i += 1) {
      const pageStart = i * this.pageSize;
      const validLen = Math.min(this.pageSize, totalSize - pageStart);
      const frozen = this.frozenPages.get(i);
      if (frozen) {
        chunks.push(validLen === this.pageSize ? frozen : frozen.slice(0, validLen, 'video/mp4'));
        this.frozenPages.delete(i);
        continue;
      }
      const mutable = this.mutablePages.get(i);
      if (mutable) {
        const view = validLen === mutable.byteLength ? mutable : mutable.subarray(0, validLen);
        chunks.push(new Blob([view as unknown as BlobPart], { type: 'video/mp4' }));
        this.mutablePages.delete(i);
        continue;
      }
      // Sparse untouched region inside reserved header padding -> zero bytes.
      chunks.push(new Blob([new Uint8Array(validLen) as unknown as BlobPart], { type: 'video/mp4' }));
    }

    this.dispose();
    const blob = new Blob(chunks, { type: 'video/mp4' });
    return { chunks, blob, totalSizeBytes: totalSize };
  }

  dispose(): void {
    this.mutablePages.clear();
    this.frozenPages.clear();
    this.activeTailPageIndex = -1;
  }
}

export function hasWebCodecsH264(): boolean {
  return typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';
}

function getCandidateAvcCodecs(width: number, height: number): string[] {
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  // Constrained Baseline / Baseline first so H.264 streams have no B-frames (pts === dts)
  // for maximum compatibility with Android, Instagram, and TikTok.
  if (macroblocks <= 3_600) {
    return [
      'avc1.42E01F',
      'avc1.42001f',
      'avc1.420028',
      'avc1.4d001f',
      'avc1.4d0028',
      'avc1.640028',
      'avc1.42002a',
      'avc1.4d002a',
      'avc1.64002a',
    ];
  }
  if (macroblocks <= 8_160) {
    return [
      'avc1.420028',
      'avc1.42E028',
      'avc1.42002a',
      'avc1.4d0028',
      'avc1.4d002a',
      'avc1.640028',
      'avc1.64002a',
    ];
  }
  return [
    'avc1.420033',
    'avc1.4d0033',
    'avc1.640033',
    'avc1.420032',
    'avc1.4d0032',
    'avc1.640032',
    'avc1.42002a',
    'avc1.4d002a',
    'avc1.64002a',
  ];
}

const encoderConfigCache = new Map<string, Array<{ config: VideoEncoderConfig; width: number; height: number }>>();

async function probeConfigWithTimeout(candidate: VideoEncoderConfig, timeoutMs = 1_500): Promise<VideoEncoderConfig | null> {
  try {
    const support = await Promise.race([
      VideoEncoder.isConfigSupported(candidate),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (support && support.supported) {
      return support.config || candidate;
    }
  } catch {
    // Driver rejected optional fields or timed out; continue probing.
  }
  return null;
}

export async function findCandidateH264EncoderConfigs(
  rawWidth: number,
  rawHeight: number,
  fps = MP4_FPS,
  targetBitrate?: number
): Promise<Array<{ config: VideoEncoderConfig; width: number; height: number }>> {
  if (!hasWebCodecsH264() || typeof VideoEncoder.isConfigSupported !== 'function') {
    return [];
  }
  const { width, height } = normalizeEvenDimensions(rawWidth, rawHeight);
  const bitrate =
    targetBitrate && targetBitrate > 0
      ? Math.round(targetBitrate)
      : Math.max(1_200_000, Math.min(4_500_000, Math.round(width * height * 2.5)));
  const cacheKey = `${width}x${height}x${fps}x${bitrate}`;
  const cached = encoderConfigCache.get(cacheKey);
  if (cached && cached.length > 0) return cached;

  const codecs = getCandidateAvcCodecs(width, height);
  const results: Array<{ config: VideoEncoderConfig; width: number; height: number }> = [];
  const seenKeys = new Set<string>();

  const pushUnique = (config: VideoEncoderConfig) => {
    const key = `${config.codec}|${config.hardwareAcceleration || 'auto'}|${config.bitrateMode || 'def'}|${config.latencyMode || 'def'}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push({ config, width, height });
  };

  // Pass 1: Find fastest working config (no-preference first for widest Android/Desktop reliability).
  const hwOrder: HardwareAcceleration[] = ['no-preference', 'prefer-hardware', 'prefer-software'];
  for (const hardwareAcceleration of hwOrder) {
    let foundForMode = false;
    for (const codec of codecs) {
      const candidate: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        latencyMode: 'realtime',
        bitrateMode: 'variable',
        avc: { format: 'avc' },
      };
      const ok = await probeConfigWithTimeout(candidate);
      if (ok) {
        pushUnique(ok);
        foundForMode = true;
        break;
      }
    }
    if (!foundForMode) {
      for (const codec of codecs) {
        const minimal: VideoEncoderConfig = {
          codec,
          width,
          height,
          bitrate,
          framerate: fps,
          hardwareAcceleration,
          avc: { format: 'avc' },
        };
        const ok = await probeConfigWithTimeout(minimal);
        if (ok) {
          pushUnique(ok);
          break;
        }
      }
    }
    if (results.length >= 2) break;
  }

  // Final minimal fallback without optional fields for older Android WebViews
  if (results.length === 0) {
    for (const codec of codecs) {
      const bare: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        avc: { format: 'avc' },
      };
      const ok = await probeConfigWithTimeout(bare);
      if (ok) {
        pushUnique(ok);
        break;
      }
    }
  }

  if (results.length > 0) {
    encoderConfigCache.set(cacheKey, results);
  }
  return results;
}

export async function findBestH264EncoderConfig(
  rawWidth: number,
  rawHeight: number,
  fps = MP4_FPS
): Promise<{ config: VideoEncoderConfig; width: number; height: number } | null> {
  const candidates = await findCandidateH264EncoderConfigs(rawWidth, rawHeight, fps);
  return candidates[0] || null;
}

export async function decodeBlobToImageSource(
  blob: Blob
): Promise<CanvasImageSource & { close?: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await withTimeout(
        createImageBitmap(blob),
        4_000,
        'Tempo esgotado ao decodificar quadro.'
      );
      return bitmap;
    } catch {
      // Fall back to HTMLImageElement if createImageBitmap fails or times out
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await withTimeout(
      new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = async () => {
          if (typeof el.decode === 'function') {
            try {
              await el.decode();
            } catch {
              // Ready after onload on older WebViews
            }
          }
          resolve(el);
        };
        el.onerror = () => reject(new Error('Não foi possível decodificar um quadro salvo da gravação.'));
        el.src = objectUrl;
      }),
      5_000,
      'Tempo esgotado ao carregar imagem de quadro salvo.'
    );
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function readUint64AsNumber(view: DataView, offset: number): number {
  const high = view.getUint32(offset, false);
  const low = view.getUint32(offset + 4, false);
  return high * 0x100000000 + low;
}

function readAscii(view: DataView, offset: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i += 1) {
    text += String.fromCharCode(view.getUint8(offset + i));
  }
  return text;
}

function parseMoovBuffer(view: DataView, moovStart: number, moovEnd: number): {
  durationSec: number;
  videoDurationSec: number;
  audioDurationSec: number;
  hasVideoTrack: boolean;
  hasAudioTrack: boolean;
} {
  let durationSec = 0;
  let videoDurationSec = 0;
  let audioDurationSec = 0;
  let hasVideoTrack = false;
  let hasAudioTrack = false;
  let mvhdTimescale = 1000;

  let moovPos = moovStart;
  while (moovPos + 8 <= moovEnd) {
    let size = view.getUint32(moovPos, false);
    const type = readAscii(view, moovPos + 4, 4);
    if (size === 0) size = moovEnd - moovPos;
    if (size < 8 || moovPos + size > moovEnd) break;

    if (type === 'mvhd' && moovPos + 28 <= moovEnd) {
      const version = view.getUint8(moovPos + 8);
      if (version === 1 && moovPos + 40 <= moovEnd) {
        mvhdTimescale = view.getUint32(moovPos + 28, false) || 1000;
        const dur = readUint64AsNumber(view, moovPos + 32);
        durationSec = dur / mvhdTimescale;
      } else {
        mvhdTimescale = view.getUint32(moovPos + 20, false) || 1000;
        const dur = view.getUint32(moovPos + 24, false);
        durationSec = dur / mvhdTimescale;
      }
    } else if (type === 'trak') {
      let tkhdDurSec = 0;
      let handler = '';
      let trakPos = moovPos + 8;
      const trakEnd = moovPos + size;
      while (trakPos + 8 <= trakEnd) {
        let tSize = view.getUint32(trakPos, false);
        const tType = readAscii(view, trakPos + 4, 4);
        if (tSize === 0) tSize = trakEnd - trakPos;
        if (tSize < 8 || trakPos + tSize > trakEnd) break;
        if (tType === 'tkhd' && trakPos + 32 <= trakEnd) {
          const version = view.getUint8(trakPos + 8);
          const dur =
            version === 1 && trakPos + 44 <= trakEnd
              ? readUint64AsNumber(view, trakPos + 36)
              : view.getUint32(trakPos + 28, false);
          tkhdDurSec = dur / (mvhdTimescale || 1000);
        } else if (tType === 'mdia') {
          let mdiaPos = trakPos + 8;
          const mdiaEnd = trakPos + tSize;
          while (mdiaPos + 8 <= mdiaEnd) {
            let mSize = view.getUint32(mdiaPos, false);
            const mType = readAscii(view, mdiaPos + 4, 4);
            if (mSize === 0) mSize = mdiaEnd - mdiaPos;
            if (mSize < 8 || mdiaPos + mSize > mdiaEnd) break;
            if (mType === 'hdlr' && mdiaPos + 20 <= mdiaEnd) {
              handler = readAscii(view, mdiaPos + 16, 4);
            }
            mdiaPos += mSize;
          }
        }
        trakPos += tSize;
      }
      if (handler === 'vide') {
        hasVideoTrack = true;
        videoDurationSec = tkhdDurSec;
      } else if (handler === 'soun') {
        hasAudioTrack = true;
        audioDurationSec = tkhdDurSec;
      }
    }
    moovPos += size;
  }

  return { durationSec, videoDurationSec, audioDurationSec, hasVideoTrack, hasAudioTrack };
}

export function verifyMp4Container(buffer: ArrayBuffer): Mp4VerificationReport {
  const view = new DataView(buffer);
  const topLevelBoxes: string[] = [];
  let moovOffset = -1;
  let moovSize = 0;
  let mdatOffset = -1;
  let hasMoof = false;

  let pos = 0;
  while (pos + 8 <= buffer.byteLength) {
    let size = view.getUint32(pos, false);
    const type = readAscii(view, pos + 4, 4);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > buffer.byteLength) break;
      size = readUint64AsNumber(view, pos + 8);
      headerSize = 16;
    } else if (size === 0) {
      size = buffer.byteLength - pos;
    }
    if (size < headerSize || pos + size > buffer.byteLength) break;

    topLevelBoxes.push(type);
    if (type === 'moov') {
      moovOffset = pos;
      moovSize = size;
    } else if (type === 'mdat' && mdatOffset < 0) {
      mdatOffset = pos;
    } else if (type === 'moof') {
      hasMoof = true;
    }
    pos += size;
  }

  const parsed =
    moovOffset >= 0 && moovSize > 8
      ? parseMoovBuffer(view, moovOffset + 8, moovOffset + moovSize)
      : {
          durationSec: 0,
          videoDurationSec: 0,
          audioDurationSec: 0,
          hasVideoTrack: false,
          hasAudioTrack: false,
        };

  return {
    ...parsed,
    moovBeforeMdat: moovOffset >= 0 && mdatOffset > moovOffset,
    hasMoof,
    topLevelBoxes,
  };
}

/**
 * Memory-safe MP4 container verifier that only reads 8–16 byte box headers
 * plus the `moov` metadata slice — NEVER loads the whole MP4 file into RAM.
 */
export async function verifyMp4Blob(blob: Blob): Promise<Mp4VerificationReport> {
  const topLevelBoxes: string[] = [];
  let moovOffset = -1;
  let moovSize = 0;
  let moovHeaderSize = 8;
  let mdatOffset = -1;
  let hasMoof = false;

  let pos = 0;
  const totalSize = blob.size;
  while (pos + 8 <= totalSize) {
    const headerBuf = await blob.slice(pos, Math.min(pos + 16, totalSize)).arrayBuffer();
    if (headerBuf.byteLength < 8) break;
    const view = new DataView(headerBuf);
    let size = view.getUint32(0, false);
    const type = readAscii(view, 4, 4);
    let headerSize = 8;
    if (size === 1) {
      if (headerBuf.byteLength < 16) break;
      size = readUint64AsNumber(view, 8);
      headerSize = 16;
    } else if (size === 0) {
      size = totalSize - pos;
    }
    if (size < headerSize || pos + size > totalSize) break;

    topLevelBoxes.push(type);
    if (type === 'moov') {
      moovOffset = pos;
      moovSize = size;
      moovHeaderSize = headerSize;
    } else if (type === 'mdat' && mdatOffset < 0) {
      mdatOffset = pos;
    } else if (type === 'moof') {
      hasMoof = true;
    }
    pos += size;
  }

  let parsed = {
    durationSec: 0,
    videoDurationSec: 0,
    audioDurationSec: 0,
    hasVideoTrack: false,
    hasAudioTrack: false,
  };

  if (moovOffset >= 0 && moovSize > moovHeaderSize) {
    const moovPayload = await blob
      .slice(moovOffset + moovHeaderSize, moovOffset + moovSize)
      .arrayBuffer();
    parsed = parseMoovBuffer(new DataView(moovPayload), 0, moovPayload.byteLength);
  }

  return {
    ...parsed,
    moovBeforeMdat: moovOffset >= 0 && mdatOffset > moovOffset,
    hasMoof,
    topLevelBoxes,
  };
}

function yieldTick(): Promise<void> {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0));
}

async function waitForVideoEncoderDrain(
  encoder: VideoEncoder,
  maxQueue: number,
  timeoutMs: number,
  errorState: { error: Error | null }
): Promise<void> {
  if (encoder.encodeQueueSize <= maxQueue) return;
  const deadline = Date.now() + timeoutMs;
  while (encoder.encodeQueueSize > maxQueue) {
    if (errorState.error) throw errorState.error;
    if (encoder.state !== 'configured') {
      throw new Error('O codificador de vídeo foi interrompido pelo navegador.');
    }
    if (Date.now() > deadline) {
      throw new Error('O codificador de vídeo demorou demais para responder. Tente novamente mantendo o app aberto.');
    }
    await yieldTick();
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timerId: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timerId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) window.clearTimeout(timerId);
  }
}

export interface EncodedMp4Result {
  blob: Blob;
  chunks: Blob[];
  totalSizeBytes: number;
  durationSec: number;
  report: Mp4VerificationReport;
  quality: Mp4QualityProfile;
}

async function runSingleEncodePass(params: {
  items: Mp4TimelineItem[];
  totalDurationMs: number;
  videoConfig: VideoEncoderConfig;
  quality: Mp4QualityProfile;
  backgroundColor: string;
  onProgress?: (percent: number, message: string) => void;
}): Promise<EncodedMp4Result> {
  const { items, totalDurationMs, videoConfig, quality, backgroundColor, onProgress } = params;
  const outputWidth = quality.width;
  const outputHeight = quality.height;
  const sortedItems = [...items].sort((a, b) => a.timestampMs - b.timestampMs);
  const lastItemTs = sortedItems[sortedItems.length - 1].timestampMs;
  const safeDurationMs = Math.max(1_000, Math.round(totalDurationMs), Math.round(lastItemTs));
  const totalFrames = Math.max(MP4_FPS, Math.ceil((safeDurationMs * MP4_FPS) / 1_000));
  const finalDurationUs = Math.round((totalFrames * 1_000_000) / MP4_FPS);
  const totalAudioFrames = Math.max(
    1,
    Math.ceil((finalDurationUs * MP4_AUDIO_SAMPLE_RATE) / (MP4_AUDIO_FRAME_SAMPLES * 1_000_000))
  );

  // Reserve moov header space upfront so mp4-muxer streams mdat directly into 1 MiB Blob pages
  // WITHOUT keeping the whole video in RAM, while keeping `moov` BEFORE `mdat` (faststart)!
  const expectedVideoChunks = totalFrames + 8;
  const expectedAudioChunks = totalAudioFrames + 8;
  // Conservative estimate: ~40 bytes per sample entry in moov + 64 KiB fixed headers/sps/pps/esds.
  const estimatedHeaderReserveBytes = (expectedVideoChunks + expectedAudioChunks) * 40 + 64 * 1024;
  const pagedStore = new PagedMp4Store(estimatedHeaderReserveBytes, MP4_PAGE_SIZE);

  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = outputWidth;
  stageCanvas.height = outputHeight;
  const stageCtx = stageCanvas.getContext('2d', { alpha: false });
  if (!stageCtx) {
    pagedStore.dispose();
    throw new Error('Não foi possível criar a superfície de vídeo (Canvas 2D).');
  }
  stageCtx.imageSmoothingEnabled = true;
  stageCtx.imageSmoothingQuality = 'high';
  const fillBg = !backgroundColor || backgroundColor === 'transparent' ? '#FFFFFF' : backgroundColor;

  const target = new StreamTarget({
    chunked: false,
    onData: (data, position) => {
      pagedStore.write(data, position);
    },
  });

  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width: outputWidth,
      height: outputHeight,
      frameRate: MP4_FPS,
    },
    audio: {
      codec: 'aac',
      numberOfChannels: MP4_AUDIO_CHANNELS,
      sampleRate: MP4_AUDIO_SAMPLE_RATE,
    },
    fastStart: {
      expectedVideoChunks,
      expectedAudioChunks,
    },
    firstTimestampBehavior: 'strict',
  });

  const firstAudioMeta: EncodedAudioChunkMetadata = {
    decoderConfig: {
      codec: 'mp4a.40.2',
      numberOfChannels: MP4_AUDIO_CHANNELS,
      sampleRate: MP4_AUDIO_SAMPLE_RATE,
      description: AAC_LC_48K_MONO_ASC,
    },
  };
  let audioFrameIdx = 0;
  let prevAudioTimestampUs = 0;

  const pushNextSilentAudioFrame = () => {
    const timestampUs = Math.round(
      (audioFrameIdx * MP4_AUDIO_FRAME_SAMPLES * 1_000_000) / MP4_AUDIO_SAMPLE_RATE
    );
    const nextTimestampUs = Math.round(
      ((audioFrameIdx + 1) * MP4_AUDIO_FRAME_SAMPLES * 1_000_000) / MP4_AUDIO_SAMPLE_RATE
    );
    const safeTs = audioFrameIdx === 0 ? 0 : Math.max(prevAudioTimestampUs + 1, timestampUs);
    const duration = Math.max(1, nextTimestampUs - safeTs);
    prevAudioTimestampUs = safeTs;
    muxer.addAudioChunkRaw(
      SILENT_AAC_FRAME,
      'key',
      safeTs,
      duration,
      audioFrameIdx === 0 ? firstAudioMeta : undefined
    );
    audioFrameIdx += 1;
  };

  const errorState: { error: Error | null } = { error: null };
  let firstRawVideoTsUs: number | null = null;
  let lastVideoChunkTsUs = -1;
  let chunksReceived = 0;
  const nominalFrameDurationUs = Math.round(1_000_000 / MP4_FPS);

  const videoEncoder = new VideoEncoder({
    output: (chunk, metadata) => {
      try {
        if (firstRawVideoTsUs === null) {
          firstRawVideoTsUs = chunk.timestamp;
        }
        let monoTsUs =
          lastVideoChunkTsUs < 0
            ? 0
            : Math.max(lastVideoChunkTsUs + 1, chunk.timestamp - firstRawVideoTsUs);
        if (lastVideoChunkTsUs >= 0 && monoTsUs <= lastVideoChunkTsUs) {
          monoTsUs = lastVideoChunkTsUs + nominalFrameDurationUs;
        }
        lastVideoChunkTsUs = monoTsUs;
        chunksReceived += 1;

        const safeMeta: EncodedVideoChunkMetadata | undefined = metadata
          ? {
              ...metadata,
              decoderConfig: metadata.decoderConfig
                ? {
                    ...metadata.decoderConfig,
                    colorSpace: BT709_LIMITED_COLOR_SPACE,
                  }
                : undefined,
            }
          : undefined;
        muxer.addVideoChunk(chunk, safeMeta, monoTsUs);
      } catch (err) {
        errorState.error = err instanceof Error ? err : new Error('Erro ao empacotar quadro H.264 no MP4.');
      }
    },
    error: (err) => {
      errorState.error = err instanceof Error ? err : new Error('Falha no codificador de vídeo H.264.');
    },
  });

  let activeSource: (CanvasImageSource & { close?: () => void }) | null = null;
  let loadedItemIdx = -1;

  const paintSnapshotAt = async (idx: number) => {
    if (idx === loadedItemIdx && activeSource) return;
    const nextSource = await sortedItems[idx].loadImage();
    if (activeSource && typeof activeSource.close === 'function') {
      try {
        activeSource.close();
      } catch {
        // ignore close errors
      }
    }
    activeSource = nextSource;
    loadedItemIdx = idx;
    stageCtx.fillStyle = fillBg;
    stageCtx.fillRect(0, 0, outputWidth, outputHeight);
    stageCtx.drawImage(nextSource, 0, 0, outputWidth, outputHeight);
  };

  try {
    onProgress?.(5, `Preparando quadros (${quality.label})...`);
    videoEncoder.configure(videoConfig);
    if (videoEncoder.state !== 'configured') {
      throw new Error('O codificador H.264 não pôde ser configurado neste dispositivo.');
    }

    let snapshotIdx = 0;
    await paintSnapshotAt(0);

    const encodeStartedAt = Date.now();
    let lastYieldAt = encodeStartedAt;
    let lastReportedPct = -1;

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx += 1) {
      if (errorState.error) throw errorState.error;
      if (videoEncoder.state !== 'configured') {
        throw new Error('O codificador de vídeo encerrou antes de concluir.');
      }
      if (chunksReceived === 0 && frameIdx > 20 && Date.now() - encodeStartedAt > 6_000) {
        throw new Error('O codificador de vídeo não emitiu quadros a tempo.');
      }

      const timestampUs = Math.round((frameIdx * 1_000_000) / MP4_FPS);
      const nextTimestampUs = Math.round(((frameIdx + 1) * 1_000_000) / MP4_FPS);
      const durationUs = Math.max(1, nextTimestampUs - timestampUs);
      const timestampMs = timestampUs / 1_000;

      while (
        snapshotIdx + 1 < sortedItems.length &&
        sortedItems[snapshotIdx + 1].timestampMs <= timestampMs
      ) {
        snapshotIdx += 1;
      }
      if (snapshotIdx !== loadedItemIdx) {
        await paintSnapshotAt(snapshotIdx);
      }

      const videoFrame = new VideoFrame(stageCanvas, {
        timestamp: timestampUs,
        duration: durationUs,
      });
      try {
        const isKeyFrame = frameIdx === 0 || frameIdx % (MP4_FPS * 2) === 0;
        videoEncoder.encode(videoFrame, { keyFrame: isKeyFrame });
      } finally {
        videoFrame.close();
      }

      // Interleave silent AAC-LC frames steadily during encoding instead of dumping thousands at 96%.
      while (
        audioFrameIdx < totalAudioFrames &&
        Math.round((audioFrameIdx * MP4_AUDIO_FRAME_SAMPLES * 1_000_000) / MP4_AUDIO_SAMPLE_RATE) <=
          timestampUs
      ) {
        pushNextSilentAudioFrame();
      }

      if (videoEncoder.encodeQueueSize > 6) {
        await waitForVideoEncoderDrain(videoEncoder, 3, 12_000, errorState);
      }

      const pct = Math.min(89, Math.round((frameIdx / totalFrames) * 83) + 6);
      const now = Date.now();
      if (pct !== lastReportedPct && now - lastYieldAt >= 120) {
        lastReportedPct = pct;
        lastYieldAt = now;
        onProgress?.(pct, `Gerando vídeo MP4... (${frameIdx + 1}/${totalFrames})`);
        await yieldTick();
      }
    }

    // Release active decoded bitmap immediately once all video frames are submitted.
    const sourceToClose = activeSource as (CanvasImageSource & { close?: () => void }) | null;
    if (sourceToClose && typeof sourceToClose.close === 'function') {
      try {
        sourceToClose.close();
      } catch {
        // ignore close errors
      }
    }
    activeSource = null;

    onProgress?.(90, 'Finalizando codificação de vídeo...');
    await yieldTick();
    await withTimeout(
      videoEncoder.flush(),
      25_000,
      'A finalização do vídeo demorou demais. Sua gravação continua salva para tentar novamente.'
    );
    if (errorState.error) throw errorState.error;
    if (chunksReceived === 0) {
      throw new Error('O codificador não gerou quadros de vídeo H.264.');
    }

    // Flush any remaining tail silent AAC frames.
    while (audioFrameIdx < totalAudioFrames) {
      pushNextSilentAudioFrame();
      if (audioFrameIdx % 500 === 0) {
        await yieldTick();
      }
    }

    onProgress?.(92, 'Finalizando arquivo MP4...');
    await yieldTick();
    muxer.finalize();

    const { chunks, blob, totalSizeBytes } = pagedStore.finalize();
    if (totalSizeBytes < 1_024) {
      throw new Error('O arquivo MP4 gerado ficou vazio.');
    }

    onProgress?.(94, 'Verificando integridade do arquivo MP4...');
    await yieldTick();
    const report = await verifyMp4Blob(blob);

    if (report.hasMoof) {
      throw new Error('O MP4 gerado ficou fragmentado. Tente gerar novamente.');
    }
    if (!report.moovBeforeMdat) {
      throw new Error('Falha ao posicionar os metadados (moov) no início do MP4.');
    }
    if (!report.hasVideoTrack || !report.hasAudioTrack) {
      throw new Error('O MP4 gerado está sem faixa de vídeo H.264 ou áudio AAC.');
    }
    if (report.durationSec <= 0 || report.videoDurationSec <= 0 || report.audioDurationSec <= 0) {
      throw new Error('A duração do MP4 gerado ficou inválida (0s).');
    }

    // Intentionally stop at 94% here: 100% is ONLY emitted after IndexedDB save & download URL are ready.
    return { blob, chunks, totalSizeBytes, durationSec: report.durationSec, report, quality };
  } finally {
    const remainingSource = activeSource as (CanvasImageSource & { close?: () => void }) | null;
    if (remainingSource && typeof remainingSource.close === 'function') {
      try {
        remainingSource.close();
      } catch {
        // ignore close errors
      }
    }
    activeSource = null;
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore close errors
    }
    // Release backing bitmap/GPU texture memory immediately on Android Chrome.
    stageCanvas.width = 0;
    stageCanvas.height = 0;
    pagedStore.dispose();
  }
}

/**
 * Encodes a sequence of timestamped artwork snapshots into a standard,
 * non-fragmented, faststart MP4 (moov before mdat):
 *   - H.264 (AVC Baseline/Main/High), yuv420p limited range (BT.709 nclx, fullRange=false)
 *   - Even dimensions, constant 30 fps, automatic mobile/long-video safe resolution & bitrate
 *   - AAC-LC 48 kHz mono silent track interleaved during encoding
 *   - Streaming 1 MiB Blob pages via StreamTarget + reserved fastStart (NO ArrayBuffer doubling!)
 *   - Low-memory MP4 verification using Blob.slice() headers only
 */
export async function encodeTimelineToStandardMp4(params: {
  items: Mp4TimelineItem[];
  totalDurationMs: number;
  width: number;
  height: number;
  backgroundColor: string;
  onProgress?: (percent: number, message: string) => void;
}): Promise<EncodedMp4Result> {
  const { items, totalDurationMs, backgroundColor, onProgress } = params;
  if (!items.length) {
    throw new Error('A gravação não possui quadros salvos para gerar o vídeo.');
  }

  const quality = selectSafeMp4Profile({
    rawWidth: params.width,
    rawHeight: params.height,
    durationMs: totalDurationMs,
  });

  const candidates = await findCandidateH264EncoderConfigs(
    quality.width,
    quality.height,
    MP4_FPS,
    quality.bitrate
  );
  if (!candidates.length) {
    throw new Error(
      'Este navegador não disponibilizou codificação H.264 (MP4). Sua gravação continua salva localmente — abra no Chrome/Edge atualizado para finalizar em MP4.'
    );
  }

  let lastError: Error | null = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const pick = candidates[i];
    if (i > 0) {
      onProgress?.(5, 'Tentando codificador alternativo compatível...');
    }
    try {
      return await runSingleEncodePass({
        items,
        totalDurationMs,
        videoConfig: pick.config,
        quality: {
          ...quality,
          width: pick.width,
          height: pick.height,
        },
        backgroundColor,
        onProgress,
      });
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Falha ao gerar o vídeo MP4.');
    }
  }

  throw lastError || new Error('Falha ao gerar o vídeo MP4. Sua gravação continua salva.');
}
