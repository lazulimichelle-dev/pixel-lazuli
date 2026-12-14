import { SceneElement, RigPoint } from '../types/studio';

export interface RiggedTemplatePart {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  shape: 'ellipse' | 'capsule' | 'head' | 'foot';
  parent?: string;
  parentJoint?: string;
  pivot: [number, number];
  joints?: Array<{ name: string; kind: RigPoint['kind']; point: [number, number] }>;
}

export interface RiggedCharacterTemplate {
  id: string;
  name: string;
  description: string;
  parts: RiggedTemplatePart[];
}

export const RIGGED_CHARACTER_TEMPLATES: RiggedCharacterTemplate[] = [
  {
    id: 'basic-human',
    name: 'Humano básico',
    description: 'Personagem completo com cabeça, tronco, braços, mãos, pernas e pés articulados.',
    parts: [
      { name: 'Tronco', x: 104, y: 126, width: 92, height: 112, color: '#F59E0B', shape: 'capsule', pivot: [0.5, 0.12], joints: [{ name: 'Pescoço', kind: 'joint', point: [0.5, 0.08] }, { name: 'Ombro esquerdo', kind: 'joint', point: [0.08, 0.2] }, { name: 'Ombro direito', kind: 'joint', point: [0.92, 0.2] }, { name: 'Quadril esquerdo', kind: 'joint', point: [0.25, 0.92] }, { name: 'Quadril direito', kind: 'joint', point: [0.75, 0.92] }] },
      { name: 'Cabeça', x: 116, y: 28, width: 68, height: 76, color: '#F2C6A0', shape: 'head', parent: 'Tronco', parentJoint: 'Pescoço', pivot: [0.5, 0.88], joints: [{ name: 'Pescoço', kind: 'joint', point: [0.5, 0.92] }] },
      { name: 'Braço superior esquerdo', x: 48, y: 145, width: 62, height: 34, color: '#F2C6A0', shape: 'capsule', parent: 'Tronco', parentJoint: 'Ombro esquerdo', pivot: [0.9, 0.5], joints: [{ name: 'Cotovelo', kind: 'joint', point: [0.08, 0.5] }] },
      { name: 'Antebraço esquerdo', x: 10, y: 178, width: 58, height: 30, color: '#F2C6A0', shape: 'capsule', parent: 'Braço superior esquerdo', parentJoint: 'Cotovelo', pivot: [0.92, 0.5], joints: [{ name: 'Pulso', kind: 'joint', point: [0.08, 0.5] }] },
      { name: 'Mão esquerda', x: 0, y: 205, width: 30, height: 28, color: '#F2C6A0', shape: 'ellipse', parent: 'Antebraço esquerdo', parentJoint: 'Pulso', pivot: [0.75, 0.5] },
      { name: 'Braço superior direito', x: 190, y: 145, width: 62, height: 34, color: '#F2C6A0', shape: 'capsule', parent: 'Tronco', parentJoint: 'Ombro direito', pivot: [0.1, 0.5], joints: [{ name: 'Cotovelo', kind: 'joint', point: [0.92, 0.5] }] },
      { name: 'Antebraço direito', x: 232, y: 178, width: 58, height: 30, color: '#F2C6A0', shape: 'capsule', parent: 'Braço superior direito', parentJoint: 'Cotovelo', pivot: [0.08, 0.5], joints: [{ name: 'Pulso', kind: 'joint', point: [0.92, 0.5] }] },
      { name: 'Mão direita', x: 270, y: 205, width: 30, height: 28, color: '#F2C6A0', shape: 'ellipse', parent: 'Antebraço direito', parentJoint: 'Pulso', pivot: [0.25, 0.5] },
      { name: 'Coxa esquerda', x: 108, y: 232, width: 38, height: 82, color: '#2563EB', shape: 'capsule', parent: 'Tronco', parentJoint: 'Quadril esquerdo', pivot: [0.5, 0.08], joints: [{ name: 'Joelho', kind: 'joint', point: [0.5, 0.92] }] },
      { name: 'Canela esquerda', x: 108, y: 305, width: 32, height: 78, color: '#2563EB', shape: 'capsule', parent: 'Coxa esquerda', parentJoint: 'Joelho', pivot: [0.5, 0.08], joints: [{ name: 'Tornozelo', kind: 'joint', point: [0.5, 0.92] }] },
      { name: 'Pé esquerdo', x: 95, y: 375, width: 54, height: 26, color: '#334155', shape: 'foot', parent: 'Canela esquerda', parentJoint: 'Tornozelo', pivot: [0.5, 0.2] },
      { name: 'Coxa direita', x: 154, y: 232, width: 38, height: 82, color: '#2563EB', shape: 'capsule', parent: 'Tronco', parentJoint: 'Quadril direito', pivot: [0.5, 0.08], joints: [{ name: 'Joelho', kind: 'joint', point: [0.5, 0.92] }] },
      { name: 'Canela direita', x: 160, y: 305, width: 32, height: 78, color: '#2563EB', shape: 'capsule', parent: 'Coxa direita', parentJoint: 'Joelho', pivot: [0.5, 0.08], joints: [{ name: 'Tornozelo', kind: 'joint', point: [0.5, 0.92] }] },
      { name: 'Pé direito', x: 151, y: 375, width: 54, height: 26, color: '#334155', shape: 'foot', parent: 'Canela direita', parentJoint: 'Tornozelo', pivot: [0.5, 0.2] },
    ],
  },
];

