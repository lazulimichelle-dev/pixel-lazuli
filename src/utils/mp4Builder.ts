import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export const MP4_FPS = 30;
export const MP4_AUDIO_SAMPLE_RATE = 48_000;
export const MP4_AUDIO_CHANNELS = 1;
export const MP4_AUDIO_FRAME_SAMPLES = 1_024;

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

export function normalizeEvenDimensions(width: number, height: number): { width: number; height: number } {
  return {
    width: Math.max(2, Math.round(width) & ~1),
    height: Math.max(2, Math.round(height) & ~1),
  };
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
  fps = MP4_FPS
): Promise<Array<{ config: VideoEncoderConfig; width: number; height: number }>> {
  if (!hasWebCodecsH264() || typeof VideoEncoder.isConfigSupported !== 'function') {
    return [];
  }
  const { width, height } = normalizeEvenDimensions(rawWidth, rawHeight);
  const cacheKey = `${width}x${height}x${fps}`;
  const cached = encoderConfigCache.get(cacheKey);
  if (cached && cached.length > 0) return cached;

  const bitrate = Math.max(1_800_000, Math.min(5_500_000, Math.round(width * height * 3.5)));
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
    // Keep up to 2 distinct candidates (primary + fallback).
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

  let durationSec = 0;
  let videoDurationSec = 0;
  let audioDurationSec = 0;
  let hasVideoTrack = false;
  let hasAudioTrack = false;
  let mvhdTimescale = 1000;

  if (moovOffset >= 0 && moovSize > 8) {
    let moovPos = moovOffset + 8;
    const moovEnd = moovOffset + moovSize;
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
  }

  return {
    durationSec,
    videoDurationSec,
    audioDurationSec,
    moovBeforeMdat: moovOffset >= 0 && mdatOffset > moovOffset,
    hasMoof,
    hasVideoTrack,
    hasAudioTrack,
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

function appendSilentAacTrack(muxer: Muxer<ArrayBufferTarget>, durationUs: number): void {
  const totalAudioFrames = Math.max(
    1,
    Math.ceil((durationUs * MP4_AUDIO_SAMPLE_RATE) / (MP4_AUDIO_FRAME_SAMPLES * 1_000_000))
  );
  const firstMeta: EncodedAudioChunkMetadata = {
    decoderConfig: {
      codec: 'mp4a.40.2',
      numberOfChannels: MP4_AUDIO_CHANNELS,
      sampleRate: MP4_AUDIO_SAMPLE_RATE,
      description: AAC_LC_48K_MONO_ASC,
    },
  };
  let prevTimestampUs = 0;
  for (let i = 0; i < totalAudioFrames; i += 1) {
    const timestampUs = Math.round((i * MP4_AUDIO_FRAME_SAMPLES * 1_000_000) / MP4_AUDIO_SAMPLE_RATE);
    const nextTimestampUs = Math.round(((i + 1) * MP4_AUDIO_FRAME_SAMPLES * 1_000_000) / MP4_AUDIO_SAMPLE_RATE);
    const safeTs = i === 0 ? 0 : Math.max(prevTimestampUs + 1, timestampUs);
    const duration = Math.max(1, nextTimestampUs - safeTs);
    prevTimestampUs = safeTs;
    muxer.addAudioChunkRaw(SILENT_AAC_FRAME, 'key', safeTs, duration, i === 0 ? firstMeta : undefined);
  }
}

async function runSingleEncodePass(params: {
  items: Mp4TimelineItem[];
  totalDurationMs: number;
  videoConfig: VideoEncoderConfig;
  outputWidth: number;
  outputHeight: number;
  backgroundColor: string;
  onProgress?: (percent: number, message: string) => void;
}): Promise<{ blob: Blob; durationSec: number; report: Mp4VerificationReport }> {
  const { items, totalDurationMs, videoConfig, outputWidth, outputHeight, backgroundColor, onProgress } = params;
  const sortedItems = [...items].sort((a, b) => a.timestampMs - b.timestampMs);
  const lastItemTs = sortedItems[sortedItems.length - 1].timestampMs;
  const safeDurationMs = Math.max(1_000, Math.round(totalDurationMs), Math.round(lastItemTs));
  const totalFrames = Math.max(MP4_FPS, Math.ceil((safeDurationMs * MP4_FPS) / 1_000));
  const finalDurationUs = Math.round((totalFrames * 1_000_000) / MP4_FPS);

  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = outputWidth;
  stageCanvas.height = outputHeight;
  const stageCtx = stageCanvas.getContext('2d', { alpha: false });
  if (!stageCtx) {
    throw new Error('Não foi possível criar a superfície de vídeo (Canvas 2D).');
  }
  stageCtx.imageSmoothingEnabled = true;
  stageCtx.imageSmoothingQuality = 'high';
  const fillBg = !backgroundColor || backgroundColor === 'transparent' ? '#FFFFFF' : backgroundColor;

  const target = new ArrayBufferTarget();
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
    fastStart: 'in-memory',
    firstTimestampBehavior: 'strict',
  });

  const errorState: { error: Error | null } = { error: null };
  let firstRawVideoTsUs: number | null = null;
  let lastVideoChunkTsUs = -1;
  let chunksReceived = 0;
  const nominalFrameDurationUs = Math.round(1_000_000 / MP4_FPS);

  const videoEncoder = new VideoEncoder({
    output: (chunk, metadata) => {
      try {
        // Align first chunk timestamp strictly to 0 so mp4-muxer strict mode never throws
        // even if a hardware H.264 encoder starts with a non-zero offset.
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
    onProgress?.(5, 'Iniciando codificador MP4 (H.264 + AAC)...');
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

      if (videoEncoder.encodeQueueSize > 8) {
        await waitForVideoEncoderDrain(videoEncoder, 4, 12_000, errorState);
      }

      const pct = Math.min(92, Math.round((frameIdx / totalFrames) * 87) + 5);
      const now = Date.now();
      if (pct !== lastReportedPct && now - lastYieldAt >= 120) {
        lastReportedPct = pct;
        lastYieldAt = now;
        onProgress?.(pct, `Gerando vídeo MP4... ${pct}% (${frameIdx + 1}/${totalFrames})`);
        await yieldTick();
      }
    }

    onProgress?.(94, 'Aguardando encerramento dos quadros de vídeo...');
    await withTimeout(
      videoEncoder.flush(),
      20_000,
      'A finalização do vídeo demorou demais. Sua gravação continua salva para tentar novamente.'
    );
    if (errorState.error) throw errorState.error;
    if (chunksReceived === 0) {
      throw new Error('O codificador não gerou quadros de vídeo H.264.');
    }

    onProgress?.(96, 'Adicionando faixa de áudio AAC...');
    appendSilentAacTrack(muxer, finalDurationUs);

    onProgress?.(98, 'Montando arquivo MP4 final (faststart)...');
    muxer.finalize();

    const buffer = target.buffer;
    const report = verifyMp4Container(buffer);

    if (report.hasMoof) {
      throw new Error('O MP4 gerado ficou fragmentado. Tente finalizar novamente.');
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

    const blob = new Blob([buffer], { type: 'video/mp4' });
    if (blob.size < 1_024) {
      throw new Error('O arquivo MP4 gerado ficou vazio.');
    }

    onProgress?.(100, 'MP4 pronto para download!');
    return { blob, durationSec: report.durationSec, report };
  } finally {
    const remainingSource = activeSource as (CanvasImageSource & { close?: () => void }) | null;
    if (remainingSource && typeof remainingSource.close === 'function') {
      try {
        remainingSource.close();
      } catch {
        // ignore close errors
      }
    }
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore close errors
    }
  }
}

/**
 * Encodes a sequence of timestamped artwork snapshots into a standard,
 * non-fragmented, faststart MP4 (moov before mdat):
 *   - H.264 (AVC Baseline/Main/High), yuv420p limited range (BT.709 nclx, fullRange=false)
 *   - Even dimensions, constant 30 fps
 *   - AAC-LC 48 kHz mono silent track always present
 *   - Monotonic timestamps & exact mvhd/tkhd/mdhd duration even for 20+ minute recordings
 *   - Streaming single-snapshot decode to prevent Android OOM crashes
 *   - Automatic fallback to secondary H.264 config if the primary encoder stalls or fails
 */
export async function encodeTimelineToStandardMp4(params: {
  items: Mp4TimelineItem[];
  totalDurationMs: number;
  width: number;
  height: number;
  backgroundColor: string;
  onProgress?: (percent: number, message: string) => void;
}): Promise<{ blob: Blob; durationSec: number; report: Mp4VerificationReport }> {
  const { items, totalDurationMs, backgroundColor, onProgress } = params;
  if (!items.length) {
    throw new Error('A gravação não possui quadros salvos para gerar o vídeo.');
  }

  const candidates = await findCandidateH264EncoderConfigs(params.width, params.height, MP4_FPS);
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
        outputWidth: pick.width,
        outputHeight: pick.height,
        backgroundColor,
        onProgress,
      });
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Falha ao gerar o vídeo MP4.');
    }
  }

  throw lastError || new Error('Falha ao gerar o vídeo MP4. Sua gravação continua salva.');
}
