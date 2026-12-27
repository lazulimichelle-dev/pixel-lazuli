export type RecordingSessionStatus = 'recording' | 'finalizing' | 'ready' | 'error';

export interface RecordingSession {
  id: string;
  projectId: string;
  projectTitle: string;
  status: RecordingSessionStatus;
  width: number;
  height: number;
  backgroundColor: string;
  /** The exact frame ID whose drawing layer is recorded; switching to other frames (e.g. reference) never enters the video. */
  sourceFrameId?: string;
  sourceSceneId?: string;
  startedAt: number;
  lastUpdatedAt: number;
  elapsedMs: number;
  snapshotCount: number;
  lastError?: string;
}

export interface RecordingSnapshot {
  id: string;
  sessionId: string;
  seq: number;
  timestampMs: number;
  blob: Blob;
  sizeBytes: number;
}

export interface FinishedRecording {
  sessionId: string;
  blob: Blob;
  filename: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
}

interface StoredExportMeta {
  sessionId: string;
  blob?: Blob;
  chunkCount?: number;
  filename: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
}

interface StoredExportChunk {
  id: string;
  sessionId: string;
  chunkIndex: number;
  blob: Blob;
}

const DB_NAME = 'pixel_lazuli_recordings_db';
const DB_VERSION = 2;
const STORE_SESSIONS = 'sessions';
const STORE_SNAPSHOTS = 'snapshots';
const STORE_EXPORTS = 'exports';
const STORE_EXPORT_CHUNKS = 'export_chunks';

let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openRecordingDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('Armazenamento local (IndexedDB) indisponível neste navegador.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        const sessions = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        sessions.createIndex('projectId', 'projectId', { unique: false });
        sessions.createIndex('lastUpdatedAt', 'lastUpdatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        const snapshots = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        snapshots.createIndex('sessionSeq', ['sessionId', 'seq'], { unique: true });
        snapshots.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_EXPORTS)) {
        db.createObjectStore(STORE_EXPORTS, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORE_EXPORT_CHUNKS)) {
        const exportChunks = db.createObjectStore(STORE_EXPORT_CHUNKS, { keyPath: 'id' });
        exportChunks.createIndex('sessionId', 'sessionId', { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Não foi possível abrir o banco de gravações.'));
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('O banco de gravações está temporariamente bloqueado por outra aba.'));
    };
  });

  return dbPromise;
}

export async function requestPersistentRecordingStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Non-fatal: continue with best-effort IndexedDB storage.
  }
  return false;
}

export async function createRecordingSession(params: {
  id: string;
  projectId: string;
  projectTitle: string;
  width: number;
  height: number;
  backgroundColor: string;
  sourceFrameId?: string;
  sourceSceneId?: string;
}): Promise<RecordingSession> {
  const db = await openRecordingDb();
  const now = Date.now();
  const session: RecordingSession = {
    id: params.id,
    projectId: params.projectId,
    projectTitle: params.projectTitle,
    status: 'recording',
    width: Math.max(2, params.width + (params.width % 2)),
    height: Math.max(2, params.height + (params.height % 2)),
    backgroundColor: params.backgroundColor,
    sourceFrameId: params.sourceFrameId,
    sourceSceneId: params.sourceSceneId,
    startedAt: now,
    lastUpdatedAt: now,
    elapsedMs: 0,
    snapshotCount: 0,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).put(session);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Falha ao criar sessão de gravação.'));
    tx.onabort = () => reject(tx.error || new Error('Criação da sessão de gravação foi interrompida.'));
  });

  return session;
}

export async function getRecordingSession(sessionId: string): Promise<RecordingSession | null> {
  const db = await openRecordingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const req = tx.objectStore(STORE_SESSIONS).get(sessionId);
    req.onsuccess = () => resolve((req.result as RecordingSession) || null);
    req.onerror = () => reject(req.error || new Error('Falha ao ler sessão de gravação.'));
  });
}

