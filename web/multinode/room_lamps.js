import * as T from './vendor/three/three.mjs';
import {furnitureMaterial} from './room_furniture_materials.js';

export const lampCatalog = [
    {id:'floorLamp-1',kind:'floorLamp',category:'Lighting',name:'Floor lamp',round:true,footprintRatio:1,nominal:{w:500,d:500,h:1500}},
    {id:'tableLamp-1',kind:'tableLamp',category:'Lighting',name:'Table lamp',round:true,footprintRatio:1,nominal:{w:400,d:400,h:650}},
    {id:'chandelier-1',kind:'chandelier',category:'Lighting',name:'Chandelier',round:true,footprintRatio:1,nominal:{w:650,d:650,h:400}},
];

export function buildLampModel(entry,options) {
    const group=new T.Group(),w=options.dimensions.w/1000,h=options.dimensions.h/1000;
    const add=(geometry,material,name,y=0)=>{
        const mesh=new T.Mesh(geometry,furnitureMaterial(material));
        mesh.name=name;mesh.position.y=y;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
        return mesh;
    };
    const lathe=(profile,material,name)=>add(new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),64),material,name);
    // Closed thin fabric shell, open above/below; no luminous or scene-light objects.
    const shade=(bottom,top,rBottom,rTop,name)=>{
        const t=Math.min(.002,w*.012);
        lathe([[rBottom,bottom],[rTop,top],[rTop-t,top],[rBottom-t,bottom],[rBottom,bottom]],'cloth',name);
    };
    if(entry.kind==='chandelier'){
        const offset=Math.max(0,Number(options.ceilingOffset??200))/1000;
        shade(h*.22,h,w*.5,w*.5,'lamp-shade');
        shade(0,h,w*.33,w*.33,'lamp-shade-lower');
        const capH=Math.min(.025,offset),capR=Math.min(.055,w*.12);
        if(offset>capH)add(new T.CylinderGeometry(.003,.003,offset-capH,12),'metal','lamp-cord',h+(offset-capH)/2);
        if(capH)add(new T.CylinderGeometry(capR,capR,capH,32),'metal','lamp-canopy',h+offset-capH/2);
    }else{
        const floor=entry.kind==='floorLamp',shadeBottom=h*(floor?.72:.63);
        lathe([[0,0],[w*.11,0],[w*.17,h*.008],[w*.205,h*.025],[w*.22,h*.055],
            [w*.22,h*.085],[w*.19,h*.19],[w*.13,h*.36],[w*.065,h*.54],[w*.025,shadeBottom+h*.025],[0,shadeBottom+h*.025]],'lampWood','lamp-base');
        shade(shadeBottom,h,w*.5,w*.46,'lamp-shade');
        add(new T.CylinderGeometry(Math.min(.012,w*.04),Math.min(.012,w*.04),h*.12,16),'metal','lamp-stem',shadeBottom+h*.035);
    }
    return group;
}
