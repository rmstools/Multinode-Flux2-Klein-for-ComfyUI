import * as T from './vendor/three/three.mjs';
import {furnitureMaterial} from './room_furniture_materials.js';

export const kitchenCatalog = [
    {id:'kitchen-new-1',kind:'kitchen',category:'Кухни',name:'Kitchen',description:'Handleless kitchen along a wall path',variant:1,nominal:{w:2400,d:600,h:2400}},
    {id:'kitchen-new-3',kind:'kitchen',category:'Кухни',name:'Island',description:'Rectangular handleless island',variant:3,nominal:{w:1800,d:900,h:900}},
];
export const wardrobeCatalog = [
    {id:'wardrobe-1',kind:'wardrobe',category:'Шкафы',name:'Wardrobe',description:'Handleless wardrobe along a wall path',variant:1,nominal:{w:2400,d:600,h:2400}},
];
const cross = (a,b) => a.x*b.y-a.y*b.x;
const sub = (a,b) => ({x:a.x-b.x,y:a.y-b.y});
const signedArea = points => points.reduce((sum,a,i)=>sum+cross(a,points[(i+1)%points.length]),0)/2;

export function kitchenBounds(points) {
    return {x1:Math.min(...points.map(p=>p.x)),y1:Math.min(...points.map(p=>p.y)),
        x2:Math.max(...points.map(p=>p.x)),y2:Math.max(...points.map(p=>p.y))};
}
function intersection(a,u,b,v) {
    const det=cross(u,v);
    if(Math.abs(det)<1e-8)return null;
    const t=cross(sub(b,a),v)/det;
    return {x:a.x+u.x*t,y:a.y+u.y*t};
}
function offsetPath(path,distance) {
    const segments=path.slice(1).map((b,i)=>{
        const a=path[i],len=Math.hypot(b.x-a.x,b.y-a.y);
        if(len<1e-6)throw new Error('Kitchen path has duplicate points');
        const dir={x:(b.x-a.x)/len,y:(b.y-a.y)/len};
        return {a:{x:a.x-dir.y*distance,y:a.y+dir.x*distance},dir,len};
    });
    const result=[segments[0].a];
    for(let i=1;i<segments.length;i++){
        const prev=segments[i-1],next=segments[i];
        if(prev.dir.x*next.dir.x+prev.dir.y*next.dir.y<-.98)throw new Error('Kitchen path turns back on itself');
        const p=intersection(prev.a,prev.dir,next.a,next.dir)||next.a;
        if(Math.hypot(p.x-path[i].x,p.y-path[i].y)>Math.max(1,Math.abs(distance)*8))throw new Error('Kitchen corner is too sharp');
        result.push(p);
    }
    const last=segments.at(-1);
    result.push({x:last.a.x+last.dir.x*last.len,y:last.a.y+last.dir.y*last.len});
    return result;
}
export function validKitchenPolygon(points) {
    if(points.length<3||points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y))||Math.abs(signedArea(points))<1e-6)return false;
    const on=(a,b,p)=>Math.abs(cross(sub(b,a),sub(p,a)))<1e-7&&p.x>=Math.min(a.x,b.x)-1e-7&&p.x<=Math.max(a.x,b.x)+1e-7&&p.y>=Math.min(a.y,b.y)-1e-7&&p.y<=Math.max(a.y,b.y)+1e-7;
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
        if(j===i+1||(i===0&&j===points.length-1))continue;
        const a=points[i],b=points[(i+1)%points.length],c=points[j],d=points[(j+1)%points.length];
        if(on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b))return false;
        if(cross(sub(b,a),sub(c,a))*cross(sub(b,a),sub(d,a))<0&&cross(sub(d,c),sub(a,c))*cross(sub(d,c),sub(b,c))<0)return false;
    }
    return true;
}
// Units are supplied by the caller: millimetres for scene data, metres for meshes.
export function kitchenFootprint(path,depth,side=1,back=0) {
    if(!Array.isArray(path)||path.length<2||path.length>64||!(depth>back))throw new Error('Invalid kitchen path');
    const rear=offsetPath(path,back*side),front=offsetPath(path,depth*side);
    const polygon=[...rear,...front.reverse()];
    if(!validKitchenPolygon(polygon))throw new Error('Kitchen path overlaps at this depth');
    return polygon;
}
function insetPolygon(points,amount) {
    const direction=Math.sign(signedArea(points)),lines=points.map((a,i)=>{
        const b=points[(i+1)%points.length],v=sub(b,a),len=Math.hypot(v.x,v.y);
        return {a:{x:a.x-v.y/len*amount*direction,y:a.y+v.x/len*amount*direction},v};
    });
    const inset=lines.map((line,i)=>{const prev=lines[(i+lines.length-1)%lines.length];return intersection(prev.a,prev.v,line.a,line.v)||line.a;});
    return validKitchenPolygon(inset)?inset:points;
}
function slab(group,points,bottom,height,material,name) {
    const shape=new T.Shape();
    points.forEach((p,i)=>i?shape.lineTo(p.x,-p.y):shape.moveTo(p.x,-p.y));shape.closePath();
    const geometry=new T.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,steps:1,curveSegments:1});
    geometry.rotateX(-Math.PI/2);
    const mesh=new T.Mesh(geometry,furnitureMaterial(material));mesh.position.y=bottom;
    mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
}
function fronts(group,points,bottom,height,skip=0,modules=4) {
    const direction=Math.sign(signedArea(points)),thickness=.018,gap=.004;
    const runs=[];
    for(let i=skip+1;i<points.length-1;i++)runs.push({i,length:Math.hypot(points[i+1].x-points[i].x,points[i+1].y-points[i].y)});
    const counts=new Map();
    if(skip){
        const total=runs.reduce((sum,r)=>sum+r.length,0),remaining=Math.max(0,Math.round(modules)-runs.length);
        for(const run of runs)counts.set(run.i,1+Math.floor(remaining*run.length/total));
        let spare=Math.max(runs.length,Math.round(modules))-[...counts.values()].reduce((a,b)=>a+b,0);
        for(const run of [...runs].sort((a,b)=>(remaining*b.length/total)%1-(remaining*a.length/total)%1))if(spare-->0)counts.set(run.i,counts.get(run.i)+1);
    }
    for(let i=skip;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length],dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
        const n=skip?(counts.get(i)||1):(i%2===0?Math.max(1,Math.min(64,modules)):1),width=len/n;
        for(let j=0;j<n;j++){
            const t=(j+.5)/n,mesh=new T.Mesh(new T.BoxGeometry(Math.max(.001,width-gap),height,thickness),furnitureMaterial('cream'));
            mesh.position.set(a.x+dx*t-dz/len*thickness/2*direction,bottom+height/2,a.y+dz*t+dx/len*thickness/2*direction);
            mesh.rotation.y=-Math.atan2(dz,dx);mesh.name=skip&&!counts.has(i)?'end-panel':'handleless-front';mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
            if(j<n-1){
                // A recessed 4 mm reveal separates doors even with object edges disabled.
                const joint=new T.Mesh(new T.BoxGeometry(gap,height,.002),furnitureMaterial('recess')),at=(j+1)/n;
                joint.position.set(a.x+dx*at-dz/len*.003*direction,bottom+height/2,a.y+dz*at+dx/len*.003*direction);
                joint.rotation.y=mesh.rotation.y;joint.name='recessed-front-joint';joint.userData.surfaceDetail=true;group.add(joint);
            }
        }
    }
}
export function buildKitchenModel(entry,options={}) {
    const group=new T.Group(),island=entry.id==='kitchen-new-3';
    const w=(options.dimensions?.w||entry.nominal.w)/1000,d=(options.dimensions?.d||entry.nominal.d)/1000;
    const path=options.kitchenPath?.map(p=>({x:p.x/1000,y:p.y/1000}))||[{x:-w/2,y:-d/2},{x:w/2,y:-d/2}];
    const depth=options.kitchenPath?(options.kitchenDepth||600)/1000:d,side=options.kitchenSide===-1?-1:1;
    const polygon=island?[{x:-w/2,y:-d/2},{x:w/2,y:-d/2},{x:w/2,y:d/2},{x:-w/2,y:d/2}]:kitchenFootprint(path,depth,side);
    const lower=Math.max(.3,(options.lowerTop||(island?options.dimensions?.h:900)||900)/1000),plinth=.10,top=.035;
    slab(group,insetPolygon(polygon,.055),0,plinth,'metal','continuous-plinth');
    slab(group,insetPolygon(polygon,.019),plinth,lower-plinth-top,'cream','continuous-carcass');
    fronts(group,polygon,plinth+.002,lower-plinth-top-.004,island?0:path.length-1,options.kitchenModules||6);
    slab(group,polygon,lower-top,top,'stone','continuous-countertop');
    if(!island&&options.upperEnabled!==false){
        const upperBottom=Math.max(lower+.1,(options.upperBottom||1500)/1000),upperTop=Math.max(upperBottom+.1,(options.upperTop||2400)/1000);
        slab(group,kitchenFootprint(path,.02,side),lower,upperBottom-lower,'stone','continuous-backsplash');
        const upper=kitchenFootprint(path,depth/2,side);
        slab(group,insetPolygon(upper,.019),upperBottom,upperTop-upperBottom,'cream','continuous-upper-carcass');
        fronts(group,upper,upperBottom,upperTop-upperBottom,path.length-1,options.kitchenModules||6);
    }
    return group;
}

