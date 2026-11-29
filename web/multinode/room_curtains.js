import * as T from './vendor/three/three.mjs';
import { kitchenFootprint, kitchenBounds } from './room_kitchen.js';
import { floorContains, clipFloorSegment, clipSlabContour } from './room_floor_contour.js';

function kitchenPolygons(furniture) {
    return furniture.filter(o=>o.kind==='kitchen').map(o=>{
        const w=Math.abs(o.x2-o.x1),d=Math.abs(o.y2-o.y1);
        const points=o.kitchenPath&&o.modelId!=='kitchen-new-3'
            ?kitchenFootprint(o.kitchenPath,o.kitchenDepth||600,o.kitchenSide||1)
            :[{x:-w/2,y:-d/2},{x:w/2,y:-d/2},{x:w/2,y:d/2},{x:-w/2,y:d/2}];
        const bounds=kitchenBounds(points),cx=(bounds.x1+bounds.x2)/2,cy=(bounds.y1+bounds.y2)/2;
        const cos=Math.cos(o.angle||0),sin=Math.sin(o.angle||0),x=(o.x1+o.x2)/2,y=(o.y1+o.y2)/2;
        return points.map(p=>({x:x+(p.x-cx)*cos-(p.y-cy)*sin,y:y+(p.x-cx)*sin+(p.y-cy)*cos}));
    });
}

function kitchenBesidePanel(panel, kitchens) {
    // Include 200 mm clearance around the cloth, only on the room side of the wall.
    const a=panel.start-200,b=panel.start+panel.width+200,far=panel.fixed+panel.side*350;
    const near=Math.min(panel.fixed,far),deep=Math.max(panel.fixed,far);
    const r=panel.axis==='h'?{x1:a,x2:b,y1:near,y2:deep}:{x1:near,x2:deep,y1:a,y2:b};
    const corners=[{x:r.x1,y:r.y1},{x:r.x2,y:r.y1},{x:r.x2,y:r.y2},{x:r.x1,y:r.y2}];
    return kitchens.some(points=>points.some(p=>floorContains(r,p))||
        corners.some((p,i)=>clipFloorSegment(points,p,corners[(i+1)%4]).length>0));
}

export function curtainPanels(faces, furniture=[]) {
    const kitchens=kitchenPolygons(furniture);
    const runs=faces.map(face=>{
        const openings=[];
        for(const opening of [...face.openings].sort((a,b)=>a.a-b.a)){
            const last=openings.at(-1);
            if(last&&opening.a<=last.b+1e-4)last.b=Math.max(last.b,opening.b);
            else openings.push({...opening});
        }
        return {...face,openings};
    });
    const panels=[];
    for(const face of runs)for(let i=0;i<face.openings.length;i++){
        const opening=face.openings[i];
        for(const end of [-1,1]){
            const edge=end<0?opening.a:opening.b;
            const point=face.axis==='h'?{x:edge,y:face.fixed}:{x:face.fixed,y:edge};
            const corner=runs.some(other=>other.axis!==face.axis&&
                Math.abs(other.fixed-(other.axis==='h'?point.y:point.x))<1e-4&&
                other.openings.some(o=>{const t=other.axis==='h'?point.x:point.y;return t>=o.a-1e-4&&t<=o.b+1e-4;}));
            if(corner)continue;
            const limit=end<0?(i?(face.openings[i-1].b+opening.a)/2:face.a):
                (i+1<face.openings.length?(opening.b+face.openings[i+1].a)/2:face.b);
            const width=Math.max(200,Math.min(800,Math.abs(edge-limit)));
            const start=end<0?Math.max(limit,edge-width):Math.min(edge,limit-width);
            const panel={axis:face.axis,fixed:face.fixed,side:face.side,start,width,index:opening.index,end};
            if(!kitchenBesidePanel(panel,kitchens))panels.push(panel);
        }
    }
    return panels;
}

