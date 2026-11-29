import * as T from './vendor/three/three.mjs';
import {furnitureMaterial} from './room_furniture_materials.js';

export const extrasCatalog = [
    {id:'tv-1',kind:'tv',category:'Electronics',name:'TV',variant:1,nominal:{w:1320,d:45,h:760}},
    {id:'rug-1',kind:'rug',category:'Carpets',name:'Carpet',variant:1,nominal:{w:2400,d:1600,h:12}},
];

export function buildExtraModel(entry, options) {
    const group=new T.Group(),{w,d,h}=options.dimensions;
    if(entry.kind==='tv'){
        const body=new T.Mesh(new T.BoxGeometry(w/1000,h/1000,(d-2)/1000),furnitureMaterial('metal'));
        body.position.set(0,h/2000,-.001);body.name='tv-body';group.add(body);
        const screen=new T.Mesh(new T.BoxGeometry((w-16)/1000,(h-16)/1000,.002),furnitureMaterial('screen'));
        screen.position.set(0,h/2000,d/2000-.001);screen.name='tv-screen';group.add(screen);
    }else{
        const geometry=carpetGeometry(w,d,h,options.cornerRadius);
        const mesh=new T.Mesh(geometry,furnitureMaterial('linen'));mesh.name='rug';group.add(mesh);
    }
    group.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true;});
    return group;
}

export function carpetGeometry(w,d,h,cornerRadius) {
    const x=w/2000,y=d/2000,r=Math.min(Math.max(0,Number(cornerRadius)||0)/1000,x,y);
    const shape=new T.Shape();
    shape.moveTo(-x+r,-y);shape.lineTo(x-r,-y);
    if(r)shape.absarc(x-r,-y+r,r,-Math.PI/2,0,false);
    shape.lineTo(x,y-r);if(r)shape.absarc(x-r,y-r,r,0,Math.PI/2,false);
    shape.lineTo(-x+r,y);if(r)shape.absarc(-x+r,y-r,r,Math.PI/2,Math.PI,false);
    shape.lineTo(-x,-y+r);if(r)shape.absarc(-x+r,-y+r,r,Math.PI,Math.PI*1.5,false);
    shape.closePath();
    const geometry=new T.ExtrudeGeometry(shape,{depth:h/1000,bevelEnabled:false,curveSegments:12,steps:1});
    geometry.rotateX(Math.PI/2);geometry.translate(0,h/1000,0);
    return geometry;
}