export async function updateRecordingSession(
  sessionId: string,
  patch: Partial<Omit<RecordingSession, 'id' | 'projectId' | 'startedAt'>>
): Promise<RecordingSession | null> {
  const db = await openRecordingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    const store = tx.objectStore(STORE_SESSIONS);
    const req = store.get(sessionId);
    let updated: RecordingSession | null = null;
    req.onsuccess = () => {
      const existing = req.result as RecordingSession | undefined;
      if (!existing) return;
      updated = {
        ...existing,
        ...patch,
        lastUpdatedAt: Date.now(),
      };
      store.put(updated);
    };
    req.onerror = () => reject(req.error || new Error('Falha ao atualizar sessão de gravação.'));
    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(tx.error || new Error('Falha ao salvar status da gravação.'));
    tx.onabort = () => reject(tx.error || new Error('Atualização da gravação foi interrompida.'));
  });
}

export async function appendRecordingSnapshot(params: {
  sessionId: string;
  seq: number;
  timestampMs: number;
  blob: Blob;
}): Promise<RecordingSession> {
  const db = await openRecordingDb();
  const safeTimestampMs = Math.max(0, Math.round(params.timestampMs));
  const snapshot: RecordingSnapshot = {
    id: `${params.sessionId}:${params.seq}`,
    sessionId: params.sessionId,
    seq: params.seq,
    timestampMs: safeTimestampMs,
    blob: params.blob,
    sizeBytes: params.blob.size,
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_SESSIONS], 'readwrite');
    const snapshotsStore = tx.objectStore(STORE_SNAPSHOTS);
    const sessionsStore = tx.objectStore(STORE_SESSIONS);
    let updatedSession: RecordingSession | null = null;

    snapshotsStore.put(snapshot);
    const getReq = sessionsStore.get(params.sessionId);
    getReq.onsuccess = () => {
      const existing = getReq.result as RecordingSession | undefined;
      if (!existing) return;
      updatedSession = {
        ...existing,
        elapsedMs: Math.max(existing.elapsedMs, safeTimestampMs),
        snapshotCount: Math.max(existing.snapshotCount, params.seq + 1),
        lastUpdatedAt: Date.now(),
      };
      sessionsStore.put(updatedSession);
    };

    tx.oncomplete = () => {
      if (!updatedSession) {
        reject(new Error('Sessão de gravação não encontrada ao salvar quadro.'));
        return;
      }
      resolve(updatedSession);
    };
    tx.onerror = () => reject(tx.error || new Error('Espaço insuficiente ou erro ao gravar quadro localmente.'));
    tx.onabort = () => reject(tx.error || new Error('Salvamento do quadro foi interrompido.'));
  });
}

export async function getLatestRecordingSessionForProject(
  projectId: string
): Promise<RecordingSession | null> {
  const db = await openRecordingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const idx = tx.objectStore(STORE_SESSIONS).index('projectId');
    const req = idx.getAll(projectId);
    req.onsuccess = () => {
      const sessions = ((req.result as RecordingSession[]) || []).sort(
        (a, b) => b.lastUpdatedAt - a.lastUpdatedAt
      );
      resolve(sessions[0] || null);
    };
    req.onerror = () => reject(req.error || new Error('Falha ao buscar gravações salvas.'));
  });
}

export async function listRecordingSnapshotHeaders(
  sessionId: string
): Promise<Array<{ id: string; seq: number; timestampMs: number; sizeBytes: number }>> {
  const db = await openRecordingDb();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('Tempo esgotado ao ler os quadros salvos no armazenamento local.'));
    }, 15_000);
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const idx = tx.objectStore(STORE_SNAPSHOTS).index('sessionId');
    const headers: Array<{ id: string; seq: number; timestampMs: number; sizeBytes: number }> = [];
    const req = idx.openCursor(IDBKeyRange.only(sessionId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const value = cursor.value as RecordingSnapshot;
      headers.push({
        id: value.id,
        seq: value.seq,
        timestampMs: value.timestampMs,
        sizeBytes: value.sizeBytes,
      });
      cursor.continue();
    };
    tx.oncomplete = () => {
      window.clearTimeout(timer);
      headers.sort((a, b) => a.seq - b.seq);
      resolve(headers);
    };
    tx.onerror = () => {
      window.clearTimeout(timer);
      reject(tx.error || new Error('Falha ao listar quadros da gravação.'));
    };
    tx.onabort = () => {
      window.clearTimeout(timer);
      reject(tx.error || new Error('Leitura dos quadros foi interrompida.'));
    };
  });
}