const jointId = (partName: string, jointName: string) => `joint-${partName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${jointName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

const svgDataUrl = (part: RiggedTemplatePart) => {
  const { width, height, color, shape } = part;
  const body = shape === 'head'
    ? `<ellipse cx="${width / 2}" cy="${height / 2}" rx="${width * 0.47}" ry="${height * 0.48}" fill="${color}" stroke="#422F2A" stroke-width="3"/><circle cx="${width * 0.36}" cy="${height * 0.48}" r="3" fill="#422F2A"/><circle cx="${width * 0.64}" cy="${height * 0.48}" r="3" fill="#422F2A"/><path d="M ${width * 0.38} ${height * 0.68} Q ${width * 0.5} ${height * 0.78} ${width * 0.62} ${height * 0.68}" fill="none" stroke="#9A4D43" stroke-width="2.5" stroke-linecap="round"/>`
    : shape === 'foot'
      ? `<path d="M 4 4 Q ${width * 0.45} 0 ${width * 0.55} ${height * 0.55} L ${width - 3} ${height * 0.65} Q ${width} ${height - 2} ${width - 9} ${height - 2} L 8 ${height - 2} Q 0 ${height - 2} 4 4Z" fill="${color}" stroke="#263244" stroke-width="3"/>`
      : shape === 'ellipse'
        ? `<ellipse cx="${width / 2}" cy="${height / 2}" rx="${width * 0.46}" ry="${height * 0.46}" fill="${color}" stroke="#422F2A" stroke-width="3"/>`
        : `<rect x="2" y="2" width="${width - 4}" height="${height - 4}" rx="${Math.min(width, height) / 2}" fill="${color}" stroke="#422F2A" stroke-width="3"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

export const createRiggedTemplateElements = (template: RiggedCharacterTemplate, scale: number, offsetX: number, offsetY: number): SceneElement[] => {
  const ids = new Map<string, string>();
  template.parts.forEach((part) => ids.set(part.name, `tpl-${part.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 8)}`));
  return template.parts.map((part) => ({
    id: ids.get(part.name)!,
    name: part.name,
    kind: 'character',
    imageDataUrl: svgDataUrl(part),
    x: offsetX + part.x * scale,
    y: offsetY + part.y * scale,
    width: part.width * scale,
    height: part.height * scale,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    parentId: part.parent ? ids.get(part.parent) : undefined,
    parentJointId: part.parent && part.parentJoint ? jointId(part.parent, part.parentJoint) : undefined,
    pivotX: part.pivot[0],
    pivotY: part.pivot[1],
    rigPoints: (part.joints || []).map((joint, index) => ({
      id: jointId(part.name, joint.name),
      name: joint.name,
      kind: joint.kind,
      x: joint.point[0],
      y: joint.point[1],
    })),
  }));
};
