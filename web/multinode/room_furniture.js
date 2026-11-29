import {lampCatalog, buildLampModel} from './room_lamps.js?build=20261023-pendant-open';
import {extrasCatalog, buildExtraModel} from './room_furniture_extras.js';
// Original procedural furniture, shared by Room 3D and its review gallery.
import * as T from './vendor/three/three.mjs';
import {kitchenCatalog, buildKitchenModel, wardrobeCatalog, buildWardrobeModel, buildSideboardModel} from './room_kitchen.js';
import { furniturePalette as palette, furnitureMaterial, applyFurnitureColors } from './room_furniture_materials.js';
import { collectionCatalog, buildCollectionModel, furniturePillow } from './room_furniture_collection.js';
const materialKinds=new Map(Object.entries(palette).map(([kind,color])=>[color,kind]));
function mat(color) { return furnitureMaterial(materialKinds.get(color)); }
const oak=palette.wood, walnut=palette.wood, cream=palette.cream, fabric=palette.cloth, dark=palette.metal, steel=palette.metal, rust=palette.cloth, olive=palette.cloth;
function mesh(g, geometry, color, x=0,y=0,z=0, metal=false) {
  const m = new T.Mesh(geometry, mat(color, metal)); m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; g.add(m); return m;
}
function box(g,w,h,d,x,y,z,c=oak) { return mesh(g,new T.BoxGeometry(w,h,d),c,x,y,z); }
function roundShape(w,d,r) {
  const s=new T.Shape(), x=-w/2,y=-d/2;
  s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);
  s.lineTo(x+w,y+d-r);s.quadraticCurveTo(x+w,y+d,x+w-r,y+d);
  s.lineTo(x+r,y+d);s.quadraticCurveTo(x,y+d,x,y+d-r);
  s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);return s;
}
function soft(g,w,h,d,x,y,z,c=cream,r=.045) {
  const bevel=Math.min(r,h*.22,w*.08,d*.08);
  const geo=new T.ExtrudeGeometry(roundShape(w-bevel*2,d-bevel*2,Math.min(r,w/5,d/5)),{depth:h-bevel*2,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:bevel,bevelThickness:bevel,curveSegments:3});
  geo.rotateX(-Math.PI/2);geo.translate(0,-h/2+bevel,0);
  return mesh(g,geo,c,x,y,z);
}
function cyl(g,rt,rb,h,x,y,z,c=oak,n=12,metal=false) { return mesh(g,new T.CylinderGeometry(rt,rb,h,n),c,x,y,z,metal); }
function rod(g,a,b,r,c=oak,metal=false,r2=r) {
  const v=new T.Vector3(...b).sub(new T.Vector3(...a));
  const m=cyl(g,r2,r,v.length(),...(new T.Vector3(...a).addScaledVector(v,.5).toArray()),c,8,metal);
  m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize());return m;
}
function legs(g,w,d,h,c=oak,splay=.035,r=.024) {
  for(const x of [-1,1]) for(const z of [-1,1]) rod(g,[x*(w/2+splay),0,z*(d/2+splay)],[x*w/2,h,z*d/2],r,c,false,r*.8);
}
function shell(g,w,points,c) {
  const vertices=[],indices=[];
  for(const [y,z] of points) vertices.push(-w/2,y,z,w/2,y,z);
  for(let i=0;i<points.length-1;i++){let k=i*2;indices.push(k,k+2,k+1,k+1,k+2,k+3);}
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setIndex(indices);geo.computeVertexNormals();
  const m=mesh(g,geo,c);m.material=mat(c).clone();m.material.side=T.DoubleSide;return m;
}
function pillow(g,w,d,x,y,z) { furniturePillow(g,x,y,z,w,d); }
function books(g,x,y,z,count=5) {
  const colors=[cream,fabric,palette.stone,walnut,palette.metal];
  for(let i=0;i<count;i++) box(g,.045,.21+(i%3)*.025,.17,x+i*.05,y+.12,z,colors[i%5]);
}

