const PHOSPHOR_STYLE_ID = "rms-phosphor-light-style";
const PHOSPHOR_THIN_STYLE_ID = "rms-phosphor-thin-style";
const PHOSPHOR_ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Phosphor Light reads a little smaller than the previous hand-drawn glyphs
// at the same nominal size. Keep one modest scale adjustment for the complete
// icon system so modes, cards and embedded editors remain visually related.
export const PHOSPHOR_ICON_SCALE = 1.1;

export function ensurePhosphorStyles() {
  const styles = [
    ["rms-phosphor-fill-style", "./vendor/phosphor-fill/style.css"],
    [PHOSPHOR_STYLE_ID, "./vendor/phosphor-light/style.css"],
    [PHOSPHOR_THIN_STYLE_ID, "./vendor/phosphor-thin/style.css"],
  ];
  for (const [id, path] of styles) {
    if (document.getElementById(id)) continue;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = new URL(path, import.meta.url).href;
    document.head.appendChild(link);
  }
}

export function phosphorIcon(name, size = 16, className = "") {
  const iconName = PHOSPHOR_ICON_NAME.test(String(name || "")) ? String(name) : "sparkle";
  const requestedSize = Number(size) || 16;
  const iconSize = Math.max(8, Math.min(64, Math.round(requestedSize * PHOSPHOR_ICON_SCALE)));
  const extraClass = String(className || "").replace(/[^a-zA-Z0-9 _-]/g, "").trim();
  return `<i class="ph-light ph-${iconName}${extraClass ? ` ${extraClass}` : ""}" style="font-size:${iconSize}px" aria-hidden="true"></i>`;
}

export const PHOSPHOR_MODE_ICON = Object.freeze({
  t2i: "text-aa",
  i2i: "images-square",
  inpaint: "paint-brush",
  outpaint: "corners-out",
  compose: "stack",
  paint: "pencil-line",
  faceswap: "user-switch",
  controlnet: "person-arms-spread",
  room_3d: "cube-focus",
  upscale: "resize",
});

const SHARED_ACTION_ICON = Object.freeze({
  refine: "sparkle",
  replace: "arrows-clockwise",
  remove: "trash-simple",
  delete: "trash-simple",
  add: "plus",
  fill: "paint-bucket",
  sketch: "pencil-line",
  photo: "camera",
  night: "moon-stars",
});

export const PHOSPHOR_CARD_ICON = Object.freeze({
  compose: Object.freeze({ Refine: "sparkle", replace: "arrows-clockwise", integrate: "stack", fill: "paint-bucket", harmonize: "sparkle", remove: "trash-simple" }),
  controlnet: Object.freeze({ refcontrol: "person-arms-spread" }),
  faceswap: Object.freeze({ swap: "user-switch" }),
  i2i: Object.freeze({
    stylization: "palette",
    white_background: "selection-background",
    view: "arrows-clockwise",
    remove: "eraser",
    turn_above: "arrow-up",
    turn_right: "arrow-clockwise",
    show_front: "user-focus",
    grid_2x2: "grid-four",
    replace_clothes: "t-shirt",
    anime: "mask-happy",
    transform_real: "camera",
    place_character: "user-plus",
    remove_character: "user-minus",
    relight_night: "moon-stars",
    relight_day: "sun",
    sketch: "pencil-line",
    refine: "sparkle",
    refine_night: "cloud-moon",
    refine_white: "sun-dim",
  }),
  inpaint: Object.freeze({
    replace: "arrows-clockwise",
    remove: "trash-simple",
    add: "plus",
    fill: "paint-bucket",
    add_shadow: "circle-half-tilt",
    add_lighting: "lightbulb",
    delete: "trash-simple",
    refine: "sparkle",
    replace_material: "swatches",
  }),
  outpaint: Object.freeze({ extend: "corners-out" }),
  paint: Object.freeze({
    transform: "arrows-clockwise",
    render: "camera",
    restyle: "palette",
    island: "island",
    logo: "shapes",
    character: "person",
    product_concept: "package",
    architecture: "buildings",
    world_map: "map-trifold",
    landscape: "mountains",
    diorama: "cube",
    game_level: "game-controller",
    pattern: "grid-nine",
    blueprint: "blueprint",
    icon: "shapes",
    tattoo: "pen-nib",
    sculpture: "person-simple",
  }),
  room_3d: Object.freeze({ photo: "camera", daylight: "sun", sunset: "sun-horizon", night: "moon-stars", sketch: "pencil-line" }),
  t2i: Object.freeze({ minimalist_interior: "armchair", photo: "camera", close_up: "magnifying-glass-plus" }),
  upscale: Object.freeze({ upscale: "resize" }),
});

export function phosphorCardIconName(mode, action) {
  const declared = String(action?.icon || "").trim();
  if (PHOSPHOR_ICON_NAME.test(declared)) return declared;
  const actionId = String(action?.id || "");
  return PHOSPHOR_CARD_ICON[mode]?.[actionId]
    || SHARED_ACTION_ICON[actionId.toLowerCase()]
    || "sparkle";
}

export const PHOSPHOR_COMPOSITOR_ICON = Object.freeze({
  add: "image-square",
  layerAdd: "stack-plus",
  maskAdd: "selection-plus",
  maskDelete: "selection-slash",
  contextMask: "selection-background",
  apply: "check",
  lock: "lock",
  unlock: "lock-open",
  cursor: "cursor",
  move: "arrows-out-cardinal",
  erase: "eraser",
  deform: "bounding-box",
  crop: "crop",
  rectangle: "rectangle",
  line: "line-segment",
  text: "text-t",
  brush: "paint-brush",
  eyedropper: "eyedropper",
  mask: "selection",
  frame: "selection",
  gradient: "circle-half-tilt",
  active: "cursor-click",
  trash: "trash-simple",
  delete: "selection-slash",
  copy: "selection-background",
  up: "arrow-up",
  down: "arrow-down",
  eye: "eye",
  eyeOff: "eye-slash",
  fit: "scan",
  adjustSize: "frame-corners",
  clear: "x-square",
  properties: "sliders-horizontal",
  saveDisk: "floppy-disk",
  folder: "folder-open",
  smart: "magic-wand",
  bg: "subtract-square",
  snap: "magnet",
  mirrorH: "flip-horizontal",
  mirrorV: "flip-vertical",
  collapse: "corners-in",
  undo: "arrow-counter-clockwise",
  redo: "arrow-clockwise",
  reset: "arrow-counter-clockwise",
  fill: "paint-bucket",
  outline: "square",
});

ensurePhosphorStyles();
