import { api } from "../../../scripts/api.js";
import { studioIcon } from "./studio_icons.js";
import { attachLocalization } from './localization.js';
/* RMS Control editor — depth/image/skeleton compositor with direct pose editing.
 *
 * The Multinode viewport itself is the editor. Layer controls are grouped in
 * the left rail; settings and Save live in the right rail. No nested modal or
 * secondary preview is created.
 *
 * Exposes window.RMS_PoseEditorBridge.mount(container, opts). */

import { ensurePhosphorStyles, phosphorIcon } from "./phosphor_icons.js";

const STYLE_ID = "multinode-control-editor-style";
const MIN_DOM_HEIGHT = 340;
const NEUTRAL = "#e0e2e6";
const NODE_BG = "#16171a";

/* ---------------- CSS ---------------- */

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
.rms-pose, .rms-pose-modal {
  --acc:${NEUTRAL}; --acc-txt:#1c1d20;
  --card:${NODE_BG}; --col:#212227; --ctl:#26272b;
  --txt:#e7e8ea; --muted:#6f737a; --muted2:#9a9ea6; --dim:#55585e;
  --surf:#26272b; --surf-hi:#2c2e32; --surf-deep:#17181b;
  --pill:#2b2c31; --pill-hi:#34353a;
  --toggle-bg:#3a3c41; --range-track:#2c2d31;
  --txt-hi:#eef0f2; --txt-2:#dfe1e5;
  --border:rgba(255,255,255,.06); --border-hi:rgba(255,255,255,.16);
  --sans:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;
  --mono:ui-monospace,'Cascadia Code','Segoe UI Mono',Menlo,monospace;
}
.rms-pose {
  position:relative; display:flex; flex-direction:column; width:100%; height:100%;
  box-sizing:border-box; overflow:hidden; border-radius:0 0 8px 8px; background:var(--card) !important;
  color:var(--txt); font-family:var(--sans); font-size:12px; user-select:none;
}
.rms-pose *, .rms-pose *::before, .rms-pose *::after { box-sizing:border-box; }
.rms-pose .pe-head { display:flex; align-items:center; justify-content:space-between; padding:10px 12px 8px; flex-shrink:0; gap:8px; }
.rms-pose .pe-brand { display:flex; align-items:center; gap:10px; min-width:0; }
.rms-pose .pe-dot { width:9px; height:9px; border-radius:50%; background:#7fc98a; box-shadow:0 0 8px rgba(127,201,138,.8); flex-shrink:0; }
.rms-pose .pe-name { font-weight:700; font-size:13.5px; color:var(--txt-hi); line-height:1.2; }
.rms-pose .pe-sub { font-weight:500; font-size:11px; color:var(--muted); line-height:1.2; }
.rms-pose .pe-actions, .rms-pose-modal .pe-actions { display:flex; align-items:center; gap:5px; flex-wrap:wrap; justify-content:flex-end; }
.pe-pillbtn { display:flex; align-items:center; justify-content:center; gap:6px; height:28px; padding:0 11px; border-radius:8px;
  background:var(--pill); border:1px solid var(--border); color:var(--muted2); font-size:11px; font-weight:600; cursor:pointer; }
.pe-pillbtn:hover { background:var(--pill-hi); color:var(--txt-2); }
.pe-pillbtn.is-active { background:var(--acc); color:var(--acc-txt); border-color:var(--acc); }
.pe-iconbtn { width:30px; padding:0; }
.pe-iconbtn svg { width:14px; height:14px; display:block; flex-shrink:0; }
.pe-pillbtn svg { width:14px; height:14px; display:block; flex-shrink:0; }
.pe-layer-row { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px; padding:0 12px 6px; flex-shrink:0; }
.pe-layer-row.pe-node-layers { grid-template-columns:repeat(4, minmax(0, 1fr)); }
.pe-layer-btn { display:flex; align-items:center; justify-content:center; height:32px; border-radius:8px;
  background:var(--pill); border:1px solid var(--border); color:var(--muted2); font:600 11px var(--mono); letter-spacing:.14em;
  text-transform:uppercase; cursor:pointer; }
.pe-layer-btn:hover { background:var(--pill-hi); color:var(--txt-2); }
.pe-layer-btn.is-on { background:var(--acc); color:var(--acc-txt); border-color:var(--acc); }
.pe-slider-row { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px; padding:0 12px 10px; flex-shrink:0; }
.pe-slider-row.pe-node-sliders { grid-template-columns:repeat(4,minmax(0,1fr)); }
.pe-slider-cell { display:flex; align-items:center; gap:8px; min-width:0; padding:5px 9px; background:var(--surf-deep); border:1px solid var(--border); border-radius:8px; }
.pe-slider-cell input[type=range] {
  -webkit-appearance:none; appearance:none; flex:1 1 0; width:100%; min-width:0; height:4px;
  background:var(--range-track); border-radius:3px; outline:none; cursor:pointer; margin:0;
}
.pe-slider-cell input[type=range]::-webkit-slider-thumb {
  -webkit-appearance:none; appearance:none; width:12px; height:12px; border-radius:50%;
  background:var(--acc); border:none; cursor:pointer; box-shadow:0 1px 4px rgba(0,0,0,.55);
}
.pe-slider-cell.is-off input[type=range]::-webkit-slider-thumb { background:var(--muted); }
.pe-slider-cell .pe-val { font:600 10px var(--mono); color:var(--txt-2); min-width:30px; text-align:right; }
.pe-slider-cell.is-off .pe-val { color:var(--dim); }
.rms-pose [data-control-mode][hidden] { display:none!important; }
.rms-pose input[type=range]:disabled { opacity:.35; cursor:default; }
.pe-node-action-row { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:6px; padding:0 12px 6px; flex-shrink:0; }
.pe-node-action-cell { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:5px; min-width:0; }
.pe-node-action-cell .pe-pillbtn { width:100%; min-width:0; padding:0 6px; }
.pe-node-action-row .pe-bg-slider { min-height:28px; padding:5px 9px; }
.pe-workspace { display:flex; flex:1 1 auto; min-height:0; min-width:0; overflow:hidden; }
.rms-pose .pe-stage, .rms-pose-modal .pe-stage { position:relative; flex:1 1 auto; border-radius:12px; overflow:hidden; background:var(--col); min-height:160px; }
.rms-pose .pe-stage { margin:6px 12px 12px; cursor:zoom-in; }
.rms-pose .pe-stage.no-image { cursor:pointer; }
.rms-pose-modal .pe-stage { margin:0; cursor:default; }
.pe-canvas { position:absolute; left:0; top:0; width:100%; height:100%; display:block; touch-action:none; }
.pe-stage-empty { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; pointer-events:none;
  font-size:10.5px; letter-spacing:.18em; text-transform:uppercase; color:var(--muted); }
.pe-stage.drop-target { outline:2px dashed var(--acc); outline-offset:-6px; }
.pe-stage-badge { position:absolute; left:10px; top:8px; padding:4px 9px; border-radius:7px; background:rgba(14,15,17,.85);
  border:1px solid rgba(255,255,255,.08); font:600 9.5px var(--mono); letter-spacing:.1em; text-transform:uppercase; color:#f5f5f7; z-index:3;
  pointer-events:none; }
.pe-busy { position:absolute; inset:0; z-index:8; display:flex; align-items:center; justify-content:center; pointer-events:none;
  background:transparent; backdrop-filter:none; -webkit-backdrop-filter:none; opacity:1; transition:opacity .18s; }
.pe-busy.hidden { opacity:0; visibility:hidden; }
.pe-busy-card { display:flex; align-items:center; gap:11px; padding:10px 14px; border-radius:10px; color:var(--txt-hi);
  background:rgba(28,30,34,.38); border:1px solid rgba(232,228,220,.18); box-shadow:0 12px 32px rgba(0,0,0,.18);
  backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); animation:pe-popup-pulse 1.45s ease-in-out infinite;
  font:600 11px var(--sans); letter-spacing:.02em; }
@keyframes pe-popup-pulse {
  0%,100% { background:rgba(28,30,34,.28); border-color:rgba(232,228,220,.14); box-shadow:0 10px 26px rgba(0,0,0,.14); }
  50% { background:rgba(28,30,34,.46); border-color:rgba(232,228,220,.30); box-shadow:0 14px 38px rgba(0,0,0,.28),0 0 18px rgba(232,228,220,.08); }
}
.pe-spinner { width:18px; height:18px; border-radius:50%; border:2px solid rgba(255,255,255,.16); border-top-color:var(--acc);
  animation:pe-spin .75s linear infinite; box-shadow:0 0 9px rgba(224,226,230,.12); }
@keyframes pe-spin { to { transform:rotate(360deg); } }
.pe-drawer { width:220px; min-width:0; padding:6px 12px 12px 0; flex:0 0 220px; opacity:1; overflow:hidden;
  transition:flex-basis .22s ease,width .22s ease,opacity .16s ease,padding .22s ease; }
.pe-drawer-inner { width:208px; height:100%; overflow-y:auto; background:var(--col); border-radius:12px; padding:10px; display:flex; flex-direction:column; gap:8px; }
.pe-drawer.hidden { display:block; width:0; flex-basis:0; padding-right:0; opacity:0; pointer-events:none; }
.pe-toggle-row { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:38px; flex:0 0 38px; background:var(--surf); border:1px solid var(--border); border-radius:8px; padding:6px 9px; }
.rms-pose.is-multinode {
  --acc:inherit; --acc-txt:inherit; --card:inherit; --col:inherit; --ctl:inherit;
  --txt:inherit; --txt-hi:inherit; --txt-2:inherit; --muted:inherit; --muted2:inherit; --dim:inherit;
  --surf:inherit; --surf-hi:inherit; --surf-deep:inherit; --pill:inherit; --pill-hi:inherit;
  --toggle-bg:inherit; --range-track:inherit; --border:inherit; --border-hi:inherit;
  border-radius:12px; background:var(--col) !important;
}
/* Embedded buttons follow the shell's one button contract (--btn-* on
   .rms-one in multinode.js) instead of the standalone editor's solid-accent
   look, so every mode's controls react to a theme the same way. The bare
   .pe-* rules above stay as the standalone fallback. */
