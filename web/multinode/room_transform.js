import * as T from './vendor/three/three.mjs';
import {TransformControls} from './vendor/three/examples/jsm/controls/TransformControls.mjs?build=20261023-camera-world-y';

// The proxy survives room rebuilds; the editor remains the owner of scene data/history.
export class RoomTransform {
    constructor(viewport) {
        this.v=viewport;
        this.proxy=new T.Object3D();viewport.scene.add(this.proxy);
        this.control=new TransformControls(viewport.camera,viewport.canvas);
        this.control.disconnect(); // Room owns pointer routing and viewport/graph event isolation.
        this.control.setSize(.85);this.control.setRotationSnap(Math.PI/36);
        this.helper=this.control.getHelper();viewport.scene.add(this.helper);
        const gizmo=this.control._gizmo;
        // Remove the negative arrow and its hit area, leaving the positive axes.
        for(const group of [gizmo.gizmo.translate,gizmo.picker.translate])for(const handle of [...group.children]){
            if(!["X","Y","Z"].includes(handle.name))continue;
            handle.geometry.computeBoundingBox();
            if(handle.geometry.boundingBox.getCenter(new T.Vector3())[handle.name.toLowerCase()]<-.1){
                group.remove(handle);handle.geometry.dispose();
            }
        }
        const colors=new Map([[0xff0000,0xaf6f6a],[0x00ff00,0x7fa57b],[0x0000ff,0x6e8fb5]]);
        gizmo.traverse(handle=>{
            const material=handle.material,color=material?.color&&colors.get(material.color.getHex());
            if(color!==undefined){material.color.setHex(color);material._color=material.color.clone();}
        });
        this.preview=new T.Group();viewport.scene.add(this.preview);
        this.control.addEventListener('mouseDown',()=>{
            viewport._drag3d={kind:'gizmo'};
            this.changed=false;this.lastPose=null;
            viewport.onTransform?.({kind:'begin'});
        });
        this.control.addEventListener('objectChange',()=>{
            const pose={position:this.proxy.position.toArray(),quaternion:this.proxy.quaternion.toArray(),pivot:this.pivot};
            const key=JSON.stringify(pose);if(key===this.lastPose)return;
            this.lastPose=key;this.changed=true;viewport.onTransform?.({kind:'pose',...pose});
        });
        this.control.addEventListener('mouseUp',()=>{
            viewport._drag3d=null;viewport.onTransform?.({kind:'end'});
        });
    }
    sync() {
        if(this.control.dragging)return;
        const v=this.v,s=v._selected;
        // A camera cannot show its own gizmo at the eye point, but scene objects
        // remain editable through the camera just as in the orbit view.
        const editable=s&&(v._tool==='move'||v._tool==='rotate')&&!(s.type==='camera'&&v._viewMode==='camera');
        if(!editable){this.control.detach();return;}
        const root=v._roomGrp?.children.find(o=>o.userData.selection?.type===s.type&&o.userData.selection.index===s.index);
        const full=s.type==='camera'||s.type==='furniture';
        if(!full&&v._tool==='rotate'){this.control.detach();return;}
        if(root&&full){this.proxy.position.copy(root.position);this.proxy.quaternion.copy(root.quaternion);this.pivot=root.userData.pivotY||0;}
        else {
            const r=v._rawRectForSelection(s);if(!r){this.control.detach();return;}
            this.proxy.position.set((r.x1+r.x2)*.0005,0,(r.y1+r.y2)*.0005);this.proxy.quaternion.identity();this.pivot=0;
        }
        this.control.camera=v._activeCamera();this.control.setMode(v._tool==='move'?'translate':'rotate');
        const cameraRotation=s.type==='camera'&&v._tool==='rotate';
        this.control.setSpace(cameraRotation?'local':'world');
        this.control.worldRotationAxis=cameraRotation?'Y':null;
        this.control.showX=true;this.control.showY=full;this.control.showZ=true;
        this.control.attach(this.proxy);this.helper.updateMatrixWorld(true);
    }
    pointer(e,button=e.button){const p=this.v._pointerNDC(e);return p?{x:p.x,y:p.y,button}:null;}
    ground(e) {
        const p=this.pointer(e);if(!p)return null;
        const ray=new T.Raycaster();ray.setFromCamera(p,this.v._activeCamera());
        // New objects are placed on the floor plane, not on another object's top.
        return ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),new T.Vector3());
    }
    down(e) {
        this.sync();const pointer=this.pointer(e);if(!pointer||!this.control.object)return false;
        this.control.pointerHover(pointer);if(!this.control.axis)return false;
        this.v.controls.enabled=false;this.control.pointerDown(pointer);
        if(!this.control.dragging){this.v.controls.enabled=this.v._viewMode!=='camera';return false;}
        this.pointerId=e.pointerId;this.v.canvas.setPointerCapture?.(e.pointerId);this.v.canvas.style.cursor='grabbing';
        this.stop(e);return true;
    }
    move(e) {
        if(this.control.dragging){const p=this.pointer(e,-1);if(p)this.control.pointerMove(p);this.stop(e);return true;}
        this.sync();const p=this.pointer(e);if(p&&this.control.object)this.control.pointerHover(p);
        this.v.canvas.style.cursor=this.control.axis?'grab':'default';return false;
    }
    end(e) {
        if(!this.control.dragging)return false;
        this.control.pointerUp({button:0});
        if(this.pointerId!=null&&this.v.canvas.hasPointerCapture?.(this.pointerId))this.v.canvas.releasePointerCapture(this.pointerId);
        this.pointerId=null;this.v.canvas.style.cursor='grab';this.v.controls.enabled=this.v._viewMode!=='camera';if(e)this.stop(e);return true;
    }
    stop(e){e.preventDefault();e.stopImmediatePropagation();}
    clearPreview(){for(const obj of [...this.preview.children]){obj.traverse(o=>{o.geometry?.dispose();if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose();});this.preview.remove(obj);}this.previewKey=null;}
    showPreview(descriptor,point,angle=0) {
        if(!descriptor||!point){this.preview.visible=false;return;}
        const key=JSON.stringify(descriptor);
        if(this.previewKey!==key){
            this.clearPreview();this.previewKey=key;
            const model=this.v.createPlacementPreview?.(descriptor);
            if(model){model.traverse(o=>{if(o.material){for(const m of Array.isArray(o.material)?o.material:[o.material]){m.transparent=true;m.opacity=.4;m.depthWrite=false;m.depthTest=false;m.color?.set("#7fc98a");}}o.userData={};});this.preview.add(model);}
        }
        this.preview.position.copy(point);this.preview.rotation.y=-angle;this.preview.visible=true;
    }
    dispose(){this.end();this.clearPreview();this.control.dispose();this.helper.removeFromParent();this.proxy.removeFromParent();this.preview.removeFromParent();}
}
