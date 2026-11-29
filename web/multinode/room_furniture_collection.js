import * as T from './vendor/three/three.mjs';
// Additional parametric furniture in the shared Room 3D catalog.
import { furnitureMaterial as material } from './room_furniture_materials.js';
function part(g,w,h,d,x,y,z,color='wood',radius=0){
 const geo=radius?new T.CylinderGeometry(w/2,w/2,h,40):new T.BoxGeometry(w,h,d);
 const m=new T.Mesh(geo,material(color));
 if(radius)geo.scale(1,1,d/w);m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;g.add(m);return m;
}
function top(g,w,h,d,x,y,z,c='wood',r=.06){
 const sh=new T.Shape(),a=-w/2,b=-d/2;r=Math.min(r,w/3,d/3);
 sh.moveTo(a+r,b);sh.lineTo(a+w-r,b);sh.quadraticCurveTo(a+w,b,a+w,b+r);sh.lineTo(a+w,b+d-r);sh.quadraticCurveTo(a+w,b+d,a+w-r,b+d);sh.lineTo(a+r,b+d);sh.quadraticCurveTo(a,b+d,a,b+d-r);sh.lineTo(a,b+r);sh.quadraticCurveTo(a,b,a+r,b);
 const geo=new T.ExtrudeGeometry(sh,{depth:h,bevelEnabled:true,bevelThickness:.006,bevelSize:.006,bevelSegments:2,curveSegments:8,steps:1});geo.rotateX(-Math.PI/2);geo.translate(0,-h/2,0);
 const m=new T.Mesh(geo,material(c));m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;g.add(m);return m;
}
function legs(g,w,d,h,c='wood',r=.025){for(const x of [-1,1])for(const z of [-1,1])part(g,r*2,h,r*2,x*w/2,h/2,z*d/2,c,1);}
function rod(g,a,b,r=.015,c='metal'){const v=new T.Vector3(...b).sub(new T.Vector3(...a)),m=part(g,r*2,v.length(),r*2,0,0,0,c,1);m.position.copy(new T.Vector3(...a).add(new T.Vector3(...b)).multiplyScalar(.5));m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize());}
function seat(g,w,d,h,c='cloth'){top(g,w,.15,d,0,h,0,c,.12);}
function coffee(g,v,p){
 const {w,d,h}=p.size;
 const turned=(profile,width,depth,x=0,z=0,name='coffee-table')=>{
  const geometry=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),96);
  geometry.scale(1,1,depth/width);
  const mesh=new T.Mesh(geometry,material('cream'));
  mesh.position.set(x,0,z);mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;g.add(mesh);
 };
 const tray=(width,depth,height,x=0,z=0)=>{
  const r=width/2,t=Math.min(.04,height*.12);
  turned([[0,0],[r*.56,0],[r*.57,.006],[r*.565,.02],[r*.38,height-t],[0,height-t]],width,depth,x,z,'tapered-pedestal');
  turned([[0,height-t],[r*.88,height-t],[r*.98,height-t*.75],[r,height-t*.3],
   [r*.995,height],[r*.965,height],[r*.94,height-t*.35],[r*.88,height-t*.5],[0,height-t*.5]],width,depth,x,z,'tray-top');
 };
 if(v===1)tray(w,d,h);
 if(v===2){
  const r=w/2,profile=[[0,0],[r*.90,0]];
  const curve=(c1,c2,end)=>{
   const last=profile.at(-1),bezier=new T.CubicBezierCurve(new T.Vector2(...last),new T.Vector2(...c1),new T.Vector2(...c2),new T.Vector2(...end));
   profile.push(...bezier.getPoints(20).slice(1).map(p=>[p.x,p.y]));
  };
  curve([r*.95,0],[r*.95,h*.035],[r*.95,h*.09]);
  curve([r*.96,h*.35],[r*.91,h*.51],[r*.39,h*.60]);
  curve([r*.41,h*.63],[r*.98,h*.68],[r,h*.91]);
  profile.push([r,h-.008],[r*.99,h],[0,h]);
  turned(profile,w,d,0,0,'hourglass-table');
 }
 if(v===3){
  const r=w/2,base=Math.min(.025,h*.08);
  turned([[0,0],[r*.94,0],[r*.94,base],[r*.99,base],[r,base+.006],
   [r,h-.01],[r*.99,h],[0,h]],w,d,0,0,'drum-table');
 }
 if(v===4){
  tray(w*.54,w*.54,h,-w*.23,-d/2+w*.27);
  tray(w*.68,w*.68,h*.74,w*.16,d/2-w*.34);
 }
}
function chair(g,v,p){
 const {w,d,h}=p.size,y=Math.min(v===3?.78:.46,h-.31),back=h-y-.08;
 legs(g,w-.1,d-.1,y-.06,v===2?'cream':'wood',v===2?.045:.024);seat(g,w,d,y,v===1?'cloth':v===2?'cream':'wood');
 top(g,w-.02,back,.085,0,h-back/2,-d/2+.03,v===1?'cloth':v===2?'cream':'wood',.03);
 if(v===3){for(const x of [-(w-.1)/2,(w-.1)/2])rod(g,[x,.3,-(d-.1)/2],[x,.3,(d-.1)/2],.012);rod(g,[-(w-.1)/2,.3,(d-.1)/2],[(w-.1)/2,.3,(d-.1)/2],.012);}
}
function armchair(g,v,p){
 const {w,d,h}=p.size,y=Math.min(.38,h-.3),back=h-y+.1;
 if(v===2){part(g,.55,.04,.55,0,.025,0,'metal',1);part(g,.075,y-.1,.075,0,(y-.1)/2+.03,0,'metal',1);}else legs(g,w-.29,d-.16,y-.07,'wood',.024);
 seat(g,w-.13,d-.05,y,'cloth');top(g,w-.11,back,.15,0,h-back/2,-d/2+.075,'cloth',.07);
 for(const x of [-w/2+.07,w/2-.07]){if(v===3){for(const z of [-d/2+.095,d/2-.105])part(g,.045,.31,.045,x,y+.1,z);top(g,.09,.065,d,x,y+.28,0,'wood',.03);}else top(g,.14,.27,d-.03,x,y+.18,0,'cloth',.05);}
}

