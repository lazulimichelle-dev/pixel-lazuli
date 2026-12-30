export type AppSection = 'home' | 'studio' | 'characters' | 'stories' | 'library' | 'marketplace';

export type ThemePreference = 'dark' | 'light' | 'system';

export type ProjectCategory = 'drawing' | 'animation' | 'character' | 'story';

export type ArtworkMode = 'original' | 'ai-assisted';

export type DrawingTool =
  | 'select'
  | 'pencil'
  | 'brush'
  | 'marker'
  | 'eraser'
  | 'fill'
  | 'line'
  | 'rect'
  | 'circle'
  | 'triangle'
  | 'eyedropper'
  | 'pan'
  | 'rig'
  | 'spray'
  | 'crayon'
  | 'coloredPencil'
  | 'charcoal'
  | 'softBrush'
  | 'softShade'
  | 'watercolor'
  | 'paintBrush'
  | 'ultraFinePencil'
  | 'bezier';

export interface CanvasLayerData {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  imageDataUrl: string; // PNG data URL with transparency
}

export interface RigPoint {
  id: string;
  name: string;
  kind: 'fixed' | 'joint' | 'deform';
  x: number;
  y: number;
}

export interface SceneElement {
  id: string;
  name: string;
  kind: 'character' | 'background' | 'object' | 'imported';
  imageDataUrl: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  /** Optional parent layer; children follow the parent's translation and rotation. */
  parentId?: string;
  /** Joint marker on the parent layer where this part is attached. */
  parentJointId?: string;
  pivotX?: number;
  pivotY?: number;
  rigPoints?: RigPoint[];
}

export interface AnimationFrame {
  id: string;
  name: string;
  durationMultiplier: number; // default 1
  imageDataUrl: string; // Flattened or primary raster layer PNG data URL
  layers?: CanvasLayerData[]; // Optional multi-layer support for character/advanced editing
  elements?: SceneElement[]; // Independent scene assets, ordered back-to-front
  notes?: string;
}

export interface AnimationScene {
  id: string;
  title: string;
  backgroundColor: string;
  frames: AnimationFrame[];
}

export interface CharacterVariant {
  id: string;
  label: string; // e.g., "Pose Padrão", "Expressão Feliz", "Correndo"
  kind: 'pose' | 'expression' | 'version';
  imageDataUrl: string;
  layers?: CanvasLayerData[];
  createdAt: number;
}

export interface CharacterData {
  partsChecklist: string[]; // e.g., ["Cabeça", "Tronco", "Braços", "Pernas", "Expressões"]
  variants: CharacterVariant[];
  defaultVariantId: string;
}

export interface StoryDialogueLine {
  id: string;
  characterName: string;
  line: string;
}

export interface StorySceneItem {
  id: string;
  title: string;
  setting: string;
  summary: string;
  linkedAnimationProjectId?: string;
  characterIds: string[];
  dialogues: StoryDialogueLine[];
}

export interface StoryEpisode {
  id: string;
  number: number;
  title: string;
  synopsis: string;
  scenes: StorySceneItem[];
}

export interface StorySeason {
  id: string;
  number: number;
  title: string;
  episodes: StoryEpisode[];
}

export interface StoryData {
  logline: string;
  worldNotes: string;
  recurringCharacterIds: string[];
  seasons: StorySeason[];
}

export interface StudioProject {
  id: string;
  title: string;
  category: ProjectCategory;
  width: number;
  height: number;
  fps: number;
  artworkMode: ArtworkMode;
  originalPreserved: boolean;
  thumbnailDataUrl: string;
  scenes: AnimationScene[];
  characterData?: CharacterData;
  storyData?: StoryData;
  createdAt: number;
  updatedAt: number;
}

export interface StudioPreferences {
  theme: ThemePreference;
  onionSkinEnabled: boolean;
  onionSkinPrevOpacity: number;
  onionSkinNextOpacity: number;
  recentColors: string[];
}