// Dimensions describe the construction envelope. Cross sections stay in metres.
function chair(g,p,v) {
  const {w,d,h}=p.size, seat=Math.min(.47,h-.24), back=-d/2+.045;
  if(v===1){
    legs(g,w-.15,d-.16,seat-.025,oak,.035,.024);
    soft(g,w,.055,d-.02,0,seat,0,oak,.065);
    const count=Math.max(3,Math.min(35,Math.round((w-.1)/.08)));
    for(let i=0;i<count;i++){const x=(i/(count-1)-.5)*(w-.09);rod(g,[x,seat+.025,back+.04],[x,h-.06,back],.011,oak);}
    soft(g,w,.065,.055,0,h-.033,back,oak,.018);
    for(const z of [-1,1])rod(g,[-w/2+.075,.18,z*(d/2-.08)],[w/2-.075,.18,z*(d/2-.08)],.011);
  } else if(v===2){
    for(const x of [-w/2+.025,w/2-.025]){
      const a=[[x,.02,back],[x,.02,d/2-.035],[x,.08,d/2-.018],[x,seat-.04,d/2-.018],[x,seat-.04,back],[x,h-.02,back-.02]];
      for(let i=1;i<a.length;i++)rod(g,a[i-1],a[i],.018,steel,true);
    }
    rod(g,[-w/2+.025,.02,back],[w/2-.025,.02,back],.018,steel,true);
    soft(g,w,.065,d-.09,0,seat,.015,fabric);soft(g,w-.02,h-seat-.09,.065,0,(h+seat+.04)/2,back,fabric);
  } else {
    legs(g,w-.16,d-.17,seat-.03,dark,.055,.013);
    shell(g,w,[[seat+.02,d/2],[seat-.01,d/2-.07],[seat-.02,back+.13],[seat+.02,back+.02],[seat+.11,back-.02],[h-.1,back-.035],[h,back-.015]],rust);
    rod(g,[-w/2+.08,seat-.08,back+.08],[w/2-.08,seat-.08,d/2-.08],.009,dark);
  }
}
function armchair(g,p,v){
  const {w,d,h}=p.size, seat=Math.min(.46,h-.25), back=-d/2+.09;
  if(v===2){
    for(const x of [-w/2+.0375,w/2-.0375]){
      rod(g,[x,0,d/2-.03],[x,h-.03,back],.032,walnut);
      rod(g,[x,0,-d/2+.03],[x,seat+.14,d/2-.03],.032,walnut);
      soft(g,.075,.055,d,x,seat+.16,0,walnut,.018);
    }
    soft(g,w-.14,.1,d-.19,0,seat,.04,cream);
    const b=soft(g,w-.14,h-seat-.05,.11,0,(h+seat)/2,back,cream);b.rotation.x=-.12;
    rod(g,[-w/2+.04,seat-.05,d/2-.09],[w/2-.04,seat-.05,d/2-.09],.024,walnut);
    return;
  }
  const c=v===1?rust:olive, base=seat-.18;
  if(v===1)legs(g,w-.17,d-.19,base-.09,walnut,.035,.035);
  else {
    for(const x of [-1,1])for(const z of [-1,1])rod(g,[0,.13,0],[x*(w/2-.08),.025,z*(d/2-.09)],.02,steel,true);
    cyl(g,.04,.045,Math.max(.05,base-.03),0,(base+.03)/2,0,steel,10,true);
  }
  soft(g,w,.2,d,0,base,0,c,.085);soft(g,w-.23,.14,d-.19,0,seat,.045,c,.075);
  soft(g,w-.06,h-seat+.02,.18,0,(h+seat-.02)/2,back,c,.07);
  for(const x of [-w/2+.08,w/2-.08])soft(g,.16,.26,d-.04,x,seat+.09,0,c,.07);
}
function table(g,p,v){
  const {w,d,h}=p.size,t=.032;
  const turned=(profile,name)=>{
    const m=mesh(g,new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),96),cream);
    m.name=name;return m;
  };
  if(v===2){
    const r=w/2,base=Math.min(.28,w*.24),top=h-t;
    turned([[0,0],[base*.98,0],[base,.008],[base,.02],[base*.70,top-.01],[base*.68,top],[0,top]],'dining-pedestal');
    turned([[0,h-t],[r-.008,h-t],[r,h-t+.008],[r,h-.006],[r-.006,h],[0,h]],'dining-top');
  }else{
    const base=Math.min(.28,Math.min(w,d)*.28),body=base*.61,top=h-t;
    const profile=[[0,0],[base-.006,0],[base,.006],[base,.022],[base-.006,.028],[body,.028],[body,top*.10],[body*.78,top*.76]];
    const shoulder=new T.CubicBezierCurve(new T.Vector2(body*.78,top*.76),new T.Vector2(body*.76,top*.85),new T.Vector2(body*.40,top*.88),new T.Vector2(body*.40,top));
    profile.push(...shoulder.getPoints(16).slice(1).map(p=>[p.x,p.y]),[0,top]);
    turned(profile,'dining-pedestal');
    const geometry=new T.ExtrudeGeometry(roundShape(w-.008,d-.008,.045),{depth:t-.008,bevelEnabled:true,bevelSize:.004,bevelThickness:.004,bevelSegments:3,curveSegments:10,steps:1});
    geometry.rotateX(-Math.PI/2);geometry.translate(0,h-t+.004,0);
    mesh(g,geometry,cream).name='dining-top';
  }
}

