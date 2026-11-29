import * as T from './vendor/three/three.mjs';

// Filled plan: graphite architecture and softly warm, flat furniture.
export const PLAN_FILL_COLORS = {
    chair:'#77746d',armchair:'#77746d',sofa:'#77746d',bed:'#77746d',table:'#817c70',
    coffeeTable:'#817c70',cabinet:'#726f67',wardrobe:'#726f67',shelf:'#726f67',
    kitchen:'#726f67',tv:'#6c6962',poster:'#6c6962',rug:'#6c6962',box:'#77746d',cylinder:'#77746d',
};
const PLAN_LINE_COLORS = {
    chair:'#b3ad9e',armchair:'#b0aa9d',sofa:'#b0aa9d',bed:'#b0aa9d',table:'#bdb5a4',
    coffeeTable:'#bdb5a4',cabinet:'#aaa497',wardrobe:'#a6a094',shelf:'#aaa497',
    kitchen:'#a09a8e',tv:'#a09a8e',poster:'#a09a8e',rug:'#818181',box:'#b0aa9d',cylinder:'#b0aa9d',
};

// One silhouette per mesh keeps bevel rings out of the plan while preserving separate parts.
function outlineGeometry(geometry, direction) {
    const vertices=[];
    const positions=geometry.attributes.position,index=geometry.index,edges=new Map();
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),normal=new T.Vector3(),ac=new T.Vector3();
    const key=v=>`${Math.round(v.x*1e5)},${Math.round(v.y*1e5)},${Math.round(v.z*1e5)}`;
    for(let i=0;i<(index?index.count:positions.count);i+=3){
        a.fromBufferAttribute(positions,index?index.getX(i):i);
        b.fromBufferAttribute(positions,index?index.getX(i+1):i+1);
        c.fromBufferAttribute(positions,index?index.getX(i+2):i+2);
        normal.subVectors(b,a).cross(ac.subVectors(c,a));
        // Lathe caps contain zero-area triangles at their center; these are not edges.
        if(normal.lengthSq()<1e-20)continue;
        normal.normalize();
        const facing=normal.dot(direction)>1e-10;
        for(const [u,v] of [[a,b],[b,c],[c,a]]){
            const ku=key(u),kv=key(v);if(ku===kv)continue;
            const id=ku<kv?ku+'|'+kv:kv+'|'+ku,edge=edges.get(id);
            if(edge){if(edge.facing!==facing&&!edge.added){vertices.push(...u.toArray(),...v.toArray());edge.added=true;}edge.shared=true;}
            else edges.set(id,{facing,points:[...u.toArray(),...v.toArray()],shared:false});
        }
    }
    for(const edge of edges.values())if(!edge.shared)vertices.push(...edge.points);
    return new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3));
}

// A live orthographic furniture pass over the editable 2D floor plan.
// Meshes share the main viewport's geometry; plan materials and outlines are owned here.
export class RoomPlanFurnitureView {
    constructor(canvas) {
        this.canvas = canvas;
        this.overlay = document.createElement('canvas');
        this.overlay.className = 'rp-plan-annotations';
        this.overlay.setAttribute('aria-hidden', 'true');
        this.overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2';
        canvas.after(this.overlay);
        this.renderer = null;
        this.scene = new T.Scene();
        this.camera = new T.OrthographicCamera();
        this.camera.up.set(0, 0, -1);
        this.models = new T.Group();
        this.scene.add(this.models);
        this.materials = new Map();
        this.sources = [];
        this.bounds = [];
        this.origin = {x: 0, y: 0};
        this.height = 3;
    }

    setScene(group, origin, index = null, furniture = []) {
        if (index === null) {
            this.sources.forEach(({model})=>this._disposeOutlines(model));
            this.models.clear();
            this.materials.forEach(material => material.dispose());
            this.materials.clear();
            this.sources = [];
            this.bounds = [];
            this.origin = origin || {x: 0, y: 0};
            this.height = 3;
        } else {
            this.sources = this.sources.filter(item => {
                if (item.source.userData.selection.index !== index) return true;
                this._disposeOutlines(item.model);
                item.model.removeFromParent();return false;
            });
        }
        for (const source of group.children) {
            if (index !== null && source.userData.selection?.index !== index) continue;
            if (source.userData.selection?.type !== 'furniture') continue;
            const kind=furniture[source.userData.selection.index]?.kind||'box';
            const color=PLAN_FILL_COLORS[kind]||PLAN_FILL_COLORS.box;
            const model = source.clone(true), removed = [];
            model.userData.planKind=kind;
            model.traverse(mesh => {
                if (mesh.userData.rpSelectionOverlay || mesh.isLine) { removed.push(mesh); return; }
                if (!mesh.isMesh) return;
                const planMaterial = original => {
                    const key = `${kind}:${original.side}`;
                    if (this.materials.has(key)) return this.materials.get(key);
                    const material = new T.MeshBasicMaterial({color, side:original.side, toneMapped:false, polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1});
                    this.materials.set(key, material);
                    return material;
                };
                mesh.material = Array.isArray(mesh.material) ? mesh.material.map(planMaterial) : planMaterial(mesh.material);
            });
            removed.forEach(object => object.removeFromParent());
            // Local bounds keep selection aligned to the actual model, including overhangs.
            model.position.set(0, 0, 0);
            model.rotation.set(0, 0, 0);
            const bounds = new T.Box3().setFromObject(model);
            this.bounds[source.userData.selection.index] = {
                x: bounds.min.x, y: bounds.min.z,
                width: bounds.max.x - bounds.min.x, depth: bounds.max.z - bounds.min.z,
            };
            this.height = Math.max(this.height, bounds.max.y + 2);
            model.matrixAutoUpdate = false;
            this.sources.push({source, model, radius:Math.max(bounds.min.length(),bounds.max.length())});
            this.models.add(model);
        }
        if (index !== null) {
            const used = new Set();
            for (const {model} of this.sources) model.traverse(o => {
                for (const material of (Array.isArray(o.material) ? o.material : [o.material])) if(material)used.add(material);
            });
            for (const [source, material] of this.materials) if(!used.has(material)) {
                material.dispose();this.materials.delete(source);
            }
        }
    }