function sofa(g,v,p){
 const {w,d,h}=p.size,corner=p.corner!=='straight',depth=corner?d-.64:d,z=-(d-depth)/2;
 const arm=v===1?.24:v===2?.27:.13,seatY=v===3?.32:.24,baseH=v===3?.22:v===2?.3:.28;
 const n=p.sections,cell=(w-2*arm)/n;
 if(v===3){const feet=new T.Group();legs(feet,w-.34,depth-.2,.22,'metal',.018);feet.position.z=z;g.add(feet);}
 if(v!==1)top(g,w-.14,baseH,depth,0,seatY,z,'cloth',v===2?.29:.08);
 for(let i=0;i<n;i++){
  const x=-(w-2*arm)/2+cell*(i+.5),extended=corner&&i===(p.corner==='left'?0:n-1),length=extended?d:depth,cz=-d/2+length/2;
  if(v===1||extended)top(g,cell-.02,baseH,length,x,seatY,cz,'cloth',.1).name=v===1?'sofa-seat':'sofa-base';
  if(v!==1)top(g,cell-.02,.12,length-.16,x,seatY+baseH/2+.06,cz+.04,'cloth',.06).name='sofa-seat';
  top(g,cell-.02,h-seatY-.1,v===2?.22:v===3?.17:.2,x,(h+seatY+.1)/2,-d/2+.11,'cloth',.08).name='sofa-back';
 }
 for(const x of [-w/2+arm/2,w/2-arm/2])top(g,arm,.35,depth-.03,x,seatY+.24,z,'cloth',v===2?.12:.06);
}
export function furniturePillow(g,x,y,z,width=.68,depth=.44){
 const geometry=new T.SphereGeometry(1,48,24),positions=geometry.attributes.position;
 const curve=(v,p)=>Math.sign(v)*Math.pow(Math.abs(v),p);
 for(let i=0;i<positions.count;i++){
  const px=positions.getX(i),py=positions.getY(i),pz=positions.getZ(i);
  positions.setXYZ(i,width/2*curve(px,.45),.085*curve(py,1.2),depth/2*curve(pz,.45));
 }
 geometry.computeVertexNormals();
 const cushion=new T.Group(),body=new T.Mesh(geometry,material('linen'));
 body.castShadow=body.receiveShadow=true;cushion.add(body);
 const edge=[];for(let i=0;i<=96;i++){const a=i*Math.PI*2/96;edge.push(new T.Vector3(width/2*curve(Math.cos(a),.45),0,depth/2*curve(Math.sin(a),.45)));}
 const seam=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(edge),96,.0015,4,false),material('linen'));
 cushion.add(seam);cushion.position.set(x,y,z);cushion.rotation.set(.04,x<0?-.045:.045,0);g.add(cushion);
}
function bed(g,v,p){
 const {w,d,h}=p.size,mw=w-.18,md=d-.12,base=v===2?.16:.25,mattress=base+.18;
 legs(g,w-.33,d-.27,base-.06,'wood',.04);top(g,w-.06,.18,d,0,base,0,v===1?'cloth':'wood',.05);
 top(g,mw,.22,md,0,mattress,0,'linen',.1);top(g,w,h-.17,.14,0,(h+.17)/2,-d/2+.07,v===1?'cloth':'wood',.05);
 top(g,mw-.04,.035,md*.595,0,mattress+.13,md*.167,'cloth',.02);
 const width=Math.min(.68,p.bedSize==='single'?mw-.12:mw/2-.1);
 for(const x of p.bedSize==='single'?[0]:[-mw/4,mw/4])furniturePillow(g,x,mattress+.195,-md/2+.33,width);
 if(v===3)for(const x of [-w/2+.03,w/2-.03])part(g,.065,h*.72,.065,x,h*.36,-d/2+.03,'wood');
}