// Keep the niche straight, ending at the kitchen footprint rather than above its cabinets.
export function curtainNicheStrips(faces, furniture=[]) {
    const kitchens=kitchenPolygons(furniture).map(points=>({points,
        triangles:T.ShapeUtils.triangulateShape(points.map(p=>new T.Vector2(p.x,p.y)),[])}));
    const strips=[];
    for(const face of faces){
        const horizontal=face.axis==='h',near=face.fixed,far=near+face.side*150;
        const left=Math.min(...face.openings.map(o=>o.a))-face.a;
        const right=face.b-Math.max(...face.openings.map(o=>o.b));
        let spans=left<=1400&&right<=1400?[{a:face.a,b:face.b}]:
            face.openings.map(o=>({a:Math.max(face.a,o.a-800),b:Math.min(face.b,o.b+800)}));
        // Same room-side proximity as the cloth exclusion; a small wall gap must not extend the niche behind the kitchen.
        const probeFar=near+face.side*350;
        const probe=horizontal?{x1:face.a,x2:face.b,y1:Math.min(near,probeFar),y2:Math.max(near,probeFar)}:
            {x1:Math.min(near,probeFar),x2:Math.max(near,probeFar),y1:face.a,y2:face.b};
        for(const {points,triangles} of kitchens)for(const part of clipSlabContour(points,probe,triangles)){
            const values=part.map(p=>horizontal?p.x:p.y),a=Math.min(...values),b=Math.max(...values);
            spans=spans.flatMap(span=>{
                if(b<=span.a||a>=span.b)return [span];
                return [{a:span.a,b:Math.min(a,span.b)},{a:Math.max(b,span.a),b:span.b}].filter(s=>s.b-s.a>1e-4);
            });
        }
        for(const {a,b} of spans)strips.push(horizontal?{x1:a,x2:b,y1:Math.min(near,far),y2:Math.max(near,far)}:
            {x1:Math.min(near,far),x2:Math.max(near,far),y1:a,y2:b});
    }
    return strips;
}

export function curtainGeometry(width, top, seed=0) {
    // Millimetres in, metres out. Deterministic folds remain stable on rebuild.
    const nx=Math.max(32,Math.ceil(width/7)),ny=36,positions=[],colors=[],indices=[];
    const folds=Math.max(3,Math.round(width/87)),phase=seed*1.731,knots=[0];
    for(let k=0;k<folds;k++)knots.push(knots.at(-1)+.7+.6*(.5+.5*Math.sin(k*2.37+phase)));
    const total=knots.at(-1);for(let k=0;k<knots.length;k++)knots[k]/=total;
    for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
        const u=i/nx,v=j/ny;
        let k=0;while(k<folds-1&&u>knots[k+1])k++;
        const spacing=k+(u-knots[k])/(knots[k+1]-knots[k]);
        const wave=spacing*Math.PI*2-Math.PI/2+.4*Math.sin(v*5.3+phase)*Math.sin(Math.PI*u);
        const amplitude=23+6*Math.sin(u*17+phase)+4*Math.cos(u*31-phase);
        const fold=Math.sin(wave)+.22*Math.sin(wave*2+.7);
        const across=86+amplitude*fold+5*Math.sin(v*7+u*11+phase)*v;
        const hem=18+9*(.5+.5*Math.sin(u*19+phase))+4*Math.sin(wave);
        const along=u*width+5*Math.sin(v*4+u*13+phase)*v*Math.sin(Math.PI*u);
        positions.push(along*.001,(top*(1-v)+hem*v)*.001,across*.001);
        const shade=.91+.07*Math.sin(wave)+.02*Math.cos(u*27+phase);
        colors.push(shade,shade,shade);
        if(i<nx&&j<ny){const a=j*(nx+1)+i,b=a+nx+1;indices.push(a,b,a+1,a+1,b,b+1);}
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);geometry.computeVertexNormals();
    return geometry;
}