export async function getRecordingSnapshotBlob(snapshotId: string): Promise<RecordingSnapshot | null> {
  const db = await openRecordingDb();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('Tempo esgotado ao carregar um quadro salvo da gravação.'));
    }, 10_000);
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const req = tx.objectStore(STORE_SNAPSHOTS).get(snapshotId);
    req.onsuccess = () => {
      window.clearTimeout(timer);
      resolve((req.result as RecordingSnapshot) || null);
    };
    req.onerror = () => {
      window.clearTimeout(timer);
      reject(req.error || new Error('Falha ao carregar quadro da gravação.'));
    };
    tx.onabort = () => {
      window.clearTimeout(timer);
      reject(tx.error || new Error('Carregamento do quadro foi interrompido.'));
    };
  });
}

export async function clearFinishedRecordingChunks(sessionId: string): Promise<void> {
  const db = await openRecordingDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_EXPORT_CHUNKS], 'readwrite');
    const store = tx.objectStore(STORE_EXPORT_CHUNKS);
    const idx = store.index('sessionId');
    const keyReq = idx.openKeyCursor(IDBKeyRange.only(sessionId));
    keyReq.onsuccess = () => {
      const cursor = keyReq.result;
      if (!cursor) return;
      store.delete(cursor.primaryKey);
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Falha ao limpar partes antigas do vídeo.'));
    tx.onabort = () => reject(tx.error || new Error('Limpeza das partes antigas foi interrompida.'));
  });
}

/**
 * Persists a finalized MP4 as small individual chunk Blobs (~1 MiB each) so Android Chrome
 * never serializes a single giant 100+ MB Blob through IndexedDB IPC.
 */
export async function saveFinishedRecordingChunked(params: {
  sessionId: string;
  chunks: Blob[];
  totalSizeBytes: number;
  filename: string;
  durationSec: number;
  onProgress?: (written: number, total: number) => void;
}): Promise<Omit<FinishedRecording, 'blob'>> {
  const { sessionId, chunks, totalSizeBytes, filename, durationSec, onProgress } = params;
  const db = await openRecordingDb();
  await clearFinishedRecordingChunks(sessionId);

  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const chunkRecord: StoredExportChunk = {
        id: `${sessionId}:${i}`,
        sessionId,
        chunkIndex: i,
        blob: chunks[i],
      };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_EXPORT_CHUNKS], 'readwrite');
        tx.objectStore(STORE_EXPORT_CHUNKS).put(chunkRecord);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error || new Error('Espaço insuficiente ou erro ao salvar parte do vídeo localmente.'));
        tx.onabort = () =>
          reject(tx.error || new Error('Salvamento de parte do vídeo foi interrompido.'));
      });
      onProgress?.(i + 1, chunks.length);
    }

    const meta: StoredExportMeta = {
      sessionId,
      chunkCount: chunks.length,
      filename,
      durationSec,
      sizeBytes: totalSizeBytes,
      createdAt: Date.now(),
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_EXPORTS, STORE_SESSIONS], 'readwrite');
      tx.objectStore(STORE_EXPORTS).put(meta);
      const getReq = tx.objectStore(STORE_SESSIONS).get(sessionId);
      getReq.onsuccess = () => {
        const existing = getReq.result as RecordingSession | undefined;
        if (!existing) return;
        tx.objectStore(STORE_SESSIONS).put({
          ...existing,
          status: 'ready',
          lastError: undefined,
          lastUpdatedAt: Date.now(),
        } satisfies RecordingSession);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Falha ao finalizar registro do vídeo salvo.'));
      tx.onabort = () => reject(tx.error || new Error('Registro do vídeo finalizado foi interrompido.'));
    });

    return {
      sessionId,
      filename,
      durationSec,
      sizeBytes: totalSizeBytes,
      createdAt: meta.createdAt,
    };
  } catch (err) {
    await clearFinishedRecordingChunks(sessionId).catch(() => {});
    throw err;
  }
}