// Wardrobes share the continuous carcass and facade construction with kitchens.
export function buildWardrobeModel(entry,options={}) {
    const group=new T.Group();
    const w=(options.dimensions?.w||entry.nominal.w)/1000,d=(options.dimensions?.d||entry.nominal.d)/1000;
    const path=options.wardrobePath?.map(p=>({x:p.x/1000,y:p.y/1000}))||[{x:-w/2,y:-d/2},{x:w/2,y:-d/2}];
    const depth=options.wardrobePath?(options.wardrobeDepth||600)/1000:d;
    const polygon=kitchenFootprint(path,depth,options.wardrobeSide===-1?-1:1);
    const height=Math.max(.3,(options.height||options.dimensions?.h||entry.nominal.h)/1000),plinth=.10;
    slab(group,insetPolygon(polygon,.055),0,plinth,'metal','continuous-plinth');
    slab(group,insetPolygon(polygon,.019),plinth,height-plinth,'cream','continuous-carcass');
    fronts(group,polygon,plinth+.002,height-plinth-.004,path.length-1,options.wardrobeModules||6);
    slab(group,polygon,height-.018,.018,'cream','continuous-top');
    return group;
}

export function buildSideboardModel(entry,options={}) {
    const group=buildWardrobeModel(entry,{...options,wardrobePath:options.cabinetPath,wardrobeDepth:options.cabinetDepth,
        wardrobeSide:options.cabinetSide,wardrobeModules:options.cabinetModules||6});
    const plinth=group.getObjectByName('continuous-plinth');
    plinth.removeFromParent();plinth.geometry.dispose();
    const w=options.dimensions?.w||entry.nominal.w,d=options.dimensions?.d||entry.nominal.d;
    const path=options.cabinetPath||[{x:-w/2,y:-d/2},{x:w/2,y:-d/2}];
    const depth=options.cabinetPath?(options.cabinetDepth||450):d,side=options.cabinetSide===-1?-1:1;
    for(const end of [0,path.length-1]){
        const a=path[end],b=path[end===0?1:end-1],length=Math.hypot(b.x-a.x,b.y-a.y);
        const dx=(b.x-a.x)/length,dy=(b.y-a.y)/length,forward=end===0?1:-1;
        for(const across of [40,depth-40]){
            const foot=new T.Mesh(new T.BoxGeometry(.035,.1,.035),furnitureMaterial('cream'));
            foot.position.set((a.x+dx*40-dy*forward*side*across)/1000,.05,(a.y+dy*40+dx*forward*side*across)/1000);
            foot.name='sideboard-leg';foot.castShadow=foot.receiveShadow=true;group.add(foot);
        }
    }
    return group;
}

