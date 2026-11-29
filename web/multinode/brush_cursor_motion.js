import { nativeBrushCursor } from './native_brush_cursor.js';

// Raw pointer updates must only move a compositor layer: no layout reads,
// brush rasterization, UI rebuilding, or requestAnimationFrame queue here.
export class BrushCursorMotion {
  constructor(element) { this.element=element; this.geometry=null; this.latest=null; }
  get cursor() { return this.nativeCursor || 'none'; }
  setAppearance(target, appearance, follow=true) {
    this.target=target;
    this.nativeCursor=follow ? nativeBrushCursor(target.ownerDocument, appearance) : null;
  }
  configure(geometry, follow=true) {
    this.geometry=geometry; this.follow=follow;
    if (!follow) this.latest=null;
  }
  move(event) {
    if (!this.geometry || !this.follow) return false;
    const stamp=Number(event.timeStamp)||0;
    if (this.latest && stamp<this.latest.stamp) return this.render(this.latest.x,this.latest.y);
    this.latest={x:event.clientX,y:event.clientY,stamp};
    return this.render(event.clientX,event.clientY);
  }
  place(x,y) {
    const latest=this.follow && this.latest;
    return this.render(latest ? latest.x : x,latest ? latest.y : y);
  }
  render(x,y) {
    const g=this.geometry;if(!g)return false;
    const b=g.clip || {left:g.left,top:g.top,right:g.left+g.width,bottom:g.top+g.height};
    const inside=x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom;
    const style=this.element.style;
    if(!inside){if(style.display!=='none')style.display='none';this.restoreNative();return false;}
    if(this.target && this.target.style.cursor!==this.cursor) this.target.style.cursor=this.cursor;
    if(this.nativeCursor){if(style.display!=='none')style.display='none';return true;}
    const localX=(x-g.left)*g.cssWidth/g.width,localY=(y-g.top)*g.cssHeight/g.height;
    const transform=`translate3d(${localX}px,${localY}px,0) translate(-50%,-50%)`;
    if(style.transform!==transform)style.transform=transform;
    if(style.display!=='block')style.display='block';
    return true;
  }
  restoreNative() {
    if(this.nativeCursor && this.target?.style.cursor===this.nativeCursor) this.target.style.cursor='default';
  }
  hide() { this.restoreNative();this.nativeCursor=null;this.geometry=null;this.latest=null;this.element.style.display='none'; }
}
