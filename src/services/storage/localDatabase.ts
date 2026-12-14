import { StudioPreferences, StudioProject } from '../../types/studio';
import { createId } from '../../utils/canvasHelpers';

const DB_NAME = 'pixel_lazuli_studio_db';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const PREFS_KEY = 'pixel_lazuli_prefs_v1';
const SEEDED_KEY = 'pixel_lazuli_seeded_v1';
const LEGACY_OWNER = 'legacy';
type StoredStudioProject = StudioProject & { ownerId: string };

function ownerScope(ownerId: string | null): string {
  return ownerId || 'guest';
}

function scopedKey(base: string, ownerId: string | null): string {
  return ownerId ? `${base}:${ownerId}` : base;
}

export const DEFAULT_PREFERENCES: StudioPreferences = {
  theme: 'dark',
  onionSkinEnabled: true,
  onionSkinPrevOpacity: 0.28,
  onionSkinNextOpacity: 0.16,
  recentColors: [
    '#2563EB',
    '#60A5FA',
    '#7C3AED',
    '#F59E0B',
    '#10B981',
    '#EF4444',
    '#0F172A',
    '#FFFFFF',
  ],
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        const store = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      const store = request.transaction!.objectStore(STORE_PROJECTS);
      if (!store.indexNames.contains('ownerId')) {
        store.createIndex('ownerId', 'ownerId', { unique: false });
      }
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const record = cursor.value as Partial<StoredStudioProject>;
        if (!record.ownerId) cursor.update({ ...record, ownerId: LEGACY_OWNER });
        cursor.continue();
      };
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listAllProjects(ownerId: string | null = null): Promise<StudioProject[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.index('ownerId').getAll(ownerScope(ownerId));
    req.onsuccess = () => {
      const records = (req.result as StoredStudioProject[]) || [];
      const items = records.map(({ ownerId: _ownerId, ...project }) => project as StudioProject);
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveProject(project: StudioProject, ownerId: string | null = null): Promise<StudioProject> {
  const db = await openDb();
  const updated: StudioProject = {
    ...project,
    updatedAt: Date.now(),
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.put({ ...updated, ownerId: ownerScope(ownerId) } satisfies StoredStudioProject);
    req.onsuccess = () => resolve(updated);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteProjectById(id: string, ownerId: string | null = null): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.get(id);
    req.onsuccess = () => {
      const record = req.result as StoredStudioProject | undefined;
      if (record?.ownerId === ownerScope(ownerId)) store.delete(id);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function duplicateProject(project: StudioProject, ownerId: string | null = null): Promise<StudioProject> {
  const now = Date.now();
  const cloned: StudioProject = {
    ...JSON.parse(JSON.stringify(project)),
    id: createId('proj'),
    title: `${project.title} (Cópia)`,
    createdAt: now,
    updatedAt: now,
  };
  return saveProject(cloned, ownerId);
}

export function loadPreferences(ownerId: string | null = null): StudioPreferences {
  try {
    const raw = localStorage.getItem(scopedKey(PREFS_KEY, ownerId));
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: StudioPreferences, ownerId: string | null = null): void {
  try {
    localStorage.setItem(scopedKey(PREFS_KEY, ownerId), JSON.stringify(prefs));
  } catch {
    // Ignore quota errors on preferences
  }
}

function drawDropletFrame(
  width: number,
  height: number,
  squashX: number,
  squashY: number,
  offsetY: number,
  eyeBlink: boolean
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const cx = width / 2;
  const baseY = height * 0.78;
  const cy = baseY + offsetY;

  // Ground shadow
  ctx.save();
  ctx.fillStyle = 'rgba(30, 58, 138, 0.16)';
  const shadowScale = Math.max(0.55, 1 + offsetY / 260);
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 46, 62 * shadowScale, 14 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Character body (Lapis mascot droplet)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(squashX, squashY);

  const grad = ctx.createRadialGradient(-18, -32, 10, 0, 0, 95);
  grad.addColorStop(0, '#60A5FA');
  grad.addColorStop(0.55, '#2563EB');
  grad.addColorStop(1, '#1E3A8A');

  ctx.fillStyle = grad;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, -88);
  ctx.bezierCurveTo(54, -36, 70, 10, 62, 42);
  ctx.bezierCurveTo(54, 72, -54, 72, -62, 42);
  ctx.bezierCurveTo(-70, 10, -54, -36, 0, -88);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Highlight
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.ellipse(-20, -24, 10, 20, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  ctx.strokeStyle = '#0F172A';
  ctx.fillStyle = '#0F172A';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  if (eyeBlink) {
    ctx.beginPath();
    ctx.moveTo(-26, 6);
    ctx.lineTo(-10, 6);
    ctx.moveTo(10, 6);
    ctx.lineTo(26, 6);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(-18, 6, 7, 0, Math.PI * 2);
    ctx.arc(18, 6, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-20, 4, 2.5, 0, Math.PI * 2);
    ctx.arc(16, 4, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Smile
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.arc(0, 18, 12, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  ctx.restore();
  return canvas.toDataURL('image/png');
}

function drawCharacterPose(width: number, height: number, expression: 'happy' | 'surprised'): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const cx = width / 2;
  const cy = height / 2;

  // Cloak / Body
  ctx.fillStyle = '#4F46E5';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx - 56, cy + 120);
  ctx.lineTo(cx - 38, cy + 28);
  ctx.lineTo(cx + 38, cy + 28);
  ctx.lineTo(cx + 56, cy + 120);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#FDE68A';
  ctx.beginPath();
  ctx.arc(cx, cy - 28, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Lapis hair tuft
  ctx.fillStyle = '#1D4ED8';
  ctx.beginPath();
  ctx.arc(cx, cy - 56, 52, Math.PI, 0);
  ctx.lineTo(cx + 42, cy - 34);
  ctx.quadraticCurveTo(cx, cy - 54, cx - 44, cy - 32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Eyes
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx - 20, cy - 22, 6, 0, Math.PI * 2);
  ctx.arc(cx + 20, cy - 22, 6, 0, Math.PI * 2);
  ctx.fill();

  // Mouth
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  if (expression === 'happy') {
    ctx.arc(cx, cy - 6, 14, 0.1 * Math.PI, 0.9 * Math.PI);
  } else {
    ctx.ellipse(cx, cy + 2, 8, 11, 0, 0, Math.PI * 2);
  }
  ctx.stroke();

  return canvas.toDataURL('image/png');
}


/** Lists projects created before account isolation; they remain in a separate legacy area until claimed. */
export async function listLegacyProjects(): Promise<StudioProject[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).index('ownerId').getAll(LEGACY_OWNER);
    req.onsuccess = () => {
      const records = (req.result as StoredStudioProject[]) || [];
      resolve(records.map(({ ownerId: _ownerId, ...project }) => project as StudioProject));
    };
    req.onerror = () => reject(req.error);
  });
}

/** Explicitly transfers legacy projects to the signed-in user; no project is moved automatically. */
export async function claimLegacyProjects(ownerId: string): Promise<number> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.index('ownerId').getAll(LEGACY_OWNER);
    let count = 0;
    req.onsuccess = () => {
      for (const record of (req.result as StoredStudioProject[]) || []) {
        store.put({ ...record, ownerId });
        count += 1;
      }
    };
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => resolve(count);
    tx.onerror = () => reject(tx.error);
  });
}

export async function ensureStarterProjects(ownerId: string | null = null): Promise<StudioProject[]> {
  const existing = await listAllProjects(ownerId);
  const seededKey = scopedKey(SEEDED_KEY, ownerId);
  if (existing.length > 0 || localStorage.getItem(seededKey) === '1') {
    return existing;
  }

  const now = Date.now();
  const w = 640;
  const h = 480;

  const animFrames = [
    { id: createId('frm'), name: 'Quadro 1', durationMultiplier: 1, imageDataUrl: drawDropletFrame(w, h, 1.12, 0.88, 12, true) },
    { id: createId('frm'), name: 'Quadro 2', durationMultiplier: 1, imageDataUrl: drawDropletFrame(w, h, 0.94, 1.08, -34, false) },
    { id: createId('frm'), name: 'Quadro 3', durationMultiplier: 1, imageDataUrl: drawDropletFrame(w, h, 0.88, 1.14, -108, false) },
    { id: createId('frm'), name: 'Quadro 4', durationMultiplier: 1, imageDataUrl: drawDropletFrame(w, h, 0.96, 1.04, -52, false) },
    { id: createId('frm'), name: 'Quadro 5', durationMultiplier: 1, imageDataUrl: drawDropletFrame(w, h, 1.08, 0.92, 6, false) },
  ];

  const animProject: StudioProject = {
    id: createId('proj'),
    title: 'Salto da Gota Lazúli',
    category: 'animation',
    width: w,
    height: h,
    fps: 10,
    artworkMode: 'original',
    originalPreserved: true,
    thumbnailDataUrl: animFrames[2].imageDataUrl,
    scenes: [
      {
        id: createId('scn'),
        title: 'Cena 1 — Salto Inicial',
        backgroundColor: '#F8FAFC',
        frames: animFrames,
      },
    ],
    createdAt: now - 3600_000,
    updatedAt: now - 1800_000,
  };

  const charHappy = drawCharacterPose(512, 512, 'happy');
  const charSurprised = drawCharacterPose(512, 512, 'surprised');
  const v1Id = createId('var');
  const v2Id = createId('var');

  const charProject: StudioProject = {
    id: createId('proj'),
    title: 'Léo, o Aprendiz',
    category: 'character',
    width: 512,
    height: 512,
    fps: 8,
    artworkMode: 'original',
    originalPreserved: true,
    thumbnailDataUrl: charHappy,
    scenes: [
      {
        id: createId('scn'),
        title: 'Folha de Personagem',
        backgroundColor: '#F8FAFC',
        frames: [
          { id: createId('frm'), name: 'Expressão Feliz', durationMultiplier: 1, imageDataUrl: charHappy },
          { id: createId('frm'), name: 'Expressão Surpresa', durationMultiplier: 1, imageDataUrl: charSurprised },
        ],
      },
    ],
    characterData: {
      partsChecklist: ['Cabeça', 'Cabelo Lazúli', 'Capa', 'Expressões Faciais'],
      defaultVariantId: v1Id,
      variants: [
        {
          id: v1Id,
          label: 'Expressão Feliz',
          kind: 'expression',
          imageDataUrl: charHappy,
          createdAt: now - 7200_000,
        },
        {
          id: v2Id,
          label: 'Expressão Surpresa',
          kind: 'expression',
          imageDataUrl: charSurprised,
          createdAt: now - 7000_000,
        },
      ],
    },
    createdAt: now - 7200_000,
    updatedAt: now - 3600_000,
  };

  await saveProject(animProject, ownerId);
  await saveProject(charProject, ownerId);
  localStorage.setItem(seededKey, '1');

  return listAllProjects(ownerId);
}