function sofa(g,p,v){
  const {w,d,h}=p.size, corner=p.corner!=='straight', standardDepth=corner?Math.max(.55,d-.64):d;
  const zBack=-d/2, z= zBack+standardDepth/2, seats=p.sections;
  const arm=v===3?.23:.16, inner=w-2*arm, cell=inner/seats, c=v===1?fabric:v===2?olive:rust;
  const seat=Math.min(.46,h-.23),base=seat-.17;
  if(v===1){const feet=new T.Group();legs(feet,w-.27,standardDepth-.2,base-.12,oak,.015,.032);feet.position.z=z;g.add(feet);}
  if(v===3)box(g,w-.3,.09,standardDepth-.18,0,.045,z,walnut);
  if(v!==2)soft(g,w,.24,standardDepth,0,base,z,c,.07);
  for(let i=0;i<seats;i++){
    const x=-inner/2+cell*(i+.5),ext=corner&&((p.corner==='left'&&i===0)||(p.corner==='right'&&i===seats-1));
    const length=ext?d:standardDepth,cz=zBack+length/2;
    if(v===2||ext)soft(g,cell-.015,.24,length,x,base,cz,c,.055);
    soft(g,cell-.025,.14,length-.19,x,seat,cz+.065,v===1?cream:c,.055).name='sofa-seat';
    soft(g,cell-.025,h-seat-.01,.18,x,(h+seat-.01)/2,zBack+.09,c,.055).name='sofa-back';
  }
  for(const x of [-w/2+arm/2,w/2-arm/2]){
    if(v===3){const m=cyl(g,.115,.115,standardDepth-.03,x,seat+.06,z,rust,16);m.rotation.x=Math.PI/2;}
    else soft(g,arm,.29,standardDepth-.02,x,seat+.06,z,c,.055);
  }
}
function bedding(g,w,d,y,single){
  soft(g,w,.2,d,0,y,0,palette.linen,.08);
  if(single)pillow(g,Math.min(.65,w-.12),.46,0,y+.185,-d/2+.35);
  else for(const x of [-w/4,w/4])pillow(g,Math.min(.7,w/2-.1),.46,x,y+.185,-d/2+.35);
  soft(g,w+.02,.032,Math.min(.67,d*.35),0,y+.118,d/2-.36,olive,.02);
}
function bed(g,p,v){
  const {w,d,h}=p.size, base=Math.min(.3,h-.42), mattress=base+.17;
  if(v===1){
    box(g,w-.34,.13,d-.3,0,.065,0,walnut);soft(g,w,.16,d,0,base,0,oak,.035);
    const count=Math.max(4,Math.min(70,Math.round((w-.08)/.155))), span=w-.115;
    for(let i=0;i<count;i++)box(g,.115,h-base-.025,.055,(i/(count-1)-.5)*span,(h+base-.025)/2,-d/2+.028,oak);
    box(g,w,.055,.065,0,h-.0275,-d/2+.033,oak);
  }else if(v===2){
    legs(g,w-.3,d-.32,.13,walnut,0,.035);soft(g,w,.27,d,0,base,0,fabric,.07);
    const n=Math.max(2,Math.min(20,Math.round(w/.62))), cell=w/n;
    for(let i=0;i<n;i++)soft(g,cell-.01,h-.05,.16,(i-(n-1)/2)*cell,(h+.05)/2,-d/2+.08,fabric,.04);
  }else{
    for(const x of [-w/2+.028,w/2-.028])for(const z of [-d/2+.028,d/2-.028])box(g,.055,h,.055,x,h/2,z,walnut);
    for(const x of [-w/2+.028,w/2-.028])box(g,.055,.055,d,x,h-.0275,0,walnut);
    for(const z of [-d/2+.028,d/2-.028])box(g,w,.055,.055,0,h-.0275,z,walnut);
    box(g,w-.055,.18,d-.055,0,base,0,walnut);box(g,w-.055,.42,.055,0,base+.3,-d/2+.028,walnut);
  }
  bedding(g,w-.18,d-.2,mattressHeight(mattress,h),p.bedSize==='single');
}
function mattressHeight(y,h){return Math.min(y,h-.27);}

