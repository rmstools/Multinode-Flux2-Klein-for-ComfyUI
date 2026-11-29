// Keep moving cursor styles inside a shadow tree. Updating inline transforms
// in the editor tree otherwise invalidates expensive ancestor :has() selectors
// on every pointer sample, even though the document itself has not changed.
const CURSOR_CSS = `
*, *::before, *::after { box-sizing: border-box; }
/* brush cursor (ring + crosshair in one element, native cursor hidden so they don't drift) */
.ro-brush-cursor { position:absolute; transform:translate3d(-50%,-50%,0); border-radius:50%; pointer-events:none; z-index:6;
  border:1.5px solid rgba(127,201,138,.9); background:rgba(127,201,138,.12); box-shadow:0 0 0 1px rgba(0,0,0,.45), 0 0 18px rgba(127,201,138,.18); will-change:transform; left:0; top:0; transition:none!important; }
.ro-brush-cursor.erase { border-color:rgba(255,120,120,.9); background:rgba(255,120,120,.1); box-shadow:0 0 0 1px rgba(0,0,0,.45), 0 0 18px rgba(255,120,120,.16); }
.ro-brush-cursor::before, .ro-brush-cursor::after {
  content:""; position:absolute; left:50%; top:50%; background:rgba(255,255,255,.95);
  box-shadow:0 0 0 1px rgba(0,0,0,.55); }
.ro-brush-cursor::before { width:11px; height:1px; transform:translate(-50%,-50%); }
.ro-brush-cursor::after  { width:1px; height:11px; transform:translate(-50%,-50%); }
.ro-brush-cursor.erase::before, .ro-brush-cursor.erase::after { background:rgba(255,200,200,.95); }
.ro-brush-soft-boundary { position:absolute; left:50%; top:50%; width:var(--ro-brush-hard-size,0px); height:var(--ro-brush-hard-size,0px); box-sizing:border-box; border:1px dashed rgba(127,201,138,.9); border-radius:50%; opacity:.9; pointer-events:none; transform:translate(-50%,-50%); display:none; }
.ro-brush-cursor.has-softness .ro-brush-soft-boundary { display:block; }
.ro-brush-cursor.erase .ro-brush-soft-boundary { border-color:rgba(255,120,120,.9); }

    .rms-ic-brush-screen-cursor {
      position: absolute;
      left: 0;
      top: 0;
      z-index: 3;
      display: none;
      box-sizing: border-box;
      border: 1.35px solid var(--rms-brush-stroke, #78aaff);
      border-radius: 50%;
      box-shadow: 0 0 0 1px rgba(0,0,0,.55);
      pointer-events: none;
      transform: translate3d(-9999px, -9999px, 0) translate(-50%, -50%);
      transition: none !important;
      will-change: transform;
    }
    .rms-ic-brush-screen-cursor::before,
    .rms-ic-brush-screen-cursor::after {
      position: absolute;
      left: 50%;
      top: 50%;
      content: "";
      display: block;
      background: rgba(255,255,255,.95);
      transform: translate(-50%, -50%);
    }
    .rms-ic-brush-screen-cursor::before {
      width: var(--rms-brush-cross, 11px);
      height: 1.35px;
    }
    .rms-ic-brush-screen-cursor::after {
      width: 1.35px;
      height: var(--rms-brush-cross, 11px);
    }
    .rms-ic-brush-soft-boundary {
      position: absolute;
      left: 50%;
      top: 50%;
      width: var(--rms-brush-hard-size, 0px);
      height: var(--rms-brush-hard-size, 0px);
      box-sizing: border-box;
      border: 1px dashed var(--rms-brush-stroke, #78aaff);
      border-radius: 50%;
      opacity: .9;
      filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000);
      pointer-events: none;
      transform: translate(-50%, -50%);
      display: none;
    }
    .rms-ic-brush-screen-cursor.has-softness .rms-ic-brush-soft-boundary {
      display: block;
    }
    .rms-ic-brush-screen-cursor.is-square .rms-ic-brush-soft-boundary {
      border-radius: 0;
    }
    .rms-ic-brush-screen-cursor.is-projected {
      border: 0; box-shadow: none; background: none!important;
    }
    .rms-ic-brush-screen-cursor.is-projected .rms-ic-brush-soft-boundary { display:none; }
    .rms-ic-brush-footprint { position:absolute;inset:0;overflow:visible;display:none;fill:none; }
    .rms-ic-brush-screen-cursor.is-projected .rms-ic-brush-footprint { display:block; }
    .rms-ic-brush-footprint path { stroke:var(--rms-brush-stroke);stroke-width:1.35px; }
    .rms-ic-brush-footprint path.contrast { stroke:#000b;stroke-width:3px; }
    .rms-ic-brush-footprint path.soft { stroke-dasharray:3 3; }

`;

export function createBrushCursor(compositor = false) {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:absolute;inset:0;pointer-events:none;z-index:${compositor ? 3 : 6};contain:layout style;`;
  const shadow = host.attachShadow({mode:'open'});
  const style = document.createElement('style');
  style.textContent = CURSOR_CSS;
  const cursor = document.createElement('div');
  cursor.className = compositor ? 'rms-ic-brush-screen-cursor' : 'ro-brush-cursor';
  cursor.style.display = 'none';
  const boundary = document.createElement('div');
  boundary.className = compositor ? 'rms-ic-brush-soft-boundary' : 'ro-brush-soft-boundary';
  cursor.append(boundary);
  shadow.append(style, cursor);
  return {cursor, host};
}