    updateBounds(index) {
        const item = this.sources.find(({source}) => source.userData.selection.index === index);
        if (!item) return;
        // Reset the copied world placement before measuring the model's local footprint.
        item.model.matrix.identity();
        const bounds = new T.Box3().setFromObject(item.model);
        this.bounds[index] = {x:bounds.min.x, y:bounds.min.z, width:bounds.max.x-bounds.min.x, depth:bounds.max.z-bounds.min.z};
        item.radius = Math.max(bounds.min.length(), bounds.max.length());
    }

    _disposeOutlines(model) {
        model.traverse(o=>{if(o.userData.planOutline){o.geometry.dispose();o.material.dispose();}});
    }

    _updateOutlines(model) {
        const kind=model.userData.planKind;
        const color=PLAN_LINE_COLORS[kind]||PLAN_LINE_COLORS.box;
        const meshes=[];model.traverse(o=>{if(o.isMesh)meshes.push(o);});
        for(const mesh of meshes){
            let lines=mesh.children.find(o=>o.userData.planOutline);
            if(!lines){
                lines=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color,depthTest:true,depthWrite:false,toneMapped:false}));
                lines.userData.planOutline=true;mesh.add(lines);
            }
            const direction=new T.Vector3(0,1,0).applyQuaternion(mesh.getWorldQuaternion(new T.Quaternion()).invert());
            if(!lines.userData.direction||direction.distanceToSquared(lines.userData.direction)>1e-10){
                lines.geometry.dispose();lines.geometry=outlineGeometry(mesh.geometry,direction);lines.userData.direction=direction;
            }
        }
    }

    render(plan) {
        const width = this.canvas.width, height = this.canvas.height;
        if (this.overlay.width !== width || this.overlay.height !== height) {
            this.overlay.width = width;
            this.overlay.height = height;
        }
        this.overlay.getContext('2d').clearRect(0, 0, width, height);
        if (!this.sources.length && !this.renderer) return;
        if (!width || !height) return;
        if (!this.renderer) {
            this.renderer = new T.WebGLRenderer({alpha: true, antialias: true});
            this.renderer.setClearColor(0, 0);
            this.renderer.outputColorSpace = T.SRGBColorSpace;
            const element = this.renderer.domElement;
            element.className = 'rp-plan-furniture';
            element.setAttribute('aria-hidden', 'true');
            // Fade the finished layer once: overlaps stay uniform and hidden mesh
            // faces stay hidden. Selection and camera guides use the opaque overlay.
            element.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;opacity:0.6';
            this.canvas.after(element);
        }
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (this.width !== width || this.heightPixels !== height || this.renderer.getPixelRatio() !== dpr) {
            this.renderer.setPixelRatio(dpr);
            this.renderer.setSize(width, height, false);
            this.width = width;
            this.heightPixels = height;
        }
        const unit = (plan.mmPerPx ?? 1) * .001 / plan.scale;
        const w = width * unit, d = height * unit;
        const x = (width / 2 - plan.tx) * unit - this.origin.x * .001;
        const z = (height / 2 - plan.ty) * unit - this.origin.y * .001;
        // Elevating or tilting an object must not lift it above the plan camera.
        const top=Math.max(this.height,...this.sources.map(({source,radius})=>source.position.y+radius+2));
        const bottom=Math.min(0,...this.sources.map(({source,radius})=>source.position.y-radius-2));
        Object.assign(this.camera, {left: -w / 2, right: w / 2, top: d / 2, bottom: -d / 2, near: .01, far: top-bottom+5});
        this.camera.position.set(x, top, z);
        this.camera.lookAt(x, 0, z);
        this.camera.updateProjectionMatrix();
        for (const {source, model} of this.sources) {
            source.updateMatrix();
            model.matrix.copy(source.matrix);
            model.matrixWorldNeedsUpdate = true;
            model.updateMatrixWorld(true);
            this._updateOutlines(model);
        }
        this.renderer.render(this.scene, this.camera);
    }

    dispose() {
        this.sources.forEach(({model})=>this._disposeOutlines(model));
        this.materials.forEach(material => material.dispose());
        this.materials.clear();
        this.models.clear();
        this.sources = [];
        this.renderer?.dispose();
        this.renderer?.forceContextLoss();
        this.renderer?.domElement.remove();
        this.overlay.remove();
        this.renderer = null;
    }
}