function shelf(g,p,v){
  const {w,d,h}=p.size, rows=Math.max(3,Math.min(24,Math.round(h/.4))), bottom=.1;
  if(v===2){
    const cols=3,cell=w/cols;
    for(let col=0;col<cols;col++){
      const n=Math.max(1,rows-col), x=(col-1)*cell, pitch=(h-.035)/rows;
      for(let row=0;row<=n;row++)box(g,cell,.035,d,x,.0175+row*pitch,0,oak);
      for(const dx of [-cell/2+.015,cell/2-.015])box(g,.03,n*pitch,d,x+dx,n*pitch/2,0,oak);
      books(g,x-cell*.25,.04,0,Math.max(1,Math.min(5,Math.floor(cell/.09))));
    }
    return;
  }
  if(v===1){
    for(const x of [-w/2+.03,w/2-.03]){
      rod(g,[x,0,d/2-.024],[x,h-.024,-d/2+.075],.024,walnut);
      rod(g,[x,0,-d/2+.024],[x,h-.024,-d/2+.024],.024,walnut);
    }
  }else{
    legs(g,w-.05,d-.06,h-.013,dark,0,.013);
    rod(g,[-w/2+.025,.05,-d/2+.03],[w/2-.025,h-.025,-d/2+.03],.008,dark);
    rod(g,[w/2-.025,.05,-d/2+.03],[-w/2+.025,h-.025,-d/2+.03],.008,dark);
  }
  for(let i=0;i<rows;i++){
    const y=bottom+i*(h-bottom-.06)/(rows-1),depth=v===1?d-(d-.16)*i/rows:d,z=-d/2+depth/2;
    box(g,w,.035,depth,0,y,z,v===1?oak:walnut);
    if(i%2===0&&i<rows-1)books(g,-w/2+.09,y+.02,z,Math.max(1,Math.min(6,Math.floor(w/.09)-2)));
  }
}