.rms-pose.is-multinode .pe-pillbtn,
.rms-pose.is-multinode .pe-layer-btn {
  background:var(--btn-bg, var(--pill)); border-color:var(--btn-border, var(--border)); color:var(--btn-fg, var(--muted2));
}
.rms-pose.is-multinode .pe-pillbtn:hover,
.rms-pose.is-multinode .pe-layer-btn:hover {
  background:var(--btn-bg-hover, var(--pill-hi)); color:var(--btn-fg-hover, var(--txt-2));
}
.rms-pose.is-multinode .pe-pillbtn.is-active,
.rms-pose.is-multinode .pe-layer-btn.is-on {
  background:var(--btn-on-bg, var(--acc)); color:var(--btn-on-fg, var(--acc-txt));
  border-color:var(--btn-on-border, var(--acc)); box-shadow:var(--btn-on-shadow, none);
}
.rms-pose.is-multinode .pe-pillbtn.is-active:hover,
.rms-pose.is-multinode .pe-layer-btn.is-on:hover {
  background:var(--btn-on-bg-hover, var(--acc)); color:var(--btn-on-fg, var(--acc-txt));
  filter:var(--btn-on-filter, none);
}
.rms-pose.is-multinode > .pe-head { display:none; }
.rms-pose.is-multinode .pe-embed-body { position:relative; display:block; flex:1 1 auto; min-height:0; padding:0; }
.rms-pose.is-multinode .pe-control-side { position:absolute; left:24px; top:12px; bottom:24px; z-index:5; width:160px; min-width:0; overflow-y:auto; display:flex; flex-direction:column; gap:8px; padding:0; background:transparent; }
.rms-pose.is-multinode .pe-control-side .pe-layer-row { display:flex; flex-direction:column; padding:0; gap:8px; }
.rms-pose.is-multinode .pe-layer-group { display:flex; flex-direction:column; gap:8px; padding:0; border:0; border-radius:0; background:transparent; }
.rms-pose.is-multinode .pe-layer-group .pe-layer-btn { width:100%; }
.rms-pose.is-multinode .pe-layer-group .pe-slider-cell { padding:6px 9px; border:1px solid var(--border); border-radius:8px; background:var(--surf); }
.rms-pose.is-multinode .pe-control-actions { display:grid; grid-template-columns:1fr; gap:8px; padding-top:0; }
.rms-pose.is-multinode .pe-control-actions .pe-pillbtn { width:100%; height:32px; }
.rms-pose.is-multinode .pe-control-side .pe-slider-cell { min-height:30px; }
.rms-pose.is-multinode .pe-workspace { position:absolute; inset:0; display:block; min-width:0; min-height:0; }
.rms-pose.is-multinode .pe-stage { margin:0; cursor:default; }
.rms-pose.is-multinode .pe-workspace > .pe-stage { position:absolute; inset:0; width:auto; height:auto; border-radius:12px; background:var(--col); }
.rms-pose.is-multinode .pe-stage-badge { display:none !important; }
.rms-pose.is-multinode .pe-control-side > .pe-toggle-row { min-height:38px; flex:0 0 38px; }
.rms-pose.is-multinode .pe-tool-row { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-top:auto; padding-top:8px; border-top:1px solid var(--border); }
.rms-pose.is-multinode .pe-tool-row .pe-pillbtn { width:100%; height:34px; }
.rms-pose.is-multinode .pe-tool-row .pe-pillbtn.is-active {
  background:var(--btn-on-bg, var(--acc)); color:var(--btn-on-fg, var(--acc-txt));
  border-color:var(--btn-on-border, var(--acc)); box-shadow:var(--btn-on-shadow, none);
}
.rms-pose.is-multinode .pe-model-setting,
.rms-pose.is-multinode [data-act="settings"],
.rms-pose.is-multinode [data-act="edit"] { display:none !important; }
.pe-toggle-row .tl { font-size:11px; font-weight:600; color:var(--txt-2); }
.pe-toggle { width:34px; height:18px; padding:0; border:0; border-radius:9px; position:relative; cursor:pointer; flex-shrink:0; background:var(--toggle-bg); transition:background .15s; }
.pe-toggle:focus-visible { outline:2px solid var(--acc); outline-offset:3px; }
.rms-pose :is(button,input,select):focus-visible { outline:2px solid var(--acc)!important; outline-offset:2px; }
.pe-toggle.on { background:var(--acc); }
.pe-toggle .knob { position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:#fff; transition:left .15s; box-shadow:0 1px 2px rgba(0,0,0,.4); }
.pe-toggle.on .knob { left:18px; }
.pe-select, .pe-num { height:26px; padding:0 8px; border-radius:8px; background:var(--surf-deep); border:1px solid var(--border);
  color:var(--txt-2); font-size:11px; font-family:var(--sans); outline:none; width:112px; max-width:62%; }

/* Modal */
.rms-pose-modal-backdrop {
  position:fixed; inset:0; z-index:10000;
  background:rgba(0,0,0,.55); backdrop-filter:blur(3px); -webkit-backdrop-filter:blur(3px);
  display:flex; align-items:center; justify-content:center;
}
.rms-pose-modal {
  width:min(820px, 94vw); height:min(740px, 92vh);
  background:var(--card); border-radius:14px; border:1px solid var(--border-hi);
  display:flex; flex-direction:column; overflow:hidden;
  box-shadow:0 28px 100px rgba(0,0,0,.55);
  color:var(--txt); font-family:var(--sans); font-size:12px; user-select:none;
}
.rms-pose-modal *, .rms-pose-modal *::before, .rms-pose-modal *::after { box-sizing:border-box; }
.rms-pose-modal .pe-head { display:flex; align-items:center; justify-content:space-between; padding:12px 16px 10px; flex-shrink:0; gap:8px;
  border-bottom:1px solid var(--border); }
.rms-pose-modal .pe-modal-title { font-weight:700; font-size:13.5px; color:var(--txt-hi); }
.rms-pose-modal .pe-stage-wrap { flex:1 1 auto; display:flex; flex-direction:column; padding:12px 16px 8px; min-height:0; }
.rms-pose-modal .pe-modal-foot { padding:0 16px 14px; }
`;
  document.head.appendChild(s);
}

/* ---------------- icons ---------------- */

const ICON_MOVE = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.5v13M1.5 8h13M8 1.5l-2 2M8 1.5l2 2M8 14.5l-2-2M8 14.5l2-2M1.5 8l2-2M1.5 8l2 2M14.5 8l-2-2M14.5 8l-2 2"/></svg>`;
const ICON_ROTATE = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M14 2.5v3h-3"/></svg>`;
const ICON_OPEN = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 4.2h4.2l1.4 1.6h6.8c.4 0 .8.4.8.8v6.4c0 .4-.4.8-.8.8H1.8c-.4 0-.8-.4-.8-.8V5c0-.4.4-.8.8-.8z"/></svg>`;
const ICON_GEAR = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.3 3.3l1.4 1.4M11.3 11.3l1.4 1.4M3.3 12.7l1.4-1.4M11.3 4.7l1.4-1.4"/></svg>`;
const ICON_CLOSE = studioIcon("panel-close");
const ICON_EDIT = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12.5V14h1.5L12 5.5 10.5 4 2 12.5z"/><path d="M10 4l2-2 2 2-2 2"/></svg>`;

/* ---------------- helpers ---------------- */

function flatToPoints(flat) {
  if (!Array.isArray(flat) || !flat.length) return [];
  const step = (flat.length % 3 === 0) ? 3 : (flat.length % 2 === 0 ? 2 : 0);
  if (!step) return [];
  const out = [];
  for (let i = 0; i < flat.length; i += step) {
    const x = +flat[i], y = +flat[i + 1];
    const c = step === 3 ? +flat[i + 2] : (Math.abs(x) > 0.5 || Math.abs(y) > 0.5 ? 1 : 0);
    out.push(c > 0 ? [x, y] : null);
  }
  return out;
}
function pointsToFlat(points, step = 3) {
  const out = [];
  for (const p of points) {
    if (p) { out.push(p[0], p[1]); if (step === 3) out.push(1); }
    else { out.push(0, 0); if (step === 3) out.push(0); }
  }
  return out;
}
function deepCopyPose(pose) { return JSON.parse(JSON.stringify(pose)); }
function emptyPose(w = 512, h = 512) { return { canvas_width: w, canvas_height: h, people: [] }; }
function loadDepthImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Depth image decode failed"));
    img.src = src;
  });
}
function findWidget(node, name) { return (node.widgets || []).find((w) => w?.name === name); }
function setWidgetValue(node, name, value) {
  const w = findWidget(node, name);
  if (!w) return;
  w.value = value;
  if (w.inputEl) w.inputEl.value = value;
}

function eventToCanvasPoint(event, info) {
  const rect = info.el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const width = info.cssW || info.el.clientWidth || rect.width;
  const height = info.cssH || info.el.clientHeight || rect.height;
  return {
    x: (event.clientX - rect.left) * width / rect.width,
    y: (event.clientY - rect.top) * height / rect.height,
  };
}

/* ---------------- group transform ---------------- */

const HEAD_BODY_INDICES = [0, 14, 15, 16, 17];

function buildGroupState(points) {
  const valid = points.filter(Boolean);
  if (!valid.length) return null;
  let sx = 0, sy = 0;
  for (const p of valid) { sx += p[0]; sy += p[1]; }
  const cx = sx / valid.length, cy = sy / valid.length;
  const base = points.map((p) => (p ? [p[0] - cx, p[1] - cy] : null));
  return { cx, cy, base, s: 1, rx: 0, ry: 0, rz: 0 };
}
function applyGroup(group) {
  if (!group) return [];
  const { cx, cy, base, rx, ry, rz } = group;
  const s = group.s || 1;
  const cosX = Math.cos((rx * Math.PI) / 180);
  const cosY = Math.cos((ry * Math.PI) / 180);
  const rzr = (rz * Math.PI) / 180;
  const c = Math.cos(rzr), si = Math.sin(rzr);
  return base.map((p) => {
    if (!p) return null;
    const px = p[0] * s * cosY;
    const py = p[1] * s * cosX;
    return [cx + (px * c - py * si), cy + (px * si + py * c)];
  });
}

function buildHeadGroup(face, body) {
  const points = face.slice();
  const bodyRefs = [];
  for (const index of HEAD_BODY_INDICES) {
    if (!body[index]) continue;
    bodyRefs.push({ index, pointIndex: points.length });
    points.push(body[index]);
  }
  const group = buildGroupState(points);
  if (!group) return null;
  group.facePointCount = face.length;
  group.bodyRefs = bodyRefs;
  return group;
}

function splitHeadGroup(group) {
  const points = applyGroup(group);
  const body = new Map();
  for (const ref of group.bodyRefs || []) {
    const point = points[ref.pointIndex];
    if (point) body.set(ref.index, point);
  }
  return { face: points.slice(0, group.facePointCount || 0), body };
}

function setFlatPoint(flat, pointIndex, point) {
  if (!Array.isArray(flat) || !point) return;
  const step = (flat.length % 3 === 0) ? 3 : (flat.length % 2 === 0 ? 2 : 0);
  const offset = pointIndex * step;
  if (!step || offset + 1 >= flat.length) return;
  flat[offset] = point[0];
  flat[offset + 1] = point[1];
  if (step === 3) flat[offset + 2] = 1;
}

// COCO18 wrists and OpenPose hand root (point 0) describe the same joint.
const HAND_WRIST_INDICES = { hand_left: 7, hand_right: 4 };
function syncHandWrist(person, groups, kind, fromBody = false) {
  const wristIndex = HAND_WRIST_INDICES[kind];
  const group = groups?.[kind];
  if (wristIndex == null || !group) return;
  const root = applyGroup(group)[0];
  const wrist = flatToPoints(person?.pose_keypoints_2d)[wristIndex];
  // Missing detections must stay missing, not become invented joints.
  if (!root || !wrist) return;
  if (fromBody) {
    group.cx += wrist[0] - root[0];
    group.cy += wrist[1] - root[1];
  } else {
    setFlatPoint(person.pose_keypoints_2d, wristIndex, root);
  }
}

/* ---------------- skeleton drawing (thicker, OpenPose Studio look) ---------------- */

const LIMB_SEQ = [
  [0,1],[1,2],[2,3],[3,4],[1,5],[5,6],[6,7],[1,8],
  [8,9],[9,10],[1,11],[11,12],[12,13],[14,0],[14,16],[15,0],[15,17],
];
const LIMB_RGB = [
  [0,0,255],[255,0,0],[255,170,0],[255,255,0],
  [255,85,0],[170,255,0],[85,255,0],[0,255,0],
  [0,255,85],[0,255,170],[0,255,255],[0,170,255],
  [0,85,255],[85,0,255],[170,0,255],[255,0,255],
  [255,0,170],[255,0,85],
];
const KP_RGB = [
  [255,0,0],[255,85,0],[255,170,0],[255,255,0],
  [170,255,0],[85,255,0],[0,255,0],[0,255,85],
  [0,255,170],[0,255,255],[0,170,255],[0,85,255],
  [0,0,255],[85,0,255],[170,0,255],[255,0,255],
  [255,0,170],[255,0,85],
];
const HAND_EDGES = [
  [0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],
  [0,9],[9,10],[10,11],[11,12],[0,13],[13,14],[14,15],
  [15,16],[0,17],[17,18],[18,19],[19,20],
];
const HAND_RGB = [
  [255,255,255],
  [255,0,0],[255,0,0],[255,0,0],[255,0,0],
  [255,255,0],[255,255,0],[255,255,0],[255,255,0],
  [0,255,0],[0,255,0],[0,255,0],[0,255,0],
  [0,255,255],[0,255,255],[0,255,255],[0,255,255],
  [255,0,255],[255,0,255],[255,0,255],[255,0,255],
];
const JOINT_FIELDS = {
  body: "pose_keypoints_2d", face: "face_keypoints_2d",
  hand_left: "hand_left_keypoints_2d", hand_right: "hand_right_keypoints_2d",
  extra: "extra_keypoints_2d",
};
function rgbS(c, mul = 1, a = 1) {
  return `rgba(${Math.round(c[0]*mul)},${Math.round(c[1]*mul)},${Math.round(c[2]*mul)},${a})`;
}

// Style tuned to feel like the original OpenPose Studio (thicker limbs,
// larger keypoint dots — clearly visible at small sizes).
function drawBody(ctx, pts, dotRadius = 7, limbWidth = 13) {
  for (let i = 0; i < LIMB_SEQ.length; i++) {
    const [a, b] = LIMB_SEQ[i];
    const p1 = pts[a], p2 = pts[b]; if (!p1 || !p2) continue;
    ctx.strokeStyle = rgbS(LIMB_RGB[i], 0.6, 0.95);
    ctx.lineWidth = limbWidth; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]; if (!p) continue;
    ctx.fillStyle = rgbS(KP_RGB[i] || [255,255,255], 1, 1);
    ctx.beginPath(); ctx.arc(p[0], p[1], dotRadius, 0, Math.PI * 2); ctx.fill();
  }
}
function drawHand(ctx, pts, lineWidth = 4, dotRadius = 4) {
  if (!pts || !pts.length) return;
  for (const [a, b] of HAND_EDGES) {
    const p1 = pts[a], p2 = pts[b]; if (!p1 || !p2) continue;
    ctx.strokeStyle = rgbS(HAND_RGB[b] || [255,255,255], 1, 0.95);
    ctx.lineWidth = lineWidth; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
  }
  for (const p of pts) { if (!p) continue;
    ctx.fillStyle = "rgba(255,80,80,1)";
    ctx.beginPath(); ctx.arc(p[0], p[1], dotRadius, 0, Math.PI * 2); ctx.fill();
  }
}
function drawFace(ctx, pts, dotRadius = 3) {
  if (!pts || !pts.length) return;
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  for (const p of pts) { if (!p) continue;
    ctx.beginPath(); ctx.arc(p[0], p[1], dotRadius, 0, Math.PI * 2); ctx.fill();
  }
}

/* ---------------- editor ---------------- */

const DEFAULT_LAYERS = {
  // v controls generation; the reference stays visible as an editing guide.
  image:    { v: false, a: 1.00 },
  skeleton: { v: true,  a: 1.00 },
  depth:    { v: false, a: 0.80, blur: 0 },
};
const LAYER_ORDER = ["skeleton", "depth", "image"];
const RENDER_ORDER = ["depth", "image", "skeleton"];
// The editing guide sits above its reference; generation retains the saved overlay semantics.
const PREVIEW_RENDER_ORDER = ["image", "depth", "skeleton"];
const DEPTH_BLUR_MAX = 64;
const DEPTH_BLUR_STOPS = [16, 32, 48];
const POSE_MODELS = {
  "dw-ll_ucoco_384_bs5.torchscript.pt": "dw-ll_ucoco_384_bs5",
  "dw-ll_ucoco_384.onnx": "DWPose · ONNX 384",
  "dw-ll_ucoco.onnx": "DWPose · ONNX",
};
const RMBG_MODELS = ["RMBG-2.0", "INSPYRENET", "BEN", "BEN2"];
const DEPTH_MODELS = {
  depth_anything_3: {
    label: "Depth Anything 3",
    ckpts: ["depth_anything_3_mono_large.safetensors"],
  },
};