function shelf(g,v,p){
 const {w,d,h}=p.size,rows=Math.max(3,Math.min(20,Math.round(h/(v===2?.375:.35)))),pitch=(h-.1)/rows;
 if(v===1){for(let j=0;j<=rows;j++)part(g,w,.04,d,0,.08+j*pitch,0);for(let j=0;j<rows;j++)for(const x of [-w/2+.025,w/2-.025,(j%2?-.148:.148)*w])part(g,.035,pitch-.04,d,x,.08+(j+.5)*pitch,0);}
 if(v===2){for(let j=0;j<rows;j++)part(g,w,.045,d,0,.3+j*(h-.35)/(rows-1),0,'wood');for(const x of [-w*.338,w*.338])part(g,.055,h,.055,x,h/2,-d/2+.02,'metal');}
 if(v===3){const cols=Math.max(2,Math.min(20,Math.round(w/.35))),cell=(w-.04)/cols;for(let j=0;j<=rows;j++)part(g,w,.04,d,0,.08+j*pitch,0);for(let i=0;i<=cols;i++)part(g,.04,h-.06,d,-w/2+.02+i*cell,(h+.06)/2,0);for(const [i,j] of [[0,0],[Math.floor(cols/2),Math.floor(rows/2)],[cols-1,rows-1]])part(g,cell-.04,pitch-.06,d-.05,-w/2+.02+cell*(i+.5),.1+pitch*(j+.5),0,'cream');}
}
const groups=[
 ['coffeeTable','Журнальные столики',coffee,[['Tray','Светлая столешница с бортиком на конической опоре'],['Hourglass','Светлый столик с плавным силуэтом песочных часов'],['Drum','Низкий светлый цилиндр с утопленным основанием'],['Nesting','Пара светлых столиков с бортиком разной высоты']]],
 ['chair','Стулья',chair,[['Upholstered','Мягкий обеденный стул'],['Mono Shell','Скруглённый пластиковый силуэт'],['Bar','Барный стул с подножкой']]],
 ['armchair','Кресла',armchair,[['Low Lounge','Низкое кресло с широкими мягкими боковинами'],['Swivel','Кресло на центральной вращающейся опоре'],['Wood Arms','Компактное кресло с деревянными подлокотниками']]],
 ['sofa','Диваны',sofa,[['Modular','Три низких независимых модуля'],['Rounded','Мягкий округлый силуэт'],['Raised','Компактный диван на высоких ножках']]],
 ['bed','Кровати',bed,[['Soft Headboard','Мягкое высокое изголовье'],['Low Platform','Низкая деревянная платформа'],['Timber Frame','Выраженная деревянная рама']]],
 ['shelf','Стеллажи',shelf,[['Offset','Асимметричные секции'],['Wall Shelf','Настенная система полок'],['Divider','Открытая перегородка с ячейками']]]
];
const nominal={
 coffeeTable:[[800,800,380],[550,550,550],[1000,1000,350],[1180,1025,500]],
 chair:[[500,500,961],[500,500,961],[500,500,1131]],
 armchair:[[880,750,945],[880,750,945],[840,750,945]],
 sofa:[[2600,922,711],[2180,932,801],[1890,817,866]],
 bed:[[1880,2220,1121],[1880,2220,701],[1880,2220,1121]],
 shelf:[[1350,340,1660],[1300,270,1500],[1790,360,1780]]
};
export const collectionCatalog=groups.flatMap(([kind,category,builder,items])=>items.map(([name,description],i)=>{
 const [w,d,h]=nominal[kind][i];
 return {id:`${kind}-new-${i+1}`,kind,category,name,description,variant:i+1,...(kind==='coffeeTable'?{round:i<3,footprintRatio:d/w}:{}),nominal:{w,d,h}};
}));
const builders=Object.fromEntries(groups.map(([kind,,builder])=>[kind,builder]));
export function buildCollectionModel(entry,p){const g=new T.Group();builders[entry.kind](g,entry.variant,p);return g;}