export const catalog=[
  {"id": "chair-1", "category": "Стулья", "kind": "chair", "name": "01 · Spindle", "description": "Деревянный стул со спинкой из прутьев и раздвинутыми ножками.", "variant": 1, "nominal": {"w": 500, "d": 480, "h": 923}},
  {"id": "chair-2", "category": "Стулья", "kind": "chair", "name": "02 · Cantilever", "description": "Консольный каркас из металла, мягкие сиденье и спинка.", "variant": 2, "nominal": {"w": 500, "d": 570, "h": 890}},
  {"id": "chair-3", "category": "Стулья", "kind": "chair", "name": "03 · Shell", "description": "Единая гнутая оболочка на тонких металлических ножках.", "variant": 3, "nominal": {"w": 500, "d": 550, "h": 870}},
  {"id": "armchair-1", "category": "Кресла", "kind": "armchair", "name": "01 · Lounge", "description": "Мягкое кресло с наклонной спинкой, широкими подлокотниками и деревянными ножками.", "variant": 1, "nominal": {"w": 800, "d": 760, "h": 900}},
  {"id": "armchair-2", "category": "Кресла", "kind": "armchair", "name": "02 · Timber sling", "description": "Открытая деревянная рама, тканевые подушки и тонкие подлокотники.", "variant": 2, "nominal": {"w": 740, "d": 780, "h": 790}},
  {"id": "armchair-3", "category": "Кресла", "kind": "armchair", "name": "03 · Swivel club", "description": "Компактное клубное кресло на четырёхлучевой поворотной опоре.", "variant": 3, "nominal": {"w": 790, "d": 730, "h": 900}},
  {"id":"table-1","category":"Столы","kind":"table","name":"Square","description":"Light square tabletop on a sculpted pedestal; independent width and depth","variant":1,"nominal":{"w":1000,"d":1000,"h":750}},
  {"id":"table-2","round":true,"footprintRatio":1,"category":"Столы","kind":"table","name":"Round","description":"Light round tabletop on a tapered pedestal","variant":2,"nominal":{"w":1200,"d":1200,"h":750}},
  {"id": "sofa-1", "category": "Диваны", "kind": "sofa", "name": "01 · Studio three", "description": "Трёхместный диван: отдельные подушки, тонкие подлокотники и открытые ножки.", "variant": 1, "nominal": {"w": 2180, "d": 850, "h": 870}},
  {"id": "sofa-2", "category": "Диваны", "kind": "sofa", "name": "02 · Corner modules", "description": "Модульный угловой диван с удлинённой секцией шезлонга.", "variant": 2, "nominal": {"w": 2450, "d": 860, "h": 900}},
  {"id": "sofa-3", "category": "Диваны", "kind": "sofa", "name": "03 · Soft two", "description": "Двухместный диван с округлыми валиками подлокотников и цоколем.", "variant": 3, "nominal": {"w": 1900, "d": 860, "h": 870}},
  {"id": "bed-1", "category": "Кровати", "kind": "bed", "name": "01 · Platform", "description": "Низкая платформа с деревянной рамой и реечной спинкой.", "variant": 1, "nominal": {"w": 1840, "d": 2160, "h": 840}},
  {"id": "bed-2", "category": "Кровати", "kind": "bed", "name": "02 · Upholstered", "description": "Обитая кровать с высоким секционным изголовьем и мягким основанием.", "variant": 2, "nominal": {"w": 1860, "d": 2200, "h": 1080}},
  {"id": "bed-3", "category": "Кровати", "kind": "bed", "name": "03 · Canopy", "description": "Лёгкая кровать с четырьмя стойками и открытым верхним каркасом.", "variant": 3, "nominal": {"w": 1800, "d": 2200, "h": 2080}},
  {"id": "cabinet-1", "category": "Шкафы", "kind": "cabinet", "name": "Sideboard", "description": "Light handleless sideboard along a wall path", "variant": 1, "nominal": {"w": 1600, "d": 450, "h": 750}},
  {"id": "shelf-1", "category": "Стеллажи", "kind": "shelf", "name": "01 · Ladder", "description": "Наклонный стеллаж с пятью полками разной глубины.", "variant": 1, "nominal": {"w": 930, "d": 490, "h": 1880}},
  {"id": "shelf-2", "category": "Стеллажи", "kind": "shelf", "name": "02 · Step grid", "description": "Асимметричная система кубических секций ступенчатой высоты.", "variant": 2, "nominal": {"w": 1380, "d": 330, "h": 1490}},
  {"id": "shelf-3", "category": "Стеллажи", "kind": "shelf", "name": "03 · Frame", "description": "Открытый металлический каркас с деревянными полками и диагональной связью.", "variant": 3, "nominal": {"w": 1020, "d": 390, "h": 1850}},
 ...collectionCatalog, ...extrasCatalog, ...kitchenCatalog, ...wardrobeCatalog, ...lampCatalog];