const AXIS_COLORS = { x: "#ef6f6f", y: "#7fd58a", z: "#6fb1f0" };
const HIT_RADIUS = 22;
const GROUP_MARKER_RADIUS = 11;
const GIZMO_RADIUS = 42;          // radius for the tilted X/Z rings and translation gizmo
const GIZMO_THIN  = 12;           // squashed half-axis for X/Z ellipses
const GIZMO_PLANAR_RADIUS = 52;   // separate outer ring for planar rotation
const ELLIPSE_TOL = 8;            // CSS px tolerance for ring hit-test
const ARROW_HIT_TOL = 9;

function html(tpl) {
  const t = document.createElement("template");
  t.innerHTML = tpl.trim();
  return t.content.firstElementChild;
}

function snapDepthBlur(value) {
  const blur = Math.max(0, Math.min(DEPTH_BLUR_MAX, Math.round(+value || 0)));
  return DEPTH_BLUR_STOPS.find((stop) => Math.abs(blur - stop) <= 2) ?? blur;
}

class PoseEditor {
  constructor(node) {
    this.node = node;
    this.layers = JSON.parse(JSON.stringify(DEFAULT_LAYERS));
    this.tool = "move";
    this.detectBody = true; this.detectHand = true; this.detectFace = true;
    this.resolution = 1024;
    this.maxPersons = 1;
    this.poseEstimator = "dw-ll_ucoco_384_bs5.torchscript.pt";
    this.depthCkpt = "depth_anything_3_mono_large.safetensors";
    this.depthModel = "depth_anything_3";
    this.removeDepthBg = true;
    this.rmbgModel = "RMBG-2.0";
    this.backgroundOpacity = 0;
    this.depthB64 = ""; this.depthImg = null;
    this.depthAssets = null; this.depthSourceImg = null; this.depthMaskImg = null;
    this.depthForeground = null; this.depthCanvas = null; this.depthOutputDirty = false;
    this.depthPreparation = null;
    this.imgEl = null; this.imgFile = ""; this.imgSha = "";
    this.pose = emptyPose();
    this.groups = [];
    this.selection = null;
    this.hover = null;
    this.drag = null;
    this.busy = false;
    this.busyOps = new Map();
    this.estimateRevision = 0;
    this.depthRevision = 0;
    this.skeletonOnly = false;
    this.dirty = false;
    this.views = [];
    this.root = this.buildNodeDOM();
    this.bindNodeHandlers();
    this.updateLayersUI();
  }

  markDirty() { this.dirty = true; }

  /* ---- node DOM (preview) ---- */
  buildNodeDOM() {
    const detector = (key, label, icon, mode) => `<div class="pe-toggle-row pe-setting-row" data-tog="${key}" data-control-mode="${mode}" data-setting-help="${label}"><div class="tl">${phosphorIcon(icon, 14)}<span>${label}</span></div><select class="pe-select pe-detect-select"><option value="true">On</option><option value="false">Off</option></select></div>`;
    const root = html(`
      <div class="rms-pose">
        <div class="pe-head">
          <div class="pe-brand"><span class="pe-dot"></span><div><div class="pe-name">Pose Editor</div><div class="pe-sub">DWPose · preview</div></div></div>
        </div>
        ${this.buildLayerControlsHTML(true)}
        <div class="pe-workspace" data-role="workspace">
          <div class="pe-stage no-image" data-role="stage">
          <canvas class="pe-canvas" data-role="canvas"></canvas>
          <div class="pe-stage-empty" data-role="empty">Drop or click — add an image</div>
          <div class="pe-stage-badge" data-role="badge">Rig</div>
            ${this.buildBusyHTML()}
          </div>
          <div class="pe-drawer" data-role="drawer">
            <div class="pe-drawer-inner">
              <div class="pe-toggle-row pe-model-setting"><div class="tl">Pose model</div><select class="pe-select" data-role="pose-model">${Object.entries(POSE_MODELS).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></div>
              <div class="pe-toggle-row pe-model-setting"><div class="tl">Depth model</div><select class="pe-select" data-role="depth-model">${Object.entries(DEPTH_MODELS).map(([value, cfg]) => `<option value="${value}">${cfg.label}</option>`).join("")}</select></div>
              <div class="pe-toggle-row pe-model-setting"><div class="tl">RMBG model</div><select class="pe-select" data-role="rmbg-model">${RMBG_MODELS.map((name) => `<option value="${name}">${name}</option>`).join("")}</select></div>
              ${detector("body", "Detect body", "person", "skeleton")}
              ${detector("hand", "Detect hands", "hand", "skeleton")}
              ${detector("face", "Detect face", "smiley", "skeleton")}
              ${detector("depth-rmbg", "Remove depth bg", "selection-background", "depth")}
              <div class="pe-toggle-row pe-setting-row pe-pose-limit" data-control-mode="skeleton" data-setting-help="Max persons"><div class="tl">${phosphorIcon("users", 14)}<span>Max persons</span></div><input type="number" class="pe-num" min="1" max="20" step="1" value="1" data-role="max-persons"/></div>
              <div class="pe-toggle-row pe-setting-row pe-pose-limit" data-control-mode="skeleton" data-setting-help="Resolution"><div class="tl">${phosphorIcon("resize", 14)}<span>Resolution</span></div><select class="pe-select" data-role="resolution"><option value="512">512</option><option value="768">768</option><option value="1024" selected>1024</option><option value="1280">1280</option></select></div>
            </div>
          </div>
        </div>
      </div>`);
    root.tabIndex = 0;
    for (const row of root.querySelectorAll('.pe-toggle-row')) {
      const label = row.querySelector('.tl');
      const control = row.querySelector('button,select,input');
      if (!label || !control) continue;
      label.id = `pe-label-${Math.random().toString(36).slice(2)}`;
      control.setAttribute('aria-labelledby', label.id);
    }
    return root;
  }

  buildLayerControlsHTML(nodeControls = false) {
    if (nodeControls) {
      const slider = (key) => `<div class="pe-slider-cell" data-layer="${key}">
        <input type="range" min="0" max="100" value="25"/><div class="pe-val">25%</div></div>`;
      return `<div class="pe-layer-row pe-node-layers" data-role="layer-row">
        <div class="ro-control-mode-switch" role="group" aria-label="ControlNet">
          <button type="button" class="pe-layer-btn ro-control-mode-button" data-layer="skeleton">Rig</button>
          <button type="button" class="pe-layer-btn ro-control-mode-button" data-layer="depth">Depth</button>
        </div>
        <div class="pe-layer-group" data-control-mode="skeleton">${slider("skeleton")}</div>
        <div class="pe-layer-group" data-control-mode="depth">${slider("depth")}
          <div class="pe-slider-cell pe-bg-slider" data-role="background-opacity" title="Depth background opacity">
            <input type="range" min="0" max="100" value="0"/><div class="pe-val">0%</div></div>
          <div class="pe-slider-cell pe-bg-slider" data-role="depth-blur" title="Depth blur">
            <input type="range" min="0" max="64" step="1" value="8"/><div class="pe-val">8px</div></div></div>
        <div class="pe-layer-group pe-image-controls"><div class="pe-toggle-row" title="Include the visible reference in generation. When off, send only the control map."><div class="tl">Include in generation</div><button type="button" class="pe-layer-btn pe-toggle" role="switch" aria-label="Include in generation" data-layer="image"><span class="knob"></span></button></div>${slider("image")}</div>
        <div class="pe-control-actions">
          <button class="pe-pillbtn" data-act="reset" title="Reset active calculations">Reset</button>
          <button class="pe-pillbtn" data-act="recompute" title="Recompute active modes">Recompute</button>
        </div>
      </div>`;
    }
    return `
      <div class="pe-layer-row" data-role="layer-row">
        ${LAYER_ORDER.map((k) => `<button class="pe-layer-btn" data-layer="${k}">${k}</button>`).join("")}
      </div>
      <div class="pe-slider-row" data-role="slider-row">
        ${LAYER_ORDER.map((k) => `
          <div class="pe-slider-cell" data-layer="${k}">
            <input type="range" min="0" max="100" value="25"/>
            <div class="pe-val">25%</div>
          </div>`).join("")}
      </div>`;
  }

  buildBusyHTML() {
    return `<div class="pe-busy hidden" data-role="busy"><div class="pe-busy-card"><div class="pe-spinner"></div><span>Calculating…</span></div></div>`;
  }

  registerView(root, kind, interactive) {
    const canvas = root.querySelector('[data-role="canvas"]');
    const stage = root.querySelector('[data-role="stage"]');
    const info = { el: canvas, ctx: canvas.getContext("2d"), cssW: 0, cssH: 0, interactive, zoom: { scale: 1, x: 0, y: 0 } };
    const layerUI = { btns: {}, cells: {} };
    for (const k of LAYER_ORDER) {
      layerUI.btns[k] = root.querySelector(`.pe-layer-btn[data-layer="${k}"]`);
      const cell = root.querySelector(`.pe-slider-cell[data-layer="${k}"]`);
      layerUI.cells[k] = { cell, slider: cell.querySelector("input[type=range]"), val: cell.querySelector(".pe-val") };
    }
    const view = {
      root, kind, canvasInfo: info, layerUI, stage,
      badge: root.querySelector('[data-role="badge"]'),
      empty: root.querySelector('[data-role="empty"]'),
      busy: root.querySelector('[data-role="busy"]'),
    };
    this.views.push(view);
    this.updateBusyUI();

    for (const k of LAYER_ORDER) {
      layerUI.btns[k].addEventListener("click", async () => {
        if (k !== "image") return this.selectControlMode(k);
        this.markDirty();
        this.layers.image.v = !this.layers.image.v;
        this.updateLayersUI(); this.commitLayers(); this.renderAll();
      });
      layerUI.cells[k].slider.addEventListener("input", () => {
        this.markDirty();
        this.layers[k].a = (+layerUI.cells[k].slider.value) / 100;
        this.updateLayersUI(); this.commitLayers(); this.renderAll();
      });
    }

    const ro = new ResizeObserver(() => this.renderOne(info));
    ro.observe(stage);
    view.ro = ro;

    if (interactive) this.bindCanvasPointer(view);
    return view;
  }

  unregisterView(view) {
    try { view.ro?.disconnect(); } catch {}
    this.views = this.views.filter((v) => v !== view);
  }

  /* ---- node handlers ---- */
  bindNodeHandlers() {
    const r = this.root;
    r.querySelector('[data-act="recompute"]').addEventListener("click", () => { this.markDirty(); this.recompute(); });
    r.querySelector('[data-act="reset"]').addEventListener("click", () => { this.markDirty(); this.handleReset(); });

    r.querySelector('[data-role="pose-model"]').addEventListener("change", (e) => {
      this.markDirty();
      this.poseEstimator = POSE_MODELS[e.target.value] ? e.target.value : "dw-ll_ucoco_384_bs5.torchscript.pt";
      this.commitLayers();
      if (this.imgFile && this.layers.skeleton.v) void this.estimate(true);
    });
    r.querySelector('[data-role="depth-model"]').addEventListener("change", (e) => {
      this.markDirty();
      this.depthModel = DEPTH_MODELS[e.target.value] ? e.target.value : "depth_anything_3";
      this.syncDepthModelUI();
      this.invalidateDepth();
      this.commitLayers(); this.updateLayersUI();
      if (this.layers.depth.v && this.imgFile) this.toggleDepth(true); else this.renderAll();
    });
    const rmbgToggle = r.querySelector('[data-tog="depth-rmbg"] select');
    rmbgToggle.addEventListener("change", () => {
      this.markDirty();
      this.removeDepthBg = rmbgToggle.value === "true";
      this.updateLayersUI();
      if (this.layers.depth.v && this.imgFile) void this.toggleDepth(true);
      else this.commitLayers();
    });
    r.querySelector('[data-role="rmbg-model"]').addEventListener("change", (e) => {
      this.markDirty();
      this.rmbgModel = RMBG_MODELS.includes(e.target.value) ? e.target.value : "RMBG-2.0";
      this.invalidateDepth();
      this.commitLayers();
      if (this.layers.depth.v && this.imgFile && this.removeDepthBg) void this.toggleDepth(true);
    });
    const backgroundOpacity = r.querySelector('[data-role="background-opacity"]');
    const backgroundSlider = backgroundOpacity.querySelector("input[type=range]");
    const backgroundValue = backgroundOpacity.querySelector(".pe-val");
    backgroundSlider.addEventListener("input", () => {
      this.markDirty();
      this.backgroundOpacity = Math.max(0, Math.min(1, (+backgroundSlider.value || 0) / 100));
      backgroundValue.textContent = `${Math.round(this.backgroundOpacity * 100)}%`;
      if (this.updateDepthImage()) this.renderAll();
    });
    backgroundSlider.addEventListener("change", () => {
      if (this.updateDepthImage()) { this.commitLayers(); this.renderAll(); }
      else if (this.layers.depth.v && this.imgFile) void this.toggleDepth(true);
      else this.commitLayers();
    });
    const depthBlur = r.querySelector('[data-role="depth-blur"]');
    const depthBlurSlider = depthBlur.querySelector("input[type=range]");
    const depthBlurValue = depthBlur.querySelector(".pe-val");
    depthBlurSlider.addEventListener("input", () => {
      this.markDirty();
      this.layers.depth.blur = snapDepthBlur(depthBlurSlider.value);
      depthBlurSlider.value = String(this.layers.depth.blur);
      depthBlurValue.textContent = `${this.layers.depth.blur}px`;
      this.commitLayers();
      this.renderAll();
    });
    r.querySelector('[data-role="resolution"]').addEventListener("change", (e) => {
      this.markDirty();
      this.resolution = +e.target.value;
      this.commitLayers();
      if (this.imgFile && this.layers.skeleton.v) void this.estimate(true);
    });
    r.querySelector('[data-role="max-persons"]').addEventListener("change", (e) => {
      this.markDirty();
      this.maxPersons = Math.max(1, Math.min(20, Math.round(+e.target.value || 1)));
      e.target.value = String(this.maxPersons);
      this.commitLayers();
      if (this.imgFile && this.layers.skeleton.v) void this.estimate(true);
    });
    const bindTog = (sel, key) => {
      const el = r.querySelector(`[data-tog="${sel}"] select`);
      el.addEventListener("change", () => {
        this.markDirty();
        this[key] = el.value === "true";
        this.updateLayersUI();
        this.commitLayers();
        this.applyDetectionFlags();
        // Detection flags change the pose payload itself, so refresh it
        // immediately instead of leaving the previous face/hands visible.
        if (this.imgFile && this.layers.skeleton.v) void this.estimate(true);
      });
    };
    bindTog("body", "detectBody"); bindTog("hand", "detectHand"); bindTog("face", "detectFace");
    this.skeletonOnly = false;
    setWidgetValue(this.node, "skeleton_only", false);

    this.registerView(r, "node", true);
  }

