const cross = (a, b, c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const onSegment = (p, a, b) => Math.abs(cross(a,b,p)) < 1e-7 &&
    p.x >= Math.min(a.x,b.x)-1e-7 && p.x <= Math.max(a.x,b.x)+1e-7 &&
    p.y >= Math.min(a.y,b.y)-1e-7 && p.y <= Math.max(a.y,b.y)+1e-7;

export function floorContains(floor, p) {
    if (!floor.points) return p.x >= floor.x1 && p.x <= floor.x2 && p.y >= floor.y1 && p.y <= floor.y2;
    let inside=false;
    const points=floor.points;
    for(let i=0,j=points.length-1;i<points.length;j=i++) {
        const a=points[j],b=points[i];
        if(onSegment(p,a,b))return true;
        if((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside;
}

export function validFloorContour(points) {
    if(points.length<3 || points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return false;
    let area=0;
    for(let i=0;i<points.length;i++) {
        const a=points[i],b=points[(i+1)%points.length];
        if(Math.hypot(b.x-a.x,b.y-a.y)<1e-6)return false;
        area+=a.x*b.y-b.x*a.y;
        for(let j=i+1;j<points.length;j++) {
            if(j===i+1 || (i===0&&j===points.length-1))continue;
            const c=points[j],d=points[(j+1)%points.length];
            if((cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0) ||
                onSegment(a,c,d)||onSegment(b,c,d)||onSegment(c,a,b)||onSegment(d,a,b))return false;
        }
    }
    return Math.abs(area)>1e-6;
}

// Split at every boundary crossing: concave floors can contain several pieces.
export function clipFloorSegment(points, a, b) {
    const dx=b.x-a.x,dy=b.y-a.y,ts=[0,1];
    for(let i=0;i<points.length;i++) {
        const c=points[i],d=points[(i+1)%points.length],ex=d.x-c.x,ey=d.y-c.y;
        const den=dx*ey-dy*ex;
        if(Math.abs(den)<1e-9)continue;
        const t=((c.x-a.x)*ey-(c.y-a.y)*ex)/den;
        const u=((c.x-a.x)*dy-(c.y-a.y)*dx)/den;
        if(t>0&&t<1&&u>=0&&u<=1)ts.push(t);
    }
    ts.sort((a,b)=>a-b);
    const out=[];
    for(let i=1;i<ts.length;i++) {
        const lo=ts[i-1],hi=ts[i],mid=(lo+hi)/2;
        if(hi-lo>1e-9&&floorContains({points},{x:a.x+dx*mid,y:a.y+dy*mid}))
            out.push([{x:a.x+dx*lo,y:a.y+dy*lo},{x:a.x+dx*hi,y:a.y+dy*hi}]);
    }
    return out;
}

// Intersect a triangulated slab with a rectangular niche cell. Cancel the
// shared triangle edges before tracing contours, including disconnected pieces
// of a concave slab. This keeps triangulation seams out of the visible geometry.
export function clipSlabContour(points, rect, triangles) {
    if(points.every(p=>p.x>=rect.x1&&p.x<=rect.x2&&p.y>=rect.y1&&p.y<=rect.y2))
        return [points.map(p=>({...p}))];
    const key=p=>`${Math.round(p.x*1e6)},${Math.round(p.y*1e6)}`;
    const edges=new Map();
    for(const triangle of triangles){
        let poly=triangle.map(i=>points[i]);
        for(const [axis,limit,sign] of [["x",rect.x1,1],["x",rect.x2,-1],["y",rect.y1,1],["y",rect.y2,-1]]){
            const clipped=[];
            for(let i=0;i<poly.length;i++){
                const a=poly[i],b=poly[(i+1)%poly.length];
                const aIn=sign*(a[axis]-limit)>=0,bIn=sign*(b[axis]-limit)>=0;
                if(aIn)clipped.push(a);
                if(aIn!==bIn){
                    const t=(limit-a[axis])/(b[axis]-a[axis]);
                    clipped.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,[axis]:limit});
                }
            }
            poly=clipped;
        }
        poly=poly.filter((p,i)=>key(p)!==key(poly[(i+1)%poly.length]));
        const area=poly.reduce((sum,p,i)=>{const q=poly[(i+1)%poly.length];return sum+p.x*q.y-q.x*p.y;},0);
        if(poly.length<3||Math.abs(area)<1e-7)continue;
        if(area<0)poly.reverse();
        for(let i=0;i<poly.length;i++){
            const a=poly[i],b=poly[(i+1)%poly.length],ka=key(a),kb=key(b),id=ka<kb?`${ka}|${kb}`:`${kb}|${ka}`;
            if(edges.has(id))edges.delete(id);else edges.set(id,{a,b,ka,kb,id});
        }
    }
    const outgoing=new Map();
    for(const edge of edges.values()){
        if(!outgoing.has(edge.ka))outgoing.set(edge.ka,[]);
        outgoing.get(edge.ka).push(edge);
    }
    const contours=[];
    while(edges.size){
        const first=edges.values().next().value,contour=[];
        let edge=first;
        while(edge&&edges.has(edge.id)){
            contour.push({...edge.a});edges.delete(edge.id);
            if(edge.kb===first.ka)break;
            edge=outgoing.get(edge.kb)?.find(e=>edges.has(e.id));
        }
        if(contour.length>=3&&edge?.kb===first.ka)contours.push(contour);
    }
    return contours;
}