export async function saveFinishedRecording(params: {
  sessionId: string;
  blob: Blob;
  filename: string;
  durationSec: number;
}): Promise<FinishedRecording> {
  const CHUNK_SIZE = 1024 * 1024;
  const chunks: Blob[] = [];
  for (let offset = 0; offset < params.blob.size; offset += CHUNK_SIZE) {
    chunks.push(params.blob.slice(offset, Math.min(offset + CHUNK_SIZE, params.blob.size), 'video/mp4'));
  }
  const saved = await saveFinishedRecordingChunked({
    sessionId: params.sessionId,
    chunks,
    totalSizeBytes: params.blob.size,
    filename: params.filename,
    durationSec: params.durationSec,
  });
  return { ...saved, blob: params.blob };
}

export async function getFinishedRecording(sessionId: string): Promise<FinishedRecording | null> {
  const db = await openRecordingDb();
  const meta = await new Promise<StoredExportMeta | null>((resolve, reject) => {
    const tx = db.transaction(STORE_EXPORTS, 'readonly');
    const req = tx.objectStore(STORE_EXPORTS).get(sessionId);
    req.onsuccess = () => resolve((req.result as StoredExportMeta) || null);
    req.onerror = () => reject(req.error || new Error('Falha ao carregar vídeo finalizado.'));
  });
  if (!meta) return null;

  if (meta.chunkCount && meta.chunkCount > 0) {
    const chunkRecords = await new Promise<StoredExportChunk[]>((resolve, reject) => {
      const tx = db.transaction(STORE_EXPORT_CHUNKS, 'readonly');
      const idx = tx.objectStore(STORE_EXPORT_CHUNKS).index('sessionId');
      const list: StoredExportChunk[] = [];
      const req = idx.openCursor(IDBKeyRange.only(sessionId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        list.push(cursor.value as StoredExportChunk);
        cursor.continue();
      };
      tx.oncomplete = () => resolve(list);
      tx.onerror = () => reject(tx.error || new Error('Falha ao carregar partes do vídeo finalizado.'));
      tx.onabort = () => reject(tx.error || new Error('Leitura das partes do vídeo foi interrompida.'));
    });

    if (chunkRecords.length < meta.chunkCount) {
      return null;
    }
    chunkRecords.sort((a, b) => a.chunkIndex - b.chunkIndex);
    const assembled = new Blob(
      chunkRecords.map((item) => item.blob),
      { type: 'video/mp4' }
    );
    return {
      sessionId: meta.sessionId,
      blob: assembled,
      filename: meta.filename,
      durationSec: meta.durationSec,
      sizeBytes: assembled.size,
      createdAt: meta.createdAt,
    };
  }

  if (!meta.blob || meta.blob.size <= 0) return null;
  return {
    sessionId: meta.sessionId,
    blob: meta.blob,
    filename: meta.filename,
    durationSec: meta.durationSec,
    sizeBytes: meta.blob.size,
    createdAt: meta.createdAt,
  };
}

export async function deleteRecordingSession(sessionId: string): Promise<void> {
  const db = await openRecordingDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_EXPORTS, STORE_EXPORT_CHUNKS, STORE_SESSIONS], 'readwrite');
    const snapshotsStore = tx.objectStore(STORE_SNAPSHOTS);
    const idx = snapshotsStore.index('sessionId');
    const keyReq = idx.openKeyCursor(IDBKeyRange.only(sessionId));
    keyReq.onsuccess = () => {
      const cursor = keyReq.result;
      if (!cursor) return;
      snapshotsStore.delete(cursor.primaryKey);
      cursor.continue();
    };
    const exportChunksStore = tx.objectStore(STORE_EXPORT_CHUNKS);
    const chunkIdx = exportChunksStore.index('sessionId');
    const chunkKeyReq = chunkIdx.openKeyCursor(IDBKeyRange.only(sessionId));
    chunkKeyReq.onsuccess = () => {
      const cursor = chunkKeyReq.result;
      if (!cursor) return;
      exportChunksStore.delete(cursor.primaryKey);
      cursor.continue();
    };
    tx.objectStore(STORE_EXPORTS).delete(sessionId);
    tx.objectStore(STORE_SESSIONS).delete(sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Falha ao remover gravação anterior.'));
  });
}