  openFilePicker() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*";
    inp.onchange = async () => { if (inp.files?.[0]) await this.onFile(inp.files[0]); };
    inp.click();
  }

  /* ---- modal ---- */
  setTool(t) {
    if (t !== "move" && t !== "rotate") return;
    this.tool = t;
    this.ensureRotateSelection();
    for (const v of this.views) {
      if (v._toolBtns) {
        v._toolBtns.move.classList.toggle("is-active", t === "move");
        v._toolBtns.rotate.classList.toggle("is-active", t === "rotate");
      }
    }
    this.renderAll();
  }

  ensureRotateSelection() {
    if (this.tool !== "rotate") return;
    const selected = this.selection;
    if (selected && selected.kind !== "body" && this.groups[selected.personIdx]?.[selected.kind]) return;
    for (let personIdx = 0; personIdx < this.groups.length; personIdx++) {
      const groups = this.groups[personIdx];
      for (const kind of ["face", "hand_left", "hand_right"]) {
        if (groups?.[kind]) {
          this.selection = { kind, personIdx };
          return;
        }
      }
    }
    this.selection = null;
  }

  updateLayersUI() {
    const active = [];
    for (const k of LAYER_ORDER) { if (this.layers[k].v) active.push(k); }
    const badgeText = active.map(key => key === "skeleton" ? "Rig" : key.toUpperCase()).join(" + ") || "—";
    for (const v of this.views) {
      for (const k of LAYER_ORDER) {
        const cfg = this.layers[k];
        v.layerUI.btns[k].classList.toggle("is-on", !!cfg.v);
        v.layerUI.btns[k].classList.toggle("is-active", !!cfg.v);
        v.layerUI.btns[k].classList.toggle("on", !!cfg.v);
        v.layerUI.btns[k].setAttribute(v.layerUI.btns[k].getAttribute("role") === "switch" ? "aria-checked" : "aria-pressed", String(!!cfg.v));
        const cell = v.layerUI.cells[k];
        cell.cell.classList.toggle("is-off", k !== "image" && !cfg.v);
        cell.slider.disabled = k !== "image" && !cfg.v;
        const pct = Math.round(cfg.a * 100);
        if (+cell.slider.value !== pct) cell.slider.value = pct;
        cell.val.textContent = `${pct}%`;
      }
      if (v.badge) v.badge.textContent = badgeText;
    }
    const mode = this.layers.depth.v ? "depth" : "skeleton";
    for (const element of this.root.querySelectorAll('[data-control-mode]')) element.hidden = element.dataset.controlMode !== mode;
    for (const [key, enabled] of [["body", this.detectBody], ["hand", this.detectHand], ["face", this.detectFace], ["depth-rmbg", this.removeDepthBg]]) {
      const select = this.root.querySelector(`[data-tog="${key}"] select`);
      if (select) { select.value = String(enabled); select.classList.toggle("is-on", enabled); }
    }
    const stage = this.root.querySelector('[data-role="stage"]');
    if (stage) stage.classList.toggle("no-image", !this.imgEl);
    const empty = this.root.querySelector('[data-role="empty"]');
    if (empty) empty.style.display = this.imgEl ? "none" : "";
    const backgroundOpacity = this.root.querySelector('[data-role="background-opacity"]');
    if (backgroundOpacity) {
      backgroundOpacity.classList.toggle("is-off", !this.removeDepthBg);
      backgroundOpacity.querySelector('input').disabled = !this.removeDepthBg;
    }
    const depthBlur = this.root.querySelector('[data-role="depth-blur"]');
    if (depthBlur) {
      const blur = snapDepthBlur(this.layers.depth.blur);
      depthBlur.classList.toggle("is-off", !this.layers.depth.v);
      depthBlur.querySelector("input[type=range]").value = String(blur);
      depthBlur.querySelector(".pe-val").textContent = `${blur}px`;
    }
    for (const slider of this.root.querySelectorAll('input[type="range"]')) {
      const min = Number(slider.min) || 0, max = Number(slider.max) || 100;
      slider.style.setProperty('--cs-fill', `${(Number(slider.value) - min) / (max - min) * 100}%`);
    }
  }

  syncDepthModelUI() {
    const modelSelect = this.root.querySelector('[data-role="depth-model"]');
    const ckptSelect = this.root.querySelector('[data-role="depth-ckpt"]');
    const cfg = DEPTH_MODELS[this.depthModel] || DEPTH_MODELS.depth_anything_3;
    this.depthModel = DEPTH_MODELS[this.depthModel] ? this.depthModel : "depth_anything_3";
    if (modelSelect) modelSelect.value = this.depthModel;
    if (cfg.ckpts.length) {
      if (!cfg.ckpts.includes(this.depthCkpt)) this.depthCkpt = cfg.ckpts[0];
    } else {
      this.depthCkpt = "";
    }
    if (!ckptSelect) return;
    // Checkpoint names come from a filesystem scan, so the options are built as
    // DOM nodes instead of interpolated into markup: a quote or an angle
    // bracket in a filename then cannot break out of the option it names.
    const option = (value, label) => {
      const element = document.createElement("option");
      element.value = value;
      element.textContent = label;
      return element;
    };
    if (cfg.ckpts.length) {
      ckptSelect.replaceChildren(...cfg.ckpts.map((name) => option(
        name,
        name.replace(/^depth_anything_3_/, "").replace(/\.safetensors$/, ""),
      )));
      ckptSelect.value = this.depthCkpt;
      ckptSelect.disabled = false;
    } else {
      ckptSelect.replaceChildren(option("", "built-in"));
      ckptSelect.disabled = true;
    }
  }

  commitLayers() {
    this.commitDepth();
    const serialized = JSON.stringify({
      ...this.layers,
      _depth: {
        model: this.depthModel,
        ckpt: this.depthCkpt,
        remove_background: this.removeDepthBg,
        rmbg_model: this.rmbgModel,
        background_opacity: this.backgroundOpacity,
        cache: this.depthAssets,
      },
      _detect: { body: this.detectBody, hand: this.detectHand, face: this.detectFace },
      _pose: { estimator: this.poseEstimator, resolution: this.resolution, max_persons: this.maxPersons },
    });
    setWidgetValue(this.node, "layers_json", serialized);
    this.root.dispatchEvent(new CustomEvent("control-settings-change", { detail: serialized }));
  }

  beginBusy(label) {
    if (!this.busy) this.idlePromise = new Promise(resolve => { this.resolveIdle = resolve; });
    const token = Symbol(label);
    this.busyOps.set(token, label);
    this.busy = true;
    this.updateBusyUI();
    return token;
  }

  endBusy(token) {
    this.busyOps.delete(token);
    this.busy = this.busyOps.size > 0;
    this.updateBusyUI();
    if (!this.busy) {
      this.resolveIdle?.();
      this.resolveIdle = null;
    }
  }

  async waitForIdle() {
    while (this.busy) await this.idlePromise;
  }

  setBusyLabel(token, label) {
    if (!this.busyOps.has(token)) return;
    this.busyOps.set(token, label);
    this.updateBusyUI();
  }

  updateBusyUI() {
    const labels = [...this.busyOps.values()];
    const label = labels.length ? labels[labels.length - 1] : "Calculating…";
    for (const view of this.views || []) {
      if (!view.busy) continue;
      view.busy.classList.toggle("hidden", !this.busy);
      const textEl = view.busy.querySelector("span");
      if (textEl) textEl.textContent = label;
    }
  }

  invalidateDepth() {
    this.depthRevision++;
    this.depthB64 = "";
    this.depthImg = null;
    this.depthPreview = null;
    this.depthAssets = null; this.depthSourceImg = null; this.depthMaskImg = null;
    this.depthForeground = null; this.depthCanvas = null; this.depthOutputDirty = false;
    this.depthPreparation = null;
    setWidgetValue(this.node, "depth_cache", "");
  }

  depthCacheKey() {
    return JSON.stringify([this.imgFile, this.depthModel, this.depthCkpt, this.rmbgModel]);
  }

  buildDepthForeground() {
    if (!this.depthSourceImg || !this.depthMaskImg) { this.depthForeground = null; return; }
    const mask = document.createElement("canvas");
    mask.width = this.depthSourceImg.naturalWidth; mask.height = this.depthSourceImg.naturalHeight;
    const ctx = mask.getContext("2d");
    ctx.drawImage(this.depthMaskImg, 0, 0, mask.width, mask.height);
    // Persist a small grayscale mask at the map resolution, independent of upload files.
    this.depthAssets.mask = mask.toDataURL("image/png").split(",")[1];
    const pixels = ctx.getImageData(0, 0, mask.width, mask.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      pixels.data[i + 3] = pixels.data[i];
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    const foreground = document.createElement("canvas");
    foreground.width = mask.width; foreground.height = mask.height;
    const fg = foreground.getContext("2d");
    fg.drawImage(this.depthSourceImg, 0, 0);
    fg.globalCompositeOperation = "destination-in";
    fg.drawImage(mask, 0, 0);
    this.depthForeground = foreground;
  }

  updateDepthImage() {
    if (!this.depthSourceImg || (this.removeDepthBg && !this.depthForeground)) return false;
    const canvas = this.depthCanvas ||= document.createElement("canvas");
    const width = this.depthSourceImg.naturalWidth, height = this.depthSourceImg.naturalHeight;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.globalAlpha = 1; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = this.removeDepthBg ? this.backgroundOpacity : 1;
    ctx.drawImage(this.depthSourceImg, 0, 0);
    ctx.globalAlpha = 1;
    if (this.removeDepthBg) ctx.drawImage(this.depthForeground, 0, 0);
    this.depthImg = canvas;
    this.depthPreview = null;
    this.depthOutputDirty = true;
    return true;
  }

  commitDepth() {
    if (!this.depthOutputDirty || !this.depthCanvas) return;
    this.depthB64 = this.depthCanvas.toDataURL("image/png").split(",")[1];
    this.depthOutputDirty = false;
    setWidgetValue(this.node, "depth_cache", this.depthB64);
  }

  depthPreviewImage() {
    if (!this.depthImg) return null;
    if (this.depthPreview?.source === this.depthImg) return this.depthPreview.canvas;
    const canvas = document.createElement("canvas");
    canvas.width = this.depthImg.naturalWidth || this.depthImg.width;
    canvas.height = this.depthImg.naturalHeight || this.depthImg.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(this.depthImg, 0, 0);
    // Like FaceSwap, grayscale controls the green overlay's alpha. Depth PNGs
    // have an opaque black background: drawing it as color dims the reference.
    // Convert only this cached preview; generation keeps the original depth map.
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      pixels.data[i + 3] = Math.round(pixels.data[i] * pixels.data[i + 3] / 255);
      pixels.data[i] = 127; pixels.data[i + 1] = 201; pixels.data[i + 2] = 138;
    }
    ctx.putImageData(pixels, 0, 0);
    this.depthPreview = { source: this.depthImg, canvas };
    return canvas;
  }

  /* ---- image flow ---- */
  async selectControlMode(mode) {
    if (!["depth", "skeleton"].includes(mode) || this.layers[mode].v) return;
    this.markDirty();
    this.layers.depth.v = mode === "depth";
    this.layers.skeleton.v = mode === "skeleton";
    // Both inspectors commit the same state before preprocessing can finish.
    this.updateLayersUI(); this.commitLayers(); this.renderAll();
    if (mode === "depth" && !this.depthB64) await this.toggleDepth(true);
    if (mode === "skeleton" && !(this.pose.people || []).length) await this.estimate(true);
  }

  async onFile(file) {
    const busyToken = this.beginBusy("Loading image…");
    try {
      const fd = new FormData(); fd.append("image", file, file.name);
      const r = await api.fetchApi("/multinode_control_editor/upload", { method: "POST", body: fd });
      if (!r.ok) throw new Error(`upload ${r.status}`);
      const j = await r.json();
      this.imgFile = j.filename; this.imgSha = j.sha1;
      setWidgetValue(this.node, "image_file", this.imgFile);
      await this.loadImageEl();
      // Replace image-dependent data, keeping the selected mode and layer settings.
      ++this.estimateRevision;
      this.pose = emptyPose(this.imgEl?.naturalWidth || 512, this.imgEl?.naturalHeight || 512);
      this.groups = [];
      this.commitPose();
      this.invalidateDepth();
      this.commitLayers();
      this.updateLayersUI();
      if (this.layers.depth.v) await this.toggleDepth(true);
      else if (this.layers.skeleton.v) await this.estimate(true, true);
    } catch (err) { console.error("[Multinode ControlEditor]", err); throw err; }
    finally { this.endBusy(busyToken); }
  }

  async loadImageEl() {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (this.disposed) { resolve(); return; }
        this.imgEl = img;
        // Pin pose canvas to image dims so fit math is always consistent.
        this.pose.canvas_width = img.naturalWidth;
        this.pose.canvas_height = img.naturalHeight;
        this.updateLayersUI(); this.renderAll(); resolve();
      };
      img.onerror = () => reject(new Error("image decode failed"));
      img.src = api.apiURL(`/view?filename=${encodeURIComponent(this.imgFile)}&subfolder=multinode_control_editor&type=input&t=${Date.now()}`);
    });
  }

  async estimate(_replace, propagateError = false) {
    if (!this.imgFile) return;
    const revision = ++this.estimateRevision;
    const busyToken = this.beginBusy("Calculating pose…");
    try {
      const body = {
        filename: this.imgFile,
        detect_body: this.detectBody, detect_hand: this.detectHand, detect_face: this.detectFace,
        resolution: this.resolution, max_persons: this.maxPersons,
        pose_estimator: this.poseEstimator,
      };
      const r = await api.fetchApi("/multinode_control_editor/estimate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `estimate ${r.status}`);
      // A user can flip hand + face quickly. Ignore an older response if a
      // newer request with the latest toggle state is already in flight.
      if (revision !== this.estimateRevision) return;
      const poses = Array.isArray(j.pose) ? j.pose[0] : j.pose;
      this.pose = poses && typeof poses === "object" ? poses : emptyPose(this.imgEl?.naturalWidth || 512, this.imgEl?.naturalHeight || 512);
      this.pose.canvas_width = this.imgEl?.naturalWidth || this.pose.canvas_width || 512;
      this.pose.canvas_height = this.imgEl?.naturalHeight || this.pose.canvas_height || 512;
      this.rebuildGroups();
      this.commitPose();
    } catch (err) {
      if (revision === this.estimateRevision) console.error("[RMS PoseEditor]", err);
      if (propagateError) throw err;
    } finally {
      this.endBusy(busyToken);
      this.updateLayersUI(); this.renderAll();
    }
  }

  async toggleDepth(forceOn) {
    if (!this.imgFile) return;
    if (!forceOn && this.depthB64) {
      this.invalidateDepth();
      this.updateLayersUI(); this.renderAll(); return;
    }
    const key = this.depthCacheKey();
    if (this.depthAssets && this.depthAssets.key !== key) this.invalidateDepth();
    if (this.updateDepthImage()) { this.commitLayers(); this.renderAll(); return; }
    if (this.depthPreparation) return this.depthPreparation;
    const revision = ++this.depthRevision;
    const assets = this.depthAssets ||= { version: 1, key, source: "", mask: "" };
    const current = () => !this.disposed && revision === this.depthRevision && key === this.depthCacheKey();
    const busyToken = this.beginBusy(this.removeDepthBg ? "Removing background…" : "Calculating depth…");
    this.depthB64 = ""; setWidgetValue(this.node, "depth_cache", "");
    const preparation = (async () => {
      try {
        let source = this.depthSourceImg, mask = this.depthMaskImg;
        do {
          if (this.removeDepthBg && !mask) {
            this.setBusyLabel(busyToken, "Removing background…");
            const r = await api.fetchApi("/multinode_control_editor/rmbg", { method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ filename: this.imgFile, model: this.rmbgModel, resolution: 1024, background_opacity: 0 }) });
            const j = await r.json();
            if (!r.ok || !j.mask_filename) throw new Error(j.error || "Background removal returned no mask");
            mask = await loadDepthImage(api.apiURL(`/view?filename=${encodeURIComponent(j.mask_filename)}&subfolder=multinode_control_editor&type=input`));
            if (!current()) return;
          }
          if (!source) {
            this.setBusyLabel(busyToken, "Calculating depth…");
            const r = await api.fetchApi("/multinode_control_editor/depth", { method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ filename: this.imgFile, model: this.depthModel, ckpt: this.depthCkpt, resolution: 512 }) });
            const j = await r.json();
            if (!r.ok || !j.depth_b64) throw new Error(j.error || "Depth preprocessing returned no image");
            source = await loadDepthImage(`data:image/png;base64,${j.depth_b64}`);
            if (!current()) return;
            assets.source = j.depth_b64;
          }
        } while (this.removeDepthBg && !mask);
        if (!current()) return;
        this.depthSourceImg = source; this.depthMaskImg = mask;
        this.buildDepthForeground();
        this.updateDepthImage(); this.commitLayers(); this.updateLayersUI();
      } catch (err) {
        if (current()) console.error("[RMS PoseEditor]", err);
      } finally { this.endBusy(busyToken); this.renderAll(); }
    })();
    this.depthPreparation = preparation;
    try { await preparation; }
    finally { if (this.depthPreparation === preparation) this.depthPreparation = null; }
  }

  async recompute() {
    if (!this.imgFile) return;
    if (this.layers.depth.v) {
      this.invalidateDepth();
      await this.toggleDepth(true);
    }
    if (this.layers.skeleton.v) await this.estimate(true);
  }

  applyDetectionFlags() {
    for (const person of (this.pose.people || [])) {
      if (!this.detectBody) person.pose_keypoints_2d = [];
      if (!this.detectHand) {
        person.hand_left_keypoints_2d = [];
        person.hand_right_keypoints_2d = [];
      }
      if (!this.detectFace) person.face_keypoints_2d = [];
    }
    this.selection = null;
    this.hover = null;
    this.drag = null;
    this.rebuildGroups();
    this.commitPose();
    this.renderAll();
  }

  handleReset() {
    if (!this.imgFile) { this.pose = emptyPose(); this.groups = []; this.commitPose(); this.renderAll(); return; }
    this.recompute();
  }

  rebuildGroups() {
    this.groups = (this.pose.people || []).map((p) => {
      const grp = {};
      const face = flatToPoints(p.face_keypoints_2d);
      const body = flatToPoints(p.pose_keypoints_2d);
      const hl = flatToPoints(p.hand_left_keypoints_2d);
      const hr = flatToPoints(p.hand_right_keypoints_2d);
      const head = buildHeadGroup(face, body);
      if (head) grp.face = head;
      if (hl.length) grp.hand_left = buildGroupState(hl);
      if (hr.length) grp.hand_right = buildGroupState(hr);
      return grp;
    });
    this.ensureRotateSelection();
  }

  queuePoseFrame() {
    if (this.disposed || this.poseFrame) return;
    this.poseFrame = requestAnimationFrame(() => {
      this.poseFrame = 0;
      if (this.disposed) return;
      this.commitPose();
      this.renderAll();
    });
  }

  commitPose() {
    if (this.poseFrame) cancelAnimationFrame(this.poseFrame);
    this.poseFrame = 0;
    const serializable = deepCopyPose(this.pose);
    for (let i = 0; i < (serializable.people || []).length; i++) {
      const p = serializable.people[i]; const g = this.groups[i] || {};
      if (g.face) {
        const head = splitHeadGroup(g.face);
        p.face_keypoints_2d = pointsToFlat(head.face);
        for (const [index, point] of head.body) setFlatPoint(p.pose_keypoints_2d, index, point);
      }
      if (g.hand_left) p.hand_left_keypoints_2d = pointsToFlat(applyGroup(g.hand_left));
      if (g.hand_right) p.hand_right_keypoints_2d = pointsToFlat(applyGroup(g.hand_right));
    }
    setWidgetValue(this.node, "pose_json", JSON.stringify(serializable));
  }

  jointPoints(personIdx, kind) {
    const person = this.pose.people?.[personIdx];
    if (!person) return [];
    const groups = this.groups[personIdx] || {};
    if (kind === "face" && groups.face) return splitHeadGroup(groups.face).face;
    if ((kind === "hand_left" || kind === "hand_right") && groups[kind]) return applyGroup(groups[kind]);
    const points = flatToPoints(person[JOINT_FIELDS[kind]]);
    if (kind === "body" && groups.face) {
      for (const [index, point] of splitHeadGroup(groups.face).body) points[index] = point;
    }
    return points;
  }

  jointColor(ref) {
    if (ref.kind === "body") return KP_RGB[ref.pointIdx] || [255, 255, 255];
    if (ref.kind.startsWith("hand_")) return HAND_RGB[ref.pointIdx] || [255, 255, 255];
    if (ref.kind === "extra") {
      const edge = (this.pose.extra_edges || []).find(e => sameHit(e.a, ref) || sameHit(e.b, ref));
      if (edge) return edge.color;
    }
    return [255, 255, 255];
  }

  visiblePosePoints() {
    const people = (this.pose.people || []).map((_, pi) => Object.fromEntries(
      Object.keys(JOINT_FIELDS).map(kind => [kind, this.jointPoints(pi, kind)])
    ));
    const connected = people.map(() => Object.fromEntries(Object.keys(JOINT_FIELDS).map(kind => [kind, new Set()])));
    const connect = (a, b) => {
      if (!a || !b || sameHit(a, b)) return;
      const p = people[a.personIdx]?.[a.kind]?.[a.pointIdx];
      const q = people[b.personIdx]?.[b.kind]?.[b.pointIdx];
      if (!p || !q || ![...p, ...q].every(Number.isFinite)) return;
      connected[a.personIdx][a.kind].add(a.pointIdx);
      connected[b.personIdx][b.kind].add(b.pointIdx);
    };
    people.forEach((person, personIdx) => {
      for (const kind of ["body", "hand_left", "hand_right"]) {
        for (const [a, b] of kind === "body" ? LIMB_SEQ : HAND_EDGES) {
          connect({ personIdx, kind, pointIdx: a }, { personIdx, kind, pointIdx: b });
        }
      }
    });
    for (const edge of this.pose.extra_edges || []) connect(edge?.a, edge?.b);
    // Face landmarks intentionally form a dotted contour. Keep the stored pose intact.
    return people.map((person, pi) => Object.fromEntries(Object.entries(person).map(([kind, points]) => [
      kind, kind === "face" ? points : points.map((p, i) => connected[pi][kind].has(i) ? p : null),
    ])));
  }

  pickJointAtCanvas(x, y, info) {
    const t = this.fitTransform(info);
    const people = this.visiblePosePoints();
    let hit = null, distance = 14;
    for (let personIdx = 0; personIdx < people.length; personIdx++) {
      for (const kind of Object.keys(JOINT_FIELDS)) {
        const points = people[personIdx][kind];
        for (let pointIdx = 0; pointIdx < points.length; pointIdx++) {
          const p = points[pointIdx]; if (!p) continue;
          const d = Math.hypot(t.dx + p[0] * t.s - x, t.dy + p[1] * t.s - y);
          if (d < distance) { distance = d; hit = { personIdx, kind, pointIdx }; }
        }
      }
    }
    return hit;
  }

  connectJoints(source, target, point) {
    if (sameHit(source, target)) return false;
    const edges = this.pose.extra_edges || [];
    if (target) {
      if (source.personIdx === target.personIdx && source.kind === target.kind) {
        const standard = source.kind === "body" ? LIMB_SEQ : source.kind.startsWith("hand_") ? HAND_EDGES : [];
        if (standard.some(([a,b]) => (a === source.pointIdx && b === target.pointIdx) || (b === source.pointIdx && a === target.pointIdx))) return false;
      }
      if (edges.some(e => (sameHit(e.a, source) && sameHit(e.b, target)) || (sameHit(e.b, source) && sameHit(e.a, target)))) return false;
    }
    const color = [...this.jointColor(source)];
    if (!target) {
      const person = this.pose.people[source.personIdx];
      const points = this.jointPoints(source.personIdx, "extra");
      target = { personIdx: source.personIdx, kind: "extra", pointIdx: points.length };
      points.push(point);
      person.extra_keypoints_2d = pointsToFlat(points);
    }
    edges.push({ a: { ...source }, b: { ...target }, color });
    this.pose.extra_edges = edges;
    this.selection = target;
    this.markDirty();
    this.commitPose();
    return true;
  }

  cancelConnection() {
    if (this.drag?.type !== "connect") return false;
    const { view, pointerId } = this.drag;
    this.drag = null;
    view.canvasInfo.el.releasePointerCapture?.(pointerId);
    this.renderAll();
    return true;
  }

  /* ---- canvas / render — re-measure every frame, no inline css size ---- */

  fitCanvas(info) {
    // Re-measure parent on every call. We intentionally avoid setting
    // canvas.style.width/height — CSS `width:100%; height:100%` keeps the
    // canvas displayed at parent size at all times. We only sync the backing
    // buffer (canvas.width / canvas.height) so the bitmap matches the screen.
    const parent = info.el.parentElement; if (!parent) return false;
    // clientWidth/clientHeight are layout pixels and are not polluted by the
    // graph's CSS zoom transform. getBoundingClientRect() caused onExecuted to
    // replace the backing bitmap with a low-resolution, zoom-scaled version.
    const cssW = parent.clientWidth;
    const cssH = parent.clientHeight;
    if (cssW < 4 || cssH < 4) return false;
    const dpr = window.devicePixelRatio || 1;
    const wPx = Math.max(1, Math.round(cssW * dpr));
    const hPx = Math.max(1, Math.round(cssH * dpr));
    if (info.el.width !== wPx) info.el.width = wPx;
    if (info.el.height !== hPx) info.el.height = hPx;
    info.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    info.cssW = cssW; info.cssH = cssH;
    return true;
  }

  renderAll() { for (const v of this.views) this.renderOne(v.canvasInfo); }

  fit() {
    for (const view of this.views) Object.assign(view.canvasInfo.zoom, { scale: 1, x: 0, y: 0 });
    this.renderAll();
  }

  compositeDataURL(preview = false) {
    const [width, height] = this.poseSize();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext("2d");
    for (const key of (preview ? PREVIEW_RENDER_ORDER : RENDER_ORDER)) {
      const cfg = this.layers[key];
      if (!cfg?.v && !(preview && key === "image")) continue;
      ctx.save();
      ctx.globalAlpha = cfg.a;
      if (key === "depth" && this.depthImg) {
        if (this.layers.depth.blur) ctx.filter = `blur(${this.layers.depth.blur}px)`;
        ctx.drawImage(preview ? this.depthPreviewImage() : this.depthImg, 0, 0, canvas.width, canvas.height);
      }
      else if (key === "image" && this.imgEl) ctx.drawImage(this.imgEl, 0, 0, canvas.width, canvas.height);
      else if (key === "skeleton") this.drawPose(ctx);
      ctx.restore();
    }
    return canvas.toDataURL("image/png");
  }

  poseSize() {
    if (this.imgEl) return [this.imgEl.naturalWidth, this.imgEl.naturalHeight];
    return [this.pose.canvas_width || 512, this.pose.canvas_height || 512];
  }

  fitTransform(info) {
    const [pw, ph] = this.poseSize();
    const sw = info.cssW || 1, sh = info.cssH || 1;
    const baseScale = Math.min(sw / pw, sh / ph);
    const zoom = info.zoom || { scale: 1, x: 0, y: 0 };
    const s = baseScale * zoom.scale;
    return {
      s,
      dx: ((sw - pw * baseScale) / 2) * zoom.scale + zoom.x,
      dy: ((sh - ph * baseScale) / 2) * zoom.scale + zoom.y,
      pw, ph,
    };
  }

  renderOne(info) {
    if (this.disposed || !info?.ctx) return;
    // Each view already has a ResizeObserver. It resumes rendering when a
    // hidden/detached stage gets a size; polling here leaks RAF chains on close.
    if (!this.fitCanvas(info)) return;
    const ctx = info.ctx;
    ctx.clearRect(0, 0, info.cssW, info.cssH);
    const { s, dx, dy, pw, ph } = this.fitTransform(info);

    for (const k of PREVIEW_RENDER_ORDER) {
      const cfg = this.layers[k]; if (k !== "image" && !cfg.v) continue;
      ctx.save();
      ctx.globalAlpha = cfg.a;
      if (k === "depth" && this.depthImg) {
        if (this.layers.depth.blur) ctx.filter = `blur(${this.layers.depth.blur * s}px)`;
        ctx.drawImage(this.depthPreviewImage(), dx, dy, pw * s, ph * s);
      }
      else if (k === "image" && this.imgEl) ctx.drawImage(this.imgEl, dx, dy, pw * s, ph * s);
      else if (k === "skeleton") {
        ctx.translate(dx, dy); ctx.scale(s, s);
        this.drawPose(ctx);
      }
      ctx.restore();
    }
    if (info.interactive && this.layers.skeleton.v) {
      this.drawGroupMarkers(ctx, info);
      this.drawHoverHalo(ctx, info);
      this.drawGizmo(ctx, info);
      this.drawConnectionPreview(ctx, info);
    }
  }

  drawPose(ctx) {
    const people = this.visiblePosePoints();
    for (const edge of this.pose.extra_edges || []) {
      const a = people[edge?.a?.personIdx]?.[edge?.a?.kind]?.[edge?.a?.pointIdx];
      const b = people[edge?.b?.personIdx]?.[edge?.b?.kind]?.[edge?.b?.pointIdx];
      if (!a || !b) continue;
      ctx.strokeStyle = rgbS(edge.color, 0.6, 0.95);
      ctx.lineWidth = 13; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    }
    for (let pi = 0; pi < people.length; pi++) {
      const person = people[pi];
      person.extra.forEach((point, pointIdx) => {
        if (!point) return;
        ctx.fillStyle = rgbS(this.jointColor({ personIdx: pi, kind: "extra", pointIdx }));
        ctx.beginPath(); ctx.arc(...point, 7, 0, Math.PI * 2); ctx.fill();
      });
      drawBody(ctx, person.body);
      drawFace(ctx, person.face);
      drawHand(ctx, person.hand_left);
      drawHand(ctx, person.hand_right);
    }
  }

  drawConnectionPreview(ctx, info) {
    const drag = this.drag;
    if (drag?.type !== "connect") return;
    const a = this.jointPoints(drag.source.personIdx, drag.source.kind)[drag.source.pointIdx];
    const b = drag.target ? this.jointPoints(drag.target.personIdx, drag.target.kind)[drag.target.pointIdx] : drag.point;
    if (!a || !b) return;
    const t = this.fitTransform(info);
    ctx.save();
    ctx.strokeStyle = getComputedStyle(info.el).getPropertyValue("--acc").trim() || "#aed973";
    ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(t.dx + a[0] * t.s, t.dy + a[1] * t.s);
    ctx.lineTo(t.dx + b[0] * t.s, t.dy + b[1] * t.s); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(t.dx + b[0] * t.s, t.dy + b[1] * t.s, drag.target ? 11 : 6, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  drawGroupMarkers(ctx, info) {
    if (this.tool === "rotate") return;
    const t = this.fitTransform(info);
    ctx.save();
    for (let pi = 0; pi < this.groups.length; pi++) {
      const g = this.groups[pi]; if (!g) continue;
      for (const k of ["face", "hand_left", "hand_right"]) {
        const grp = g[k]; if (!grp) continue;
        const hovered = this.hover?.kind === k && this.hover.personIdx === pi;
        const dragged = this.drag?.group === grp;
        if (!hovered && !dragged) continue;
        const cx = t.dx + grp.cx * t.s, cy = t.dy + grp.cy * t.s;
        const selected = this.selection && this.selection.kind === k && this.selection.personIdx === pi;
        ctx.lineWidth = selected ? 2.5 : 1.5;
        ctx.strokeStyle = selected ? "rgba(224,226,230,1)" : "rgba(224,226,230,0.8)";
        ctx.fillStyle = selected ? "rgba(224,226,230,0.9)" : "rgba(20,21,24,0.55)";
        ctx.beginPath(); ctx.arc(cx, cy, GROUP_MARKER_RADIUS, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawHoverHalo(ctx, info) {
    const h = this.hover; if (!h || this.drag) return;
    const t = this.fitTransform(info);
    let cx, cy, r;
    if (h.pointIdx != null) {
      const body = this.jointPoints(h.personIdx, h.kind);
      const p = body[h.pointIdx]; if (!p) return;
      cx = t.dx + p[0] * t.s; cy = t.dy + p[1] * t.s; r = 14;
    } else if (h.kind === "face" || h.kind === "hand_left" || h.kind === "hand_right") {
      const grp = this.groups[h.personIdx]?.[h.kind]; if (!grp) return;
      cx = t.dx + grp.cx * t.s; cy = t.dy + grp.cy * t.s; r = GROUP_MARKER_RADIUS + 6;
    } else return;
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // 3ds-Max-style gizmo around the selected (or hovered) group marker.
  // Rotate mode: X/Z are squashed rings, Y is the outer planar ring.
  drawGizmo(ctx, info) {
    const target = this.visibleGizmoSelection();
    if (!target) return;
    const grp = this.groups[target.personIdx]?.[target.kind]; if (!grp) return;
    const t = this.fitTransform(info);
    const cx = t.dx + grp.cx * t.s, cy = t.dy + grp.cy * t.s;
    const gizmoScale = Math.max(1, info.zoom?.scale || 1);
    ctx.save();
    const hot = this.drag?.axis || this.hover?.axis;
    if (this.tool === "rotate") {
      const drawRing = (axis, draw) => {
        const active = hot === axis;
        ctx.strokeStyle = active ? "#ffffff" : AXIS_COLORS[axis];
        ctx.lineWidth = active ? 4.5 : 2.5;
        ctx.shadowColor = active ? "#ffffff" : "transparent";
        ctx.shadowBlur = active ? 14 : 0;
        ctx.globalAlpha = active ? 1 : 0.82;
        ctx.beginPath();
        draw(active ? 2 : 0);
        ctx.stroke();
      };
      drawRing("x", (grow) => ctx.ellipse(cx, cy, GIZMO_RADIUS * gizmoScale + grow, GIZMO_THIN * gizmoScale + grow, 0, 0, Math.PI * 2));
      drawRing("y", (grow) => ctx.arc(cx, cy, GIZMO_PLANAR_RADIUS * gizmoScale + grow, 0, Math.PI * 2));
      drawRing("z", (grow) => ctx.ellipse(cx, cy, GIZMO_THIN * gizmoScale + grow, GIZMO_RADIUS * gizmoScale + grow, 0, 0, Math.PI * 2));
    } else {
      const a = GIZMO_RADIUS * gizmoScale;
      const startOff = (GROUP_MARKER_RADIUS + 6) * gizmoScale;
      this._drawAxisArrow(ctx, cx + startOff, cy, cx + a, cy, AXIS_COLORS.x, hot === "x", gizmoScale);
      this._drawAxisArrow(ctx, cx, cy + startOff, cx, cy + a, AXIS_COLORS.y, hot === "y", gizmoScale);
      // Z = diagonal scale arrow
      const dx = startOff * 0.72, dy = -startOff * 0.72;
      const ex = a * 0.78, ey = -a * 0.78;
      this._drawAxisArrow(ctx, cx + dx, cy + dy, cx + ex, cy + ey, AXIS_COLORS.z, hot === "z", gizmoScale);
    }
    ctx.restore();
  }

  _drawAxisArrow(ctx, x1, y1, x2, y2, color, active, gizmoScale) {
    if (active) {
      const length = Math.hypot(x2 - x1, y2 - y1) || 1;
      x2 += (x2 - x1) * 2 / length;
      y2 += (y2 - y1) * 2 / length;
    }
    ctx.strokeStyle = active ? "#ffffff" : color;
    ctx.fillStyle = active ? "#ffffff" : color;
    ctx.lineWidth = active ? 4.5 : 2.5; ctx.lineCap = "round";
    ctx.shadowColor = active ? "#ffffff" : "transparent";
    ctx.shadowBlur = active ? 14 : 0;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const ah = 7 * gizmoScale + (active ? 2 : 0);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - ah * Math.cos(angle - Math.PI / 6), y2 - ah * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - ah * Math.cos(angle + Math.PI / 6), y2 - ah * Math.sin(angle + Math.PI / 6));
    ctx.closePath(); ctx.fill();
  }

  activeGroupSelection() {
    if (this.hover?.kind === "handle" && this.hover.target) return this.hover.target;
    if (this.hover && (this.hover.kind === "face" || this.hover.kind === "hand_left" || this.hover.kind === "hand_right")) return this.hover;
    if (this.selection && this.selection.kind !== "body") return this.selection;
    return null;
  }

  visibleGizmoSelection() {
    if (this.drag?.type !== "pan" && this.drag?.group && this.selection?.kind !== "body") return this.selection;
    if (this.hover?.kind === "handle" && this.hover.target) return this.hover.target;
    if (this.hover && (this.hover.kind === "face" || this.hover.kind === "hand_left" || this.hover.kind === "hand_right")) return this.hover;
    return null;
  }

  /* ---- pointer (interactive views only) ---- */

  bindCanvasPointer(view) {
    const info = view.canvasInfo;
    const cv = info.el;
    const swallow = (e) => e.stopPropagation();
    cv.addEventListener("pointerdown", (e) => {
      swallow(e);
      view.root.focus({ preventScroll: true });
      if (e.button === 1) {
        e.preventDefault();
        const point = eventToCanvasPoint(e, info);
        if (!point || !this.imgEl) return;
        this.drag = {
          view,
          type: "pan",
          startX: point.x,
          startY: point.y,
          startZoomX: info.zoom.x,
          startZoomY: info.zoom.y,
        };
        this.hover = null;
        cv.setPointerCapture?.(e.pointerId);
        this.renderOne(info);
        return;
      }
      if (e.button !== 0 || !this.imgEl || !this.layers.skeleton.v) return;
      this.onPointerDown(e, view);
    });
    cv.addEventListener("pointermove", (e) => { swallow(e); this.onPointerMove(e, view); });
    cv.addEventListener("pointerup",   (e) => { swallow(e); this.onPointerUp(e, view); });
    cv.addEventListener("pointercancel", (e) => { swallow(e); this.onPointerUp(e, view); });
    cv.addEventListener("lostpointercapture", () => this.cancelConnection());
    cv.addEventListener("pointerleave", () => { if (!this.drag) { this.hover = null; this.renderAll(); } });
    cv.addEventListener("mousedown", swallow);
    cv.addEventListener("auxclick", (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
    });
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const point = eventToCanvasPoint(e, info);
      if (!point) return;
      const zoom = info.zoom;
      const oldScale = zoom.scale;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? info.cssH : 1;
      const nextScale = Math.max(0.03, Math.min(8, oldScale * Math.exp(-e.deltaY * unit * 0.0015)));
      const ratio = nextScale / oldScale;
      const px = point.x;
      const py = point.y;
      zoom.x = px - (px - zoom.x) * ratio;
      zoom.y = py - (py - zoom.y) * ratio;
      zoom.scale = nextScale;
      this.renderOne(info);
    }, { passive: false });
  }

  // Gizmo hit-test: distance to ellipse / arrow segment.
  pickGizmoAxis(x, y, cx, cy, gizmoScale) {
    if (this.tool === "rotate") {
      const lx = x - cx, ly = y - cy;
      if (Math.hypot(lx, ly) < GROUP_MARKER_RADIUS + ELLIPSE_TOL + 2) return null;
      const tests = [
        { axis: "x", rx: GIZMO_RADIUS * gizmoScale, ry: GIZMO_THIN * gizmoScale },
        { axis: "y", rx: GIZMO_PLANAR_RADIUS * gizmoScale, ry: GIZMO_PLANAR_RADIUS * gizmoScale },
        { axis: "z", rx: GIZMO_THIN * gizmoScale, ry: GIZMO_RADIUS * gizmoScale },
      ];
      let best = null;
      for (const t of tests) {
        // distance from ellipse perimeter along the radial ray
        const k = Math.hypot(lx / t.rx, ly / t.ry);
        if (k < 0.3) continue;
        const px = lx / k, py = ly / k;
        const d = Math.hypot(lx - px, ly - py);
        if (d > ELLIPSE_TOL) continue;
        if (!best || d < best.distance || (t.axis === "z" && d === best.distance)) {
          best = { axis: t.axis, distance: d };
        }
      }
      return best?.axis || null;
    }
    // Move mode: arrows
    const a = GIZMO_RADIUS * gizmoScale, startOff = (GROUP_MARKER_RADIUS + 6) * gizmoScale;
    const segs = [
      { axis: "x", x1: cx + startOff, y1: cy, x2: cx + a, y2: cy },
      { axis: "y", x1: cx, y1: cy + startOff, x2: cx, y2: cy + a },
      { axis: "z",
        x1: cx + startOff * 0.72, y1: cy - startOff * 0.72,
        x2: cx + a * 0.78,        y2: cy - a * 0.78 },
    ];
    let best = null, bestD = ARROW_HIT_TOL;
    for (const s of segs) {
      const d = pointSegmentDist(x, y, s.x1, s.y1, s.x2, s.y2);
      if (d <= bestD) { bestD = d; best = s.axis; }
    }
    return best;
  }

  pickAtCanvas(x, y, info, includeGizmo = true) {
    if (!info.cssW || !info.cssH) return null;
    const t = this.fitTransform(info);
    const people = this.visiblePosePoints();
    const gizmoScale = Math.max(1, info.zoom?.scale || 1);
    // 1) gizmo (when a group is selected — or for hover preview, when hovering a group)
    if (includeGizmo) {
      const target = this.activeGroupSelection();
      if (target) {
        const grp = this.groups[target.personIdx]?.[target.kind];
        if (grp) {
          const cx = t.dx + grp.cx * t.s, cy = t.dy + grp.cy * t.s;
          const axis = this.pickGizmoAxis(x, y, cx, cy, gizmoScale);
          if (axis) return { kind: "handle", axis, target };
        }
      }
    }
    // 2) group points
    let bestG = null, bestGD = Infinity;
    for (let pi = 0; pi < this.groups.length; pi++) {
      const g = this.groups[pi]; if (!g) continue;
      for (const k of ["face", "hand_left", "hand_right"]) {
        const grp = g[k]; if (!grp) continue;
        const person = people[pi];
        const points = k === "face" ? [...person.face, ...HEAD_BODY_INDICES.map(i => person.body[i])] : person[k];
        if (!points.some(Boolean)) continue;
        const cx = t.dx + grp.cx * t.s, cy = t.dy + grp.cy * t.s;
        let d = Math.hypot(cx - x, cy - y);
        for (const point of points) {
          if (!point) continue;
          const px = t.dx + point[0] * t.s, py = t.dy + point[1] * t.s;
          d = Math.min(d, Math.hypot(px - x, py - y));
        }
        if (d <= HIT_RADIUS && d < bestGD) { bestGD = d; bestG = { kind: k, personIdx: pi }; }
      }
    }
    if (bestG) return bestG;
    // 3) body keypoints
    let bestB = null, bestBD = HIT_RADIUS;
    for (let pi = 0; pi < (this.pose.people || []).length; pi++) {
      const extras = people[pi].extra;
      for (let i = 0; i < extras.length; i++) {
        const p = extras[i]; if (!p) continue;
        const d = Math.hypot(t.dx + p[0] * t.s - x, t.dy + p[1] * t.s - y);
        if (d <= bestBD) { bestBD = d; bestB = { kind: "extra", personIdx: pi, pointIdx: i }; }
      }
      const body = people[pi].body;
      const headRefs = this.groups[pi]?.face?.bodyRefs || [];
      for (let i = 0; i < body.length; i++) {
        if (headRefs.some((ref) => ref.index === i)) continue;
        const p = body[i]; if (!p) continue;
        const cx = t.dx + p[0] * t.s, cy = t.dy + p[1] * t.s;
        const d = Math.hypot(cx - x, cy - y);
        if (d <= bestBD) { bestBD = d; bestB = { kind: "body", personIdx: pi, pointIdx: i }; }
      }
    }
    return bestB;
  }

  onPointerDown(e, view) {
    if (this.busy) return;
    const info = view.canvasInfo;
    const point = eventToCanvasPoint(e, info);
    if (!point) return;
    const { x, y } = point;
    if (e.shiftKey) {
      const source = this.pickJointAtCanvas(x, y, info);
      if (!source) return;
      this.drag = { type: "connect", view, pointerId: e.pointerId, source, target: source,
        point: this.jointPoints(source.personIdx, source.kind)[source.pointIdx], startX: x, startY: y, moved: false };
      this.hover = source;
      info.el.setPointerCapture?.(e.pointerId);
      this.renderAll();
      return;
    }
    const hit = this.pickAtCanvas(x, y, info);
    if (!hit) {
      if (this.tool !== "rotate") this.selection = null;
      this.drag = null;
      this.renderAll();
      return;
    }

    if (this.tool === "rotate" && hit.kind !== "handle") {
      if (hit.kind !== "body" && hit.kind !== "extra") this.selection = hit;
      this.drag = null;
      this.renderAll();
      return;
    }

    if (hit.kind === "handle") {
      const sel = hit.target || this.selection;
      if (!sel) return;
      const g = this.groups[sel.personIdx][sel.kind];
      if (!g) return;
      this.selection = sel;
      this.drag = {
        view, type: this.tool === "move" ? "translate" : "rotate", axis: hit.axis,
        group: g, personIdx: sel.personIdx, kind: sel.kind, startX: x, startY: y,
        startCx: g.cx, startCy: g.cy, startS: g.s,
        startRx: g.rx, startRy: g.ry, startRz: g.rz,
      };
    } else if (hit.kind === "body" || hit.kind === "extra") {
      this.selection = hit;
      this.drag = { view, type: "body", kind: hit.kind, personIdx: hit.personIdx, pointIdx: hit.pointIdx };
    } else {
      // Group marker
      this.selection = hit;
      const g = this.groups[hit.personIdx][hit.kind];
      if (this.tool === "move") {
        this.drag = { view, type: "translate", axis: "free", group: g, personIdx: hit.personIdx, kind: hit.kind, startX: x, startY: y, startCx: g.cx, startCy: g.cy, startS: g.s, startRx: g.rx, startRy: g.ry, startRz: g.rz };
      }
    }
    info.el.setPointerCapture?.(e.pointerId);
    this.renderAll();
  }

  onPointerMove(e, view) {
    const info = view.canvasInfo;
    const point = eventToCanvasPoint(e, info);
    if (!point) return;
    const { x, y } = point;
    if (this.drag?.type === "connect") {
      if (this.drag.view !== view) return;
      const t = this.fitTransform(info);
      this.drag.point = [(x - t.dx) / t.s, (y - t.dy) / t.s];
      this.drag.target = this.pickJointAtCanvas(x, y, info);
      this.drag.moved ||= Math.hypot(x - this.drag.startX, y - this.drag.startY) > 3;
      this.renderAll();
      return;
    }
    if (this.drag?.type === "pan") {
      const zoom = info.zoom;
      zoom.x = this.drag.startZoomX + x - this.drag.startX;
      zoom.y = this.drag.startZoomY + y - this.drag.startY;
      this.renderOne(info);
      return;
    }
    if (!this.drag) {
      // Hover update
      const hit = e.shiftKey ? this.pickJointAtCanvas(x, y, info) : this.pickAtCanvas(x, y, info);
      const prev = this.hover;
      const changed = !sameHit(prev, hit);
      this.hover = hit;
      if (changed) this.renderAll();
      return;
    }
    const t = this.fitTransform(info);
    if (this.drag.type === "body") {
      this.markDirty();
      const px = (x - t.dx) / t.s, py = (y - t.dy) / t.s;
      const person = this.pose.people[this.drag.personIdx];
      const flat = this.drag.kind === "extra" ? person.extra_keypoints_2d : person.pose_keypoints_2d;
      const step = (flat.length % 3 === 0) ? 3 : 2;
      const idx = this.drag.pointIdx * step;
      flat[idx] = Math.max(0, px); flat[idx + 1] = Math.max(0, py);
      if (step === 3) flat[idx + 2] = 1;
      const handKind = this.drag.kind === "extra" ? null : this.drag.pointIdx === 7 ? "hand_left" : this.drag.pointIdx === 4 ? "hand_right" : null;
      if (handKind) syncHandWrist(person, this.groups[this.drag.personIdx], handKind, true);
      this.queuePoseFrame(); return;
    }
    const g = this.drag.group;
    this.markDirty();
    const dx = (x - this.drag.startX), dy = (y - this.drag.startY);
    if (this.drag.type === "translate") {
      const dxp = dx / t.s, dyp = dy / t.s;
      if (this.drag.axis === "x")        g.cx = this.drag.startCx + dxp;
      else if (this.drag.axis === "y")   g.cy = this.drag.startCy + dyp;
      else if (this.drag.axis === "z") {
        const factor = Math.exp(-dy / 120);
        g.s = Math.max(0.1, Math.min(8, this.drag.startS * factor));
      } else {
        g.cx = this.drag.startCx + dxp;
        g.cy = this.drag.startCy + dyp;
      }
    } else {
      const gizmoScale = Math.max(1, info.zoom?.scale || 1);
      const k = 180 / (Math.PI * GIZMO_PLANAR_RADIUS * gizmoScale);
      if (this.drag.axis === "y") {
        const ccx = t.dx + this.drag.startCx * t.s, ccy = t.dy + this.drag.startCy * t.s;
        const a0 = Math.atan2(this.drag.startY - ccy, this.drag.startX - ccx);
        const a1 = Math.atan2(y - ccy, x - ccx);
        let v = this.drag.startRz + (a1 - a0) * 180 / Math.PI;
        while (v > 180) v -= 360; while (v < -180) v += 360;
        g.rz = v;
      } else if (this.drag.axis === "x") {
        g.ry = (this.drag.startRy + dx * k) % 360;
      } else if (this.drag.axis === "z") {
        g.rx = (this.drag.startRx + dy * k) % 360;
      }
    }
    syncHandWrist(this.pose.people[this.drag.personIdx], this.groups[this.drag.personIdx], this.drag.kind);
    this.queuePoseFrame();
  }

  onPointerUp(e, view) {
    if (this.drag?.type === "connect" && this.drag.view === view) {
      if (e.type !== "pointercancel") {
        this.onPointerMove(e, view);
        const { source, target, point, moved } = this.drag;
        if (moved) this.connectJoints(source, target, point);
      }
      this.cancelConnection();
      return;
    }
    if (this.drag && this.drag.view === view) {
      const wasPan = this.drag.type === "pan";
      this.drag = null;
      if (!wasPan) this.commitPose();
      if (wasPan) this.renderOne(view.canvasInfo);
      else this.renderAll();
    }
    view.canvasInfo.el.releasePointerCapture?.(e.pointerId);
  }

  /* ---- restore ---- */
  async restoreFromWidgets() {
    if (this.disposed) return;
    const pendingImages = [];
    const fname = findWidget(this.node, "image_file")?.value || "";
    const poseJson = findWidget(this.node, "pose_json")?.value || "";
    const layersJson = findWidget(this.node, "layers_json")?.value || "";
    const depth = findWidget(this.node, "depth_cache")?.value || "";
    const skeletonOnly = findWidget(this.node, "skeleton_only")?.value;
    let depthCacheCompatible = true;
    let depthAssets = null;

    // Layer buttons define the output; the old skeleton-only override is no
    // longer exposed because it could contradict the active layer state.
    this.skeletonOnly = false;
    setWidgetValue(this.node, "skeleton_only", false);

    if (layersJson) {
      try {
        const parsed = JSON.parse(layersJson);
        for (const k of LAYER_ORDER) {
          if (!parsed[k]) continue;
          this.layers[k] = {
            v: !!parsed[k].v,
            a: +parsed[k].a || 0,
            ...(k === "depth" ? { blur: snapDepthBlur(parsed[k].blur ?? DEFAULT_LAYERS.depth.blur) } : {}),
          };
        }
        if (parsed._depth && typeof parsed._depth === "object") {
          depthCacheCompatible = Object.prototype.hasOwnProperty.call(parsed._depth, "remove_background");
          this.depthModel = DEPTH_MODELS[parsed._depth.model] ? parsed._depth.model : "depth_anything_3";
          this.depthCkpt = String(parsed._depth.ckpt || this.depthCkpt);
          this.removeDepthBg = parsed._depth.remove_background !== false;
          this.rmbgModel = RMBG_MODELS.includes(parsed._depth.rmbg_model) ? parsed._depth.rmbg_model : "RMBG-2.0";
          this.backgroundOpacity = Math.max(0, Math.min(1, +parsed._depth.background_opacity || 0));
          const cache = parsed._depth.cache;
          const key = JSON.stringify([fname, this.depthModel, this.depthCkpt, this.rmbgModel]);
          if (cache?.version === 1 && cache.key === key && cache.source) depthAssets = cache;
        }
        if (parsed._detect && typeof parsed._detect === "object") {
          this.detectBody = parsed._detect.body !== false;
          this.detectHand = parsed._detect.hand !== false;
          this.detectFace = parsed._detect.face !== false;
        }
        if (parsed._pose && typeof parsed._pose === "object") {
          if (POSE_MODELS[parsed._pose.estimator]) this.poseEstimator = parsed._pose.estimator;
          this.resolution = [512, 768, 1024, 1280].includes(+parsed._pose.resolution) ? +parsed._pose.resolution : this.resolution;
          this.maxPersons = Math.max(1, +parsed._pose.max_persons || this.maxPersons);
        }
      } catch {}
    }
    // Match the workflow boolean: Depth wins in old mixed states; otherwise Pose.
    this.layers.skeleton.v = !this.layers.depth.v;
    const poseSelect = this.root.querySelector('[data-role="pose-model"]');
    if (poseSelect) poseSelect.value = this.poseEstimator;
    const resolutionSelect = this.root.querySelector('[data-role="resolution"]');
    if (resolutionSelect) resolutionSelect.value = String(this.resolution);
    const maxPersonsInput = this.root.querySelector('[data-role="max-persons"]');
    if (maxPersonsInput) maxPersonsInput.value = String(this.maxPersons);
    const rmbgSelect = this.root.querySelector('[data-role="rmbg-model"]');
    if (rmbgSelect) rmbgSelect.value = this.rmbgModel;
    const backgroundOpacity = this.root.querySelector('[data-role="background-opacity"]');
    if (backgroundOpacity) {
      const pct = Math.round(this.backgroundOpacity * 100);
      backgroundOpacity.querySelector("input[type=range]").value = String(pct);
      backgroundOpacity.querySelector(".pe-val").textContent = `${pct}%`;
    }
    this.syncDepthModelUI();
    this.updateLayersUI();
    if (poseJson) {
      try { this.pose = JSON.parse(poseJson); this.rebuildGroups(); } catch {}
    }
    if (depth && depthCacheCompatible) {
      this.depthB64 = depth;
      pendingImages.push(new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
          if (!this.disposed) { this.depthImg = img; this.updateLayersUI(); this.renderAll(); }
          resolve();
        };
        // Keep the saved cache for retry; a bad image must not hang readiness.
        img.onerror = () => resolve();
        img.src = `data:image/png;base64,${depth}`;
      }));
    } else if (depth) {
      this.invalidateDepth();
    }
    if (fname) {
      this.imgFile = fname;
      pendingImages.push(this.loadImageEl().then(() => {
        if (!this.disposed && !depthCacheCompatible && this.layers.depth.v) return this.toggleDepth(true);
      }).catch(() => {}));
    }
    this.renderAll();
    await Promise.all(pendingImages);
    if (depthAssets && !this.disposed) {
      try {
        const source = await loadDepthImage(`data:image/png;base64,${depthAssets.source}`);
        const mask = depthAssets.mask ? await loadDepthImage(`data:image/png;base64,${depthAssets.mask}`) : null;
        if (this.disposed) return;
        this.depthAssets = depthAssets; this.depthSourceImg = source; this.depthMaskImg = mask;
        this.buildDepthForeground();
        if (this.updateDepthImage()) { this.commitDepth(); this.renderAll(); }
      } catch (err) {
        // Keep the legacy/final PNG usable; the next adjustment can rebuild its missing assets.
        console.warn("[RMS PoseEditor] Depth cache could not be restored", err);
      }
    }
  }
}