// Removed catalog choices load with the current construction and original footprint.
export function migrateKitchen(obj,mmPerPx=1) {
    if(obj.kind==='cabinet'){
        const w=Math.abs(obj.x2-obj.x1)*mmPerPx,d=Math.abs(obj.y2-obj.y1)*mmPerPx;
        return {...obj,modelId:'cabinet-1',label:'Sideboard',cabinetDepth:obj.cabinetDepth||d,cabinetSide:obj.cabinetSide===-1?-1:1,
            cabinetModules:obj.cabinetModules||obj.sections||6,cabinetPath:obj.cabinetPath||[{x:-w/2,y:-d/2},{x:w/2,y:-d/2}]};
    }
    if(obj.kind!=='kitchen')return obj;
    if(obj.modelId==='kitchen-new-2'&&!obj.kitchenPath){
        const w=Math.abs(obj.x2-obj.x1)*mmPerPx,d=Math.abs(obj.y2-obj.y1)*mmPerPx,depth=Math.min(640,d*.36);
        obj={...obj,kitchenPath:[{x:w/2,y:-d/2},{x:-w/2,y:-d/2},{x:-w/2,y:d/2}],kitchenDepth:depth,kitchenSide:-1};
    }
    if(obj.modelId!=='kitchen-new-3'&&!obj.kitchenPath){
        const w=Math.abs(obj.x2-obj.x1)*mmPerPx,d=Math.abs(obj.y2-obj.y1)*mmPerPx;
        obj={...obj,kitchenPath:[{x:-w/2,y:-d/2},{x:w/2,y:-d/2}],kitchenDepth:d,kitchenSide:1};
    }
    return {...obj,modelId:obj.modelId==='kitchen-new-3'?'kitchen-new-3':'kitchen-new-1'};
}
