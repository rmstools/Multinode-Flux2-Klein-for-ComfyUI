import {Euler, Quaternion, Vector3} from './vendor/three/three.mjs';

const axes={x:new Vector3(1,0,0),y:new Vector3(0,1,0),z:new Vector3(0,0,1)};
const cameraQuaternion=cam=>new Quaternion().setFromEuler(new Euler(cam.roll||0,-(cam.angle??-Math.PI/2),cam.pitch||0,'YZX'));

// Camera tilt axes stay local; the green yaw ring follows the room vertical.
export function cameraPlanRotationHandles(cam,radius=48) {
    const q=cameraQuaternion(cam),project=(v,local)=>{if(local)v.applyQuaternion(q);v.multiplyScalar(radius);return {x:v.x,y:v.z,depth:v.y};};
    return Object.entries(axes).map(([axis,normal])=>{
        const u3=axis==='x'?new Vector3(0,1,0):new Vector3(1,0,0);
        const v3=new Vector3().crossVectors(normal,u3);
        const u=project(u3,axis!=="y"),v=project(v3,axis!=="y");
        if(axis!=="y"){
            // A single diameter in the rotation plane reads clearly from above.
            let dx=v.x*u.depth-u.x*v.depth,dy=v.y*u.depth-u.y*v.depth;
            if(Math.hypot(dx,dy)<1e-6){dx=u.x+v.x;dy=u.y+v.y;}
            const length=Math.hypot(dx,dy),line={x:dx/length,y:dy/length};
            const points=[-1,1].map(sign=>({x:line.x*radius*sign,y:line.y*radius*sign,depth:0,angle:0}));
            return {axis,u,v,line,points};
        }
        const points=Array.from({length:97},(_,i)=>{
            const angle=i*Math.PI*2/96,a=Math.cos(angle),b=Math.sin(angle);
            return {x:u.x*a+v.x*b,y:u.y*a+v.y*b,depth:u.depth*a+v.depth*b,angle};
        });
        return {axis,u,v,points};
    });
}

export function rotateCameraPose(cam,axis,angle) {
    const q=cameraQuaternion(cam),delta=new Quaternion().setFromAxisAngle(axes[axis]||axes.y,angle);
    if(axis==='y'||axis==='view')q.premultiply(delta);else q.multiply(delta);
    const e=new Euler().setFromQuaternion(q.normalize(),'YZX');
    return {angle:-e.y||0,pitch:e.z,roll:e.x};
}

const faces=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[3,7,6,2],[0,4,7,3],[1,2,6,5]];
function hull(points) {
    const sorted=points.map(p=>({x:p.x,y:p.z})).sort((a,b)=>a.x-b.x||a.y-b.y);
    const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    const half=list=>{const out=[];for(const p of list){while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=1e-8)out.pop();out.push(p);}return out;};
    return [...half(sorted).slice(0,-1),...half([...sorted].reverse()).slice(0,-1)];
}

// Orthographic top projection of the same +X-facing camera used in the 3D view.
// The glyph stays legible at every plan zoom; its pose is fully three-dimensional.
export function cameraPlanProjection(cam, {scale=1,depth=92,fov,aspect}) {
    const q=cameraQuaternion(cam);
    const rotate=p=>new Vector3(...p).applyQuaternion(q);
    const project=p=>({x:p.x,y:p.z});
    const box=(x1,x2,y1,y2,z1,z2)=>[[x1,y1,z1],[x2,y1,z1],[x2,y2,z1],[x1,y2,z1],[x1,y1,z2],[x2,y1,z2],[x2,y2,z2],[x1,y2,z2]];
    const meshes=[box(-12,12,-8,8,-9,9),box(-10,1,8,13,-5,5),
        [[12,-5,-5],[26,-9,-9],[26,9,-9],[12,5,-5],[12,-5,5],[26,-9,9],[26,9,9],[12,5,5]]];
    const parts=meshes.flatMap(vertices=>{
        const points=vertices.map(p=>rotate(p.map(v=>v*scale)));
        return faces.map(face=>face.map(i=>points[i])).filter(face=>{
            const normal=face[1].clone().sub(face[0]).cross(face[2].clone().sub(face[0]));
            return normal.y>1e-8;
        });
    }).sort((a,b)=>a.reduce((n,p)=>n+p.y,0)/a.length-b.reduce((n,p)=>n+p.y,0)/b.length).map(face=>face.map(project));
    const h=depth*Math.tan(fov/2),w=h*aspect;
    const vertices=[[depth,-h,-w],[depth,h,-w],[depth,h,w],[depth,-h,w]].map(rotate);
    const origin=rotate([26*scale,0,0]);
    return {parts,origin:project(origin),corners:vertices.map(project),outline:hull([origin,...vertices])};
}