function sameHit(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (a.personIdx !== b.personIdx) return false;
  if (a.pointIdx !== b.pointIdx) return false;
  if (a.axis !== b.axis) return false;
  if (a.target?.kind !== b.target?.kind) return false;
  if (a.target?.personIdx !== b.target?.personIdx) return false;
  return true;
}

function pointSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  const cx = x1 + t * dx, cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/* ---------------- Multinode bridge ---------------- */

(function installBridge() {
  const bridge = (window.Multinode_Bridge_Internal = window.Multinode_Bridge_Internal || {});
  bridge.openControlEditor = function openControlEditor(container, opts = {}) {
    if (!container) throw new Error("mount: container is required");
    injectStyle();
    const fakeNode = {
      widgets: [
        { name: "image_file", value: opts.imageFile || "" },
        { name: "pose_json", value: opts.poseJson || "" },
        { name: "layers_json", value: opts.layersJson || "" },
        { name: "depth_cache", value: opts.depthCache || "" },
        { name: "skeleton_only", value: opts.skeletonOnly === true },
      ],
      setDirtyCanvas() {},
    };
    const editor = new PoseEditor(fakeNode);
    editor.root.classList.add("is-multinode");
    if (POSE_MODELS[opts.poseEstimator]) editor.poseEstimator = opts.poseEstimator;
    if (DEPTH_MODELS[opts.depthModel]) editor.depthModel = opts.depthModel;
    if (opts.depthCkpt) editor.depthCkpt = String(opts.depthCkpt);
    if (opts.rmbgModel) editor.rmbgModel = String(opts.rmbgModel);
    const layerRow = editor.root.querySelector(':scope > [data-role="layer-row"]');
    const workspace = editor.root.querySelector(':scope > [data-role="workspace"]');
    const side = document.createElement("div"); side.className = "pe-control-side";
    if (layerRow) side.appendChild(layerRow);
    const drawer = editor.root.querySelector('[data-role="drawer"]');
    const drawerInner = drawer?.querySelector(".pe-drawer-inner");
    if (drawerInner) {
      while (drawerInner.firstChild) side.appendChild(drawerInner.firstChild);
    }
    drawer?.remove();
    const toolRow = document.createElement("div");
    toolRow.className = "pe-tool-row";
    toolRow.innerHTML = `<button class="pe-pillbtn is-active" data-tool="move" title="Move (W)">${ICON_MOVE}<span>Move</span></button>
      <button class="pe-pillbtn" data-tool="rotate" title="Rotate (R)">${ICON_ROTATE}<span>Rotate</span></button>`;
    const moveButton = toolRow.querySelector('[data-tool="move"]');
    const rotateButton = toolRow.querySelector('[data-tool="rotate"]');
    side.appendChild(toolRow);
    const body = document.createElement("div"); body.className = "pe-embed-body";
    body.append(side, workspace);
    if (container.closest(".ro-forge")) {
      ensurePhosphorStyles();
      if (!document.getElementById("rms-control-studio-css")) {
        const css = document.createElement("link");
        css.id = "rms-control-studio-css"; css.rel = "stylesheet";
        css.href = new URL("./controlnet_studio.css?build=20261125-compact-tools", import.meta.url).href;
        document.head.append(css);
      }
      editor.root.classList.add("pe-studio");
      editor.studio = true;
      const actionHeader = document.createElement("header");
      actionHeader.className = "pe-studio-header";
      const title = document.createElement("strong"); title.textContent = "Mode";
      actionHeader.append(title);
      const modes = document.createElement("section");
      modes.className = "pe-studio-section pe-studio-modes";
      const save = document.createElement("button");
      save.type = "button"; save.className = "pe-pillbtn pe-studio-save";
      save.textContent = "Save / Close";
      save.title = "Save & close (E)";
      save.setAttribute("aria-keyshortcuts", "E");
      save.addEventListener("click", () => opts.onClose?.());
      const headerActions = document.createElement("div");
      headerActions.className = "pe-header-actions";
      headerActions.append(save);
      actionHeader.append(headerActions);
      const actions = layerRow.querySelector(".pe-control-actions");
      toolRow.append(...actions.children); actions.remove();
      toolRow.querySelector('[data-act="reset"]').remove();
      for (const [selector, iconName, label] of [
        ['[data-tool="move"]', "arrows-out-cardinal", "Move (W)"],
        ['[data-tool="rotate"]', "one-third-rotation-two-tone", "Rotate (R)"],
        ['[data-act="recompute"]', "arrow-clockwise-dashes-settings-24-filled", "Recompute"],
      ]) {
        const button = toolRow.querySelector(selector);
        button.innerHTML = studioIcon(iconName);
        button.setAttribute("aria-label", label);
      }
      const recompute = toolRow.querySelector('[data-act="recompute"]');
      recompute.classList.remove("pe-pillbtn");
      recompute.classList.add("pe-iconbtn", "pe-header-recompute");
      toolRow.dataset.controlMode = "skeleton";
      for (const button of toolRow.querySelectorAll('[data-tool]')) button.dataset.controlMode = "skeleton";
      rotateButton.setAttribute("aria-keyshortcuts", "R");
      headerActions.prepend(recompute);
      layerRow.querySelector('.ro-control-mode-switch').after(toolRow);
      for (const [key, iconName, label] of [["depth", "stack", "Depth"], ["skeleton", "person-arms-spread", "Rig"]]) {
        const button = layerRow.querySelector(`.pe-layer-btn[data-layer="${key}"]`);
        button.id = `pe-layer-${key}-${Math.random().toString(36).slice(2)}`;
        button.innerHTML = `${phosphorIcon(iconName, 18)}<span>${label}</span>`;
      }
      for (const cell of layerRow.querySelectorAll(".pe-slider-cell")) {
        const label = document.createElement("span"); label.className = "pe-slider-label";
        label.textContent = { skeleton: "Skeleton opacity", depth: "Depth opacity", image: "Reference opacity" }[cell.dataset.layer]
          || (cell.dataset.role === "depth-blur" ? "Blur" : "Background");
        label.id = `pe-slider-${Math.random().toString(36).slice(2)}`;
        cell.prepend(label);
        cell.querySelector("input").setAttribute("aria-labelledby", label.id);
      }
      modes.append(layerRow);
      for (const row of [...side.children]) {
        if (row !== toolRow && row !== layerRow) layerRow.append(row);
      }
      const settingsScroll = document.createElement("div");
      settingsScroll.className = "pe-settings-scroll";
      if (opts.inputUploads) settingsScroll.append(opts.inputUploads);
      settingsScroll.append(modes);
      const shortcuts = document.createElement("div");
      shortcuts.className = "pe-shortcuts";
      const shortcutsTitle = document.createElement("strong");
      shortcutsTitle.textContent = "Shortcuts";
      shortcuts.append(shortcutsTitle);
      for (const [prefix, key, description, rigOnly] of [
        ["", "W", "Move", true],
        ["", "R", "Rotate", true],
        ["Shift + ", "LMB", "Потяни от точки: соединить с другой или создать новую в пустом месте.", true],
        ["", "Esc", "Cancel the new connection", true],
        ["", "Z", "Fit the active view"],
        ["Wheel / ", "MMB", "Zoom / pan the view"],
        ["", "E", "Save and close the editor"],
      ]) {
        const row = document.createElement("p");
        if (rigOnly) row.dataset.controlMode = "skeleton";
        const keys = document.createElement("kbd");
        const keyName = document.createElement("span"); keyName.textContent = key;
        keys.append(prefix, keyName);
        const text = document.createElement("span"); text.textContent = description;
        row.append(keys, " — ", text);
        shortcuts.append(row);
      }
      settingsScroll.append(shortcuts);
      side.replaceChildren(actionHeader, settingsScroll);
      body.replaceChildren(workspace, side);
    }
    editor.root.appendChild(body);
    editor.updateLayersUI();
    const mainView = editor.views.find((view) => view.kind === "node");
    if (mainView) mainView._toolBtns = { move: moveButton, rotate: rotateButton };
    moveButton.addEventListener("click", () => editor.setTool("move"));
    rotateButton.addEventListener("click", () => editor.setTool("rotate"));
    const hotkeyHandler = (event) => {
      if (!editor.root.isConnected || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.composedPath?.()[0] || event.target;
      const tag = String(target?.tagName || "").toLowerCase();
      const clipboardProxy = target?.classList?.contains("ro-clipboard-proxy");
      if ((!clipboardProxy && ["input", "select", "textarea"].includes(tag)) || target?.isContentEditable || target?.closest?.('dialog, [role="dialog"]')) return;
      const code = event.code || `Key${String(event.key || "").toUpperCase()}`;
      if (code === "Escape" && editor.cancelConnection()) { /* Cancel the unfinished connection. */ }
      else if (code === "KeyW") editor.setTool("move");
      else if (code === "KeyR") editor.setTool("rotate");
      else if (code === "KeyZ") editor.fit();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", hotkeyHandler, true);
    container.appendChild(editor.root);
    const inheritedAccent = getComputedStyle(container).getPropertyValue("--acc").trim();
    if (inheritedAccent) editor.root.style.setProperty("--acc", inheritedAccent);
    const applyExternalModels = () => {
      if (POSE_MODELS[opts.poseEstimator]) editor.poseEstimator = opts.poseEstimator;
      if (DEPTH_MODELS[opts.depthModel]) editor.depthModel = opts.depthModel;
      if (opts.depthCkpt) editor.depthCkpt = String(opts.depthCkpt);
      if (opts.rmbgModel) editor.rmbgModel = String(opts.rmbgModel);
      editor.syncDepthModelUI();
      editor.commitLayers();
    };
    const ready = new Promise(resolve => setTimeout(resolve, 0)).then(async () => {
      if (editor.disposed) return;
      await editor.restoreFromWidgets();
      if (editor.disposed) return;
      applyExternalModels();
      editor.renderAll();
    });
    const serializeNow = () => {
      editor.commitPose(); editor.commitLayers();
      return {
        image_file: findWidget(fakeNode, "image_file").value,
        pose_json: findWidget(fakeNode, "pose_json").value,
        layers_json: findWidget(fakeNode, "layers_json").value,
        depth_cache: findWidget(fakeNode, "depth_cache").value,
        skeleton_only: findWidget(fakeNode, "skeleton_only").value,
      };
    };
    const save = async () => {
      await editor.waitForIdle();
      if (editor.disposed) return null;
      editor.renderAll();
      const data = serializeNow();
      const preview = editor.compositeDataURL(true);
      await opts.onSave?.(data, preview, { dirty: editor.dirty });
      return data;
    };
    return {
      serializeNow() {
        return serializeNow();
      },
      async loadFile(file) {
        await ready; await editor.onFile(file);
        if (editor.layers.depth.v && !editor.depthB64) throw new Error("DEPTH preprocessing returned no image");
        return serializeNow();
      },
      async save() { await ready; return save(); },
      ready,
      editor,
      reset() { editor.handleReset(); },
      openEditor() {},
      dispose() { editor.disposed = true; cancelAnimationFrame(editor.poseFrame); editor.poseFrame = 0; window.removeEventListener("keydown", hotkeyHandler, true); for (const v of editor.views) editor.unregisterView(v); editor.root.remove(); },
    };
  };
})();