const collectionIds=new Set(collectionCatalog.map(entry=>entry.id));
const builders={chair,armchair,table,sofa,bed,shelf};
export function furnitureOptions(entry, options={}) {
  return {...(entry.kind==='chandelier'?{ceilingOffset:Math.max(0,Number(options.ceilingOffset??200)||0)}:{}),...(entry.kind==='rug'?{cornerRadius:Math.max(0,Number(options.cornerRadius)||0)}:{}),corner:['straight','left','right'].includes(options.corner)?options.corner:(entry.id==='sofa-2'?'right':'straight'),
    bedSize:options.bedSize==='single'?'single':'double',sections:Math.max(1,Math.min(5,Math.round(Number(options.sections)||3)))};
}
export function furnitureDimensions(entry,options={}){
  const p=furnitureOptions(entry,options),size={...entry.nominal};
  if(entry.kind==='sofa'&&p.corner!=='straight')size.d+=640;
  if(entry.kind==='bed'&&p.bedSize==='single')size.w=1050;
  return size;
}
export function furnitureMinimums(entry,options={}){
  const p=furnitureOptions(entry,options);
  return {floorLamp:{w:150,d:150,h:400},tableLamp:{w:100,d:100,h:150},chandelier:{w:150,d:150,h:80},chair:{w:350,d:350,h:650},armchair:{w:500,d:500,h:650},table:{w:750,d:entry.round?750:500,h:350},
    sofa:{w:1100,d:p.corner==='straight'?600:1240,h:650},bed:{w:800,d:1500,h:700},
    cabinet:{w:300,d:200,h:300},tv:{w:300,d:20,h:200},rug:{w:100,d:100,h:2},shelf:{w:450,d:250,h:800},coffeeTable:{w:550,d:400,h:300},wardrobe:{w:300,d:200,h:300},kitchen:{w:300,d:200,h:300}}[entry.kind];
}
export function buildModel(entry,options={}) {
  const p=furnitureOptions(entry,options),nominal=furnitureDimensions(entry,p),minimum=furnitureMinimums(entry,p);
  p.size=Object.fromEntries(['w','d','h'].map(axis=>[axis,Math.max(minimum[axis],Number(options.dimensions?.[axis])||nominal[axis])/1000]));
  if(entry.footprintRatio){p.size.w=Math.max(p.size.w,minimum.d/1000/entry.footprintRatio);p.size.d=p.size.w*entry.footprintRatio;}
  const dimensions=Object.fromEntries(Object.entries(p.size).map(([k,v])=>[k,v*1000]));
  let model;
  if(lampCatalog.some(lamp=>lamp.kind===entry.kind))model=buildLampModel(entry,{...options,...p,dimensions});
  else if(entry.kind==='tv'||entry.kind==='rug')model=buildExtraModel(entry,{...options,dimensions});
  else if(entry.kind==='cabinet')model=buildSideboardModel(entry,{...options,dimensions});
  else if(entry.kind==='wardrobe')model=buildWardrobeModel(entry,{...options,dimensions});
  else if(entry.kind==='kitchen')model=buildKitchenModel(entry,{...options,dimensions});
  else if(collectionIds.has(entry.id))model=buildCollectionModel(entry,p);
  else {model=new T.Group();builders[entry.kind](model,p,entry.variant);}
  return applyFurnitureColors(model,entry.kind);
}
const thumbnails=new Map();
export function furnitureThumbnails(entries){
  const missing=entries.filter(entry=>!thumbnails.has(entry.id));
  if(!missing.length)return entries.map(entry=>thumbnails.get(entry.id));
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
  // Library previews share one white finish, independent of scene colors.
  const previewMaterial=new T.MeshStandardMaterial({color:0xffffff,roughness:.8,metalness:0,side:T.DoubleSide});
  renderer.setSize(224,176);renderer.setClearColor(0,0);renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.3;
  try{
    for(const entry of missing){
      const scene=new T.Scene(),model=buildModel(entry);scene.add(model);
      model.traverse(object=>{if(object.isMesh)object.material=previewMaterial;});
      scene.add(new T.HemisphereLight(0xffffff,0x727466,2.6));
      const light=new T.DirectionalLight(0xffeedb,3);light.position.set(3,5,4);scene.add(light);
      const bounds=new T.Box3().setFromObject(model),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
      const camera=new T.PerspectiveCamera(32,224/176,.01,100),distance=size.length()*1.8;
      camera.position.copy(center).add(new T.Vector3(1,.7,1.3).normalize().multiplyScalar(distance));camera.lookAt(center);
      renderer.render(scene,camera);thumbnails.set(entry.id,renderer.domElement.toDataURL('image/png'));
      model.traverse(o=>{o.geometry?.dispose();});
    }
  }finally{previewMaterial.dispose();renderer.dispose();renderer.forceContextLoss();}
  return entries.map(entry=>thumbnails.get(entry.id));
}
