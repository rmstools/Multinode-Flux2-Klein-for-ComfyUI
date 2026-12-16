import { mountUpdateControl } from "./multinode/update_client.js?v=20261128-workflow-choice";
import { createImageDropZones, imageDropSlots } from "./multinode/compose_drop.js";
import { browserImageReference, fetchBrowserImage } from "./multinode/browser_image.js";
import { composeSlotLayer } from "./multinode/compose_slot.js";
import { createEditorLifecycle, saveEditorBridge, editorBridgePristine } from "./multinode/editor_lifecycle.js";
import { consumeEditorHistoryShortcut } from "./multinode/editor_history_shortcut.js";
import { el } from "./multinode/dom.js";
import { createCanvasResize } from "./multinode/canvas_resize.js";
import { requestEditorValue } from "./multinode/input_dialog.js";
import { createModelSettings } from "./multinode/model_settings.js";
import { createSystemStatsToolbar } from "./multinode/system_stats_toolbar.js";
import { createNodeSettings } from "./multinode/node_settings.js?v=20261128-direct-download";
import { createMemoryGuidance } from "./multinode/memory_guidance.js";
import { LAYOUT_001_THEME } from "./multinode/forge_themes.js?build=20261001-stabilize";
import { createResultSizeBadge } from "./multinode/result_size_badge.js";
import { migrateNativeModels, nativeSamName } from "./multinode/native_models.js";
import { createGenerationEvents } from "./multinode/generation_events.js";
import { migrateModeParams, restoreAdditionalLoras, migrateBridgeUi, labelBridgeOutputs } from "./multinode/bridge_migration.js?v=20261020-no-clean-vram";
import { migratePresetSelection } from "./multinode/preset_migration.js?v=20261019-i2i-cards";
import { applyComposeEditLora } from "./multinode/compose_edit_lora.js?v=20261004-dual-lora";
import { controlnetTrigger, controlnetPrompt } from "./multinode/controlnet_prompt.js";
import { createPromptLibrary } from "./multinode/prompt_library.js";
import { createEarlyRunEvents } from './multinode/early_run_events.js';
import { handlePanelWheel } from './multinode/panel_wheel.js?v=20261125-editor-scroll';
import { resultMode } from './multinode/result_mode.js';
import { attachLocalization, getLanguage, translate } from './multinode/localization.js';
import { MultinodeRequestError, requestJson, readComparisonImage, renderErrorNotice } from './multinode/error_notice.js';
import { createInfoGuide } from './multinode/info_guide.js?v=20261128-back-settings';
import { createUnifiedGenerations } from './multinode/unified_generations.js?v=20261128-panel-insets';
import { GalleryThumbnailCache } from './multinode/gallery_thumbnail_cache.js';
import { createFaceMaskFilter } from './multinode/face_mask_filter.js?v=20261128-bounds';
import { coverGraph, uncoverGraph } from "./multinode/covered_graph.js";
import { softBrushFalloff, rasterizeBrushSegment } from "./multinode/brush_math.js";
import { LiveBrushRaster } from "./multinode/brush_raster.js";
import { createBrushCursor } from "./multinode/brush_cursor_surface.js";
import { BrushCursorMotion } from "./multinode/brush_cursor_motion.js";
import { createStudioBrandMark } from "./multinode/studio_brand.js";
import { studioIcon, studioModeIcon } from './multinode/studio_icons.js';
import { createForgeLayout, applyForgeTheme, presetDescription, createPromptSaver } from "./multinode/forge_layout.js?build=20261128-panel-insets";
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { forwardDomWheelToGraph } from "./multinode/rms_dom_wheel_helper.js";
import { createPromptSubmission } from "./multinode/queue_control.js";
import { inlineBridgeModelSettings } from "./multinode/prompt_cache.js";
import { routeGGUFLoaders } from "./multinode/gguf_prompt.js";
import { createUpscaleFolder } from "./multinode/upscale_folder.js";
import { effectiveUpscaleOptions, prepareUpscaleOutput, upscaleSourceIdentity } from "./multinode/upscale_output.js";
import { inputAssetViewUrl, RP3D_STORAGE_SUBDIR } from "./multinode/rms_input_asset.js";
import { createPixelStableCompareRenderer } from "./multinode/rms_compare_renderer.js?v=20261114-center-snap";
import { snapDimension, snapDimensions, snapCrop, applySnapPreview, croppedComparisonSource } from "./multinode/canvas_snap.js?v=20261114-center-snap";
import { lanczosResizeToCanvas } from "./multinode/rms_resample.js";
import {
  PHOSPHOR_MODE_ICON,
  phosphorCardIconName,
  phosphorIcon,
} from "./multinode/phosphor_icons.js";
import {
  dimensionsFromImage,
  formatImageDimensions,
  outputDimensionsForRoom,
  resizeToLongEdgeDimensions,
  roundHalfEven,
  scaleDimensionsToPixels,
  validImageDimensions,
} from "./multinode/rms_dimensions.js";
// Multinode owns its own copies of the compositor + room-planner bridges so
// edits to the standalone RMS nodes (web/rms_image_compositor.js,
// web/room_planner.js) don't leak in here. The forks live in web/multinode/
// and publish a private bridge global, Multinode_Bridge_Internal, that nothing
// else in the package touches.
//
// web/entry is the sole ComfyUI discovery root; /multinode/assets serves these
// private files without auto-importing helpers or the preview worker.
// These three are the package's heaviest modules (compositor + a bundled
// three.js room planner). They register nothing at import time — they only
// populate window.Multinode_Bridge_Internal on demand — so they are loaded
// lazily the first time their mode is opened instead of at startup. A user who
// only runs T2I never pays their download/parse cost. See ensureHeavyModule.
const HEAVY_MODULE_LOADERS = {
  compositor: () => import("./multinode/rms_image_compositor.js?build=20261128-single-shortcuts"),
  room_planner: () => import("./multinode/room_planner.js?build=20261128-single-shortcuts"),
    controlnet: () => import("./multinode/controlnet_editor.js?build=20261125-compact-tools"),
};
const _heavyModulePromises = {};
function ensureHeavyModule(name) {
  if (!name || !HEAVY_MODULE_LOADERS[name]) return Promise.resolve();
  if (!_heavyModulePromises[name]) {
    _heavyModulePromises[name] = HEAVY_MODULE_LOADERS[name]().catch((error) => {
      _heavyModulePromises[name] = null; // allow a later retry after a failed load
      console.error(`[RMS Multinode] failed to load module "${name}":`, error);
      throw error;
    });
  }
  return _heavyModulePromises[name];
}
// Bridge kinds passed to mountBridge map onto the heavy module that backs them.
const BRIDGE_KIND_MODULE = {
  compositor: "compositor",
  room_planner: "room_planner",
  control_editor: "controlnet",
};
console.warn("%c[RMS Multinode] BUILD 2026-07-04 — gallery isolation + safe file actions", "background:#7fc98a;color:#000;padding:2px 6px;font-weight:bold;");

/* ------------------------------------------------------------------ *
 * RMS Multinode — shell / controller frontend (mini-app).
 * Loads external API-format workflows from Multinode/workflows/<mode> via a
 * manifest mapping, patches UI + model selections through Bridge Input, and
 * queues the editable graph to /prompt.
 * ------------------------------------------------------------------ */

const NODE_NAME = "RMSMultinode";
const GRAPH_NODE_TITLE = "Multinode (image edit)   |   for FLUX.2 klein";
const STYLE_ID = "rms-multinode-style";
const STATE_PROP = "rms_multinode_state";
const DEFAULT_NODE_SIZE = [840, 640];
// Compact shell: rail (64), viewport (280), settings (260), and gutters.
// The quick browser folds away above this, so it is not part of the floor.
const MIN_NODE_WIDTH = 660;
const MIN_NODE_HEIGHT = 460;
const BASE_THEME_PALETTE = Object.freeze({
  acc: "#b8ed73", neon: "#b8ee77", activeFill: "#b9f070",
  bg: "#151920", panel: "#22262c", txt: "#b7b4b4",
});
const NEUTRAL = BASE_THEME_PALETTE.acc;
const NODE_BG = "#383838";
const NODE_TITLE_BG = LAYOUT_001_THEME.study.assets.background;

// canonical order: model, clip, vae
// Three immutable theme presets. User-authored palettes live in the separate
// local template library below, so presets never mutate when a template is
// edited and saved.
const THEMES = [
  { id: "carbon", label: "RMS BASE", swatch: "#151920", acc: "#b8ed73", neon: "#b8ee77", activeFill: "#b9f070" },
  { id: "paper",  label: "CLAUDE", swatch: "#adaaa4", acc: "#da7449" }, // muted Claude palette
  { id: "simple", label: "SIMPLE", swatch: "#27282e", acc: "#d87345" }, // the Custom editor's palette, baked in
];
const CUSTOM_THEME_ID = "custom";
// Simple is a preset, not a hand-written theme block: it reuses the Custom
// editor's own derivation so the preset and a hand-tuned Custom with these
// values render identically. Keys match deriveCustomPalette's overrides.
const SIMPLE_THEME_PALETTE = Object.freeze({
  acc: "#d87345", neon: "#d87345", activeFill: "#d87345",
  bg: "#202126", panel: "#27282e", txt: "#b7b4b4",
});
const DEFAULT_THEME_NAME = "carbon";
const DEFAULT_CUSTOM_COLOR = BASE_THEME_PALETTE.acc;
const APPEARANCE_STORAGE_KEY = "rms_multinode_appearance_v1";
const I2I_CARD_VISUAL_STYLES = ["photo", "line", "solid", "scene", "split"];
const DEFAULT_I2I_CARD_VISUAL_STYLE = "line";
// "duotone" was the single vector look before these four. Saved nodes keep a
// vector row instead of silently dropping back to photos.
const I2I_CARD_VISUAL_STYLE_ALIASES = Object.freeze({ duotone: "solid" });
// Split cards clip two scenes, so each one needs its own clipPath ids. The
// counter lives at module level because a document can host several nodes.
let i2iVectorUidSeq = 0;
const i2iVectorUid = () => (i2iVectorUidSeq += 1).toString(36);
// Modes that use the "inpaint-style" viewport: two equal cells side by side
// (left = technical/mask, right = source-vs-result compare), with the right
// cell keeping its size when an additional reference
// cell under the left technical cell. Adding a mode to this set makes it pick
// up the same viewport/mask/zoom code paths.
const INPAINT_LAYOUT_MODES = new Set(["inpaint", "faceswap"]);
const usesInpaintLayout = (mode) => INPAINT_LAYOUT_MODES.has(mode);
const QUEUE_BATCH_OPTIONS = [1, 2, 4, 8, 16];
const RECENT_RESULT_PAGE_SIZE = 60;
const COMFY_ASSET_DRAG_TYPE = "application/x-comfy-asset-info";
const queueBatchCount = (value) => QUEUE_BATCH_OPTIONS.includes(Number(value)) ? Number(value) : 1;

export function samplerPreviewBatchLabel(batchSize, promptIds = [], activePromptId = null, completedCount = 0) {
  const total = queueBatchCount(batchSize);
  if (total <= 1) return "Sampler preview";
  const orderedIds = Array.from(promptIds || [], (value) => String(value));
  const activeId = activePromptId == null ? "" : String(activePromptId);
  const queuedIndex = activeId ? orderedIds.indexOf(activeId) : -1;
  const completed = Math.max(0, Math.min(total, Math.trunc(Number(completedCount) || 0)));
  const current = queuedIndex >= 0 ? queuedIndex + 1 : Math.min(total, completed + 1);
  return `Sampler preview · ${current}/${total}`;
}
let ACTIVE_RECENT_VIEWER = null;

async function loadPresetPromptActions(mode) {
  try {
    const response = await fetch(new URL(`./multinode/preset_cards/${mode}/prompts.json`, import.meta.url), { cache: "no-store" });
    if (!response.ok) throw new Error(`request failed: ${response.status}`);
    const actions = await response.json();
    if (!Array.isArray(actions) || actions.some((action) => !action || typeof action.id !== "string" || typeof action.label !== "string" || typeof action.text !== "string" || (action.image !== undefined && typeof action.image !== "string"))) {
      throw new Error("expected an array of prompt actions");
    }
    return actions;
  } catch (error) {
    console.error(`[RMS Multinode] ${mode} prompt file is unavailable:`, error);
    return [];
  }
}
const PRESET_CARD_MODES = ["t2i", "i2i", "inpaint", "outpaint", "compose", "paint", "faceswap", "controlnet", "room_3d", "upscale"];
const PRESET_PROMPT_ACTIONS = Object.fromEntries(await Promise.all(
  PRESET_CARD_MODES.map(async (mode) => [mode, await loadPresetPromptActions(mode)]),
));
const { customActionsForMode, mergeCustomActionsIntoLibrary, saveCustomAction, removeCustomAction } = createPromptLibrary();

// Prompt Builder-style action templates per mode.
// [TARGET] is substituted with the target field (or "object" when empty).
const PROMPT_TEMPLATES = {
  inpaint: {
    target: true,
    actions: PRESET_PROMPT_ACTIONS.inpaint,
  },
  t2i: {
    target: true,
    actions: PRESET_PROMPT_ACTIONS.t2i,
  },
  i2i: {
    target: true,
    actions: PRESET_PROMPT_ACTIONS.i2i,
  },
  outpaint: {
    target: true,
    defaultTarget: "scene",
    actions: PRESET_PROMPT_ACTIONS.outpaint,
  },
  compose: {
    target: true,
    actions: PRESET_PROMPT_ACTIONS.compose,
  },
  paint: {
    target: true,
    actions: PRESET_PROMPT_ACTIONS.paint,
  },
  faceswap: {
    target: true,
    actions: PRESET_PROMPT_ACTIONS.faceswap,
  },
  controlnet: {
    target: true,
    defaultAction: "refcontrol",
    actions: PRESET_PROMPT_ACTIONS.controlnet,
  },
  room_3d: {
    target: true,
    defaultTarget: "interior",
    actions: PRESET_PROMPT_ACTIONS.room_3d,
  },
  // SeedVR2 is image-only, so this action is a UI template rather than a
  // workflow input. It keeps the Prompt Builder layout consistent with every
  // other mode without changing the upscaler's execution graph.
  upscale: {
    target: true,
    actions: PRESET_PROMPT_ACTIONS.upscale,
  },
};

const DEFAULT_STATE = {
  tab: "",
  prompt: "",
  seed: 0,
  seedMode: "randomize",
  expertMode: true,
  singleViewport: false,
  modeSettingsVisible: true,
  recentPanelOpen: true,
  i2iCardStyle: DEFAULT_I2I_CARD_VISUAL_STYLE,
  theme: { name: DEFAULT_THEME_NAME, customColor: DEFAULT_CUSTOM_COLOR, customPalette: { acc: DEFAULT_CUSTOM_COLOR }, neon: false, solidActive: false },
  baseModels: { diffusion_model: "", clip: "", vae: "" },
  modes: {},
};

const SHARED_BASE_MODEL_KEYS = ["diffusion_model", "clip", "vae"];
const RESIZE_TO_LABEL = {
  sampler: "Resize to (Sampler)",
  output: "Resize to (Output)",
  input: "Resize to (Input)",
};
const RESIZE_TO_PRESETS = [512, 768, 1024, 1280, 1536, 2048];
const UPSCALE_OUTPUT_PRESETS = [2048, 2560, 3072, 4096, 6144, 8192];

function resizeToPreset(value) {
  const preset = Number(value);
  return RESIZE_TO_PRESETS.includes(preset) ? preset : 0;
}

function sharedBaseModels(state) {
  if (!state.baseModels || typeof state.baseModels !== "object") state.baseModels = {};
  for (const key of SHARED_BASE_MODEL_KEYS) {
    if (typeof state.baseModels[key] !== "string") state.baseModels[key] = "";
  }
  return state.baseModels;
}

const RUNTIME = new WeakMap();

/* -------------------------------- style -------------------------------- */
function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  const markUrl = new URL("./multinode/brand/multinode-mark.svg?v=20261006-a1", import.meta.url).href;
  s.textContent = `
.rms-multinode-widget { position:relative; width:100%; height:100%; }
.rms-multinode-widget:not(:has(> .rms-one)) { visibility:hidden; }
/* Nodes 2.0 puts source badges below widgets and adds a second outer gutter. */
.lg-node:has(.rms-multinode-widget) [data-testid^="node-body-"] { padding:0; row-gap:0!important; }
.lg-node:has(.rms-multinode-widget) .lg-node-widgets { padding-right:0; }
.lg-node [data-widget-name="RMSMultinodeUI"] { display:flex; margin-right:0; }
.lg-node [data-widget-name="RMSMultinodeUI"] > .w-3 { display:none; }
.lg-node [data-widget-name="RMSMultinodeUI"] > :has(.rms-multinode-widget) { display:flex; flex-direction:column; flex:1; min-width:0; }
.lg-node [data-widget-name="RMSMultinodeUI"] :has(> .rms-multinode-widget) { flex:1; min-height:0; }
.lg-node:has(.rms-multinode-widget) [data-testid^="node-body-"] > .mt-auto {
  position:absolute; right:0; bottom:100%; width:auto; height:auto; margin:0; padding:0 0 6px;
}
.lg-node .rms-multinode-title-dot { display:none; }
/* Vue resize handles must stay above the DOM widget; canvas forwarding is legacy-only. */
.lg-node:has(.rms-multinode-widget) > [data-corner] { z-index:11; }
.lg-node .rms-multinode-resize { display:none; }
.rms-multinode-title-dot {
  position:absolute; width:10px; height:10px; border-radius:50%; pointer-events:none;
  background:currentColor; animation:rms-title-breathe 2.4s ease-in-out infinite;
}
.rms-multinode-title-dot::after {
  content:""; position:absolute; inset:-3px; border-radius:50%; background:currentColor; opacity:.14;
}
@keyframes rms-title-breathe {
  0%,100% { opacity:.55; transform:scale(.85); }
  50% { opacity:1; transform:scale(1); }
}
@media (prefers-reduced-motion:reduce) {
  .rms-multinode-title-dot { animation:none; }
}
.rms-multinode-resize { position:absolute; bottom:0; width:15px; height:15px; z-index:10001; touch-action:none; }
.rms-multinode-resize.sw { left:0; cursor:nesw-resize; }
.rms-multinode-resize.se { right:0; cursor:nwse-resize; }
.rms-one {
  --acc:${BASE_THEME_PALETTE.acc}; --acc-txt:#1c1d20; --neon:${BASE_THEME_PALETTE.neon}; --pulse-glow:var(--acc); --active-fill:${BASE_THEME_PALETTE.activeFill}; --active-fill-txt:#1c1d20; --control-gap:6px;
  /* Structural shell spacing only: panes, standalone panels and the rail.
   * Inner controls deliberately continue to use --control-gap. Embedded
   * editors inherit this token through their own standalone-safe aliases. */
  --ro-side-panel-width:290px; --ro-layout-gap:8px; --ro-rail-width:64px; --ro-viewport-inset:10px;
  --ro-preset-card-size:72px; --ro-preset-card-gap:10px;
  --ro-recent-panel-width:var(--ro-side-panel-width);
  --ro-gallery-card-size:calc(var(--ro-recent-panel-width) - 20px);
  --card:${BASE_THEME_PALETTE.bg}; --col:${BASE_THEME_PALETTE.panel}; --ctl:color-mix(in srgb,var(--col) 92%,white);
  --txt:${BASE_THEME_PALETTE.txt}; --muted:#73777b; --muted2:#96999a; --dim:#555b61;
  /* Semantic surface tokens — every theme retints by overriding these.
   * Anything not listed (e.g. --acc) falls through to user choice. */
  --surf:color-mix(in srgb,var(--col) 92%,white); --surf-hi:color-mix(in srgb,var(--col) 82%,white);    /* generic control bg + hover */
  --surf-deep:color-mix(in srgb,var(--col) 76%,black);                  /* deepest insets: textarea, slot, op-preview */
  --pill:color-mix(in srgb,var(--col) 86%,white); --pill-hi:color-mix(in srgb,var(--col) 76%,white);    /* pillbtn / iconbtn / ro-x */
  --tab-bg:var(--col); --tab-bg-hi:color-mix(in srgb,var(--col) 88%,white);
  --toggle-bg:color-mix(in srgb,var(--col) 68%,white);                  /* toggle track when off */
  --range-track:color-mix(in srgb,var(--col) 84%,white);
  --txt-hi:${BASE_THEME_PALETTE.txt}; --txt-2:${BASE_THEME_PALETTE.txt};    /* primary heading / regular bright */
  --border:rgba(255,255,255,.06); --border-hi:rgba(255,255,255,.16);
  /* One button contract for the shell and every embedded editor. The editors
   * used to each re-derive a look from --acc/--ctl/--pill, so the same theme
   * produced four different buttons and none of them followed the theme's
   * solid-active variant. They consume these tokens instead; the values below
   * (and their .ro-solid-active override) are the single place the look is
   * decided. Pinned by test_every_button_follows_one_theme_contract. */
  --btn-bg:var(--surf); --btn-fg:var(--txt-2); --btn-border:var(--border);
  --btn-bg-hover:var(--surf-hi); --btn-fg-hover:var(--txt-hi);
  --btn-on-bg:color-mix(in srgb, var(--acc) 12%, var(--surf));
  --btn-on-fg:var(--acc);
  --btn-on-border:color-mix(in srgb, var(--acc) 72%, var(--border));
  --btn-on-shadow:none; --btn-on-bg-hover:var(--surf-hi); --btn-on-filter:none;
  --sans:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;
  --mono:ui-monospace,'Cascadia Code','Segoe UI Mono',Menlo,monospace;
  position:relative; display:flex; flex-direction:column; width:100%; min-width:0; height:100%; min-height:0;
  /* Node dimensions are clamped in clampNode; content must fit its DOM widget. */
  contain:size;
  container-type:inline-size;
  box-sizing:border-box; overflow:hidden; border-radius:0 0 8px 8px; background:var(--card);
  color:var(--txt); font-family:var(--sans); font-size:12px; user-select:none;
}
.rms-one *, .rms-one *::before, .rms-one *::after { box-sizing:border-box; }
.rms-one .ph-light { display:inline-flex; flex:0 0 auto; width:1em; height:1em; align-items:center; justify-content:center; line-height:1; }
.rms-one .ph-light::before { display:block; }
.rms-one.ro-fs { position:fixed; inset:var(--rms-multinode-fs-top, 0px) 0 0 0; z-index:10002;
  width:100vw; height:auto; min-height:0; border-radius:0; }
/* Neon UI keeps the accent in one quiet place: it starts at the node header
 * and fades down to the work area. This avoids outlining every inner panel
 * while preserving a clear visual distinction for the enabled state. */
/* Neon pulse — the Generate button drifts between two states while busy:
 *   • a calm baseline (button colour, soft glow, slight desat),
 *   • an alert peak (slight hue lift via filter, bright halo, faint sheen).
 * Combined with a slow background-position sweep on a layered gradient so
 * the surface itself shifts, not just the outer shadow. */
@keyframes ro-neon-pulse {
  0%, 100% {
    background-position: 0% 50%;
    box-shadow:0 0 0 0 var(--neon), 0 0 12px -2px var(--neon), inset 0 1px 0 rgba(255,255,255,.18);
    filter:brightness(.97) saturate(.95);
  }
  50% {
    background-position: 100% 50%;
    box-shadow:0 0 0 2px var(--neon), 0 0 28px 4px var(--neon), 0 0 56px 8px var(--neon), inset 0 1px 0 rgba(255,255,255,.32);
    filter:brightness(1.12) saturate(1.15);
  }
}
/* Pulse only kicks in for Generate while busy (or for any control that opts
 * in via .ro-pulse). The sweeping gradient overlays the solid accent so the
 * surface visibly shifts, not only the outer halo. */
.rms-one.ro-neon .ro-generate.ro-neon-pulse {
  background:
    linear-gradient(110deg,
      transparent 0%,
      color-mix(in srgb, var(--neon) 0%, transparent) 38%,
      color-mix(in srgb, white 28%, var(--neon)) 50%,
      color-mix(in srgb, var(--neon) 0%, transparent) 62%,
      transparent 100%) 0 0 / 220% 100% no-repeat,
    var(--neon);
  animation: ro-neon-pulse 2.2s ease-in-out infinite;
}
/* Header wash: one horizontal accent line and a gentle vertical falloff. The
 * work panes and Settings remain deliberately neutral. */
.rms-one.ro-neon { isolation:isolate; --pulse-glow:var(--neon); }
.rms-one.ro-neon::before {
  /* Fade out before the opaque panes begin at 60px. Otherwise their top edge
   * cuts across the still-visible wash and reads as a horizontal neon seam. */
  content:""; position:absolute; inset:0; height:auto; z-index:0; pointer-events:none;
  border-top:1px solid color-mix(in srgb, var(--neon) 86%, transparent);
  background:linear-gradient(180deg,
    color-mix(in srgb, var(--neon) 20%, transparent) 0%,
    color-mix(in srgb, var(--neon) 8%, transparent) 14px,
    color-mix(in srgb, var(--neon) 2%, transparent) 28px,
    color-mix(in srgb, var(--neon) .2%, transparent) 40px,
    transparent 48px,
    transparent 100%);
}
.rms-one.ro-neon > .ro-head,
.rms-one.ro-neon > .ro-shell { position:relative; z-index:1; }
/* Scrollbars hidden everywhere — wheel scrolling already handles overflow. */
.rms-one .on-scroll, .rms-one .ro-side-scroll, .rms-one .ro-recent-scroll, .rms-one .ro-deps-body, .rms-one .ro-ov-body, .rms-one .ro-rail-modes { scrollbar-width: none; -ms-overflow-style: none; }
.rms-one .on-scroll::-webkit-scrollbar,
.rms-one .ro-side-scroll::-webkit-scrollbar,
.rms-one .ro-recent-scroll::-webkit-scrollbar,
.rms-one .ro-deps-body::-webkit-scrollbar,
.rms-one .ro-ov-body::-webkit-scrollbar,
.rms-one .ro-rail-modes::-webkit-scrollbar { display: none; width: 0; height: 0; }
.rms-one *::-webkit-scrollbar { width: 0; height: 0; }
.rms-one * { scrollbar-width: none; }
/* header */
.rms-one .ro-head { display:flex; align-items:center; gap:18px; min-height:54px; padding:8px 16px; flex-shrink:0; }
.rms-one .ro-brand { flex:0 0 auto; display:flex; align-items:center; gap:9px; min-width:0; }
/* The mark is a single-colour silhouette, so it is painted as a mask and
 * follows the accent instead of shipping one bitmap per theme. */
.rms-one .ro-brand-mark { width:32px; height:32px; flex:0 0 32px; background:var(--acc);
  -webkit-mask:url("${markUrl}") center/contain no-repeat; mask:url("${markUrl}") center/contain no-repeat; }
.rms-one .ro-name { font-size:16px; font-weight:700; color:var(--txt-hi); letter-spacing:.01em; white-space:nowrap; }
.rms-one .ro-name b { font-weight:700; color:var(--acc); }
/* The rail shows only a glyph, so the header is where the active mode says its
 * own name. Both halves are written by renderRail()/syncModeBadge(). */
.rms-one .ro-mode-badge { flex:0 1 auto; display:flex; align-items:center; gap:9px; min-width:0; }
.rms-one .ro-mode-badge-icon { width:30px; height:30px; flex:0 0 30px; display:flex; align-items:center; justify-content:center;
  border-radius:9px; border:1px solid color-mix(in srgb, var(--acc) 42%, var(--border));
  background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); }
.rms-one .ro-mode-badge-icon svg { width:16px; height:16px; }
.rms-one .ro-mode-badge-copy { display:flex; flex-direction:column; gap:1px; min-width:0; }
.rms-one .ro-mode-badge-name { font-size:12px; font-weight:700; color:var(--txt-hi); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.rms-one .ro-mode-badge-sub { font:600 8.5px var(--mono); letter-spacing:.07em; text-transform:uppercase; color:var(--muted);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.rms-one .ro-actions { margin-left:auto; display:flex; align-items:center; gap:var(--control-gap); min-width:0; }
.rms-one .ro-head-buttons { flex:0 0 auto; display:flex; align-items:center; gap:var(--control-gap); }
.rms-one .ro-head-buttons .ro-iconbtn svg { width:16px; height:16px; }
.rms-one .ro-head-buttons .ro-iconbtn .ph-light,
.rms-one .ro-compositor-actions .ro-compositor-add-btn .ph-light { font-size:24px !important; }
@container (max-width: 900px) { .rms-one .ro-mode-badge-sub { display:none; } }
@container (max-width: 700px) {
  .rms-one .ro-head { gap:12px; }
  .rms-one .ro-name { font-size:14px; }
}
.rms-one .ro-pillbtn { display:flex; align-items:center; gap:6px; height:30px; padding:0 11px; border-radius:8px;
  background:var(--pill); border:1px solid var(--border); color:var(--muted2); font-size:11.5px; font-weight:600; cursor:pointer; }
.rms-one .ro-pillbtn:hover { background:var(--pill-hi); color:var(--txt-2); }
.rms-one .ro-pillbtn.accent { background:var(--pill-hi); border-color:var(--border-hi); color:var(--acc); }
.rms-one .ro-iconbtn.ro-fullscreen-btn { color:var(--txt-2); }
.rms-one .ro-iconbtn.ro-fullscreen-btn.is-active { background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); border-color:color-mix(in srgb, var(--acc) 72%, var(--border)); }
.rms-one .ro-room-actions { position:absolute; top:51px; left:50%; z-index:3; display:none; width:min(184px,calc(100% - 28px)); grid-template-columns:minmax(0,1fr); gap:6px; transform:translateX(-50%); }
.rms-one .ro-room-history-actions { display:none; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; width:100%; min-width:0; }
.rms-one .ro-room-actions .ro-pillbtn { position:static; display:flex; flex:1 1 0; justify-content:center; min-width:0; padding:0 8px; font-family:inherit; }
.rms-one .ro-room-actions .ro-room-save-btn { grid-column:1 / -1; background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); border-color:color-mix(in srgb, var(--acc) 72%, var(--border)); }
.rms-one .ro-room-actions .ro-room-save-btn:hover { background:var(--surf-hi); }
.rms-one .ro-room-history-actions .ro-room-undo-btn,
.rms-one .ro-room-history-actions .ro-room-redo-btn { padding:0; }
/* Room 3D keeps Save at the top and reparents history below Optional Settings. */
.rms-one #rp-root.rp-embedded .rp-room-actions-slot > .ro-room-actions { position:static; display:grid; width:100%; min-width:0; transform:none; }
.rms-one #rp-root.rp-embedded .rp-room-history-slot > .ro-room-history-actions { position:static; display:grid; width:100%; min-width:0; transform:none; }
.rms-one .ro-compositor-actions { display:none; }
.rms-one .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 > .ro-compositor-actions { position:static; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; width:100%; min-width:0; }
.rms-one .ro-compositor-actions .ro-pillbtn { display:flex; width:100%; min-width:0; justify-content:center; padding:0 8px; }
.rms-one .ro-compositor-actions .ro-compositor-save-btn { display:flex; width:100%; justify-content:center; padding:0 8px; background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); border-color:color-mix(in srgb, var(--acc) 72%, var(--border)); }
.rms-one .ro-compositor-actions .ro-compositor-save-btn:hover { background:var(--surf-hi); }
.rms-one .ro-run-timer { min-width:58px; height:22px; display:flex; align-items:center; justify-content:center; padding:0 2px;
  color:var(--acc); background:transparent; border:0; text-shadow:0 0 9px color-mix(in srgb, var(--acc) 45%, transparent);
  font:800 14px 'DSEG7 Classic','DSEG7Classic','Digital-7','DS-Digital','Share Tech Mono',var(--mono);
  letter-spacing:.08em; font-variant-numeric:tabular-nums; opacity:.9; }
.rms-one .ro-run-timer.is-running { opacity:1; filter:saturate(1.18) brightness(1.08); }
.rms-one .ro-iconbtn { width:31px; height:31px; display:flex; align-items:center; justify-content:center; border-radius:8px;
  background:var(--pill); border:1px solid var(--border); color:var(--muted2); cursor:pointer; }
.rms-one .ro-iconbtn:hover { background:var(--pill-hi); color:var(--txt-2); }
.rms-one .ro-iconbtn.is-active { background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); border-color:color-mix(in srgb, var(--acc) 72%, var(--border)); }
.rms-one .ro-stats-toolbar { display:none; flex:0 0 auto; align-items:stretch; gap:4px; height:30px; overflow:visible;
  border:0; border-radius:0; background:transparent; color:var(--txt-2); }
.rms-one .ro-stats-toolbar.is-visible { display:flex; }
.rms-one .ro-stat { position:relative; isolation:isolate; flex:0 0 var(--ro-stat-width, 66px); width:var(--ro-stat-width, 66px); min-width:0; height:30px; padding:0 8px;
  display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:7px; overflow:hidden; text-align:left;
  border:0; border-radius:0; background:transparent; box-shadow:none; }
.rms-one .ro-stat-content { display:contents; }
.rms-one .ro-stat-label, .rms-one .ro-stat-value { position:relative; z-index:1; color:var(--acc); text-shadow:0 0 9px color-mix(in srgb, var(--acc) 45%, transparent); }
.rms-one .ro-stat-label { font:700 9px var(--mono); letter-spacing:.06em; line-height:1; text-transform:uppercase; }
.rms-one .ro-stat-value { font:700 12px/1 var(--mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
.rms-one .ro-stat:is([data-stat="ram"],[data-stat="vram"]) { flex-basis:auto; width:auto; min-width:155px; }
.rms-one .ro-stat.is-unavailable .ro-stat-label, .rms-one .ro-stat.is-unavailable .ro-stat-value { color:var(--muted); }
.rms-one .ro-stat-bar { position:absolute; z-index:0; left:0; top:0; bottom:0; height:auto; width:0;
  border-radius:5px 0 0 5px; background:var(--pill); opacity:1; transition:width .28s ease; }
@container (max-width: 1120px) { .rms-one .ro-stat[data-stat="temp"] { display:none; } }
@container (max-width: 1000px) { .rms-one .ro-stat[data-stat="ram"] { display:none; } }
@container (max-width: 880px) { .rms-one .ro-stat[data-stat="cpu"] { display:none; } }
@container (max-width: 760px) { .rms-one .ro-stats-toolbar.is-visible { display:none; } }

/* mode rail — one glyph per mode down the left edge, global settings pinned
 * at its foot. Replaces the row of text tabs that used to sit under the head. */
.rms-one .ro-shell { flex:1; min-height:0; display:flex; }
.rms-one .ro-stack { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; }
.rms-one .ro-rail { flex:0 0 var(--ro-rail-width); width:var(--ro-rail-width); display:flex; flex-direction:column; align-items:center;
  gap:5px; min-height:0; padding:6px 0 24px; }
.rms-one .ro-rail-modes { flex:1; min-height:0; width:100%; display:flex; flex-direction:column; align-items:center; gap:9px; overflow-y:auto; }
.rms-one .ro-rail-btn { position:relative; flex:0 0 42px; width:42px; height:42px; display:flex; align-items:center; justify-content:center;
  padding:0; border:1px solid transparent; border-radius:9px; background:transparent; color:var(--muted2); cursor:pointer; }
.rms-one .ro-rail-btn svg { width:20px; height:20px; }
.rms-one .ro-rail-btn:hover { background:var(--surf-hi); color:var(--txt-hi); }
.rms-one .ro-rail-btn.is-active { background:var(--btn-on-bg); color:var(--btn-on-fg); border-color:var(--btn-on-border); }
/* A short accent tick in the rail gutter marks the active mode even when the
 * theme paints the active button with a filled swatch. */
.rms-one .ro-rail-btn.is-active::before { content:""; position:absolute; left:-7px; width:2px; height:18px; border-radius:2px; background:var(--acc); }
.rms-one .ro-rail-btn.is-disabled { opacity:.45; cursor:default; }
.rms-one .ro-rail-gear { margin-top:auto; }
.rms-one .ro-rail-card-type { flex:0 0 34px; width:34px; height:var(--ro-preset-card-size); display:flex; flex-direction:column; justify-content:space-between; gap:4px; pointer-events:auto; }
.rms-one .ro-rail-card-type[hidden] { display:none !important; }
.rms-one .ro-card-type-btn { width:34px; height:34px; flex:0 0 34px; display:grid; place-items:center; padding:0;
  border:1px solid var(--border); border-radius:8px; background:var(--surf-deep); color:var(--muted2); cursor:pointer; pointer-events:auto; }
.rms-one .ro-card-type-btn svg { width:17px; height:17px; }
.rms-one .ro-card-type-btn:hover { background:var(--surf-hi); color:var(--txt-hi); }
.rms-one .ro-card-type-btn.is-active { color:var(--acc); border-color:color-mix(in srgb, var(--acc) 58%, var(--border));
  background:color-mix(in srgb, var(--acc) 9%, var(--surf)); }

/* work area */
.rms-one .ro-work { position:relative; flex:1; display:flex; min-height:0; padding:6px var(--ro-layout-gap) 12px; gap:var(--ro-layout-gap); }
.rms-one .ro-side { width:var(--ro-side-panel-width); flex:0 0 var(--ro-side-panel-width); min-height:0; display:flex; flex-direction:column; background:transparent; border-radius:0; overflow:hidden; }
.rms-one .ro-side-scroll { flex:1; min-height:0; overflow-y:auto; padding:14px; }
@container (max-width: 700px) { .rms-one .ro-side { width:260px; flex-basis:260px; } }
.rms-one .ro-recent { width:var(--ro-recent-panel-width); flex:0 0 var(--ro-recent-panel-width); min-height:0; display:flex; flex-direction:column; background:var(--col); border-radius:12px; overflow:hidden; }
.rms-one .ro-recent.is-collapsed { display:none; }
/* Recent generations remain reachable while an embedded editor is open. Keep
 * the panel in the work-row flow so it shifts the complete editor (including
 * Layers) left instead of covering any editor controls. */
.rms-one.ro-editor-open .ro-work > .ro-recent:not(.is-collapsed) { display:flex !important; }
.rms-one .ro-recent-head { padding:8px 10px; border-bottom:1px solid var(--border); }
.rms-one .ro-recent-tools { min-width:0; display:flex; align-items:center; justify-content:center; gap:8px; }
.rms-one .ro-recent-tools .ro-iconbtn { width:32px; height:32px; flex:0 0 32px; border-radius:8px; }
.rms-one .ro-recent-tools .ro-iconbtn svg { width:18px; height:18px; }
.rms-one .ro-recent-scroll { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:10px; }
.rms-one .ro-recent-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); align-content:start; align-items:start; gap:8px; }
.rms-one .ro-recent-grid.is-large { grid-template-columns:minmax(0,1fr); }
.rms-one .ro-recent-card { position:relative; min-width:0; }
.rms-one .ro-recent-card .ro-gal-thumb { display:block; width:100%; padding:0; border:0; background:none; }
.rms-one .ro-recent-card .ro-gal-thumb[draggable="true"],
.rms-one .ro-recent-card[draggable="true"] .ro-gal-thumb { cursor:grab; }
.rms-one .ro-recent-card.is-dragging { opacity:.46; cursor:grabbing; filter:none; }
.rms-one .ro-recent-card .ro-gal-thumb:hover img { transform:scale(1.025); }
.rms-one .ro-recent-card .ro-gal-thumb:focus-visible { outline:1px solid var(--acc); outline-offset:-1px; }
.rms-one .ro-recent-card.is-selected { border-color:color-mix(in srgb, var(--pulse-glow) 72%, var(--border)); }
.rms-one .ro-recent-card.is-selected::after { content:""; position:absolute; inset:0; z-index:5; pointer-events:none; border:1.5px solid var(--pulse-glow); border-radius:inherit; animation:ro-recent-selected-pulse 1.25s ease-in-out infinite; }
@keyframes ro-recent-selected-pulse {
  0%, 100% { opacity:.76; box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--pulse-glow) 42%, transparent), inset 0 0 8px -2px color-mix(in srgb, var(--pulse-glow) 50%, transparent); }
  50% { opacity:1; box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--pulse-glow) 86%, transparent), inset 0 0 16px -2px color-mix(in srgb, var(--pulse-glow) 90%, transparent), 0 0 12px -4px color-mix(in srgb, var(--pulse-glow) 80%, transparent); }
}
.rms-one .ro-recent-empty { grid-column:1 / -1; min-height:120px; padding:18px; display:flex; align-items:center; justify-content:center; color:var(--muted); font:600 10px var(--mono); letter-spacing:.08em; line-height:1.55; text-align:center; text-transform:uppercase; }
/* The rail costs 64px on the left, so the quick browser has to fold away a
 * little earlier than it used to; below this the row cannot hold rail +
 * viewport + browser + settings without overflowing. */
@container (max-width: 1000px) { .rms-one .ro-recent, .rms-one .ro-recent-toggle { display:none; } }
.rms-one .ro-gen-wrap { padding:12px 14px; display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr) 40px; gap:0; }
.rms-one .ro-mode-settings-toggle { width:34px; height:44px; margin-left:6px; padding:0; display:grid; place-items:center;
  border:1px solid var(--border); border-radius:9px; background:var(--surf); color:var(--muted2); cursor:pointer; }
.rms-one .ro-mode-settings-toggle svg { width:16px; height:16px; }
.rms-one .ro-mode-settings-toggle:hover { background:var(--surf-hi); color:var(--txt-hi); }
.rms-one .ro-mode-settings-toggle[aria-expanded="true"] { color:var(--acc); border-color:var(--border-hi); }
.rms-one .ro-mode-settings-content[hidden] { display:none; }
.rms-one .ro-generate { width:100%; height:44px; border:1px solid color-mix(in srgb, var(--acc) 72%, var(--border)); border-radius:11px 0 0 11px; background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc);
  display:flex; align-items:center; justify-content:center; gap:7px; font-size:14px; font-weight:700; cursor:pointer; box-shadow:0 6px 18px -8px rgba(0,0,0,.5); }
.rms-one .ro-generate:hover { background:var(--surf-hi); filter:none; }
.rms-one .ro-generate[disabled] { background:var(--surf); border-color:transparent; color:var(--muted); opacity:.38; cursor:default; box-shadow:none; }
.rms-one .ro-generate.ro-running[disabled] { border-color:var(--border); }
.rms-one .ro-stop-generate { --stop-bg:var(--surf); --stop-fg:var(--txt-2);
  width:100%; height:44px; border:1px solid var(--border); border-left-color:rgba(255,255,255,.16);
  border-radius:0 11px 11px 0; background:var(--stop-bg); color:var(--stop-fg);
  font-size:14px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:7px;
  box-shadow:0 6px 18px -8px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.18); }
.rms-one .ro-stop-generate:hover { --stop-bg:color-mix(in srgb, var(--acc) 16%, var(--surf)); background:var(--stop-bg); color:var(--txt-hi); filter:none; }
.rms-one .ro-stop-generate:disabled { opacity:.38; cursor:default; pointer-events:none; box-shadow:none; }
.rms-one .ro-stop-generate.ro-pulse { --stop-bg:color-mix(in srgb, var(--pulse-glow) 12%, var(--surf)); background:var(--stop-bg); color:var(--pulse-glow); border:1px solid color-mix(in srgb, var(--pulse-glow) 72%, var(--border)); }
.rms-one .ro-stop-generate.ro-pulse:hover { --stop-bg:color-mix(in srgb, var(--pulse-glow) 16%, var(--surf)); }
.rms-one .ro-view { position:relative; flex:1 1 280px; min-width:280px; min-height:0; display:flex; flex-direction:column;
  gap:var(--ro-viewport-inset); padding:var(--ro-viewport-inset); overflow:hidden;
  background:var(--col); border:0; border-radius:12px; box-shadow:none; }
.rms-one .ro-stage-wrap { position:relative; flex:1; display:flex; gap:var(--ro-viewport-inset); min-height:0; min-width:0; }
/* In Edit, this shell also contains Layers. Its inset must use the app
 * background; the compositor viewport owns the lighter working surface. */
.rms-one.ro-editor-open .ro-view { background:var(--card); border-radius:0; }
.rms-one.ro-editor-fullscreen .ro-work { padding:0 var(--ro-layout-gap) var(--ro-layout-gap); gap:0; }
.rms-one.ro-editor-fullscreen .ro-work > .ro-recent:not(.is-collapsed) { margin-left:var(--ro-layout-gap); }
.rms-one.ro-editor-fullscreen :is(.ro-work,.ro-forge-right) > .ro-side,
.rms-one.ro-editor-fullscreen .ro-bottom { display:none; }
.rms-one.ro-editor-open .ro-dock,
.rms-one.ro-editor-fullscreen .ro-dock,
.rms-one.ro-technical-viewport-fullscreen .ro-dock { display:none !important; }
.rms-one.ro-editor-fullscreen .ro-view { min-width:0; gap:0; padding:0; border-radius:0; background:transparent; }
.rms-one.ro-editor-fullscreen .ro-stage-wrap { gap:0; }
.rms-one.ro-technical-viewport-fullscreen .ro-work { padding:0 var(--ro-layout-gap) var(--ro-layout-gap); }
.rms-one.ro-technical-viewport-fullscreen :is(.ro-work,.ro-forge-right) > .ro-side { display:none; }
.rms-one.ro-technical-viewport-fullscreen .ro-view { min-width:0; gap:0; padding:0; border-radius:0; background:transparent; }
/* The rounded editor bridge is rasterized on fractional device pixels when a
 * compact LiteGraph node is zoomed. Keep its backing surface dark in both edit
 * layouts, so edge antialiasing cannot reveal the theme's light default
 * viewport as a one-pixel horizontal seam between the embedded editor panes. */
.rms-one.ro-editor-open .ro-stage,
.rms-one.ro-editor-open .ro-bridge-host { border-radius:0; background:var(--card); }
.rms-one.ro-editor-fullscreen .ro-stage,
.rms-one.ro-editor-fullscreen .ro-bridge-host { border-radius:0; }
.rms-one .ro-preview-col { display:none; flex-direction:column; gap:var(--ro-viewport-inset); width:0; min-width:0; flex-shrink:0; }
.rms-one .ro-stage-wrap.has-preview .ro-preview-col { display:flex; width:32%; min-width:200px; }
.rms-one .ro-preview-cell { position:relative; flex:1; border-radius:0; overflow:hidden; background:transparent; }
.rms-one .ro-preview-cell img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; z-index:1; }
.rms-one .ro-preview-cell canvas { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; image-rendering:auto; z-index:1; }
.rms-one .ro-preview-cell.is-empty img { display:none; }
.rms-one .ro-preview-cell.is-empty::before { content:""; position:absolute; left:50%; top:50%; width:58%; aspect-ratio:1.9;
  transform:translate(-50%,-50%); background:var(--acc); mask:url("${markUrl}") center/contain no-repeat; opacity:.10; pointer-events:none; }
/* Preview captions float over the image and need to be legible regardless of
 * what's behind them. Opaque dark pill with a slightly lighter text tone — no
 * theme-driven transparency so it never fades into bright preview frames. */
.rms-one .ro-preview-cap { position:absolute; left:10px; top:8px; font:600 9.5px var(--mono); letter-spacing:.1em;
  color:#f5f5f7; text-transform:uppercase; padding:3px 9px; background:rgba(14,15,17,.92);
  border:1px solid rgba(255,255,255,.10); border-radius:6px; backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); z-index:8; pointer-events:none; }
.rms-one .ro-preview-cap.ro-source-size-cap,
.rms-one .ro-control-cap.ro-source-size-cap,
.rms-one .ro-control-cap.ro-final-size-cap { display:flex; align-items:center; gap:7px; }
.rms-one .ro-preview-cap.ro-source-size-cap::before,
.rms-one .ro-control-cap.ro-source-size-cap::before,
.rms-one .ro-control-cap.ro-final-size-cap::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--acc); flex:0 0 auto; }
.rms-one .ro-preview-status { position:absolute; left:10px; top:8px; z-index:8; display:flex; align-items:center; gap:6px; pointer-events:none; }
.rms-one .ro-preview-status .ro-preview-cap { position:static; left:auto; top:auto; }
.rms-one .ro-technical-fullscreen-btn { display:none; place-items:center; width:26px; height:26px; flex:0 0 26px; padding:0;
  border:1px solid rgba(255,255,255,.10); border-radius:8px; background:rgba(14,15,17,.92); color:#f5f5f7;
  cursor:pointer; pointer-events:auto; backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); }
.rms-one .ro-technical-fullscreen-btn:hover, .rms-one .ro-technical-fullscreen-btn:focus-visible {
  border-color:color-mix(in srgb, var(--acc) 64%, rgba(255,255,255,.10)); color:var(--acc); outline:none; }
.rms-one .ro-technical-fullscreen-btn svg { display:block; width:14px; height:14px; }
.rms-one .ro-stage-wrap.has-technical-fullscreen .ro-technical-fullscreen-btn { display:grid; }
.rms-one .ro-stage { position:relative; flex:1; min-height:0; min-width:0; border-radius:0; overflow:hidden; background:transparent; }
.rms-one .ro-stage-wrap.is-inpaint-layout .ro-preview-col { display:flex; flex:1 1 0; width:auto; min-width:0; order:-1; }
.rms-one .ro-stage-wrap.is-inpaint-layout .ro-stage { flex:1 1 0; min-width:0; }
.rms-one .ro-stage-wrap.is-inpaint-layout .ro-preview-top { flex:1 1 0; }
.rms-one .ro-stage-wrap.is-inpaint-layout .ro-preview-bot { flex:1 1 0; }
.rms-one .ro-stage-wrap.is-technical-fullscreen .ro-preview-col { flex:1 1 100%; width:100%; }
.rms-one .ro-stage-wrap.is-technical-fullscreen .ro-stage,
.rms-one .ro-stage-wrap.is-technical-fullscreen .ro-preview-bot { display:none !important; }
.rms-one .ro-stage-wrap.is-technical-fullscreen .ro-preview-top { flex:1 1 100%; }
/* Optional universal viewport: source/technical media, result comparison and
 * embedded Edit all reuse the main stage instead of reserving a second pane. */
.rms-one.ro-single-viewport .ro-stage-wrap .ro-preview-col { display:none !important; }
.rms-one.ro-single-viewport .ro-stage-wrap.is-inpaint-layout .ro-stage { flex:1 1 100%; width:100%; }
.rms-one.ro-single-viewport .ro-control-split { grid-template-columns:minmax(0,1fr); }
.rms-one.ro-single-viewport .ro-control-split > .ro-control-cell:first-child { display:flex !important; }
.rms-one.ro-single-viewport .ro-control-split > .ro-control-cell:last-child { display:none !important; }
.rms-one.ro-single-viewport .ro-technical-fullscreen-btn { display:none !important; }
/* The Inpaint source viewport uses the same DOM placeholder as the main
 * viewport. Disable the preview column's legacy logo pseudo-element so the
 * two empty panes cannot render two differently sized marks. */
.rms-one .ro-stage-wrap.is-inpaint-layout .ro-preview-top.is-empty::before { display:none; }
.rms-one .ro-stage img, .rms-one .ro-stage canvas { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; image-rendering:auto; }
.rms-one .ro-stage canvas.mask { object-fit:contain; }
.rms-one .ro-stage-empty { position:absolute; inset:0; display:grid; place-items:center; align-items:center; justify-content:center; pointer-events:none; }
.rms-one .ro-empty-inner { position:relative; width:168px; min-height:56px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:14px; }
.rms-one .ro-stage .ro-stage-empty .ro-watermark, .rms-one .ro-preview-cell .ro-stage-empty .ro-watermark, .rms-one .ro-control-cell .ro-stage-empty .ro-watermark { position:absolute; left:50%; top:50%; width:88px; height:88px; min-width:0;
  background:var(--acc); mask:url("${markUrl}") center/contain no-repeat;
  transform:translate(-50%,-50%); opacity:.10; display:block; pointer-events:none; z-index:0; }
.rms-one .ro-empty-label { position:relative; z-index:1; width:100%; box-sizing:border-box; padding:8px; font-size:11px; letter-spacing:2px; color:var(--muted2); text-transform:uppercase; text-align:center; }
.rms-one .ro-stage-badge { position:absolute; left:12px; top:12px; display:flex; align-items:center; gap:7px; padding:5px 10px;
  border-radius:8px; background:rgba(14,15,17,.92); border:1px solid rgba(255,255,255,.10);
  font-size:9.5px; letter-spacing:.1em; text-transform:uppercase; color:#f5f5f7; font-weight:600; z-index:3;
  backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); pointer-events:none; }
.rms-one .ro-stage-badge::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--acc); }
.rms-one .ro-clipboard-proxy { position:fixed; left:-9999px; top:0; width:1px; height:1px; opacity:0; pointer-events:none; resize:none; }

/* Prompt labels and action-card settings. */
.rms-one .ro-prompt-lbl { font:650 10.5px var(--mono); letter-spacing:.14em; color:var(--muted); text-transform:uppercase; flex-shrink:0; }
.rms-one .ro-target-row { margin:0; min-width:0; }
.rms-one .ro-action-chips { flex:1; display:flex; align-items:flex-end; gap:var(--ro-preset-card-gap); width:auto; min-width:0; height:var(--ro-preset-card-size); overflow-x:auto; overflow-y:hidden; padding:0; scrollbar-width:none; pointer-events:none; }
.rms-one .ro-action-chips::-webkit-scrollbar { display:none; }
.rms-one .ro-action-chip { position:relative; flex:0 0 var(--ro-preset-card-size); width:var(--ro-preset-card-size); min-width:var(--ro-preset-card-size); height:var(--ro-preset-card-size); padding:0; border-radius:12px; overflow:hidden; background:var(--col); border:1px solid var(--border); pointer-events:auto;
  color:var(--muted2); font-size:clamp(7px,calc(var(--ro-preset-card-size) * .11),10px); font-weight:600; cursor:pointer; display:flex; flex-direction:column; justify-content:flex-end; }
.rms-one .ro-action-chip[draggable="true"] { cursor:grab; }
.rms-one .ro-action-chip.is-dragging { opacity:.42; cursor:grabbing; }
.rms-one .ro-action-chip.is-drop-target { z-index:4; }
.rms-one .ro-action-chip.is-drop-target::after { content:""; position:absolute; z-index:4; inset:0; border:2px solid var(--pulse-glow); border-radius:9px; pointer-events:none; box-shadow:inset 0 0 14px color-mix(in srgb, var(--pulse-glow) 28%, transparent), 0 0 12px color-mix(in srgb, var(--pulse-glow) 82%, transparent), 0 0 24px color-mix(in srgb, var(--pulse-glow) 48%, transparent); }
.rms-one .ro-action-chip:hover,
.rms-one .ro-action-chip.ro-hover-lift { background:var(--col); color:var(--txt-2); border-color:var(--border); }
.rms-one .ro-action-chip.is-active { height:var(--ro-preset-card-size); transform:none; z-index:3;
  background:var(--col); color:var(--txt-hi); border-color:var(--border-hi); box-shadow:0 16px 28px rgba(0,0,0,.42), inset 0 0 0 1px rgba(255,255,255,.025); }
.rms-one.ro-neon .ro-action-chip.is-active { border-color:var(--neon); }
.rms-one .ro-action-chip.is-custom { z-index:2; overflow:visible; border-style:dashed; }
.rms-one .ro-action-chip.is-custom.is-active { border-style:solid; }
.rms-one .ro-action-chip.is-custom .ro-action-card-preview { border-radius:8px 8px 0 0; }
.rms-one .ro-action-chip.is-custom .ro-action-custom-label { border-radius:0 0 8px 8px; }
.rms-one .ro-action-card-preview { position:absolute; inset:0 0 clamp(20px,calc(var(--ro-preset-card-size) * .33),26px); overflow:hidden; background:transparent; }
.rms-one .ro-action-card-media { position:absolute; inset:0; background:center / contain no-repeat; }
.rms-one .ro-action-card-before { clip-path:inset(0); }
/* Photo cards rest at a tenth of full opacity so the row reads as one quiet grid.
 * Hover and selection restore the preview, while the shared horizontal slot
 * keeps every following card on the same viewport-aligned step. */
.rms-one .ro-action-card-media { opacity:.1; transition:opacity .16s ease; }
.rms-one .ro-action-chip:hover .ro-action-card-media,
.rms-one .ro-action-chip.ro-hover-lift .ro-action-card-media,
.rms-one .ro-action-chip.is-active .ro-action-card-media { opacity:1; }
.rms-one .ro-action-card-divider { position:absolute; top:0; bottom:0; left:50%; width:1px; background:rgba(255,255,255,.8); box-shadow:0 0 3px rgba(0,0,0,.55); transform:translateX(-.5px); opacity:0; transition:opacity .12s ease; }
.rms-one .ro-action-card-preview.is-empty .ro-action-card-divider { display:none; }
/* Preset cards can drop the photo and render as vector art instead. Exactly
 * one tone follows the theme (--ro-vector-theme-color); every other colour is
 * fixed so a row of 17 cards reads as one set under any theme. */
.rms-one .ro-action-card-preview.is-vector {
  --ro-vector-accent:var(--ro-vector-theme-color, #77b8d0);
  --ro-vector-ink:#b9bdc6; --ro-vector-line:#cfd2d8; --ro-vector-knock:#1e1f24;
  display:grid; place-items:center;
}
.rms-one .ro-action-card-vector { display:block; width:66%; height:66%; overflow:visible; }
.rms-one .ro-vector-line { background:transparent; }
.rms-one .ro-vector-line .ro-action-card-vector { width:clamp(15px,25%,22px); height:clamp(15px,25%,22px); color:var(--muted); }
.rms-one .ro-action-chip:hover .ro-vector-line .ro-action-card-vector { color:var(--muted2); }
.rms-one .ro-action-chip.is-active .ro-vector-line .ro-action-card-vector { color:var(--acc); }
.rms-one .ro-action-chip.is-active .ro-vector-line .ro-action-card-vector { width:clamp(16px,27%,24px); height:clamp(16px,27%,24px); }
.rms-one .ro-vector-line .ro-action-card-ph { color:var(--muted); }
.rms-one .ro-action-chip:hover .ro-vector-line .ro-action-card-ph { color:var(--muted2); }
.rms-one .ro-action-chip.is-active .ro-vector-line .ro-action-card-ph { color:var(--acc); }
.rms-one .ro-action-card-vector .ro-v-a,
.rms-one .ro-action-card-vector .ro-v-b,
.rms-one .ro-action-card-vector .ro-v-ln,
.rms-one .ro-action-card-vector .ro-v-lnb,
.rms-one .ro-action-card-vector .ro-v-in { stroke-linecap:round; stroke-linejoin:round; }
/* Contour: one stroke weight, accent only on the element doing the work. */
.rms-one .ro-vector-line .ro-v-a { fill:none; stroke:var(--ro-vector-line); stroke-width:4; }
.rms-one .ro-vector-line .ro-v-b { fill:none; stroke:var(--ro-vector-accent); stroke-width:4; }
.rms-one .ro-vector-line .ro-v-ln { fill:none; stroke:var(--ro-vector-line); stroke-width:4; }
.rms-one .ro-vector-line .ro-v-lnb { fill:none; stroke:var(--ro-vector-accent); stroke-width:4; }
.rms-one .ro-vector-line .ro-v-in { fill:none; stroke:var(--ro-vector-line); stroke-width:3; opacity:.75; }
.rms-one .ro-vector-line .ro-v-eye { fill:var(--ro-vector-line); }
.rms-one .ro-vector-line .ro-v-dot { fill:var(--ro-vector-accent); }
.rms-one .ro-vector-line .ro-v-ghost { opacity:.45; stroke-dasharray:7 6; }
/* Flat duotone: the same geometry filled, detail lines knocked out in card ink. */
.rms-one .ro-vector-solid .ro-v-a { fill:var(--ro-vector-ink); stroke:none; }
.rms-one .ro-vector-solid .ro-v-b { fill:var(--ro-vector-accent); stroke:none; }
.rms-one .ro-vector-solid .ro-v-ln { fill:none; stroke:var(--ro-vector-ink); stroke-width:4; }
.rms-one .ro-vector-solid .ro-v-lnb { fill:none; stroke:var(--ro-vector-accent); stroke-width:4; }
.rms-one .ro-vector-solid .ro-v-in { fill:none; stroke:var(--ro-vector-knock); stroke-width:3.6; }
.rms-one .ro-vector-solid .ro-v-eye { fill:var(--ro-vector-knock); }
.rms-one .ro-vector-solid .ro-v-dot { fill:var(--ro-vector-accent); }
.rms-one .ro-vector-solid .ro-v-ghost { opacity:.3; }
/* Scenes and splits are full-bleed illustrations, so they own the backdrop. */
.rms-one .ro-action-card-preview.ro-vector-scene,
.rms-one .ro-action-card-preview.ro-vector-split { background:#23252b; }
.rms-one .ro-vector-scene .ro-action-card-vector,
.rms-one .ro-vector-split .ro-action-card-vector { width:100%; height:100%; }
.rms-one .ro-action-card-vector .ro-s-wall { fill:#34373f; }
.rms-one .ro-action-card-vector .ro-s-floor { fill:#23252b; }
.rms-one .ro-action-card-vector .ro-s-obj { fill:#565b66; }
.rms-one .ro-action-card-vector .ro-s-obj2 { fill:#666c78; }
.rms-one .ro-action-card-vector .ro-s-hi { fill:#b9bdc6; }
.rms-one .ro-action-card-vector .ro-s-ink { fill:#15161a; }
.rms-one .ro-action-card-vector .ro-s-white { fill:#ffffff; }
.rms-one .ro-action-card-vector .ro-s-acc { fill:var(--ro-vector-accent); }
.rms-one .ro-action-card-vector .ro-s-accsoft { fill:var(--ro-vector-accent); opacity:.24; }
.rms-one .ro-action-card-vector .ro-s-glow { fill:#ffffff; opacity:.1; }
.rms-one .ro-action-card-vector .ro-s-shadow { fill:#000000; opacity:.3; }
.rms-one .ro-action-card-vector .ro-s-edge { fill:none; stroke:var(--ro-vector-accent); stroke-width:2;
  stroke-linecap:round; stroke-linejoin:round; }
.rms-one .ro-action-card-vector .ro-s-dash { fill:none; stroke:var(--ro-vector-accent); stroke-width:2;
  stroke-dasharray:5 4; stroke-linecap:round; }
.rms-one .ro-action-card-vector .ro-s-line { fill:none; stroke:#6a707b; stroke-width:2.4;
  stroke-linecap:round; stroke-linejoin:round; }
.rms-one .ro-action-card-vector .ro-s-hair { fill:none; stroke:#aab0ba; stroke-width:2;
  stroke-linecap:round; stroke-linejoin:round; }
/* Before/after: the left half is the untouched room, drained of colour. */
.rms-one .ro-action-card-vector .ro-s-mono { filter:grayscale(1) brightness(.85); }
.rms-one .ro-action-card-vector .ro-s-splitline { fill:none; stroke:#16171a; stroke-width:3.4; }
.rms-one .ro-action-card-vector .ro-s-splitedge { fill:none; stroke:var(--ro-vector-accent); stroke-width:1.4; opacity:.85; }
.rms-one .ro-action-custom-label { position:relative; z-index:1; width:100%; min-height:clamp(20px,calc(var(--ro-preset-card-size) * .33),26px); box-sizing:border-box; display:flex; align-items:center; justify-content:center; padding:4px; background:transparent; text-align:center; line-height:1.15; overflow-wrap:anywhere; pointer-events:none; }
.rms-one .ro-action-rename { width:100%; min-width:62px; height:20px; padding:0 4px; border:0; border-radius:4px;
  background:rgba(0,0,0,.18); color:inherit; font:inherit; outline:1px solid rgba(255,255,255,.22); }
.rms-one .ro-action-delete { position:absolute; right:-8px; top:4px; width:16px; height:16px; display:grid; place-items:center; box-sizing:border-box; padding:0;
  border-radius:50%; background:#542f34; border:1px solid #8d4c55; color:#ffd7dc; font:700 12px/1 Arial,sans-serif; text-align:center;
  opacity:0; pointer-events:none; transform:scale(.85); transition:opacity .12s,transform .12s; z-index:2; }
.rms-one .ro-action-chip.is-custom:hover .ro-action-delete { opacity:1; pointer-events:auto; transform:scale(1); }
.rms-one .ro-action-add { color:var(--muted); border-style:dashed; align-items:center; justify-content:flex-end; }
.rms-one .ro-action-add svg { position:absolute; top:25%; width:clamp(15px,25%,22px); height:clamp(15px,25%,22px); }
.rms-one .ro-action-add:hover { color:var(--acc); }
.rms-one .ro-target-row .ro-prompt-lbl { width:42px; }
.rms-one .ro-spacer { flex:1; }
.rms-one .ro-presetbtn.is-active { background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); border-color:color-mix(in srgb, var(--acc) 72%, var(--border)); }
/* prompt block — it lives in the right-hand column now, not in a band that
 * ran the full width under the viewport. */
.rms-one .ro-side-prompt { display:flex; flex-direction:column; gap:6px; margin-bottom:12px; }
.rms-one .ro-side-prompt-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.rms-one .ro-side-prompt-folder { width:24px; height:24px; flex:0 0 24px; display:flex; align-items:center; justify-content:center;
  padding:0; border:1px solid var(--border); border-radius:7px; background:var(--pill); color:var(--muted2); cursor:pointer; }
.rms-one .ro-side-prompt-folder:hover { background:var(--pill-hi); color:var(--txt-hi); }
.rms-one .ro-side-prompt-folder svg { width:13px; height:13px; }
.rms-one .ro-prompt-mode-switch { display:grid; grid-template-columns:1fr 1fr; gap:3px; padding:3px; border-radius:9px; background:var(--surf-deep); }
.rms-one .ro-prompt-mode-btn { height:26px; min-width:0; padding:0 6px; border:0; border-radius:7px; background:transparent;
  color:var(--muted2); font-size:10px; font-weight:700; white-space:nowrap; cursor:pointer; }
.rms-one .ro-prompt-mode-btn:hover { color:var(--txt-hi); background:var(--surf-hi); }
.rms-one .ro-prompt-mode-btn.is-active { background:var(--btn-on-bg); color:var(--btn-on-fg); box-shadow:inset 0 0 0 1px var(--btn-on-border); }
.rms-one .ro-side-prompt .ro-target-row { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:center; gap:8px;
  height:30px; padding:0 9px; border:1px solid var(--border); border-radius:9px; background:var(--surf); }
.rms-one .ro-side-prompt .ro-prompt-lbl { margin:0; }
.rms-one .ro-side-prompt .ro-target-input { width:100%; height:100%; min-width:0; padding:0; border:0; outline:0;
  background:transparent; color:var(--txt); font-size:11px; }
.rms-one .ro-side-prompt textarea { width:100%; height:104px; resize:vertical; padding:9px; border:1px solid var(--border);
  border-radius:9px; background:var(--surf-deep); color:var(--txt); font:11px/1.5 var(--sans); outline:0; }
.rms-one .ro-side-prompt textarea:focus { border-color:var(--border-hi); }
.rms-one .ro-side-prompt textarea[readonly] { color:var(--muted2); }
.rms-one .ro-side-prompt:has(.has-two-targets) { container-type:inline-size; container-name:prompt-panel; }
.rms-one .ro-side-prompt-head .ro-target-row[hidden] { display:none!important; }
.rms-one .ro-side-prompt-head.has-two-targets > .ro-target-row { flex:1; min-width:0; }
.rms-one .ro-side-prompt-head.has-two-targets .ro-prompt-lbl { width:auto; white-space:nowrap; }
@container prompt-panel (max-width:440px) {
  .rms-one .ro-side-prompt-head.has-two-targets { flex-wrap:wrap; }
  .rms-one .ro-side-prompt .ro-side-prompt-head.has-two-targets > .ro-target-row.ro-target-out-row { order:3; flex-basis:100%; }
}
.rms-one .ro-side-prompt textarea::placeholder { color:var(--dim); }
/* The cards have their own strip below the viewport instead of covering it. */
.rms-one .ro-dock { position:relative; flex:0 0 auto; width:100%; z-index:9; display:flex; align-items:flex-end; min-width:0;
  gap:var(--ro-preset-card-gap); height:var(--ro-preset-card-size); background:transparent; border:0; box-shadow:none; pointer-events:none; }
.rms-one .ro-presetbtn { display:flex; align-items:center; gap:5px; height:26px; padding:0 10px; border-radius:8px; background:var(--pill);
  border:1px solid var(--border); color:var(--txt-2); font-size:10.5px; font-weight:600; cursor:pointer; }
.rms-one .ro-presetbtn:hover { background:var(--pill-hi); color:var(--txt-hi); }

/* seed */
.rms-one .ro-input { height:32px; padding:0 9px; border-radius:8px; background:var(--surf); border:1px solid var(--border);
  color:var(--txt-2); font-family:var(--mono); font-size:12px; outline:none; }
.rms-one .ro-input:focus { border-color:var(--border-hi); }

/* bottom */
.rms-one .ro-bottom { display:none; }
.rms-one .ro-status-dot { width:7px; height:7px; border-radius:50%; background:var(--dim); flex-shrink:0; }
.rms-one .ro-status-dot.ok { background:var(--acc); }
.rms-one .ro-status-dot.err { background:#d4756b; }
.rms-one .ro-status-dot.busy { background:var(--acc); }

/* controls */
.rms-one .ro-label { font:600 10px var(--mono); letter-spacing:.14em; text-transform:uppercase; color:var(--muted); margin:0 0 8px;
  position:relative; display:flex; justify-content:center; align-items:center; }
.rms-one .ro-label > span:first-child { flex:1; min-width:0; text-align:center; }
.rms-one .ro-label .v { position:absolute; right:0; top:0; color:var(--acc); font-weight:600; }
.rms-one .ro-block { margin-bottom:16px; }
.rms-one .ro-toggle-block { margin-bottom:var(--control-gap); }
.rms-one .ro-mode-workflow-block { margin-bottom:0; padding-top:0; }
.rms-one .ro-mode-workflow-open { height:42px; min-height:42px; color:var(--acc); border-style:dashed; }
.rms-one .ro-clear-mask { height:42px; min-height:42px; }
.rms-one .ro-workflow-notice { flex:none; width:100%; text-align:left; font:inherit; font-size:11px; line-height:1.4; padding:6px 8px; border:1px solid #877f59; border-radius:6px; background:transparent; color:var(--txt); cursor:pointer; }
.rms-one .ro-note { font-size:11px; color:var(--muted2); line-height:1.6; }
.rms-one .ro-note code { background:var(--border); padding:1px 5px; border-radius:4px; font-family:var(--mono); font-size:10px; }
.rms-one .ro-seg { display:grid; gap:var(--control-gap); }
.rms-one .ro-chip { height:32px; display:flex; align-items:center; justify-content:center; border:1px solid var(--border);
  border-radius:8px; background:var(--surf); color:var(--muted2); font:600 11px var(--mono); cursor:pointer; }
.rms-one .ro-chip:hover { color:var(--txt-2); background:var(--surf-hi); }
.rms-one .ro-chip.ro-chip-icon { padding:0; }
.rms-one .ro-chip.ro-chip-icon svg { display:block; }
.rms-one .ro-chip.is-active { color:var(--acc); background:color-mix(in srgb, var(--acc) 12%, var(--surf)); border-color:color-mix(in srgb, var(--acc) 72%, var(--border)); }
/* All range inputs inside the Multinode panel — main control sliders
 * (.ro-range) plus the native sliders embedded in T2I/Outpaint controls
 * (.ro-op-slider input) — share one look so the panel reads consistent. */
.rms-one input[type=range].ro-range,
.rms-one .ro-op-slider input[type=range] {
  -webkit-appearance:none; appearance:none; width:100%; height:6px;
  background:var(--range-track); border-radius:3px; outline:none; cursor:pointer; margin:0;
}
.rms-one input[type=range].ro-range::-webkit-slider-thumb,
.rms-one .ro-op-slider input[type=range]::-webkit-slider-thumb {
  -webkit-appearance:none; appearance:none; width:14px; height:14px; border-radius:50%;
  background:var(--acc); border:none; cursor:pointer; box-shadow:0 1px 4px rgba(0,0,0,.55);
}
.rms-one input[type=range].ro-range::-moz-range-thumb,
.rms-one .ro-op-slider input[type=range]::-moz-range-thumb {
  width:14px; height:14px; border-radius:50%; background:var(--acc);
  border:none; cursor:pointer; box-shadow:0 1px 4px rgba(0,0,0,.55);
}
.rms-one .ro-op-slider input[type=range] { accent-color:var(--acc); }
.rms-one .ro-btn { display:flex; align-items:center; justify-content:center; gap:6px; height:32px; padding:0 12px; border:1px solid var(--btn-border);
  border-radius:8px; background:var(--btn-bg); color:var(--btn-fg); font-size:11px; font-weight:600; cursor:pointer; width:100%; }
.rms-one .ro-btn:hover { background:var(--btn-bg-hover); color:var(--btn-fg-hover); }
.rms-one .ro-btn.is-active { background:var(--btn-on-bg); color:var(--btn-on-fg); border-color:var(--btn-on-border); box-shadow:var(--btn-on-shadow); }
.rms-one .ro-btn.is-active:hover { background:var(--btn-on-bg-hover); color:var(--btn-on-fg); filter:var(--btn-on-filter); }
.rms-one .ro-btn.is-disabled { opacity:.38; cursor:default; pointer-events:none; }
.rms-one .ro-btn.is-disabled:hover { background:var(--surf); color:var(--txt-2); }
.rms-one .ro-toggle-row { display:flex; align-items:center; justify-content:space-between; gap:10px; height:42px; background:var(--surf); border:1px solid var(--border); border-radius:8px; padding:0 11px; }
.rms-one .ro-toggle-row .tl { display:flex; flex-direction:column; gap:2px; min-width:0; }
.rms-one .ro-toggle-row .tl b { font-size:11.5px; font-weight:600; color:var(--txt-2); }
.rms-one .ro-toggle-row .tl s { font-size:10px; color:var(--muted); text-decoration:none; }
.rms-one .ro-toggle { width:36px; height:20px; border-radius:10px; position:relative; cursor:pointer; flex-shrink:0; background:var(--toggle-bg); transition:background .15s; }
.rms-one .ro-toggle.on { background:var(--acc); }
.rms-one .ro-toggle .knob { position:absolute; top:2px; left:2px; width:16px; height:16px; border-radius:50%; background:#fff; transition:left .15s; box-shadow:0 1px 2px rgba(0,0,0,.4); }
.rms-one .ro-toggle.on .knob { left:18px; }
.rms-one .ro-toggle-row.is-locked { opacity:.55; cursor:not-allowed; }
.rms-one .ro-toggle-row.is-locked .ro-toggle { cursor:not-allowed; background:var(--toggle-bg) !important; }
.rms-one .ro-toggle-row.is-locked .tl s { color:var(--acc); font-style:italic; }
.rms-one .ro-cmp-model-row { margin-bottom:8px; }
.rms-one .ro-cmp-model-row .ro-toggle-label { flex-shrink:0; font-size:11.5px; font-weight:600; color:var(--txt-2); }
.rms-one .ro-cmp-model-row .ro-cmp-model-select { flex:1; min-width:0; height:28px; padding:0 8px; border-radius:8px;
  background:var(--surf-deep); border:1px solid var(--border); color:var(--txt-2); font-size:11.5px; font-family:var(--sans); outline:none; }
.rms-one .ro-cmp-model-row .ro-cmp-model-select:disabled { opacity:.55; }
.rms-one .ro-cmp-model-row .ro-cmp-model-select.is-hidden { display:block !important; }

/* upload slots */
.rms-one .ro-uploads { display:flex; gap:var(--control-gap); margin-bottom:var(--control-gap); }
.rms-one .ro-slot-wrap { flex:1; display:flex; flex-direction:column; gap:6px; }
.rms-one .ro-slot { aspect-ratio:1; border-radius:10px; background:var(--surf-deep); border:1px dashed var(--border-hi);
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; cursor:pointer; color:var(--muted); overflow:hidden; position:relative; }
.rms-one .ro-slot:hover { border-color:var(--acc); color:var(--muted2); }
.rms-one .ro-slot.is-dragover,
.rms-one .ro-stage.is-dragover,
.rms-one .ro-preview-cell.is-dragover,
.rms-one .ro-control-cell.is-dragover {
  border-color:var(--acc) !important;
  box-shadow:inset 0 0 0 1px var(--acc), inset 0 0 22px -10px var(--acc);
}
.rms-one .ro-slot img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
.rms-one .ro-slot .ph { font-size:9px; letter-spacing:.08em; text-transform:uppercase; z-index:1; }
.rms-one .ro-slot-cap { font:9px var(--mono); letter-spacing:.1em; color:var(--muted); text-align:center; text-transform:uppercase; }
.rms-one .ro-slot-paste { margin:0; padding:5px 10px; min-height:26px; border:0; border-radius:8px; background:var(--surf); cursor:pointer; }
.rms-one .ro-slot-paste .ro-slot-paste-text { display:none; }
.rms-one .ro-slot-paste:is(:hover,:focus-visible) .ro-slot-name { display:none; }
.rms-one .ro-slot-paste:is(:hover,:focus-visible) .ro-slot-paste-text { display:inline; }
.rms-one .ro-slot-paste:focus-visible { outline:1px solid var(--acc); outline-offset:2px; }
.rms-one .ro-slot-paste[aria-busy="true"] { opacity:.65; cursor:wait; }
.rms-one .ro-slot-paste[data-paste-shortcut] .ro-slot-name,
.rms-one .ro-slot-paste[data-paste-shortcut] .ro-slot-paste-text { display:none; }
.rms-one .ro-slot-paste[data-paste-shortcut]::after { content:"Ctrl+V"; color:var(--acc); }
.rms-one .ro-slot-wrap { position:relative; }
.rms-one .ro-slot-size-cap, .rms-one .ro-outpaint-size-topcap { position:absolute; top:-12px; left:0; right:0; z-index:8; font:9px var(--mono); color:var(--muted2); text-align:center; white-space:nowrap; pointer-events:none; }
.rms-one .ro-outpaint-size-slot { cursor:default; background:transparent; }
.rms-one .ro-outpaint-size-slot:hover { border-color:var(--border-hi); color:var(--muted); }
.rms-one .ro-outpaint-size-slot .ro-op-cell { position:absolute; inset:0; }
.rms-one .ro-outpaint-size-slot .ro-op-out { max-width:calc(100% - 14px); max-height:calc(100% - 14px); background:transparent; }
.rms-one .ro-slot-x { position:absolute; top:6px; right:6px; width:20px; height:20px; border-radius:50%;
  background:var(--pill); border:1px solid var(--border-hi); color:var(--txt);
  display:flex; align-items:center; justify-content:center; font:16px var(--sans); line-height:1; cursor:pointer; z-index:2; }
.rms-one .ro-slot-x:hover { background:var(--acc); color:var(--acc-txt); border-color:var(--acc); }
/* Keep the sampler in the shared viewport area so split layouts cannot move
 * its floating preview to the right-hand result pane. */
.rms-one .ro-live-sampler { position:absolute; inset:0; z-index:30; overflow:hidden; background:var(--col);
  display:none; align-items:center; justify-content:center; color:var(--dim); pointer-events:none; }
.rms-one .ro-live-sampler.show { display:flex; }
.rms-one .ro-live-sampler img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; display:none; background:transparent; z-index:1; }
.rms-one .ro-live-sampler.has-image img { display:block; }
.rms-one .ro-live-sampler .ro-live-sampler-empty { position:relative; z-index:1; font:700 9px var(--mono);
  letter-spacing:.12em; text-transform:uppercase; text-align:center; color:var(--muted); }
.rms-one .ro-live-sampler.has-image .ro-live-sampler-empty { display:none; }
.rms-one .ro-live-sampler .ro-live-sampler-cap { position:absolute; left:12px; top:12px; z-index:8; padding:4px 8px; border-radius:6px;
  background:rgba(14,15,17,.88); border:1px solid rgba(255,255,255,.10); color:#f5f5f7;
  font:700 8.5px var(--mono); letter-spacing:.1em; text-transform:uppercase; }

/* outpaint controls */
.rms-one .ro-format-pickers { display:grid; grid-template-columns:repeat(var(--ro-format-columns, 1), minmax(0,1fr)); gap:var(--control-gap); margin:0 0 var(--control-gap); }
.rms-one .ro-format-picker { position:relative; min-width:0; }
.rms-one .ro-format-trigger { width:100%; height:42px; min-width:0; padding:6px 26px; position:relative;
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; border-radius:8px;
  background:var(--surf); border:1px solid var(--border); color:var(--txt-2); cursor:pointer; text-align:center; }
.rms-one .ro-format-trigger:hover, .rms-one .ro-format-picker.is-open .ro-format-trigger { background:var(--surf-hi); border-color:var(--border-hi); }
.rms-one .ro-format-trigger::after { content:""; position:absolute; right:9px; top:50%; width:6px; height:6px;
  border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor; transform:translateY(-66%) rotate(45deg); color:var(--muted2); transition:transform .15s ease; }
.rms-one .ro-format-picker.is-open .ro-format-trigger::after { transform:translateY(-30%) rotate(225deg); }
.rms-one .ro-format-trigger-label { width:100%; max-width:100%; overflow:hidden; text-overflow:ellipsis; color:var(--muted); font:700 9.5px var(--mono); letter-spacing:.1em; text-transform:uppercase; text-align:center; }
.rms-one .ro-format-trigger-value { width:100%; max-width:100%; overflow:hidden; text-overflow:ellipsis; color:var(--txt-2); font:650 11.5px var(--sans); white-space:nowrap; text-align:center; }
.rms-one .ro-format-menu { position:absolute; z-index:90; top:calc(100% + 6px); left:0; display:none; width:max(100%, 174px); box-sizing:border-box;
  padding:5px; border-radius:9px; background:var(--card); border:1px solid var(--border-hi); box-shadow:0 16px 34px -14px rgba(0,0,0,.68); }
.rms-one .ro-format-picker.is-open .ro-format-menu { display:flex; flex-direction:column; gap:2px; }
.rms-one .ro-format-picker.is-align-end .ro-format-menu { left:auto; right:0; }
.rms-one .ro-format-picker.is-align-center .ro-format-menu { left:50%; right:auto; transform:translateX(-50%); }
.rms-one .ro-format-pickers.ro-format-pickers-up .ro-format-menu { top:auto; bottom:calc(100% + 6px); }
.rms-one .ro-generation-pickers .ro-format-trigger { padding-left:20px; padding-right:20px; }
.rms-one .ro-generation-pickers .ro-format-trigger::after { right:7px; }
.rms-one .ro-generation-pickers .ro-format-trigger-label { font-size:9.5px; letter-spacing:.1em; white-space:nowrap; }
.rms-one .ro-generation-pickers .ro-format-trigger-value { font-size:10.5px; }
.rms-one .ro-format-seed-edit { display:flex; flex-direction:column; gap:5px; margin-top:3px; padding:7px; border-top:1px solid var(--border); }
.rms-one .ro-format-seed-edit > span { color:var(--muted); font:700 8px var(--mono); letter-spacing:.1em; text-transform:uppercase; }
.rms-one .ro-format-seed-edit .ro-input { width:100%; }
.rms-one .ro-format-option { width:100%; min-height:30px; box-sizing:border-box; padding:5px 7px; display:grid;
  grid-template-columns:20px minmax(0,1fr) auto; gap:7px; align-items:center; border:0; border-radius:6px;
  background:transparent; color:var(--muted2); cursor:pointer; text-align:left; }
.rms-one .ro-format-option:hover { background:var(--surf-hi); color:var(--txt-2); }
.rms-one .ro-format-option.is-active { background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); }
.rms-one .ro-format-option-icon { width:20px; height:16px; display:flex; align-items:center; justify-content:center; color:currentColor; }
.rms-one .ro-format-option-icon::before { content:""; width:10px; height:10px; box-sizing:border-box; border:1.4px solid currentColor; border-radius:2px; }
.rms-one .ro-format-option-icon.is-ratio::before { width:var(--ro-ratio-w, 12px); height:var(--ro-ratio-h, 12px); border-radius:1.5px; }
.rms-one .ro-format-option-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:600 10.5px var(--sans); }
.rms-one .ro-format-option-detail { color:var(--muted); font:9px var(--sans); white-space:nowrap; }
.rms-one .ro-format-option.is-active .ro-format-option-detail { color:currentColor; opacity:.78; }
.rms-one .ro-op-grid { display:flex; flex-direction:column; gap:var(--control-gap); align-items:stretch; margin:0 0 var(--control-gap); }
.rms-one .ro-op-size-card { gap:0; background:var(--surf); border:1px solid var(--border); border-radius:8px; overflow:hidden; }
.rms-one .ro-op-size-card > .ro-op-preview { background:transparent; border:0; border-radius:0; }
.rms-one .ro-op-size-card > .ro-op-slider-grid { background:transparent; border:0; border-radius:0; padding:0 8px 8px; }
.rms-one .ro-op-preview-anchor { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:var(--control-gap); align-items:stretch; }
.rms-one .ro-op-anchor-slider-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:var(--control-gap); align-items:stretch; }
.rms-one .ro-op-anchor-controls { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:var(--control-gap); align-items:center; background:var(--surf); border:1px solid var(--border); border-radius:8px; padding:8px; }
.rms-one .ro-op-anchor-controls .ro-op-slider-grid,
.rms-one .ro-op-anchor-controls .ro-op-anchorbox { background:transparent; border:0; border-radius:0; padding:0; }
.rms-one .ro-op-anchor-controls .ro-op-slider-grid { align-self:stretch; }
.rms-one .ro-op-anchor-controls .ro-op-slider-pair { grid-template-columns:minmax(0,1fr); gap:0; }
.rms-one .ro-op-preview { display:flex; align-items:center; justify-content:center; padding:8px; background:var(--surf); border:1px solid var(--border); border-radius:8px; min-height:112px; overflow:hidden; }
.rms-one .ro-op-cell { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; min-width:0; }
.rms-one .ro-op-in, .rms-one .ro-op-out { max-width:104px; max-height:64px; background:var(--surf); border:1px solid var(--border-hi); border-radius:4px; }
/* Output preview rectangle and inner source indicator stay theme-neutral
 * (muted gray) instead of pulling in the accent — the accent should mean
 * "active control", not "this is a passive preview shape". */
.rms-one .ro-op-out { position:relative; overflow:hidden; background:rgba(127,127,127,.15); border:1px dashed var(--muted2); }
.rms-one .ro-op-source-in-output { position:absolute; background:rgba(127,127,127,.32); border:1px solid var(--muted2); border-radius:3px; min-width:4px; min-height:4px; }
.rms-one .ro-op-arrow { color:var(--muted); font-size:14px; text-align:center; }
.rms-one .ro-op-cap { font:9px var(--mono); color:var(--muted2); text-align:center; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rms-one .ro-op-anchorbox { display:flex; flex-direction:column; gap:5px; align-items:center; background:var(--surf-deep); border:1px solid var(--border); border-radius:8px; padding:8px; }
.rms-one .ro-op-anchor { display:grid; grid-template-columns:repeat(3, 26px); grid-template-rows:repeat(3, 26px); gap:4px; }
.rms-one .ro-op-anchor-cell { background:var(--surf); border:1px solid var(--border); border-radius:4px; display:flex; align-items:center; justify-content:center; font-size:13px; cursor:pointer; color:var(--muted2); }
.rms-one .ro-op-anchor-cell:hover { background:var(--surf-hi); }
.rms-one .ro-op-anchor-cell.is-active { background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc); border-color:color-mix(in srgb, var(--acc) 72%, var(--border)); }
/* Solid-active themes swap the button contract instead of restating it, so
   the embedded editors follow along without knowing this theme exists. */
.rms-one.ro-solid-active {
  --btn-on-bg:var(--active-fill); --btn-on-fg:var(--active-fill-txt);
  --btn-on-border:color-mix(in srgb, var(--active-fill) 82%, var(--border));
  --btn-on-shadow:inset 0 1px 0 color-mix(in srgb, white 34%, transparent), 0 2px 9px -6px color-mix(in srgb, var(--active-fill) 88%, transparent);
  --btn-on-bg-hover:var(--active-fill); --btn-on-filter:brightness(1.05);
}
.rms-one.ro-solid-active .ro-rail-btn.is-active,
.rms-one.ro-solid-active .ro-presetbtn.is-active,
.rms-one.ro-solid-active .ro-chip.is-active,
.rms-one.ro-solid-active .ro-format-option.is-active,
.rms-one.ro-solid-active .ro-op-anchor-cell.is-active,
.rms-one.ro-solid-active .ro-iconbtn.is-active,
.rms-one.ro-solid-active .ro-iconbtn.ro-fullscreen-btn.is-active,
.rms-one.ro-solid-active .ro-generate:not([disabled]),
.rms-one.ro-solid-active .ro-stop-generate.ro-pulse:not([disabled]),
.rms-one.ro-solid-active .ro-btn.ro-editor-action,
.rms-one.ro-solid-active .ro-btn.ro-editor-open-pulse,
.rms-one.ro-solid-active .ro-btn.ro-editor-save-exit {
  background:var(--active-fill); color:var(--active-fill-txt);
  border-color:color-mix(in srgb, var(--active-fill) 82%, var(--border));
  box-shadow:inset 0 1px 0 color-mix(in srgb, white 34%, transparent), 0 2px 9px -6px color-mix(in srgb, var(--active-fill) 88%, transparent);
}
.rms-one.ro-solid-active .ro-rail-btn.is-active:hover,
.rms-one.ro-solid-active .ro-presetbtn.is-active:hover,
.rms-one.ro-solid-active .ro-chip.is-active:hover,
.rms-one.ro-solid-active .ro-format-option.is-active:hover,
.rms-one.ro-solid-active .ro-op-anchor-cell.is-active:hover,
.rms-one.ro-solid-active .ro-iconbtn.is-active:hover,
.rms-one.ro-solid-active .ro-iconbtn.ro-fullscreen-btn.is-active:hover,
.rms-one.ro-solid-active .ro-generate:not([disabled]):hover,
.rms-one.ro-solid-active .ro-stop-generate.ro-pulse:not([disabled]):hover,
.rms-one.ro-solid-active .ro-btn.ro-editor-action:hover,
.rms-one.ro-solid-active .ro-btn.ro-editor-open-pulse:hover,
.rms-one.ro-solid-active .ro-btn.ro-editor-save-exit:hover {
  background:var(--active-fill); color:var(--active-fill-txt); filter:brightness(1.05);
}
.rms-one .ro-op-slider-grid { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--control-gap); background:var(--surf-deep); border:1px solid var(--border); border-radius:8px; padding:8px; }
.rms-one .ro-op-slider-pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--control-gap); min-width:0; }
.rms-one .ro-op-slider { display:grid; grid-template-columns:12px minmax(0,1fr) 26px; gap:4px; align-items:center; min-width:0; }
.rms-one .ro-op-slider label { color:var(--muted); font:700 8px var(--mono); text-transform:uppercase; }
.rms-one .ro-op-slider span { color:var(--acc); font:700 8px var(--mono); text-align:right; font-variant-numeric:tabular-nums; }
.rms-one .ro-op-slider input { width:100%; min-width:0; accent-color:var(--acc); }
.rms-one .ro-op-slider.axis label, .rms-one .ro-op-slider.axis span { color:var(--acc); }

/* compose paint mode is indicated by the left-panel button only; the bridge host
   must stay neutral so the theme accent does not outline the viewport. */
.rms-one .ro-bridge-host.ro-paint-active { box-shadow:none; }

/* overlays */
.rms-one .ro-overlay { position:absolute; inset:0; z-index:30; background:var(--card); display:none; flex-direction:column; border-radius:0 0 8px 8px; }
.rms-one .ro-overlay.show { display:flex; }
/* Global settings enter from the same edge as the bottom-left gear. */
/* Settings keeps one neutral glass treatment in every theme. Theme presets
 * may recolor controls and accents, but never the drawer's glass surface. */
.rms-one .ro-overlay.ro-drawer {
  display:flex; left:0; right:auto; top:0; bottom:0; width:33.333%; min-width:320px; max-width:520px;
  background:rgba(20,23,28,.74);
  color:#e5e8eb;
  border-right:1px solid rgba(255,255,255,.16);
  box-shadow:24px 0 60px -18px rgba(0,0,0,.52);
  border-radius:0 14px 14px 0;
  backdrop-filter:blur(20px) saturate(130%);
  -webkit-backdrop-filter:blur(20px) saturate(130%);
  transform:translateX(-105%); visibility:hidden; pointer-events:none;
  transition:transform .38s cubic-bezier(.22,.9,.3,1), visibility 0s .38s;
  will-change:transform;
}
.rms-one .ro-overlay.ro-drawer.show { transform:translateX(0); visibility:visible; pointer-events:auto; transition-delay:0s; }
@media (prefers-reduced-motion: reduce) { .rms-one .ro-overlay.ro-drawer { transition:none; } }

/* Generic click pulse — every clickable button briefly inflates its
 * background highlight on click, regardless of Neon UI. Subtle, theme-
 * agnostic; works on dark and light alike. */
@keyframes ro-click-pulse {
  0%   { transform: scale(1);    box-shadow: 0 0 0 0 currentColor; }
  35%  { transform: scale(.96);  box-shadow: 0 0 0 4px rgba(127,127,127,.18); }
  100% { transform: scale(1);    box-shadow: 0 0 0 0 transparent; }
}
.rms-one .ro-clicked { animation: ro-click-pulse .28s ease-out; }

/* Hover animations for primary controls — subtle lift + transition pre-set
 * so existing :hover rules (filter/background) gain easing for free. */
.rms-one .ro-pillbtn, .rms-one .ro-iconbtn, .rms-one .ro-rail-btn, .rms-one .ro-generate, .rms-one .ro-stop-generate,
.rms-one .ro-action-chip, .rms-one .ro-presetbtn, .rms-one .ro-btn, .rms-one .ro-chip, .rms-one .ro-format-trigger,
.rms-one .ro-format-option, .rms-one .ro-op-anchor-cell, .rms-one .ro-models-head, .rms-one .ro-toggle-row {
  transition: background .15s ease, color .15s ease, transform .18s cubic-bezier(.3,.9,.4,1),
              filter .15s ease, box-shadow .2s ease, border-color .15s ease;
}
.rms-one .ro-ov-head { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; }
.rms-one .ro-ov-title { font-size:14px; font-weight:700; color:var(--txt-hi); }
.rms-one .ro-ov-body { flex:1; overflow-y:auto; padding:0 20px 20px; display:flex; flex-direction:column; gap:12px; }
.rms-one .ro-settings-actions { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px; }
.rms-one .ro-settings-actions .ro-btn { min-width:0; padding:0 6px; font-size:10px; white-space:nowrap; }
.rms-one .ro-settings-body { overflow:hidden; min-height:0; }
.rms-one .ro-settings-body .ro-deps-panel { flex:0 0 auto; min-height:0; display:flex; flex-direction:column; margin-bottom:0; }
.rms-one .ro-settings-body .ro-deps-panel.is-open { flex:1 1 auto; min-height:0; }
.rms-one .ro-settings-body .ro-deps-head { flex:0 0 34px; }
.rms-one .ro-settings-body .ro-deps-body { flex:1 1 auto; min-height:0; max-height:none; }
.rms-one .ro-settings-theme { display:flex; flex-direction:column; gap:12px; flex-shrink:0; }
.rms-one .ro-settings-theme .ro-block { margin-bottom:0; }
.rms-one .ro-settings-theme .ro-label { color:var(--acc); }
.rms-one .ro-ov-section { font:600 10px var(--mono); letter-spacing:.14em; text-transform:uppercase; color:var(--muted); margin:8px 0 2px; }
.rms-one .ro-x { width:30px; height:30px; display:flex; align-items:center; justify-content:center; border-radius:8px; background:var(--pill); border:1px solid var(--border); color:var(--txt-2); cursor:pointer; font-size:15px; }
.rms-one .ro-x:hover { background:var(--pill-hi); }
.rms-one .ro-swatches { display:flex; gap:8px; }
.rms-one .ro-swatch { width:26px; height:26px; border-radius:8px; cursor:pointer; border:2px solid transparent; }
.rms-one .ro-swatch.is-active { border-color:var(--txt-hi); }
.rms-one .ro-pill-status { font:9px var(--mono); letter-spacing:.05em; text-transform:uppercase; color:var(--muted); border:1px solid var(--border); border-radius:5px; padding:2px 6px; }
.rms-one .ro-pill-status.on { color:var(--txt-2); border-color:var(--border-hi); }
.rms-one .ro-pill-status.conn { color:var(--acc); border-color:color-mix(in srgb,var(--acc) 35%,transparent); }
/* busy */
.rms-one .ro-busy { position:absolute; inset:0; padding:12px; background:transparent; display:none; flex-direction:column; align-items:center; justify-content:center; gap:16px; z-index:40; pointer-events:none; }
.rms-one .ro-busy.show { display:flex; }
.rms-one .ro-error-notice { position:absolute; left:12px; right:12px; bottom:52px; z-index:55; display:flex; align-items:flex-start; gap:12px; padding:14px 16px; border:1px solid #cf999977; border-radius:16px; background:#302725ed; color:#fff2e9; backdrop-filter:blur(14px); box-shadow:0 8px 24px #0003; font:13px/1.5 var(--sans); }
.rms-one .ro-error-notice[hidden] { display:none!important; }
.rms-one .ro-error-message { flex:1; min-width:0; max-height:min(260px,50vh); overflow:auto; overflow-wrap:anywhere; white-space:pre-wrap; user-select:text; }
.rms-one .ro-error-message strong { display:block; margin-bottom:4px; }
.rms-one .ro-error-message summary { margin-top:8px; cursor:pointer; color:#d6c5bd; }
.rms-one .ro-error-message pre { margin:8px 0 0; font:12px/1.5 Consolas,monospace; white-space:pre-wrap; overflow-wrap:anywhere; }
.rms-one .ro-error-close { display:grid; place-items:center; flex:0 0 28px; width:28px; height:28px; padding:0; border:1px solid #fff3; border-radius:50%; background:#ffffff15; color:inherit; font-size:20px; cursor:pointer; }
.rms-one .ro-error-close:hover { background:#ffffff30; }
.rms-one .ro-busy-label { font:600 11px var(--mono); letter-spacing:.18em; color:var(--acc); text-transform:uppercase; }
.rms-one .ro-busy-bar { position:relative; width:60%; max-width:220px; height:4px; border-radius:3px; background:rgba(255,255,255,.1); overflow:hidden; }
.rms-one .ro-busy-bar i { display:block; height:100%; width:0%; background:var(--acc); transition:width .15s; }
.rms-one .ro-glass { display:flex; flex-direction:column; align-items:center; gap:10px; width:min(280px,70%); padding:14px 20px; border-radius:14px;
  background:rgba(28,30,34,.38); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px);
  border:1px solid rgba(232,228,220,.18); box-shadow:0 12px 32px rgba(0,0,0,.18); animation:ro-popup-pulse 1.45s ease-in-out infinite; }
.rms-one .ro-clipboard-toast { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; z-index:41; opacity:0; visibility:hidden; pointer-events:none; transition:opacity .14s ease, visibility 0s linear .14s; }
.rms-one .ro-clipboard-toast.show { opacity:1; visibility:visible; transition:opacity .14s ease; }
.rms-one .ro-clipboard-toast .ro-glass { width:auto; min-width:176px; }
.rms-one .ro-clipboard-toast-label { font:600 11px var(--mono); letter-spacing:.14em; color:var(--acc); text-transform:uppercase; }
@keyframes ro-popup-pulse {
  0%,100% { background:rgba(28,30,34,.28); border-color:rgba(232,228,220,.14); box-shadow:0 10px 26px rgba(0,0,0,.14); }
  50% { background:rgba(28,30,34,.46); border-color:rgba(232,228,220,.30); box-shadow:0 14px 38px rgba(0,0,0,.28),0 0 18px rgba(232,228,220,.08); }
}

/* model select */
.rms-one .ro-select { width:100%; height:32px; padding:0 8px; border-radius:8px; background:var(--surf); border:1px solid var(--border);
  color:var(--txt-2); font-family:var(--sans); font-size:11.5px; outline:none; cursor:pointer; }
.rms-one .ro-select:focus { border-color:var(--border-hi); }
.rms-one .ro-select option { background:var(--col); color:var(--txt-2); }

/* Manifest-driven model stack. One calm accordion keeps model plumbing out of
 * the everyday controls while preserving the strict vertical rhythm. */
.rms-one .ro-models { margin:0 0 var(--control-gap); border:0; border-radius:8px; background:transparent; overflow:visible; }
.rms-one .ro-models-head { position:relative; height:42px; padding:0 30px; display:flex; align-items:center; justify-content:center;
  color:var(--txt-2); font-size:11px; font-weight:600; cursor:pointer; background:var(--surf); border:1px solid var(--border); border-radius:8px; }
.rms-one .ro-models-label { display:inline-flex; align-items:center; gap:7px; }
.rms-one .ro-models-head:hover { background:var(--surf-hi); }
.rms-one .ro-models.is-open .ro-models-head { border-radius:8px 8px 0 0; }
.rms-one .ro-models-chevron { position:absolute; right:11px; color:var(--muted2); font-size:12px; transition:transform .15s ease; }
.rms-one .ro-models.is-open .ro-models-chevron { transform:rotate(90deg); }
.rms-one .ro-models-body { display:none; padding:10px; flex-direction:column; gap:8px; background:var(--surf-deep); border:1px solid var(--border); border-top:0; border-radius:0 0 8px 8px; }
.rms-one .ro-models.is-open .ro-models-body { display:flex; }
.rms-one .ro-model-group { display:flex; flex-direction:column; gap:7px; }
.rms-one .ro-model-group + .ro-model-group { padding-top:9px; border-top:1px solid var(--border); }
.rms-one .ro-model-group-title { font:600 9px var(--mono); letter-spacing:.13em; text-transform:uppercase; color:var(--muted); }
.rms-one .ro-models-loras { position:relative; }
.rms-one .ro-lora-enabled { width:auto; margin-left:auto; }
.rms-one .is-lora-disabled { opacity:.45; }
.rms-one .ro-model-field { display:grid; grid-template-columns:82px minmax(0,1fr); gap:8px; align-items:center; }
.rms-one .ro-model-field > label { color:var(--muted2); font-size:10.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rms-one .ro-model-field .ro-select { height:29px; min-width:0; }
.rms-one .ro-lora-field { display:grid; grid-template-columns:minmax(0,1fr) 56px 24px; gap:6px; align-items:center; }
.rms-one .ro-lora-strength { height:29px; width:100%; text-align:center; padding:0 4px; }
.rms-one .ro-lora-remove { width:24px; height:24px; display:flex; align-items:center; justify-content:center; border-radius:6px;
  color:var(--muted); background:var(--surf); border:1px solid var(--border); cursor:pointer; }
.rms-one .ro-lora-remove:hover { color:#ffd7dc; border-color:#8d4c55; background:#542f34; }
.rms-one .ro-add-lora { height:32px; color:var(--acc); border-style:dashed; }
.rms-one .ro-deps { display:flex; flex-direction:column; gap:6px; margin-bottom:14px; }
.rms-one .ro-dep-group { margin:6px 2px 1px; color:var(--muted); font:700 9px var(--mono); letter-spacing:.14em; text-transform:uppercase; }
.rms-one .ro-dep-group:first-child { margin-top:1px; }
.rms-one .ro-dep-row { display:grid; grid-template-columns:10px minmax(0,1fr) auto; gap:8px; align-items:center;
  padding:8px; border:1px solid var(--border); border-radius:8px; background:var(--col); }
.rms-one .ro-dep-dot { width:8px; height:8px; border-radius:50%; background:#df6f72; box-shadow:0 0 7px rgba(223,111,114,.45); }
.rms-one .ro-dep-row.is-installed .ro-dep-dot { background:var(--acc); box-shadow:0 0 7px color-mix(in srgb,var(--acc) 50%,transparent); }
.rms-one .ro-dep-row.is-downloading .ro-dep-dot { background:transparent; box-shadow:none; outline:1px solid var(--acc); }
.rms-one .ro-dep-progress { grid-column:2 / -1; min-width:0; padding:0 0 6px; color:var(--muted); font-size:9px; }
.rms-one .ro-dep-progress-caption { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:3px 8px; margin-bottom:5px; }
.rms-one .ro-dep-progress-meta { display:flex; align-items:center; gap:8px; margin-left:auto; }
.rms-one .ro-dep-controls { display:flex; align-items:center; gap:3px; }
.rms-one .ro-dep-controls .ro-btn { width:22px; min-width:22px; height:22px; min-height:22px; padding:0; border-radius:5px; }
.rms-one .ro-dep-controls .ro-btn:disabled { opacity:.45; cursor:default; pointer-events:none; }
.rms-one .ro-dep-bytes { white-space:nowrap; font-variant-numeric:tabular-nums; }
.rms-one .ro-dep-progress-bar { display:block; width:100%; height:4px; border:0; border-radius:3px; overflow:hidden; accent-color:var(--acc); }
.rms-one .ro-dep-progress-bar::-webkit-progress-bar { background:var(--border); }
.rms-one .ro-dep-progress-bar::-webkit-progress-value { background:var(--acc); }
.rms-one .ro-dep-progress-bar::-moz-progress-bar { background:var(--acc); }
.rms-one .ro-dep-info { min-width:0; }
.rms-one .ro-dep-name { color:var(--txt); font-size:11px; font-weight:650; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.rms-one .ro-dep-path { color:var(--muted); font:9px var(--mono); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px; }
.rms-one .ro-dep-install-note { color:var(--muted); font-size:9px; line-height:1.25; margin-top:4px; }
.rms-one .ro-dep-manual-files { display:grid; grid-template-columns:repeat(2,max-content); gap:3px 8px; margin-top:5px; color:var(--txt); font-size:11px; font-weight:650; }
.rms-one .ro-dep-manual-file { white-space:nowrap; }
.rms-one .ro-dep-manual-file::before { content:"○ "; color:#df6f72; }
.rms-one .ro-dep-manual-file.is-present::before { content:"● "; color:var(--acc); }
.rms-one .ro-dep-download { min-width:78px; height:27px; }
.rms-one .ro-dep-actions { display:flex; align-items:center; justify-content:flex-end; gap:5px; }
.rms-one .ro-dep-row.is-manual .ro-dep-actions { min-width:184px; justify-content:flex-end; }
.rms-one .ro-dep-row.is-manual .ro-dep-link { flex:0 0 48px; width:48px; }
.rms-one .ro-dep-link { min-width:48px; height:27px; padding:0 8px; }
.rms-one .ro-dep-error { color:#e88b8e; font-size:9px; margin-top:3px; }
.rms-one .ro-deps-panel { margin-bottom:14px; border:1px solid var(--border); border-radius:10px; background:var(--col); overflow:hidden; }
.rms-one .ro-deps-head { height:34px; padding:0 11px; display:flex; align-items:center; justify-content:space-between;
  color:var(--txt-2); font-size:11.5px; font-weight:700; cursor:pointer; background:var(--surf); }
.rms-one .ro-deps-head:hover { background:var(--surf-hi); color:var(--txt-hi); }
.rms-one .ro-deps-chevron { color:var(--muted2); font-size:12px; transition:transform .15s ease; }
.rms-one .ro-deps-head { gap:8px; }
.rms-one .ro-deps-head .ro-dep-install-all { margin-left:auto; flex:0 0 auto; width:auto; height:23px; min-height:23px; padding:0 9px; border-radius:6px; font-size:10px; }
.rms-one .ro-dep-install-all:disabled { opacity:.45; cursor:default; }
.rms-one .ro-deps-panel.is-open .ro-deps-chevron { transform:rotate(90deg); }
.rms-one .ro-deps-body { display:none; padding:8px; min-height:54px; max-height:440px; overflow-y:auto; }
.rms-one .ro-deps-panel.is-open .ro-deps-body { display:block; }
.rms-one .ro-deps-panel .ro-deps { margin-bottom:0; }
.rms-one .ro-deps-panel .ro-deps > .ro-note { padding:8px 2px; }

/* Info is a full-page reference sheet. On a tall node it uses the whole
 * height, while compact mode keeps the same content comfortably scrollable. */
.rms-one .ro-info-overlay { background:var(--col); }
.rms-one .ro-info-overlay .ro-ov-head { padding:22px 40px; }
.rms-one .ro-info-overlay .ro-ov-title { font-size:19px; }
.rms-one .ro-info-body { padding:4px 40px 40px; }
.rms-one .ro-info-body > .ro-help { flex:1; min-height:100%; max-width:none; justify-content:space-between; }
.rms-one .ro-help { --ro-help-heading-accent:color-mix(in srgb, var(--acc) 64%, #4a4a4a); display:flex; flex-direction:column; gap:32px; }
.rms-one .ro-help-section { display:flex; flex-direction:column; gap:11px; }
.rms-one .ro-help-section h3 { margin:0; color:var(--txt-hi); font-size:17px; font-weight:700; }
.rms-one .ro-help-settings-card > h3,
.rms-one .ro-help-prompts-section .ro-help-visual-card > h3,
.rms-one .ro-help-gallery-section .ro-help-visual-card > h3 { text-align:center; }
.rms-one .ro-help-section p { margin:0; color:var(--muted2); font-size:13px; line-height:1.7; }
.rms-one .ro-help-modes { min-width:0; margin:0; padding:0 0 2px; overflow-x:auto; }
.rms-one .ro-help-modes-track { width:max(100%, 1380px); }
.rms-one .ro-help-modes-panel { min-width:0; overflow:hidden; border:1px solid var(--border-hi); border-radius:12px; background:var(--surf); }
.rms-one .ro-help-modes-panel > h3 { padding:14px 14px 10px; text-align:center; }
.rms-one .ro-help-mode-cards,
.rms-one .ro-help-mode-details-grid { min-width:0; display:grid; grid-template-columns:repeat(10, minmax(138px,1fr)); gap:0; }
.rms-one .ro-help-mode-card { min-width:0; padding:9px; display:flex; flex-direction:column; gap:8px; border:0; border-radius:0; background:transparent; }
.rms-one .ro-help-mode-details-grid { margin-top:8px; }
.rms-one .ro-help-mode-art { box-sizing:border-box; width:100%; aspect-ratio:16 / 7; min-height:72px; padding:7px; display:flex; align-items:center; justify-content:center; border:1px solid var(--border); border-radius:7px; background:var(--col); color:var(--muted2); }
.rms-one .ro-help-mode-art svg { display:block; width:100%; height:100%; }
.rms-one .ro-help-mode-art .ro-art-muted { opacity:.38; }
.rms-one .ro-help-mode-art .ro-art-accent-line { stroke:var(--acc); opacity:.92; }
.rms-one .ro-help-mode-title { min-height:28px; padding:0 7px; display:flex; align-items:center; justify-content:center; border:1px solid var(--border-hi); border-radius:7px; background:var(--col); color:var(--txt-2); font-size:11.5px; font-weight:700; text-align:center; }
.rms-one .ro-help-mode-details { min-width:0; padding:0 5px; display:flex; flex-direction:column; gap:7px; color:var(--muted2); font-size:11.5px; line-height:1.45; }
.rms-one .ro-help-modes .ro-mode-hotkeys { width:100%; gap:2px; }
.rms-one .ro-help-modes .ro-mode-hotkeys li { grid-template-columns:minmax(0,1fr) auto; gap:5px; font-size:inherit; line-height:inherit; }
.rms-one .ro-help-modes .ro-mode-hotkeys li i { display:none; }
.rms-one .ro-help-modes .ro-mode-hotkeys kbd { min-height:22px; padding:1px 5px; justify-content:flex-end; font-size:inherit; line-height:1.35; white-space:normal; text-align:right; }
.rms-one .ro-help-visual-art { width:100%; color:var(--muted2); }
.rms-one .ro-help-visual-art svg { display:block; width:100%; height:auto; }
.rms-one .ro-help-visual-art text { fill:currentColor; stroke:none; opacity:.34; font-family:var(--mono); font-size:9.5px; }
.rms-one .ro-help-visual-art .ro-art-label { font-size:8px; font-weight:600; letter-spacing:.1em; }
.rms-one .ro-help-visual-art .ro-art-frame { fill:none; stroke:currentColor; opacity:.26; }
.rms-one .ro-help-visual-art .ro-art-fill { fill:none; opacity:.38; }
.rms-one .ro-help-visual-art .ro-art-muted { opacity:.28; }
.rms-one .ro-help-visual-art .ro-art-callout circle { fill:var(--acc); fill-opacity:.96; stroke:currentColor; stroke-width:1; opacity:.96; }
.rms-one .ro-help-visual-art .ro-art-callout text { fill:var(--txt-hi); opacity:1; font:700 7.5px var(--mono); text-anchor:middle; dominant-baseline:middle; }
.rms-one .ro-help-visual-info { display:grid; grid-template-columns:repeat(8, minmax(132px,1fr)); gap:18px; margin:0; padding:0 0 5px; overflow-x:auto; }
.rms-one .ro-help-visual-info > div { min-width:0; display:flex; flex-direction:column; gap:7px; }
.rms-one .ro-help-visual-info dt { display:flex; align-items:center; gap:7px; color:var(--ro-help-heading-accent); font-size:12px; font-weight:700; }
.rms-one .ro-help-visual-info dd { margin:0; display:flex; flex-direction:column; gap:5px; color:var(--muted2); font-size:11.5px; line-height:1.5; }
.rms-one .ro-help-visual-index { width:20px; height:20px; flex:0 0 20px; display:inline-flex; align-items:center; justify-content:center; border:1px solid var(--border-hi); border-radius:50%; color:var(--txt-2); font:700 10px var(--mono); }
.rms-one .ro-help-visual-info .ro-mode-hotkeys { width:100%; gap:2px; }
.rms-one .ro-help-visual-info .ro-mode-hotkeys li { grid-template-columns:minmax(0,1fr) auto; gap:5px; font-size:10.5px; line-height:1.35; }
.rms-one .ro-help-visual-info .ro-mode-hotkeys li i { display:none; }
.rms-one .ro-help-visual-info .ro-mode-hotkeys kbd { min-height:18px; padding:1px 4px; justify-content:flex-end; font-size:8.5px; line-height:1.25; white-space:normal; text-align:right; }
.rms-one .ro-help-reference-grid { min-width:0; display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:36px; align-items:start; }
.rms-one .ro-help-reference-grid > *,
.rms-one .ro-help-reference-stack { min-width:0; }
.rms-one .ro-help-reference-stack { display:grid; grid-template-columns:repeat(2, minmax(320px,1fr)); gap:14px; align-items:start; overflow-x:auto; padding-bottom:2px; }
.rms-one .ro-help-reference-stack > .ro-help-section { min-width:0; }
.rms-one .ro-help-visual-card { min-width:0; padding:14px; display:flex; flex-direction:column; gap:9px; border:1px solid var(--border-hi); border-radius:12px; background:var(--surf); }
.rms-one .ro-help-visual-card .ro-help-visual-art { min-width:0; }
/* Preserve the settings diagram's original responsive width. The card adds
 * 28px outer padding and the art adds 10px inner padding, so its column is the
 * former diagram width plus 38px. */
.rms-one .ro-help-settings-layout { min-width:0; display:grid; grid-template-columns:max(176px, calc(20% + 25.4px)) minmax(0,1fr); gap:28px; align-items:stretch; }
.rms-one .ro-help-settings-card { width:100%; align-self:flex-start; }
.rms-one .ro-help-settings-card .ro-help-settings-art { width:100%; padding:5px; }
.rms-one .ro-help-app-settings-section { min-width:0; margin-top:18px; display:flex; flex-direction:column; gap:11px; }
.rms-one .ro-help-detector-guide { min-width:0; padding:14px 16px; border:1px solid var(--border-hi); border-radius:12px; background:var(--surf); }
.rms-one .ro-help-detector-guide h4 { margin:0 0 5px; color:var(--txt-hi); font-size:14px; font-weight:700; text-align:center; }
.rms-one .ro-help-detector-list { margin:0; }
.rms-one .ro-help-detector-list > div { min-width:0; display:grid; grid-template-columns:minmax(118px,.24fr) minmax(0,1fr); gap:16px; padding:10px 0; border-top:1px solid var(--border); }
.rms-one .ro-help-detector-list dt { color:var(--ro-help-heading-accent); font-size:12px; font-weight:750; line-height:1.55; }
.rms-one .ro-help-detector-list dd { min-width:0; margin:0; color:var(--muted2); font-size:11.5px; line-height:1.6; }
.rms-one .ro-help-detector-model { color:var(--txt-hi); font-weight:700; }
.rms-one .ro-help-reference-stack .ro-help-visual-info { grid-template-columns:repeat(2, minmax(0,1fr)); gap:16px; overflow:visible; }
.rms-one .ro-help-prompt-art svg,
.rms-one .ro-help-gallery-art svg { stroke-width:.85; }
.rms-one .ro-help-prompt-art text,
.rms-one .ro-help-gallery-art text { fill:var(--txt-2); opacity:.78; font-size:7px; font-weight:500; }
.rms-one .ro-help-prompt-art .ro-art-panel,
.rms-one .ro-help-gallery-art .ro-art-panel { fill:transparent; stroke:none; opacity:1; }
.rms-one .ro-help-prompt-art .ro-art-fill,
.rms-one .ro-help-gallery-art .ro-art-fill { fill:var(--col); stroke:var(--border-hi); stroke-width:.8; opacity:1; }
.rms-one .ro-help-prompt-art .ro-art-preview-surface,
.rms-one .ro-help-gallery-art .ro-art-preview-surface { fill:var(--col); stroke:var(--txt-2); stroke-width:.8; opacity:.72; }
.rms-one .ro-help-prompt-art .ro-art-label,
.rms-one .ro-help-gallery-art .ro-art-label { font-size:6px; font-weight:500; }
.rms-one .ro-help-prompt-art .ro-art-hairline,
.rms-one .ro-help-gallery-art .ro-art-hairline { stroke-width:.7; opacity:.3; }
.rms-one .ro-help-prompt-art .ro-art-card-line { stroke:var(--txt-2); stroke-width:1.15; opacity:.76; }
.rms-one .ro-help-prompt-art .ro-art-card-text { fill:var(--txt-2); opacity:.92; font-weight:700; }
.rms-one .ro-help-settings-art .ro-art-theme-line,
.rms-one .ro-help-prompt-art .ro-art-theme-line,
.rms-one .ro-help-gallery-art .ro-art-theme-line { stroke:var(--txt-2); stroke-width:1.1; opacity:.72; }
.rms-one .ro-help-prompt-art .ro-art-accent-line,
.rms-one .ro-help-gallery-art .ro-art-accent-line { stroke:var(--acc); stroke-width:1.15; opacity:.92; }
.rms-one .ro-help-gallery-art .ro-art-theme-fill { fill:var(--txt-2); stroke:none; opacity:.18; }
.rms-one .ro-help-inline-example { white-space:nowrap; }
.rms-one .ro-help-settings-art { width:100%; max-width:100%; justify-self:start; }
.rms-one .ro-help-settings-art svg { overflow:visible; }
.rms-one .ro-help-settings-art .ro-art-frame { fill:transparent; stroke:none; opacity:1; }
.rms-one .ro-help-settings-art .ro-art-fill { fill:var(--col); stroke:var(--border-hi); stroke-width:.85; opacity:1; }
.rms-one .ro-help-settings-art .ro-art-hairline { stroke-width:.75; opacity:.34; }
.rms-one .ro-help-settings-art .ro-art-strong { fill:var(--col); stroke:var(--txt-2); stroke-width:1.1; opacity:.72; }
.rms-one .ro-help-settings-art .ro-art-selected { fill:var(--acc); fill-opacity:.1; stroke:var(--acc); opacity:.92; }
.rms-one .ro-help-settings-art .ro-art-accent-line { stroke:var(--acc); stroke-width:1.1; opacity:.92; }
.rms-one .ro-help-settings-art .ro-art-ui-text { fill:var(--txt-2); opacity:.78; font-size:6.2px; font-weight:600; letter-spacing:0; }
.rms-one .ro-help-app-settings-art .ro-art-status { fill:var(--acc); stroke:none; opacity:.92; }
.rms-one .ro-help-settings-info { min-width:0; margin:0; padding-top:43px; display:grid; grid-template-rows:40fr 43fr 82fr 70fr 48fr 39fr 24fr; }
.rms-one .ro-help-app-settings-info { grid-template-columns:repeat(2, minmax(0,1fr)); grid-template-rows:repeat(6, minmax(0,1fr)); grid-auto-flow:row; gap:0 16px; }
.rms-one .ro-help-app-settings-info > div { grid-template-columns:minmax(122px,.9fr) minmax(0,1.35fr); gap:8px; }
.rms-one .ro-help-settings-info > div { min-width:0; display:grid; grid-template-columns:170px minmax(0,1fr); gap:12px; align-items:center; }
.rms-one .ro-help-settings-info dt { display:flex; align-items:center; gap:7px; color:var(--ro-help-heading-accent); font-size:12px; font-weight:700; }
.rms-one .ro-help-settings-info dd { min-width:0; margin:0; color:var(--muted2); font-size:11.5px; line-height:1.5; }
.rms-one .ro-mode-hotkeys { width:min(100%, 480px); margin:1px 0 0; padding:0; display:flex; flex-direction:column; gap:3px; list-style:none; }
.rms-one .ro-mode-hotkeys li { display:grid; grid-template-columns:minmax(0,1fr) auto max-content; gap:6px; align-items:center; color:var(--txt-2); font-size:11.5px; line-height:1.7; }
.rms-one .ro-mode-hotkeys li i { color:var(--muted); font-style:normal; }
.rms-one .ro-mode-hotkey-note { color:var(--muted2); font-size:11.5px; }
.rms-one .ro-help kbd { display:inline-flex; align-items:center; min-height:22px; padding:0 7px; border:1px solid var(--border); border-radius:5px; background:var(--surf); color:var(--ro-help-heading-accent); font:600 10.5px var(--mono); white-space:nowrap; }
@media (max-width: 760px) {
  .rms-one .ro-info-overlay .ro-ov-head { padding:18px 24px; }
  .rms-one .ro-info-body { padding:2px 24px 26px; }
}
@container (max-width: 1180px) {
  .rms-one .ro-help-reference-grid { grid-template-columns:1fr; }
  .rms-one .ro-help-settings-layout { grid-template-columns:max(176px, calc(10% + 21.8px)) minmax(0,1fr); }
}
@container (max-width: 800px) {
  .rms-one .ro-help-settings-layout { grid-template-columns:1fr; }
  .rms-one .ro-help-settings-card { width:176px; }
  .rms-one .ro-help-settings-info { padding-top:0; grid-template-rows:none; }
  .rms-one .ro-help-app-settings-info { grid-template-columns:1fr; grid-auto-flow:row; }
  .rms-one .ro-help-detector-list > div { grid-template-columns:1fr; gap:3px; }
  .rms-one .ro-help-reference-stack .ro-help-visual-info { grid-template-columns:repeat(2, minmax(0,1fr)); }
}


.rms-one.ro-forge.ro-room-studio-open :is(.ro-work,.ro-forge-right)>.ro-side{display:none!important}
.rms-one.ro-forge.ro-room-studio-open .ro-view,
.rms-one.ro-forge.ro-editor-open.ro-compose-material.ro-room-studio-open .ro-view{padding:0!important;background:transparent!important;border-radius:0!important}
.rms-one.ro-forge.ro-room-studio-open .ro-stage,
.rms-one.ro-forge.ro-room-studio-open .ro-bridge-host{background:transparent!important}
/* bridge host (embedded compositor / room planner) */
.rms-one .ro-bridge-host { position:absolute; inset:0; z-index:4; display:none; background:var(--card); border-radius:12px; overflow:hidden; }
.rms-one .ro-bridge-host[data-kind="compositor"] { background:var(--card); }
.rms-one .ro-bridge-host.show { display:block; }

/* compare */
.rms-one .ro-compare { position:absolute; inset:0; z-index:2; }
.rms-one .ro-compare-canvas { position:absolute; inset:0; width:100%; height:100%; display:block; z-index:1; image-rendering:auto; }
.rms-one .ro-compare-source { display:none !important; }
.rms-one .ro-control-split { position:absolute; inset:0; z-index:5; display:none; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:var(--ro-viewport-inset); padding:0; background:transparent; }
.rms-one .ro-control-cell { position:relative; min-width:0; min-height:0; display:flex; align-items:center; justify-content:center; overflow:hidden; background:transparent; border:0; border-radius:0; }
.rms-one .ro-control-work-img { width:100%; height:100%; object-fit:contain; display:block; z-index:1; }
.rms-one .ro-control-cell.is-empty > img, .rms-one .ro-control-cell.is-empty > .ro-compare-canvas { display:none; }
.rms-one .ro-control-cell.is-empty .ro-compare-handle { display:none; }
.rms-one .ro-compare-handle { position:absolute; top:0; bottom:0; width:2px; background:#d7d9dd; transform:translateX(-1px); z-index:3; pointer-events:none; }
.rms-one .ro-control-cell:not(.is-empty) > .ro-stage-empty { display:none; }
.rms-one .ro-control-cap { position:absolute; left:10px; top:8px; z-index:8; padding:4px 9px; border-radius:7px; background:rgba(14,15,17,.85); border:1px solid rgba(255,255,255,.08); color:#f5f5f7; font:600 9.5px var(--mono); letter-spacing:.1em; text-transform:uppercase; pointer-events:none; }
.rms-one .ro-control-prep { position:absolute; inset:0; z-index:9; display:none; align-items:center; justify-content:center; pointer-events:none; }
.rms-one .ro-control-prep-pill { display:flex; align-items:center; gap:9px; min-height:42px; padding:0 18px; border-radius:14px; background:rgba(28,30,34,.38); border:1px solid rgba(232,228,220,.18); color:#e8e4dc; box-shadow:0 12px 32px rgba(0,0,0,.18); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); animation:ro-popup-pulse 1.45s ease-in-out infinite; font:600 10.5px var(--sans); }
.rms-one .ro-control-prep-spinner { width:15px; height:15px; border-radius:50%; border:2px solid rgba(255,255,255,.16); border-top-color:var(--acc); animation:ro-control-spin .75s linear infinite; }
@keyframes ro-control-spin { to { transform:rotate(360deg); } }
.rms-one .ro-editbtn { position:absolute; right:12px; top:12px; z-index:7; padding:6px 11px; border-radius:8px; background:rgba(18,20,23,.82);
  border:1px solid rgba(255,255,255,.14); color:#d0d3d8; font-size:11px; font-weight:600; cursor:pointer; }
.rms-one .ro-editbtn:hover { background:rgba(30,32,36,.92); }
.rms-one .ro-compose-use, .rms-one .ro-result-use { position:absolute; right:12px; top:12px; z-index:7; padding:5px 10px; border-radius:7px;
  background:rgba(20,21,24,.78); color:#fff; font-size:9.5px; font-weight:700; letter-spacing:.12em; cursor:pointer;
  backdrop-filter:blur(6px); border:1px solid rgba(255,255,255,.18); }
.rms-one .ro-compose-use:hover:not(:disabled), .rms-one .ro-result-use:hover:not(:disabled) { background:#fff; color:#1c1d20; }
.rms-one .ro-compose-use:disabled { cursor:wait; opacity:.65; }
.rms-one .ro-result-use:disabled { cursor:not-allowed; opacity:.42; }
.rms-one .ro-result-use.is-working:disabled { cursor:wait; opacity:.65; }
.rms-one .ro-viewport-actions { position:absolute; right:12px; top:12px; z-index:40; display:none; flex-direction:column; gap:6px; pointer-events:auto; }
.rms-one .ro-viewport-actions.show { display:flex; }
.rms-one.ro-editor-open .ro-viewport-actions { display:none !important; }
.rms-one .ro-viewport-action { width:34px; height:34px; padding:0; display:grid; place-items:center; border-radius:9px;
  border:1px solid rgba(255,255,255,.14); background:rgba(18,20,23,.88); color:#d0d3d8; cursor:pointer;
  backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); }
.rms-one .ro-viewport-action[hidden] { display:none !important; }
.rms-one .ro-viewport-action svg { width:15px; height:15px; }
.rms-one .ro-viewport-action:hover:not(:disabled) { color:var(--acc); border-color:color-mix(in srgb, var(--acc) 58%, rgba(255,255,255,.14)); }
.rms-one .ro-viewport-action.is-active { color:var(--acc); border-color:var(--acc); background:color-mix(in srgb, var(--acc) 10%, rgba(18,20,23,.9)); }
.rms-one .ro-viewport-action:disabled { opacity:.34; cursor:not-allowed; }
.rms-one .ro-viewport-layout { position:relative; }
.rms-one .ro-viewport-count { position:absolute; right:3px; bottom:2px; min-width:10px; color:var(--acc);
  font:700 6px/1 var(--mono); text-align:center; pointer-events:none; }
.rms-one.ro-use-action-stack .ro-compose-use,
.rms-one.ro-use-action-stack .ro-result-use,
.rms-one.ro-single-viewport .ro-save-overlay { display:none !important; }
/* Save overlay follows the same quiet selected-state treatment as layer rows. */
.rms-one .ro-save-overlay { position:absolute; right:12px; top:12px; z-index:7;
  padding:7px 14px; border-radius:8px; background:color-mix(in srgb, var(--acc) 12%, var(--surf)); color:var(--acc);
  border:1px solid color-mix(in srgb, var(--acc) 72%, var(--border)); font-size:11.5px; font-weight:700; cursor:pointer;
  letter-spacing:.04em; box-shadow:0 4px 14px -6px rgba(0,0,0,.5); }
.rms-one .ro-save-overlay:hover { background:var(--surf-hi); filter:none; }
@keyframes ro-attention-pulse {
  0%, 100% { outline-color:color-mix(in srgb, var(--pulse-glow) 16%, transparent); box-shadow:0 4px 12px -7px rgba(0,0,0,.42); filter:brightness(.99); }
  50% { outline-color:color-mix(in srgb, var(--pulse-glow) 42%, transparent); box-shadow:0 0 0 1px color-mix(in srgb, var(--pulse-glow) 18%, transparent), 0 0 14px -4px color-mix(in srgb, var(--pulse-glow) 58%, transparent), 0 7px 16px -9px color-mix(in srgb, var(--pulse-glow) 52%, transparent); filter:brightness(1.045); }
}
.rms-one .ro-btn.ro-editor-open-pulse,
.rms-one .ro-btn.ro-editor-save-exit,
.rms-one .ro-generate.ro-ready-pulse,
.rms-one .ro-stop-generate.ro-pulse {
  outline:1px solid transparent;
  will-change:box-shadow, filter;
  animation:ro-attention-pulse 1.25s ease-in-out infinite !important;
}
.rms-one .ro-btn.ro-editor-action,
.rms-one .ro-btn.ro-editor-open-pulse,
.rms-one .ro-btn.ro-editor-save-exit {
  background:color-mix(in srgb, var(--pulse-glow) 12%, var(--surf));
  border-color:color-mix(in srgb, var(--pulse-glow) 72%, var(--border));
  color:var(--pulse-glow);
}
/* gallery */
.rms-one .ro-gallery-body { --ro-gallery-lead-height:29px; padding:0 16px 16px; gap:0; }
.rms-one .ro-gallery-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(var(--ro-gallery-card-size), 1fr)); align-items:start; gap:10px; }
.rms-one .ro-gallery-status { flex:0 0 var(--ro-gallery-lead-height); width:100%; min-height:16px; display:flex; align-items:center; justify-content:center; text-align:center; font:600 10px var(--mono); letter-spacing:.04em; color:var(--txt-hi); }
.rms-one .ro-gallery-grid > .ro-gal-card { width:100%; }
.rms-one .ro-gal-card { display:flex; flex-direction:column; align-self:start; gap:0; border-radius:10px; overflow:hidden; background:var(--surf-deep); border:1px solid var(--border); }
.rms-one .ro-gal-thumb { position:relative; flex:0 0 auto; width:100%; min-width:0; min-height:0; aspect-ratio:1; overflow:hidden; cursor:zoom-in; }
.rms-one .ro-gal-thumb img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; }
.rms-one .ro-gal-thumb:hover img { opacity:.85; }
.rms-one .ro-gal-skeleton { pointer-events:none; }
.rms-one .ro-gal-skeleton .ro-gal-thumb,
.rms-one .ro-gal-skeleton .ro-gal-foot::before { background:linear-gradient(105deg, var(--surf) 30%, var(--surf-hi) 48%, var(--surf) 66%); background-size:220% 100%; animation:ro-gallery-shimmer 1.15s ease-in-out infinite; }
.rms-one .ro-gal-skeleton .ro-gal-foot { min-height:29px; padding:5px 8px; }
.rms-one .ro-gal-skeleton .ro-gal-foot::before { content:""; display:block; width:66%; height:8px; border-radius:5px; }
.rms-one .ro-gallery-more { align-self:center; justify-content:center; width:min(100%, var(--ro-gallery-card-size)); min-height:32px; margin-top:12px; }
@keyframes ro-gallery-shimmer { to { background-position:-120% 0; } }
.rms-one .ro-gal-use { position:absolute; right:6px; top:6px; padding:5px 10px; border-radius:7px;
  background:rgba(20,21,24,.78); color:#fff; font-size:9.5px; font-weight:700; letter-spacing:.12em; cursor:pointer;
  opacity:0; transition:opacity .12s, background .12s; backdrop-filter:blur(6px); border:1px solid rgba(255,255,255,.18); z-index:2; }
.rms-one .ro-gal-thumb:hover .ro-gal-use { opacity:1; }
.rms-one .ro-gal-use:hover { background:#fff; color:#1c1d20; }
.rms-one .ro-gal-foot { flex:0 0 34px; width:100%; min-width:0; height:34px; margin-top:auto; display:flex; align-items:center; gap:5px; padding:5px 5px 5px 8px; background:var(--pill); }
.rms-one .ro-gal-foot .ro-gal-name { flex:1; min-width:0; height:24px; display:flex; align-items:center; padding:0; color:var(--txt-2); }
.rms-one .ro-gal-reveal { flex:0 0 24px; width:24px; height:24px; display:flex; align-items:center; justify-content:center;
  padding:0; border-radius:6px; background:var(--surf); color:var(--txt-2); border:1px solid var(--border); cursor:pointer; }
.rms-one .ro-gal-reveal svg { width:13px; height:13px; }
.rms-one .ro-gal-reveal:hover { color:var(--txt-hi); border-color:var(--border-hi); background:var(--surf-hi); }
.rms-one .ro-gal-delete { flex:0 0 24px; width:24px; height:24px; display:flex; align-items:center; justify-content:center;
  padding:0; border-radius:6px; background:var(--surf); color:var(--txt-2);
  border:1px solid var(--border); cursor:pointer; box-shadow:none;
}
.rms-one .ro-gal-delete svg { width:13px; height:13px; }
.rms-one .ro-gal-delete:hover { color:#ffd7dc; border-color:#8d4c55; background:#542f34; }

/* lightbox */
.rms-one .ro-lightbox { position:absolute; inset:0; z-index:40; background:rgba(10,11,13,.96); display:none;
  align-items:center; justify-content:center; }
.rms-one .ro-lightbox.show { display:flex; }
.rms-one .ro-lb-img { max-width:90%; max-height:88%; object-fit:contain; border-radius:6px; box-shadow:0 18px 50px -12px rgba(0,0,0,.8); }
.rms-one .ro-lb-x { position:absolute; right:14px; top:14px; }
.rms-one .ro-lb-use { position:absolute; right:60px; top:14px; padding:7px 13px; border-radius:8px;
  background:rgba(255,255,255,.92); color:#1c1d20; font-size:11px; font-weight:700; letter-spacing:.12em; cursor:pointer; }
.rms-one .ro-lb-use:hover { background:#fff; }
.rms-one .ro-lb-name { position:absolute; left:14px; top:14px; padding:5px 10px; border-radius:7px;
  background:rgba(20,21,24,.6); color:#dfe1e5; font:10px var(--mono); }
.rms-one .ro-lb-counter { position:absolute; left:50%; bottom:18px; transform:translateX(-50%); padding:4px 10px; border-radius:6px;
  background:rgba(20,21,24,.6); color:#9a9ea6; font:10px var(--mono); }
.rms-one .ro-lb-nav { position:absolute; top:50%; transform:translateY(-50%); width:44px; height:44px; border-radius:50%;
  background:rgba(20,21,24,.7); border:1px solid rgba(255,255,255,.14); color:#fff; display:flex; align-items:center; justify-content:center;
  cursor:pointer; font-size:20px; }
.rms-one .ro-lb-nav:hover { background:rgba(40,42,46,.9); }
.rms-one .ro-lb-prev { left:18px; }
.rms-one .ro-lb-next { right:18px; }
.rms-one .ro-gal-name { padding:0 8px 6px; font:9px var(--mono); color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }

/* =========================================================================
 * Theme presets
 * The default block at the top (.rms-one { … }) defines Carbon. Other themes
 * override CSS variables; Paper additionally overrides hardcoded light-mode
 * surfaces because the original CSS was written with explicit dark hex values.
 * ========================================================================= */

/* Each theme overrides only CSS variables — base styles already read from
 * --surf/--surf-hi/--surf-deep/--pill/--pill-hi/--tab-bg/--toggle-bg/...
 * so a single theme block now retints toggle rows, inputs, textareas,
 * range sliders, selects, slot bg, op-preview, anchor cells etc. all at
 * once. The "two font tones" spec is implemented via --txt-hi (the bright
 * tone — pure white on dark themes, dark warm on Paper) plus --muted /
 * --muted2 carrying each theme's accent hue. */

/* RMS BASE — the six approved palette roles; derived controls use the base
 * surface scale above and keep these core colors exact. */
.rms-one.ro-theme-carbon {
  --acc:#b8ed73; --neon:#b8ee77; --active-fill:#b9f070;
  --card:#151920; --col:#22262c;
  --txt:#b7b4b4; --txt-hi:#b7b4b4; --txt-2:#b7b4b4;
}
/* Custom — palette is computed in JS (deriveCustomPalette) and applied as
 * inline overrides on the root. No static CSS needed beyond ensuring the
 * class exists for any future targeted tweaks. */
.rms-one.ro-theme-custom { /* placeholder */ }

/* CLAUDE — muted warm palette. The public preset keeps its historic "paper"
 * id so saved Multinode tabs continue to resolve it after the rename. */
.rms-one.ro-theme-paper {
  --claude-shell-fg:#c9c5be;
  --card:#292929; --col:#adaaa4; --ctl:#b7b4ad;
  --surf:#b7b4ad; --surf-hi:#c3c0ba; --surf-deep:#a3a09a;
  --pill:#b7b4ad; --pill-hi:#c3c0ba;
  --tab-bg:#adaaa4; --tab-bg-hi:#bdbab4;
  --toggle-bg:#8c8984; --range-track:#8c8984;
  --border:rgba(218,116,73,.18); --border-hi:rgba(218,116,73,.42);
  --txt:#9c5e40; --txt-hi:#9c5e40; --txt-2:#9c5e40;
  --muted:#434242; --muted2:#434242; --dim:#434242;
}
/* CLAUDE — a handful of tweaks that can't be expressed via vars alone. */
.rms-one.ro-theme-paper .ro-rail-btn:not(.is-active),
.rms-one.ro-theme-paper .ro-card-type-btn:not(.is-active),
.rms-one.ro-theme-paper .ro-mode-badge-sub,
.rms-one.ro-theme-paper .ro-side .ro-label,
.rms-one.ro-theme-paper .ro-side .ro-prompt-lbl { color:var(--claude-shell-fg); }
.rms-one.ro-theme-paper .ro-name { color:var(--claude-shell-fg); }
.rms-one.ro-theme-paper .ro-name b { color:var(--acc); }
.rms-one.ro-theme-paper .ro-pillbtn.accent { background:rgba(218,116,73,.13); border-color:rgba(218,116,73,.28); color:#9c5e40; }
.rms-one.ro-theme-paper .ro-stats-toolbar { background:transparent; border-color:transparent; color:#9c5e40; }
.rms-one.ro-theme-paper .ro-btn:hover { color:#6f432e; }
.rms-one.ro-theme-paper .ro-presetbtn:hover { color:#6f432e; }
.rms-one.ro-theme-paper .ro-format-menu .ro-format-option:not(.is-active) { color:#d8d6d1; }
.rms-one.ro-theme-paper .ro-format-menu .ro-format-option:not(.is-active) .ro-format-option-detail { color:#aaa7a1; }
.rms-one.ro-theme-paper .ro-format-menu .ro-format-option:not(.is-active):hover { color:#f2f0eb; background:#383838; }
.rms-one.ro-theme-paper .ro-stage-badge::before,

/* Theme picker tiles inside Settings → Appearance */
.rms-one .ro-theme-tiles { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px; margin-top:6px; }
.rms-one .ro-theme-tile { position:relative; width:100%; min-width:0; aspect-ratio:1 / 1; border-radius:8px; cursor:pointer;
  border:1.5px solid var(--border); overflow:hidden; transition:border-color .12s, transform .18s cubic-bezier(.3,.9,.4,1); }
.rms-one .ro-theme-tile:hover { border-color:var(--border-hi); }
.rms-one .ro-theme-tile.is-active { border-color:var(--acc); box-shadow:0 0 0 1px var(--acc) inset; }
.rms-one .ro-theme-tile-label { position:absolute; left:0; right:0; bottom:0; padding:2px 6px;
  font:600 9.5px var(--mono); letter-spacing:.06em; text-transform:uppercase; color:rgba(255,255,255,.92);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  background:linear-gradient(180deg, transparent 0%, rgba(0,0,0,.55) 100%); }
.rms-one .ro-theme-template-head { margin-top:12px; }
.rms-one .ro-theme-template-new { display:grid; place-items:center; background:var(--surf-deep); color:var(--muted2); border-style:dashed; }
.rms-one .ro-theme-template-plus { font:300 28px/1 var(--sans); transform:translateY(-5px); }
.rms-one .ro-theme-template-form { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px; margin-bottom:2px; }
.rms-one .ro-theme-template-name { min-width:0; height:32px; padding:0 9px; border:1px solid var(--border); border-radius:8px; outline:none; background:var(--surf-deep); color:var(--txt-2); font:600 11px var(--sans); }
.rms-one .ro-theme-template-name:focus { border-color:var(--border-hi); }
.rms-one .ro-theme-template-actions { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-top:4px; }
.rms-one .ro-theme-template-actions > :only-child { grid-column:1 / -1; }
/* Custom theme palette pickers — appear only when Custom is the active
 * theme. One row per role (accent / bg / panel / text / secondary) plus
 * a Reset button that drops overrides back to the accent-derived defaults. */
.rms-one .ro-custom-pickers { display:flex; flex-direction:column; gap:6px; margin-top:10px; }
.rms-one .ro-custom-row { display:flex; align-items:center; gap:10px;
  padding:8px 10px; background:var(--surf); border:1px solid var(--border); border-radius:8px; }
.rms-one .ro-custom-labelwrap { flex:1; display:flex; flex-direction:column; gap:1px; min-width:0; }
.rms-one .ro-custom-label { font:600 11px var(--sans); color:var(--txt-2); }
.rms-one .ro-custom-hint { font:9.5px var(--mono); color:var(--muted); letter-spacing:.04em; }
.rms-one .ro-custom-swatch { width:32px; height:32px; padding:0; border:1px solid var(--border-hi);
  border-radius:8px; cursor:pointer; flex:0 0 32px; appearance:none; }
.rms-one .ro-custom-swatch:hover { border-color:var(--txt-2); filter:brightness(1.06); }
.rms-one .ro-theme-color-picker { position:absolute; left:16px; top:50%;
  width:188px; padding:9px; display:flex; flex-direction:column; gap:8px; z-index:4; box-sizing:border-box;
  border:1px solid #51545a; border-radius:5px; background:#202226; color:#e8e9eb;
  box-shadow:0 16px 38px rgba(0,0,0,.48); outline:none; }
.rms-one .ro-theme-color-picker[hidden] { display:none !important; }
.rms-one .ro-theme-color-head { display:flex; align-items:center; justify-content:space-between; gap:8px;
  font:700 9px var(--mono); letter-spacing:.1em; text-transform:uppercase; color:#a9abb0; }
.rms-one .ro-theme-color-close, .rms-one .ro-theme-color-eyedropper { display:grid; place-items:center; width:24px; height:24px;
  padding:0; border:1px solid #45484e; border-radius:4px; background:#292b30; color:#e8e9eb; cursor:pointer; }
.rms-one .ro-theme-color-close:hover, .rms-one .ro-theme-color-eyedropper:hover:not([disabled]) { border-color:#747880; background:#33363c; }
.rms-one .ro-theme-color-eyedropper[disabled] { opacity:.35; cursor:default; }
.rms-one .ro-theme-color-eyedropper svg { width:14px; height:14px; }
.rms-one .ro-theme-color-sv { position:relative; height:112px; overflow:hidden; border:1px solid #45484e; border-radius:3px;
  cursor:crosshair; touch-action:none; background:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(var(--ro-theme-picker-hue,0) 100% 50%)); }
.rms-one .ro-theme-color-marker { position:absolute; width:12px; height:12px; border:2px solid #fff; border-radius:50%;
  box-sizing:border-box; transform:translate(-50%,-50%); box-shadow:0 0 0 1px rgba(0,0,0,.7); pointer-events:none; }
.rms-one .ro-theme-color-tools { display:grid; grid-template-columns:24px 24px minmax(0,1fr); align-items:center; gap:7px; }
.rms-one .ro-theme-color-preview { width:24px; height:24px; border:1px solid #45484e; border-radius:50%; box-sizing:border-box; }
.rms-one .ro-theme-color-hue { appearance:none; width:100%; height:9px; margin:0; border:1px solid #45484e; border-radius:999px;
  outline:none; cursor:pointer; background:linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00); }
.rms-one .ro-theme-color-hue::-webkit-slider-thumb { appearance:none; width:11px; height:15px; border:1px solid #fff; border-radius:3px; background:#202226; cursor:pointer; }
.rms-one .ro-theme-color-rgb { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:7px; }
.rms-one .ro-theme-color-field { display:flex; flex-direction:column; gap:3px; min-width:0; text-align:center;
  font:700 8px var(--mono); color:#a9abb0; }
.rms-one .ro-theme-color-field input { width:100%; height:25px; min-width:0; padding:0 3px; box-sizing:border-box;
  border:1px solid #51545a; border-radius:2px; outline:none; background:#292b30; color:#fff; text-align:center; font:600 10px var(--mono); }
.rms-one .ro-theme-color-field input:focus { border-color:#8b9098; }
.rms-one .ro-custom-hex { font:700 10px var(--mono); color:var(--muted2); letter-spacing:.06em; min-width:62px; text-align:right; }
.rms-one .ro-custom-reset-row { margin-top:4px; }
`;
  document.head.appendChild(s);
}

/* -------------------------------- dom helpers -------------------------------- */
const IC_GALLERY = phosphorIcon("grid-four", 16);
const IC_SETTINGS = studioIcon("gear-fill");
const IC_EXPAND = studioIcon("arrows-out");
const IC_COLLAPSE = studioIcon("arrows-in");
const IC_RELOAD = phosphorIcon("arrow-counter-clockwise", 16);
const IC_FOLDER = phosphorIcon("folder-open", 16);
const IC_TRASH = studioIcon("backspace");
const IC_IMG = phosphorIcon("image-square", 20);
const IC_SINGLE_TILE = phosphorIcon("square", 16);
const IC_RESULTS_PANEL = studioIcon("images-square");
const IC_MODE_CURRENT = phosphorIcon("image-square", 16);
const IC_MODE_ALL = phosphorIcon("stack", 16);
const IC_SESSION_HISTORY = studioIcon("clock-fill");
const IC_ARROW_LEFT = phosphorIcon("arrow-left", 16);
const IC_MODE_SETTINGS = studioIcon("laptop-settings-24-filled");
const IC_LOAD_MORE = phosphorIcon("download-simple", 15);
const IC_ADD = phosphorIcon("plus", 16);
const IC_VIEWPORT_USE = studioIcon("square-rounded-check-filled");
const IC_VIEWPORT_EDIT = phosphorIcon("pencil-simple", 16);
const IC_VIEWPORT_LAYOUT = studioIcon("window-multiple-24-filled");

/* Mode rail glyphs. Same 24-unit grid and stroke weight as the icons above, so
 * the rail reads as one family with the header buttons. */
const IC_MODE_T2I = studioIcon("slide-text-sparkle-24-filled");
const IC_MODE_I2I = phosphorIcon(PHOSPHOR_MODE_ICON.i2i, 20);
const IC_MODE_INPAINT = phosphorIcon(PHOSPHOR_MODE_ICON.inpaint, 20);
const IC_MODE_OUTPAINT = phosphorIcon(PHOSPHOR_MODE_ICON.outpaint, 20);
const IC_MODE_COMPOSE = phosphorIcon(PHOSPHOR_MODE_ICON.compose, 20);
const IC_MODE_PAINT = phosphorIcon(PHOSPHOR_MODE_ICON.paint, 20);
const IC_MODE_FACESWAP = studioIcon("person-sync-24-filled");
const IC_MODE_CONTROLNET = phosphorIcon(PHOSPHOR_MODE_ICON.controlnet, 20);
const IC_MODE_ROOM3D = phosphorIcon(PHOSPHOR_MODE_ICON.room_3d, 20);
const IC_MODE_UPSCALE = phosphorIcon(PHOSPHOR_MODE_ICON.upscale, 20);

/* Rail glyph plus the one-line description the header shows under the mode
 * name. Keyed by registry mode id; unknown modes fall back to a neutral entry
 * so a workflow folder added by hand still gets a usable rail button. */
const MODE_META = {
  t2i:        { icon: IC_MODE_T2I,        name: "Text to Image", subtitle: "Generate from a text prompt" },
  i2i:        { icon: IC_MODE_I2I,        name: "Image to Image", subtitle: "Reference-guided transformation" },
  inpaint:    { icon: IC_MODE_INPAINT,    name: "Inpaint", subtitle: "Edit a selected image area" },
  outpaint:   { icon: IC_MODE_OUTPAINT,   name: "Outpaint", subtitle: "Extend beyond the source frame" },
  compose:    { icon: IC_MODE_COMPOSE,    name: "Compose", subtitle: "Integrate objects into a scene" },
  paint:      { icon: IC_MODE_PAINT,      name: "Paint", subtitle: "Turn a sketch into an image" },
  faceswap:   { icon: IC_MODE_FACESWAP,   name: "Face Swap", subtitle: "Replace a face from reference" },
  controlnet: { icon: IC_MODE_CONTROLNET, name: "ControlNet", subtitle: "Transfer pose and structure" },
  room_3d:    { icon: IC_MODE_ROOM3D,     name: "Room 3D", subtitle: "Build and render spatial scenes" },
  upscale:    { icon: IC_MODE_UPSCALE,    name: "Upscale", subtitle: "Increase resolution and detail" },
};
const modeMeta = (mode) => MODE_META[mode] || { icon: IC_MODE_I2I, name: "", subtitle: "" };
// The registry labels are tab-sized abbreviations ("I2I", "T2I"); the shell has
// room for the real name, so prefer it and keep the label as the fallback.
const modeDisplayName = (mode, entry) => modeMeta(mode).name || entry?.label || mode || "";

/* -------------------------------- color helpers --------------------------------
 * Used by the Custom theme to derive a full dark palette from a single picked
 * color, and to pick legible foreground for any accent. */
function _hexToRgb(hex) {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(v, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function _rgbToHex(r, g, b) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return "#" + h(r) + h(g) + h(b);
}
function _rgbToHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > .5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h *= 60;
  }
  return { h, s, l };
}
function _hslToHex(h, s, l) {
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if      (h <   60) [r, g, b] = [c, x, 0];
  else if (h <  120) [r, g, b] = [x, c, 0];
  else if (h <  180) [r, g, b] = [0, c, x];
  else if (h <  240) [r, g, b] = [0, x, c];
  else if (h <  300) [r, g, b] = [x, 0, c];
  else               [r, g, b] = [c, 0, x];
  return _rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}
function _rgbaFromHex(hex, a) {
  const { r, g, b } = _hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function contrastTextFor(hex) {
  // Perceived luminance (Rec. 601). Anything brighter than mid-yellow gets
  // dark text; everything else (oranges, blues, violets, mid greens) gets
  // white. Matches the typical "white on bright accent" UX the references use.
  const { r, g, b } = _hexToRgb(hex);
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return y > 175 ? "#1a1916" : "#ffffff";
}
function deriveCustomPalette(acc, overrides = {}) {
  // Take the picked color's hue + a low saturation for surfaces, then pin
  // each lightness step so the result lands close to Carbon's dark scale.
  // overrides lets the user pin specific tokens explicitly (background,
  // panel, text) without losing the derived hovers/shades.
  const { h, s } = _rgbToHsl(_hexToRgb(acc));
  const surfSat = Math.min(s * 0.35, 0.18);
  const at = (l, sat) => _hslToHex(h, sat ?? surfSat, l);
  // Derive panel hovers/depths from a user-picked panel color: a smidge
  // lighter / darker on the same hue, so the palette stays coherent.
  const shadeOf = (hex, deltaL) => {
    try {
      const { h: hh, s: ss, l } = _rgbToHsl(_hexToRgb(hex));
      return _hslToHex(hh, ss, Math.max(0, Math.min(1, l + deltaL)));
    } catch { return hex; }
  };
  const bg = overrides.bg || at(0.075);
  const panel = overrides.panel || at(0.105);
  const txt = overrides.txt || "#ffffff";
  // Labels and hints are derived from the single general text color. This
  // keeps hierarchy without turning secondary text into another palette knob.
  const muted = `color-mix(in srgb, ${txt} 62%, ${panel})`;
  const muted2 = `color-mix(in srgb, ${txt} 78%, ${panel})`;
  const dim = `color-mix(in srgb, ${txt} 42%, ${panel})`;
  const neon = overrides.neon || acc;
  const activeFill = overrides.activeFill || acc;
  return {
    "--acc": acc,
    "--acc-txt": contrastTextFor(acc),
    "--neon": neon,
    "--active-fill": activeFill,
    "--active-fill-txt": contrastTextFor(activeFill),
    "--card": bg,
    "--col":  panel,
    "--ctl":  shadeOf(panel, 0.025),
    "--surf":      shadeOf(panel, 0.03),
    "--surf-hi":   shadeOf(panel, 0.075),
    "--surf-deep": shadeOf(panel, -0.03),
    "--pill":      shadeOf(panel, 0.05),
    "--pill-hi":   shadeOf(panel, 0.10),
    "--tab-bg":    shadeOf(panel, 0.01),
    "--tab-bg-hi": shadeOf(panel, 0.05),
    "--toggle-bg": shadeOf(panel, 0.15),
    "--range-track": shadeOf(panel, 0.06),
    "--border":    _rgbaFromHex(acc, 0.12),
    "--border-hi": _rgbaFromHex(acc, 0.26),
    "--txt":    txt,
    "--txt-hi": txt,
    "--txt-2":  txt,
    "--muted":  muted,
    "--muted2": muted2,
    "--dim":    dim,
  };
}

/* -------------------------------- registry cache -------------------------------- */
const REG = {
  modes: [],
  workflows: {},
  async loadRegistry() {
    const r = await api.fetchApi("/multinode/registry");
    const d = await r.json();
    this.modes = d && d.ok && Array.isArray(d.modes) ? d.modes : [];
    return this.modes;
  },
  async loadWorkflow(mode, force) {
    if (!force && this.workflows[mode]) return this.workflows[mode];
    const d = await requestJson(() => api.fetchApi(`/multinode/workflow?mode=${encodeURIComponent(mode)}`), 'workflow');
    if (!d.ok) throw new MultinodeRequestError('Error 102', d.error || `failed to load workflow: ${mode}`, 'workflow');
    this.workflows[mode] = {
      manifest: d.manifest,
      workflow: d.workflow,
      workflowStatus: d.workflow_status,
      missingNodeClasses: Array.isArray(d.missing_node_classes) ? d.missing_node_classes : [],
    };
    return this.workflows[mode];
  },
};

/* ------------------------- bundled workflow editor ------------------------- */
const WORKFLOW_NOTICE = {
  unreadable: "Your saved workflow could not be read. The bundled workflow is in use. Move the damaged copy out of your profile's RMS_Multinode/workflows folder before saving.",
  outdated: "The bundled workflow has changed. Your saved copy is still in use.",
  unknown_base: "The original version of this saved workflow is unknown. Your saved copy is still in use.",
};
const BUNDLED_EDITOR_BY_WORKFLOW = new WeakMap();
const BUNDLED_EDITOR_BY_MODE = new Map();
const MULTINODE_FULLSCREEN_BY_WORKFLOW = new Map();
let workflowEditorBar = null;
let workflowEditorSaving = false;
let workflowEditorHooksInstalled = false;
let workflowEditorPositionHooksInstalled = false;

function installWorkflowEditorStyle() {
  if (document.getElementById("rms-bundled-workflow-editor-style")) return;
  const style = document.createElement("style");
  style.id = "rms-bundled-workflow-editor-style";
  style.textContent = `
.rms-bundled-workflow-editor { position:fixed; left:auto; right:12px; top:auto; bottom:56px; transform:none; z-index:100000;
  --rms-bwe-accent:${LAYOUT_001_THEME['--accent']}; box-sizing:border-box; width:260px; display:flex; flex-direction:column; align-items:stretch; gap:10px; padding:14px; border:0;
  border-radius:22px; background:linear-gradient(180deg,#292929,#181818 75%,#131313); color:#dedede; font:11px/1.5 'Segoe UI',Arial,sans-serif; color-scheme:dark; }
.rms-bundled-workflow-editor .rms-bwe-file { display:flex; flex-direction:column; gap:3px; width:100%; min-width:0; }
.rms-bundled-workflow-editor .rms-bwe-label { width:100%; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.rms-bundled-workflow-editor .rms-bwe-status { font-size:10px; color:#a4a4a4; overflow-wrap:anywhere; }
.rms-bundled-workflow-editor .rms-bwe-save { box-sizing:border-box; width:100%; min-height:34px; margin:0; padding:6px 12px; border:0; border-radius:12px;
  background:#313131; color:var(--rms-bwe-accent); font:600 11px/1.5 'Segoe UI',Arial,sans-serif; cursor:pointer; text-transform:none; letter-spacing:normal; box-shadow:none; }
.rms-bundled-workflow-editor .rms-bwe-save:not(:disabled):hover { background:#414141; }
.rms-bundled-workflow-editor .rms-bwe-save:focus-visible { outline:1px solid var(--rms-bwe-accent); outline-offset:2px; }
.rms-bundled-workflow-editor .rms-bwe-save:disabled { opacity:.4; cursor:default; }
.rms-bundled-workflow-editor.has-notice .rms-bwe-status { white-space:normal; overflow-wrap:anywhere; color:#efe1ab; }
.rms-bundled-workflow-editor.is-error .rms-bwe-status { color:#e6a59d; }
`;
  document.head.appendChild(style);
}

function workflowManager() {
  return app.extensionManager?.workflow;
}

function positionWorkflowEditorBar() {
  const bar = workflowEditorBar?.root;
  if (!bar || bar.style.display === "none") return;

  const helperRect = document.getElementById("rms-helper-settings-panel")?.getBoundingClientRect();
  const hasHelper = helperRect?.width > 0 && helperRect?.height > 0;
  const canvasToolbar = document.querySelector('[data-testid="zoom-controls-button"]')?.closest('[role="toolbar"]');
  const rect = hasHelper ? helperRect : canvasToolbar?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    bar.style.left = "auto";
    bar.style.right = "12px";
    bar.style.bottom = "56px";
    bar.style.width = `${Math.min(260, window.innerWidth - 24)}px`;
    return;
  }

  const left = Math.max(8, Math.round(rect.left));
  const right = Math.max(8, Math.round(window.innerWidth - rect.right));
  const bottom = Math.max(8, Math.round(window.innerHeight - rect.top + 10));
  bar.style.width = `${Math.max(160, Math.round(rect.width))}px`;
  if (hasHelper && rect.left + rect.width / 2 <= window.innerWidth / 2) {
    bar.style.left = `${left}px`;
    bar.style.right = "auto";
  } else {
    bar.style.left = "auto";
    bar.style.right = `${right}px`;
  }
  bar.style.bottom = `${bottom}px`;
}

function refreshWorkflowEditorBar() {
  if (!workflowEditorBar) return;
  const manager = workflowManager();
  const meta = manager?.activeWorkflow && BUNDLED_EDITOR_BY_WORKFLOW.get(manager.activeWorkflow);
  workflowEditorBar.root.style.display = meta ? "flex" : "none";
  if (!meta) return;
  requestAnimationFrame(positionWorkflowEditorBar);
  workflowEditorBar.root.classList.toggle("is-error", !!meta.error);
  workflowEditorBar.root.classList.toggle("has-notice", !!WORKFLOW_NOTICE[meta.workflowStatus]);
  workflowEditorBar.label.textContent = `${meta.label} · ${meta.fileName}`;
  workflowEditorBar.label.title = `ComfyUI user profile / RMS_Multinode/workflows/${meta.mode}.json`;
  workflowEditorBar.status.textContent = translate(meta.status || "Save keeps a copy in your ComfyUI profile");
  workflowEditorBar.save.disabled = workflowEditorSaving || meta.workflowStatus === "unreadable";
  workflowEditorBar.save.textContent = translate("Save Workflow");
}

async function saveEditorGraphs(meta) {
  const graphNodes = app.rootGraph?._nodes || app.graph?._nodes || [];
  if (graphNodes.some(isMultinodeShellNode)) {
    throw new Error("refusing to save: this editor tab contains the Multinode shell, not a bundled workflow graph");
  }
  // Bridge Input widgets are hidden as converted-widgets in the editor UI.
  // Comfy's prompt serializer skips one of those converted values, shifting
  // every later field by one slot. Restore the original widget types only
  // for serialization, then hide them again immediately afterwards.
  const bridgeInputs = graphNodes.filter((graphNode) => BRIDGE_INPUT_CLASSES.has(graphNode?.comfyClass));
  bridgeInputs.forEach((graphNode) => {
    for (const widget of graphNode.widgets || []) {
      if (widget._rmsBridgeTransportHidden && widget._rmsBridgeOriginalType) {
        widget.type = widget._rmsBridgeOriginalType;
        widget.hidden = false;
      }
    }
  });
  let serialized;
  try {
    serialized = await app.graphToPrompt();
  } finally {
    bridgeInputs.forEach(hideBridgeTransportWidgets);
  }
  if (!serialized?.output || !Object.keys(serialized.output).length) throw new Error("graph produced an empty API workflow");
  // graphToPrompt() returns BOTH formats from the same graph snapshot:
  //   .output   — API prompt (executable, what generation reads)
  //   .workflow — full LiteGraph state (positions/colors/groups/etc.)
  // Sending both lets the backend persist them transactionally; the editor
  // reopens from the UI sibling so the user sees their saved layout, not a
  // default reconstruction.
  const uiWorkflow = serialized.workflow || app.rootGraph?.serialize?.() || null;
  // Never trust positional converted-widget serialization for Bridge Input.
  // Repair missing hidden boolean slots first, then rebuild API inputs from
  // the corrected UI sequence. This also works when Comfy removes the widget
  // object itself, so a name-based map cannot recover save_metadata.
  normalizeBridgeUiWorkflow(uiWorkflow, meta.bridgeInputsById);
  bridgeInputs.forEach((graphNode) => {
    const apiNode = serialized.output[String(graphNode.id)];
    const uiNode = uiWorkflow?.nodes?.find((candidate) => String(candidate?.id) === String(graphNode.id));
    const schema = BRIDGE_INPUT_SCHEMAS[graphNode.comfyClass];
    if (!schema || !apiNode?.inputs) return;
    const preserved = meta.bridgeInputsById?.[String(graphNode.id)] || {};
    const widgetsByName = new Map((graphNode.widgets || []).map((widget) => [widget?.name, widget]));
    const canonical = {};
    schema.order.forEach((name, index) => {
      if (Object.prototype.hasOwnProperty.call(preserved, name)) canonical[name] = preserved[name];
      else if (widgetsByName.has(name)) canonical[name] = widgetsByName.get(name).value;
      else if (Object.prototype.hasOwnProperty.call(apiNode.inputs, name)) canonical[name] = apiNode.inputs[name];
      else canonical[name] = schema.defaults[index];
      apiNode.inputs[name] = canonical[name];
    });
    if (uiNode) uiNode.widgets_values = schema.order.map((name) => canonical[name]);
    meta.bridgeInputsById = meta.bridgeInputsById || {};
    meta.bridgeInputsById[String(graphNode.id)] = canonical;
  });
  return api.fetchApi("/multinode/workflow/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: meta.mode,
      workflow: serialized.output,
      ui_workflow: uiWorkflow,
      base_sha256: meta.baseSha256,
    }),
  });
}

async function saveActiveBundledWorkflow() {
  if (workflowEditorSaving) return;
  const manager = workflowManager();
  const activeWorkflow = manager?.activeWorkflow;
  const meta = activeWorkflow && BUNDLED_EDITOR_BY_WORKFLOW.get(activeWorkflow);
  if (!meta || !workflowEditorBar || meta.workflowStatus === "unreadable") return;

  workflowEditorSaving = true;
  workflowEditorBar.save.disabled = true;
  workflowEditorBar.root.classList.remove("is-error");
  workflowEditorBar.status.textContent = translate("Saving workflow…");
  meta.error = false;
  try {
    const response = await saveEditorGraphs(meta);
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch {}
    if (!response.ok || !data?.ok) {
      if (response.status === 404) throw new Error("save endpoint is not active — restart ComfyUI once");
      throw new Error(data?.error || raw || `save failed (${response.status})`);
    }

    // The external API file is now the saved source of truth. Mark this
    // temporary Comfy tab clean too, so closing it does not show a false
    // unsaved-workflow warning immediately after our successful save.
    delete REG.workflows[meta.mode];
    const visualState = app.rootGraph?.serialize?.();
    activeWorkflow.changeTracker?.prepareForSave?.();
    activeWorkflow.changeTracker?.reset?.(visualState);
    activeWorkflow.isModified = false;
    meta.status = `saved ${new Date().toLocaleTimeString()} · ${data.workflow}`;

    // The workflow store can remove the active tab without changing the graph
    // shown on the canvas. Restore the workflow we came from first, then close
    // the temporary editor tab. If that source tab was closed meanwhile, use
    // any other open workflow as a safe fallback.
    const openWorkflows = Array.isArray(manager.openWorkflows) ? manager.openWorkflows : [];
    const returnWorkflow = openWorkflows.includes(meta.returnWorkflow)
      ? meta.returnWorkflow
      : openWorkflows.find((workflow) => workflow !== activeWorkflow);
    if (returnWorkflow && returnWorkflow !== activeWorkflow) {
      // Mirror ComfyUI's workflowService.openWorkflow(): the store action by
      // itself only selects the tab and does not replace the graph on canvas.
      const loadFromRemote = !returnWorkflow.isLoaded;
      const loadedReturnWorkflow = loadFromRemote
        ? await returnWorkflow.load()
        : returnWorkflow;
      const isOriginalReturnWorkflow = returnWorkflow === meta.returnWorkflow;
      const returnState = isOriginalReturnWorkflow && meta.returnWorkflowState
        ? meta.returnWorkflowState
        : loadedReturnWorkflow.activeState;
      if (isOriginalReturnWorkflow) {
        restoreMultinodeStateInWorkflow(returnState, meta.returnNodeId, meta.returnNodeState);
      }
      await app.loadGraphData(
        returnState,
        isOriginalReturnWorkflow ? !meta.returnWorkflowWasModified : true,
        true,
        loadedReturnWorkflow,
        {
          checkForRerouteMigration: false,
          deferWarnings: true,
          skipAssetScans: !loadFromRemote,
        },
      );
      await restoreBundledEditorFullscreen(meta);
    }
    await manager.closeWorkflow(activeWorkflow);
    BUNDLED_EDITOR_BY_WORKFLOW.delete(activeWorkflow);
    if (BUNDLED_EDITOR_BY_MODE.get(meta.mode) === activeWorkflow) {
      BUNDLED_EDITOR_BY_MODE.delete(meta.mode);
    }
  } catch (error) {
    meta.error = true;
    meta.status = error?.message || String(error);
    console.error("[RMS Multinode] bundled workflow save failed:", error);
  } finally {
    workflowEditorSaving = false;
    refreshWorkflowEditorBar();
  }
}

function ensureWorkflowEditorBar() {
  if (!workflowEditorBar) {
    installWorkflowEditorStyle();
    const bar = document.createElement("div");
    bar.className = "rms-bundled-workflow-editor";
    bar.innerHTML = `<div class="rms-bwe-file"><span class="rms-bwe-label"></span><span class="rms-bwe-status">bundled workflow editor</span></div><button class="rms-bwe-save" type="button" disabled>Save Workflow</button>`;
    bar.style.display = "none";
    document.body.appendChild(bar);
    attachLocalization(bar);
    workflowEditorBar = {
      root: bar,
      label: bar.querySelector(".rms-bwe-label"),
      status: bar.querySelector(".rms-bwe-status"),
      save: bar.querySelector(".rms-bwe-save"),
    };
    workflowEditorBar.save.addEventListener("click", () => saveActiveBundledWorkflow());
  }

  if (!workflowEditorPositionHooksInstalled) {
    workflowEditorPositionHooksInstalled = true;
    window.addEventListener("resize", positionWorkflowEditorBar, { passive: true });
    window.addEventListener("rms-helper-settings-layout-change", () => {
      requestAnimationFrame(positionWorkflowEditorBar);
    });
  }

  const manager = workflowManager();
  if (manager?.$onAction && !workflowEditorHooksInstalled) {
    workflowEditorHooksInstalled = true;
    manager.$onAction(({ name, after }) => {
      if (name === "openWorkflow" || name === "closeWorkflow") {
        after(() => setTimeout(refreshWorkflowEditorBar, 0));
      }
    });
  }
  return workflowEditorBar;
}

async function waitForOpenedWorkflow(manager, previousWorkflow) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (manager.activeWorkflow && manager.activeWorkflow !== previousWorkflow) return manager.activeWorkflow;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("ComfyUI did not create the workflow tab");
}

function isMultinodeShellNode(node) {
  const type = String(node?.type || node?.comfyClass || node?.class_type || "");
  return type === NODE_NAME || !!node?.properties?.[STATE_PROP];
}

function multinodeStateSnapshot(node) {
  // The mounted node can contain changes that have not reached the serialized
  // graph yet, so take its current state before opening an editor workflow.
  if (node?._multinodeState) {
    const state = JSON.stringify(node._multinodeState);
    node.properties = node.properties || {};
    node.properties[STATE_PROP] = state;
    return state;
  }
  const raw = node?.properties?.[STATE_PROP];
  return raw ? (typeof raw === "string" ? raw : JSON.stringify(raw)) : null;
}

function collapsedBridgeParams(prompt) {
  for (const entry of Object.values(prompt || {})) {
    if (!entry || !BRIDGE_INPUT_CLASSES.has(entry.class_type)) continue;
    const raw = entry.inputs?.params_json;
    if (typeof raw !== "string" || !raw) return {};
    try {
      const params = JSON.parse(raw);
      return params && typeof params === "object" ? params : {};
    } catch {
      return {};
    }
  }
  return {};
}

function multinodeMetadataWorkflow(node, mode, seed, prompt, manifest, metadataAssets = null) {
  const rawState = multinodeStateSnapshot(node);
  if (!rawState) return null;

  let savedState;
  try { savedState = JSON.parse(rawState); } catch { return null; }
  savedState.tab = mode;
  savedState.seed = seed;
  // A PNG snapshot must reproduce this exact run. Keeping Randomize here would
  // display the saved seed but silently replace it on the next Generate click.
  savedState.seedMode = "fixed";

  const bridgeParams = collapsedBridgeParams(prompt);
  if (typeof bridgeParams.text === "string") savedState.prompt = bridgeParams.text;
  const activeParams = savedState.modes?.[mode];
  if (activeParams && typeof activeParams === "object") {
    if (typeof metadataAssets?.lorasEnabled === "boolean") activeParams._loras_enabled = metadataAssets.lorasEnabled;
    for (const [key, mapping] of Object.entries(manifest?.inputs || {})) {
      const field = mapping?.field || key;
      if (Object.prototype.hasOwnProperty.call(bridgeParams, field)) activeParams[key] = bridgeParams[field];
    }
    if (typeof bridgeParams.compositor_json === "string" && bridgeParams.compositor_json !== "{}") {
      activeParams._compositorJson = bridgeParams.compositor_json;
    }
    if (typeof bridgeParams.scene_json === "string" && bridgeParams.scene_json !== "{}") {
      activeParams._sceneJson = bridgeParams.scene_json;
    }
    // Prompt cards and the custom-action library remain live application data.
    // Freeze the compiled queue text into manual mode so a later card edit
    // cannot rewrite the prompt restored from an older PNG.
    if (typeof bridgeParams.text === "string") {
      const firstStableAction = PROMPT_TEMPLATES[mode]?.actions?.[0]?.id || activeParams._pb?.action || "";
      activeParams._pb = {
        ...(activeParams._pb && typeof activeParams._pb === "object" ? activeParams._pb : {}),
        action: firstStableAction,
        manual: true,
        manualText: bridgeParams.text,
        customActionsGlobal: true,
      };
    }
    // Source files in the live node use replaceable working names. Metadata
    // receives content-addressed copies and must point its stash at those
    // immutable files, never at whatever the node happens to contain later.
    const assets = metadataAssets && typeof metadataAssets === "object" ? metadataAssets : null;
    if (assets && ["image", "reference", "mask"].some((key) => Object.prototype.hasOwnProperty.call(assets, key))) {
      const stash = activeParams._stash && typeof activeParams._stash === "object"
        ? { ...activeParams._stash }
        : { image: "", refImage: "", maskFile: "", maskData: "" };
      if (Object.prototype.hasOwnProperty.call(assets, "image")) stash.image = String(assets.image || "");
      if (Object.prototype.hasOwnProperty.call(assets, "reference")) stash.refImage = String(assets.reference || "");
      if (Object.prototype.hasOwnProperty.call(assets, "mask")) {
        stash.maskFile = String(assets.maskBase || assets.mask || "");
        stash.maskData = "";
      }
      activeParams._stash = stash;
      if (mode === "faceswap" && assets.faceMaskSettings) Object.assign(activeParams, assets.faceMaskSettings);
      if (mode === "inpaint" && assets.inpaintMaskSettings) Object.assign(activeParams, assets.inpaintMaskSettings);
    }
  }
  if (savedState.baseModels && typeof savedState.baseModels === "object") {
    for (const key of SHARED_BASE_MODEL_KEYS) {
      if (typeof bridgeParams[key] === "string") savedState.baseModels[key] = bridgeParams[key];
    }
  }
  for (const params of Object.values(savedState.modes || {})) {
    if (!params || typeof params !== "object") continue;
    delete params._lastResult;
    delete params._lastResultProject;
  }

  let serializedNode = null;
  try {
    const graphData = (app.rootGraph || app.graph)?.serialize?.();
    serializedNode = graphData?.nodes?.find((candidate) => String(candidate?.id) === String(node?.id)) || null;
  } catch {}
  if (!serializedNode && typeof node?.serialize === "function") {
    try { serializedNode = node.serialize(); } catch {}
  }
  const shell = serializedNode ? JSON.parse(JSON.stringify(serializedNode)) : {
    id: 1,
    type: NODE_NAME,
    flags: {},
    order: 0,
    mode: 0,
    inputs: [],
    outputs: [],
    properties: {},
    widgets_values: [],
  };
  shell.id = 1;
  shell.type = NODE_NAME;
  shell.pos = [0, 0];
  shell.size = [...DEFAULT_NODE_SIZE];
  shell.inputs = (shell.inputs || []).map((input) => ({ ...input, link: null }));
  shell.outputs = (shell.outputs || []).map((output) => ({ ...output, links: null }));
  shell.properties = { ...(shell.properties || {}), [STATE_PROP]: JSON.stringify(savedState) };
  shell.widgets_values = Array.isArray(shell.widgets_values) ? shell.widgets_values : [];

  const workflowId = globalThis.crypto?.randomUUID?.() || `rms-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return {
    id: workflowId,
    revision: 0,
    last_node_id: 1,
    last_link_id: 0,
    nodes: [shell],
    links: [],
    groups: [],
    config: {},
    extra: { ue_links: [], ds: { scale: 0.85, offset: [80, 80] } },
    version: 0.4,
  };
}

function restoreMultinodeStateInWorkflow(workflow, nodeId, state) {
  if (!workflow?.nodes || nodeId === null || nodeId === undefined || !state) return;
  const node = workflow.nodes.find((candidate) => String(candidate?.id) === String(nodeId));
  if (node) node.properties = { ...(node.properties || {}), [STATE_PROP]: state };
}

function isUsableBundledEditorUiWorkflow(uiWorkflow) {
  const nodes = Array.isArray(uiWorkflow?.nodes) ? uiWorkflow.nodes : [];
  // A bundled workflow UI sibling must describe the actual editable Comfy graph.
  // If it contains RMSMultinode itself, it is leaked shell state from the main
  // Multinode tab; loading it opens a duplicate full-screen Multinode instead
  // of the workflow. Fall back to API JSON and let the next Save recreate UI.
  return nodes.length > 0 && !nodes.some(isMultinodeShellNode);
}

async function restoreBundledEditorFullscreen(meta) {
  if (!meta?.returnToFullscreen) return;
  for (let attempt = 0; attempt < 80; attempt++) {
    const graph = app.rootGraph || app.graph;
    const nodes = graph?._nodes || [];
    const returnedNode = graph?.getNodeById?.(meta.returnNodeId)
      || nodes.find((candidate) => candidate?.id === meta.returnNodeId)
      || nodes.find((candidate) => candidate?.comfyClass === NODE_NAME);
    if (typeof returnedNode?._multinodeSetFullscreen === "function") {
      returnedNode._multinodeSetFullscreen(true);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  console.warn("[RMS Multinode] could not restore fullscreen after bundled workflow save");
}

async function openBundledWorkflowEditor(mode, sourceNode = null) {
  const manager = workflowManager();
  // Capture this before any await/loadGraphData call: replacing the graph runs
  // the old node's cleanup, which intentionally clears its runtime flag.
  const returnToFullscreen = !!sourceNode?._multinodeFullscreen;
  const returnNodeId = sourceNode?.id ?? null;
  const returnNodeState = multinodeStateSnapshot(sourceNode);
  ensureWorkflowEditorBar();
  if (!manager) {
    workflowEditorBar.root.style.display = "flex";
    workflowEditorBar.root.classList.add("is-error");
    workflowEditorBar.label.textContent = `Cannot open ${mode}`;
    workflowEditorBar.status.textContent = "ComfyUI workflow tabs are unavailable";
    return;
  }

  const alreadyOpen = BUNDLED_EDITOR_BY_MODE.get(mode);
  if (alreadyOpen && manager.workflows?.includes(alreadyOpen)) {
    const meta = BUNDLED_EDITOR_BY_WORKFLOW.get(alreadyOpen);
    if (meta && manager.activeWorkflow !== alreadyOpen) {
      meta.returnWorkflow = manager.activeWorkflow;
      meta.returnWorkflowState = app.rootGraph?.serialize?.() || null;
      meta.returnWorkflowWasModified = !!manager.activeWorkflow?.isModified;
      meta.returnToFullscreen = returnToFullscreen;
      meta.returnNodeId = returnNodeId;
      meta.returnNodeState = returnNodeState;
    }
    await manager.openWorkflow(alreadyOpen);
    refreshWorkflowEditorBar();
    return;
  }
  BUNDLED_EDITOR_BY_MODE.delete(mode);

  try {
    const r = await api.fetchApi(`/multinode/workflow?mode=${encodeURIComponent(mode)}`);
    const data = await r.json();
    if (!r.ok || !data?.ok || !data.workflow) throw new Error(data?.error || "workflow load failed");
    const fileName = data.manifest?.workflow || "workflow.json";
    const modeLabel = data.manifest?.label || mode;
    const previousWorkflow = manager.activeWorkflow;
    const previousWorkflowState = app.rootGraph?.serialize?.() || null;
    const previousWorkflowWasModified = !!previousWorkflow?.isModified;
    const tabLabel = `[RMS] ${modeLabel} - ${fileName}`;
    const sourceBridgeInputs = bridgeInputsById(data.workflow);
    // Prefer the full LiteGraph UI sibling when present: it restores the user's
    // saved positions, colors, groups, and collapsed flags. The API workflow is
    // a strict fallback (first-ever open of a mode that has never been saved
    // through this editor, or older installs missing the .ui.json sibling).
    let usedFallback = false;
    if (isUsableBundledEditorUiWorkflow(data.ui_workflow) && typeof app.loadGraphData === "function") {
      normalizeBridgeUiWorkflow(data.ui_workflow, sourceBridgeInputs);
      app.loadGraphData(data.ui_workflow, true, true, tabLabel);
    } else {
      usedFallback = true;
      app.loadApiJson(data.workflow, tabLabel);
    }
    const openedWorkflow = await waitForOpenedWorkflow(manager, previousWorkflow);
    const meta = {
      mode, label: modeLabel, fileName,
      workflowStatus: data.workflow_status, baseSha256: data.base_sha256,
      returnWorkflow: previousWorkflow,
      returnWorkflowState: previousWorkflowState,
      returnWorkflowWasModified: previousWorkflowWasModified,
      returnToFullscreen,
      returnNodeId,
      returnNodeState,
      bridgeInputsById: sourceBridgeInputs,
      status: WORKFLOW_NOTICE[data.workflow_status] || (usedFallback
        ? "Loaded API graph · Save keeps its layout in your profile"
        : "Save keeps a copy in your ComfyUI profile"),
    };
    BUNDLED_EDITOR_BY_WORKFLOW.set(openedWorkflow, meta);
    BUNDLED_EDITOR_BY_MODE.set(mode, openedWorkflow);
    refreshWorkflowEditorBar();
  } catch (error) {
    workflowEditorBar.root.style.display = "flex";
    workflowEditorBar.root.classList.add("is-error");
    workflowEditorBar.label.textContent = `Cannot open ${mode}`;
    workflowEditorBar.status.textContent = error?.message || String(error);
    console.error("[RMS Multinode] bundled workflow open failed:", error);
  }
}
/* -------------------------------- state -------------------------------- */
function readSharedAppearanceTheme() {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : null;
    return stored && typeof stored.theme === "object" ? stored.theme : null;
  } catch {
    return null;
  }
}

function writeSharedAppearanceTheme(theme) {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ theme }));
  } catch {}
}

function normalizeTheme(theme) {
  const out = { ...DEFAULT_STATE.theme, ...(theme || {}) };
  if (out.name !== CUSTOM_THEME_ID && !THEMES.some((item) => item.id === out.name)) out.name = DEFAULT_THEME_NAME;
  if (out.accent && !out.customColor) out.customColor = out.accent;
  delete out.accent;
  if (!out.customColor) out.customColor = DEFAULT_CUSTOM_COLOR;
  out.customPalette = {
    ...(DEFAULT_STATE.theme.customPalette || {}),
    ...(out.customPalette && typeof out.customPalette === "object" ? out.customPalette : {}),
  };
  delete out.customPalette.muted;
  if (!out.customPalette.acc) out.customPalette.acc = out.customColor;
  out.templateId = typeof out.templateId === "string" ? out.templateId : "";
  out.templateLabel = typeof out.templateLabel === "string" ? out.templateLabel.slice(0, 32) : "";
  out.solidActive = false;
  out.neon = false;
  return out;
}

function normalizeState(raw) {
  let s = {};
  try { s = typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch { s = {}; }
  const out = { ...DEFAULT_STATE, ...(s || {}) };
  // Persisted JSON is untrusted input, so every field is validated here. This
  // is shape validation, not migration: nothing rewrites a value the user set.
  if (!["randomize", "fixed", "increment", "decrement"].includes(out.seedMode)) {
    out.seedMode = DEFAULT_STATE.seedMode;
  }
  out.fullscreen = !!s.fullscreen;
  delete out.showStats;
  delete out.showSamplerPreview;
  out.expertMode = true;
  out.singleViewport = s.singleViewport === true;
  delete out.editorViewport; // Viewport backgrounds are no longer a preference.
  out.modeSettingsVisible = s.modeSettingsVisible !== false;
  delete out.i2iCardType; // Retired category preference; cards now share one library.
  out.i2iCardStyle = I2I_CARD_VISUAL_STYLE_ALIASES[out.i2iCardStyle] || out.i2iCardStyle;
  if (!I2I_CARD_VISUAL_STYLES.includes(out.i2iCardStyle)) {
    out.i2iCardStyle = DEFAULT_I2I_CARD_VISUAL_STYLE;
  }
  // Keep the generated-images drawer open for existing workflows.  Only an
  // explicit false value means the user intentionally collapsed it.
  out.recentPanelOpen = s.recentPanelOpen !== false;
  if (!s.forgeLayoutVersion) {
    out.recentPanelOpen = false;
  }
  out.forgeLayoutVersion = 1;
  out.studioDesignVersion = 1;
  out.forgeTheme = 'layout-001';
  out.studioLayout = '001';
  out.modes = s && typeof s.modes === "object" && s.modes ? s.modes : {};
  // Base models are shared across every mode except Upscale. `modeParams` owns
  // that sync in both directions, so a tab that already stores a model seeds
  // the shared slot the first time it is opened; there is nothing to harvest
  // here up front.
  out.baseModels = { ...DEFAULT_STATE.baseModels, ...(s?.baseModels && typeof s.baseModels === "object" ? s.baseModels : {}) };
  const sharedTheme = readSharedAppearanceTheme();
  out.theme = normalizeTheme(sharedTheme || (s && s.theme));
  if (!sharedTheme) writeSharedAppearanceTheme(out.theme);
  return out;
}
function migrateUpscaleModels(params, manifest) {
  if (!manifest?.models?.base?.some(spec => spec.source === "seedvr2_native_dit")) return;
  if (!params.diffusion_model || params.diffusion_model === "seedvr2_ema_7b_fp8_e4m3fn_mixed_block35_fp16.safetensors") {
    params.diffusion_model = manifest.defaults.diffusion_model;
  }
  if (!params.vae || params.vae === "ema_vae_fp16.safetensors") params.vae = manifest.defaults.vae;
}
function defaultSnapStep(mode) {
  return ["inpaint", "faceswap", "compose", "upscale"].includes(mode) ? 0 : 16;
}
function modeParams(state, mode, manifest) {
  if (!state.modes[mode]) state.modes[mode] = {};
  const params = state.modes[mode];
  migrateModeParams(params, mode, manifest?.defaults);
  migrateNativeModels(params, mode);
  if (params.op_snap === undefined) params.op_snap = defaultSnapStep(mode);
  // Batch is implemented uniformly as a queue of separate jobs.  This keeps
  // image/mask/reference modes correct and prevents an old T2I latent batch
  // setting from multiplying the requested queue count.
  // Map older slider values to the nearest available output preset.
  if (mode === "upscale") {
    migrateUpscaleModels(params, manifest);
    const resolution = Number(params.final_resolution) || 4096;
    params.final_resolution = UPSCALE_OUTPUT_PRESETS.reduce((nearest, preset) =>
      Math.abs(preset - resolution) < Math.abs(nearest - resolution) ? preset : nearest);
  }
  if (manifest && manifest.defaults) for (const k in manifest.defaults) {
    const fallback = manifest.defaults[k];
    if (params[k] === undefined) params[k] = fallback;
    if (typeof fallback === "number") {
      const numeric = Number(params[k]);
      params[k] = params[k] === "" || !Number.isFinite(numeric) ? fallback : numeric;
    }
  }
  if (mode !== "upscale") {
    const shared = sharedBaseModels(state);
    for (const key of SHARED_BASE_MODEL_KEYS) {
      if (shared[key]) params[key] = shared[key];
      else if (typeof params[key] === "string" && params[key]) shared[key] = params[key];
    }
  }
  if (params.mask_blend !== undefined) {
    params.mask_blend = Math.max(0, Math.min(64, Math.round(Number(params.mask_blend) || 0)));
  }
  if (mode === "faceswap") {
    if (!params._faceMaskLocalVersion) {
      // Existing manual snapshots already contain their old detector blur.
      // Keep those pixels as the base rather than applying that blur twice.
      if (params.face_mask_mode === "manual" && (params._stash?.maskFile || params._stash?.maskData)) {
        params.mask_blend = 0;
        params.face_mask_expand = 0;
      }
      params._faceMaskLocalVersion = 1;
    }
    params.face_mask_expand = Math.max(0, Math.min(64, Math.round(Number(params.face_mask_expand) || 0)));
  }
  if (mode === "inpaint") {
    params.inpaint_mask_expand = Math.max(0, Math.min(64, Math.round(Number(params.inpaint_mask_expand) || 0)));
    params.keep_mask_after_generation ??= true;
  }
  params._queue_batch = queueBatchCount(params._queue_batch);
  return params;
}

function firstPromptNodeByClass(prompt, classSet) {
  for (const [nodeId, node] of Object.entries(prompt || {})) {
    if (node && classSet.has(node.class_type)) return { nodeId, node };
  }
  return null;
}


const RESIZE_TO_CROP_MODES = new Set(["compose", "inpaint"]);

function adaptCropResizeToInput(prompt, mode, params) {
  if (!RESIZE_TO_CROP_MODES.has(mode)) return;
  const crop = uniquePromptNode(prompt, (_nodeId, entry) =>
    ["RMSMultinodeInpaintCrop", "RMSMultinodeComposeCrop"].includes(entry.class_type)
    && hasPromptInputs(entry, ["output_resize_to_target_size", "output_target_width", "output_target_height"])
  );
  if (!crop) return;
  // Every crop/stitch mode edits through a mask, so the full canvas must stay
  // at its native resolution for Stitch to put the pixels back. `Resize to`
  // therefore controls only the crop the sampler sees — that is where detail
  // is won or lost — and never the size of the picture that comes out. The
  // Compose's shared crop always needs one valid target resolution,
  // supplied by the INT preset in both object and paint modes. Older
  // saved nodes may still carry the former empty value, so migrate that value
  // before manifest inputs are copied into the bridge prompt. Inpaint keeps
  // supporting an empty preset as its native-size option.
  let resizeTo = resizeToPreset(params?.resize_to);
  if (mode === "compose" && resizeTo <= 0) {
    resizeTo = 1024;
    params.resize_to = resizeTo;
  }
  crop.node.inputs.output_resize_to_target_size = resizeTo > 0;
}


function uniquePromptNode(prompt, predicate) {
  const matches = [];
  for (const [nodeId, node] of Object.entries(prompt || {})) {
    if (node && predicate(nodeId, node)) matches.push({ nodeId, node });
  }
  return matches.length === 1 ? matches[0] : null;
}

function hasPromptInputs(node, fields) {
  const inputs = node?.inputs || {};
  return fields.every((field) => Object.prototype.hasOwnProperty.call(inputs, field));
}

const AUTO_BRIDGE_TOP_LEVEL_FIELDS = {
  prompt: "text",
  seed: "seed",
  image: "image_file",
  mask: "mask_file",
  reference: "reference_file",
  compositor: "compositor_json",
  room_planner: "scene_json",
};
const AUTO_BRIDGE_INPUT_FIELDS = {
  context_area: "context_area",
  steps: "steps",
  save_metadata: "save_metadata",
  mask_blend: "mask_blend",
  diffusion_model: "diffusion_model",
  clip: "clip",
  vae: "vae",
  lora_1: "lora_1",
  lora_1_strength: "lora_1_strength",
  lora_2: "lora_2",
  lora_2_strength: "lora_2_strength",
  lora_3: "lora_3",
  lora_3_strength: "lora_3_strength",
  control_pose_json: "control_pose_json",
  control_layers_json: "control_layers_json",
  control_depth_cache: "control_depth_cache",
  control_skeleton_only: "control_skeleton_only",
  resize_to: "resize_to",
  width: "width",
  height: "height",
  input_downscale: "resize_to",
  final_resolution: "final_resolution",
};

function resolveAutoBridgeManifest(manifest, prompt, mode) {
  const bridgeIn = firstPromptNodeByClass(prompt, BRIDGE_INPUT_CLASSES);
  const bridgeOut = firstPromptNodeByClass(prompt, BRIDGE_OUTPUT_CLASSES);
  if (!bridgeIn && !bridgeOut) return manifest;

  const resolved = {
    ...manifest,
    inputs: { ...(manifest?.inputs || {}) },
    _autoBridge: {
      enabled: true,
      inputNode: bridgeIn?.nodeId || "",
      outputNode: bridgeOut?.nodeId || "",
    },
  };

  const bridgeInputs = bridgeIn?.node?.inputs || {};
  const hasBridgeField = (field) => Object.prototype.hasOwnProperty.call(bridgeInputs, field);
  const bridgeMapping = (field) => ({ node: bridgeIn.nodeId, field });

  if (bridgeIn) {
    for (const [key, field] of Object.entries(AUTO_BRIDGE_TOP_LEVEL_FIELDS)) {
      if (hasBridgeField(field)) resolved[key] = bridgeMapping(field);
    }
    for (const [key, field] of Object.entries(AUTO_BRIDGE_INPUT_FIELDS)) {
      // Upscale maps input_downscale to resize_to. Patch the shared field only once.
      if (field === "resize_to" && key !== (mode === "upscale" ? "input_downscale" : "resize_to")) continue;
      if (hasBridgeField(field)) resolved.inputs[key] = bridgeMapping(field);
    }
  }
  if (bridgeOut) {
    resolved.output = { ...(manifest?.output || {}), node: bridgeOut.nodeId, kind: "bridge" };
  }
  return resolved;
}

function applyLoraSwitch(prompt, enabled = true) {
  if (enabled !== false) return;
  for (const node of Object.values(prompt)) {
    if (!["RMSOptionalLoraLoaderModelOnly", "LoraLoaderModelOnly", "LoraLoader"].includes(node.class_type)) continue;
    node.inputs.strength_model = 0;
    if (node.class_type === "LoraLoader") node.inputs.strength_clip = 0;
  }
}

function normalizeBridgePromptInputs(prompt, mode) {
  const finite = (value, fallback) => {
    const number = Number(value);
    return value === "" || !Number.isFinite(number) ? fallback : number;
  };
  const integer = (value, fallback) => {
    const number = Number(value);
    return value === "" || !Number.isInteger(number) ? fallback : number;
  };
  const boolean = (value, fallback) => {
    if (typeof value === "boolean") return value;
    if (value === 0 || value === "0") return false;
    if (value === 1 || value === "1") return true;
    return fallback;
  };
  const validJson = (value) => {
    if (typeof value !== "string" || !value.trim()) return "{}";
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? value : "{}";
    } catch {
      return "{}";
    }
  };
  const stringFields = [
  "text",
  "image_file",
  "mask_file",
  "reference_file",
  "compositor_json",
  "scene_json",
  "diffusion_model",
  "clip",
  "vae",
  "lora_1",
  "lora_2",
  "lora_3",
  "control_pose_json",
  "control_layers_json",
  "control_depth_cache"
];
  for (const entry of Object.values(prompt || {})) {
    if (!entry || !BRIDGE_INPUT_CLASSES.has(entry.class_type)) continue;
    const inputs = entry.inputs || (entry.inputs = {});
    if (mode) inputs.mode = mode;
    inputs.steps = integer(inputs.steps, 2);
    inputs.seed = integer(inputs.seed, 0);
    inputs.save_metadata = boolean(inputs.save_metadata, true);
    // Both mask editors export the adjusted mask; the bridge must not blur it again.
    inputs.mask_blend = ["faceswap", "inpaint"].includes(mode) ? 0 : Math.max(0, Math.min(64, integer(inputs.mask_blend, 64)));
    inputs.context_area = finite(inputs.context_area, 1.5);
    inputs.lora_1_strength = finite(inputs.lora_1_strength, 1.0);
    inputs.lora_2_strength = finite(inputs.lora_2_strength, 1.0);
    inputs.lora_3_strength = finite(inputs.lora_3_strength, 1.0);
    inputs.control_skeleton_only = boolean(inputs.control_skeleton_only, false);
    inputs.width = integer(inputs.width, 1024);
    inputs.height = integer(inputs.height, 1024);
    if (mode === "upscale") {
      inputs.resize_to = [512, 768, 1024, 1536].includes(Number(inputs.resize_to))
        ? Number(inputs.resize_to) : 512;
    }
    inputs.final_resolution = integer(inputs.final_resolution, 4096);
    for (const field of stringFields) {
      if (typeof inputs[field] !== "string" || (["image_file", "mask_file", "reference_file"].includes(field) && inputs[field] === "{}")) {
        inputs[field] = "";
      }
    }
    inputs.compositor_json = validJson(inputs.compositor_json);
    inputs.scene_json = validJson(inputs.scene_json);
    inputs.control_pose_json = validJson(inputs.control_pose_json);
    inputs.control_layers_json = validJson(inputs.control_layers_json);
  }
}

/* -------------------------------- control kit -------------------------------- */
function sliderRow(parent, label, get, set, min, max, step, fmt) {
  const block = el("div", "ro-block");
  block.dataset.settingHelp = label;
  const lab = el("div", "ro-label");
  lab.innerHTML = `<span>${label}</span><span class="v"></span>`;
  const vEl = lab.querySelector(".v");
  const rng = el("input", "ro-range");
  rng.type = "range"; rng.min = min; rng.max = max; rng.step = step;
  rng.setAttribute("aria-label", label);
  const render = () => { const val = get(); rng.value = val; rng.style.setProperty("--cs-fill", `${(Number(val) - min) / (max - min) * 100}%`); vEl.textContent = fmt ? fmt(val) : val; };
  rng.addEventListener("input", () => {
    set(parseFloat(rng.value));
    // A setter may normalize its value (for example, magnetic mask controls).
    // Reflect that normalized value immediately in both the thumb and label.
    const val = get();
    rng.value = val; rng.style.setProperty("--cs-fill", `${(Number(val) - min) / (max - min) * 100}%`);
    vEl.textContent = fmt ? fmt(val) : val;
  });
  block.appendChild(lab); block.appendChild(rng); parent.appendChild(block); render();
  return render;
}
function segRow(parent, label, options, get, set, cols, behaviour = {}) {
  const block = el("div", "ro-block");
  block.dataset.settingHelp = label || '';
  if (label) { const l = el("div", "ro-label"); l.innerHTML = `<span>${label}</span>`; block.appendChild(l); }
  const seg = el("div", "ro-seg");
  if (behaviour.allowEmpty) seg.dataset.emptyLabel = behaviour.emptyLabel || 'None';
  seg.style.gridTemplateColumns = `repeat(${cols || options.length}, 1fr)`;
  const chips = [];
  options.forEach((opt) => {
    // An option can carry an icon instead of a label when the row has to fit
    // more choices than the sidebar has room for words.
    const c = opt.icon
      ? el("div", "ro-chip ro-chip-icon", { html: opt.icon, title: opt.label })
      : el("div", "ro-chip", { text: opt.label });
    c.addEventListener("click", () => {
      const active = JSON.stringify(get()) === JSON.stringify(opt.value);
      const next = behaviour.allowEmpty && active
        ? (Object.prototype.hasOwnProperty.call(behaviour, "emptyValue") ? behaviour.emptyValue : null)
        : opt.value;
      set(next);
      chips.forEach(refresh);
    });
    seg.appendChild(c); chips.push({ c, opt });
  });
  const refresh = ({ c, opt }) => c.classList.toggle("is-active", JSON.stringify(get()) === JSON.stringify(opt.value));
  block.appendChild(seg); parent.appendChild(block); chips.forEach(refresh);
  return () => chips.forEach(refresh);
}
/* ============================ main UI ============================ */
function buildUI(node) {
  let disposed = false;
  let bridgeMountVersion = 0;
  const inputObjectUrls = new Set();
  const decodingInputUrls = new Set();
  const createInputObjectUrl = (file) => {
    const url = URL.createObjectURL(file);
    inputObjectUrls.add(url);
    return url;
  };
  const releaseInputObjectUrl = (url) => {
    decodingInputUrls.delete(url);
    if (inputObjectUrls.delete(url)) URL.revokeObjectURL(url);
  };
  function releaseUnusedInputUrls() {
    const retained = new Set([pending.beforeUrl, ...decodingInputUrls]);
    for (const mr of Object.values(rt().byMode)) {
      for (const url of [mr.image?.url, mr.refImage?.url, mr.resultBeforeUrl, mr._singleResult?.before, mr.recentCompareUrl]) retained.add(url);
      for (const item of mr.recentResults) retained.add(item.compareUrl);
    }
    for (const item of recentAllResults) retained.add(item.compareUrl);
    for (const url of inputObjectUrls) if (!retained.has(url)) releaseInputObjectUrl(url);
  }
  const state = normalizeState(node.properties?.[STATE_PROP]);
  const fullscreenStateKey = String(node.id);
  const sessionFullscreenState = (create = false) => {
    const workflow = workflowManager()?.activeWorkflow;
    if (!workflow) return null;
    const workflowKey = String(workflow.path || workflow.key || "");
    if (!workflowKey) return null;
    let stateMap = MULTINODE_FULLSCREEN_BY_WORKFLOW.get(workflowKey);
    if (!stateMap && create) {
      stateMap = new Map();
      MULTINODE_FULLSCREEN_BY_WORKFLOW.set(workflowKey, stateMap);
    }
    return stateMap || null;
  };
  const rememberSessionFullscreen = (enabled) => {
    sessionFullscreenState(true)?.set(fullscreenStateKey, !!enabled);
  };
  // Editor previews are PNG data URLs and can be several megabytes. Keep
  // them runtime-only: embedding them in node.properties makes ComfyUI's
  // workflow draft persistence exceed localStorage quota.
  const transientEditorPreviews = {};
  function captureAndStripEditorPreviews(targetState) {
    let stripped = false;
    const legacyPreviewMap = targetState.modes?.compose?._compositorPreviews;
    if (legacyPreviewMap && typeof legacyPreviewMap === "object") {
      for (const mode of ["compose", "paint"]) {
        const preview = legacyPreviewMap[mode];
        if (typeof preview === "string" && preview.startsWith("data:")) transientEditorPreviews[mode] = preview;
      }
    }
    for (const mode of ["compose", "paint", "controlnet"]) {
      const params = targetState.modes?.[mode];
      if (!params || typeof params !== "object") continue;
      const previewKey = mode === "controlnet" ? "_controlPreview" : "_compositorPreview";
      const legacyPreview = params[previewKey] || "";
      if (!transientEditorPreviews[mode] && typeof legacyPreview === "string" && legacyPreview.startsWith("data:")) {
        transientEditorPreviews[mode] = legacyPreview;
      }
      if (previewKey in params) { delete params[previewKey]; stripped = true; }
      if ("_compositorPreviews" in params) { delete params._compositorPreviews; stripped = true; }
    }
    return stripped;
  }
  if (captureAndStripEditorPreviews(state)) {
    node.properties = node.properties || {};
    node.properties[STATE_PROP] = JSON.stringify(state);
  }
  const persist = () => {
    if (disposed) return;
    node.properties = node.properties || {};
    node.properties[STATE_PROP] = JSON.stringify(state);
    writeSharedAppearanceTheme(state.theme);
    node.setDirtyCanvas?.(true, true);
    node.graph?.change?.();
    try { app.extensionManager?.workflow?.activeWorkflow?.changeTracker?.captureCanvasState?.(); } catch {}
  };

  const root = el("div", "rms-one");
  const localization = attachLocalization(root);
  if (!state.forgeLayoutVersion) {
    state.forgeLayoutVersion = 1;
    state.recentPanelOpen = false;
  }
  root.classList.toggle("ro-single-viewport", !!state.singleViewport);
  // Keep the theme state on the node for lifecycle and persistence helpers.
  node._multinodeState = state;
  node._multinodeFullscreen = false;
  function applyTheme() {
    const themeName = (state.theme && state.theme.name) || DEFAULT_THEME_NAME;
    const themeDef = THEMES.find((t) => t.id === themeName) || THEMES[0];
    let vectorThemeColor = themeDef.acc;
    THEMES.forEach((t) => root.classList.toggle(`ro-theme-${t.id}`, t.id === themeName));
    root.classList.remove("ro-theme-purple");
    root.classList.toggle("ro-theme-custom", themeName === CUSTOM_THEME_ID);
    const neonUi = !!state.theme.neon;
    root.classList.toggle("ro-neon", neonUi);
    root.classList.toggle("ro-solid-active", !!state.theme.solidActive);
    // RMS Base and Claude ship baked colors. Custom templates derive a full dark
    // palette from one or more user-picked colors and applies it as inline
    // overrides so surfaces follow the hue along with --acc. Simple takes the
    // same path with a fixed palette instead of the user's.
    if (themeName === CUSTOM_THEME_ID || themeName === "simple") {
      const palette = themeName === "simple"
        ? SIMPLE_THEME_PALETTE
        : (state.theme.customPalette || {});
      const acc = palette.acc || state.theme.customColor || DEFAULT_CUSTOM_COLOR;
      vectorThemeColor = acc;
      const pal = deriveCustomPalette(acc, palette);
      for (const k in pal) root.style.setProperty(k, pal[k]);
    } else {
      // Clear any leftover Custom overrides so the theme block alone wins.
      ["--acc","--acc-txt","--neon","--active-fill","--active-fill-txt","--card","--col","--ctl","--surf","--surf-hi","--surf-deep",
       "--pill","--pill-hi","--tab-bg","--tab-bg-hi","--toggle-bg","--range-track",
       "--border","--border-hi","--txt","--txt-hi","--txt-2","--muted","--muted2","--dim"]
        .forEach((k) => root.style.removeProperty(k));
      root.style.setProperty("--acc", themeDef.acc);
      root.style.setProperty("--acc-txt", contrastTextFor(themeDef.acc));
      root.style.setProperty("--neon", themeDef.neon || themeDef.acc);
      root.style.setProperty("--active-fill", themeDef.activeFill || themeDef.acc);
      root.style.setProperty("--active-fill-txt", contrastTextFor(themeDef.activeFill || themeDef.acc));
    }
    applyForgeTheme(root);
    vectorThemeColor = root.style.getPropertyValue("--acc") || vectorThemeColor;
    root.style.setProperty("--ro-vector-theme-color", vectorThemeColor);
    // Settings uses a theme-independent glass surface. Clearing legacy inline
    // drawer tokens keeps older saved nodes from affecting that background.
    requestAnimationFrame(() => {
      root.style.removeProperty("--drawer-bg");
      root.style.removeProperty("--drawer-fg");
      const redrawRoomPlanTheme = () => {
        const canvas = rt().bridge?.kind === "room_planner"
          ? rt().bridge?.handle?.editor?.overlay?.querySelector("#rp-c2d")
          : null;
        canvas?.dispatchEvent(new CustomEvent("rms-room-theme-redraw"));
      };
      redrawRoomPlanTheme();
      requestAnimationFrame(() => {
        redrawRoomPlanTheme();
      });
      if (current?.mode === "outpaint") drawSource();
    });
    node.setDirtyCanvas?.(true, true);
  }

  /* ---------- header ---------- */
  const head = el("div", "ro-head");
  const brand = el("div", "ro-brand");
  brand.appendChild(createStudioBrandMark());
  brand.appendChild(el("span", "ro-name", { html: "Multi<b>node</b>" }));
  head.appendChild(brand);
  // The rail carries only glyphs, so the header spells out the active mode.
  const modeBadge = el("div", "ro-mode-badge");
  const modeBadgeIcon = el("span", "ro-mode-badge-icon");
  const modeBadgeName = el("span", "ro-mode-badge-name");
  const modeBadgeSub = el("span", "ro-mode-badge-sub");
  const modeBadgeCopy = el("span", "ro-mode-badge-copy");
  modeBadgeCopy.append(modeBadgeName, modeBadgeSub);
  modeBadge.append(modeBadgeIcon, modeBadgeCopy);
  head.appendChild(modeBadge);
  const runTimer = el("div", "ro-run-timer", { text: "0:00" });
  runTimer.title = "Generation timer";
  const actions = el("div", "ro-actions");
  const systemStatsToolbar = createSystemStatsToolbar({ url: api.apiURL("/multinode/system-stats") });
  const statsToolbar = systemStatsToolbar.element;
  // Global settings are pinned to the foot of the mode rail, not the header.
  const settingsBtn = el("button", "ro-rail-btn ro-rail-gear", { type: "button", "aria-label": "Node settings" }); settingsBtn.innerHTML = IC_SETTINGS;
  settingsBtn.title = "Global settings";
  const stopBtn = el("button", "ro-stop-generate");
  stopBtn.type = "button";
  stopBtn.disabled = true;
  stopBtn.innerHTML = '<span class="ro-studio-glyph" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg></span><span class="ro-stop-label">Stop generation</span>';
  stopBtn.title = "Stop this Multinode generation and remove its queued prompts";
  const fsBtn = el("button", "ro-iconbtn ro-fullscreen-btn", { type: "button", "aria-label": "Fullscreen" });
  fsBtn.innerHTML = IC_EXPAND;
  fsBtn.title = "Expand to fullscreen";
  const roomSaveBtn = el("button", "ro-pillbtn ro-room-save-btn", { type: "button", text: "Save / Close" });
  roomSaveBtn.title = "Save Room 3D and leave edit mode (E)";
  const roomUndoBtn = el("button", "ro-pillbtn ro-room-undo-btn", { html: studioIcon("arrow-fat-left"), type: "button", "aria-label": "Undo last Room 3D action" });
  roomUndoBtn.title = "Undo last Room 3D action (Ctrl/Cmd+Z)";
  const roomRedoBtn = el("button", "ro-pillbtn ro-room-redo-btn", { html: studioIcon("arrow-fat-right"), type: "button", "aria-label": "Redo last Room 3D action" });
  roomRedoBtn.title = "Redo last Room 3D action (Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z)";
  const roomActions = el("div", "ro-room-actions");
  roomActions.append(roomSaveBtn);
  const roomHistoryActions = el("div", "ro-room-history-actions");
  roomHistoryActions.append(roomUndoBtn, roomRedoBtn);
  const compositorAddBtn = el("button", "ro-pillbtn ro-compositor-add-btn", { html: `${phosphorIcon("image-square", 15)}<span>Add image</span>`, type: "button", "aria-label": "Add image" });
  compositorAddBtn.title = "Add an image as a new Compose layer";
  const compositorSaveBtn = el("button", "ro-pillbtn ro-compositor-save-btn", { text: "Save / Close", type: "button" });
  compositorSaveBtn.title = "Save Compose and close edit mode (E)";
  const compositorActions = el("div", "ro-compositor-actions");
  compositorActions.append(compositorAddBtn, compositorSaveBtn);
  const headButtons = el("div", "ro-head-buttons");
  // The generation browser toggle is prepended once it exists, below.
  headButtons.append(fsBtn);
  actions.append(runTimer, statsToolbar, headButtons);
  head.appendChild(actions);
  root.appendChild(head);

  /* ---------- mode rail ---------- */
  // Modes used to be a row of text tabs under the header. They are a vertical
  // glyph rail down the left edge now, so the shell splits into the rail and a
  // stack holding everything that used to be a direct child of the root.
  const shell = el("div", "ro-shell");
  const rail = el("nav", "ro-rail", { "aria-label": "Modes" });
  const railModes = el("div", "ro-rail-modes on-scroll");
  rail.append(railModes, settingsBtn);
  const stack = el("div", "ro-stack");
  shell.append(rail, stack);
  root.appendChild(shell);
  // Only Room 3D uses this short-lived action.  It intentionally occupies the
  // empty upper-right slot below the main header, not the global actions row.
  root.append(roomActions, roomHistoryActions, compositorActions);

  /* ---------- work ---------- */
  const work = el("div", "ro-work");
  const side = el("div", "ro-side");
  const sideScroll = el("div", "ro-side-scroll on-scroll");
  side.appendChild(sideScroll);
  const genWrap = el("div", "ro-gen-wrap");
  const genBtn = el("button", "ro-generate", { html: `${studioIcon("magic-wand")}<span>Generate image</span>`, "aria-keyshortcuts": "G" });
  genWrap.append(genBtn, stopBtn); side.appendChild(genWrap);
  const modeSettingsToggle = el("button", "ro-mode-settings-toggle", {
    type: "button", html: IC_MODE_SETTINGS, title: "Mode settings", "aria-label": "Mode settings", "aria-expanded": "true",
  });
  genWrap.appendChild(modeSettingsToggle);
  function syncModeSettingsVisibility() {
    const content = sideScroll.querySelector(".ro-mode-settings-content");
    const expanded = true;
    if (content) content.hidden = !expanded;
    modeSettingsToggle.setAttribute("aria-expanded", String(expanded));
  }
  modeSettingsToggle.addEventListener("click", () => {
    state.modeSettingsVisible = !(state.modeSettingsVisible !== false);
    persist();
    syncModeSettingsVisibility();
  });

  const view = el("div", "ro-view");
  const stageWrap = el("div", "ro-stage-wrap");
  const previewCol = el("div", "ro-preview-col");
  const previewTop = el("div", "ro-preview-cell ro-preview-top");
  const previewBot = el("div", "ro-preview-cell ro-preview-bot");
  const previewTopImg = el("img"); const previewBotImg = el("img");
  const previewTopCap = el("div", "ro-preview-cap ro-source-size-cap", { text: "—" });
  const previewBotCap = el("div", "ro-preview-cap", { text: "REFERENCE" });
  const previewTopStatus = el("div", "ro-preview-status");
  const technicalFullscreenBtn = el("button", "ro-technical-fullscreen-btn", {
    type: "button", "aria-label": "Expand technical viewport", "aria-pressed": "false",
  });
  technicalFullscreenBtn.innerHTML = IC_EXPAND;
  technicalFullscreenBtn.title = "Expand technical viewport";
  previewTopStatus.append(previewTopCap, technicalFullscreenBtn);
  function emptyUploadButton() {
    const button = el("button", "ro-empty-upload", { type: "button", title: "Upload image", "aria-label": "Upload image", html: studioIcon("upload-simple") });
    button.addEventListener("pointerdown", event => event.stopPropagation());
    button.addEventListener("click", event => {
      event.stopPropagation();
      root.querySelector('.ro-forge-inputs .ro-slot-wrap input[type="file"]')?.click();
    });
    return button;
  }
  const inpaintSourceEmpty = el("div", "ro-stage-empty");
  const inpaintEmptyInner = el("div", "ro-empty-inner");
  const inpaintEmptyWatermark = el("span", "ro-empty-image", { html: phosphorIcon("images", 34) });
  inpaintEmptyInner.append(inpaintEmptyWatermark, el("div", "ro-empty-label", { text: "Drop an image here or upload an image" }));
  inpaintEmptyInner.appendChild(emptyUploadButton());
  inpaintSourceEmpty.appendChild(inpaintEmptyInner);
  inpaintSourceEmpty.style.display = "none";
  previewTop.append(previewTopImg, inpaintSourceEmpty, previewTopStatus);
  previewBot.append(previewBotImg, previewBotCap);
  previewCol.append(previewTop, previewBot);
  const stage = el("div", "ro-stage");
  const stageBadge = el("div", "ro-stage-badge");
  const stageBadgeLabel = el("span", "ro-stage-size-label", { text: "—" });
  const resultSizeBadge = el("div", "ro-stage-badge ro-viewport-image-size ro-result-size-badge");
  const resultSizeLabel = el("span", "ro-stage-size-label");
  resultSizeBadge.append(resultSizeLabel);
  const syncResultSizeBadge = createResultSizeBadge(resultSizeBadge, resultSizeLabel);
  view.append(resultSizeBadge);
  const stageFullscreenBtn = el("button", "ro-stage-fullscreen", { type: "button", "aria-keyshortcuts": "F" });
  function setMainViewportFullscreen(enabled) {
    root.classList.toggle("ro-main-viewport-fullscreen", enabled);
    stageFullscreenBtn.innerHTML = studioIcon("frame-corners-duotone");
    stageFullscreenBtn.title = enabled ? "Exit full screen (F)" : "Full screen (F)";
    stageFullscreenBtn.setAttribute("aria-label", stageFullscreenBtn.title);
    stageFullscreenBtn.setAttribute("aria-pressed", String(enabled));
    for (const btn of root.querySelectorAll(".ro-stage-fullscreen")) {
      btn.innerHTML = stageFullscreenBtn.innerHTML;
      btn.title = stageFullscreenBtn.title;
      btn.setAttribute("aria-label", btn.title);
      btn.setAttribute("aria-pressed", String(enabled));
    }
  }
  setMainViewportFullscreen(false);
  stageFullscreenBtn.addEventListener("pointerdown", event => event.stopPropagation());
  stageFullscreenBtn.addEventListener("click", event => {
    event.stopPropagation();
    setMainViewportFullscreen(!root.classList.contains("ro-main-viewport-fullscreen"));
  });
  stageBadge.append(stageBadgeLabel);
  const stageEmpty = el("div", "ro-stage-empty");
  const emptyInner = el("div", "ro-empty-inner");
  const wm = el("span", "ro-empty-image", { html: phosphorIcon("images", 34) });
  emptyInner.appendChild(wm);
  const stageEmptyLabel = el("div", "ro-empty-label", { text: "Drop an image here or upload an image" });
  emptyInner.appendChild(stageEmptyLabel);
  emptyInner.appendChild(emptyUploadButton());
  stageEmpty.appendChild(emptyInner);
  const paintCanvasOutline = el("div", "ro-paint-canvas-outline");
  paintCanvasOutline.hidden = true;
  stageEmpty.append(paintCanvasOutline);
  let canvasResizeTarget = null;
  const canvasResize = createCanvasResize(paintCanvasOutline, {
    getTarget: edge => {
      if (running || clearingMode || !current || modeParams(state, current.mode)._editorOpen || modeRt().compositorImport) return null;
      return canvasResizeTarget?.(edge);
    },
    onEnd: () => syncCanvasOutline(),
    onError: error => setStatus("err", "Resize failed: " + (error.message || error)),
  });
  function syncCanvasOutline(width, height) {
    if (canvasResize.active) return;
    paintCanvasOutline.dataset.mode = current?.mode || "";
    paintCanvasOutline.hidden = !["paint", "t2i", "outpaint"].includes(current?.mode)
      || (current?.mode === "outpaint" && !modeRt("outpaint").image);
    if (paintCanvasOutline.hidden) return;
    const container = current.mode === "outpaint" && !singleResultView.hidden ? singleResultView
      : current.mode === "t2i" ? stage : controlWorkCell;
    if (paintCanvasOutline.parentElement !== container) container.append(paintCanvasOutline);
    const t2iResult = current.mode === "t2i" && !!viewportResultUrl(modeRt("t2i"));
    paintCanvasOutline.style.background = t2iResult ? "transparent" : "";
    const params = modeParams(state, current.mode, current._manifest);
    const dimensions = current.mode === "t2i"
      ? { w: Math.max(16, Number(params.width) || 1536), h: Math.max(16, Number(params.height) || 1536) }
      : current.mode === "outpaint" ? { w: srcCanvas.width, h: srcCanvas.height }
      : currentCompositorDocSize(params, "paint");
    const snapped = snapDimensions({ w: width || dimensions.w, h: height || dimensions.h }, params.op_snap);
    const w = snapped.w, h = snapped.h;
    const containerWidth = container.clientWidth, containerHeight = container.clientHeight;
    const scale = Math.min(containerWidth / w, containerHeight / h);
    const outlineWidth = w * scale, outlineHeight = h * scale;
    // Use the same centered fit as the images and comparison canvases.
    let left = (containerWidth - outlineWidth) / 2, top = (containerHeight - outlineHeight) / 2, zoomScale = 1;
    paintCanvasOutline.style.width = `${outlineWidth}px`;
    paintCanvasOutline.style.height = `${outlineHeight}px`;
    if (current.mode !== "t2i" || t2iResult) {
      const zoom = previewZoomState(t2iResult ? "main" : pairedPreviewZoomSlot());
      zoomScale = zoom.scale;
      left = zoom.x + left * zoomScale;
      top = zoom.y + top * zoomScale;
    }
    paintCanvasOutline.style.left = "0";
    paintCanvasOutline.style.top = "0";
    paintCanvasOutline.style.transformOrigin = "0 0";
    paintCanvasOutline.style.transform = `translate(${left}px, ${top}px) scale(${zoomScale})`;
    paintCanvasOutline.style.setProperty("--canvas-handle-scale", String(1 / zoomScale));
  }
  const previewResize = new ResizeObserver(() => {
    syncSnapPreviews();
    syncCanvasOutline();
  });
  for (const viewport of [stageEmpty, stage, previewTop]) previewResize.observe(viewport);

  const resultImg = el("img", "res"); resultImg.style.display = "none";
  const liveSampler = el("div", "ro-live-sampler");
  const liveSamplerImg = el("img");
  let liveSamplerLoadToken = 0;
  let liveSamplerPendingUrl = "";
  const liveSamplerEmpty = el("div", "ro-live-sampler-empty", { text: "Sampler preview" });
  const liveSamplerCap = el("div", "ro-live-sampler-cap", { text: "Sampler preview" });
  const liveSamplerHead = el("div", "ro-live-sampler-head");
  const liveSamplerToggle = el("button", "ro-live-sampler-toggle", { type: "button", text: "−", "aria-label": "Collapse preview", "aria-expanded": "true" });
  const liveSamplerProgress = el("div", "ro-live-sampler-progress");
  const liveSamplerTrack = el("div", "ro-live-sampler-track");
  const liveSamplerFill = el("i");
  liveSamplerTrack.append(liveSamplerFill);
  liveSamplerHead.append(liveSamplerCap, liveSamplerToggle);
  liveSampler.append(liveSamplerHead, liveSamplerImg, liveSamplerEmpty, liveSamplerProgress, liveSamplerTrack);
  liveSamplerToggle.addEventListener("click", () => {
    const collapsed = liveSampler.classList.toggle("is-collapsed");
    liveSamplerToggle.textContent = collapsed ? "+" : "−";
    liveSamplerToggle.setAttribute("aria-expanded", String(!collapsed));
    liveSamplerToggle.setAttribute("aria-label", collapsed ? "Expand preview" : "Collapse preview");
  });
  const srcCanvas = el("canvas", "src"); srcCanvas.style.display = "none";
  const maskCanvas = el("canvas", "mask"); maskCanvas.style.cssText = "display:none;cursor:default;touch-action:none;image-rendering:auto;";
  const faceMaskFilter = createFaceMaskFilter(maskCanvas, root);
  // Live soft strokes stay on the GPU; readbacks are limited to restore/export.
  maskCanvas.getContext("2d");
  const {cursor: brushCursor, host: brushCursorHost} = createBrushCursor();
  const brushCursorMotion = new BrushCursorMotion(brushCursor);
  // compare (before/after)
  const compareWrap = el("div", "ro-compare"); compareWrap.style.display = "none";
  const cmpBefore = el("img", "cmp-before");
  const cmpAfter = el("img", "cmp-after");
  const cmpCanvas = el("canvas", "ro-compare-canvas");
  const cmpHandle = el("div", "ro-compare-handle");
  compareWrap.append(cmpBefore, cmpAfter, cmpCanvas, cmpHandle);
  const recentPanel = el("aside", "ro-recent");
  const recentHead = el("div", "ro-recent-head");
  const recentTools = el("div", "ro-recent-tools");
  const recentSizeToggle = el("button", "ro-iconbtn ro-recent-size-toggle", { html: IC_SINGLE_TILE, type: "button" });
  const recentScopeToggle = el("button", "ro-iconbtn ro-recent-scope-toggle", { html: IC_MODE_CURRENT, type: "button" });
  const recentOpenFolder = el("button", "ro-iconbtn ro-recent-folder", { html: IC_FOLDER, type: "button" });
  const recentHistoryToggle = el("button", "ro-iconbtn ro-recent-history-toggle", { html: IC_SESSION_HISTORY, type: "button" });
  recentTools.append(recentSizeToggle, recentOpenFolder);
  recentHead.appendChild(recentTools);
  const recentScroll = el("div", "ro-recent-scroll on-scroll");
  const recentGrid = el("div", "ro-recent-grid");
  recentScroll.appendChild(recentGrid);
  recentPanel.append(recentHead, recentScroll);
  const recentToggle = el("button", "ro-iconbtn ro-recent-toggle", { html: IC_RESULTS_PANEL, type: "button" });
  let recentVisibleCount = RECENT_RESULT_PAGE_SIZE;
  let recentRenderFrame = 0;
  const recentCards = new Map();
  const recentThumbnails = new GalleryThumbnailCache({ capacity: RECENT_RESULT_PAGE_SIZE });
  let recentFilterAll = true;
  let recentLargeTiles = false;
  let recentIncludeHistory = true;
  let recentAllResults = [];
  let recentAllLoading = false;
  let recentAllLoadRevision = 0;
  let recentDragKey = "";
  let recentRenderPending = false;
  let recentSuppressedClickKey = "";
  const unifiedGenerations = createUnifiedGenerations({
    root, panel: recentPanel, head: recentHead, tools: recentTools,
    sizeButton: recentSizeToggle, folderButton: recentOpenFolder,
    onFilter: setRecentFilter, onHistory: setRecentHistory,
    onMore: () => { recentVisibleCount += RECENT_RESULT_PAGE_SIZE; renderRecentPanel(current?.mode); },
    onClose: () => { state.recentPanelOpen = false; syncRecentPanelVisibility(); persist(); },
    onUse: item => useAsSource(item.url, item.filename),
  });
  const controlSplit = el("div", "ro-control-split");
  const controlWorkCell = el("div", "ro-control-cell is-empty");
  const controlResultCell = el("div", "ro-control-cell ro-control-compare is-empty");
  const controlWorkImg = el("img", "ro-control-work-img");
  controlWorkImg.addEventListener("load", () => { syncControlSplitCaptions(); syncSnapPreviews(); });
  const controlResultBefore = el("img", "ro-control-result-before");
  const controlResultImg = el("img", "ro-control-result-after");
  const controlResultCanvas = el("canvas", "ro-compare-canvas");
  const controlResultHandle = el("div", "ro-compare-handle");
  let mainCompareRenderer = null;
  let pairedCompareRenderer = null;
  let singleCompareRenderer = null;
  const makeControlEmpty = (result = false) => {
    const empty = el("div", "ro-stage-empty");
    const inner = el("div", "ro-empty-inner");
    const watermark = el("span", "ro-empty-image", { html: phosphorIcon("images", 34) });
    inner.append(watermark, el("div", "ro-empty-label", { text: result ? "Your generated image will appear here" : "Drop an image here or upload an image" }));
    if (!result) inner.appendChild(emptyUploadButton());
    empty.appendChild(inner);
    return empty;
  };
  const controlWorkCap = el("div", "ro-control-cap ro-source-size-cap", { text: "—" });
  const controlResultCap = el("div", "ro-control-cap ro-final-size-cap", { text: "—" });
  const sizeCapFullscreenButtons = new Map();
  for (const cap of [controlWorkCap, controlResultCap]) {
    const btn = stageFullscreenBtn.cloneNode(true);
    btn.addEventListener("pointerdown", event => event.stopPropagation());
    btn.addEventListener("click", event => { event.stopPropagation(); stageFullscreenBtn.click(); });
    sizeCapFullscreenButtons.set(cap, btn);
    cap.append(btn);
  }
  const composeUseBtn = el("button", "ro-compose-use", { text: "Use" });
  composeUseBtn.type = "button";
  composeUseBtn.title = "Add this generation as the top Compose layer";
  composeUseBtn.style.display = "none";
  controlWorkCell.append(controlWorkImg, makeControlEmpty(), controlWorkCap);
  controlResultCell.append(controlResultBefore, controlResultImg, controlResultCanvas, controlResultHandle, makeControlEmpty(true), controlResultCap, composeUseBtn);
  controlSplit.append(controlWorkCell, controlResultCell);
  previewResize.observe(controlWorkCell);
  const controlPrep = el("div", "ro-control-prep");
  const controlPrepPill = el("div", "ro-control-prep-pill");
  const controlPrepLabel = el("span", null, { text: "Calculating depth…" });
  controlPrepPill.append(el("div", "ro-control-prep-spinner"), controlPrepLabel);
  controlPrep.appendChild(controlPrepPill);
  function showEmptyControlSplit() {
    controlWorkImg.removeAttribute("src");
    pairedCompareRenderer?.clear();
    controlWorkCell.classList.add("is-empty");
    controlResultCell.classList.add("is-empty");
    setControlSplitVisible(true);
    stageEmpty.style.display = "none";
    syncControlSplitCaptions();
  }
  function syncControlSplitCaptions(mode = current?.mode) {
    controlWorkCell.querySelector('.ro-empty-label').textContent = mode === "paint"
      ? "Create your masterpieces here"
      : "Drop an image here or upload an image";
    syncCanvasOutline();
    const finalSize = formatImageDimensions(plannedOutputDimensions(mode));
    syncSourceSizeCaption(controlWorkCap, mode);
    controlResultCap.textContent = finalSize || "—";
    controlResultCap.append(sizeCapFullscreenButtons.get(controlResultCap));
  }
  const editBtn = el("div", "ro-editbtn", { text: "✎ Edit mask" }); editBtn.style.display = "none";
  const resultUseBtn = el("button", "ro-result-use", { text: "Use" });
  resultUseBtn.type = "button";
  resultUseBtn.title = "Use this generation as the new source";
  resultUseBtn.style.display = "none";
  const RESULT_USE_MODES = new Set(["i2i", "inpaint", "outpaint", "faceswap", "controlnet"]);
  const viewportActions = el("div", "ro-viewport-actions", { "aria-label": "Viewport actions" });
  const viewportUseBtn = el("button", "ro-viewport-action ro-viewport-use", {
    type: "button", text: "Use", title: "Use result", "aria-label": "Use result",
  });
  const viewportEditBtn = el("button", "ro-viewport-action ro-viewport-edit", {
    type: "button", html: IC_VIEWPORT_EDIT, title: "Edit (E)", "aria-label": "Edit", "aria-pressed": "false", "aria-keyshortcuts": "E",
  });
  const viewportLayoutBtn = el("button", "ro-viewport-action ro-viewport-layout", {
    type: "button", html: IC_VIEWPORT_LAYOUT,
    title: "Switch to 1 viewport (1)", "aria-label": "Switch to 1 viewport", "aria-pressed": "false", "aria-keyshortcuts": "1 2",
  });
  const viewportClearRoomBtn = el("button", "ro-viewport-action ro-viewport-clear-room", {
    type: "button", html: `${studioIcon('delete-one-outline')}<span>Clear</span>`, title: "Clear scene", "aria-label": "Clear scene", "aria-expanded": "false",
  });
  viewportClearRoomBtn.hidden = true;
  const roomClearConfirm = el("div", "ro-room-clear-confirm", { role: "dialog", "aria-label": "Очистить сцену?" });
  roomClearConfirm.hidden = true;
  let clearConfirmMode = null;
  let clearingMode = false;
  const roomClearChoices = el("div", "ro-seg");
  const roomClearYes = el("button", "ro-chip", { type: "button", text: "Да" });
  const roomClearNo = el("button", "ro-chip is-active", { type: "button", text: "Нет" });
  roomClearChoices.append(roomClearYes, roomClearNo);
  roomClearConfirm.append(el("div", "ro-label", { text: "Действительно очистить сцену?" }), roomClearChoices);
  const closeRoomClearConfirm = () => {
    clearConfirmMode = null;
    roomClearConfirm.hidden = true;
    viewportClearRoomBtn.setAttribute("aria-expanded", "false");
  };
  viewportClearRoomBtn.addEventListener("click", () => {
    if (viewportClearRoomBtn.disabled) return;
    roomClearConfirm.hidden = !roomClearConfirm.hidden;
    clearConfirmMode = roomClearConfirm.hidden ? null : current?.mode;
    viewportClearRoomBtn.setAttribute("aria-expanded", String(!roomClearConfirm.hidden));
    if (!roomClearConfirm.hidden) roomClearNo.focus();
  });
  roomClearNo.addEventListener("click", () => { closeRoomClearConfirm(); viewportClearRoomBtn.focus(); });
  root.addEventListener("pointerdown", event => {
    if (!event.composedPath().includes(roomClearConfirm) && !event.composedPath().includes(viewportClearRoomBtn)) closeRoomClearConfirm();
    root.querySelectorAll('.ro-compose-clear-trigger').forEach(trigger => {
      if (!trigger.contains(event.target)) {
        trigger.querySelector('.ro-compose-clear-confirm').hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
      }
    });
  });
  roomClearConfirm.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.stopPropagation(); closeRoomClearConfirm(); viewportClearRoomBtn.focus(); }
  });
  roomClearYes.addEventListener("click", async () => {
    const mode = clearConfirmMode;
    closeRoomClearConfirm();
    if (!mode || mode !== current?.mode || running || clearingMode || upscaleFolder.preparing) return;
    clearingMode = true;
    viewportClearRoomBtn.disabled = true;
    try {
      await clearCurrentModeContent();
    }
    catch (error) { setStatus("err", "Clear failed: " + (error.message || error)); }
    finally { clearingMode = false; syncViewportActions(); }
  });
  viewportActions.append(viewportUseBtn, viewportLayoutBtn);
  const generatedResultImages = [resultImg, cmpAfter, controlResultImg];
  generatedResultImages.forEach((image) => {
    image.draggable = false;
    image.addEventListener("dragstart", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  });
  const bridgeHost = el("div", "ro-bridge-host");
  function setControlSplitVisible(visible) {
    controlSplit.style.display = visible ? "grid" : "none";
    view.classList.toggle("ro-paired-visible", visible);
    stage.classList.toggle("ro-paired-visible", visible);
    // A paired viewport already owns one size caption per pane. Keeping the
    // generic stage badge beneath it creates the offset, doubled pill visible
    // around the result caption.
    stageBadge.style.display = visible ? "none" : "";
  }
  stage.append(stageEmpty, resultImg, srcCanvas, maskCanvas, brushCursorHost, compareWrap, controlSplit, editBtn, resultUseBtn, bridgeHost, stageBadge, controlPrep, viewportActions);
  stageWrap.append(stage, previewCol, liveSampler);
  view.appendChild(stageWrap);
  view.appendChild(stageBadge);
  // The mode's own controls share the rail's dark field on the left. The
  // viewport follows them, while the optional result browser stays on the
  // right and keeps all of its production-only controls.
  work.append(side, view, recentPanel);
  stack.appendChild(work);
  headButtons.prepend(recentToggle);
  function syncRecentPanelVisibility() {
    const open = state.recentPanelOpen === true;
    recentPanel.classList.toggle("is-collapsed", !open);
    if (!open) unifiedGenerations.closeImage();
    else queueMicrotask(() => renderRecentPanel());
    recentToggle.classList.toggle("is-active", open);
    recentToggle.setAttribute("aria-expanded", String(open));
    recentToggle.setAttribute("aria-label", open ? "Hide generated images" : "Show generated images");
    recentToggle.title = open ? "Hide generated images" : "Show generated images";
  }
  recentToggle.addEventListener("click", () => {
    state.recentPanelOpen = state.recentPanelOpen !== true;
    syncRecentPanelVisibility();
    persist();
  });
  syncRecentPanelVisibility();
  const dismissGenerationsOutside = event => {
    if (state.recentPanelOpen !== true || recentPanel.contains(event.target) || recentToggle.contains(event.target)) return;
    state.recentPanelOpen = false;
    syncRecentPanelVisibility();
    persist();
  };
  for (const type of ["pointerdown", "mousedown"]) document.addEventListener(type, dismissGenerationsOutside, true);
  const clipboardProxy = el("textarea", "ro-clipboard-proxy");
  clipboardProxy.tabIndex = -1;
  clipboardProxy.setAttribute("aria-hidden", "true");
  root.appendChild(clipboardProxy);

  /* ---------- prompt (Prompt Builder-style) ---------- */
  const sidePrompt = el("div", "ro-side-prompt");
  const sidePromptHead = el("div", "ro-side-prompt-head");

  const presetFolderBtn = el("button", "ro-side-prompt-folder");
  presetFolderBtn.type = "button";
  presetFolderBtn.title = "Open the preset-card folder for the current mode. Your prompts.json replaces its bundled cards. Rename the file and reload the page to see new cards after an update.";
  presetFolderBtn.innerHTML = studioIcon("folder-open-filled");
  sidePromptHead.appendChild(presetFolderBtn);
  viewportEditBtn.className = "ro-empty-upload ro-open-edit-center";
  viewportEditBtn.innerHTML = `${phosphorIcon('pencil-simple', 14)}<span>Open Edit</span>`;
  viewportEditBtn.hidden = true;
  sidePromptHead.appendChild(viewportEditBtn);

  // Either the selected card writes the prompt, or the user does.
  const promptModeSwitch = el("div", "ro-prompt-mode-switch");
  promptModeSwitch.setAttribute("role", "group");
  promptModeSwitch.setAttribute("aria-label", "Prompt source");
  const cardPromptBtn = el("button", "ro-prompt-mode-btn", { text: "Card prompt" });
  cardPromptBtn.type = "button";
  cardPromptBtn.title = "Take the prompt from the selected card";
  const customPromptBtn = el("button", "ro-prompt-mode-btn", { text: "Custom prompt" });
  customPromptBtn.type = "button";
  promptModeSwitch.append(cardPromptBtn, customPromptBtn);

  // Replace cards can name both the existing subject and its replacement.
  const targetRow = el("div", "ro-target-row");
  const targetLbl = el("div", "ro-prompt-lbl", { text: "Target" });
  const targetInput = el("input", "ro-input ro-target-input"); targetInput.type = "text"; targetInput.placeholder = "object";
  targetRow.append(targetLbl, targetInput);
  sidePromptHead.prepend(targetRow);
  const targetOutRow = el("div", "ro-target-row ro-target-out-row");
  targetOutRow.hidden = true;
  const targetOutLbl = el("div", "ro-prompt-lbl", { text: "Target out" });
  const targetOutInput = el("input", "ro-input ro-target-input");
  targetOutInput.type = "text";
  targetOutInput.placeholder = "new object";
  targetOutInput.setAttribute("aria-label", "Target out");
  targetOutRow.append(targetOutLbl, targetOutInput);
  targetRow.after(targetOutRow);
  sidePrompt.append(sidePromptHead, promptModeSwitch);

  const actionChips = el("div", "ro-action-chips");

  let draggedActionId = "";
  const dock = el("div", "ro-dock");
  dock.append(actionChips);
  const memoryGuidance = createMemoryGuidance(api);
  const forgeLayout = createForgeLayout({ root, stack, work, side, sideScroll, dock, modeBadge, headButtons, state, persist, applyTheme, memoryGuidance });
  void memoryGuidance.load();
  const disposeUpdates = mountUpdateControl({root, button:root.querySelector('.ro-rail-update'), api,
    saveWorkflow: async () => {
      if (document.querySelector('.rms-one.ro-editor-open')) throw new Error('Save and close the open Multinode editors before updating.');
      persist();
      const result = await app.graphToPrompt();
      if (!result?.workflow?.nodes) throw new Error('Could not save the active workflow. Update was not started.');
      return result.workflow;
    }});
  presetFolderBtn.className = "ro-forge-icon ro-card-folder";
  presetFolderBtn.setAttribute("aria-label", "Open preset card folder");
  root.querySelector(".ro-studio-card-arrows").appendChild(presetFolderBtn);
  stageBadge.classList.add("ro-viewport-image-size");
  view.appendChild(stageBadge);
  customPromptBtn.innerHTML = `${studioIcon("edit-settings-24-filled")}<span class="ro-prompt-mode-label">Custom prompt</span><span class="ro-001-custom-label">Custom prompt</span>`;
  customPromptBtn.classList.add("ro-forge-custom-prompt");
  actionChips.prepend(customPromptBtn);
  promptModeSwitch.remove();

  // Prompt preview/editor
  const promptTa = el("textarea"); promptTa.placeholder = "";
  promptTa.value = state.prompt || "";
  sidePrompt.appendChild(promptTa);
  // The mode panel is rebuilt on every mode switch, so the prompt block is
  // re-seated after it: below the upload slots when the mode has them.
  function mountSidePrompt() {
    side.prepend(sidePrompt);
  }

  const forgeCompare = el("div", "ro-forge-compare");
  forgeCompare.prepend(stageFullscreenBtn);
  const forgeClearMask = el("button", "ro-clear-mask-btn", { text: "Clear mask" });
  forgeClearMask.type = "button";
  forgeClearMask.addEventListener("click", clearMask);
  forgeCompare.append(forgeClearMask);
  const maskOpacityValue = el("output", "", { text: "75%" });
  const maskOpacitySlider = el("input", "", { type: "range", min: "0", max: "100", step: "1", value: "75", "aria-label": "Mask display opacity" });
  function maskDisplayOpacity(mode = current?.mode) {
    const saved = state.maskDisplayOpacity?.[mode];
    return Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) : 75;
  }
  maskOpacitySlider.addEventListener("input", () => {
    if (!usesInpaintLayout(current?.mode)) return;
    const value = Number(maskOpacitySlider.value);
    maskOpacitySlider.style.setProperty("--cs-fill", `${value}%`);
    (state.maskDisplayOpacity ||= {})[current.mode] = value;
    maskOpacityValue.textContent = `${value}%`;
    // Display only: never alter mask pixels or generation parameters.
    maskCanvas.style.opacity = String(value / 100);
  });
  maskOpacitySlider.addEventListener("change", persist);
  // Move the existing controls so their handlers and availability rules stay intact.
  forgeCompare.append(viewportActions);
  stageWrap.append(forgeCompare);
  const maskEditorTools = el("aside", "ro-mask-editor-tools");
  maskEditorTools.hidden = true;
  const maskEditorHeader = el("div", "ro-mask-editor-header");
  const maskEditorTitle = el("strong", "ro-mask-editor-title", { text: "Brush" });
  maskEditorHeader.append(maskEditorTitle);
  const maskEditorHeaderActions = el("div", "ro-mask-editor-header-actions");
  const maskEditorUploads = el("div", "ro-editor-uploads");
  maskEditorHeader.append(maskEditorHeaderActions);
  let maskEditorTool = "brush";
  const maskEditorActions = el("div", "ro-mask-editor-actions");
  for (const [tool, label, icon] of [["brush", "Brush", "paint-brush"], ["erase", "Eraser", "eraser"]]) {
    const button = el("button", "ro-mask-tool", { type: "button", title: label, "aria-label": label });
    button.innerHTML = studioIcon(tool === "brush" ? "paint-brush" : "eraser-segment-24-filled");
    button.dataset.tool = tool;
    button.classList.toggle("is-active", tool === maskEditorTool);
    button.setAttribute("aria-pressed", String(tool === maskEditorTool));
    button.addEventListener("click", () => {
      maskEditorTool = tool;
      maskEditorTitle.textContent = label;
      for (const item of maskEditorActions.querySelectorAll("[data-tool]")) {
        item.classList.toggle("is-active", item === button);
        item.setAttribute("aria-pressed", String(item === button));
      }
    });
    maskEditorActions.append(button);
  }
  forgeClearMask.classList.add("ro-mask-tool");
  forgeClearMask.title = "Clear mask";
  forgeClearMask.setAttribute("aria-label", "Clear mask");
  forgeClearMask.innerHTML = studioIcon("delete-dismiss-24-filled");
  maskEditorActions.append(forgeClearMask);
  const maskEditorBrush = el("div", "ro-mask-editor-brush");
  const faceMaskControls = el("div", "ro-face-mask-controls");
  faceMaskControls.hidden = true;
  const faceMaskModes = el("div", "ro-seg");
  faceMaskModes.style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))";
  const faceMaskAuto = el("button", "ro-chip", { type: "button", text: "Auto mask" });
  const faceMaskManual = el("button", "ro-chip", { type: "button", text: "Manual mask" });
  const faceMaskStatus = el("div", "ro-hint");
  faceMaskModes.append(faceMaskAuto, faceMaskManual);
  faceMaskControls.append(faceMaskModes, faceMaskStatus);
  faceMaskAuto.addEventListener("click", () => setFaceMaskMode("auto"));
  faceMaskManual.addEventListener("click", () => setFaceMaskMode("manual"));
  const maskEditorOpacity = el("div", "ro-mask-editor-slider", { title: "Mask display opacity" });
  maskEditorOpacity.dataset.settingHelp = "Mask display opacity";
  maskEditorOpacity.innerHTML = '<span class="ro-editor-slider-label">Opacity</span>';
  maskEditorOpacity.append(maskOpacitySlider, maskOpacityValue);
  const maskEditorHint = el("div", "ro-mask-editor-hint");
  const maskRetainRow = el("div", "ro-mask-retain");
  maskRetainRow.dataset.settingHelp = "Keep mask after generation";
  const maskRetainLabel = "Keep mask after generation";
  const maskRetainToggle = el("button", "ro-toggle", { type: "button", role: "switch", "aria-label": maskRetainLabel });
  maskRetainToggle.append(el("span", "knob"));
  maskRetainRow.append(el("span", "", { text: maskRetainLabel }), maskRetainToggle);
  function refreshMaskRetainToggle() {
    maskRetainRow.hidden = current?.mode !== "inpaint";
    const keep = state.modes.inpaint?.keep_mask_after_generation !== false;
    maskRetainToggle.classList.toggle("on", keep);
    maskRetainToggle.setAttribute("aria-checked", String(keep));
  }
  maskRetainToggle.addEventListener("click", () => {
    const params = modeParams(state, "inpaint");
    params.keep_mask_after_generation = !params.keep_mask_after_generation;
    refreshMaskRetainToggle();
    persist();
  });
  const maskEditorShortcuts = el("div", "ro-mask-editor-shortcuts");
  maskEditorShortcuts.append(el("strong", "", { text: "Brush shortcuts" }));
  for (const [prefix, button, direction, text] of [
    ["", "LMB", "", "Paint"],
    ["", "RMB", "", "Erase"],
    ["", "C", "", "Clear mask"],
    ["Alt + ", "RMB", " + ↔", "Brush size"],
    ["Alt + ", "RMB", " + ↕", "Brush softness"],
  ]) {
    const row = el("p");
    const keys = el("kbd");
    keys.append(prefix, el("span", "", { text: button }), direction);
    row.append(keys, " — ", el("span", "", { text }));
    maskEditorShortcuts.append(row);
  }
  maskEditorHint.append(maskRetainRow, maskEditorShortcuts,
    el("strong", "", { text: "Change only the area you paint" }),
    el("p", "", { text: "Paint over the area you want to change. Your prompt describes what appears inside the mask. The rest of the image stays unchanged." }));
  const maskSettingsScroll = el("div", "ro-mask-settings-scroll");
  maskSettingsScroll.append(faceMaskControls, maskEditorActions, maskEditorBrush, maskEditorOpacity, maskEditorHint);
  maskEditorTools.append(maskEditorHeader, maskEditorUploads, maskSettingsScroll);
  stageWrap.append(maskEditorTools);
  const singleResultView = el("div", "ro-compare ro-single-result-view");
  singleResultView.hidden = true;
  const singleBefore = el("img", "ro-compare-source");
  const singleAfter = el("img", "ro-compare-source");
  const singleCanvas = el("canvas", "ro-compare-canvas");
  const singleHandle = el("div", "ro-compare-handle");
  singleResultView.append(singleBefore, singleAfter, singleCanvas, singleHandle);
  stageWrap.append(singleResultView);
  previewResize.observe(singleResultView);


  // --- Prompt Builder logic ---
  function pbState(mode) {
    const m = mode || (current && current.mode);
    const p = modeParams(state, m);
    if (!p._pb) {
      const tpl = PROMPT_TEMPLATES[m];
      const firstAction = tpl && tpl.actions && tpl.actions[0] ? tpl.actions[0].id : "";
      p._pb = { action: firstAction, target: (tpl && tpl.defaultTarget) || "", manual: false, manualText: "", customActions: [], customActionsGlobal: true, actionOrder: [] };
    }
    if (!Array.isArray(p._pb.customActions)) p._pb.customActions = [];
    if (!Array.isArray(p._pb.actionOrder)) p._pb.actionOrder = [];
    if (m) {
      if (p._pb.customActionsGlobal) p._pb.customActions = customActionsForMode(m);
      else {
        const migration = mergeCustomActionsIntoLibrary(m, p._pb.customActions);
        p._pb.customActions = migration.actions;
        // Keep workflow-local cards until the shared library actually accepts
        // them. A quota/access failure must not mark migration as complete.
        p._pb.customActionsGlobal = migration.persisted;
      }
    }
    if (typeof p._pb.manualText !== "string") {
      p._pb.manualText = p._pb.manual && m === current?.mode ? String(state.prompt || "") : "";
    }
    const pb = p._pb;
    const actions = PROMPT_TEMPLATES[m]?.actions || [];
    migratePresetSelection(m, pb, actions);
    if (m === "i2i" || m === "inpaint") {
      const savedAction = actions.find(a => a.id === pb.action) || pb.customActions.find(a => a.id === pb.action);
      const dual = !pb.manual && usesTwoTargets(savedAction, m);
      if (pb.targetOut === undefined) {
        // Older workflows shared one value between the ordinary Target and Target out.
        const savedPair = !pb.manual && (pb.targetIn !== undefined || dual);
        pb.targetOut = savedPair ? pb.target || "" : "";
        if (!savedPair) pb.targetIn = pb.target || "";
      }
      // Target and Target in name the same object; Target out stays independent.
      if (dual) pb.target = pb.targetIn || "";
      else pb.targetIn = pb.target || "";
    }
    return pb;
  }
  function actionInfo(mode, actionId) {
    const m = mode || (current && current.mode);
    const tpl = PROMPT_TEMPLATES[m];
    const pb = pbState(m);
    const id = actionId || pb.action;
    const base = (tpl && tpl.actions || []).find((a) => a.id === id);
    if (base) return { action: base, custom: false };
    const custom = pb.customActions.find((a) => a.id === id);
    return custom ? { action: custom, custom: true } : { action: null, custom: false };
  }
  function orderedActions(tpl, pb) {
    const allActions = [
      ...(tpl.actions || []).map((action) => ({ action, custom: false })),
      ...pb.customActions.map((action) => ({ action, custom: true })),
    ];
    if (!pb.actionOrder.length) return allActions;
    const byId = new Map(allActions.map((item) => [item.action.id, item]));
    const ordered = [];
    const seen = new Set();
    pb.actionOrder.forEach((id) => {
      const item = byId.get(id);
      if (!item || seen.has(id)) return;
      seen.add(id);
      ordered.push(item);
    });
    allActions.forEach((item) => {
      if (!seen.has(item.action.id)) ordered.push(item);
    });
    return ordered;
  }
  function swapActionChips(actionId, targetActionId) {
    if (!current || !actionId || actionId === targetActionId) return;
    const tpl = PROMPT_TEMPLATES[current.mode];
    const pb = pbState();
    const actionOrder = orderedActions(tpl, pb).map((item) => item.action.id);
    const actionIndex = actionOrder.indexOf(actionId);
    if (actionIndex === -1) return;
    const targetIndex = actionOrder.indexOf(targetActionId);
    if (targetIndex === -1) return;
    [actionOrder[actionIndex], actionOrder[targetIndex]] = [actionOrder[targetIndex], actionOrder[actionIndex]];
    pb.actionOrder = actionOrder;
    persist();
    rebuildActionChips();
  }
  function activateFirstModeAction(mode) {
    const tpl = PROMPT_TEMPLATES[mode];
    if (!tpl || !tpl.actions || !tpl.actions.length) return;
    const pb = pbState(mode);
    const available = new Set([
      ...tpl.actions.map((action) => action.id),
      ...pb.customActions.map((action) => action.id),
    ]);
    // A mode keeps its own last selected action. Fall back to the first
    // built-in action only for a new mode state or after a saved action was
    // removed/renamed out of the current action list.
    if (!pb.action || !available.has(pb.action)) {
      pb.action = tpl.actions[0].id;
    }
    if (!pb.target && tpl.defaultTarget) pb.target = tpl.defaultTarget;
  }
  function usesTwoTargets(action, mode = current?.mode) {
    return ["i2i", "inpaint"].includes(mode)
      && action?.text.includes("[TARGET_IN]") && action.text.includes("[TARGET_OUT]");
  }
  function usesSunDirection(action) {
    return current?.mode === "i2i" && action?.id === "relight_sunset";
  }
  function syncPromptTargets() {
    const pb = pbState();
    targetRow.hidden = current?.mode === "compose" && pb.action === "fill" && !pb.manual;
    const action = actionInfo(current?.mode, pb.action).action;
    const dual = !pb.manual && usesTwoTargets(action);
    const sunDirection = !pb.manual && usesSunDirection(action);
    sidePromptHead.classList.toggle("has-two-targets", dual);
    targetOutRow.hidden = !dual;
    targetLbl.textContent = dual ? "Target in" : "Target";
    targetInput.setAttribute("aria-label", targetLbl.textContent);
    targetInput.placeholder = dual ? "existing object" : sunDirection ? "right / left / front / back" : "object";
    targetInput.value = (dual ? pb.targetIn : sunDirection ? (pb.sunDirection ?? "right") : pb.target) || "";
    targetOutInput.value = pb.targetOut || "";
  }
  function compilePrompt() {
    if (!current) return "";
    const tpl = PROMPT_TEMPLATES[current.mode];
    const pb = pbState();
    if (pb.manual || !pb.action) return (pb.manualText || "").replace(/\[OBJECT\]/g, () => (pb.target || "").trim() || "object");
    if (!tpl) return state.prompt || "";
    const act = actionInfo(current.mode, pb.action).action;
    if (!act) return state.prompt || "";
    if (current.mode === "controlnet" && pb.action === "refcontrol") {
      return controlnetTrigger(modeParams(state, "controlnet").control_layers_json);
    }
    if (usesTwoTargets(act)) {
      const targetIn = (pb.targetIn || "").trim();
      const targetOut = (pb.targetOut || "").trim();
      const input = targetIn || (current.mode === "inpaint" ? "the object inside the masked area" : "the main subject");
      // Only Target in: identify the source object, take its replacement from
      // the reference. Keep explicit pairs and legacy Target out-only states.
      const template = targetIn && !targetOut && typeof act.referenceText === "string"
        ? act.referenceText : act.text;
      return template.replace(/\[TARGET_IN\]|\[TARGET_OUT\]|\[OBJECT\]/g, (token) => token === "[TARGET_IN]" ? input : targetOut || "object");
    }
    const sunDirection = usesSunDirection(act);
    const tgt = (sunDirection ? pb.sunDirection || "" : pb.target || "").trim() || (sunDirection ? "right" : "object");
    return act.text.replace(/\[TARGET\]|\[OBJECT\]/g, () => tgt);
  }
  function refreshControlPrompt() {
    if (current?.mode !== "controlnet") return;
    const pb = pbState();
    if (!pb.manual && pb.action === "refcontrol") applyCompiled();
  }
  function deleteCustomAction(actionId) {
    if (!current) return;
    const pb = pbState();
    const exists = pb.customActions.some((action) => action.id === actionId);
    if (!exists) return;
    const wasActive = pb.action === actionId;
    if (!removeCustomAction(current.mode, actionId)) return reportCardStorageError();
    pb.customActions = customActionsForMode(current.mode);
    pb.actionOrder = pb.actionOrder.filter((id) => id !== actionId);
    if (wasActive) {
      const tpl = PROMPT_TEMPLATES[current.mode];
      pb.action = tpl && tpl.actions && tpl.actions[0] ? tpl.actions[0].id : "";
      pb.manual = false;
    }
    rebuildActionChips();
    if (wasActive) applyCompiled();
    else persist();
  }
  function beginCustomActionRename(action, chip, labelEl) {
    if (!action || !chip || chip.querySelector(".ro-action-rename")) return;
    const input = el("input", "ro-action-rename");
    input.type = "text";
    input.value = action.label || "";
    input.placeholder = "Action name";
    labelEl.replaceWith(input);
    const finish = () => {
      if (!input.isConnected) return;
      const label = el("span", "ro-action-custom-label", { text: (action.label || "").trim() || "Untitled" });
      input.replaceWith(label);
    };
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("dblclick", (e) => e.stopPropagation());
    input.addEventListener("input", () => {
      const next = { ...action, label: input.value };
      if (!saveCustomAction(current?.mode, next)) return reportCardStorageError();
      action.label = next.label;
      persist();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    });
    input.addEventListener("blur", finish, { once: true });
    input.focus();
    input.select();
  }
  const I2I_VECTOR_KIND_BY_ACTION = Object.freeze({
    view: "top",
    remove: "remove",
    stylization: "style",
    white_background: "studio",
    turn_above: "top",
    turn_right: "rotate",
    show_front: "front",
    grid_2x2: "grid",
    replace_clothes: "clothes",
    anime: "anime",
    transform_real: "camera",
    place_character: "place",
    remove_character: "remove",
    relight_night: "night",
    relight_day: "day",
    sketch: "sketch",
    refine: "refine",
    refine_night: "night",
    refine_white: "studio",
  });
  // Keep the opt-in duotone illustrations independent of the compact icons.
  const I2I_GLYPH_BY_KIND = Object.freeze({
    style: `
      <path class="ro-v-a" d="M48 18c-16 0-29 12-29 27 0 11 8 17 18 17h5a5 5 0 0 1 4 8c-1 3 1 6 4 6 15 0 27-13 27-29S64 18 48 18z"/>
      <circle class="ro-v-dot" cx="36" cy="38" r="4"/><circle class="ro-v-dot" cx="49" cy="31" r="4"/>
      <circle class="ro-v-dot" cx="62" cy="39" r="4"/><circle class="ro-v-dot" cx="65" cy="53" r="4"/>`,
    studio: `
      <rect class="ro-v-a" x="16" y="20" width="64" height="52" rx="6"/>
      <circle class="ro-v-b" cx="48" cy="42" r="10"/>
      <path class="ro-v-b" d="M32 72c0-9 7-16 16-16s16 7 16 16z"/>`,
    top: `
      <path class="ro-v-b" d="M30 19c5-7 31-7 36 0-5 7-31 7-36 0z"/>
      <circle class="ro-v-eye" cx="48" cy="19" r="3.4"/>
      <path class="ro-v-ln" d="M48 30v9M43 34.5l5 5 5-5"/>
      <rect class="ro-v-a" x="26" y="46" width="44" height="32" rx="6"/>
      <rect class="ro-v-in" x="35" y="54" width="26" height="16" rx="3" fill="none"/>`,
    rotate: `
      <path class="ro-v-a" d="M48 16l21 12v23L48 63 27 51V28z"/>
      <path class="ro-v-in" d="M27 28l21 12 21-12M48 40v23"/>
      <path class="ro-v-lnb" d="M25 70c11 9 35 9 46 0"/>
      <path class="ro-v-lnb" d="M64 64l7 6-8 5"/>`,
    front: `
      <path class="ro-v-a ro-v-ghost" d="M16 26l10-7v42l-10-7z"/>
      <path class="ro-v-a ro-v-ghost" d="M80 26l-10-7v42l10-7z"/>
      <rect class="ro-v-a" x="30" y="16" width="36" height="46" rx="5"/>
      <path class="ro-v-in" d="M48 16v46"/>
      <path class="ro-v-b" d="M39 84h18l-9-13z"/>`,
    grid: `
      <rect class="ro-v-a" x="18" y="18" width="27" height="27" rx="5"/>
      <rect class="ro-v-b" x="51" y="18" width="27" height="27" rx="5"/>
      <rect class="ro-v-b" x="18" y="51" width="27" height="27" rx="5"/>
      <rect class="ro-v-a" x="51" y="51" width="27" height="27" rx="5"/>`,
    clothes: `
      <path class="ro-v-a" d="M36 16l-16 8 5 12 7-3v37h32V33l7 3 5-12-16-8-6 6h-9z"/>
      <path class="ro-v-in" d="M42 16c0 7 12 7 12 0"/>
      <circle class="ro-v-b" cx="72" cy="68" r="13"/>
      <path class="ro-v-in" d="M66 64h10l-3-3M78 72H68l3 3"/>`,
    anime: `
      <circle class="ro-v-a" cx="48" cy="48" r="27"/>
      <path class="ro-v-b" d="M21 46c0-18 12-30 27-30s27 12 27 30c-11-2-19-8-24-16-6 9-16 15-30 16z"/>
      <ellipse class="ro-v-eye" cx="38" cy="53" rx="4.5" ry="6"/>
      <ellipse class="ro-v-eye" cx="58" cy="53" rx="4.5" ry="6"/>
      <path class="ro-v-in" d="M43 64c3 2.5 7 2.5 10 0"/>`,
    camera: `
      <rect class="ro-v-a" x="14" y="30" width="68" height="42" rx="7"/>
      <path class="ro-v-a" d="M34 30l5-9h18l5 9z"/>
      <circle class="ro-v-b" cx="48" cy="51" r="14"/>
      <circle class="ro-v-eye" cx="48" cy="51" r="6"/>
      <circle class="ro-v-dot" cx="70" cy="39" r="3"/>`,
    place: `
      <circle class="ro-v-a" cx="40" cy="30" r="10"/>
      <path class="ro-v-a" d="M22 74c0-10 8-18 18-18s18 8 18 18z"/>
      <circle class="ro-v-b" cx="70" cy="62" r="14"/>
      <path class="ro-v-in" d="M70 55v14M63 62h14"/>`,
    remove: `
      <circle class="ro-v-a ro-v-ghost" cx="40" cy="30" r="10"/>
      <path class="ro-v-a ro-v-ghost" d="M22 74c0-10 8-18 18-18s18 8 18 18z"/>
      <circle class="ro-v-b" cx="70" cy="62" r="14"/>
      <path class="ro-v-in" d="M63 62h14"/>`,
    night: `
      <rect class="ro-v-a" x="16" y="24" width="38" height="48" rx="5"/>
      <path class="ro-v-in" d="M35 24v48M16 48h38"/>
      <path class="ro-v-b" d="M70 20a14 14 0 1 0 13 17 16 16 0 0 1-13-17z"/>
      <circle class="ro-v-dot" cx="62" cy="60" r="3"/><circle class="ro-v-dot" cx="76" cy="67" r="2.4"/>`,
    day: `
      <rect class="ro-v-a" x="16" y="24" width="38" height="48" rx="5"/>
      <path class="ro-v-in" d="M35 24v48M16 48h38"/>
      <circle class="ro-v-b" cx="70" cy="38" r="11"/>
      <path class="ro-v-lnb" d="M70 20v5M70 51v5M52 38h5M83 38h5M57 25l3.5 3.5M79.5 47.5L83 51M83 25l-3.5 3.5M60.5 47.5L57 51"/>`,
    sketch: `
      <path class="ro-v-a" d="M20 16h34l16 16v48H20z"/>
      <path class="ro-v-in" d="M54 16v16h16"/>
      <path class="ro-v-in" d="M29 44h24M29 55h18M29 66h12"/>
      <path class="ro-v-b" d="M52 80l3-12 22-22 9 9-22 22z"/>
      <path class="ro-v-in" d="M55 68l9 9"/>`,
    refine: `
      <path class="ro-v-ln" d="M20 34V20h14M62 20h14v14M76 62v14H62M34 76H20V62"/>
      <path class="ro-v-b" d="M48 26l5.5 13L67 44.5 53.5 50 48 63l-5.5-13L29 44.5 42.5 39z"/>
      <path class="ro-v-b" d="M67 56l2.4 5.6 5.6 2.4-5.6 2.4L67 72l-2.4-5.6L59 64l5.6-2.4z"/>`,
  });
  // The illustrated styles reuse one room so the row keeps a single vanishing
  // point; each action changes only what its prompt actually changes.
  const I2I_SCENE_ROOM = `<rect class="ro-s-wall" width="96" height="64"/><rect class="ro-s-floor" y="64" width="96" height="32"/>`;
  const I2I_SCENE_SOFA = `<rect class="ro-s-obj" x="26" y="40" width="44" height="16" rx="4"/>
    <rect class="ro-s-obj" x="20" y="46" width="8" height="18" rx="3"/>
    <rect class="ro-s-obj" x="68" y="46" width="8" height="18" rx="3"/>
    <rect class="ro-s-obj2" x="22" y="52" width="52" height="12" rx="4"/>`;
  const I2I_SCENE_SOFA_ACCENT = `<rect class="ro-s-obj2" x="26" y="40" width="44" height="16" rx="4"/>
    <rect class="ro-s-obj2" x="20" y="46" width="8" height="18" rx="3"/>
    <rect class="ro-s-obj2" x="68" y="46" width="8" height="18" rx="3"/>
    <rect class="ro-s-acc" x="22" y="52" width="52" height="12" rx="4"/>`;
  const I2I_SCENE_PLANT = `<rect class="ro-s-obj" x="80" y="56" width="8" height="8" rx="2"/>
    <path class="ro-s-line" d="M84 56v-9M84 50c-5-1-7-5-7-8 4 0 7 3 7 8M84 50c5-2 6-6 6-9-4 0-6 4-6 9"/>`;
  const I2I_SCENE_BASE = I2I_SCENE_ROOM + I2I_SCENE_SOFA + I2I_SCENE_PLANT;
  const I2I_SCENE_BY_KIND = Object.freeze({
    style: () => I2I_SCENE_ROOM + `<rect class="ro-s-accsoft" width="96" height="64"/>
      <rect class="ro-s-line" x="54" y="10" width="28" height="22" rx="2"/>
      <path class="ro-s-acc" d="M57 29l7-10 5 6 5-8 7 12z"/>` + I2I_SCENE_SOFA_ACCENT + I2I_SCENE_PLANT,
    studio: () => `<rect class="ro-s-floor" width="96" height="96"/>
      <path class="ro-s-hi" d="M2 96V36c0-13 10-22 23-22h73v82z"/>
      <ellipse class="ro-s-shadow" cx="52" cy="78" rx="20" ry="4"/>
      <path class="ro-s-acc" d="M42 78c-4-12-1-30 10-30s14 18 10 30z"/>`,
    top: () => `<rect class="ro-s-floor" width="96" height="96"/>
      <rect class="ro-s-line" x="12" y="12" width="72" height="72" rx="3"/>
      <rect class="ro-s-obj" x="20" y="20" width="30" height="15" rx="2"/>
      <circle class="ro-s-obj2" cx="68" cy="28" r="9"/>
      <rect class="ro-s-acc" x="20" y="56" width="38" height="12" rx="2"/>
      <circle class="ro-s-obj" cx="70" cy="62" r="8"/>`,
    rotate: () => I2I_SCENE_ROOM + `
      <rect class="ro-s-obj" x="14" y="26" width="22" height="24" rx="3"/>
      <rect class="ro-s-obj2" x="11" y="48" width="28" height="7" rx="3"/>
      <path class="ro-s-line" d="M15 55v12M35 55v12"/>
      <rect class="ro-s-acc" x="58" y="26" width="16" height="24" rx="3"/>
      <path class="ro-s-acc" d="M55 48h28l-4 7H51z"/>
      <path class="ro-s-edge" d="M55 55l-2 12M79 55l2 12"/>
      <path class="ro-s-edge" d="M36 82c8 6 18 6 26 0M56 76l7 6-8 5"/>`,
    front: () => I2I_SCENE_ROOM + I2I_SCENE_SOFA + `
      <path class="ro-s-dash" d="M48 4v88"/>
      <path class="ro-s-acc" d="M40 92h16l-8-10z"/>`,
    grid: () => {
      const cell = (accent) => I2I_SCENE_ROOM
        + `<rect class="${accent ? "ro-s-acc" : "ro-s-obj"}" x="26" y="44" width="44" height="20" rx="3"/>`;
      return `<g transform="scale(.5)">${cell(false)}</g><g transform="translate(48,0) scale(.5)">${cell(true)}</g>`
        + `<g transform="translate(0,48) scale(.5)">${cell(true)}</g><g transform="translate(48,48) scale(.5)">${cell(false)}</g>`
        + `<rect fill="#16171a" x="46.5" width="3" height="96"/><rect fill="#16171a" y="46.5" width="96" height="3"/>`;
    },
    clothes: () => I2I_SCENE_ROOM + `
      <circle class="ro-s-obj2" cx="48" cy="24" r="9"/>
      <path class="ro-s-acc" d="M36 36l-13 8 5 12 7-4v32h26V52l7 4 5-12-13-8-6 5h-12z"/>
      <path class="ro-s-edge" d="M42 36c0 6 12 6 12 0"/>`,
    anime: () => `<rect class="ro-s-floor" width="96" height="96"/>
      <ellipse class="ro-s-hi" cx="48" cy="54" rx="23" ry="25"/>
      <path class="ro-s-acc" d="M23 54c0-21 11-34 25-34s25 13 25 34c-2-12-8-18-14-22-6 9-20 16-32 17z"/>
      <path class="ro-s-acc" d="M23 48c-3 8-2 18 2 25 2-9 1-18-2-25zM73 48c3 8 2 18-2 25-2-9-1-18 2-25z"/>
      <ellipse class="ro-s-ink" cx="38" cy="57" rx="4.5" ry="6.5"/>
      <ellipse class="ro-s-ink" cx="58" cy="57" rx="4.5" ry="6.5"/>
      <circle class="ro-s-white" cx="39.5" cy="54.5" r="1.8"/><circle class="ro-s-white" cx="59.5" cy="54.5" r="1.8"/>
      <path class="ro-s-hair" d="M44 69c2.5 2 6 2 8 0"/>`,
    camera: () => I2I_SCENE_BASE + `
      <path class="ro-s-glow" d="M0 0h44L14 96H0z"/>
      <path class="ro-s-edge" d="M6 20V6h14M76 6h14v14M90 76v14H76M20 90H6V76"/>
      <circle class="ro-s-acc" cx="48" cy="48" r="3"/>`,
    place: () => I2I_SCENE_ROOM + I2I_SCENE_SOFA + `
      <circle class="ro-s-acc" cx="80" cy="34" r="6"/>
      <path class="ro-s-acc" d="M74 64V47a6 6 0 0 1 12 0v17z"/>
      <path class="ro-s-edge" d="M34 74h14M41 67v14"/>`,
    remove: () => I2I_SCENE_ROOM + I2I_SCENE_SOFA + `
      <circle class="ro-s-dash" cx="80" cy="34" r="6" fill="none"/>
      <path class="ro-s-dash" d="M74 64V47a6 6 0 0 1 12 0v17" fill="none"/>
      <path class="ro-s-edge" d="M40 74h14"/>`,
    night: () => I2I_SCENE_ROOM + `
      <rect fill="#101319" x="8" y="10" width="30" height="34" rx="2"/>
      <circle class="ro-s-acc" cx="29" cy="20" r="5"/>
      <circle class="ro-s-white" cx="15" cy="17" r="1.2" opacity=".8"/>
      <circle class="ro-s-white" cx="19" cy="33" r="1" opacity=".6"/>
      <rect class="ro-s-line" x="8" y="10" width="30" height="34" rx="2"/>
      <path class="ro-s-accsoft" d="M78 40l14 30H64z"/>
      <path class="ro-s-acc" d="M72 30h12l4 10H68z"/>
      <path class="ro-s-line" d="M78 40v24"/>` + I2I_SCENE_SOFA,
    day: () => I2I_SCENE_ROOM + `
      <rect fill="#dfe4ea" x="8" y="10" width="30" height="34" rx="2"/>
      <circle class="ro-s-acc" cx="29" cy="20" r="5"/>
      <path class="ro-s-line" d="M23 10v34M8 27h30"/>
      <rect class="ro-s-line" x="8" y="10" width="30" height="34" rx="2"/>
      <path class="ro-s-accsoft" d="M38 12h15L37 80H4z"/>` + I2I_SCENE_SOFA + I2I_SCENE_PLANT,
    sketch: () => `<rect fill="#1b1c21" width="96" height="96"/>
      <path class="ro-s-line" d="M4 66h88M14 66V20h68v46M14 20l10 8h48l8-8"/>
      <path class="ro-s-hair" d="M26 60V44h44v16M20 60h56M28 60l-3 7M68 60l3 7M30 44v-5h36v5"/>
      <path class="ro-s-acc" d="M56 86l3-11 21-21 8 8-21 21z"/>
      <path class="ro-s-edge" d="M59 75l8 8"/>`,
    refine: (uid) => `<defs><clipPath id="rms-vc-${uid}"><circle cx="62" cy="52" r="27"/></clipPath></defs>
      <g opacity=".38">${I2I_SCENE_BASE}</g>
      <g clip-path="url(#rms-vc-${uid})">${I2I_SCENE_BASE}</g>
      <circle class="ro-s-edge" cx="62" cy="52" r="27" fill="none"/>
      <path class="ro-s-acc" d="M22 18l3.5 8L34 29.5 25.5 33 22 41l-3.5-8L10 29.5 18.5 26z"/>`,
  });
  // Before/after keeps the untouched room on the left so the two halves differ
  // only by what the action does.
  function i2iSceneSplitMarkup(scene) {
    const uid = i2iVectorUid();
    return `<defs>
      <clipPath id="rms-vl-${uid}"><path d="M0 0h46L38 96H0z"/></clipPath>
      <clipPath id="rms-vr-${uid}"><path d="M46 0h50v96H38z"/></clipPath>
    </defs>
    <g class="ro-s-mono" clip-path="url(#rms-vl-${uid})">${I2I_SCENE_BASE}</g>
    <g clip-path="url(#rms-vr-${uid})">${scene(uid)}</g>
    <path class="ro-s-splitline" d="M46 0L38 96"/><path class="ro-s-splitedge" d="M46 0L38 96"/>`;
  }
  function i2iPresetVectorIcon(actionId, style) {
    const kind = I2I_VECTOR_KIND_BY_ACTION[actionId];
    if (style === "line") return "";
    if (!kind) return "";
    let body = "";
    if (style === "scene" || style === "split") {
      const scene = I2I_SCENE_BY_KIND[kind];
      if (!scene) return "";
      body = style === "split" ? i2iSceneSplitMarkup(scene) : scene(i2iVectorUid());
    } else {
      body = I2I_GLYPH_BY_KIND[kind] || "";
    }
    if (!body) return "";
    return `<svg class="ro-action-card-vector" viewBox="0 0 96 96" aria-hidden="true" focusable="false">${body}</svg>`;
  }
  function presetCardMedia(mode, actionId) {
    const action = (PROMPT_TEMPLATES[mode]?.actions || []).find((item) => item.id === actionId);
    const image = String(action?.image || "").trim();
    if (!image || /[\\/]/.test(image)) return null;
    return { image: new URL(`./multinode/preset_cards/${mode}/${image}`, import.meta.url).href };
  }
  function addPresetCardPreview(card, mode, actionOrId) {
    const action = typeof actionOrId === "object"
      ? actionOrId
      : (PROMPT_TEMPLATES[mode]?.actions || []).find((item) => item.id === actionOrId);
    const actionId = String(action?.id || actionOrId || "");
    const preview = el("div", "ro-action-card-preview is-empty");
    // Card face is intentionally fixed to the approved compact outline. Old
    // saved i2iCardStyle values remain readable for workflow compatibility,
    // but no longer change the live row or appear in Settings.
    const cardStyle = DEFAULT_I2I_CARD_VISUAL_STYLE;
    if (cardStyle === "line") {
      preview.className = "ro-action-card-preview is-vector ro-vector-line";
      preview.innerHTML = phosphorIcon(phosphorCardIconName(mode, action), 22, "ro-action-card-ph");
      card.appendChild(preview);
      return;
    }
    if (mode === "i2i" && cardStyle !== "photo") {
      const vectorIcon = i2iPresetVectorIcon(actionId, cardStyle);
      if (vectorIcon) {
        preview.className = `ro-action-card-preview is-vector ro-vector-${cardStyle}`;
        preview.innerHTML = vectorIcon;
        card.appendChild(preview);
        return;
      }
    }
    const media = presetCardMedia(mode, actionId);
    if (!media) {
      card.appendChild(preview);
      return;
    }
    preview.classList.remove("is-empty");
    const after = el("div", "ro-action-card-media");
    if (media.image) {
      after.style.backgroundImage = `url("${media.image}")`;
      preview.appendChild(after);
      card.appendChild(preview);
      return;
    }
    const before = el("div", "ro-action-card-media ro-action-card-before");
    const divider = el("div", "ro-action-card-divider");
    after.style.backgroundImage = `url("${media.after}")`;
    before.style.backgroundImage = `url("${media.before}")`;
    const setSplit = (ratio, showDivider) => {
      const value = Math.max(0, Math.min(1, ratio)) * 100;
      before.style.clipPath = `inset(0 ${100 - value}% 0 0)`;
      divider.style.left = `${value}%`;
      divider.style.opacity = showDivider ? "1" : "0";
    };
    const showBefore = () => setSplit(1, false);
    showBefore();
    card.addEventListener("pointerenter", () => setSplit(.5, true));
    card.addEventListener("pointermove", (event) => {
      const rect = preview.getBoundingClientRect();
      if (rect.width) setSplit((event.clientX - rect.left) / rect.width, true);
    });
    card.addEventListener("pointerleave", showBefore);
    preview.append(after, before, divider);
    card.appendChild(preview);
  }
  function rebuildActionChips() {
    actionChips.replaceChildren(customPromptBtn);
    actionChips.scrollLeft = 0;
    const tpl = current ? PROMPT_TEMPLATES[current.mode] : null;
    // A mode with no card template shows no dock at all, and its prompt block
    // stays put so a custom prompt is still reachable.
    if (!tpl) { dock.style.display = "none"; return; }
    dock.style.display = "flex";
    const pb = pbState();
    targetInput.value = pb.target || "";
    const actionCards = orderedActions(tpl, pb);
    actionCards.forEach(({ action: a, custom }) => {
      const classes = "ro-action-chip" + (custom ? " is-custom" : "") + (pb.action === a.id && !pb.manual ? " is-active" : "");
      const c = el("div", classes);
      c.setAttribute("role", "button");
      c.setAttribute("aria-pressed", String(pb.action === a.id && !pb.manual));
      c.tabIndex = 0;
      c.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); c.click(); }
      });
      c.dataset.actionId = a.id;
      c.draggable = true;
      addPresetCardPreview(c, current.mode, a);
      const label = el("span", "ro-action-custom-label", { text: (a.label || "").trim() || "Untitled" });
      c.appendChild(label);
      c.appendChild(el("span", "ro-action-description", { text: presetDescription(a, custom) }));
      if (custom) {
        const remove = el("span", "ro-action-delete", { text: "×" });
        remove.title = "Delete action";
        remove.addEventListener("click", (e) => { e.stopPropagation(); deleteCustomAction(a.id); });
        c.appendChild(remove);
        c.addEventListener("dblclick", (e) => {
          e.preventDefault();
          e.stopPropagation();
          beginCustomActionRename(a, c, c.querySelector(".ro-action-custom-label"));
        });
      }
      c.addEventListener("click", () => {
        if (pb.action === a.id && !pb.manual) return;
        pb.action = a.id;
        pb.manual = false;
        rebuildActionChips();
        applyCompiled();
      });
      c.addEventListener("dragstart", (event) => {
        const blocked = event.target instanceof Element && event.target.closest(".ro-action-delete, .ro-action-rename");
        if (blocked) { event.preventDefault(); return; }
        draggedActionId = a.id;
        event.dataTransfer?.setData("text/plain", a.id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        requestAnimationFrame(() => c.classList.add("is-dragging"));
      });
      c.addEventListener("dragover", (event) => {
        if (!draggedActionId || draggedActionId === a.id) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        actionChips.querySelectorAll(".is-drop-target").forEach((chip) => chip.classList.remove("is-drop-target"));
        c.classList.add("is-drop-target");
      });
      c.addEventListener("dragleave", (event) => {
        if (!(event.relatedTarget instanceof Node) || !c.contains(event.relatedTarget)) c.classList.remove("is-drop-target");
      });
      c.addEventListener("drop", (event) => {
        if (!draggedActionId || draggedActionId === a.id) return;
        event.preventDefault();
        swapActionChips(draggedActionId, a.id);
      });
      c.addEventListener("dragend", () => {
        draggedActionId = "";
        actionChips.querySelectorAll(".is-dragging, .is-drop-target").forEach((chip) => chip.classList.remove("is-dragging", "is-drop-target"));
      });
      actionChips.appendChild(c);
    });
    // One entry point for saving the current prompt as a new card.
    {
      const add = el("button", "ro-action-chip ro-action-empty", { text: "+" });
      add.type = "button";
      add.title = "Save current prompt to this slot";
      add.setAttribute("aria-label", "Save current prompt to card");
      add.addEventListener("click", () => {
        const pb = pbState();
        if (!pb.manual) {
          pb.manualText = promptTa.value;
          customPromptBtn.click();
        }
        savePromptControl.hidden = false;
        savePromptControl.classList.add("is-open");
        savePromptControl.querySelector("input")?.focus();
      });
      actionChips.appendChild(add);
    }
    renderCustomPromptButton();
  }
  function reportCardStorageError() {
    setStatus("err", "Could not save custom card. Check browser storage.");
    return false;
  }
  const savePromptControl = createPromptSaver(root.querySelector(".ro-forge-card-head"), (label) => {
    const pb = pbState();
    if (!current) return;
    const action = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      label, text: promptTa.value || "", icon: "sparkle",
    };
    if (!saveCustomAction(current.mode, action)) return reportCardStorageError();
    pb.customActions = customActionsForMode(current.mode);
    rebuildActionChips();
    persist();
  });
  function renderCustomPromptButton() {
    syncPromptTargets();
    const pb = pbState();
    const selected = actionInfo(current && current.mode, pb.action);
    const isCustom = selected.custom;
    const promptModeLabel = pb.manual ? "Custom prompt" : (selected.action?.label || "Card prompt");
    customPromptBtn.querySelector(".ro-prompt-mode-label").textContent = promptModeLabel;
    // The visible label supplies its accessible name, including Layout 001.
    cardPromptBtn.classList.toggle("is-active", !pb.manual);
    cardPromptBtn.setAttribute("aria-pressed", pb.manual ? "false" : "true");
    savePromptControl.hidden = !savePromptControl.classList.contains("is-open");
    if (!pb.manual) savePromptControl.classList.remove("is-open");
    customPromptBtn.classList.toggle("is-active", !!pb.manual);
    customPromptBtn.setAttribute("aria-pressed", pb.manual ? "true" : "false");
    promptTa.placeholder = pb.manual ? "" : "Pick an action above, or type your own prompt here…";
    promptTa.readOnly = !isCustom && !!pb.action && !pb.manual;
  }
  function applyCompiled() {
    const pb = pbState();
    const info = actionInfo(current && current.mode, pb.action);
    if (info.custom && !pb.manual) {
      promptTa.value = compilePrompt();
      state.prompt = compilePrompt();
      promptTa.readOnly = false;
      renderCustomPromptButton();
      persist();
      return;
    }
    if (pb.manual || !pb.action) {
      promptTa.value = compilePrompt();
      state.prompt = compilePrompt();
      promptTa.readOnly = false;
      renderCustomPromptButton();
      persist();
      return;
    }
    const text = compilePrompt();
    promptTa.value = text; state.prompt = text;
    promptTa.readOnly = true; persist();
    renderCustomPromptButton();
  }
  targetInput.addEventListener("input", () => {
    const pb = pbState();
    const action = actionInfo(current?.mode, pb.action).action;
    if (!pb.manual && usesSunDirection(action)) pb.sunDirection = targetInput.value;
    else {
      pb.target = targetInput.value;
      if (pb.targetOut !== undefined) pb.targetIn = pb.target;
    }
    applyCompiled();
  });
  targetOutInput.addEventListener("input", () => { pbState().targetOut = targetOutInput.value; applyCompiled(); });
  cardPromptBtn.addEventListener("click", () => {
    const pb = pbState();
    if (!pb.manual) return;
    pb.manual = false;
    rebuildActionChips();
    applyCompiled();
    persist();
  });
  customPromptBtn.addEventListener("click", () => {
    const pb = pbState();
    pb.manual = true;
    promptTa.value = pb.manualText;
    state.prompt = compilePrompt();
    rebuildActionChips();
    promptTa.focus();
    persist();
  });
  presetFolderBtn.addEventListener("click", async () => {
    try {
      const response = await api.fetchApi("/multinode/preset-cards/open-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: current?.mode || "" }),
      });
      const data = await response.json();
      if (!response.ok || !data?.ok) throw new Error(data?.error || `open failed (${response.status})`);
      setStatus("ok", "Preset card folder opened");
    } catch (error) { setStatus("err", "Open folder failed: " + (error.message || error)); }
  });
  // Edit the template on focus; show the actual generation text on blur.
  // Keep placeholders in storage so changing Target remains reversible.
  promptTa.addEventListener("focus", () => {
    const pb = pbState();
    const info = actionInfo(current && current.mode, pb.action);
    if (pb.manual || !pb.action) promptTa.value = pb.manualText || "";
    else if (info.custom) promptTa.value = info.action.text || "";
  });
  promptTa.addEventListener("blur", () => applyCompiled());
  promptTa.addEventListener("input", () => {
    const pb = pbState();
    const info = actionInfo(current && current.mode, pb.action);
    if (info.custom && !pb.manual) {
      const next = { ...info.action, text: promptTa.value };
      if (!saveCustomAction(current?.mode, next)) {
        // Preserve the unsaved text in the workflow's custom-prompt draft.
        pb.manual = true;
        pb.manualText = promptTa.value;
        state.prompt = compilePrompt();
        renderCustomPromptButton();
        persist();
        return reportCardStorageError();
      }
      info.action.text = next.text;
      state.prompt = compilePrompt();
      persist();
      return;
    }
    if (!pb.action || pb.manual) {
      pb.manualText = promptTa.value;
      state.prompt = compilePrompt();
      persist();
    }
  });
  function rebuildPresets(mode) { rebuildActionChips(); }

  /* ---------- bottom ---------- */
  const bottom = el("div", "ro-bottom");
  const statusDot = el("div", "ro-status-dot");
  const statusText = el("div", null, { text: "ready" }); statusText.style.flex = "1";
  bottom.append(statusDot, statusText, el("div", null, { text: "Multinode · pilot" }));
  stack.appendChild(bottom);
  const errorNotice = el("div", "ro-error-notice", { role: "alert" });
  errorNotice.hidden = true;
  const errorMessage = el("div", "ro-error-message");
  errorMessage.setAttribute("data-no-i18n", ""); // Preserve filenames/backend details.
  const errorClose = el("button", "ro-error-close", { type: "button", "aria-label": "Close", html: studioIcon("panel-close") });
  errorClose.addEventListener("click", () => { errorNotice.hidden = true; });
  errorNotice.append(errorMessage, errorClose);
  stage.appendChild(errorNotice);

  /* ---------- busy ---------- */
  const busy = el("div", "ro-busy");
  const glass = el("div", "ro-glass");
  const busyLabel = el("div", "ro-busy-label", { text: "Generating" });
  glass.appendChild(busyLabel);
  const busyBar = el("div", "ro-busy-bar"); const busyFill = el("i"); busyBar.appendChild(busyFill);
  glass.appendChild(busyBar); busy.appendChild(glass); stage.appendChild(busy);
  const clipboardToast = el("div", "ro-clipboard-toast");
  const clipboardToastGlass = el("div", "ro-glass");
  const clipboardToastLabel = el("div", "ro-clipboard-toast-label", { text: "Image copied" });
  clipboardToastGlass.appendChild(clipboardToastLabel);
  clipboardToast.appendChild(clipboardToastGlass);
  stage.appendChild(clipboardToast);
  let clipboardToastTimer = null;
  function showClipboardToast(viewport) {
    if (clipboardToastTimer) clearTimeout(clipboardToastTimer);
    const target = viewport || stage;
    if (clipboardToast.parentElement !== target) target.appendChild(clipboardToast);
    clipboardToast.classList.add("show");
    clipboardToastTimer = setTimeout(() => {
      clipboardToast.classList.remove("show");
      clipboardToastTimer = null;
    }, 1000);
  }

  /* ---------- settings overlay (left-side glass drawer) ---------- */
  const settingsOv = el("div", "ro-overlay ro-drawer");
  const sHead = el("div", "ro-ov-head");
  sHead.appendChild(el("div", "ro-ov-title", { text: "Settings" }));
  const sClose = el("button", "ro-x", { type: "button", html: studioIcon("panel-close"), "aria-label": "Close settings" }); sClose.title = "Close"; sHead.appendChild(sClose);
  const sBody = el("div", "ro-ov-body on-scroll ro-settings-body");
  settingsOv.append(sHead, sBody); root.appendChild(settingsOv);
  /* ---------- lightbox (full-image viewer) ---------- */
  const lightbox = el("div", "ro-lightbox");
  const lbImg = el("img", "ro-lb-img");
  const lbName = el("div", "ro-lb-name");
  const lbCounter = el("div", "ro-lb-counter");
  const lbPrev = el("div", "ro-lb-nav ro-lb-prev", { text: "‹" });
  const lbNext = el("div", "ro-lb-nav ro-lb-next", { text: "›" });
  const lbUse = el("div", "ro-lb-use", { text: "USE" });
  const lbClose = el("button", "ro-x ro-lb-x", { type: "button", html: studioIcon("panel-close"), "aria-label": "Close image preview" });
  lightbox.append(lbImg, lbName, lbCounter, lbPrev, lbNext, lbUse, lbClose);
  root.appendChild(lightbox);
  let lbList = [], lbIdx = 0;
  function lbCurrent() { return lbList[lbIdx]; }
  function lbRender() {
    const it = lbCurrent(); if (!it) return;
    lbImg.src = api.apiURL(`/view?filename=${encodeURIComponent(it.filename)}&type=${encodeURIComponent(it.type || "output")}&subfolder=${encodeURIComponent(it.subfolder || "")}`);
    lbName.textContent = it.filename;
    lbCounter.textContent = (lbIdx + 1) + " / " + lbList.length;
  }
  function lbOpen(list, idx) {
    lbList = list; lbIdx = Math.max(0, Math.min(idx, list.length - 1));
    lbRender(); lightbox.classList.add("show");
  }
  function lbClosed() { lightbox.classList.remove("show"); }
  function lbStep(delta) { if (!lbList.length) return; lbIdx = (lbIdx + delta + lbList.length) % lbList.length; lbRender(); }
  lbPrev.addEventListener("click", () => lbStep(-1));
  lbNext.addEventListener("click", () => lbStep(1));
  lbClose.addEventListener("click", lbClosed);
  lightbox.addEventListener("click", (e) => { if (e.target === lightbox) lbClosed(); });
  lbUse.addEventListener("click", () => { const it = lbCurrent(); if (it) { useAsSource(lbImg.src, it.filename); lbClosed(); } });
  // keyboard navigation while lightbox is open
  function onKey(e) {
    if (infoGuide.isOpen) {
      if (e.key === "Escape") { e.preventDefault(); infoGuide.close(); }
      return;
    }
    if (e.key === "Escape" && closePresetPicker()) {
      e.preventDefault();
      return;
    }
    if (lightbox.classList.contains("show")) {
      if (e.key === "ArrowRight") { lbStep(1); e.preventDefault(); return; }
      if (e.key === "ArrowLeft") { lbStep(-1); e.preventDefault(); return; }
      if (e.key === "Escape") { lbClosed(); return; }
    }
    if (ACTIVE_RECENT_VIEWER === recentViewerToken) {
      if (e.key === "ArrowRight" && stepRecentResult(1)) { e.preventDefault(); return; }
      if (e.key === "ArrowLeft" && stepRecentResult(-1)) { e.preventDefault(); return; }
      if (e.key === "Escape" && closeRecentResult()) { e.preventDefault(); return; }
    }
    if (!current || !current._manifest) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const needsBrush = !!(current._manifest.needs && (current._manifest.needs.mask || current._manifest.needs.brush));
    if (!needsBrush) return;
    const params = modeParams(state, current.mode, current._manifest);
    if (e.key === "m" || e.key === "M") {
      params._brushOn = !params._brushOn; persist(); applyBrushVisibility();
      if (current.mode === "faceswap") setStatus(null, params._brushOn ? "manual mask: ON" : "manual mask: OFF");
      e.preventDefault();
    } else if (e.key === "Escape" && params._brushOn) {
      params._brushOn = false; persist(); applyBrushVisibility();
      setStatus(null, "manual mask: OFF");
      e.preventDefault();
    }
  }
  function applyBrushVisibility() {
    if (!current || !current._manifest) return;
    const mr = modeRt();
    const needsMask = !!(current._manifest.needs && current._manifest.needs.mask);
    const needsBrush = !!(current._manifest.needs && (current._manifest.needs.mask || current._manifest.needs.brush));
    const params = modeParams(state, current.mode, current._manifest);
    // Brush is always available whenever the manifest declares mask or brush needs.
    // (Inpaint already worked that way; FaceSwap used to gate on a Manual-mask
    // toggle that has been removed.)
    const show = !!mr.image && needsBrush;
    maskCanvas.style.display = show ? "block" : "none";
    maskCanvas.style.pointerEvents = show ? "auto" : "none";
    if (!show) { brushCursor.style.display = "none"; maskCanvas.style.cursor = "default"; }
    // refresh sliders/toggles that reflect _brushOn
    sideScroll.querySelectorAll(".ro-toggle").forEach((t) => t._refresh && t._refresh());
  }
  document.addEventListener("keydown", onKey);

  /* ---------- gallery overlay ---------- */
  const galleryOv = el("div", "ro-overlay ro-gallery-window", { role: "dialog", "aria-label": "Gallery" });
  const gHead = el("div", "ro-ov-head");
  gHead.appendChild(el("div", "ro-ov-title", { text: "Gallery" }));
  const gRight = el("div"); gRight.style.cssText = "display:flex;align-items:center;gap:8px;";
  const gAll = el("div", "ro-presetbtn", { text: "All" });
  const gMode = el("div", "ro-presetbtn is-active", { text: "This mode" });
  const gOpenFolder = el("div", "ro-presetbtn"); gOpenFolder.innerHTML = `${IC_FOLDER}<span>Open folder</span>`;
  const gRefresh = el("div", "ro-iconbtn"); gRefresh.innerHTML = IC_RELOAD; gRefresh.title = "Refresh";
  const gClose = el("button", "ro-x", { type: "button", html: studioIcon("panel-close"), "aria-label": "Close gallery" });
  gRight.append(gAll, gMode, gOpenFolder, gRefresh, gClose); gHead.appendChild(gRight);
  const gBody = el("div", "ro-ov-body on-scroll ro-gallery-body");
  const gStatus = el("div", "ro-gallery-status");
  const gGrid = el("div", "ro-gallery-grid");
  const gMore = el("button", "ro-presetbtn ro-gallery-more", { html: `${IC_LOAD_MORE}<span>Load more</span>` });
  gMore.type = "button";
  gBody.append(gStatus, gGrid, gMore);
  galleryOv.append(gHead, gBody); root.appendChild(galleryOv);

  function syncGalleryGridTop() {
    // Gallery is an overlay over the same root as Work. Measuring both in that
    // coordinate space keeps the first tile row aligned with the viewports
    // even when node scale, theme metrics or the header layout changes.
    const leadHeight = Math.max(16, work.offsetTop - gBody.offsetTop);
    gBody.style.setProperty("--ro-gallery-lead-height", `${leadHeight}px`);
  }

  let gFilterAll = false;
  let galleryImages = [];
  let galleryShown = 0;
  let galleryLoadRevision = 0;
  const GALLERY_PAGE_SIZE = 36;
  const session = []; // image refs generated in this Multinode session
  const galleryKey = (item) => {
    const type = String(item.type || "output").trim().toLowerCase();
    const subfolder = String(item.subfolder || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    return `${type}|${subfolder}|${String(item.filename || "").trim()}`;
  };

  function appendGallerySkeletons() {
    for (let i = 0; i < 12; i++) {
      const card = el("div", "ro-gal-card ro-gal-skeleton");
      card.append(el("div", "ro-gal-thumb"), el("div", "ro-gal-foot"));
      gGrid.appendChild(card);
    }
  }

  async function revealGalleryImage(im) {
    const response = await api.fetchApi("/multinode/gallery/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: im?.filename || "",
        subfolder: im?.subfolder || "",
        type: im?.type || "output",
      }),
    });
    const data = await response.json();
    if (!response.ok || !data?.ok) throw new Error(data?.error || `open failed (${response.status})`);
    return data;
  }

  async function deleteGalleryImage(im) {
    if (!window.confirm(`Delete ${im.filename} permanently?`)) return false;
    const response = await api.fetchApi("/multinode/gallery/delete", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(im),
    });
    const data = await response.json();
    if (!response.ok || !data?.ok) throw new Error(data?.error || `delete failed (${response.status})`);
    const key = galleryKey(im);
    recentThumbnails.remove(im.thumbnailUrl || recentThumbnailUrl(im));
    for (let index = session.length - 1; index >= 0; index--) if (galleryKey(session[index]) === key) session.splice(index, 1);
    recentAllResults = recentAllResults.filter((item) => galleryKey(item) !== key);
    let activeResultRemoved = false;
    Object.entries(state.modes || {}).forEach(([mode, params]) => {
      if (!params?._lastResult || galleryKey(params._lastResult) !== key) return;
      delete params._lastResult;
      modeRt(mode).resultUrl = "";
      if (current?.mode === mode) activeResultRemoved = true;
    });
    Object.entries(rt().byMode || {}).forEach(([mode, modeRuntime]) => {
      if (modeRuntime._singleResult?.key === key) {
        delete modeRuntime._singleResult;
        if (current?.mode === mode) activeResultRemoved = true;
      }
      modeRuntime.recentResults = (modeRuntime.recentResults || []).filter((item) => galleryKey(item) !== key);
      if (modeRuntime.recentSelectedKey !== key) return;
      modeRuntime.recentDetailOpen = false;
      modeRuntime.recentSelectedIndex = -1;
      modeRuntime.recentSelectedKey = "";
      modeRuntime.recentReturnUrl = "";
      modeRuntime.recentCompareUrl = "";
      modeRuntime.resultUrl = resultReferenceUrl(state.modes?.[mode]?._lastResult);
      if (current?.mode === mode) activeResultRemoved = true;
    });
    persist();
    if (current?.mode) renderRecentPanel(current.mode);
    if (activeResultRemoved && current?._manifest) setupStage(current._manifest);
    if (galleryOv.classList.contains("show")) await loadGallery();
    return true;
  }

  function appendGalleryCard(im, idx) {
    const card = el("div", "ro-gal-card");
    const img = el("img"); img.loading = "lazy"; img.decoding = "async";
    const viewUrl = api.apiURL(`/view?filename=${encodeURIComponent(im.filename)}&type=${encodeURIComponent(im.type || "output")}&subfolder=${encodeURIComponent(im.subfolder || "")}`);
    const thumbUrl = api.apiURL(`/multinode/gallery/thumbnail?filename=${encodeURIComponent(im.filename)}&type=${encodeURIComponent(im.type || "output")}&subfolder=${encodeURIComponent(im.subfolder || "")}&v=${encodeURIComponent(im.mtime || im.created || "")}`);
    img.addEventListener("error", () => {
      if (img.src === viewUrl) return;
      img.src = viewUrl;
    }, { once: true });
    img.src = thumbUrl;
    const useBtn = el("div", "ro-gal-use", { text: "USE" });
    useBtn.title = "Load into the source slot (you can paint a mask)";
    useBtn.addEventListener("click", (e) => { e.stopPropagation(); useAsSource(viewUrl, im.filename); });
    const viewWrap = el("div", "ro-gal-thumb");
    viewWrap.append(img, useBtn);
    viewWrap.addEventListener("click", () => lbOpen(galleryImages, idx));
    const foot = el("div", "ro-gal-foot");
    const name = el("div", "ro-gal-name", { text: im.filename }); name.title = im.filename;
    const reveal = el("button", "ro-gal-reveal", { type: "button", "aria-label": `Show ${im.filename} in folder` });
    reveal.innerHTML = IC_FOLDER;
    reveal.title = "Show image in folder";
    reveal.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      try {
        await revealGalleryImage(im);
      } catch (error) { setStatus("err", "Open image folder failed: " + (error.message || error)); }
    });
    const remove = el("div", "ro-gal-delete"); remove.innerHTML = IC_TRASH; remove.title = "Delete image permanently";
    remove.addEventListener("click", async (event) => {
      event.stopPropagation();
      try {
        await deleteGalleryImage(im);
      } catch (error) { setStatus("err", "Delete failed: " + (error.message || error)); }
    });
    foot.append(name, reveal, remove);
    card.append(viewWrap, foot);
    gGrid.appendChild(card);
  }

  function appendGalleryPage() {
    const end = Math.min(galleryShown + GALLERY_PAGE_SIZE, galleryImages.length);
    for (let index = galleryShown; index < end; index++) appendGalleryCard(galleryImages[index], index);
    galleryShown = end;
    gMore.style.display = galleryShown < galleryImages.length ? "" : "none";
    gStatus.textContent = galleryImages.length > galleryShown
      ? `Showing ${galleryShown} of ${galleryImages.length} images`
      : `${galleryImages.length} images`;
  }

  async function loadGallery() {
    syncGalleryGridTop();
    const revision = ++galleryLoadRevision;
    gGrid.innerHTML = "";
    gMore.style.display = "none";
    gStatus.textContent = "Preparing gallery…";
    appendGallerySkeletons();
    const url = "/multinode/gallery" + (gFilterAll || !current ? "" : `?mode=${encodeURIComponent(current.mode)}`);
    let imgs = [];
    try { const r = await api.fetchApi(url); const d = await r.json(); if (d && d.ok) imgs = d.images || []; }
    catch (e) {
      if (revision !== galleryLoadRevision) return;
      gGrid.innerHTML = "";
      gStatus.textContent = "Gallery error: " + e.message;
      return;
    }
    if (revision !== galleryLoadRevision) return;
    // Session results used to leak across modes here. Filter them by the mode
    // that queued the image, deduplicate by full Comfy image identity, then
    // apply one creation-date sort to disk and session entries together.
    const sessionImages = gFilterAll || !current ? session : session.filter((item) => item.mode === current.mode);
    const merged = new Map(imgs.map((item) => [galleryKey(item), item]));
    sessionImages.forEach((item) => { if (!merged.has(galleryKey(item))) merged.set(galleryKey(item), item); });
    galleryImages = [...merged.values()].sort((a, b) => Number(b.created || b.mtime || 0) - Number(a.created || a.mtime || 0));
    galleryShown = 0;
    gGrid.innerHTML = "";
    if (!galleryImages.length) { gStatus.textContent = "No images yet. Generate something."; return; }
    appendGalleryPage();
  }
  gMore.addEventListener("click", appendGalleryPage);
  async function useAsSource(viewUrl, filename) {
    setStatus("busy", "Loading selected result...");
    try {
      const r = await fetch(viewUrl);
      const blob = await r.blob();
      const file = new File([blob], filename || `gallery_${Date.now()}.png`, { type: blob.type || "image/png" });
      closeOverlays();
      if (current?.mode === "compose" || current?.mode === "paint") {
        await addGalleryFileToCompositor(file, current.mode);
      } else {
        await loadInputSourceImage(file);
      }
    } catch (e) { setStatus("err", "Use failed: " + e.message); }
  }
  async function addGalleryFileToCompositor(file, mode, keepEditorOpen = false, asContext = false, asReference = false, replaceSlot = false) {
    if (mode !== "compose" && mode !== "paint") throw new Error("Compositor mode is not active");
    const importRt = modeRt(mode);
    while (importRt.compositorImport) await importRt.compositorImport.done;
    if (current?.mode !== mode) throw new Error(`${mode} target is no longer active`);
    if (asContext && mode !== "compose") throw new Error("Context images are available only in Compose");
    const manifest = current?._manifest;
    if (!manifest?.needs?.compositor) throw new Error(`${mode} manifest is not loaded`);
    const params = modeParams(state, mode, manifest || {});
    const beforeProject = readCompositorProject(params._compositorJson);
    const hadLayersBefore = Array.isArray(beforeProject.layers) && beforeProject.layers.length > 0;
    const initialBridge = rt().bridge;
    const editorWasOpen = !!params._editorOpen
      && initialBridge?.kind === "compositor"
      && initialBridge.mode === mode
      && !!initialBridge.handle;
    const mountedForImport = !editorWasOpen;
    let finishImport;
    const importing = mountedForImport ? { preview: "", done: new Promise(resolve => { finishImport = resolve; }) } : null;
    if (importing) importRt.compositorImport = importing;
    let handle = editorWasOpen ? initialBridge.handle : null;
    const ownsHandle = () => rt().bridge?.kind === "compositor"
      && rt().bridge?.mode === mode
      && rt().bridge?.handle === handle;
    try {
      if (importing) panelRefreshers.forEach(refresh => { try { refresh(); } catch {} });
      if (importing && mode === "compose" && !hadLayersBefore) {
        // The first layer defines the document, so its original file is already
        // a useful preview while the temporary editor itself is still opening.
        importing.sourceUrl = URL.createObjectURL(file);
        importing.preview = importing.sourceUrl;
        clearModeResult(mode);
        renderComposeGenerationSplit(manifest);
      }
      if (!handle) {
        await mountBridge("compositor", manifest, params, {
          mode,
          background: true,
          startMode: mode === "paint" ? "paint" : null,
          editorMode: mode,
          projectJson: params._compositorJson || "{}",
          onImportPreview: (canvas) => {
            if (!ownsHandle() || current?.mode !== mode || importRt.compositorImport !== importing) return;
            // UI-only preview: the saved project and generation keep the full
            // raster. Publish the composition before disk encoding finishes.
            const preview = document.createElement("canvas");
            const scale = Math.min(1, 1024 / Math.max(canvas.width, canvas.height));
            preview.width = Math.max(1, Math.round(canvas.width * scale));
            preview.height = Math.max(1, Math.round(canvas.height * scale));
            preview.getContext("2d").drawImage(canvas, 0, 0, preview.width, preview.height);
            importing.preview = preview.toDataURL("image/png");
            refreshSlots();
            if (mode === "compose") renderComposeGenerationSplit(manifest);
            else renderRoomGenerationSplit(importing.preview, mode);
          },
        });
        if (current?.mode !== mode) throw new Error(`${mode} target is no longer active`);
        handle = rt().bridge?.handle;
      }
      if (!ownsHandle() || !handle?.addImageFile || !handle?.save || (asContext && !handle?.addImageFileAsContext)) {
        throw new Error(`${mode} editor is not ready`);
      }
      const editorHadLayers = Array.isArray(handle.editor?.layers) && handle.editor.layers.length > 0;
      const slotLayer = replaceSlot && mode === "compose" && handle.editor
        ? composeSlotLayer(handle.editor.layers, handle.editor.currentMaskBoundary(), asContext) : null;
      const added = slotLayer
        ? await handle.editor.replaceLayerImage(slotLayer.id, file)
        : asContext
        ? await handle.addImageFileAsContext(file)
        : await handle.addImageFile(file, { asReference });
      if (added === false) throw new Error(`${mode} editor was closed before the image finished loading`);
      if (!ownsHandle() || current?.mode !== mode) throw new Error(`${mode} target is no longer active`);
      clearModeResult(mode);
      persist();
      if (keepEditorOpen || editorWasOpen) {
        params._editorOpen = true;
        persist();
        return;
      }
      await handle.save();
      if (!ownsHandle() || current?.mode !== mode) throw new Error(`${mode} target is no longer active`);
      if (mode === "compose" && !hadLayersBefore && !editorHadLayers) {
        const nextSize = currentCompositorDocSize(params, mode);
        resetComposeRatioState(params, nextSize.w, nextSize.h);
      }
      params._editorOpen = false;
      persist();
      // A closed viewport mounts only long enough to import and save. Leaving
      // that temporary editor alive would desynchronize the next Edit open.
      if (ownsHandle()) disposeBridge();
    } catch (error) {
      if (mountedForImport) {
        params._editorOpen = false;
        persist();
        if (rt().bridge?.kind === "compositor" && rt().bridge?.mode === mode) disposeBridge();
      }
      throw error;
    } finally {
      if (importing && importRt.compositorImport === importing) {
        delete importRt.compositorImport;
        finishImport();
        if (current?.mode === mode) {
          panelRefreshers.forEach(refresh => { try { refresh(); } catch {} });
          refreshGenerateState();
          refreshSlots();
          setupStage(manifest);
        }
        if (importing.sourceUrl) URL.revokeObjectURL(importing.sourceUrl);
      }
    }
  }
  async function addGalleryFileToCompose(file, keepEditorOpen = false, asContext = false) {
    return addGalleryFileToCompositor(file, "compose", keepEditorOpen, asContext);
  }
  async function useComposeResultInEditor() {
    if (!current || current.mode !== "compose") return;
    const manifest = current._manifest;
    const params = modeParams(state, "compose", manifest);
    const resultUrl = viewportResultUrl(modeRt("compose"));
    if (!resultUrl) return;
    composeUseBtn.disabled = true;
    setStatus("busy", "Adding generation to Compose...");
    try {
      const response = await fetch(resultUrl);
      if (!response.ok) throw new Error(`image request failed (${response.status})`);
      const blob = await response.blob();
      const filename = params._lastResult?.filename || `compose_generation_${Date.now()}.png`;
      const file = new File([blob], filename, { type: blob.type || "image/png" });
      await addGalleryFileToCompose(file, false, true);
      panelRefreshers.length = 0;
      sideScroll.innerHTML = "";
      buildPanel(sideScroll, "compose", manifest);
      setStatus("ok", "Generation added as context image");
    } catch (error) {
      setStatus("err", "Could not add generation: " + (error.message || error));
    } finally {
      composeUseBtn.disabled = false;
    }
  }
  composeUseBtn.addEventListener("click", () => { void useComposeResultInEditor(); });
  function syncResultUseButton(mode = current?.mode) {
    const visible = RESULT_USE_MODES.has(mode);
    resultUseBtn.style.display = visible ? "block" : "none";
    resultUseBtn.disabled = !visible || !viewportResultUrl(modeRt(mode)) || running;
    queueViewportActionsSync();
  }
  async function useResultAsSource() {
    const mode = current?.mode;
    if (!RESULT_USE_MODES.has(mode)) return;
    const manifest = current._manifest;
    const resultUrl = viewportResultUrl(modeRt(mode));
    if (!resultUrl) { syncResultUseButton(mode); return; }
    resultUseBtn.disabled = true;
    resultUseBtn.classList.add("is-working");
    setStatus("busy", "Using generation as source...");
    try {
      const response = await fetch(resultUrl);
      if (!response.ok) throw new Error(`image request failed (${response.status})`);
      const blob = await response.blob();
      const filename = modeParams(state, mode, manifest)._lastResult?.filename || `${mode}_generation_${Date.now()}.png`;
      await loadInputSourceImage(new File([blob], filename, { type: blob.type || "image/png" }), { mode });
      setStatus("ok", "Generation loaded as source");
    } catch (error) {
      setStatus("err", "Could not use generation: " + (error.message || error));
    } finally {
      resultUseBtn.classList.remove("is-working");
      if (current?.mode === mode) syncResultUseButton(mode);
    }
  }
  resultUseBtn.addEventListener("click", () => { void useResultAsSource(); });
  let viewportActionsSyncFrame = 0;
  const VIEWPORT_ACTION_MODES = new Set([...RESULT_USE_MODES, "compose", "paint", "room_3d", "t2i", "faceswap", "controlnet"]);
  const SINGLE_VIEW_MODES = new Set(["i2i", "inpaint", "outpaint", "compose", "paint", "faceswap", "controlnet", "room_3d"]);
  const pairedViewportMode = (mode = current?.mode) => mode === "i2i" || mode === "controlnet" || mode === "compose" || mode === "room_3d" || mode === "paint" || mode === "outpaint";
  function viewportEditorState(mode = current?.mode) {
    if (!mode || !current?._manifest) return { available: false, active: false, disabled: true, action: null, inline: false };
    const mr = modeRt(mode);
    const inline = usesInpaintLayout(mode);
    const action = sideScroll.querySelector(".ro-editor-action");
    const params = modeParams(state, mode, current._manifest);
    const available = inline || !!action;
    const active = params._editorOpen === true;
    const disabled = !available || !!mr.compositorImport || (mode === "controlnet" && !mr.image && !active);
    return { available, active, disabled, action, inline };
  }
  function resetActiveCompareInteraction(mode = current?.mode) {
    (pairedViewportMode(mode) ? pairedCompareRenderer : mainCompareRenderer)?.resetInteraction?.();
  }
  function viewportResultUrl(mr) {
    return mr?.resultUrl || mr?._singleResult?.url || "";
  }
  function workingCompareSource(mode) {
    const mr = modeRt(mode);
    if (mode === "outpaint") return ensureOutpaintCompareSource() || mr.image?.url || "";
    if (mode === "compose" || mode === "paint") return mr.compositorImport?.preview || mr.compositorPreview || "";
    if (mode === "room_3d") return mr.roomPreview || "";
    if (mode === "controlnet") return mr.image?.url || mr.controlPreview || "";
    return mr.image?.url || "";
  }
  let singlePresentedMode = null;
  function applySingleViewportPresentation() {
    const mode = current?.mode;
    const retainFrame = singlePresentedMode === mode;
    if (!retainFrame) singleCompareRenderer?.clear?.();
    singlePresentedMode = mode;
    const enabled = !!state.singleViewport && SINGLE_VIEW_MODES.has(mode)
      && !modeParams(state, mode)._editorOpen && !root.classList.contains("ro-editor-open");
    const mr = mode ? modeRt(mode) : null;
    const resultUrl = viewportResultUrl(mr);
    const adjustingFaceMask = usesInpaintLayout(mode) && root.classList.contains("ro-face-mask-adjusting");
    const comparing = enabled && !adjustingFaceMask && !!(resultUrl || workingCompareSource(mode));
    root.classList.toggle("ro-single-viewport", !!state.singleViewport);
    root.classList.toggle("ro-single-result", comparing);
    singleResultView.hidden = !comparing;
    if (mode === "outpaint") syncCanvasOutline();
    stage.inert = comparing;
    if (comparing) {
      const source = recentCompareSource(mr, workingCompareSource(mode));
      const before = resultUrl ? source : "";
      const after = resultUrl || source;
      if (singleBefore.getAttribute("src") !== before || singleAfter.getAttribute("src") !== after) {
        singleCompareRenderer?.setSources(before, after, { retainFrame });
      }
      singleCompareRenderer?.draw();
      brushCursor.style.display = "none";
    }
    // The technical canvas stays mounted and retains its mask in both views.
    if (enabled && usesInpaintLayout(mode)) {
      compareWrap.style.display = "none";
      resultImg.style.display = "none";
      srcCanvas.style.display = mr.image ? "block" : "none";
      maskCanvas.style.display = adjustingFaceMask && mr.image ? "block" : "none";
      maskCanvas.style.pointerEvents = "none";
    }
  }
  function syncViewportActions() {
    viewportActionsSyncFrame = 0;
    applySingleViewportPresentation();
    const mode = current?.mode;
    const editor = viewportEditorState(mode);
    forgeClearMask.hidden = !usesInpaintLayout(mode) || !modeParams(state, mode)._editorOpen;
    forgeClearMask.title = usesInpaintLayout(mode) ? "Clear mask (C)" : "Clear mask";
    forgeClearMask.setAttribute("aria-label", forgeClearMask.title);
    if (usesInpaintLayout(mode)) forgeClearMask.setAttribute("aria-keyshortcuts", "C");
    else forgeClearMask.removeAttribute("aria-keyshortcuts");
    const settingsHead = root.querySelector('.ro-forge-settings .ro-studio-inspector-head');
    const composeEditing = mode === "compose" && editor.active;
    compositorAddBtn.hidden = composeEditing;
    if (composeEditing) {
      if (viewportClearRoomBtn.parentElement !== compositorActions) {
        compositorActions.prepend(viewportClearRoomBtn);
        compositorActions.append(roomClearConfirm);
      }
    } else if (mode === "room_3d" && editor.active) {
      if (viewportClearRoomBtn.parentElement !== roomActions) {
        roomActions.prepend(viewportClearRoomBtn);
        roomActions.append(roomClearConfirm);
      }
    } else if (settingsHead && viewportClearRoomBtn.parentElement !== settingsHead) {
      settingsHead.append(viewportClearRoomBtn, roomClearConfirm);
    }
    viewportClearRoomBtn.hidden = !mode;
    const clearLabel = mode === "t2i" ? "Clear generated image?" : "Clear all content?";
    roomClearConfirm.querySelector(".ro-label").textContent = clearLabel;
    roomClearConfirm.setAttribute("aria-label", clearLabel);
    viewportClearRoomBtn.title = mode === "t2i" ? "Clear generated image" : "Clear mode content";
    viewportClearRoomBtn.setAttribute("aria-label", viewportClearRoomBtn.title);
    viewportClearRoomBtn.disabled = running || clearingMode || upscaleFolder.preparing;
    if (clearConfirmMode !== mode) closeRoomClearConfirm();
    const maskEditing = editor.inline && editor.active;
    maskEditorTools.hidden = !maskEditing;
    faceMaskControls.hidden = current?.mode !== "faceswap";
    refreshMaskRetainToggle();
    if (current?.mode === "faceswap") refreshFaceMaskControls();
    maskOpacitySlider.value = String(maskDisplayOpacity(mode));
    maskOpacitySlider.style.setProperty("--cs-fill", `${maskOpacitySlider.value}%`);
    maskOpacityValue.textContent = `${maskOpacitySlider.value}%`;
    const editTarget = maskEditing ? maskEditorHeaderActions : root.querySelector('.ro-forge-settings .ro-studio-inspector-head');
    if (viewportEditBtn.parentElement !== editTarget) editTarget.appendChild(viewportEditBtn);
    const hasEditSource = !!modeRt(mode).image || !!controlWorkImg.getAttribute("src");
    viewportEditBtn.hidden = !editor.available || (editor.active && !editor.inline) || (!hasEditSource && !editor.inline && !["paint", "room_3d"].includes(mode));
    viewportEditBtn.disabled = editor.disabled;
    viewportEditBtn.classList.toggle("is-active", editor.active);
    viewportEditBtn.setAttribute("aria-pressed", String(editor.active));
    viewportEditBtn.querySelector('span:last-child').textContent = editor.active ? "Save & close" : "Open Edit";
    viewportEditBtn.title = `${editor.active ? "Save & close" : "Open Edit"} (E)`;
    viewportEditBtn.setAttribute("aria-label", viewportEditBtn.title);
    const actionStackAvailable = !!mode && VIEWPORT_ACTION_MODES.has(mode);
    root.classList.toggle("ro-use-action-stack", actionStackAvailable);
    if (!actionStackAvailable) {
      viewportActions.classList.remove("show");
      return;
    }
    const mr = modeRt(mode);
    const useAvailable = !!viewportResultUrl(mr);

    viewportUseBtn.hidden = ["paint", "room_3d", "t2i"].includes(mode);
    viewportUseBtn.disabled = !useAvailable || running || editor.active;
    viewportUseBtn.title = mode === "compose" ? "Use result as a Compose context layer" : "Use result as the new source";
    viewportUseBtn.setAttribute("aria-label", viewportUseBtn.title);

    viewportLayoutBtn.hidden = mode === "t2i";

    const viewportCount = state.singleViewport ? 1 : 2;
    const nextViewportCount = state.singleViewport ? 2 : 1;
    if (viewportLayoutBtn.dataset.iconViewportCount !== String(viewportCount)) {
      viewportLayoutBtn.querySelector(".ro-studio-glyph").outerHTML = studioIcon(
        state.singleViewport ? "window-24-filled" : "window-multiple-24-filled"
      );
      viewportLayoutBtn.dataset.iconViewportCount = String(viewportCount);
    }
    viewportLayoutBtn.classList.toggle("is-active", state.singleViewport);
    viewportLayoutBtn.setAttribute("aria-pressed", String(state.singleViewport));
    const layoutLabel = `Switch to ${nextViewportCount} viewport${nextViewportCount === 1 ? "" : "s"}`;
    viewportLayoutBtn.title = `${layoutLabel} (${nextViewportCount})`;
    viewportLayoutBtn.setAttribute("aria-label", layoutLabel);

    viewportActions.classList.add("show");
  }
  function queueViewportActionsSync() {
    if (viewportActionsSyncFrame) cancelAnimationFrame(viewportActionsSyncFrame);
    viewportActionsSyncFrame = requestAnimationFrame(syncViewportActions);
  }
  function applySingleViewportPreference() {
    const fullscreen = root.classList.contains("ro-main-viewport-fullscreen");
    root.classList.toggle("ro-single-viewport", !!state.singleViewport);
    resetActiveCompareInteraction();
    if (state.singleViewport) setTechnicalViewportFullscreen(false);
    if (current?._manifest) setupStage(current._manifest);
    setMainViewportFullscreen(fullscreen);
    queueViewportActionsSync();
  }
  viewportUseBtn.addEventListener("click", async () => {
    if (viewportUseBtn.disabled || !current) return;
    viewportUseBtn.disabled = true;
    applySingleViewportPresentation();
    try {
      if (current.mode === "compose") await useComposeResultInEditor();
      else await useResultAsSource();
    } finally {
      queueViewportActionsSync();
    }
  });
  viewportEditBtn.addEventListener("click", () => {
    if (viewportEditBtn.disabled || !current) return;
    const editor = viewportEditorState(current.mode);
    resetActiveCompareInteraction(current.mode);
    if (editor.inline) {
      if (editor.active) snapshotMask();
      modeParams(state, current.mode)._editorOpen = !editor.active;
      refreshGenerateState();
      persist();
      if (current._manifest) setupStage(current._manifest);
      queueViewportActionsSync();
      return;
    }
    editor.action?.click();
    queueViewportActionsSync();
    setTimeout(queueViewportActionsSync, 80);
    setTimeout(queueViewportActionsSync, 400);
  });
  function onEditorHistoryKey(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || !["KeyZ", "KeyY"].includes(event.code)
      || event.defaultPrevented || event.isComposing || !root.isConnected || !current
      || !modeParams(state, current.mode)._editorOpen) return;
    // Compose/Paint and Room own their history once mounted. Mask and ControlNet
    // editors have no local Undo; their shortcuts must not reload the graph.
    if (!usesInpaintLayout(current.mode) && current.mode !== "controlnet" && rt().bridge?.handle) return;
    const path = event.composedPath?.() || [];
    const target = path[0] || event.target;
    if (target?.closest?.('dialog, [role="dialog"], .cs-font-picker') || infoGuide.isOpen
      || root.querySelector('.ro-overlay.show, .ro-lightbox.show') || ACTIVE_RECENT_VIEWER === recentViewerToken) return;
    const nativeField = target !== clipboardProxy && (target?.isContentEditable
      || target?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
    if (nativeField) {
      if (!path.includes(root) && !root.contains(target)) return;
    } else {
      const owner = document.querySelector('.rms-one:hover') || event.target?.closest?.('.rms-one');
      const selected = Object.values(app.canvas?.selected_nodes || {});
      if (owner ? owner !== root : selected.length !== 1 || selected[0] !== node || node.graph !== app.graph) return;
    }
    consumeEditorHistoryShortcut(event, app.extensionManager?.workflow?.activeWorkflow?.changeTracker, { preserveNative: !!nativeField });
  }
  window.addEventListener("keydown", onEditorHistoryKey, true);
  function onActionKey(event) {
    if (!["KeyE", "KeyG", "KeyF", "KeyC", "KeyK", "Digit1", "Digit2", "Numpad1", "Numpad2"].includes(event.code) || event.repeat || event.defaultPrevented || event.isComposing
      || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !root.isConnected) return;
    const target = event.composedPath?.()[0] || event.target;
    const editorControl = event.code === "KeyE" && target?.tagName === "INPUT"
      && ["range", "color", "button", "checkbox", "radio"].includes(target.type);
    if (!editorControl && target !== clipboardProxy && (target?.isContentEditable
      || target?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]'))) return;
    if (target?.closest?.('dialog, [role="dialog"], .cs-font-picker') || infoGuide.isOpen
      || root.querySelector('.ro-overlay.show, .ro-lightbox.show') || ACTIVE_RECENT_VIEWER === recentViewerToken) return;
    // Hover wins over stale focus; otherwise only the single selected node owns the shortcut.
    const owner = document.querySelector('.rms-one:hover') || event.target?.closest?.('.rms-one');
    const selected = Object.values(app.canvas?.selected_nodes || {});
    if (owner ? owner !== root : selected.length !== 1 || selected[0] !== node || node.graph !== app.graph) return;
    if (/^(Digit|Numpad)[12]$/.test(event.code)) {
      if (!SINGLE_VIEW_MODES.has(current?.mode) || modeParams(state, current.mode)._editorOpen
        || (event.code.startsWith("Numpad") && event.key !== event.code.slice(-1))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (state.singleViewport !== event.code.endsWith("1")) viewportLayoutBtn.click();
      return;
    }
    if (event.code === "KeyF") {
      if (!current || modeParams(state, current.mode)._editorOpen) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      stageFullscreenBtn.click();
      return;
    }
    if (event.code === "KeyC" || event.code === "KeyK") {
      let action = null;
      const mode = current?.mode;
      if (usesInpaintLayout(mode) && event.code === "KeyC" && modeParams(state, mode)._editorOpen
        && !painting && !brushAdjust) {
        action = forgeClearMask;
      } else if (mode === "compose" && modeParams(state, mode)._editorOpen) {
        const bridge = rt().bridge, editor = bridge?.handle?.editor;
        if (bridge?.kind === "compositor" && bridge.mode === mode && !bridge.savePromise
          && editor && !editor.closed && !editor.isRestoring && !editor.saving && !editor.drag) {
          if (event.code === "KeyK") action = editor.layerOutputMaskBtn;
          else if (editor.outputMaskEditMode) action = editor.layerClearOutputMaskBtn;
        }
      }
      if (!action || action.disabled) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      action.click();
      return;
    }
    if (event.code === "KeyG") {
      event.preventDefault();
      event.stopImmediatePropagation();
      refreshGenerateState();
      // Share the button's busy/detector/editor guards and folder-batch action.
      if (current?._ready && !genBtn.disabled) genBtn.click();
      return;
    }
    const editor = viewportEditorState();
    if (!editor.available || editor.disabled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    // Do not close an editor while its module is loading or a save is pending.
    if (editor.active && !editor.inline && (!rt().bridge?.handle || rt().bridge.savePromise)) return;
    syncViewportActions();
    if (!editor.active) viewportEditBtn.focus({ preventScroll: true });
    viewportEditBtn.click();
  }
  window.addEventListener("keydown", onActionKey, true);
  viewportLayoutBtn.addEventListener("click", () => {
    const enteringSingleViewport = !state.singleViewport;
    state.singleViewport = enteringSingleViewport;
    persist();
    applySingleViewportPreference();
  });
  gAll.addEventListener("click", () => { gFilterAll = true; gAll.classList.add("is-active"); gMode.classList.remove("is-active"); loadGallery(); });
  gMode.addEventListener("click", () => { gFilterAll = false; gMode.classList.add("is-active"); gAll.classList.remove("is-active"); loadGallery(); });
  async function openGalleryFolder(allModes) {
    const mode = allModes || !current ? "" : current.mode;
    try {
      const response = await api.fetchApi("/multinode/gallery/open-folder", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode }),
      });
      const data = await response.json();
      if (!response.ok || !data?.ok) throw new Error(data?.error || `open failed (${response.status})`);
    } catch (error) { setStatus("err", "Open folder failed: " + (error.message || error)); }
  }
  gOpenFolder.addEventListener("click", () => { void openGalleryFolder(gFilterAll); });
  recentOpenFolder.addEventListener("click", () => { void openGalleryFolder(recentFilterAll); });
  gRefresh.addEventListener("click", loadGallery);
  gClose.addEventListener("click", () => closeOverlays());
  const onGallerySaved = (event) => {
    const savedMode = String(event?.detail?.mode || "");
    if (current?.mode && (recentFilterAll || savedMode === current.mode)) void loadRecentResults(current.mode);
    if (!galleryOv.classList.contains("show")) return;
    if (!gFilterAll && current?.mode && savedMode && savedMode !== current.mode) return;
    loadGallery();
  };
  window.addEventListener("rms-multinode-gallery-saved", onGallerySaved);

  /* ---------- Info visual guide ---------- */
  const infoGuide = createInfoGuide({ root,
    onClose: () => settingsBtn.focus({preventScroll:true}),
    onBack: () => {
      settingsOv.classList.add("show");
      sHead.querySelector(".ro-settings-info")?.focus({preventScroll:true});
    },
  });
  const helpOv = infoGuide.panel;


  /* ============ logic ============ */
  const rt = () => { let r = RUNTIME.get(node); if (!r) { r = { byMode: {}, bridge: null }; RUNTIME.set(node, r); } return r; };
  function resultReferenceUrl(reference) {
    if (!reference || !reference.filename) return "";
    return api.apiURL(`/view?filename=${encodeURIComponent(reference.filename)}&type=${encodeURIComponent(reference.type || "output")}&subfolder=${encodeURIComponent(reference.subfolder || "")}&t=${encodeURIComponent(reference.mtime || "")}`);
  }
  // Per-tab image state (image/refImage). Each tab keeps its own; switching tabs does not migrate images.
  function modeKey() { return current ? current.mode : "_default"; }
  function modeRt(key) {
    const r = rt();
    const k = key || modeKey();
    if (!r.byMode[k]) r.byMode[k] = {
      image: null,
      refImage: null,
      resultUrl: resultReferenceUrl(state.modes?.[k]?._lastResult),
      compositorPreview: k !== "controlnet" ? transientEditorPreviews[k] || "" : "",
      controlPreview: k === "controlnet" ? transientEditorPreviews[k] || "" : "",
      roomPreview: "",
      recentResults: [],
      recentLoaded: false,
      recentLoading: false,
      recentLoadRevision: 0,
      recentDetailOpen: false,
      recentSelectedIndex: -1,
      recentSelectedKey: "",
      recentReturnUrl: "",
      recentCompareUrl: "",
    };
    return r.byMode[k];
  }
  const recentViewerToken = {};
  function recentCompareSource(mr, fallback = "") {
    return mr?.recentDetailOpen && mr.recentCompareUrl ? mr.recentCompareUrl : (mr?.resultBeforeUrl || (!mr?.resultUrl && mr?._singleResult?.before) || fallback);
  }
  function recentResultUrl(item) {
    if (!item?.filename) return "";
    const cacheKey = item.mtime || item.created || "";
    return api.apiURL(`/view?filename=${encodeURIComponent(item.filename)}&type=${encodeURIComponent(item.type || "output")}&subfolder=${encodeURIComponent(item.subfolder || "")}&t=${encodeURIComponent(cacheKey)}`);
  }
  function recentThumbnailUrl(item) {
    if (!item?.filename) return "";
    return api.apiURL(`/multinode/gallery/thumbnail?filename=${encodeURIComponent(item.filename)}&type=${encodeURIComponent(item.type || "output")}&subfolder=${encodeURIComponent(item.subfolder || "")}&v=${encodeURIComponent(item.mtime || item.created || "")}`);
  }
  function normalizeRecentResult(item, mode) {
    if (!item?.filename) return null;
    const normalized = {
      filename: item.filename,
      subfolder: item.subfolder || "",
      type: item.type || "output",
      mode: resultMode(item, mode),
      created: Number(item.created || item.mtime || 0),
      mtime: Number(item.mtime || item.created || 0),
      compareUrl: item.compareUrl || "",
    };
    normalized.url = item.url || recentResultUrl(normalized);
    normalized.thumbnailUrl = item.thumbnailUrl || recentThumbnailUrl(normalized);
    return normalized;
  }
  function mergeRecentResults(mode, ...collections) {
    const merged = new Map();
    collections.flat().forEach((item) => {
      const normalized = normalizeRecentResult(item, mode);
      if (!normalized) return;
      const key = galleryKey(normalized);
      const existing = merged.get(key);
      if (!existing) merged.set(key, normalized);
      else if (!existing.compareUrl && normalized.compareUrl) merged.set(key, { ...existing, compareUrl: normalized.compareUrl });
    });
    return [...merged.values()]
      .sort((a, b) => Number(b.created || b.mtime || 0) - Number(a.created || a.mtime || 0));
  }
  function recentPanelItems(mode = current?.mode) {
    if (!recentIncludeHistory) {
      const sessionItems = recentFilterAll ? session : session.filter((item) => item.mode === mode);
      return mergeRecentResults(recentFilterAll ? "" : mode, sessionItems);
    }
    if (recentFilterAll) return Array.isArray(recentAllResults) ? recentAllResults : [];
    const mr = mode ? modeRt(mode) : null;
    return Array.isArray(mr?.recentResults) ? mr.recentResults : [];
  }
  function syncRecentViewerControls(mr = modeRt(), mode = current?.mode) {
    const items = recentPanelItems(mode);
    if (mr.recentDetailOpen && mr.recentSelectedKey) {
      mr.recentSelectedIndex = items.findIndex((item) => galleryKey(item) === mr.recentSelectedKey);
      if (mr.recentSelectedIndex < 0) {
        mr.resultUrl = mr.recentReturnUrl || resultReferenceUrl(state.modes?.[mode]?._lastResult);
        mr.recentDetailOpen = false;
        mr.recentSelectedIndex = -1;
        mr.recentSelectedKey = "";
        mr.recentReturnUrl = "";
        mr.recentCompareUrl = "";
      }
    }
    const visible = !!mr.recentDetailOpen && mr.recentSelectedIndex >= 0 && items.length > 0;
    recentGrid.classList.toggle("is-large", recentLargeTiles);
    recentSizeToggle.innerHTML = studioIcon('grid-four');
    recentSizeToggle.title = recentLargeTiles ? "Show compact thumbnails" : "Show large thumbnails";
    recentSizeToggle.setAttribute("aria-label", recentSizeToggle.title);
    recentSizeToggle.setAttribute("aria-pressed", String(recentLargeTiles));
    recentSizeToggle.classList.toggle("is-active", recentLargeTiles);
    recentScopeToggle.innerHTML = recentFilterAll ? IC_MODE_ALL : IC_MODE_CURRENT;
    recentScopeToggle.title = recentFilterAll ? "Showing all modes — click for this mode" : "Showing this mode — click for all modes";
    recentScopeToggle.setAttribute("aria-label", recentScopeToggle.title);
    recentScopeToggle.setAttribute("aria-pressed", String(recentFilterAll));
    recentScopeToggle.classList.toggle("is-active", recentFilterAll);
    recentOpenFolder.title = recentFilterAll ? "Open folder for all modes" : "Open folder for this mode";
    recentOpenFolder.setAttribute("aria-label", recentOpenFolder.title);
    recentHistoryToggle.title = recentIncludeHistory ? "Hide results from previous sessions" : "Show results from previous sessions";
    recentHistoryToggle.setAttribute("aria-label", recentHistoryToggle.title);
    recentHistoryToggle.setAttribute("aria-pressed", String(recentIncludeHistory));
    recentHistoryToggle.classList.toggle("is-active", recentIncludeHistory);
    recentGrid.querySelectorAll(".ro-recent-card").forEach((card) => {
      const selectedCard = visible && card.dataset.resultKey === mr.recentSelectedKey;
      card.classList.toggle("is-selected", selectedCard);
      card.setAttribute("aria-selected", String(selectedCard));
    });
    if (visible) ACTIVE_RECENT_VIEWER = recentViewerToken;
    else if (ACTIVE_RECENT_VIEWER === recentViewerToken) ACTIVE_RECENT_VIEWER = null;
  }
  function renderRecentPanel(mode = current?.mode) {
    if (!current || current.mode !== mode) return;
    if (!recentRenderFrame) recentRenderFrame = requestAnimationFrame(() => {
      recentRenderFrame = 0;
      if (state.recentPanelOpen === true) flushRecentPanel();
    });
  }
  function flushRecentPanel() {
    if (!current) return;
    const mode = current.mode;
    if (recentDragKey) {
      recentRenderPending = true;
      return;
    }
    const mr = modeRt(mode);
    const items = recentPanelItems(mode);
    const loading = recentIncludeHistory && (recentFilterAll ? recentAllLoading : mr.recentLoading);
    unifiedGenerations.sync({items, all: recentFilterAll, includeHistory: recentIncludeHistory, loading, shown: recentVisibleCount});
    if (!items.length) {
      recentCards.clear();
      recentGrid.replaceChildren(el("div", "ro-recent-empty", { text: loading ? "Loading recent results..." : "No generations yet" }));
      syncRecentViewerControls(mr, mode);
      return;
    }
    recentGrid.querySelector('.ro-recent-empty')?.remove();
    const sessionKeys = new Set(session.map(galleryKey));
    const visibleItems = items.slice(0, recentVisibleCount);
    const visibleKeys = new Set(visibleItems.map(galleryKey));
    for (const [key, entry] of recentCards) {
      if (!visibleKeys.has(key)) { entry.card.remove(); recentCards.delete(key); }
    }
    visibleItems.forEach((item, index) => {
      const key = galleryKey(item);
      const isSession = sessionKeys.has(key);
      const signature = JSON.stringify([item.url, item.thumbnailUrl, item.mode, isSession]);
      const cached = recentCards.get(key);
      if (cached?.signature === signature) {
        cached.card.querySelector('.ro-gal-thumb').setAttribute('aria-label', `Open recent result ${index + 1}`);
        if (recentGrid.children[index] !== cached.card) recentGrid.insertBefore(cached.card, recentGrid.children[index] || null);
        return;
      }
      cached?.card.remove();
      const card = el("article", "ro-gal-card ro-recent-card");
      card.draggable = true;
      card.dataset.resultKey = galleryKey(item);
      card.title = item.filename;
      const view = el("button", "ro-gal-thumb", { type: "button", "aria-label": `Open recent result ${index + 1}` });
      const thumbnailUrl = item.thumbnailUrl || item.url;
      const preparedImage = recentThumbnails.take(thumbnailUrl);
      const image = preparedImage || el("img");
      image.alt = item.filename || `Recent result ${index + 1}`;
      image.loading = preparedImage ? "eager" : "lazy";
      image.decoding = "async";
      image.draggable = false;
      image.addEventListener("error", () => {
        if (image.src === item.url) return;
        image.src = item.url;
      }, { once: true });
      image.addEventListener("dragstart", (event) => event.preventDefault());
      if (!preparedImage) image.src = thumbnailUrl;
      view.appendChild(image);
      view.addEventListener("pointerdown", () => {
        if (recentSuppressedClickKey === card.dataset.resultKey) recentSuppressedClickKey = "";
      });
      card.addEventListener("dragstart", (event) => {
        if (!event.dataTransfer) return;
        const payload = JSON.stringify({
          filename: item.filename,
          subfolder: item.subfolder || "",
          type: item.type || "output",
          url: item.url || recentResultUrl(item),
        });
        event.dataTransfer.effectAllowed = "copy";
        event.dataTransfer.setData(COMFY_ASSET_DRAG_TYPE, payload);
        // Chromium's native drag-out copies the original file to the drop folder.
        const filename = String(item.filename || "image.png").split(/[\\/]/).pop().replace(/[:\r\n]/g, "_");
        const extension = filename.split(".").pop().toLowerCase();
        const mime = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" }[extension] || "application/octet-stream";
        const downloadUrl = new URL(recentResultUrl(item), window.location.href).href;
        event.dataTransfer.setData("DownloadURL", `${mime}:${filename}:${downloadUrl}`);
        event.dataTransfer.setData("text/uri-list", item.url || recentResultUrl(item));
        event.dataTransfer.setData("text/plain", item.url || recentResultUrl(item));
        recentDragKey = card.dataset.resultKey;
        card.classList.add("is-dragging");
        card.setAttribute("aria-grabbed", "true");
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("is-dragging");
        card.removeAttribute("aria-grabbed");
        finishRecentResultDrag(card.dataset.resultKey);
      });
      view.addEventListener("click", (event) => {
        const key = card.dataset.resultKey;
        const suppressMouseClick = recentSuppressedClickKey === key && event.detail > 0;
        if (suppressMouseClick || recentDragKey === key) {
          recentSuppressedClickKey = "";
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (recentSuppressedClickKey === key) recentSuppressedClickKey = "";
        if (event.detail === 0) unifiedGenerations.show(item, view);
        else {
          recentGrid.querySelectorAll('.ro-recent-card').forEach(other => other.classList.toggle('is-selected', other === card));
        }
      });
      view.addEventListener("dblclick", (event) => {
        const key = card.dataset.resultKey;
        if (recentSuppressedClickKey === key || recentDragKey === key) {
          recentSuppressedClickKey = "";
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const liveItems = recentPanelItems();
        const liveIndex = liveItems.findIndex((candidate) => galleryKey(candidate) === card.dataset.resultKey);
        if (liveIndex >= 0) unifiedGenerations.show(liveItems[liveIndex], view);
      });
      const foot = el("div", "ro-gal-foot");
      const name = el("div", "ro-gal-name", { text: item.filename });
      name.title = item.filename;
      const reveal = el("button", "ro-gal-reveal", { type: "button", "aria-label": `Show ${item.filename} in folder` });
      reveal.innerHTML = studioIcon('folder-open');
      reveal.title = "Show image in folder";
      reveal.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        try {
          await revealGalleryImage(item);
        } catch (error) { setStatus("err", "Open image folder failed: " + (error.message || error)); }
      });
      const remove = el("button", "ro-gal-delete", { type: "button", "aria-label": `Delete ${item.filename}` });
      remove.innerHTML = studioIcon('trash');
      remove.title = "Delete image permanently";
      remove.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        try {
          await deleteGalleryImage(item);
        } catch (error) { setStatus("err", "Delete failed: " + (error.message || error)); }
      });
      const caption = el('div', 'ro-ug-caption');
      const meta = el('small', 'ro-ug-meta', {text: [item.mode, isSession ? 'Current' : 'Earlier'].filter(Boolean).join(' · ')});
      const use = el('button', 'ro-ug-use ro-ug-card-use', {type: 'button', text: 'Use'});
      use.title = 'Use image';
      use.addEventListener('click', event => {event.stopPropagation(); void useAsSource(item.url, item.filename);});
      const actions = el('div', 'ro-ug-card-actions'); actions.append(reveal, remove);
      caption.append(name, meta); foot.append(caption, actions);
      card.append(view, foot, use);
      recentCards.set(key, {card, signature});
      recentGrid.insertBefore(card, recentGrid.children[index] || null);
    });
    syncRecentViewerControls(mr, mode);
    if (mr.recentDetailOpen && mr.recentSelectedIndex >= 0) {
      recentGrid.children[mr.recentSelectedIndex]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }
  function finishRecentResultDrag(key = recentDragKey) {
    if (key) recentSuppressedClickKey = key;
    recentDragKey = "";
    clearImageDropHighlights();
    if (!recentRenderPending) return;
    recentRenderPending = false;
    renderRecentPanel(current?.mode);
  }
  async function loadRecentResults(mode = current?.mode) {
    if (!mode) return;
    if (!recentIncludeHistory) {
      renderRecentPanel(mode);
      return;
    }
    const mr = modeRt(mode);
    const allModes = recentFilterAll;
    const revision = allModes
      ? (recentAllLoadRevision += 1)
      : (mr.recentLoadRevision = Number(mr.recentLoadRevision || 0) + 1);
    if (allModes) recentAllLoading = true;
    else mr.recentLoading = true;
    renderRecentPanel(mode);
    try {
      const url = allModes ? "/multinode/gallery" : `/multinode/gallery?mode=${encodeURIComponent(mode)}`;
      const response = await api.fetchApi(url);
      const data = await response.json();
      if (!response.ok || !data?.ok) throw new Error(data?.error || `recent results failed (${response.status})`);
      if (allModes ? recentAllLoadRevision !== revision : mr.recentLoadRevision !== revision) return;
      const sessionItems = allModes ? session : session.filter((item) => item.mode === mode);
      if (allModes) recentAllResults = mergeRecentResults("", recentAllResults, sessionItems, data.images || []);
      else {
        mr.recentResults = mergeRecentResults(mode, mr.recentResults, sessionItems, data.images || []);
        mr.recentLoaded = true;
      }
    } catch (error) {
      if (allModes ? recentAllLoadRevision === revision : mr.recentLoadRevision === revision) {
        console.warn(`[Multinode] could not load recent ${allModes ? "all-mode" : mode} results:`, error);
      }
    } finally {
      if (allModes ? recentAllLoadRevision !== revision : mr.recentLoadRevision !== revision) return;
      if (allModes) recentAllLoading = false;
      else mr.recentLoading = false;
      renderRecentPanel(mode);
    }
  }
  function recordRecentResults(mode, images, stamp, compareUrl = "") {
    if (!mode || !Array.isArray(images) || !images.length) return;
    const created = stamp / 1000;
    const additions = images.flatMap((item, index) => {
      const normalized = normalizeRecentResult({
        ...item,
        mode,
        created: created + ((images.length - index) / 1000000),
        mtime: created,
        compareUrl,
      }, mode);
      return normalized ? [normalized] : [];
    });
    session.push(...additions.map(({ compareUrl: _compareUrl, url: _url, thumbnailUrl: _thumbnailUrl, ...item }) => item));
    recentThumbnails.warm(additions.slice().reverse().map(item => item.thumbnailUrl));
    const mr = modeRt(mode);
    mr.recentResults = mergeRecentResults(mode, additions, mr.recentResults);
    recentAllResults = mergeRecentResults("", additions, recentAllResults);
    mr.recentLoaded = true;
    renderRecentPanel(recentFilterAll ? current?.mode : mode);
    if (current && (recentFilterAll || current.mode === mode)) recentScroll.scrollTop = 0;
  }
  function openRecentResult(index) {
    if (!current) return;
    const mr = modeRt(current.mode);
    const item = recentPanelItems(current.mode)[index];
    if (!item) return;
    if (!mr.recentDetailOpen) mr.recentReturnUrl = mr.resultUrl || "";
    mr.recentDetailOpen = true;
    mr.recentSelectedIndex = index;
    mr.recentSelectedKey = galleryKey(item);
    mr.recentCompareUrl = item.compareUrl || "";
    mr.resultUrl = item.url;
    mr.previewZoom = {};
    delete mr.resultDimensions;
    rememberResultDimensions(current.mode, item.url);
    ACTIVE_RECENT_VIEWER = recentViewerToken;
    syncRecentViewerControls(mr, current.mode);
    setupStage(current._manifest);
  }
  function closeRecentResult() {
    if (!current) return false;
    const mr = modeRt(current.mode);
    if (!mr.recentDetailOpen) return false;
    mr.resultUrl = mr.recentReturnUrl || resultReferenceUrl(state.modes?.[current.mode]?._lastResult);
    mr.recentDetailOpen = false;
    mr.recentSelectedIndex = -1;
    mr.recentSelectedKey = "";
    mr.recentReturnUrl = "";
    mr.recentCompareUrl = "";
    if (ACTIVE_RECENT_VIEWER === recentViewerToken) ACTIVE_RECENT_VIEWER = null;
    syncRecentViewerControls(mr, current.mode);
    setupStage(current._manifest);
    return true;
  }
  function stepRecentResult(delta) {
    if (!current) return false;
    const mr = modeRt(current.mode);
    const items = recentPanelItems(current.mode);
    if (!mr.recentDetailOpen || items.length < 2) return false;
    const nextIndex = (Math.max(0, Number(mr.recentSelectedIndex)) + delta + items.length) % items.length;
    openRecentResult(nextIndex);
    return true;
  }
  function setRecentFilter(allModes) {
    const next = !!allModes;
    if (recentFilterAll === next) return;
    closeRecentResult();
    recentFilterAll = next;
    recentVisibleCount = RECENT_RESULT_PAGE_SIZE;
    recentScroll.scrollTop = 0;
    renderRecentPanel(current?.mode);
    void loadRecentResults(current?.mode);
  }
  function setRecentHistory(includeHistory) {
    const next = !!includeHistory;
    if (recentIncludeHistory === next) return;
    closeRecentResult();
    recentIncludeHistory = next;
    recentVisibleCount = RECENT_RESULT_PAGE_SIZE;
    recentScroll.scrollTop = 0;
    renderRecentPanel(current?.mode);
    if (next) void loadRecentResults(current?.mode);
  }
  recentScopeToggle.addEventListener("click", () => setRecentFilter(!recentFilterAll));
  recentSizeToggle.addEventListener("click", () => {
    recentLargeTiles = !recentLargeTiles;
    syncRecentViewerControls(modeRt(), current?.mode);
    recentGrid.querySelector(".ro-recent-card.is-selected")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  });
  recentHistoryToggle.addEventListener("click", () => setRecentHistory(!recentIncludeHistory));
  function clearOutpaintCompareSource(key) {
    const mr = modeRt(key);
    if (mr.outpaintCompareUrl) {
      if (mr.outpaintCompareUrl.startsWith("blob:")) {
        try { URL.revokeObjectURL(mr.outpaintCompareUrl); } catch {}
      }
      mr.outpaintCompareUrl = "";
    }
  }
  function ensureOutpaintCompareSource() {
    const mr = modeRt("outpaint");
    if (mr.outpaintCompareUrl || !mr.image?.img) return mr.outpaintCompareUrl || "";
    const image = mr.image.img;
    const sw = Math.max(1, Math.round(image.naturalWidth || image.width || 1));
    const sh = Math.max(1, Math.round(image.naturalHeight || image.height || 1));
    const params = modeParams(state, "outpaint", manifestForMode("outpaint") || {});
    const ext = resolveOutpaintExt(params, sw, sh);
    const canvas = document.createElement("canvas");
    canvas.width = sw + ext.l + ext.r;
    canvas.height = sh + ext.t + ext.b;
    const ctx = canvas.getContext("2d");
    // Transparent extension is only for the viewport; generation builds its
    // own solid-gray canvas below.
    ctx.drawImage(image, ext.l, ext.t, sw, sh);
    mr.outpaintCompareUrl = canvas.toDataURL("image/png");
    return mr.outpaintCompareUrl;
  }
  // Persisted per-tab references to uploaded files (survives reload / Comfy restart).
  function modeStash(key) {
    const k = key || modeKey();
    if (!state.modes[k]) state.modes[k] = {};
    if (!state.modes[k]._stash) state.modes[k]._stash = { image: "", refImage: "", maskFile: "", maskData: "" };
    const stash = state.modes[k]._stash;
    if (stash.maskFile === undefined) stash.maskFile = "";
    if (stash.maskData === undefined) stash.maskData = "";
    return stash;
  }
  function clearModeResult(key, { retainComparison = true } = {}) {
    const k = key || modeKey();
    const mr = modeRt(k);
    if (!retainComparison) delete mr._singleResult;
    else if (SINGLE_VIEW_MODES.has(k) && mr.resultUrl) {
      mr._singleResult = { url: mr.resultUrl, before: recentCompareSource(mr, workingCompareSource(k)), key: mr.recentSelectedKey || galleryKey(state.modes?.[k]?._lastResult || {}) };
    }
    mr.resultUrl = "";
    mr.resultBeforeUrl = "";
    mr.recentDetailOpen = false;
    mr.recentSelectedIndex = -1;
    mr.recentSelectedKey = "";
    mr.recentReturnUrl = "";
    mr.recentCompareUrl = "";
    if (current?.mode === k && ACTIVE_RECENT_VIEWER === recentViewerToken) ACTIVE_RECENT_VIEWER = null;
    delete mr.resultDimensions;
    clearOutpaintCompareSource(k);
    if (state.modes?.[k]) {
      delete state.modes[k]._lastResult;
      delete state.modes[k]._lastResultProject;
    }
    if (current?.mode === k) {
      syncStageBadge();
      syncResultUseButton(k);
      renderRecentPanel(k);
    }
  }
  async function migrateLegacyMaskStates() {
    let changed = false;
    for (const [mode, params] of Object.entries(state.modes || {})) {
      const stash = params?._stash;
      const dataUrl = stash?.maskData;
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) continue;
      try {
        const blob = await (await fetch(dataUrl)).blob();
        const name = await uploadBlob(blob, `rms_one_${node.id}_${mode}_mask_state.png`);
        if (stash.maskData !== dataUrl) continue;
        stash.maskFile = name;
        stash.maskData = "";
        changed = true;
      } catch (error) {
        console.warn(`[Multinode] legacy ${mode} mask migration failed:`, error);
      }
    }
    if (changed) persist();
  }
  function ensureCompositorPreview(key, params) {
    const projectJson = params?._compositorJson || "{}";
    void syncCompositorPreview(key, projectJson, params);
  }
  function composeExactSource(mr, projectJson) {
    const key = compositorProjectFingerprint(projectJson);
    if (mr.composeExactSourceKey === key && mr.composeExactSource) return mr.composeExactSource;
    if (mr.composeMaskSourceProject === projectJson && mr.composeMaskSource) return mr.composeMaskSource;
    return "";
  }
  function ensureComposeComparisonSource(params, manifest = current?._manifest) {
    const mr = modeRt("compose");
    const projectJson = params?._compositorJson || "{}";
    const key = compositorProjectFingerprint(projectJson);
    const project = readCompositorProject(projectJson);
    if (!Array.isArray(project.layers) || !project.layers.length || composeExactSource(mr, projectJson)) return;
    if (mr.composeExactSourcePendingKey === key) return;
    mr.composeExactSourceController?.abort();
    const controller = new AbortController();
    const token = (mr.composeExactSourceToken || 0) + 1;
    mr.composeExactSourceToken = token;
    mr.composeExactSourcePendingKey = key;
    mr.composeExactSourceUnavailableKey = "";
    const task = api.fetchApi("/multinode_compositor/mask_preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        project_json: projectJson,
        expand: 0,
        blur: 0,
        invert: false,
        include_source: true,
      }),
    }).then((response) => {
      if (!response.ok) throw new Error(`request failed: ${response.status}`);
      return response.json();
    }).then((data) => {
      if (data?.status !== "ok" || !data.source) throw new Error(data?.message || "source preview failed");
      if (mr.composeExactSourceToken !== token) return;
      mr.composeExactSource = data.source;
      mr.composeExactSourceKey = key;
      mr.composeMaskSource = data.source;
      mr.composeMaskSourceProject = projectJson;
      if (current?.mode === "compose" && !params?._editorOpen && current._manifest) renderComposeGenerationSplit(manifest);
    }).catch((error) => {
      if (error?.name !== "AbortError" && mr.composeExactSourceToken === token) {
        mr.composeExactSourceUnavailableKey = key;
        console.warn("[Multinode] compose comparison source failed:", error);
        if (current?.mode === "compose" && !params?._editorOpen && current._manifest) renderComposeGenerationSplit(manifest);
      }
    }).finally(() => {
      if (mr.composeExactSourceToken === token) {
        mr.composeExactSourcePendingKey = "";
        mr.composeExactSourceController = null;
      }
      if (mr.composeExactSourcePromise === task) mr.composeExactSourcePromise = null;
    });
    mr.composeExactSourceController = controller;
    mr.composeExactSourcePromise = task;
  }
  async function syncCompositorPreview(key, projectJson, params = null) {
    const mr = modeRt(key);
    const projectKey = compositorProjectFingerprint(projectJson);
    const project = readCompositorProject(projectJson);
    // The editor serializes a blank canvas as a full document with `layers: []`.
    // Treat it exactly like `{}`: the renderer deliberately returns no image for
    // it, otherwise setupStage would request that same missing preview forever.
    const hasLayers = Array.isArray(project.layers) && project.layers.length > 0;
    if (!projectJson || projectJson === "{}" || !hasLayers) {
      mr.compositorPreview = "";
      mr.compositorPreviewProject = projectKey;
      return "";
    }
    if (mr.compositorPreview && mr.compositorPreviewProject === projectKey) return mr.compositorPreview;
    if (mr.compositorPreviewPromise && mr.compositorPreviewPendingProject === projectKey) {
      return mr.compositorPreviewPromise;
    }
    try { await ensureHeavyModule("compositor"); } catch { return ""; }
    const renderer = window.Multinode_Bridge_Internal?.renderCompositorPreview;
    if (typeof renderer !== "function") return "";
    // Never reuse a previous frame as the compare "before" image when the
    // serialized compositor project has changed. The backend receives this
    // exact JSON, so the viewport must be rendered from it too.
    mr.compositorPreview = "";
    mr.compositorPreviewPendingProject = projectKey;
    const token = (mr.compositorPreviewToken || 0) + 1;
    mr.compositorPreviewToken = token;
    const task = Promise.resolve(renderer(projectJson))
      .then((preview) => {
        const validPreview = typeof preview === "string" && preview.startsWith("data:") ? preview : "";
        if (mr.compositorPreviewToken === token) {
          mr.compositorPreview = validPreview;
          mr.compositorPreviewProject = projectKey;
        }
        return validPreview;
      })
      .catch((error) => console.warn(`[Multinode] ${key} preview restore failed:`, error))
      .finally(() => {
        if (mr.compositorPreviewPromise === task) mr.compositorPreviewPromise = null;
        if (current?.mode === key && !params?._editorOpen && current._manifest) setupStage(current._manifest);
      });
    mr.compositorPreviewPromise = task;
    return task;
  }
  function renderComposeGenerationSplit(manifest = current?._manifest) {
    if (!current || current.mode !== "compose") return;
    const params = modeParams(state, "compose", manifest || current._manifest);
    const mr = modeRt("compose");
    if (params._editorOpen) return;
    if (params._show_mask_preview) {
      refreshComposeMaskPreview(manifest);
      return;
    }
    const projectJson = params._compositorJson || "{}";
    const exactSource = mr.compositorImport ? "" : composeExactSource(mr, projectJson);
    const preview = mr.compositorImport?.preview || exactSource || mr.compositorPreview || mr.composeMaskSource || "";
    if (projectJson !== "{}" && !preview) ensureCompositorPreview("compose", params);
    if (preview) controlWorkImg.src = preview;
    else controlWorkImg.removeAttribute("src");
    controlWorkCell.classList.toggle("is-empty", !preview);
    if (!mr.compositorImport && viewportResultUrl(mr) && !exactSource) ensureComposeComparisonSource(params, manifest);
    const projectCompareSource = !mr.compositorImport && viewportResultUrl(mr) && !exactSource && mr.composeExactSourceUnavailableKey !== compositorProjectFingerprint(projectJson)
      ? ""
      : preview;
    const compareSource = recentCompareSource(mr, projectCompareSource);
    setComposeControlResultComparison(compareSource, viewportResultUrl(mr) || "");
    controlResultCell.classList.toggle("is-empty", !viewportResultUrl(mr));
    setControlSplitVisible(true);
    stageEmpty.style.display = "none";
    resultImg.style.display = "none";
    compareWrap.style.display = "none";
    composeUseBtn.style.display = viewportResultUrl(mr) ? "block" : "none";
    syncControlSplitCaptions("compose");
    setControlCompare(50);
    applyPreviewZooms();
  }
  function renderRoomGenerationSplit(preview, mode = "room_3d") {
    const mr = modeRt(mode);
    if (preview) controlWorkImg.src = preview;
    else controlWorkImg.removeAttribute("src");
    controlWorkCell.classList.toggle("is-empty", !preview);
    setControlResultComparison(recentCompareSource(mr, preview), viewportResultUrl(mr) || "");
    controlResultCell.classList.toggle("is-empty", !viewportResultUrl(mr));
    setControlSplitVisible(true);
    stageEmpty.style.display = "none";
    resultImg.style.display = "none";
    compareWrap.style.display = "none";
    syncControlSplitCaptions(mode);
    setControlCompare(50);
    applyPreviewZooms();
  }
  function renderI2ISplit() {
    if (!current || current.mode !== "i2i") return;
    const mr = modeRt("i2i");
    const sourceUrl = mr.image?.url || "";
    const compareSource = recentCompareSource(mr, sourceUrl);
    controlWorkImg.src = sourceUrl;
    controlWorkCell.classList.toggle("is-empty", !sourceUrl);
    setControlResultComparison(compareSource, viewportResultUrl(mr) || "");
    controlResultCell.classList.toggle("is-empty", !viewportResultUrl(mr));
    setControlSplitVisible(true);
    stageEmpty.style.display = "none";
    syncControlSplitCaptions("i2i");
    setControlCompare(50);
  }
  function refreshComposeMaskPreview(manifest = current?._manifest) {
    if (!current || current.mode !== "compose") return;
    const params = modeParams(state, "compose", manifest || current._manifest);
    const mr = modeRt("compose");
    if (params._editorOpen) return;
    composeUseBtn.style.display = viewportResultUrl(mr) ? "block" : "none";
    if (!params._show_mask_preview) {
      if (mr.composeMaskPreviewTimer) clearTimeout(mr.composeMaskPreviewTimer);
      mr.composeMaskPreviewTimer = null;
      mr.composeMaskPreviewController?.abort();
      mr.composeMaskPreviewController = null;
      mr.composeMaskPreviewToken = (mr.composeMaskPreviewToken || 0) + 1;
      controlPrepToken += 1;
      controlPrep.style.display = "none";
      renderComposeGenerationSplit(manifest);
      return;
    }
    const projectJson = params._compositorJson || "{}";
    if (projectJson === "{}") {
      controlWorkImg.removeAttribute("src");
      controlWorkCell.classList.add("is-empty");
      setComposeControlResultComparison(recentCompareSource(mr, ""), viewportResultUrl(mr) || "");
      controlResultCell.classList.toggle("is-empty", !viewportResultUrl(mr));
      setControlSplitVisible(true);
      stageEmpty.style.display = "none";
      syncControlSplitCaptions("compose");
      controlPrepToken += 1;
      controlPrep.style.display = "none";
      return;
    }
    if (mr.composeMaskPreviewTimer) clearTimeout(mr.composeMaskPreviewTimer);
    mr.composeMaskPreviewTimer = null;
    mr.composeMaskPreviewController?.abort();
    const controller = new AbortController();
    mr.composeMaskPreviewController = controller;
    const token = (mr.composeMaskPreviewToken || 0) + 1;
    mr.composeMaskPreviewToken = token;
    const prepToken = ++controlPrepToken;
    controlPrepLabel.textContent = "Calculating mask…";
    controlPrep.style.display = "flex";
    api.fetchApi("/multinode_compositor/mask_preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        project_json: projectJson,
        // Compose expansion/blending are workflow-owned settings now.  Keep
        // this preview on the raw compositor mask so stale panel state cannot
        // silently make the preview disagree with the queued workflow.
        expand: 0,
        blur: 0,
        invert: false,
        include_source: mr.composeMaskSourceProject !== projectJson,
      }),
    }).then((response) => response.json()).then((data) => {
      if (data?.status !== "ok") throw new Error(data?.message || "mask preview failed");
      const url = data.image || "";
      if (mr.composeMaskPreviewToken !== token || current?.mode !== "compose" || !params._show_mask_preview) return;
      controlWorkImg.src = url || "";
      controlWorkCell.classList.toggle("is-empty", !url);
      if (data.source) {
        mr.composeMaskSource = data.source;
        mr.composeMaskSourceProject = projectJson;
        mr.composeExactSource = data.source;
        mr.composeExactSourceKey = compositorProjectFingerprint(projectJson);
      }
      const preview = mr.composeMaskSource || mr.compositorPreview || "";
      setComposeControlResultComparison(recentCompareSource(mr, preview), viewportResultUrl(mr) || "");
      controlResultCell.classList.toggle("is-empty", !viewportResultUrl(mr));
      setControlSplitVisible(true);
      stageEmpty.style.display = "none";
      resultImg.style.display = "none";
      compareWrap.style.display = "none";
      syncControlSplitCaptions("compose");
      setControlCompare(50);
      applyPreviewZooms();
    }).catch((error) => {
      if (error?.name !== "AbortError") console.warn("[Multinode] compose mask preview failed:", error);
    }).finally(() => {
      if (mr.composeMaskPreviewController === controller) mr.composeMaskPreviewController = null;
      if (prepToken === controlPrepToken) controlPrep.style.display = "none";
    });
  }
  function scheduleComposeMaskPreview(manifest = current?._manifest) {
    if (!current || current.mode !== "compose") return;
    const params = modeParams(state, "compose", manifest || current._manifest);
    const mr = modeRt("compose");
    if (!params._show_mask_preview || params._editorOpen) return;
    if (mr.composeMaskPreviewTimer) clearTimeout(mr.composeMaskPreviewTimer);
    controlPrepToken += 1;
    controlPrepLabel.textContent = "Calculating mask…";
    controlPrep.style.display = "flex";
    mr.composeMaskPreviewTimer = setTimeout(() => {
      mr.composeMaskPreviewTimer = null;
      refreshComposeMaskPreview(manifest);
    }, 140);
  }
  function roomPreviewFromScene(raw) {
    try {
      const scene = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {});
      if (!scene.render_path) return "";
      const url = inputAssetViewUrl(scene.render_path, { cacheKey: scene.saved_at || Date.now() });
      return url ? api.apiURL(url) : "";
    } catch { return ""; }
  }
  function unsnappedCanvasDimensions(mode = current?.mode) {
    if (!mode) return null;
    const mr = modeRt(mode);
    const manifest = current?.mode === mode ? current._manifest : manifestForMode(mode);
    const params = modeParams(state, mode, manifest || {});
    const source = dimensionsFromImage(mr.image);
    if (mode === "t2i") return validImageDimensions(params.width, params.height);
    if (mode === "i2i" && source) {
      return resizeToLongEdgeDimensions(source, resizeToPreset(params.resize_to));
    }
    if (mode === "outpaint" && source) {
      const ext = resolveOutpaintExt(params, source.w, source.h);
      return validImageDimensions(source.w + ext.l + ext.r, source.h + ext.t + ext.b);
    }
    if (mode === "compose" || mode === "paint") return currentCompositorDocSize(params, mode);
    if (mode === "room_3d") {
      return outputDimensionsForRoom(params._sceneJson, resizeToPreset(params.resize_to));
    }
    // Inpaint and Face Swap stitch back onto the untouched source canvas, so
    // their "Resize to" preset never shows up in the final image size.
    if (mode === "controlnet") {
      return resizeToLongEdgeDimensions(source, resizeToPreset(params.resize_to), roundHalfEven);
    }
    return source;
  }
  function workingCanvasDimensions(mode = current?.mode) {
    return snapDimensions(unsnappedCanvasDimensions(mode), state.modes[mode]?.op_snap);
  }
  function sourceViewportDimensions(mode = current?.mode) {
    if (!mode) return null;
    const params = state.modes[mode] || {};
    if (mode === "t2i") return validImageDimensions(params.width, params.height);
    if (mode === "room_3d") return outputDimensionsForRoom(params._sceneJson, 0);
    if (mode === "compose") {
      return dimensionsFromImage(composeSlotImage(true))
        || validImageDimensions(params._compose_original_w, params._compose_original_h)
        || currentCompositorDocSize(params, mode);
    }
    if (mode === "paint") {
      const { sw, sh } = paintCanvasSourceDims(params);
      return { w: sw, h: sh };
    }
    return dimensionsFromImage(modeRt(mode).image);
  }
  function plannedOutputDimensions(mode = current?.mode, { includeResult = true } = {}) {
    if (!mode) return null;
    const mr = modeRt(mode);
    const params = state.modes[mode] || {};
    let size = workingCanvasDimensions(mode);
    if (mode === "paint") {
      const output = Number(readCompositorProject(params._compositorJson).cropOutputSize);
      if ([512, 768, 1024, 1536].includes(output)) {
        size = snapDimensions(resizeToLongEdgeDimensions(currentCompositorDocSize(params, mode), output, roundHalfEven), params.op_snap);
      }
    }
    if (mode === "upscale") {
      const input = resizeToLongEdgeDimensions(size, Number(params.input_downscale) || 512, roundHalfEven);
      size = resizeToLongEdgeDimensions(input, Number(params.final_resolution) || 4096, roundHalfEven);
    } else if (["t2i", "i2i", "controlnet", "room_3d", "paint"].includes(mode)) {
      // These workflows decode a FLUX.2 latent directly, without stitching back.
      size = snapDimensions(size, 16);
    }
    const actual = mr.resultDimensionsUrl === viewportResultUrl(mr) ? mr.resultDimensions : null;
    if (includeResult && mr.recentDetailOpen) return actual;
    if (includeResult && actual && (!size || params._lastResult?.plannedSize === formatImageDimensions(size))) return actual;
    return size;
  }
  function currentSnapCrop(mode = current?.mode) {
    return snapCrop(unsnappedCanvasDimensions(mode), state.modes[mode]?.op_snap);
  }
  function syncSnapPreviews() {
    const crop = currentSnapCrop();
    for (const element of [srcCanvas, maskCanvas, controlWorkImg]) applySnapPreview(element, crop);
    singleCompareRenderer?.draw();
  }
  function syncStageBadge() {
    syncSnapPreviews();
    const resultSize = formatImageDimensions(plannedOutputDimensions());
    syncResultSizeBadge(current ? viewportResultUrl(modeRt(current.mode)) : "", resultSize);
    syncCanvasOutline();
    const dimensions = workingCanvasDimensions() || plannedOutputDimensions();
    memoryGuidance.setContext(current?.mode || '', dimensions);
    const label = formatImageDimensions(sourceViewportDimensions());
    stageBadgeLabel.textContent = label || "—";
    stageBadge.title = label || "Image size is not known yet";
    if (pairedViewportMode()) syncControlSplitCaptions();
    syncTechnicalSourceBadge();
    if (current?.mode === "room_3d") {
      modeRt("room_3d").bridge?.handle?.editor?.updateOutputDimensionsBadge?.();
    }
  }
  function rememberResultDimensions(mode, url) {
    if (!mode || !url) return;
    const probe = new Image();
    probe.onload = () => {
      const mr = modeRt(mode);
      if (viewportResultUrl(mr) !== url) return;
      mr.resultDimensions = dimensionsFromImage(probe);
      mr.resultDimensionsUrl = url;
      if (current?.mode === mode) {
        syncStageBadge();
      }
    };
    probe.src = url;
  }
  function setStatus(kind, msg, errorContext = {}) {
    statusDot.className = "ro-status-dot" + (kind ? " " + kind : "");
    statusText.textContent = msg?.message || msg;
    if (kind === "err" && msg) renderErrorNotice(errorMessage, msg, {mode: current?.mode, ...errorContext}, getLanguage().language);
    else errorMessage.replaceChildren();
    errorNotice.hidden = kind !== "err" || !msg;
  }

  /* ---- remove sockets created by the retired external-loader override UI ---- */
  function removeLegacyExtInputs() {
    const gn = app.graph.getNodeById(node.id) || node;
    if (!gn) return;
    for (let i = (gn.inputs || []).length - 1; i >= 0; i--) {
      if (["model", "clip", "vae"].includes(gn.inputs[i].name)) gn.removeInput(i);
    }
    gn.setDirtyCanvas?.(true, true);
  }
  const panelRefreshers = [];

  /* ---- settings panel ---- */
  const { buildModelsSection, resolveBaseModels, resolveWorkflowLoras } = createModelSettings({
    api,
    onChange(manifest) {
      if (current?.mode === "controlnet") applyControlModelsToEditor(modeParams(state, "controlnet", manifest));
    },
    onCompositorChange: applyCompositorModelToEditor,
  });
  function applyCompositorModelToEditor(slot, value) {
    const editor = rt().bridge?.handle?.editor;
    if (!editor || !value) return;
    if (slot === "rmbg") {
      editor.bgModel = value;
      if (editor.bgModelSelect) editor.bgModelSelect.value = value;
    } else if (slot === "detect") {
      editor.segmentationModel = nativeSamName(value);
      if (editor.smartModelSelect) editor.smartModelSelect.value = value;
      editor.updateSmartControls?.();
    }
  }
  function applyControlModelsToEditor(params) {
    const editor = rt().bridge?.kind === "control_editor" ? rt().bridge.handle?.editor : null;
    if (!editor) return;
    if (params.control_pose_model) editor.poseEstimator = params.control_pose_model;
    if (params.control_depth_model) editor.depthModel = params.control_depth_model;
    if (params.control_depth_ckpt) editor.depthCkpt = params.control_depth_ckpt;
    if (params.control_rmbg_model) editor.rmbgModel = params.control_rmbg_model;
    editor.syncDepthModelUI?.();
    editor.invalidateDepth?.();
    editor.commitLayers?.();
    if (editor.imgFile) void (async () => {
      await editor.recompute?.();
      if (editor.layers?.depth?.v) await editor.toggleDepth?.(true);
    })();
  }
  const { render: buildSettings, dispose: disposeSettings } = createNodeSettings({
    body: sBody, header: sHead, api, memoryGuidance,
    getPreference: key => state[key],
    setPreference(key, value) {
      state[key] = value;
      persist();
    },
    onInfo() { settingsOv.classList.remove("show"); infoGuide.open(); },
    onLibraryImport() {
      if (!current) return;
      pbState().customActions = customActionsForMode(current.mode);
      rebuildActionChips();
      persist();
    },
    onError: message => setStatus("err", message),
  });

  function refreshSourcePills() { panelRefreshers.forEach((r) => { try { r(); } catch {} }); }

  /* ---- advanced generation controls ---- */
  let seedUI = null;
  function generationPickerControls(parent, get, set, showAdvanced) {
    const pickers = [];
    let seedInput = null;
    let refresh = () => {};
    const modeLabels = {
      randomize: "Random",
      fixed: "Fixed",
      increment: "Inc",
      decrement: "Dec",
    };
    const render = () => {
      if (seedInput) seedInput.value = state.seed;
      refresh();
    };

    if (showAdvanced) {
      const input = el("input", "ro-input"); input.type = "number";
      input.min = "0"; input.max = "4294967295"; input.step = "1";
      input.value = state.seed;
      input.addEventListener("change", () => {
        state.seed = Math.max(0, Math.min(0xffffffff, Math.trunc(Number(input.value) || 0)));
        persist(); render();
      });
      const seedEdit = el("label", "ro-format-seed-edit");
      seedEdit.dataset.settingHelp = "Seed value";
      seedEdit.append(el("span", null, { text: "Seed value" }), input);
      seedInput = input;
      pickers.push({
        label: "Seed",
        getValue: () => state.seedMode,
        formatValue: (value) => value === "randomize"
          ? modeLabels[value]
          : `${modeLabels[value] || modeLabels.fixed} / ${state.seed}`,
        options: [
          { value: "randomize", label: "Randomize", detail: "New each run" },
          { value: "fixed", label: "Fixed", detail: "Keep value" },
          { value: "increment", label: "Increment", detail: "+1 each job" },
          { value: "decrement", label: "Decrement", detail: "-1 each job" },
        ],
        onSelect: async (value) => { state.seedMode = value; persist(); },
        buildMenu: () => seedEdit,
      });
      pickers.push({
        label: "Metadata",
        getValue: () => !!get("save_metadata"),
        formatValue: (value) => value ? "On" : "Off",
        options: [
          { value: true, label: "On", detail: "Embed settings" },
          { value: false, label: "Off", detail: "Image only" },
        ],
        onSelect: async (value) => set("save_metadata", !!value),
      });
    }
    pickers.push({
      label: "Batch",
      getValue: () => Number(get("_queue_batch")) || 1,
      options: QUEUE_BATCH_OPTIONS.map((value) => ({ value, label: String(value), detail: "Jobs" })),
      onSelect: async (value) => set("_queue_batch", Number(value)),
    });

    refresh = buildPresetPickerRow(parent, pickers, "ro-format-pickers-up ro-generation-pickers");
    seedUI = showAdvanced ? { render } : null;
    render();
  }

  function workflowEditorControl(parent, mode, manifest) {
    const entry = REG.modes.find((candidate) => candidate.mode === mode);
    const button = el("button", "ro-btn ro-mode-workflow-open", { type: "button" });
    button.innerHTML = `${IC_FOLDER}<span>Open workflow</span>`;
    button.title = manifest?.workflow || entry?.workflow || "workflow.json";
    if (!entry?._ready) {
      button.classList.add("is-disabled");
      button.disabled = true;
      button.title = "This workflow is not available";
    } else {
      button.addEventListener("click", () => openBundledWorkflowEditor(mode, node));
    }
    const block = el("div", "ro-block ro-mode-workflow-block");
    block.appendChild(button);
    parent.appendChild(block);
  }

  function stepsControl(parent, get, set) {
    segRow(parent, "Steps", [
      { label: "1", value: 1 }, { label: "2", value: 2 }, { label: "3", value: 3 },
      { label: "4", value: 4 }, { label: "6", value: 6 }, { label: "8", value: 8 },
    ], () => Number(get("steps")) || 3, (value) => set("steps", value), 2);
  }

  /* ---- tabs + panels ---- */
  let current = null;
  let modeSelectionToken = 0;
  const EMBEDDED_EDITOR_MODES = new Set(["compose", "paint", "room_3d", "controlnet", "inpaint", "faceswap"]);
  const FULLSCREEN_EDITOR_DEFAULT_MODES = new Set(["compose", "room_3d"]);
  function embeddedEditorUsesFullscreen(params, mode = current?.mode) {
    if (mode === "controlnet") return false;
    // Compose starts at the same viewport bounds as the main node. Old saved
    // fullscreen defaults do not override this; an explicit toggle still can.
    if (mode === "compose" && !params?._composeViewportAligned) return false;
    if (params?._editorLayout === "fullscreen") return true;
    if (params?._editorLayout === "compact") return false;
    // Preserve the layout each editor used before the preference existed:
    // Compose and Room 3D opened fullscreen; Paint and ControlNet were compact.
    return FULLSCREEN_EDITOR_DEFAULT_MODES.has(mode);
  }
  function setEmbeddedEditorFullscreen(params, mode, enabled) {
    if (!params || !EMBEDDED_EDITOR_MODES.has(mode)) return;
    if (mode === "compose") params._composeViewportAligned = true;
    params._editorLayout = enabled ? "fullscreen" : "compact";
    persist();
    syncEmbeddedEditorLayout();
  }
  function syncEmbeddedEditorLayout() {
    const params = current ? modeParams(state, current.mode, current._manifest) : null;
    const editorOpen = !!current
      && EMBEDDED_EDITOR_MODES.has(current.mode)
      && params?._editorOpen === true;
    const editorFullscreen = editorOpen
      && embeddedEditorUsesFullscreen(params, current.mode);
    // The results panel is external to every embedded editor. CSS keeps it in
    // the work-row flow while Edit is open, preserving the user's persisted
    // open/collapsed preference and moving the complete editor left.
    root.classList.toggle("ro-editor-open", editorOpen);
    root.classList.toggle("ro-mask-editor-open", editorOpen && usesInpaintLayout(current.mode));
    root.classList.toggle("ro-compose-studio-open", editorOpen && ["compose", "paint"].includes(current.mode));
    root.classList.toggle("ro-control-studio-open", editorOpen && current.mode === "controlnet");
    root.classList.toggle("ro-room-studio-open", editorOpen && current.mode === "room_3d");
    // Every embedded editor changes the shell layout in place. The bridge stays
    // mounted, which preserves its scene, history, selection and pending work.
    root.classList.toggle("ro-editor-fullscreen", editorFullscreen);
    if (editorOpen) {
      rt().bridge?.handle?.editor?.setLayoutFullscreen?.(editorFullscreen);
    }
    queueViewportActionsSync();
  }
  function syncModeBadge(mode) {
    const entry = REG.modes.find((m) => m.mode === mode);
    const meta = modeMeta(mode);
    modeBadgeIcon.innerHTML = meta.icon;
    modeBadgeName.textContent = modeDisplayName(mode, entry);
    modeBadgeSub.textContent = meta.subtitle;
    modeBadge.title = meta.subtitle ? `${modeBadgeName.textContent} — ${meta.subtitle}` : modeBadgeName.textContent;
  }
  let railRegistry = null;
  function renderRail() {
    if (railRegistry === REG.modes && railModes.children.length === REG.modes.length) {
      for (const [index, button] of [...railModes.children].entries()) {
        button.classList.toggle("is-active", REG.modes[index].mode === state.tab);
      }
      syncModeBadge(state.tab);
      return;
    }
    railRegistry = REG.modes;
    railModes.innerHTML = "";
    if (!REG.modes.length) {
      railModes.appendChild(el("div", "ro-note", { text: "No workflows in Multinode/workflows/" }));
      syncModeBadge(state.tab);
      return;
    }
    REG.modes.forEach((m) => {
      const name = modeDisplayName(m.mode, m);
      const t = el("button", "ro-rail-btn" + (m._ready ? "" : " is-disabled"), {
        type: "button", html: studioModeIcon(m.mode), "aria-label": name,
      });
      const modeLabel = el("span", "ro-rail-mode-label", { text: ({ t2i: "T2I", i2i: "I2I" })[m.mode] || name });
      t.append(modeLabel);
      t.dataset.mode = m.mode;
      if (!m._ready) t.setAttribute('aria-description', 'workflow.json missing for this mode');
      t.classList.toggle("is-active", m.mode === state.tab);
      t.addEventListener("click", () => {
        if (current?.mode !== m.mode) void selectMode(m.mode);
      });
      railModes.appendChild(t);
    });
    syncModeBadge(state.tab);
  }
  async function selectMode(mode) {
    if (disposed) return;
    canvasResize.cancel();
    if (upscaleFolder.preparing) return;
    const selectionToken = ++modeSelectionToken;
    while (current && current.mode !== mode && modeRt().compositorImport) {
      await modeRt().compositorImport.done;
      if (selectionToken !== modeSelectionToken) return;
    }
    if (current && current.mode !== mode) {
      finishMaskRaster();
      if (painting) snapshotMask();
      painting = false; eraseMode = false; maskStrokeLast = null;
      const oldMode = current.mode;
      const oldParams = modeParams(state, oldMode, current._manifest);
      const activeBridge = rt().bridge;
      if (activeBridge?.handle?.save) {
        try {
          const restoring = activeBridge.handle.editor?.restorePromise;
          if (restoring) await restoring;
          if (!editorBridgePristine(activeBridge, compositorProjectFingerprint)) await saveEditorBridge(activeBridge);
        }
        catch (e) {
          if (rt().bridge === activeBridge) setStatus("err", `Save failed. Editor kept open; retry Save and close. ${e.message || e}`);
          return;
        }
      }
      if (selectionToken !== modeSelectionToken || current?.mode !== oldMode || rt().bridge !== activeBridge) return;
      oldParams._editorOpen = false;
      disposeBridge();
      persist();
    }
    if (selectionToken !== modeSelectionToken) return;
    if (current?.mode !== mode) setMainViewportFullscreen(false);
      state.tab = mode;
      current = REG.modes.find((m) => m.mode === mode) || null;
      if (current) current._missingNodeClasses = [];
      refreshGenerateState();
    activateFirstModeAction(mode);
    persist();
    renderRail();
    panelRefreshers.length = 0;
    closePresetPicker();
    sideScroll.innerHTML = "";
    root.querySelector(".ro-workflow-notice")?.remove();
    syncStageBadge();
    rebuildPresets(mode);
    applyCompiled();
    if (!current) return;
    recentScroll.scrollTop = 0;
    renderRecentPanel(mode);
    void loadRecentResults(mode);
    if (!current._ready) {
      sideScroll.appendChild(el("div", "ro-note", { html: `Mode <b>${current.label}</b> is scaffolded but has no <code>workflow.json</code> yet. Add it + manifest, then refresh the page.` }));
      return;
    }
    let data;
    try { data = await REG.loadWorkflow(mode); }
    catch (e) { sideScroll.appendChild(el("div", "ro-note", { text: "Failed to load workflow: " + e.message })); return; }
    // A slower workflow fetch must never repaint a newer active tab.
    if (selectionToken !== modeSelectionToken || !current || current.mode !== mode) return;
    if (current) {
      current._manifest = data.manifest;
      current._missingNodeClasses = data.missingNodeClasses;
    }
    refreshGenerateState();
    if (data.missingNodeClasses.length) {
      sideScroll.appendChild(el("div", "ro-note", {
        text: `Install or update the RMS node pack and restart ComfyUI. Missing workflow nodes: ${data.missingNodeClasses.join(", ")}`,
      }));
    }
    try {
      buildPanel(sideScroll, mode, data.manifest);
    } catch (e) {
      console.error("[Multinode] panel build failed:", e);
      sideScroll.innerHTML = "";
      sideScroll.appendChild(el("div", "ro-note", { text: "Panel failed to build: " + (e.message || e) }));
    }
    setupStage(data.manifest);
  }
  let refreshMaskBrushControls = () => {};
  // Every caller builds into sideScroll, which the prompt block has to follow.
  function buildPanel(parent, mode, manifest) {
    maskEditorUploads.replaceChildren();
    if (["inpaint", "faceswap"].includes(mode)) maskEditorUploads.append(createEditorUploads(mode));
    // Build controls off-document: initial values and model options must not
    // repeatedly invalidate the visible shell while the panel is incomplete.
    const pendingPanel = el("div");
    buildModePanel(pendingPanel, mode, manifest);
    parent.append(...pendingPanel.childNodes);
    if (parent === sideScroll) {
      const content = el("div", "ro-mode-settings-content");
      for (const child of Array.from(parent.children)) {
        if (!child.classList.contains("ro-uploads")) content.appendChild(child);
      }
      parent.appendChild(content);
      forgeLayout.mount(content, mode);
      root.querySelector(".ro-workflow-notice")?.remove();
      const warning = REG.workflows[mode]?.workflowStatus === "unreadable" ? WORKFLOW_NOTICE.unreadable : "";
      if (warning) {
        const notice = el("button", "ro-workflow-notice", { type: "button", text: warning });
        notice.addEventListener("click", () => openBundledWorkflowEditor(mode, node));
        root.querySelector(".ro-forge-settings")?.prepend(notice);
      }
      if (mode === "upscale") syncUpscaleFolder();
      forgeClearMask.hidden = !usesInpaintLayout(mode) || !modeParams(state, mode)._editorOpen;

      mountSidePrompt();
      syncModeSettingsVisibility();
    }
  }
  function buildMaskAdjustmentControls(parent, mode, get, set) {
    const expandKey = mode === "faceswap" ? "face_mask_expand" : "inpaint_mask_expand";
    for (const [label, key] of [["Mask expand", expandKey], ["Mask blend", "mask_blend"]]) {
      sliderRow(parent, label, () => get(key), value => {
        set(key, Math.round(value));
        syncMaskPreview();
      }, 0, 64, 1, value => value + "px");
      const block = parent.lastElementChild;
      block.classList.add("ro-face-mask-control");
      const preview = () => {
        root.classList.toggle("ro-face-mask-adjusting", current?.mode === mode && !!root.querySelector(".ro-face-mask-control:is(:hover,:focus-within)"));
        queueViewportActionsSync();
      };
      for (const event of ["pointerenter", "pointerleave", "focusin", "focusout"]) block.addEventListener(event, preview);
    }
  }
  function buildModePanel(parent, mode, manifest) {
    canvasResizeTarget = null;
    const p = modeParams(state, mode, manifest);
    const set = (k, v) => {
      const changed = p[k] !== v;
      p[k] = v;
      if (mode !== "upscale" && SHARED_BASE_MODEL_KEYS.includes(k)) sharedBaseModels(state)[k] = v;
      if (k === "op_snap" && changed) clearModeResult(mode, { retainComparison: false });
      persist(); syncStageBadge();
      if (k === "op_snap" && changed && current?.mode === mode && !p._editorOpen) setupStage(manifest);
    };
    const get = (k) => p[k];
    if (!["t2i", "compose", "paint", "outpaint"].includes(mode)) buildSnapBlock(parent, get, set);
    if (mode === "t2i") {
      buildModelsSection(parent, manifest, get, set);
      buildT2iSizeControls(parent, get, set, { showSnap: true });
      stepsControl(parent, get, set);
    } else if (mode === "inpaint") {
      // two upload slots: source + reference
      const uploads = el("div", "ro-uploads");
      uploads.appendChild(makeSlot("Source", () => modeRt().image, (file, context) => loadSourceImage(file, { mode: context.mode }), () => clearSourceImage()));
      uploads.appendChild(makeSlot("Reference", () => modeRt().refImage, (file, context) => loadReferenceImage(file, set, { mode: context.mode }), () => clearReferenceImage()));
      parent.appendChild(uploads);
      buildModelsSection(parent, manifest, get, set);
      maskEditorBrush.replaceChildren();
      const brushBlock = maskEditorBrush;
      const refreshBrushSize = sliderRow(brushBlock, "Brush size", () => get("brush") || 40, (v) => { set("brush", Math.round(v)); flashBrush(); }, 4, 220, 1, (v) => v + "px");
      const refreshBrushSoftness = sliderRow(brushBlock, "Brush softness", () => get("brush_softness") ?? 0, (v) => { set("brush_softness", Math.round(v)); flashBrush(); }, 0, 100, 1, (v) => v + "%");
      refreshMaskBrushControls = () => { refreshBrushSize(); refreshBrushSoftness(); };
      for (const [index, icon] of ['circle', 'drop'].entries()) {
        const block = brushBlock.children[index], label = block.querySelector('.ro-label');
        block.classList.add('ro-mask-editor-slider');
        block.title = label.firstElementChild.textContent;
        const glyph = el('span', 'ro-editor-slider-label', { text: index === 0 ? 'Size' : 'Soft' });
        block.replaceChildren(glyph, block.querySelector('input'), label.querySelector('.v'));
      }
      buildMaskAdjustmentControls(parent, mode, get, set);
      segRow(parent, "Context area", [1, 1.5, 2, 2.5, 3, 3.5, 4, 10].map(value => ({ label: value === 10 ? "Max" : String(value), value })),
        () => get("context_area"), value => set("context_area", value), 4);
      segRow(parent, RESIZE_TO_LABEL.sampler, RESIZE_TO_PRESETS.map((value) => ({ label: String(value), value })),
        () => resizeToPreset(get("resize_to")), value => set("resize_to", Number(value) || 0),
        4, { allowEmpty: true, emptyValue: 0, emptyLabel: "Original" });
      stepsControl(parent, get, set);
    } else if (mode === "i2i") {
      const uploads = el("div", "ro-uploads");
      uploads.appendChild(makeSlot("Source", () => modeRt().image, (file, context) => loadSourceImage(file, { mode: context.mode }), () => clearSourceImage()));
      uploads.appendChild(makeSlot("Reference", () => modeRt().refImage, (file, context) => loadReferenceImage(file, set, { mode: context.mode }), () => clearReferenceImage()));
      parent.appendChild(uploads);
      buildModelsSection(parent, manifest, get, set);
      segRow(
        parent,
        RESIZE_TO_LABEL.output,
        RESIZE_TO_PRESETS.map((value) => ({ label: String(value), value })),
        () => resizeToPreset(get("resize_to")),
        (v) => set("resize_to", Number(v) || 0),
        4,
        { allowEmpty: true, emptyValue: 0, emptyLabel: "Original" },
      );
      stepsControl(parent, get, set);
    } else if (mode === "compose" || mode === "paint") {
      const isPaint = mode === "paint";
      const params = modeParams(state, mode, manifest);
      let mediaRow = null, clearBtn = null, showMaskBtn = null;
      if (!isPaint) {
        const uploads = el("div", "ro-uploads");
        uploads.appendChild(makeSlot("Context", () => composeSlotImage(true), (file, context) => importComposeSlot(file, true, context.replaceSlot), () => removeComposeSlot(true)));
        uploads.appendChild(makeSlot("Reference layer", () => composeSlotImage(false), (file, context) => importComposeSlot(file, false, context.replaceSlot), () => removeComposeSlot(false)));
        parent.appendChild(uploads);
        mediaRow = el("div"); mediaRow.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:var(--control-gap);margin-bottom:var(--control-gap);";
        clearBtn = el("div", "ro-btn", { text: "Clear" });
        showMaskBtn = el("div", "ro-btn", { text: "Show mask" });
        [clearBtn, showMaskBtn].forEach((btn) => {
          btn.style.cssText = "min-height:42px;font-weight:700;display:flex;align-items:center;justify-content:center;";
        });
        clearBtn.classList.add("ro-compose-clear-trigger");
        clearBtn.setAttribute("aria-expanded", "false");
        const confirm = el("div", "ro-room-clear-confirm ro-compose-clear-confirm", { role: "dialog", "aria-label": "Очистить композицию?" });
        confirm.hidden = true;
        const choices = el("div", "ro-seg");
        const yes = el("button", "ro-chip", { type: "button", text: "Да" });
        const no = el("button", "ro-chip is-active", { type: "button", text: "Нет" });
        choices.append(yes, no);
        confirm.append(el("div", "ro-label", { text: "Действительно очистить композицию?" }), choices);
        clearBtn.append(confirm);
        const closeConfirm = () => { confirm.hidden = true; clearBtn.setAttribute("aria-expanded", "false"); };
        clearBtn.addEventListener("click", () => {
          confirm.hidden = !confirm.hidden;
          clearBtn.setAttribute("aria-expanded", String(!confirm.hidden));
          if (!confirm.hidden) no.focus();
        });
        confirm.addEventListener("click", event => event.stopPropagation());
        confirm.addEventListener("keydown", event => {
          if (event.key === "Escape") { event.stopPropagation(); closeConfirm(); }
        });
        no.addEventListener("click", closeConfirm);
        yes.addEventListener("click", async () => {
          closeConfirm();
          if (current?.mode !== mode || running || clearingMode || upscaleFolder.preparing) return;
          clearingMode = true;
          syncViewportActions();
          try {
            await clearCurrentModeContent();
          } catch (error) {
            setStatus("err", "Clear failed: " + (error.message || error));
          } finally {
            clearingMode = false;
            syncViewportActions();
          }
        });
        mediaRow.appendChild(clearBtn); parent.appendChild(mediaRow);
      }

      const openEditor = el("button", "ro-btn ro-editor-action", { type: "button", text: "Open Edit" });
      openEditor.style.cssText = isPaint
        ? "min-height:42px;font-weight:700;display:flex;align-items:center;justify-content:center;"
        : "min-height:42px;font-weight:700;display:flex;align-items:center;justify-content:center;";
      if (showMaskBtn) {
        showMaskBtn.addEventListener("click", () => {
          if (params._editorOpen) return;
          params._show_mask_preview = !params._show_mask_preview;
          showMaskBtn.classList.toggle("is-active", !!params._show_mask_preview);
          persist();
          if (!params._show_mask_preview) refreshComposeMaskPreview(manifest);
          setupStage(manifest);
        });
      }
      const refreshEditorButton = () => {
        openEditor.disabled = !!modeRt(mode).compositorImport;
        openEditor.textContent = params._editorOpen ? "Save & close" : "Open Edit";
        openEditor.title = `${params._editorOpen ? "Save & close" : "Open Edit"} (E)`;
        openEditor.classList.toggle("is-active", !!params._editorOpen);
        openEditor.classList.toggle("ro-editor-open-pulse", !params._editorOpen);
        openEditor.classList.toggle("ro-editor-save-exit", !!params._editorOpen);
        if (clearBtn) {
          clearBtn.classList.remove("is-disabled");
          if (showMaskBtn) {
            showMaskBtn.classList.toggle("is-disabled", !!params._editorOpen);
            showMaskBtn.classList.toggle("is-active", !params._editorOpen && !!params._show_mask_preview);
          }
        }
        refreshGenerateState();
      };
      panelRefreshers.push(refreshEditorButton);
      openEditor._toggleEditor = async () => {
        while (modeRt(mode).compositorImport) await modeRt(mode).compositorImport.done;
        if (current?.mode !== mode) return;
        if (params._editorOpen) {
          await closeCompositorEditor();
          return;
        }
        if (!isPaint) {
          params._show_mask_preview = false;
          refreshComposeMaskPreview(manifest);
        }
        params._editorOpen = true;
        persist(); refreshEditorButton();
        await mountBridge("compositor", manifest, params, {
          mode,
          startMode: isPaint ? "paint" : null,
          editorMode: mode,
          projectJson: params._compositorJson || "{}",
        });
        refreshEditorButton();
        // Compose owns its Save / Close control inside the Layers panel; it
        // remains outside the layer stack, so it stays pinned at the top.
        showSaveOverlay(!!params._editorOpen);
      };
      openEditor.addEventListener("click", () => openEditor._toggleEditor());
      if (isPaint) {
        const paintEditorRow = el("div");
        paintEditorRow.style.display = "none";
        paintEditorRow.hidden = true;
        paintEditorRow.append(openEditor);
        parent.appendChild(paintEditorRow);
      } else if (showMaskBtn && mediaRow) {
        mediaRow.prepend(openEditor);
        mediaRow.insertBefore(showMaskBtn, clearBtn);
      } else {
        parent.appendChild(openEditor);
      }

      buildModelsSection(parent, manifest, get, set);
      if (!isPaint) {
        buildComposeRatioControls(parent, params, manifest, get, set, { showSnap: true });
      }

      if (isPaint) {
        buildOutpaintControls(parent, get, set, {
          sourceDims: () => paintCanvasSourceDims(params),
          onGeometry: (next, geometry) => applyPaintCanvasGeometry(params, next, geometry),
          sizePicker: paintSizePresetPicker(params, get),
          compactOutpaint: true,
          hideSnap: false,
        });
      }
      if (!isPaint) {
        segRow(parent, "Context area", [1, 1.5, 2, 2.5, 3, 3.5, 4, 10].map(value => ({ label: value === 10 ? "Max" : String(value), value })),
          () => get("context_area"), value => set("context_area", value), 4);
        if (!resizeToPreset(params.resize_to)) {
          params.resize_to = manifest.defaults?.resize_to ?? 1024;
        }
        segRow(
          parent,
          RESIZE_TO_LABEL.sampler,
          RESIZE_TO_PRESETS.map((value) => ({ label: String(value), value })),
          () => resizeToPreset(get("resize_to")),
          (v) => { set("resize_to", Number(v) || 0); clearModeResult("compose"); },
          4,
        );
      }
      stepsControl(parent, get, set);
      refreshEditorButton();
    } else if (mode === "faceswap") {
      const uploads = el("div", "ro-uploads");
      uploads.appendChild(makeSlot("Source", () => modeRt().image, (file, context) => loadSourceImage(file, { mode: context.mode }), () => clearSourceImage()));
      uploads.appendChild(makeSlot("Reference", () => modeRt().refImage, (file, context) => loadReferenceImage(file, set, { mode: context.mode }), () => clearReferenceImage()));
      parent.appendChild(uploads);
      let faceSettingsTimer, finishFaceSettings;
      const setFaceSetting = (key, value) => {
        set(key, value);
        if (!["face_detector", "face_detail_detector"].includes(key)) return;
        clearTimeout(faceSettingsTimer);
        finishFaceSettings?.();
        finishFaceSettings = beginImagePreparation("faceswap");
        faceSettingsTimer = setTimeout(() => {
          const finish = finishFaceSettings;
          finishFaceSettings = null;
          prepareFaceMask().catch(error => {
            if (current?.mode === "faceswap") setStatus("err", error.message || String(error));
          }).finally(finish);
        }, 250);
      };
      buildModelsSection(parent, manifest, get, setFaceSetting);
      buildMaskAdjustmentControls(parent, mode, get, set);
      maskEditorBrush.replaceChildren();
      const brushBlock = maskEditorBrush;
      const refreshBrushSize = sliderRow(brushBlock, "Brush size", () => get("brush") || 40, (v) => { set("brush", Math.round(v)); flashBrush(); }, 4, 220, 1, (v) => v + "px");
      const refreshBrushSoftness = sliderRow(brushBlock, "Brush softness", () => get("brush_softness") ?? 0, (v) => { set("brush_softness", Math.round(v)); flashBrush(); }, 0, 100, 1, (v) => v + "%");
      refreshMaskBrushControls = () => { refreshBrushSize(); refreshBrushSoftness(); };
      for (const [index, icon] of ['circle', 'drop'].entries()) {
        const block = brushBlock.children[index], label = block.querySelector('.ro-label');
        block.classList.add('ro-mask-editor-slider');
        block.title = label.firstElementChild.textContent;
        const glyph = el('span', 'ro-editor-slider-label', { text: index === 0 ? 'Size' : 'Soft' });
        block.replaceChildren(glyph, block.querySelector('input'), label.querySelector('.v'));
      }
      segRow(parent, "Context area", [1, 1.5, 2, 2.5, 3, 3.5, 4, 10].map(value => ({ label: value === 10 ? "Max" : String(value), value })),
          () => get("context_area"), value => set("context_area", value), 4);
      // Face Swap feeds this straight into the crop node's output size, which
      // rejects 0 — so an unknown stored value falls back to the manifest
      // default instead of leaving the control blank.
      if (!resizeToPreset(p.resize_to)) {
        p.resize_to = manifest.defaults?.resize_to ?? 1024;
      }
      segRow(
        parent,
        RESIZE_TO_LABEL.sampler,
        RESIZE_TO_PRESETS.map((value) => ({ label: String(value), value })),
        () => resizeToPreset(get("resize_to")),
        (v) => set("resize_to", Number(v) || 0),
        4,
      );
      stepsControl(parent, get, set);
    } else if (mode === "controlnet") {
      // The editor owns image (pose/depth); refImage supplies the subject appearance.
      const uploads = el("div", "ro-uploads");
      uploads.appendChild(makeSlot("Source", () => modeRt().refImage, (file, context) => loadReferenceImage(file, set, { mode: context.mode }), () => clearReferenceImage()));
      uploads.appendChild(makeSlot("Reference Pose", () => modeRt().image, (file, context) => loadSourceImage(file, { mode: context.mode }), () => clearSourceImage()));
      parent.appendChild(uploads);
      const openEditor = el("button", "ro-btn ro-editor-action", { type: "button", text: "Open Edit" });
      openEditor.style.cssText = "min-height:42px;font-weight:700;display:flex;align-items:center;justify-content:center;";
      const clearControlBtn = el("div", "ro-btn", { text: "Clear" });
      clearControlBtn.style.cssText = "min-height:42px;font-weight:700;display:flex;align-items:center;justify-content:center;";
      const refreshEditorButton = () => {
        openEditor.textContent = p._editorOpen ? "Save & close" : "Open";
        openEditor.title = `${p._editorOpen ? "Save & close" : "Open Edit"} (E)`;
        openEditor.classList.toggle("is-active", !!p._editorOpen);
        openEditor.classList.toggle("ro-editor-open-pulse", !p._editorOpen);
        openEditor.classList.toggle("ro-editor-save-exit", !!p._editorOpen);
        refreshGenerateState();
      };
      panelRefreshers.push(refreshEditorButton);
      openEditor.addEventListener("click", async () => {
        if (p._editorOpen) { await closeControlEditor(); return; }
        if (!modeRt("controlnet").image) { setStatus("err", "upload a pose reference first"); return; }
        p._editorOpen = true; persist(); refreshEditorButton();
        await mountBridge("control_editor", manifest, p, { mode: "controlnet" });
        refreshEditorButton();
        showSaveOverlay(false);
      });
      clearControlBtn.addEventListener("click", () => {
        if (p._editorOpen) {
          p._editorOpen = false;
          disposeBridge();
          showSaveOverlay(false);
        }
        clearSourceImage();
        clearReferenceImage();
        refreshEditorButton();
      });
      const controlEditorRow = el("div");
      controlEditorRow.style.cssText = "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--control-gap);margin-bottom:var(--control-gap);";
      for (const [title, button] of [["Open Edit", openEditor], ["Clear all images", clearControlBtn]]) {
        const field = el("div", "ro-control-action-field");
        if (button !== openEditor) field.append(el("div", "ro-label", { text:title }));
        field.append(button);
        controlEditorRow.append(field);
      }
      controlEditorRow.classList.add("ro-control-editor-actions");
      parent.appendChild(controlEditorRow);
      const modeSwitch = el("div", "ro-control-mode-switch", { role: "group", "aria-label": "ControlNet" });
      for (const [mode, icon, label] of [["skeleton", "person-arms-spread", "Rig"], ["depth", "stack", "Depth"]]) {
        const button = el("button", "ro-control-mode-button", { type: "button", "aria-label": label });
        button.dataset.controlMode = mode;
        button.innerHTML = `${phosphorIcon(icon, 16)}<span>${label}</span>`;
        button.addEventListener("click", async () => {
          if (button.disabled || button.getAttribute("aria-pressed") === "true") return;
          clearModeResult("controlnet");
          try {
            await prepareControlImage(null, p, mode);
            if (current?.mode === "controlnet" && !p._editorOpen) setupStage(manifest);
          } catch (error) { setStatus("err", `ControlNet: ${error.message || error}`); }
        });
        modeSwitch.append(button);
      }
      parent.append(modeSwitch);
      const refreshControlMode = () => {
        let settings;
        try { settings = JSON.parse(p.control_layers_json || "{}"); } catch { settings = {}; }
        for (const button of modeSwitch.children) {
          const selected = button.dataset.controlMode === (settings.depth?.v ? "depth" : "skeleton");
          button.classList.toggle("is-active", selected);
          button.setAttribute("aria-pressed", String(selected));
          button.disabled = !!modeRt("controlnet").controlPreparation;
        }
      };
      modeRt("controlnet").refreshControlMode = refreshControlMode;
      refreshControlMode();
      buildModelsSection(parent, manifest, get, set);
      segRow(
        parent,
        RESIZE_TO_LABEL.output,
        RESIZE_TO_PRESETS.map((value) => ({ label: String(value), value })),
        () => resizeToPreset(get("resize_to")),
        (v) => { set("resize_to", Number(v) || 0); clearModeResult("controlnet"); },
        4,
        { allowEmpty: true, emptyValue: 0, emptyLabel: "Original" },
      );
      stepsControl(parent, get, set);
      refreshEditorButton();
    } else if (mode === "outpaint") {
      const uploads = el("div", "ro-uploads");
      const outpaintSizeSlot = makeOutpaintSizeSlot();
      uploads.appendChild(makeSlot("Source", () => modeRt().image, (file, context) => loadSourceImage(file, { mode: context.mode }), () => clearSourceImage()));
      uploads.appendChild(outpaintSizeSlot.wrap);
      parent.appendChild(uploads);
      buildModelsSection(parent, manifest, get, set, REG.workflows[mode]?.workflow);
      buildOutpaintControls(parent, get, set, {
        hideSnap: false,
        previewSlot: outpaintSizeSlot.slot,
        sizeLabel: outpaintSizeSlot.sizeCap,
        compactOutpaint: true,
        ratios: [
          ["original", "none"],
          ["1:1", "1x1"],
          ["4:3", "4x3"],
          ["3:4", "3x4"],
          ["16:9", "16x9"],
          ["9:16", "9x16"],
          ["3:2", "3x2"],
        ],
      });
      sliderRow(parent, "Feather", () => get("feather"), (v) => set("feather", Math.round(v)), 0, 256, 1, (v) => v + "px");
      stepsControl(parent, get, set);
    } else if (mode === "upscale") {
      const uploads = el("div", "ro-uploads ro-upscale-uploads");
      uploads.appendChild(makeSlot("Source", () => modeRt().image, (file, context) => loadSourceImage(file, { mode: context.mode }), () => clearSourceImage()));
      parent.appendChild(uploads);
      const folderPanel = el("div", "ro-upscale-folder");
      const folderPicker = el("input");
      folderPicker.type = "file"; folderPicker.multiple = true;
      folderPicker.setAttribute("webkitdirectory", ""); folderPicker.hidden = true;
      const folderButton = el("button", "ro-btn ro-upscale-folder-pick", {type:"button"});
      folderButton.innerHTML = studioIcon("folder-open-filled");
      folderButton.append(el("span", "", {text:"Choose folder"}));
      const folderStatus = el("div", "ro-upscale-folder-status", {"aria-live":"polite"});
      const folderTiming = el("div", "ro-upscale-folder-timing"); folderTiming.hidden = true;
      folderTiming.append(el("span", "ro-upscale-folder-remaining"), el("span", "ro-upscale-folder-progress", {
        role: "progressbar", "aria-label": "Current step", "aria-valuemin": "0", "aria-valuemax": "100",
      }));
      const folderOptions = el("div", "ro-upscale-folder-options");
      for (const [key, text] of [["source_folder", "Source folder"], ["keep_name", "Keep name"]]) {
        const toggle = el("button", "ro-upscale-folder-option", {type:"button", role:"switch", "aria-label":text, "data-option":key});
        toggle.append(el("span", "", {text}), el("span", "ro-studio-switch-track"));
        toggle.setAttribute("aria-checked", String(state.upscaleOutput?.[key] === true));
        toggle.addEventListener("click", () => {
          if (toggle.disabled || running || upscaleFolder.active) return;
          state.upscaleOutput = {...state.upscaleOutput, [key]:state.upscaleOutput?.[key] !== true};
          toggle.setAttribute("aria-checked", String(state.upscaleOutput[key])); persist();
        });
        folderOptions.append(toggle);
      }
      folderButton.addEventListener("click", async () => {
        if (running || upscaleFolder.active || folderButton.disabled) return;
        upscaleFolder.selecting = true;
        syncUpscaleFolder();
        try {
          const response = await api.fetchApi('/multinode/upscale-source-folder', {method:'POST'});
          if (response.status === 501) {
            folderPicker.value = ""; folderPicker.click(); return;
          }
          if (response.status === 404) throw Error('Restart ComfyUI to enable source-folder selection');
          const data = await response.json();
          if (!response.ok) throw Error(data.error || 'Cannot choose folder');
          if (!data.cancelled) {
            upscaleFolder.select(data.files);
            if (!upscaleFolder.files.length) setStatus("err", "No supported images in this folder");
          }
        } catch (error) { setStatus("err", error.message); }
        finally { upscaleFolder.selecting = false; syncUpscaleFolder(); }
      });
      folderPicker.addEventListener("change", () => {
        if (running || upscaleFolder.active || !folderPicker.files.length) return;
        upscaleFolder.select(folderPicker.files);
        if (!upscaleFolder.files.length) setStatus("err", "No supported images in this folder");
      });
      folderPanel.append(folderPicker, folderButton, folderOptions, folderStatus, folderTiming);
      uploads.append(folderPanel);
      syncUpscaleFolder();
      buildModelsSection(parent, manifest, get, set);
      segRow(parent, RESIZE_TO_LABEL.input, [
        { label: "512", value: "512" }, { label: "768", value: "768" },
        { label: "1024", value: "1024" }, { label: "1536", value: "1536" },
      ], () => String(get("input_downscale") || "512"), (v) => set("input_downscale", v), 4);
      segRow(parent, RESIZE_TO_LABEL.output,
        UPSCALE_OUTPUT_PRESETS.map(value => ({
          label: `${value / 1024}K (${value})${value >= 6144 ? ' · Experimental' : ''}`,
          value,
        })),
        () => Number(get("final_resolution")), value => set("final_resolution", value), 4);
    } else if (mode === "room_3d") {
      const params = modeParams(state, mode, manifest);
      const openEditor = el("button", "ro-btn ro-editor-action", { type: "button", text: "Open Edit" });
      openEditor.style.cssText = "min-height:42px;font-weight:700;display:flex;align-items:center;justify-content:center;";
      const refreshEditorButton = () => {
        openEditor.textContent = params._editorOpen ? "Save & close" : "Open";
        openEditor.title = `${params._editorOpen ? "Save & close" : "Open Edit"} (E)`;
        openEditor.classList.toggle("is-active", !!params._editorOpen);
        openEditor.classList.toggle("ro-editor-open-pulse", !params._editorOpen);
        openEditor.classList.toggle("ro-editor-save-exit", !!params._editorOpen);
        refreshGenerateState();
      };
      panelRefreshers.push(refreshEditorButton);
      openEditor.addEventListener("click", async () => {
        if (params._editorOpen) {
          await closeRoomPlannerEditor();
          return;
        }
        params._editorOpen = true;
        persist();
        refreshEditorButton();
        await mountBridge("room_planner", manifest, params);
        refreshEditorButton();
        showSaveOverlay(!!params._editorOpen);
      });
      const roomEditorRow = el("div", "ro-room-editor-actions ro-control-editor-actions");
      roomEditorRow.append(openEditor);
      parent.appendChild(roomEditorRow);
      buildRoomProjectControls(parent, params, manifest);
      buildModelsSection(parent, manifest, get, set);
      segRow(
        parent,
        RESIZE_TO_LABEL.output,
        RESIZE_TO_PRESETS.map((value) => ({ label: String(value), value })),
        () => resizeToPreset(get("resize_to")),
        (v) => { set("resize_to", Number(v) || 0); clearModeResult("room_3d"); },
        4,
        { allowEmpty: true, emptyValue: 0, emptyLabel: "Original" },
      );
      stepsControl(parent, get, set);
      refreshEditorButton();
    } else {
      parent.appendChild(el("div", "ro-note", { html: `Panel for <b>${manifest.label || mode}</b> isn't built in the pilot yet, but the pipeline still runs from its manifest mapping.` }));
    }
    // Generation controls stay together at the bottom of the panel.
    const spacer = el("div"); spacer.style.flex = "1"; spacer.style.minHeight = "12px"; parent.appendChild(spacer);
    parent.appendChild(el("div", "ro-label ro-advanced-options-label", { html: "<span>Advanced options</span>" }));
    generationPickerControls(parent, get, set, true);
    workflowEditorControl(parent, mode, manifest);
  }

  function syncSamplerPreviewStage() {
    const key = current?.mode;
    // SeedVR2 does not provide a meaningful sampler frame. Keep its stage
    // clean and show the shared progress overlay instead.
    const active = !!key && key !== "upscale" && !!running && pending.mode === key;
    const previewUrl = active ? (modeRt(key).samplerPreviewUrl || "") : "";
    liveSampler.classList.toggle("show", active);
    root.classList.toggle("ro-sampler-visible", active);
    if (!active) {
      liveSamplerLoadToken += 1;
      liveSamplerPendingUrl = "";
      liveSamplerImg.removeAttribute("src");
      liveSampler.classList.remove("has-image");
      return;
    }
    if (previewUrl) {
      const displayedUrl = liveSamplerImg.getAttribute("src") || "";
      if (displayedUrl !== previewUrl && liveSamplerPendingUrl !== previewUrl) {
        const loadToken = ++liveSamplerLoadToken;
        liveSamplerPendingUrl = previewUrl;
        const probe = new Image();
        probe.onload = () => {
          if (loadToken !== liveSamplerLoadToken || liveSamplerPendingUrl !== previewUrl) return;
          if (!running || pending.mode !== key || modeRt(key).samplerPreviewUrl !== previewUrl) return;
          liveSamplerPendingUrl = "";
          liveSamplerImg.src = previewUrl;
          liveSampler.classList.add("has-image");
        };
        probe.onerror = () => {
          if (loadToken === liveSamplerLoadToken && liveSamplerPendingUrl === previewUrl) liveSamplerPendingUrl = "";
        };
        probe.src = previewUrl;
      }
    } else {
      liveSamplerLoadToken += 1;
      liveSamplerPendingUrl = "";
      liveSampler.classList.remove("has-image");
      liveSamplerImg.removeAttribute("src");
    }
  }
  function clearSamplerPreview(key = modeKey()) {
    const mr = modeRt(key);
    if (mr.samplerPreviewUrl) URL.revokeObjectURL(mr.samplerPreviewUrl);
    mr.samplerPreviewUrl = "";
    syncSamplerPreviewStage();
  }
  function clearAllSamplerPreviews() {
    const byMode = rt().byMode || {};
    Object.keys(byMode).forEach((key) => clearSamplerPreview(key));
  }
  function setSamplerPreviewBlob(blob, key = modeKey()) {
    if (!(blob instanceof Blob)) return;
    const mr = modeRt(key);
    if (mr.samplerPreviewUrl) URL.revokeObjectURL(mr.samplerPreviewUrl);
    mr.samplerPreviewUrl = URL.createObjectURL(blob);
    syncSamplerPreviewStage();
  }

  function imageFileFromDrop(event) {
    const files = Array.from(event?.dataTransfer?.files || []);
    return files.find((file) => file && String(file.type || "").startsWith("image/")) || null;
  }
  const droppedImageTypes = new Set(["input", "output", "temp"]);
  function droppedImageName(value) {
    const name = String(value || "").trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (!name || name.includes("..") || name.includes(":")) return "";
    return /\.(?:png|jpe?g|webp)$/i.test(name) ? name : "";
  }
  function droppedImageViewUrl(filename, type = "output", subfolder = "") {
    let name = droppedImageName(filename);
    if (!name) return "";
    const parts = name.split("/").filter(Boolean);
    const leadingType = String(parts[0] || "").toLowerCase();
    let sourceType = String(type || "output").toLowerCase();
    if (droppedImageTypes.has(leadingType)) {
      sourceType = leadingType;
      parts.shift();
    }
    if (!droppedImageTypes.has(sourceType)) sourceType = "output";
    name = parts.pop();
    let folder = String(subfolder || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (!folder && parts.length) folder = parts.join("/");
    if (folder.includes("..") || folder.includes(":")) return "";
    return api.apiURL(`/view?filename=${encodeURIComponent(name)}&type=${encodeURIComponent(sourceType)}&subfolder=${encodeURIComponent(folder)}`);
  }
  function localDroppedImageUrl(value) {
    const raw = String(value || "").trim();
    if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) return "";
    try {
      const url = new URL(raw, location.href);
      if (url.origin !== location.origin) return "";
      if (url.pathname !== "/view" && !url.pathname.startsWith("/api/assets/")) return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }
  function droppedImageFilename(url) {
    try {
      const parsed = new URL(url, location.href);
      return droppedImageName(parsed.searchParams.get("filename")) || "comfy_asset.png";
    } catch (_) {
      return "comfy_asset.png";
    }
  }
  function droppedImageReference(payload, depth = 0) {
    if (depth > 3 || payload == null) return null;
    if (typeof payload === "string") {
      const value = payload.trim();
      if (!value) return null;
      if ((value.startsWith("{") || value.startsWith("["))) {
        try { return droppedImageReference(JSON.parse(value), depth + 1); } catch (_) { /* fall through */ }
      }
      const localUrl = localDroppedImageUrl(value);
      if (localUrl) return { url: localUrl, filename: droppedImageFilename(localUrl) };
      const viewUrl = droppedImageViewUrl(value);
      return viewUrl ? { url: viewUrl, filename: droppedImageName(value).split("/").pop() } : null;
    }
    if (Array.isArray(payload)) {
      for (const value of payload) {
        const reference = droppedImageReference(value, depth + 1);
        if (reference) return reference;
      }
      return null;
    }
    if (typeof payload !== "object") return null;
    for (const key of ["url", "preview_url", "image_url", "src"]) {
      const localUrl = localDroppedImageUrl(payload[key]);
      if (localUrl) return { url: localUrl, filename: droppedImageFilename(localUrl) };
    }
    const filename = payload.filename || payload.fileName || payload.name || payload.path;
    const type = payload.type || payload.storage || payload.folderType;
    const subfolder = payload.subfolder || payload.subfolder_path || payload.directory;
    const viewUrl = droppedImageViewUrl(filename, type, subfolder);
    if (viewUrl) return { url: viewUrl, filename: droppedImageName(filename).split("/").pop() };
    for (const key of ["asset", "image", "file", "data", "value"]) {
      const reference = droppedImageReference(payload[key], depth + 1);
      if (reference) return reference;
    }
    return null;
  }
  function droppedImageReferenceFromEvent(event) {
    const transfer = event?.dataTransfer;
    if (!transfer) return null;
    const browserImage = browserImageReference(transfer);
    if (browserImage) return browserImage;
    for (const type of Array.from(transfer.types || [])) {
      if (type === "Files") continue;
      let payload = "";
      try { payload = transfer.getData(type); } catch (_) { continue; }
      const reference = droppedImageReference(payload);
      if (reference) return reference;
    }
    return null;
  }
  async function droppedImageFile(reference) {
    return fetchBrowserImage(reference, { importUrl: api.apiURL('/multinode/image/import') });
  }
  function dragHasImage(event) {
    const items = Array.from(event?.dataTransfer?.items || []);
    if (items.some((item) => item.kind === "file" && String(item.type || "").startsWith("image/"))) return true;
    if (imageFileFromDrop(event) || droppedImageReferenceFromEvent(event)) return true;
    const types = Array.from(event?.dataTransfer?.types || []);
    return types.some((type) => type === "Files" || type === "text/html" || type === "text/uri-list" || type === "text/plain" || /(?:image|asset|comfy|json)/i.test(type));
  }
  function installImageDropTarget(target, onFile, opts = {}) {
    if (!target) return;
    const zones = createImageDropZones(target, () => opts.viewportRoles
      ? imageDropSlots(current?.mode, current?._manifest?.needs) : []);
    const activeClass = opts.activeClass || "is-dragover";
    const allowed = typeof opts.allowed === "function" ? opts.allowed : () => true;
    target.classList.add("ro-image-drop-target");
    const clear = () => { zones.clear(); target.classList.add("ro-drop-ended"); target.classList.remove(activeClass); };
    const highlight = (event) => {
      if (zones.role(event)) {
        if (!target.classList.contains("ro-compose-drop-active")) clearImageDropHighlights();
        zones.update(event);
        return;
      }
      if (target.classList.contains(activeClass)) return;
      clearImageDropHighlights();
      target.classList.remove("ro-drop-ended");
      target.classList.add(activeClass);
    };
    target.addEventListener("dragenter", (event) => {
      if (!allowed() || !dragHasImage(event)) return;
      event.preventDefault();
      event.stopPropagation();
      highlight(event);
    });
    target.addEventListener("dragover", (event) => {
      if (!allowed() || !dragHasImage(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      highlight(event);
    });
    target.addEventListener("dragleave", (event) => {
      if (event.currentTarget === target && !target.contains(event.relatedTarget)) clear();
    });
    target.addEventListener("drop", (event) => {
      clear();
      if (!allowed()) return;
      const file = imageFileFromDrop(event);
      const reference = file ? null : droppedImageReferenceFromEvent(event);
      const dropRole = zones.role(event);
      const dropContext = { mode: modeKey(), dropRole, composeRole: current?.mode === "compose" ? dropRole : null };
      event.preventDefault();
      event.stopPropagation();
      const files = file && ["compose", "paint"].includes(dropContext.mode)
        ? Array.from(event.dataTransfer.files).filter((image) => String(image.type || "").startsWith("image/"))
        : file ? [file] : null;
      const imagePromise = files
        ? Promise.resolve(files)
        : reference
          ? droppedImageFile(reference).then((image) => [image])
          : null;
      if (!imagePromise) return;
      void imagePromise.then(async (images) => {
        for (const image of images) await onFile(image, dropContext);
      }).catch((error) => {
        setStatus("err", "Could not load dropped image: " + (error.message || error));
      });
    });
  }

  const clearImageDropHighlights = () => {
    root.querySelectorAll(".ro-compose-drop-active").forEach((target) => {
      target.classList.remove("ro-compose-drop-active");
      const zones = target.querySelector(":scope > .ro-compose-drop-zones");
      if (zones) zones.hidden = true;
    });
    root.querySelectorAll(".ro-image-drop-target.is-dragover").forEach((target) => {
      target.classList.add("ro-drop-ended");
      target.classList.remove("is-dragover");
    });
  };
  const finishRecentDragFallback = () => {
    if (recentDragKey) finishRecentResultDrag();
    else clearImageDropHighlights();
  };
  const guardRecentDragDefault = (event) => {
    if (!recentDragKey) return;
    event.preventDefault();
    if (event.type === "dragover" && event.dataTransfer) event.dataTransfer.dropEffect = "none";
    if (event.type === "drop") clearImageDropHighlights();
  };
  window.addEventListener("blur", finishRecentDragFallback);
  document.addEventListener("dragend", finishRecentDragFallback);
  document.addEventListener("dragover", guardRecentDragDefault, true);
  document.addEventListener("drop", guardRecentDragDefault, true);

  const clipboardSlotPasteHandlers = new WeakMap();
  let composeSlotImportPending = false;
  function composeSlotImage(asContext) {
    const params = modeParams(state, "compose", {});
    const bridge = rt().bridge;
    const editor = (params._editorOpen || modeRt("compose").compositorImport) && bridge?.mode === "compose" ? bridge.handle?.editor : null;
    const project = editor || readCompositorProject(params._compositorJson);
    const layers = project.layers || [];
    const boundary = editor ? editor.currentMaskBoundary() : Number(project.maskBoundary || 0);
    const layer = composeSlotLayer(layers, boundary, asContext);
    if (!layer) return null;
    const url = editor?.layerPreviewUrl?.(layer) || layer.dataURL || layer.imageSrc || (layer.src
      ? new URL(api.apiURL(`/view?filename=${encodeURIComponent(layer.src)}&type=input&subfolder=multinode_compositor`), window.location.href).href
      : "");
    return url ? { url, width:layer.naturalWidth, height:layer.naturalHeight } : null;
  }
  async function removeComposeSlot(asContext) {
    if (composeSlotImportPending || current?.mode !== "compose") return;
    composeSlotImportPending = true;
    const params = modeParams(state, "compose", current._manifest);
    const wasOpen = !!params._editorOpen;
    let handle;
    try {
      if (!wasOpen) {
        await mountBridge("compositor", current._manifest, params, {
          background: true, mode: "compose", editorMode: "compose", projectJson: params._compositorJson || "{}",
        });
      }
      if (current?.mode !== "compose") return;
      handle = rt().bridge?.handle;
      const editor = handle?.editor;
      if (!editor) throw new Error("Compose editor is not ready");
      const boundary = editor.currentMaskBoundary();
      const layer = composeSlotLayer(editor.layers, boundary, asContext);
      if (!layer) return;
      editor.activeId = layer.id;
      editor.selectedLayerIds = new Set([layer.id]);
      editor.deleteActive();
      await handle.save();
      clearModeResult("compose");
      persist();
    } catch (error) {
      setStatus("err", "Could not remove image: " + (error.message || error));
    } finally {
      if (!wasOpen) {
        params._editorOpen = false;
        if (rt().bridge?.handle === handle || (!handle && rt().bridge?.mode === "compose")) disposeBridge();
        persist();
        if (current?.mode === "compose") setupStage(current._manifest);
      }
      composeSlotImportPending = false;
      refreshSlots();
    }
  }
  async function importComposeSlot(file, asContext, replaceSlot = false) {
    if (composeSlotImportPending) { setStatus("busy", "Wait for the current image to finish loading"); return; }
    composeSlotImportPending = true;
    try {
      await addGalleryFileToCompositor(file, "compose", false, asContext, !asContext, replaceSlot);
      setStatus("ok", replaceSlot ? "Slot image updated" : asContext ? "Image added to context" : "Reference layer added");
    } catch (error) {
      setStatus("err", "Image import failed: " + (error.message || error));
    } finally {
      composeSlotImportPending = false;
      refreshSlots();
    }
  }
  function buildRoomProjectControls(parent, params, manifest) {
    const panel = el('div', 'ro-room-project-controls'); parent.append(panel);
    let selected = '', busy = false;
    const buttons = new Map();
    const selector = el('select', 'ro-room-project-value');
    selector.dataset.settingHelp = 'Project';
    selector.setAttribute('aria-label', 'Saved projects');
    const currentProjectId = () => {
      const live = rt().bridge?.kind === 'room_planner' ? rt().bridge.handle?.editor : null;
      if (live?.overlay?.isConnected) return live._activeProject?.id || '';
      try { return JSON.parse(params._sceneJson || '{}').project_id || ''; } catch { return ''; }
    };
    const syncDisabled = () => {
      for (const [action, button] of buttons) button.disabled = busy || (['duplicate','rename','delete','export'].includes(action) && !selected);
      selector.disabled = busy;
      panel.setAttribute('aria-busy', String(busy));
    };
    const refresh = async () => {
      try {
        const response = await api.fetchApi('/multinode_room/projects');
        const data = await response.json();
        if (!response.ok || data.status !== 'ok') throw new Error(data.message || 'Cannot load projects');
        if (!panel.isConnected) return;
        const projects = Array.isArray(data.projects) ? data.projects : [];
        const preferred = currentProjectId() || selected;
        selected = projects.some(project => project.id === preferred) ? preferred : '';
        selector.replaceChildren(el('option', '', { value:'__new__', text:'New project' }));
        if (!selected) selector.append(el('option', '', { value:'', text:'New project', hidden:'' }));
        for (const project of projects) selector.append(el('option', '', { value:project.id, text:project.name }));
        selector.value = selected; syncDisabled();
      } catch (error) { selector.replaceChildren(el('option', '', { text:'Unavailable' })); selector.title = error.message; }
    };
    const applyScene = (json, preview) => {
      if (params._sceneJson !== json) clearModeResult('room_3d');
      params._sceneJson = json;
      modeRt('room_3d').roomPreview = preview || roomPreviewFromScene(json);
      persist();
    };
    const run = async (action, payload = {}) => {
      if (busy) return;
      const request = { id:selected, ...payload };
      busy = true; syncDisabled();
      let temporary, host;
      try {
        if (action === 'new') {
          const name = await requestEditorValue({ owner:panel, title:'New project name', value:'' });
          if (name === null) return;
          request.name = name;
        }
        let handle = rt().bridge?.kind === 'room_planner' ? rt().bridge.handle : null;
        if (!handle?.editor?.overlay?.isConnected) handle = null;
        if (!handle) {
          await ensureHeavyModule('room_planner');
          host = document.createElement('div');
          host.style.cssText = 'position:fixed;left:-12000px;top:0;width:1400px;height:900px;pointer-events:none;opacity:0';
          document.body.append(host);
          temporary = await window.Multinode_Bridge_Internal.openRoomPlanner(host, params._sceneJson || '{}', applyScene, {
            nodeId:`multinode_${node.id}_room_projects`,
            onStatus: message => setStatus('ok', message),
            getOutputLongEdge:() => resizeToPreset(params.resize_to),
          });
          handle = temporary;
        }
        await handle.projectAction(action, request);
        if (!params._editorOpen && current?.mode === 'room_3d') setupStage(manifest);
      } catch (error) { setStatus('err', `Project action failed: ${error.message}`); }
      finally {
        temporary?.dispose(); host?.remove();
        busy = false; await refresh(); syncDisabled();
      }
    };
    const file = el('input'); file.type = 'file'; file.accept = '.rmsroom,application/vnd.rmsroom+zip'; file.hidden = true;
    file.addEventListener('change', () => { const value = file.files?.[0]; file.value = ''; if (value) void run('import', { file:value }); });
    const entries = [['Save project','Save','save'], ['Saved projects',null,'select'], ['New project','New','new'], ['Duplicate project','Duplicate','duplicate'], ['Rename project','Rename','rename'], ['Delete project','Delete','delete'], ['Import project','Import','import'], ['Export project','Export','export'], ['Projects folder','Open folder','folder'], ['Export scene','Export','scene']];
    for (const [title, text, action] of entries) {
      const field = el('div', 'ro-room-project-field');
      field.append(el('div', 'ro-label', { text:title, title }));
      if (action === 'select') field.append(selector);
      else {
        const button = el('button', 'ro-room-project-button', { text, title }); button.type = 'button'; button.setAttribute('aria-label', title);
        buttons.set(action, button); field.append(button);
        if (action === 'scene') {
          const menu = el('div', 'ro-forge-popup');
          for (const [format, label] of [['obj','OBJ + MTL'], ['glb','GLB']]) {
            const option = el('button', 'ro-room-project-button', { text:label }); option.type = 'button';
            option.addEventListener('click', () => { field.classList.remove('is-open'); void run('scene', { format }); }); menu.append(option);
          }
          field.append(menu);
          button.addEventListener('click', () => field.classList.toggle('is-open'));
          field.addEventListener('pointerleave', () => field.classList.remove('is-open'));
        } else button.addEventListener('click', () => { if (action === 'import') file.click(); else void run(action); });
      }
      panel.append(field);
    }
    panel.append(file);
    selector.addEventListener('change', () => {
      if (selector.value === '__new__') {
        selector.value = selected;
        void run('new');
      } else if (selector.value) {
        selected = selector.value;
        void run('select');
      }
    });
    modeRt('room_3d').refreshRoomProjects = refresh;
    syncDisabled(); void refresh();
  }

  function createEditorUploads(mode) {
    const uploads = el("div", "ro-uploads ro-editor-inputs");
    const source = () => makeSlot(mode === "controlnet" ? "Reference Pose" : "Source",
      () => modeRt(mode).image, (file, context) => loadSourceImage(file, { mode: context.mode }), () => clearSourceImage());
    const reference = () => makeSlot(mode === "controlnet" ? "Source" : "Reference",
      () => modeRt(mode).refImage, (file, context) => loadReferenceImage(file, null, { mode: context.mode }), () => clearReferenceImage());
    uploads.append(...(mode === "controlnet" ? [reference(), source()] : [source(), reference()]));
    return uploads;
  }

  function makeSlot(caption, getImg, onFile, onClear) {
    const slotMode = modeKey();
    const wrap = el("div", "ro-slot-wrap");
    const sizeCap = el("div", "ro-slot-size-cap", { text: "" });
    sizeCap.style.display = "none";
    const slot = el("div", "ro-slot");
    const ph = el("div", "ph", { html: `${studioIcon("upload-simple")}<span>Add</span>` });
    const thumb = el("img"); thumb.style.display = "none";
    const x = el("button", "ro-slot-x", { html: studioIcon("panel-close") });
    x.type = "button";
    x.setAttribute("aria-label", `Remove ${caption.toLowerCase()}`);
    x.title = "Remove image";
    x.style.display = "none";
    slot.append(thumb, ph, x);
    const acceptFile = (file, context = {}) => onFile(file, {
      ...context,
      mode: context.mode || slotMode,
    });
    clipboardSlotPasteHandlers.set(slot, acceptFile);
    const fileIn = el("input"); fileIn.type = "file"; fileIn.accept = "image/*"; fileIn.style.display = "none";
    slot.addEventListener("click", (e) => { if (e.target === x) return; fileIn.click(); });
    fileIn.addEventListener("change", () => { if (fileIn.files[0]) acceptFile(fileIn.files[0]); fileIn.value = ""; });
    installImageDropTarget(slot, acceptFile);
    x.addEventListener("click", (e) => { e.stopPropagation(); if (onClear) onClear(); });
    const pasteButton = el("button", "ro-slot-cap ro-slot-paste", { type: "button", "aria-label": `Paste image into ${caption}` });
    pasteButton.append(el("span", "ro-slot-name", { text: caption }), el("span", "ro-slot-paste-text", { text: "Paste" }));
    clipboardSlotPasteHandlers.set(pasteButton, acceptFile);
    pasteButton.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (clipboardPasteInProgress) { setStatus("busy", "Wait for the current image to finish loading"); return; }
      clearClipboardPasteRequest();
      clipboardPasteInProgress = true;
      pasteButton.focus({ preventScroll: true });
      pasteButton.setAttribute("aria-disabled", "true");
      pasteButton.setAttribute("aria-busy", "true");
      try {
        // Read directly in the click handler while the browser has user activation.
        const file = await readClipboardImage();
        if (wrap.isConnected && modeKey() === slotMode) await acceptFile(file, { mode: slotMode, replaceSlot: true });
      } catch (error) {
        if (error.name === "NotAllowedError" || error.name === "NotSupportedError") {
          if (wrap.isConnected && modeKey() === slotMode) requestClipboardPaste(slot, pasteButton);
        } else setStatus("err", "Could not paste image: " + (error.message || error));
      } finally {
        clipboardPasteInProgress = false;
        pasteButton.removeAttribute("aria-disabled");
        pasteButton.removeAttribute("aria-busy");
      }
    });
    const refresh = () => {
      const im = getImg();
      const dimensions = dimensionsFromImage(im) || dimensionsFromImage(thumb);
      const label = formatImageDimensions(dimensions);
      sizeCap.textContent = label;
      sizeCap.style.display = label ? "" : "none";
      if (im && im.url) { if (thumb.getAttribute("src") !== im.url) thumb.src = im.url; thumb.style.display = "block"; ph.style.display = "none"; x.style.display = onClear ? "flex" : "none"; }
      else { thumb.style.display = "none"; ph.style.display = "block"; x.style.display = "none"; }
    };
    thumb.addEventListener("load", refresh);
    slot._refresh = refresh; refresh();
    wrap.append(sizeCap, slot, fileIn, pasteButton);
    wrap._refresh = refresh;
    return wrap;
  }
  function makeOutpaintSizeSlot() {
    const wrap = el("div", "ro-slot-wrap ro-outpaint-size-wrap");
    const sizeCap = el("div", "ro-outpaint-size-topcap", { text: "" });
    const slot = el("div", "ro-slot ro-outpaint-size-slot");
    wrap.append(sizeCap, slot, el("div", "ro-slot-cap", { text: "Output" }));
    wrap._refresh = () => {};
    return { wrap, slot, sizeCap };
  }
  function activeModeAcceptsSourceDrop() {
    if (!current) return false;
    if (current.mode === "room_3d") return !bridgeHost.classList.contains("show");
    if (current.mode === "compose" || current.mode === "paint") return true;
    if (!current._manifest?.needs?.image) return false;
    if (bridgeHost.classList.contains("show")) return false;
    return true;
  }
  function activeModeAcceptsReferenceDrop() {
    if (!current?._manifest?.needs?.reference) return false;
    if (bridgeHost.classList.contains("show")) return false;
    return true;
  }
  function clipboardImageFromPasteEvent(event) {
    const transfer = event?.clipboardData;
    const items = Array.from(transfer?.items || []);
    for (const item of items) {
      if (item.kind !== "file" || !String(item.type || "").startsWith("image/")) continue;
      const file = item.getAsFile();
      if (file) return file;
    }
    return Array.from(transfer?.files || []).find((file) => String(file?.type || "").startsWith("image/")) || null;
  }
  async function readClipboardImage() {
    if (!navigator.clipboard?.read) throw new DOMException("Clipboard access is unavailable. Use Ctrl+V or choose a file.", "NotSupportedError");
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((type) => type.startsWith("image/"));
      if (!type) continue;
      const blob = await item.getType(type);
      const extension = ({ "image/jpeg": "jpg", "image/svg+xml": "svg" })[type] || type.slice(6);
      return new File([blob], `clipboard.${extension}`, { type });
    }
    const values = {};
    for (const item of items) {
      for (const type of ["text/html", "text/uri-list", "text/plain"]) {
        if (item.types.includes(type) && !values[type]) values[type] = await (await item.getType(type)).text();
      }
    }
    const reference = browserImageReference({ getData: (type) => values[type] || "" });
    if (!reference) throw new Error("No image in clipboard. Copy an image first.");
    return droppedImageFile(reference);
  }
  function technicalPasteViewport() {
    if (!singleResultView.hidden) return singleResultView;
    if (usesInpaintLayout(current?.mode)) return previewTop;
    if (current?.mode === "controlnet" || current?.mode === "i2i") return controlWorkCell;
    if (current?.mode === "compose") {
      const params = modeParams(state, "compose", current._manifest || {});
      const bridge = rt().bridge;
      return params._editorOpen && bridge?.kind === "compositor" && bridge.mode === "compose"
        ? stage
        : controlWorkCell;
    }
    return stage;
  }
  async function loadClipboardImage(file, opts = {}) {
    const loadMode = opts.mode || modeKey();
    if (loadMode === "compose" || loadMode === "paint") {
      if (current?.mode !== loadMode) throw new Error(`${loadMode} drop target is no longer active`);
      const params = modeParams(state, loadMode, current._manifest || {});
      const bridge = rt().bridge;
      if (params._editorOpen && bridge?.kind === "compositor" && bridge.mode === loadMode && bridge.handle?.addImageFile) {
        const added = opts.composeRole === "context"
          ? await bridge.handle.addImageFileAsContext(file)
          : await bridge.handle.addImageFile(file, { asReference: opts.composeRole === "reference" });
        if (added === false) throw new Error(`${loadMode} editor was closed before the image finished loading`);
        clearModeResult(loadMode);
        persist();
        setStatus("ok", `Image added as top ${loadMode === "compose" ? "Compose" : "Paint"} layer`);
        return;
      }
      await addGalleryFileToCompositor(file, loadMode, false, opts.composeRole === "context", opts.composeRole === "reference");
      setStatus("ok", `Image added as top ${loadMode === "compose" ? "Compose" : "Paint"} layer`);
      return;
    }
    if (loadMode === "room_3d") {
      if (current?.mode !== loadMode) throw new Error("Room 3D drop target is no longer active");
      const params = modeParams(state, loadMode, current._manifest);
      if (!params._editorOpen || rt().bridge?.kind !== "room_planner" || !rt().bridge.handle) {
        params._editorOpen = true;
        persist();
        refreshGenerateState();
        const opening = mountBridge("room_planner", current._manifest, params);
        const mountVersion = bridgeMountVersion;
        await opening;
        if (mountVersion !== bridgeMountVersion) return;
      }
      if (current?.mode !== loadMode || !params._editorOpen) return;
      const editor = rt().bridge?.handle?.editor;
      if (!editor?.overlay?.isConnected) return;
      editor._loadPlanFile(file);
      clearModeResult(loadMode);
      panelRefreshers.forEach(refresh => refresh());
      syncViewportActions();
      return;
    }
    if (opts.dropRole === "reference") await loadReferenceImage(file, null, { mode: loadMode });
    else await loadSourceImage(file, { mode: loadMode });
  }
  const clipboardViewports = [singleResultView, controlResultCell, controlWorkCell, previewTop, previewBot, stage];
  let clipboardHoveredViewport = null;
  let clipboardHoveredSlot = null;
  let clipboardCopyInProgress = false;
  let clipboardPasteInProgress = false;
  let clipboardPointer = null;
  let clipboardPasteRequest = null;
  function canvasClipboardBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("could not encode image")), "image/png");
    });
  }
  function imageClipboardBlob(image) {
    const width = image?.naturalWidth || image?.width || 0;
    const height = image?.naturalHeight || image?.height || 0;
    if (!width || !height) return Promise.reject(new Error("image is not loaded"));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").drawImage(image, 0, 0, width, height);
    return canvasClipboardBlob(canvas);
  }
  function sourceCanvasClipboardBlob() {
    if (!srcCanvas.width || !srcCanvas.height) return Promise.reject(new Error("image is not loaded"));
    const canvas = document.createElement("canvas");
    canvas.width = srcCanvas.width;
    canvas.height = srcCanvas.height;
    const context = canvas.getContext("2d");
    context.drawImage(srcCanvas, 0, 0);
    if (maskCanvas.style.display !== "none") context.drawImage(usesInpaintLayout(current?.mode) ? faceMaskFilter.render() : maskCanvas, 0, 0);
    return canvasClipboardBlob(canvas);
  }
  function clipboardBlobForViewport(viewport) {
    if (viewport === singleResultView) return imageClipboardBlob(singleAfter);
    if (viewport === previewTop) {
      if (srcCanvas.parentElement === previewTop && srcCanvas.style.display !== "none") return sourceCanvasClipboardBlob();
      return imageClipboardBlob(previewTopImg);
    }
    if (viewport === previewBot) return imageClipboardBlob(previewBotImg);
    if (viewport === controlWorkCell) return imageClipboardBlob(controlWorkImg);
    if (viewport === controlResultCell) {
      return controlResultImg.getAttribute("src")
        ? imageClipboardBlob(controlResultImg)
        : imageClipboardBlob(controlResultBefore);
    }
    if (compareWrap.style.display !== "none") return imageClipboardBlob(cmpAfter);
    if (resultImg.style.display !== "none") return imageClipboardBlob(resultImg);
    if (srcCanvas.style.display !== "none") return sourceCanvasClipboardBlob();
    return null;
  }
  function copyHoveredViewportImage() {
    const copyViewport = clipboardHoveredViewport;
    const blobPromise = copyViewport && clipboardBlobForViewport(copyViewport);
    if (!blobPromise || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") return false;
    clipboardCopyInProgress = true;
    navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]).then(() => {
      setStatus("ok", "image copied");
      showClipboardToast(copyViewport);
    }).catch((error) => {
      setStatus("err", "Could not copy image: " + (error.message || error));
    }).finally(() => { clipboardCopyInProgress = false; });
    return true;
  }
  function clearClipboardPasteRequest() {
    clipboardPasteRequest?.button.removeAttribute("data-paste-shortcut");
    clipboardPasteRequest = null;
  }
  function requestClipboardPaste(slot, button) {
    clearClipboardPasteRequest();
    clipboardPasteRequest = { slot, button, mode: modeKey() };
    button.setAttribute("data-paste-shortcut", "true");
    clipboardProxy.focus({ preventScroll: true });
    setStatus("ok", "Press Ctrl+V to paste into this slot");
  }
  function requestedSlotPasteHandler() {
    if (!clipboardPasteRequest) return null;
    const { slot, mode } = clipboardPasteRequest;
    if (!root.isConnected || !root.contains(slot) || mode !== modeKey() || document.activeElement !== clipboardProxy) {
      clearClipboardPasteRequest();
      return null;
    }
    return clipboardSlotPasteHandlers.get(slot) || null;
  }
  function cancelClipboardPasteRequest(event) {
    if (clipboardPasteRequest && !clipboardPasteRequest.button.contains(event.target)) clearClipboardPasteRequest();
  }
  function hoveredSlotPasteHandler() {
    return clipboardHoveredSlot && root.contains(clipboardHoveredSlot)
      ? clipboardSlotPasteHandlers.get(clipboardHoveredSlot)
      : null;
  }
  function refreshClipboardHover() {
    if (!root.isConnected) {
      clipboardHoveredSlot = null;
      clipboardHoveredViewport = null;
      return;
    }
    // Returning from another tab or replacing the thumbnail can send pointerover
    // without pointermove. Resolve the live hover before consulting old coordinates.
    const target = root.querySelector(".ro-slot:hover, .ro-slot-paste:hover")
      || (clipboardPointer && document.elementFromPoint(clipboardPointer.x, clipboardPointer.y));
    const slot = target?.closest?.(".ro-slot, .ro-slot-paste");
    clipboardHoveredSlot = slot && root.contains(slot) && clipboardSlotPasteHandlers.has(slot) ? slot : null;
    clipboardHoveredViewport = clipboardViewports.find((candidate) => candidate.matches(":hover"))
      || (target && root.contains(target) ? clipboardViewports.find((candidate) => candidate.contains(target)) : null) || null;
  }
  function isClipboardTextEditing(event) {
    const target = event.composedPath?.()[0] || event.target;
    return target !== clipboardProxy && target instanceof Element
      && !!target.closest('input, textarea, [contenteditable="true"], [contenteditable=""]');
  }
  function onImagePasteKeydown(event) {
    if (event.code === "Escape") { clearClipboardPasteRequest(); return; }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.code !== "KeyV" || isClipboardTextEditing(event)) return;
    refreshClipboardHover();
    if (!requestedSlotPasteHandler() && !hoveredSlotPasteHandler() && (!activeModeAcceptsSourceDrop() || clipboardHoveredViewport !== technicalPasteViewport())) return;
    // Preserve the browser's native paste while keeping canvas shortcuts from consuming it.
    clipboardProxy.focus({ preventScroll: true });
    event.stopImmediatePropagation();
  }
  function setClipboardHoveredSlot(slot) {
    // The thumbnail can stay hovered while another control takes focus.
    if (clipboardHoveredSlot === slot && (!slot || document.activeElement === clipboardProxy)) return;
    clipboardHoveredSlot = slot;
    if (hoveredSlotPasteHandler() || clipboardHoveredViewport) {
      clipboardProxy.focus({ preventScroll: true });
    } else if (!clipboardPasteRequest && document.activeElement === clipboardProxy) {
      clipboardProxy.blur();
    }
  }
  function setClipboardHoveredViewport(viewport) {
    if (clipboardHoveredViewport === viewport) return;
    clipboardHoveredViewport = viewport;
    if (!viewport) {
      if (!clipboardPasteRequest && !hoveredSlotPasteHandler() && document.activeElement === clipboardProxy) clipboardProxy.blur();
      return;
    }
    clipboardProxy.focus({ preventScroll: true });
  }
  function trackClipboardPointer(event) {
    clipboardPointer = { x: event.clientX, y: event.clientY };
    const target = event.target instanceof Element ? event.target : null;
    const slot = target?.closest(".ro-slot, .ro-slot-paste");
    if (clipboardPasteRequest && slot && slot !== clipboardPasteRequest.slot && slot !== clipboardPasteRequest.button) clearClipboardPasteRequest();
    setClipboardHoveredSlot(slot && root.contains(slot) && clipboardSlotPasteHandlers.has(slot) ? slot : null);
    const viewport = clipboardViewports.find((candidate) => candidate.contains(event.target)) || null;
    setClipboardHoveredViewport(viewport);
  }
  root.addEventListener("pointerover", trackClipboardPointer, true);
  root.addEventListener("pointermove", trackClipboardPointer, true);
  // Native image drags suppress pointermove. Keep the drop position so the
  // next Ctrl+V replaces that slot without requiring another mouse movement.
  root.addEventListener("drop", (event) => {
    clipboardPointer = { x: event.clientX, y: event.clientY };
  }, true);
  root.addEventListener("pointerleave", () => { clearClipboardPasteRequest(); clipboardPointer = null; setClipboardHoveredSlot(null); setClipboardHoveredViewport(null); });
  clipboardProxy.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (event.code === "KeyC") {
      if (event.repeat || clipboardCopyInProgress || !copyHoveredViewportImage()) return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.code === "KeyV" && (hoveredSlotPasteHandler() || (activeModeAcceptsSourceDrop() && clipboardHoveredViewport === technicalPasteViewport()))) {
      event.stopPropagation();
    }
  });
  function onImagePaste(event) {
    if (isClipboardTextEditing(event)) return;
    refreshClipboardHover();
    const slotPaste = requestedSlotPasteHandler() || hoveredSlotPasteHandler();
    if (!slotPaste && (!activeModeAcceptsSourceDrop() || clipboardHoveredViewport !== technicalPasteViewport())) return;
    const file = clipboardImageFromPasteEvent(event);
    const reference = file ? null : droppedImageReferenceFromEvent({ dataTransfer: event.clipboardData });
    if (!file && !reference) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (clipboardPasteInProgress) { setStatus("busy", "Wait for the current image to finish loading"); return; }
    clipboardPasteInProgress = true;
    clearClipboardPasteRequest();
    const pasteContext = { mode: modeKey(), replaceSlot: !!slotPaste };
    void (file ? Promise.resolve(file) : droppedImageFile(reference))
      .then(image => slotPaste ? slotPaste(image, pasteContext) : loadClipboardImage(image, pasteContext))
      .catch((error) => {
        setStatus("err", "Could not paste image: " + (error.message || error));
      })
      .finally(() => { clipboardPasteInProgress = false; });
  }
  document.addEventListener("keydown", onImagePasteKeydown, true);
  document.addEventListener("paste", onImagePaste, true);
  document.addEventListener("pointerdown", cancelClipboardPasteRequest, true);
  installImageDropTarget(previewTop, (file, context) => loadClipboardImage(file, context), {
    viewportRoles: true,
    allowed: () => current?.mode !== "compose" && activeModeAcceptsSourceDrop(),
  });
  installImageDropTarget(previewBot, (file, context) => loadReferenceImage(file, null, { mode: context?.mode || modeKey() }), {
    allowed: () => activeModeAcceptsReferenceDrop(),
  });
  installImageDropTarget(singleResultView, (file, context) => loadClipboardImage(file, context), {
    viewportRoles: true,
    allowed: () => current?.mode !== "compose" && activeModeAcceptsSourceDrop(),
  });
  const stageIsResultOnly = () => usesInpaintLayout(current?.mode) && !state.singleViewport && !modeParams(state, current.mode)._editorOpen;
  installImageDropTarget(stage, (file, context) => loadClipboardImage(file, context), {
    viewportRoles: true,
    allowed: () => current?.mode !== "compose" && activeModeAcceptsSourceDrop() && !stageIsResultOnly(),
  });
  installImageDropTarget(controlWorkCell, (file, context) => loadClipboardImage(file, context), {
    viewportRoles: true,
    allowed: () => activeModeAcceptsSourceDrop(),
  });
  // Result panes must not bubble image drops into the source stage or ComfyUI.
  for (const target of [controlResultCell, stage, singleResultView]) {
    for (const type of ["dragenter", "dragover", "drop"]) target.addEventListener(type, event => {
      if (target === singleResultView && current?.mode !== "compose") return;
      if (target === stage && current?.mode !== "compose" && !stageIsResultOnly()) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    });
  }

  /* ---- stage / images / mask ---- */
  const MASK_PREVIEW_RGB = [127, 201, 138];
  let maskRestoreToken = 0;
  let maskCanvasMode = "";
  let controlPrepToken = 0;
  let technicalViewportFullscreen = false;
  function syncSourceSizeCaption(caption, mode = current?.mode) {
    const dimensions = sourceViewportDimensions(mode);
    const label = formatImageDimensions(dimensions);
    caption.textContent = label || "—";
    if (sizeCapFullscreenButtons.has(caption)) caption.append(sizeCapFullscreenButtons.get(caption));
    caption.title = label || "Source image size is not known yet";
  }
  function syncTechnicalSourceBadge() {
    if (!usesInpaintLayout(current?.mode)) return;
    syncSourceSizeCaption(previewTopCap, current.mode);
  }
  function setTechnicalViewportFullscreen(enabled) {
    const next = enabled === true && current?.mode === "inpaint" && !state.singleViewport;
    const changed = technicalViewportFullscreen !== next;
    technicalViewportFullscreen = next;
    stageWrap.classList.toggle("is-technical-fullscreen", next);
    root.classList.toggle("ro-technical-viewport-fullscreen", next);
    technicalFullscreenBtn.innerHTML = next ? IC_COLLAPSE : IC_EXPAND;
    technicalFullscreenBtn.title = next ? "Restore split view" : "Expand technical viewport";
    technicalFullscreenBtn.setAttribute("aria-label", technicalFullscreenBtn.title);
    technicalFullscreenBtn.setAttribute("aria-pressed", String(next));
    if (changed) {
      brushCursor.style.display = "none";
      requestAnimationFrame(() => {
        applyTechnicalPreviewZoom();
      });
    }
  }
  technicalFullscreenBtn.addEventListener("pointerdown", (event) => event.stopPropagation());
  technicalFullscreenBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setTechnicalViewportFullscreen(!technicalViewportFullscreen);
  });
  function configureInpaintLayout(enabled) {
    stageWrap.classList.toggle("is-inpaint-layout", enabled);
    const allowTechnicalFullscreen = false;
    stageWrap.classList.toggle("has-technical-fullscreen", allowTechnicalFullscreen);
    if (!allowTechnicalFullscreen) setTechnicalViewportFullscreen(false);
    maskCanvas.style.opacity = enabled ? String(maskDisplayOpacity() / 100) : "1";
    if (enabled) {
      const technicalHost = state.singleViewport || modeParams(state, current.mode)._editorOpen ? stage : previewTop;
      if (srcCanvas.parentElement !== technicalHost) {
        if (technicalHost === previewTop) {
          previewTop.insertBefore(srcCanvas, previewTopStatus);
          previewTop.insertBefore(maskCanvas, previewTopStatus);
          previewTop.insertBefore(brushCursorHost, previewTopStatus);
        } else {
          stage.insertBefore(srcCanvas, compareWrap);
          stage.insertBefore(maskCanvas, compareWrap);
          stage.insertBefore(brushCursorHost, compareWrap);
        }
      }
      previewTopImg.style.display = "none";
      syncTechnicalSourceBadge();
      inpaintSourceEmpty.style.display = modeRt(current?.mode).image ? "none" : "grid";
    } else {
      if (srcCanvas.parentElement !== stage) {
        stage.insertBefore(srcCanvas, compareWrap);
        stage.insertBefore(maskCanvas, compareWrap);
        stage.insertBefore(brushCursorHost, compareWrap);
      }
      previewTopImg.style.display = "";
      syncSourceSizeCaption(previewTopCap, current?.mode);
      inpaintSourceEmpty.style.display = "none";
    }
  }
  function focusAfterEditorTransition(previous, target) {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (!previous || previous === document.body || (active !== document.body && active !== previous)) return;
    if (target?.isConnected && !target.disabled && target.getClientRects().length) target.focus({ preventScroll: true });
  }
  function restoreEditorEntryFocus(previous) {
    syncViewportActions();
    const entry = viewportEditBtn.hidden ? sideScroll.querySelector(".ro-editor-action") : viewportEditBtn;
    focusAfterEditorTransition(previous, entry);
  }
  function disposeBridge() {
    bridgeMountVersion += 1;
    root.classList.remove("ro-editor-fullscreen");
    const r = rt();
    if (r.bridge && r.bridge.handle) { try { r.bridge.handle.dispose(); } catch {} }
    r.bridge?.backgroundHost?.remove();
    r.bridge = null;
    bridgeHost.innerHTML = "";
    bridgeHost.classList.remove("show", "ro-paint-active");
    delete bridgeHost.dataset.kind;
    stageBadge.style.display = "";
    syncEmbeddedEditorLayout();
  }
  function stableCompositorValue(value) {
    if (Array.isArray(value)) return value.map(stableCompositorValue);
    if (!value || typeof value !== "object") return value;
    const out = {};
    Object.keys(value).sort().forEach((key) => { out[key] = stableCompositorValue(value[key]); });
    return out;
  }
  function compositorProjectFingerprint(raw) {
    try {
      const project = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {});
      // These fields describe the editor/session, not the pixels or generation
      // inputs. In particular project_id changes when a legacy project is first
      // opened inside Multinode and must not invalidate an existing compare.
      const comparable = { ...project };
      delete comparable.project_id;
      delete comparable.uiLang;
      delete comparable.bgModel;
      delete comparable.segmentationModel;
      return JSON.stringify(stableCompositorValue(comparable));
    } catch { return String(raw || "{}"); }
  }
  function compositorMaskFingerprint(raw) {
    try {
      const project = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {});
      const layers = Array.isArray(project.layers) ? project.layers : [];
      return JSON.stringify(stableCompositorValue({
        doc_w: project.doc_w,
        doc_h: project.doc_h,
        saveOnlyMask: !!project.saveOnlyMask,
        saveVisibleMask: !!project.saveVisibleMask,
        layers: layers.map((layer) => ({
          id: layer.id, src: layer.src, baseSrc: layer.baseSrc,
          cx: layer.cx, cy: layer.cy, scaleX: layer.scaleX, scaleY: layer.scaleY,
          rotation: layer.rotation, visible: layer.visible,
          isBackground: layer.isBackground, includeInMask: layer.includeInMask,
          perspective: layer.perspective, brushMaskSrc: layer.brushMaskSrc,
          hasLayerMask: !!layer.hasLayerMask, layerMaskSrc: layer.layerMaskSrc,
          activeForMask: !!layer.activeForMask,
          emptyPaintLayer: layer.emptyPaintLayer,
        })),
      }));
    } catch { return String(raw || "{}"); }
  }
  async function mountBridge(kind, manifest, params, opts = {}) {
    if (disposed) return;
    const background = kind === "compositor" && opts.background === true;
    const openingControl = document.activeElement;
    const transferFocus = !background && (openingControl === viewportEditBtn || openingControl?.matches?.(".ro-editor-action"));
    if (!background && kind === "compositor" && (opts.mode || opts.editorMode || current?.mode) === "compose") {
      // Enter Edit in place even if the previous editing session was expanded.
      params._composeViewportAligned = true;
      params._editorLayout = "compact";
    }
    disposeBridge();
    const mountVersion = bridgeMountVersion;
    syncEmbeddedEditorLayout();
    const r = rt();
    try {
      await ensureHeavyModule(BRIDGE_KIND_MODULE[kind]);
    } catch {
      if (disposed || mountVersion !== bridgeMountVersion) return;
      setStatus("err", `failed to load ${kind} module`);
      if (kind === "compositor" || kind === "room_planner" || kind === "control_editor") params._editorOpen = false;
      persist();
      refreshGenerateState();
      syncEmbeddedEditorLayout();
      return;
    }
    if (disposed || mountVersion !== bridgeMountVersion) return;
    const bridge = window.Multinode_Bridge_Internal;
    if (!bridge) {
      setStatus("err", "Multinode_Bridge_Internal not loaded");
      if (kind === "compositor" || kind === "room_planner" || kind === "control_editor") params._editorOpen = false;
      persist();
      refreshGenerateState();
      syncEmbeddedEditorLayout();
      return;
    }
    const targetHost = background ? el("div", "ro-bridge ro-background-bridge") : bridgeHost;
    if (background) {
      const bounds = view.getBoundingClientRect();
      Object.assign(targetHost.style, {position:"absolute",left:"-100000px",top:"0",width:`${Math.max(320,bounds.width)}px`,height:`${Math.max(240,bounds.height)}px`,visibility:"hidden",pointerEvents:"none"});
      targetHost.setAttribute("aria-hidden", "true");
      root.append(targetHost);
    }
    targetHost.classList.add("show");
    targetHost.dataset.kind = kind;
    const compositorMode = opts.mode || opts.editorMode || (current && current.mode) || "compose";
    const compositorRt = kind === "compositor" ? modeRt(compositorMode) : null;
    const roomRt = kind === "room_planner" ? modeRt(compositorMode) : null;
    const controlRt = kind === "control_editor" ? modeRt("controlnet") : null;
    const requestedProjectJson = opts.projectJson || params._compositorJson || "{}";
    const effectiveProjectJson = kind === "compositor" && compositorMode === "compose"
      ? withComposeOriginalOutputSize(requestedProjectJson)
      : kind === "compositor" && compositorMode === "paint"
        ? withPaintCanvasContent(requestedProjectJson)
        : requestedProjectJson;
    const editBaseline = kind === "compositor" ? {
      json: effectiveProjectJson,
      preview: compositorRt?.compositorPreview || "",
    } : null;
    if (!background) {
    bridgeHost.classList.toggle("ro-paint-active", kind === "compositor" && compositorMode === "paint");
    stageBadge.style.display = "none";
    // Edit mode owns the complete viewport. Hide every saved/generated media
    // layer before mounting the editor; the normal stage setup restores them
    // after Save & close.
    compareWrap.style.display = "none";
    setControlSplitVisible(false);
    resultImg.style.display = "none";
    stageEmpty.style.display = "none";
    srcCanvas.style.display = "none";
    maskCanvas.style.display = "none";
    editBtn.style.display = "none";
    composeUseBtn.style.display = "none";
    resultUseBtn.style.display = "none";
    if (kind === "compositor") {
      // The editor represents only the current source project. A generated
      // result/compare must never remain visible behind or inside Edit mode.
      compareWrap.style.display = "none";
    }
    }
    const onSave = (json, preview, meta = {}) => {
      if (kind === "compositor") {
        const autoSave = meta.autoSave === true;
        const savedProject = readCompositorProject(json);
        // Keep a cleared editor in the canonical empty-project state. Apart
        // from matching the Clear button, this prevents empty `layers: []`
        // documents from re-entering the preview restore loop on Save / exit.
        if (!Array.isArray(savedProject.layers) || savedProject.layers.length === 0) json = "{}";
        if (compositorMode === "compose") {
          json = withComposeOriginalOutputSize(json);
        } else if (compositorMode === "paint") {
          json = withPaintCanvasContent(json);
        }
        if (autoSave) {
          params._compositorJson = json;
          if (compositorMode === "compose" && current?.mode === "compose") refreshSlots();
          persist();
          return;
        }
        const nextPreview = (typeof preview === "string" && preview.startsWith("data:")) ? preview : "";
        const projectChanged = compositorProjectFingerprint(editBaseline.json) !== compositorProjectFingerprint(json);
        const previewChanged = !!editBaseline.preview && !!nextPreview
          ? editBaseline.preview !== nextPreview
          : projectChanged;
        const maskChanged = compositorMaskFingerprint(editBaseline.json) !== compositorMaskFingerprint(json);
        const resultProject = params._lastResultProject || "";
        const currentProject = compositorProjectFingerprint(json);
        if ((previewChanged || maskChanged) && (!resultProject || resultProject !== currentProject)) {
          clearModeResult(compositorMode);
        }
        params._compositorJson = json;
        // preview is a PNG data URL — used by Compose preview viewport so the
        // user can see what's being sent to generation without re-opening the editor.
        if (nextPreview) {
          compositorRt.compositorPreview = nextPreview;
          compositorRt.compositorPreviewProject = compositorProjectFingerprint(json);
        } else {
          compositorRt.compositorPreview = "";
          compositorRt.compositorPreviewProject = compositorProjectFingerprint(json);
        }
        // A save supplies an authoritative editor preview. Prevent a delayed
        // restore of an older project from overwriting it afterwards.
        compositorRt.compositorPreviewToken = (compositorRt.compositorPreviewToken || 0) + 1;
        compositorRt.compositorPreviewPendingProject = "";
        delete params._compositorPreview;
        if (compositorMode === "compose") {
          refreshComposeMaskPreview(current?._manifest);
          if (current?.mode === "compose") refreshSlots();
        }
      }
      else if (kind === "room_planner") {
        const nextPreview = (typeof preview === "string" && preview.startsWith("data:"))
          ? preview
          : roomPreviewFromScene(json);
        if (roomRt.roomPreview && nextPreview && roomRt.roomPreview !== nextPreview) clearModeResult(compositorMode);
        params._sceneJson = json;
        roomRt.roomPreview = nextPreview;
      }
      else if (kind === "control_editor") {
        params.control_pose_json = json.pose_json || "{}";
        params.control_layers_json = json.layers_json || "{}";
        params.control_depth_cache = json.depth_cache || "";
        params.control_skeleton_only = json.skeleton_only === true;
        params._controlImageFile = json.image_file || params._controlImageFile || "";
        if (preview) {
          controlRt.controlPreview = preview;
        }
        if (meta.dirty === true) clearModeResult("controlnet");
        refreshControlPrompt();
      }
      persist();
    };
    try {
      let handle;
      if (kind === "compositor") {
        handle = bridge.openCompositor(targetHost, effectiveProjectJson, onSave, {
          nodeId: `multinode_${node.id}_${compositorMode}`,
          startMode: opts.startMode || null,
          editorMode: compositorMode,
          settingsExpanded: params._composeSettingsExpanded,
          onSettingsExpandedChange: (expanded) => {
            if (compositorMode !== "compose") return;
            params._composeSettingsExpanded = expanded;
            persist();
          },
          onError: (message) => {
            if (!background && current?.mode === compositorMode) setStatus("err", message);
          },
          layoutFullscreen: embeddedEditorUsesFullscreen(params, compositorMode),
          onLayoutToggle: (enabled) => setEmbeddedEditorFullscreen(params, compositorMode, enabled),
          onLayersChanged: () => {
            if (compositorMode === "compose" && current?.mode === "compose") refreshSlots();
          },
          onImageAdded: (info = {}) => {
            if (compositorMode === "compose") {
              if (info.first) resetComposeRatioState(params, info.width, info.height);
              else params._compose_ratio = "none";
            }
            clearModeResult(compositorMode);
            persist();
            panelRefreshers.forEach((refresh) => { try { refresh(); } catch {} });
          },
          onImportPreview: background ? opts.onImportPreview : null,
        });
        r.bridge = { kind, handle, mode: compositorMode, baselineFingerprint: "", backgroundHost: background ? targetHost : null };
        const ed = handle && handle.editor;
        if (ed) {
          // Restoration must finish before the mode is considered ready.
          if (ed.restorePromise) await ed.restorePromise;
          if (disposed || mountVersion !== bridgeMountVersion || ed.closed) return;
          if (compositorMode === "compose" && r.bridge?.handle === handle) {
            // Layers are stored bottom-to-top; only the part above the Context
            // boundary belongs to Reference. Select on entry, not on Undo/Redo.
            if (!background && !ed.closed && current?.mode === compositorMode && ed.layers.length > ed.currentMaskBoundary()) {
              ed.selectLayer(ed.layers[ed.layers.length - 1].id, "image");
            }
            r.bridge.baselineFingerprint = compositorProjectFingerprint(ed.snapshot?.() || "{}");
          }
          await Promise.allSettled([ed.bgModelsReady, ed.segmentationModelsReady]);
          if (disposed || mountVersion !== bridgeMountVersion || ed.closed) return;
          if (compositorMode === "paint" && !ed.layers?.length && typeof ed.createEmptyLayer === "function") {
            await ed.createEmptyLayer();
          }
          if (compositorMode === "compose") {
            ed.cropOutputSize = "original";
            const rmbg = String(params.compositor_rmbg || ed.bgModel || "");
            const detector = nativeSamName(params.compositor_detector || ed.segmentationModel);
            if (rmbg) {
              params.compositor_rmbg = rmbg;
              ed.bgModel = rmbg;
              if (ed.bgModelSelect) ed.bgModelSelect.value = rmbg;
            }
            if (detector) {
              params.compositor_detector = detector;
              ed.segmentationModel = detector;
              if (ed.smartModelSelect) ed.smartModelSelect.value = detector;
              ed.updateSmartControls?.();
            }
            persist();
          }
          if (!background && ["compose", "paint"].includes(compositorMode)) {
            const editorName = compositorMode === "paint" ? "Paint" : "Compose";
            compositorAddBtn.title = `Add an image as a new ${editorName} layer`;
            compositorSaveBtn.title = `Save ${editorName} and close edit mode (E)`;
            // This node lives outside the editor's layer stack, so rebuilding
            // that stack never moves or removes the Save / Close action.
            (ed.studioActionsSlot || ed.toolbar2)?.prepend(compositorActions);
            showSaveOverlay(true);
          }
        }
        if (disposed || mountVersion !== bridgeMountVersion || !current || current.mode !== compositorMode) {
          try { handle?.dispose?.(); } catch {}
          if (r.bridge?.handle === handle) r.bridge = null;
          return;
        }
      } else if (kind === "room_planner") {
        handle = await bridge.openRoomPlanner(bridgeHost, params._sceneJson || "{}", onSave, {
          nodeId: `multinode_${node.id}_room3d`,
          layoutFullscreen: embeddedEditorUsesFullscreen(params, "room_3d"),
          onLayoutToggle: (enabled) => setEmbeddedEditorFullscreen(params, "room_3d", enabled),
          getOutputLongEdge: () => resizeToPreset(params.resize_to),
        });
        if (disposed || mountVersion !== bridgeMountVersion || current?.mode !== "room_3d" || !params._editorOpen) {
          handle?.dispose?.();
          return;
        }
        handle.editor.onProjectState = () => modeRt('room_3d').refreshRoomProjects?.();
        void modeRt('room_3d').refreshRoomProjects?.();
        const attachRoomActions = (roomRoot) => {
          roomRoot?.querySelector(".rp-room-actions-slot")?.appendChild(roomActions);
          roomRoot?.querySelector(".rp-room-history-slot")?.appendChild(roomHistoryActions);
          installImageDropTarget(roomRoot, (file) => {
            if (current?.mode === "room_3d" && handle.editor.overlay?.isConnected) handle.editor._loadPlanFile(file);
          }, { allowed: () => current?.mode === "room_3d" && params._editorOpen });
        };
        handle.editor.onEmbeddedOpen = attachRoomActions;
        // Room 3D is style-isolated in a ShadowRoot so the standalone planner
        // cannot restyle it. Use the editor's retained inner root instead of a
        // light-DOM selector, which intentionally cannot cross that boundary.
        attachRoomActions(handle.editor.overlay);
        r.bridge = { kind, handle, mode: current?.mode || "room_3d" };
        if (disposed || mountVersion !== bridgeMountVersion || !current || current.mode !== compositorMode || !params._editorOpen) {
          try { handle?.dispose?.(); } catch {}
          if (r.bridge?.handle === handle) r.bridge = null;
          return;
        }
        // Room 3D can be restored already open from persisted node state.
        // That path bypasses the Open edit button, so synchronise its temporary
        // "Save" action only after the bridge is ready.
        showSaveOverlay(true);
      } else if (kind === "control_editor") {
        handle = bridge.openControlEditor(bridgeHost, {
          imageFile: params._controlImageFile || "",
          poseJson: params.control_pose_json || "",
          layersJson: params.control_layers_json || "",
          depthCache: params.control_depth_cache || "",
          skeletonOnly: params.control_skeleton_only === true,
          poseEstimator: params.control_pose_model,
          depthModel: params.control_depth_model,
          depthCkpt: params.control_depth_ckpt,
          rmbgModel: params.control_rmbg_model,
          inputUploads: createEditorUploads("controlnet"),
          onClose: () => closeControlEditor(),
          onSave,
        });
        r.bridge = { kind, handle, mode: "controlnet" };
        handle.editor.root.addEventListener('control-settings-change', event => {
          // A hidden preprocessor may still be finishing when Edit opens.
          // Its saved settings must not replace a newer choice in this editor.
          const preparation = controlRt.controlPreparation;
          if (handle.editor.dirty && preparation && preparation.handle !== handle) preparation.stale = true;
          params.control_layers_json = event.detail;
          refreshControlPrompt();
          controlRt?.refreshControlMode?.();
          persist();
        });
        await handle.ready;
        if (disposed || mountVersion !== bridgeMountVersion || !current || current.mode !== "controlnet" || !params._editorOpen) {
          try { handle?.dispose?.(); } catch {}
          if (r.bridge?.handle === handle) r.bridge = null;
          return;
        }
      }
      if (transferFocus && params._editorOpen && r.bridge?.handle === handle) {
        const target = kind === "room_planner" ? roomSaveBtn
          : kind === "compositor" ? compositorSaveBtn
          : handle.editor.root.querySelector(".pe-studio-save");
        focusAfterEditorTransition(openingControl, target);
      }
    } catch (e) {
      if (background) targetHost.remove();
      if (disposed || mountVersion !== bridgeMountVersion) return;
      setStatus("err", "bridge failed: " + (e.message || e));
      if (kind === "compositor" || kind === "room_planner" || kind === "control_editor") params._editorOpen = false;
      persist();
      refreshGenerateState();
      root.classList.remove("ro-editor-fullscreen");
      bridgeHost.classList.remove("show");
      delete bridgeHost.dataset.kind;
      syncEmbeddedEditorLayout();
    }
  }
  function setupStage(manifest) {
    if (disposed) return;
    syncMaskPreview();
    closeRoomClearConfirm();
    syncCanvasOutline();
    if (modeParams(state, current.mode)._editorOpen) setMainViewportFullscreen(false);
    clearImageDropHighlights();
    queueViewportActionsSync();
    syncEmbeddedEditorLayout();
    const activeRuntime = modeRt();
    const resultUrl = viewportResultUrl(activeRuntime);
    if (resultUrl && (!activeRuntime.resultDimensions || activeRuntime.resultDimensionsUrl !== resultUrl)) rememberResultDimensions(current?.mode, resultUrl);
    syncStageBadge();
    stageEmptyLabel.textContent = current?.mode === "t2i"
      ? "Generate to start"
      : current?.mode === "paint"
        ? "Create your masterpieces here"
        : stageIsResultOnly() ? "Your generated image will appear here" : "Drop an image here or upload an image";
    for (const button of root.querySelectorAll(".ro-empty-upload:not(.ro-open-edit-center)")) button.hidden = !root.querySelector('.ro-forge-inputs .ro-slot-wrap input[type="file"]');
    if (stageIsResultOnly()) stageEmpty.querySelector(".ro-empty-upload").hidden = true;
    const needsImage = !!(manifest.needs && manifest.needs.image);
    const needsMask = !!(manifest.needs && manifest.needs.mask);
    const needsBrush = needsMask || (manifest.needs && manifest.needs.brush);
    const needsCompositor = !!(manifest.needs && manifest.needs.compositor);
    const needsRoomPlanner = !!(manifest.needs && manifest.needs.room_planner);
    const mr = modeRt();
    syncResultUseButton(current.mode);
    const isInpaint = usesInpaintLayout(current.mode);
    inpaintSourceEmpty.style.display = isInpaint && !mr.image ? "grid" : "none";
    // A different tab must never inherit a live stream from the tab that is
    // currently generating. When this is the active run, restore its last
    // sampler frame over the result stage instead.
    syncSamplerPreviewStage();
    if (current.mode !== "controlnet") {
      controlPrepToken += 1;
      controlPrep.style.display = "none";
    }
    configureInpaintLayout(isInpaint);
    controlWorkImg.style.display = "";
    controlWorkImg.style.objectPosition = "center";
    // The viewport DOM is shared, but its media is not. Always blank the shared
    // elements before restoring the active tab's own runtime preview.
    resetSidePreviews();
    stageBadge.style.display = "";
    syncRecentViewerControls(mr, current.mode);
    compareWrap.style.display = "none"; editBtn.style.display = "none"; composeUseBtn.style.display = "none"; brushCursor.style.display = "none";
    setControlSplitVisible(false);
    resultImg.style.display = "none";
    resultImg.removeAttribute("src");
    mainCompareRenderer?.clear();
    srcCanvas.style.display = "none";
    maskCanvas.style.display = "none";
    maskCanvas.style.pointerEvents = "none";
    const maskModeChanged = maskCanvasMode !== current.mode;
    if (maskModeChanged) {
      maskCanvasMode = current.mode;
      maskRestoreToken += 1;
      maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    }
    if (!needsCompositor && !needsRoomPlanner) disposeBridge();
    if (current.mode === "t2i") {
      resetSidePreviews();
      srcCanvas.style.display = "none";
      maskCanvas.style.display = "none";
      compareWrap.style.display = "none";
      setControlSplitVisible(false);
      editBtn.style.display = "none";
      bridgeHost.classList.remove("show");
      delete bridgeHost.dataset.kind;
      if (viewportResultUrl(mr)) {
        resultImg.src = viewportResultUrl(mr);
        resultImg.style.display = "block";
        stageEmpty.style.display = "none";
      } else {
        resultImg.removeAttribute("src");
        resultImg.style.display = "none";
        stageEmpty.style.display = "flex";
      }
      applyPreviewZooms();
      return;
    }
    if (current.mode === "outpaint") {
      drawSource();
      controlWorkCell.append(srcCanvas);
      srcCanvas.style.display = mr.image ? "block" : "none";
      controlWorkImg.style.display = "none";
      maskCanvas.style.display = "none";
      controlWorkCell.classList.toggle("is-empty", !mr.image);
      const before = recentCompareSource(mr, workingCompareSource("outpaint"));
      setControlResultComparison(viewportResultUrl(mr) ? before : "", viewportResultUrl(mr) || "");
      controlResultCell.classList.toggle("is-empty", !viewportResultUrl(mr));
      setControlSplitVisible(true);
      stageEmpty.style.display = "none";
      syncControlSplitCaptions("outpaint");
      if (!mr.image) restoreStashedImages(manifest, "outpaint");
      applyPreviewZooms();
      return;
    }
    if (isInpaint) {
      const hasSource = !!(mr.image && mr.image.img);
      if (hasSource) {
        const iw = mr.image.img.naturalWidth || mr.image.img.width || 1;
        const ih = mr.image.img.naturalHeight || mr.image.img.height || 1;
        if (srcCanvas.width !== iw) srcCanvas.width = iw;
        if (srcCanvas.height !== ih) srcCanvas.height = ih;
        if (maskCanvas.width !== iw || maskCanvas.height !== ih) {
          maskCanvas.width = iw;
          maskCanvas.height = ih;
        }
        srcCanvas.style.display = "block";
        maskCanvas.style.display = "block";
        maskCanvas.style.pointerEvents = modeParams(state, current.mode)._editorOpen ? "auto" : "none";
        if (modeParams(state, current.mode)._editorOpen) prepareMaskRaster();
        drawSource();
        if (maskModeChanged) restoreMaskFromStash(current.mode, maskRestoreToken);

        setMainCompareSources(recentCompareSource(mr, mr.image.url), viewportResultUrl(mr));
        compareWrap.style.display = !modeParams(state, current.mode)._editorOpen && viewportResultUrl(mr) ? "block" : "none";
        editBtn.style.display = "none";
        stageEmpty.style.display = stageIsResultOnly() && !viewportResultUrl(mr) ? "flex" : "none";
        setCompare(50);
      } else {
        srcCanvas.style.display = "none";
        maskCanvas.style.display = "none";
        compareWrap.style.display = "none";
        stageEmpty.style.display = "flex";
      }
      if (!hasSource) restoreStashedImages(manifest, current.mode);
      applySourcePreviews();
      showSaveOverlay(false);
      applyPreviewZooms();
      return;
    }
    if (current.mode === "controlnet") {
      const params = modeParams(state, "controlnet", manifest);
      if (params._editorOpen) {
        mountBridge("control_editor", manifest, params, { mode: "controlnet" });
        showSaveOverlay(false);
        return;
      }
      disposeBridge(); showSaveOverlay(false);
      const preparedPreview = mr.controlPreview || "";
      const controlPreview = preparedPreview || mr.image?.url || "";
      controlWorkImg.src = controlPreview || "";
      const controlCompareSource = state.singleViewport
        ? (controlPreview || mr.image?.url || "")
        : (mr.image?.url || controlPreview || "");
      setControlResultComparison(recentCompareSource(mr, controlCompareSource), viewportResultUrl(mr) || "");
      controlWorkCell.classList.toggle("is-empty", !controlPreview);
      controlResultCell.classList.toggle("is-empty", !viewportResultUrl(mr));
      // ControlNet always owns its paired CONTROL / RESULT viewport, including
      // the initial empty state before a source image has been supplied.
      if (!controlPreview && !viewportResultUrl(mr)) showEmptyControlSplit();
      setControlSplitVisible(true);
      setControlCompare(50);
      stageEmpty.style.display = "none";
      syncControlSplitCaptions("controlnet");
      if (!mr.image?.img) restoreStashedImages(manifest, "controlnet");
      applySourcePreviews(); applyPreviewZooms();
      return;
    }
    if (current.mode === "i2i") {
      disposeBridge(); showSaveOverlay(false);
      renderI2ISplit();
      if (!mr.image?.img) restoreStashedImages(manifest, "i2i");
      applySourcePreviews();
      applyPreviewZooms();
      return;
    }
    // For FaceSwap (manual brush), mask canvas visibility is driven by the per-tab _brushOn flag.
    // Brush is implicit for every mode that asks for mask/brush in its manifest;
    // FaceSwap no longer has a Manual-mask toggle.
    const brushOn = needsBrush;
    const editingInpaintMask = usesInpaintLayout(current.mode) && brushOn;
    const hasTabResult = !!viewportResultUrl(mr) && (!needsImage || !!mr.image);
    if (editingInpaintMask && needsImage && mr.image) {
      srcCanvas.style.display = "block";
      maskCanvas.style.display = "block";
    } else if (hasTabResult && needsImage) {
      const compareSource = current.mode === "outpaint" ? (ensureOutpaintCompareSource() || mr.image.url) : mr.image.url;
      setMainCompareSources(recentCompareSource(mr, compareSource), viewportResultUrl(mr));
      compareWrap.style.display = "block";
      editBtn.style.display = "none";
      setCompare(50);
    } else if (hasTabResult && !needsCompositor && !needsRoomPlanner) {
      resultImg.src = viewportResultUrl(mr);
      resultImg.style.display = "block";
    } else if (needsImage && mr.image) {
      srcCanvas.style.display = "block";
      const showMaskPreview = usesInpaintLayout(current.mode) && needsMask;
      maskCanvas.style.display = (showMaskPreview || brushOn) ? "block" : "none";
    }
    maskCanvas.style.pointerEvents = brushOn ? "auto" : "none";
    const showEmpty = !hasTabResult && !(needsImage && mr.image) && !needsCompositor && !needsRoomPlanner;
    stageEmpty.style.display = showEmpty ? "flex" : "none";
    if (needsImage && mr.image) {
      drawSource();
      if (maskModeChanged) restoreMaskFromStash(current.mode, maskRestoreToken);
    }
    if (needsImage && !mr.image) restoreStashedImages(manifest, current.mode);
    applySourcePreviews();
    if (needsCompositor || needsRoomPlanner) {
      const params = modeParams(state, current.mode, manifest);
      // Compose and Paint editors are launched independently on demand.
      const isCompositorMode = needsCompositor && (current.mode === "compose" || current.mode === "paint");
      const isRoomMode = needsRoomPlanner && current.mode === "room_3d";
      const skipAutoMount = (isCompositorMode || isRoomMode) && !params._editorOpen;
      if (!skipAutoMount) {
        mountBridge(needsCompositor ? "compositor" : "room_planner", manifest, params, isCompositorMode ? {
          mode: current.mode,
          startMode: current.mode === "paint" ? "paint" : null,
          editorMode: current.mode,
          projectJson: params._compositorJson || "{}",
        } : {});
      } else {
        // Composer is closed → show the saved preview as a still image in the
        // viewport (so user sees what will be sent to generation). If there's
        // no preview yet, show the standard empty stage.
        showSaveOverlay(false);
        if (isCompositorMode && !mr.compositorPreview) ensureCompositorPreview(current.mode, params);
        if (isRoomMode && !mr.roomPreview) mr.roomPreview = roomPreviewFromScene(params._sceneJson);
        const stillPreview = isRoomMode ? (mr.roomPreview || "") : (mr.compositorImport?.preview || mr.compositorPreview || "");
        if (current.mode === "compose") {
          renderComposeGenerationSplit(manifest);
          applySourcePreviews();
          return;
        }
        if (isRoomMode || current.mode === "paint") {
          renderRoomGenerationSplit(stillPreview, current.mode);
          return;
        }
        if (current.mode === "paint" && !viewportResultUrl(mr) && !readCompositorProject(params._compositorJson).layers?.length) {
          resultImg.style.display = "none";
          stageEmpty.style.display = "flex";
          syncCanvasOutline();
          return;
        }
        if (viewportResultUrl(mr) && stillPreview) {
          setMainCompareSources(recentCompareSource(mr, stillPreview), viewportResultUrl(mr));
          compareWrap.style.display = "block";
          editBtn.style.display = "none";
          setCompare(50);
          stageEmpty.style.display = "none";
        } else if (viewportResultUrl(mr)) {
          resultImg.src = viewportResultUrl(mr);
          resultImg.style.display = "block";
          stageEmpty.style.display = "none";
        } else if (stillPreview) {
          resultImg.src = stillPreview;
          resultImg.style.display = "block";
          stageEmpty.style.display = "none";
        } else {
          resultImg.removeAttribute("src");
          resultImg.style.display = "none";
          stageEmpty.style.display = "flex";
        }
      }
    } else {
      showSaveOverlay(false);
    }
    applyPreviewZooms();
  }
  /* Save overlay — captures the active Compose/Paint project, closes its editor,
   * and returns that mode to its own preview viewport. */
  const saveOverlayBtn = el("div", "ro-save-overlay", { text: "✓ Save" });
  saveOverlayBtn.style.display = "none";
  stage.appendChild(saveOverlayBtn);
  saveOverlayBtn.addEventListener("click", () => {
    if (rt().bridge?.kind === "room_planner") closeRoomPlannerEditor();
    else if (rt().bridge?.kind === "control_editor") closeControlEditor();
    else closeCompositorEditor();
  });
  function showSaveOverlay(on, label = "✓ Save") {
    const roomEditorOpen = !!on && rt().bridge?.kind === "room_planner";
    const compositorEditorOpen = !!on
      && rt().bridge?.kind === "compositor"
      && ["compose", "paint"].includes(rt().bridge?.mode);
    roomActions.style.display = roomEditorOpen ? "grid" : "none";
    roomHistoryActions.style.display = roomEditorOpen ? "grid" : "none";
    compositorActions.style.display = compositorEditorOpen ? "grid" : "none";
    saveOverlayBtn.textContent = label;
    const controlStudioOpen = rt().bridge?.kind === "control_editor" && rt().bridge.handle?.editor?.studio;
    saveOverlayBtn.style.display = on && !roomEditorOpen && !compositorEditorOpen && !controlStudioOpen ? "block" : "none";
  }
  roomSaveBtn.addEventListener("click", () => closeRoomPlannerEditor());
  compositorAddBtn.addEventListener("click", () => {
    const bridge = rt().bridge;
    if (bridge?.kind !== "compositor" || !["compose", "paint"].includes(bridge.mode)) return;
    bridge.handle?.addImage?.();
  });
  compositorSaveBtn.addEventListener("click", async () => {
    const label = compositorSaveBtn.textContent;
    compositorSaveBtn.disabled = true;
    compositorSaveBtn.textContent = "Saving";
    try { await closeCompositorEditor(); }
    finally {
      compositorSaveBtn.disabled = false;
      compositorSaveBtn.textContent = label;
    }
  });
  roomUndoBtn.addEventListener("click", () => {
    const handle = rt().bridge?.kind === "room_planner" ? rt().bridge.handle : null;
    handle?.undo?.();
  });
  roomRedoBtn.addEventListener("click", () => {
    const handle = rt().bridge?.kind === "room_planner" ? rt().bridge.handle : null;
    handle?.redo?.();
  });
  const { closeCompositorEditor, closeRoomPlannerEditor, closeControlEditor } = createEditorLifecycle({
    getMode: () => current?.mode,
    getBridge: () => rt().bridge,
    getParams: () => modeParams(state, current.mode, current._manifest),
    projectFingerprint: compositorProjectFingerprint,
    getClosingControl: kind => kind === "room_planner"
      ? roomSaveBtn.getRootNode().activeElement || document.activeElement : document.activeElement,
    onError: error => setStatus("err", `Save failed. Editor kept open; retry Save and close. ${error.message || error}`),
    onClose(closingControl) {
      persist();
      refreshGenerateState();
      disposeBridge();
      showSaveOverlay(false);
      // Edit changes project state, not the settings schema. Keep controls,
      // disclosure state and scroll position; refresh only their current values.
      panelRefreshers.forEach(refresh => refresh());
      refreshSlots();
      syncModeSettingsVisibility();
      if (current?._manifest) setupStage(current._manifest);
      restoreEditorEntryFocus(closingControl);
    },
  });
  async function clearCurrentModeContent() {
    const mode = current.mode;
    if (mode === "t2i") {
      clearT2iCanvas();
      return;
    }
    const manifest = current._manifest;
    const params = modeParams(state, mode, manifest);
    const mr = modeRt(mode);
    if (mode === "room_3d" && mr.bridge?.kind === "room_planner" && params._editorOpen) {
      await clearRoomPlannerScene();
      refreshGenerateState();
      return;
    }
    // Discard the mounted editor before resetting its saved content, so a later
    // Save cannot restore the scene that the user just confirmed clearing.
    params._editorOpen = false;
    disposeBridge();
    showSaveOverlay(false);
    if (mode === "paint") await clearPaintCanvas();
    else if (mode === "room_3d") await clearRoomPlannerScene();
    else if (mode === "compose") {
      params._compositorJson = "{}";
      params.compositorPreview = null;
      resetComposeRatioState(params);
      delete rt().compositorPreview;
      mr._geometryPreviewToken = (mr._geometryPreviewToken || 0) + 1;
      mr.compositorPreviewToken = (mr.compositorPreviewToken || 0) + 1;
      mr.composeExactSourceToken = (mr.composeExactSourceToken || 0) + 1;
      mr.composeMaskPreviewToken = (mr.composeMaskPreviewToken || 0) + 1;
      if (mr.composeMaskPreviewTimer) clearTimeout(mr.composeMaskPreviewTimer);
      mr.compositorPreview = "";
      mr.compositorPreviewProject = "";
      mr.compositorPreviewPendingProject = "";
      mr.composeMaskSource = "";
      mr.composeMaskSourceProject = "";
    }
    if (mode === "outpaint") {
      ["_opExt", "_opSourceW", "_opSourceH", "_opOutW", "_opOutH", "op_preset", "op_anchor"]
        .forEach(key => delete params[key]);
    }
    clearSourceImage();
    clearReferenceImage();
    persist();
    panelRefreshers.length = 0;
    sideScroll.innerHTML = "";
    buildPanel(sideScroll, mode, manifest);
    setupStage(manifest);
    refreshGenerateState();
    setStatus("ok", "Mode content cleared");
  }
  function clearT2iCanvas() {
    if (current?.mode !== "t2i") return;
    clearModeResult("t2i", { retainComparison: false });
    persist();
    setupStage(current._manifest);
    refreshGenerateState();
    setStatus("ok", "Generated image cleared");
  }
  async function clearPaintCanvas() {
    if (current?.mode !== "paint") return;
    const params = modeParams(state, "paint", current._manifest);
    const activeBridge = rt().bridge;
    const handle = activeBridge?.kind === "compositor" && activeBridge.mode === "paint"
      ? activeBridge.handle
      : null;
    try {
      if (handle?.editor?.restorePromise) await handle.editor.restorePromise;
      handle?.clearAll?.();
      // clearCanvas intentionally preserves document size. Paint's side
      // controls, however, must return to their new-document 1024px state.
      handle?.resizeCanvas?.(1024, 1024, 0, 0);
    } catch (error) {
      setStatus("err", "Clear failed: " + (error.message || error));
      return;
    }

    // Drop both the serialized project and all Paint-only canvas/result
    // state. This makes Clear deterministic even when the editor is closed.
    params._compositorJson = "{}";
    params.compositorPreview = null;
    ["_paint_size", "_opExt", "_opSourceW", "_opSourceH", "_opOutW", "_opOutH", "op_preset", "op_anchor", "op_snap", "op_last_snap"]
      .forEach((key) => delete params[key]);
    const paintRt = modeRt("paint");
    paintRt._geometryPreviewToken = (paintRt._geometryPreviewToken || 0) + 1;
    paintRt.compositorPreview = "";
    paintRt.compositorPreviewProject = "";
    paintRt.compositorPreviewPendingProject = "";
    clearModeResult("paint");
    persist();
    paintRt._outpaintRefresh?.();
    if (!params._editorOpen && current?.mode === "paint" && current._manifest) setupStage(current._manifest);
  }
  async function clearRoomPlannerScene() {
    if (!current || current.mode !== "room_3d") return;
    const params = modeParams(state, "room_3d", current._manifest);
    const handle = rt().bridge?.kind === "room_planner" ? rt().bridge.handle : null;
    if (handle?.clear) {
      await handle.clear();
    } else {
      // No live editor: discard the persisted scene. Old server-side files
      // are harmless because the empty state no longer references them.
      params._sceneJson = "{}";
    }
    modeRt("room_3d").roomPreview = "";
    clearModeResult("room_3d", { retainComparison: false });
    persist();
    setStatus("ok", "Room 3D scene cleared");
    if (!params._editorOpen && current?.mode === "room_3d" && current._manifest) setupStage(current._manifest);
  }
  async function restoreStashedImages(manifest, restoreMode) {
    const stash = modeStash(restoreMode);
    if (!stash.image && !stash.refImage) return;
    const mr = modeRt(restoreMode);
    if (mr.stashRestorePromise) return mr.stashRestorePromise;
    const finishPreparation = restoreMode === "controlnet" ? beginImagePreparation(restoreMode) : null;
    mr.stashRestorePromise = (async () => {
      if (stash.image) {
        try {
          const url = api.apiURL(`/view?filename=${encodeURIComponent(stash.image)}&type=input&t=${Date.now()}`);
          const blob = await (await fetch(url)).blob();
          const file = new File([blob], stash.image, { type: blob.type || "image/png" });
          const restoredMask = stash.maskFile
            ? api.apiURL(inputAssetViewUrl(stash.maskFile, { subfolder: "" }))
            : stash.maskData;
          await loadSourceImage(file, { skipUpload: true, preserveResult: true, restoreMask: restoredMask, mode: restoreMode, restoringStash: true });
        } catch (e) { console.warn("[Multinode] failed to restore source:", e); stash.image = ""; persist(); }
      }
      if (stash.refImage) {
        try {
          const url = api.apiURL(`/view?filename=${encodeURIComponent(stash.refImage)}&type=input&t=${Date.now()}`);
          const blob = await (await fetch(url)).blob();
          const file = new File([blob], stash.refImage, { type: blob.type || "image/png" });
          await loadReferenceImage(file, null, { skipUpload: true, mode: restoreMode });
        } catch (e) { console.warn("[Multinode] failed to restore reference:", e); stash.refImage = ""; persist(); }
      }
    })().finally(() => { mr.stashRestorePromise = null; finishPreparation?.(); });
    return mr.stashRestorePromise;
  }
  async function controlImageIsCurrent(params, source) {
    const filename = params._controlImageFile;
    if (!source?.file || !filename) return false;
    if (source.controlImageFile !== filename) try {
      // Working upload names can be overwritten by another workflow. Compare
      // bytes with the editor's immutable upload before trusting saved maps.
      const response = await fetch(api.apiURL(`/view?filename=${encodeURIComponent(filename)}&subfolder=multinode_control_editor&type=input`));
      if (!response.ok) return false;
      const [currentBytes, cachedBytes] = await Promise.all([source.file.arrayBuffer(), response.arrayBuffer()]);
      const current = new Uint8Array(currentBytes), cached = new Uint8Array(cachedBytes);
      if (current.length !== cached.length || !current.every((byte, i) => byte === cached[i])) return false;
      source.controlImageFile = filename;
    } catch { return false; }
    try {
      const layers = JSON.parse(params.control_layers_json || "{}");
      if (layers.depth?.v) return !!params.control_depth_cache;
      return Array.isArray(JSON.parse(params.control_pose_json || "{}").people);
    } catch { return false; }
  }
  function beginImagePreparation(mode) {
    const pending = modeRt(mode).pendingPreparations ||= new Set();
    const token = {};
    pending.add(token);
    refreshGenerateState();
    return () => {
      pending.delete(token);
      refreshGenerateState();
    };
  }
  async function prepareControlImage(file, params, controlMode = null) {
    const controlRt = modeRt("controlnet");
    const sourceImage = controlRt.image;
    if (file && sourceImage && sourceImage.file !== file) throw new Error("ControlNet: pose reference changed; try again");
    const preparation = {};
    const isCurrent = () => controlRt.image === sourceImage && controlRt.controlPreparation === preparation && !preparation.stale;
    const applyData = (data, preview = "") => {
      if (!isCurrent()) return;
      params._controlImageFile = data.image_file || params._controlImageFile || "";
      if (file && sourceImage) sourceImage.controlImageFile = data.image_file;
      params.control_pose_json = data.pose_json || "{}";
      params.control_layers_json = data.layers_json || "{}";
      params.control_depth_cache = data.depth_cache || "";
      params.control_skeleton_only = data.skeleton_only === true;
      refreshControlPrompt();
      controlRt.refreshControlMode?.();
      if (preview) {
        controlRt.controlPreview = preview;
      }
      persist();
    };
    controlRt.controlPreparation = preparation;
    controlRt.refreshControlMode?.();
    let host, handle;
    const finishPreparation = beginImagePreparation("controlnet");
    try {
      handle = rt().bridge?.kind === "control_editor" ? rt().bridge.handle : null;
      if (!handle) {
        await ensureHeavyModule("controlnet");
        const bridge = window.Multinode_Bridge_Internal;
        if (!bridge?.openControlEditor) throw new Error("internal ControlNet editor is not loaded");
        host = document.createElement("div");
        host.style.cssText = "position:fixed;left:-12000px;top:0;width:1400px;height:760px;opacity:.01;pointer-events:none;z-index:-1;";
        document.body.appendChild(host);
        handle = bridge.openControlEditor(host, {
          imageFile: file ? "" : params._controlImageFile || "",
          poseJson: file ? "" : params.control_pose_json || "",
          layersJson: params.control_layers_json || "",
          depthCache: file ? "" : params.control_depth_cache || "",
          skeletonOnly: false,
          poseEstimator: params.control_pose_model,
          depthModel: params.control_depth_model,
          depthCkpt: params.control_depth_ckpt,
          rmbgModel: params.control_rmbg_model,
          onSave: applyData,
        });
        handle.editor.root.addEventListener("control-settings-change", event => {
          if (!isCurrent()) return;
          params.control_layers_json = event.detail;
          refreshControlPrompt(); controlRt.refreshControlMode?.(); persist();
        });
      }
      preparation.handle = handle;
      await handle.ready;
      if (!isCurrent()) return;
      if (file) await handle.loadFile(file);
      if (!isCurrent()) return;
      if (controlMode) await handle.editor.selectControlMode(controlMode);
      if (!isCurrent()) return;
      await handle.save();
    } finally {
      if (host) {
        try { handle?.dispose?.(); } catch {}
        host.remove();
      }
      if (controlRt.controlPreparation === preparation) delete controlRt.controlPreparation;
      controlRt.refreshControlMode?.();
      finishPreparation();
    }
  }
  function syncMaskPreview() {
    const mode = current?.mode;
    if (!usesInpaintLayout(mode)) root.classList.remove("ro-face-mask-adjusting");
    const params = usesInpaintLayout(mode) ? modeParams(state, mode, manifestForMode(mode) || {}) : null;
    faceMaskFilter.configure(params ? {
      expand: mode === "faceswap" ? params.face_mask_expand : params.inpaint_mask_expand,
      blend: params.mask_blend,
    } : null, !params?._editorOpen);
  }
  function faceMaskSettings(params) {
    return {
      face_detector: params.face_detector,
      face_detail_detector: params.face_detail_detector,
      mask_blend: 0, // Detection supplies the base; live adjustments are local.
    };
  }
  function refreshFaceMaskControls() {
    const params = modeParams(state, "faceswap", manifestForMode("faceswap") || {});
    const manual = params.face_mask_mode === "manual";
    faceMaskAuto.classList.toggle("is-active", !manual);
    faceMaskManual.classList.toggle("is-active", manual);
    faceMaskAuto.setAttribute("aria-pressed", String(!manual));
    faceMaskManual.setAttribute("aria-pressed", String(manual));
    faceMaskStatus.textContent = modeRt("faceswap").faceMaskStatus || "";
    faceMaskStatus.hidden = !faceMaskStatus.textContent;
  }
  function setFaceMaskMode(mode) {
    const params = modeParams(state, "faceswap", manifestForMode("faceswap") || {});
    const mr = modeRt("faceswap");
    params.face_mask_mode = mode;
    if (mode === "manual" && current?.mode === "faceswap") ++maskRestoreToken;
    mr.faceMaskToken = (mr.faceMaskToken || 0) + 1;
    mr.faceMaskJob = null;
    mr.faceMaskStatus = "";
    // Manual keeps the visible mask so the detected contour can be corrected.
    persist(); refreshFaceMaskControls();
    if (mode === "auto" && mr.image) {
      mr.faceMaskKey = "";
      prepareFaceMask().catch(error => {
        if (current?.mode === "faceswap") setStatus("err", error.message || String(error));
      });
    }
  }
  async function prepareFaceMask() {
    const mr = modeRt("faceswap");
    const params = modeParams(state, "faceswap", manifestForMode("faceswap") || {});
    const source = mr.image;
    if (!source || params.face_mask_mode === "manual") return;
    const settings = faceMaskSettings(params);
    const key = JSON.stringify(settings);
    if (mr.faceMaskKey === key && mr.faceMaskSource === source) return;
    if (mr.faceMaskJob?.source === source && mr.faceMaskJob.key === key) return mr.faceMaskJob.promise;
    const token = (mr.faceMaskToken || 0) + 1;
    mr.faceMaskToken = token;
    const fresh = () => mr.faceMaskToken === token && mr.image === source && params.face_mask_mode !== "manual"
      && JSON.stringify(faceMaskSettings(params)) === key;
    mr.faceMaskStatus = "Detecting face…";
    refreshFaceMaskControls();
    const finishPreparation = beginImagePreparation("faceswap");
    const promise = (async () => {
      try {
        // Immutable upload: overlapping source changes cannot overwrite bytes
        // while the detection request reads them.
        const imageFile = await uploadBlob(source.file, `rms_faceswap_${node.id}_detect.png`, { overwrite: false });
        if (!fresh()) return;
        const response = await api.fetchApi("/multinode/faceswap/detect", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image_file: imageFile, ...settings }),
        });
        const data = await response.json();
        if (!fresh()) return;
        if (!response.ok || !data.ok) throw new Error(data.error || "FaceSwap detection failed");
        const preview = new Image();
        preview.src = api.apiURL(inputAssetViewUrl(data.mask_file, { subfolder: "", cacheKey: data.signature }));
        await preview.decode();
        if (!fresh()) return;
        const stash = modeStash("faceswap");
        mr.maskSnapshotToken = (mr.maskSnapshotToken || 0) + 1;
        mr.pendingMaskCanvas = null;
        stash.maskFile = data.mask_file; stash.maskData = "";
        params._faceMaskSettings = key;
        mr.faceMaskKey = key; mr.faceMaskSource = source;
        mr.faceMaskStatus = data.has_mask ? "Mask ready · use the brush to correct it" : "No face found · choose Manual mask";
        clearModeResult("faceswap");
        if (current?.mode === "faceswap" && maskCanvasMode === "faceswap") {
          ++maskRestoreToken;
          const ctx = maskCanvas.getContext("2d");
          ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
          drawRestoredMask(ctx, preview, maskCanvas.width, maskCanvas.height, true);
          setMainCompareAfter(viewportResultUrl(modeRt("faceswap")));
        }
        persist();
      } catch (error) {
        if (!fresh()) return;
        mr.faceMaskStatus = `FaceSwap: ${error.message || error}`;
        throw error;
      } finally {
        if (mr.faceMaskToken === token) { mr.faceMaskJob = null; refreshFaceMaskControls(); }
        finishPreparation();
      }
    })();
    mr.faceMaskJob = { source, key, promise };
    return promise;
  }
  function manifestForMode(mode) {
    return current?.mode === mode
      ? current._manifest
      : REG.modes.find((item) => item.mode === mode);
  }
  function resetSourceRatioForNewImage(loadMode, img) {
    if (!loadMode || !img) return;
    const iw = Math.max(1, Math.round(Number(img.naturalWidth || img.width) || 1));
    const ih = Math.max(1, Math.round(Number(img.naturalHeight || img.height) || 1));
    const params = modeParams(state, loadMode, manifestForMode(loadMode) || {});
    if (loadMode === "outpaint") {
      params.op_preset = "original";
      params._opExt = { t: 0, b: 0, l: 0, r: 0 };
      params._opSourceW = iw;
      params._opSourceH = ih;
      params._opOutW = iw;
      params._opOutH = ih;
    }
  }
  function resetComposeRatioState(params, width = 0, height = 0) {
    if (!params) return;
    params._compose_ratio = "none";
    const w = Math.max(0, Math.round(Number(width) || 0));
    const h = Math.max(0, Math.round(Number(height) || 0));
    if (w > 0 && h > 0) {
      params._compose_original_w = w;
      params._compose_original_h = h;
      params._compose_canvas_w = w;
      params._compose_canvas_h = h;
    } else {
      delete params._compose_original_w;
      delete params._compose_original_h;
      delete params._compose_canvas_w;
      delete params._compose_canvas_h;
    }
  }
  async function loadInputSourceImage(file, opts = {}) {
    const mode = opts.mode || modeKey();
    if (mode === "controlnet") return loadReferenceImage(file, null, { ...opts, mode });
    return loadSourceImage(file, { ...opts, mode });
  }
  async function loadSourceImage(file, opts = {}) {
    if (disposed) return;
    if (upscaleFolder.preparing && !opts.folderBatch) return;
    if ((opts.mode || modeKey()) === "upscale" && !opts.folderBatch && !opts.restoringStash) upscaleFolder.select([]);
    const loadMode = opts.mode || modeKey();
    const finishPreparation = ["faceswap", "controlnet"].includes(loadMode) ? beginImagePreparation(loadMode) : null;
    return new Promise((resolve, reject) => {
      const mr = modeRt(loadMode);
      const sourceToken = mr.sourceLoadToken = (mr.sourceLoadToken || 0) + 1;
      const img = new Image();
      const url = createInputObjectUrl(file);
      decodingInputUrls.add(url);
      img.onerror = () => {
        releaseInputObjectUrl(url);
        if (opts.folderBatch) reject(new Error("Cannot read image"));
        else { setStatus("err", "Cannot read image"); resolve(); }
      };
      const onLoad = async () => {
        if (disposed || mr.sourceLoadToken !== sourceToken) { releaseInputObjectUrl(url); resolve(); return; }
        if (opts.restoringStash && loadMode === "outpaint") {
          const params = modeParams(state, "outpaint");
          const iw = img.naturalWidth || img.width || 0;
          const ih = img.naturalHeight || img.height || 0;
          const sourceW = Math.round(Number(params._opSourceW) || 0);
          const sourceH = Math.round(Number(params._opSourceH) || 0);
          const outW = Math.round(Number(params._opOutW) || 0);
          const outH = Math.round(Number(params._opOutH) || 0);
          const oldOutpaintSourceName = String(file?.name || "").includes(`rms_one_${node.id}_outpaint_src`);
          if (oldOutpaintSourceName && outW > 0 && outH > 0 && (iw === outW && ih === outH) && (iw !== sourceW || ih !== sourceH)) {
            releaseInputObjectUrl(url);
            const stash = modeStash("outpaint");
            stash.image = "";
            stash.maskFile = "";
            stash.maskData = "";
            persist();
            console.warn("[Multinode] skipped stale outpaint extended source restore:", file.name);
            resolve();
            return;
          }
        }
        let preparationOk = true;
        // A new source invalidates only this tab's old generated comparison.
        if (!opts.preserveResult) {
          clearModeResult(loadMode, { retainComparison: false });
          mr.previewZoom = {};
          persist();
        }
        // Inpaint alone keeps its mask when a new source arrives: the working
        // loop there is re-running the same edit on a fresh picture, and the
        // mask is hand-painted work that a re-upload should not throw away.
        // "Clear mask" and removing the source are the two ways to drop it.
        const keepsMask = loadMode === "inpaint";
        if (!opts.restoringStash && !opts.preserveResult) {
          resetSourceRatioForNewImage(loadMode, img);
          if (!keepsMask) {
            const stash = modeStash(loadMode);
            stash.maskFile = "";
            stash.maskData = "";
          }
          persist();
        }
        mr.image = { img, file, url };
        if (loadMode === "upscale") {
          mr.image.upscaleSource = upscaleSourceIdentity(file, modeStash(loadMode).upscaleSource, opts.restoringStash);
          // Never carry a previous file's name or destination into a new source.
          if (!opts.restoringStash) delete modeStash(loadMode).upscaleSource;
        }
        decodingInputUrls.delete(url);
        releaseUnusedInputUrls();
        const loadedSource = mr.image;
        if (loadMode === "controlnet" && !opts.preserveResult) {
          delete mr.controlPreview;
        }
        if (loadMode === "faceswap") {
          mr.faceMaskToken = (mr.faceMaskToken || 0) + 1;
          mr.maskSnapshotToken = (mr.maskSnapshotToken || 0) + 1;
          mr.pendingMaskCanvas = null;
          mr.faceMaskJob = null; mr.faceMaskKey = ""; mr.faceMaskStatus = "";
        }
        const isActiveMode = !!current && current.mode === loadMode;
        let activeMaskToken = maskRestoreToken;
        if (isActiveMode && loadMode === "controlnet") {
          // Replace the paired preview immediately, before upload/depth awaits.
          // The generic source canvas would otherwise cover the old split view.
          refreshSourcePills();
          refreshSlots();
          setupStage(current._manifest);
        }
        if (isActiveMode && loadMode !== "controlnet") {
          activeMaskToken = ++maskRestoreToken;
          // Resizing a canvas wipes it, so a mask that has to survive is copied
          // out first and drawn back after — stretched to the new source, the
          // same way `restoreMaskFromStash` handles a size change.
          const carriedMask = keepsMask && maskCanvasMode === loadMode && maskCanvasHasPaint()
            ? copyMaskCanvas()
            : null;
          maskCanvasMode = loadMode;
          srcCanvas.width = img.naturalWidth; srcCanvas.height = img.naturalHeight;
          maskCanvas.width = img.naturalWidth; maskCanvas.height = img.naturalHeight;
          const maskCtx = maskCanvas.getContext("2d");
          maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
          if (carriedMask) {
            drawRestoredMask(maskCtx, carriedMask, maskCanvas.width, maskCanvas.height, usesInpaintLayout(loadMode));
            snapshotMask();
          } else if (keepsMask && !opts.restoreMask) {
            // The canvas can be blank while the stash still holds the mask: the
            // tab was entered moments ago and its async restore has not landed.
            restoreMaskFromStash(loadMode, activeMaskToken);
          }
          srcCanvas.style.display = "block";
          const needsMask = !!(current._manifest && current._manifest.needs && current._manifest.needs.mask);
          const brushOn = !!(current._manifest?.needs?.mask || current._manifest?.needs?.brush);
          const showMaskPreview = usesInpaintLayout(loadMode) && needsMask;
          maskCanvas.style.display = (showMaskPreview || brushOn) ? "block" : "none";
          maskCanvas.style.pointerEvents = brushOn ? "auto" : "none";
          stageEmpty.style.display = "none";
          drawSource();
        }
        // restore drawn mask if we have one stashed
        if (opts.restoreMask && isActiveMode) {
          await restoreMaskFromStash(loadMode, activeMaskToken);
        }
        // persist by uploading once
        if (!opts.skipUpload) {
          try {
            const name = await uploadBlob(file, `rms_one_${node.id}_${loadMode}_src.png`);
            if (disposed || mr.image !== loadedSource) { resolve(); return; }
            const stash = modeStash(loadMode); stash.image = name;
            if (loadMode === "upscale") stash.upscaleSource = {image: name, ...loadedSource.upscaleSource};
            persist();
            loadedSource.uploadedName = name;
          } catch (e) { console.warn("[Multinode] upload failed:", e); }
        } else {
          loadedSource.uploadedName = file.name;
        }
        if (disposed || mr.image !== loadedSource) { resolve(); return; }
        if (loadMode === "faceswap" && mr.image === loadedSource) {
          const params = modeParams(state, "faceswap", manifestForMode("faceswap") || {});
          // An existing hand-painted mask from older versions is user work.
          if (opts.restoringStash && opts.restoreMask && !params._faceMaskSettings) params.face_mask_mode = "manual";
          if (opts.restoringStash && opts.restoreMask && params._faceMaskSettings === JSON.stringify(faceMaskSettings(params))) {
            mr.faceMaskKey = params._faceMaskSettings; mr.faceMaskSource = loadedSource;
          }
          try { await prepareFaceMask(); }
          catch (error) {
            preparationOk = false;
            if (current?.mode === "faceswap") setStatus("err", error.message || String(error));
          }
        }
        if (loadMode === "controlnet") {
          const controlManifest = current?.mode === "controlnet" ? current._manifest : REG.modes.find((item) => item.mode === "controlnet");
          const params = modeParams(state, "controlnet", controlManifest || {});
          const needsDetection = !opts.preserveResult || !await controlImageIsCurrent(params, loadedSource);
          if (needsDetection || !mr.controlPreview) {
            delete mr.controlPreview;
            const prepToken = ++controlPrepToken;
            const editorOwnsProgress = rt().bridge?.kind === "control_editor";
            if (editorOwnsProgress) controlPrep.style.display = "none";
            else {
              controlPrepLabel.textContent = "Calculating…";
              controlPrep.style.display = "flex";
            }
            setStatus("busy", "Calculating…");
            // Rebuild a missing display preview from saved maps and the edited
            // pose. Loading the file again would erase the rig and redetect it.
            try { await prepareControlImage(needsDetection ? file : null, params); }
            catch (error) {
              preparationOk = false;
              console.error("[Multinode] ControlNet preparation failed:", error);
              setStatus("err", `ControlNet: ${error.message || error}`);
            } finally {
              if (!editorOwnsProgress && prepToken === controlPrepToken) controlPrep.style.display = "none";
            }
          }
        }
        if (loadMode === "controlnet" && mr.image !== loadedSource) { resolve(); return; }
        if (preparationOk) setStatus("ok", "image loaded");
        if (isActiveMode) {
          refreshSourcePills();
          refreshSlots();
          if (current?._manifest) setupStage(current._manifest);
        }
        resolve();
      };
      img.onload = () => { onLoad().catch((error) => {
        decodingInputUrls.delete(url);
        if (mr.image?.url !== url) releaseInputObjectUrl(url);
        reject(error);
      }); };
      img.src = url;
    }).finally(() => finishPreparation?.());
  }
  function clearSourceImage() {
    if (upscaleFolder.preparing) return;
    if (current?.mode === "upscale") upscaleFolder.select([]);
    const mr = modeRt();
    if (current?.mode === "faceswap") {
      mr.faceMaskToken = (mr.faceMaskToken || 0) + 1;
      mr.faceMaskJob = null; mr.faceMaskKey = ""; mr.faceMaskStatus = "";
    }
    mr.maskSnapshotToken = (mr.maskSnapshotToken || 0) + 1;
    mr.pendingMaskCanvas = null;
    mr.sourceLoadToken = (mr.sourceLoadToken || 0) + 1;
    mr.image = null;
    clearModeResult(undefined, { retainComparison: false });
    releaseUnusedInputUrls();
    const stash = modeStash(); stash.image = ""; stash.maskFile = ""; stash.maskData = ""; persist();
    if (current?.mode === "controlnet") {
      controlPrepToken += 1;
      controlPrep.style.display = "none";
      const params = modeParams(state, "controlnet", current._manifest);
      params._controlImageFile = "";
      params.control_pose_json = '{"canvas_width":512,"canvas_height":512,"people":[]}';
      params.control_layers_json = '{"image":{"v":false,"a":0.3},"skeleton":{"v":true,"a":1},"depth":{"v":false,"a":1}}';
      params.control_depth_cache = "";
      params.control_skeleton_only = false;
      delete modeRt("controlnet").controlPreview;
      modeRt("controlnet").refreshControlMode?.();
      refreshControlPrompt();
      persist();
    }
    maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    srcCanvas.getContext("2d").clearRect(0, 0, srcCanvas.width, srcCanvas.height);
    srcCanvas.style.display = "none"; maskCanvas.style.display = "none";
    resultImg.style.display = "none"; resultImg.removeAttribute("src");
    compareWrap.style.display = "none";
    controlWorkImg.removeAttribute("src"); pairedCompareRenderer?.clear();
    mainCompareRenderer?.clear();
    editBtn.style.display = "none";
    if (current?.mode === "controlnet" || current?.mode === "i2i") showEmptyControlSplit();
    else {
      setControlSplitVisible(false);
      stageEmpty.style.display = "flex";
    }
    inpaintSourceEmpty.style.display = usesInpaintLayout(current?.mode) ? "grid" : "none";
    refreshSlots();
    setStatus(null, "source cleared");
  }
  function clearReferenceImage() {
    const mr = modeRt();
    mr.refImage = null;
    releaseUnusedInputUrls();
    const stash = modeStash(); stash.refImage = ""; persist();
    refreshSlots();
    setStatus(null, modeKey() === "controlnet" ? "image cleared" : "reference cleared");
  }
  async function loadReferenceImage(file, _set, opts = {}) {
    if (disposed) return;
    const loadMode = opts.mode || modeKey();
    const mr = modeRt(loadMode);
    const reference = { file, url: createInputObjectUrl(file) };
    mr.refImage = reference;
    releaseUnusedInputUrls();
    if (loadMode === "controlnet" || loadMode === "faceswap") {
      mr.refImage.img = new Image();
      mr.refImage.img.src = mr.refImage.url;
    }
    if (!opts.skipUpload) {
      try {
        const name = await uploadBlob(file, `rms_one_${node.id}_${loadMode}_ref.png`);
        if (disposed || mr.refImage !== reference) return;
        const stash = modeStash(loadMode); stash.refImage = name; persist();
        mr.refImage.uploadedName = name;
      } catch (e) { console.warn("[Multinode] upload ref failed:", e); }
    } else {
      mr.refImage.uploadedName = file.name;
    }
    if (disposed || mr.refImage !== reference) return;
    setStatus("ok", loadMode === "controlnet" ? "image loaded" : "reference loaded");
    if (current && current.mode === loadMode) refreshSlots();
  }
  function refreshSlots() {
    root.querySelectorAll(".ro-slot-wrap").forEach((w) => w._refresh && w._refresh());
    const mr = modeRt();
    if (mr && typeof mr._outpaintRefresh === "function") mr._outpaintRefresh();
    applySourcePreviews();
  }
  function resetSidePreviews() {
    stageWrap.classList.remove("has-preview");
    previewTop.style.display = "";
    previewTopImg.removeAttribute("src");
    previewBotImg.removeAttribute("src");
    previewTop.classList.add("is-empty");
    previewBot.classList.add("is-empty");
    previewBot.style.display = "none";
    syncSourceSizeCaption(previewTopCap, current?.mode);
    previewBotCap.textContent = "REFERENCE";
    try {
      previewTop.style.removeProperty("--ro-preview-scale");
      previewTop.style.removeProperty("--ro-preview-x");
      previewTop.style.removeProperty("--ro-preview-y");
      previewBot.style.removeProperty("--ro-preview-scale");
      previewBot.style.removeProperty("--ro-preview-x");
      previewBot.style.removeProperty("--ro-preview-y");
    } catch {}
  }
  function applySourcePreviews() {
    // Technical source previews belong to the editor; no optional reference column.
    if (usesInpaintLayout(current?.mode)) {
      stageWrap.classList.remove("has-preview");
      const mr = modeRt(current.mode);
      const hasSource = !!(mr.image && mr.image.url);
      previewTop.classList.toggle("is-empty", !hasSource);
      previewBot.style.display = "none";
      previewBotImg.removeAttribute("src");
      syncTechnicalSourceBadge();
      applyTechnicalPreviewZoom();
      return;
    }
    resetSidePreviews();
  }

  /* ---- outpaint controls ---- */
const OUTPAINT_RATIOS = [["1:1", 1, 1], ["4:3", 4, 3], ["3:4", 3, 4], ["16:9", 16, 9], ["9:16", 9, 16], ["3:2", 3, 2]];
// Keep the default outpaint mask transition in step with RMS Image Loader.
// The Feather control may deliberately request a shorter transition.
const OUTPAINT_MASK_AUTO_FEATHER = 256;

  function snapDim(dim, snap) {
    return snapDimension(dim, snap);
  }

  async function makeLongEdgeResizedFile(srcImg, targetLongEdge, fileName) {
    const source = dimensionsFromImage(srcImg);
    const target = resizeToLongEdgeDimensions(source, targetLongEdge);
    if (!source || !target || (source.w === target.w && source.h === target.h)) {
      return { file: null, dimensions: source };
    }
    // Lanczos, not the canvas filter. The backend resizes the scene render,
    // the control map and the compositor output with Pillow LANCZOS, so the
    // same "Resize to" preset has to produce the same pixels on this side too.
    const canvas = lanczosResizeToCanvas(srcImg, source.w, source.h, target.w, target.h);
    const file = await new Promise((resolve) => canvas.toBlob(
      (blob) => resolve(blob ? new File([blob], fileName, { type: "image/png" }) : null),
      "image/png",
    ));
    if (!file) throw new Error("could not encode resized source image");
    return { file, dimensions: target };
  }

  let activePresetPicker = null;

  function closePresetPicker() {
    if (!activePresetPicker) return false;
    activePresetPicker.classList.remove("is-open");
    activePresetPicker.querySelector(".ro-format-trigger")?.setAttribute("aria-expanded", "false");
    activePresetPicker = null;
    return true;
  }

  function onPresetPickerPointerDown(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (activePresetPicker && (!target || !activePresetPicker.contains(target))) closePresetPicker();
  }
  document.addEventListener("pointerdown", onPresetPickerPointerDown, true);

  function ratioPresetOptions(entries, originalLabel = "Original") {
    const details = {
      "1:1": "Square",
      "4:3": "Landscape",
      "3:4": "Portrait",
      "16:9": "Widescreen",
      "9:16": "Vertical",
    };
    return entries.map(([value, rw, rh]) => ({
      value,
      label: value === "none" || value === "original" ? originalLabel : value,
      detail: details[value] || "",
      ratio: rw && rh ? [rw, rh] : null,
    }));
  }

  function buildPresetPickerRow(parent, pickers, rowClass = "") {
    const row = el("div", "ro-format-pickers" + (rowClass ? ` ${rowClass}` : ""));
    row.style.setProperty("--ro-format-columns", String(Math.max(1, pickers.length)));
    const controls = [];

    for (const picker of pickers) {
      const wrap = el("div", "ro-format-picker ro-settings-picker");
      wrap.dataset.settingHelp = picker.label;
      wrap.dataset.setting = picker.key || picker.label.toLowerCase();
      const label = el("span", "ro-format-trigger-label", { text: picker.label });
      wrap.appendChild(label);
      const binary = picker.options.length === 2 && ["On", "Off"].every(name => picker.options.some(option => option.label === name));
      const options = [];
      let select = null;
      if (binary) {
        wrap.classList.add("ro-forge-binary");
        const segment = el("div", "ro-seg");
        segment.style.gridTemplateColumns = "repeat(2,minmax(0,1fr))";
        segment.setAttribute("role", "group");
        segment.setAttribute("aria-label", picker.label);
        for (const name of ["On", "Off"]) {
          const option = picker.options.find(option => option.label === name);
          const button = el("button", "ro-chip", { type: "button", text: name });
          button.setAttribute("aria-label", `${picker.label}: ${name}`);
          button.title = option.detail || name;
          button.addEventListener("click", async () => { await picker.onSelect(option.value); refresh(); });
          segment.appendChild(button);
          options.push({ button, option });
        }
        wrap.appendChild(segment);
      } else {
        // Native value lists do not expand the inspector when the pointer passes over a field.
        select = el("select", "ro-select ro-settings-select");
        select.setAttribute("aria-label", picker.label);
        picker.options.forEach((option, index) => {
          const item = el("option", null, { text: option.label });
          item.value = String(index);
          if (option.detail) item.title = option.detail;
          select.appendChild(item);
        });
        select.addEventListener("change", async () => {
          const option = picker.options[Number(select.value)];
          if (option) await picker.onSelect(option.value);
          refresh();
        });
        wrap.appendChild(select);
      }
      row.appendChild(wrap);
      // The seed value is a separate, always-visible field next to the seed mode.
      const extra = picker.buildMenu?.();
      if (extra) {
        extra.classList.add("ro-settings-picker-extra");
        row.appendChild(extra);
      }
      controls.push({ picker, select, options });
    }

    function refresh() {
      for (const { picker, select, options } of controls) {
        const selected = picker.getValue();
        const wrap = select?.parentElement || options[0]?.button.parentElement.parentElement;
        if (wrap && wrap.dataset.currentValue !== String(selected)) {
          wrap.dataset.currentValue = String(selected);
        }
        if (select) {
          const index = picker.options.findIndex(option => String(option.value) === String(selected));
          let custom = select.querySelector('[data-current-value]');
          if (index < 0) {
            if (!custom) {
              custom = el("option"); custom.dataset.currentValue = "true";
              custom.value = "current"; custom.disabled = true; select.appendChild(custom);
            }
            custom.textContent = picker.formatValue ? picker.formatValue(selected) : String(selected);
          } else custom?.remove();
          select.value = index < 0 ? "current" : String(index);
          select.title = `${picker.label}: ${picker.formatValue ? picker.formatValue(selected) : (picker.options[index]?.label || selected)}`;
        }
        for (const { button, option } of options) {
          const active = String(option.value) === String(selected);
          button.classList.toggle("is-active", active);
          button.setAttribute("aria-pressed", String(active));
        }
      }
    }
    parent.appendChild(row);
    refresh();
    return refresh;
  }

  function snapPresetPicker(get, set, opts = {}) {
    if (get("op_snap") === undefined) set("op_snap", defaultSnapStep(current?.mode));
    // The UI now has one enabled step. Migrate saved nonzero presets to 16.
    const snap = Number(get("op_snap")) > 0 ? 16 : 0;
    if (Number(get("op_snap")) !== snap) set("op_snap", snap);
    set("op_last_snap", 16);
    return {
      label: "Snap",
      getValue: () => Number(get("op_snap")) || 0,
      formatValue: (value) => Number(value) > 0 ? "On" : "Off",
      options: [
        { value: 0, label: "Off", detail: "Free size" },
        { value: 16, label: "On", detail: "16 px" },
      ],
      onSelect: async (value) => {
        const next = Number(value) > 0 ? 16 : 0;
        set("op_last_snap", 16);
        set("op_snap", next);
        if (opts.onChange) await opts.onChange();
      },
    };
  }

  // Reusable single Snap picker for modes without Size or Ratio controls.
  function buildSnapBlock(parent, get, set, opts) {
    const refresh = buildPresetPickerRow(parent, [snapPresetPicker(get, set, opts)]);
    return { refresh };
  }
  const OUTPAINT_ANCHORS = [["tl", "↖"], ["t", "↑"], ["tr", "↗"], ["l", "←"], ["c", "·"], ["r", "→"], ["bl", "↙"], ["b", "↓"], ["br", "↘"]];
  function readCompositorProject(raw) {
    try { return typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {}); }
    catch { return {}; }
  }


  function withComposeOriginalOutputSize(rawProject) {
    const project = readCompositorProject(rawProject);
    if (!project || !Array.isArray(project.layers)) return rawProject || "{}";
    project.cropOutputSize = "original";
    return JSON.stringify(project);
  }

  function withPaintCanvasContent(rawProject) {
    const project = readCompositorProject(rawProject);
    if (!project || !Array.isArray(project.layers)) return rawProject || "{}";
    // Paint sends its coloured canvas through VAEEncode. A visible mask would
    // replace those brush pixels with white before the workflow sees them.
    project.editorMode = "paint";
    project.saveOnlyMask = false;
    project.saveVisibleMask = false;
    return JSON.stringify(project);
  }
  function currentCompositorDocSize(params, mode = "compose") {
    const active = rt().bridge;
    const editor = active?.kind === "compositor" && active.mode === mode ? active.handle?.editor : null;
    const project = readCompositorProject(params._compositorJson);
    return {
      w: Math.max(16, Math.round(Number(editor?.docW || project.doc_w || project.width || 1024))),
      h: Math.max(16, Math.round(Number(editor?.docH || project.doc_h || project.height || 1024))),
    };
  }
  function paintCanvasSourceDims(params) {
    const active = rt().bridge;
    const editor = active?.kind === "compositor" && active.mode === "paint" ? active.handle?.editor : null;
    const project = readCompositorProject(params._compositorJson);
    const currentW = Math.max(16, Math.round(Number(editor?.docW || project.doc_w || 1024)));
    const currentH = Math.max(16, Math.round(Number(editor?.docH || project.doc_h || 1024)));
    const storedW = Math.round(Number(params._opSourceW) || 0);
    const storedH = Math.round(Number(params._opSourceH) || 0);
    const storedOutW = Math.round(Number(params._opOutW) || 0);
    const storedOutH = Math.round(Number(params._opOutH) || 0);
    if (storedW && storedH && storedOutW === currentW && storedOutH === currentH) {
      return { sw: storedW, sh: storedH, hasSource: true };
    }
    return { sw: currentW, sh: currentH, hasSource: true };
  }
  async function resizePaintCanvasDocument(params, width, height, offsetX = 0, offsetY = 0) {
    const outW = Math.max(16, Math.round(Number(width) || 1024));
    const outH = Math.max(16, Math.round(Number(height) || 1024));
    const dx = Math.round(Number(offsetX) || 0);
    const dy = Math.round(Number(offsetY) || 0);
    const currentSize = currentCompositorDocSize(params, "paint");
    if (!dx && !dy && outW === currentSize.w && outH === currentSize.h) return;
    if (current?.mode === "paint") syncCanvasOutline(outW, outH);

    const paintRt = modeRt("paint");
    clearModeResult("paint");
    const active = rt().bridge;
    const liveHandle = active?.kind === "compositor" && active.mode === "paint" ? active.handle : null;
    if (liveHandle?.resizeCanvas) {
      liveHandle.resizeCanvas(outW, outH, dx, dy);
      if (current?.mode === "paint") syncStageBadge();
      persist();
      return;
    }

    const project = readCompositorProject(params._compositorJson);
    project.version = project.version || 1;
    project.doc_w = outW;
    project.doc_h = outH;
    if (!Array.isArray(project.layers)) project.layers = [];
    if (dx || dy) {
      project.layers.forEach((layer) => {
        layer.cx = (Number(layer.cx) || 0) + dx;
        layer.cy = (Number(layer.cy) || 0) + dy;
        if (layer.perspective && Array.isArray(layer.perspective.points)) {
          layer.perspective.points.forEach((point) => {
            point.x = (Number(point.x) || 0) + dx;
            point.y = (Number(point.y) || 0) + dy;
          });
        }
      });
    }
    params._compositorJson = JSON.stringify(project);
    if (current?.mode === "paint") syncStageBadge();
    persist();

    const token = (paintRt._geometryPreviewToken || 0) + 1;
    paintRt._geometryPreviewToken = token;
    if (!project.layers.length) {
      paintRt.compositorPreview = "";
      paintRt.compositorPreviewProject = compositorProjectFingerprint(params._compositorJson);
      paintRt.compositorPreviewPendingProject = "";
      if (current?.mode === "paint" && !params._editorOpen && !controlWorkCell.classList.contains("is-empty")) {
        renderRoomGenerationSplit("", "paint");
      } else if (current?.mode === "paint") {
        syncControlSplitCaptions("paint");
      }
      return;
    }
    try {
      await ensureHeavyModule("compositor");
      const preview = await window.Multinode_Bridge_Internal?.renderCompositorPreview?.(params._compositorJson);
      if (paintRt._geometryPreviewToken !== token) return;
      paintRt.compositorPreview = typeof preview === "string" && preview.startsWith("data:") ? preview : "";
      paintRt.compositorPreviewProject = compositorProjectFingerprint(params._compositorJson);
      paintRt.compositorPreviewToken = (paintRt.compositorPreviewToken || 0) + 1;
      paintRt.compositorPreviewPendingProject = "";
    } catch (error) {
      console.warn("[Multinode] Paint canvas preview resize failed:", error);
      paintRt.compositorPreview = "";
    }
    if (current?.mode === "paint" && !params._editorOpen && current._manifest) setupStage(current._manifest);
  }
  async function applyPaintCanvasGeometry(params, next, geometry) {
    const previous = geometry.previous || { l: 0, r: 0, t: 0, b: 0 };
    const outW = geometry.sw + next.l + next.r;
    const outH = geometry.sh + next.t + next.b;
    const dx = next.l - previous.l;
    const dy = next.t - previous.t;
    if (!dx && !dy && outW === geometry.previousOutW && outH === geometry.previousOutH) return;
    return resizePaintCanvasDocument(params, outW, outH, dx, dy);
  }
  function snapOutpaintValue(value, step, mode = "round") {
    const safe = Math.max(1, Math.round(Number(value) || 1));
    if (!step) return safe;
    let op = Math.round;
    if (mode === "up") op = Math.ceil;
    if (mode === "down") op = Math.floor;
    return Math.max(step, op(safe / step) * step);
  }
  function computeOutpaintSize(srcW, srcH, preset, snap) {
    const hasSource = !!(srcW && srcH);
    const baseW = hasSource ? srcW : 1024;
    const baseH = hasSource ? srcH : 1024;
    let outW = baseW, outH = baseH;
    if (preset && preset !== "original") {
      const r = OUTPAINT_RATIOS.find((x) => x[0] === preset);
      if (r) {
        const [, rw, rh] = r;
        const ratio = rw / rh;
        if (baseW / baseH < ratio) outW = baseH * ratio;
        else outH = baseW / ratio;
        outW = Math.round(outW);
        outH = Math.round(outH);
        outW = Math.max(outW, baseW);
        outH = Math.max(outH, baseH);
      }
    }
    return { w: Math.round(outW), h: Math.round(outH), previewW: Math.round(baseW), previewH: Math.round(baseH), hasSource };
  }
  function computeOutpaintExtends(srcW, srcH, outW, outH, anchor) {
    const dx = Math.max(0, outW - srcW), dy = Math.max(0, outH - srcH);
    let l = dx / 2, r = dx / 2, t = dy / 2, b = dy / 2;
    const a = String(anchor || "c");
    if (a.includes("l")) { l = 0; r = dx; }
    if (a.includes("r")) { r = 0; l = dx; }
    if (a.startsWith("t")) { t = 0; b = dy; }
    if (a.startsWith("b")) { b = 0; t = dy; }
    return { l: Math.round(l), r: Math.round(r), t: Math.round(t), b: Math.round(b) };
  }
  function cleanOutpaintExt(ext) {
    return {
      l: Math.max(0, Math.round(Number(ext && ext.l) || 0)),
      r: Math.max(0, Math.round(Number(ext && ext.r) || 0)),
      t: Math.max(0, Math.round(Number(ext && ext.t) || 0)),
      b: Math.max(0, Math.round(Number(ext && ext.b) || 0)),
    };
  }
  function resolveOutpaintExt(params, sw, sh) {
    const stored = cleanOutpaintExt(params?._opExt);
    const storedMatchesSource = params?._opSourceW === sw && params?._opSourceH === sh;
    if (storedMatchesSource && (stored.t + stored.b + stored.l + stored.r > 0)) return stored;
    const snap = params?.op_snap || 0;
    const preset = params?.op_preset || "original";
    const anchor = params?.op_anchor || "c";
    const size = computeOutpaintSize(sw, sh, preset, snap);
    return cleanOutpaintExt(computeOutpaintExtends(sw, sh, size.w, size.h, anchor));
  }
  const COMPOSE_RATIOS = [["1:1", 1, 1], ["4:3", 4, 3], ["3:4", 3, 4], ["16:9", 16, 9], ["9:16", 9, 16]];
  function composeSizeForRatio(params, ratioId) {
    const currentSize = currentCompositorDocSize(params, "compose");
    if (!ratioId || ratioId === "none") {
      const originalW = Math.round(Number(params._compose_original_w) || 0);
      const originalH = Math.round(Number(params._compose_original_h) || 0);
      if (originalW > 0 && originalH > 0) return { w: originalW, h: originalH };
      return currentSize;
    }
    const ratio = COMPOSE_RATIOS.find(([id]) => id === ratioId) || COMPOSE_RATIOS[0];
    const [, rw, rh] = ratio;
    const longEdge = 1536;
    if (rw >= rh) return { w: longEdge, h: Math.round((longEdge * rh) / rw) };
    return { w: Math.round((longEdge * rw) / rh), h: longEdge };
  }
  async function applyComposeCanvasSize(params, manifest, width, height, ratioId = "") {
    const currentSize = currentCompositorDocSize(params, "compose");
    const outW = Math.max(16, Math.round(Number(width) || currentSize.w || 1024));
    const outH = Math.max(16, Math.round(Number(height) || currentSize.h || 1024));
    if (outW === currentSize.w && outH === currentSize.h && params._compose_ratio === ratioId) return;
    const dx = Math.round((outW - currentSize.w) / 2);
    const dy = Math.round((outH - currentSize.h) / 2);

    params._compose_ratio = ratioId || params._compose_ratio || "";
    params._compose_canvas_w = outW;
    params._compose_canvas_h = outH;
    clearModeResult("compose");

    const active = rt().bridge;
    const liveHandle = active?.kind === "compositor" && active.mode === "compose" ? active.handle : null;
    if (liveHandle?.resizeCanvas) {
      liveHandle.resizeCanvas(outW, outH, dx, dy);
      if (current?.mode === "compose") syncStageBadge();
      persist();
      return;
    }

    const composeRt = modeRt("compose");
    const project = readCompositorProject(params._compositorJson);
    project.version = project.version || 1;
    project.doc_w = outW;
    project.doc_h = outH;
    if (!Array.isArray(project.layers)) project.layers = [];
    if (dx || dy) {
      project.layers.forEach((layer) => {
        layer.cx = (Number(layer.cx) || 0) + dx;
        layer.cy = (Number(layer.cy) || 0) + dy;
        if (layer.perspective && Array.isArray(layer.perspective.points)) {
          layer.perspective.points.forEach((point) => {
            point.x = (Number(point.x) || 0) + dx;
            point.y = (Number(point.y) || 0) + dy;
          });
        }
      });
    }
    params._compositorJson = JSON.stringify(project);
    if (current?.mode === "compose") syncStageBadge();
    persist();

    const token = (composeRt._geometryPreviewToken || 0) + 1;
    composeRt._geometryPreviewToken = token;
    try {
      await ensureHeavyModule("compositor");
      const preview = await window.Multinode_Bridge_Internal?.renderCompositorPreview?.(params._compositorJson);
      if (composeRt._geometryPreviewToken !== token) return;
      composeRt.compositorPreview = typeof preview === "string" && preview.startsWith("data:") ? preview : "";
      composeRt.compositorPreviewProject = compositorProjectFingerprint(params._compositorJson);
      composeRt.compositorPreviewToken = (composeRt.compositorPreviewToken || 0) + 1;
      composeRt.compositorPreviewPendingProject = "";
    } catch (error) {
      console.warn("[Multinode] Compose canvas ratio preview failed:", error);
      composeRt.compositorPreview = "";
    }
    if (params._show_mask_preview) refreshComposeMaskPreview(manifest);
    if (current?.mode === "compose" && !params._editorOpen && current._manifest) setupStage(current._manifest);
  }
  function buildComposeRatioControls(parent, params, manifest, get, set, options = {}) {
    if (!params._compose_original_w || !params._compose_original_h) {
      const { w, h } = currentCompositorDocSize(params, "compose");
      params._compose_original_w = w;
      params._compose_original_h = h;
    }
    if (!params._compose_ratio) {
      params._compose_ratio = "none";
    }
    const ratioEntries = [["none", 0, 0], ...COMPOSE_RATIOS];
    const pickers = [{
      label: "Ratio",
      getValue: () => get("_compose_ratio") || params._compose_ratio || "none",
      formatValue: (value) => value === "none" ? "Original" : (value === "custom" ? "Custom" : String(value)),
      options: ratioPresetOptions(ratioEntries),
      onSelect: async (id) => {
        const next = composeSizeForRatio(params, id);
        set("_compose_ratio", id);
        await applyComposeCanvasSize(params, manifest, next.w, next.h, id);
      },
    }];
    if (options.showSnap) pickers.push(snapPresetPicker(get, set));
    const refresh = buildPresetPickerRow(parent, pickers);
    panelRefreshers.push(refresh);
  }
  /* T2I sizing block — Size (base longest edge) + Ratio + manual W/H sliders
   * + live output preview. Mirrors the Outpaint controls visually so the
   * Multinode side panel feels consistent, but drops the source-anchored
   * matrix (T2I has no source image to position against). */
  function buildT2iSizeControls(parent, get, set, options = {}) {
    const SIZES = [512, 768, 1024, 1280, 1536, 2048];
    if (get("_t2i_ratio") === undefined) set("_t2i_ratio", "none");
    const RATIOS = [
      ["none", 0, 0],
      ["1:1", 1, 1], ["4:3", 4, 3], ["3:4", 3, 4],
      ["16:9", 16, 9], ["9:16", 9, 16],
    ];
    const wh = () => {
      const ratio = get("_t2i_ratio") || "none";
      const size = +get("_t2i_size") || 1024;
      const r = RATIOS.find((x) => x[0] === ratio);
      if (!r || ratio === "none") {
        return resizeToLongEdgeDimensions({ w: +get("width") || 1024, h: +get("height") || 1024 }, size);
      }
      const [, rw, rh] = r;
      // Long edge = picked size; preserve aspect.
      if (rw >= rh) return { w: size, h: Math.round((size * rh) / rw) };
      return { w: Math.round((size * rw) / rh), h: size };
    };
    const applySizeRatio = () => {
      const { w, h } = wh();
      set("width", w); set("height", h);
      persist();
      refresh();
    };

    const pickers = [
      {
        key: "size",
        label: RESIZE_TO_LABEL.output,
        getValue: () => Number(get("_t2i_size")) || 1024,
        options: SIZES.map((value) => ({ value, label: String(value), detail: "Long edge" })),
        onSelect: async (value) => { set("_t2i_size", Number(value)); applySizeRatio(); },
      },
      {
        label: "Ratio",
        getValue: () => get("_t2i_ratio") || "none",
        formatValue: (value) => value === "none" ? "Custom" : String(value),
        options: ratioPresetOptions(RATIOS, "Custom"),
        onSelect: async (value) => { set("_t2i_ratio", value); applySizeRatio(); },
      },
    ];
    if (options.showSnap) pickers.push(snapPresetPicker(get, set, { onChange: () => refresh() }));
    const refreshPickers = buildPresetPickerRow(parent, pickers);

    // Output preview + manual W/H sliders. The preview rectangle keeps the
    // picked W:H aspect and is captioned with the current dimensions; the
    // sliders below act as fine-tuning (and switch ratio to "custom" if
    // dragged off-grid).
    const grid = el("div", "ro-op-grid ro-op-size-card"); parent.appendChild(grid);
    const preview = el("div", "ro-op-preview");
    const outBox = el("div", "ro-op-out");
    const outLbl = el("div", "ro-op-cap", { text: "Output" });
    const outWrap = el("div", "ro-op-cell"); outWrap.append(outLbl, outBox);
    preview.appendChild(outWrap);
    grid.appendChild(preview);

    const sliderGrid = el("div", "ro-op-slider-grid");
    const wRow = el("div", "ro-op-slider");
    wRow.dataset.settingHelp = 'Width';
    const wLab = el("label", null, { text: "Width" });
    const wInput = el("input"); wInput.type = "range"; wInput.min = "256"; wInput.max = "2048"; wInput.step = "16";
    const wVal = el("span", null, { text: "1024" });
    wInput.addEventListener("input", () => {
      set("width", parseInt(wInput.value) || 1024);
      set("_t2i_ratio", "none");
      persist(); refresh();
    });
    wRow.append(wLab, wInput, wVal);
    const hRow = el("div", "ro-op-slider");
    hRow.dataset.settingHelp = 'Height';
    const hLab = el("label", null, { text: "Height" });
    const hInput = el("input"); hInput.type = "range"; hInput.min = "256"; hInput.max = "2048"; hInput.step = "16";
    const hVal = el("span", null, { text: "1024" });
    hInput.addEventListener("input", () => {
      set("height", parseInt(hInput.value) || 1024);
      set("_t2i_ratio", "none");
      persist(); refresh();
    });
    hRow.append(hLab, hInput, hVal);
    const pair = el("div", "ro-op-slider-pair"); pair.append(wRow, hRow);
    sliderGrid.appendChild(pair);
    grid.appendChild(sliderGrid);

    function refresh() {
      const w = snapDim(+get("width") || 1024, get("op_snap"));
      const h = snapDim(+get("height") || 1024, get("op_snap"));
      // Saved/manual dimensions are authoritative; opening the panel must not resize them.
      const size = Math.max(w, h);
      if (Number(get("_t2i_size")) !== size) set("_t2i_size", size);
      refreshPickers();
      wInput.step = hInput.step = String(Number(get("op_snap")) || 1);
      wInput.max = String(Math.max(2048, w)); hInput.max = String(Math.max(2048, h));
      wInput.value = w; wVal.textContent = w;
      hInput.value = h; hVal.textContent = h;
      // Preview rectangle keeps current aspect inside a 104×64 bounding box.
      const maxW = 104, maxH = 64;
      const aspect = w / h;
      let pw = maxW, ph = maxW / aspect;
      if (ph > maxH) { ph = maxH; pw = maxH * aspect; }
      outBox.style.width = Math.round(pw) + "px";
      outBox.style.height = Math.round(ph) + "px";
      outLbl.textContent = `${w}×${h}`;
    }
    canvasResizeTarget = edge => {
      const w = snapDim(+get("width") || 1024, get("op_snap"));
      const h = snapDim(+get("height") || 1024, get("op_snap"));
      const axis = edge === "l" || edge === "r" ? "w" : "h";
      return { w, h, min: 256, max: Math.max(2048, axis === "w" ? w : h), step: get("op_snap") || 1,
        commit: size => {
          set(axis === "w" ? "width" : "height", size[axis]);
          set("_t2i_ratio", "none");
          clearModeResult("t2i", { retainComparison: false });
          refresh(); setupStage(current._manifest);
        } };
    };
    refresh();
    return refresh;
  }

  function paintSizePresetPicker(params, get) {
    const SIZES = [512, 768, 1024, 1280, 1536, 2048];
    const currentSize = currentCompositorDocSize(params, "paint");
    if (get("_paint_size") === undefined) params._paint_size = Math.max(currentSize.w, currentSize.h);

    const sizeForRatio = (size, preset) => {
      const ratio = OUTPAINT_RATIOS.find(([id]) => id === preset);
      if (ratio) {
        const [, rw, rh] = ratio;
        return rw >= rh
          ? { w: size, h: Math.max(16, Math.round(size * rh / rw)) }
          : { w: Math.max(16, Math.round(size * rw / rh)), h: size };
      }
      if (preset === "custom") {
        const live = currentCompositorDocSize(params, "paint");
        const aspect = live.w / Math.max(1, live.h);
        return aspect >= 1
          ? { w: size, h: Math.max(16, Math.round(size / aspect)) }
          : { w: Math.max(16, Math.round(size * aspect)), h: size };
      }
      return { w: size, h: size };
    };
    return {
      key: "size",
      label: RESIZE_TO_LABEL.output,
      getValue: () => Math.round(Number(get("_paint_size")) || 0),
      options: SIZES.map((value) => ({ value, label: String(value), detail: "Long edge" })),
      onSelect: async (value) => {
        const size = Number(value);
        const preset = get("op_preset") || "original";
        const target = sizeForRatio(size, preset);
        const before = currentCompositorDocSize(params, "paint");
        params._paint_size = size;
        // A Size click starts a new base canvas at the selected resolution;
        // Ratio remains selected and continues to describe that canvas.
        params._opExt = { t: 0, b: 0, l: 0, r: 0 };
        params._opSourceW = target.w;
        params._opSourceH = target.h;
        params._opOutW = target.w;
        params._opOutH = target.h;
        persist();
        await resizePaintCanvasDocument(
          params,
          target.w,
          target.h,
          Math.round((target.w - before.w) / 2),
          Math.round((target.h - before.h) / 2),
        );
        modeRt("paint")._outpaintRefresh?.();
      },
    };
  }

  function buildOutpaintControls(parent, get, set, options = {}) {
    const modeRuntime = modeRt();
    modeRuntime._outpaintRefresh = null;
    const configuredRatios = options.ratios || [["original", "none"], ...OUTPAINT_RATIOS.map(([id]) => [id, id])];
    const ratioEntries = configuredRatios.map(([id]) => OUTPAINT_RATIOS.find(([value]) => value === id) || [id, 0, 0]);
    const pickers = [];
    if (options.sizePicker) pickers.push(options.sizePicker);
    pickers.push({
      label: "Ratio",
      getValue: () => get("op_preset") || "original",
      formatValue: (value) => value === "original" ? "Original" : (value === "custom" ? "Custom" : String(value)),
      options: ratioPresetOptions(ratioEntries),
      onSelect: async (value) => applyPreset(value),
    });
    if (!options.hideSnap) pickers.push(snapPresetPicker(get, set, { onChange: snapCurrentCanvas }));
    const refreshPickers = buildPresetPickerRow(parent, pickers);
    // afterwards so all modes keep the visual order Size → Ratio → Snap.
    // preview + anchor matrix
    const grid = el("div", "ro-op-grid"); parent.appendChild(grid);
    const previewEl = options.previewSlot || el("div", "ro-op-preview");
    const outBox = el("div", "ro-op-out"); const outSource = el("div", "ro-op-source-in-output"); outBox.appendChild(outSource); const outLbl = options.sizeLabel || el("div", "ro-op-cap", { text: "Output" });
    const outWrap = el("div", "ro-op-cell");
    if (!options.sizeLabel) outWrap.appendChild(outLbl);
    outWrap.appendChild(outBox);
    previewEl.appendChild(outWrap);
    const anchorBox = el("div", "ro-op-anchorbox");
    anchorBox.appendChild(el("div", "ro-op-cap", { text: "Anchor" }));
    const anchorGrid = el("div", "ro-op-anchor");
    OUTPAINT_ANCHORS.forEach(([id, glyph]) => {
      const labels = {tl:'Top left',t:'Top',tr:'Top right',l:'Left',c:'Center',r:'Right',bl:'Bottom left',b:'Bottom',br:'Bottom right'};
      const angles = {tl:-135,t:-90,tr:-45,l:180,r:0,bl:135,b:90,br:45};
      const c = el("button", "ro-op-anchor-cell", { type: 'button', title: labels[id], 'aria-label': labels[id], 'aria-pressed': 'false' });
      c.innerHTML = id === 'c'
        ? '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none"/></svg>'
        : `<svg viewBox="0 0 16 16" aria-hidden="true" style="rotate:${angles[id]}deg"><path d="M3 8h10m-4-4 4 4-4 4"/></svg>`;
      c.addEventListener("click", () => redistributeAnchor(id));
      c._val = id;
      anchorGrid.appendChild(c);
    });
    anchorBox.appendChild(anchorGrid);
    const sliderGrid = el("div", "ro-op-slider-grid");
    const sliderRows = {};
    const sliderGroups = options.compactOutpaint
      ? [[["t", "T", false]], [["b", "B", false]], [["l", "L", false]], [["r", "R", false]]]
      : [[["t", "T", false], ["l", "L", false]], [["b", "B", false], ["r", "R", false]], [["v", "V", true], ["h", "H", true]]];
    sliderGroups.forEach((group) => {
      const pair = el("div", "ro-op-slider-pair");
      group.forEach(([key, label, axis]) => {
        const row = el("div", "ro-op-slider" + (axis ? " axis" : ""));
        row.dataset.settingHelp = {t:'Extend top',b:'Extend bottom',l:'Extend left',r:'Extend right',v:'Extend vertically',h:'Extend horizontally'}[key];
        const lab = el("label", null, { text: label });
        const input = el("input"); input.type = "range"; input.min = "0"; input.max = "2048"; input.step = "1";
        const value = el("span", null, { text: "0" });
        input.addEventListener("input", () => {
          const amount = Math.max(0, Math.round(Number(input.value) || 0));
          const { sw, sh, hasSource } = sourceDims();
          if (!hasSource) return refresh();
          const ext = currentExt(sw, sh);
          if (key === "v") {
            ext.t = amount; ext.b = amount; set("op_anchor", "c");
          } else if (key === "h") {
            ext.l = amount; ext.r = amount; set("op_anchor", "c");
          } else {
            ext[key] = amount;
          }
          writeExt(ext, sw, sh, "custom");
          refresh();
        });
        row.append(lab, input, value);
        pair.appendChild(row);
        sliderRows[key] = { input, value };
      });
      sliderGrid.appendChild(pair);
    });
    const previewAnchorRow = el("div", "ro-op-preview-anchor");
    // Paint (and any future caller with options.noAnchor) only needs the
    // size preview — there's no source to anchor against. The anchor
    // matrix DOM is dropped entirely so the layout collapses to one column.
    if (options.compactOutpaint) {
      const anchorControls = el("div", "ro-op-anchor-controls");
      anchorControls.append(sliderGrid, anchorBox);
      if (!options.previewSlot) grid.appendChild(previewEl);
      grid.appendChild(anchorControls);
    } else if (options.noAnchor) {
      previewAnchorRow.appendChild(previewEl);
      previewAnchorRow.style.gridTemplateColumns = "minmax(0,1fr)";
      grid.append(previewAnchorRow, sliderGrid);
    } else {
      previewAnchorRow.append(previewEl, anchorBox);
      grid.append(previewAnchorRow, sliderGrid);
    }

    function paramsObj() {
      return current ? modeParams(state, current.mode, current._manifest) : {};
    }
    function sourceDims() {
      if (typeof options.sourceDims === "function") {
        const dims = options.sourceDims() || {};
        const sw = Math.max(0, Math.round(Number(dims.sw) || 0));
        const sh = Math.max(0, Math.round(Number(dims.sh) || 0));
        return { sw, sh, hasSource: dims.hasSource !== false && !!(sw && sh) };
      }
      const mr = modeRt();
      const sw = (mr.image && mr.image.img && mr.image.img.naturalWidth) || 0;
      const sh = (mr.image && mr.image.img && mr.image.img.naturalHeight) || 0;
      return { sw, sh, hasSource: !!(sw && sh) };
    }
    function cleanExt(ext) {
      return {
        l: Math.max(0, Math.round(Number(ext && ext.l) || 0)),
        r: Math.max(0, Math.round(Number(ext && ext.r) || 0)),
        t: Math.max(0, Math.round(Number(ext && ext.t) || 0)),
        b: Math.max(0, Math.round(Number(ext && ext.b) || 0)),
      };
    }
    function writeExt(ext, sw, sh, preset) {
      const params = paramsObj();
      const next = cleanExt(ext);
      const previous = cleanExt(params._opExt);
      const previousOutW = Math.round(Number(params._opOutW) || sw);
      const previousOutH = Math.round(Number(params._opOutH) || sh);
      const geometryChanged = previous.l !== next.l || previous.r !== next.r || previous.t !== next.t || previous.b !== next.b
        || previousOutW !== sw + next.l + next.r || previousOutH !== sh + next.t + next.b;
      if (preset) params.op_preset = preset;
      params._opExt = next;
      params._opSourceW = sw;
      params._opSourceH = sh;
      params._opOutW = sw + next.l + next.r;
      params._opOutH = sh + next.t + next.b;
      if (current?.mode === "outpaint" && geometryChanged) clearModeResult("outpaint");
      persist();
      syncStageBadge();
      if (typeof options.onGeometry === "function") {
        Promise.resolve(options.onGeometry(next, { previous, previousOutW, previousOutH, sw, sh }))
          .catch((error) => console.warn("[Multinode] canvas geometry update failed:", error));
      }
      return next;
    }
    function presetExt(sw, sh) {
      const snap = get("op_snap") || 0;
      const preset = get("op_preset") || "original";
      const anchor = get("op_anchor") || "c";
      const size = computeOutpaintSize(sw, sh, preset, snap);
      return computeOutpaintExtends(sw, sh, size.w, size.h, anchor);
    }
    function currentExt(sw, sh) {
      const params = paramsObj();
      const stored = params._opExt;
      if (stored && params._opSourceW === sw && params._opSourceH === sh) return cleanExt(stored);
      return writeExt(presetExt(sw, sh), sw, sh);
    }
    function applyPreset(id) {
      set("op_preset", id);
      const { sw, sh, hasSource } = sourceDims();
      if (hasSource) writeExt(presetExt(sw, sh), sw, sh);
      refresh();
    }
    function redistributeAnchor(id) {
      set("op_anchor", id);
      const { sw, sh, hasSource } = sourceDims();
      if (hasSource) {
        const ext = currentExt(sw, sh);
        writeExt(computeOutpaintExtends(sw, sh, sw + ext.l + ext.r, sh + ext.t + ext.b, id), sw, sh);
      }
      refresh();
    }
    function snapCurrentCanvas() { refresh(); }

    const outpaintDimensions = [];
    if (current?.mode === "outpaint") {
      grid.classList.add("ro-outpaint-dimensions");
      if (options.previewSlot) {
        outWrap.remove();
        options.previewSlot.append(anchorBox);
        options.previewSlot.classList.add("ro-outpaint-anchor-slot");
        options.previewSlot.parentElement.querySelector('.ro-slot-cap').textContent = "Anchor";
        outLbl.hidden = true;
      }
      const dimensions = el("div", "ro-op-slider-grid ro-outpaint-total-sliders");
      const pair = el("div", "ro-op-slider-pair");
      for (const [axis, label] of [["w", "Width"], ["h", "Height"]]) {
        const row = el("div", "ro-op-slider");
        row.dataset.settingHelp = label;
        const input = el("input"); input.type = "range";
        input.setAttribute("aria-label", axis === "w" ? "Output width" : "Output height");
        const value = el("span");
        row.append(el("label", null, { text: label }), input, value); pair.append(row);
        outpaintDimensions.push({ axis, input, value });
        input.addEventListener("input", () => {
          const { sw, sh, hasSource } = sourceDims();
          if (!hasSource) return;
          const ext = currentExt(sw, sh);
          const amount = snapOutpaintValue(Number(input.value), get("op_snap") || 0);
          const w = axis === "w" ? Math.max(sw, amount) : sw + ext.l + ext.r;
          const h = axis === "h" ? Math.max(sh, amount) : sh + ext.t + ext.b;
          writeExt(computeOutpaintExtends(sw, sh, w, h, get("op_anchor") || "c"), sw, sh, "custom");
          refresh();
        });
      }
      dimensions.append(pair); grid.append(dimensions);
    }
    const paintDimensions = [];
    if (current?.mode === "paint") {
      const dimensions = el("div", "ro-op-slider-grid ro-paint-dimensions");
      const pair = el("div", "ro-op-slider-pair");
      for (const [axis, label] of [["w", "Width"], ["h", "Height"]]) {
        const row = el("div", "ro-op-slider");
        row.dataset.settingHelp = label;
        const input = el("input");
        input.type = "range"; input.min = "256"; input.max = "4096"; input.step = "16";
        input.setAttribute("aria-label", axis === "w" ? "Canvas width" : "Canvas height");
        const value = el("span");
        row.append(el("label", null, { text: label }), input, value);
        pair.append(row);
        paintDimensions.push({ axis, input, value });
        input.addEventListener("input", () => {
          const params = paramsObj();
          const old = currentCompositorDocSize(params, "paint");
          const step = Number(params.op_snap) || 1;
          const amount = Math.max(256, Math.round(Number(input.value) / step) * step);
          const w = axis === "w" ? amount : old.w, h = axis === "h" ? amount : old.h;
          params.op_preset = "custom";
          params._opExt = { l: 0, r: 0, t: 0, b: 0 };
          params._opSourceW = params._opOutW = w;
          params._opSourceH = params._opOutH = h;
          void resizePaintCanvasDocument(params, w, h, Math.round((w - old.w) / 2), Math.round((h - old.h) / 2))
            .catch(error => setStatus("err", "Resize failed: " + (error.message || error)));
          refresh();
        });
      }
      dimensions.append(pair);
      grid.append(dimensions);
    }
    function refresh() {
      if (paintDimensions.length) {
        const dimensions = currentCompositorDocSize(paramsObj(), "paint");
        for (const { axis, input, value } of paintDimensions) {
          input.max = String(Math.max(4096, dimensions[axis]));
          input.step = String(Number(get("op_snap")) || 1);
          input.value = String(dimensions[axis]);
          value.textContent = String(dimensions[axis]);
        }
      }
      const snap = get("op_snap") || 0, preset = get("op_preset") || "original", anchor = get("op_anchor") || "c";
      refreshPickers();
      anchorGrid.querySelectorAll(".ro-op-anchor-cell").forEach((c) => {c.classList.toggle("is-active", c._val === anchor);c.setAttribute("aria-pressed", String(c._val === anchor));});
      const { sw, sh, hasSource } = sourceDims();
      const previewSize = hasSource ? { w: sw, h: sh } : computeOutpaintSize(0, 0, preset, snap);
      const ext = hasSource ? currentExt(sw, sh) : { l: 0, r: 0, t: 0, b: 0 };
      const w = snapDim(hasSource ? sw + ext.l + ext.r : previewSize.w, snap);
      const h = snapDim(hasSource ? sh + ext.t + ext.b : previewSize.h, snap);
      for (const { axis, input, value } of outpaintDimensions) {
        const minimum = axis === "w" ? sw : sh;
        const total = axis === "w" ? w : h;
        input.disabled = !hasSource;
        input.min = String(minimum || 1);
        input.max = String(Math.max(4096, minimum + 4096, total));
        input.step = "1";
        input.value = String(total);
        value.textContent = String(total);
      }
      const slotPreview = !!options.previewSlot;
      const maxW = slotPreview ? Math.max(24, previewEl.clientWidth - 14) : 112;
      const maxH = slotPreview ? Math.max(24, previewEl.clientHeight - 14) : 72;
      let outW = maxW;
      let outH = Math.round(maxW * h / w);
      if (outH > maxH) {
        outH = maxH;
        outW = Math.round(maxH * w / h);
      }
      outW = Math.max(18, Math.min(maxW, outW));
      outH = Math.max(18, Math.min(maxH, outH));
      outBox.style.width = outW + "px"; outBox.style.height = outH + "px";
      outSource.style.display = hasSource ? "block" : "none";
      if (hasSource) {
        outSource.style.left = ((ext.l / w) * 100) + "%";
        outSource.style.top = ((ext.t / h) * 100) + "%";
        outSource.style.width = ((sw / w) * 100) + "%";
        outSource.style.height = ((sh / h) * 100) + "%";
      }
      outLbl.textContent = `${w}x${h}`;
      if (current?.mode === "paint") syncCanvasOutline(w, h);
      const sliderValues = { t: ext.t, l: ext.l, b: ext.b, r: ext.r, v: Math.round((ext.t + ext.b) / 2), h: Math.round((ext.l + ext.r) / 2) };
      Object.entries(sliderRows).forEach(([key, row]) => {
        const value = sliderValues[key] || 0;
        row.input.disabled = !hasSource;
        row.input.max = String(Math.max(2048, Math.ceil(value / 256) * 256));
        row.input.step = String(snap || 1);
        row.input.value = String(value);
        row.value.textContent = String(value);
      });
      if (hasSource && current && current.mode === "outpaint") drawSource();
    }
    canvasResizeTarget = edge => {
      const params = paramsObj(), axis = edge === "l" || edge === "r" ? "w" : "h";
      const { sw, sh, hasSource } = sourceDims();
      if (current.mode === "outpaint") {
        if (!hasSource) return null;
        const ext = currentExt(sw, sh), w = sw + ext.l + ext.r, h = sh + ext.t + ext.b;
        return { w, h, min: (axis === "w" ? w : h) - ext[edge],
          max: Math.max(4096, (axis === "w" ? sw : sh) + 4096, axis === "w" ? w : h), step: get("op_snap") || 1,
          commit: size => {
            ext[edge] += size[axis] - (axis === "w" ? w : h);
            writeExt(ext, sw, sh, "custom"); refresh(); setupStage(current._manifest);
          } };
      }
      const old = currentCompositorDocSize(params, "paint");
      return { ...old, min: 256, max: Math.max(4096, old[axis]), step: get("op_snap") || 1,
        commit: async size => {
          params.op_preset = "custom";
          params._opExt = { l: 0, r: 0, t: 0, b: 0 };
          params._opSourceW = params._opOutW = size.w;
          params._opSourceH = params._opOutH = size.h;
          await resizePaintCanvasDocument(params, size.w, size.h,
            edge === "l" ? size.w - old.w : 0, edge === "t" ? size.h - old.h : 0);
          if (current?.mode === "paint") refresh();
        } };
    };
    modeRuntime._outpaintRefresh = refresh;
    refresh();
  }
  function drawSource() {
    const mr = modeRt(); if (!mr.image) return;
    const sw = mr.image.img.naturalWidth || mr.image.img.width || 1;
    const sh = mr.image.img.naturalHeight || mr.image.img.height || 1;
    let canvasW = sw, canvasH = sh, imageX = 0, imageY = 0;
    if (current && current.mode === "outpaint") {
      const params = modeParams(state, current.mode, current._manifest);
      if (params._opExt && params._opSourceW === sw && params._opSourceH === sh) {
        const ext = {
          l: Math.max(0, Math.round(Number(params._opExt.l) || 0)),
          r: Math.max(0, Math.round(Number(params._opExt.r) || 0)),
          t: Math.max(0, Math.round(Number(params._opExt.t) || 0)),
          b: Math.max(0, Math.round(Number(params._opExt.b) || 0)),
        };
        canvasW = sw + ext.l + ext.r;
        canvasH = sh + ext.t + ext.b;
        imageX = ext.l;
        imageY = ext.t;
      }
    }
    if (srcCanvas.width !== canvasW) srcCanvas.width = canvasW;
    if (srcCanvas.height !== canvasH) srcCanvas.height = canvasH;
    srcCanvas.style.objectPosition = "center";
    const ctx = srcCanvas.getContext("2d");
    ctx.clearRect(0, 0, srcCanvas.width, srcCanvas.height);
    ctx.drawImage(mr.image.img, imageX, imageY, sw, sh);
    if (current?.mode === "outpaint") syncCanvasOutline();
  }
  function clearMask() {
    if (current?.mode === "faceswap") setFaceMaskMode("manual");
    const maskRt = modeRt();
    maskRt.maskSnapshotToken = (maskRt.maskSnapshotToken || 0) + 1;
    maskRt.pendingMaskCanvas = null;
    const changed = maskCanvasHasPaint();
    maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    const stash = modeStash(); stash.maskFile = ""; stash.maskData = "";
    if (changed && usesInpaintLayout(current?.mode)) {
      const params = modeParams(state, current.mode, current._manifest);
      params._maskEditDirty = false;
      clearModeResult(current.mode);
      setMainCompareAfter(viewportResultUrl(modeRt(current.mode)));
    }
    persist();
  }
  function clearCompletedInpaintMask() {
    const queuedMask = pending.inpaintMask;
    if (pending.mode !== "inpaint" || !queuedMask) return;
    const params = modeParams(state, "inpaint");
    const mr = modeRt("inpaint");
    // Do not discard edits or a new source made while this job was running.
    if (params.keep_mask_after_generation !== false || params._maskEditDirty
      || mr.image !== queuedMask.source || (mr.maskSnapshotToken || 0) !== queuedMask.token) return;
    mr.maskSnapshotToken = (mr.maskSnapshotToken || 0) + 1;
    mr.pendingMaskCanvas = null;
    const stash = modeStash("inpaint");
    stash.maskFile = "";
    stash.maskData = "";
    if (maskCanvasMode === "inpaint") {
      ++maskRestoreToken;
      maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    }
    // Unlike the manual Clear mask action, retain the completed result.
    params._maskEditDirty = false;
    persist();
  }
  function maskCanvasHasPaint(sourceCanvas = maskCanvas) {
    if (!sourceCanvas.width || !sourceCanvas.height) return false;
    try {
      const data = readMaskPixels(sourceCanvas);
      for (let i = 3; i < data.length; i += 4) if (data[i] > 16) return true;
    } catch {}
    return false;
  }
  function copyMaskCanvas() {
    const copy = el("canvas");
    copy.width = maskCanvas.width;
    copy.height = maskCanvas.height;
    copy.getContext("2d").drawImage(maskCanvas, 0, 0);
    return copy;
  }
  function drawRestoredMask(ctx, image, width, height, useComposePreview) {
    if (!useComposePreview) { ctx.drawImage(image, 0, 0, width, height); return; }
    // Keep pixel inspection off the display canvas: repeated getImageData
    // calls can move that canvas to CPU rendering for all later strokes.
    const restored = el("canvas"); restored.width = width; restored.height = height;
    const restoreCtx = restored.getContext("2d", {willReadFrequently:true});
    restoreCtx.drawImage(image, 0, 0, width, height);
    const imageData = restoreCtx.getImageData(0, 0, width, height);
    const pixels = imageData.data;
    // Generation PNGs store masks as opaque grayscale; editor snapshots store
    // opacity in alpha. Restore either encoding without turning black into paint.
    let grayscale = true;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] !== 255 || pixels[i] !== pixels[i + 1] || pixels[i] !== pixels[i + 2]) {
        grayscale = false; break;
      }
    }
    for (let i = 0; i < pixels.length; i += 4) {
      if (grayscale) pixels[i + 3] = pixels[i];
      if (!pixels[i + 3]) continue;
      pixels[i] = MASK_PREVIEW_RGB[0];
      pixels[i + 1] = MASK_PREVIEW_RGB[1];
      pixels[i + 2] = MASK_PREVIEW_RGB[2];
    }
    restoreCtx.putImageData(imageData, 0, 0);
    ctx.drawImage(restored, 0, 0);
  }
  function snapshotMask() {
    if (!maskCanvas.width) return;
    const snapshotMode = modeKey();
    const snapshotRt = modeRt(snapshotMode);
    const snapshotToken = (snapshotRt.maskSnapshotToken || 0) + 1;
    snapshotRt.maskSnapshotToken = snapshotToken;
    if (snapshotMode === "faceswap") snapshotRt.pendingMaskCanvas = copyMaskCanvas();
    maskCanvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        const name = await uploadBlob(blob, `rms_one_${node.id}_${snapshotMode}_mask_state.png`, { overwrite: snapshotMode !== "faceswap" });
        if (snapshotRt.maskSnapshotToken !== snapshotToken) return;
        const stash = modeStash(snapshotMode);
        stash.maskFile = name;
        stash.maskData = "";
        snapshotRt.pendingMaskCanvas = null;
        persist();
      } catch (error) {
        console.warn("[Multinode] mask state upload failed:", error);
      }
    }, "image/png");
  }
  function restoreMaskFromStash(restoreMode = modeKey(), token = maskRestoreToken) {
    const pendingMask = modeRt(restoreMode).pendingMaskCanvas;
    if (pendingMask && current?.mode === restoreMode && token === maskRestoreToken) {
      const ctx = maskCanvas.getContext("2d");
      ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      drawRestoredMask(ctx, pendingMask, maskCanvas.width, maskCanvas.height, usesInpaintLayout(restoreMode));
      return Promise.resolve();
    }
    const stash = modeStash(restoreMode);
    const source = stash.maskFile
      ? api.apiURL(inputAssetViewUrl(stash.maskFile, { subfolder: "" }))
      : stash.maskData;
    if (!source) return Promise.resolve();
    const mi = new Image();
    const ready = new Promise(resolve => {
      mi.onload = () => {
        if (current?.mode === restoreMode && token === maskRestoreToken) {
          const ctx = maskCanvas.getContext("2d");
          ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
          drawRestoredMask(ctx, mi, maskCanvas.width, maskCanvas.height, usesInpaintLayout(restoreMode));
        }
        resolve();
      };
      mi.onerror = () => resolve();
    });
    modeRt(restoreMode).maskRestorePromise = ready;
    mi.src = source;
    return ready;
  }
  let painting = false, eraseMode = false, brushAdjust = null, maskStrokeLast = null, suppressBrushContextMenu = false;
  let maskRaster = null, maskLiveStroke = null;
  function prepareMaskRaster() {
    maskRaster ||= new LiveBrushRaster();
    if (maskRaster.ready && (maskRaster.canvas.width !== maskCanvas.width || maskRaster.canvas.height !== maskCanvas.height)) {
      // Warm the canvas-to-texture path while entering Edit as well as the
      // shader. First contact with a large image must not allocate/upload it.
      maskRaster.begin(maskCanvas.width, maskCanvas.height, maskCanvas, MASK_PREVIEW_RGB);
      maskRaster.end();
    }
  }
  function flushMaskRaster() {
    const stroke = maskLiveStroke;
    if (!stroke) return;
    if (stroke.frame) cancelAnimationFrame(stroke.frame);
    stroke.frame = 0;
    if (!stroke.region) return;
    const {x,y,width,height} = stroke.region;
    stroke.region = null;
    const ctx = maskCanvas.getContext("2d");
    ctx.clearRect(x,y,width,height);
    ctx.drawImage(maskRaster.source(),x,y,width,height,x,y,width,height);
  }
  function finishMaskRaster() {
    flushMaskRaster();
    maskLiveStroke = null;
    maskRaster?.end();
  }
  function maskBrushActive() {
    if (usesInpaintLayout(current?.mode) && !modeParams(state, current.mode)._editorOpen) return false;
    if (!current || maskCanvas.style.display === "none") return false;
    if (current.mode === "outpaint") return false;
    if (usesInpaintLayout(current.mode)) return !!modeRt(current.mode).image;
    return true;
  }
  // ev.offsetX/Y is in the canvas element's CSS pixel space; convert to image pixels
  // by subtracting letterbox offset and dividing by the contain-fit scale.
  function maskPos(ev) {
    const viewport = maskCanvas.parentElement === previewTop ? previewTop : stage;
    const rect = viewport.getBoundingClientRect();
    const zoom = maskCanvas.parentElement === previewTop ? previewZoomState("technical") : previewZoomState("main");
    const f = fitRect();
    const localX = ((ev.clientX - rect.left) * viewport.clientWidth / rect.width - zoom.x) / zoom.scale;
    const localY = ((ev.clientY - rect.top) * viewport.clientHeight / rect.height - zoom.y) / zoom.scale;
    return { x: (localX - f.ox) / f.scale + f.sx, y: (localY - f.oy) / f.scale + f.sy };
  }
  function maskPointInside(event) {
    const point = maskPos(event);
    const frame = fitRect();
    return point.x >= frame.sx && point.y >= frame.sy && point.x < frame.sx + frame.dw / frame.scale && point.y < frame.sy + frame.dh / frame.scale;
  }
  // Image-display geometry in stage's *CSS* pixels (immune to graph zoom).
  // clientWidth/Height ignore parent CSS transforms, unlike getBoundingClientRect.
  function fitRect() {
    const viewport = maskCanvas.parentElement === previewTop ? previewTop : stage;
    const sw = viewport.clientWidth || 1, sh = viewport.clientHeight || 1;
    const crop = maskCanvas.dataset?.snapCrop?.split(',').map(Number);
    const width = maskCanvas.width || srcCanvas.width || 1, height = maskCanvas.height || srcCanvas.height || 1;
    const cw = width * (crop?.[0] || 1), ch = height * (crop?.[1] || 1);
    const sx = width * (crop?.[2] || 0), sy = height * (crop?.[3] || 0);
    const scale = Math.min(sw / cw, sh / ch);
    const dw = cw * scale, dh = ch * scale;
    return { sw, sh, scale, dw, dh, sx, sy, ox: (sw - dw) / 2, oy: (sh - dh) / 2 };
  }
  function maskBrushDisplayScale() {
    const viewport = maskCanvas.parentElement === previewTop ? previewTop : stage;
    return viewport.getBoundingClientRect().width / Math.max(1, viewport.clientWidth) || 1;
  }
  function brushRadiusCss() {
    const params = current ? modeParams(state, current.mode) : {};
    return ((params.brush || 40) / 2) / maskBrushDisplayScale();
  }
  function maskBrushDocumentRadius() {
    const zoom = maskCanvas.parentElement === previewTop ? previewZoomState("technical") : previewZoomState("main");
    return brushRadiusCss() / Math.max(.0001, fitRect().scale * zoom.scale);
  }
  let brushAppearanceKey = "";
  function updateBrushSoftnessPreview(radius = brushRadiusCss()) {
    const params = current ? modeParams(state, current.mode) : {};
    const softness = Math.max(0, Math.min(100, Number(params.brush_softness) || 0)) / 100;
    const appearanceKey = `${radius}:${softness}:${eraseMode}`;
    if (appearanceKey === brushAppearanceKey) return;
    brushAppearanceKey = appearanceKey;
    brushCursor.style.width = brushCursor.style.height = `${radius * 2}px`;
    const hardStop = (1 - softness) * 100;
    const color = eraseMode ? "255,120,120" : MASK_PREVIEW_RGB.join(",");
    brushCursor.style.setProperty("--ro-brush-hard-size", `${Math.max(0, radius * 2 * (1 - softness))}px`);
    const stops = [`rgba(${color},.12) 0%`, `rgba(${color},.12) ${hardStop}%`];
    for (let step = 1; step <= 16; step++) {
      const t = step / 16;
      stops.push(`rgba(${color},${.12 * softBrushFalloff(t)}) ${hardStop + (100 - hardStop) * t}%`);
    }
    brushCursor.style.background = `radial-gradient(circle closest-side, ${stops.join(",")})`;
    brushCursor.classList.toggle("has-softness", softness > .01);
  }
  // ev.offsetX/Y is in the target's local CSS pixels — exactly what we need
  // for absolute positioning inside the stage, regardless of graph zoom.
  function moveBrushCursor(ev) {
    if (!maskBrushActive()) { brushCursorMotion.hide(); maskCanvas.style.cursor = "default"; return; }
    const viewport = maskCanvas.parentElement === previewTop ? previewTop : stage;
    const rect = viewport.getBoundingClientRect();
    const cssWidth=viewport.clientWidth,cssHeight=viewport.clientHeight;
    if (!rect.width || !rect.height || !cssWidth || !cssHeight) { brushCursorMotion.hide(); return; }
    const scaleX=rect.width/cssWidth,scaleY=rect.height/cssHeight;
    const f=fitRect(),zoom=maskCanvas.parentElement===previewTop ? previewZoomState("technical") : previewZoomState("main");
    const params=current ? modeParams(state,current.mode) : {};
    const r=((params.brush||40)/2)/scaleX;
    const left=rect.left+(zoom.x+f.ox*zoom.scale)*scaleX,top=rect.top+(zoom.y+f.oy*zoom.scale)*scaleY;
    brushCursorMotion.configure({...rect,left:rect.left,top:rect.top,width:rect.width,height:rect.height,cssWidth,cssHeight,
      clip:{left:Math.max(rect.left,left),top:Math.max(rect.top,top),right:Math.min(rect.right,left+f.dw*zoom.scale*scaleX),bottom:Math.min(rect.bottom,top+f.dh*zoom.scale*scaleY)}});
    brushCursorMotion.setAppearance(maskCanvas, {
      size: r * 2 * scaleX,
      softness: Math.max(0, Math.min(100, Number(params.brush_softness) || 0)) / 100,
      stroke: eraseMode ? '#ff7878' : '#7fc98a',
      fill: eraseMode ? '255,120,120' : MASK_PREVIEW_RGB.join(','), cross: 11 * scaleX,
    });
    const visible=brushCursorMotion.move(ev);
    maskCanvas.style.cursor = visible ? brushCursorMotion.cursor : "default";
    brushCursor.classList.toggle("erase", eraseMode);
    updateBrushSoftnessPreview(r);
  }
  function flashBrush() {
    if (!maskBrushActive()) return;
    const f = fitRect();
    const r = brushRadiusCss();
    const viewport = maskCanvas.parentElement === previewTop ? previewTop : stage;
    const zoom = maskCanvas.parentElement === previewTop ? previewZoomState("technical") : previewZoomState("main");
    brushCursor.style.display = "block"; brushCursor.classList.remove("erase");
    const x = zoom.x + (f.ox + f.dw / 2) * zoom.scale;
    const y = zoom.y + (f.oy + f.dh / 2) * zoom.scale;
    brushCursor.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
    updateBrushSoftnessPreview();
    clearTimeout(flashBrush._t); flashBrush._t = setTimeout(() => { brushCursor.style.display = "none"; }, 900);
  }
  function rasterizeSoftBrushSegment(ctx, start, end, radius, softness, erase) {
    rasterizeBrushSegment(ctx, start, end, radius, softness, 1, "round", erase, MASK_PREVIEW_RGB);
  }
  function paintAt(ev) {
    if (!maskPointInside(ev)) { maskStrokeLast = null; return; }
    const params = current ? modeParams(state, current.mode) : {};
    const mctx = maskCanvas.getContext("2d");
    const point = maskPos(ev);
    const radius = maskBrushDocumentRadius();
    const softness = Math.max(0, Math.min(100, Number(params.brush_softness) || 0)) / 100;
    const start = maskStrokeLast || point;
    if (maskRaster) {
      if (!maskLiveStroke) {
        maskRaster.begin(maskCanvas.width, maskCanvas.height, maskCanvas, MASK_PREVIEW_RGB);
        maskLiveStroke = {frame:0,region:null};
      }
      maskRaster.segment(start, point, radius, softness, 1, "round", eraseMode);
      const previous = maskLiveStroke.region;
      const x = Math.max(0, Math.min(previous?.x ?? Infinity, Math.floor(Math.min(start.x,point.x)-radius-1)));
      const y = Math.max(0, Math.min(previous?.y ?? Infinity, Math.floor(Math.min(start.y,point.y)-radius-1)));
      const right = Math.min(maskCanvas.width, Math.max(previous ? previous.x+previous.width : 0, Math.ceil(Math.max(start.x,point.x)+radius+1)));
      const bottom = Math.min(maskCanvas.height, Math.max(previous ? previous.y+previous.height : 0, Math.ceil(Math.max(start.y,point.y)+radius+1)));
      maskLiveStroke.region = {x,y,width:right-x,height:bottom-y};
      if (!maskLiveStroke.frame) maskLiveStroke.frame = requestAnimationFrame(flushMaskRaster);
    } else {
      finishMaskRaster();
      rasterizeSoftBrushSegment(mctx, start, point, radius, softness, eraseMode);
    }
    maskStrokeLast = point;
    if (usesInpaintLayout(current?.mode)) params._maskEditDirty = true;
  }
  maskCanvas.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); }); // no middle autoscroll
  maskCanvas.addEventListener("pointerdown", (e) => {
    if (!maskBrushActive() || !maskPointInside(e)) return;
    if (usesInpaintLayout(current?.mode) && e.button === 2 && e.altKey) {
      const params = modeParams(state, current.mode, current._manifest);
      eraseMode = false;
      brushAdjust = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        size: Number(params.brush) || 40,
        softness: Number(params.brush_softness) || 0,
      };
      e.preventDefault();
      suppressBrushContextMenu = true;
      maskCanvas.setPointerCapture(e.pointerId);
      moveBrushCursor(e);
      setStatus(null, `brush ${Math.round(brushAdjust.size)}px · softness ${Math.round(brushAdjust.softness)}%`);
      return;
    }
    if (e.button === 1) { e.preventDefault(); return; }
    if (e.button !== 0 && e.button !== 2) return;
    if (current?.mode === "faceswap") setFaceMaskMode("manual");
    eraseMode = (e.button === 2) || maskEditorTool === "erase";
    if (e.button === 2) e.preventDefault();
    painting = true; maskStrokeLast = null; maskCanvas.setPointerCapture(e.pointerId); paintAt(e); flushMaskRaster(); moveBrushCursor(e);
  });
  // Raw events update only the cursor; stroke sampling stays on pointermove.
  if ("onpointerrawupdate" in window) {
    maskCanvas.addEventListener("pointerrawupdate", (event) => {
      if (maskBrushActive()) brushCursorMotion.move(event);
      else brushCursorMotion.hide();
    }, { passive: true });
  }
  maskCanvas.addEventListener("pointermove", (e) => {
    if (!maskBrushActive()) return;
    if (brushAdjust && brushAdjust.pointerId === e.pointerId) {
      const params = modeParams(state, current.mode, current._manifest);
      // Consume movement at every event, including at the limits. Keep the
      // fractional values so slow softness adjustments do not lose half-steps.
      brushAdjust.size = Math.max(4, Math.min(220, brushAdjust.size + e.clientX - brushAdjust.startX));
      brushAdjust.softness = Math.max(0, Math.min(100, brushAdjust.softness - (e.clientY - brushAdjust.startY) * .5));
      brushAdjust.startX = e.clientX;
      brushAdjust.startY = e.clientY;
      params.brush = Math.round(brushAdjust.size);
      params.brush_softness = Math.round(brushAdjust.softness);
      refreshMaskBrushControls();
      moveBrushCursor(e);
      setStatus(null, `brush ${params.brush}px · softness ${params.brush_softness}%`);
      return;
    }
    // Read geometry/raster inputs before writing cursor styles.
    if (painting) paintAt(e); moveBrushCursor(e);
  });
  maskCanvas.addEventListener("pointerup", (e) => {
    if (brushAdjust) {
      brushAdjust = null;
      eraseMode = false;
      persist();
      setTimeout(() => { suppressBrushContextMenu = false; }, 0);
      return;
    }
    if (painting && maskStrokeLast && maskPointInside(e)) {
      const end = maskPos(e);
      if (end.x !== maskStrokeLast.x || end.y !== maskStrokeLast.y) paintAt(e);
    }
    finishMaskRaster();
    painting = false; eraseMode = false; maskStrokeLast = null; snapshotMask();
    if (usesInpaintLayout(current?.mode)) {
      const params = modeParams(state, current.mode, current._manifest);
      if (params._maskEditDirty) {
        const mr = modeRt(current.mode);
        clearModeResult(current.mode);
        params._maskEditDirty = false;
        setMainCompareAfter(viewportResultUrl(mr));
        persist();
      }
    }
  });
  maskCanvas.addEventListener("pointercancel", () => { finishMaskRaster(); painting = false; eraseMode = false; brushAdjust = null; maskStrokeLast = null; suppressBrushContextMenu = false; });
  maskCanvas.addEventListener("contextmenu", (e) => {
    if (suppressBrushContextMenu || usesInpaintLayout(current?.mode)) e.preventDefault();
    suppressBrushContextMenu = false;
  });
  maskCanvas.addEventListener("pointerenter", (e) => { if (maskBrushActive()) moveBrushCursor(e); });
  maskCanvas.addEventListener("pointerleave", () => { if (!painting) { brushCursorMotion.hide(); maskCanvas.style.cursor = "default"; } });

  /* ---- compare (before/after) ---- */
  function previewZoomState(slot) {
    if (slot === "technical" && usesInpaintLayout(current?.mode)) slot = "main";
    const mr = modeRt();
    if (!mr.previewZoom) mr.previewZoom = {};
    if (!mr.previewZoom[slot]) mr.previewZoom[slot] = { scale: 1, x: 0, y: 0 };
    return mr.previewZoom[slot];
  }
  function clampPreviewZoom(viewport, zoom) {
    zoom.scale = Math.max(1, Math.min(8, Number(zoom.scale) || 1));
    if (zoom.scale <= 1.0001) { zoom.scale = 1; zoom.x = 0; zoom.y = 0; return zoom; }
    const w = viewport.clientWidth || 1;
    const h = viewport.clientHeight || 1;
    zoom.x = Math.max(w * (1 - zoom.scale), Math.min(0, Number(zoom.x) || 0));
    zoom.y = Math.max(h * (1 - zoom.scale), Math.min(0, Number(zoom.y) || 0));
    return zoom;
  }
  function applyElementZoom(elements, zoom) {
    const transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
    elements.forEach((element) => {
      if (!element.dataset.snapCrop) element.style.transformOrigin = "0 0";
      element.style.transform = transform;
    });
  }
  function applyMainPreviewZoom(forceIdentity = false) {
    if (usesInpaintLayout(current?.mode)) {
      if (forceIdentity) Object.assign(previewZoomState("main"), { scale: 1, x: 0, y: 0 });
      applyLinkedMaskPreviewZoom();
      return;
    }
    const keepIdentity = forceIdentity || (current?.mode === "t2i" && !viewportResultUrl(modeRt("t2i")));
    const zoom = keepIdentity
      ? Object.assign(previewZoomState("main"), { scale: 1, x: 0, y: 0 })
      : clampPreviewZoom(stage, previewZoomState("main"));
    const elements = usesInpaintLayout(current?.mode) && maskCanvas.parentElement !== stage
      ? [resultImg]
      : [resultImg, srcCanvas, maskCanvas];
    applyElementZoom(elements, zoom);
    mainCompareRenderer?.draw();
    if (current?.mode === "t2i") syncCanvasOutline();
  }
  function applyTechnicalPreviewZoom() {
    if (!usesInpaintLayout(current?.mode)) return;
    applyLinkedMaskPreviewZoom();
  }
  function applyLinkedMaskPreviewZoom(zoom = null) {
    // Hidden viewports must not clamp the shared pan to their zero-sized bounds.
    const viewport = [stage, previewTop, singleResultView].reduce((largest, candidate) =>
      candidate.clientWidth * candidate.clientHeight > largest.clientWidth * largest.clientHeight ? candidate : largest);
    zoom ||= clampPreviewZoom(viewport, previewZoomState("main"));
    applyElementZoom([resultImg, srcCanvas, maskCanvas], zoom);
    mainCompareRenderer?.draw();
    singleCompareRenderer?.draw();
  }
  function applySidePreviewZoom(slot, viewport, image) {
    applyElementZoom([image], clampPreviewZoom(viewport, previewZoomState(slot)));
  }
  function isComposePreviewActive() {
    return current?.mode === "compose" && controlSplit.style.display === "grid";
  }
  function isControlNetPreviewActive() {
    return current?.mode === "controlnet" && controlSplit.style.display === "grid";
  }
  function isI2IPreviewActive() {
    return current?.mode === "i2i" && controlSplit.style.display === "grid";
  }
  function pairedPreviewZoomSlot() {
    if (["room_3d", "paint", "outpaint"].includes(current?.mode)) return current.mode;
    if (isComposePreviewActive()) return "compose-mask";
    if (isI2IPreviewActive()) return "i2i";
    return "controlnet";
  }
  function isPairedPreviewActive() {
    return pairedViewportMode() && controlSplit.style.display === "grid";
  }
  function visiblePairedPreviewViewport() {
    // i2i intentionally hides the left split cell. Clamp against the visible
    // result cell instead of the zero-width source cell.
    return controlResultCell.clientWidth > controlWorkCell.clientWidth ? controlResultCell : controlWorkCell;
  }
  function applyPairedPreviewZoom(viewport = visiblePairedPreviewViewport()) {
    const zoom = clampPreviewZoom(viewport, previewZoomState(pairedPreviewZoomSlot()));
    applyElementZoom(current?.mode === "outpaint" ? [srcCanvas] : [controlWorkImg], zoom);
    if (["paint", "outpaint"].includes(current?.mode)) syncCanvasOutline();
    pairedCompareRenderer?.draw();
  }
  function applyPreviewZooms() {
    syncSnapPreviews();
    applyMainPreviewZoom();
    if (usesInpaintLayout(current?.mode)) applyTechnicalPreviewZoom();
    else applySidePreviewZoom("source", previewTop, previewTopImg);
    applySidePreviewZoom("reference", previewBot, previewBotImg);
    if (isPairedPreviewActive()) applyPairedPreviewZoom();
  }
  let activePreviewPan = null;
  function installPreviewNavigation(viewport, slot, elements, allowed, afterApply = null) {
    const resolveSlot = () => typeof slot === "function" ? slot() : slot;
    const resolveElements = () => typeof elements === "function" ? elements() : elements;
    const canNavigate = () => typeof allowed !== "function" || allowed();
    const apply = (zoomSlot, zoomElements) => {
      const zoom = clampPreviewZoom(viewport, previewZoomState(zoomSlot));
      applyElementZoom(zoomElements, zoom);
      if (usesInpaintLayout(current?.mode) && (zoomSlot === "main" || zoomSlot === "technical")) {
        applyLinkedMaskPreviewZoom(zoom);
      }
      afterApply?.();
      return zoom;
    };
    viewport.addEventListener("wheel", (event) => {
      if (!canNavigate()) return;
      const rect = viewport.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      event.preventDefault();
      event.stopPropagation();
      const zoomSlot = resolveSlot();
      const zoom = clampPreviewZoom(viewport, previewZoomState(zoomSlot));
      const oldScale = zoom.scale;
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const nextScale = Math.max(1, Math.min(8, oldScale * Math.exp(-delta * 0.0015)));
      const ratio = nextScale / oldScale;
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      zoom.x = px - (px - zoom.x) * ratio;
      zoom.y = py - (py - zoom.y) * ratio;
      zoom.scale = nextScale;
      apply(zoomSlot, resolveElements());
    }, { passive: false });
    viewport.addEventListener("pointerdown", (event) => {
      if (event.button !== 1 || activePreviewPan || !canNavigate()) return;
      event.preventDefault();
      event.stopPropagation();
      const zoomSlot = resolveSlot();
      const zoom = clampPreviewZoom(viewport, previewZoomState(zoomSlot));
      activePreviewPan = {
        pointerId: event.pointerId,
        viewport,
        slot: zoomSlot,
        elements: resolveElements(),
        previousCursor: viewport.style.cursor,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startX: zoom.x,
        startY: zoom.y,
      };
      viewport.style.cursor = "grabbing";
      viewport.setPointerCapture?.(event.pointerId);
    });
    viewport.addEventListener("pointermove", (event) => {
      const pan = activePreviewPan;
      if (!pan || pan.viewport !== viewport || pan.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      const zoom = previewZoomState(pan.slot);
      zoom.x = pan.startX + event.clientX - pan.startClientX;
      zoom.y = pan.startY + event.clientY - pan.startClientY;
      apply(pan.slot, pan.elements);
    });
    const endPan = (event) => {
      const pan = activePreviewPan;
      if (!pan || pan.viewport !== viewport || pan.pointerId !== event.pointerId) return;
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      activePreviewPan = null;
      viewport.style.cursor = pan.previousCursor;
      if (viewport.hasPointerCapture?.(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    };
    viewport.addEventListener("pointerup", endPan);
    viewport.addEventListener("pointercancel", endPan);
    viewport.addEventListener("lostpointercapture", endPan);
  }

  function updateCompareClip() { mainCompareRenderer?.draw(); }
  function updateControlCompareClip() { pairedCompareRenderer?.draw(); }
  function setCompare(pct) { mainCompareRenderer?.setSplit(pct); }
  function setControlCompare(pct) { pairedCompareRenderer?.setSplit(pct); }
  function setMainCompareSources(beforeUrl, afterUrl) { mainCompareRenderer?.setSources(afterUrl ? beforeUrl : "", afterUrl || ""); }
  function setMainCompareAfter(afterUrl) { if (afterUrl) mainCompareRenderer?.setAfter(afterUrl); else mainCompareRenderer?.clear(); }
  function setControlResultComparison(beforeUrl, afterUrl) {
    pairedCompareRenderer?.setSources(afterUrl ? beforeUrl : "", afterUrl || "");
    syncControlSplitCaptions();
  }
  // Compose now uses the same renderer and framing rules as every other mode.
  function setComposeControlResultComparison(beforeUrl, afterUrl) {
    setControlResultComparison(beforeUrl, afterUrl);
  }
  function controlCompareZoomState() {
    return previewZoomState(isPairedPreviewActive() ? pairedPreviewZoomSlot() : "control-result");
  }
  mainCompareRenderer = createPixelStableCompareRenderer({
    viewport: compareWrap,
    canvas: cmpCanvas,
    beforeImage: cmpBefore,
    afterImage: cmpAfter,
    handle: cmpHandle,
    getZoom: () => previewZoomState("main"),
    getHeldBeforeImage: () => current?.mode === "faceswap" ? modeRt("faceswap").refImage?.img : null,
    isInteractionBlocked: () => !!activePreviewPan,
  });
  pairedCompareRenderer = createPixelStableCompareRenderer({
    viewport: controlResultCell,
    canvas: controlResultCanvas,
    beforeImage: controlResultBefore,
    afterImage: controlResultImg,
    handle: controlResultHandle,
    getZoom: controlCompareZoomState,
    getHeldBeforeImage: () => current?.mode === "controlnet" ? modeRt("controlnet").refImage?.img : null,
    isInteractionBlocked: () => !!activePreviewPan
      || controlResultCell.classList.contains("is-empty")
     ,
  });

  singleCompareRenderer = createPixelStableCompareRenderer({
    getBeforeCrop: () => currentSnapCrop(),
    getHeldBeforeImage: () => ["controlnet", "faceswap"].includes(current?.mode) ? modeRt(current.mode).refImage?.img : null,
    viewport: singleResultView, canvas: singleCanvas, beforeImage: singleBefore,
    afterImage: singleAfter, handle: singleHandle,
    getZoom: () => previewZoomState(pairedViewportMode() ? pairedPreviewZoomSlot() : "main"),
    isInteractionBlocked: () => !!activePreviewPan || singleResultView.hidden,
  });
  installPreviewNavigation(singleResultView, () => pairedViewportMode() ? pairedPreviewZoomSlot() : "main", [],
    () => !singleResultView.hidden, () => { singleCompareRenderer.draw(); if (current?.mode === "outpaint") syncCanvasOutline(); });

  installPreviewNavigation(stage, "main", () => usesInpaintLayout(current?.mode) && maskCanvas.parentElement !== stage
    ? [resultImg]
    : [resultImg, srcCanvas, maskCanvas], () => {
    if (bridgeHost.classList.contains("show")) return false;
    return compareWrap.style.display !== "none" || resultImg.style.display !== "none" || srcCanvas.style.display !== "none";
  }, () => { updateCompareClip(); if (current?.mode === "t2i") syncCanvasOutline(); });
  installPreviewNavigation(previewTop,
    () => usesInpaintLayout(current?.mode) ? "technical" : "source",
    () => usesInpaintLayout(current?.mode) ? [srcCanvas, maskCanvas] : [previewTopImg],
    () => usesInpaintLayout(current?.mode) ? !!modeRt(current.mode).image : !previewTop.classList.contains("is-empty"));
  installPreviewNavigation(previewBot, "reference", [previewBotImg], () => !previewBot.classList.contains("is-empty"));
  for (const viewport of [controlWorkCell, controlResultCell]) {
    installPreviewNavigation(viewport, pairedPreviewZoomSlot,
      () => current?.mode === "outpaint" ? [srcCanvas] : [controlWorkImg],
      () => isPairedPreviewActive() && !viewport.classList.contains("is-empty"),
      () => { updateControlCompareClip(); if (["paint", "outpaint"].includes(current?.mode)) syncCanvasOutline(); });
  }
  cmpHandle.style.pointerEvents = "none";
  compareWrap.style.cursor = "default";
  editBtn.addEventListener("click", () => {
    compareWrap.style.display = "none"; editBtn.style.display = "none"; resultImg.style.display = "none";
    srcCanvas.style.display = "block"; maskCanvas.style.display = "block";
    applyMainPreviewZoom();
    setStatus(null, "editing — paint mask, then Generate");
  });
  function readMaskPixels(source) {
    const copy = el("canvas"); copy.width = source.width; copy.height = source.height;
    const ctx = copy.getContext("2d", {willReadFrequently:true});
    ctx.drawImage(source, 0, 0);
    return ctx.getImageData(0, 0, copy.width, copy.height).data;
  }
  function exportMaskBlob(snap, outputDimensions = null, sourceCanvas = maskCanvas, maskMode = maskCanvasMode) {
    // When snap > 1 we crop the mask top-left to the same dims the source image
    // is being floored to, so the binary mask aligns 1:1 with the snapped image.
    const sourceW = snap && snap > 1 ? snapDim(sourceCanvas.width, snap) : sourceCanvas.width;
    const sourceH = snap && snap > 1 ? snapDim(sourceCanvas.height, snap) : sourceCanvas.height;
    const target = validImageDimensions(outputDimensions?.w, outputDimensions?.h)
      || { w: sourceW, h: sourceH };
    const w = target.w;
    const h = target.h;
    const out = el("canvas"); out.width = w; out.height = h;
    const octx = out.getContext("2d");
    octx.fillStyle = "#000"; octx.fillRect(0, 0, out.width, out.height);
    const src = readMaskPixels(sourceCanvas);
    const dst = octx.getImageData(0, 0, out.width, out.height); const dd = dst.data;
    const srcStride = sourceCanvas.width * 4;
    for (let y = 0; y < h; y++) {
      const sourceY = Math.min(sourceH - 1, Math.floor(y * sourceH / h));
      for (let x = 0; x < w; x++) {
        const sourceX = Math.min(sourceW - 1, Math.floor(x * sourceW / w));
        const si = sourceY * srcStride + sourceX * 4;
        const di = (y * w + x) * 4;
        const alpha = src[si + 3];
        const value = usesInpaintLayout(maskMode) ? alpha : (alpha > 16 ? 255 : 0);
        dd[di] = dd[di + 1] = dd[di + 2] = value; dd[di + 3] = 255;
      }
    }
    octx.putImageData(dst, 0, 0);
    return new Promise((res) => out.toBlob((b) => res(b), "image/png"));
  }
  async function uploadBlob(blob, filename, opts = {}) {
    const fd = new FormData();
    fd.append("image", blob, filename);
    fd.append("overwrite", opts.overwrite === false ? "false" : "true");
    const requestedSubfolder = String(opts.subfolder || "")
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");
    if (requestedSubfolder) fd.append("subfolder", requestedSubfolder);
    const d = await requestJson(() => api.fetchApi("/upload/image", { method: "POST", body: fd }), opts.role || 'source');
    const storedName = String(d.name || filename).replace(/\\/g, "/").split("/").pop();
    const storedSubfolder = String(d.subfolder || requestedSubfolder)
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");
    return storedSubfolder ? `${storedSubfolder}/${storedName}` : storedName;
  }

  async function uploadMetadataSnapshotAsset(blob, runMode, role, opts) {
    if (!(blob instanceof Blob)) throw new Error(`metadata ${role}: source image is unavailable`);
    const uploadOptions = opts && typeof opts === "object" ? opts : {};
    let fingerprint = "";
    try {
      const digest = await globalThis.crypto?.subtle?.digest("SHA-256", await blob.arrayBuffer());
      if (digest) {
        fingerprint = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
      }
    } catch {}
    // WebCrypto is available on localhost in supported ComfyUI browsers. The
    // random fallback still stays immutable on older/non-secure webviews.
    if (!fingerprint) fingerprint = `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const extension = ({
      "image/jpeg": "jpg",
      "image/webp": "webp",
      "image/gif": "gif",
    })[String(blob.type || "").toLowerCase()] || "png";
    const safeMode = String(runMode || "mode").replace(/[^a-z0-9_-]+/gi, "_");
    const safeRole = String(role || "asset").replace(/[^a-z0-9_-]+/gi, "_");
    // The name is derived from bytes, not mutable node state. Re-uploading the
    // same content is safe and deduplicates repeated runs at one stable path.
    const filename = `rms_meta_${safeMode}_${safeRole}_${fingerprint}.${extension}`;
    return uploadBlob(blob, filename, { overwrite: true, subfolder: uploadOptions.subfolder || "", role });
  }

  async function snapshotRoomSceneAssets(scene, runMode) {
    const snapshot = JSON.parse(JSON.stringify(scene || {}));
    for (const [field, role] of [["render_path", "room_render"], ["plan_path", "room_plan"]]) {
      const storedPath = String(snapshot[field] || "").trim();
      if (!storedPath) continue;
      const viewPath = inputAssetViewUrl(storedPath, { cacheKey: snapshot.saved_at || Date.now() });
      if (!viewPath) throw new Error(`room_3d: invalid ${field}`);
      const response = await api.fetchApi(viewPath, { cache: "no-store" });
      if (field === "plan_path" && response.status === 404) {
        snapshot.plan_path = null;
        continue;
      }
      if (!response.ok) throw new Error(`room_3d: could not snapshot ${field} (${response.status})`);
      const blob = await response.blob();
      snapshot[field] = await uploadMetadataSnapshotAsset(blob, runMode, role, {
        subfolder: RP3D_STORAGE_SUBDIR,
      });
    }
    return snapshot;
  }

  /* ---- generate ---- */
  let running = false;
  let activeSubmission = null;
  const upscaleFolder = createUpscaleFolder({
    api, jobId: state.upscaleBatchId || "",
    saveJob: id => { state.upscaleBatchId = id; persist(); },
    onChange: () => { refreshGenerateState(); },
    onProgressChange: () => { syncUpscaleTiming(); },
    onResults: (images, source) => {
      recordRecentResults("upscale", images, Date.now(), source ? droppedImageViewUrl(source, "input") : "");
    },
  });
  function syncUpscaleFolder() {
    const panel = root.querySelector(".ro-upscale-folder");
    if (!panel) return;
    const batch = upscaleFolder;
    const total = batch.total;
    panel.querySelector(".ro-upscale-folder-pick").disabled = running || batch.active || batch.selecting;
    const sourceKnown = batch.files.length > 0 && batch.files.every(file => !!file.sourceSelection);
    const options = effectiveUpscaleOptions(state.upscaleOutput, sourceKnown);
    for (const toggle of panel.querySelectorAll('.ro-upscale-folder-option')) {
      const key = toggle.dataset.option;
      toggle.disabled = running || batch.active || batch.selecting || (key === 'source_folder' && !sourceKnown);
      toggle.setAttribute('aria-checked', String(options[key]));
    }
    const status = panel.querySelector(".ro-upscale-folder-status");
    status.textContent = batch.error || (batch.preparing
      ? `Preparing ${Math.min(batch.index + 1, total)} / ${total}`
      : batch.active ? `${batch.completed} / ${total} · Processing`
      : total ? `${batch.completed} / ${total} · ${batch.cancelled ? "Stopped" : batch.failed ? `${batch.failed} failed` : batch.completed === total ? "Done" : "Press Generate"}`
        : "Process images in a folder");
    status.classList.toggle("is-error", !!batch.error);
    syncUpscaleTiming();
  }
  function syncUpscaleTiming() {
    const label = root.querySelector('.ro-upscale-folder-timing');
    if (!label) return;
    const timing = upscaleFolder.timing();
    label.hidden = !timing || !upscaleFolder.active || upscaleFolder.preparing || upscaleFolder.cancelled;
    if (label.hidden) return;
    label.querySelector('.ro-upscale-folder-remaining').textContent = timing.waiting ? 'Waiting in queue'
      : timing.remainingMs === null ? 'Estimating after the first image…'
      : timing.remainingMs <= 0 ? 'Finishing current image…'
      : `Remaining ≈ ${formatRunElapsed(Math.ceil(timing.remainingMs / 1000) * 1000)}`;
    const progress = label.querySelector('.ro-upscale-folder-progress');
    const percent = upscaleFolder.progress?.percent;
    progress.hidden = percent == null;
    progress.textContent = percent == null ? '' : `${percent}%`;
    if (percent == null) progress.removeAttribute('aria-valuenow');
    else progress.setAttribute('aria-valuenow', String(percent));
  }
  async function generateFolder() {
    if (running || activeSubmission?.busy || upscaleFolder.active || stoppingGeneration || current?.mode !== "upscale") return;
    const params = structuredClone(modeParams(state, "upscale", current._manifest));
    const outputOptions = effectiveUpscaleOptions(state.upscaleOutput,
      upscaleFolder.files.length > 0 && upscaleFolder.files.every(file => !!file.sourceSelection));
    // Each prepared prompt needs its own immutable source, even without PNG metadata.
    await upscaleFolder.start(async file => {
      let input = file;
      if (file.sourceSelection) {
        const {token, index} = file.sourceSelection;
        const response = await api.fetchApi(`/multinode/upscale-source/${encodeURIComponent(token)}/${index}`);
        if (!response.ok) throw Error('Source folder is no longer available. Choose it again.');
        input = new File([await response.blob()], file.name);
        input.sourceSelection = file.sourceSelection;
      }
      await loadSourceImage(input, {mode:"upscale", folderBatch:true});
      if (upscaleFolder.cancelled) return;
      const image = modeRt("upscale").image;
      image.uploadedName = await uploadMetadataSnapshotAsset(input, "upscale", "source");
      const item = await generate({folderBatch:true, params});
      return item ? {...item, source:image.uploadedName, source_selection:file.sourceSelection} : null;
    }, outputOptions);
    if (upscaleFolder.error) setStatus("err", upscaleFolder.error);
    else if (upscaleFolder.active) setStatus("ok", "Batch sent to ComfyUI — processing in background");
  }
  const refreshBackgroundUpscale = () => { if (!document.hidden) void upscaleFolder.refresh(); };
  document.addEventListener("visibilitychange", refreshBackgroundUpscale);
  window.addEventListener("focus", refreshBackgroundUpscale);
  let runStartedAt = 0;
  let runElapsedMs = 0;
  let runTimerId = null;
  function formatRunElapsed(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;
  }
  function updateRunTimer() {
    const timing = current?.mode === 'upscale' && !upscaleFolder.preparing ? upscaleFolder.timing() : null;
    runTimer.textContent = formatRunElapsed(timing ? timing.elapsedMs : runStartedAt ? Date.now() - runStartedAt : runElapsedMs);
    runTimer.title = timing ? 'Batch elapsed time' : 'Generation timer';
    runTimer.classList.toggle('is-running', timing ? upscaleFolder.active : !!runStartedAt);
    syncUpscaleTiming();
  }
  function syncRunTimer() {
    updateRunTimer();
    const active = !!runStartedAt || (upscaleFolder.active && !upscaleFolder.preparing && !!upscaleFolder.jobId);
    if (active && !runTimerId) runTimerId = setInterval(updateRunTimer, 500);
    else if (!active && runTimerId) { clearInterval(runTimerId); runTimerId = null; }
  }
  function startRunTimer() {
    runStartedAt = Date.now();
    runElapsedMs = 0;
    syncRunTimer();
  }
  function stopRunTimer(reset = false) {
    if (runStartedAt) runElapsedMs = Date.now() - runStartedAt;
    runStartedAt = 0;
    if (reset) {
      clearInterval(runTimerId); runTimerId = null; runElapsedMs = 0;
      runTimer.textContent = '0:00'; runTimer.classList.remove('is-running');
    } else syncRunTimer();
  }
  function editorBlocksGeneration() {
    if (!current) return false;
    const params = modeParams(state, current.mode, current._manifest);
    if (!["compose", "paint", "controlnet", "inpaint", "faceswap"].includes(current.mode)) return false;
    return !!params._editorOpen || !!modeRt(current.mode).compositorImport;
  }
  let stoppingGeneration = false;
  function preparationBlocksGeneration() {
    return !!current && !!modeRt(current.mode).pendingPreparations?.size;
  }
  function refreshGenerateState() {
    const runBusy = running || !!activeSubmission?.busy || stoppingGeneration || upscaleFolder.preparing || (upscaleFolder.active && current?.mode === "upscale");
    const editorOpen = editorBlocksGeneration();
    const preparing = preparationBlocksGeneration();
    const missingNodes = Array.isArray(current?._missingNodeClasses) ? current._missingNodeClasses : [];
    const dependencyBlocked = missingNodes.length > 0;
    genBtn.disabled = runBusy || editorOpen || preparing || dependencyBlocked;
    genBtn.classList.toggle("ro-running", !!running);
    genBtn.classList.toggle("ro-ready-pulse", !genBtn.disabled);
    genBtn.title = dependencyBlocked
      ? `Install or update RMS; missing nodes: ${missingNodes.join(", ")}`
      : (preparing ? "Calculating…" : modeRt().compositorImport ? "Loading…" : editorOpen ? "Close the editor before generation" : "Generate image (G)");
    root.classList.toggle("ro-is-generating", !!runBusy);
    genWrap.classList.toggle("is-generating", !!runBusy);
    stopBtn.querySelector(".ro-stop-label").textContent = stoppingGeneration ? "Stopping…" : "Stop generation";
    stopBtn.disabled = !runBusy || editorOpen || stoppingGeneration;
    stopBtn.classList.remove("ro-pulse");
    stopBtn.title = running && !editorOpen
      ? "Stop this Multinode generation and remove its queued prompts"
      : "Stop is available while generation is running";
    syncResultUseButton(current?.mode);
    syncUpscaleFolder();
    syncRunTimer();
  }
  const pending = {
    promptId: null,
    promptIds: new Set(),
    completedPromptIds: new Set(),
    batchSize: 1,
    activePromptId: null,
    queueing: false,
    outputNode: null,
    mode: null,
  };
  function syncSamplerPreviewCaption(promptId = null) {
    const id = promptId == null ? "" : String(promptId);
    if (id && pending.promptIds.has(id)) pending.activePromptId = id;
    const label = samplerPreviewBatchLabel(
      pending.batchSize,
      pending.promptIds,
      pending.activePromptId,
      pending.completedPromptIds.size,
    );
    liveSamplerCap.textContent = label;
    liveSamplerEmpty.textContent = "Waiting for preview…";
  }
  const mine = (d) => {
    if (!d?.prompt_id) return !pending.queueing;
    if (!pending.promptIds.size) return false;
    return pending.promptIds.has(String(d.prompt_id));
  };
  const earlyRunEvents = createEarlyRunEvents();
  function acceptRunEvent(type, detail) {
    if (mine(detail)) return true;
    if (pending.queueing) earlyRunEvents.defer(type, detail);
    return false;
  }
  function replayEarlyRunEvents(promptId) {
    for (const event of earlyRunEvents.take(promptId)) {
      const wrapped = { detail: event.detail };
      if (event.type === "executed") onExecuted(wrapped);
      else if (event.type === "execution_success") onSuccess(wrapped);
      else if (event.type === "execution_error") onError(wrapped);
    }
  }
  async function generate(options) {
    options ||= {};
    if (upscaleFolder.preparing && !options.folderBatch) return;
    if (running || activeSubmission?.busy || !current || !current._ready || current._missingNodeClasses?.length || editorBlocksGeneration() || preparationBlocksGeneration()) {
      refreshGenerateState();
      return;
    }
    const submission = createPromptSubmission();
    activeSubmission = submission;
    const runMode = current.mode;
    const upscaleSourceImage = runMode === "upscale" ? modeRt(runMode).image : null;
    const upscaleSaveOptions = {source_folder: state.upscaleOutput?.source_folder === true, keep_name: state.upscaleOutput?.keep_name === true};
    earlyRunEvents.clear();
    pending.mode = runMode;
    pending.inpaintMask = null;
    pending.promptId = null;
    pending.promptIds.clear();
    pending.completedPromptIds.clear();
    pending.batchSize = queueBatchCount(modeParams(state, runMode, current._manifest)._queue_batch);
    pending.activePromptId = null;
    syncSamplerPreviewCaption();
    const runRuntime = modeRt(runMode);
    pending.beforeUrl = "";
    runRuntime.recentDetailOpen = false;
    runRuntime.recentSelectedIndex = -1;
    runRuntime.recentSelectedKey = "";
    runRuntime.recentReturnUrl = "";
    runRuntime.recentCompareUrl = "";
    if (ACTIVE_RECENT_VIEWER === recentViewerToken) ACTIVE_RECENT_VIEWER = null;
    renderRecentPanel(runMode);
    if (runMode === "controlnet") {
      clearModeResult(runMode);
      persist();
    }
    setupStage(current._manifest);
    liveSamplerProgress.textContent = "Preparing…";
    liveSamplerFill.style.width = "0%";
    running = true; refreshGenerateState();
    busyLabel.textContent = runMode === "upscale" ? "Upscaling" : "Generating";
    busy.classList.add("show"); busyFill.style.width = "4%";
    startRunTimer();
    clearSamplerPreview(runMode);
    setStatus("busy", "preparing…");
    try {
      const promptClientId = await generationEvents.connect() || api.clientId;
      // Always queue the current on-disk bundled workflow. This prevents an
      // editor save (or a manual workflow repair) from leaving generation on a
      // stale in-memory template until the whole page is reloaded.
      const data = await REG.loadWorkflow(runMode, true);
      if (data.missingNodeClasses.length) {
        if (current?.mode === runMode) current._missingNodeClasses = data.missingNodeClasses;
        refreshGenerateState();
        throw new Error(`Install or update RMS and restart ComfyUI; missing nodes: ${data.missingNodeClasses.join(", ")}`);
      }
      const prompt = JSON.parse(JSON.stringify(data.workflow));
      const manifest = resolveAutoBridgeManifest(data.manifest, prompt, runMode);
      const params = options.folderBatch ? options.params : modeParams(state, runMode, manifest);
      await resolveBaseModels(manifest, (key) => params[key], (key, value) => {
        params[key] = value;
        if (runMode !== "upscale" && SHARED_BASE_MODEL_KEYS.includes(key)) sharedBaseModels(state)[key] = value;
      });
      await resolveWorkflowLoras(manifest, prompt, (key) => params[key], (key, value) => { params[key] = value; });
      if (!options.folderBatch) persist();
      pending.plannedSize = options.folderBatch ? "" : formatImageDimensions(plannedOutputDimensions(runMode, { includeResult: false }));
      if (runMode === "controlnet") {
        const reference = runRuntime.image;
        if (!reference) throw new Error("upload a pose reference first");
        if (!await controlImageIsCurrent(params, reference)) await prepareControlImage(reference.file, params);
        if (runRuntime.image !== reference || !await controlImageIsCurrent(params, reference)) {
          throw new Error("ControlNet: pose reference changed or preparation failed; try Generate again");
        }
        if (current?.mode === runMode) setupStage(manifest);
      }
      if (usesInpaintLayout(runMode)) {
        await runRuntime.maskRestorePromise;
        if (current?.mode !== runMode || maskCanvasMode !== runMode) throw new Error(`${runMode}: return to its viewport before generating`);
        syncMaskPreview();
      }
      if (runMode === "faceswap") {
        await prepareFaceMask();
        if (current?.mode !== runMode || maskCanvasMode !== runMode) throw new Error("FaceSwap: return to the FaceSwap viewport before generating");
        if (params.face_mask_mode !== "manual" && (runRuntime.faceMaskSource !== runRuntime.image
          || runRuntime.faceMaskKey !== JSON.stringify(faceMaskSettings(params)))) throw new Error("FaceSwap: source or detection settings changed; try Generate again");
        if (!maskCanvasHasPaint()) throw new Error("FaceSwap: no mask; detect a face or draw a Manual mask in Edit");
        if (!runRuntime.refImage) throw new Error("FaceSwap: upload a reference image first");
      }
      const preparedFaceSettings = runMode === "faceswap" ? {
        mask_blend: params.mask_blend, face_mask_expand: params.face_mask_expand,
        face_mask_mode: params.face_mask_mode,
      } : null;
      const preparedInpaintSettings = runMode === "inpaint" ? {
        mask_blend: params.mask_blend, inpaint_mask_expand: params.inpaint_mask_expand,
      } : null;
      const preparedMaskBase = usesInpaintLayout(runMode) ? copyMaskCanvas() : null;
      const preparedMask = preparedMaskBase ? faceMaskFilter.render(preparedMaskBase) : null;
      if (preparedMask && !maskCanvasHasPaint(preparedMask)) throw new Error(`${runMode}: adjusted mask is empty; draw a mask or reduce Mask expand / Mask blend`);
      const preparedMaskSource = usesInpaintLayout(runMode) ? runRuntime.image : null;
      if (runMode === "inpaint") pending.inpaintMask = {
        source: preparedMaskSource, token: runRuntime.maskSnapshotToken || 0,
      };
      if (["controlnet", "compose"].includes(runMode)) restoreAdditionalLoras(prompt, params, manifest._autoBridge.inputNode);
      applyComposeEditLora(prompt, runMode, params);
      const lorasEnabled = params._loras_enabled !== false;
      const metadataEnabled = params.save_metadata !== false;
      const metadataAssets = {lorasEnabled, ...(preparedFaceSettings ? {faceMaskSettings: preparedFaceSettings} : {}), ...(preparedInpaintSettings ? {inpaintMaskSettings: preparedInpaintSettings} : {})};
      adaptCropResizeToInput(prompt, runMode, params);
      const workflowPrompt = runMode === "controlnet"
        ? controlnetPrompt(state.prompt, params.control_layers_json)
        : state.prompt || "";
      if (manifest.prompt && prompt[manifest.prompt.node]) prompt[manifest.prompt.node].inputs[manifest.prompt.field] = workflowPrompt;
      let seed = Math.max(0, Math.min(0xffffffff, Math.trunc(Number(state.seed) || 0)));
      // Cap random seeds at uint32 max (2^32-1). KSampler tolerates anything,
      // but some nodes (e.g. SeedVR2 → numpy.random.seed) reject seeds outside
      // [0, 2**32-1] with ValueError. uint32 entropy is plenty for our needs.
      if (state.seedMode === "randomize") {
        seed = Math.floor(Math.random() * 0x100000000);
        state.seed = seed;
        seedUI?.render();
      }
      if (manifest.seed && prompt[manifest.seed.node]) prompt[manifest.seed.node].inputs[manifest.seed.field] = seed;
      for (const k in (manifest.inputs || {})) {
        const m = manifest.inputs[k];
        if (params[k] !== undefined && prompt[m.node]) prompt[m.node].inputs[m.field] = params[k];
      }
      // Protect queueing from workflows saved with an older Bridge widget
      // order: typed transport fields must never contain shifted blanks.
      normalizeBridgePromptInputs(prompt, runMode);
      applyLoraSwitch(prompt, lorasEnabled);
      // The same bundled workflows are useful as standalone debug graphs, but
      // results queued through the Multinode must never be mixed with those
      // manual runs. Runtime routing keeps that distinction outside the graph.
      routeMultinodeOutputPrompt(prompt, runMode);
      if (runMode === "upscale" && !options.folderBatch) {
        await prepareUpscaleOutput(api, prompt, upscaleSaveOptions, upscaleSourceImage?.upscaleSource);
      }
      for (const entry of Object.values(prompt)) {
        if (entry.class_type === "RMSBridgeInput") entry.inputs.op_snap = Number(params.op_snap) || 0;
      }
      // Outpaint: build a pre-extended canvas and its mask before the shared Snap crop.
      let outpaintHandled = false;
      if (runMode === "outpaint") {
        const mr = modeRt(runMode);
        if (!mr.image || !mr.image.img) throw new Error("upload a source image first");
        if (metadataEnabled) {
          setStatus("busy", "snapshotting source…");
          metadataAssets.image = await uploadMetadataSnapshotAsset(mr.image.file, runMode, "source");
          metadataAssets.mask = "";
        }
        const sw = mr.image.img.naturalWidth;
        const sh = mr.image.img.naturalHeight;
        const ext = resolveOutpaintExt(params, sw, sh);
        const t = Math.max(0, Math.round(Number(ext.t) || 0));
        const b = Math.max(0, Math.round(Number(ext.b) || 0));
        const l = Math.max(0, Math.round(Number(ext.l) || 0));
        const r = Math.max(0, Math.round(Number(ext.r) || 0));
        if (t + b + l + r <= 0) throw new Error("outpaint: choose Ratio other than Original or set T/B/L/R extension > 0");
        params._opExt = { t, b, l, r };
        params._opSourceW = sw;
        params._opSourceH = sh;
        params._opOutW = sw + l + r;
        params._opOutH = sh + t + b;
        persist();
        const W = sw + l + r, H = sh + t + b;
        setStatus("busy", "building extended canvas…");
        // 1) Pixa Outpaint expects solid gray extension areas around the source.
        const srcCanvas = document.createElement("canvas");
        srcCanvas.width = W; srcCanvas.height = H;
        const sctx = srcCanvas.getContext("2d");
        sctx.fillStyle = "#808080"; sctx.fillRect(0, 0, W, H);
        sctx.drawImage(mr.image.img, l, t);
        // 2) Soft mask: white extension, black source rect, then a smoothstep
        //    feather into the source on every extended side. The 256px default
        //    matches RMS Image Loader; a smaller user Feather value is retained.
        const maxFeather = Math.floor(Math.min(sw, sh) / 2);
        const requestedFeather = params.feather != null
          ? Math.max(0, params.feather | 0)
          : OUTPAINT_MASK_AUTO_FEATHER;
        const feather = Math.min(requestedFeather, maxFeather);
        const maskCanvasEl = document.createElement("canvas");
        maskCanvasEl.width = W; maskCanvasEl.height = H;
        const mctx = maskCanvasEl.getContext("2d");
        mctx.fillStyle = "#fff"; mctx.fillRect(0, 0, W, H);
        mctx.fillStyle = "#000"; mctx.fillRect(l, t, sw, sh);
        if (feather > 0) {
          const drawGrad = (x, y, w, h, x0, y0, x1, y1) => {
            const g = mctx.createLinearGradient(x0, y0, x1, y1);
            // Canvas gradients interpolate stops linearly. Sampling smoothstep
            // at 1/16 intervals gives the same zero-slope endpoints as the
            // Image Loader mask and avoids a visible join to black or white.
            for (let step = 0; step <= 16; step += 1) {
              const progress = step / 16;
              const alpha = 1 - progress * progress * (3 - 2 * progress);
              g.addColorStop(progress, `rgba(255,255,255,${alpha})`);
            }
            // Image Loader combines intersecting feather ramps with a per-pixel
            // maximum. Canvas "lighten" gives the same result at the corners.
            mctx.save(); mctx.globalCompositeOperation = "lighten";
            mctx.fillStyle = g; mctx.fillRect(x, y, w, h);
            mctx.restore();
          };
          if (t > 2) drawGrad(l, t, sw, feather, l, t, l, t + feather);
          if (b > 2) drawGrad(l, t + sh - feather, sw, feather, l, t + sh, l, t + sh - feather);
          if (l > 2) drawGrad(l, t, feather, sh, l, t, l + feather, t);
          if (r > 2) drawGrad(l + sw - feather, t, feather, sh, l + sw, t, l + sw - feather, t);
        }
        const toBlob = (canvas) => new Promise((res) => canvas.toBlob((b) => res(b), "image/png"));
        const srcBlob = await toBlob(srcCanvas);
        const mskBlob = await toBlob(maskCanvasEl);
        if (!srcBlob || !mskBlob) throw new Error("outpaint: failed to build source/mask canvas");
        clearOutpaintCompareSource(runMode);
        mr.outpaintCompareUrl = URL.createObjectURL(srcBlob);
        pending.beforeUrl = srcCanvas.toDataURL("image/png");
        const tempStamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        setStatus("busy", "uploading extended source…");
        const imgName = await uploadBlob(srcBlob, `rms_one_${node.id}_outpaint_extended_${tempStamp}.png`, { overwrite: false });
        setStatus("busy", "uploading outpaint mask…");
        const mskName = await uploadBlob(mskBlob, `rms_one_${node.id}_outpaint_mask_${tempStamp}.png`, { overwrite: false, role: 'mask' });
        if (manifest.image && prompt[manifest.image.node]) prompt[manifest.image.node].inputs[manifest.image.field] = imgName;
        if (manifest.mask  && prompt[manifest.mask.node])  prompt[manifest.mask.node].inputs[manifest.mask.field]  = mskName;
        outpaintHandled = true;
      }
      // compositor / room planner: serialize current bridge state into the prompt
      if (manifest.needs && manifest.needs.compositor && manifest.compositor) {
        const r = rt();
        setStatus("busy", "serializing layers…");
        // Save closes the editor, so generation also accepts its captured project.
        let json = (r.bridge && r.bridge.kind === "compositor" && r.bridge.handle)
          ? await r.bridge.handle.serializeNow()
          : params._compositorJson;
        if (!json || json === "{}") throw new Error(`${runMode}: open the editor and save some content first`);
        if (runMode === "compose") {
          json = withComposeOriginalOutputSize(json);
        } else if (runMode === "paint") {
          json = withPaintCanvasContent(json);
        }
        params._compositorJson = json;
        // The comparison source must match the exact project sent to the
        // backend, including an in-session editor state which has not yet
        // gone through Save & exit.
        await syncCompositorPreview(runMode, json, params);
        if (prompt[manifest.compositor.node]) prompt[manifest.compositor.node].inputs[manifest.compositor.field] = json;
        // object reference toggle
        if (manifest.reference) {
          if (params.use_object_reference) {
            (manifest.reference.enable || []).forEach(([n, f, ref]) => { if (prompt[n]) prompt[n].inputs[f] = ref; });
          } else {
            (manifest.reference.prune || []).forEach((n) => { delete prompt[n]; });
          }
        }
      }
      if (manifest.needs && manifest.needs.room_planner && manifest.room_planner) {
        const r = rt();
        let json = params._sceneJson || "{}";
        if (r.bridge?.kind === "room_planner" && r.bridge.handle) {
          setStatus("busy", "saving room render…");
          json = await r.bridge.handle.serializeAndSave();
        }
        let roomScene = null;
        try { roomScene = JSON.parse(json || "{}"); } catch {}
        if (!roomScene?.render_path) throw new Error("room_3d: open the editor and save a room preview first");
        // Keep the live project on its stable working paths, but queue an
        // immutable render/plan pair. Room's normal save endpoint deliberately
        // overwrites those working files, so a historical PNG must never point
        // at them or a later edit would silently change its restored input.
        params._sceneJson = json;
        let queuedSceneJson = json;
        if (metadataEnabled) {
          setStatus("busy", "snapshotting room assets…");
          queuedSceneJson = JSON.stringify(await snapshotRoomSceneAssets(roomScene, runMode));
        }
        if (prompt[manifest.room_planner.node]) {
          prompt[manifest.room_planner.node].inputs[manifest.room_planner.field] = queuedSceneJson;
        }
      }
      // image + mask
      if (!outpaintHandled && manifest.needs && manifest.needs.image) {
        const mr = modeRt(runMode);
        if (!mr.image) throw new Error(runMode === "controlnet" ? "upload a pose reference first" : "upload a source image first");
        // Keep comparison and upload tied to the same source while async preparation runs.
        const sourceImage = mr.image;
        if (preparedMaskSource && sourceImage !== preparedMaskSource) throw new Error(`${runMode}: source changed during preparation; try Generate again`);
        if (SINGLE_VIEW_MODES.has(runMode) && sourceImage.img) {
          const snapshot = document.createElement("canvas");
          snapshot.width = sourceImage.img.naturalWidth || sourceImage.img.width;
          snapshot.height = sourceImage.img.naturalHeight || sourceImage.img.height;
          snapshot.getContext("2d").drawImage(sourceImage.img, 0, 0);
          pending.beforeUrl = snapshot.toDataURL("image/png");
        }
        setStatus("busy", "uploading image…");
        const uploadSnap = 0; // Crop image and mask together in RMSBridgeInput.
        let imgName;
        let processedFile = null;
        let uploadedDimensions = dimensionsFromImage(sourceImage.img);
        // Only i2i resizes the entire source. Crop/stitch modes keep native
        // dimensions and apply the preset to the generation crop instead.
        const resizeTo = runMode === "i2i" ? resizeToPreset(params.resize_to) : 0;
        if (resizeTo > 0 && sourceImage.img) {
          const resized = await makeLongEdgeResizedFile(
            sourceImage.img,
            resizeTo,
            `rms_one_${node.id}_${runMode}_src_r${resizeTo}.png`,
          );
          uploadedDimensions = resized.dimensions || uploadedDimensions;
          processedFile = resized.file;
        }
        if (metadataEnabled || runMode === "upscale") {
          imgName = await uploadMetadataSnapshotAsset(processedFile || sourceImage.file, runMode, "source");
        } else if (processedFile) {
          imgName = await uploadBlob(processedFile, processedFile.name);
        } else {
          imgName = sourceImage.uploadedName || await uploadBlob(sourceImage.file, `rms_one_${node.id}_${runMode}_src.png`);
          sourceImage.uploadedName = imgName;
        }
        if (metadataEnabled) metadataAssets.image = imgName;
        if (manifest.image && prompt[manifest.image.node]) prompt[manifest.image.node].inputs[manifest.image.field] = imgName;
        // Mask is included whenever the workflow requires one (`needs.mask`) or
        // the user actually painted strokes in a brush-capable mode. The old
        // `_brushOn` toggle is gone — brush is now implicit when needs.brush.
        const wantMask = !!manifest.needs.mask || (!!manifest.needs.brush && maskCanvasHasPaint());
        if (wantMask && manifest.mask) {
          const mblob = preparedMask
            ? await exportMaskBlob(uploadSnap, null, preparedMask, runMode)
            : await exportMaskBlob(uploadSnap, resizeTo > 0 ? uploadedDimensions : null);
          const maskName = metadataEnabled
            ? await uploadMetadataSnapshotAsset(mblob, runMode, "mask")
            : await uploadBlob(mblob, `rms_one_${node.id}_${runMode}_mask.png`, { role: 'mask' });
          if (metadataEnabled) {
            metadataAssets.mask = maskName;
            // PNG restoration needs the editable base and the slider settings,
            // while the queued graph receives only the finished grayscale mask.
            if (preparedMaskBase) metadataAssets.maskBase = await uploadMetadataSnapshotAsset(
              await canvasClipboardBlob(preparedMaskBase), runMode, "mask-base");
          }
          if (prompt[manifest.mask.node]) prompt[manifest.mask.node].inputs[manifest.mask.field] = maskName;
        } else if (manifest.mask && !manifest.needs.mask) {
          // The Bridge Input is the sole source boundary and must never be
          // pruned. Empty the optional mask filename without changing the graph.
          if (prompt[manifest.mask.node]) prompt[manifest.mask.node].inputs[manifest.mask.field] = "";
        }
        if (metadataEnabled && !wantMask) metadataAssets.mask = "";
      }
      // reference (kontext) — auto-detected: used only when a reference image is present
      if (manifest.reference) {
        const useRef = !!modeRt(runMode).refImage;
        if (useRef) {
          setStatus("busy", "uploading reference…");
          const refMr = modeRt(runMode);
          let refName;
          if (metadataEnabled) {
            refName = await uploadMetadataSnapshotAsset(refMr.refImage.file, runMode, "reference");
            metadataAssets.reference = refName;
          } else {
            refName = refMr.refImage.uploadedName || await uploadBlob(refMr.refImage.file, `rms_one_${node.id}_${runMode}_ref.png`, { role: 'reference' });
            refMr.refImage.uploadedName = refName;
          }
          if (prompt[manifest.reference.node]) prompt[manifest.reference.node].inputs[manifest.reference.field] = refName;
          (manifest.reference.enable || []).forEach(([n, f, ref]) => { if (prompt[n]) prompt[n].inputs[f] = ref; });
        } else {
          if (metadataEnabled) metadataAssets.reference = "";
          (manifest.reference.prune || []).forEach((n) => { delete prompt[n]; });
        }
      }
      if (submission.cancelled) return;
      if (!pending.beforeUrl && SINGLE_VIEW_MODES.has(runMode)) {
        const source = workingCompareSource(runMode);
        if (source && !source.startsWith("data:")) {
          const blob = await readComparisonImage(() => fetch(source));
          pending.beforeUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader(); reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob);
          });
        } else pending.beforeUrl = source;
      }
      pending.beforeUrl = await croppedComparisonSource(pending.beforeUrl,
        snapCrop(unsnappedCanvasDimensions(runMode), params.op_snap));
      if (runMode === "upscale" && !options.folderBatch && modeRt(runMode).image !== upscaleSourceImage) {
        throw Error("Source changed during preparation; try Generate again");
      }
      const batchCount = options.folderBatch ? 1 : queueBatchCount(params._queue_batch);
      pending.batchSize = batchCount;
      pending.promptIds.clear();
      pending.completedPromptIds.clear();
      pending.queueing = true;
      pending.outputNode = manifest.output && manifest.output.node;
      for (let index = 0; index < batchCount; index += 1) {
        if (submission.cancelled) break;
        // Always work on a fresh clone: collapseBridgeInputsToJson mutates the
        // bridge node in place, so the shared `prompt` template must stay intact
        // (and per-item seeds must be patched before the payload is collapsed).
        const queuedPrompt = JSON.parse(JSON.stringify(prompt));
        let queuedSeed = seed;
        if (state.seedMode === "randomize" && index > 0) {
          queuedSeed = Math.floor(Math.random() * 0x100000000);
        } else if (state.seedMode === "increment") {
          queuedSeed = (seed + index) % 0x100000000;
        } else if (state.seedMode === "decrement") {
          queuedSeed = (seed - index + 0x100000000) % 0x100000000;
        }
        if (manifest.seed && queuedPrompt[manifest.seed.node]) {
          queuedPrompt[manifest.seed.node].inputs[manifest.seed.field] = queuedSeed;
        }
        // Final mutation before submit: fold the bridge's per-field inputs into
        // the single params_json payload the backend reads.
        collapseBridgeInputsToJson(queuedPrompt);
        inlineBridgeModelSettings(queuedPrompt);
        routeGGUFLoaders(queuedPrompt);
        const metadataWorkflow = !metadataEnabled
          ? null
          : multinodeMetadataWorkflow(node, runMode, queuedSeed, queuedPrompt, manifest, metadataAssets);
        const extraData = { preview_method: runMode === "upscale" ? "none" : "auto" };
        if (metadataWorkflow) extraData.extra_pnginfo = { workflow: metadataWorkflow };
        if (options.folderBatch) {
          if (state.seedMode === "increment") state.seed = (seed + 1) % 0x100000000;
          else if (state.seedMode === "decrement") state.seed = (seed - 1 + 0x100000000) % 0x100000000;
          seedUI?.render(); persist();
          return {prompt: queuedPrompt, extra_data: extraData};
        }
        setStatus("busy", batchCount === 1 ? "queued…" : `queueing ${index + 1}/${batchCount}…`);
        const q = await submission.submit(async () => {
          const result = await requestJson(() => api.fetchApi("/prompt", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: queuedPrompt,
              client_id: promptClientId,
              // SeedVR2 has no useful sampler stream. Other generation modes
              // retain Multinode's live sampler preview behind the busy overlay.
              extra_data: extraData,
            }),
          }), 'prompt');
          if (!result.prompt_id) throw new MultinodeRequestError('Error 103', 'Response has no prompt_id', 'prompt');
          return result;
        });
        if (!q) return;
        pending.promptId = q.prompt_id;
        pending.promptIds.add(String(q.prompt_id));
        state.seed = queuedSeed;
        replayEarlyRunEvents(q.prompt_id);
        if (!running) break; // An immediate failure may arrive before /prompt returns.
      }
      pending.queueing = false;
      if (state.seedMode === "increment") state.seed = (seed + batchCount) % 0x100000000;
      else if (state.seedMode === "decrement") state.seed = (seed - batchCount + 0x100000000) % 0x100000000;
      seedUI?.render();
      persist();
      finishCompletedBatchIfReady();
    } catch (e) {
      if (submission.cancelled) return;
      pending.queueing = false;
      busy.classList.remove("show"); running = false; syncSamplerPreviewStage(); stopRunTimer(); refreshGenerateState();
      setStatus("err", e, {mode: runMode});

    } finally {
      submission.finish();
      if (options.folderBatch && activeSubmission === submission) {
        running = false; busy.classList.remove("show"); stopRunTimer(); syncSamplerPreviewStage();
      }
      refreshGenerateState();
    }
  }
  function onProgress(ev) {
    const d = ev.detail || {};
    upscaleFolder.updateProgress(d);
    if (!running || !mine(d)) return;
    syncSamplerPreviewCaption(d.prompt_id);
    if (d.max) {
      const percent = Math.max(0, Math.min(100, Math.round((d.value / d.max) * 100)));
      busyFill.style.width = Math.min(99, percent) + "%";
      liveSamplerFill.style.width = percent + "%";
      liveSamplerProgress.textContent = `${d.value || 0} / ${d.max} · ${percent}%`;
    } else {
      liveSamplerProgress.textContent = "Generating";
      liveSamplerFill.style.width = "0%";
    }
    setStatus("busy", `running ${d.value || 0}/${d.max || "?"}`);
  }
  function onExecuting(ev) {
    upscaleFolder.updateProgress(ev.detail || {}, true);
    if (!running) return;
    const d = ev.detail || {};
    if (!d.prompt_id || !mine(d)) return;
    syncSamplerPreviewCaption(d.prompt_id);
  }
  function showResult(images, resultMode = pending.mode) {
    if (!images || !images.length) return;
    const stamp = Date.now();
    const im = images[0];
    const url = api.apiURL(`/view?filename=${encodeURIComponent(im.filename)}&type=${encodeURIComponent(im.type || "output")}&subfolder=${encodeURIComponent(im.subfolder || "")}&t=${stamp}`);
    const mr = modeRt(resultMode);
    const resultParams = modeParams(state, resultMode);
    const compositorBefore = resultParams?._editorOpen ? "" : (mr.compositorPreview || "");
    const roomBefore = mr.roomPreview || roomPreviewFromScene(resultParams._sceneJson) || "";
    const controlBefore = mr.controlPreview || "";
    const imageBefore = resultMode === "outpaint" ? (ensureOutpaintCompareSource() || mr.image?.url || "") : (mr.image?.url || "");
    const before = pending.mode === resultMode ? pending.beforeUrl : "";
    mr.resultBeforeUrl = before || compositorBefore || roomBefore || controlBefore || imageBefore;
    recordRecentResults(resultMode, images, stamp, mr.resultBeforeUrl);
    mr.resultUrl = url;
    if (SINGLE_VIEW_MODES.has(resultMode)) {
      mr._singleResult = { url, before: mr.resultBeforeUrl, key: galleryKey(im) };
    }
    mr.recentDetailOpen = false;
    mr.recentSelectedIndex = -1;
    mr.recentSelectedKey = "";
    mr.recentReturnUrl = "";
    mr.recentCompareUrl = "";
    if (ACTIVE_RECENT_VIEWER === recentViewerToken) ACTIVE_RECENT_VIEWER = null;
    delete mr.resultDimensions;
    rememberResultDimensions(resultMode, url);
    resultParams._lastResult = {
      filename: im.filename,
      subfolder: im.subfolder || "",
      type: im.type || "output",
      mtime: stamp,
      plannedSize: pending.plannedSize,
    };
    if (resultMode === "compose" || resultMode === "paint") {
      resultParams._lastResultProject = compositorProjectFingerprint(resultParams._compositorJson);
    }
    persist();
    // The result belongs to the tab that queued it. If the user switched tabs
    // while it was running, keep it stored there without touching this viewport.
    if (!current || current.mode !== resultMode) return;
    syncResultUseButton(resultMode);
    renderRecentPanel(resultMode);
    if (!resultParams._editorOpen) setupStage(current._manifest);
    queueViewportActionsSync();
  }

  function onExecuted(ev) {
    if (!running) return; const d = ev.detail || {}; if (!acceptRunEvent("executed", d)) return;
    if (pending.outputNode && String(d.node) !== String(pending.outputNode)) return;
    if (d.output && d.output.images) showResult(d.output.images, pending.mode);
  }
  function finish(ok, msg, errorContext) {
    if (ok) clearCompletedInpaintMask();
    pending.inpaintMask = null;
    running = false;
    syncSamplerPreviewStage();
    stopRunTimer();
    refreshGenerateState();
    busy.classList.remove("show");
    setStatus(ok ? "ok" : "err", msg, errorContext);
    if (pending.batchSize > 1 && current?.mode === pending.mode) setupStage(current._manifest);

  }
  function finishCompletedBatchIfReady() {
    const total = pending.promptIds.size;
    const done = pending.completedPromptIds.size;
    if (pending.queueing || !total || done < total) return false;
    finish(true, total > 1 ? `done — ${total} images` : "done");
    return true;
  }
  function onSuccess(ev) {
    if (!running) return;
    const d = ev.detail || {};
    if (!acceptRunEvent("execution_success", d)) return;
    if (!d.prompt_id || !pending.promptIds.size) { finish(true, "done"); return; }
    pending.completedPromptIds.add(String(d.prompt_id));
    const done = pending.completedPromptIds.size;
    const total = pending.promptIds.size;
    if (!finishCompletedBatchIfReady()) setStatus("busy", `completed ${done}/${total}…`);
  }
  function onError(ev) {
    if (!running) return;
    const d = ev.detail || {};
    if (!acceptRunEvent("execution_error", d)) return;
    finish(false, d.exception_message || d.exception_type || "see console", {
      execution: true, mode: pending.mode, nodeId: d.node_id, nodeType: d.node_type, exceptionType: d.exception_type,
    });
  }
  async function decodeComfyPreviewPacket(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 8) return { blob: null, meta: null };
    const view = new DataView(buffer);
    const eventType = view.getUint32(0);
    // BinaryEventTypes.PREVIEW_IMAGE: [event=1][image_type=1|2][image bytes]
    // BinaryEventTypes.UNENCODED_PREVIEW_IMAGE is sent as PREVIEW_IMAGE after server encoding.
    if (eventType === 1 || eventType === 2) {
      const imageType = view.getUint32(4);
      const mime = imageType === 2 ? "image/png" : "image/jpeg";
      return { blob: new Blob([buffer.slice(8)], { type: mime }), meta: null };
    }
    // BinaryEventTypes.PREVIEW_IMAGE_WITH_METADATA: [event=4][json_len][json][image bytes]
    if (eventType === 4) {
      const metaLen = view.getUint32(4);
      if (buffer.byteLength < 8 + metaLen) return { blob: null, meta: null };
      let meta = null;
      try {
        const json = new TextDecoder().decode(buffer.slice(8, 8 + metaLen));
        meta = JSON.parse(json);
      } catch {}
      return {
        blob: new Blob([buffer.slice(8 + metaLen)], { type: meta?.image_type || "image/png" }),
        meta,
      };
    }
    return { blob: null, meta: null };
  }
  async function previewDetailToBlobAndMeta(detail) {
    if (detail instanceof Blob) {
      const packet = await decodeComfyPreviewPacket(await detail.arrayBuffer());
      if (packet.blob) return packet;
      return { blob: detail, meta: null };
    }
    if (ArrayBuffer.isView(detail)) {
      const buffer = detail.buffer.slice(detail.byteOffset, detail.byteOffset + detail.byteLength);
      const packet = await decodeComfyPreviewPacket(buffer);
      if (packet.blob) return packet;
      return { blob: new Blob([buffer]), meta: null };
    }
    if (detail instanceof ArrayBuffer) {
      const packet = await decodeComfyPreviewPacket(detail);
      if (packet.blob) return packet;
      return { blob: new Blob([detail]), meta: null };
    }
    if (!detail || typeof detail !== "object") return { blob: null, meta: null };
    const meta = detail.metadata || detail.meta || detail.preview_metadata || detail.data?.metadata || null;
    const candidate = detail.blob || detail.image || detail.preview || detail.data?.blob || detail.data?.image || detail.data;
    if (candidate instanceof Blob) {
      const packet = await decodeComfyPreviewPacket(await candidate.arrayBuffer());
      return packet.blob ? { blob: packet.blob, meta: packet.meta || meta } : { blob: candidate, meta };
    }
    if (candidate instanceof ArrayBuffer) {
      const packet = await decodeComfyPreviewPacket(candidate);
      return packet.blob ? { blob: packet.blob, meta: packet.meta || meta } : { blob: new Blob([candidate]), meta };
    }
    if (ArrayBuffer.isView(candidate)) {
      const buffer = candidate.buffer.slice(candidate.byteOffset, candidate.byteOffset + candidate.byteLength);
      const packet = await decodeComfyPreviewPacket(buffer);
      return packet.blob ? { blob: packet.blob, meta: packet.meta || meta } : { blob: new Blob([buffer]), meta };
    }
    return { blob: null, meta };
  }
  async function onSamplerPreview(ev) {
    if (!running) return;
    if (pending.mode === "upscale") return;
    const { blob, meta } = await previewDetailToBlobAndMeta(ev?.detail);
    if (!running) return;
    if (!blob) return;
    const previewPromptId = meta?.prompt_id || meta?.promptId || ev?.detail?.prompt_id || ev?.detail?.promptId;
    if (previewPromptId && !mine({ prompt_id: previewPromptId })) return;
    setSamplerPreviewBlob(blob, pending.mode || modeKey());
  }
  async function stopCurrentMultinodeGeneration() {
    if (stoppingGeneration) return;
    if (upscaleFolder.active && current?.mode === "upscale") {
      try { await upscaleFolder.stop(); }
      catch (error) { setStatus("err", error.message || String(error)); }
      if (!upscaleFolder.preparing) return;
    }
    stoppingGeneration = true;
    refreshGenerateState();
    setStatus("busy", "stopping all generations…");
    try {
      await activeSubmission?.cancel(api);
      pending.promptId = null;
      pending.promptIds.clear();
      pending.completedPromptIds.clear();
      pending.batchSize = 1;
      pending.activePromptId = null;
      syncSamplerPreviewCaption();
      pending.queueing = false;
      pending.outputNode = null;
      pending.mode = null;
      running = false;
      syncSamplerPreviewStage();
      busy.classList.remove("show");
      busyFill.style.width = "0%";
      stopRunTimer();
      refreshGenerateState();
      setStatus("ok", "stopped");

    } catch (e) {
      setStatus("err", "stop failed: " + (e.message || e));
    } finally {
      stoppingGeneration = false;
      refreshGenerateState();
    }
  }
  const generationEvents = createGenerationEvents(api, {
    onExecuting, onProgress, onExecuted, onSuccess, onError, onSamplerPreview,
  });
  const onRecoveryComplete = () => {
    activeSubmission?.abandon();
    activeSubmission = null;
    earlyRunEvents.clear();
    pending.promptId = pending.activePromptId = pending.outputNode = pending.mode = null;
    pending.promptIds.clear(); pending.completedPromptIds.clear();
    pending.batchSize = 1; pending.queueing = false;
    stoppingGeneration = false;
    if (upscaleFolder.preparing) upscaleFolder.cancelled = true;
    finish(false, "ComfyUI restarted");
    setStatus("ok", "ComfyUI restarted");
    void upscaleFolder.refresh();
  };
  api.addEventListener('rms-recovery-complete', onRecoveryComplete);

  /* ---- fullscreen ---- */
  let fsHost = null;
  let coveredGraphCanvas = null;
  function syncFullscreenBounds() {
    if (!root.classList.contains("ro-fs")) return;
    const selectors = [
      ".workflow-tabs-container",
      ".comfyui-workflow-tabs",
      ".workflow-tab-bar",
      ".workflow-tabs",
    ];
    let top = 0;
    for (const selector of selectors) {
      const candidates = document.querySelectorAll(selector);
      for (const candidate of candidates) {
        const rect = candidate.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < 120) {
          top = Math.max(top, Math.ceil(rect.bottom));
        }
      }
      if (top > 0) break;
    }
    root.style.setProperty("--rms-multinode-fs-top", `${top}px`);
    fullscreenBackdrop.style.top = `${top}px`;
  }

  function updateFullscreenButton(isFullscreen = root.classList.contains("ro-fs") && root.parentElement === document.body) {
    if (isFullscreen) {
      fsBtn.innerHTML = IC_COLLAPSE;
      fsBtn.classList.add("is-active");
      fsBtn.title = "Exit fullscreen";
    } else {
      fsBtn.innerHTML = IC_EXPAND;
      fsBtn.classList.remove("is-active");
      fsBtn.title = "Expand to fullscreen";
    }
  }

  const fullscreenBackdrop = el("div", "ro-fullscreen-backdrop", { "aria-hidden": "true" });
  // ComfyUI mounts DOM widgets asynchronously and may reclaim this element
  // after loadGraphData has already restored fullscreen. Repair that ownership
  // change immediately, without waiting for a window focus/visibility event.
  const fullscreenMountObserver = new MutationObserver((records) => {
    if (records.some((record) => [...record.removedNodes].includes(root))) {
      ensureFullscreenIntegrity();
    }
  });

  function enterFullscreen() {
    if (!fsHost || fsHost === document.body) fsHost = root.parentElement;
    if (root.parentElement !== document.body) document.body.appendChild(root);
    document.body.insertBefore(fullscreenBackdrop, root);
    root.classList.add("ro-fs");
    fullscreenMountObserver.observe(document.body, { childList: true });
    coveredGraphCanvas = app.canvas;
    coverGraph(coveredGraphCanvas, root);
    syncFullscreenBounds();
    window.addEventListener("resize", syncFullscreenBounds, { passive: true });
    node._multinodeFullscreen = true;
    state.fullscreen = true;
    rememberSessionFullscreen(true);
    persist();
    updateFullscreenButton(true);
    node.setDirtyCanvas?.(true, true);
    requestAnimationFrame(applyPreviewZooms);
  }

  function exitFullscreen() {
    fullscreenMountObserver.disconnect();
    uncoverGraph(coveredGraphCanvas, root);
    coveredGraphCanvas = null;
    fullscreenBackdrop.remove();
    if (root.classList.contains("ro-fs") || root.parentElement === document.body) {
      root.classList.remove("ro-fs");
      root.style.removeProperty("--rms-multinode-fs-top");
      window.removeEventListener("resize", syncFullscreenBounds);
      node._multinodeFullscreen = false;
      state.fullscreen = false;
      rememberSessionFullscreen(false);
      persist();
      if (fsHost && fsHost !== document.body) fsHost.appendChild(root);
      updateFullscreenButton(false);
      node.setDirtyCanvas?.(true, true);
      requestAnimationFrame(applyPreviewZooms);
    } else {
      updateFullscreenButton(false);
    }
  }

  function toggleFullscreen() {
    const isActuallyFullscreen = root.classList.contains("ro-fs") && root.parentElement === document.body;
    if (isActuallyFullscreen) exitFullscreen();
    else enterFullscreen();
  }

  function ensureFullscreenIntegrity() {
    if (disposed) return;
    const shouldBeFullscreen = state.fullscreen === true || sessionFullscreenState(false)?.get(fullscreenStateKey) === true;
    const isActuallyFullscreen = root.classList.contains("ro-fs") && root.parentElement === document.body;
    if (shouldBeFullscreen && !isActuallyFullscreen) enterFullscreen();
    else if (!shouldBeFullscreen && root.classList.contains("ro-fs")) exitFullscreen();
    else updateFullscreenButton(isActuallyFullscreen);
  }
  node._multinodeSetFullscreen = (enabled) => {
    if (enabled) enterFullscreen();
    else exitFullscreen();
  };
  const restoreFullscreenPreference = () => requestAnimationFrame(() => setTimeout(() => {
    if (
      node.graph
      && (state.fullscreen === true || sessionFullscreenState(false)?.get(fullscreenStateKey) === true)
      && typeof node._multinodeSetFullscreen === "function"
    ) {
      node._multinodeSetFullscreen(true);
    }
    ensureFullscreenIntegrity();
  }, 0));
  restoreFullscreenPreference();
  window.addEventListener("focus", ensureFullscreenIntegrity, { passive: true });
  document.addEventListener("visibilitychange", ensureFullscreenIntegrity);

  /* ---- wire ---- */
  function closeOverlays() { settingsOv.classList.remove("show"); infoGuide.close(); galleryOv.classList.remove("show"); }
  settingsBtn.addEventListener("click", () => { infoGuide.close(); galleryOv.classList.remove("show"); buildSettings(); settingsOv.classList.toggle("show"); });
  sClose.addEventListener("click", closeOverlays);
  const dismissNodeSettingsOutside = event => {
    if (!settingsOv.classList.contains("show")) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (settingsOv.contains(target)) {
      if (target.closest(".ro-theme-color-picker, .ro-custom-swatch")) return;
        return;
    }
    if (settingsBtn.contains(target) || helpOv.contains(target)) return;
    settingsOv.classList.remove("show");
  };
  for (const type of ["pointerdown", "mousedown"]) document.addEventListener(type, dismissNodeSettingsOutside, true);

  fsBtn.addEventListener("click", toggleFullscreen);
  stopBtn.addEventListener("click", stopCurrentMultinodeGeneration);
  genBtn.addEventListener("click", () => {
    if (current?.mode === "upscale" && upscaleFolder.files.length) void generateFolder();
    else void generate();
  });
  // LiteGraph receives canvas wheel events before a compact DOM node can use
  // native scrolling. Drive our own scroll panes here, then stop the event so
  // the canvas cannot zoom while the user is navigating node controls.
  root.addEventListener("wheel", event => handlePanelWheel(root, event), { passive: false, capture: true });
  // Editor viewports keep their own zoom; their panels are handled above.
  // Skip the graph-forward + skip the editable/scrollable default check there too.
  forwardDomWheelToGraph(root, {
    ignore: (target) => {
      if (!(target instanceof Element)) return false;
      if (target.closest(".ro-bridge-host")) return true;
      if (target.closest(".ro-stage, .ro-preview-cell, .ro-single-result-view")) return true;
      if (target.closest(".ro-forge-settings, .ro-deps-body, .ro-side-scroll, .ro-recent-scroll, .ro-rail-modes")) return true;
      if (target.closest(".ro-ov-body")) return true;
      if (target.closest(".ro-dock, .ro-side-prompt")) return true;
      if (target.closest("input, textarea, select, [contenteditable='true']")) return true;
      return false;
    },
  });
  applyTheme();
  systemStatsToolbar.setEnabled(true);

  // Generic click pulse on every clickable button — short scale-down + faint
  // ring. Theme-neutral, always on (independent of Neon UI). The selector
  // covers every interactive control in the side panel and overlays.
  const CLICK_PULSE_SELECTOR = ".ro-generate, .ro-stop-generate, .ro-rail-btn, .ro-action-chip, .ro-presetbtn, .ro-chip, .ro-btn, .ro-format-trigger, .ro-format-option, .ro-op-anchor-cell, .ro-pillbtn, .ro-iconbtn, .ro-theme-tile, .ro-swatch, .ro-result-use, .ro-viewport-action, .ro-recent-card .ro-gal-thumb, .ro-gal-delete, .ro-x";
  root.addEventListener("click", (ev) => {
    // Studio uses one hover/press transition; do not replay a second pulse after release.
    if (root.classList.contains("ro-studio")) return;
    const t = ev.target instanceof Element ? ev.target.closest(CLICK_PULSE_SELECTOR) : null;
    if (!t || !root.contains(t)) return;
    t.classList.remove("ro-clicked");
    void t.offsetWidth;
    t.classList.add("ro-clicked");
    setTimeout(() => t.classList.remove("ro-clicked"), 320);
  }, true);

  const restoreMultinodeState = (raw) => {
    if (!raw) return;
    const ns = normalizeState(raw);
    const strippedPreview = captureAndStripEditorPreviews(ns);
    Object.assign(state, ns);
    state.modes = ns.modes || {}; state.theme = ns.theme;
    syncSamplerPreviewStage();
    let resetCompositorEditor = false;
    for (const mode of ["compose", "paint"]) {
      if (!state.modes[mode]?._editorOpen) continue;
      state.modes[mode]._editorOpen = false;
      resetCompositorEditor = true;
    }
    for (const mode of ["compose", "paint"]) {
      const modeRuntime = modeRt(mode);
      if (state.modes[mode]?._lastResult) modeRuntime.resultUrl = resultReferenceUrl(state.modes[mode]._lastResult);
      if (transientEditorPreviews[mode]) modeRuntime.compositorPreview = transientEditorPreviews[mode];
    }
    modeRt("controlnet").controlPreview = transientEditorPreviews.controlnet || "";
    if (strippedPreview || resetCompositorEditor) persist();
    forgeLayout.restore();
    promptTa.value = state.prompt || ""; if (seedUI) seedUI.render(); applyTheme(); applySourcePreviews();
    // buildUI can run before ComfyUI applies the serialized node properties.
    // Reconcile the drawer DOM with the restored preference now, otherwise a
    // saved collapsed drawer still looks open and its first click only fixes
    // the state/DOM mismatch instead of visibly toggling the panel.
    syncRecentPanelVisibility();
    removeLegacyExtInputs(); renderRail();
    if (state.tab) selectMode(state.tab);
    upscaleFolder.restore(state.upscaleBatchId);
    restoreFullscreenPreference();
  };
  const ctx = {
    root,
    captureRoomDraft() {
      const bridge = rt().bridge;
      if (bridge?.kind !== "room_planner" || !bridge.handle?.editor?.plan) return;
      state.modes.room_3d._sceneJson = bridge.handle.editor.serializeDraft();
      node.properties[STATE_PROP] = JSON.stringify(state);
    },
    cleanup() {
      if (disposed) return;
      ctx.captureRoomDraft();
      disposed = true;
      modeSelectionToken += 1;
      for (const url of inputObjectUrls) releaseInputObjectUrl(url);
      for (const mr of Object.values(rt().byMode)) {
        clearTimeout(mr.composeMaskPreviewTimer);
        mr.composeExactSourceController?.abort();
        mr.composeMaskPreviewController?.abort();
      }
      brushCursorMotion.hide();
      finishMaskRaster();
      maskRaster?.dispose();
      fullscreenMountObserver.disconnect();
      uncoverGraph(coveredGraphCanvas, root);
      coveredGraphCanvas = null;
      document.removeEventListener("keydown", onImagePasteKeydown, true);
      document.removeEventListener("paste", onImagePaste, true);
      document.removeEventListener("pointerdown", cancelClipboardPasteRequest, true);
      clearClipboardPasteRequest();
      upscaleFolder.dispose();
      document.removeEventListener("visibilitychange", refreshBackgroundUpscale);
      window.removeEventListener("focus", refreshBackgroundUpscale);
      canvasResize.dispose();
      previewResize.disconnect();
      if (viewportActionsSyncFrame) cancelAnimationFrame(viewportActionsSyncFrame);
      generationEvents.dispose();
      window.removeEventListener("rms-multinode-gallery-saved", onGallerySaved);
      for (const type of ["pointerdown", "mousedown"]) document.removeEventListener(type, dismissGenerationsOutside, true);
      for (const type of ["pointerdown", "mousedown"]) document.removeEventListener(type, dismissNodeSettingsOutside, true);
      systemStatsToolbar.dispose();
      window.removeEventListener("blur", finishRecentDragFallback);
      document.removeEventListener("dragend", finishRecentDragFallback);
      document.removeEventListener("dragover", guardRecentDragDefault, true);
      document.removeEventListener("drop", guardRecentDragDefault, true);
      window.removeEventListener("focus", ensureFullscreenIntegrity);
      document.removeEventListener("visibilitychange", ensureFullscreenIntegrity);
      document.removeEventListener("pointerdown", onPresetPickerPointerDown, true);
      if (ACTIVE_RECENT_VIEWER === recentViewerToken) ACTIVE_RECENT_VIEWER = null;
      stopRunTimer(true);
      clearAllSamplerPreviews();
      disposeSettings();
      api.removeEventListener('rms-recovery-complete', onRecoveryComplete);
      localization.dispose();
      cancelAnimationFrame(recentRenderFrame);
      recentCards.clear();
      unifiedGenerations.dispose();
      recentThumbnails.dispose();
      faceMaskFilter.dispose();
      infoGuide.dispose();
      disposeUpdates();
      forgeLayout?.dispose();
      mainCompareRenderer?.dispose();
      pairedCompareRenderer?.dispose();
      singleCompareRenderer?.dispose();
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onActionKey, true);
      window.removeEventListener("keydown", onEditorHistoryKey, true);
      try { disposeBridge(); } catch {}
      delete node._multinodeSetFullscreen;
      node._multinodeFullscreen = false;
      window.removeEventListener("resize", syncFullscreenBounds);
      root.style.removeProperty("--rms-multinode-fs-top");
      if (root.classList.contains("ro-fs")) root.classList.remove("ro-fs");
      fullscreenBackdrop.remove();
      // A fullscreen root is temporarily moved from the DOM widget into body.
      // When another workflow replaces this graph, remove that detached UI so
      // it cannot keep covering the newly opened workflow canvas.
      if (root.parentElement === document.body) root.remove();
    },
    refreshSourcePills,
    removeLegacyExtInputs,
    onConfigured(info) {
      restoreMultinodeState(node.properties?.[STATE_PROP] ?? info?.properties?.[STATE_PROP]);
    },
    async init() {
      if (disposed) return;
      upscaleFolder.restore(state.upscaleBatchId);
      setStatus("busy", "loading workflows…");
      removeLegacyExtInputs();
      try {
        await migrateLegacyMaskStates();
        await REG.loadRegistry();
        if (disposed) return;
        renderRail();
        const target = state.tab && REG.modes.find((m) => m.mode === state.tab)
          ? state.tab : (REG.modes.find((m) => m._ready)?.mode || REG.modes[0]?.mode);
        if (target) await selectMode(target);
        if (disposed) return;
        restoreFullscreenPreference();
        setStatus("ok", REG.modes.length ? `${REG.modes.length} mode(s) loaded` : "no workflows found");
      } catch (e) { setStatus("err", "init failed: " + e.message); }
    },
  };
  return ctx;
}

/* ============================ registration ============================ */
function clampNode(node) {
  if (!node.size) node.size = [...DEFAULT_NODE_SIZE];
  node.size[0] = Math.max(MIN_NODE_WIDTH, node.size[0]);
  node.size[1] = Math.max(MIN_NODE_HEIGHT, node.size[1]);
}

const BRIDGE_INPUT_CLASSES = new Set([
  "RMSBridgeInput",
]);
// RMSBridgeInput carries every parameter inside a single params_json widget, so
// its widget schema is one field. This removes the old positional fragility:
// there is nothing to shift with one widget. The JSON key vocabulary below is
// only used to build a complete payload when collapsing per-field patches at
// queue time (see collapseBridgeInputsToJson).
const BRIDGE_PARAMS_ORDER = [
  "_bridge_version",
  "mode",
  "text",
  "steps",
  "seed",
  "save_metadata",
  "mask_blend",
  "context_area",
  "image_file",
  "mask_file",
  "reference_file",
  "compositor_json",
  "scene_json",
  "diffusion_model",
  "clip",
  "vae",
  "lora_1",
  "lora_1_strength",
  "lora_2",
  "lora_2_strength",
  "lora_3",
  "lora_3_strength",
  "control_pose_json",
  "control_layers_json",
  "control_depth_cache",
  "control_skeleton_only",
  "resize_to",
  "width",
  "height",
  "final_resolution",
  "op_snap"
];
const BRIDGE_PARAMS_DEFAULTS = [
  9,
  "",
  "",
  4,
  0,
  true,
  64,
  1.5,
  "",
  "",
  "",
  "{}",
  "{}",
  "",
  "",
  "",
  "",
  1.0,
  "",
  1.0,
  "",
  1.0,
  "{\"canvas_width\": 512, \"canvas_height\": 512, \"people\": []}",
  "{\"image\": {\"v\": false, \"a\": 0.3}, \"skeleton\": {\"v\": true, \"a\": 1.0}, \"depth\": {\"v\": false, \"a\": 1.0}}",
  "",
  false,
  1024,
  1024,
  1024,
  4096,
  0
];
const BRIDGE_INPUT_SCHEMAS = {
  RMSBridgeInput: {
    order: ["params_json"],
    defaults: ["{}"],
  },
};

function normalizeBridgeWidgetValues(rawValues, classType = "RMSBridgeInput") {
  const schema = BRIDGE_INPUT_SCHEMAS[classType] || BRIDGE_INPUT_SCHEMAS.RMSBridgeInput;
  const values = Array.isArray(rawValues) ? rawValues : [];
  return schema.defaults.map((fallback, index) =>
    values[index] === undefined || values[index] === null ? fallback : values[index]
  );
}

function bridgeInputsById(apiWorkflow) {
  const result = {};
  for (const [nodeId, apiNode] of Object.entries(apiWorkflow || {})) {
    const schema = BRIDGE_INPUT_SCHEMAS[apiNode?.class_type];
    if (!schema || !apiNode?.inputs) continue;
    result[String(nodeId)] = Object.fromEntries(schema.order.map((field, index) => [
      field,
      Object.prototype.hasOwnProperty.call(apiNode.inputs, field)
        ? apiNode.inputs[field]
        : schema.defaults[index],
    ]));
  }
  return result;
}

function normalizeBridgeUiWorkflow(uiWorkflow, canonicalById = null) {
  migrateBridgeUi(uiWorkflow);
  for (const uiNode of uiWorkflow?.nodes || []) {
    const schema = BRIDGE_INPUT_SCHEMAS[uiNode?.type];
    if (!schema) continue;
    const canonical = canonicalById?.[String(uiNode.id)];
    uiNode.widgets_values = canonical
      ? schema.order.map((field, index) => canonical[field] ?? schema.defaults[index])
      : normalizeBridgeWidgetValues(uiNode.widgets_values, uiNode.type);
  }
  return uiWorkflow;
}
// Collapse a fully-patched RMSBridgeInput node's per-field inputs into the single
// params_json payload the backend now expects. Must run last, right before the
// prompt is submitted, so every earlier patch (uploads, snap, seed) is captured.
// Room 3D's legacy bridge keeps its named widgets and is intentionally skipped.
function collapseBridgeInputsToJson(prompt) {
  for (const node of Object.values(prompt || {})) {
    if (!node || node.class_type !== "RMSBridgeInput") continue;
    const inputs = node.inputs || {};
    const links = {};
    const payload = {};
    for (const [key, value] of Object.entries(inputs)) {
      if (key === "params_json") continue;
      // Bridge Input has no socket inputs, but preserve a link array defensively.
      if (Array.isArray(value) && value.length === 2 && (typeof value[0] === "string" || typeof value[0] === "number")) {
        links[key] = value;
      } else {
        payload[key] = value;
      }
    }
    // Fill any field the workflow never patched so the payload stays complete
    // and self-documenting; the backend also defaults, so this is belt-and-braces.
    BRIDGE_PARAMS_ORDER.forEach((name, index) => {
      if (!Object.prototype.hasOwnProperty.call(payload, name)) payload[name] = BRIDGE_PARAMS_DEFAULTS[index];
    });
    node.inputs = { ...links, params_json: JSON.stringify(payload) };
  }
}

const BRIDGE_OUTPUT_CLASSES = new Set([
  "RMSBridgeOutput",
]);
const MULTINODE_OUTPUT_ROOT = "Multinode";

export function multinodeOutputPrefix(mode) {
  const safeMode = String(mode || "result")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "") || "result";
  return `${MULTINODE_OUTPUT_ROOT}/${safeMode}/${safeMode}`;
}

function routeMultinodeOutputPrompt(prompt, mode) {
  const filenamePrefix = multinodeOutputPrefix(mode);
  for (const node of Object.values(prompt || {})) {
    if (!node || !BRIDGE_OUTPUT_CLASSES.has(node.class_type)) continue;
    const inputs = node.inputs || (node.inputs = {});
    inputs.filename_prefix = filenamePrefix;
  }
  return filenamePrefix;
}

function hideBridgeTransportWidgets(node) {
  for (const widget of node.widgets || []) {
    if (BRIDGE_OUTPUT_CLASSES.has(node.comfyClass) && widget.name !== "filename_prefix") continue;
    if (!widget._rmsBridgeTransportHidden) {
      widget._rmsBridgeTransportHidden = true;
      widget._rmsBridgeOriginalType = widget.type;
    }
    // Keep widget.value and serializeValue untouched: ComfyUI still serializes
    // the transport payload into the API prompt, while the workflow editor no
    // longer presents it as a second set of user-editable settings.
    widget.type = "converted-widget";
    widget.hidden = true;
    widget.computeSize = () => [0, -4];
    widget.draw = () => {};
    widget.mouse = () => false;
    for (const key of ["element", "inputEl", "el", "domElement"]) {
      const element = widget[key];
      if (element instanceof HTMLElement) {
        element.hidden = true;
        element.style.setProperty("display", "none", "important");
        element.style.setProperty("visibility", "hidden", "important");
        element.style.setProperty("pointer-events", "none", "important");
      }
    }
  }

  const compact = () => {
    try {
      const measured = node.computeSize?.() || node.size || [240, 80];
      node.setSize?.([
        Math.max(220, Math.round(Number(measured[0]) || 220)),
        Math.max(60, Math.round(Number(measured[1]) || 60)),
      ]);
      node.setDirtyCanvas?.(true, true);
    } catch (error) {
      console.warn("[RMS Multinode] bridge widget hiding failed:", error);
    }
  };
  compact();
  requestAnimationFrame(compact);
}

app.registerExtension({
  name: "RMS.Multinode",
  beforeConfigureGraph(graph) {
    migrateBridgeUi(graph);
  },
  setup() {
    ensureWorkflowEditorBar();
    void import(api.apiURL('/rms/launch/v3/recovery_client.js?v=20261101-memory'))
      .then(({initializeRecovery}) => initializeRecovery(api)).catch(() => {});
  },
  async nodeCreated(node) {
    const configureWidgets = node.onConfigure;
    node.onConfigure = function () {
      const result = configureWidgets?.apply(this, arguments);
      const values = this.properties?.rms_migrated_widgets;
      if (values) {
        for (const [name, value] of Object.entries(values)) {
          const widget = this.widgets?.find(w => w.name === name);
          if (widget) widget.value = value;
        }
        delete this.properties.rms_migrated_widgets;
      }
      return result;
    };
    if (BRIDGE_INPUT_CLASSES.has(node.comfyClass) || BRIDGE_OUTPUT_CLASSES.has(node.comfyClass)) {
      if (BRIDGE_INPUT_CLASSES.has(node.comfyClass)) labelBridgeOutputs(node);
      hideBridgeTransportWidgets(node);
      const originalConfigure = node.onConfigure;
      node.onConfigure = function () {
        const result = originalConfigure?.apply(this, arguments);
        if (BRIDGE_INPUT_CLASSES.has(this.comfyClass)) labelBridgeOutputs(this);
        hideBridgeTransportWidgets(this);
        return result;
      };
      return;
    }
    if (node.comfyClass !== NODE_NAME) return;
    if (node._multinodeInit) return;
    node._multinodeInit = true;
    try {
      injectStyle();
      const syncTitle = () => {
        if (!node.title || node.title === "Multinode" || node.title === NODE_NAME || node.title === "Multinode | for FLUX.2 klein") node.title = GRAPH_NODE_TITLE;
      };
      syncTitle();
      // Keep LiteGraph's title bar visible — it gives us a draggable strip even
      // when no inputs are present, and it's where the developer badge anchors.
      try { node.flags = node.flags || {}; delete node.flags.no_title; } catch {}
      // Node body matches the DOM panel surface so any rendering sliver around
      // the DOM widget is invisible. Title bar uses its own color, which is the
      // ONLY place the "node color" actually shows.
      node.bgcolor = NODE_BG; node.color = NODE_TITLE_BG;
      node.size = Array.isArray(node.size) && node.size[0] >= MIN_NODE_WIDTH ? node.size : [...DEFAULT_NODE_SIZE];
      clampNode(node);

      const ctx = buildUI(node);
      const widgetBody = el("div", "rms-multinode-widget");
      const titleDot = el("span", "rms-multinode-title-dot");
      titleDot.setAttribute("aria-hidden", "true");
      widgetBody.append(ctx.root, titleDot);
      // Forward just the covered corners to LiteGraph's resize handler. It owns
      // pointer capture, graph coordinates, snapping and undo for the drag.
      for (const corner of ["sw", "se"]) {
        const handle = el("div", `rms-multinode-resize ${corner}`);
        handle.setAttribute("aria-hidden", "true");
        handle.addEventListener("pointerdown", (event) => {
          const canvas = app.canvas;
          if (event.button !== 0 || canvas.read_only || !canvas.allow_dragnodes || node.pinned || node.resizable === false) return;
          canvas.adjustMouseEvent(event);
          if (!node.findResizeDirection(event.canvasX, event.canvasY)) return;
          event.preventDefault();
          event.stopPropagation();
          canvas.processMouseDown(event);
        });
        widgetBody.appendChild(handle);
      }
      const domWidget = node.addDOMWidget("RMSMultinodeUI", "custom", widgetBody, {
        hideOnZoom: false,
        getValue: () => null,
        setValue: () => {},
        getMinHeight: () => 0,
        margin: 0,
      });
      if (domWidget) domWidget.serialize = false;
      const getWidgetOnPos = node.getWidgetOnPos;
      node.getWidgetOnPos = function (x, y) {
        return this.findResizeDirection(x, y) ? null : getWidgetOnPos.apply(this, arguments);
      };
      node.onDrawTitleBox = function (canvas, titleHeight) {
        const accent = ctx.root.style.getPropertyValue("--acc") || BASE_THEME_PALETTE.acc;
        const center = titleHeight / 2;
        titleDot.style.color = accent;
        titleDot.style.left = `${center - 5}px`;
        titleDot.style.top = `${-domWidget.y - center - 5}px`;
        // The DOM widget is hidden when collapsed; retain its accent marker.
        if (this.flags.collapsed) {
          canvas.save();
          canvas.fillStyle = accent;
          canvas.beginPath();
          canvas.arc(center, -center, 5, 0, Math.PI * 2);
          canvas.fill();
          canvas.restore();
        }
      };

      const origResize = node.onResize;
      node.onResize = function () {
        clampNode(this);
        const res = origResize?.apply(this, arguments);
        ctx.root.style.width = "100%";
        this.setDirtyCanvas?.(true, true);
        return res;
      };
      const origConns = node.onConnectionsChange;
      node.onConnectionsChange = function () { const res = origConns?.apply(this, arguments); ctx.refreshSourcePills(); return res; };
      // Suppress Comfy's default OUTPUT_NODE preview-image widget. Multinode is
      // OUTPUT_NODE=True for prompt-queue purposes, but we render results inside
      // our own DOM stage — letting Comfy attach a separate img widget grows the
      // node and shoves the DOM widget aside (especially with huge upscale
      // outputs, where the image widget computeSize blows up the node bbox and
      // never shrinks back). Hard no-op the default handler and lock node.imgs.
      node.onExecuted = function () {};
      node.imgs = [];
      try {
        Object.defineProperty(node, "imgs", {
          configurable: true,
          enumerable: true,
          get() { return []; },
          set() { /* swallow assignments from Comfy default executed path */ },
        });
      } catch {}
      const origConfigure = node.onConfigure;
      node.onConfigure = function (info) {
        const res = origConfigure?.apply(this, arguments);
        syncTitle();
        node.bgcolor = NODE_BG; node.color = NODE_TITLE_BG;
        try { ctx.onConfigured(info); } catch (e) { console.warn("[RMS Multinode] onConfigured:", e); }
        return res;
      };
      const origSerialize = node.onSerialize;
      node.onSerialize = function (info) {
        ctx.captureRoomDraft();
        const result = origSerialize?.apply(this, arguments);
        info.properties = { ...info.properties, [STATE_PROP]: node.properties[STATE_PROP] };
        return result;
      };
      const origRemoved = node.onRemoved;
      node.onRemoved = function () { try { ctx.cleanup(); } catch {} return origRemoved?.apply(this, arguments); };

      ctx.init();
    } catch (e) {
      node._multinodeInit = false;
      console.error("[RMS Multinode] init failed:", e);
    }
  },
});
