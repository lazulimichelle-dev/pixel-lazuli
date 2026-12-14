import { SceneElement, RigPoint } from '../types/studio';

export interface RiggedTemplatePart {
  name: string; x: number; y: number; width: number; height: number;
  color: string; shape: 'ellipse' | 'capsule' | 'head' | 'foot';
  art?: 'skin' | 'hair' | 'shirt' | 'dress' | 'pants' | 'shorts' | 'shoe' | 'hand' | 'catHead' | 'dogHead' | 'animalBody' | 'ear' | 'tail' | 'robotHead' | 'robotBody' | 'robotLimb' | 'fringe';
  accent?: string; parent?: string; parentJoint?: string; pivot: [number, number];
  joints?: Array<{ name: string; kind: RigPoint['kind']; point: [number, number] }>;
}
export interface RiggedCharacterTemplate {
  id: string; name: string; description: string; category: 'Pessoas' | 'Animais' | 'Fantasia';
  parts: RiggedTemplatePart[];
}
const jointId = (partName: string, jointName: string) => `joint-${partName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${jointName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
const human = (id: string, name: string, description: string, category: RiggedCharacterTemplate['category'], palette: { skin:string; hair:string; shirt:string; accent:string; pants:string; shoes:string; hairStyle?:'long'|'short'|'curly' }): RiggedCharacterTemplate => {
  const {skin,hair,shirt,accent,pants,shoes,hairStyle='short'} = palette;
  const parts: RiggedTemplatePart[] = [
    {name:'Cabelo traseiro',x:105,y:20,width:90,height:104,color:hair,shape:'head',art:'hair',accent, pivot:[.5,.08],parent:'Cabeça',parentJoint:'Topo'},
    {name:'Tronco',x:104,y:126,width:92,height:112,color:shirt,shape:'capsule',art:'shirt',accent,pivot:[.5,.12],joints:[{name:'Pescoço',kind:'joint',point:[.5,.08]},{name:'Ombro esquerdo',kind:'joint',point:[.08,.2]},{name:'Ombro direito',kind:'joint',point:[.92,.2]},{name:'Quadril esquerdo',kind:'joint',point:[.25,.92]},{name:'Quadril direito',kind:'joint',point:[.75,.92]}]},
    {name:'Cabeça',x:116,y:28,width:68,height:76,color:skin,shape:'head',art:'skin',accent,pivot:[.5,.88],parent:'Tronco',parentJoint:'Pescoço',joints:[{name:'Pescoço',kind:'joint',point:[.5,.92]},{name:'Topo',kind:'joint',point:[.5,.08]}]},
    {name:'Franja',x:108,y:24,width:84,height:32,color:hair,shape:'head',art:'fringe',accent,pivot:[.5,.08],parent:'Cabeça',parentJoint:'Topo'},
    {name:'Braço superior esquerdo',x:48,y:145,width:62,height:34,color:skin,shape:'capsule',art:'skin',accent,pivot:[.9,.5],parent:'Tronco',parentJoint:'Ombro esquerdo',joints:[{name:'Cotovelo',kind:'joint',point:[.08,.5]}]},
    {name:'Antebraço esquerdo',x:10,y:178,width:58,height:30,color:skin,shape:'capsule',art:'skin',accent,pivot:[.92,.5],parent:'Braço superior esquerdo',parentJoint:'Cotovelo',joints:[{name:'Pulso',kind:'joint',point:[.08,.5]}]},
    {name:'Mão esquerda',x:0,y:205,width:30,height:28,color:skin,shape:'ellipse',art:'hand',accent,pivot:[.75,.5],parent:'Antebraço esquerdo',parentJoint:'Pulso'},
    {name:'Braço superior direito',x:190,y:145,width:62,height:34,color:skin,shape:'capsule',art:'skin',accent,pivot:[.1,.5],parent:'Tronco',parentJoint:'Ombro direito',joints:[{name:'Cotovelo',kind:'joint',point:[.92,.5]}]},
    {name:'Antebraço direito',x:232,y:178,width:58,height:30,color:skin,shape:'capsule',art:'skin',accent,pivot:[.08,.5],parent:'Braço superior direito',parentJoint:'Cotovelo',joints:[{name:'Pulso',kind:'joint',point:[.92,.5]}]},
    {name:'Mão direita',x:270,y:205,width:30,height:28,color:skin,shape:'ellipse',art:'hand',accent,pivot:[.25,.5],parent:'Antebraço direito',parentJoint:'Pulso'},
    {name:'Coxa esquerda',x:108,y:232,width:38,height:82,color:pants,shape:'capsule',art:'pants',accent,pivot:[.5,.08],parent:'Tronco',parentJoint:'Quadril esquerdo',joints:[{name:'Joelho',kind:'joint',point:[.5,.92]}]},
    {name:'Canela esquerda',x:108,y:305,width:32,height:78,color:pants,shape:'capsule',art:'pants',accent,pivot:[.5,.08],parent:'Coxa esquerda',parentJoint:'Joelho',joints:[{name:'Tornozelo',kind:'joint',point:[.5,.92]}]},
    {name:'Pé esquerdo',x:95,y:375,width:54,height:26,color:shoes,shape:'foot',art:'shoe',accent,pivot:[.5,.2],parent:'Canela esquerda',parentJoint:'Tornozelo'},
    {name:'Coxa direita',x:154,y:232,width:38,height:82,color:pants,shape:'capsule',art:'pants',accent,pivot:[.5,.08],parent:'Tronco',parentJoint:'Quadril direito',joints:[{name:'Joelho',kind:'joint',point:[.5,.92]}]},
    {name:'Canela direita',x:160,y:305,width:32,height:78,color:pants,shape:'capsule',art:'pants',accent,pivot:[.5,.08],parent:'Coxa direita',parentJoint:'Joelho',joints:[{name:'Tornozelo',kind:'joint',point:[.5,.92]}]},
    {name:'Pé direito',x:151,y:375,width:54,height:26,color:shoes,shape:'foot',art:'shoe',accent,pivot:[.5,.2],parent:'Canela direita',parentJoint:'Tornozelo'},
  ];
  if (hairStyle === 'long') parts[0] = {...parts[0],x:100,y:18,width:100,height:120};
  if (hairStyle === 'curly') parts[0] = {...parts[0],x:102,y:15,width:96,height:100};
  if (category === 'Fantasia') parts[1] = {...parts[1],art:'dress',color:shirt};
  return {id,name,description,category,parts};
};
const animal = (id:string,name:string,description:string,kind:'cat'|'dog',fur:string,accent:string):RiggedCharacterTemplate => {
  const headArt = kind === 'cat' ? 'catHead' : 'dogHead';
  const parts:RiggedTemplatePart[] = [
    {name:'Corpo',x:90,y:165,width:128,height:105,color:fur,shape:'capsule',art:'animalBody',accent,pivot:[.5,.2],joints:[{name:'Pescoço',kind:'joint',point:[.78,.22]},{name:'Quadril',kind:'joint',point:[.2,.7]},{name:'Cauda',kind:'joint',point:[.08,.55]},{name:'Pata dianteira',kind:'joint',point:[.78,.82]}]},
    {name:'Cabeça',x:185,y:100,width:100,height:100,color:fur,shape:'head',art:headArt,accent,pivot:[.2,.8],parent:'Corpo',parentJoint:'Pescoço',joints:[{name:'Orelha esquerda',kind:'joint',point:[.2,.05]},{name:'Orelha direita',kind:'joint',point:[.8,.05]}]},
    {name:'Orelha esquerda',x:190,y:68,width:35,height:55,color:fur,shape:'capsule',art:'ear',accent,pivot:[.5,.9],parent:'Cabeça',parentJoint:'Orelha esquerda'},
    {name:'Orelha direita',x:245,y:68,width:35,height:55,color:fur,shape:'capsule',art:'ear',accent,pivot:[.5,.9],parent:'Cabeça',parentJoint:'Orelha direita'},
    {name:'Cauda',x:42,y:185,width:70,height:28,color:fur,shape:'capsule',art:'tail',accent,pivot:[.9,.5],parent:'Corpo',parentJoint:'Cauda'},
    {name:'Pata dianteira',x:174,y:235,width:30,height:92,color:fur,shape:'capsule',art:'animalBody',accent,pivot:[.5,.08],parent:'Corpo',parentJoint:'Pata dianteira',joints:[{name:'Pulso',kind:'joint',point:[.5,.9]}]},
    {name:'Patinha dianteira',x:166,y:310,width:48,height:28,color:accent,shape:'ellipse',art:'hand',parent:'Pata dianteira',parentJoint:'Pulso',pivot:[.5,.5]},
    {name:'Pata traseira',x:100,y:238,width:32,height:90,color:fur,shape:'capsule',art:'animalBody',accent,pivot:[.5,.08],parent:'Corpo',parentJoint:'Quadril',joints:[{name:'Tornozelo',kind:'joint',point:[.5,.9]}]},
    {name:'Patinha traseira',x:92,y:310,width:48,height:28,color:accent,shape:'ellipse',art:'hand',parent:'Pata traseira',parentJoint:'Tornozelo',pivot:[.5,.5]},
  ];
  return {id,name,description,category:'Animais',parts};
};
const robot = (): RiggedCharacterTemplate => {
  const metal = '#91A4B8', glow = '#5EEAD4';
  const parts: RiggedTemplatePart[] = [
    {name:'Corpo robótico',x:104,y:132,width:92,height:112,color:'#64748B',shape:'capsule',art:'robotBody',accent:glow,pivot:[.5,.12],joints:[{name:'Pescoço',kind:'joint',point:[.5,.08]},{name:'Ombro esquerdo',kind:'joint',point:[.08,.2]},{name:'Ombro direito',kind:'joint',point:[.92,.2]},{name:'Quadril esquerdo',kind:'joint',point:[.25,.92]},{name:'Quadril direito',kind:'joint',point:[.75,.92]}]},
    {name:'Cabeça robótica',x:116,y:34,width:68,height:72,color:metal,shape:'head',art:'robotHead',accent:glow,pivot:[.5,.9],parent:'Corpo robótico',parentJoint:'Pescoço'},
    {name:'Braço esquerdo',x:48,y:150,width:62,height:34,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.9,.5],parent:'Corpo robótico',parentJoint:'Ombro esquerdo',joints:[{name:'Cotovelo',kind:'joint',point:[.08,.5]}]},
    {name:'Antebraço esquerdo',x:10,y:183,width:58,height:30,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.92,.5],parent:'Braço esquerdo',parentJoint:'Cotovelo'},
    {name:'Braço direito',x:190,y:150,width:62,height:34,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.1,.5],parent:'Corpo robótico',parentJoint:'Ombro direito',joints:[{name:'Cotovelo',kind:'joint',point:[.92,.5]}]},
    {name:'Antebraço direito',x:232,y:183,width:58,height:30,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.08,.5],parent:'Braço direito',parentJoint:'Cotovelo'},
    {name:'Coxa esquerda',x:108,y:232,width:38,height:82,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.5,.08],parent:'Corpo robótico',parentJoint:'Quadril esquerdo',joints:[{name:'Joelho',kind:'joint',point:[.5,.92]}]},
    {name:'Canela esquerda',x:108,y:305,width:32,height:72,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.5,.08],parent:'Coxa esquerda',parentJoint:'Joelho'},
    {name:'Coxa direita',x:154,y:232,width:38,height:82,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.5,.08],parent:'Corpo robótico',parentJoint:'Quadril direito',joints:[{name:'Joelho',kind:'joint',point:[.5,.92]}]},
    {name:'Canela direita',x:160,y:305,width:32,height:72,color:metal,shape:'capsule',art:'robotLimb',accent:glow,pivot:[.5,.08],parent:'Coxa direita',parentJoint:'Joelho'},
  ];
  return {id:'robot-lumi',name:'Lumi — robô',description:'Robô simpático com braços, pernas e cabeça articulados.',category:'Fantasia',parts};
};
export const RIGGED_CHARACTER_TEMPLATES: RiggedCharacterTemplate[] = [
  robot(),
  human('basic-human','Humano básico','Modelo humano articulado de referência.','Pessoas',{skin:'#F2C6A0',hair:'#49352A',shirt:'#F59E0B',accent:'#FDE68A',pants:'#2563EB',shoes:'#334155'}),
  human('girl-curly','Lia — menina cacheada','Menina com cabelo cacheado, camiseta coral e calça azul.','Pessoas',{skin:'#B97853',hair:'#38251F',shirt:'#F06D72',accent:'#FFD166',pants:'#4169A1',shoes:'#F7F1E8',hairStyle:'curly'}),
  human('boy-blue','Theo — menino','Menino de cabelo curto, camiseta azul e calça mostarda.','Pessoas',{skin:'#E4B58F',hair:'#49352A',shirt:'#3B82C4',accent:'#FDE68A',pants:'#D69B36',shoes:'#334155'}),
  human('girl-purple','Maya — menina','Menina de cabelo longo, vestido lilás e sapatos claros.','Pessoas',{skin:'#F0C6A4',hair:'#5B342D',shirt:'#A78BFA',accent:'#FBCFE8',pants:'#8B5CF6',shoes:'#FFF1F2',hairStyle:'long'}),
  human('hero-green','Nico — aventureiro','Personagem de fantasia com roupa verde e detalhes dourados.','Fantasia',{skin:'#C98762',hair:'#2B211D',shirt:'#25866D',accent:'#F5C451',pants:'#285B4A',shoes:'#5B4636'}),
  animal('cat-orange','Pipoca — gatinho','Gatinho laranja com focinho claro e cauda articulada.','cat','#E99543','#FFF0D9'),
  animal('dog-brown','Bento — cachorrinho','Cachorrinho caramelo com focinho e patinhas claras.','dog','#B97848','#F7E3C5'),
];
export const getRiggedTemplatePreview = (template: RiggedCharacterTemplate): string => {
  const parts = template.parts.map((part) => `<g transform="translate(${part.x} ${part.y})">${partSvgBody(part)}</g>`).join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420" viewBox="0 0 300 420">${parts}</svg>`)}`;
};
const partSvgBody = (part: RiggedTemplatePart): string => {
  const {width:w,height:h,color:c,accent:a='#FFFFFF',art='skin'} = part;
  const outline = '#3B2B2A';
  if (art === 'fringe') return `<path d="M 2 ${h*.72} Q ${w*.12} 0 ${w*.5} ${h*.18} Q ${w*.78} 0 ${w-2} ${h*.7} Q ${w*.72} ${h*.48} ${w*.5} ${h*.56} Q ${w*.22} ${h*.45} 2 ${h*.72}Z" fill="${c}" stroke="${outline}" stroke-width="3"/>`;
  if (art === 'hair') return `<path d="M ${w*.08} ${h*.78} Q ${w*.02} ${h*.12} ${w*.5} ${h*.05} Q ${w*.98} ${h*.12} ${w*.92} ${h*.78} L ${w*.82} ${h*.42} Q ${w*.5} ${h*.22} ${w*.18} ${h*.42} Z" fill="${c}" stroke="${outline}" stroke-width="3"/><path d="M ${w*.25} ${h*.2} Q ${w*.5} ${h*.02} ${w*.75} ${h*.2}" fill="none" stroke="${a}" stroke-width="3" stroke-linecap="round"/>`;
  if (art === 'skin') return part.shape === 'head'
    ? `<ellipse cx="${w/2}" cy="${h/2}" rx="${w*.47}" ry="${h*.48}" fill="${c}" stroke="${outline}" stroke-width="3"/><ellipse cx="${w*.35}" cy="${h*.49}" rx="3.2" ry="4" fill="#352522"/><ellipse cx="${w*.65}" cy="${h*.49}" rx="3.2" ry="4" fill="#352522"/><path d="M ${w*.39} ${h*.69} Q ${w*.5} ${h*.77} ${w*.61} ${h*.69}" fill="none" stroke="#A94F55" stroke-width="2.5" stroke-linecap="round"/><circle cx="${w*.22}" cy="${h*.62}" r="5" fill="#E98B83" opacity=".55"/><circle cx="${w*.78}" cy="${h*.62}" r="5" fill="#E98B83" opacity=".55"/>`
    : `<rect x="2" y="2" width="${w-4}" height="${h-4}" rx="${Math.min(w,h)*.48}" fill="${c}" stroke="${outline}" stroke-width="3"/>`;
  if (art === 'shirt' || art === 'dress') return `<path d="M ${w*.28} 4 L ${w*.43} 0 Q ${w*.5} ${h*.12} ${w*.57} 0 L ${w*.72} 4 L ${w*.98} ${h*.22} L ${w*.83} ${h*.4} L ${w*.74} ${h*.31} L ${w*.78} ${h*.96} Q ${w*.5} ${h*1.02} ${w*.22} ${h*.96} L ${w*.26} ${h*.31} L ${w*.17} ${h*.4} L ${w*.02} ${h*.22} Z" fill="${c}" stroke="${outline}" stroke-width="3"/><path d="M ${w*.28} ${h*.58} Q ${w*.5} ${h*.68} ${w*.72} ${h*.58}" fill="none" stroke="${a}" stroke-width="5" stroke-linecap="round"/><circle cx="${w*.5}" cy="${h*.34}" r="6" fill="${a}"/>`;
  if (art === 'pants' || art === 'animalBody') return `<rect x="2" y="2" width="${w-4}" height="${h-4}" rx="${Math.min(w,h)*.42}" fill="${c}" stroke="${outline}" stroke-width="3"/><path d="M ${w*.5} 8 L ${w*.5} ${h-8}" stroke="${a}" stroke-width="3" opacity=".75"/>`;
  if (art === 'shoe') return `<path d="M 4 4 Q ${w*.42} 0 ${w*.55} ${h*.52} L ${w-4} ${h*.62} Q ${w} ${h-2} ${w-10} ${h-2} L 8 ${h-2} Q 0 ${h-2} 4 4Z" fill="${c}" stroke="${outline}" stroke-width="3"/><path d="M 8 ${h*.72} L ${w-7} ${h*.72}" stroke="${a}" stroke-width="3"/>`;
  if (art === 'hand') return `<ellipse cx="${w/2}" cy="${h/2}" rx="${w*.46}" ry="${h*.46}" fill="${c}" stroke="${outline}" stroke-width="3"/>`;
  if (art === 'catHead' || art === 'dogHead') return `<path d="M ${w*.08} ${h*.35} L ${w*.16} 2 L ${w*.38} ${h*.23} Q ${w*.5} ${h*.12} ${w*.62} ${h*.23} L ${w*.84} 2 L ${w*.92} ${h*.35} Q ${w} ${h*.78} ${w*.5} ${h*.96} Q 0 ${h*.78} ${w*.08} ${h*.35}Z" fill="${c}" stroke="${outline}" stroke-width="3"/><ellipse cx="${w*.34}" cy="${h*.48}" rx="4" ry="5" fill="#2B211D"/><ellipse cx="${w*.66}" cy="${h*.48}" rx="4" ry="5" fill="#2B211D"/><ellipse cx="${w*.5}" cy="${h*.68}" rx="${w*.22}" ry="${h*.16}" fill="${a}"/><path d="M ${w*.45} ${h*.64} L ${w*.5} ${h*.69} L ${w*.55} ${h*.64}" fill="#D87983"/><path d="M ${w*.5} ${h*.7} Q ${w*.43} ${h*.8} ${w*.36} ${h*.76} M ${w*.5} ${h*.7} Q ${w*.57} ${h*.8} ${w*.64} ${h*.76}" fill="none" stroke="${outline}" stroke-width="2"/>`;
  if (art === 'ear') return `<path d="M 3 ${h-2} Q 0 2 ${w*.55} 4 Q ${w+3} ${h*.55} ${w-3} ${h-2}Z" fill="${c}" stroke="${outline}" stroke-width="3"/><path d="M ${w*.3} ${h*.72} Q ${w*.2} ${h*.25} ${w*.58} ${h*.22}" fill="none" stroke="${a}" stroke-width="5"/>`;
  if (art === 'tail') return `<path d="M 4 ${h*.7} Q ${w*.35} 0 ${w*.65} ${h*.55} Q ${w*.9} ${h*.95} ${w-3} ${h*.25}" fill="none" stroke="${c}" stroke-width="${h*.65}" stroke-linecap="round"/><path d="M 4 ${h*.7} Q ${w*.35} 0 ${w*.65} ${h*.55}" fill="none" stroke="${a}" stroke-width="3" stroke-linecap="round"/>`;
  if (art === 'robotHead' || art === 'robotBody' || art === 'robotLimb') return `<rect x="3" y="3" width="${w-6}" height="${h-6}" rx="12" fill="${c}" stroke="${outline}" stroke-width="3"/><circle cx="${w*.35}" cy="${h*.42}" r="5" fill="${a}"/><circle cx="${w*.65}" cy="${h*.42}" r="5" fill="${a}"/><path d="M ${w*.3} ${h*.7} L ${w*.7} ${h*.7}" stroke="${a}" stroke-width="4" stroke-linecap="round"/>`;
  return `<rect x="2" y="2" width="${w-4}" height="${h-4}" rx="${Math.min(w,h)/2}" fill="${c}" stroke="${outline}" stroke-width="3"/>`;
};
const svgDataUrl = (part: RiggedTemplatePart) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${part.width}" height="${part.height}" viewBox="0 0 ${part.width} ${part.height}">${partSvgBody(part)}</svg>`)}`;
export const createRiggedTemplateElements = (template: RiggedCharacterTemplate, scale: number, offsetX: number, offsetY: number): SceneElement[] => {
  const ids = new Map<string,string>();
  template.parts.forEach((part) => ids.set(part.name, `tpl-${part.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-${Math.random().toString(36).slice(2,8)}`));
  return template.parts.map((part) => ({
    id: ids.get(part.name)!, name: part.name, kind: 'character', imageDataUrl: svgDataUrl(part),
    x: offsetX + part.x*scale, y: offsetY + part.y*scale, width: part.width*scale, height: part.height*scale,
    rotation:0, opacity:1, visible:true, locked:false,
    parentId:part.parent?ids.get(part.parent):undefined,
    parentJointId:part.parent&&part.parentJoint?jointId(part.parent,part.parentJoint):undefined,
    pivotX:part.pivot[0],pivotY:part.pivot[1],
    rigPoints:(part.joints||[]).map((joint)=>({id:jointId(part.name,joint.name),name:joint.name,kind:joint.kind,x:joint.point[0],y:joint.point[1]})),
  }));
};
