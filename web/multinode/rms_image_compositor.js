import { createPerspectiveRenderer, renderPerspectiveWebGL, invertMat3, inverseHomographyFromUnitSquare } from "./compositor_perspective.js";
import { createComposeDropZones } from "./compose_drop.js";
import { browserImageReference, fetchBrowserImage } from "./browser_image.js";
import { nextComposeImportOrder } from "./compose_slot.js";
import { nativeSamName } from "./native_models.js";
import { samMaskBounds } from "./sam_mask_bounds.js";
import { softBrushFalloff, addSoftBrushStops, rasterizeBrushSegment } from "./brush_math.js";
import { LiveBrushRaster } from "./brush_raster.js";
import { createBrushCursor } from "./brush_cursor_surface.js";
import { BrushCursorMotion } from "./brush_cursor_motion.js";
import { requestEditorValue } from "./input_dialog.js";
import { MaskPreviewCache } from "./mask_preview_cache.js?build=20260917-budget";
import { selectedIconSvg, studioIcon } from "./studio_icons.js";
import { app } from "../../../scripts/app.js";
import { mountComposeStudio, syncComposeStudio } from "./compose_studio.js?build=20261114-paint-studio";
import { api } from "../../../scripts/api.js";
import { EditCoalescer } from "./rms_edit_coalescer.js";
import { consumeEditorHistoryShortcut } from "./editor_history_shortcut.js";
import { invertOpaqueMaskPixels, isMaskInvertShortcut } from "./rms_mask_tools.js";
import { PHOSPHOR_COMPOSITOR_ICON, phosphorIcon } from "./phosphor_icons.js";
import {
  INLINE_TEXT_PLACEHOLDER,
  canOpenInlineTextFromTool,
  inlineTextKeyIntent,
  inlineTextLineCenterOffset,
  normalizeInlineText,
  replaceInlineTextSelection,
  retainedInlineTextScale,
} from "./rms_inline_text.js";
import {
  movePerspectiveCorner,
  normalizePerspectiveSourceBounds,
  perspectiveLocalToUnit,
  perspectiveUnitToLocal,
  quadIsConvex,
  rotatePerspectivePoints,
} from "./rms_perspective.js";

const EDITOR_TITLE = "Image Compositor";
const EMBEDDED_DEFAULT_BACKGROUND = "#303136";
const STYLE_ID = "rms-image-compositor-style";
const EYEDROPPER_CURSOR = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 36 36'%3E%3Cg transform='rotate(45 18 18)' fill='%23060608' stroke='%23060608' stroke-linejoin='round'%3E%3Crect x='13' y='-2' width='10' height='18' rx='5'/%3E%3Cpath d='M9 14h18v8H9z'/%3E%3Cpath d='M14 20h8v15a4 4 0 0 1-8 0z' fill='%23f6f7fb' stroke-width='2'/%3E%3Cpath d='M15.5 23h5v12a2.5 2.5 0 0 1-5 0z'/%3E%3C/g%3E%3Cpath d='M4 28c0-3 4-7 4-7s4 4 4 7a4 4 0 1 1-8 0z' fill='%23060608'/%3E%3C/svg%3E\") 4 18, crosshair";
const COMPOSE_EYEDROPPER_CURSOR = `url("${new URL("./compose_eyedropper_cursor.svg?build=20260921-toolbar-match", import.meta.url).href}") 2 17, crosshair`;
const CROP_OUTPUT_SIZE_OPTIONS = ["512", "768", "1024", "1536", "original"];
const COMFY_ASSET_MIME = "application/x-comfy-asset-info";
// How long a layer edit waits for the gesture to settle before it is uploaded
// and pushed onto the undo stack. Long enough to swallow a slider drag, short
// enough that releasing the slider feels immediate. See scheduleLayerCommit().
const LAYER_COMMIT_COALESCE_MS = 350;
// Undo depth. Each entry is a full serialized project, so the stack is capped
// rather than left to grow for the lifetime of the editor.
const MAX_HISTORY_ENTRIES = 100;
// Context-mask editing is a preview concern only. The stored mask stays at
// full strength; only positive mask pixels receive this translucent tint.
const CONTEXT_MASK_PREVIEW_OPACITY = 0.5;
const CONTEXT_MASK_PREVIEW_RGB = [127, 201, 138];
const SELECTION_OVERLAY_BASE_PAD = 96;
// Bounds the editor's hit area around the document. It no longer sizes any
// element: the overlay covers the viewport and never changes shape.
const SELECTION_OVERLAY_MAX_PAD = 2048;

export function writeContextMaskPreviewPixels(automaticPixels, manualPixels, targetPixels, regularPaintPixels = null) {
  const length = targetPixels?.length || 0;
  for (let index = 0; index < length; index += 4) {
    const automaticStrength = automaticPixels?.[index + 3] || 0;
    const manualStrength = manualPixels?.[index] || 0;
    const regularPaintStrength = regularPaintPixels?.[index + 3] || 0;
    // A normal Brush layer may participate in the generated output mask, but
    // it is authored artwork, not a Context Mask stroke.  Remove only its
    // contribution from the automatic preview.  A separately painted manual
    // context mask remains visible even when it crosses the same pixels.
    const visibleAutomaticStrength = Math.round(
      automaticStrength * (1 - regularPaintStrength / 255),
    );
    targetPixels[index] = CONTEXT_MASK_PREVIEW_RGB[0];
    targetPixels[index + 1] = CONTEXT_MASK_PREVIEW_RGB[1];
    targetPixels[index + 2] = CONTEXT_MASK_PREVIEW_RGB[2];
    targetPixels[index + 3] = Math.max(visibleAutomaticStrength, manualStrength);
  }
  return targetPixels;
}

const TEXT_FONT_FAMILIES = [
  ["Inter", "Inter, Segoe UI, Arial, sans-serif"],
  ["Russo One", '"RMS Russo One", sans-serif'],
  ["Rubik Mono One", '"RMS Rubik Mono One", sans-serif'],
  ["Unbounded", '"RMS Unbounded", sans-serif'],
  ["Michroma", '"RMS Michroma", sans-serif'],
  ["Allura", '"RMS Allura", cursive'],
  ["Audiowide", '"RMS Audiowide", sans-serif'],
  ["Comfortaa", '"RMS Comfortaa", sans-serif'],
  ["Lobster", '"RMS Lobster", cursive'],
  ["Marck Script", '"RMS Marck Script", cursive'],
  ["Yeseva One", '"RMS Yeseva One", serif'],
  ["Arial", "Arial, sans-serif"],
  ["Bahnschrift", "Bahnschrift, sans-serif"],
  ["Calibri", "Calibri, sans-serif"],
  ["Cambria", "Cambria, serif"],
  ["Candara", "Candara, sans-serif"],
  ["Corbel", "Corbel, sans-serif"],
  ["Ebrima", "Ebrima, sans-serif"],
  ["Gabriola", "Gabriola, cursive"],
  ["Gadugi", "Gadugi, sans-serif"],
  ["Georgia", "Georgia, serif"],
  ["Times New Roman", "Times New Roman, serif"],
  ["Courier New", "Courier New, monospace"],
  ["Malgun Gothic", "Malgun Gothic, sans-serif"],
  ["Modern No. 20", "Modern No. 20, serif"],
  ["Nirmala UI", "Nirmala UI, sans-serif"],
  ["Segoe Print", "Segoe Print, cursive"],
  ["Segoe Script", "Segoe Script, cursive"],
  ["Segoe UI", "Segoe UI, sans-serif"],
  ["Sitka Text", "Sitka Text, serif"],
  ["Sylfaen", "Sylfaen, serif"],
  ["Tahoma", "Tahoma, sans-serif"],
  ["Verdana", "Verdana, sans-serif"],
  ["Trebuchet MS", "Trebuchet MS, sans-serif"],
  ["Impact", "Impact, sans-serif"],
];
const BUNDLED_TEXT_FONT_FILES = new Set([
  "Michroma-Regular.ttf",
  "Allura-Regular.ttf",
  "Audiowide-Regular.ttf",
  "Comfortaa.ttf",
  "Lobster-Regular.ttf",
  "MarckScript-Regular.ttf",
  "RubikMonoOne-Regular.ttf",
  "RussoOne-Regular.ttf",
  "Unbounded.ttf",
  "YesevaOne-Regular.ttf",
]);
const COMPOSITOR_I18N = {
  en: {
    title: "Image Compositor",
    interface: "Interface",
    cropProcessing: "Crop processing",
    original: "Original",
    saveOnlyMask: "Save Only Mask",
    saveVisibleMask: "Save With Visible Mask",
    save: "Save",
    addImage: "Add Image",
    removeBg: "Remove BG",
    snap: "Snap",
    mirrorH: "Mirror H",
    mirrorV: "Mirror V",
    duplicate: "Duplicate",
    delete: "Delete",
    clear: "Clear",
    saveToDisk: "Save PNG",
    openSaveFolder: "Open folder",
    properties: "Properties",
    adjustToSize: "Adjust to size",
    undo: "Undo",
    redo: "Redo",
    fit: "Fit",
    resetDeform: "Reset Deform",
    erase: "Erase",
    restore: "Restore",
    size: "Size",
    soft: "Soft",
    opacity: "Opacity",
    blur: "Blur",
    eraser: "Eraser",
    brush: "Brush",
    fill: "Fill",
    outline: "Outline",
    text: "Text",
    width: "W",
    height: "H",
    background: "BG",
    select: "Select",    frame: "Frame",
    gradient: "Gradient",
    move: "Move",
    deform: "Deform",
    cropIn: "Crop In",
    cropOut: "Crop",
    rectangle: "Rectangle",
    line: "Line",
    smartSelect: "SAM Select",
    segmentationModel: "Model",
    clearPoints: "Clear Points",
    createLayer: "Create Layer",
    createSelection: "Create Selection",
    replaceFill: "Replace fill",
    bgModel: "RMBG",
    layers: "Layers",
    top: "Top",
    blend: "Blend",
    emptyLayer: "Empty Layer",
    contextMask: "Context Mask",
    clearContextMask: "Clear context mask",
    createMask: "Create mask",
    deleteMask: "Del mask",
    maskActive: "Mask active",
    maskOff: "Mask off",
    up: "Up",
    down: "Down",
    removingBackground: "Please wait. Removing background",
    segmentingObject: "Please wait. Segmenting object",
    layerWord: "layers",
  },
  ru: {
    title: "Композитор",
    interface: "Интерфейс",
    cropProcessing: "Обработка кропа",
    original: "Оригинал",
    saveOnlyMask: "Только маска",
    saveVisibleMask: "С видимой маской",
    save: "Сохранить",
    addImage: "Добавить изображение",
    removeBg: "Удалить фон",
    snap: "Привязка",
    mirrorH: "Отразить по горизонтали",
    mirrorV: "Отразить по вертикали",
    duplicate: "Дубликат",
    delete: "Удалить",
    clear: "Очистить",
    saveToDisk: "Сохранить PNG",
    openSaveFolder: "Открыть папку",
    properties: "Свойства",
    undo: "Назад",
    redo: "Вперёд",
    fit: "Вписать",
    resetDeform: "Сбросить деформацию",
    erase: "Стереть",
    restore: "Вернуть",
    size: "Размер",
    soft: "Мягкость",
    opacity: "Непрозрачность",
    eraser: "Ластик",
    brush: "Кисть",
    text: "Текст",
    width: "Ш",
    height: "В",
    background: "Фон",
    select: "Выбор",    frame: "Рамка",
    gradient: "Градиент",
    deform: "Деформация",
    crop: "Кадрировать",
    smartSelect: "SAM Выбор",
    segmentationModel: "Модель",
    clearPoints: "Сбросить точки",
    createLayer: "Создать слой",
    createSelection: "Создать выделение",
    replaceFill: "Заменить заливку",
    layers: "Слои",
    top: "Верх",
    blend: "Смешивание",
    emptyLayer: "Новый слой",
    contextMask: "Контекстная маска",
    clearContextMask: "Очистить контекстную маску",
    maskActive: "Маска активна",
    maskOff: "Маска выключена",
    up: "Выше",
    down: "Ниже",
    removingBackground: "Пожалуйста, подождите. Идёт удаление заднего фона",
    segmentingObject: "Пожалуйста, подождите. Идёт выделение объекта",
    layerWord: "слоёв",
  },
};
const COMPOSITOR_STATUS_RU = {
  Ready: "Готово",
  "Loading image": "Загрузка изображения",
  "Replacing image": "Замена изображения",
  "Image replaced": "Изображение заменено",
  "Text added": "Текст добавлен",
  "Text updated": "Текст обновлён",
  "Text is empty": "Текст пуст — слой не создан",
  "Text editing cancelled": "Редактирование текста отменено",
  "Enter confirms text; Shift+Enter adds a new line": "Enter завершает ввод; Shift+Enter добавляет новую строку",
  "Empty layer created": "Новый слой создан",
  "Canvas cleared": "Холст очищен",
  "Drag a frame; Enter to apply, Esc to cancel": "Выдели рамку; Enter — применить, Esc — отменить",
  "Press Enter to apply framing; Esc to cancel": "Enter — применить кадрирование, Esc — отменить",
  "Framing reset": "Кадрирование сброшено",
  "Layer uploaded": "Слой загружен",
  "BiRefNet processing": "Обработка BiRefNet",
  "Background removed": "Задний фон удалён",
  "Snap enabled": "Привязка включена",
  "Snap disabled": "Привязка выключена",
  "Save only mask enabled": "Сохранение только маски включено",
  "Save only mask disabled": "Сохранение только маски выключено",
  "Visible mask enabled": "Видимая маска включена",
  "Visible mask disabled": "Видимая маска выключена",
  "Mirrored horizontally": "Отражено по горизонтали",
  "Mirrored vertically": "Отражено по вертикали",
  "Deform reset": "Деформация сброшена",
  "Layer cropped": "Слой кадрирован",
  "Crop area is too small": "Область кадрирования слишком мала",
  "Restoring session": "Восстановление сессии",
  "Session restored": "Сессия восстановлена",
  "Finishing restore": "Завершение восстановления",
  Saving: "Сохранение",
  "Preparing eraser stroke": "Подготовка штриха ластика",
  "Uploading eraser stroke": "Сохранение штриха ластика",
  "Preparing brush stroke": "Подготовка штриха кисти",
  "Select a layer before using Eraser": "Выберите слой перед использованием ластика",
  "Select a layer before using Brush": "Выберите слой перед использованием кисти",
  "Select a layer before using Crop": "Выберите слой перед кадрированием",
  "Select a layer before using Deform": "Выберите слой перед деформацией",
  "Drag corner points to deform": "Перетаскивайте угловые точки для деформации",
  "Drag a crop rectangle on the selected layer": "Нарисуйте рамку кадрирования на выбранном слое",
  "Move to preview text; click to type": "Наведите для предпросмотра; щёлкните и печатайте",
  "Drag a deform corner point": "Перетащите угловую точку деформации",
  "Select a layer before using Smart Select": "Выберите слой перед умным выделением",
  "Click the object. Right-click excludes an area": "Щёлкните по объекту. ПКМ исключает область",
  "Loading segmentation models": "Загрузка моделей сегментации",
  "No compatible SAM models found": "Совместимые модели SAM не найдены",
  "SAM selection cleared": "Выделение SAM сброшено",
  "SAM selection ready": "Выделение SAM готово",
  "SAM object layer created": "Слой объекта SAM создан",
  "SAM mask layer created": "Маска SAM создана отдельным слоем",
  "Selection created": "Выделение создано",
  "Selection cleared": "Выделение снято",
  "Selected area removed": "Выделенная область удалена",
  "Select a layer before deleting the selected area": "Выберите слой перед удалением выделенной области",
  "Add a positive point first": "Сначала добавьте положительную точку",
  "Click inside the selected layer": "Щёлкните внутри выбранного слоя",
  "SAM segmentation": "Сегментация SAM",
};
const BLEND_MODES = [
  "Normal",
  "Multiply",
  "Screen",
  "Overlay",
  "Darken",
  "Lighten",
  "Color Dodge",
  "Color Burn",
  "Hard Light",
  "Soft Light",
  "Difference",
  "Exclusion",
  "Hue",
  "Saturation",
  "Color",
  "Luminosity",
];

function injectStyle() {
  document.getElementById(STYLE_ID)?.remove();
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    @font-face { font-family: "RMS Russo One"; src: url("/multinode_compositor/assets/fonts/RussoOne-Regular.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Rubik Mono One"; src: url("/multinode_compositor/assets/fonts/RubikMonoOne-Regular.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Unbounded"; src: url("/multinode_compositor/assets/fonts/Unbounded.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Michroma"; src: url("/multinode_compositor/assets/fonts/Michroma-Regular.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Allura"; src: url("/multinode_compositor/assets/fonts/Allura-Regular.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Audiowide"; src: url("/multinode_compositor/assets/fonts/Audiowide-Regular.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Comfortaa"; src: url("/multinode_compositor/assets/fonts/Comfortaa.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Lobster"; src: url("/multinode_compositor/assets/fonts/Lobster-Regular.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Marck Script"; src: url("/multinode_compositor/assets/fonts/MarckScript-Regular.ttf") format("truetype"); font-display: swap; }
    @font-face { font-family: "RMS Yeseva One"; src: url("/multinode_compositor/assets/fonts/YesevaOne-Regular.ttf") format("truetype"); font-display: swap; }
    .rms-ic-node-shell,
    .rms-ic-node-shell * {
      box-sizing: border-box;
    }
    .rms-ic-node-shell {
      width: 100%;
      height: 100%;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 1px solid #353535;
      border-radius: 8px;
      background: #1c1e22;
      color: #e8e4dc;
      font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif;
      font-size: 10.5px;
      user-select: none;
    }
    .rms-ic-node-open {
      position: relative;
      width: 100%;
      min-height: 38px;
      height: 38px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      border: 0;
      border-bottom: 1px solid #2c2e32;
      border-radius: 0;
      background: #1c1e22;
      color: #e8e4dc;
      font-family: inherit;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 2.2px;
      text-transform: uppercase;
      cursor: pointer;
      user-select: none;
    }
    .rms-ic-node-open-label {
      pointer-events: none;
    }
    .rms-ic-node-open:hover {
      color: #ffffff;
      background: #202226;
    }
    .rms-ic-node-preview {
      width: 100%;
      height: auto;
      min-height: 0;
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      background: #1c1e22;
      overflow: hidden;
      position: relative;
      color: #838389;
      font-family: inherit;
      font-size: 11px;
      letter-spacing: 1.5px;
      text-transform: uppercase;
    }
    .rms-ic-node-preview img.rms-ic-preview-img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: none;
      position: relative;
      z-index: 2;
      background: #151618;
    }
    .rms-ic-node-preview .rms-ic-preview-label {
      position: relative;
      z-index: 1;
      padding: 8px;
      text-align: center;
      color: #8a8c90;
      font-size: 11px;
      letter-spacing: 2px;
      text-transform: uppercase;
    }
    .rms-ic-node-preview.is-drop-target {
      outline: 2px dashed #e8e4dc;
      outline-offset: -10px;
    }
    .rms-ic-node-preview.is-drop-target::after,
    .rms-ic-node-preview.is-drop-busy::after {
      position: absolute;
      inset: 0;
      z-index: 3;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(21, 22, 24, .72);
      color: #e8e4dc;
      font-size: 11px;
      letter-spacing: 2px;
      text-transform: uppercase;
      pointer-events: none;
    }
    .rms-ic-node-preview.is-drop-target::after {
      content: "Drop image";
    }
    .rms-ic-node-preview.is-drop-busy::after {
      content: "Loading";
    }
    .rms-ic-root {
      --rms-ic-guide-color: color-mix(in srgb, var(--studio-active-color, var(--acc, #b9de80)) 85%, white);
      position: fixed;
      inset: 0;
      z-index: 100000;
      display: flex;
      flex-direction: column;
      background: #1c1e22;
      color: #e8e4dc;
      font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif;
      font-size: 12px;
      user-select: none;
    }
    .rms-ic-inline-text-editor {
      position: absolute;
      z-index: 7;
      box-sizing: border-box;
      min-width: 20px;
      min-height: 20px;
      margin: 0;
      overflow: hidden;
      resize: none;
      border: 1.5px dashed var(--rms-ic-guide-color);
      border-radius: 4px;
      outline: none;
      background: rgba(28, 30, 34, .12);
      color: transparent;
      caret-color: #f7f8fb;
      -webkit-text-fill-color: transparent;
      line-height: 1.2;
      text-align: left;
      white-space: pre;
      user-select: text;
      transform-origin: center center;
      box-shadow: 0 0 0 1px rgba(15, 18, 24, .55), 0 4px 16px rgba(0, 0, 0, .24);
    }
    .rms-ic-inline-text-editor:focus {
      border-color: var(--rms-ic-guide-color);
      box-shadow: 0 0 0 1px rgba(127, 201, 138, .25), 0 4px 16px rgba(0, 0, 0, .24);
    }
    .rms-ic-root.rms-ic-embedded {
      position: absolute;
      inset: 0;
      z-index: auto;
      border-radius: 12px;
      overflow: hidden;
      background: transparent;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    }
    /* Multinode owns the chrome — drop the editor's own header (logo, title,
       language toggle, save buttons) and its bottom status bar entirely. */
    .rms-ic-root.rms-ic-embedded .rms-ic-main-table,
    .rms-ic-root.rms-ic-embedded .rms-ic-bottom-toolbar { display: none !important; }
    /* Add/Clear are surfaced in the Multinode side panel; hide their in-toolbar copies. */
    .rms-ic-root.rms-ic-embedded .rms-ic-add-size { display: none !important; }
    /* File pickers should never leak default browser chrome into the embedded panel. */
    .rms-ic-root.rms-ic-embedded .rms-ic-file-input,
    .rms-ic-root.rms-ic-embedded .rms-ic-smart-input {
      position: absolute !important;
      left: -9999px !important;
      width: 0 !important;
      height: 0 !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Clip the status banner so it never overlaps the host toolbars. */
    .rms-ic-root.rms-ic-embedded .rms-ic-operation-overlay {
      max-width: calc(100% - 80px);
    }
    /* Unified look: darker panels and Multinode neutral accent. */
    .rms-ic-root.rms-ic-embedded .rms-ic-helper-table,
    .rms-ic-root.rms-ic-embedded .rms-ic-secondary-table {
      background: var(--col, #212227);
      border-radius: 0;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      background: var(--col, #212227);
    }
    /* Multinode embedded skin. The editor keeps its logic, but controls adopt
       the shell's palette, radius, and column language. All --one-* tokens
       now read straight from the host theme so palette switches in the
       Multinode shell propagate here without per-rule overrides. */
    .rms-ic-root.rms-ic-embedded {
      --one-acc: var(--acc, #7fc98a);
      --one-acc-txt: var(--acc-txt, #1c1d20);
      --one-card: var(--card, #191a1e);
      --one-col: var(--col, #212227);
      --one-ctl: var(--ctl, #26272b);
      --one-line: var(--border, rgba(255,255,255,.06));
      --one-line-strong: var(--border-hi, rgba(255,255,255,.14));
      --one-txt: var(--txt, #e7e8ea);
      --one-muted: var(--muted, #6f737a);
      --one-muted2: var(--muted2, #9a9ea6);
      --rms-ic-side-panel-width: var(--ro-side-panel-width, 300px);
      --rms-ic-tool-panel-width: 46px;
      --rms-ic-tool-bg: #25272b;
      --rms-ic-tool-bg-hover: #303238;
      --rms-ic-layout-gap: var(--ro-layout-gap, 8px);
      background: transparent;
      color: var(--one-txt);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-work-area {
      background: transparent;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport {
      background: var(--one-col);
      border-radius: 12px;
      margin: 0 var(--rms-ic-layout-gap) var(--rms-ic-layout-gap);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-helper-table,
    .rms-ic-root.rms-ic-embedded .rms-ic-secondary-table {
      min-height: 42px;
      padding: 7px 12px;
      gap: 8px !important;
      background: transparent;
      border-bottom: 0;
      color: var(--one-muted2);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      top: 12px;
      bottom: 12px;
      gap: 8px;
      padding: 12px;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      backdrop-filter: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 {
      left: 12px;
      width: 252px;
      max-height: calc(100% - 24px);
      overflow: auto;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      right: 12px;
      width: 252px;
      max-height: calc(100% - 24px);
    }
    /* Buttons follow the shell's one button contract (--btn-* on .rms-one), so
       a theme switch — including its solid-active variant — reaches the editor
       without this file knowing which themes exist. Fallbacks keep the
       standalone editor working outside Multinode. */
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button,
    .rms-ic-root.rms-ic-embedded .rms-ic-chip,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action {
      border-radius: 8px;
      border-color: var(--btn-border, var(--one-line));
      background: var(--btn-bg, var(--one-ctl));
      color: var(--btn-fg, var(--one-muted2));
      letter-spacing: 0;
      text-transform: none;
      font-weight: 600;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button {
      min-height: 30px;
      padding: 0 10px;
      font-size: 11px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button:hover,
    .rms-ic-root.rms-ic-embedded .rms-ic-chip:hover,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action:hover {
      background: var(--btn-bg-hover, var(--surf-hi, #2e3034));
      border-color: var(--one-line-strong);
      color: var(--btn-fg-hover, var(--one-txt));
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button.is-active,
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button.is-accent,
    .rms-ic-root.rms-ic-embedded .rms-ic-chip.is-active {
      background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl)));
      border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
      color: var(--btn-on-fg, var(--one-txt));
      box-shadow: var(--btn-on-shadow, none);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button.is-active:hover,
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button.is-accent:hover,
    .rms-ic-root.rms-ic-embedded .rms-ic-chip.is-active:hover {
      background: var(--btn-on-bg-hover, var(--surf-hi, #2e3034));
      color: var(--btn-on-fg, var(--one-txt));
      filter: var(--btn-on-filter, none);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-crop-out-control {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 34px;
      width: 100%;
      height: 30px;
      min-height: 30px;
      box-sizing: border-box;
      overflow: hidden;
      border: 1px solid var(--one-line);
      border-radius: 8px;
      background: var(--one-ctl);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-crop-out-control .rms-ic-tool-button {
      width: 100% !important;
      min-width: 0 !important;
      min-height: 0 !important;
      height: 100% !important;
      border: 0 !important;
      border-radius: 0 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-crop-out-reset {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0;
      line-height: 0;
      padding: 0 !important;
      border-left: 1px solid var(--one-line) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-crop-out-reset svg {
      display: block;
      margin: 0;
      width: 14px !important;
      height: 14px !important;
      flex: 0 0 14px;
      overflow: visible;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-crop-out-reset span {
      display: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-input,
    .rms-ic-root.rms-ic-embedded .rms-ic-select {
      height: 30px;
      border-radius: 8px;
      border-color: var(--one-line);
      background: var(--one-ctl);
      color: var(--one-txt);
      font-size: 11px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-input:focus,
    .rms-ic-root.rms-ic-embedded .rms-ic-select:focus {
      border-color: var(--one-line-strong);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-label,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-header,
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-value,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-meta {
      color: var(--one-muted);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-controls {
      gap: 8px;
      padding-bottom: 10px;
      border-bottom: 0;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row {
      min-height: 42px;
      padding: 6px;
      border-radius: 8px;
      border-color: transparent;
      color: var(--one-muted2);
      cursor: grab;
    }
    body > .rms-ic-layer-drag-ghost {
      position: fixed;
      z-index: 999999;
      pointer-events: none;
      will-change: left, top, transform, opacity;
      width: 210px;
      min-height: 42px;
      padding: 6px;
      border: 1px solid color-mix(in srgb, var(--rms-ic-drag-accent, #7fc98a) 72%, transparent);
      border-radius: 8px;
      background: color-mix(in srgb, var(--rms-ic-drag-control, #26272b) 86%, #000 14%);
      color: var(--rms-ic-drag-text, #e7e8ea);
      box-shadow: 0 14px 34px rgba(0,0,0,.42), inset 0 0 0 1px color-mix(in srgb, var(--rms-ic-drag-accent, #7fc98a) 22%, transparent);
      opacity: .94;
      transform: translate3d(0, 0, 0) rotate(-1deg);
      animation: rms-ic-layer-drag-lift .16s cubic-bezier(.2,.8,.2,1) both;
    }
    body > .rms-ic-layer-drag-ghost,
    body > .rms-ic-layer-drag-ghost * { pointer-events: none !important; }
    @keyframes rms-ic-layer-drag-lift {
      from { opacity: 0; transform: translate3d(0, 4px, 0) scale(.96) rotate(0deg); }
      to { opacity: .94; transform: translate3d(0, 0, 0) scale(1.02) rotate(-1deg); }
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row:hover {
      background: var(--one-ctl);
      color: var(--one-txt);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row.is-dragging {
      opacity: .55;
      cursor: grabbing;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row.is-drop-target {
      border-color: var(--one-acc);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--one-acc) 70%, transparent);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row.is-active {
      border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
      background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl)));
      color: var(--btn-on-fg, var(--one-txt));
    }
    .rms-ic-mask-thumb {
      width: 28px;
      height: 28px;
      object-fit: cover;
      border: 1px solid rgba(255,255,255,.18);
      border-radius: 5px;
      background: #fff;
      cursor: pointer;
    }
    .rms-ic-mask-thumb.is-active {
      border-color: var(--one-acc, #8fd39a);
      box-shadow: 0 0 0 1px var(--one-acc, #8fd39a);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-thumb {
      border-radius: 7px;
      border-color: var(--one-line);
      background: var(--surf-deep, #141518);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-range {
      height: 6px;
      border-radius: 3px;
      background: var(--range-track, #2c2d31);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-range::-webkit-slider-thumb {
      width: 14px;
      height: 14px;
      background: var(--one-acc);
      box-shadow: 0 1px 4px rgba(0,0,0,.55);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border-color: var(--one-line);
      background: var(--one-ctl);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-bg-swatch {
      width: 34px;
      height: 30px;
      min-width: 34px;
      padding: 3px;
      border-radius: 8px;
      border: 1px solid var(--one-line);
      background: var(--one-ctl);
      cursor: pointer;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-bg-swatch::-webkit-color-swatch-wrapper {
      margin: 0 !important;
      padding: 0 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-bg-swatch::-webkit-color-swatch {
      border: 0;
      border-radius: 5px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-bg-swatch::-moz-color-swatch {
      border: 0;
      border-radius: 5px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-main {
      border-radius: 8px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-brush-card {
      width: 100%;
      flex: 0 0 auto;
      flex-direction: column;
      align-items: stretch;
      gap: 9px;
      min-height: 0;
      padding: 10px;
      margin: 0;
      border: 1px solid var(--one-line);
      border-radius: 10px;
      /* Same fill as the buttons around it: this card used to be the button
         colour darkened by 12%, which read as a different surface. */
      background: var(--btn-bg, var(--one-ctl));
      box-shadow: inset 0 1px 0 rgba(255,255,255,.04);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-brush-card > .rms-ic-label:first-child {
      display: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group {
      display: grid;
      grid-template-columns: 48px minmax(0, 1fr) 54px;
      align-items: center;
      gap: 8px;
      width: 100%;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card.is-gradient-settings .rms-ic-option-group:not(.rms-ic-color-group) {
      /* Gradient values are short (degrees / percent), so give the geometry
         sliders the room that would otherwise be wasted by the value column. */
      grid-template-columns: 42px minmax(0, 1fr) 34px;
      gap: 6px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-label {
      overflow: hidden;
      text-overflow: clip;
      color: var(--one-muted2);
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: .04em;
      text-transform: uppercase;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group.rms-ic-color-group {
      display: block;
    }
    .rms-ic-shape-render-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
      width: 100%;
    }
    .rms-ic-shape-render-row.is-hidden { display: none; }
    .rms-ic-shape-render-row .rms-ic-tool-button {
      width: 100% !important;
      min-width: 0 !important;
      justify-content: center;
    }
    .rms-ic-shape-render-row .rms-ic-mode-button {
      gap: 0;
    }
    .rms-ic-shape-render-row .rms-ic-mode-button svg:not(.rms-ic-phosphor) {
      display: none;
    }
    .rms-ic-shape-render-row .rms-ic-text-font-select {
      width: 100%;
      min-width: 0;
      padding: 0 28px 0 9px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-range {
      width: 100%;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-tool-value {
      display: block;
      min-width: 0;
      color: var(--one-muted2);
      font-size: 9px;
      font-weight: 700;
      letter-spacing: .02em;
      text-align: right;
      white-space: nowrap;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-hidden-color {
      display: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-picker {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      padding-top: 2px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-sv {
      position: relative;
      width: 100%;
      height: 116px;
      border: 1px solid var(--one-line);
      border-radius: 8px;
      overflow: hidden;
      cursor: crosshair;
      background:
        linear-gradient(to top, #000, rgba(0,0,0,0)),
        linear-gradient(to right, #fff, rgba(255,255,255,0)),
        var(--rms-ic-hue, #f4d35e);
      background-origin: padding-box;
      background-clip: padding-box;
      background-repeat: no-repeat;
      background-size: 100% 100%;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-sv.is-disabled {
      opacity: .5;
      pointer-events: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-sv-cursor {
      position: absolute;
      width: 12px;
      height: 12px;
      border: 2px solid #fff;
      border-radius: 50%;
      transform: translate(-50%, -50%);
      box-shadow: 0 0 0 1px rgba(0,0,0,.75), 0 2px 8px rgba(0,0,0,.35);
      pointer-events: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-hue {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-rgb-row {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 7px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-rgb-field {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-rgb-field input {
      width: 100%;
      height: 24px;
      text-align: center;
      padding: 0 4px;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-rgb-field span {
      color: var(--one-muted);
      font-size: 8px;
      font-weight: 700;
      text-align: center;
      text-transform: uppercase;
      letter-spacing: .08em;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-separator {
      display: none;
    }
    .rms-ic-root *,
    .rms-ic-root *::before,
    .rms-ic-root *::after {
      box-sizing: border-box;
    }
    .rms-ic-root .rms-ic-phosphor {
      display: inline-flex;
      flex: 0 0 auto;
      width: 1em;
      height: 1em;
      align-items: center;
      justify-content: center;
      line-height: 1;
    }
    .rms-ic-root .rms-ic-phosphor::before { display: block; }
    .rms-ic-tool-button .rms-ic-phosphor { font-size: 13px !important; }
    .rms-ic-layer-action .rms-ic-phosphor { font-size: 14px !important; }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-actions .rms-ic-layer-action .rms-ic-phosphor { font-size: 16px !important; }
    .rms-ic-main-table {
      display: flex;
      align-items: center;
      height: 52px;
      padding: 0 24px;
      gap: 14px;
      background: #1c1e22;
      border-bottom: 1px solid #2c2e32;
      flex-shrink: 0;
    }
    .rms-ic-title {
      color: #e8e4dc;
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 4px;
      text-transform: uppercase;
      white-space: nowrap;
    }
    .rms-ic-spacer { flex: 1; }
    .rms-ic-language {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      margin-right: 8px;
    }
    .rms-ic-crop-processing {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-right: 8px;
    }
    .rms-ic-crop-processing-label {
      color: #5a5c60;
      font-size: 9px;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      white-space: nowrap;
    }
    .rms-ic-crop-output-select {
      width: 82px;
      flex: 0 0 82px;
    }
    .rms-ic-language-label {
      margin-right: 2px;
      color: #5a5c60;
      font-size: 9px;
      letter-spacing: 1.5px;
      text-transform: uppercase;
    }
    .rms-ic-language .rms-ic-chip {
      min-width: 34px;
      height: 30px;
    }
    .rms-ic-helper-table {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: 52px;
      padding: 6px 20px 7px;
      background: #1c1e22;
      border-bottom: 1px solid #2c2e32;
      flex-shrink: 0;
      overflow-x: auto;
      overflow-y: hidden;
    }
    .rms-ic-secondary-table {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 40px;
      padding: 0 20px;
      background: #202226;
      border-bottom: 1px solid #2c2e32;
      flex-shrink: 0;
      overflow-x: auto;
      overflow-y: hidden;
    }
    .rms-ic-work-area {
      position: relative;
      flex: 1;
      display: flex;
      min-height: 0;
      background: #1c1e22;
    }
    .rms-ic-viewport {
      position: relative;
      flex: 1;
      min-width: 0;
      overflow: hidden;
      background: #1c1e22;
    }
    .rms-ic-viewport.is-drop-target::after,
    .rms-ic-viewport.is-drop-busy::after {
      position: absolute;
      inset: 0;
      z-index: 8;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(28, 30, 34, .68);
      color: #e8e4dc;
      font-size: 11px;
      letter-spacing: 2px;
      text-transform: uppercase;
      pointer-events: none;
    }
    .rms-ic-viewport.is-drop-target::after {
      content: "Drop image";
    }
    .rms-ic-viewport.is-drop-busy::after {
      content: "Loading";
    }
    .rms-ic-operation-overlay {
      position: absolute;
      left: 50%;
      top: 50%;
      z-index: 7;
      display: flex;
      min-width: 280px;
      max-width: calc(100% - 320px);
      padding: 15px 22px;
      border: 1px solid rgba(232, 228, 220, .18);
      border-radius: 14px;
      align-items: center;
      justify-content: center;
      background: rgba(28, 30, 34, .38);
      box-shadow: 0 12px 32px rgba(0, 0, 0, .18);
      backdrop-filter: blur(12px);
      color: #e8e4dc;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 2px;
      line-height: 1.5;
      text-align: center;
      text-transform: uppercase;
      opacity: 0;
      visibility: hidden;
      transform: translate(-50%, -50%) translateY(5px);
      transition: opacity .16s ease, transform .16s ease, visibility .16s ease;
      pointer-events: none;
    }
    .rms-ic-operation-overlay.is-visible {
      opacity: 1;
      visibility: visible;
      transform: translate(-50%, -50%);
      animation: rms-ic-operation-pulse 1.45s ease-in-out infinite;
    }
    @keyframes rms-ic-operation-pulse {
      0%, 100% {
        background: rgba(28, 30, 34, .28);
        border-color: rgba(232, 228, 220, .14);
        box-shadow: 0 10px 26px rgba(0, 0, 0, .14);
      }
      50% {
        background: rgba(28, 30, 34, .46);
        border-color: rgba(232, 228, 220, .3);
        box-shadow: 0 14px 38px rgba(0, 0, 0, .28), 0 0 18px rgba(232, 228, 220, .08);
      }
    }
    .rms-ic-canvas-wrap {
      position: absolute;
      left: 50%;
      top: 50%;
      transform-origin: center center;
      /* Nothing is painted on this element itself. It is scaled by the zoom, so
         a border or an outline here is scaled too — at high zoom the old 1px
         outline became a thick black band around the document. The document's
         edge is stroked by the overlay instead, which is pinned to the viewport
         and can therefore keep it at one screen pixel. */
      /* Pan and zoom move this element continuously, and without an explicit
         promotion the browser did not always repaint the area it vacated: the
         canvas left a trail of thin lines behind it, strongest when panning
         slowly at low zoom, where the same gesture sweeps more of the screen.
         Nothing draws those lines — they are the parts of the old position that
         were never cleared, which is why they appear in no canvas buffer and
         why no change to what the editor draws could remove them. */
      will-change: transform;
    }
    .rms-ic-canvas,
    .rms-ic-transform-preview,
    .rms-ic-transform-upper,
    .rms-ic-selection {
      display: block;
      width: 100%;
      height: 100%;
      image-rendering: auto;
    }
    .rms-ic-canvas,
    .rms-ic-transform-preview,
    .rms-ic-transform-upper {
      position: absolute;
      inset: 0;
    }
    /* The backdrop a transparent document shows through. It lives on the canvas
       itself rather than on the wrapper, so it covers exactly the document and
       cannot show up as a frame around it. */
    .rms-ic-canvas {
      background: #000;
    }
    .rms-ic-transform-preview,
    .rms-ic-transform-upper {
      display: none;
      pointer-events: none;
      background: transparent;
      transform-origin: 0 0;
    }
    .rms-ic-transform-preview {
      z-index: 1;
      will-change: transform;
    }
    .rms-ic-transform-upper { z-index: 2; }
    /* Pinned to the viewport, above the zoomed canvas wrapper. Its geometry is
       fixed, so pan and zoom only change the drawing transform inside it. */
    .rms-ic-selection {
      position: absolute;
      inset: 0;
      z-index: 2;
      pointer-events: auto;
    }
    .rms-ic-shape-screen-handles {
      position: absolute;
      inset: 0;
      z-index: 3;
      pointer-events: none;
    }
    .rms-ic-shape-screen-outline {
      position: absolute;
      inset: 0;
      overflow: visible;
      pointer-events: none;
    }
    .rms-ic-shape-screen-handle {
      position: absolute;
      box-sizing: border-box;
      width: 14px;
      height: 14px;
      border: 1px solid var(--rms-ic-guide-color);
      background: #fff;
      box-shadow: 0 0 0 1px rgba(45, 88, 158, .22);
      transform: translate(-50%, -50%);
    }
    .rms-ic-shape-screen-handle.is-corner {
      background: var(--rms-ic-guide-color);
    }
    .rms-ic-shape-screen-handle.is-edge {
      border-radius: 50%;
    }
    .rms-ic-toolbar-1,
    .rms-ic-toolbar-2 {
      position: absolute;
      top: 11px;
      z-index: 4;
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding: 7px;
      border: 1px solid rgba(232, 228, 220, .18);
      border-radius: 4px;
      background: rgba(28, 30, 34, .46);
      pointer-events: auto;
      backdrop-filter: blur(7px);
      box-shadow: 0 8px 20px rgba(0, 0, 0, .22);
    }
    .rms-ic-toolbar-1 { left: 5px; width: 128px; }
    .rms-ic-toolbar-2 { right: 9px; width: 220px; max-height: calc(100% - 22px); overflow: auto; }
    .rms-ic-toolbar-1 > *,
    .rms-ic-toolbar-2 > * {
      pointer-events: auto;
    }
    .rms-ic-bottom-toolbar {
      position: relative;
      display: flex;
      align-items: center;
      gap: 18px;
      height: 28px;
      padding: 0 24px;
      background: #1c1e22;
      border-top: 1px solid #2c2e32;
      flex-shrink: 0;
      color: #5a5c60;
      font-size: 10px;
      white-space: nowrap;
    }
    .rms-ic-tool-button,
    .rms-ic-save,
    .rms-ic-mask-only,
    .rms-ic-visible-mask,
    .rms-ic-chip,
    .rms-ic-select {
      font-family: inherit;
    }
    .rms-ic-tool-button {
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      gap: 7px;
      padding: 5px 11px;
      border: 1px solid transparent;
      border-radius: 2px;
      background: transparent;
      color: #838389;
      font-size: 10.5px;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      cursor: pointer;
      min-height: 28px;
    }
    .rms-ic-toolbar-1 .rms-ic-tool-button,
    .rms-ic-toolbar-2 .rms-ic-tool-button {
      width: 100%;
      border-color: #3a3c40;
      border-radius: 4px;
      background: #1c1e22;
    }
    .rms-ic-deform-row { width: 100%; }
    .rms-ic-tool-button svg {
      width: 13px;
      height: 13px;
      flex-shrink: 0;
      stroke: currentColor;
    }
    .rms-ic-tool-button:hover {
      color: #e8e4dc;
      border-color: #5a5c60;
      background: #26282c;
    }
    .rms-ic-tool-button.is-active {
      color: #1c1e22;
      background: #e8e4dc;
    }
    .rms-ic-tool-button.is-accent {
      color: #1c1e22;
      border-color: #f4d35e;
      background: #f4d35e;
    }
    .rms-ic-tool-button.is-accent:hover {
      color: #1c1e22;
      border-color: #ffe27a;
      background: #ffe27a;
    }
    .rms-ic-add-size {
      width: 112px;
      min-width: 112px;
    }
    .rms-ic-tool-button:disabled {
      opacity: .35;
      pointer-events: none;
    }
    .rms-ic-save {
      background: #e8e4dc;
      color: #1c1e22;
      border: none;
      padding: 9px 28px;
      border-radius: 2px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 3px;
      text-transform: uppercase;
      cursor: pointer;
    }
    .rms-ic-save:hover { background: #fff; }
    .rms-ic-mask-only,
    .rms-ic-visible-mask {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 30px;
      padding: 7px 13px;
      border: 1px solid #3a3c40;
      border-radius: 2px;
      background: transparent;
      color: #838389;
      font-size: 9.5px;
      font-weight: 600;
      letter-spacing: 2px;
      text-transform: uppercase;
      cursor: pointer;
      white-space: nowrap;
    }
    .rms-ic-mask-only:hover,
    .rms-ic-visible-mask:hover {
      color: #e8e4dc;
      border-color: #5a5c60;
      background: #26282c;
    }
    .rms-ic-mask-only.is-active,
    .rms-ic-visible-mask.is-active {
      color: #1c1e22;
      border-color: #f4d35e;
      background: #f4d35e;
    }
    .rms-ic-separator {
      width: 1px;
      height: 18px;
      background: #2c2e32;
      margin: 0 6px;
      flex: 0 0 auto;
    }
    .rms-ic-toolbar-1 .rms-ic-separator,
    .rms-ic-toolbar-2 .rms-ic-separator {
      width: 100%;
      height: 1px;
      margin: 3px 0;
      background: rgba(232, 228, 220, .12);
    }
    .rms-ic-label {
      color: #5a5c60;
      font-size: 9.5px;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      white-space: nowrap;
    }
    .rms-ic-input {
      width: 60px;
      padding: 4px 7px;
      border-radius: 2px;
      background: #26282c;
      border: 1px solid #2c2e32;
      color: #e8e4dc;
      font-family: inherit;
      font-size: 11px;
      outline: none;
    }
    .rms-ic-input:focus { border-color: #5a5c60; }
    .rms-ic-range {
      appearance: none;
      width: 72px;
      height: 4px;
      background: #3a3c40;
      border-radius: 2px;
      outline: none;
      cursor: pointer;
      margin: 0;
    }
    .rms-ic-range::-webkit-slider-thumb {
      appearance: none;
      width: 12px;
      height: 12px;
      background: #e8e4dc;
      border-radius: 50%;
      border: none;
    }
    .rms-ic-color {
      width: 24px;
      height: 24px;
      padding: 0;
      border: 1px solid #3a3c40;
      border-radius: 2px;
      background: #26282c;
      cursor: pointer;
    }
    .rms-ic-select {
      height: 24px;
      max-width: 100%;
      border: 1px solid #2c2e32;
      border-radius: 2px;
      background: #26282c;
      color: #e8e4dc;
      font-size: 10px;
      outline: none;
    }
    .rms-ic-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 24px;
      min-width: 31px;
      padding: 0 6px;
      border: 1px solid #3a3c40;
      border-radius: 2px;
      background: transparent;
      color: #838389;
      font-size: 9px;
      font-weight: 600;
      letter-spacing: .3px;
      text-transform: uppercase;
      cursor: pointer;
    }
    .rms-ic-chip:hover,
    .rms-ic-chip.is-active {
      color: #e8e4dc;
      background: #26282c;
      border-color: #5a5c60;
    }
    .rms-ic-layer-stack {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow: auto;
      max-height: 100%;
      padding-right: 2px;
    }
    .rms-ic-layer-quick-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 8px;
      width: 100%;
    }
    .rms-ic-layer-quick-row .rms-ic-tool-button {
      width: 100%;
      justify-content: center;
      white-space: nowrap;
    }
    .rms-ic-mask-boundary {
      display: flex;
      align-items: center;
      gap: 7px;
      min-height: 20px;
      color: var(--one-acc, #7fc98a);
      cursor: ns-resize;
      font-size: 8px;
      font-weight: 700;
      letter-spacing: .9px;
      line-height: 1;
      text-transform: uppercase;
      user-select: none;
    }
    .rms-ic-mask-boundary::before,
    .rms-ic-mask-boundary::after {
      content: "";
      height: 1px;
      flex: 1;
      background: color-mix(in srgb, var(--one-acc, #7fc98a) 72%, var(--one-line, #3a3c40));
    }
    .rms-ic-mask-boundary:hover,
    .rms-ic-mask-boundary.is-dragging { color: var(--one-txt, #e7e8ea); }
    .rms-ic-mask-boundary.is-drop-target::before,
    .rms-ic-mask-boundary.is-drop-target::after {
      background: var(--one-acc, #7fc98a);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--one-acc, #7fc98a) 55%, transparent);
    }
    .rms-ic-layer-marquee {
      position: fixed;
      z-index: 100001;
      pointer-events: none;
      border: .75px solid #838389;
      background: rgba(131, 131, 137, .07);
    }
    .rms-ic-layer-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 24px;
      color: #5a5c60;
      font-size: 9.5px;
      letter-spacing: 1.5px;
      text-transform: uppercase;
    }
    .rms-ic-layer-controls {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding-bottom: 4px;
      border-bottom: 1px solid #2c2e32;
    }
    .rms-ic-layer-controls .rms-ic-select {
      width: 100%;
    }
    .rms-ic-bg-model {
      width: 150px;
      flex: 0 1 150px;
    }
    .rms-ic-layer-controls .rms-ic-range {
      flex: 1;
      width: 100%;
    }
    .rms-ic-layer-row {
      display: grid;
      grid-template-columns: 34px 24px minmax(0, 1fr) 24px;
      align-items: center;
      gap: 7px;
      min-height: 39px;
      padding: 4px 5px;
      border: 1px solid transparent;
      border-radius: 2px;
      background: transparent;
      color: #838389;
      cursor: grab;
    }
    .rms-ic-layer-row.is-dragging { cursor: grabbing; opacity: .55; }
    .rms-ic-layer-row.is-drop-target {
      border-color: #f4d35e;
      box-shadow: inset 0 0 0 1px rgba(244, 211, 94, .5);
    }
    .rms-ic-layer-row:hover { background: #26282c; color: #e8e4dc; }
    .rms-ic-layer-row.is-active {
      border-color: #f4d35e;
      background: rgba(244, 211, 94, .1);
      color: #e8e4dc;
    }
    .rms-ic-layer-row.is-multi-selected:not(.is-active) {
      border-color: #f4d35e;
      background: rgba(244, 211, 94, .07);
    }
    .rms-ic-layer-row.is-hovered {
      border-color: rgba(127, 201, 138, .82);
      background: rgba(127, 201, 138, .08);
      color: #e8e4dc;
      box-shadow: inset 0 0 0 1px rgba(127, 201, 138, .16);
    }
    .rms-ic-thumb {
      width: 34px;
      height: 30px;
      object-fit: cover;
      background: #26282c;
      border: 1px solid #2c2e32;
      border-radius: 2px;
    }
    .rms-ic-layer-main {
      position: relative;
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      overflow: hidden;
    }
    .rms-ic-layer-text {
      min-width: 0;
    }
    .rms-ic-layer-name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 10px;
    }
    .rms-ic-layer-meta {
      color: #5a5c60;
      font-size: 9px;
      margin-top: 2px;
    }
    .rms-ic-layer-action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      border: 1px solid #2c2e32;
      border-radius: 2px;
      background: #1c1e22;
      color: #838389;
      cursor: pointer;
    }
    .rms-ic-layer-action svg {
      width: 14px;
      height: 14px;
      stroke: currentColor;
      flex-shrink: 0;
    }
    .rms-ic-layer-action:hover {
      background: #26282c;
      border-color: #5a5c60;
      color: #e8e4dc;
    }
    .rms-ic-layer-action.is-muted {
      color: #5a5c60;
      opacity: .72;
    }
    .rms-ic-layer-action.is-off {
      color: #5a5c60;
      background: transparent;
    }
    .rms-ic-property-row {
      display: flex;
      align-items: center;
      gap: 7px;
      min-height: 26px;
      color: #838389;
    }
    .rms-ic-tool-options {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 28px;
      padding-left: 10px;
      border-left: 1px solid #2c2e32;
      flex: 1 1 auto;
      min-width: 0;
    }
    .rms-ic-tool-options.is-hidden { display: none; }
    .rms-ic-tool-row.is-hidden { display: none !important; }
    .rms-ic-root:not(.rms-ic-embedded) .rms-ic-layer-row {
      grid-template-columns: minmax(0, 1fr) 24px;
      gap: 7px;
    }
    .rms-ic-root:not(.rms-ic-embedded) .rms-ic-layer-main {
      display: grid;
      grid-template-columns: 24px 24px 24px 24px minmax(0, 1fr);
      align-items: center;
      gap: 5px;
      min-width: 0;
    }
    .rms-ic-root:not(.rms-ic-embedded) .rms-ic-layer-main .rms-ic-thumb,
    .rms-ic-root:not(.rms-ic-embedded) .rms-ic-layer-main .rms-ic-mask-thumb {
      width: 24px;
      height: 24px;
      min-width: 24px;
      object-fit: cover;
    }
    .rms-ic-root:not(.rms-ic-embedded) .rms-ic-layer-main .rms-ic-layer-text {
      min-width: 0;
    }
    .rms-ic-layer-replace-fill {
      display: none;
      width: 100%;
      min-height: 19px;
      margin-top: 3px;
      padding: 1px 4px;
      border: 1px solid #4f8c5c;
      border-radius: 3px;
      background: rgba(127, 201, 138, .10);
      color: #b9e8c1;
      font: inherit;
      font-size: 8px;
      letter-spacing: .55px;
      text-transform: uppercase;
      cursor: pointer;
    }
    .rms-ic-layer-replace-fill:hover {
      border-color: #7fc98a;
      background: rgba(127, 201, 138, .18);
      color: #e4f8e7;
    }
    .rms-ic-layer-replace-fill.is-visible { display: block; }
    .rms-ic-option-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 0 0 auto;
    }
    .rms-ic-soft-label {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      min-width: 0;
    }
    .rms-ic-soft-label > .rms-ic-label { min-width: 0; }
    .rms-ic-soft-lock {
      appearance: none;
      display: inline-grid;
      place-items: center;
      flex: 0 0 16px;
      width: 16px;
      height: 16px;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      color: #858991;
      box-shadow: none;
      cursor: pointer;
    }
    .rms-ic-soft-lock:hover:not(:disabled) {
      background: transparent;
      color: var(--one-txt, #e7e8ea);
    }
    .rms-ic-soft-lock.is-locked {
      background: transparent;
      color: var(--one-acc, #6f9df0);
      filter: drop-shadow(0 0 3px color-mix(in srgb, var(--one-acc, #6f9df0) 55%, transparent));
    }
    .rms-ic-soft-lock:disabled { cursor: default; opacity: .45; }
    .rms-ic-soft-lock[hidden] { display: none !important; }
    .rms-ic-soft-lock svg {
      display: block;
      width: 13px;
      height: 13px;
      stroke: currentColor;
      stroke-width: 2.2;
      overflow: visible;
    }
    .rms-ic-option-group.is-soft-locked .rms-ic-range,
    .rms-ic-option-group.is-soft-locked .rms-ic-tool-value { opacity: .42; }
    .rms-ic-segment {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border: 1px solid #2c2e32;
      border-radius: 2px;
      background: #1c1e22;
    }
    .rms-ic-segment .rms-ic-chip {
      min-width: 54px;
      height: 22px;
      border: 0;
      padding: 0 7px;
    }
    .rms-ic-tool-value {
      min-width: 58px;
      color: #838389;
      font-size: 9.5px;
      text-align: right;
    }
    .rms-ic-smart-model {
      width: min(320px, 32vw);
      min-width: 190px;
    }
    .rms-ic-file-input,
    .rms-ic-smart-input { display: none; }

    /* Final Multinode embedded layout pass. Keep it after standalone CSS so
       Compose panels stay opaque and layer thumbnails cannot stretch over UI. */
    .rms-ic-root.rms-ic-embedded .rms-ic-helper-table,
    .rms-ic-root.rms-ic-embedded .rms-ic-secondary-table {
      border: 0 !important;
      border-bottom: 0 !important;
      box-shadow: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-helper-table {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-secondary-table {
      min-height: 54px !important;
      margin: 0 0 12px 0 !important;
      padding: 10px 12px !important;
      border-radius: 12px !important;
      background: var(--one-col) !important;
      overflow-x: auto !important;
      overflow-y: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-separator {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      top: 12px !important;
      bottom: 12px !important;
      border: 1px solid var(--one-line) !important;
      border-radius: 12px !important;
      background: var(--one-col) !important;
      box-shadow: none !important;
      backdrop-filter: none !important;
      overflow: auto !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 {
      left: 12px !important;
      width: 252px !important;
      max-height: calc(100% - 24px) !important;
      overflow: auto !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      right: 12px !important;
      width: 252px !important;
      max-height: calc(100% - 24px) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-bg-model,
    .rms-ic-root.rms-ic-embedded .rms-ic-smart-model {
      width: 240px !important;
      min-width: 240px !important;
      max-width: 240px !important;
    }
    /* Same shell button contract as the rule above, restated at !important
       because the standalone editor's own active styling has to lose here. */
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button.is-accent,
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-button.is-active {
      background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl))) !important;
      border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line))) !important;
      color: var(--btn-on-fg, var(--one-txt)) !important;
      box-shadow: var(--btn-on-shadow, none) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-controls {
      border-bottom: 0 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-stack {
      flex: 1 1 auto !important;
      min-height: 0 !important;
      overflow: auto !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row {
      grid-template-columns: 24px minmax(0, 1fr) 24px !important;
      min-height: 42px !important;
      max-height: 52px !important;
      overflow: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-main {
      display: flex !important;
      align-items: center !important;
      gap: 7px !important;
      min-width: 0 !important;
      overflow: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-text {
      min-width: 0 !important;
      overflow: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-thumb {
      position: static !important;
      display: block !important;
      width: 34px !important;
      height: 30px !important;
      flex: 0 0 34px !important;
      min-width: 34px !important;
      max-width: 34px !important;
      min-height: 30px !important;
      max-height: 30px !important;
      object-fit: cover !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-vis,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-smart {
      align-self: center !important;
      justify-self: center !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-move-row {
      display: grid !important;
      grid-template-columns: 1fr 1fr !important;
      gap: 8px !important;
      width: 100% !important;
      margin-top: 6px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-move-row .rms-ic-tool-button {
      width: 100% !important;
      justify-content: center !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-row {
      display: grid !important;
      grid-template-columns: 1fr 1fr !important;
      gap: 8px !important;
      width: 100% !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-row .rms-ic-tool-button {
      width: 100% !important;
      justify-content: center !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-disk-panel {
      display: flex !important;
      flex-direction: column !important;
      width: 100% !important;
      gap: 8px !important;
      margin-top: 6px !important;
      padding: 0 !important;
      border: 0 !important;
      border-radius: 0 !important;
      background: transparent !important;
      box-shadow: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-disk-panel .rms-ic-tool-button {
      flex: 0 0 auto !important;
      width: 100% !important;
      min-width: 0 !important;
      justify-content: center !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-canvas-wrap {
      z-index: 1 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2,
    .rms-ic-root.rms-ic-embedded .rms-ic-operation-overlay {
      z-index: 5 !important;
    }
    /* Room-3D-style embedded geometry: a clean viewport, floating tool buttons,
       and Layers as a separate sibling panel with the standard 12px gutter. */
    .rms-ic-root.rms-ic-embedded .rms-ic-work-area {
      display: flex !important;
      align-items: stretch !important;
      gap: var(--rms-ic-layout-gap) !important;
      padding: 0 !important;
      min-width: 0 !important;
      background: transparent !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      margin: 0 !important;
      border-radius: 12px !important;
      background: var(--one-col) !important;
      overflow: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 {
      top: 12px !important;
      bottom: 12px !important;
      left: 12px !important;
      flex: 0 0 252px !important;
      width: 252px !important;
      min-width: 252px !important;
      max-width: 252px !important;
      padding: 0 !important;
      border: 0 !important;
      border-radius: 0 !important;
      background: transparent !important;
      box-shadow: none !important;
      backdrop-filter: none !important;
      overflow-x: hidden !important;
      overflow-y: auto !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > *,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-tool-button,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-deform-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-brush-card {
      width: 100% !important;
      max-width: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      position: relative !important;
      inset: auto !important;
      flex: 0 0 252px !important;
      width: 252px !important;
      min-width: 252px !important;
      max-width: 252px !important;
      max-height: none !important;
      padding: 12px !important;
      border: 0 !important;
      border-radius: 12px !important;
      background: var(--one-col) !important;
      box-shadow: none !important;
      backdrop-filter: none !important;
      overflow-x: hidden !important;
      overflow-y: auto !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-tool-button,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-brush-card,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-deform-row {
      box-sizing: border-box !important;
      flex: 0 0 auto !important;
      width: 252px !important;
      min-width: 252px !important;
      max-width: 252px !important;
    }
    /* The toolbar's normal tool rule pins standalone buttons to 252px.
       A shape mode selector is a two-button grid, so reset that rule only
       inside this row. */
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-shape-render-row {
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
      gap: 7px !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-shape-render-row .rms-ic-tool-button {
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-brush-card {
      padding: 10px !important;
      margin: 0 !important;
      border: 1px solid var(--one-line) !important;
      border-radius: 8px !important;
      background: var(--btn-bg, var(--one-ctl)) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row {
      box-sizing: border-box !important;
      display: grid !important;
      grid-template-columns: 24px minmax(0, 1fr) 24px !important;
      align-items: center !important;
      gap: 7px !important;
      width: 100% !important;
      min-width: 0 !important;
      padding: 6px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-main {
      display: grid !important;
      grid-template-columns: 34px minmax(0, 1fr) !important;
      align-items: center !important;
      gap: 7px !important;
      min-width: 0 !important;
      overflow: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-text,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-name,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-meta {
      min-width: 0 !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      white-space: nowrap !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-disk-panel {
      display: flex !important;
      flex-direction: column !important;
      gap: 8px !important;
      width: 100% !important;
      margin-top: 8px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-move-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-row {
      gap: 8px !important;
      width: 100% !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-move-row {
      margin-top: 8px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-tool-button,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 .rms-ic-tool-button {
      min-height: 30px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-disk-panel .rms-ic-tool-button {
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
      justify-content: center !important;
    }
    /* Compact Multinode Compose editor pass. This intentionally lives last:
       older embedded overrides above are preserved for compatibility, then
       this pass defines the requested two-button rows and removes the top bar. */
    .rms-ic-root.rms-ic-embedded .rms-ic-secondary-table {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-save {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 {
      display: flex !important;
      flex-direction: column !important;
      gap: 8px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      gap: 8px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > *,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 > * {
      margin-top: 0 !important;
      margin-bottom: 0 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-folder-duplicate-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-save-row {
      box-sizing: border-box !important;
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
      gap: 8px !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-tool-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-deform-row {
      width: 252px !important;
      min-width: 252px !important;
      max-width: 252px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-tool-row .rms-ic-tool-button,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-folder-duplicate-row .rms-ic-tool-button,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-save-row .rms-ic-tool-button {
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
      justify-content: center !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-disk-panel {
      display: flex !important;
      flex-direction: column !important;
      gap: 8px !important;
      width: 100% !important;
      margin-top: 0 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-move-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-row {
      margin-top: 0 !important;
      margin-bottom: 0 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row.is-active,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row.is-multi-selected {
      border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line))) !important;
      background: color-mix(in srgb, var(--one-acc) 8%, var(--one-ctl)) !important;
      color: var(--btn-on-fg, var(--one-txt)) !important;
      box-shadow: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row.is-hovered {
      border-color: color-mix(in srgb, #7fc98a 82%, var(--one-line)) !important;
      background: color-mix(in srgb, #7fc98a 8%, var(--one-ctl)) !important;
      color: var(--one-txt) !important;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, #7fc98a 18%, transparent) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-mask-status-badge {
      position: absolute;
      top: 12px;
      right: 12px;
      z-index: 6;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      box-sizing: border-box;
      height: 30px;
      min-height: 30px;
      padding: 0 11px;
      border: 1px solid color-mix(in srgb, var(--one-line-strong) 72%, transparent);
      border-radius: 8px;
      background: color-mix(in srgb, var(--one-card) 92%, transparent);
      box-shadow: 0 4px 12px rgba(0, 0, 0, .2);
      color: var(--one-muted2);
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1;
      letter-spacing: .02em;
      pointer-events: none;
      user-select: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-mask-status-dot {
      width: 7px;
      height: 7px;
      flex: 0 0 7px;
      border-radius: 50%;
      background: var(--one-muted);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-mask-status-badge.is-active {
      border-color: color-mix(in srgb, var(--one-acc) 54%, var(--one-line));
      color: var(--one-txt);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-mask-status-badge.is-active .rms-ic-mask-status-dot {
      background: var(--one-acc);
      box-shadow: 0 0 6px color-mix(in srgb, var(--one-acc) 66%, transparent);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport-status {
      position: absolute;
      top: 12px;
      left: 12px;
      z-index: 6;
      display: flex;
      align-items: center;
      gap: 6px;
      pointer-events: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-canvas-dimensions-badge {
      display: flex;
      align-items: center;
      gap: 7px;
      padding: 5px 10px;
      border: 1px solid rgba(255, 255, 255, .10);
      border-radius: 8px;
      background: rgba(14, 15, 17, .92);
      color: #f5f5f7;
      font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
      font-size: 9.5px;
      font-weight: 600;
      line-height: 1;
      letter-spacing: .1em;
      text-transform: uppercase;
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      pointer-events: none;
      user-select: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-canvas-dimensions-badge::before {
      content: "";
      width: 6px;
      height: 6px;
      flex: 0 0 6px;
      border-radius: 50%;
      background: var(--one-acc);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layout-toggle {
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      flex: 0 0 26px;
      padding: 0;
      border: 1px solid rgba(255, 255, 255, .10);
      border-radius: 8px;
      background: rgba(14, 15, 17, .92);
      color: #f5f5f7;
      cursor: pointer;
      pointer-events: auto;
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layout-toggle:hover,
    .rms-ic-root.rms-ic-embedded .rms-ic-layout-toggle:focus-visible {
      border-color: color-mix(in srgb, var(--one-acc) 64%, rgba(255, 255, 255, .10));
      color: var(--one-acc);
      outline: none;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layout-toggle svg {
      width: 14px;
      height: 14px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-header {
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) auto !important;
      align-items: center !important;
      gap: 8px !important;
      width: 100% !important;
      min-height: 30px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-header {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 8px !important;
      width: 100% !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-header .rms-ic-label {
      display: inline-flex !important;
      color: var(--one-muted2) !important;
      font-size: 10px !important;
      font-weight: 800 !important;
      letter-spacing: .08em !important;
      text-transform: uppercase !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card > .rms-ic-label:first-child {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-brush-card {
      box-sizing: border-box !important;
      width: var(--rms-ic-side-panel-width) !important;
      min-width: var(--rms-ic-side-panel-width) !important;
      max-width: var(--rms-ic-side-panel-width) !important;
      margin: 0 !important;
    }
    /* Keep both side panels tied to one dimension. The Layers panel used to
       inherit a separate cascade of width rules, which made it easy for the
       two columns to drift apart when the embedded editor was adjusted. */
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      flex-basis: var(--rms-ic-side-panel-width) !important;
      width: var(--rms-ic-side-panel-width) !important;
      min-width: var(--rms-ic-side-panel-width) !important;
      max-width: var(--rms-ic-side-panel-width) !important;
    }
    /* Layer rows expose image and mask as equal square previews. Keep the
       already-stable image+text wrapper as one grid item and render the mask
       preview as a fixed background cell. A nested image can contribute its
       intrinsic height to the flex stack and stretch the entire Layers panel. */
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-row {
      grid-template-columns: 24px minmax(0, 1fr) 51px !important;
      grid-template-rows: 51px !important;
      height: 63px !important;
      min-height: 63px !important;
      max-height: 63px !important;
      overflow: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-actions {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 24px !important;
      height: 51px !important;
      min-width: 24px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-main {
      display: grid !important;
      grid-template-columns: 51px minmax(0, 1fr) !important;
      grid-template-rows: 51px !important;
      align-items: center !important;
      gap: 7px !important;
      min-width: 0 !important;
      min-height: 0 !important;
      overflow: hidden !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-thumb,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-preview {
      width: 51px !important;
      height: 51px !important;
      flex: 0 0 51px !important;
      min-width: 51px !important;
      max-width: 51px !important;
      min-height: 51px !important;
      max-height: 51px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-preview {
      display: block !important;
      align-self: center !important;
      justify-self: center !important;
      box-sizing: border-box !important;
      padding: 0 !important;
      overflow: hidden !important;
      border: 1px solid var(--one-line) !important;
      border-radius: 7px !important;
      background-color: transparent !important;
      background-position: center !important;
      background-repeat: no-repeat !important;
      background-size: cover !important;
      color: inherit !important;
      contain: strict !important;
      cursor: pointer !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-preview:hover {
      border-color: color-mix(in srgb, var(--one-acc) 58%, var(--one-line)) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-mask-preview.is-active {
      border-color: var(--btn-on-border, var(--one-acc)) !important;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--one-acc) 48%, transparent) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-actions .rms-ic-layer-action {
      width: 24px !important;
      height: 24px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-actions .rms-ic-layer-action svg {
      width: 18px !important;
      height: 18px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-name {
      font-size: 12.5px !important;
    }
    /* Tools is a sibling card, rather than an overlay above the canvas. This
       keeps its outer gap identical to the viewport-to-Layers gap. */
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 {
      position: relative !important;
      inset: auto !important;
      top: auto !important;
      right: auto !important;
      bottom: auto !important;
      left: auto !important;
      order: -1 !important;
      flex: 0 0 var(--rms-ic-side-panel-width) !important;
      max-height: none !important;
      padding: 12px !important;
      border: 0 !important;
      border-radius: 12px !important;
      background: var(--one-col) !important;
      box-shadow: none !important;
      backdrop-filter: none !important;
      overflow-x: hidden !important;
      overflow-y: auto !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > *,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-tool-button,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-deform-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-brush-card,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 .rms-ic-tool-row {
      box-sizing: border-box !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
    }
    /* The embedded ghost stays below the compositor root so its cloned layer
       keeps exactly the same grid, thumbnail and typography styles as the row. */
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-drag-ghost {
      position: fixed !important;
      z-index: 999999 !important;
      pointer-events: none !important;
      will-change: left, top !important;
      box-sizing: border-box !important;
      margin: 0 !important;
      border: 1px solid color-mix(in srgb, var(--one-acc) 72%, transparent) !important;
      border-radius: 8px !important;
      background: color-mix(in srgb, var(--one-ctl) 86%, #000 14%) !important;
      box-shadow: 0 14px 34px rgba(0,0,0,.42), inset 0 0 0 1px color-mix(in srgb, var(--one-acc) 22%, transparent) !important;
      cursor: grabbing !important;
      opacity: 1 !important;
      transform: none !important;
      animation: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-drag-ghost,
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-drag-ghost * {
      pointer-events: none !important;
    }
    /* Embedded Edit surface. The central viewport keeps the lighter working
       colour all the way to the Layers boundary; only the right controls use
       the darker card surface. */
    .rms-ic-root.rms-ic-embedded {
      border-radius: 0 !important;
      background: var(--one-card) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-work-area {
      gap: 0 !important;
      background: var(--one-card) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport {
      border-radius: 0 12px 12px 0 !important;
      background: var(--one-col) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 {
      border-radius: 12px 0 0 12px !important;
      background: var(--one-col) !important;
    }
    /* The viewport ends at the Layers boundary. In Edit modes the right
       controls use the shell's darker card surface, matching the left mode
       panel instead of looking like a continuation of the canvas. */
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 {
      margin-left: var(--rms-ic-layout-gap) !important;
      border-radius: 0 !important;
      background: var(--one-card) !important;
    }
    /* Photoshop-style compact tools rail: one column of square icon buttons.
       Labels remain in the DOM and as accessible names/tooltips, but do not
       consume canvas width. Layers keeps the normal side-panel width. */
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 {
      flex: 0 0 var(--rms-ic-tool-panel-width) !important;
      width: var(--rms-ic-tool-panel-width) !important;
      min-width: var(--rms-ic-tool-panel-width) !important;
      max-width: var(--rms-ic-tool-panel-width) !important;
      gap: 4px !important;
      padding: 6px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-deform-row {
      grid-template-columns: minmax(0, 1fr) !important;
      gap: 4px !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1.has-crop-out-reset {
      position: relative !important;
      z-index: 4 !important;
      overflow: visible !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-crop-out-control {
      box-sizing: border-box !important;
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) !important;
      gap: 0 !important;
      width: 100% !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
      border: 0 !important;
      border-radius: 0 !important;
      background: transparent !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-crop-out-control.has-reset {
      grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
      gap: 4px !important;
      width: calc(200% + 4px) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-crop-out-control .rms-ic-crop-out-reset:not(.is-visible) {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-tool-button {
      box-sizing: border-box !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
      height: auto !important;
      min-height: 0 !important;
      aspect-ratio: 1 !important;
      padding: 0 !important;
      gap: 0 !important;
      display: grid !important;
      place-items: center !important;
      border: 1px solid rgba(255, 255, 255, .09) !important;
      border-radius: 8px !important;
      background: var(--rms-ic-tool-bg) !important;
      color: #c9ccd2 !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .035) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-tool-button > span {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-phosphor:not(.ph-fill) {
      font-family: "Phosphor-Thin" !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-tool-button .rms-ic-phosphor {
      font-size: 22px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 .rms-ic-tool-button .rms-ic-phosphor {
      font-size: 22px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-tool-button:hover:not(:disabled) {
      border-color: rgba(255, 255, 255, .18) !important;
      background: var(--rms-ic-tool-bg-hover) !important;
      color: #f0f1f3 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-tool-button.is-active,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-tool-button.is-accent {
      border-color: var(--one-acc) !important;
      background: color-mix(in srgb, var(--rms-ic-tool-bg) 86%, var(--one-acc)) !important;
      color: var(--one-acc) !important;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--one-acc) 28%, transparent) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-1 > .rms-ic-tool-row .rms-ic-tool-button:disabled {
      border-radius: 8px !important;
      background: var(--rms-ic-tool-bg) !important;
      color: #8c9097 !important;
      opacity: .48 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport-nav {
      position: absolute !important;
      top: 12px !important;
      left: 50% !important;
      z-index: 7 !important;
      display: grid !important;
      grid-template-columns: repeat(3, 34px) !important;
      gap: 4px !important;
      width: 110px !important;
      min-width: 110px !important;
      max-width: 110px !important;
      transform: translateX(-50%) !important;
      pointer-events: auto !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport-nav .rms-ic-tool-button {
      box-sizing: border-box !important;
      display: grid !important;
      place-items: center !important;
      width: 34px !important;
      min-width: 34px !important;
      max-width: 34px !important;
      height: 34px !important;
      min-height: 34px !important;
      padding: 0 !important;
      gap: 0 !important;
      border: 1px solid rgba(255, 255, 255, .09) !important;
      border-radius: 8px !important;
      background: var(--rms-ic-tool-bg) !important;
      color: #c9ccd2 !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .035) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport-nav .rms-ic-tool-button > span {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport-nav .rms-ic-phosphor {
      font-size: 22px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport-nav .rms-ic-tool-button:hover:not(:disabled) {
      border-color: rgba(255, 255, 255, .18) !important;
      background: var(--rms-ic-tool-bg-hover) !important;
      color: #f0f1f3 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-viewport-nav .rms-ic-tool-button:disabled {
      color: #8c9097 !important;
      opacity: .48 !important;
    }
    /* Settings sits above Layers. The panel is deliberately surface-free so
       it reads as part of the sidebar, while every slider shares the same
       label / track / value columns for a balanced vertical rhythm. */
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 .rms-ic-brush-card {
      box-sizing: border-box !important;
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
      flex: 0 0 auto !important;
      gap: 8px !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      border-radius: 0 !important;
      background: transparent !important;
      box-shadow: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 .rms-ic-brush-header,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 .rms-ic-shape-render-row,
    .rms-ic-root.rms-ic-embedded .rms-ic-toolbar-2 .rms-ic-color-group {
      grid-column: 1 / -1 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group,
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card.is-gradient-settings .rms-ic-option-group:not(.rms-ic-color-group) {
      display: grid !important;
      grid-template-columns: 50px minmax(0, 1fr) 44px !important;
      grid-template-areas: "caption slider value" !important;
      align-items: center !important;
      gap: 8px !important;
      width: 100% !important;
      min-height: 22px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group > .rms-ic-label,
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group > .rms-ic-soft-label {
      grid-area: caption !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group > .rms-ic-range {
      grid-area: slider !important;
      width: 100% !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group > .rms-ic-tool-value {
      grid-area: value !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-brush-card .rms-ic-option-group.rms-ic-color-group {
      display: block !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-sv {
      height: 68px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-color-picker,
    .rms-ic-root.rms-ic-embedded .rms-ic-color-rgb-row {
      gap: 5px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-rgb-field input {
      height: 22px !important;
      padding: 0 2px !important;
      font-size: 9px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-rgb-field {
      display: grid !important;
      grid-template-columns: auto minmax(0, 1fr) !important;
      align-items: center !important;
      gap: 4px !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-rgb-field span {
      order: 0 !important;
      min-width: 8px !important;
      text-align: left !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-rgb-field input {
      order: 1 !important;
    }
    /* Room-3D-style layer actions: one compact icon rail owns the common
       layer/file commands. Properties is the only disclosure button and
       reveals the existing Blend, Opacity and Blur controls in place. */
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-header {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 100% !important;
      text-align: center !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar {
      box-sizing: border-box !important;
      display: grid !important;
      grid-template-columns: repeat(6, minmax(0, 1fr)) !important;
      gap: 6px !important;
      width: 100% !important;
      min-width: 0 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar .rms-ic-tool-button {
      box-sizing: border-box !important;
      display: grid !important;
      place-items: center !important;
      position: relative !important;
      width: 100% !important;
      min-width: 0 !important;
      max-width: none !important;
      height: 34px !important;
      min-height: 34px !important;
      padding: 0 !important;
      gap: 0 !important;
      border: 1px solid rgba(255, 255, 255, .09) !important;
      border-radius: 8px !important;
      background: var(--rms-ic-tool-bg) !important;
      color: #c9ccd2 !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .035) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar .rms-ic-tool-button > span {
      display: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar .rms-ic-phosphor {
      position: absolute !important;
      top: 50% !important;
      left: 50% !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 24px !important;
      height: 24px !important;
      margin: 0 !important;
      font-size: 22px !important;
      line-height: 1 !important;
      transform: translate(-50%, -50%) !important;
      pointer-events: none !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar .rms-ic-phosphor::before {
      display: block !important;
      margin: 0 !important;
      line-height: 1 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar .rms-ic-tool-button:hover:not(:disabled) {
      border-color: rgba(255, 255, 255, .18) !important;
      background: var(--rms-ic-tool-bg-hover) !important;
      color: #f0f1f3 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar .rms-ic-tool-button.is-active {
      border-color: var(--one-acc) !important;
      background: color-mix(in srgb, var(--rms-ic-tool-bg) 86%, var(--one-acc)) !important;
      color: var(--one-acc) !important;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--one-acc) 28%, transparent) !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-action-bar .rms-ic-tool-button:disabled {
      color: #8c9097 !important;
      opacity: .48 !important;
    }
    .rms-ic-root.rms-ic-embedded .rms-ic-layer-controls:not(.is-open) {
      display: none !important;
    }
  `;
  document.head.appendChild(style);
}

function icon(name) {
  if (!name) return "";
  const filled = { circle: "circle", square: "square", polygon: "polygon", mirrorH: "flip-horizontal", mirrorV: "flip-vertical", broom: "broom", properties: "sliders-horizontal", brush: "paint-brush", move: "arrows-out-cardinal", "bounding-box": "bounding-box", copy: "cards", gradient: "circle-half-tilt", saveDisk: "floppy-disk", lock: "lock", unlock: "lock-open" }[name];
  if (filled) return `<i class="ph-fill ph-${filled} rms-ic-phosphor" style="font-size:18px" aria-hidden="true"></i>`;
  const approved = { line: "line-24-filled", rectangle: "rectangle-duotone", lasso: "lasso-24-filled", crop: "crop-24-filled", text: "text-t-24-filled", clearContextMask: "delete-dismiss-24-filled", folder: "folder-open-filled", trash: "delete-dismiss-24-filled", clearPoints: "delete-dismiss-24-filled", erase: "eraser-segment-24-filled", eye: "eye-show-24-filled", eyeOff: "eye-off-24-filled", bg: "video-background-effect-24-filled", samSelect: "wand-24-filled", cursor: "cursor-24-filled", eyedropper: "eyedropper-24-filled", fill: "paint-bucket-24-filled" }[name];
  if (approved) return selectedIconSvg(approved).replace("<svg ", `<svg class="rms-ic-phosphor rms-ic-selected-${name}" width="18" height="18" style="stroke:none" `);
  return phosphorIcon(PHOSPHOR_COMPOSITOR_ICON[name] || name, 18, "rms-ic-phosphor");
}

function button(label, iconName, className = "") {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `rms-ic-tool-button ${className}`.trim();
  btn.innerHTML = `${icon(iconName)}<span>${label}</span>`;
  btn.title = label;
  btn.setAttribute("aria-label", label);
  return btn;
}

function setButtonIcon(element, iconName) {
  const current = element?.querySelector(".rms-ic-phosphor");
  if (!current) return;
  const template = document.createElement("template");
  template.innerHTML = icon(iconName);
  const next = template.content.firstElementChild;
  if (next && next.className !== current.className) current.replaceWith(next);
}

function toolRow(...items) {
  const row = document.createElement("div");
  row.className = "rms-ic-tool-row";
  row.append(...items.filter(Boolean));
  return row;
}

function viewUrl(filename) {
  // Every uploaded revision gets a new filename. Keep the URL stable so rows
  // and later editor openings can reuse the same decoded image.
  return `/view?filename=${encodeURIComponent(filename)}&type=input&subfolder=multinode_compositor`;
}

function readDropText(dataTransfer, type) {
  try {
    return dataTransfer?.getData?.(type) || "";
  } catch {
    return "";
  }
}

function snapshotImageDrop(dataTransfer) {
  return {
    files: Array.from(dataTransfer?.files || []).filter((file) => file?.type?.startsWith("image/")),
    assetInfo: readDropText(dataTransfer, COMFY_ASSET_MIME),
    uriList: readDropText(dataTransfer, "text/uri-list"),
    browserImage: browserImageReference(dataTransfer),
  };
}

function parseComfyAssetInfo(raw) {
  try {
    const info = JSON.parse(raw || "");
    return info && typeof info === "object" ? info : null;
  } catch {
    return null;
  }
}

function firstDropUri(raw) {
  return String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("#")) || "";
}

function comfyAssetViewUrl(assetInfo) {
  if (!assetInfo?.filename) return "";
  const url = new URL("/api/view", location.origin);
  url.searchParams.set("filename", assetInfo.filename);
  url.searchParams.set("type", assetInfo.type || "output");
  if (assetInfo.subfolder) url.searchParams.set("subfolder", assetInfo.subfolder);
  return url.href;
}

async function resolveDroppedImageFiles(drop, { signal } = {}) {
  if (drop.files.length) return drop.files;
  if (drop.browserImage) return [await fetchBrowserImage(drop.browserImage, { signal, importUrl: api.apiURL('/multinode/image/import') })];

  const assetInfo = parseComfyAssetInfo(drop.assetInfo);
  const rawUrl = firstDropUri(drop.uriList) || comfyAssetViewUrl(assetInfo);
  if (!rawUrl) return [];

  let url;
  try {
    url = new URL(rawUrl, location.href);
  } catch {
    return [];
  }
  if (url.origin !== location.origin) return [];

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`asset download failed (${response.status})`);
  const blob = await response.blob();
  if (blob.type && !blob.type.startsWith("image/")) return [];

  const filename = assetInfo?.filename || url.searchParams.get("filename") || "comfy_asset.png";
  return [new File([blob], filename, { type: blob.type || "image/png" })];
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function canvasToBlob(canvas, type = "image/png", quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("canvas encode failed"));
    }, type, quality);
  });
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function saveCompositorOutputDataURL(dataURL, displayName, options = {}) {
  const res = await api.fetchApi("/multinode_compositor/save_to_disk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: displayName || "image", image: dataURL, ...options }),
  });
  const data = await res.json();
  if (data.status !== "ok") throw new Error(data.message || "disk save failed");
  return data;
}

async function seedCompositorOutputAssets() {
  try {
    await api.fetchApi("/api/assets/seed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roots: ["output"] }),
    });
  } catch (err) {
    console.warn("[RMS Compositor] output asset seed failed:", err);
  }
}

let nodePreviewPerspectiveRenderer = null;

function layerHasPerspective(layer) {
  // Only a convex quad is a perspective; a folded one falls through to the
  // plain transform below, exactly as it does in the editor and the backend.
  return quadIsConvex(layer?.perspective?.points);
}

function canvasBlendMode(mode) {
  const map = {
    Normal: "source-over",
    Multiply: "multiply",
    Screen: "screen",
    Overlay: "overlay",
    Darken: "darken",
    Lighten: "lighten",
    "Color Dodge": "color-dodge",
    "Color Burn": "color-burn",
    "Hard Light": "hard-light",
    "Soft Light": "soft-light",
    Difference: "difference",
    Exclusion: "exclusion",
    Hue: "hue",
    Saturation: "saturation",
    Color: "color",
    Luminosity: "luminosity",
  };
  return map[mode] || "source-over";
}





function ensurePerspectiveRenderer() {
  return nodePreviewPerspectiveRenderer ||= createPerspectiveRenderer();
}



function cropPerspectiveSource(source, perspective, naturalWidth, naturalHeight) {
  if (!source || !perspective?.sourceBounds) return source;
  const bounds = normalizePerspectiveSourceBounds(perspective.sourceBounds, naturalWidth, naturalHeight);
  if (bounds.x === 0 && bounds.y === 0
    && bounds.width === Math.max(1, Math.round(Number(naturalWidth) || 1))
    && bounds.height === Math.max(1, Math.round(Number(naturalHeight) || 1))) return source;
  const canvas = document.createElement("canvas");
  canvas.width = bounds.width;
  canvas.height = bounds.height;
  canvas.getContext("2d").drawImage(
    source,
    bounds.x, bounds.y, bounds.width, bounds.height,
    0, 0, bounds.width, bounds.height,
  );
  return canvas;
}

async function renderCompositorNodePreview(meta, liveLayers = []) {
  const docW = clamp(Math.round(Number(meta?.doc_w || meta?.width || 1024)), 16, 8192);
  const docH = clamp(Math.round(Number(meta?.doc_h || meta?.height || 1024)), 16, 8192);
  const offscreen = typeof OffscreenCanvas === "function" && typeof Worker === "function";
  const canvas = offscreen ? new OffscreenCanvas(docW, docH) : document.createElement("canvas");
  canvas.width = docW;
  canvas.height = docH;
  const ctx = canvas.getContext("2d");
  if (meta?.backgroundEnabled !== false) {
    ctx.fillStyle = meta?.background || "#000000";
    ctx.fillRect(0, 0, docW, docH);
  }
  const saveOnlyMask = !!meta?.saveOnlyMask;
  for (const [index, layer] of (meta?.layers || []).entries()) {
    if (!layer?.src || layer.visible === false) continue;
    const isBackground = layer.isBackground ?? (index === 0);
    if (saveOnlyMask && !isBackground) continue;
    try {
      const live = liveLayers.find(item => item.id === layer.id && item.src === layer.src);
      const img = live?.editCanvas || live?.img || await loadImage(viewUrl(layer.src));
      const drawCtx = ctx;
      drawCtx.save();
      const brushOpacity = layer.emptyPaintLayer
        ? clamp(Number(layer.brushOpacity ?? 1), 0, 1)
        : 1;
      drawCtx.globalAlpha = (layer.opacity ?? 1) * brushOpacity;
      drawCtx.globalCompositeOperation = canvasBlendMode(layer.blendMode);
      const brushBlur = layer.emptyPaintLayer
        ? Math.max(0, Number(layer.brushBlur) || 0)
        : 0;
      const blur = Math.max(0, Number(layer.blur) || 0) + brushBlur;
      drawCtx.filter = blur > 0 ? `blur(${blur}px)` : "none";
      const w = Number(layer.naturalWidth) || img.naturalWidth || img.width;
      const h = Number(layer.naturalHeight) || img.naturalHeight || img.height;
      let source = img;
      if (layer.layerMaskSrc) {
        try {
          const mask = (live?.layerMaskSrc === layer.layerMaskSrc && (live.layerMaskCanvas || live.layerMaskImg))
            || await loadImage(viewUrl(layer.layerMaskSrc));
          source = applyLayerMaskToSource(img, mask, w, h);
        } catch (maskErr) {
          console.warn("[RMS Compositor] layer mask skipped:", maskErr);
        }
      }
      if (layerHasPerspective(layer)) {
        const perspectiveSource = cropPerspectiveSource(source, layer.perspective, w, h);
        const warped = renderPerspectiveWebGL(perspectiveSource, layer.perspective.points, docW, docH, ensurePerspectiveRenderer());
        if (warped) {
          drawCtx.drawImage(warped, 0, 0);
        } else {
          drawCtx.translate(Number(layer.cx) || docW / 2, Number(layer.cy) || docH / 2);
          drawCtx.rotate(((Number(layer.rotation) || 0) * Math.PI) / 180);
          drawCtx.scale(Number(layer.scaleX) || 1, Number(layer.scaleY) || 1);
          drawCtx.drawImage(source, -w / 2, -h / 2, w, h);
        }
      } else {
        drawCtx.translate(Number(layer.cx) || docW / 2, Number(layer.cy) || docH / 2);
        drawCtx.rotate(((Number(layer.rotation) || 0) * Math.PI) / 180);
        drawCtx.scale(Number(layer.scaleX) || 1, Number(layer.scaleY) || 1);
        drawCtx.drawImage(source, -w / 2, -h / 2, w, h);
      }
      drawCtx.restore();
    } catch (err) {
      console.warn("[RMS Compositor] node preview layer skipped:", err);
    }
  }
  if (!offscreen) return canvas.toDataURL("image/png");
  // Encoding on the UI thread can wait for idle time while Comfy's canvas is
  // busy. A short-lived worker keeps full-resolution PNG encoding independent.
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./compositor_preview_worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({data}) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.preview);
    };
    worker.onerror = (event) => { worker.terminate(); reject(new Error(event.message || "Preview encoding failed")); };
    const bitmap = canvas.transferToImageBitmap();
    worker.postMessage(bitmap, [bitmap]);
  });
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function maskSourceToAlphaCanvas(maskSource, width, height, canvas = null, region = null) {
  canvas ||= document.createElement("canvas");
  width = Math.max(1, Math.round(width || maskSource?.width || 1));
  height = Math.max(1, Math.round(height || maskSource?.height || 1));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const {x, y, width: w, height: h} = region || {x:0,y:0,width,height};
  const ctx = canvas.getContext("2d", {willReadFrequently:true});
  ctx.clearRect(x, y, w, h);
  if (maskSource) {
    if (region) ctx.drawImage(maskSource, x, y, w, h, x, y, w, h);
    else ctx.drawImage(maskSource, 0, 0, width, height);
  }
  const data = ctx.getImageData(x, y, w, h);
  for (let i = 0; i < data.data.length; i += 4) {
    const value = Math.round((data.data[i] + data.data[i + 1] + data.data[i + 2]) / 3);
    data.data[i] = 255;
    data.data[i + 1] = 255;
    data.data[i + 2] = 255;
    data.data[i + 3] = value;
  }
  ctx.putImageData(data, x, y);
  return canvas;
}

function applyLayerMaskToSource(source, maskSource, width, height, alphaMask = null, canvas = null) {
  canvas ||= document.createElement("canvas");
  width = Math.max(1, Math.round(width || source?.width || 1));
  height = Math.max(1, Math.round(height || source?.height || 1));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (source) ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(alphaMask || maskSourceToAlphaCanvas(maskSource, canvas.width, canvas.height), 0, 0);
  ctx.restore();
  return canvas;
}

class RMSImageCompositorEditor {
  constructor(node, projectJson, onSave, opts) {
    this.opts = opts || {};
    this.node = node;
    this.onSave = onSave;
    this.container = this.opts.container || null;
    this.embedded = !!this.container;
    this.startTool = this.opts.startTool || null;
    this.galleryMode = (this.opts.editorMode || this.opts.mode) || "compose";
    this.contextBoundaryEnabled = this.embedded && this.galleryMode === "compose";
    this.layoutFullscreen = this.opts.layoutFullscreen !== false;
    this.closed = false;
    this.lifecycleVersion = 0;
    this.dropAbortController = new AbortController();
    this.maskBoundary = 0;
    this.layers = [];
    this.maskPreviewCache = new MaskPreviewCache((...args) => this.convertMaskPreview(...args));
    this.liveBrushRaster = new LiveBrushRaster();
    this.activeId = null;
    this.hoveredLayerId = null;
    this.selectedLayerIds = new Set();
    this.layerSelectionAnchorId = null;
    this.docW = 1024;
    this.docH = 1024;
    this.background = this.embedded ? EMBEDDED_DEFAULT_BACKGROUND : "#000000";
    this.backgroundEnabled = true;
    this.saveOnlyMask = false;
    this.saveVisibleMask = true;
    this.cropOutputSize = "original";
    this.uiLang = "en";
    this.snapEnabled = false;
    this.snapThreshold = 10;
    this.snapGuides = null;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    // Backing-store pixels per CSS pixel; syncSelectionOverlay owns it.
    this.selectionBufferScale = 1;
    this.pendingSmartReplaceLayerId = null;
    this.pendingShapeReplace = null;
    this.dragLayerId = null;
    this.suppressLayerClick = false;
    this.suppressNextLayerClick = false;
    this.maskEditLayerId = null;
    this.bgModels = [];
    this.bgModel = "";
    this.segmentationModels = [];
    this.segmentationModel = "";
    this.smartSelection = {
      layerId: null,
      positive: [],
      negative: [],
      foregroundDataURL: "",
      foregroundImg: null,
      tintCanvas: null,
      bounds: null,
    };
    this.documentSelection = {
      maskCanvas: null,
      edgeCanvas: null,
    };
    this.outputMaskEditMode = false;
    // The Frame tool authors that same documentSelection with rectangles,
    // so Delete, the brush and Duplicate need no separate notion of a
    // "frame" versus a SAM selection — there is one selected area.
    this.frameDraft = null;
    this.outputMaskCanvas = null;
    this.outputMaskImg = null;
    this.contextMaskBaseCanvas = null;
    this.contextMaskRegularPaintCanvas = null;
    this.contextMaskRegularPaintSignature = "";
    this.contextMaskPreviewCanvas = null;
    this.contextMaskPreviewBaseSignature = "";
    this.contextMaskBaseSignature = "";
    this.manualMaskSrc = "";
    this.manualMaskEdited = false;
    this.manualMaskDirty = false;
    this.outputMaskEditVersion = 0;
    this.outputMaskUploadPromise = null;
    this.smartRequestVersion = 0;
    this.smartBusy = false;
    this.tool = "select";
    // Crop Out keeps source layers untouched. Its edit mode shows the original
    // canvas; its output mode temporarily translates layers into crop space.
    this.canvasCrop = null;
    this.cropOutEditing = false;
    this.eraser = { size: 300, softness: 50, opacity: 1, mode: "erase" };
    this.brushSoftnessEnabled = true;
    this.contextMaskBrushInitialized = false;
    this.brush = { size: 300, softness: 50, opacity: 1, color: this.embedded && this.galleryMode === "compose" ? "#eff3e4" : "#ffffff", shape: "round" };
    this.lastBrushPoint = null;
    // A contour exposes the original pixels inside the edit region to the
    // model, while the separately saved shape mask still marks the entire
    // closed region. This mirrors the reliable hard-brush workflow.
    this.shapeSettings = { color: "#ffffff", renderMode: "fill" };
    this.shapeDraft = null;
    // A standalone Composer may keep several open/closed line objects in one
    // shape layer.  Multinode retains the current one-shape-per-layer UX until
    // that editor is migrated deliberately.
    this.shapeCollectionsEnabled = !this.embedded;
    this.activeShapeItem = null;
    this.shapePreviewPoint = null;
    this.textSettings = { size: 96, color: "#ffffff", bend: 0, outline: 0, outlineColor: "#111111", fontFamily: TEXT_FONT_FAMILIES[0][1] };
    this.textPreviewPoint = null;
    this.textPreviewRaster = null;
    this.inlineTextEdit = null;
    this.textFontFamilies = [...TEXT_FONT_FAMILIES];
    this.customTextFontFiles = new Set();
    this.eyedropperActive = false;
    this.brushCursor = null;
    this.brushPreviewKind = null;
    this.brushPreviewTimer = null;
    this.selectionDrawFrame = 0;
    this.cropRect = null;
    this.brushStampCanvas = null;
    this.drag = null;
    this.pendingOperations = new Set();
    this.pendingOperationError = null;
    // One slider drag becomes one upload and one undo step; see EditCoalescer.
    this.layerCommits = new EditCoalescer(
      (layer) => this.commitLayerUpload(layer),
      { delay: LAYER_COMMIT_COALESCE_MS },
    );
    this.history = [];
    this.historyIndex = -1;
    this.historyFloorIndex = -1;
    this.isRestoring = false;
    this.historyNavigation = null;
    this.restorePromise = null;
    this.saving = false;
    this.stateCommitTimer = null;
    this.lastDiskSave = null;
    this.build();
    this.startRestore(projectJson);
    this.attachEvents();
    this.bgModelsReady = this.loadBgModels();
    this.segmentationModelsReady = this.loadSegmentationModels();
    if (this.startTool) { try { this.setTool(this.startTool); } catch {} }
    requestAnimationFrame(() => this.fit());
  }

  build() {
    injectStyle();
    this.root = document.createElement("div");
    this.root.className = "rms-ic-root" + (this.embedded ? " rms-ic-embedded" : "");
    this.root.innerHTML = `
      <header class="rms-ic-main-table">
        <div class="rms-ic-title">${EDITOR_TITLE}</div>
        <div class="rms-ic-spacer"></div>
        <label class="rms-ic-crop-processing">
          <span class="rms-ic-crop-processing-label">Crop processing</span>
          <select class="rms-ic-select rms-ic-crop-output-select">
            <option value="512">512</option>
            <option value="768">768</option>
            <option value="1024">1024</option>
            <option value="1536">1536</option>
            <option value="original">Original</option>
          </select>
        </label>
        <div class="rms-ic-language">
          <span class="rms-ic-language-label">Interface</span>
          <button class="rms-ic-chip rms-ic-lang-en is-active" type="button">EN</button>
          <button class="rms-ic-chip rms-ic-lang-ru" type="button">RU</button>
        </div>
        <button class="rms-ic-mask-only" type="button">Save Only Mask</button>
        <button class="rms-ic-save" type="button">Save</button>
      </header>
      <section class="rms-ic-helper-table"></section>
      <section class="rms-ic-secondary-table"></section>
      <main class="rms-ic-work-area">
        <section class="rms-ic-viewport">
          <div class="rms-ic-canvas-wrap">
            <canvas class="rms-ic-canvas"></canvas>
            <canvas class="rms-ic-transform-preview" aria-hidden="true"></canvas>
            <canvas class="rms-ic-transform-upper" aria-hidden="true"></canvas>
          </div>
          <!-- The overlay is a sibling of the canvas, not a child: it covers the
               viewport and never moves. Living inside the zoomed wrapper meant
               resizing a multi-thousand-pixel element on every pan and zoom
               step, which showed as stray tile seams. -->
          <canvas class="rms-ic-selection"></canvas>
          <div class="rms-ic-operation-overlay" role="status" aria-live="polite"></div>
          ${this.embedded ? `
            <div class="rms-ic-viewport-status">
              <div class="rms-ic-canvas-dimensions-badge" role="status" aria-live="polite">${this.docW}×${this.docH}</div>
              ${typeof this.opts.onLayoutToggle === "function" ? `
                <button class="rms-ic-layout-toggle" type="button"></button>
              ` : ""}
            </div>
          ` : ""}
          ${this.contextBoundaryEnabled ? `
            <div class="rms-ic-mask-status-badge" role="status" aria-live="polite">
              <span class="rms-ic-mask-status-dot" aria-hidden="true"></span>
              <span class="rms-ic-mask-status-text">${this.t("maskOff")}</span>
            </div>
          ` : ""}
          <nav class="rms-ic-toolbar-1"></nav>
          <nav class="rms-ic-toolbar-2"></nav>
        </section>
      </main>
      <footer class="rms-ic-bottom-toolbar"></footer>
      <input class="rms-ic-file-input" type="file" accept="image/*" multiple>
      <input class="rms-ic-smart-input" type="file" accept="image/*">
    `;
    (this.container || document.body).appendChild(this.root);

    this.saveBtn = this.root.querySelector(".rms-ic-save");
    this.editorTitle = this.root.querySelector(".rms-ic-title");
    this.cropOutputLabel = this.root.querySelector(".rms-ic-crop-processing-label");
    this.cropOutputSelect = this.root.querySelector(".rms-ic-crop-output-select");
    this.languageLabel = this.root.querySelector(".rms-ic-language-label");
    this.langEnBtn = this.root.querySelector(".rms-ic-lang-en");
    this.langRuBtn = this.root.querySelector(".rms-ic-lang-ru");
    this.maskOnlyBtn = this.root.querySelector(".rms-ic-mask-only");
    this.visibleMaskBtn = this.root.querySelector(".rms-ic-visible-mask");
    this.helper = this.root.querySelector(".rms-ic-helper-table");
    this.secondary = this.root.querySelector(".rms-ic-secondary-table");
    this.viewport = this.root.querySelector(".rms-ic-viewport");
    this.canvasWrap = this.root.querySelector(".rms-ic-canvas-wrap");
    this.canvas = this.root.querySelector(".rms-ic-canvas");
    this.ctx = this.canvas.getContext("2d");
    this.transformPreviewCanvas = this.root.querySelector(".rms-ic-transform-preview");
    this.transformPreviewCtx = this.transformPreviewCanvas.getContext("2d");
    this.transformUpperCanvas = this.root.querySelector(".rms-ic-transform-upper");
    this.transformUpperCtx = this.transformUpperCanvas.getContext("2d");
    this.selCanvas = this.root.querySelector(".rms-ic-selection");
    this.selCtx = this.selCanvas.getContext("2d");
    this.operationOverlay = this.root.querySelector(".rms-ic-operation-overlay");
    this.canvasDimensionsBadge = this.root.querySelector(".rms-ic-canvas-dimensions-badge");
    this.layoutToggleBtn = this.root.querySelector(".rms-ic-layout-toggle");
    this.maskStatusBadge = this.root.querySelector(".rms-ic-mask-status-badge");
    this.maskStatusText = this.root.querySelector(".rms-ic-mask-status-text");
    const brushSurface = createBrushCursor(true);
    this.brushScreenCursor = brushSurface.cursor;
    this.viewport.append(brushSurface.host);
    this.brushCursorMotion = new BrushCursorMotion(this.brushScreenCursor);
    this.shapeScreenHandles = document.createElement("div");
    this.shapeScreenHandles.className = "rms-ic-shape-screen-handles";
    this.viewport.append(this.shapeScreenHandles);
    this.toolbar1 = this.root.querySelector(".rms-ic-toolbar-1");
    this.toolbar2 = this.root.querySelector(".rms-ic-toolbar-2");
    this.bottom = this.root.querySelector(".rms-ic-bottom-toolbar");
    this.fileInput = this.root.querySelector(".rms-ic-file-input");
    this.smartInput = this.root.querySelector(".rms-ic-smart-input");
    this.setLayoutFullscreen(this.layoutFullscreen);

    this.addBtn = button("Add Image", "add", "is-active rms-ic-add-size");
    this.removeBgBtn = button("Remove BG", "bg", this.embedded ? "rms-ic-remove-bg" : "");
    this.snapBtn = button("Snap", "snap");
    this.frameTool = button("Frame", "frame");
    this.lassoTool = button("Lasso", "lasso");
    this.gradientTool = button("Gradient", "gradient");
    this.mirrorHBtn = button("Mirror H", "mirrorH");
    this.mirrorVBtn = button("Mirror V", "mirrorV");
    this.duplicateBtn = button("Duplicate", "copy");
    this.deleteBtn = button("Delete", "trash");
    this.clearBtn = button("Clear", "clear", "is-active rms-ic-add-size");
    this.saveDiskBtn = button("Save PNG", "saveDisk");
    this.openDiskFolderBtn = button("Open folder", "folder");
    this.adjustSizeBtn = button("Adjust to size", "adjustSize");
    this.undoBtn = button("Undo", "undo");
    this.redoBtn = button("Redo", "redo");
    this.fitBtn = button("Fit", "fit");
    const helperItems = this.embedded
      ? []
      : [
        this.addBtn,
        this.snapBtn,
        this.mirrorHBtn,
        this.mirrorVBtn,
        this.separator(),
        this.duplicateBtn,
        this.deleteBtn,
        this.separator(),
        this.undoBtn,
        this.redoBtn,
        this.fitBtn,
      ];
    for (const el of helperItems) {
      this.helper.appendChild(el);
    }
    this.viewportNav = this.embedded ? toolRow(this.undoBtn, this.fitBtn, this.redoBtn) : null;
    if (this.viewportNav) {
      this.viewportNav.classList.add("rms-ic-viewport-nav");
      this.viewport.append(this.viewportNav);
    }

    this.widthInput = this.numberInput(this.docW, 72);
    this.heightInput = this.numberInput(this.docH, 72);
    this.opacityInput = document.createElement("input");
    this.opacityInput.className = "rms-ic-range";
    this.opacityInput.type = "range";
    this.opacityInput.min = "0";
    this.opacityInput.max = "100";
    this.opacityInput.value = "100";
    this.blurInput = document.createElement("input");
    this.blurInput.className = "rms-ic-range";
    this.blurInput.type = "range";
    this.blurInput.min = "0";
    this.blurInput.max = "100";
    this.blurInput.value = "0";
    this.blendSelect = document.createElement("select");
    this.blendSelect.className = "rms-ic-select";
    for (const mode of BLEND_MODES) {
      const option = document.createElement("option");
      option.value = mode;
      option.textContent = mode;
      this.blendSelect.appendChild(option);
    }
    this.bgInput = document.createElement("input");
    this.bgInput.className = "rms-ic-color";
    this.bgInput.type = "color";
    this.bgInput.value = this.background;
    if (this.embedded) {
      this.bgInput.classList.add("rms-ic-bg-swatch");
      this.bgInput.title = "Background color";
    }
    this.bgToggle = document.createElement("button");
    this.bgToggle.type = "button";
    this.bgToggle.className = "rms-ic-chip is-active";
    this.bgToggle.textContent = "BG";
    this.resetDeformBtn = button("Reset Deform", "deform");
    this.bgModelLabel = this.label("RMBG");
    this.bgModelSelect = document.createElement("select");
    this.bgModelSelect.className = "rms-ic-select rms-ic-bg-model";

    this.smartControls = toolRow();
    this.smartControls.classList.add("is-hidden");
    this.smartModelLabel = this.label("Model");
    this.smartModelLabel.classList.add("rms-ic-smart-model-label");
    this.smartModelSelect = document.createElement("select");
    this.smartModelSelect.className = this.embedded
      ? "rms-ic-select rms-ic-smart-model rms-ic-bg-model"
      : "rms-ic-select rms-ic-smart-model";
    this.smartClearBtn = button("Clear Points", "clearPoints");
    this.smartCreateBtn = button("Create Layer", "layerAdd", "is-active");
    this.smartSelectionBtn = button("Create mask", "maskAdd");
    this.smartControls.append(
      ...(this.embedded ? [] : [this.smartModelLabel, this.smartModelSelect]),
      this.smartClearBtn,
      this.smartSelectionBtn,
    );

    this.eraserControls = document.createElement("div");
    this.eraserControls.className = "rms-ic-tool-options is-hidden";
    this.eraserModeGroup = document.createElement("div");
    this.eraserModeGroup.className = "rms-ic-segment";
    this.eraserEraseBtn = document.createElement("button");
    this.eraserEraseBtn.type = "button";
    this.eraserEraseBtn.className = "rms-ic-chip is-active";
    this.eraserEraseBtn.textContent = "Erase";
    this.eraserRestoreBtn = document.createElement("button");
    this.eraserRestoreBtn.type = "button";
    this.eraserRestoreBtn.className = "rms-ic-chip";
    this.eraserRestoreBtn.textContent = "Restore";
    this.eraserModeGroup.append(this.eraserEraseBtn, this.eraserRestoreBtn);

    this.eraserSizeInput = document.createElement("input");
    this.eraserSizeInput.className = "rms-ic-range";
    this.eraserSizeInput.type = "range";
    this.eraserSizeInput.min = "4";
    this.eraserSizeInput.max = "360";
    this.eraserSizeInput.step = "1";
    this.eraserSizeInput.value = String(this.eraser.size);
    this.eraserSizeValue = document.createElement("span");
    this.eraserSizeValue.className = "rms-ic-tool-value";

    this.eraserSoftnessInput = document.createElement("input");
    this.eraserSoftnessInput.className = "rms-ic-range";
    this.eraserSoftnessInput.type = "range";
    this.eraserSoftnessInput.min = "0";
    this.eraserSoftnessInput.max = "100";
    this.eraserSoftnessInput.step = "1";
    this.eraserSoftnessInput.value = String(this.eraser.softness);
    this.eraserSoftnessValue = document.createElement("span");
    this.eraserSoftnessValue.className = "rms-ic-tool-value";

    this.eraserOpacityInput = document.createElement("input");
    this.eraserOpacityInput.className = "rms-ic-range";
    this.eraserOpacityInput.type = "range";
    this.eraserOpacityInput.min = "1";
    this.eraserOpacityInput.max = "100";
    this.eraserOpacityInput.step = "1";
    this.eraserOpacityInput.value = String(Math.round(this.eraser.opacity * 100));
    this.eraserOpacityValue = document.createElement("span");
    this.eraserOpacityValue.className = "rms-ic-tool-value";

    const eraserSizeGroup = document.createElement("div");
    eraserSizeGroup.className = "rms-ic-option-group";
    this.eraserSizeLabel = this.label("Size");
    eraserSizeGroup.append(this.eraserSizeLabel, this.eraserSizeInput, this.eraserSizeValue);
    const eraserSoftnessGroup = document.createElement("div");
    eraserSoftnessGroup.className = "rms-ic-option-group";
    this.eraserSoftnessLabel = this.label("Soft");
    eraserSoftnessGroup.append(this.eraserSoftnessLabel, this.eraserSoftnessInput, this.eraserSoftnessValue);
    const eraserOpacityGroup = document.createElement("div");
    eraserOpacityGroup.className = "rms-ic-option-group";
    this.eraserOpacityLabel = this.label("Opacity");
    eraserOpacityGroup.append(this.eraserOpacityLabel, this.eraserOpacityInput, this.eraserOpacityValue);
    this.eraserToolLabel = this.label("Eraser");
    this.eraserControls.append(this.eraserToolLabel, this.eraserModeGroup, eraserSizeGroup, eraserSoftnessGroup, eraserOpacityGroup);
    this.updateEraserControls();

    this.brushControls = document.createElement("div");
    this.brushControls.className = "rms-ic-tool-options is-hidden";
    this.brushColorInput = document.createElement("input");
    this.brushColorInput.className = "rms-ic-color rms-ic-hidden-color";
    this.brushColorInput.type = "color";
    this.brushColorInput.value = this.brush.color;
    this.brushColorPicker = document.createElement("div");
    this.brushColorPicker.className = "rms-ic-color-picker";
    this.brushColorSv = document.createElement("div");
    this.brushColorSv.className = "rms-ic-color-sv";
    this.brushColorSvCursor = document.createElement("span");
    this.brushColorSvCursor.className = "rms-ic-color-sv-cursor";
    this.brushColorSv.appendChild(this.brushColorSvCursor);
    this.brushHueInput = document.createElement("input");
    this.brushHueInput.className = "rms-ic-range rms-ic-color-hue";
    this.brushHueInput.type = "range";
    this.brushHueInput.setAttribute("aria-label", "Hue");
    this.brushHueInput.min = "0";
    this.brushHueInput.max = "360";
    this.brushHueInput.step = "1";
    const rgbRow = document.createElement("div");
    rgbRow.className = "rms-ic-color-rgb-row";
    this.brushRgbInputs = ["R", "G", "B"].map((label) => {
      const wrap = document.createElement("label");
      wrap.className = "rms-ic-rgb-field";
      const input = document.createElement("input");
      input.className = "rms-ic-input";
      input.type = "number";
      input.min = "0";
      input.max = "255";
      input.step = "1";
      wrap.append(Object.assign(document.createElement("span"), { textContent: label }), input);
      rgbRow.appendChild(wrap);
      return input;
    });
    this.brushColorPicker.append(this.brushColorSv, this.brushHueInput, rgbRow);
    this.brushSizeInput = document.createElement("input");
    this.brushSizeInput.className = "rms-ic-range";
    this.brushSizeInput.type = "range";
    this.brushSizeInput.min = "2";
    this.brushSizeInput.max = "300";
    this.brushSizeInput.step = "1";
    this.brushSizeValue = document.createElement("span");
    this.brushSizeValue.className = "rms-ic-tool-value";
    this.brushSoftnessInput = document.createElement("input");
    this.brushSoftnessInput.className = "rms-ic-range";
    this.brushSoftnessInput.type = "range";
    this.brushSoftnessInput.min = "0";
    this.brushSoftnessInput.max = "100";
    this.brushSoftnessInput.step = "1";
    this.brushSoftnessValue = document.createElement("span");
    this.brushSoftnessValue.className = "rms-ic-tool-value";
    this.brushOpacityInput = document.createElement("input");
    this.brushOpacityInput.className = "rms-ic-range";
    this.brushOpacityInput.type = "range";
    this.brushOpacityInput.min = "1";
    this.brushOpacityInput.max = "100";
    this.brushOpacityInput.step = "1";
    this.brushOpacityValue = document.createElement("span");
    this.brushOpacityValue.className = "rms-ic-tool-value";
    const brushSizeGroup = document.createElement("div");
    brushSizeGroup.className = "rms-ic-option-group rms-ic-brush-size-group";
    this.brushSizeLabel = this.label("Size");
    brushSizeGroup.append(this.brushSizeLabel, this.brushSizeInput, this.brushSizeValue);
    this.brushSoftnessGroup = document.createElement("div");
    this.brushSoftnessGroup.className = "rms-ic-option-group rms-ic-brush-softness-group";
    this.brushSoftnessHeading = document.createElement("span");
    this.brushSoftnessHeading.className = "rms-ic-soft-label";
    this.brushSoftnessLabel = this.label("Soft");
    this.brushSoftnessToggle = document.createElement("button");
    this.brushSoftnessToggle.type = "button";
    this.brushSoftnessToggle.className = "rms-ic-soft-lock";
    this.brushSoftnessHeading.append(this.brushSoftnessLabel, this.brushSoftnessToggle);
    this.brushSoftnessGroup.append(this.brushSoftnessHeading, this.brushSoftnessInput, this.brushSoftnessValue);
    const brushOpacityGroup = document.createElement("div");
    brushOpacityGroup.className = "rms-ic-option-group rms-ic-brush-opacity-group";
    this.brushOpacityLabel = this.label("Opacity");
    brushOpacityGroup.append(this.brushOpacityLabel, this.brushOpacityInput, this.brushOpacityValue);
    const brushColorGroup = document.createElement("div");
    brushColorGroup.className = "rms-ic-option-group rms-ic-color-group";
    brushColorGroup.append(this.brushColorInput, this.brushColorPicker);
    this.shapeRenderRow = document.createElement("div");
    this.shapeRenderRow.className = "rms-ic-shape-render-row is-hidden";
    this.shapeFillBtn = button("Fill", "fill", "rms-ic-mode-button");
    this.shapeOutlineBtn = button("Outline", "outline", "rms-ic-mode-button");
    this.textFontSelect = document.createElement("select");
    this.textFontSelect.className = "rms-ic-select rms-ic-text-font-select";
    for (const [label, value] of this.textFontFamilies) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      this.textFontSelect.appendChild(option);
    }
    this.textOpenFontsBtn = button("Open Folder", "folder", "rms-ic-text-font-folder");
    this.shapeFillBtn.addEventListener("click", () => {
      if (this.shapeSettingsType() === "gradient") this.setGradientFade("transparent");
      else if (this.isBrushSettingsMode()) this.setBrushShape("round");
      else this.setShapeRenderMode("fill");
    });
    this.shapeOutlineBtn.addEventListener("click", () => {
      if (this.shapeSettingsType() === "gradient") this.setGradientFade("color");
      else if (this.isBrushSettingsMode()) this.setBrushShape("square");
      else this.setShapeRenderMode("outline");
    });
    this.textFontSelect.addEventListener("change", () => {
      if (!this.isTextSettingsMode()) return;
      this.textSettings.fontFamily = this.textFontSelect.value;
      this.invalidateTextPreview();
      const layer = this.activeLayer();
      if (layer?.textLayer) {
        this.recolorTextLayer(layer, layer.textLayer.color, { fontFamily: this.textSettings.fontFamily, preserveBounds: false }).catch(() => {});
      }
    });
    this.textFontSelect.addEventListener("wheel", (event) => {
      if (!this.isTextSettingsMode() || !event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      const direction = Math.sign(event.deltaY);
      const nextIndex = clamp(this.textFontSelect.selectedIndex + direction, 0, this.textFontSelect.options.length - 1);
      if (nextIndex === this.textFontSelect.selectedIndex) return;
      this.textFontSelect.selectedIndex = nextIndex;
      this.textFontSelect.dispatchEvent(new Event("change"));
    }, { passive: false });
    this.textFontSelect.addEventListener("pointerdown", () => this.loadCustomTextFonts());
    this.textOpenFontsBtn.addEventListener("click", () => this.openTextFontsFolder());
    this.loadCustomTextFonts();
    this.shapeRenderRow.append(this.shapeFillBtn, this.shapeOutlineBtn);
    this.brushToolLabel = this.label("Settings");
    this.brushHeader = document.createElement("div");
    this.brushHeader.className = "rms-ic-brush-header";
    this.brushHeader.append(this.brushToolLabel, this.bgInput);
    this.brushControls.append(this.brushHeader, this.shapeRenderRow, brushSizeGroup, this.brushSoftnessGroup, brushOpacityGroup, brushColorGroup);
    if (this.embedded) {
      this.brushControls.classList.add("rms-ic-brush-card");
      this.brushControls.classList.remove("is-hidden");
    }
    this.updateBrushControls();

    this.textControls = document.createElement("div");
    this.textControls.className = "rms-ic-tool-options is-hidden";
    this.textColorInput = document.createElement("input");
    this.textColorInput.className = "rms-ic-color";
    this.textColorInput.type = "color";
    this.textColorInput.value = this.textSettings.color;
    this.textSizeInput = document.createElement("input");
    this.textSizeInput.className = "rms-ic-input";
    this.textSizeInput.type = "number";
    this.textSizeInput.min = "8";
    this.textSizeInput.max = "600";
    this.textSizeInput.step = "1";
    this.textSizeInput.value = String(this.textSettings.size);
    this.textSizeInput.style.width = "64px";
    this.textToolLabel = this.label("Text");
    this.textSizeLabel = this.label("Size");
    this.textControls.append(this.textToolLabel, this.textColorInput, this.textSizeLabel, this.textSizeInput);

    this.widthLabel = this.label("W");
    this.heightLabel = this.label("H");
    this.backgroundLabel = this.label("BG");
    const secondaryItems = this.embedded
      ? []
      : [
        this.clearBtn,
        this.widthLabel,
        this.widthInput,
        this.heightLabel,
        this.heightInput,
        this.separator(),
        this.backgroundLabel,
        this.bgInput,
        this.adjustSizeBtn,
        this.bgToggle,
        this.separator(),
        this.resetDeformBtn,
        this.bgModelLabel,
        this.bgModelSelect,
        this.removeBgBtn,
        this.separator(),
        this.eraserControls,
        this.brushControls,
        this.textControls,
        this.smartControls,
    ];
    this.secondary.append(...secondaryItems);

    this.selectTool = button("Select", "cursor", "is-active");
    this.moveTool = button("Move", "move");
    this.maskTool = button("Eraser", "erase");
    this.deformTool = button("Deform", "deform");
    this.deformRow = toolRow(this.deformTool);
    this.deformRow.classList.add("rms-ic-deform-row");
    this.cropTool = button("Crop In", "crop");
    this.textTool = button("Text", "text");
    this.rectangleTool = this.embedded ? button("Rectangle", "rectangle") : null;
    this.lineTool = this.embedded ? button("Line", "line") : null;
    this.cropOutTool = this.embedded ? button("Crop", "crop") : null;
    this.cropOutResetBtn = this.embedded ? button("Reset Crop Out", "reset", "rms-ic-crop-out-reset") : null;
    this.cropOutControl = this.embedded ? document.createElement("div") : null;
    if (this.cropOutControl) {
      this.cropOutControl.className = "rms-ic-crop-out-control";
      this.cropOutControl.append(this.cropOutTool, this.cropOutResetBtn);
    }
    this.brushTool = button("Brush", "brush");
    if (this.embedded) this.brushTool.classList.add("rms-ic-brush-main");
    this.smartSelectTool = button("Smart Select", "samSelect");
    for (const [tool, shortcut] of [
      [this.selectTool, "A"],
      [this.moveTool, "W"],
      [this.deformTool, "D"],
      [this.textTool, "T"],
      [this.brushTool, "B"],
      [this.snapBtn, "S"],
      [this.fitBtn, "Z"],
      [this.undoBtn, "Ctrl/Cmd+Z"],
      [this.redoBtn, "Ctrl/Cmd+Y"],
      [this.duplicateBtn, "Ctrl/Cmd+J"],
      [this.deleteBtn, "Delete"],
    ]) {
      tool.dataset.shortcut = shortcut;
    }
    if (this.embedded) {
      this.selectMoveRow = toolRow(this.selectTool, this.moveTool);
      this.frameRow = toolRow(this.frameTool);
      this.frameRow.append(this.gradientTool);
      this.adjustSizeRow = toolRow(this.adjustSizeBtn);
      this.cropTextRow = toolRow(this.cropTool, this.cropOutControl);
      this.shapeRow = toolRow(this.rectangleTool, this.lineTool);
      this.smartBgRow = toolRow(this.smartSelectTool, this.removeBgBtn);
      this.mirrorRow = toolRow(this.mirrorHBtn, this.mirrorVBtn);
      this.eyedropperTool = button("Pipette", "eyedropper");
      this.eyedropperTool.setAttribute("aria-label", "Pipette");
      this.textRow = toolRow(this.textTool, this.eyedropperTool);
      this.brushSnapRow = toolRow(this.brushTool, this.snapBtn);
      this.toolbar1.append(
        this.selectMoveRow,
        this.frameRow,
        this.adjustSizeRow,
        this.deformRow,
        this.cropTextRow,
        this.shapeRow,
        this.smartBgRow,
        this.smartControls,
        this.mirrorRow,
        this.textRow,
        this.brushSnapRow,
      );
    } else {
      this.toolbar1.append(
      this.selectTool,
        this.moveTool,
        this.deformRow,
        this.cropTool,
        this.textTool,
        this.smartSelectTool,
        this.smartControls,
        this.brushTool,
      );
    }

    this.layerHeader = document.createElement("div");
    this.layerHeader.className = "rms-ic-layer-header";
    this.layerHeader.innerHTML = `<span>Layers</span><span>Top</span>`;
    [this.layersLabel, this.topLabel] = this.layerHeader.querySelectorAll("span");
    if (this.embedded) this.topLabel?.remove();
    this.layerControls = document.createElement("div");
    this.layerControls.className = "rms-ic-layer-controls";
    const blendRow = document.createElement("div");
    blendRow.className = "rms-ic-property-row";
    this.blendLabel = this.label("Blend");
    blendRow.append(this.blendLabel, this.blendSelect);
    const opacityRow = document.createElement("div");
    opacityRow.className = "rms-ic-property-row";
    this.layerOpacityLabel = this.label("Opacity");
    opacityRow.append(this.layerOpacityLabel, this.opacityInput);
    const blurRow = document.createElement("div");
    blurRow.className = "rms-ic-property-row";
    this.layerBlurLabel = this.label("Blur");
    blurRow.append(this.layerBlurLabel, this.blurInput);
    this.layerControls.append(blendRow, opacityRow, blurRow);
    // Reuse visible labels so accessible names follow tool changes and locale
    // updates (Size/Angle, Soft/Spread, Opacity/Outline) without duplicate text.
    for (const [input, label] of [
      [this.brushSizeInput, this.brushSizeLabel],
      [this.brushSoftnessInput, this.brushSoftnessLabel],
      [this.brushOpacityInput, this.brushOpacityLabel],
      [this.opacityInput, this.layerOpacityLabel],
      [this.blurInput, this.layerBlurLabel],
      [this.blendSelect, this.blendLabel],
    ]) {
      label.id ||= `rms-ic-label-${Math.random().toString(36).slice(2)}`;
      input.setAttribute("aria-labelledby", label.id);
    }
    this.layerStack = document.createElement("div");
    this.layerStack.className = "rms-ic-layer-stack";
    this.layerAddEmptyBtn = button("Empty Layer", "layerAdd");
    this.layerAddEmptyBtn.dataset.shortcut = "N";
    this.layerOutputMaskBtn = button("Context Mask", "contextMask");
    this.layerClearOutputMaskBtn = button("Clear context mask", "clearContextMask");
    this.layerPropertiesBtn = this.embedded ? button("Properties", "properties") : null;
    this.layerPropertiesBtn?.setAttribute("aria-expanded", "false");
    this.layerQuickRow = document.createElement("div");
    this.layerQuickRow.className = "rms-ic-layer-quick-row";
    this.layerQuickRow.append(this.layerAddEmptyBtn, this.layerOutputMaskBtn, this.layerClearOutputMaskBtn);
    this.layerCreateMaskBtn = button("Create mask", "maskAdd");
    this.layerDeleteMaskBtn = button("Del mask", "maskDelete");
    this.layerMaskRow = document.createElement("div");
    this.layerMaskRow.className = "rms-ic-layer-mask-row";
    this.layerMaskRow.append(this.layerCreateMaskBtn, this.layerDeleteMaskBtn);
    this.layerUpBtn = button("Up", "up");
    this.layerDownBtn = button("Down", "down");
    this.layerMoveRow = document.createElement("div");
    this.layerMoveRow.className = "rms-ic-layer-move-row";
    this.layerMoveRow.append(this.layerUpBtn, this.layerDownBtn);
    this.layerFolderDuplicateRow = toolRow(this.openDiskFolderBtn, this.duplicateBtn);
    this.layerFolderDuplicateRow.classList.add("rms-ic-layer-folder-duplicate-row");
    this.layerSaveRow = toolRow(this.saveDiskBtn);
    this.layerSaveRow.classList.add("rms-ic-layer-save-row");
    this.layerDiskPanel = document.createElement("div");
    this.layerDiskPanel.className = "rms-ic-layer-disk-panel";
    this.layerDiskPanel.append(this.layerFolderDuplicateRow, this.layerSaveRow);
    if (this.embedded) {
      // Match Room 3D's compact tab strip and reparent the live controls so
      // their existing listeners and disabled states remain the single source
      // of truth. Only Properties owns a collapsible page.
      this.layerActionBar = document.createElement("div");
      this.layerActionBar.className = "rms-ic-layer-action-bar";
      this.layerActionBar.setAttribute("role", "toolbar");
      this.layerActionBar.setAttribute("aria-label", "Layer actions");
      this.layerActionBar.append(
        this.layerAddEmptyBtn,
        this.layerOutputMaskBtn,
        this.layerClearOutputMaskBtn,
        this.layerPropertiesBtn,
        this.saveDiskBtn,
        this.openDiskFolderBtn,
        this.duplicateBtn,
      );
      this.toolbar2.append(
        this.brushControls,
        this.layerHeader,
        this.layerActionBar,
        this.layerControls,
        this.layerStack,
      );
      // Both sidebars must be real siblings of the viewport. Styling alone
      // cannot turn a toolbar nested in the viewport into a separate panel.
      this.root.querySelector(".rms-ic-work-area")?.append(this.toolbar1, this.toolbar2);
      this.applyEmbeddedLayoutGuards();
    } else {
      this.toolbar2.append(
        this.layerHeader,
        this.layerControls,
        this.layerQuickRow,
        this.layerStack,
        this.layerMoveRow,
        this.layerDiskPanel,
      );
    }
    mountComposeStudio(this);
    if (this.studio) setButtonIcon(this.layerOutputMaskBtn, "broom");
    this.setCanvasSize(this.docW, this.docH, false);
    this.applyLanguage();
    this.updateBrushControls();
    this.updateSmartControls();
    this.updateCropOutControls();
    this.setStatus("Ready");
  }

  separator() {
    const sep = document.createElement("div");
    sep.className = "rms-ic-separator";
    return sep;
  }

  label(text) {
    const label = document.createElement("span");
    label.className = "rms-ic-label";
    label.textContent = text;
    return label;
  }

  applyEmbeddedLayoutGuards() {
    if (!this.embedded || this.studio) return;
    const panelWidth = "var(--rms-ic-side-panel-width, 300px)";
    const toolPanelWidth = "var(--rms-ic-tool-panel-width, 46px)";
    const workArea = this.root.querySelector(".rms-ic-work-area");
    if (workArea) {
      Object.assign(workArea.style, {
        display: "flex",
        alignItems: "stretch",
        gap: "0px",
        minWidth: "0",
        padding: "0",
        background: "var(--one-card)",
      });
    }
    if (this.viewport) {
      Object.assign(this.viewport.style, {
        flex: "1 1 auto",
        minWidth: "0",
        margin: "0",
        borderRadius: "0px",
        overflow: "hidden",
      });
    }
    if (this.toolbar1) {
      Object.assign(this.toolbar1.style, {
        position: "relative",
        inset: "auto",
        top: "auto",
        right: "auto",
        bottom: "auto",
        left: "auto",
        order: "-1",
        flex: `0 0 ${toolPanelWidth}`,
        width: toolPanelWidth,
        minWidth: toolPanelWidth,
        maxWidth: toolPanelWidth,
        maxHeight: "none",
        padding: "6px",
        border: "0",
        borderRadius: "0px",
        background: "var(--one-col)",
        boxShadow: "none",
        overflowX: "hidden",
        overflowY: "auto",
      });
    }
    if (this.toolbar2) {
      Object.assign(this.toolbar2.style, {
        position: "relative",
        inset: "auto",
        marginLeft: "var(--rms-ic-layout-gap, 8px)",
        flex: `0 0 ${panelWidth}`,
        width: panelWidth,
        minWidth: panelWidth,
        maxWidth: panelWidth,
        maxHeight: "none",
        padding: "12px",
        border: "0",
        borderRadius: "0px",
        background: "var(--one-card)",
        boxShadow: "none",
        overflowX: "hidden",
        overflowY: "auto",
      });
    }
  }

  t(key) {
    return COMPOSITOR_I18N[this.uiLang]?.[key] || COMPOSITOR_I18N.en[key] || key;
  }

  setButtonLabel(element, text) {
    if (!element) return;
    const span = element.querySelector("span");
    if (span) span.textContent = text;
    else element.textContent = text;
    if (element.dataset.csLabelled) element.removeAttribute('title');
    else element.title = element.dataset.shortcut ? `${text} (${element.dataset.shortcut})` : text;
    element.setAttribute("aria-label", text);
  }

  toggleLayerProperties(forceOpen = null) {
    if (!this.layerPropertiesBtn || !this.layerControls) return;
    const open = forceOpen === null
      ? !this.layerControls.classList.contains("is-open")
      : !!forceOpen;
    this.layerControls.classList.toggle("is-open", open);
    this.layerPropertiesBtn.classList.toggle("is-active", open);
    this.layerPropertiesBtn.setAttribute("aria-expanded", String(open));
  }

  setLanguage(language) {
    this.uiLang = language === "ru" ? "ru" : "en";
    this.applyLanguage();
    this.updateBrushControls();
    this.updateMaskOnlyButton();
    this.updateLayerStack();
    this.bottomSummary();
  }

  applyLanguage() {
    if (!this.root) return;
    if (this.editorTitle) this.editorTitle.textContent = this.t("title");
    if (this.cropOutputLabel) this.cropOutputLabel.textContent = this.t("cropProcessing");
    if (this.cropOutputSelect) {
      const originalOption = this.cropOutputSelect.querySelector('option[value="original"]');
      if (originalOption) originalOption.textContent = this.t("original");
      this.cropOutputSelect.value = this.cropOutputSize;
    }
    if (this.languageLabel) this.languageLabel.textContent = this.t("interface");
    this.langEnBtn?.classList.toggle("is-active", this.uiLang === "en");
    this.langRuBtn?.classList.toggle("is-active", this.uiLang === "ru");
    this.setButtonLabel(this.saveBtn, this.t("save"));
    this.setButtonLabel(this.maskOnlyBtn, this.t("saveOnlyMask"));
    this.setButtonLabel(this.visibleMaskBtn, this.t("saveVisibleMask"));
    const buttons = [
      [this.addBtn, "addImage"],
      [this.removeBgBtn, "removeBg"],
      [this.snapBtn, "snap"],
      [this.mirrorHBtn, "mirrorH"],
      [this.mirrorVBtn, "mirrorV"],
      [this.duplicateBtn, "duplicate"],
      [this.deleteBtn, "delete"],
      [this.clearBtn, "clear"],
      [this.saveDiskBtn, "saveToDisk"],
      [this.openDiskFolderBtn, "openSaveFolder"],
      [this.layerPropertiesBtn, "properties"],
      [this.adjustSizeBtn, "adjustToSize"],
      [this.undoBtn, "undo"],
      [this.redoBtn, "redo"],
      [this.fitBtn, "fit"],
      [this.resetDeformBtn, "resetDeform"],
      [this.selectTool, "select"],
      [this.moveTool, "move"],
      [this.maskTool, "eraser"],
      [this.frameTool, "frame"],
      [this.gradientTool, "gradient"],
      [this.deformTool, "deform"],
      [this.cropTool, "cropIn"],
      [this.cropOutTool, "cropOut"],
      [this.rectangleTool, "rectangle"],
      [this.lineTool, "line"],
      [this.shapeFillBtn, "fill"],
      [this.shapeOutlineBtn, "outline"],
      [this.textTool, "text"],
      [this.brushTool, "brush"],
      [this.layerAddEmptyBtn, "emptyLayer"],
      [this.layerOutputMaskBtn, "contextMask"],
      [this.layerClearOutputMaskBtn, "clearContextMask"],
      [this.layerCreateMaskBtn, "createMask"],
      [this.layerDeleteMaskBtn, "deleteMask"],
      [this.layerUpBtn, "up"],
      [this.layerDownBtn, "down"],
      [this.smartSelectTool, "smartSelect"],
      [this.smartClearBtn, "clearPoints"],
      [this.smartSelectionBtn, "createMask"],
    ];
    for (const [element, key] of buttons) {
      const shortcut = this.embedded && this.galleryMode === "compose"
        ? { contextMask: "K", clearContextMask: "C" }[key] : null;
      this.setButtonLabel(element, this.t(key) + (shortcut ? ` (${shortcut})` : ""));
      if (shortcut) element?.setAttribute("aria-keyshortcuts", shortcut);
    }
    if (this.studio) {
      this.setButtonLabel(this.cropTool, "Crop");
      this.setButtonLabel(this.cropOutTool, this.uiLang === "ru" ? "Кадрирование" : "Framing");
      this.setButtonLabel(this.cropOutResetBtn, this.uiLang === "ru" ? "Сбросить кадрирование" : "Reset framing");
      if (!this.studio) setButtonIcon(this.cropOutTool, "corners-out");
      setButtonIcon(this.deformTool, "polygon");
    }
    this.eraserEraseBtn.textContent = this.t("erase");
    this.eraserRestoreBtn.textContent = this.t("restore");
    const labels = [
      [this.eraserSizeLabel, "size"],
      [this.eraserSoftnessLabel, "soft"],
      [this.eraserOpacityLabel, "opacity"],
      [this.eraserToolLabel, "eraser"],
      [this.brushSizeLabel, "size"],
      [this.brushSoftnessLabel, "soft"],
      [this.brushOpacityLabel, "opacity"],
      [this.brushToolLabel, "brush"],
      [this.textToolLabel, "text"],
      [this.textSizeLabel, "size"],
      [this.widthLabel, "width"],
      [this.heightLabel, "height"],
      [this.backgroundLabel, "background"],
      [this.bgModelLabel, "bgModel"],
      [this.layersLabel, "layers"],
      [this.topLabel, "top"],
      [this.blendLabel, "blend"],
      [this.layerOpacityLabel, "opacity"],
      [this.layerBlurLabel, "blur"],
      [this.smartModelLabel, "segmentationModel"],
    ];
    for (const [element, key] of labels) {
      if (element) element.textContent = this.t(key);
    }
    if (this.operationOverlay?.classList.contains("is-visible")) {
      this.operationOverlay.textContent = this.smartBusy
        ? this.t("segmentingObject")
        : this.t("removingBackground");
    }
    this.updateMaskStatusBadge();
  }

  numberInput(value, width = 60) {
    const input = document.createElement("input");
    input.className = "rms-ic-input";
    input.type = "number";
    input.min = "16";
    input.max = "8192";
    input.step = "1";
    input.value = value;
    input.style.width = `${width}px`;
    return input;
  }

  updateMaskOnlyButton() {
    this.maskOnlyBtn?.classList.toggle("is-active", !!this.saveOnlyMask);
    this.visibleMaskBtn?.classList.toggle("is-active", !!this.saveVisibleMask);
    if (this.maskOnlyBtn) {
      this.maskOnlyBtn.title = this.saveOnlyMask
        ? (this.uiLang === "ru"
          ? "В выход mask будет сохранена только маска объекта; объектные слои скрываются из выхода image."
          : "Only the object mask will be saved to the mask output; object layers are hidden from image output.")
        : (this.uiLang === "ru"
          ? "Сохранить обычное составное изображение и маску объекта."
          : "Save normal composited image and object mask.");
    }
    if (this.visibleMaskBtn) {
      this.visibleMaskBtn.title = this.saveVisibleMask
        ? (this.uiLang === "ru"
          ? "В image сохраняется видимая композиция с реальными цветами слоёв; маска остаётся в отдельном выходе mask."
          : "The image output keeps the visible composition with real layer colors; the mask remains on the separate mask output.")
        : (this.uiLang === "ru"
          ? "Сохранить реальные объектные слои в выходе image."
          : "Save the actual object layers in the image output.");
    }
  }

  attachEvents() {
    this.langEnBtn.addEventListener("click", () => this.setLanguage("en"));
    this.langRuBtn.addEventListener("click", () => this.setLanguage("ru"));
    this.layoutToggleBtn?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const nextFullscreen = !this.layoutFullscreen;
      this.setLayoutFullscreen(nextFullscreen);
      try { this.opts.onLayoutToggle?.(nextFullscreen); }
      catch (error) { console.warn("[RMS Compositor] layout toggle failed:", error); }
    });
    this.cropOutputSelect.addEventListener("change", () => {
      const value = String(this.cropOutputSelect.value || "original");
      this.cropOutputSize = CROP_OUTPUT_SIZE_OPTIONS.includes(value) ? value : "original";
      this.cropOutputSelect.value = this.cropOutputSize;
      this.pushHistory();
    });
    this.saveBtn.addEventListener("click", () => this.saveAndClose());
    this.maskOnlyBtn.addEventListener("click", () => {
      this.saveOnlyMask = !this.saveOnlyMask;
      this.saveVisibleMask = !this.saveOnlyMask;
      this.updateMaskOnlyButton();
      this.pushHistory();
      this.setStatus(this.saveOnlyMask ? "Save only mask enabled" : "Save only mask disabled");
    });
    this.addBtn.addEventListener("click", () => this.fileInput.click());
    this.fileInput.addEventListener("change", async () => {
      const files = Array.from(this.fileInput.files || []);
      this.fileInput.value = "";
      for (const file of files) await this.addImageFile(file);
    });
    this.smartInput.addEventListener("change", async () => {
      const file = this.smartInput.files?.[0] || null;
      const layerId = this.pendingSmartReplaceLayerId;
      const shapeReplace = this.pendingShapeReplace;
      this.pendingSmartReplaceLayerId = null;
      this.pendingShapeReplace = null;
      this.smartInput.value = "";
      if (file && shapeReplace) await this.trackOperation(this.replaceRectangleFill(shapeReplace.layerId, shapeReplace.index, file));
      else if (file && layerId) await this.trackOperation(this.replaceLayerImage(layerId, file));
    });
    this.removeBgBtn.addEventListener("click", () => this.trackOperation(this.removeBackground()));
    this.bgModelSelect.addEventListener("change", () => {
      this.bgModel = this.bgModelSelect.value || "";
      this.commitState();
    });
    this.snapBtn.addEventListener("click", () => this.toggleSnap());
    this.mirrorHBtn.addEventListener("click", () => this.mirrorActive("x"));
    this.mirrorVBtn.addEventListener("click", () => this.mirrorActive("y"));
    this.duplicateBtn.addEventListener("click", () => this.trackOperation(this.duplicateActive()));
    // The button in the layer panel deletes the layer, always. Delete on the
    // keyboard still erases a selected area first, which is the familiar
    // editor behaviour — but a trash button that sometimes empties a
    // selection instead of removing the layer just looks broken.
    this.deleteBtn.addEventListener("click", () => this.deleteActive());
    this.clearBtn.addEventListener("click", () => this.clearCanvas());
    this.saveDiskBtn.addEventListener("click", () => this.saveDocumentToDisk());
    this.openDiskFolderBtn.addEventListener("click", () => this.openDiskSaveFolder());
    this.adjustSizeBtn.addEventListener("click", () => this.adjustActiveLayerToCanvas());
    this.undoBtn.addEventListener("click", () => this.undo());
    this.redoBtn.addEventListener("click", () => this.redo());
    this.fitBtn.addEventListener("click", () => this.fit());
    this.selectTool.addEventListener("click", () => this.setTool("select"));
    this.frameTool.addEventListener("click", () => this.setTool("frame"));
    this.lassoTool.addEventListener("click", () => this.setTool("lasso"));
    this.gradientTool.addEventListener("click", () => this.setTool("gradient"));
    this.moveTool.addEventListener("click", () => this.setTool("move"));
    this.maskTool.addEventListener("click", () => this.setTool("eraser"));
    this.deformTool.addEventListener("click", () => this.setTool("deform"));
    this.cropTool.addEventListener("click", () => this.setTool("crop"));
    this.cropOutTool?.addEventListener("click", () => this.toggleCropOut());
    this.cropOutResetBtn?.addEventListener("click", () => this.resetCropOut());
    this.textTool.addEventListener("click", () => this.setTool("text"));
    this.eyedropperTool?.addEventListener("click", () => this.toggleEyedropper());
    this.rectangleTool?.addEventListener("click", () => this.setTool("rectangle"));
    this.lineTool?.addEventListener("click", () => this.setTool("line"));
    this.brushTool.addEventListener("click", () => this.setTool("brush"));
    this.smartSelectTool.addEventListener("click", () => this.setTool("smart"));
    this.smartModelSelect.addEventListener("change", () => {
      this.segmentationModel = this.smartModelSelect.value || "";
      this.clearSmartSelection(false);
      this.updateSmartControls();
    });
    this.smartClearBtn.addEventListener("click", () => this.clearSmartSelection(true));
    this.smartCreateBtn.addEventListener("click", () => this.trackOperation(this.createSmartSelectionLayer()));
    this.smartSelectionBtn.addEventListener("click", () => this.trackOperation(this.createSmartSelectionMaskLayer()));
    this.resetDeformBtn.addEventListener("click", () => this.resetActiveDeform());
    this.eraserSizeInput.addEventListener("input", () => this.updateEraserSetting("size", Number(this.eraserSizeInput.value)));
    this.eraserSoftnessInput.addEventListener("input", () => this.updateEraserSetting("softness", Number(this.eraserSoftnessInput.value)));
    this.eraserOpacityInput.addEventListener("input", () => this.updateEraserSetting("opacity", Number(this.eraserOpacityInput.value) / 100));
    this.eraserEraseBtn.addEventListener("click", () => this.setEraserMode("erase"));
    this.eraserRestoreBtn.addEventListener("click", () => this.setEraserMode("restore"));
    this.brushColorInput.addEventListener("input", () => this.updateBrushSetting("color", this.brushColorInput.value));
    this.brushHueInput.addEventListener("input", () => {
      const hsv = this.hexToHsv(this.activePaletteColor());
      const saturation = hsv.s > 0.001 ? hsv.s : 1;
      const value = hsv.v > 0.001 ? hsv.v : 1;
      this.updateBrushSetting("color", this.hsvToHex(Number(this.brushHueInput.value) || 0, saturation, value));
    });
    const updateSvFromEvent = (event) => {
      const rect = this.brushColorSv.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const hsv = this.hexToHsv(this.activePaletteColor());
      const s = clamp((event.clientX - rect.left - this.brushColorSv.clientLeft) / this.brushColorSv.clientWidth, 0, 1);
      const v = clamp(1 - ((event.clientY - rect.top - this.brushColorSv.clientTop) / this.brushColorSv.clientHeight), 0, 1);
      this.updateBrushSetting("color", this.hsvToHex(hsv.h, s, v));
    };
    this.brushColorSv.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.brushColorSv.setPointerCapture(event.pointerId);
      updateSvFromEvent(event);
    });
    this.brushColorSv.addEventListener("pointermove", (event) => {
      if (!(event.buttons & 1)) return;
      updateSvFromEvent(event);
    });
    this.brushRgbInputs.forEach((input, index) => {
      input.addEventListener("input", () => {
        const rgb = this.hexToRgb(this.activePaletteColor());
        const next = [rgb.r, rgb.g, rgb.b];
        next[index] = clamp(Math.round(Number(input.value) || 0), 0, 255);
        this.updateBrushSetting("color", this.rgbToHex(next[0], next[1], next[2]));
      });
    });
    this.brushSizeInput.addEventListener("input", () => this.updateBrushSetting("size", Number(this.brushSizeInput.value)));
    this.brushSoftnessInput.addEventListener("input", () => this.updateBrushSetting("softness", Number(this.brushSoftnessInput.value)));
    this.brushSoftnessToggle.addEventListener("click", () => this.setBrushSoftnessEnabled(!this.brushSoftnessEnabled));
    this.brushOpacityInput.addEventListener("input", () => this.updateBrushSetting("opacity", Number(this.brushOpacityInput.value) / 100));
    const commitSettingsAppearance = () => {
      const brushLayer = this.activeBrushSettingsLayer();
      if (brushLayer) {
        if (brushLayer.brushSettingsDirty) {
          brushLayer.brushSettingsDirty = false;
          this.finalizePaintStroke(brushLayer);
        } else {
          this.pushHistory();
        }
      } else if (this.shapeSettingsType() && this.activeShapeItemFor()?.layer) {
        this.pushHistory();
      }
    };
    this.brushSizeInput.addEventListener("change", commitSettingsAppearance);
    this.brushSoftnessInput.addEventListener("change", commitSettingsAppearance);
    this.brushOpacityInput.addEventListener("change", commitSettingsAppearance);
    this.textColorInput.addEventListener("input", () => this.updateBrushSetting("color", this.textColorInput.value));
    this.textSizeInput.addEventListener("change", () => {
      this.textSettings.size = clamp(Math.round(Number(this.textSizeInput.value) || 96), 8, 600);
      this.textSizeInput.value = String(this.textSettings.size);
      this.invalidateTextPreview();
    });
    this.layerUpBtn.addEventListener("click", () => this.moveLayer(1));
    this.layerDownBtn.addEventListener("click", () => this.moveLayer(-1));
    this.layerAddEmptyBtn.addEventListener("click", () => this.trackOperation(this.createEmptyLayer()));
    this.layerOutputMaskBtn.addEventListener("click", () => this.toggleOutputMaskEdit());
    this.layerClearOutputMaskBtn.addEventListener("click", () => {
      if (!this.outputMaskEditMode) return;
      this.clearOutputMask().catch(error => this.setStatus(String(error.message || error)));
    });
    this.layerPropertiesBtn?.addEventListener("click", () => this.toggleLayerProperties());
    this.layerCreateMaskBtn.addEventListener("click", () => this.createActiveLayerMask());
    this.layerDeleteMaskBtn.addEventListener("click", () => this.deleteActiveLayerMask());
    this.layerStack.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target?.closest?.(".rms-ic-layer-row,.rms-ic-layer-action,.rms-ic-mask-boundary")) return;
      event.stopPropagation();
      this.startLayerMarquee(event);
    }, true);
    this.widthInput.addEventListener("change", () => this.resizeFromInputs());
    this.heightInput.addEventListener("change", () => this.resizeFromInputs());
    this.bgInput.addEventListener("input", () => {

      // For a gradient this field is the colour its ramp runs into.
      if (this.setGradientEndColor(this.bgInput.value)) return;
      if (this.isTextSettingsMode()) {
        this.textSettings.outlineColor = this.bgInput.value;
        const layer = this.activeLayer();
        if (layer?.textLayer) {
          this.recolorTextLayer(layer, layer.textLayer.color, { outlineColor: this.textSettings.outlineColor }).catch(() => {});
        }
        return;
      }
      this.background = this.bgInput.value;
      this.draw();
      this.pushHistory();
    });
    this.bgToggle.addEventListener("click", () => {
      this.backgroundEnabled = !this.backgroundEnabled;
      this.bgToggle.classList.toggle("is-active", this.backgroundEnabled);
      this.draw();
      this.pushHistory();
    });
    this.opacityInput.addEventListener("input", () => {
      const layer = this.activeLayer();
      if (!layer) return;
      layer.opacity = Number(this.opacityInput.value) / 100;
      this.draw();
      this.updateLayerStack();
    });
    this.opacityInput.addEventListener("change", () => this.pushHistory());
    this.blurInput.addEventListener("input", () => {
      const layer = this.activeLayer();
      if (!layer) return;
      layer.blur = Number(this.blurInput.value) || 0;
      this.draw();
      this.updateLayerStack();
    });
    this.blurInput.addEventListener("change", () => this.pushHistory());
    this.blendSelect.addEventListener("change", () => {
      const layer = this.activeLayer();
      if (!layer) return;
      layer.blendMode = this.blendSelect.value;
      this.draw();
      this.updateLayerStack();
      this.pushHistory();
    });
    this.blendSelect.addEventListener("wheel", (event) => {
      if (this.blendSelect.disabled || !event.deltaY || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const nextIndex = clamp(this.blendSelect.selectedIndex + Math.sign(event.deltaY), 0, this.blendSelect.options.length - 1);
      if (nextIndex === this.blendSelect.selectedIndex) return;
      this.blendSelect.selectedIndex = nextIndex;
      this.blendSelect.dispatchEvent(new Event("change"));
    }, { passive: false });
    this.selCanvas.addEventListener("pointerdown", (e) => this.pointerDown(e));
    this.selCanvas.addEventListener("dblclick", (e) => this.onCanvasDoubleClick(e));
    this.viewport.addEventListener("pointerdown", (e) => this.viewportPointerDown(e));
    this.selCanvas.addEventListener("auxclick", (e) => {
      if (e.button === 1) e.preventDefault();
    });
    this.selCanvas.addEventListener("contextmenu", (e) => {
      if (e.ctrlKey || this.drag?.type === "palette-adjust" || this.outputMaskEditMode || this.tool === "smart" || this.tool === "brush" || this.tool === "eraser" || this.isEditingLayerMask(this.activeLayer())) {
        e.preventDefault();
      }
    });
    this.selCanvas.addEventListener("pointerleave", () => {
      this.setHoveredLayer(null);
      if (this.tool === "text" && !this.inlineTextEdit) {
        this.textPreviewPoint = null;
        this.drawSelection();
      }
      if (!this.outputMaskEditMode && this.tool !== "eraser" && this.tool !== "brush" && !this.isEditingLayerMask(this.activeLayer())) return;
      this.brushCursor = null;
      this.drawSelection();
    });
    this.windowPointerMoveHandler = (event) => this.pointerMove(event);
    this.windowPointerUpHandler = (event) => this.pointerUp(event);
    window.addEventListener("pointermove", this.windowPointerMoveHandler);
    window.addEventListener("pointerup", this.windowPointerUpHandler);
    this.rawBrushPointerHandler = (event) => this.moveBrushPointer(event);
    if ("onpointerrawupdate" in window) window.addEventListener("pointerrawupdate", this.rawBrushPointerHandler, {passive:true});
    this.selectionPointerCancel = () => {
      if (["frame", "lasso", "frame-move"].includes(this.drag?.type)) { this.drag = null; this.drawSelection(); }
      else if (["brush", "eraser", "layer-mask", "output-mask"].includes(this.drag?.type)) this.pointerUp();
    };
    window.addEventListener("pointercancel", this.selectionPointerCancel);
    this.pointerLockChangeHandler = () => {
      // A request can finish after a very short click has already ended. Never
      // leave the host application with a stale pointer lock in that race.
      if (document.pointerLockElement === this.selCanvas && this.drag?.type !== "palette-adjust") {
        document.exitPointerLock?.();
      }
    };
    document.addEventListener("pointerlockchange", this.pointerLockChangeHandler);
    this.selCanvas.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.viewport.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.viewportDropDepth = 0;
    const stopViewportDrop = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const hasImageDrop = (event) => Array.from(event.dataTransfer?.items || [])
      .some((item) => item.kind === "file" && item.type.startsWith("image/"))
      || Array.from(event.dataTransfer?.types || []).some((type) => (
        type === "Files"
        || type === COMFY_ASSET_MIME
        || type === "text/uri-list"
        || type === "text/html"
        || type === "text/plain"
      ));
    const composeDropZones = createComposeDropZones(this.viewport, () => this.contextBoundaryEnabled);
    this.viewport.addEventListener("dragenter", (event) => {
      if (!hasImageDrop(event)) return;
      stopViewportDrop(event);
      composeDropZones.update(event);
      this.viewportDropDepth++;
      this.viewport.classList.add("is-drop-target");
    });
    this.viewport.addEventListener("dragover", (event) => {
      if (!hasImageDrop(event)) return;
      stopViewportDrop(event);
      event.dataTransfer.dropEffect = "copy";
      composeDropZones.update(event);
    });
    this.viewport.addEventListener("dragleave", (event) => {
      if (!hasImageDrop(event)) return;
      stopViewportDrop(event);
      this.viewportDropDepth = Math.max(0, this.viewportDropDepth - 1);
      if (this.viewportDropDepth === 0) { this.viewport.classList.remove("is-drop-target"); composeDropZones.clear(); }
    });
    const importImageDrop = async (event, role) => {
      stopViewportDrop(event);
      composeDropZones.clear();
      const drop = snapshotImageDrop(event.dataTransfer);
      const lifecycleVersion = this.lifecycleVersion;
      this.viewportDropDepth = 0;
      this.viewport.classList.remove("is-drop-target");
      this.viewport.classList.add("is-drop-busy");
      try {
        const files = await resolveDroppedImageFiles(drop, { signal: this.dropAbortController.signal });
        if (!this.isAlive(lifecycleVersion)) return;
        for (const file of files) {
          const added = await this.addImageFile(file, { lifecycleVersion, asContext: role === "context", asReference: role === "reference" });
          if (!added || !this.isAlive(lifecycleVersion)) break;
        }
      } catch (err) {
        if (err?.name !== "AbortError" && this.isAlive(lifecycleVersion)) {
          console.warn("[RMS Compositor] editor asset drop failed:", err);
        }
      } finally {
        if (this.isAlive(lifecycleVersion)) this.viewport.classList.remove("is-drop-busy");
      }
    };
    this.viewport.addEventListener("drop", event => importImageDrop(event, composeDropZones.role(event)));
    const externalImageDrop = event => !this.dragLayerId
      && !Array.from(event.dataTransfer?.types || []).includes("application/x-rms-layer-id") && hasImageDrop(event);
    this.layerStack.addEventListener("dragover", event => {
      if (!externalImageDrop(event)) return;
      stopViewportDrop(event);
      event.dataTransfer.dropEffect = "copy";
    }, true);
    this.layerStack.addEventListener("drop", event => {
      if (!externalImageDrop(event)) return;
      const row = event.target.closest(".rms-ic-layer-row");
      const side = event.target.closest("[data-context-side]")?.dataset.contextSide;
      const index = this.layers.findIndex(layer => layer.id === row?.dataset.layerId);
      const context = side === "context" || (index >= 0 && index < this.currentMaskBoundary());
      void importImageDrop(event, this.contextBoundaryEnabled ? (context ? "context" : "reference") : null);
    }, true);
    this.keyHandler = (e) => this.onKey(e);
    window.addEventListener("keydown", this.keyHandler, { capture: true });
    this.resizeObserver = new ResizeObserver(() => this.fit(false));
    this.resizeObserver.observe(this.viewport);
  }

  isAlive(lifecycleVersion = this.lifecycleVersion) {
    return !this.closed && this.lifecycleVersion === lifecycleVersion;
  }

  async loadBgModels() {
    if (!this.bgModelSelect) return;
    try {
      const res = await api.fetchApi("/multinode_compositor/bg_models");
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "model list failed");
      this.bgModels = Array.isArray(data.models) ? data.models : [];
      const available = new Set(this.bgModels.map((item) => item.name));
      if (!available.has(this.bgModel)) {
        this.bgModel = available.has(data.default) ? data.default : (this.bgModels[0]?.name || "");
      }
      this.bgModelSelect.replaceChildren();
      for (const model of this.bgModels) {
        const option = document.createElement("option");
        option.value = model.name;
        option.textContent = model.label || model.name;
        this.bgModelSelect.appendChild(option);
      }
      this.bgModelSelect.value = this.bgModel;
      this.bgModelSelect.disabled = this.bgModels.length === 0;
      this.removeBgBtn.disabled = this.bgModels.length === 0;
    } catch (err) {
      this.bgModels = [];
      this.bgModel = "";
      this.bgModelSelect.replaceChildren();
      this.bgModelSelect.disabled = true;
      this.removeBgBtn.disabled = true;
      this.setStatus(`RMBG model list failed: ${err.message}`);
    }
  }

  async loadSegmentationModels() {
    this.setStatus("Loading segmentation models");
    try {
      const res = await api.fetchApi("/multinode_compositor/segment_models");
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "model list failed");
      this.segmentationModels = Array.isArray(data.models) ? data.models : [];
      const available = new Set(this.segmentationModels.map((item) => item.name));
      if (!available.has(this.segmentationModel)) {
        this.segmentationModel = this.segmentationModels[0]?.name || "";
      }
      this.smartModelSelect.replaceChildren();
      for (const model of this.segmentationModels) {
        const option = document.createElement("option");
        option.value = model.name;
        option.textContent = model.label || model.name;
        this.smartModelSelect.appendChild(option);
      }
      this.smartModelSelect.value = this.segmentationModel;
      this.setStatus(this.segmentationModels.length ? "Ready" : "No compatible SAM models found");
    } catch (err) {
      this.segmentationModels = [];
      this.segmentationModel = "";
      this.smartModelSelect.replaceChildren();
      this.setStatus(`SAM model list failed: ${err.message}`);
    }
    this.updateSmartControls();
  }

  updateSmartControls() {
    if (!this.smartModelSelect) return;
    const active = this.activeLayer();
    const hasLayer = !!active && !active.missingImage;
    const hasModel = !!this.segmentationModel;
    const hasResult = this.smartSelection.layerId === active?.id
      && !!this.smartSelection.foregroundDataURL;
    this.smartModelSelect.disabled = this.smartBusy || this.segmentationModels.length === 0;
    const applySamActionState = (button, disabled) => {
      button.disabled = disabled;
      // These are ordinary toolbar buttons, never active-mode controls.
      // Let the shared toolbar styles render their disabled state so the SAM
      // actions stay visually consistent with every other tool button.
      button.classList.remove("is-active", "is-accent");
    };
    applySamActionState(
      this.smartClearBtn,
      this.smartBusy || (!this.smartSelection.positive.length && !this.smartSelection.negative.length),
    );
    this.smartCreateBtn.disabled = this.smartBusy || !hasLayer || !hasModel || !hasResult;
    applySamActionState(
      this.smartSelectionBtn,
      this.smartBusy || !hasLayer || !hasModel || !hasResult,
    );
    this.smartSelectTool.disabled = this.smartBusy || !hasModel;
    if (this.studio) this.positionSmartControls();
  }

  positionSmartControls(view) {
    if (!this.studio) return;
    const selection = this.smartSelection;
    const layer = this.activeLayer();
    const bounds = selection.bounds;
    const visible = this.tool === "smart" && layer?.id === selection.layerId && !!bounds;
    this.smartControls.classList.toggle("is-hidden", !visible);
    if (!visible) return;
    view ||= this.selectionOverlayView();
    const points = [
      [bounds.x, bounds.y], [bounds.x + bounds.width, bounds.y],
      [bounds.x + bounds.width, bounds.y + bounds.height], [bounds.x, bounds.y + bounds.height],
    ].map(([x, y]) => this.layerLocalToCanvas(layer, x, y));
    if (points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      this.smartControls.classList.add("is-hidden");
      return;
    }
    const width = this.viewport.clientWidth, height = this.viewport.clientHeight;
    const scaleX = view.width / Math.max(1, width), scaleY = view.height / Math.max(1, height);
    if (!scaleX || !scaleY) { this.smartControls.classList.add("is-hidden"); return; }
    const xs = points.map(point => (view.originX + point.x * view.scale) / scaleX);
    const ys = points.map(point => (view.originY + point.y * view.scale) / scaleY);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    if (right < 0 || left > width || bottom < 0 || top > height) {
      this.smartControls.classList.add("is-hidden");
      return;
    }
    const barWidth = this.smartControls.offsetWidth, barHeight = this.smartControls.offsetHeight;
    const margin = 8, gap = 10;
    const x = Math.max(margin + barWidth / 2, Math.min(width - margin - barWidth / 2, (left + right) / 2));
    const preferredY = bottom + gap + barHeight <= height - margin ? bottom + gap : top - gap - barHeight;
    const y = Math.max(margin, Math.min(height - margin - barHeight, preferredY));
    this.smartControls.style.setProperty("--sam-left", `${x}px`);
    this.smartControls.style.setProperty("--sam-top", `${y}px`);
  }

  clearSmartSelection(showStatus = false) {
    this.smartRequestVersion++;
    this.smartSelection = {
      layerId: null,
      positive: [],
      negative: [],
      foregroundDataURL: "",
      foregroundImg: null,
      tintCanvas: null,
      bounds: null,
    };
    this.smartBusy = false;
    this.setOperationOverlay(false);
    this.updateSmartControls();
    this.drawSelection();
    if (showStatus) this.setStatus("SAM selection cleared");
  }

  /** Same colour, alpha replaced — accepts #rgb, #rrggbb and rgb()/rgba(). */
  colorWithAlpha(color, alpha) {
    const value = String(color || "").trim();
    const hex = value.replace("#", "");
    if (/^[0-9a-f]{3}$/i.test(hex)) {
      const [r, g, b] = hex.split("").map((part) => parseInt(part + part, 16));
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    const parts = value.match(/-?\d+(\.\d+)?/g);
    if (parts && parts.length >= 3) return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
    return `rgba(0, 0, 0, ${alpha})`;
  }

  /**
   * Draw a rectangle of gradient on a layer of its own, the way Rectangle
   * draws a shape. The drag does double duty: its corners are the rectangle
   * and its direction is the gradient's axis, so a sideways drag gives a
   * sideways ramp and a diagonal one gives a diagonal ramp.
   */
  /** Where the gradient's axis crosses a box, for a given angle.
   *
   * The axis used to be the drag's diagonal, so the band always ran corner to
   * corner. It now spans the shape's own bounds along `angle`: 0 puts the
   * colour on the left and the fade on the right, 180 mirrors it, and anything
   * between is a rotation the settings panel dials in after the fact.
   */
  gradientAxis(bounds, angle) {
    const radians = (Number(angle) || 0) * Math.PI / 180;
    const dx = Math.cos(radians);
    const dy = Math.sin(radians);
    // Half the box's extent along the axis, so the ramp always covers it fully.
    const reach = (Math.abs(dx) * bounds.width + Math.abs(dy) * bounds.height) / 2;
    // `boundsFromPoints` gives the centre directly; there is no x/y on it.
    const cx = bounds.cx;
    const cy = bounds.cy;
    return { x0: cx - dx * reach, y0: cy - dy * reach, x1: cx + dx * reach, y1: cy + dy * reach };
  }

  /** Eight stable directions shared by creation and the Angle control. */
  snapGradientAngle(angle) {
    const normalized = ((Number(angle) || 0) % 360 + 360) % 360;
    return (Math.round(normalized / 45) * 45) % 360;
  }

  /** The side where the box starts is the coloured side of a new gradient.
   *
   * A box is normally dragged diagonally between opposite corners; treating
   * that diagonal as the ramp angle would make an ordinary left-to-right box
   * unexpectedly produce a 45-degree gradient. Creation therefore only reads
   * which horizontal side the drag started on. Angle can then be rotated in
   * deliberate 45-degree steps from the settings panel.
   */
  gradientAngleFromDrag(start, end) {
    const dx = (Number(end?.x) || 0) - (Number(start?.x) || 0);
    const dy = (Number(end?.y) || 0) - (Number(start?.y) || 0);
    if (Math.hypot(dx, dy) < 0.001) return 0;
    if (Math.abs(dx) >= 0.001) return dx > 0 ? 0 : 180;
    return dy > 0 ? 90 : 270;
  }

  /** The ramp a gradient shape is filled with, across its own bounds. */
  shapeGradientFill(ctx, shape) {
    const bounds = this.boundsFromPoints(shape.points);
    const axis = this.gradientAxis(bounds, shape.angle);
    const fill = ctx.createLinearGradient(axis.x0, axis.y0, axis.x1, axis.y1);
    const color = shape.color || "#ffffff";
    // Two ends: fade out, or run into a second colour. Fading keeps the hue and
    // only drops alpha — a bare `transparent` would travel through transparent
    // black and dirty every light colour on the way out.
    const far = shape.fade === "color" ? (shape.color2 || "#000000") : this.colorWithAlpha(color, 0);
    const stop = clamp((Number(shape.spread) || 100) / 100, 0.02, 1);
    fill.addColorStop(0, color);
    if (stop < 1) fill.addColorStop(stop, far);
    fill.addColorStop(1, far);
    return fill;
  }

  /** Replace, add to, or subtract from the selected area with a rectangle. */
  applyLasso(points, mode = "replace") {
    if (points.length < 3) return;
    const canvas = document.createElement("canvas");
    canvas.width = this.docW; canvas.height = this.docH;
    const ctx = canvas.getContext("2d");
    if (mode !== "replace" && this.documentSelection.maskCanvas) ctx.drawImage(this.documentSelection.maskCanvas, 0, 0);
    ctx.globalCompositeOperation = mode === "subtract" ? "destination-out" : "source-over";
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.closePath(); ctx.fill("evenodd");
    this.commitDocumentSelection(canvas, "Area selected");
  }

  applyFrameRect(rect, mode = "replace") {
    const r = this.normalizedRect(rect);
    const width = Math.round(r.w);
    const height = Math.round(r.h);
    if (width < 1 || height < 1) {
      // A click with no drag clears, the way clicking outside a marquee does.
      if (mode === "replace" && this.hasDocumentSelection()) this.clearDocumentSelection(true);
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = this.docW;
    canvas.height = this.docH;
    const ctx = canvas.getContext("2d");
    const existing = this.documentSelection.maskCanvas;
    if (mode !== "replace" && existing) ctx.drawImage(existing, 0, 0);
    ctx.globalCompositeOperation = mode === "subtract" ? "destination-out" : "source-over";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(Math.round(r.x), Math.round(r.y), width, height);
    ctx.globalCompositeOperation = "source-over";
    const status = mode === "subtract" ? "Area subtracted" : (mode === "add" ? "Area added" : "Area selected");
    this.commitDocumentSelection(canvas, status);
  }

  /** Slide the selected area without changing its shape. */
  moveDocumentSelection(dx, dy, base) {
    if (!base || (!Math.round(dx) && !Math.round(dy))) return;
    const canvas = document.createElement("canvas");
    canvas.width = this.docW;
    canvas.height = this.docH;
    canvas.getContext("2d").drawImage(base, Math.round(dx), Math.round(dy));
    this.commitDocumentSelection(canvas, null);
  }

  commitDocumentSelection(maskCanvas, status) {
    if (this.selectionMaskIsEmpty(maskCanvas)) {
      this.clearDocumentSelection(true);
      return;
    }
    this.documentSelection = {
      maskCanvas,
      edgeCanvas: this.buildSelectionEdge(maskCanvas),
    };
    this.drawSelection();
    if (status) this.setStatus(status);
  }

  selectionMaskIsEmpty(maskCanvas) {
    if (!maskCanvas) return true;
    try {
      const ctx = maskCanvas.getContext("2d", { willReadFrequently: true });
      const { data } = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
      for (let index = 3; index < data.length; index += 4) {
        if (data[index] > 8) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  pointInDocumentSelection(point) {
    const mask = this.documentSelection.maskCanvas;
    if (!mask || !point) return false;
    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return false;
    try {
      const ctx = mask.getContext("2d", { willReadFrequently: true });
      return ctx.getImageData(x, y, 1, 1).data[3] > 8;
    } catch {
      return false;
    }
  }

  /**
   * The selected area expressed in one layer's own pixels, so a stroke or a
   * copy can be clipped to it. Deformed layers are left unclipped: their
   * perspective mapping is not an affine inverse and the honest answer is
   * "no clip" rather than a wrong one.
   */
  layerSelectionClip(layer) {
    const mask = this.documentSelection.maskCanvas;
    if (!mask || !layer || this.layerHasDeform(layer)) return null;
    const width = Math.max(1, Math.round(layer.naturalWidth));
    const height = Math.max(1, Math.round(layer.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    // Inverse of drawLayer's transform: document space -> layer pixels.
    ctx.translate(width / 2, height / 2);
    ctx.scale(1 / (layer.scaleX || 1), 1 / (layer.scaleY || 1));
    ctx.rotate(-(layer.rotation || 0) * Math.PI / 180);
    ctx.translate(-layer.cx, -layer.cy);
    ctx.drawImage(mask, 0, 0);
    return canvas;
  }

  hasDocumentSelection() {
    return !!this.documentSelection.maskCanvas;
  }

  clearDocumentSelection(showStatus = false) {
    this.documentSelection = {
      maskCanvas: null,
      edgeCanvas: null,
    };
    this.drawSelection();
    if (showStatus) this.setStatus("Selection cleared");
  }

  isViewportPanGesture(event) {
    return (event.button === 1 || (event.buttons & 4)) && !event.altKey;
  }

  beginViewportPan(event) {
    event.preventDefault();
    event.stopPropagation();
    this.setHoveredLayer(null);
    this.drag = {
      type: "pan",
      startClientX: event.clientX,
      startClientY: event.clientY,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      startPanX: this.panX,
      startPanY: this.panY,
      resumeBrushPreview: ["brush", "eraser"].includes(this.tool),
    };
    this.brushCursor = null;
    this.selCanvas.style.cursor = "grabbing";
    this.drawSelection();
  }

  viewportPointerDown(event) {
    if (this.isViewportPanGesture(event)) {
      this.beginViewportPan(event);
      return;
    }
    if (event.button !== 0) return;
    if (event.target?.closest?.(".rms-ic-toolbar-1,.rms-ic-toolbar-2,.rms-ic-tool-button,.rms-ic-chip,.rms-ic-input,.rms-ic-select,.rms-ic-range,.rms-ic-color")) return;
    // Not "did this land on the canvas element" any more: the overlay reaches
    // past the viewport, so containment would swallow every click in it and
    // this reset would never run again. The boundary is the one the tools use.
    if (this.pointIsOnOverlayContent(this.canvasPoint(event))) return;
    // Empty viewport is still useful workspace while painting: it carries the
    // visible brush preview and navigation, but it must neither paint nor kick
    // the user back to Select merely because LMB landed outside the document.
    if (this.outputMaskEditMode || ["brush", "eraser"].includes(this.tool)) {
      event.preventDefault();
      event.stopPropagation();
      if (this.embedded) this.selectLayer(null);
      return;
    }
    this.setHoveredLayer(null);
    this.setTool("select");
    this.clearSmartSelection(false);
    this.clearDocumentSelection(false);
    this.drag = null;
    this.brushCursor = null;
    this.selectLayer(null);
    this.setStatus("Ready");
  }

  updateCanvasCursor() {
    if (!this.selCanvas) return;
    if (this.eyedropperActive) {
      this.selCanvas.style.cursor = this.studio ? COMPOSE_EYEDROPPER_CURSOR : EYEDROPPER_CURSOR;
      return;
    }
    this.selCanvas.style.cursor = (this.tool === "eraser" || this.tool === "brush")
      ? "none"
      : (this.tool === "text"
        ? "text"
        : ((this.tool === "frame" || this.tool === "lasso" || this.tool === "crop" || this.tool === "cropOut" || this.tool === "smart" || this.tool === "rectangle" || this.tool === "line" || this.tool === "gradient") ? "crosshair" : "default"));
  }

  setEyedropper(active) {
    this.eyedropperActive = !!active;
    if (this.eyedropperActive) this.setHoveredLayer(null);
    this.eyedropperTool?.classList.toggle("is-active", this.eyedropperActive);
    this.updateCanvasCursor();
  }

  toggleEyedropper() {
    this.setEyedropper(!this.eyedropperActive);
    this.brushCursor = null;
    this.drawSelection();
    if (!this.eyedropperActive) this.setStatus("Eyedropper cancelled");
  }

  pickCanvasColor(point) {
    const x = clamp(Math.floor(point.x), 0, this.canvas.width - 1);
    const y = clamp(Math.floor(point.y), 0, this.canvas.height - 1);
    const pixel = this.ctx.getImageData(x, y, 1, 1).data;
    if (!pixel[3]) {
      this.setStatus("No visible color at cursor");
      return;
    }
    const color = this.rgbToHex(pixel[0], pixel[1], pixel[2]);
    this.updateBrushSetting("color", color);
    this.setEyedropper(false);
    this.setStatus(`Color picked ${color.toUpperCase()}`);
  }

  setTool(tool) {
    if (tool === "deform" && (!this.activeLayer() || this.activeLayer().missingImage || this.activeLayer().locked)) {
      this.setStatus("Select an unlocked layer before using Deform");
      return;
    }
    if (tool === "mask") tool = "eraser";
    if (this.studio && ["crop", "cropOut"].includes(tool)) {
      this.outputMaskEditMode = false;
      this.maskEditLayerId = null;
      this.layerOutputMaskBtn?.classList.remove("is-active");
      this.updateLayerSelectionUI();
    }
    this.setEyedropper(false);
    this.snapGuides = null;
    if (this.tool === "brush" && tool !== "brush") this.lastBrushPoint = null;
    // Shape geometry lives in the transparent layer source as well as in the
    // editable points metadata.  Commit both before hiding the editor, so a
    // tool switch (including Escape) can never reveal the older uploaded PNG.
    if (this.isShapeTool(this.tool) && this.tool !== tool) {
      const shape = this.activeShapeLayer(this.tool);
      if (shape) this.commitShapeLayer(shape).catch(() => {});
      this.shapeDraft = null;
      this.shapePreviewPoint = null;
    }
    if (this.tool === "cropOut" && tool !== "cropOut" && this.cropOutEditing) {
      this.cancelCanvasCrop();
    }
    this.tool = tool;
    if (tool !== "text") this.textPreviewPoint = null;
    if (!["select", "move"].includes(tool)) this.setHoveredLayer(null);
    this.selectTool.classList.toggle("is-active", tool === "select");
    this.frameTool?.classList.toggle("is-active", tool === "frame");
    this.lassoTool?.classList.toggle("is-active", tool === "lasso");
    this.gradientTool?.classList.toggle("is-active", tool === "gradient");
    this.moveTool.classList.toggle("is-active", tool === "move");
    this.maskTool.classList.toggle("is-active", tool === "eraser");
    this.deformTool.classList.toggle("is-active", tool === "deform");
    this.cropTool.classList.toggle("is-active", tool === "crop");
    this.cropOutTool?.classList.toggle("is-active", tool === "cropOut");
    this.textTool.classList.toggle("is-active", tool === "text");
    this.rectangleTool?.classList.toggle("is-active", tool === "rectangle");
    this.lineTool?.classList.toggle("is-active", tool === "line");
    this.brushTool.classList.toggle("is-active", tool === "brush");
    this.smartSelectTool.classList.toggle("is-active", tool === "smart");
    this.eraserControls?.classList.toggle("is-hidden", tool !== "eraser");
    this.brushControls?.classList.toggle("is-hidden", !this.embedded && tool !== "brush");
    this.textControls?.classList.toggle("is-hidden", tool !== "text");
    this.smartControls?.classList.toggle("is-hidden", tool !== "smart");
    this.updateCanvasCursor();
    if (tool !== "eraser" && tool !== "brush") {
      this.brushPreviewKind = null;
      clearTimeout(this.brushPreviewTimer);
      this.brushPreviewTimer = null;
      this.brushCursor = null;
    }
    if (tool !== "cropOut") this.cropRect = null;
    if (!this.isShapeTool(tool)) {
      this.shapeDraft = null;
      this.shapePreviewPoint = null;
    }
    if (this.isShapeTool(tool)) {
      const shape = this.activeShapeItemFor(this.activeLayer(), null, tool);
      if (shape?.shape?.color) this.shapeSettings.color = shape.shape.color;
      if (shape?.shape?.renderMode) this.shapeSettings.renderMode = shape.shape.renderMode;
    }
    if (tool === "deform") {
      const layer = this.activeLayer();
      if (layer && !layer.missingImage) {
        this.ensurePerspective(layer);
      } else {
        this.setStatus("Select a layer before using Deform");
      }
      this.updateActiveControls();
    }
    this.updateEraserControls();
    this.updateBrushControls();
    this.updateCropOutControls();
    this.drawSelection();
    this.setStatus(
      tool === "eraser" ? this.eraserStatus()
      : tool === "brush" ? this.brushStatus()
      : tool === "move" ? "Drag a layer or its handles to move and scale"
      : tool === "deform" ? "Drag corner points to deform"
      : tool === "crop" ? "Drag a Crop rectangle, then press Enter or Apply crop"
      : tool === "cropOut" ? "Drag a frame; Enter to apply, Esc to cancel"
      : tool === "rectangle" ? "Drag to draw a filled rectangle"
      : tool === "line" ? "Click points; double-click or Enter to finish an open line"
      : tool === "text" ? "Move to preview text; click to type"
      : tool === "smart" ? "Click the object. Right-click excludes an area"
      : "Ready"
    );
    this.updateSmartControls();
  }

  exitCropToSelect() {
    // Escape must be able to leave either crop mode even when a range input
    // still owns focus or a pointer drag has not delivered its final pointerup.
    // Do not let that stale drag commit a crop after Select has been restored.
    if (this.drag?.type === "cropOut" || this.drag?.type === "cropOut-adjust" || this.drag?.type === "crop") {
      this.drag = null;
    }

    if (this.tool === "cropOut") this.cancelCanvasCrop();
    else this.cropRect = null;

    // The clicked Crop button keeps browser focus after Escape. Its native
    // focus ring is otherwise rendered as a thin white inner border even
    // though Crop is no longer active.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && this.root.contains(focused)) focused.blur();
    this.setTool("select");
  }

  toggleSnap() {
    this.snapEnabled = !this.snapEnabled;
    if (!this.snapEnabled) this.snapGuides = null;
    this.snapBtn?.classList.toggle("is-active", this.snapEnabled);
    this.drawSelection();
    this.setStatus(this.snapEnabled ? "Snap enabled" : "Snap disabled");
  }

  setEraserMode(mode) {
    this.eraser.mode = mode === "restore" ? "restore" : "erase";
    this.updateEraserControls();
    this.drawSelection();
    this.setStatus(this.eraserStatus());
  }

  updateEraserSetting(name, value) {
    if (name === "size") this.eraser.size = clamp(Math.round(value || 96), 4, 360);
    if (name === "softness") this.eraser.softness = clamp(Math.round(value || 0), 0, 100);
    if (name === "opacity") this.eraser.opacity = clamp(value || 0.01, 0.01, 1);
    this.updateEraserControls();
    this.drawSelection();
    if (this.tool === "eraser") this.setStatus(this.eraserStatus());
  }

  updateEraserControls() {
    if (!this.eraserSizeInput) return;
    this.eraserSizeInput.value = String(this.eraser.size);
    this.eraserSoftnessInput.value = String(this.eraser.softness);
    this.eraserOpacityInput.value = String(Math.round(this.eraser.opacity * 100));
    this.eraserSizeValue.textContent = `${this.eraser.size}px`;
    const softPx = Math.round((this.eraser.size / 2) * (this.eraser.softness / 100));
    this.eraserSoftnessValue.textContent = `${this.eraser.softness}%/${softPx}px`;
    this.eraserOpacityValue.textContent = `${Math.round(this.eraser.opacity * 100)}%`;
    this.eraserEraseBtn.classList.toggle("is-active", this.eraser.mode === "erase");
    this.eraserRestoreBtn.classList.toggle("is-active", this.eraser.mode === "restore");
    const hasLayer = !!this.activeLayer() && !this.activeLayer().missingImage;
    for (const el of [this.eraserSizeInput, this.eraserSoftnessInput, this.eraserOpacityInput, this.eraserEraseBtn, this.eraserRestoreBtn]) {
      if (el) el.disabled = !hasLayer;
    }
  }

  isShapeTool(tool = this.tool) {
    // Gradient is a shape like any other: it is a quad whose corners are
    // editable points. Only its fill differs.
    return tool === "rectangle" || tool === "line" || tool === "gradient";
  }

  activePaletteColor() {
    const textLayer = this.activeLayer()?.textLayer;
    if (this.isTextSettingsMode()) return textLayer?.color || this.textSettings.color;
    const shapeType = this.shapeSettingsType();
    if (shapeType) return this.activeShapeItemFor(this.activeLayer(), null, shapeType)?.shape?.color || this.shapeSettings.color;
    if (this.tool === "brush") return this.brush.color;
    return this.activeLayer()?.brushColor || this.brush.color;
  }

  beginPaletteAdjustment(event) {
    const paletteDisabled = !!this.brushHueInput?.disabled
      || this.brushColorSv?.classList.contains("is-disabled");
    if (paletteDisabled) {
      this.setStatus("Color palette is unavailable for the current tool");
      return;
    }
    const hsv = this.hexToHsv(this.activePaletteColor());
    const svRect = this.brushColorSv.getBoundingClientRect();
    const hueRect = this.brushHueInput.getBoundingClientRect();
    const mode = event.button === 2 ? "sv" : "hue";
    const lockedBrushCursor = this.pointIsInsideDocument(this.brushCursor)
      ? { x: this.brushCursor.x, y: this.brushCursor.y }
      : (this.tool === "brush" ? this.canvasPoint(event) : null);
    this.drag = {
      type: "palette-adjust",
      mode,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      h: hsv.h,
      s: mode === "hue" && hsv.s <= 0.001 ? 1 : hsv.s,
      v: mode === "hue" && hsv.v <= 0.001 ? 1 : hsv.v,
      svWidth: Math.max(1, svRect.width || this.brushColorSv.clientWidth || 1),
      svHeight: Math.max(1, svRect.height || this.brushColorSv.clientHeight || 1),
      hueWidth: Math.max(1, hueRect.width || this.brushHueInput.clientWidth || 1),
      lockedBrushCursor,
    };
    if (lockedBrushCursor) {
      this.brushCursor = { ...lockedBrushCursor };
      this.brushPreviewKind = "brush";
    }
    this.updateScreenBrushCursor();
    this.selCanvas.style.cursor = lockedBrushCursor ? "none" : (mode === "sv" ? "crosshair" : "ew-resize");
    // Pointer Lock is the browser-native way to consume relative colour
    // movement without physically moving the pointer away from the brush. On
    // release Chromium restores it to this point, so the brush preview and the
    // real input position stay aligned. Client-coordinate deltas below remain
    // as a fallback for browsers that reject or do not expose this API.
    try {
      const lockRequest = this.selCanvas.requestPointerLock?.();
      lockRequest?.catch?.(() => {});
    } catch {}
  }

  updatePaletteAdjustment(event) {
    const drag = this.drag;
    if (drag?.type !== "palette-adjust") return;
    const pointerLocked = document.pointerLockElement === this.selCanvas;
    const dx = pointerLocked && Number.isFinite(event.movementX)
      ? event.movementX
      : event.clientX - drag.lastClientX;
    const dy = pointerLocked && Number.isFinite(event.movementY)
      ? event.movementY
      : event.clientY - drag.lastClientY;
    // Advance from the last accepted state, not from pointerdown. Once a
    // channel reaches an edge, excess travel is discarded immediately, so
    // reversing direction moves the visible picker without an invisible dead
    // zone outside its frame.
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    if (drag.mode === "sv") {
      drag.s = clamp(drag.s + dx / drag.svWidth, 0, 1);
      drag.v = clamp(drag.v - dy / drag.svHeight, 0, 1);
    } else {
      drag.h = clamp(drag.h + dx / drag.hueWidth * 360, 0, 360);
    }
    const nextColor = this.hsvToHex(drag.h, drag.s, drag.v);
    if (nextColor.toLowerCase() === this.activePaletteColor().toLowerCase()) return;
    this.updateBrushSetting("color", nextColor);
    this.setStatus(`Color ${nextColor.toUpperCase()}`);
  }

  isTextSettingsMode() {
    return this.tool === "text" || (!!this.activeLayer()?.textLayer && !["brush", "eraser", "rectangle", "line", "gradient"].includes(this.tool));
  }

  isBrushSettingsMode() {
    if (this.tool === "brush") return true;
    if (!["select", "move"].includes(this.tool)) return false;
    const layer = this.activeLayer();
    return !!(layer?.emptyPaintLayer || this.hasLayerBrushMask(layer));
  }

  activeBrushSettingsLayer() {
    const layer = this.activeLayer();
    return this.tool !== "brush" && this.isBrushSettingsMode() && layer?.emptyPaintLayer ? layer : null;
  }

  shapeSettingsType() {
    if (this.isShapeTool()) return this.tool;
    if (!["select", "move"].includes(this.tool)) return null;
    const type = this.activeShapeItemFor()?.shape?.type;
    return ["rectangle", "line", "gradient"].includes(type) ? type : null;
  }

  settingsToolIsActive() {
    return ["brush", "eraser", "text", "rectangle", "line"].includes(this.tool)
      || this.isTextSettingsMode()
      || this.isBrushSettingsMode()
      || !!this.shapeSettingsType();
  }

  settingsTitle() {
    if (this.tool === "text") return "Text Settings";
    if (this.tool === "gradient") return "Gradient Settings";
    if (this.tool === "brush") return "Brush Settings";
    if (this.tool === "rectangle") return "Rectangle Settings";
    if (this.tool === "line") return "Line Settings";
    const layer = this.activeLayer();
    if (layer?.textLayer) return "Text Settings";
    const shape = this.activeShapeItemFor(layer)?.shape;
    if (shape?.type === "gradient") return "Gradient Settings";
    if (shape?.type === "rectangle") return "Rectangle Settings";
    if (shape?.type === "line") return "Line Settings";
    if (!this.studio && this.isBrushSettingsMode()) return "Brush Settings";
    return "Settings";
  }

  activeShapeLayer(type = null) {
    const layer = this.activeLayer();
    return this.activeShapeItemFor(layer, null, type) ? layer : null;
  }

  shapeItems(layer) {
    const shapeLayer = layer?.shapeLayer;
    if (!shapeLayer) return [];
    return Array.isArray(shapeLayer.items) && shapeLayer.items.length
      ? shapeLayer.items
      : [shapeLayer];
  }

  shapeIsClosed(shape) {
    if (!shape) return false;
    if (shape.type === "rectangle" || shape.type === "gradient") return true;
    // Legacy Line objects were always closed polygons. New 2-point lines
    // explicitly persist `closed: false`.
    return shape.closed !== false && (shape.points || []).length >= 3;
  }

  activeShapeItemFor(layer = this.activeLayer(), itemIndex = null, type = null) {
    const items = this.shapeItems(layer);
    if (!items.length) return null;
    let index = Number.isInteger(itemIndex) ? itemIndex : null;
    if (index === null && this.activeShapeItem?.layerId === layer?.id) index = this.activeShapeItem.index;
    if (!Number.isInteger(index) || index < 0 || index >= items.length || (type && items[index]?.type !== type)) {
      index = -1;
      for (let candidate = items.length - 1; candidate >= 0; candidate--) {
        if (!type || items[candidate]?.type === type) {
          index = candidate;
          break;
        }
      }
    }
    const shape = items[index];
    return shape ? { layer, shape, index } : null;
  }

  selectShapeItem(layer, index) {
    const record = this.activeShapeItemFor(layer, index);
    if (!record) return null;
    this.activeId = layer.id;
    this.activeShapeItem = { layerId: layer.id, index: record.index };
    return record;
  }

  ensureShapeItems(layer) {
    if (!layer?.shapeLayer) return [];
    if (!Array.isArray(layer.shapeLayer.items) || !layer.shapeLayer.items.length) {
      const source = layer.shapeLayer;
      layer.shapeLayer.items = [{
        type: ["rectangle", "gradient"].includes(source.type) ? source.type : "line",
        angle: Number(source.angle) || 0,
        spread: clamp(Math.round(Number(source.spread) || 100), 2, 100),
        fade: source.fade === "color" ? "color" : "transparent",
        color2: source.color2 || "#000000",
        color: source.color || "#ffffff",
        renderMode: source.type === "gradient" ? "fill" : (source.renderMode === "outline" ? "outline" : "fill"),
        strokeWidth: clamp(Math.round(Number(source.strokeWidth) || this.brush.size || 1), 1, 600),
        closed: this.shapeIsClosed(source),
        points: (source.points || []).map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 })),
        replacementSrc: source.replacementSrc || "",
        replacementImg: source.replacementImg || null,
      }];
    }
    return layer.shapeLayer.items;
  }

  shapeLocalPoint(layer, x, y) {
    return this.toLayerLocalUnbounded(layer, x, y) || { x: 0, y: 0 };
  }

  shapeCanvasPoints(layer, itemIndex = null) {
    const record = this.activeShapeItemFor(layer, itemIndex);
    return (record?.shape?.points || [])
      .map((point) => this.layerLocalToCanvas(layer, point.x, point.y))
      .filter(Boolean);
  }

  shapeHandles(layer, itemIndex = null) {
    const record = this.activeShapeItemFor(layer, itemIndex);
    if (!record) return [];
    const { shape, index: selectedIndex } = record;
    const points = this.shapeCanvasPoints(layer, selectedIndex);
    const handles = points.map((point, index) => ({
      kind: "point",
      index,
      cursor: "move",
      x: point.x,
      y: point.y,
    }));
    const edgeCount = this.shapeIsClosed(shape) ? points.length : Math.max(0, points.length - 1);
    for (let index = 0; index < edgeCount; index++) {
      const next = (index + 1) % points.length;
      const a = points[index];
      const b = points[next];
      const isRectangle = shape.type === "rectangle";
      const key = isRectangle ? ["n", "e", "s", "w"][index] : "edge";
      handles.push({
        kind: isRectangle ? "rect-edge" : "edge",
        index,
        key,
        cursor: "move",
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      });
    }
    return handles;
  }

  pointInPolygon(point, points) {
    if (!Array.isArray(points) || points.length < 3) return false;
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i];
      const b = points[j];
      const hit = ((a.y > point.y) !== (b.y > point.y))
        && point.x < ((b.x - a.x) * (point.y - a.y)) / ((b.y - a.y) || 0.000001) + a.x;
      if (hit) inside = !inside;
    }
    return inside;
  }

  distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq <= 0.000001) return Math.hypot(point.x - a.x, point.y - a.y);
    const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq, 0, 1);
    return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
  }

  hitShapeArea(layer, x, y, itemIndex = null) {
    const record = this.activeShapeItemFor(layer, itemIndex);
    if (!record) return null;
    const { index } = record;
    const radius = Math.max(8, 11 / this.zoom);
    for (const handle of this.shapeHandles(layer, index)) {
      if (Math.hypot(handle.x - x, handle.y - y) <= radius) return { ...handle, shapeIndex: index };
    }
    if (this.hitShapeContent(layer, x, y, index)) return { kind: "move", cursor: "move", shapeIndex: index };
    return null;
  }

  hitShapeContent(layer, x, y, itemIndex = null) {
    const record = this.activeShapeItemFor(layer, itemIndex);
    if (!record) return false;
    const { shape } = record;
    const points = this.shapeCanvasPoints(layer, record.index);
    if (points.length < 2) return false;
    const closed = this.shapeIsClosed(shape);
    const filled = closed && shape.renderMode !== "outline";
    if (filled && this.pointInPolygon({ x, y }, points)) return true;

    const scale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1));
    const strokeRadius = filled ? 0 : Math.max(.5, Number(shape.strokeWidth) || 1) * scale / 2;
    const blurRadius = Math.max(0, Number(layer.blur) || 0) * 2;
    const hitRadius = strokeRadius + blurRadius + 3 / Math.max(this.zoom, .001);
    const edgeCount = closed ? points.length : points.length - 1;
    for (let index = 0; index < edgeCount; index++) {
      const next = (index + 1) % points.length;
      if (this.distanceToSegment({ x, y }, points[index], points[next]) <= hitRadius) return true;
    }
    return false;
  }

  constrainShapeDelta(dx, dy, shiftKey) {
    if (!shiftKey) return { x: dx, y: dy };
    return Math.abs(dx) >= Math.abs(dy) ? { x: dx, y: 0 } : { x: 0, y: dy };
  }

  constrainBrushPoint(drag, point, shiftKey) {
    if (!shiftKey) {
      drag.brushAxis = null;
      drag.brushAxisStart = null;
      return point;
    }
    if (!drag.brushAxisStart) {
      const last = drag.last || point;
      drag.brushAxisStart = { x: last.x, y: last.y };
    }
    const start = drag.brushAxisStart;
    if (!drag.brushAxis) {
      const dx = point.x - start.x;
      const dy = point.y - start.y;
      if (dx || dy) drag.brushAxis = Math.abs(dx) >= Math.abs(dy) ? "horizontal" : "vertical";
    }
    if (drag.brushAxis === "horizontal") return { x: point.x, y: start.y };
    if (drag.brushAxis === "vertical") return { x: start.x, y: point.y };
    return point;
  }

  drawReplacementTriangle(ctx, img, a, b, c, sourceA, sourceB, sourceC) {
    const denom = sourceA.x * (sourceB.y - sourceC.y)
      + sourceB.x * (sourceC.y - sourceA.y)
      + sourceC.x * (sourceA.y - sourceB.y);
    if (Math.abs(denom) < 0.000001) return;
    const coefficient = (target, source) => (
      target[0] * (source[1].y - source[2].y)
      + target[1] * (source[2].y - source[0].y)
      + target[2] * (source[0].y - source[1].y)
    ) / denom;
    const source = [sourceA, sourceB, sourceC];
    const dest = [a, b, c];
    const ax = coefficient(dest.map((p) => p.x), source);
    const ay = coefficient(dest.map((p) => p.y), source);
    const bx = (
      dest[0].x * (source[2].x - source[1].x)
      + dest[1].x * (source[0].x - source[2].x)
      + dest[2].x * (source[1].x - source[0].x)
    ) / denom;
    const by = (
      dest[0].y * (source[2].x - source[1].x)
      + dest[1].y * (source[0].x - source[2].x)
      + dest[2].y * (source[1].x - source[0].x)
    ) / denom;
    const cx = (
      dest[0].x * (source[1].x * source[2].y - source[2].x * source[1].y)
      + dest[1].x * (source[2].x * source[0].y - source[0].x * source[2].y)
      + dest[2].x * (source[0].x * source[1].y - source[1].x * source[0].y)
    ) / denom;
    const cy = (
      dest[0].y * (source[1].x * source[2].y - source[2].x * source[1].y)
      + dest[1].y * (source[2].x * source[0].y - source[0].x * source[2].y)
      + dest[2].y * (source[0].x * source[1].y - source[1].x * source[0].y)
    ) / denom;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(ax, ay, bx, by, cx, cy);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }

  drawShapeReplacement(ctx, shape) {
    const points = shape?.points || [];
    const img = shape?.replacementImg;
    if (!img || points.length !== 4) return false;
    const width = Math.max(1, img.naturalWidth || img.width || 1);
    const height = Math.max(1, img.naturalHeight || img.height || 1);
    this.drawReplacementTriangle(ctx, img, points[0], points[1], points[3],
      { x: 0, y: 0 }, { x: width, y: 0 }, { x: 0, y: height });
    this.drawReplacementTriangle(ctx, img, points[1], points[2], points[3],
      { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height });
    return true;
  }

  renderShapeCanvas(layer, target = "visual") {
    const shapes = this.shapeItems(layer).filter((shape) => Array.isArray(shape?.points) && shape.points.length >= 2);
    if (!shapes.length) return null;
    const isMask = target === "mask";
    const canvas = isMask
      ? (layer.shapeMaskCanvas || document.createElement("canvas"))
      : (layer.editCanvas || document.createElement("canvas"));
    canvas.width = Math.max(1, Math.round(layer.naturalWidth || this.docW));
    canvas.height = Math.max(1, Math.round(layer.naturalHeight || this.docH));
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const shape of shapes) {
      const closed = this.shapeIsClosed(shape);
      ctx.beginPath();
      ctx.moveTo(shape.points[0].x, shape.points[0].y);
      for (let index = 1; index < shape.points.length; index++) ctx.lineTo(shape.points[index].x, shape.points[index].y);
      if (closed) ctx.closePath();
      const renderMode = shape.renderMode === "outline" ? "outline" : "fill";
      const strokeWidth = clamp(Math.round(Number(shape.strokeWidth) || this.brush.size || 1), 1, 600);
      if (!isMask && shape.type === "rectangle" && this.drawShapeReplacement(ctx, shape)) continue;
      if (closed && (isMask || renderMode === "fill")) {

        // A gradient is a filled quad whose fill happens to be a ramp. The mask
        // stays solid: the model needs the whole area, not the fade.
        ctx.fillStyle = isMask || shape.type !== "gradient"
          ? (isMask ? "#ffffff" : (shape.color || "#ffffff"))
          : this.shapeGradientFill(ctx, shape);
        ctx.fill();
      } else {
        ctx.strokeStyle = isMask ? "#ffffff" : (shape.color || "#ffffff");
        ctx.lineWidth = strokeWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      }
    }
    if (isMask) {
      layer.shapeMaskCanvas = canvas;
      layer.shapeMaskCtx = ctx;
    }
    return canvas;
  }

  shapeRasterSignature(layer) {
    return JSON.stringify([layer.naturalWidth || this.docW, layer.naturalHeight || this.docH, this.serializeShapeLayer(layer)]);
  }

  renderShapeLayer(layer) {
    const canvas = this.renderShapeCanvas(layer, "visual");
    if (!canvas) return "";
    const ctx = canvas.getContext("2d");
    layer.editCanvas = canvas;
    layer.editCtx = ctx;
    layer.img = canvas;
    layer.dataURL = canvas.toDataURL("image/png");
    layer.imageSrc = layer.dataURL;
    // Shape properties redraw the same canvas object. The perspective crop
    // cache therefore cannot detect the new pixels by source identity alone.
    // Keep the committed quad and remap the freshly rendered object bounds
    // into it instead of falling back to the pre-Deform affine geometry.
    this.refreshDeformedSourceBounds(layer);
    return layer.dataURL;
  }

  queueShapeLayerUpload(layer) {
    const dataURL = this.layerCurrentDataURL(layer);
    if (!dataURL) return Promise.resolve();
    const signature = this.shapeRasterSignature(layer);
    const visualUpload = this.uploadLayer(layer, dataURL, { setBaseSrc: true });
    const uploadVersion = layer.uploadVersion;
    const maskCanvas = this.renderShapeCanvas(layer, "mask");
    const maskUpload = maskCanvas
      ? canvasToBlob(maskCanvas, "image/png")
        .then((blob) => this.uploadAuxBlob(blob, layer.id, "shape_mask"))
        .then((filename) => {
          layer.shapeMaskSrc = filename;
          return filename;
        })
      : Promise.resolve(null);
    layer.uploadPromise = Promise.all([visualUpload, maskUpload]).then(([filename, maskSrc]) => {
      if (layer.uploadVersion === uploadVersion && layer.src === filename && layer.shapeMaskSrc === maskSrc) {
        layer.savedShapeRaster = { signature, uploadVersion, src: filename, maskSrc };
      }
      return filename;
    });
    layer.baseUploadPromise = layer.uploadPromise;
    return this.trackOperation(layer.uploadPromise);
  }

  commitShapeLayer(layer, pushHistory = true) {
    const shapes = this.shapeItems(layer).filter((shape) => Array.isArray(shape?.points) && shape.points.length >= 2);
    if (!shapes.length) return Promise.resolve();
    // Coordinates deliberately remain unbounded. The render canvas clips the
    // visible fill to the document, while the selection overlay keeps handles
    // available outside it for positioning and later re-entry.
    for (const shape of shapes) {
      shape.points = shape.points.map((point) => ({
        x: Number.isFinite(Number(point.x)) ? Number(point.x) : 0,
        y: Number.isFinite(Number(point.y)) ? Number(point.y) : 0,
      }));
    }
    const dataURL = this.renderShapeLayer(layer);
    if (!dataURL) return Promise.resolve();
    layer.baseDataURL = dataURL;
    this.draw();
    return this.queueShapeLayerUpload(layer).then((filename) => {
      if (pushHistory) this.pushHistory();
      return filename;
    });
  }

  async createShapeLayer(type, canvasPoints, closed = type !== "line") {
    if (!Array.isArray(canvasPoints) || canvasPoints.length < 2) return;
    const canvas = document.createElement("canvas");
    canvas.width = this.docW;
    canvas.height = this.docH;
    const id = `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const layer = {
      id,
      name: type === "gradient" ? "Gradient" : (type === "rectangle" ? "Rectangle" : "Line"),
      src: "",
      imageSrc: "",
      dataURL: "",
      originalDataURL: "",
      baseDataURL: "",
      baseSrc: "",
      baseImg: canvas,
      baseCanvas: null,
      editCanvas: canvas,
      editCtx: canvas.getContext("2d"),
      imageObjectUrl: null,
      img: canvas,
      cx: this.docW / 2,
      cy: this.docH / 2,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: "Normal",
      isBackground: false,
      includeInMask: true,
      naturalWidth: this.docW,
      naturalHeight: this.docH,
      shapeLayer: {

        type,

        color: this.shapeSettings.color || "#ffffff",

        // A gradient is always a fill — an outlined ramp is not a thing — and
        // carries the two properties that make it editable afterwards.
        renderMode: type === "gradient" ? "fill" : (this.shapeSettings.renderMode === "fill" ? "fill" : "outline"),
        angle: type === "gradient" ? this.gradientAngleFromDrag(canvasPoints[0], canvasPoints[2]) : 0,
        spread: 100,
        fade: "transparent",
        color2: "#000000",
        strokeWidth: this.brush.size,
        closed,
        points: canvasPoints.map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 })),
      },
    };
    const dataURL = this.renderShapeLayer(layer);
    layer.originalDataURL = dataURL;
    layer.baseDataURL = dataURL;
    this.layers.push(layer);
    this.activeId = layer.id;
    this.selectedLayerIds = new Set([layer.id]);
    this.activeShapeItem = { layerId: layer.id, index: 0 };
    this.updateActiveControls();
    this.updateLayerStack();
    this.draw();
    layer.uploadPromise = this.queueShapeLayerUpload(layer);
    layer.baseUploadPromise = layer.uploadPromise;
    try {
      await layer.uploadPromise;
      this.pushHistory();
      this.setStatus(type === "gradient" ? "Gradient added" : (type === "rectangle" ? "Rectangle added" : "Closed line added"));
    } catch (err) {
      this.setStatus(`Shape upload failed: ${err.message}`);
    }
  }

  async finishLineDraft(closed = false) {
    const draft = this.shapeDraft?.type === "line" ? this.shapeDraft : null;
    if (!draft || draft.points.length < 2) return;
    const points = draft.points.map((point) => ({ ...point }));
    this.shapeDraft = null;
    this.shapePreviewPoint = null;
    const active = this.activeShapeItemFor(this.activeLayer(), null, "line");
    if (this.shapeCollectionsEnabled && active?.layer) {
      const items = this.ensureShapeItems(active.layer);
      items.push({
        type: "line",
        color: this.shapeSettings.color || "#ffffff",
        renderMode: this.shapeSettings.renderMode === "outline" ? "outline" : "fill",
        strokeWidth: this.brush.size,
        closed: !!closed,
        points: points.map((point) => ({ x: point.x, y: point.y })),
      });
      this.selectShapeItem(active.layer, items.length - 1);
      await this.commitShapeLayer(active.layer);
      this.updateLayerStack();
      this.setStatus(closed ? "Closed line added" : "Open line added");
      return;
    }
    await this.createShapeLayer("line", points, closed);
  }

  updateBrushSetting(name, value) {
    const textMode = this.isTextSettingsMode();
    const shapeType = this.shapeSettingsType();
    const shapeRecord = shapeType ? this.activeShapeItemFor(this.activeLayer(), null, shapeType) : null;
    const textLayer = textMode ? this.activeLayer() : null;
    const brushLayer = this.activeBrushSettingsLayer();
    if (name === "size" && brushLayer?.selectionFill) return;
    if (name === "color" && shapeType) {
      this.shapeSettings.color = value || "#ffffff";
      if (shapeRecord) {
        shapeRecord.shape.color = this.shapeSettings.color;
        const layer = shapeRecord.layer;
        this.renderShapeLayer(layer);
        this.scheduleLayerCommit(layer);
      }
    } else if (name === "color" && textMode) {
      this.textSettings.color = value || "#ffffff";
      this.textColorInput.value = this.textSettings.color;
      const layer = this.activeLayer();
      if (layer?.textLayer) this.recolorTextLayer(layer, this.textSettings.color).catch(() => {});
    } else if (name === "color") {
      this.brush.color = value || "#ffffff";
      const layer = this.activeLayer();
      if (this.tool !== "brush" && layer?.emptyPaintLayer && this.hasLayerBrushMask(layer)) {
        this.recolorBrushLayer(layer, this.brush.color);
        this.finalizePaintStroke(layer);
      }
    }
    const shapeLayer = shapeRecord?.layer || null;
    if (name === "size" && textMode) {
      this.textSettings.size = clamp(Math.round(value || 96), 8, 600);
      this.textSizeInput.value = String(this.textSettings.size);
      if (textLayer?.textLayer) this.recolorTextLayer(textLayer, textLayer.textLayer.color, { size: this.textSettings.size, preserveBounds: false }).catch(() => {});
    } else if (name === "size" && brushLayer) {
      brushLayer.brushSize = clamp(Math.round(value || 64), 2, 300);
      this.brush.size = brushLayer.brushSize;
      if (this.renderStoredBrushLayer(brushLayer)) brushLayer.brushSettingsDirty = true;
    } else if (name === "size" && shapeType !== "gradient") {
      this.brush.size = clamp(Math.round(value || 64), 2, 300);
    }
    if (name === "softness" && textMode) {
      this.textSettings.bend = clamp(Math.round(Number(value) || 0), -360, 360);
      if (textLayer?.textLayer) this.recolorTextLayer(textLayer, textLayer.textLayer.color, { bend: this.textSettings.bend, preserveBounds: false }).catch(() => {});
    } else if (name === "softness" && shapeLayer && shapeType !== "gradient") {
      shapeLayer.blur = clamp(Math.round(Number(value) || 0), 0, 100);
      this.blurInput.value = String(shapeLayer.blur);
      this.updateLayerStack();
    } else if (name === "softness" && brushLayer) {
      brushLayer.brushBlur = clamp(Math.round(Number(value) || 0), 0, 100);
    } else if (name === "softness" && shapeType !== "gradient") {
      this.brush.softness = this.brushSoftnessEnabled
        ? clamp(Math.round(value || 0), 0, 100)
        : 0;
    }
    if (name === "opacity" && textMode) {
      this.textSettings.outline = clamp(Math.round(Number(value) * 100 || 0), 0, 100);
      if (textLayer?.textLayer) this.recolorTextLayer(textLayer, textLayer.textLayer.color, { outline: this.textSettings.outline, preserveBounds: false }).catch(() => {});
    } else if (name === "opacity" && shapeLayer) {
      shapeLayer.opacity = clamp(Number(value) || 0, 0, 1);
      this.opacityInput.value = String(Math.round(shapeLayer.opacity * 100));
      this.updateLayerStack();
    } else if (name === "opacity" && brushLayer) {
      brushLayer.brushOpacity = clamp(Number(value) || 0, 0, 1);
    } else if (name === "opacity") {
      this.brush.opacity = clamp(value || 0.01, 0.01, 1);
    }
    if (["size", "softness"].includes(name) && shapeType === "gradient") {

      // For a gradient the first two sliders are its own geometry, not a
      // stroke: the axis angle and how far the ramp travels before it is gone.
      if (shapeRecord) {
        if (name === "size") shapeRecord.shape.angle = this.snapGradientAngle(value);
        else shapeRecord.shape.spread = clamp(Math.round(Number(value) || 0), 2, 100);
        this.renderShapeLayer(shapeRecord.layer);
        this.scheduleLayerCommit(shapeRecord.layer);
      }
    } else if (name === "size" && shapeType) {

      const record = this.activeShapeItemFor();

      if (record) {

        record.shape.strokeWidth = this.brush.size;
        const layer = record.layer;
        this.renderShapeLayer(layer);
        this.scheduleLayerCommit(layer);
      }
    }
    this.updateBrushControls();
    if (!shapeType && !textMode && this.tool === "brush") {
      if (this.drag?.type === "palette-adjust") {
        this.brushPreviewKind = "brush";
        this.updateScreenBrushCursor();
      } else {
        this.flashBrushPreview("brush");
      }
    }
    else this.draw();
    if (this.tool === "brush") this.setStatus(this.brushStatus());
  }

  setBrushSoftnessEnabled(enabled) {
    this.brushSoftnessEnabled = !!enabled;
    if (!this.brushSoftnessEnabled) this.brush.softness = 0;
    this.updateBrushControls();
    this.flashBrushPreview("brush");
    if (this.tool === "brush") this.setStatus(this.brushStatus());
  }

  /** Which end the ramp runs into: nothing, or a second colour. */
  /** The colour the ramp runs into when it is not fading out. */
  setGradientEndColor(color) {
    if (this.shapeSettingsType() !== "gradient") return false;
    const record = this.activeShapeItemFor(this.activeLayer(), null, "gradient");
    if (record?.shape?.type !== "gradient") return false;
    record.shape.color2 = color || "#000000";
    record.shape.fade = "color";
    this.renderShapeLayer(record.layer);
    this.scheduleLayerCommit(record.layer);
    this.updateBrushControls();
    this.draw();
    return true;
  }

  setGradientFade(mode) {
    if (this.shapeSettingsType() !== "gradient") return;
    const record = this.activeShapeItemFor(this.activeLayer(), null, "gradient");
    if (record?.shape?.type !== "gradient") return;
    record.shape.fade = mode === "color" ? "color" : "transparent";
    if (record.shape.fade === "color" && !record.shape.color2) record.shape.color2 = this.background;
    this.renderShapeLayer(record.layer);
    this.scheduleLayerCommit(record.layer);
    this.updateBrushControls();
    this.draw();
  }

  setShapeRenderMode(mode) {
    const renderMode = mode === "fill" ? "fill" : "outline";
    this.shapeSettings.renderMode = renderMode;
    const shapeType = this.shapeSettingsType();
    const record = shapeType ? this.activeShapeItemFor(this.activeLayer(), null, shapeType) : null;
    if (record) {
      record.shape.renderMode = renderMode;
      const layer = record.layer;
      this.renderShapeLayer(layer);
      this.scheduleLayerCommit(layer);
    }
    this.updateBrushControls();
    this.draw();
  }

  setBrushShape(shape) {
    this.brush.shape = shape === "square" ? "square" : "round";
    this.updateBrushControls();
    this.drawSelection();
  }

  flashBrushPreview(kind = "brush") {
    if (!this.embedded || !this.viewport || !this.selCanvas) {
      this.drawSelection();
      return;
    }
    const rect = this.viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      this.drawSelection();
      return;
    }
    const maskMode = this.isEditingLayerMask(this.activeLayer());
    this.brushPreviewKind = kind === "eraser" ? "eraser" : (maskMode ? "layer-mask" : "brush");
    this.brushCursor = this.canvasPoint({
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    });
    clearTimeout(this.brushPreviewTimer);
    this.drawSelection();
    this.brushPreviewTimer = setTimeout(() => {
      this.brushPreviewKind = null;
      if (!["brush", "eraser"].includes(this.tool) && !["brush", "eraser", "layer-mask"].includes(this.drag?.type)) {
        this.brushCursor = null;
      }
      this.drawSelection();
    }, 900);
  }

  updateBrushControls() {

    if (!this.brushSizeInput) return;

    const paletteColor = this.activePaletteColor();

    this.brushColorInput.value = paletteColor;

    this.updateBrushColorPicker();

    const textMode = this.isTextSettingsMode();
    const textLayer = textMode ? this.activeLayer()?.textLayer : null;
    const textSize = clamp(Math.round(Number(textLayer?.size ?? this.textSettings.size) || 96), 8, 600);
    const textBend = clamp(Math.round(Number(textLayer?.bend ?? this.textSettings.bend) || 0), -360, 360);
    const textOutline = clamp(Math.round(Number(textLayer?.outline ?? this.textSettings.outline) || 0), 0, 100);
    const textFontFamily = textLayer?.fontFamily || this.textSettings.fontFamily;
    const brushLayer = this.activeBrushSettingsLayer();
    const brushLayerSize = clamp(Math.round(Number(brushLayer?.brushSize ?? this.brush.size) || 64), 2, 300);
    const brushLayerBlur = clamp(Math.round(Number(brushLayer?.brushBlur) || 0), 0, 100);
    const brushLayerOpacity = clamp(Number(brushLayer?.brushOpacity ?? 1), 0, 1);
    this.bgInput.value = textMode ? (textLayer?.outlineColor || this.textSettings.outlineColor) : this.background;
    this.bgInput.title = textMode ? "Outline color" : "Background color";
    const shapeType = this.shapeSettingsType();
    const shapeRecord = shapeType ? this.activeShapeItemFor(this.activeLayer(), null, shapeType) : null;
    const shapeSize = clamp(Math.round(Number(shapeRecord?.shape?.strokeWidth) || this.brush.size), 2, 300);
    const size = textMode ? textSize : (shapeRecord ? shapeSize : (brushLayer ? brushLayerSize : this.brush.size));
    this.brushSizeInput.min = textMode ? "8" : "2";
    this.brushSizeInput.max = textMode ? "600" : "300";
    this.brushSizeInput.value = String(size);
    const shapeMode = !!shapeType;
    this.brushControls?.classList.toggle("is-gradient-settings", shapeType === "gradient");
    const shapeLayer = shapeRecord?.layer || null;
    const softness = textMode
      ? textBend
      : (shapeLayer ? Math.round(Math.max(0, Number(shapeLayer.blur) || 0)) : (brushLayer ? brushLayerBlur : this.brush.softness));
    const opacity = textMode
      ? textOutline / 100
      : (shapeLayer ? clamp(shapeLayer.opacity ?? 1, 0, 1) : (brushLayer ? brushLayerOpacity : this.brush.opacity));
    this.brushSoftnessInput.min = textMode ? "-360" : "0";
    this.brushSoftnessInput.max = textMode ? "360" : "100";
    this.brushSoftnessInput.value = String(softness);
    this.brushOpacityInput.min = shapeMode || textMode || brushLayer ? "0" : "1";
    this.brushOpacityInput.value = String(Math.round(opacity * 100));
    const softPx = Math.round((this.brush.size / 2) * (this.brush.softness / 100));
    this.brushSizeValue.textContent = `${size}px`;
    this.brushSoftnessLabel.textContent = textMode ? "Bend" : (shapeMode || brushLayer ? this.layerBlurLabel.textContent : "Soft");
    this.brushOpacityLabel.textContent = textMode ? "Outline" : (shapeMode ? this.layerOpacityLabel.textContent : "Opacity");
    this.brushSoftnessValue.textContent = textMode ? `${softness}°` : (shapeMode ? `${softness}px` : `${this.brush.softness}%/${softPx}px`);
    this.brushOpacityValue.textContent = textMode ? `${textOutline}px` : `${Math.round(opacity * 100)}%`;
    if (brushLayer) this.brushSoftnessValue.textContent = `${softness}px`;

    if (shapeType === "gradient") {
      const gradient = shapeRecord?.shape || {};
      const fade = gradient.fade === "color" ? "color" : "transparent";
      this.shapeFillBtn.classList.toggle("is-active", fade === "transparent");
      this.shapeOutlineBtn.classList.toggle("is-active", fade === "color");
      this.bgInput.value = gradient.color2 || this.background;
      this.bgInput.title = "Gradient end color";

      // The gradient reuses the same three sliders under its own names.
      const angle = this.snapGradientAngle(gradient.angle);
      if (shapeRecord) gradient.angle = angle;
      const spread = clamp(Math.round(Number(gradient.spread) || 100), 2, 100);
      this.brushSizeInput.min = "0";
      this.brushSizeInput.max = "315";
      this.brushSizeInput.step = "45";
      this.brushSizeInput.value = String(angle);
      this.brushSoftnessInput.min = "2";
      this.brushSoftnessInput.max = "100";
      this.brushSoftnessInput.value = String(spread);
      this.brushSizeLabel.textContent = "Angle";
      this.brushSoftnessLabel.textContent = "Spread";
      this.brushSizeValue.textContent = `${angle}°`;
      this.brushSoftnessValue.textContent = `${spread}%`;
    } else {
      this.brushSizeInput.step = "1";
      this.brushSizeLabel.textContent = this.t("size");
    }
    const hasLayer = !!this.activeLayer() && !this.activeLayer().missingImage;
    const maskMode = this.isEditingLayerMask(this.activeLayer());
    const settingsToolActive = this.settingsToolIsActive();
    const brushMode = this.isBrushSettingsMode();
    const editsBrushSoftness = !textMode && !shapeMode && !brushLayer;
    const canEditBrushSettings = settingsToolActive && (this.embedded || hasLayer);
    const studioSettings = this.embedded && ["compose", "paint"].includes(this.galleryMode);
    const brushPalette = brushMode || (studioSettings && !settingsToolActive);
    const canEditBrushColor = studioSettings ? canEditBrushSettings && !maskMode : (!!this.studio || (canEditBrushSettings && !maskMode));
    const canEditMode = canEditBrushSettings && (brushMode || !!shapeType);
    this.shapeRenderRow?.classList.toggle("is-hidden", !this.embedded && !shapeMode && !textMode);
    if (textMode) {
      this.textFontSelect.value = this.textFontFamilies.some(([, value]) => value === textFontFamily)
        ? textFontFamily
        : this.textFontFamilies[0][1];
      this.shapeRenderRow?.replaceChildren(this.studio?.fontPicker?.element || this.textFontSelect, this.textOpenFontsBtn);
    } else {
      this.shapeRenderRow?.replaceChildren(this.shapeFillBtn, this.shapeOutlineBtn);
      setButtonIcon(this.shapeFillBtn, brushPalette ? "circle" : "fill");
      setButtonIcon(this.shapeOutlineBtn, brushPalette ? "square" : "outline");
      if (brushPalette) {
        this.setButtonLabel(this.shapeFillBtn, "Round");
        this.setButtonLabel(this.shapeOutlineBtn, "Square");
      } else if (!settingsToolActive) {
        this.setButtonLabel(this.shapeFillBtn, "Optional");
        this.setButtonLabel(this.shapeOutlineBtn, "Optional");
      } else if (shapeType === "gradient") {
        this.setButtonLabel(this.shapeFillBtn, "To transparent");
        this.setButtonLabel(this.shapeOutlineBtn, "To color");
      } else {
        this.setButtonLabel(this.shapeFillBtn, this.t("fill"));
        this.setButtonLabel(this.shapeOutlineBtn, this.t("outline"));
      }
    }
    const renderMode = this.shapeSettings.renderMode === "fill" ? "fill" : "outline";
    this.shapeFillBtn?.classList.toggle("is-active", brushPalette
      ? this.brush.shape !== "square"
      : (settingsToolActive && shapeMode && renderMode === "fill"));
    this.shapeOutlineBtn?.classList.toggle("is-active", brushPalette
      ? this.brush.shape === "square"
      : (settingsToolActive && shapeMode && renderMode === "outline"));
    if (this.brushToolLabel) {
      this.brushToolLabel.textContent = this.embedded ? this.settingsTitle() : (shapeMode
        ? this.t(shapeType === "rectangle" ? "rectangle" : "line")
        : this.t("brush"));
    }
    for (const el of [this.brushSizeInput, this.brushOpacityInput]) {
      if (el) el.disabled = !canEditBrushSettings;
    }
    // A filled selection has an editable mask, but no stroke diameter to replay.
    if (brushLayer?.selectionFill) this.brushSizeInput.disabled = true;
    this.brushSoftnessInput.disabled = !canEditBrushSettings || (editsBrushSoftness && !this.brushSoftnessEnabled);
    // Angle and spread edit an existing gradient, rather than brush defaults.
    if (shapeType === "gradient" && !shapeRecord) {
      this.brushSizeInput.disabled = true;
      this.brushSoftnessInput.disabled = true;
    }
    this.brushSoftnessToggle.hidden = !editsBrushSoftness;
    this.brushSoftnessToggle.disabled = !canEditBrushSettings;
    const softnessLocked = !this.brushSoftnessEnabled;
    this.brushSoftnessToggle.classList.toggle("is-locked", softnessLocked);
    this.brushSoftnessToggle.innerHTML = icon(this.brushSoftnessEnabled ? "unlock" : "lock");
    this.brushSoftnessToggle.setAttribute("aria-pressed", String(softnessLocked));
    const softnessToggleTitle = this.uiLang === "ru"
      ? (this.brushSoftnessEnabled ? "Выключить мягкость кисти" : "Включить мягкость кисти")
      : (this.brushSoftnessEnabled ? "Disable brush softness" : "Enable brush softness");
    this.brushSoftnessToggle.title = softnessToggleTitle;
    this.brushSoftnessToggle.setAttribute("aria-label", softnessToggleTitle);
    this.brushSoftnessGroup.classList.toggle("is-soft-locked", editsBrushSoftness && !this.brushSoftnessEnabled);
    for (const el of [this.brushColorInput, this.brushHueInput, ...(this.brushRgbInputs || [])]) {
      if (el) el.disabled = !canEditBrushColor;
    }
    // Paint can change its canvas background even without an active tool or layer.
    const editsLayerColor = textMode || shapeType === "gradient";
    this.bgInput.disabled = (this.embedded && this.galleryMode === "compose") || editsLayerColor ? !canEditBrushSettings : false;
    this.shapeFillBtn.disabled = !canEditMode;
    this.shapeOutlineBtn.disabled = !canEditMode;
    this.textFontSelect.disabled = !(canEditBrushSettings && textMode);
    this.textOpenFontsBtn.disabled = !(canEditBrushSettings && textMode);
    this.brushColorSv?.classList.toggle("is-disabled", !canEditBrushColor);
    syncComposeStudio(this);
  }

  eraserStatus() {
    const mode = this.eraser.mode === "restore" ? this.t("restore") : this.t("erase");
    const settings = this.eraserBrushSettings();
    return `${mode} | ${settings.size}px | ${this.t("soft").toLowerCase()} ${settings.softness}% | ${this.t("opacity").toLowerCase()} ${Math.round(settings.opacity * 100)}%`;
  }

  eraserBrushSettings() {
    // Compose/ Paint expose one set of brush controls, including RMB erase.
    return this.studio ? this.brush : { ...this.eraser, size: this.brush?.size || this.eraser.size };
  }

  brushStatus() {
    return `${this.t("brush")} | ${this.brush.size}px | ${this.t("soft").toLowerCase()} ${this.brush.softness}% | ${this.t("opacity").toLowerCase()} ${Math.round(this.brush.opacity * 100)}%`;
  }

  hexToRgbString(hex) {
    const clean = String(hex || "#ffffff").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
    const n = parseInt(full, 16);
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }

  hexToRgb(hex) {
    const clean = String(hex || "#ffffff").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
    const n = parseInt(full, 16);
    return {
      r: (n >> 16) & 255,
      g: (n >> 8) & 255,
      b: n & 255,
    };
  }

  rgbToHex(r, g, b) {
    const toHex = (v) => clamp(Math.round(Number(v) || 0), 0, 255).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  hexToHsv(hex) {
    const { r, g, b } = this.hexToRgb(hex);
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d > 0) {
      if (max === rn) h = 60 * (((gn - bn) / d) % 6);
      else if (max === gn) h = 60 * (((bn - rn) / d) + 2);
      else h = 60 * (((rn - gn) / d) + 4);
    }
    if (h < 0) h += 360;
    return {
      h,
      s: max === 0 ? 0 : d / max,
      v: max,
    };
  }

  hsvToHex(h, s, v) {
    const hue = ((Number(h) || 0) % 360 + 360) % 360;
    const sat = clamp(Number(s) || 0, 0, 1);
    const val = clamp(Number(v) || 0, 0, 1);
    const c = val * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = val - c;
    let rn = 0, gn = 0, bn = 0;
    if (hue < 60) [rn, gn, bn] = [c, x, 0];
    else if (hue < 120) [rn, gn, bn] = [x, c, 0];
    else if (hue < 180) [rn, gn, bn] = [0, c, x];
    else if (hue < 240) [rn, gn, bn] = [0, x, c];
    else if (hue < 300) [rn, gn, bn] = [x, 0, c];
    else [rn, gn, bn] = [c, 0, x];
    return this.rgbToHex((rn + m) * 255, (gn + m) * 255, (bn + m) * 255);
  }

  updateBrushColorPicker() {
    if (!this.brushColorPicker) return;
    const paletteColor = this.activePaletteColor();
    const hsv = this.hexToHsv(paletteColor);
    const rgb = this.hexToRgb(paletteColor);
    const hueHex = this.hsvToHex(hsv.h, 1, 1);
    this.brushColorSv.style.setProperty("--rms-ic-hue", hueHex);
    this.brushColorSvCursor.style.left = `${hsv.s * 100}%`;
    this.brushColorSvCursor.style.top = `${(1 - hsv.v) * 100}%`;
    this.brushHueInput.value = String(Math.round(hsv.h));
    if (this.brushRgbInputs?.length === 3) {
      this.brushRgbInputs[0].value = String(rgb.r);
      this.brushRgbInputs[1].value = String(rgb.g);
      this.brushRgbInputs[2].value = String(rgb.b);
    }
  }

  setCanvasSize(w, h, push = true) {
    const nextWidth = clamp(Math.round(Number(w) || 1024), 16, 8192);
    const nextHeight = clamp(Math.round(Number(h) || 1024), 16, 8192);
    if (
      this.documentSelection
      && (nextWidth !== this.docW || nextHeight !== this.docH)
    ) {
      this.documentSelection = { maskCanvas: null, edgeCanvas: null };
    }
    this.docW = nextWidth;
    this.docH = nextHeight;
    this.liveBrushRaster.prepare(this.docW, this.docH);
    this.prepareEmptyPaintBase();
    this.canvas.width = this.docW;
    this.canvas.height = this.docH;
    this.canvasWrap.style.width = `${this.docW}px`;
    this.canvasWrap.style.height = `${this.docH}px`;
    this.syncSelectionOverlay();
    this.widthInput.value = this.docW;
    this.heightInput.value = this.docH;
    this.updateCanvasDimensionsBadge();
    this.draw();
    if (push) this.pushHistory();
  }

  resizeCanvasAnchored(w, h, offsetX = 0, offsetY = 0, push = true) {
    const dx = Math.round(Number(offsetX) || 0);
    const dy = Math.round(Number(offsetY) || 0);
    const nextWidth = clamp(Math.round(Number(w) || this.docW), 16, 8192);
    const nextHeight = clamp(Math.round(Number(h) || this.docH), 16, 8192);
    const canvasChanged = nextWidth !== this.docW || nextHeight !== this.docH;
    const resizedShapeLayers = [];
    if (dx || dy || canvasChanged) {
      for (const layer of this.layers || []) {
        if (canvasChanged && layer?.shapeLayer) {
          // Shape layers are generated at document resolution.  When Crop Out
          // changes that resolution, rebuild their transparent source canvas
          // to the new document bounds while preserving the visible polygon.
          const canvasItems = this.shapeItems(layer).map((shape, index) => ({
            index,
            points: this.shapeCanvasPoints(layer, index).map((point) => ({ x: point.x + dx, y: point.y + dy })),
          }));
          layer.naturalWidth = nextWidth;
          layer.naturalHeight = nextHeight;
          layer.cx = nextWidth / 2;
          layer.cy = nextHeight / 2;
          layer.scaleX = 1;
          layer.scaleY = 1;
          layer.rotation = 0;
          layer.perspective = null;
          const items = this.ensureShapeItems(layer);
          canvasItems.forEach(({ index, points }) => { if (items[index]) items[index].points = points; });
          this.renderShapeLayer(layer);
          resizedShapeLayers.push(layer);
          continue;
        }
        layer.cx = (Number(layer.cx) || 0) + dx;
        layer.cy = (Number(layer.cy) || 0) + dy;
        if (layer.perspective && Array.isArray(layer.perspective.points)) {
          layer.perspective.points.forEach((point) => {
            point.x = (Number(point.x) || 0) + dx;
            point.y = (Number(point.y) || 0) + dy;
          });
        }
      }
    }
    this.setCanvasSize(w, h, false);
    this.fit(false);
    const uploads = resizedShapeLayers.map((layer) => this.queueShapeLayerUpload(layer));
    if (push) {
      if (uploads.length) Promise.all(uploads).then(() => this.pushHistory()).catch(() => {});
      else this.pushHistory();
    }
  }

  resizeFromInputs() {
    if (this.canvasCrop) {
      this.widthInput.value = this.docW;
      this.heightInput.value = this.docH;
      this.setStatus("Turn off Crop Out before resizing the canvas");
      return;
    }
    this.setCanvasSize(this.widthInput.value, this.heightInput.value, true);
    this.fit(false);
  }

  cropDescriptorFromRect(rect) {
    const r0 = this.normalizedRect(rect);
    const x = clamp(Math.round(r0.x), 0, this.docW - 1);
    const y = clamp(Math.round(r0.y), 0, this.docH - 1);
    const w = clamp(Math.round(r0.w), 1, this.docW - x);
    const h = clamp(Math.round(r0.h), 1, this.docH - y);
    // The compositor renderer itself guarantees a 16 px minimum canvas, so
    // accept the same lower bound here and never serialize a mismatched crop.
    if (w < 16 || h < 16) {
      this.setStatus("Crop area is too small");
      return null;
    }

    return {
      originalDocW: this.docW,
      originalDocH: this.docH,
      x,
      y,
      w,
      h,
    };
  }

  setCropOutRect(crop) {
    this.cropRect = crop ? {
      x1: crop.x,
      y1: crop.y,
      x2: crop.x + crop.w,
      y2: crop.y + crop.h,
    } : null;
  }

  commitCanvasCrop() {
    if (!this.cropOutEditing) return !!this.canvasCrop;
    const crop = this.cropRect && this.cropDescriptorFromRect(this.cropRect);
    if (!crop) return false;
    this.drag = null;
    this.canvasCrop = crop;
    this.cropOutEditing = false;
    this.cropRect = null;
    // This changes document coordinates only. Layer pixels, masks and edits
    // remain untouched, so reopening Crop Out restores them exactly.
    this.resizeCanvasAnchored(crop.w, crop.h, -crop.x, -crop.y);
    // Match an explicit Fit click: the temporary crop canvas is now a new
    // document size, so reset the viewport scale and pan around it.
    this.fit();
    this.updateCropOutControls();
    this.setStatus("Crop Out applied");
    return true;
  }

  cancelCanvasCrop() {
    if (!this.cropOutEditing) return;
    this.cropOutEditing = false;
    this.cropRect = null;
    this.drag = null;
    if (this.canvasCrop) {
      const crop = this.canvasCrop;
      this.resizeCanvasAnchored(crop.w, crop.h, -crop.x, -crop.y, false);
      this.fit();
    }
    this.updateCropOutControls();
    this.draw();
  }

  openCropOutEditor() {
    if (this.canvasCrop && !this.cropOutEditing) {
      const crop = this.canvasCrop;
      this.cropOutEditing = true;
      this.resizeCanvasAnchored(crop.originalDocW, crop.originalDocH, crop.x, crop.y, false);
      this.setCropOutRect(crop);
    } else {
      this.cropOutEditing = true;
      this.setCropOutRect(this.canvasCrop);
    }
    this.updateCropOutControls();
    this.draw();
  }

  updateCropOutControls() {
    const resetVisible = !!this.canvasCrop && !this.cropOutEditing;
    this.cropOutResetBtn?.classList.toggle("is-visible", resetVisible);
    if (this.cropOutResetBtn) this.cropOutResetBtn.hidden = !resetVisible;
    this.cropOutControl?.classList.toggle("has-reset", resetVisible);
    this.toolbar1?.classList.toggle("has-crop-out-reset", resetVisible);
  }

  toggleCropOut() {
    if (this.tool === "cropOut" && this.cropOutEditing) {
      if (!this.commitCanvasCrop()) return;
      this.setTool("select");
      return;
    }
    this.openCropOutEditor();
    this.setTool("cropOut");
  }

  resetCropOut() {
    if (this.canvasCrop && !this.cropOutEditing) this.openCropOutEditor();
    this.canvasCrop = null;
    this.cropOutEditing = false;
    this.cropRect = null;
    // Reset restores the full document; re-centre it instead of preserving
    // the pan from the cropped view.
    this.fit();
    this.updateCropOutControls();
    this.draw();
    this.pushHistory();
    this.setTool("select");
    this.setStatus("Framing reset");
  }

  resetCropSessionForNewDocument() {
    // Crop Out is reversible only while it belongs to the same document.
    // A cleared compositor followed by a new first image used to retain the
    // former document's crop rectangle, original dimensions and offsets.
    // Entering Crop then restored those stale coordinates and applied them to
    // the new image. A new document must always begin with a clean crop state.
    this.canvasCrop = null;
    this.cropOutEditing = false;
    this.cropRect = null;
    this.updateCropOutControls();
    if (this.drag?.type === "cropOut" || this.drag?.type === "cropOut-adjust") this.drag = null;
    if (this.tool === "cropOut") this.setTool("select");
  }

  placeImportedLayerOnTop(layer) {
    // Layers render from the first item to the last; the final item is both
    // visually on top and the first item in the reversed Layers panel.
    // Add Image and every image drag-and-drop path use this one entry point.
    this.layers.push(layer);
    this.activeId = layer.id;
    this.selectedLayerIds = new Set([layer.id]);
  }

  async addImageFile(file, { lifecycleVersion = this.lifecycleVersion, asReference = false, asContext = false } = {}) {
    if (!this.isAlive(lifecycleVersion)) return false;
    this.setStatus("Loading image");
    const dataURL = await readFileAsDataURL(file);
    if (!this.isAlive(lifecycleVersion)) return false;
    const img = await loadImage(dataURL);
    if (!this.isAlive(lifecycleVersion)) return false;
    const first = this.layers.length === 0;
    if (first) {
      this.resetCropSessionForNewDocument();
      this.setCanvasSize(img.naturalWidth || img.width, img.naturalHeight || img.height, false);
    }
    const id = `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const scale = Math.min(1, this.docW / img.width, this.docH / img.height);
    const layer = {
      id,
      name: file.name || `Layer ${this.layers.length + 1}`,
      importOrder: nextComposeImportOrder(this.layers),
      src: "",
      imageSrc: dataURL,
      dataURL,
      originalDataURL: dataURL,
      baseDataURL: dataURL,
      baseSrc: "",
      baseImg: img,
      baseCanvas: null,
      editCanvas: null,
      editCtx: null,
      imageObjectUrl: null,
      img,
      cx: this.docW / 2,
      cy: this.docH / 2,
      scaleX: scale,
      scaleY: scale,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: "Normal",
      isBackground: first && !asReference,
      includeInMask: asReference || !first,
      naturalWidth: img.naturalWidth || img.width,
      naturalHeight: img.naturalHeight || img.height,
    };
    // The original file can go straight to the existing multipart endpoint.
    // JSON/base64 copies of large imports used to block the first paint.
    layer.uploadPromise = this.uploadLayerBlob(layer, file, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    if (asContext && this.contextBoundaryEnabled) {
      const boundary = this.currentMaskBoundary();
      layer.includeInMask = false;
      this.layers.splice(boundary, 0, layer);
      this.maskBoundary = boundary + 1;
      this.activeId = layer.id;
      this.selectedLayerIds = new Set([layer.id]);
    } else this.placeImportedLayerOnTop(layer);
    if (first && this.contextBoundaryEnabled) this.maskBoundary = asReference ? 0 : 1;
    this.publishLayerPreview(layer);
    this.updateActiveControls();
    this.updateLayerStack();
    if (first) this.fit(true);
    this.draw();
    this.viewport.classList.remove("is-drop-busy");
    // The image is already usable locally; refresh the host without waiting
    // for disk encoding. Save/serialization still await the upload below.
    if (typeof this.opts?.onImageAdded === "function") {
      try {
        this.opts.onImageAdded({
          first,
          width: this.docW,
          height: this.docH,
          imageWidth: img.naturalWidth || img.width,
          imageHeight: img.naturalHeight || img.height,
        });
      } catch (err) {
        console.warn("[RMS Compositor] onImageAdded failed:", err);
      }
    }
    this.opts?.onImportPreview?.(this.canvas);
    try {
      await layer.uploadPromise;
      if (!this.isAlive(lifecycleVersion)) return false;
      this.pushHistory();
      return true;
    } catch (err) {
      if (this.isAlive(lifecycleVersion)) this.setStatus(`Upload failed: ${err.message}`);
      return false;
    }
  }

  async addImageFileAsContext(file, { lifecycleVersion = this.lifecycleVersion } = {}) {
    return this.addImageFile(file, { lifecycleVersion, asContext: true });
  }

  async replaceLayerImage(layerId, file) {
    const layer = this.layers.find((item) => item.id === layerId);
    if (!layer || !file) return;
    this.setStatus("Replacing image");
    const oldW = Math.max(1, layer.naturalWidth || layer.img?.naturalWidth || layer.img?.width || 1);
    const oldH = Math.max(1, layer.naturalHeight || layer.img?.naturalHeight || layer.img?.height || 1);
    const oldScaleX = layer.scaleX || 1;
    const oldScaleY = layer.scaleY || 1;
    const targetW = oldW * Math.abs(oldScaleX);
    const targetH = oldH * Math.abs(oldScaleY);
    const signX = oldScaleX < 0 ? -1 : 1;
    const signY = oldScaleY < 0 ? -1 : 1;

    const dataURL = await readFileAsDataURL(file);
    const img = await loadImage(dataURL);
    const nextW = Math.max(1, img.naturalWidth || img.width || 1);
    const nextH = Math.max(1, img.naturalHeight || img.height || 1);
    if (layer.imageObjectUrl) {
      URL.revokeObjectURL(layer.imageObjectUrl);
      layer.imageObjectUrl = null;
    }
    layer.name = file.name || layer.name || "Layer";
    layer.imageSrc = dataURL;
    layer.dataURL = dataURL;
    layer.originalDataURL = dataURL;
    layer.baseDataURL = dataURL;
    layer.baseImg = img;
    layer.img = img;
    layer.baseCanvas = null;
    layer.editCanvas = null;
    layer.editCtx = null;
    layer.naturalWidth = nextW;
    layer.naturalHeight = nextH;
    layer.scaleX = signX * (targetW / nextW);
    layer.scaleY = signY * (targetH / nextH);
    layer.uploadPromise = this.uploadLayerBlob(layer, file, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    this.activeId = layer.id;
    this.publishLayerPreview(layer);
    this.updateLayerStack();
    this.draw();
    this.opts?.onImportPreview?.(this.canvas);
    try {
      await layer.uploadPromise;
      this.updateLayerStack();
      this.pushHistory();
      this.setStatus("Image replaced");
    } catch (err) {
      this.setStatus(`Replace failed: ${err.message}`);
    }
  }

  async replaceRectangleFill(layerId, itemIndex, file) {
    const layer = this.layers.find((item) => item.id === layerId);
    const record = this.activeShapeItemFor(layer, itemIndex, "rectangle");
    if (!record || !file) return;
    this.setStatus("Replacing rectangle fill");
    const dataURL = await readFileAsDataURL(file);
    const img = await loadImage(dataURL);
    record.shape.replacementImg = img;
    record.shape.replacementSrc = await this.uploadAuxBlob(file, layer.id, `shape_replace_${record.index}`);
    this.renderShapeLayer(layer);
    await this.queueShapeLayerUpload(layer);
    this.selectShapeItem(layer, record.index);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
    this.setStatus("Rectangle fill replaced");
  }

  async addTextLayer(text, x, y, appearance = null, preparedCanvas = null) {
    const content = String(text || "").trim();
    if (!content) return;
    const style = appearance || this.textAppearance();
    const size = style.size;
    const color = style.color;
    const bend = style.bend;
    const outline = style.outline;
    const outlineColor = style.outlineColor;
    const fontFamily = style.fontFamily;
    await this.ensureTextFont(fontFamily);
    const canvas = preparedCanvas || this.renderTextCanvas(content, size, color, bend, outline, outlineColor, fontFamily);
    const w = canvas.width;
    const h = canvas.height;
    const dataURL = canvas.toDataURL("image/png");
    // Keep the exact preview raster on screen. Decoding the just-created PNG
    // again is unnecessary and can produce a subtly different browser sample.
    const img = canvas;
    const id = `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const layer = {
      id,
      name: content.slice(0, 40) || "Text",
      src: "",
      imageSrc: dataURL,
      dataURL,
      originalDataURL: dataURL,
      baseDataURL: dataURL,
      baseSrc: "",
      baseImg: img,
      baseCanvas: null,
      editCanvas: null,
      editCtx: null,
      imageObjectUrl: null,
      img,
      cx: x,
      cy: y,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: "Normal",
      isBackground: false,
      includeInMask: true,
      naturalWidth: w,
      naturalHeight: h,
      textLayer: { text: content, size, color, bend, outline, outlineColor, fontFamily },
    };
    layer.uploadPromise = this.uploadLayer(layer, dataURL, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    this.layers.push(layer);
    this.activeId = layer.id;
    this.selectedLayerIds = new Set([layer.id]);
    this.updateLayerStack();
    this.draw();
    // A toolbar click can blur (and therefore commit) the inline editor while
    // deliberately switching tools. Do not overwrite that newer choice after
    // the asynchronous font/raster work finishes.
    if (this.tool === "text") this.setTool("select");
    try {
      await layer.uploadPromise;
      this.pushHistory();
      this.setStatus("Text added");
    } catch (err) {
      this.setStatus(`Text upload failed: ${err.message}`);
    }
  }

  renderTextCanvas(text, size, color, bend = 0, outline = 0, outlineColor = "#111111", fontFamily = TEXT_FONT_FAMILIES[0][1]) {
    const content = String(text || "Text");
    const lines = content.split(/\r?\n/);
    const measure = document.createElement("canvas").getContext("2d");
    measure.font = `600 ${size}px ${fontFamily}`;
    const bendDegrees = clamp(Number(bend) || 0, -360, 360);
    const bendRadians = Math.abs(bendDegrees) * Math.PI / 180;
    const bendDirection = bendDegrees < 0 ? -1 : 1;
    const stroke = clamp(Number(outline) || 0, 0, 100);
    const widths = lines.map((line) => Array.from(line || " ").map((char) => measure.measureText(char).width));
    const lineWidths = widths.map((chars) => chars.reduce((sum, width) => sum + width, 0));
    const blockWidth = Math.max(1, ...lineWidths);
    const lineHeight = Math.ceil(size * 1.2);
    const glyphs = [];
    lines.forEach((line, lineIndex) => {
      const chars = Array.from(line || " ");
      const charWidths = widths[lineIndex];
      const lineWidth = Math.max(1, lineWidths[lineIndex]);
      const lineCenterOffset = inlineTextLineCenterOffset(lineWidth, blockWidth);
      const radius = bendRadians > 0.0001 ? lineWidth / bendRadians : 0;
      let advance = 0;
      chars.forEach((char, charIndex) => {
        const charWidth = charWidths[charIndex];
        const progress = (advance + charWidth / 2) / lineWidth - 0.5;
        const angle = progress * bendRadians;
        glyphs.push({
          char,
          x: lineCenterOffset + (bendRadians > 0.0001 ? radius * Math.sin(angle) : (advance + charWidth / 2 - lineWidth / 2)),
          y: bendRadians > 0.0001 ? bendDirection * radius * (1 - Math.cos(angle)) : 0,
          angle: bendRadians > 0.0001 ? Math.atan2(bendDirection * Math.sin(angle), Math.cos(angle)) : 0,
          lineOffset: lineIndex * lineHeight,
        });
        advance += charWidth;
      });
    });
    const padding = Math.ceil(size * 0.85 + stroke + 4);
    const minX = Math.min(...glyphs.map((glyph) => glyph.x), 0) - padding;
    const maxX = Math.max(...glyphs.map((glyph) => glyph.x), 0) + padding;
    const minY = Math.min(...glyphs.map((glyph) => glyph.y + glyph.lineOffset - size), -size) - padding;
    const maxY = Math.max(...glyphs.map((glyph) => glyph.y + glyph.lineOffset), 0) + padding;
    const w = Math.max(16, Math.ceil(maxX - minX));
    const h = Math.max(16, Math.ceil(maxY - minY));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.font = measure.font;
    ctx.fillStyle = color;
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    glyphs.forEach((glyph) => {
      ctx.save();
      ctx.translate(glyph.x - minX, glyph.y + glyph.lineOffset - minY);
      ctx.rotate(glyph.angle);
      ctx.textAlign = "center";
      if (stroke > 0) {
        ctx.strokeStyle = outlineColor;
        ctx.lineWidth = stroke * 2;
        ctx.strokeText(glyph.char, 0, 0);
      }
      ctx.fillText(glyph.char, 0, 0);
      ctx.restore();
    });
    return canvas;
  }

  async ensureTextFont(fontFamily) {
    if (!document.fonts?.load) return;
    try {
      await document.fonts.load(`600 48px ${fontFamily}`);
    } catch (_) {}
  }

  canRenderTextFont(fontFamily) {
    // Old projects stored a discovery index, not a filename. After fonts are
    // removed or reordered it cannot identify the original font reliably.
    if (!/^"RMS User Font \d+"/.test(String(fontFamily))) return true;
    this.setStatus(this.uiLang === "ru"
      ? "Выберите шрифт для редактирования этого текста. Сохранённый вид не изменён."
      : "Choose a font to edit this text. Its saved appearance is unchanged.");
    return false;
  }

  async loadCustomTextFonts() {
    try {
      const res = await api.fetchApi("/multinode_compositor/fonts");
      const data = await res.json();
      if (!res.ok || data.status !== "ok") return;
      let fontStyle = document.getElementById("rms-ic-custom-fonts");
      if (!fontStyle) {
        fontStyle = document.createElement("style");
        fontStyle.id = "rms-ic-custom-fonts";
        document.head.appendChild(fontStyle);
      }
      for (const filename of data.fonts || []) {
        const extension = String(filename).split(".").pop().toLowerCase();
        if (BUNDLED_TEXT_FONT_FILES.has(filename) || this.customTextFontFiles.has(filename) || !["ttf", "otf", "woff", "woff2"].includes(extension)) continue;
        const label = String(filename).replace(/\.[^.]+$/, "");
        const fontName = `RMS User Font ${encodeURIComponent(filename).replaceAll("'", "%27")}`;
        const family = `"${fontName}", sans-serif`;
        const format = { ttf: "truetype", otf: "opentype", woff: "woff", woff2: "woff2" }[extension];
        fontStyle.textContent += `@font-face{font-family:"${fontName}";src:url("/multinode_compositor/assets/fonts/${encodeURIComponent(filename)}") format("${format}");font-display:swap;}`;
        this.customTextFontFiles.add(filename);
        this.textFontFamilies.push([label, family]);
        const option = document.createElement("option");
        option.value = family;
        option.textContent = label;
        this.textFontSelect?.appendChild(option);
      }
    } catch (_) {}
  }

  async openTextFontsFolder() {
    if (this.textOpenFontsBtn.disabled) return;
    this.textOpenFontsBtn.disabled = true;
    try {
      const res = await api.fetchApi("/multinode_compositor/open_fonts_folder", { method: "POST" });
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "open folder failed");
      this.setStatus("Fonts folder opened");
    } catch (err) {
      this.setStatus(`Open fonts folder failed: ${err.message}`);
    } finally {
      this.textOpenFontsBtn.disabled = false;
    }
  }

  textAppearance(layer = null) {
    const source = layer?.textLayer || this.textSettings;
    return {
      size: clamp(Math.round(Number(source?.size) || 96), 8, 600),
      color: source?.color || "#ffffff",
      bend: clamp(Math.round(Number(source?.bend) || 0), -360, 360),
      outline: clamp(Math.round(Number(source?.outline) || 0), 0, 100),
      outlineColor: source?.outlineColor || this.textSettings.outlineColor || "#111111",
      fontFamily: source?.fontFamily || this.textSettings.fontFamily || TEXT_FONT_FAMILIES[0][1],
    };
  }

  textRaster(text, appearance) {
    return this.renderTextCanvas(
      text,
      appearance.size,
      appearance.color,
      appearance.bend,
      appearance.outline,
      appearance.outlineColor,
      appearance.fontFamily,
    );
  }

  cachedTextRaster(cacheOwner, text, appearance) {
    const key = JSON.stringify([text, appearance.size, appearance.color, appearance.bend, appearance.outline, appearance.outlineColor, appearance.fontFamily]);
    if (cacheOwner?.key === key && cacheOwner.canvas) return cacheOwner.canvas;
    const canvas = this.textRaster(text, appearance);
    if (cacheOwner) {
      cacheOwner.key = key;
      cacheOwner.canvas = canvas;
    }
    return canvas;
  }

  invalidateTextPreview() {
    this.textPreviewRaster = null;
    if (this.inlineTextEdit) this.inlineTextEdit.raster = {};
    this.updateInlineTextEditorGeometry();
    this.drawSelection();
  }

  inlineTextRaster(session = this.inlineTextEdit) {
    if (!session) return null;
    session.raster ||= {};
    return this.cachedTextRaster(session.raster, session.input.value || " ", session.appearance);
  }

  beginInlineTextEdit(x, y, layer = null) {
    if (this.inlineTextEdit || !this.viewport) return false;
    const appearance = this.textAppearance(layer);
    if (!this.canRenderTextFont(appearance.fontFamily)) return false;
    const input = document.createElement("textarea");
    input.className = "rms-ic-inline-text-editor";
    input.value = layer?.textLayer?.text || "";
    input.wrap = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", "Edit text on canvas");
    const session = {
      input,
      x: Number.isFinite(x) ? x : (layer?.cx ?? this.docW / 2),
      y: Number.isFinite(y) ? y : (layer?.cy ?? this.docH / 2),
      layerId: layer?.id || null,
      appearance,
      raster: {},
      fontReady: null,
      finishing: false,
    };
    this.inlineTextEdit = session;
    this.textPreviewPoint = null;
    this.viewport.appendChild(input);

    const refresh = () => {
      if (this.inlineTextEdit !== session) return;
      session.raster = {};
      this.updateInlineTextEditorGeometry();
      this.drawSelection();
    };
    input.addEventListener("input", refresh);
    input.addEventListener("pointerdown", (event) => event.stopPropagation());
    input.addEventListener("keydown", (event) => {
      const intent = inlineTextKeyIntent(event);
      if (intent === "input") {
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (intent === "newline") {
        const next = replaceInlineTextSelection(input.value, input.selectionStart, input.selectionEnd, "\n");
        input.value = next.value;
        input.setSelectionRange(next.caret, next.caret);
        refresh();
        return;
      }
      const finishing = this.trackOperation(this.finishInlineTextEdit(intent !== "cancel"));
      if (intent === "save") finishing.then(() => this.saveAndClose());
    });
    input.addEventListener("blur", () => {
      if (this.inlineTextEdit === session && !session.finishing) {
        this.trackOperation(this.finishInlineTextEdit(true));
      }
    });

    session.fontReady = this.ensureTextFont(appearance.fontFamily).then(() => {
      if (this.inlineTextEdit !== session) return;
      refresh();
    });
    this.draw();
    this.updateInlineTextEditorGeometry();
    requestAnimationFrame(() => {
      if (this.inlineTextEdit !== session) return;
      input.focus({ preventScroll: true });
      if (layer) input.setSelectionRange(input.value.length, input.value.length);
      else input.setSelectionRange(0, 0);
    });
    this.setStatus("Enter confirms text; Shift+Enter adds a new line");
    return true;
  }

  updateInlineTextEditorGeometry() {
    const session = this.inlineTextEdit;
    if (!session?.input?.isConnected || !this.viewport?.isConnected) return;
    const raster = this.inlineTextRaster(session);
    if (!raster) return;
    const layer = session.layerId ? this.layers.find((item) => item.id === session.layerId) : null;
    const view = this.selectionOverlayView();
    const scaleX = layer?.scaleX || 1;
    const scaleY = layer?.scaleY || 1;
    const baseScale = view.scale * Math.max(.001, Math.abs(scaleY));
    const ratioX = Math.max(.001, Math.abs(scaleX)) / Math.max(.001, Math.abs(scaleY));
    const rotation = layer?.rotation || 0;
    const input = session.input;
    const lines = String(input.value || " ").split("\n");
    const contentHeight = Math.max(1, lines.length) * session.appearance.size * 1.2 * baseScale;
    const verticalPadding = Math.max(0, (raster.height * baseScale - contentHeight) / 2);
    const horizontalPadding = Math.max(2, Math.ceil(session.appearance.size * .85 + session.appearance.outline + 4) * baseScale);
    input.style.left = `${view.originX + session.x * view.scale}px`;
    input.style.top = `${view.originY + session.y * view.scale}px`;
    input.style.width = `${Math.max(20, raster.width * baseScale)}px`;
    input.style.height = `${Math.max(20, raster.height * baseScale)}px`;
    input.style.padding = `${verticalPadding}px ${horizontalPadding}px`;
    input.style.font = `600 ${Math.max(8, session.appearance.size * baseScale)}px/${1.2} ${session.appearance.fontFamily}`;
    input.style.transform = `translate(-50%, -50%) rotate(${rotation}deg) scale(${Math.sign(scaleX) * ratioX}, ${Math.sign(scaleY) || 1})`;
  }

  discardInlineTextEdit() {
    const session = this.inlineTextEdit;
    if (!session) return;
    session.finishing = true;
    session.input.remove();
    this.inlineTextEdit = null;
  }

  async finishInlineTextEdit(commit = true) {
    const session = this.inlineTextEdit;
    if (!session || session.finishing) return;
    session.finishing = true;
    if (commit && session.fontReady) await session.fontReady;
    const content = normalizeInlineText(session.input.value);
    const normalizedInput = String(session.input.value || "").replace(/\r\n?/g, "\n");
    const preparedCanvas = content && content === normalizedInput ? this.inlineTextRaster(session) : null;
    const layer = session.layerId ? this.layers.find((item) => item.id === session.layerId) : null;
    session.input.remove();
    this.inlineTextEdit = null;
    this.draw();
    if (!commit || !content) {
      this.setStatus(commit ? "Text is empty" : "Text editing cancelled");
      return;
    }
    if (layer) {
      if (content === layer.textLayer?.text) return;
      await this.applyTextLayerContent(layer, content, session.appearance, preparedCanvas);
      return;
    }
    await this.addTextLayer(content, session.x, session.y, session.appearance, preparedCanvas);
  }

  async recolorTextLayer(layer, color, changes = {}) {
    if (!layer?.textLayer) return;
    const { text } = layer.textLayer;
    const size = clamp(Math.round(Number(changes.size ?? layer.textLayer.size) || this.textSettings.size || 96), 8, 600);
    const bend = clamp(Math.round(Number(changes.bend ?? layer.textLayer.bend) || 0), -360, 360);
    const outline = clamp(Math.round(Number(changes.outline ?? layer.textLayer.outline) || 0), 0, 100);
    const outlineColor = changes.outlineColor || layer.textLayer.outlineColor || this.textSettings.outlineColor || "#111111";
    const fontFamily = changes.fontFamily || layer.textLayer.fontFamily || this.textSettings.fontFamily || TEXT_FONT_FAMILIES[0][1];
    if (!this.canRenderTextFont(fontFamily)) return;
    await this.ensureTextFont(fontFamily);
    const preserveBounds = changes.preserveBounds !== false;
    const oldW = Math.max(1, layer.naturalWidth || 1);
    const oldH = Math.max(1, layer.naturalHeight || 1);
    const targetW = oldW * Math.abs(layer.scaleX || 1);
    const targetH = oldH * Math.abs(layer.scaleY || 1);
    const signX = (layer.scaleX || 1) < 0 ? -1 : 1;
    const signY = (layer.scaleY || 1) < 0 ? -1 : 1;
    const canvas = this.renderTextCanvas(text, size, color, bend, outline, outlineColor, fontFamily);
    const dataURL = canvas.toDataURL("image/png");
    layer.imageSrc = dataURL;
    layer.dataURL = dataURL;
    layer.originalDataURL = dataURL;
    layer.baseDataURL = dataURL;
    layer.baseImg = canvas;
    layer.img = canvas;
    layer.baseCanvas = null;
    layer.editCanvas = null;
    layer.editCtx = null;
    layer.naturalWidth = canvas.width;
    layer.naturalHeight = canvas.height;
    if (preserveBounds) {
      layer.scaleX = signX * (targetW / Math.max(1, canvas.width));
      layer.scaleY = signY * (targetH / Math.max(1, canvas.height));
    }
    layer.textLayer = { text, size, color, bend, outline, outlineColor, fontFamily };
    this.refreshDeformedSourceBounds(layer);
    this.draw();
    clearTimeout(layer.textUploadTimer);
    layer.textUploadTimer = setTimeout(() => {
      layer.uploadPromise = this.uploadLayer(layer, layer.dataURL, { setBaseSrc: true });
      layer.baseUploadPromise = layer.uploadPromise;
      layer.uploadPromise.then(() => {
        this.updateLayerStack();
        this.pushHistory();
      }).catch(() => {});
    }, 120);
  }

  editTextLayer(layer) {
    if (!layer?.textLayer) return false;
    if (this.tool !== "select") this.setTool("select");
    return this.beginInlineTextEdit(layer.cx, layer.cy, layer);
  }

  async applyTextLayerContent(layer, next, appearance = null, preparedCanvas = null) {
    if (!layer?.textLayer || !next || next === layer.textLayer.text) return;
    const style = appearance || this.textAppearance(layer);
    const size = style.size;
    const color = style.color;
    const bend = style.bend;
    const outline = style.outline;
    const outlineColor = style.outlineColor;
    const fontFamily = style.fontFamily;
    if (!this.canRenderTextFont(fontFamily)) return;
    await this.ensureTextFont(fontFamily);
    const retainedScale = retainedInlineTextScale(layer.scaleX, layer.scaleY);
    const canvas = preparedCanvas || this.renderTextCanvas(next, size, color, bend, outline, outlineColor, fontFamily);
    const dataURL = canvas.toDataURL("image/png");
    const img = canvas;
    layer.name = next.slice(0, 40) || "Text";
    layer.imageSrc = dataURL;
    layer.dataURL = dataURL;
    layer.originalDataURL = dataURL;
    layer.baseDataURL = dataURL;
    layer.baseImg = img;
    layer.img = img;
    layer.baseCanvas = null;
    layer.editCanvas = null;
    layer.editCtx = null;
    layer.naturalWidth = canvas.width;
    layer.naturalHeight = canvas.height;
    layer.scaleX = retainedScale.scaleX;
    layer.scaleY = retainedScale.scaleY;
    layer.textLayer = { text: next, size, color, bend, outline, outlineColor, fontFamily };
    this.refreshDeformedSourceBounds(layer);
    layer.uploadPromise = this.uploadLayer(layer, dataURL, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    this.updateLayerStack();
    this.draw();
    try {
      await layer.uploadPromise;
      this.pushHistory();
      this.setStatus("Text updated");
    } catch (err) {
      this.setStatus(`Text upload failed: ${err.message}`);
    }
  }

  prepareEmptyPaintBase() {
    if (this.emptyPaintBase?.width === this.docW && this.emptyPaintBase?.height === this.docH) return this.emptyPaintBase;
    const canvas = document.createElement("canvas");
    canvas.width = this.docW;
    canvas.height = this.docH;
    // Encode the immutable transparent base when the document size changes,
    // not during pointerdown (which previously encoded a 2K/4K PNG).
    return this.emptyPaintBase = {width:this.docW,height:this.docH,canvas,dataURL:canvas.toDataURL("image/png")};
  }

  makeEmptyPaintLayer(name = `Empty Layer ${this.layers.length + 1}`) {
    const canvas = document.createElement("canvas");
    canvas.width = this.docW;
    canvas.height = this.docH;
    const base = this.prepareEmptyPaintBase();
    const dataURL = base.dataURL;
    const id = `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    return {
      id,
      name,
      src: "",
      imageSrc: dataURL,
      dataURL,
      originalDataURL: dataURL,
      baseDataURL: dataURL,
      baseSrc: "",
      // A canvas is already a valid drawImage source. Avoiding an async
      // data-URL decode means a new brush layer can receive its first mark in
      // the same pointer event, without dropping the beginning of the stroke.
      baseImg: base.canvas,
      baseCanvas: null,
      editCanvas: canvas,
      editCtx: canvas.getContext("2d"),
      imageObjectUrl: null,
      img: canvas,
      cx: this.docW / 2,
      cy: this.docH / 2,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: "Normal",
      isBackground: false,
      includeInMask: true,
      naturalWidth: this.docW,
      naturalHeight: this.docH,
      emptyPaintLayer: true,
      brushSize: this.brush.size,
      brushBlur: 0,
      brushOpacity: 1,
      brushStrokes: [],
    };
  }

  createBrushPaintLayer() {
    const layer = this.makeEmptyPaintLayer(`Brush ${this.layers.length + 1}`);
    // Upload the transparent base in the background. The stroke itself still
    // starts synchronously, while Restore/Eraser remains correct after this
    // project is saved and reopened.
    layer.baseUploadPromise = this.uploadLayer(layer, layer.dataURL, { setBaseSrc: true });
    this.layers.push(layer);
    this.activeId = layer.id;
    this.selectedLayerIds = new Set([layer.id]);
    this.maskEditLayerId = null;
    this.updateActiveControls();
    this.updateLayerStack();
    return layer;
  }

  async createEmptyLayer() {
    const layer = this.makeEmptyPaintLayer();
    layer.uploadPromise = this.uploadLayer(layer, layer.dataURL, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    this.layers.push(layer);
    this.activeId = layer.id;
    this.selectedLayerIds = new Set([layer.id]);
    this.updateLayerStack();
    this.draw();
    try {
      await layer.uploadPromise;
      this.pushHistory();
      this.setStatus("Empty layer created");
    } catch (err) {
      this.setStatus(`Layer upload failed: ${err.message}`);
    }
  }

  createSelectionFillLayer() {
    if (this.selectionFillPromise) return this.selectionFillPromise;
    const selection = this.documentSelection.maskCanvas;
    if (!selection || !this.documentSelection.edgeCanvas?.selectionBounds) return Promise.resolve();
    const mask = this.copyCanvas(selection);
    const color = this.activePaletteColor();
    const operation = (async () => {
      await this.flushLayerCommits();
      if (this.closed || this.documentSelection.maskCanvas !== selection) return;
      this.pushHistory();
      // A fill can be the very first layer: keep the empty document undoable.
      if (this.historyFloorIndex < 0) this.historyFloorIndex = this.historyIndex;
      const layer = this.makeEmptyPaintLayer("Selection fill");
      layer.selectionFill = true;
      layer.brushMaskCanvas = mask;
      layer.brushMaskCtx = mask.getContext("2d");
      layer.editVersion = 1;
      this.layers.push(layer);
      this.activeId = layer.id;
      this.selectedLayerIds = new Set([layer.id]);
      this.maskEditLayerId = null;
      this.recolorBrushLayer(layer, color);
      this.clearDocumentSelection(false);
      this.setTool("select");
      this.updateActiveControls();
      this.updateLayerStack();
      this.publishLayerPreview(layer);
      // Use existing brush-mask metadata and uploads: recolouring, softness,
      // erasing, project restore and output masks all retain the selected area.
      layer.baseUploadPromise = canvasToBlob(layer.baseImg, "image/png")
        .then(blob => this.uploadAuxBlob(blob, layer.id, "base"))
        .then(filename => { layer.baseSrc = filename; return filename; });
      layer.uploadPromise = Promise.all([
        layer.baseUploadPromise,
        this.encodeAndUploadEraserStroke(layer, layer.editCanvas, layer.editVersion),
        this.encodeAndUploadBrushMask(layer, mask, layer.editVersion),
      ]);
      await layer.uploadPromise;
      this.pushHistory();
      this.setStatus("Filled layer created");
      return layer;
    })();
    this.selectionFillPromise = operation.finally(() => { this.selectionFillPromise = null; });
    return this.selectionFillPromise;
  }

  clearCanvas() {
    this.lastBrushPoint = null;
    if (!this.layers.length) {
      this.maskBoundary = 0;
      this.outputMaskEditMode = false;
      this.outputMaskCanvas = null;
      this.outputMaskImg = null;
      this.manualMaskSrc = "";
      this.manualMaskEdited = false;
      this.manualMaskDirty = false;
      this.outputMaskUploadPromise = null;
      this.resetCropSessionForNewDocument();
      return;
    }
    for (const layer of this.layers) {
      if (layer.imageObjectUrl) URL.revokeObjectURL(layer.imageObjectUrl);
    }
    this.layers = [];
    this.maskBoundary = 0;
    this.outputMaskEditMode = false;
    this.outputMaskCanvas = null;
    this.outputMaskImg = null;
    this.manualMaskSrc = "";
    this.manualMaskEdited = false;
    this.manualMaskDirty = false;
    this.outputMaskUploadPromise = null;
    this.resetCropSessionForNewDocument();
    this.activeId = null;
    this.maskEditLayerId = null;
    this.pendingSmartReplaceLayerId = null;
    this.clearSmartSelection(false);
    this.clearDocumentSelection(false);
    this.updateLayerStack();
    this.draw();
    this.historyFloorIndex = -1;
    this.pushHistory();
    this.setStatus("Canvas cleared");
  }

  documentSaveName(prefix = "RMS_Compositor") {
    const mode = String(this.galleryMode || "compose")
      .replace(/[^\w-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "compose";
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "_");
    return `${prefix}_${mode}_${stamp}_${Math.round(this.docW)}x${Math.round(this.docH)}`;
  }

  renderVisibleDocumentCanvas(options = {}) {
    return this.maskPreviewCache.renderFrame(() => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(this.docW || 1));
      canvas.height = Math.max(1, Math.round(this.docH || 1));
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const bakeOpaque = !!options.bakeOpaque;
      const includeBackground = options.includeBackground ?? this.backgroundEnabled;
      if (bakeOpaque || includeBackground) {
        ctx.fillStyle = this.backgroundEnabled ? this.background : (options.fallbackBackground || "#ffffff");
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      for (const layer of this.layers) this.drawLayer(ctx, layer);
      return canvas;
    });
  }

  async saveDocumentToDisk() {
    if (this.saveDiskBtn.disabled) return;
    this.saveDiskBtn.disabled = true;
    try {
      this.setStatus("Saving canvas to disk");
      const canvas = this.renderVisibleDocumentCanvas({
        bakeOpaque: false,
        includeBackground: false,
      });
      const displayName = this.documentSaveName("RMS_Compositor");
      const result = await saveCompositorOutputDataURL(canvas.toDataURL("image/png"), displayName, {
        mode: this.galleryMode,
        format: "PNG",
      });
      await seedCompositorOutputAssets();
      this.lastDiskSave = result;
      this.setStatus(`Saved to disk: ${result.subfolder}/${result.filename}`);
    } catch (err) {
      this.setStatus(`Disk save failed: ${err.message}`);
    } finally {
      this.saveDiskBtn.disabled = false;
      this.updateActiveControls();
    }
  }

  async openDiskSaveFolder() {
    if (this.openDiskFolderBtn.disabled) return;
    this.openDiskFolderBtn.disabled = true;
    try {
      const save = this.lastDiskSave || {};
      const res = await api.fetchApi("/multinode_compositor/open_output_folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: save.filename || "",
          mode: this.galleryMode,
          format: "PNG",
        }),
      });
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "open folder failed");
      this.setStatus("Save folder opened");
    } catch (err) {
      this.setStatus(`Open folder failed: ${err.message}`);
    } finally {
      this.openDiskFolderBtn.disabled = false;
      this.updateActiveControls();
    }
  }

  async uploadLayer(layer, dataURL, options = {}) {
    const uploadVersion = (layer.uploadVersion || 0) + 1;
    layer.uploadVersion = uploadVersion;
    const baseUploadVersion = options.setBaseSrc ? (layer.baseUploadVersion || 0) + 1 : null;
    if (options.setBaseSrc) layer.baseUploadVersion = baseUploadVersion;
    try {
      const res = await api.fetchApi("/multinode_compositor/upload_layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layer_id: layer.id, image: dataURL }),
      });
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "upload failed");
      if (options.setBaseSrc && baseUploadVersion === layer.baseUploadVersion) layer.baseSrc = data.filename;
      if (uploadVersion === layer.uploadVersion) layer.src = data.filename;
      if (uploadVersion === layer.uploadVersion) layer.uploadError = null;
      this.setStatus("Layer uploaded");
      return data.filename;
    } catch (err) {
      if (uploadVersion === layer.uploadVersion) layer.uploadError = err;
      this.setStatus(`Upload failed: ${err.message}`);
      throw err;
    }
  }

  async uploadLayerBlob(layer, blob, options = {}) {
    const uploadVersion = (layer.uploadVersion || 0) + 1;
    layer.uploadVersion = uploadVersion;
    const baseUploadVersion = options.setBaseSrc ? (layer.baseUploadVersion || 0) + 1 : null;
    if (options.setBaseSrc) layer.baseUploadVersion = baseUploadVersion;
    try {
      const form = new FormData();
      form.append("layer_id", layer.id || "layer");
      form.append("image", blob, `${layer.id || "layer"}.png`);
      const res = await api.fetchApi("/multinode_compositor/upload_layer", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "upload failed");
      if (options.setBaseSrc && baseUploadVersion === layer.baseUploadVersion) layer.baseSrc = data.filename;
      if (uploadVersion === layer.uploadVersion) layer.src = data.filename;
      if (uploadVersion === layer.uploadVersion) layer.uploadError = null;
      this.setStatus("Layer uploaded");
      return data.filename;
    } catch (err) {
      if (uploadVersion === layer.uploadVersion) layer.uploadError = err;
      this.setStatus(`Upload failed: ${err.message}`);
      throw err;
    }
  }

  async uploadAuxBlob(blob, layerId, label = "aux") {
    const form = new FormData();
    form.append("layer_id", `${layerId || "layer"}_${label}`);
    form.append("image", blob, `${layerId || "layer"}_${label}.png`);
    const res = await api.fetchApi("/multinode_compositor/upload_layer", {
      method: "POST",
      body: form,
    });
    const data = await res.json();
    if (data.status !== "ok") throw new Error(data.message || "upload failed");
    return data.filename;
  }

  async runSmartSelection() {
    const layer = this.activeLayer();
    if (!layer || this.smartSelection.layerId !== layer.id) return;
    if (!this.segmentationModel) {
      this.setStatus("No compatible SAM models found");
      return;
    }
    if (!this.smartSelection.positive.length) {
      this.setStatus("Add a positive point first");
      this.updateSmartControls();
      return;
    }

    const requestVersion = ++this.smartRequestVersion;
    this.smartBusy = true;
    this.updateSmartControls();
    this.setStatus("SAM segmentation");
    this.setOperationOverlay(true, this.t("segmentingObject"));
    try {
      const res = await api.fetchApi("/multinode_compositor/segment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: this.layerCurrentDataURL(layer),
          model: this.segmentationModel,
          positive: this.smartSelection.positive,
          negative: this.smartSelection.negative,
          refine_iterations: 2,
        }),
      });
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "segmentation failed");
      if (requestVersion !== this.smartRequestVersion || this.smartSelection.layerId !== layer.id) return;

      const foregroundImg = await loadImage(data.image);
      const tintCanvas = document.createElement("canvas");
      tintCanvas.width = layer.naturalWidth;
      tintCanvas.height = layer.naturalHeight;
      const tintCtx = tintCanvas.getContext("2d");
      tintCtx.clearRect(0, 0, tintCanvas.width, tintCanvas.height);
      tintCtx.drawImage(foregroundImg, 0, 0, tintCanvas.width, tintCanvas.height);
      const bounds = samMaskBounds(
        tintCtx.getImageData(0, 0, tintCanvas.width, tintCanvas.height).data,
        tintCanvas.width, tintCanvas.height, this.smartSelection.positive,
      );
      tintCtx.globalCompositeOperation = "source-in";
      tintCtx.fillStyle = "rgba(84, 220, 190, .52)";
      tintCtx.fillRect(0, 0, tintCanvas.width, tintCanvas.height);
      tintCtx.globalCompositeOperation = "source-over";

      this.smartSelection.foregroundDataURL = data.image;
      this.smartSelection.foregroundImg = foregroundImg;
      this.smartSelection.tintCanvas = tintCanvas;
      this.smartSelection.bounds = bounds;
      this.setStatus("SAM selection ready");
      this.drawSelection();
    } catch (err) {
      if (requestVersion === this.smartRequestVersion) {
        this.setStatus(`SAM segmentation failed: ${err.message}`);
      }
    } finally {
      if (requestVersion === this.smartRequestVersion) {
        this.smartBusy = false;
        this.setOperationOverlay(false);
        this.updateSmartControls();
      }
    }
  }

  async createSmartSelectionLayer() {
    const source = this.activeLayer();
    const selection = this.smartSelection;
    if (!source || selection.layerId !== source.id || !selection.foregroundDataURL || !selection.foregroundImg) return;

    const id = `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const layer = {
      id,
      name: `${source.name || "Layer"} Selection`,
      src: "",
      imageSrc: selection.foregroundDataURL,
      dataURL: selection.foregroundDataURL,
      originalDataURL: selection.foregroundDataURL,
      baseDataURL: selection.foregroundDataURL,
      baseSrc: "",
      baseImg: selection.foregroundImg,
      baseCanvas: null,
      editCanvas: null,
      editCtx: null,
      imageObjectUrl: null,
      img: selection.foregroundImg,
      cx: source.cx,
      cy: source.cy,
      scaleX: source.scaleX,
      scaleY: source.scaleY,
      rotation: source.rotation || 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: "Normal",
      isBackground: false,
      includeInMask: true,
      naturalWidth: source.naturalWidth,
      naturalHeight: source.naturalHeight,
      perspective: source.perspective ? {
        points: source.perspective.points.map((point) => ({ x: point.x, y: point.y })),
        sourceBounds: source.perspective.sourceBounds ? { ...source.perspective.sourceBounds } : null,
        committed: source.perspective.committed === true,
      } : null,
    };
    layer.uploadPromise = this.uploadLayer(layer, selection.foregroundDataURL, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    this.layers.push(layer);
    this.activeId = layer.id;
    this.selectedLayerIds = new Set([layer.id]);
    this.clearSmartSelection(false);
    this.updateActiveControls();
    this.updateLayerStack();
    this.draw();
    try {
      await layer.uploadPromise;
      this.pushHistory();
      this.setTool("select");
      this.setStatus("SAM object layer created");
    } catch (err) {
      this.setStatus(`SAM layer upload failed: ${err.message}`);
    }
  }

  smartMaskCanvasFromSelection(source, foreground) {
    if (!source || !foreground) return null;
    const localMask = document.createElement("canvas");
    localMask.width = Math.max(1, source.naturalWidth || foreground.naturalWidth || foreground.width || 1);
    localMask.height = Math.max(1, source.naturalHeight || foreground.naturalHeight || foreground.height || 1);
    const localCtx = localMask.getContext("2d");
    localCtx.clearRect(0, 0, localMask.width, localMask.height);
    // SAM returns the source pixels with its alpha channel set to the selected
    // object.  Turn that alpha into an opaque white layer while keeping its
    // antialiased edge exactly intact.
    localCtx.drawImage(foreground, 0, 0, localMask.width, localMask.height);
    localCtx.globalCompositeOperation = "source-in";
    localCtx.fillStyle = "#ffffff";
    localCtx.fillRect(0, 0, localMask.width, localMask.height);
    localCtx.globalCompositeOperation = "source-over";
    return localMask;
  }

  async createSmartSelectionMaskLayer() {
    const source = this.activeLayer();
    const selection = this.smartSelection;
    const foreground = selection.foregroundImg;
    if (!source || selection.layerId !== source.id || !selection.foregroundDataURL || !foreground) return;

    const localMask = this.smartMaskCanvasFromSelection(source, foreground);
    if (!localMask) return;
    const dataURL = localMask.toDataURL("image/png");
    const maskImg = await loadImage(dataURL);
    const layer = {
      id: `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: `${source.name || "Layer"} SAM Mask`,
      src: "",
      imageSrc: dataURL,
      dataURL,
      originalDataURL: dataURL,
      baseDataURL: dataURL,
      baseSrc: "",
      baseImg: maskImg,
      baseCanvas: null,
      editCanvas: null,
      editCtx: null,
      imageObjectUrl: null,
      img: maskImg,
      cx: source.cx,
      cy: source.cy,
      scaleX: source.scaleX,
      scaleY: source.scaleY,
      rotation: source.rotation || 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: "Normal",
      isBackground: false,
      includeInMask: true,
      naturalWidth: localMask.width,
      naturalHeight: localMask.height,
      perspective: source.perspective ? {
        points: source.perspective.points.map((point) => ({ x: point.x, y: point.y })),
        sourceBounds: source.perspective.sourceBounds ? { ...source.perspective.sourceBounds } : null,
        committed: source.perspective.committed === true,
      } : null,
    };
    layer.uploadPromise = this.uploadLayer(layer, dataURL, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    this.layers.push(layer);
    this.activeId = layer.id;
    this.selectedLayerIds = new Set([layer.id]);
    this.clearSmartSelection(false);
    this.updateActiveControls();
    this.updateLayerStack();
    this.draw();
    try {
      await layer.uploadPromise;
      this.pushHistory();
      this.setTool("select");
      this.setStatus("SAM mask layer created");
    } catch (err) {
      this.setStatus(`SAM mask upload failed: ${err.message}`);
    }
  }

  buildSelectionEdge(maskCanvas) {
    const width = maskCanvas.width;
    const height = maskCanvas.height;
    const srcCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
    const src = srcCtx.getImageData(0, 0, width, height);
    const edgeCanvas = document.createElement("canvas");
    edgeCanvas.width = width;
    edgeCanvas.height = height;
    const edgeCtx = edgeCanvas.getContext("2d");
    const edge = edgeCtx.createImageData(width, height);
    edgeCanvas.selectionPath = new Path2D();
    let left = width, top = height, right = 0, bottom = 0;
    const alphaAt = (x, y) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return 0;
      return src.data[(y * width + x) * 4 + 3];
    };
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (alphaAt(x, y) < 128) continue;
        if (
          alphaAt(x - 1, y) >= 128
          && alphaAt(x + 1, y) >= 128
          && alphaAt(x, y - 1) >= 128
          && alphaAt(x, y + 1) >= 128
        ) {
          continue;
        }
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
        const path = edgeCanvas.selectionPath;
        for (const [nx, ny, ax, ay, bx, by] of [[x-1,y,x,y,x,y+1],[x+1,y,x+1,y,x+1,y+1],[x,y-1,x,y,x+1,y],[x,y+1,x,y+1,x+1,y+1]]) {
          if (alphaAt(nx, ny) < 128) { path.moveTo(ax, ay); path.lineTo(bx, by); }
        }
        const index = (y * width + x) * 4;
        const light = ((x + y) % 10) < 5;
        edge.data[index] = light ? 255 : 20;
        edge.data[index + 1] = light ? 255 : 20;
        edge.data[index + 2] = light ? 255 : 20;
        edge.data[index + 3] = 255;
      }
    }
    edgeCanvas.selectionBounds = right > left ? { left, top, right, bottom } : null;
    edgeCtx.putImageData(edge, 0, 0);
    return edgeCanvas;
  }

  async removeBackground() {
    const layer = this.activeLayer();
    if (!layer) return;
    const lifecycleVersion = this.lifecycleVersion;
    this.setStatus("BiRefNet processing");
    this.setOperationOverlay(true, this.t("removingBackground"));
    this.removeBgBtn.disabled = true;
    try {
      // RMBG must operate on the current layer-local pixels, not the old
      // originalDataURL and not a document-space rendering. The alpha-bounds
      // correction below is transformed through the layer exactly once; a
      // document-space source would apply cx/cy a second time after Crop In.
      const source = this.layerCurrentDataURL(layer);
      const res = await api.fetchApi("/multinode_compositor/remove_bg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: source, model: this.bgModel }),
      });
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "remove bg failed");
      const cropped = await this.cropDataUrlToAlphaBounds(data.image);
      const img = await loadImage(cropped.dataURL);
      if (!this.isAlive(lifecycleVersion) || !this.layers.includes(layer)) return;
      // Cropping changes layer-local coordinates. Rebase a deformed source
      // through its existing mapping before replacing the bitmap, otherwise
      // its old quad stretches the smaller cutout back to the old frame.
      if (cropped.cropped && this.layerHasDeform(layer)) {
        const oldBounds = normalizePerspectiveSourceBounds(layer.perspective.sourceBounds, layer.naturalWidth, layer.naturalHeight);
        const left = Math.max(cropped.x, oldBounds.x);
        const top = Math.max(cropped.y, oldBounds.y);
        const right = Math.min(cropped.x + cropped.width, oldBounds.x + oldBounds.width);
        const bottom = Math.min(cropped.y + cropped.height, oldBounds.y + oldBounds.height);
        if (right > left && bottom > top) {
          const local = [[left, top], [right, top], [right, bottom], [left, bottom]];
          const points = local.map(([x, y]) => this.layerLocalToCanvas(layer, x, y));
          const resetLayer = layer.perspective.resetPoints?.length === 4
            ? { ...layer, perspective: { ...layer.perspective, points: layer.perspective.resetPoints } } : null;
          const resetPoints = resetLayer ? local.map(([x, y]) => this.layerLocalToCanvas(resetLayer, x, y)) : null;
          if (points.every(Boolean)) {
            layer.perspective = {
              ...layer.perspective, points,
              sourceBounds: { x: left - cropped.x, y: top - cropped.y, width: right - left, height: bottom - top },
              ...(resetPoints?.every(Boolean) ? { resetPoints } : {}),
            };
          }
        }
      }
      if (layer.imageObjectUrl) {
        URL.revokeObjectURL(layer.imageObjectUrl);
        layer.imageObjectUrl = null;
      }
      layer.img = img;
      layer.imageSrc = cropped.dataURL;
      layer.dataURL = cropped.dataURL;
      layer.originalDataURL = cropped.dataURL;
      layer.baseDataURL = cropped.dataURL;
      layer.baseImg = img;
      layer.baseCanvas = null;
      layer.editCanvas = null;
      layer.editCtx = null;
      layer.brushMaskCanvas = null;
      delete layer.savedBrushMask;
      layer.brushMaskCtx = null;
      layer.brushMaskImg = null;
      layer.brushMaskSrc = null;
      layer.isBackground = false;
      layer.includeInMask = true;
      layer.naturalWidth = img.naturalWidth || img.width;
      layer.naturalHeight = img.naturalHeight || img.height;
      layer._alphaContentBounds = null;
      layer._perspectiveSourceCache = null;
      if (cropped.cropped) {
        const sx = Number(layer.scaleX) || 1;
        const sy = Number(layer.scaleY) || 1;
        const rotation = (Number(layer.rotation) || 0) * Math.PI / 180;
        const offsetX = (cropped.x + cropped.width / 2) - cropped.sourceWidth / 2;
        const offsetY = (cropped.y + cropped.height / 2) - cropped.sourceHeight / 2;
        const localX = offsetX * sx;
        const localY = offsetY * sy;
        layer.cx += localX * Math.cos(rotation) - localY * Math.sin(rotation);
        layer.cy += localX * Math.sin(rotation) + localY * Math.cos(rotation);
      }
      layer.uploadPromise = this.uploadLayer(layer, cropped.dataURL, { setBaseSrc: true });
      layer.baseUploadPromise = layer.uploadPromise;
      this.activeId = layer.id;
      this.selectedLayerIds = new Set([layer.id]);
      this.outputMaskEditMode = false;
      this.maskEditLayerId = null;
      this.layerOutputMaskBtn?.classList.remove("is-active");
      this.setTool("select");
      this.updateActiveControls();
      this.draw();
      this.updateLayerStack();
      await layer.uploadPromise;
      if (!this.isAlive(lifecycleVersion) || !this.layers.includes(layer)) return;
      this.updateLayerStack();
      this.pushHistory();
      this.setStatus("Background removed");
    } catch (err) {
      this.setStatus(`Remove BG failed: ${err.message}`);
    } finally {
      this.setOperationOverlay(false);
      this.removeBgBtn.disabled = this.bgModels.length === 0;
    }
  }

  async cropDataUrlToAlphaBounds(dataURL) {
    const img = await loadImage(dataURL);
    const sourceWidth = Math.max(1, img.naturalWidth || img.width || 1);
    const sourceHeight = Math.max(1, img.naturalHeight || img.height || 1);
    const canvas = document.createElement("canvas");
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, sourceWidth, sourceHeight);
    const imageData = ctx.getImageData(0, 0, sourceWidth, sourceHeight);
    const data = imageData.data;
    let minX = sourceWidth;
    let minY = sourceHeight;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < sourceHeight; y++) {
      for (let x = 0; x < sourceWidth; x++) {
        if (data[(y * sourceWidth + x) * 4 + 3] <= 1) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX || maxY < minY) {
      return { dataURL, cropped: false, x: 0, y: 0, width: sourceWidth, height: sourceHeight, sourceWidth, sourceHeight };
    }
    const pad = 2;
    const x = clamp(minX - pad, 0, sourceWidth - 1);
    const y = clamp(minY - pad, 0, sourceHeight - 1);
    const right = clamp(maxX + 1 + pad, 1, sourceWidth);
    const bottom = clamp(maxY + 1 + pad, 1, sourceHeight);
    const width = Math.max(1, right - x);
    const height = Math.max(1, bottom - y);
    if (x === 0 && y === 0 && width === sourceWidth && height === sourceHeight) {
      return { dataURL, cropped: false, x, y, width, height, sourceWidth, sourceHeight };
    }
    const croppedCanvas = document.createElement("canvas");
    croppedCanvas.width = width;
    croppedCanvas.height = height;
    croppedCanvas.getContext("2d").drawImage(canvas, x, y, width, height, 0, 0, width, height);
    return {
      dataURL: croppedCanvas.toDataURL("image/png"),
      cropped: true,
      x,
      y,
      width,
      height,
      sourceWidth,
      sourceHeight,
    };
  }

  setOperationOverlay(visible, text = "") {
    if (!this.operationOverlay) return;
    this.operationOverlay.textContent = visible ? text : "";
    this.operationOverlay.classList.toggle("is-visible", !!visible);
    this.viewport?.setAttribute("aria-busy", visible ? "true" : "false");
  }

  activeLayer() {
    if (this.layerIndexSource === this.layers && this.layerById?.size === this.layers.length) return this.layerById.get(this.activeId) || null;
    return this.layers.find((layer) => layer.id === this.activeId) || null;
  }

  hoveredLayer() {
    const layer = this.layers.find((item) => item.id === this.hoveredLayerId) || null;
    return layer && layer.visible !== false && !layer.locked && !layer.missingImage ? layer : null;
  }

  setHoveredLayer(layer = null) {
    const nextId = layer && layer.visible !== false && !layer.locked && !layer.missingImage
      ? layer.id
      : null;
    if (nextId === this.hoveredLayerId) return;
    this.layerRowById?.get(this.hoveredLayerId)?.classList.remove("is-hovered");
    this.hoveredLayerId = nextId;
    this.layerRowById?.get(nextId)?.classList.add("is-hovered");
    this.queueSelectionDraw();
  }

  selectLayer(id, part = "image", preserveRangeAnchor = false) {
    if (this.activeId !== id && this.smartSelection.layerId && this.smartSelection.layerId !== id) {
      this.clearSmartSelection(false);
    }
    this.activeId = id;
    this.selectedLayerIds = new Set(id ? [id] : []);
    if (!preserveRangeAnchor) this.layerSelectionAnchorId = id;
    const active = this.activeLayer();
    const shape = this.activeShapeItemFor(active);
    if (shape?.shape?.color) this.shapeSettings.color = shape.shape.color;
    if (shape?.shape?.renderMode) this.shapeSettings.renderMode = shape.shape.renderMode;
    if (active?.brushColor) this.brush.color = active.brushColor;
    if (active?.emptyPaintLayer) this.brush.size = clamp(Math.round(Number(active.brushSize) || this.brush.size), 2, 300);
    if (active?.textLayer) {
      this.textSettings = {
        ...this.textSettings,
        size: active.textLayer.size || this.textSettings.size,
        color: active.textLayer.color || this.textSettings.color,
        bend: active.textLayer.bend || 0,
        outline: active.textLayer.outline || 0,
        outlineColor: active.textLayer.outlineColor || this.textSettings.outlineColor,
        fontFamily: active.textLayer.fontFamily || this.textSettings.fontFamily,
      };
    }
    if (part === "mask") {
      const layer = active;
      if (layer && !layer.missingImage) {
        const hadMask = this.layerHasMask(layer);
        this.ensureLayerMaskCanvas(layer);
        this.maskEditLayerId = id;
        this.setTool("brush");
        this.setStatus("Layer mask selected: LMB paints white, middle mouse paints black");
        if (!hadMask) this.pushHistory();
      }
    } else {
      this.maskEditLayerId = null;
    }
    this.updateActiveControls();
    if (part === "mask") { this.updateLayerStack(); this.draw(); }
    else { this.updateLayerSelection(); this.drawSelection(); }
  }

  toggleLayerSelection(id) {
    const deselect = this.embedded && this.activeId === id
      && !this.maskEditLayerId && this.selectedLayerIds.size <= 1;
    this.selectLayer(deselect ? null : id);
  }

  addLayerToSelection(id) {
    const layer = this.layers.find((item) => item.id === id);
    if (!layer) return;
    if (this.activeId !== id && this.smartSelection.layerId && this.smartSelection.layerId !== id) {
      this.clearSmartSelection(false);
    }
    this.activeId = id;
    this.maskEditLayerId = null;
    this.selectedLayerIds.add(id);
    this.layerSelectionAnchorId = id;
    const active = this.activeLayer();
    const shape = this.activeShapeItemFor(active);
    if (shape?.shape?.color) this.shapeSettings.color = shape.shape.color;
    if (shape?.shape?.renderMode) this.shapeSettings.renderMode = shape.shape.renderMode;
    if (active?.brushColor) this.brush.color = active.brushColor;
    if (active?.emptyPaintLayer) this.brush.size = clamp(Math.round(Number(active.brushSize) || this.brush.size), 2, 300);
    if (active?.textLayer) {
      this.textSettings = {
        ...this.textSettings,
        size: active.textLayer.size || this.textSettings.size,
        color: active.textLayer.color || this.textSettings.color,
        bend: active.textLayer.bend || 0,
        outline: active.textLayer.outline || 0,
        outlineColor: active.textLayer.outlineColor || this.textSettings.outlineColor,
        fontFamily: active.textLayer.fontFamily || this.textSettings.fontFamily,
      };
    }
    this.updateActiveControls();
    this.updateLayerSelection();
    this.drawSelection();
  }

  selectLayerRange(id) {
    const anchorIndex = this.layers.findIndex((layer) => layer.id === this.layerSelectionAnchorId);
    const targetIndex = this.layers.findIndex((layer) => layer.id === id);
    if (anchorIndex < 0 || targetIndex < 0) {
      this.selectLayer(id);
      return;
    }
    this.selectLayer(id, "image", true);
    const start = Math.min(anchorIndex, targetIndex);
    const end = Math.max(anchorIndex, targetIndex);
    this.selectedLayerIds = new Set(this.layers.slice(start, end + 1).map((layer) => layer.id));
    this.updateActiveControls();
    this.updateLayerSelection();
    this.drawSelection();
  }

  updateLayerSelectionUI() {
    if (!this.layerStack) return;
    this.layerStack.classList.toggle("has-mask-selection", !!this.maskEditLayerId);
    for (const row of this.layerStack.querySelectorAll(".rms-ic-layer-row")) {
      const id = row.dataset.layerId;
      row.classList.toggle("is-multi-selected", !!id && this.selectedLayerIds.has(id));
      row.classList.toggle("is-active", id === this.activeId);
      row.classList.toggle("is-mask-editing", id === this.maskEditLayerId);
      row.querySelector(".rms-ic-layer-mask-preview, .rms-ic-mask-thumb")?.classList.toggle("is-active", id === this.maskEditLayerId);
      if (this.embedded) row.querySelector(".rms-ic-layer-main")?.setAttribute("aria-pressed", String(id === this.activeId && this.maskEditLayerId !== id));
    }
    this.layerSelectedRows = new Set([...this.selectedLayerIds,this.activeId,this.maskEditLayerId].filter(Boolean));
  }

  startLayerMarquee(event) {
    this.layerGestureCleanup?.();
    const origin = { x: event.clientX, y: event.clientY };
    const additive = !!(event.ctrlKey || event.metaKey);
    const initialIds = additive ? new Set(this.selectedLayerIds) : new Set();
    const startedOnLayer = !!event.target?.closest?.(".rms-ic-layer-row");
    const marquee = document.createElement("div");
    marquee.className = "rms-ic-layer-marquee";
    let didMove = false;

    const apply = (pointerEvent) => {
      const left = Math.min(origin.x, pointerEvent.clientX);
      const top = Math.min(origin.y, pointerEvent.clientY);
      const right = Math.max(origin.x, pointerEvent.clientX);
      const bottom = Math.max(origin.y, pointerEvent.clientY);
      Object.assign(marquee.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${Math.max(1, right - left)}px`,
        height: `${Math.max(1, bottom - top)}px`,
      });
      const selected = new Set(initialIds);
      for (const row of this.layerStack.querySelectorAll(".rms-ic-layer-row")) {
        const rect = row.getBoundingClientRect();
        const intersects = rect.right >= left && rect.left <= right
          && rect.bottom >= top && rect.top <= bottom;
        if (intersects) selected.add(row.dataset.layerId);
      }
      this.selectedLayerIds = selected;
      if (!this.selectedLayerIds.has(this.activeId)) {
        this.activeId = this.selectedLayerIds.values().next().value || null;
      }
      this.updateLayerSelectionUI();
    };

    const onMove = (pointerEvent) => {
      if (!didMove && Math.hypot(pointerEvent.clientX - origin.x, pointerEvent.clientY - origin.y) < 4) return;
      if (!didMove) {
        didMove = true;
        document.body.appendChild(marquee);
      }
      apply(pointerEvent);
      pointerEvent.preventDefault();
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", cleanup, true);
      window.removeEventListener("blur", cleanup, true);
      marquee.remove();
      if (this.layerGestureCleanup === cleanup) this.layerGestureCleanup = null;
    };
    const onUp = (pointerEvent) => {
      cleanup();
      if (this.closed) return;
      if (didMove) apply(pointerEvent);
      if (didMove) {
        this.updateActiveControls();
        this.draw();
        // Prevent the click generated after pointerup from collapsing the
        // marquee selection back to the single row where the drag began.
        this.suppressNextLayerClick = true;
        window.setTimeout(() => { this.suppressNextLayerClick = false; }, 0);
      } else if (!startedOnLayer && !additive) {
        this.selectLayer(null);
      }
    };
    this.layerGestureCleanup = cleanup;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", cleanup, true);
    window.addEventListener("blur", cleanup, true);
  }

  updateActiveControls() {
    const layer = this.activeLayer();
    const has = !!layer;
    const editable = has && !layer.missingImage;
    this.deformTool.disabled = !editable || !!layer.locked;
    if (this.deformTool.disabled && this.tool === "deform") this.setTool("select");
    this.removeBgBtn.disabled = !editable;
    this.duplicateBtn.disabled = !editable;
    this.deleteBtn.disabled = !has;
    this.clearBtn.disabled = false;
    this.layerClearOutputMaskBtn.disabled = !this.outputMaskEditMode;
    this.saveDiskBtn.disabled = false;
    this.openDiskFolderBtn.disabled = false;
    this.adjustSizeBtn.disabled = !editable;
    this.mirrorHBtn.disabled = !editable;
    this.mirrorVBtn.disabled = !editable;
    this.layerUpBtn.disabled = !has;
    this.layerDownBtn.disabled = !has;
    this.layerCreateMaskBtn.disabled = !editable;
    this.layerDeleteMaskBtn.disabled = !(editable && this.maskEditLayerId === layer?.id && this.layerHasMask(layer));
    const deformChanged = editable && this.layerDeformChanged(layer);
    this.resetDeformBtn.disabled = !deformChanged;
    this.opacityInput.disabled = !editable;
    this.blurInput.disabled = !editable;
    this.blendSelect.disabled = !editable;
    this.updateEraserControls();
    this.updateBrushControls();
    this.updateSmartControls();
    if (layer) {
      this.opacityInput.value = Math.round((layer.opacity ?? 1) * 100);
      this.blurInput.value = String(Math.round(Math.max(0, Number(layer.blur) || 0)));
      this.blendSelect.value = layer.blendMode || "Normal";
    }
  }

  updateMaskStatusBadge() {
    if (!this.maskStatusBadge || !this.maskStatusText) return;
    const layer = this.activeLayer();
    const isActive = !!layer
      && this.maskEditLayerId === layer.id
      && this.layerHasMask(layer);
    const label = this.t(isActive ? "maskActive" : "maskOff");
    this.maskStatusBadge.classList.toggle("is-active", isActive);
    this.maskStatusBadge.dataset.state = isActive ? "active" : "off";
    this.maskStatusBadge.setAttribute("aria-label", label);
    this.maskStatusText.textContent = label;
  }

  setLayoutFullscreen(enabled) {
    this.layoutFullscreen = enabled !== false;
    if (!this.layoutToggleBtn) return;
    const action = this.layoutFullscreen ? "compact" : "fullscreen";
    this.layoutToggleBtn.innerHTML = studioIcon(this.layoutFullscreen ? "arrows-in" : "arrows-out");
    this.layoutToggleBtn.title = `Switch Edit to ${action} mode`;
    this.layoutToggleBtn.setAttribute("aria-label", this.layoutToggleBtn.title);
    this.layoutToggleBtn.setAttribute("aria-pressed", String(this.layoutFullscreen));
  }

  updateCanvasDimensionsBadge() {
    if (!this.canvasDimensionsBadge) return;
    const label = `${this.docW}×${this.docH}`;
    this.canvasDimensionsBadge.textContent = label;
    this.canvasDimensionsBadge.title = `Canvas: ${label}`;
    this.canvasDimensionsBadge.setAttribute("aria-label", `Canvas size ${label}`);
  }

  currentMaskBoundary() {
    if (!this.contextBoundaryEnabled) return 0;
    return clamp(Math.round(Number(this.maskBoundary) || 0), 0, this.layers.length);
  }

  startMaskBoundaryDrag(event) {
    if (!this.contextBoundaryEnabled || event.button !== 0) return;
    this.layerGestureCleanup?.();
    event.preventDefault();
    event.stopPropagation();
    let changed = false;
    const update = (pointerEvent) => {
      const rows = [...this.layerStack.querySelectorAll(".rms-ic-layer-row")];
      const rowsAbove = rows.filter((row) => {
        const rect = row.getBoundingClientRect();
        return pointerEvent.clientY >= rect.top + rect.height / 2;
      }).length;
      const nextBoundary = clamp(this.layers.length - rowsAbove, 0, this.layers.length);
      if (nextBoundary === this.maskBoundary) return;
      this.maskBoundary = nextBoundary;
      changed = true;
      this.updateLayerStack();
    };
    const onMove = (pointerEvent) => {
      update(pointerEvent);
      pointerEvent.preventDefault();
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("blur", onUp, true);
      if (this.layerGestureCleanup === cleanup) this.layerGestureCleanup = null;
    };
    const onUp = () => {
      cleanup();
      if (this.closed || !changed) return;
      this.maskBoundary = this.currentMaskBoundary();
      this.pushHistory();
      this.setStatus("Context boundary moved");
    };
    this.layerGestureCleanup = cleanup;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    window.addEventListener("blur", onUp, true);
  }

  layerPreviewUrl(layer) {
    const preview = this.layerPreviews?.get(layer);
    return preview && preview.source === (layer.editCanvas || layer.img) && preview.version === (layer.editVersion || 0)
      ? preview.url : "";
  }

  publishLayerPreview(layer) {
    const source = layer.editCanvas || layer.img;
    if (!source?.width || !source.height || this.closed) return;
    // Thumbnails are UI-only. Never replace imageSrc/baseSrc with a reduced
    // image: those are also consumed by saving, restoration and generation.
    const scale = Math.min(1, 256 / Math.max(source.width, source.height));
    const preview = document.createElement("canvas");
    preview.width = Math.max(1, Math.round(source.width * scale));
    preview.height = Math.max(1, Math.round(source.height * scale));
    preview.getContext("2d").drawImage(source, 0, 0, preview.width, preview.height);
    const url = preview.toDataURL("image/png");
    this.layerPreviews ||= new WeakMap();
    this.layerPreviews.set(layer, {source, version:layer.editVersion || 0, url});
    // Keep row focus and handlers intact; only the image changes at stroke end.
    for (const row of this.layerStack.querySelectorAll(".rms-ic-layer-row")) {
      if (row.dataset.layerId === layer.id) row.querySelector(".rms-ic-thumb").src = url;
    }
    this.opts?.onLayersChanged?.();
  }

  updateLayerSelection() {
    if (!this.layerRowById || this.layerRowById.size !== this.layers.length) { this.updateLayerStack(); return; }
    this.opts?.onLayersChanged?.();
    this.layerStack.classList.toggle("has-mask-selection", !!this.maskEditLayerId);
    const next = new Set([...this.selectedLayerIds,this.activeId,this.maskEditLayerId].filter(Boolean));
    for (const id of new Set([...(this.layerSelectedRows || []),...next])) {
      const row = this.layerRowById.get(id);
      if (!row) continue;
      row.classList.toggle("is-active",id === this.activeId);
      row.classList.toggle("is-multi-selected",this.selectedLayerIds.has(id));
      row.classList.toggle("is-mask-editing",id === this.maskEditLayerId);
      row.querySelector(".rms-ic-layer-mask-preview, .rms-ic-mask-thumb")?.classList.toggle("is-active",id === this.maskEditLayerId);
      row.querySelector(".rms-ic-layer-main")?.setAttribute("aria-pressed",String(id === this.activeId && id !== this.maskEditLayerId));
    }
    this.layerSelectedRows = next;
    this.updateMaskStatusBadge();
  }

  updateLayerStack() {
    this.layerStack.classList.toggle("has-mask-selection", !!this.maskEditLayerId);
    this.layerIndexSource = this.layers;
    this.layerById = new Map(this.layers.map(layer => [layer.id,layer]));
    this.layerRowById = new Map();
    this.layerSelectedRows = new Set([...this.selectedLayerIds,this.activeId,this.maskEditLayerId].filter(Boolean));
    this.opts?.onLayersChanged?.();
    const focused = document.activeElement;
    const focusedRow = this.layerStack.contains(focused) ? focused.closest(".rms-ic-layer-row") : null;
    const focusedPart = focusedRow && [".rms-ic-layer-vis", ".rms-ic-layer-main", ".rms-ic-layer-mask-preview", ".rms-ic-layer-smart", ".rms-ic-layer-replace-fill"]
      .find((selector) => focused.matches(selector));
    let restoreFocus = null;
    this.maskPreviewCache.retain(this.layers);
    this.updateMaskStatusBadge();
    this.layerOutputMaskBtn?.classList.toggle("is-active", this.outputMaskEditMode);
    this.layerStack.textContent = "";
    const display = [...this.layers].reverse();
    const hoveredLayer = this.hoveredLayer();
    if (!hoveredLayer) this.hoveredLayerId = null;
    const maskBoundary = this.currentMaskBoundary();
    const appendEmptyCategory = (context) => {
      const empty = document.createElement("div");
      empty.className = "rms-ic-layer-empty-category";
      empty.dataset.contextSide = context ? "context" : "target";
      empty.textContent = context ? "Context" : "Reference";
      empty.addEventListener("dragover", (event) => {
        if (!this.dragLayerId) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        empty.classList.add("is-drop-target");
      });
      empty.addEventListener("dragleave", () => empty.classList.remove("is-drop-target"));
      empty.addEventListener("drop", (event) => {
        const id = this.dragLayerId || event.dataTransfer?.getData("application/x-rms-layer-id");
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        const index = this.layers.findIndex((layer) => layer.id === id);
        if (index >= 0 && (index < this.currentMaskBoundary()) !== context) this.moveLayerAcrossMaskBoundary(id);
        this.dragLayerId = null;
      });
      this.layerStack.appendChild(empty);
    };
    if (this.contextBoundaryEnabled && maskBoundary === this.layers.length) appendEmptyCategory(false);
    const appendMaskBoundary = () => {
      const boundary = document.createElement("div");
      boundary.className = "rms-ic-mask-boundary";
      boundary.textContent = "KONTEXT IMAGE";
      boundary.title = "Drag to choose which layers are context";
      boundary.addEventListener("pointerdown", (event) => this.startMaskBoundaryDrag(event));
      this.layerStack.appendChild(boundary);
    };
    if (this.contextBoundaryEnabled && maskBoundary === this.layers.length) appendMaskBoundary();
    for (const [displayIndex, layer] of display.entries()) {
      const row = document.createElement("div");
      row.className = `rms-ic-layer-row ${layer.id === this.activeId ? "is-active" : ""} ${this.selectedLayerIds.has(layer.id) ? "is-multi-selected" : ""} ${layer.id === hoveredLayer?.id ? "is-hovered" : ""}`;
      row.draggable = false;
      row.dataset.layerId = layer.id;
      const rectangle = !this.embedded ? this.activeShapeItemFor(layer, null, "rectangle") : null;
      row.innerHTML = this.embedded
        ? `
          <div class="rms-ic-layer-actions">
            <button class="rms-ic-layer-action rms-ic-layer-vis" type="button" title="Visibility">${icon(layer.visible === false ? "eyeOff" : "eye")}</button>
          </div>
          <div class="rms-ic-layer-main">
            <img class="rms-ic-thumb" alt="">
            <div class="rms-ic-layer-text">
              <div class="rms-ic-layer-name"></div>
              <div class="rms-ic-layer-meta"></div>
            </div>
          </div>
          <div class="rms-ic-layer-mask-preview" role="button" tabindex="0" title="Layer mask preview" aria-label="Layer mask preview"></div>
        `
        : `
          <div class="rms-ic-layer-main">
            <img class="rms-ic-thumb" alt="">
            <img class="rms-ic-mask-thumb" alt="Mask" title="Layer mask">
            <button class="rms-ic-layer-action rms-ic-layer-smart is-muted" type="button" title="Replace image, keep transform">${icon("smart")}</button>
            <div class="rms-ic-layer-text">
              <div class="rms-ic-layer-name"></div>
              <div class="rms-ic-layer-meta"></div>
              <button class="rms-ic-layer-replace-fill ${rectangle ? "is-visible" : ""}" type="button">${this.t("replaceFill")}</button>
            </div>
          </div>
          <button class="rms-ic-layer-action rms-ic-layer-vis" type="button" title="Visibility">${icon(layer.visible === false ? "eyeOff" : "eye")}</button>
        `;
      row.querySelector(".rms-ic-thumb").src = this.layerPreviewUrl(layer) || layer.imageSrc || viewUrl(layer.src);
      const maskThumb = row.querySelector(".rms-ic-mask-thumb");
      row.classList.toggle("is-mask-editing", this.maskEditLayerId === layer.id);
      const maskPreview = row.querySelector(".rms-ic-layer-mask-preview");
      const hasLayerMask = this.layerHasMask(layer);
      if (maskThumb) {
        maskThumb.classList.toggle("is-active", this.maskEditLayerId === layer.id);
        maskThumb.style.display = hasLayerMask ? "block" : "none";
        if (hasLayerMask) maskThumb.src = this.layerMaskPreviewDataURL(layer);
        else maskThumb.removeAttribute("src");
      }
      if (maskPreview) {
        maskPreview.style.backgroundImage = hasLayerMask
          ? `url("${this.layerMaskPreviewDataURL(layer)}")`
          : "none";
        maskPreview.classList.toggle("has-mask", hasLayerMask);
        maskPreview.classList.toggle("is-active", this.maskEditLayerId === layer.id);
        maskPreview.title = hasLayerMask ? "Layer mask preview" : "Create layer mask";
        maskPreview.setAttribute("aria-label", maskPreview.title);
      }
      row.querySelector(".rms-ic-layer-name").textContent = layer.name || "Layer";
      const main = row.querySelector(".rms-ic-layer-main");
      if (this.embedded) {
        main.tabIndex = 0;
        main.setAttribute("role", "button");
        main.setAttribute("aria-label", layer.name || "Layer");
        main.setAttribute("aria-pressed", String(layer.id === this.activeId && this.maskEditLayerId !== layer.id));
        main.setAttribute("aria-keyshortcuts", "F2");
        main.addEventListener("keydown", (event) => {
          if (event.isComposing || event.altKey || !["Enter", " ", "F2"].includes(event.key)) return;
          if (event.key === "F2" && (event.ctrlKey || event.metaKey || event.shiftKey)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "F2") this.renameLayer(layer);
          else if (event.shiftKey) this.selectLayerRange(layer.id);
          else if (event.ctrlKey || event.metaKey) this.addLayerToSelection(layer.id);
          else this.toggleLayerSelection(layer.id);
        });
      }
      row.querySelector(".rms-ic-layer-meta").textContent = `${Math.round((layer.opacity ?? 1) * 100)}% · ${layer.blendMode || "Normal"}`;
      const vis = row.querySelector(".rms-ic-layer-vis");
      const stopLayerAction = (e) => e.stopPropagation();
      vis.classList.toggle("is-off", layer.visible === false);
      vis.setAttribute("aria-pressed", String(layer.visible !== false));
      vis.addEventListener("pointerdown", stopLayerAction);
      vis.addEventListener("dblclick", stopLayerAction);
      vis.addEventListener("click", (e) => {
        e.stopPropagation();
        layer.visible = layer.visible === false;
        this.draw();
        this.updateLayerStack();
        this.pushHistory();
      });
      const smart = row.querySelector(".rms-ic-layer-smart");
      const replaceFill = row.querySelector(".rms-ic-layer-replace-fill");
      smart?.addEventListener("pointerdown", stopLayerAction);
      smart?.addEventListener("dblclick", stopLayerAction);
      smart?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.selectLayer(layer.id);
        if (rectangle) this.pendingShapeReplace = { layerId: layer.id, index: rectangle.index };
        else this.pendingSmartReplaceLayerId = layer.id;
        this.smartInput.value = "";
        this.smartInput.click();
      });
      replaceFill?.addEventListener("pointerdown", stopLayerAction);
      replaceFill?.addEventListener("dblclick", stopLayerAction);
      replaceFill?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!rectangle) return;
        this.selectLayer(layer.id);
        this.pendingShapeReplace = { layerId: layer.id, index: rectangle.index };
        this.smartInput.value = "";
        this.smartInput.click();
      });
      maskPreview?.addEventListener("pointerdown", stopLayerAction);
      maskPreview?.addEventListener("dblclick", stopLayerAction);
      maskPreview?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.selectLayer(layer.id, this.maskEditLayerId === layer.id ? "image" : "mask");
      });
      maskPreview?.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        this.selectLayer(layer.id, this.maskEditLayerId === layer.id ? "image" : "mask");
      });
      const imageThumb = row.querySelector(".rms-ic-thumb");
      imageThumb?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.suppressLayerClick) {
          e.preventDefault();
          this.suppressLayerClick = false;
          return;
        }
        if (e.shiftKey) {
          this.selectLayerRange(layer.id);
          return;
        }
        if (e.ctrlKey || e.metaKey) {
          this.addLayerToSelection(layer.id);
          return;
        }
        this.toggleLayerSelection(layer.id);
      });
      row.addEventListener("click", (e) => {
        if (this.suppressNextLayerClick) {
          e.preventDefault();
          return;
        }
        if (this.suppressLayerClick) {
          e.preventDefault();
          this.suppressLayerClick = false;
          return;
        }
        if (e.shiftKey) {
          this.selectLayerRange(layer.id);
          return;
        }
        if (e.ctrlKey || e.metaKey) {
          this.addLayerToSelection(layer.id);
          return;
        }
        // Selecting rebuilds row elements. Track the layer rather than relying
        // on a native dblclick reaching the removed first-click DOM node.
        const now = performance.now();
        const previous = this.lastLayerRenameClick;
        this.lastLayerRenameClick = { id: layer.id, time: now };
        if (previous?.id === layer.id && now - previous.time < 400) {
          this.lastLayerRenameClick = null;
          this.renameLayer(layer);
          return;
        }
        this.toggleLayerSelection(layer.id);
      });
      row.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target?.closest?.(".rms-ic-layer-action")) return;
        this.layerGestureCleanup?.();
        // The stack is rebuilt frequently while the editor opens. Pointer
        // capture can be revoked during that first rebuild, which cancelled
        // the first reorder gesture. Track the active pointer on window
        // instead; it continues to receive the stream across rebuilt rows.
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startY = e.clientY;
        const rowRect = row.getBoundingClientRect();
        const grabOffsetX = e.clientX - rowRect.left;
        const grabOffsetY = e.clientY - rowRect.top;
        this.root.classList.add("is-layer-grabbing");
        let didDrag = false;
        let dropTargetId = null;
        let dropOnMaskBoundary = false;
        let dropContextSide = null;
        let dragGhost = null;
        let finished = false;
        const updateDragGhost = (event) => {
          if (!dragGhost) return;
          dragGhost.style.left = `${Math.round(event.clientX - grabOffsetX)}px`;
          dragGhost.style.top = `${Math.round(event.clientY - grabOffsetY)}px`;
        };
        const ensureDragGhost = (event) => {
          if (dragGhost) {
            updateDragGhost(event);
            return;
          }
          dragGhost = row.cloneNode(true);
          dragGhost.classList.remove("is-dragging", "is-drop-target", "is-hovered");
          dragGhost.classList.add("rms-ic-layer-drag-ghost");
          dragGhost.style.width = `${Math.max(120, rowRect.width)}px`;
          dragGhost.style.height = `${rowRect.height}px`;
          const rootStyle = getComputedStyle(this.root);
          dragGhost.style.setProperty("--rms-ic-drag-accent", rootStyle.getPropertyValue("--one-acc").trim() || "#7fc98a");
          dragGhost.style.setProperty("--rms-ic-drag-control", rootStyle.getPropertyValue("--one-ctl").trim() || "#26272b");
          dragGhost.style.setProperty("--rms-ic-drag-text", rootStyle.getPropertyValue("--one-txt").trim() || "#e7e8ea");
          const dragHost = this.embedded ? this.root : document.body;
          dragHost.appendChild(dragGhost);
          updateDragGhost(event);
        };
        const removeDragGhost = () => {
          dragGhost?.remove();
          dragGhost = null;
        };
        const clearDropTargets = () => {
          this.layerStack.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
        };
        const updateDropTarget = (event) => {
          clearDropTargets();
          const target = document.elementFromPoint(event.clientX, event.clientY);
          const targetBoundary = target?.closest?.(".rms-ic-mask-boundary");
          const emptyCategory = target?.closest?.(".rms-ic-layer-empty-category");
          const targetRow = target?.closest?.(".rms-ic-layer-row");
          const boundary = this.layerStack.querySelector(".rms-ic-mask-boundary");
          dropOnMaskBoundary = !!(targetBoundary && this.layerStack.contains(targetBoundary));
          dropTargetId = null;
          dropContextSide = null;
          if (emptyCategory && this.layerStack.contains(emptyCategory)) {
            dropContextSide = emptyCategory.dataset.contextSide;
            emptyCategory.classList.add("is-drop-target");
            return;
          }
          if (dropOnMaskBoundary) {
            targetBoundary.classList.add("is-drop-target");
            return;
          }
          if (targetRow && targetRow !== row && this.layerStack.contains(targetRow)) {
            dropTargetId = targetRow.dataset.layerId || null;
            targetRow.classList.add("is-drop-target");
            return;
          }
          if (!this.contextBoundaryEnabled || !boundary) return;
          const stackRect = this.layerStack.getBoundingClientRect();
          const boundaryRect = boundary.getBoundingClientRect();
          if (event.clientX < stackRect.left || event.clientX > stackRect.right
            || event.clientY < stackRect.top || event.clientY > stackRect.bottom) return;
          if (event.clientY < boundaryRect.top) dropContextSide = "target";
          else if (event.clientY > boundaryRect.bottom) dropContextSide = "context";
          if (dropContextSide) boundary.classList.add("is-drop-target");
        };
        const finishDrag = (upEvent) => {
          if (finished) return;
          finished = true;
          if (didDrag && upEvent) updateDropTarget(upEvent);
          window.removeEventListener("pointermove", onMove, true);
          window.removeEventListener("pointerup", onUp, true);
          window.removeEventListener("pointercancel", onCancel, true);
          window.removeEventListener("blur", onCancel, true);
          document.removeEventListener("mouseup", onUp, true);
          if (this.layerGestureCleanup === onCancel) this.layerGestureCleanup = null;
          clearDropTargets();
          row.classList.remove("is-dragging");
          this.root.classList.remove("is-layer-grabbing");
          removeDragGhost();
          this.dragLayerId = null;
          if (!didDrag || !upEvent || this.closed) return;
          this.lastLayerRenameClick = null;
          this.suppressLayerClick = true;
          window.setTimeout(() => { this.suppressLayerClick = false; }, 80);
          if (dropOnMaskBoundary) {
            this.moveLayerAcrossMaskBoundary(layer.id);
          } else if (dropTargetId && dropTargetId !== layer.id) {
            const sourceIndex = this.layers.findIndex((item) => item.id === layer.id);
            const targetIndex = this.layers.findIndex((item) => item.id === dropTargetId);
            const boundary = this.currentMaskBoundary();
            if (this.contextBoundaryEnabled && (sourceIndex < boundary) !== (targetIndex < boundary)) {
              this.reorderLayerAcrossMaskBoundary(layer.id, dropTargetId);
            } else {
              this.reorderLayerInDisplay(layer.id, dropTargetId);
            }
          } else if (dropContextSide) {
            const sourceIndex = this.layers.findIndex((item) => item.id === layer.id);
            const isContextLayer = sourceIndex >= 0 && sourceIndex < this.currentMaskBoundary();
            if ((dropContextSide === "context") !== isContextLayer) this.moveLayerAcrossMaskBoundary(layer.id);
          }
        };
        const onMove = (moveEvent) => {
          if (moveEvent.pointerId !== e.pointerId) return;
          if (didDrag && !(moveEvent.buttons & 1)) {
            finishDrag(moveEvent);
            return;
          }
          const moved = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
          if (!didDrag && moved < 4) return;
          didDrag = true;
          this.dragLayerId = layer.id;
          row.classList.add("is-dragging");
          ensureDragGhost(moveEvent);
          updateDropTarget(moveEvent);
          moveEvent.preventDefault();
        };
        const onUp = (upEvent) => {
          if (upEvent.type === "pointerup" && upEvent.pointerId !== e.pointerId) return;
          finishDrag(upEvent);
        };
        const onCancel = () => finishDrag();
        this.layerGestureCleanup = onCancel;
        window.addEventListener("pointermove", onMove, true);
        window.addEventListener("pointerup", onUp, true);
        window.addEventListener("pointercancel", onCancel, true);
        window.addEventListener("blur", onCancel, true);
        document.addEventListener("mouseup", onUp, true);
      });
      row.addEventListener("dragstart", (e) => {
        this.dragLayerId = layer.id;
        e.dataTransfer?.setData("text/plain", layer.id);
        e.dataTransfer?.setData("application/x-rms-layer-id", layer.id);
        e.dataTransfer.effectAllowed = "move";
        row.classList.add("is-dragging");
      });
      row.addEventListener("dragend", () => {
        this.dragLayerId = null;
        row.classList.remove("is-dragging");
        this.layerStack.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
      });
      row.addEventListener("dragover", (e) => {
        const draggedId = this.dragLayerId;
        if (!draggedId || draggedId === layer.id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        row.classList.add("is-drop-target");
      });
      row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
      row.addEventListener("drop", (e) => {
        const draggedId = this.dragLayerId || e.dataTransfer?.getData("application/x-rms-layer-id") || e.dataTransfer?.getData("text/plain");
        row.classList.remove("is-drop-target");
        if (!draggedId || draggedId === layer.id) return;
        e.preventDefault();
        const sourceIndex = this.layers.findIndex((item) => item.id === draggedId);
        const targetIndex = this.layers.findIndex((item) => item.id === layer.id);
        const boundary = this.currentMaskBoundary();
        if (sourceIndex >= 0 && targetIndex >= 0 && this.contextBoundaryEnabled && (sourceIndex < boundary) !== (targetIndex < boundary)) {
          this.reorderLayerAcrossMaskBoundary(draggedId, layer.id);
        } else {
          this.reorderLayerInDisplay(draggedId, layer.id);
        }
        this.dragLayerId = null;
      });
    this.layerStack.appendChild(row);
    this.layerRowById.set(layer.id,row);
    if (focusedPart && focusedRow.dataset.layerId === row.dataset.layerId) restoreFocus = row.querySelector(focusedPart);
    if (this.contextBoundaryEnabled && this.layers.length - 1 - displayIndex === maskBoundary) appendMaskBoundary();
    }
    if (this.contextBoundaryEnabled && maskBoundary === 0) appendEmptyCategory(true);
    this.updateActiveControls();
    this.bottomSummary();
    restoreFocus?.focus({ preventScroll: true });
  }

  async renameLayer(layer) {
    if (layer.textLayer) {
      this.selectLayer(layer.id);
      this.editTextLayer(layer);
      return;
    }
    const next = await requestEditorValue({ owner: this.layerStack, title: "Layer name", value: layer.name || "Layer", maxLength: 80 });
    if (next && this.layers.includes(layer)) {
      layer.name = next.slice(0, 80);
      this.updateLayerStack();
      this.pushHistory();
    }
  }

  moveLayerAcrossMaskBoundary(draggedId) {
    if (!this.contextBoundaryEnabled) return;
    const from = this.layers.findIndex((layer) => layer.id === draggedId);
    const boundary = this.currentMaskBoundary();
    if (from < 0) return;
    const [layer] = this.layers.splice(from, 1);
    if (from < boundary) {
      const nextBoundary = boundary - 1;
      if (layer.isBackground) layer.isBackground = false;
      layer.includeInMask = true;
      this.layers.splice(nextBoundary, 0, layer);
      this.maskBoundary = nextBoundary;
    } else {
      layer.includeInMask = false;
      this.layers.splice(boundary, 0, layer);
      this.maskBoundary = boundary + 1;
    }
    this.activeId = draggedId;
    this.selectedLayerIds = new Set([draggedId]);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
  }

  reorderLayerAcrossMaskBoundary(draggedId, targetId) {
    if (!this.contextBoundaryEnabled) {
      this.reorderLayerInDisplay(draggedId, targetId);
      return;
    }
    const display = [...this.layers].reverse();
    const from = display.findIndex((layer) => layer.id === draggedId);
    const to = display.findIndex((layer) => layer.id === targetId);
    const sourceIndex = this.layers.findIndex((layer) => layer.id === draggedId);
    const targetIndex = this.layers.findIndex((layer) => layer.id === targetId);
    const boundary = this.currentMaskBoundary();
    if (from < 0 || to < 0 || sourceIndex < 0 || targetIndex < 0 || from === to) return;
    if ((sourceIndex < boundary) === (targetIndex < boundary)) {
      this.reorderLayerInDisplay(draggedId, targetId);
      return;
    }
    const [layer] = display.splice(from, 1);
    display.splice(to, 0, layer);
    this.layers = display.reverse();
    if (sourceIndex < boundary) {
      if (layer.isBackground) layer.isBackground = false;
      layer.includeInMask = true;
      this.maskBoundary = boundary - 1;
    } else {
      layer.includeInMask = false;
      this.maskBoundary = boundary + 1;
    }
    this.activeId = draggedId;
    this.selectedLayerIds = new Set([draggedId]);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
  }

  reorderLayerInDisplay(draggedId, targetId) {
    const display = [...this.layers].reverse();
    const from = display.findIndex((layer) => layer.id === draggedId);
    const to = display.findIndex((layer) => layer.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    const [layer] = display.splice(from, 1);
    display.splice(to, 0, layer);
    this.layers = display.reverse();
    this.activeId = draggedId;
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
  }

  adjustActiveLayerToCanvas() {
    const layer = this.activeLayer();
    const source = this.layerSource(layer);
    if (!layer || !source || layer.missingImage) {
      this.setStatus("Select a layer to adjust");
      return;
    }
    if (this.layerHasDeform(layer)) {
      // Perspective points are document-space geometry. Fit their visible
      // bounds as one quad and apply the same transform to its affine metadata,
      // so Adjust to size cannot silently discard or distort the deformation.
      const bounds = this.boundsFromPoints(layer.perspective.points);
      const scale = Math.min(this.docW / bounds.width, this.docH / bounds.height);
      const targetCx = this.docW / 2;
      const targetCy = this.docH / 2;
      const fitPoint = (point) => ({
        x: targetCx + (point.x - bounds.cx) * scale,
        y: targetCy + (point.y - bounds.cy) * scale,
      });
      layer.perspective.points = layer.perspective.points.map(fitPoint);
      if (Array.isArray(layer.perspective.resetPoints) && layer.perspective.resetPoints.length === 4) {
        layer.perspective.resetPoints = layer.perspective.resetPoints.map(fitPoint);
      }
      layer.cx = targetCx + (layer.cx - bounds.cx) * scale;
      layer.cy = targetCy + (layer.cy - bounds.cy) * scale;
      layer.scaleX = (Number(layer.scaleX) || 1) * scale;
      layer.scaleY = (Number(layer.scaleY) || 1) * scale;
    } else {
      const naturalW = Math.max(1, Number(layer.naturalWidth || source.naturalWidth || source.width || 1));
      const naturalH = Math.max(1, Number(layer.naturalHeight || source.naturalHeight || source.height || 1));
      const scale = Math.min(this.docW / naturalW, this.docH / naturalH);
      const signX = (Number(layer.scaleX) || 1) < 0 ? -1 : 1;
      const signY = (Number(layer.scaleY) || 1) < 0 ? -1 : 1;
      layer.cx = this.docW / 2;
      layer.cy = this.docH / 2;
      layer.scaleX = signX * scale;
      layer.scaleY = signY * scale;
    }
    this.cropRect = null;
    this.updateLayerStack();
    this.updateActiveControls();
    this.draw();
    this.pushHistory();
    this.setStatus("Layer adjusted to canvas");
  }

  moveLayer(delta) {
    const index = this.layers.findIndex((layer) => layer.id === this.activeId);
    if (index < 0) return;
    const next = clamp(index + delta, 0, this.layers.length - 1);
    if (next === index) return;
    const [layer] = this.layers.splice(index, 1);
    this.layers.splice(next, 0, layer);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
  }

  async duplicateActive() {
    const layer = this.activeLayer();
    if (!layer) return;
    // A live SAM result changes Duplicate into "extract the selected pixels".
    // Without a SAM result Duplicate retains its ordinary whole-layer behavior.
    if (
      this.smartSelection.layerId === layer.id
      && this.smartSelection.foregroundDataURL
      && this.smartSelection.foregroundImg
    ) {
      await this.createSmartSelectionLayer();
      return;
    }
    // A selected area turns Duplicate into "lift what is inside it onto its
    // own layer", matching what Delete and the brush already do with it.
    if (this.hasDocumentSelection()) {
      const lifted = await this.duplicateSelectedArea(layer);
      if (lifted) return;
    }
    const dataURL = this.layerCurrentDataURL(layer);
    const img = await loadImage(dataURL);
    const dup = {
      ...layer,
      id: `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: `${layer.name || "Layer"} copy`,
      src: "",
      imageSrc: dataURL,
      dataURL,
      img,
      editCanvas: null,
      editCtx: null,
      baseCanvas: null,
      perspective: layer.perspective ? {
        points: (layer.perspective.points || []).map((p) => ({ x: p.x, y: p.y })),
        sourceBounds: layer.perspective.sourceBounds ? { ...layer.perspective.sourceBounds } : null,
        committed: layer.perspective.committed === true,
      } : null,
      imageObjectUrl: null,
      cx: layer.cx,
      cy: layer.cy,
      uploadPromise: null,
    };
    this.layers.push(dup);
    this.activeId = dup.id;
    this.selectedLayerIds = new Set([dup.id]);
    dup.uploadPromise = this.uploadLayer(dup, dataURL);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
  }

  /** Copy only the selected pixels of a layer onto a new layer above it. */
  async duplicateSelectedArea(layer) {
    const clip = this.layerSelectionClip(layer);
    if (!clip) {
      this.setStatus("Deformed layers copy whole, not by selection");
      return false;
    }
    const source = await loadImage(this.layerCurrentDataURL(layer));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(layer.naturalWidth));
    canvas.height = Math.max(1, Math.round(layer.naturalHeight));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(clip, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    if (this.selectionMaskIsEmpty(canvas)) {
      this.setStatus("The selected area holds nothing on this layer");
      return true;
    }

    const dataURL = canvas.toDataURL("image/png");
    const dup = {
      ...layer,
      id: `layer_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: `${layer.name || "Layer"} area`,
      src: "",
      imageSrc: dataURL,
      dataURL,
      img: await loadImage(dataURL),
      editCanvas: null,
      editCtx: null,
      baseCanvas: null,
      brushStrokes: [],
      perspective: null,
      imageObjectUrl: null,
      uploadPromise: null,
    };
    this.layers.push(dup);
    this.activeId = dup.id;
    this.selectedLayerIds = new Set([dup.id]);
    dup.uploadPromise = this.uploadLayer(dup, dataURL);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
    this.setStatus("Selected area copied to a new layer");
    return true;
  }

  mirrorActive(axis) {
    const layer = this.activeLayer();
    if (!layer) return;
    if (axis === "x") layer.scaleX = -(layer.scaleX || 1);
    if (axis === "y") layer.scaleY = -(layer.scaleY || 1);
    if (this.layerHasDeform(layer)) {
      const pts = layer.perspective.points.map((p) => ({ x: p.x, y: p.y }));
      layer.perspective.points = axis === "x"
        ? [pts[1], pts[0], pts[3], pts[2]]
        : [pts[3], pts[2], pts[1], pts[0]];
    }
    this.draw();
    this.updateLayerStack();
    this.pushHistory();
    this.setStatus(axis === "x" ? "Mirrored horizontally" : "Mirrored vertically");
  }

  deleteActive() {
    if (!this.activeId) return;
    const deletingIds = this.selectedLayerIds.size > 1 && this.selectedLayerIds.has(this.activeId)
      ? new Set(this.selectedLayerIds)
      : new Set([this.activeId]);
    const boundary = this.currentMaskBoundary();
    const removedContextLayers = this.contextBoundaryEnabled
      ? this.layers.slice(0, boundary).filter((layer) => deletingIds.has(layer.id)).length
      : 0;
    if (this.smartSelection.layerId && deletingIds.has(this.smartSelection.layerId)) {
      this.clearSmartSelection(false);
    }
    for (const layer of this.layers) {
      if (deletingIds.has(layer.id) && layer.imageObjectUrl) URL.revokeObjectURL(layer.imageObjectUrl);
    }
    this.layers = this.layers.filter((layer) => !deletingIds.has(layer.id));
    if (!this.layers.length) {
      this.outputMaskEditMode = false;
      this.outputMaskCanvas = null;
      this.outputMaskImg = null;
      this.manualMaskSrc = "";
      this.manualMaskEdited = false;
      this.manualMaskDirty = false;
      this.outputMaskUploadPromise = null;
    }
    if (this.contextBoundaryEnabled) {
      this.maskBoundary = clamp(boundary - removedContextLayers, 0, this.layers.length);
    }
    if (this.maskEditLayerId && deletingIds.has(this.maskEditLayerId)) this.maskEditLayerId = null;
    this.selectedLayerIds.clear();
    this.activeId = this.layers.length ? this.layers[this.layers.length - 1].id : null;
    if (this.activeId) this.selectedLayerIds.add(this.activeId);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
  }

  deleteCommand() {
    if (this.hasDocumentSelection()) {
      this.trackOperation(this.eraseDocumentSelectionFromActiveLayer());
      return;
    }
    this.deleteActive();
  }

  async eraseDocumentSelectionFromActiveLayer() {
    const layer = this.activeLayer();
    const documentMask = this.documentSelection.maskCanvas;
    if (!layer || layer.missingImage) {
      this.setStatus("Select a layer before deleting the selected area");
      return;
    }
    if (!documentMask) return;

    let editCanvas;
    let brushMaskChanged = false;
    if (this.layerHasDeform(layer)) {
      editCanvas = document.createElement("canvas");
      editCanvas.width = this.docW;
      editCanvas.height = this.docH;
      const editCtx = editCanvas.getContext("2d");
      this.drawLayer(editCtx, { ...layer, opacity: 1, blendMode: "Normal" });
      editCtx.save();
      editCtx.globalCompositeOperation = "destination-out";
      editCtx.drawImage(documentMask, 0, 0);
      editCtx.restore();
      if (this.hasLayerBrushMask(layer)) {
        const sourceBrushMask = this.ensureLayerBrushMaskCanvas(layer);
        const documentBrushMask = document.createElement("canvas");
        documentBrushMask.width = this.docW;
        documentBrushMask.height = this.docH;
        const documentBrushCtx = documentBrushMask.getContext("2d");
        this.drawLayer(documentBrushCtx, {
          ...layer,
          img: sourceBrushMask,
          editCanvas: null,
          opacity: 1,
          blendMode: "Normal",
        });
        documentBrushCtx.save();
        documentBrushCtx.globalCompositeOperation = "destination-out";
        documentBrushCtx.drawImage(documentMask, 0, 0);
        documentBrushCtx.restore();
        layer.brushMaskCanvas = documentBrushMask;
        layer.brushMaskCtx = documentBrushCtx;
        layer.brushMaskImg = null;
        layer.brushMaskDirty = true;
        brushMaskChanged = true;
      }
      layer.cx = this.docW / 2;
      layer.cy = this.docH / 2;
      layer.scaleX = 1;
      layer.scaleY = 1;
      layer.rotation = 0;
      layer.perspective = null;
      layer.naturalWidth = this.docW;
      layer.naturalHeight = this.docH;
    } else {
      editCanvas = this.ensureLayerEditCanvas(layer);
      const localMask = document.createElement("canvas");
      localMask.width = layer.naturalWidth;
      localMask.height = layer.naturalHeight;
      const localCtx = localMask.getContext("2d");
      const angle = (layer.rotation || 0) * Math.PI / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const scaleX = layer.scaleX || 1;
      const scaleY = layer.scaleY || 1;
      const a = scaleX * cos;
      const b = scaleX * sin;
      const c = -scaleY * sin;
      const d = scaleY * cos;
      const e = layer.cx - a * layer.naturalWidth / 2 - c * layer.naturalHeight / 2;
      const f = layer.cy - b * layer.naturalWidth / 2 - d * layer.naturalHeight / 2;
      const det = a * d - b * c;
      if (Math.abs(det) < 0.000001) throw new Error("Layer transform cannot be inverted");
      localCtx.setTransform(
        d / det,
        -b / det,
        -c / det,
        a / det,
        (c * f - d * e) / det,
        (b * e - a * f) / det,
      );
      localCtx.drawImage(documentMask, 0, 0);
      localCtx.setTransform(1, 0, 0, 1, 0, 0);
      const editCtx = layer.editCtx || editCanvas.getContext("2d");
      editCtx.save();
      editCtx.globalCompositeOperation = "destination-out";
      editCtx.drawImage(localMask, 0, 0);
      editCtx.restore();
      brushMaskChanged = this.eraseBrushMaskWithLocalMask(layer, localMask);
    }

    layer.editCanvas = editCanvas;
    layer.editCtx = editCanvas.getContext("2d");
    layer.img = editCanvas;
    const editVersion = (layer.editVersion || 0) + 1;
    layer.editVersion = editVersion;
    const blob = await canvasToBlob(editCanvas, "image/png");
    if (layer.imageObjectUrl) URL.revokeObjectURL(layer.imageObjectUrl);
    layer.imageObjectUrl = URL.createObjectURL(blob);
    layer.imageSrc = layer.imageObjectUrl;
    await this.uploadLayerBlob(layer, blob);
    if (brushMaskChanged && layer.brushMaskCanvas) {
      await this.encodeAndUploadBrushMask(layer, layer.brushMaskCanvas, editVersion);
      layer.brushMaskDirty = false;
    }
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
    this.setStatus("Selected area removed");
  }

  layerHasDeform(layer) {
    return Array.isArray(layer?.perspective?.points) && layer.perspective.points.length === 4;
  }

  refreshDeformedSourceBounds(layer) {
    if (!layer) return null;
    // Both caches key mutable canvases by object identity. Property editors
    // redraw those canvases in place, so invalidate them explicitly.
    layer._alphaContentBounds = null;
    layer._perspectiveSourceCache = null;
    if (!this.layerHasDeform(layer)) return null;
    const sourceBounds = normalizePerspectiveSourceBounds(
      this.layerContentBounds(layer),
      layer.naturalWidth,
      layer.naturalHeight,
    );
    layer.perspective.sourceBounds = sourceBounds;
    return sourceBounds;
  }

  layerDeformChanged(layer) {
    if (!this.layerHasDeform(layer)) return false;
    if (layer.perspective.committed === true) return false;
    const base = this.deformBaseCorners(layer, layer.perspective.sourceBounds || this.fullLayerLocalBounds(layer));
    return layer.perspective.points.some((point, index) => {
      const anchor = base[index];
      return !anchor || Math.hypot(point.x - anchor.x, point.y - anchor.y) > 0.5;
    });
  }

  resetActiveDeform() {
    const layer = this.activeLayer();
    if (!this.layerHasDeform(layer)) return;
    const resetPoints = layer.perspective.resetPoints;
    if (Array.isArray(resetPoints) && resetPoints.length === 4) {
      layer.perspective.points = resetPoints.map((point) => ({ x: point.x, y: point.y }));
      layer.perspective.committed = true;
      delete layer.perspective.resetPoints;
    } else {
      layer.perspective = null;
    }
    if (this.tool === "deform") this.setTool("select");
    this.updateActiveControls();
    this.draw();
    this.pushHistory();
    this.setStatus("Deform reset");
  }

  async applyActiveDeform() {
    const layer = this.activeLayer();
    if (!layer || layer.missingImage || !this.layerDeformChanged(layer)) return;
    // Apply confirms the perspective as editable transform metadata. Baking it
    // into a replacement PNG would sever shape/text/brush parameters from the
    // displayed object, so a later property change could only rebuild the old
    // affine form. The backend already renders this same perspective on Save.
    layer.perspective.committed = true;
    delete layer.perspective.resetPoints;
    layer._perspectiveSourceCache = null;
    this.setTool("select");
    this.setHoveredLayer(null);
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
    this.setStatus("Deformation applied");
    this.updateActiveControls();
  }

  applyPendingCrop() {
    const layer = this.activeLayer();
    if (this.tool !== "crop" || !this.cropRect || !layer || layer.missingImage || layer.locked) return;
    const rect = this.cropRect;
    this.cropRect = null;
    this.trackOperation(this.applyCrop(layer, rect));
    this.drawSelection();
  }

  async applyCrop(layer, rect) {
    const r0 = this.normalizedRect(rect);
    const x = clamp(Math.round(r0.x), 0, this.docW - 1);
    const y = clamp(Math.round(r0.y), 0, this.docH - 1);
    const w = clamp(Math.round(r0.w), 1, this.docW - x);
    const h = clamp(Math.round(r0.h), 1, this.docH - y);
    if (w < 4 || h < 4) {
      this.setStatus("Crop area is too small");
      return;
    }
    const docCanvas = document.createElement("canvas");
    docCanvas.width = this.docW;
    docCanvas.height = this.docH;
    const docCtx = docCanvas.getContext("2d");
    this.drawLayer(docCtx, { ...layer, opacity: 1, blendMode: "Normal" });
    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = w;
    cropCanvas.height = h;
    const cropCtx = cropCanvas.getContext("2d");
    cropCtx.drawImage(docCanvas, x, y, w, h, 0, 0, w, h);
    const dataURL = cropCanvas.toDataURL("image/png");
    const img = await loadImage(dataURL);
    if (layer.imageObjectUrl) {
      URL.revokeObjectURL(layer.imageObjectUrl);
      layer.imageObjectUrl = null;
    }
    layer.name = `${layer.name || "Layer"} crop`;
    layer.img = img;
    layer.imageSrc = dataURL;
    layer.dataURL = dataURL;
    layer.originalDataURL = dataURL;
    layer.baseDataURL = dataURL;
    layer.baseImg = img;
    layer.baseCanvas = null;
    layer.editCanvas = null;
    layer.editCtx = null;
    layer.naturalWidth = w;
    layer.naturalHeight = h;
    layer.cx = x + w / 2;
    layer.cy = y + h / 2;
    layer.scaleX = 1;
    layer.scaleY = 1;
    layer.rotation = 0;
    layer.perspective = null;
    layer.uploadPromise = this.uploadLayer(layer, dataURL, { setBaseSrc: true });
    layer.baseUploadPromise = layer.uploadPromise;
    this.updateLayerStack();
    this.draw();
    try {
      await layer.uploadPromise;
      this.updateLayerStack();
      this.pushHistory();
      this.setTool("select");
      this.setStatus("Layer cropped");
    } catch (err) {
      this.setStatus(`Crop upload failed: ${err.message}`);
    }
  }

  drawVisibleComposition() {
    return this.maskPreviewCache.renderFrame(() => {
      if (this.backgroundEnabled) {
        this.ctx.fillStyle = this.background;
        this.ctx.fillRect(0, 0, this.docW, this.docH);
      }
      const editingTextLayerId = this.inlineTextEdit?.layerId || null;
      for (const layer of this.layers) {
        if (layer.id !== editingTextLayerId) this.drawLayer(this.ctx, layer);
      }
    });
  }

  drawContextMaskPreview() {
    this.ctx.save();
    this.ctx.globalAlpha = CONTEXT_MASK_PREVIEW_OPACITY;
    this.ctx.globalCompositeOperation = "source-over";
    this.ctx.drawImage(this.renderContextMaskPreviewCanvas(), 0, 0, this.docW, this.docH);
    this.ctx.restore();
  }

  renderContextMaskPreviewCanvas() {
    const output = this.contextMaskPreviewCanvas || document.createElement("canvas");
    const resized = output.width !== this.docW || output.height !== this.docH;
    if (resized) {
      output.width = this.docW;
      output.height = this.docH;
    }
    this.contextMaskPreviewCanvas = output;
    const automatic = this.automaticContextMaskCanvas();
    if (resized || this.contextMaskPreviewBaseSignature !== this.contextMaskBaseSignature) {
      this.refreshContextMaskPreviewRegion({ x: 0, y: 0, width: this.docW, height: this.docH }, automatic);
      this.contextMaskPreviewBaseSignature = this.contextMaskBaseSignature;
    }
    return output;
  }

  refreshContextMaskPreviewRegion(rect, automaticCanvas = null, strokeCache = null) {
    const output = this.contextMaskPreviewCanvas || document.createElement("canvas");
    if (output.width !== this.docW || output.height !== this.docH) {
      output.width = this.docW;
      output.height = this.docH;
    }
    this.contextMaskPreviewCanvas = output;
    const x = clamp(Math.floor(Number(rect?.x) || 0), 0, this.docW);
    const y = clamp(Math.floor(Number(rect?.y) || 0), 0, this.docH);
    const right = clamp(Math.ceil((Number(rect?.x) || 0) + (Number(rect?.width) || 0)), x, this.docW);
    const bottom = clamp(Math.ceil((Number(rect?.y) || 0) + (Number(rect?.height) || 0)), y, this.docH);
    const width = right - x;
    const height = bottom - y;
    if (width <= 0 || height <= 0) return output;

    const automatic = automaticCanvas || strokeCache?.automatic || this.automaticContextMaskCanvas();
    const protection = strokeCache?.protection || this.regularPaintPreviewProtectionCanvas();
    this.liveMaskRaster ||= new LiveBrushRaster();
    if (this.liveMaskRaster.composeMaskPreview(automatic, this.outputMaskCanvas, protection,
      this.docW, this.docH, output, {x,y,width,height}, CONTEXT_MASK_PREVIEW_RGB)) return output;
    const automaticPixels = automatic.getContext("2d", { willReadFrequently: true })
      .getImageData(x, y, width, height).data;
    const manualPixels = this.outputMaskCanvas
      ? this.outputMaskCanvas.getContext("2d", { willReadFrequently: true }).getImageData(x, y, width, height).data
      : null;
    const regularPaintPixels = protection
      .getContext("2d", { willReadFrequently: true }).getImageData(x, y, width, height).data;
    const outputCtx = output.getContext("2d", { willReadFrequently: true });
    const preview = outputCtx.createImageData(width, height);
    writeContextMaskPreviewPixels(automaticPixels, manualPixels, preview.data, regularPaintPixels);
    outputCtx.putImageData(preview, x, y);
    return output;
  }

  outputMaskStrokePreviewRect(drag) {
    const points = (drag?.points || []).filter((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y));
    if (!points.length) return null;
    const radius = Math.max(1, Number(drag?.brush?.radius) || 1) + 2;
    const minX = Math.min(...points.map((point) => point.x)) - radius;
    const minY = Math.min(...points.map((point) => point.y)) - radius;
    const maxX = Math.max(...points.map((point) => point.x)) + radius;
    const maxY = Math.max(...points.map((point) => point.y)) + radius;
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  draw(region = null) {
    if (this.closed) return;
    if (this.outputMaskEditMode) region = null;
    if (region) {
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.rect(region.x, region.y, region.width, region.height);
      this.ctx.clip();
    }
    this.ctx.clearRect(0, 0, this.docW, this.docH);
    if (!this.drawLayerGestureComposition(this.drag)) this.drawVisibleComposition();
    if (this.outputMaskEditMode) {
      this.contextMaskSceneCanvas ||= document.createElement("canvas");
      const scene = this.contextMaskSceneCanvas;
      if (scene.width !== this.docW) scene.width = this.docW;
      if (scene.height !== this.docH) scene.height = this.docH;
      const ctx = scene.getContext("2d");
      ctx.clearRect(0,0,this.docW,this.docH); ctx.drawImage(this.canvas,0,0);
      this.contextMaskSceneSignature = this.contextMaskSceneState();
      this.drawContextMaskPreview();
      if (this.drag?.type === "output-mask") this.drag.contextPreview = {
        scene, automatic: this.contextMaskBaseCanvas, protection: this.contextMaskRegularPaintCanvas,
      };
    }
    if (region) this.ctx.restore();
    // Transform first: the selection overlay is pinned to the viewport and
    // reads the wrapper's measured box after the composition is painted.
    this.updateTransform();
    this.drawSelection();
  }

  isLayerTransformDrag(drag = this.drag) {
    return !!drag && ["move", "perspective", "scale", "scale-x", "scale-y", "rotate"].includes(drag.type);
  }

  primeLayerTransformDrag(drag) {
    if (!this.isLayerTransformDrag(drag)) return drag;
    // Object transforms do not pan or zoom the viewport. Capture its mapping
    // once so pointermove and the selection overlay never force layout reads.
    drag.pointerView = this.selectionOverlayView();
    if (drag.type === "move" && !drag.startPerspectivePoints) {
      drag.moveSnapCache = this.createMoveSnapCache(drag.layer);
      // Build the three frozen scene planes while the pointer is going down.
      // Only the moving layer needs repainting in subsequent frames.
      this.prepareGpuMovePreview(drag);
    }
    return drag;
  }

  canUseGpuMovePreview(drag) {
    if (drag?.type !== "move" || !drag.layer || this.outputMaskEditMode) return false;
    const layerIndex = this.layers.indexOf(drag.layer);
    if (layerIndex < 0 || this.canvasBlend(drag.layer.blendMode) !== "source-over") return false;
    return this.layers.slice(layerIndex + 1).every((layer) => (
      layer.visible === false || this.canvasBlend(layer.blendMode) === "source-over"
    ));
  }

  prepareGpuMovePreview(drag) {
    return this.maskPreviewCache.renderFrame(() => {
      if (drag.gpuMovePreview === false) return null;
      if (drag.gpuMovePreview) return drag.gpuMovePreview;
      if (!this.canUseGpuMovePreview(drag)) {
        drag.gpuMovePreview = false;
        return null;
      }
      const layerIndex = this.layers.indexOf(drag.layer);
      const previewCanvas = this.transformPreviewCanvas;
      const upperCanvas = this.transformUpperCanvas;
      for (const canvas of [previewCanvas, upperCanvas]) {
        canvas.width = this.docW;
        canvas.height = this.docH;
        canvas.style.transform = "translate3d(0, 0, 0)";
      }

      // Freeze the exact scene below the active object into the normal document
      // canvas. It is never touched again until pointerup.
      this.ctx.clearRect(0, 0, this.docW, this.docH);
      if (this.backgroundEnabled) {
        this.ctx.fillStyle = this.background;
        this.ctx.fillRect(0, 0, this.docW, this.docH);
      }
      for (let index = 0; index < layerIndex; index++) this.drawLayer(this.ctx, this.layers[index]);

      this.transformPreviewCtx.clearRect(0, 0, this.docW, this.docH);
      this.drawLayer(this.transformPreviewCtx, drag.layer);
      this.transformUpperCtx.clearRect(0, 0, this.docW, this.docH);
      for (let index = layerIndex + 1; index < this.layers.length; index++) {
        this.drawLayer(this.transformUpperCtx, this.layers[index]);
      }
      previewCanvas.style.display = "block";
      upperCanvas.style.display = layerIndex + 1 < this.layers.length ? "block" : "none";
      drag.gpuMovePreview = {
        layerIndex,
        selectionView: drag.pointerView || this.selectionOverlayView(),
      };
      return drag.gpuMovePreview;
    });
  }

  renderGpuMovePreview(drag) {
    const preview = this.prepareGpuMovePreview(drag);
    if (!preview) return false;
    // Keep the preview surface pinned to the document. Translating a clipped
    // snapshot loses off-canvas pixels and moves its clipping boundary too.
    // Only the moving layer is redrawn; the lower and upper planes stay cached.
    this.transformPreviewCtx.clearRect(0, 0, this.docW, this.docH);
    this.drawLayer(this.transformPreviewCtx, drag.layer);
    this.drawSelection();
    return true;
  }

  releaseGpuMovePreview(drag) {
    if (!drag?.gpuMovePreview || drag.gpuMovePreview === false) return false;
    for (const canvas of [this.transformPreviewCanvas, this.transformUpperCanvas]) {
      canvas.style.display = "none";
      canvas.style.transform = "none";
      // Release the two full-document backing stores immediately after drag.
      canvas.width = 1;
      canvas.height = 1;
    }
    drag.gpuMovePreview = null;
    return true;
  }

  ensureLayerTransformPreview(drag) {
    if (!drag || !["move","perspective","scale","scale-x","scale-y","rotate","brush","eraser","layer-mask"].includes(drag.type) || !drag.layer) return null;
    if (drag.transformPreview) return drag.transformPreview;
    const layerIndex = this.layers.indexOf(drag.layer);
    if (layerIndex < 0 || this.outputMaskEditMode) return null;
    const lowerCanvas = document.createElement("canvas");
    lowerCanvas.width = this.docW;
    lowerCanvas.height = this.docH;
    const lowerContext = lowerCanvas.getContext("2d");
    if (this.backgroundEnabled) {
      lowerContext.fillStyle = this.background;
      lowerContext.fillRect(0, 0, this.docW, this.docH);
    }
    // Everything below the moving object is immutable for this gesture. Bake
    // it once; repeatedly recompositing it is what made drag cost grow with the
    // entire layer count.
    for (let index = 0; index < layerIndex; index++) this.drawLayer(lowerContext, this.layers[index]);
    let upperCanvas = null;
    if (this.layers.slice(layerIndex + 1).every(layer => layer.visible === false || this.canvasBlend(layer.blendMode) === "source-over")) {
      upperCanvas = document.createElement("canvas");
      upperCanvas.width = this.docW; upperCanvas.height = this.docH;
      const upper = upperCanvas.getContext("2d");
      for (let index = layerIndex + 1; index < this.layers.length; index++) this.drawLayer(upper,this.layers[index]);
    }
    drag.transformPreview = { lowerCanvas, upperCanvas, layerIndex };
    return drag.transformPreview;
  }

  drawLayerGestureComposition(drag) {
    const preview = this.ensureLayerTransformPreview(drag);
    if (!preview) return false;
    this.maskPreviewCache.renderFrame(() => {
      this.ctx.drawImage(preview.lowerCanvas,0,0);
      this.drawLayer(this.ctx,drag.layer);
      if (preview.upperCanvas) this.ctx.drawImage(preview.upperCanvas,0,0);
      else for (let index = preview.layerIndex + 1; index < this.layers.length; index++) this.drawLayer(this.ctx,this.layers[index]);
    });
    return true;
  }

  renderLayerTransformFrame(drag) {
    return this.maskPreviewCache.renderFrame(() => {
      if (drag.type === "move" && this.renderGpuMovePreview(drag)) return;
      this.draw();
    });
  }

  queueLayerTransformFrame(drag) {
    if (!this.isLayerTransformDrag(drag)) return;
    drag.transformRenderDirty = true;
    if (drag.renderFrame) return;
    drag.renderFrame = requestAnimationFrame(() => {
      drag.renderFrame = 0;
      if (this.drag !== drag || !drag.transformRenderDirty) return;
      drag.transformRenderDirty = false;
      this.renderLayerTransformFrame(drag);
    });
  }

  flushLayerTransformFrame(drag) {
    if (!this.isLayerTransformDrag(drag)) return false;
    if (drag.renderFrame) cancelAnimationFrame(drag.renderFrame);
    drag.renderFrame = 0;
    if (!drag.transformRenderDirty) return false;
    drag.transformRenderDirty = false;
    this.renderLayerTransformFrame(drag);
    return true;
  }

  convertMaskPreview(source, width, height, target = null, region = null) {
    this.liveMaskRaster ||= new LiveBrushRaster();
    return this.liveMaskRaster.convertMask(source, width, height, target, region)
      || maskSourceToAlphaCanvas(source, width, height, target, region);
  }

  drawLayer(ctx, layer) {
    let source = this.layerSource(layer);
    if (!source || layer.visible === false) return;
    if (this.layerHasMask(layer)) {
      const maskSource = layer.layerMaskCanvas || layer.layerMaskImg;
      if (maskSource) {
        const alpha = this.maskPreviewCache.get(layer, maskSource, layer.naturalWidth, layer.naturalHeight);
        try {
          this.maskedLayerCanvas ||= document.createElement("canvas");
          source = applyLayerMaskToSource(source, maskSource, layer.naturalWidth, layer.naturalHeight, alpha, this.maskedLayerCanvas);
          // The scratch canvas is reused for other layers between draws.
          layer._perspectiveSourceCache = null;
        } finally {
          this.maskPreviewCache.release(layer, alpha);
        }
      }
    }
    ctx.save();
    const brushOpacity = layer.emptyPaintLayer
      ? clamp(Number(layer.brushOpacity ?? 1), 0, 1)
      : 1;
    ctx.globalAlpha = (layer.opacity ?? 1) * brushOpacity;
    ctx.globalCompositeOperation = this.canvasBlend(layer.blendMode);
    const brushBlur = layer.emptyPaintLayer
      ? Math.max(0, Number(layer.brushBlur) || 0)
      : 0;
    const blur = Math.max(0, Number(layer.blur) || 0) + brushBlur;
    ctx.filter = blur > 0 ? `blur(${blur}px)` : "none";
    // A folded quad cannot be rendered as a perspective at all, so it falls
    // back to the plain transform — the same answer the backend gives, which
    // is what keeps the preview and the saved render showing one picture.
    // The drag no longer produces one; a project saved before it could.
    if (quadIsConvex(layer.perspective?.points)) {
      this.drawPerspectiveLayer(ctx, source, layer);
    } else {
      ctx.translate(layer.cx, layer.cy);
      ctx.rotate((layer.rotation || 0) * Math.PI / 180);
      ctx.scale(layer.scaleX || 1, layer.scaleY || 1);
      ctx.drawImage(source, -layer.naturalWidth / 2, -layer.naturalHeight / 2, layer.naturalWidth, layer.naturalHeight);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  drawPerspectiveLayer(ctx, source, layer) {
    const canvas = this.renderPerspectiveWebGL(source, layer);
    if (canvas) ctx.drawImage(canvas, 0, 0);
  }

  renderPerspectiveWebGL(source, layer) {
    const pts = layer.perspective?.points;
    if (!Array.isArray(pts) || pts.length !== 4) return null;
    const renderer = this.ensurePerspectiveRenderer();
    if (!renderer) return null;
    const sourceBounds = normalizePerspectiveSourceBounds(
      layer.perspective?.sourceBounds,
      layer.naturalWidth,
      layer.naturalHeight,
    );
    const sourceKey = `${sourceBounds.x}:${sourceBounds.y}:${sourceBounds.width}:${sourceBounds.height}`;
    const cached = layer._perspectiveSourceCache;
    if (layer.perspective?.sourceBounds) {
      if (cached?.source === source && cached.key === sourceKey) source = cached.canvas;
      else {
        const uncroppedSource = source;
        source = cropPerspectiveSource(source, layer.perspective, layer.naturalWidth, layer.naturalHeight);
        layer._perspectiveSourceCache = { source: uncroppedSource, key: sourceKey, canvas: source };
      }
    }
    return renderPerspectiveWebGL(source, pts, this.docW, this.docH, renderer);
  }

  inverseHomographyFromUnitSquare(points) { return inverseHomographyFromUnitSquare(points); }

  invertMat3(matrix) { return invertMat3(matrix); }

  ensurePerspectiveRenderer() {
    if (this.closed) return null;
    return this.perspectiveRenderer ||= createPerspectiveRenderer();
  }

  canvasBlend(mode) {
    const map = {
      Normal: "source-over",
      Multiply: "multiply",
      Screen: "screen",
      Overlay: "overlay",
      Darken: "darken",
      Lighten: "lighten",
      "Color Dodge": "color-dodge",
      "Color Burn": "color-burn",
      "Hard Light": "hard-light",
      "Soft Light": "soft-light",
      Difference: "difference",
      Exclusion: "exclusion",
      Hue: "hue",
      Saturation: "saturation",
      Color: "color",
      Luminosity: "luminosity",
    };
    return map[mode] || "source-over";
  }

  queueSelectionDraw() {
    if (this.selectionDrawFrame) return;
    this.selectionDrawFrame = requestAnimationFrame(() => {
      this.selectionDrawFrame = 0;
      if (!this.root?.isConnected) return;
      this.drawSelection();
    });
  }

  drawHoveredLayerOutline(ctx) {
    if (this.drag || !["select", "move"].includes(this.tool)) return;
    const layer = this.hoveredLayer();
    if (!layer) return;
    // The active Move layer already has its transform box.
    if (this.tool === "move" && layer.id === this.activeId) return;
    const points = this.selectionCorners(layer);
    if (points.length !== 4) return;
    ctx.save();
    ctx.strokeStyle = this.guideColor;
    ctx.setLineDash([7 / this.zoom, 7 / this.zoom]);
    ctx.lineWidth = 1.5 / Math.max(this.zoom, .001);
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index++) ctx.lineTo(points[index].x, points[index].y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  drawTextToolOverlay(ctx) {
    const session = this.inlineTextEdit;
    if (session) {
      const raster = this.inlineTextRaster(session);
      if (!raster) return;
      const layer = session.layerId ? this.layers.find((item) => item.id === session.layerId) : null;
      ctx.save();
      ctx.translate(session.x, session.y);
      ctx.rotate(((layer?.rotation || 0) * Math.PI) / 180);
      ctx.scale(layer?.scaleX || 1, layer?.scaleY || 1);
      ctx.drawImage(raster, -raster.width / 2, -raster.height / 2);
      ctx.restore();
      return;
    }
    if (this.tool !== "text" || !this.textPreviewPoint) return;
    const appearance = this.textAppearance();
    this.textPreviewRaster ||= {};
    const raster = this.cachedTextRaster(this.textPreviewRaster, INLINE_TEXT_PLACEHOLDER, appearance);
    const point = this.textPreviewPoint;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.globalAlpha = .72;
    ctx.drawImage(raster, -raster.width / 2, -raster.height / 2);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.guideColor;
    ctx.setLineDash([7 / this.zoom, 7 / this.zoom]);
    ctx.lineWidth = 1.5 / Math.max(this.zoom, .001);
    ctx.strokeRect(-raster.width / 2, -raster.height / 2, raster.width, raster.height);
    ctx.restore();
  }

  drawSelection() {
    if (this.closed) return;
    clearTimeout(this.selectionAntsTimer);
    if (this.documentSelection.edgeCanvas && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.selectionAntsTimer = setTimeout(() => {
        if (!this.closed && this.root.isConnected && !document.hidden && !this.drag) this.drawSelection();
      }, 80);
    }
    if (this.studio?.cropActions) {
      const rect = this.cropRect && this.normalizedRect(this.cropRect);
      this.studio.cropActions.hidden = !(this.tool === "crop" && !this.drag && rect?.w >= 4 && rect?.h >= 4);
    }
    if (this.selectionDrawFrame) {
      cancelAnimationFrame(this.selectionDrawFrame);
      this.selectionDrawFrame = 0;
    }
    const ctx = this.selCtx;
    const guideColor = getComputedStyle(this.root).getPropertyValue("--rms-ic-guide-color").trim();
    if (guideColor !== this.guideColor) {
      this.guideColor = guideColor;
      this.selectionStripePattern = null;
    }
    const view = this.syncSelectionOverlay();
    this.positionSmartControls(view);
    const close = this.studio?.selectionClose;
    if (close) {
      const fill = this.studio.selectionFill;
      const bounds = this.documentSelection.edgeCanvas?.selectionBounds;
      close.hidden = !bounds;
      if (fill) fill.hidden = !bounds;
      if (bounds) {
        const moving = this.drag?.type === "frame-move" ? this.drag : null;
        const cssScale = view.width / Math.max(1, this.viewport.clientWidth);
        const x = (view.originX + ((bounds.left + bounds.right) / 2 + Math.round(moving?.dx || 0)) * view.scale) / cssScale;
        const y = (view.originY + (bounds.top + Math.round(moving?.dy || 0)) * view.scale) / cssScale;
        const left = Math.max(19, Math.min(this.viewport.clientWidth - (fill ? 53 : 19), x));
        close.style.left = `${left}px`;
        close.style.top = `${Math.max(4, Math.min(this.viewport.clientHeight - 34, y - 38))}px`;
        if (fill) {
          fill.style.left = `${left + 34}px`;
          fill.style.top = close.style.top;
        }
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.selCanvas.width, this.selCanvas.height);
    // Document coordinates from here on. Pan and zoom live in this matrix and
    // nowhere else, which is what keeps the element itself still while they
    // change — and every line width and handle radius below keeps the size it
    // had, because the matrix carries exactly the old scale.
    const k = view.scale * this.selectionBufferScale;
    ctx.setTransform(k, 0, 0, k, view.originX * this.selectionBufferScale, view.originY * this.selectionBufferScale);
    ctx.save();
    ctx.globalAlpha = 1;
    this.drawDocumentSelection(ctx);
    this.drawFrameDraft(ctx);

    this.drawSmartSelection(ctx);
    this.drawSnapGuides(ctx);
    this.drawHoveredLayerOutline(ctx);
    const layer = this.activeLayer();
    // In brush/eraser mode hide the selection rect —
    // the user just wants to see the canvas under the brush, not the layer
    // bounds. The layer is still active (so paint lands on it), only its
    // visual outline is suppressed.
    const showTransformSelection = (this.tool === "move" || this.tool === "deform")
      && !["brush", "eraser", "layer-mask", "cropOut", "cropOut-adjust"].includes(this.drag?.type);
    if (layer && layer.visible !== false && showTransformSelection) {
      const deformMode = this.tool === "deform" && this.layerHasDeform(layer);
      const pts = deformMode ? layer.perspective.points : this.selectionCorners(layer);
      const handles = deformMode ? this.perspectiveHandles(layer) : this.selectionHandles(layer);
      ctx.save();
      ctx.strokeStyle = this.guideColor;
      ctx.setLineDash([7 / this.zoom, 7 / this.zoom]);
      ctx.fillStyle = this.guideColor;
      ctx.lineWidth = Math.max(1.5, 1.5 / this.zoom);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.stroke();
      const handle = Math.max(5, 7 / this.zoom);
      for (const h of handles) {
        if (h.type === "perspective") {
          ctx.beginPath();
          ctx.arc(h.x, h.y, handle, 0, Math.PI * 2);
          ctx.fill();
        } else if (h.type === "rotate") {
          const top = handles.find((item) => item.key === "top");
          if (top) {
            ctx.beginPath();
            ctx.moveTo(top.x, top.y);
            ctx.lineTo(h.x, h.y);
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(h.x, h.y, handle * .85, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(h.x - handle / 2, h.y - handle / 2, handle, handle);
        }
      }
      ctx.restore();
    }
    if (this.cropRect && this.tool === "cropOut") {
      const r = this.normalizedRect(this.cropRect);
      ctx.save();
      ctx.strokeStyle = this.guideColor;
      ctx.setLineDash([7 / this.zoom, 7 / this.zoom]);
      // The overlay leaves the crop area untouched and darkens everything
      // outside it, matching standard non-destructive crop editors.
      ctx.fillStyle = "rgba(0,0,0,.58)";
      ctx.fillRect(0, 0, this.docW, this.docH);
      ctx.clearRect(r.x, r.y, r.w, r.h);
      ctx.fillStyle = "rgba(127,201,138,.08)";
      ctx.lineWidth = Math.max(1.5, 1.5 / this.zoom);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      const handleSize = Math.max(6, 8 / this.zoom);
      for (const handle of this.cropOutHandles(r)) {
        ctx.fillStyle = this.guideColor;
        ctx.fillRect(handle.x - handleSize / 2, handle.y - handleSize / 2, handleSize, handleSize);
      }
      ctx.restore();
    } else if (this.cropRect) {
      const r = this.normalizedRect(this.cropRect);
      ctx.save();
      ctx.strokeStyle = this.guideColor;
      ctx.setLineDash([7 / this.zoom, 7 / this.zoom]);
      ctx.fillStyle = "rgba(127,201,138,.08)";
      ctx.lineWidth = Math.max(1.5, 1.5 / this.zoom);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    }
    this.drawTextToolOverlay(ctx);
    this.drawShapeEditor(ctx);
    if (!this.embedded) this.drawBrushCursor(ctx);
    ctx.restore();
    this.updateScreenBrushCursor();
    this.updateScreenShapeHandles();
  }

  drawSnapGuides(ctx) {
    if (!this.snapEnabled || !this.snapGuides) return;
    const { x, y } = this.snapGuides;
    const scale = Math.max(this.zoom, .001);
    ctx.save();
    ctx.beginPath();
    for (const axis of Array.isArray(x) ? x : [x]) {
      if (!Number.isFinite(axis)) continue;
      ctx.moveTo(axis, 0); ctx.lineTo(axis, this.docH);
    }
    for (const axis of Array.isArray(y) ? y : [y]) {
      if (!Number.isFinite(axis)) continue;
      ctx.moveTo(0, axis); ctx.lineTo(this.docW, axis);
    }
    ctx.setLineDash([7 / scale, 7 / scale]);
    ctx.strokeStyle = this.guideColor;
    ctx.lineWidth = 1.5 / scale;
    ctx.stroke();
    ctx.restore();
  }

  drawShapeEditor(ctx) {
    if (!this.isShapeTool()) return;
    const draft = this.shapeDraft?.type === this.tool ? this.shapeDraft : null;
    const record = draft ? null : this.activeShapeItemFor(this.activeLayer(), null, this.tool);
    const layer = record?.layer || null;
    const points = draft
      ? [...(draft.points || []), ...(draft.type === "line" && this.shapePreviewPoint ? [this.shapePreviewPoint] : [])]
      : (record ? this.shapeCanvasPoints(layer, record.index) : []);
    if (!points.length) return;
    const isClosed = draft ? (draft.type === "rectangle" && points.length === 4) : this.shapeIsClosed(record?.shape);
    const stroke = Math.max(1.5, 2 / Math.max(this.zoom, 0.001));
    const handle = Math.max(6, 8 / Math.max(this.zoom, 0.001));
    ctx.save();
    // Multinode uses the screen SVG below for a sharp outline and handles;
    // the canvas version is retained only for the standalone editor.
    if (this.embedded) {
      ctx.restore();
      return;
    }
    ctx.strokeStyle = this.guideColor;
    ctx.setLineDash([7 / this.zoom, 7 / this.zoom]);
    ctx.fillStyle = layer ? "rgba(127,201,138,.10)" : "#ffffff";
    ctx.lineWidth = stroke;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index++) ctx.lineTo(points[index].x, points[index].y);
    if (isClosed) ctx.closePath();
    // Existing shapes are rendered by their layer; a draft needs its own fill.
    if (isClosed && !layer) ctx.fill();
    ctx.stroke();
    const handles = layer ? this.shapeHandles(layer, record.index) : (draft?.points || []).map((point, index) => ({ kind: "point", index, x: point.x, y: point.y }));
    if (!this.embedded) {
      for (const item of handles) {
        if (item.kind === "edge" || item.kind === "rect-edge") {
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = this.guideColor;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(item.x, item.y, handle * .42, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = this.guideColor;
          ctx.fillRect(item.x - handle / 2, item.y - handle / 2, handle, handle);
        }
      }
    }
    if (draft && this.tool === "line" && points.length >= 3) {
      const first = points[0];
      ctx.setLineDash([7 / this.zoom, 7 / this.zoom]);
      ctx.beginPath();
      ctx.arc(first.x, first.y, handle * .85, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  moveBrushPointer(event) {
    if (!this.embedded || this.closed || this.eyedropperActive || this.snapEnabled || event.shiftKey) return;
    if (!["brush", "eraser"].includes(this.tool)) return;
    if (this.drag ? !["brush","eraser","layer-mask","output-mask"].includes(this.drag.type) : event.target !== this.selCanvas) return;
    this.brushCursorMotion.move(event);
  }

  updateScreenBrushCursor(pointerView = null) {
    const cursor = this.brushScreenCursor;
    if (!cursor) return;
    const brushKind = (this.drag?.type === "brush" || this.drag?.type === "eraser" || this.drag?.type === "layer-mask")
      ? this.drag.type
      : (this.brushPreviewKind || this.tool);
    const hasCursor = Number.isFinite(this.brushCursor?.x) && Number.isFinite(this.brushCursor?.y);
    if (!this.embedded || !hasCursor || !["eraser", "brush", "layer-mask"].includes(brushKind)) {
      this.brushCursorMotion.hide();
      return;
    }
    const settings = brushKind === "brush" || brushKind === "layer-mask"
      ? this.brush
      : this.eraserBrushSettings();
    const view = pointerView || this.drag?.pointerView || this.selectionOverlayView();
    const viewportRect = { left: view.left, top: view.top, right: view.left + view.width, bottom: view.top + view.height };
    if (!view.width || !view.height) {
      this.brushCursorMotion.hide();
      return;
    }
    const clientX = view.left + view.originX + this.brushCursor.x * view.scale;
    const clientY = view.top + view.originY + this.brushCursor.y * view.scale;
    if (clientX < viewportRect.left || clientX > viewportRect.right || clientY < viewportRect.top || clientY > viewportRect.bottom) {
      this.brushCursorMotion.hide();
      return;
    }
    const cssWidth=view.cssWidth ?? this.viewport.clientWidth, cssHeight=view.cssHeight ?? this.viewport.clientHeight;
    const cssScale = view.width / Math.max(1, cssWidth) || 1;
    const size = Math.max(2, Number(settings?.size) || 2) / cssScale;
    const softness = clamp(Number(settings?.softness) / 100, 0, 1);
    const hardStop = Math.round((1 - softness) * 100);
    const squareBrush = brushKind === "brush" && !this.outputMaskEditMode && !this.isEditingLayerMask(this.activeLayer()) && this.brush.shape === "square";
    const strokeColor = brushKind === "brush"
      ? "#78aaff"
      : brushKind === "layer-mask"
        ? (this.drag?.paintWhite === false ? "#111111" : "#ffffff")
        : (this.eraser.mode === "restore" ? "#8cc8ff" : "#ff7878");
    const fillColor = brushKind === "brush"
      ? this.hexToRgbString(this.brush.color)
      : brushKind === "layer-mask"
        ? (this.drag?.paintWhite === false ? "0,0,0" : "255,255,255")
        : (this.eraser.mode === "restore" ? "140,200,255" : "255,120,120");
    const projected = this.updateProjectedBrushCursor(brushKind, view, size, softness, squareBrush);
    const follow = !this.snapEnabled && !this.brushPointerShift && (!this.drag || ["brush","eraser","layer-mask","output-mask"].includes(this.drag.type));
    this.brushCursorMotion.setAppearance(this.selCanvas, {
      size: size * cssScale, softness, square: squareBrush, stroke: strokeColor, fill: fillColor,
      cross: Math.min(22, Math.max(5, size * 0.42)) * cssScale,
    }, follow && !projected);
    this.brushCursorMotion.configure({...view,cssWidth,cssHeight},follow);
    this.brushCursorMotion.place(clientX,clientY);
    const appearanceKey = `${size}:${softness}:${squareBrush}:${strokeColor}:${fillColor}`;
    if (this.brushCursorAppearanceKey === appearanceKey) return;
    this.brushCursorAppearanceKey = appearanceKey;
    cursor.style.width = `${size}px`;
    cursor.style.height = `${size}px`;
    cursor.style.setProperty("--rms-brush-stroke", strokeColor);
    cursor.style.setProperty("--rms-brush-cross", `${Math.min(22, Math.max(5, size * 0.42))}px`);
    // The solid/dashed inner ring is the fully opaque core. It gives an
    // immediate visual answer for where softness begins, independently of
    // the current document zoom because this cursor lives in screen space.
    cursor.style.setProperty("--rms-brush-hard-size", `${Math.max(0, size * (1 - softness))}px`);
    cursor.classList.toggle("has-softness", softness > 0.01);
    cursor.classList.toggle("is-square", squareBrush);
    cursor.style.borderRadius = squareBrush ? "0" : "50%";
    cursor.style.background = squareBrush
      ? `linear-gradient(rgba(${fillColor},.13), rgba(${fillColor},.13))`
      : `radial-gradient(circle closest-side, rgba(${fillColor},.13) 0%, rgba(${fillColor},.13) ${hardStop}%, ${Array.from({ length: 24 }, (_, index) => {
        const t = (index + 1) / 24;
        return `rgba(${fillColor},${.13 * softBrushFalloff(t)}) ${hardStop + (100 - hardStop) * t}%`;
      }).join(",")})`;
  }

  updateProjectedBrushCursor(kind, view, size, softness, square) {
    const layer = this.drag?.layer || this.activeLayer();
    const editsLayer = kind === "eraser" || kind === "layer-mask" || this.isEditingLayerMask(layer) || layer?.emptyPaintLayer;
    const projected = !!layer && !this.outputMaskEditMode && editsLayer
      && (this.layerHasDeform(layer) || Math.abs(Math.abs(layer.scaleX) - Math.abs(layer.scaleY)) > .0001
        || (square && Math.abs(layer.rotation || 0) > .0001));
    const cursor = this.brushScreenCursor;
    cursor.classList.toggle("is-projected", projected);
    if (!projected) return false;
    const p = this.brushCursor, local = this.toLayerLocalUnbounded(layer, p.x, p.y);
    if (!local) { cursor.classList.remove("is-projected"); return false; }
    const radius = this.drag?.brushStroke?.radius || (kind === "eraser"
      ? this.eraserRadiusForLayer(layer, p) : this.brushRadiusForLayer(layer, p));
    const scale = view.scale * (view.cssWidth ?? this.viewport.clientWidth) / view.width;
    const path = factor => {
      if (factor <= 0) return "";
      const points = square ? [[-1,-1],[1,-1],[1,1],[-1,1]]
        : Array.from({length:64}, (_, i) => [Math.cos(i*Math.PI/32), Math.sin(i*Math.PI/32)]);
      return points.map(([x,y], i) => {
        const point = this.layerLocalToCanvas(layer, local.x + x*radius*factor, local.y + y*radius*factor);
        return point ? `${i ? "L" : "M"}${(size/2+(point.x-p.x)*scale).toFixed(2)} ${(size/2+(point.y-p.y)*scale).toFixed(2)}` : "";
      }).join(" ") + " Z";
    };
    let svg = cursor.querySelector("svg");
    if (!svg) {
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "rms-ic-brush-footprint");
      for (const cls of ["contrast", "edge", "contrast soft", "soft"]) {
        const line = document.createElementNS(svg.namespaceURI, "path");
        line.setAttribute("class", cls); svg.append(line);
      }
      cursor.append(svg);
    }
    svg.setAttribute("width", String(size)); svg.setAttribute("height", String(size));
    const outer = path(1), inner = softness > .01 ? path(1-softness) : "";
    [...svg.children].forEach((line, i) => line.setAttribute("d", i < 2 ? outer : inner));
    return true;
  }

  updateScreenShapeHandles() {
    const overlay = this.shapeScreenHandles;
    if (!overlay) return;
    if (!this.embedded || !this.isShapeTool()) {
      // Move used to mutate this DOM subtree on every animation frame even
      // though it has no shape handles. Avoid the resulting style/layout work.
      if (overlay.childElementCount) overlay.replaceChildren();
      return;
    }
    overlay.replaceChildren();
    const draft = this.shapeDraft?.type === this.tool ? this.shapeDraft : null;
    const record = draft ? null : this.activeShapeItemFor(this.activeLayer(), null, this.tool);
    const layer = record?.layer || null;
    const points = draft
      ? [...(draft.points || []), ...(draft.type === "line" && this.shapePreviewPoint ? [this.shapePreviewPoint] : [])]
      : (record ? this.shapeCanvasPoints(layer, record.index) : []);
    if (!points.length) return;
    const handles = layer
      ? this.shapeHandles(layer, record.index)
      : (draft?.points || []).map((point, index) => ({ kind: "point", index, x: point.x, y: point.y }));
    const view = this.selectionOverlayView();
    const viewportRect = { left: view.left, top: view.top, right: view.left + view.width, bottom: view.top + view.height, width: view.width, height: view.height };
    if (!view.width || !view.height) return;
    // Viewport-local: the handles live in the same screen space the overlay does.
    const screenPoints = points.map((point) => ({
      x: view.originX + point.x * view.scale,
      y: view.originY + point.y * view.scale,
    }));
    const svgNs = "http://www.w3.org/2000/svg";
    const outline = document.createElementNS(svgNs, "svg");
    outline.classList.add("rms-ic-shape-screen-outline");
    outline.setAttribute("viewBox", `0 0 ${viewportRect.width} ${viewportRect.height}`);
    outline.setAttribute("width", String(viewportRect.width));
    outline.setAttribute("height", String(viewportRect.height));
    const path = document.createElementNS(svgNs, "path");
    const closed = draft ? (["rectangle", "gradient"].includes(draft.type) && screenPoints.length === 4) : this.shapeIsClosed(record?.shape);
    path.setAttribute("d", `${screenPoints.map((point, index) => `${index ? "L" : "M"}${point.x} ${point.y}`).join(" ")}${closed ? " Z" : ""}`);
    path.setAttribute("fill", !layer && draft?.type === "rectangle" && closed ? "#ffffff" : "none");
    path.setAttribute("stroke", "var(--rms-ic-guide-color)");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-dasharray", "7 7");
    path.setAttribute("vector-effect", "non-scaling-stroke");
    outline.append(path);
    overlay.append(outline);
    for (const handle of handles) {
      const localX = view.originX + handle.x * view.scale;
      const localY = view.originY + handle.y * view.scale;
      if (localX < 0 || localX > view.width || localY < 0 || localY > view.height) continue;
      const element = document.createElement("span");
      const edge = handle.kind === "edge" || handle.kind === "rect-edge";
      element.className = `rms-ic-shape-screen-handle ${edge ? "is-edge" : "is-corner"}`;
      element.style.left = `${localX}px`;
      element.style.top = `${localY}px`;
      overlay.append(element);
    }
  }

  /** The pad the overlay's *contents* need: everything drawn outside the document.
   *
   * Also the editor's hit area. Clicks beyond it are clicks on empty viewport,
   * which is what `pointerDown` and `viewportPointerDown` both test against, so
   * growing the element below cannot quietly enlarge what the tools respond to.
   */
  selectionOverlayContentPad(layer = this.activeLayer()) {
    const points = [];
    if (layer && layer.visible !== false) {
      const deformMode = this.tool === "deform" && this.layerHasDeform(layer);
      points.push(...(deformMode ? layer.perspective.points : this.selectionCorners(layer)));
      points.push(...(deformMode ? this.perspectiveHandles(layer) : this.selectionHandles(layer)));
    }
    const hoveredLayer = this.hoveredLayer();
    if (hoveredLayer && hoveredLayer !== layer) points.push(...this.selectionCorners(hoveredLayer));
    if (this.cropRect) {
      const r = this.normalizedRect(this.cropRect);
      points.push(
        { x: r.x, y: r.y },
        { x: r.x + r.w, y: r.y },
        { x: r.x + r.w, y: r.y + r.h },
        { x: r.x, y: r.y + r.h },
      );
    }
    const draft = this.shapeDraft?.type === this.tool ? this.shapeDraft : null;
    const record = draft ? null : this.activeShapeItemFor(this.activeLayer(), null, this.isShapeTool() ? this.tool : null);
    const shapePoints = draft
      ? [...(draft.points || []), ...(draft.type === "line" && this.shapePreviewPoint ? [this.shapePreviewPoint] : [])]
      : (record ? this.shapeCanvasPoints(record.layer, record.index) : []);
    points.push(...shapePoints);
    // A selected shape may intentionally sit beyond the document. Keep the
    // hit canvas large enough to re-enter it even after switching back to
    // Select; only the visual fill itself is clipped by its document canvas.
    if (!this.isShapeTool() && layer?.shapeLayer && layer.visible !== false) {
      for (let index = 0; index < this.shapeItems(layer).length; index++) {
        points.push(...this.shapeCanvasPoints(layer, index));
      }
    }
    if (!this.embedded && this.pointIsInsideDocument(this.brushCursor) && (this.brushPreviewKind || ["brush", "eraser"].includes(this.tool) || ["brush", "eraser", "layer-mask"].includes(this.drag?.type))) {
      const brushKind = (this.drag?.type === "brush" || this.drag?.type === "eraser" || this.drag?.type === "layer-mask")
        ? this.drag.type
        : (this.brushPreviewKind || this.tool);
      const settings = brushKind === "brush" || brushKind === "layer-mask"
        ? this.brush
        : this.eraserBrushSettings();
      const radius = this.brushCursorRadius(settings);
      const room = radius + 12 / Math.max(this.zoom, 0.001);
      points.push(
        { x: this.brushCursor.x - room, y: this.brushCursor.y - room },
        { x: this.brushCursor.x + room, y: this.brushCursor.y + room },
      );
    }
    let pad = SELECTION_OVERLAY_BASE_PAD;
    for (const p of points) {
      if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) continue;
      pad = Math.max(pad, -p.x, p.x - this.docW, -p.y, p.y - this.docH);
    }
    const handleRoom = Math.max(24, 24 / Math.max(this.zoom, 0.001));
    return Math.ceil(clamp(pad + handleRoom, SELECTION_OVERLAY_BASE_PAD, SELECTION_OVERLAY_MAX_PAD));
  }

  /** Whether a document-space point falls on the part of the overlay the tools own.
   *
   * The element reaches past the viewport, but the editor still answers only
   * within the pad its contents need — so every gesture keeps the boundary it
   * had before the element grew.
   */
  pointIsOnOverlayContent(point) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const pad = this.selectionOverlayContentPad();
    return point.x >= -pad && point.x <= this.docW + pad
      && point.y >= -pad && point.y <= this.docH + pad;
  }

  brushDocumentRadius(size) {
    // The measured scale includes viewport zoom and outer ComfyUI graph zoom.
    return (Math.max(1, Number(size) || 1) / 2) / Math.max(.0001, (this.drag?.pointerView || this.selectionOverlayView()).scale);
  }

  brushCursorRadius(settings) {
    return this.brushDocumentRadius(settings?.size);
  }

  /** How the document maps onto the viewport the overlay covers.
   *
   * Measured from the two boxes rather than re-derived from zoom and pan: the
   * editor can itself be scaled from outside — the ComfyUI graph zoom does
   * exactly that — and a measured box accounts for it for free.
   *
   * The single source of truth for every screen<->document conversion. Nothing
   * may divide by `selCanvas.width`: the backing store is sized in device
   * pixels, so canvas pixels are neither CSS pixels nor document pixels.
   */
  selectionOverlayView() {
    const viewportRect = this.viewport.getBoundingClientRect();
    const documentRect = this.canvasWrap.getBoundingClientRect();
    const scale = this.docW > 0 && documentRect.width
      ? documentRect.width / this.docW
      : Math.max(this.zoom, 0.001);
    return {
      scale,
      originX: documentRect.left - viewportRect.left,
      originY: documentRect.top - viewportRect.top,
      width: viewportRect.width,
      height: viewportRect.height,
      left: viewportRect.left,
      top: viewportRect.top,
      cssWidth: this.viewport.clientWidth,
      cssHeight: this.viewport.clientHeight,
    };
  }

  /** Size the buffer to the viewport. Pan and zoom must not touch it.
   *
   * The overlay used to be a document-sized element inside the zoomed wrapper,
   * so every pan and zoom step resized it: measured at 46 geometry changes in
   * six seconds of dragging, each one reallocating a multi-megapixel buffer and
   * relaying out a ~4000px element. The browser cannot re-rasterise that in
   * time, and the half-drawn tiles were the stray lines that came and went
   * around the canvas. Now only a viewport resize changes anything here.
   */
  syncSelectionOverlay() {
    const view = this.drag?.gpuMovePreview?.selectionView || this.selectionOverlayView();
    const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(view.width * ratio));
    const height = Math.max(1, Math.round(view.height * ratio));
    if (this.selCanvas.width !== width || this.selCanvas.height !== height) {
      this.selCanvas.width = width;
      this.selCanvas.height = height;
    }
    // Read back from the buffer that exists, so rounding can never leave the
    // drawing transform disagreeing with it.
    this.selectionBufferScale = view.width ? this.selCanvas.width / view.width : 1;
    return view;
  }

  strokeSelectionContour(ctx, path) {
    ctx.save();
    ctx.globalAlpha = 1;
    // Include outer ComfyUI zoom, so the contour stays readable in screen pixels.
    const matrix = ctx.getTransform();
    const scale = Math.max(.001, Math.hypot(matrix.a, matrix.b) / this.selectionBufferScale);
    if (!this.selectionStripePattern) {
      const tile = document.createElement('canvas'); tile.width = tile.height = 14;
      const tc = tile.getContext('2d');
      tc.fillStyle = '#182119'; tc.fillRect(0, 0, 14, 14);
      tc.strokeStyle = this.guideColor; tc.lineWidth = 7;
      for (let x=-14;x<=28;x+=14) { tc.beginPath();tc.moveTo(x,0);tc.lineTo(x+14,14);tc.stroke(); }
      this.selectionStripePattern = ctx.createPattern(tile, 'repeat');
    }
    const phase = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : (performance.now() / 90) % 14;
    this.selectionStripePattern.setTransform(new DOMMatrix().scale(1/scale).translate(phase,0));
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = '#182119';
    if (path) ctx.stroke(path); else ctx.stroke();
    ctx.lineWidth = 2 / scale;
    ctx.strokeStyle = this.selectionStripePattern;
    if (path) ctx.stroke(path); else ctx.stroke();
    ctx.restore();
  }

  drawDocumentSelection(ctx) {
    const edge = this.documentSelection.edgeCanvas;
    if (!edge) return;
    ctx.save();
    // While the area is being dragged the committed contour follows the
    // cursor, so the user sees where it will land before letting go.
    const moving = this.drag?.type === "frame-move" ? this.drag : null;
    if (moving) ctx.translate(Math.round(moving.dx), Math.round(moving.dy));
    if (edge.selectionPath) this.strokeSelectionContour(ctx, edge.selectionPath);
    else ctx.drawImage(edge, 0, 0);
    ctx.restore();
  }

  /** The gradient rectangle and its direction, while it is being dragged. */

  /** The rubber band, drawn only while a Frame drag is in flight. */
  drawFrameDraft(ctx) {
    if (this.drag?.type === "lasso") {
      const points = this.drag.points;
      ctx.save(); ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
      for (const p of points.slice(1)) ctx.lineTo(p.x,p.y);
      ctx.closePath();
      this.strokeSelectionContour(ctx);
      ctx.restore();return;
    }
    const drag = this.drag?.type === "frame" ? this.drag : null;
    if (!drag) return;
    const r = this.normalizedRect(drag.rect);
    if (r.w < 1 || r.h < 1) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    this.strokeSelectionContour(ctx);
    ctx.restore();
  }

  drawSmartSelection(ctx) {
    const selection = this.smartSelection;
    const layer = this.layers.find((item) => item.id === selection.layerId);
    if (!layer || this.tool !== "smart") return;
    if (selection.tintCanvas) {
      this.drawLayer(ctx, {
        ...layer,
        img: selection.tintCanvas,
        editCanvas: null,
        opacity: 1,
        blendMode: "Normal",
      });
    }
    const radius = Math.max(4, 6 / Math.max(this.zoom, 0.001));
    const stroke = Math.max(1, 1.5 / Math.max(this.zoom, 0.001));
    ctx.save();
    ctx.lineWidth = stroke;
    for (const [points, fill, outline] of [
      [selection.positive, "#54dcbe", "#e8fff9"],
      [selection.negative, "#ef6c73", "#fff0f1"],
    ]) {
      for (const point of points) {
        const canvasPoint = this.layerLocalToCanvas(layer, point.x, point.y);
        if (!canvasPoint) continue;
        ctx.fillStyle = fill;
        ctx.strokeStyle = outline;
        ctx.beginPath();
        ctx.arc(canvasPoint.x, canvasPoint.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  selectionHandles(layer) {
    const pts = this.selectionCorners(layer);
    const mid = (a, b, key, type, cursor) => ({
      key,
      type,
      cursor,
      x: (pts[a].x + pts[b].x) / 2,
      y: (pts[a].y + pts[b].y) / 2,
    });
    const top = mid(0, 1, "top", "scale-y", "ns-resize");
    // Deformed selections use an axis-aligned overlay, so their rotate handle
    // stays above that overlay even while the four rendered corners rotate.
    const angle = this.layerHasDeform(layer)
      ? -Math.PI / 2
      : (layer.rotation || 0) * Math.PI / 180 - Math.PI / 2;
    return [
      { key: "nw", type: "scale", cursor: "nwse-resize", x: pts[0].x, y: pts[0].y },
      top,
      { key: "ne", type: "scale", cursor: "nesw-resize", x: pts[1].x, y: pts[1].y },
      mid(1, 2, "right", "scale-x", "ew-resize"),
      { key: "se", type: "scale", cursor: "nwse-resize", x: pts[2].x, y: pts[2].y },
      mid(2, 3, "bottom", "scale-y", "ns-resize"),
      { key: "sw", type: "scale", cursor: "nesw-resize", x: pts[3].x, y: pts[3].y },
      mid(3, 0, "left", "scale-x", "ew-resize"),
      {
        key: "rotate",
        type: "rotate",
        cursor: "grab",
        x: top.x + Math.cos(angle) * (28 / this.zoom),
        y: top.y + Math.sin(angle) * (28 / this.zoom),
      },
    ];
  }

  perspectiveHandles(layer) {
    const pts = layer.perspective?.points || this.layerCorners(layer);
    return pts.map((p, index) => ({
      key: `perspective-${index}`,
      type: "perspective",
      cursor: "grab",
      index,
      x: p.x,
      y: p.y,
    }));
  }

  layerCorners(layer) {
    const w = layer.naturalWidth * Math.abs(layer.scaleX || 1);
    const h = layer.naturalHeight * Math.abs(layer.scaleY || 1);
    const points = [
      { x: -w / 2, y: -h / 2 },
      { x: w / 2, y: -h / 2 },
      { x: w / 2, y: h / 2 },
      { x: -w / 2, y: h / 2 },
    ];
    const rad = (layer.rotation || 0) * Math.PI / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return points.map((p) => ({
      x: layer.cx + p.x * c - p.y * s,
      y: layer.cy + p.x * s + p.y * c,
    }));
  }

  fullLayerLocalBounds(layer) {
    const width = Math.max(1, Number(layer?.naturalWidth) || 1);
    const height = Math.max(1, Number(layer?.naturalHeight) || 1);
    return { x: 0, y: 0, width, height, cx: width / 2, cy: height / 2 };
  }

  alphaContentBounds(layer) {
    const source = layer?.editCanvas || layer?.img || layer?.baseImg;
    const width = Math.max(1, Math.round(Number(layer?.naturalWidth) || source?.width || source?.naturalWidth || 1));
    const height = Math.max(1, Math.round(Number(layer?.naturalHeight) || source?.height || source?.naturalHeight || 1));
    if (!source) return null;
    const version = `${layer.editVersion || 0}:${layer.brushSize || ""}:${width}x${height}`;
    const cached = layer._alphaContentBounds;
    if (cached?.source === source && cached.version === version) return cached.bounds;

    try {
      // Reading the live edit canvas repeatedly makes Chromium switch it to
      // CPU rendering. Bounds are read-only metadata; inspect a separate copy
      // so later eraser/restore stamps keep the original GPU backing store.
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(source, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height).data;
      let minX = width;
      let minY = height;
      let maxX = -1;
      let maxY = -1;
      // Row spans also describe the silhouette after a perspective transform.
      // Cache them with the pixels; scaling must never trigger another readback.
      const rows = new Int32Array(height * 2).fill(-1);
      // Ignore only the virtually transparent tail of a soft brush. This
      // follows what the eye sees while avoiding a full-canvas box caused by
      // stray alpha values that are indistinguishable from zero.
      const alphaThreshold = 2;
      for (let y = 0; y < height; y++) {
        let alphaIndex = (y * width * 4) + 3;
        let rowLeft = width;
        let rowRight = -1;
        for (let x = 0; x < width; x++, alphaIndex += 4) {
          if (pixels[alphaIndex] <= alphaThreshold) continue;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
          rowLeft = Math.min(rowLeft, x);
          rowRight = x + 1;
        }
        if (rowRight >= 0) { rows[y * 2] = rowLeft; rows[y * 2 + 1] = rowRight; }
      }
      const bounds = maxX >= minX && maxY >= minY ? {
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX + 1),
        height: Math.max(1, maxY - minY + 1),
        cx: (minX + maxX + 1) / 2,
        cy: (minY + maxY + 1) / 2,
      } : null;
      layer._alphaContentBounds = { source, version, bounds, rows };
      return bounds;
    } catch {
      // Imported legacy projects can contain a source the browser refuses to
      // read. Geometry metadata still gives shapes a tight box; other layers
      // safely fall back to their source bounds.
      layer._alphaContentBounds = { source, version, bounds: null };
      return null;
    }
  }

  layerContentBounds(layer) {
    const fallback = this.fullLayerLocalBounds(layer);
    let bounds = null;
    if (layer?.contentAwareRaster) {
      bounds = this.alphaContentBounds(layer);
    } else if (layer?.shapeLayer) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const shape of this.shapeItems(layer)) {
        const points = (shape?.points || []).filter((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y));
        if (!points.length) continue;
        const isFilled = this.shapeIsClosed(shape) && shape.renderMode !== "outline";
        const padding = isFilled ? 0 : Math.max(.5, (Number(shape.strokeWidth) || 1) / 2);
        for (const point of points) {
          minX = Math.min(minX, point.x - padding);
          minY = Math.min(minY, point.y - padding);
          maxX = Math.max(maxX, point.x + padding);
          maxY = Math.max(maxY, point.y + padding);
        }
      }
      if (Number.isFinite(minX)) {
        bounds = {
          x: minX,
          y: minY,
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
          cx: (minX + maxX) / 2,
          cy: (minY + maxY) / 2,
        };
      }
    } else if (layer?.emptyPaintLayer) {
      bounds = this.alphaContentBounds(layer);
      // Saved brush paths are a deterministic fallback for older projects
      // whose image URL cannot be sampled by the browser. Alpha remains the
      // primary source because it also reflects erasing.
      if (!bounds && Array.isArray(layer.brushStrokes) && layer.brushStrokes.length) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        const currentSize = Math.max(1, Number(layer.brushSize) || Number(this.brush?.size) || 1);
        for (const stroke of layer.brushStrokes) {
          const radius = Math.max(.25, Number(stroke?.radius) || .25)
            * currentSize / Math.max(1, Number(stroke?.size) || currentSize);
          for (const point of stroke?.points || []) {
            if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) continue;
            minX = Math.min(minX, point.x - radius);
            minY = Math.min(minY, point.y - radius);
            maxX = Math.max(maxX, point.x + radius);
            maxY = Math.max(maxY, point.y + radius);
          }
        }
        if (Number.isFinite(minX)) {
          bounds = {
            x: minX,
            y: minY,
            width: Math.max(1, maxX - minX),
            height: Math.max(1, maxY - minY),
            cx: (minX + maxX) / 2,
            cy: (minY + maxY) / 2,
          };
        }
      }
    } else {
      // Imported PNGs, RMBG results and restored image layers can all contain
      // transparent padding. Their transform handles follow the visible pixels.
      bounds = this.alphaContentBounds(layer);
    }
    if (!bounds) return fallback;

    // Layer/brush blur is applied after the source bitmap, so it is not part
    // of the alpha scan. Convert its visible reach back to source coordinates
    // before the common layer transform is applied.
    const blur = Math.max(0, Number(layer.blur) || 0)
      + (layer.emptyPaintLayer ? Math.max(0, Number(layer.brushBlur) || 0) : 0);
    if (!blur) return bounds;
    const padX = blur * 2 / Math.max(.001, Math.abs(layer.scaleX || 1));
    const padY = blur * 2 / Math.max(.001, Math.abs(layer.scaleY || 1));
    return {
      x: bounds.x - padX,
      y: bounds.y - padY,
      width: bounds.width + padX * 2,
      height: bounds.height + padY * 2,
      cx: bounds.cx,
      cy: bounds.cy,
    };
  }

  setLayerTransformAroundLocalPoint(layer, localPoint, canvasPoint, scaleX, scaleY, rotation) {
    layer.scaleX = scaleX;
    layer.scaleY = scaleY;
    layer.rotation = rotation;
    const localX = (localPoint.x - layer.naturalWidth / 2) * scaleX;
    const localY = (localPoint.y - layer.naturalHeight / 2) * scaleY;
    const radians = rotation * Math.PI / 180;
    layer.cx = canvasPoint.x - (localX * Math.cos(radians) - localY * Math.sin(radians));
    layer.cy = canvasPoint.y - (localX * Math.sin(radians) + localY * Math.cos(radians));
  }

  selectionCorners(layer) {
    const bounds = this.layerContentBounds(layer);
    if (this.layerHasDeform(layer) && (!layer.shapeLayer || layer.contentAwareRaster) && layer._alphaContentBounds?.bounds) {
      const corners = this.deformedAlphaCorners(layer);
      if (corners) return corners;
    }
    const left = (layer.scaleX || 1) < 0 ? bounds.x + bounds.width : bounds.x;
    const right = (layer.scaleX || 1) < 0 ? bounds.x : bounds.x + bounds.width;
    const top = (layer.scaleY || 1) < 0 ? bounds.y + bounds.height : bounds.y;
    const bottom = (layer.scaleY || 1) < 0 ? bounds.y : bounds.y + bounds.height;
    const mapped = [
      this.layerLocalToCanvas(layer, left, top),
      this.layerLocalToCanvas(layer, right, top),
      this.layerLocalToCanvas(layer, right, bottom),
      this.layerLocalToCanvas(layer, left, bottom),
    ].filter(Boolean);
    if (mapped.length !== 4) return this.layerCorners(layer);
    if (this.layerHasDeform(layer)) {
      const minX = Math.min(...mapped.map((p) => p.x));
      const maxX = Math.max(...mapped.map((p) => p.x));
      const minY = Math.min(...mapped.map((p) => p.y));
      const maxY = Math.max(...mapped.map((p) => p.y));
      return [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
    }
    return mapped;
  }

  deformedAlphaCorners(layer) {
    const alpha = layer._alphaContentBounds;
    const rows = alpha?.rows;
    if (!rows) return null;
    const source = normalizePerspectiveSourceBounds(layer.perspective.sourceBounds, layer.naturalWidth, layer.naturalHeight);
    const pad = 2 * (Math.max(0, Number(layer.blur) || 0)
      + (layer.emptyPaintLayer ? Math.max(0, Number(layer.brushBlur) || 0) : 0));
    const key = `${layer.perspective.points.map(p => `${p.x},${p.y}`).join(';')}:${source.x},${source.y},${source.width},${source.height}:${pad}`;
    const cached = layer._deformedAlphaBounds;
    if (cached?.alpha === alpha && cached.key === key) return cached.corners;
    const inverse = this.inverseHomographyFromUnitSquare(layer.perspective.points);
    const forward = inverse && this.invertMat3(Array.from(inverse));
    if (!forward) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let y = Math.max(0, Math.floor(source.y)); y < Math.min(rows.length / 2, source.y + source.height); y++) {
      if (rows[y * 2] < 0) continue;
      const left = Math.max(source.x, rows[y * 2]), right = Math.min(source.x + source.width, rows[y * 2 + 1]);
      if (right <= left) continue;
      const top = Math.max(source.y, y), bottom = Math.min(source.y + source.height, y + 1);
      for (const [x, py] of [[left, top], [right, top], [right, bottom], [left, bottom]]) {
        const { u, v } = perspectiveLocalToUnit(source, x, py);
        const z = forward[2] * u + forward[5] * v + forward[8];
        if (!Number.isFinite(z) || Math.abs(z) < .00001) return null;
        const px = (forward[0] * u + forward[3] * v + forward[6]) / z;
        const mappedY = (forward[1] * u + forward[4] * v + forward[7]) / z;
        minX = Math.min(minX, px); maxX = Math.max(maxX, px);
        minY = Math.min(minY, mappedY); maxY = Math.max(maxY, mappedY);
      }
    }
    if (!Number.isFinite(minX)) return null;
    const corners = [{ x: minX - pad, y: minY - pad }, { x: maxX + pad, y: minY - pad },
      { x: maxX + pad, y: maxY + pad }, { x: minX - pad, y: maxY + pad }];
    layer._deformedAlphaBounds = { alpha, key, corners };
    return corners;
  }

  layerLocalToCanvasAffine(layer, x, y) {
    const localX = (x - layer.naturalWidth / 2) * (layer.scaleX || 1);
    const localY = (y - layer.naturalHeight / 2) * (layer.scaleY || 1);
    const rad = (layer.rotation || 0) * Math.PI / 180;
    return {
      x: layer.cx + localX * Math.cos(rad) - localY * Math.sin(rad),
      y: layer.cy + localX * Math.sin(rad) + localY * Math.cos(rad),
    };
  }

  deformBaseCorners(layer, sourceBounds = null) {
    const bounds = normalizePerspectiveSourceBounds(
      sourceBounds || this.layerContentBounds(layer),
      layer.naturalWidth,
      layer.naturalHeight,
    );
    const left = (layer.scaleX || 1) < 0 ? bounds.x + bounds.width : bounds.x;
    const right = (layer.scaleX || 1) < 0 ? bounds.x : bounds.x + bounds.width;
    const top = (layer.scaleY || 1) < 0 ? bounds.y + bounds.height : bounds.y;
    const bottom = (layer.scaleY || 1) < 0 ? bounds.y : bounds.y + bounds.height;
    return [
      this.layerLocalToCanvasAffine(layer, left, top),
      this.layerLocalToCanvasAffine(layer, right, top),
      this.layerLocalToCanvasAffine(layer, right, bottom),
      this.layerLocalToCanvasAffine(layer, left, bottom),
    ];
  }

  ensurePerspective(layer) {
    if (!layer) return null;
    if (!layer.perspective || !Array.isArray(layer.perspective.points) || layer.perspective.points.length !== 4) {
      const sourceBounds = normalizePerspectiveSourceBounds(
        this.layerContentBounds(layer),
        layer.naturalWidth,
        layer.naturalHeight,
      );
      layer.perspective = {
        points: this.deformBaseCorners(layer, sourceBounds),
        sourceBounds,
        committed: false,
      };
    }
    return layer.perspective;
  }

  pointInTriangle(p, a, b, c) {
    const area = (p1, p2, p3) => (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y)) / 2;
    const full = Math.abs(area(a, b, c));
    const sum = Math.abs(area(p, b, c)) + Math.abs(area(a, p, c)) + Math.abs(area(a, b, p));
    return Math.abs(sum - full) <= Math.max(0.5, full * 0.002);
  }

  pointInQuad(p, pts) {
    return this.pointInTriangle(p, pts[0], pts[1], pts[2]) || this.pointInTriangle(p, pts[0], pts[2], pts[3]);
  }

  hitLayer(layer, x, y) {
    if (Array.isArray(layer.perspective?.points) && layer.perspective.points.length === 4) {
      return this.pointInQuad({ x, y }, layer.perspective.points);
    }
    const rad = -(layer.rotation || 0) * Math.PI / 180;
    const dx = x - layer.cx;
    const dy = y - layer.cy;
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    const sx = rx / (layer.scaleX || 1);
    const sy = ry / (layer.scaleY || 1);
    return Math.abs(sx) <= layer.naturalWidth / 2 && Math.abs(sy) <= layer.naturalHeight / 2;
  }

  /**
   * Does the point land on what the layer actually draws?
   *
   * `hitLayer` only tests the transformed source box. That is sufficient for
   * ordinary rectangular images, but generated objects can carry substantial
   * transparent source area. Move/Select must therefore share the same
   * content-aware resolver instead of letting an active full-canvas layer
   * swallow a drag that started in empty space.
   */
  hitLayerContent(layer, x, y) {
    if (!layer || !this.hitLayer(layer, x, y)) return false;
    if (layer.contentAwareRaster) return this.hitAlphaPixel(layer, x, y);
    if (layer.shapeLayer) return this.shapeItemIndexAt(layer, x, y) >= 0;
    if (layer.emptyPaintLayer || layer.textLayer) return this.hitAlphaPixel(layer, x, y);
    return true;
  }

  /** Topmost drawn shape of this layer under the point, or -1. */
  shapeItemIndexAt(layer, x, y) {
    const items = this.shapeItems(layer);
    for (let index = items.length - 1; index >= 0; index--) {
      if (this.hitShapeContent(layer, x, y, index)) return index;
    }
    return -1;
  }

  /** Generated bitmap content is only where alpha exists, not its source box. */
  hitAlphaPixel(layer, x, y) {
    const local = this.toLayerLocal(layer, x, y);
    if (!local) return false;
    const context = layer.editCtx || (this.ensureLayerEditCanvas(layer) && layer.editCtx);
    if (!context) return true;
    // A few screen pixels of tolerance make thin glyphs and soft brush edges
    // practical to grab. Convert them to source pixels so zoom/scale never
    // silently enlarges the draggable region.
    const scale = Math.max(.001, (Math.abs(layer.scaleX || 1) + Math.abs(layer.scaleY || 1)) / 2);
    const blur = Math.max(0, Number(layer.blur) || 0)
      + (layer.emptyPaintLayer ? Math.max(0, Number(layer.brushBlur) || 0) : 0);
    const tolerance = Math.max(1, Math.ceil((3 / Math.max(this.zoom, .001) + blur * 2) / scale));
    const left = Math.max(0, Math.floor(local.x) - tolerance);
    const top = Math.max(0, Math.floor(local.y) - tolerance);
    const right = Math.min(layer.naturalWidth, Math.floor(local.x) + tolerance + 1);
    const bottom = Math.min(layer.naturalHeight, Math.floor(local.y) + tolerance + 1);
    if (right <= left || bottom <= top) return false;
    try {
      // Hit testing must not trigger the live canvas readback heuristic either.
      const sample = document.createElement("canvas");
      sample.width = right - left;
      sample.height = bottom - top;
      const sampleCtx = sample.getContext("2d", { willReadFrequently: true });
      sampleCtx.drawImage(context.canvas, left, top, sample.width, sample.height, 0, 0, sample.width, sample.height);
      const { data } = sampleCtx.getImageData(0, 0, sample.width, sample.height);
      for (let index = 3; index < data.length; index += 4) {
        if (data[index] > 8) return true;
      }
      return false;
    } catch {
      // A canvas we cannot read is better treated as solid than as a hole.
      return true;
    }
  }

  hitHandle(layer, x, y) {
    const radius = Math.max(8, 11 / this.zoom);
    const handles = this.tool === "deform" && this.layerHasDeform(layer) ? this.perspectiveHandles(layer) : this.selectionHandles(layer);
    for (const handle of handles) {
      if (Math.hypot(handle.x - x, handle.y - y) <= radius) return handle;
    }
    return null;
  }

  cropOutHandles(rect) {
    const x2 = rect.x + rect.w;
    const y2 = rect.y + rect.h;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    return [
      { key: "nw", x: rect.x, y: rect.y, cursor: "nwse-resize" },
      { key: "n", x: cx, y: rect.y, cursor: "ns-resize" },
      { key: "ne", x: x2, y: rect.y, cursor: "nesw-resize" },
      { key: "e", x: x2, y: cy, cursor: "ew-resize" },
      { key: "se", x: x2, y: y2, cursor: "nwse-resize" },
      { key: "s", x: cx, y: y2, cursor: "ns-resize" },
      { key: "sw", x: rect.x, y: y2, cursor: "nesw-resize" },
      { key: "w", x: rect.x, y: cy, cursor: "ew-resize" },
    ];
  }

  hitCropOutArea(x, y) {
    if (!this.cropRect) return null;
    const rect = this.normalizedRect(this.cropRect);
    const radius = Math.max(8, 11 / this.zoom);
    for (const handle of this.cropOutHandles(rect)) {
      if (Math.hypot(handle.x - x, handle.y - y) <= radius) return { type: "resize", ...handle, rect };
    }
    if (x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h) {
      return { type: "move", cursor: "move", rect };
    }
    return null;
  }

  updateCropOutRectFromDrag(drag, point) {
    const minSize = 16;
    let { x, y, w, h } = drag.rect;
    const right = x + w;
    const bottom = y + h;
    const key = drag.handle?.key || "";
    if (drag.handle?.type === "move") {
      x = clamp(drag.rect.x + point.x - drag.start.x, 0, this.docW - w);
      y = clamp(drag.rect.y + point.y - drag.start.y, 0, this.docH - h);
    } else {
      let left = x;
      let top = y;
      let nextRight = right;
      let nextBottom = bottom;
      if (key.includes("w")) left = clamp(point.x, 0, right - minSize);
      if (key.includes("e")) nextRight = clamp(point.x, left + minSize, this.docW);
      if (key.includes("n")) top = clamp(point.y, 0, bottom - minSize);
      if (key.includes("s")) nextBottom = clamp(point.y, top + minSize, this.docH);
      x = left;
      y = top;
      w = nextRight - left;
      h = nextBottom - top;
    }
    this.cropRect = { x1: x, y1: y, x2: x + w, y2: y + h };
  }

  topLayerAt(x, y) {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      if (layer.visible !== false && !layer.locked && !layer.missingImage && this.hitLayer(layer, x, y)) return layer;
    }
    return null;
  }

  layerContentHitArea(layer) {
    const points = this.selectionCorners(layer);
    if (!Array.isArray(points) || points.length < 3) return Number.POSITIVE_INFINITY;
    let twiceArea = 0;
    for (let index = 0; index < points.length; index++) {
      const next = points[(index + 1) % points.length];
      twiceArea += points[index].x * next.y - next.x * points[index].y;
    }
    const area = Math.abs(twiceArea) / 2;
    if (area > 0.001) return area;
    const bounds = this.boundsFromPoints(points);
    return bounds.width * bounds.height;
  }

  /**
   * The most specific object under a click, as opposed to the layer a tool
   * should paint on. Compose compares the tight content footprints of every
   * object hit, so a large overlay cannot hide a smaller text/brush/shape below
   * it. Context Image participates only when no object layer was hit.
   */
  topContentLayerAt(x, y) {
    let firstHit = null;
    let bestObjectHit = null;
    let bestObjectArea = Number.POSITIVE_INFINITY;
    const objectBoundary = this.currentMaskBoundary();
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      if (layer.visible === false || layer.locked || layer.missingImage || !this.hitLayerContent(layer, x, y)) continue;
      if (!firstHit) firstHit = layer;
      if (!this.contextBoundaryEnabled) return layer;
      if (i < objectBoundary) continue;
      const area = this.layerContentHitArea(layer);
      // Strictly smaller wins; equal footprints preserve normal top-to-bottom
      // layer order because the loop visits the visible top layer first.
      if (!bestObjectHit || area < bestObjectArea - 0.001) {
        bestObjectHit = layer;
        bestObjectArea = area;
      }
    }
    return bestObjectHit || firstHit;
  }

  topShapeHitAt(x, y) {
    for (let index = this.layers.length - 1; index >= 0; index--) {
      const layer = this.layers[index];
      if (!layer?.shapeLayer || layer.visible === false || layer.locked || layer.missingImage) continue;
      const items = this.shapeItems(layer);
      for (let itemIndex = items.length - 1; itemIndex >= 0; itemIndex--) {
        const hit = this.hitShapeArea(layer, x, y, itemIndex);
        if (hit) return { layer, index: itemIndex, shape: items[itemIndex], hit };
      }
    }
    return null;
  }

  enterShapeEditAt(event, point = null, preferredLayer = null) {
    const p = point || this.canvasPoint(event);
    const preferredIndex = preferredLayer?.shapeLayer
      ? this.shapeItemIndexAt(preferredLayer, p.x, p.y)
      : -1;
    const record = preferredIndex >= 0
      ? {
        layer: preferredLayer,
        index: preferredIndex,
        shape: this.shapeItems(preferredLayer)[preferredIndex],
        hit: this.hitShapeArea(preferredLayer, p.x, p.y, preferredIndex),
      }
      : this.topShapeHitAt(p.x, p.y);
    if (!record) return false;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    this.selectShapeItem(record.layer, record.index);
    this.updateActiveControls();
    this.updateLayerStack();
    this.setTool(["rectangle", "gradient"].includes(record.shape.type) ? record.shape.type : "line");
    return true;
  }

  canvasPoint(event, pointerView = null) {
    const view = pointerView || this.drag?.pointerView || this.selectionOverlayView();
    const scale = view.scale || 1;
    return {
      x: (event.clientX - view.left - view.originX) / scale,
      y: (event.clientY - view.top - view.originY) / scale,
    };
  }

  pointIsInsideDocument(point) {
    return !!point && point.x >= 0 && point.x <= this.docW && point.y >= 0 && point.y <= this.docH;
  }

  updateHoverCursor(event) {
    const pointerView = this.selectionOverlayView();
    const p = this.canvasPoint(event, pointerView);
    // The preview is viewport UI, not paint. Keep it under the pointer over the
    // surrounding workspace as well; pointerDown separately rejects paint
    // outside the document.
    if (!this.eyedropperActive && (this.tool === "eraser" || this.tool === "brush")) {
      this.setHoveredLayer(null);
      const insideDocument = this.pointIsInsideDocument(p);
      this.brushCursor = this.tool === "brush" && insideDocument
        ? this.snapBrushPoint(p, this.activeLayer())
        : p;
      this.selCanvas.style.cursor = this.brushCursorMotion.cursor;
      this.updateScreenBrushCursor(pointerView);
      if (!this.embedded || this.snapEnabled) this.queueSelectionDraw();
      return;
    }
    // Beyond the area the tools own the element is only there to keep its own
    // edges out of sight, so it must not answer with a tool cursor either.
    if (!this.pointIsOnOverlayContent(p)) {
      this.setHoveredLayer(null);
      const hadBrushCursor = !!this.brushCursor;
      this.brushCursor = null;
      this.selCanvas.style.cursor = "default";
      if (hadBrushCursor) {
        this.updateScreenBrushCursor();
        if (this.snapEnabled) this.queueSelectionDraw();
      }
      return;
    }
    if (!["select", "move"].includes(this.tool) || this.eyedropperActive) this.setHoveredLayer(null);
    if (this.eyedropperActive) {
      this.selCanvas.style.cursor = this.studio ? COMPOSE_EYEDROPPER_CURSOR : EYEDROPPER_CURSOR;
      return;
    }
    if (this.tool === "frame" || this.tool === "lasso") {
      const moving = !event.shiftKey && !event.altKey && this.pointInDocumentSelection(p);
      this.selCanvas.style.cursor = moving ? "move" : "crosshair";
      return;
    }
    if (this.tool === "crop") {
      this.selCanvas.style.cursor = "crosshair";
      return;
    }
    if (this.tool === "cropOut") {
      const hit = this.hitCropOutArea(p.x, p.y);
      this.selCanvas.style.cursor = hit?.cursor || "crosshair";
      return;
    }
    if (this.isShapeTool()) {
      if (this.tool === "line" && this.shapeDraft?.type === "line") {
        const last = this.shapeDraft.points[this.shapeDraft.points.length - 1];
        const snappedPoint = this.snapPoint(p);
        const delta = last ? this.constrainShapeDelta(snappedPoint.x - last.x, snappedPoint.y - last.y, event.shiftKey) : { x: 0, y: 0 };
        this.shapePreviewPoint = last ? { x: last.x + delta.x, y: last.y + delta.y } : snappedPoint;
        this.drawSelection();
      }
      const record = this.activeShapeItemFor(this.activeLayer(), null, this.tool);
      const hit = record ? this.hitShapeArea(record.layer, p.x, p.y, record.index) : null;
      this.selCanvas.style.cursor = hit?.cursor || "crosshair";
      return;
    }
    if (this.tool === "text") {
      if (!this.inlineTextEdit && (!this.textPreviewPoint || this.textPreviewPoint.x !== p.x || this.textPreviewPoint.y !== p.y)) {
        this.textPreviewPoint = { x: p.x, y: p.y };
        this.queueSelectionDraw();
      }
      this.selCanvas.style.cursor = "text";
      return;
    }
    if (this.tool === "smart") {
      this.selCanvas.style.cursor = "crosshair";
      return;
    }
    if (this.tool === "select") {
      const hit = this.topContentLayerAt(p.x, p.y);
      this.setHoveredLayer(hit);
      this.selCanvas.style.cursor = hit ? "move" : "default";
      return;
    }
    if (this.brushCursor) {
      this.brushCursor = null;
      this.drawSelection();
    }
    const active = this.activeLayer();
    if (active) {
      const handle = this.hitHandle(active, p.x, p.y);
      if (handle) {
        this.setHoveredLayer(null);
        this.selCanvas.style.cursor = handle.cursor || "pointer";
        return;
      }
    }
    const hit = active && active.visible !== false && !active.locked && !active.missingImage && this.hitLayerContent(active, p.x, p.y)
      ? active
      : this.topContentLayerAt(p.x, p.y);
    this.setHoveredLayer(hit);
    this.selCanvas.style.cursor = hit ? "move" : "default";
  }

  snapBoundsForLayer(layer) {
    if (!layer || layer.visible === false || layer.missingImage) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const include = (point, padding = 0) => {
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
      minX = Math.min(minX, point.x - padding);
      maxX = Math.max(maxX, point.x + padding);
      minY = Math.min(minY, point.y - padding);
      maxY = Math.max(maxY, point.y + padding);
    };
    const finish = () => Number.isFinite(minX) ? {
      minX,
      maxX,
      minY,
      maxY,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
    } : null;

    if (!layer.contentAwareRaster && layer.shapeLayer) {
      const shapes = Array.isArray(layer.shapeLayer.items) && layer.shapeLayer.items.length
        ? layer.shapeLayer.items
        : [layer.shapeLayer];
      const scale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1));
      for (const shape of shapes) {
        const padding = (this.shapeIsClosed(shape) && shape.renderMode !== "outline")
          ? 0
          : Math.max(0, Number(shape?.strokeWidth) || 0) * scale / 2;
        for (const point of shape?.points || []) include(this.layerLocalToCanvas(layer, point.x, point.y), padding);
      }
      return finish();
    }

    if (!layer.contentAwareRaster && layer.emptyPaintLayer && Array.isArray(layer.brushStrokes) && layer.brushStrokes.length) {
      const scale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1));
      const blur = Math.max(0, Number(layer.brushBlur) || 0);
      for (const stroke of layer.brushStrokes) {
        const padding = Math.max(0.25, Number(stroke?.radius) || 0.25) * scale + blur * 2;
        for (const point of stroke?.points || []) include(this.layerLocalToCanvas(layer, point.x, point.y), padding);
      }
      return finish();
    }

    for (const point of this.selectionCorners(layer)) include(point);
    return finish();
  }

  snapTargets() {
    return {
      x: [0, this.docW / 2, this.docW],
      y: [0, this.docH / 2, this.docH],
    };
  }

  createMoveSnapCache(layer) {
    if (!this.snapEnabled || !layer) return null;
    const targets = this.snapTargets(layer);
    return {
      source: this.snapAxesForLayer(layer),
      // Sorted immutable targets let every frame use binary search instead of
      // rescanning the viewport axes for every source axis.
      targets: {
        x: targets.x.filter(Number.isFinite).sort((a, b) => a - b),
        y: targets.y.filter(Number.isFinite).sort((a, b) => a - b),
      },
    };
  }

  closestTranslatedSnap(sourceValues, sourceOffset, sortedTargets, threshold) {
    let closest = null;
    for (const sourceValue of sourceValues) {
      const source = sourceValue + sourceOffset;
      let low = 0;
      let high = sortedTargets.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (sortedTargets[middle] < source) low = middle + 1;
        else high = middle;
      }
      for (const index of [low - 1, low]) {
        if (index < 0 || index >= sortedTargets.length) continue;
        const target = sortedTargets[index];
        const offset = target - source;
        if (Math.abs(offset) > threshold || (closest && Math.abs(offset) >= Math.abs(closest.offset))) continue;
        closest = { source, target, offset };
      }
    }
    return closest;
  }

  applyMoveSnap(drag, dx, dy) {
    if (!this.snapEnabled || !drag?.layer) {
      this.snapGuides = null;
      return;
    }
    const cache = drag.moveSnapCache;
    if (!cache?.source?.x?.length || !cache?.source?.y?.length) {
      this.snapGuides = null;
      return;
    }
    const threshold = Math.max(1, this.snapThreshold / Math.max(this.zoom, 0.001));
    const xSnap = this.closestTranslatedSnap(cache.source.x, dx, cache.targets.x, threshold);
    const ySnap = this.closestTranslatedSnap(cache.source.y, dy, cache.targets.y, threshold);
    if (xSnap) drag.layer.cx += xSnap.offset;
    if (ySnap) drag.layer.cy += ySnap.offset;
    this.setSnapGuides(xSnap, ySnap, { x: cache.source.x.map(x => x + dx), y: cache.source.y.map(y => y + dy) });
  }

  snapAxesForLayer(layer) {
    const bounds = this.snapBoundsForLayer(layer);
    if (!bounds) return { x: [], y: [] };
    return {
      x: [bounds.minX, bounds.cx, bounds.maxX],
      y: [bounds.minY, bounds.cy, bounds.maxY],
    };
  }

  closestSnap(sourceValues, targetValues, threshold) {
    let closest = null;
    for (const source of sourceValues) {
      for (const target of targetValues) {
        const offset = target - source;
        if (Math.abs(offset) > threshold || (closest && Math.abs(offset) >= Math.abs(closest.offset))) continue;
        closest = { source, target, offset };
      }
    }
    return closest;
  }

  setSnapGuides(xSnap = null, ySnap = null, sourceAxes = null) {
    const targets = this.snapTargets();
    const aligned = (axis, snap) => {
      if (!snap) return [];
      if (!sourceAxes) return [snap.target];
      return targets[axis].filter(target => sourceAxes[axis].some(source => Math.abs(source + snap.offset - target) < .01));
    };
    this.snapGuides = xSnap || ySnap ? { x: aligned('x', xSnap), y: aligned('y', ySnap) } : null;
  }

  snapPoint(point, excludedLayer = null) {
    if (!this.snapEnabled || !point) {
      this.snapGuides = null;
      return point;
    }
    const threshold = Math.max(1, this.snapThreshold / Math.max(this.zoom, 0.001));
    const targets = this.snapTargets(excludedLayer);
    const xSnap = this.closestSnap([point.x], targets.x, threshold);
    const ySnap = this.closestSnap([point.y], targets.y, threshold);
    this.setSnapGuides(xSnap, ySnap);
    return {
      x: point.x + (xSnap?.offset || 0),
      y: point.y + (ySnap?.offset || 0),
    };
  }

  snapBrushPoint(point, layer = null) {
    if (!this.snapEnabled || !point) {
      this.snapGuides = null;
      return point;
    }
    const paintLayer = layer?.emptyPaintLayer ? layer : null;
    const radius = paintLayer
      ? this.brushRadiusForLayer(paintLayer, point)
      : Math.max(1, Number(this.brush.size) || 2) / 2;
    const radiusX = radius * Math.abs(paintLayer?.scaleX || 1);
    const radiusY = radius * Math.abs(paintLayer?.scaleY || 1);
    const threshold = Math.max(1, this.snapThreshold / Math.max(this.zoom, 0.001));
    const targets = this.snapTargets();
    const xSnap = this.closestSnap([point.x - radiusX, point.x + radiusX], targets.x, threshold);
    const ySnap = this.closestSnap([point.y - radiusY, point.y + radiusY], targets.y, threshold);
    this.setSnapGuides(xSnap, ySnap);
    return {
      x: point.x + (xSnap?.offset || 0),
      y: point.y + (ySnap?.offset || 0),
    };
  }

  applySnap(layer) {
    if (!this.snapEnabled || !layer) {
      this.snapGuides = null;
      return;
    }
    const sourceAxes = this.snapAxesForLayer(layer);
    if (!sourceAxes.x.length || !sourceAxes.y.length) {
      this.snapGuides = null;
      return;
    }
    const threshold = Math.max(1, this.snapThreshold / Math.max(this.zoom, 0.001));
    const targets = this.snapTargets(layer);
    const xSnap = this.closestSnap(sourceAxes.x, targets.x, threshold);
    const ySnap = this.closestSnap(sourceAxes.y, targets.y, threshold);
    if (xSnap) layer.cx += xSnap.offset;
    if (ySnap) layer.cy += ySnap.offset;
    this.setSnapGuides(xSnap, ySnap, sourceAxes);
  }

  boundsFromPoints(points) {
    const minX = Math.min(...points.map((pt) => pt.x));
    const maxX = Math.max(...points.map((pt) => pt.x));
    const minY = Math.min(...points.map((pt) => pt.y));
    const maxY = Math.max(...points.map((pt) => pt.y));
    return {
      minX, maxX, minY, maxY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
    };
  }

  normalizedRect(rect) {
    const x = Math.min(rect.x1, rect.x2);
    const y = Math.min(rect.y1, rect.y2);
    return { x, y, w: Math.abs(rect.x2 - rect.x1), h: Math.abs(rect.y2 - rect.y1) };
  }

  scalePerspectiveFromDrag(layer, ratioX, ratioY) {
    if (!this.drag?.startPerspectivePoints || !layer.perspective?.points) return;
    const b = this.drag.startSelectionBounds || this.boundsFromPoints(this.drag.startPerspectivePoints);
    layer.perspective.points = this.drag.startPerspectivePoints.map((pt) => ({
      x: b.cx + (pt.x - b.cx) * ratioX,
      y: b.cy + (pt.y - b.cy) * ratioY,
    }));
  }

  pointerDown(event) {
    this.brushPointerShift = !!event.shiftKey;
    this.moveBrushPointer(event);
    const p = this.canvasPoint(event);
    // Navigation owns the whole viewport. Authoring tools below retain their
    // narrower content/document hit areas, so extending pan cannot make an
    // off-canvas click alter pixels or objects.
    if (this.isViewportPanGesture(event)) {
      this.beginViewportPan(event);
      return;
    }
    if (this.inlineTextEdit) {
      event.preventDefault();
      event.stopPropagation();
      this.trackOperation(this.finishInlineTextEdit(true));
      return;
    }
    if (!this.pointIsOnOverlayContent(p)) return;
    event.preventDefault();
    event.stopPropagation();
    this.setHoveredLayer(null);
    if (event.ctrlKey && !event.altKey && (event.button === 0 || event.button === 2)) {
      this.beginPaletteAdjustment(event);
      return;
    }
    if (this.eyedropperActive) {
      if (event.button === 0) this.pickCanvasColor(p);
      return;
    }
    if (event.button === 2 && event.altKey) {
      this.brushCursor = p;
      this.brushPreviewKind = this.isEditingLayerMask(this.activeLayer()) ? "layer-mask" : "brush";
      this.drag = {
        type: "brush-adjust",
        startClientX: event.clientX,
        startClientY: event.clientY,
        startSize: this.brush.size,
        startSoftness: this.brush.softness,
      };
      this.selCanvas.style.cursor = this.brushCursorMotion.cursor;
      this.setStatus(this.brushStatus());
      this.drawSelection();
      return;
    }
    const paintGesture = (event.button === 0 || event.button === 2)
      && (this.outputMaskEditMode || ["brush", "eraser"].includes(this.tool));
    if (paintGesture && !this.pointIsInsideDocument(p)) {
      if (this.embedded && event.button === 0) this.selectLayer(null);
      return;
    }
    if (this.outputMaskEditMode && (event.button === 0 || event.button === 2)) {
      this.brushCursor = p;
      const paintWhite = event.button === 0;
      this.drag = this.beginOutputMaskStroke(p, paintWhite);
      this.drawOutputMaskStroke(this.drag);
      return;
    }
    if ((event.button === 1 || (event.buttons & 4)) && event.altKey) {
      const currentActive = this.activeLayer();
      const lockedMaskLayer = this.layers.find((layer) => layer.id === this.maskEditLayerId && this.layerHasMask(layer));
      const canUseLockedMask = lockedMaskLayer && lockedMaskLayer.visible !== false && !lockedMaskLayer.locked && !lockedMaskLayer.missingImage;
      const canUseCurrentActive = currentActive && currentActive.visible !== false && !currentActive.locked && !currentActive.missingImage && this.hitLayer(currentActive, p.x, p.y);
      const active = canUseCurrentActive ? currentActive : (this.topLayerAt(p.x, p.y) || (canUseLockedMask ? lockedMaskLayer : null));
      if (!active || active.missingImage) {
        this.setStatus("Click an image layer to edit its mask");
        return;
      }
      if (this.maskEditLayerId === active.id && this.layerHasMask(active)) {
        this.maskEditLayerId = null;
        this.brushCursor = null;
        this.updateActiveControls();
        this.updateLayerStack();
        this.draw();
        this.setStatus("Layer mask deselected");
        return;
      }
      if (active.id !== this.activeId) this.selectLayer(active.id);
      this.ensureLayerMaskCanvas(active);
      this.maskEditLayerId = active.id;
      this.setTool("brush");
      this.updateActiveControls();
      this.updateLayerStack();
      this.brushCursor = p;
      this.draw();
      return;
    }
    if (this.tool === "smart" && (event.button === 0 || event.button === 2)) {
      const p = this.canvasPoint(event);
      const layer = this.activeLayer() || this.topLayerAt(p.x, p.y);
      if (!layer || layer.missingImage) {
        this.setStatus("Select a layer before using Smart Select");
        return;
      }
      if (layer.id !== this.activeId) this.selectLayer(layer.id);
      const local = this.toLayerLocal(layer, p.x, p.y);
      if (!local) {
        this.setStatus("Click inside the selected layer");
        return;
      }
      if (this.smartSelection.layerId !== layer.id) this.clearSmartSelection(false);
      this.smartSelection.layerId = layer.id;
      const point = {
        x: Math.round(local.x),
        y: Math.round(local.y),
      };
      const isNegative = event.button === 2;
      (isNegative ? this.smartSelection.negative : this.smartSelection.positive).push(point);
      this.drawSelection();
      this.trackOperation(this.runSmartSelection());
      return;
    }
    let active = this.activeLayer();
    if ((event.button === 0 || event.button === 2) && ["brush", "eraser"].includes(this.tool) && this.isEditingLayerMask(active)) {
      this.brushCursor = p;
      const paintWhite = this.tool !== "eraser" && event.button === 0;
      this.drag = { type: "layer-mask", layer: active, last: p, dirty: false, paintWhite };
      this.drag.dirty = this.applyLayerMaskStroke(active, p, null, paintWhite) || this.drag.dirty;
      this.draw();
      return;
    }
    if (event.button === 2 && this.tool === "brush") {
      if (!active || active.missingImage || active.locked) {
        this.setStatus("Select an editable layer before using Eraser");
        return;
      }
      // RMB is a direct eraser unless the user explicitly entered layer-mask
      // editing. It never creates or switches a mask by itself.
      this.brushCursor = p;
      this.brushPreviewKind = "eraser";
      this.drag = { type: "eraser", layer: active, last: p, dirty: false };
      this.drag.dirty = this.applyEraserStroke(active, p) || this.drag.dirty;
      this.draw();
      return;
    }
    if (event.button !== 0) return;
    if (this.tool === "eraser") {
      if (!active || active.missingImage) {
        this.setStatus("Select a layer before using Eraser");
        return;
      }
      this.brushCursor = p;
      this.drag = { type: "eraser", layer: active, last: p, dirty: false };
      this.drag.dirty = this.applyEraserStroke(active, p) || this.drag.dirty;
      this.draw();
      return;
    }
    if (this.tool === "brush") {
      if (!active) {
        active = this.topLayerAt(p.x, p.y);
        if (active) {
          this.selectLayer(active.id);
          // selectLayer deliberately returns the editor to Select. This
          // technical selection is only used to find a target for the first
          // brush mark, so keep the brush active for the next mark as well.
          this.setTool("brush");
        }
      }
      // Never paint directly into an imported/source layer. On the first
      // brush stroke above such a layer, create one transparent paint layer.
      // That paint layer is deliberately reused for every following stroke
      // while the new point still falls inside its source canvas. A layer
      // created in an already-cropped document is only as large as that old
      // crop. Once Crop Out is moved elsewhere, reusing it would silently
      // reject paint outside its former bounds and leave generation driven by
      // the old mask. Start a new paint layer for that new crop area instead.
      const activePaintRadius = active?.emptyPaintLayer
        ? this.brushRadiusForLayer(active, p)
        : 0;
      const canReuseActivePaintLayer = !!active?.emptyPaintLayer
        && !!this.toLayerLocalWithinBrush(active, p.x, p.y, activePaintRadius);
      const hasDifferentBrushColor = !!active?.emptyPaintLayer
        && !!active.brushColor
        && active.brushColor.toLowerCase() !== this.brush.color.toLowerCase();
      // Keep the fill's mask independent of replayable brush strokes. Otherwise
      // changing a later stroke's size would rebuild the mask without the fill.
      const needsNewPaintLayer = !!active?.selectionFill || hasDifferentBrushColor || (!canReuseActivePaintLayer
        && (this.galleryMode === "compose" || !!active?.shapeLayer));
      const brushLayer = needsNewPaintLayer
        ? this.createBrushPaintLayer()
        : active;
      if (!brushLayer || brushLayer.missingImage) {
        this.setStatus("Select a layer before using Brush");
        return;
      }
      const brushPoint = this.snapBrushPoint(p, brushLayer);
      this.brushCursor = brushPoint;
      this.brushPreviewKind = "brush";
      this.drag = {
        type: "brush",
        layer: brushLayer,
        start: brushPoint,
        last: brushPoint,
        brushAxis: null,
        dirty: false,
        renderDirty: false,
        renderFrame: 0,
      };
      const lineStart = event.shiftKey ? this.lastBrushPoint : null;
      this.drag.dirty = this.applyBrushStroke(brushLayer, brushPoint, lineStart, true) || this.drag.dirty;
      this.updateScreenBrushCursor();
      this.queueBrushStrokeRender(this.drag);
      return;
    }
    if (this.tool === "crop") {
      if (this.studio && !active) {
        active = this.topLayerAt(p.x, p.y);
        if (active) {
          this.selectLayer(active.id);
          this.setTool("crop");
        }
      }
      if (!active || active.missingImage || active.locked) {
        this.setStatus("Select a layer before using Crop");
        return;
      }
      this.cropRect = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      this.drag = { type: "crop", layer: active, start: p };
      this.drawSelection();
      return;
    }
    if (this.tool === "cropOut") {
      const hit = this.hitCropOutArea(p.x, p.y);
      if (hit) {
        this.drag = { type: "cropOut-adjust", handle: hit, start: p, rect: hit.rect };
        this.drawSelection();
        return;
      }
      this.cropRect = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      this.drag = { type: "cropOut", start: p };
      this.drawSelection();
      return;
    }
    if (this.tool === "rectangle" || this.tool === "gradient") {
      const record = this.activeShapeItemFor(this.activeLayer(), null, this.tool);
      const layer = record?.layer;
      const hit = record ? this.hitShapeArea(layer, p.x, p.y, record.index) : null;
      if (hit) {
        this.selectShapeItem(layer, hit.shapeIndex);
        this.drag = {
          type: hit.kind === "point" ? "shape-point" : (hit.kind === "rect-edge" ? "shape-rect-edge" : "shape-move"),
          layer,
          handle: hit,
          start: p,
          startLocal: this.shapeLocalPoint(layer, p.x, p.y),
          shapeIndex: hit.shapeIndex,
          startPoints: this.activeShapeItemFor(layer, hit.shapeIndex).shape.points.map((point) => ({ ...point })),
        };
        return;
      }
      const snappedPoint = this.snapPoint(p);
      this.shapeDraft = {
        type: this.tool,
        points: [{ ...snappedPoint }, { ...snappedPoint }, { ...snappedPoint }, { ...snappedPoint }],
      };
      this.drag = { type: "shape-rectangle-draft", start: snappedPoint, shapeType: this.tool };
      this.drawSelection();
      return;
    }
    if (this.tool === "line") {
      if (this.shapeDraft?.type === "line") {
        const points = this.shapeDraft.points;
        if (event.detail >= 2 && points.length >= 2) {
          this.trackOperation(this.finishLineDraft(false));
          this.drawSelection();
          return;
        }
        const snappedPoint = this.snapPoint(p);
        const closeRadius = Math.max(10, 14 / this.zoom);
        if (points.length >= 3 && Math.hypot(snappedPoint.x - points[0].x, snappedPoint.y - points[0].y) <= closeRadius) {
          this.trackOperation(this.finishLineDraft(true));
          this.drawSelection();
          return;
        }
        const last = points[points.length - 1];
        const delta = this.constrainShapeDelta(snappedPoint.x - last.x, snappedPoint.y - last.y, event.shiftKey);
        points.push({ x: last.x + delta.x, y: last.y + delta.y });
        this.shapePreviewPoint = null;
        this.drawSelection();
        return;
      }
      const record = this.activeShapeItemFor(this.activeLayer(), null, "line");
      const layer = record?.layer;
      const hit = record ? this.hitShapeArea(layer, p.x, p.y, record.index) : null;
      if (hit) {
        this.selectShapeItem(layer, hit.shapeIndex);
        this.drag = {
          type: hit.kind === "point" ? "shape-point" : (hit.kind === "edge" ? "shape-edge" : "shape-move"),
          layer,
          handle: hit,
          start: p,
          startLocal: this.shapeLocalPoint(layer, p.x, p.y),
          shapeIndex: hit.shapeIndex,
          startPoints: this.activeShapeItemFor(layer, hit.shapeIndex).shape.points.map((point) => ({ ...point })),
        };
        return;
      }
      this.shapeDraft = { type: "line", points: [{ ...this.snapPoint(p) }] };
      this.shapePreviewPoint = null;
      this.drawSelection();
      return;
    }
    if (this.tool === "text") {
      if (this.inlineTextEdit) {
        this.trackOperation(this.finishInlineTextEdit(true));
        return;
      }
      this.beginInlineTextEdit(p.x, p.y);
      return;
    }
    if (this.tool === "deform") {
      const layer = active || this.topLayerAt(p.x, p.y);
      if (!layer || layer.missingImage) {
        this.activeId = null;
        this.updateActiveControls();
        this.updateLayerStack();
        this.draw();
        this.setStatus("Select a layer before using Deform");
        return;
      }
      if (layer.id !== this.activeId) this.selectLayer(layer.id);
      this.ensurePerspective(layer);
      const handle = this.hitHandle(layer, p.x, p.y);
      if (handle?.type === "perspective") {
        if (layer.perspective.committed === true) {
          layer.perspective.resetPoints = layer.perspective.points.map((pt) => ({ x: pt.x, y: pt.y }));
        }
        this.drag = {
          type: "perspective",
          layer,
          index: handle.index,
          start: p,
          startPoints: layer.perspective.points.map((pt) => ({ x: pt.x, y: pt.y })),
        };
        return;
      }
      if (this.hitLayerContent(layer, p.x, p.y)) {
        this.drag = {
          type: "move",
          layer,
          start: p,
          startCx: layer.cx,
          startCy: layer.cy,
          startPerspectivePoints: layer.perspective.points.map((pt) => ({ x: pt.x, y: pt.y })),
        };
        return;
      }
      this.setStatus("Drag a deform corner point");
      this.draw();
      return;
    }
    if (this.tool === "frame" || this.tool === "lasso") {
      // Shift adds, Alt subtracts, and a plain drag started inside the
      // current area moves it — the marquee conventions people already know.
      const mode = event.shiftKey ? "add" : (event.altKey ? "subtract" : "replace");
      if (mode === "replace" && this.pointInDocumentSelection(p)) {
        this.drag = {
          type: "frame-move",
          start: p,
          dx: 0,
          dy: 0,
          base: this.copyCanvas(this.documentSelection.maskCanvas),
        };
      } else {
        this.drag = this.tool === "lasso"
          ? { type: "lasso", points: [p], mode }
          : { type: "frame", start: p, rect: { x1: p.x, y1: p.y, x2: p.x, y2: p.y }, mode };
      }
      this.drawSelection();
      return;
    }
    if (this.tool === "select") {
      const hit = this.topContentLayerAt(p.x, p.y);
      if (hit) {
        this.selectLayer(hit.id);
        // Arm Move on pointerdown, not on the first later pointermove. The
        // first attempt used to end here as a selection, so a second drag was
        // required after Move had become active. A click with no travel is
        // restored to Select in pointerUp and remains a normal selection.
        this.setTool("move");
        this.drag = this.primeLayerTransformDrag({
          type: "move",
          layer: hit,
          start: p,
          startCx: hit.cx,
          startCy: hit.cy,
          startedFromSelect: true,
          moved: false,
          startClientX: event.clientX,
          startClientY: event.clientY,
          startPerspectivePoints: hit.perspective?.points?.map((pt) => ({ x: pt.x, y: pt.y })) || null,
        });
        return;
      }
      this.selectLayer(null);
      return;
    }
    if (this.tool !== "move") return;
    if (active) {
      const handle = this.hitHandle(active, p.x, p.y);
      if (handle) {
        const contentBounds = this.layerContentBounds(active);
        const transformOriginLocal = { x: contentBounds.cx, y: contentBounds.cy };
        const transformOriginCanvas = this.layerLocalToCanvas(active, contentBounds.cx, contentBounds.cy)
          || { x: active.cx, y: active.cy };
        this.drag = this.primeLayerTransformDrag({
          type: handle.type,
          handle,
          layer: active,
          start: p,
          startScaleX: active.scaleX,
          startScaleY: active.scaleY,
          startRotation: active.rotation || 0,
          startDistance: Math.max(1, Math.hypot(p.x - transformOriginCanvas.x, p.y - transformOriginCanvas.y)),
          startAngle: Math.atan2(p.y - transformOriginCanvas.y, p.x - transformOriginCanvas.x),
          contentBounds,
          transformOriginLocal,
          transformOriginCanvas,
          startPerspectivePoints: active.perspective?.points?.map((pt) => ({ x: pt.x, y: pt.y })) || null,
          startSelectionBounds: this.boundsFromPoints(this.selectionCorners(active)),
        });
        return;
      }
    }
    const hit = active && active.visible !== false && !active.locked && !active.missingImage && this.hitLayerContent(active, p.x, p.y)
      ? active
      : this.topContentLayerAt(p.x, p.y);
    if (hit) {
      if (hit.id !== this.activeId) {
        this.selectLayer(hit.id);
        this.setTool("move");
      }
      this.drag = this.primeLayerTransformDrag({
        type: "move",
        layer: hit,
        start: p,
        startCx: hit.cx,
        startCy: hit.cy,
        startPerspectivePoints: hit.perspective?.points?.map((pt) => ({ x: pt.x, y: pt.y })) || null,
      });
    } else {
      this.selectLayer(null);
    }
  }

  onCanvasDoubleClick(event) {
    if (event.button !== 0 || !canOpenInlineTextFromTool(this.tool)) return;
    const p = this.canvasPoint(event);
    const active = this.activeLayer();
    // Whatever is under the cursor, of any kind — image, text, shape or brush.
    // The first click of the double-click has usually selected it already; the
    // fallback covers the case where it has not.
    const layer = active && this.hitLayerContent(active, p.x, p.y)
      ? active
      : this.topContentLayerAt(p.x, p.y);
    if (!layer) return;
    event.preventDefault();
    event.stopPropagation();
    if (layer.id !== this.activeId) this.selectLayer(layer.id);
    if (layer.textLayer) {
      this.editTextLayer(layer);
      return;
    }
    // A shape opens the tool that draws it — Rectangle for a rectangle, Line
    // for a line — with that item already selected, so the double-click leads
    // straight into editing it. Every other kind goes to Move.
    if (layer.shapeLayer && this.enterShapeEditAt(event, p, layer)) return;
    this.setTool("move");
  }

  pointerMove(event) {
    this.brushPointerShift = !!event.shiftKey;
    this.moveBrushPointer(event);
    if (this.drag?.type === "palette-adjust") {
      event.preventDefault();
      event.stopPropagation();
      this.updatePaletteAdjustment(event);
      return;
    }
    if (this.drag?.type === "pan") {
      event.preventDefault();
      event.stopPropagation();
      this.drag.lastClientX = event.clientX;
      this.drag.lastClientY = event.clientY;
      this.panX = this.drag.startPanX + (event.clientX - this.drag.startClientX);
      this.panY = this.drag.startPanY + (event.clientY - this.drag.startClientY);
      this.updateTransform();
      // Everything in screen space has to be re-issued while panning. That now
      // includes the selection overlay: it is pinned to the viewport, so it no
      // longer travels with the canvas the way it did as its child.
      this.drawSelection();
      this.updateScreenShapeHandles();
      this.updateScreenBrushCursor();
      this.bottomSummary();
      return;
    }
    if (this.drag?.type === "brush-adjust") {
      event.preventDefault();
      event.stopPropagation();
      const dx = event.clientX - this.drag.startClientX;
      const dy = event.clientY - this.drag.startClientY;
      this.brush.size = clamp(Math.round(this.drag.startSize + dx), 2, 300);
      this.brush.softness = this.brushSoftnessEnabled
        ? clamp(Math.round(this.drag.startSoftness - dy * 0.5), 0, 100)
        : 0;
      this.brushCursor = this.canvasPoint(event);
      this.brushPreviewKind = this.isEditingLayerMask(this.activeLayer()) ? "layer-mask" : "brush";
      this.updateBrushControls();
      this.setStatus(this.brushStatus());
      this.drawSelection();
      return;
    }
    if (this.drag?.type === "lasso") {
      const samples = event.getCoalescedEvents?.();
      for (const sample of samples?.length ? samples : [event]) {
        const point = this.canvasPoint(sample), last = this.drag.points.at(-1);
        if (Math.hypot(point.x - last.x, point.y - last.y) * this.zoom >= 2) this.drag.points.push(point);
      }
      this.queueSelectionDraw();
      return;
    }
    if (this.drag?.type === "frame" || this.drag?.type === "frame-move") {
      const point = this.canvasPoint(event);
      if (this.drag.type === "frame") {
        this.drag.rect.x2 = point.x;
        this.drag.rect.y2 = point.y;
      } else {
        this.drag.dx = point.x - this.drag.start.x;
        this.drag.dy = point.y - this.drag.start.y;
      }
      this.drawSelection();
      return;
    }
    if (!this.drag) {
      this.updateHoverCursor(event);
      return;
    }
    const p = this.canvasPoint(event);
    if (this.drag.type === "move" && this.drag.startedFromSelect && !this.drag.moved) {
      if (event.clientX === this.drag.startClientX && event.clientY === this.drag.startClientY) return;
      this.drag.moved = true;
    }
    if (this.drag.type === "move") {
      const l = this.drag.layer;
      const dx = p.x - this.drag.start.x;
      const dy = p.y - this.drag.start.y;
      l.cx = this.drag.startCx + dx;
      l.cy = this.drag.startCy + dy;
      if (this.drag.startPerspectivePoints && l.perspective?.points) {
        l.perspective.points = this.drag.startPerspectivePoints.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
      } else {
        this.applyMoveSnap(this.drag, dx, dy);
      }
    } else if (this.drag.type === "scale") {
      const l = this.drag.layer;
      if (this.drag.startPerspectivePoints) {
        const b = this.drag.startSelectionBounds;
        const ratioX = b ? clamp((Math.abs(p.x - b.cx) * 2) / Math.max(1, b.width), 0.02, 100) : 1;
        const ratioY = b ? clamp((Math.abs(p.y - b.cy) * 2) / Math.max(1, b.height), 0.02, 100) : 1;
        const ratio = Math.max(ratioX, ratioY);
        this.scalePerspectiveFromDrag(l, ratio, ratio);
      } else {
        const origin = this.drag.transformOriginCanvas || { x: l.cx, y: l.cy };
        const dist = Math.max(1, Math.hypot(p.x - origin.x, p.y - origin.y));
        const ratio = dist / this.drag.startDistance;
        this.setLayerTransformAroundLocalPoint(
          l,
          this.drag.transformOriginLocal,
          origin,
          this.drag.startScaleX * ratio,
          this.drag.startScaleY * ratio,
          this.drag.startRotation,
        );
        this.applySnap(l);
      }
    } else if (this.drag.type === "scale-x") {
      const l = this.drag.layer;
      const b = this.drag.startSelectionBounds;
      if (this.drag.startPerspectivePoints) {
        const ratioX = b ? clamp((Math.abs(p.x - b.cx) * 2) / Math.max(1, b.width), 0.02, 100) : 1;
        this.scalePerspectiveFromDrag(l, ratioX, 1);
      } else {
        const origin = this.drag.transformOriginCanvas || { x: l.cx, y: l.cy };
        const radians = this.drag.startRotation * Math.PI / 180;
        const projected = (p.x - origin.x) * Math.cos(radians) + (p.y - origin.y) * Math.sin(radians);
        const startExtent = Math.max(.5, this.drag.contentBounds.width * Math.abs(this.drag.startScaleX || 1) / 2);
        const ratioX = clamp(Math.abs(projected) / startExtent, 0.02, 100);
        this.setLayerTransformAroundLocalPoint(
          l,
          this.drag.transformOriginLocal,
          origin,
          this.drag.startScaleX * ratioX,
          this.drag.startScaleY,
          this.drag.startRotation,
        );
        this.applySnap(l);
      }
    } else if (this.drag.type === "scale-y") {
      const l = this.drag.layer;
      const b = this.drag.startSelectionBounds;
      if (this.drag.startPerspectivePoints) {
        const ratioY = b ? clamp((Math.abs(p.y - b.cy) * 2) / Math.max(1, b.height), 0.02, 100) : 1;
        this.scalePerspectiveFromDrag(l, 1, ratioY);
      } else {
        const origin = this.drag.transformOriginCanvas || { x: l.cx, y: l.cy };
        const radians = this.drag.startRotation * Math.PI / 180;
        const projected = -(p.x - origin.x) * Math.sin(radians) + (p.y - origin.y) * Math.cos(radians);
        const startExtent = Math.max(.5, this.drag.contentBounds.height * Math.abs(this.drag.startScaleY || 1) / 2);
        const ratioY = clamp(Math.abs(projected) / startExtent, 0.02, 100);
        this.setLayerTransformAroundLocalPoint(
          l,
          this.drag.transformOriginLocal,
          origin,
          this.drag.startScaleX,
          this.drag.startScaleY * ratioY,
          this.drag.startRotation,
        );
        this.applySnap(l);
      }
    } else if (this.drag.type === "rotate") {
      const l = this.drag.layer;
      const origin = this.drag.transformOriginCanvas || { x: l.cx, y: l.cy };
      const angle = Math.atan2(p.y - origin.y, p.x - origin.x);
      const angleDelta = angle - this.drag.startAngle;
      const rotation = this.drag.startRotation + angleDelta * 180 / Math.PI;
      if (this.drag.startPerspectivePoints) {
        const points = rotatePerspectivePoints(this.drag.startPerspectivePoints, origin, angleDelta);
        if (points) l.perspective.points = points;
        l.rotation = rotation;
      } else {
        this.setLayerTransformAroundLocalPoint(
          l,
          this.drag.transformOriginLocal,
          origin,
          this.drag.startScaleX,
          this.drag.startScaleY,
          rotation,
        );
      }
    } else if (this.drag.type === "perspective") {
      const l = this.drag.layer;
      // A corner that would fold the quad is refused rather than stored: past
      // that point the homography is no longer a bijection and the layer
      // renders as hairlines here and as a mirrored ghost in the backend.
      // Refusing leaves the corner at its last accepted position, so the drag
      // stops at the limit and picks straight back up on the way out.
      const pts = movePerspectiveCorner(
        this.drag.startPoints,
        this.drag.index,
        p.x - this.drag.start.x,
        p.y - this.drag.start.y,
      );
      if (pts) {
        l.perspective.points = pts;
        l.perspective.committed = false;
      }
    } else if (this.drag.type === "eraser") {
      const l = this.drag.layer || this.activeLayer();
      this.brushCursor = p;
      this.selCanvas.style.cursor = this.pointIsInsideDocument(p) ? this.brushCursorMotion.cursor : "default";
      if (l) {
        const applied = this.applyEraserStroke(l, p, this.drag.last);
        this.drag.dirty = applied || this.drag.dirty;
        if (applied) {
          this.drag.last = p;
          this.queuePaintStrokeDraw(this.drag);
        }
      }
      this.updateScreenBrushCursor();
      return;
    } else if (this.drag.type === "brush") {
      const drag = this.drag;
      const l = drag.layer || this.activeLayer();
      const coalesced = event.getCoalescedEvents?.() || [];
      let applied = false;
      for (const sample of [...coalesced, event]) {
        const samplePoint = this.canvasPoint(sample);
        const constrainedPoint = this.constrainBrushPoint(drag, samplePoint, event.shiftKey);
        // Snap is useful while authoring on the document, but must release as
        // soon as an active stroke exits it. Otherwise the brush edge sticks to
        // the document border and feels like it has hit an invisible wall.
        const brushPoint = this.pointIsInsideDocument(constrainedPoint)
          ? this.snapBrushPoint(constrainedPoint, l)
          : constrainedPoint;
        this.brushCursor = brushPoint;
        if (!l) continue;
        const changed = this.applyBrushStroke(l, brushPoint, drag.last, true);
        applied = changed || applied;
        if (changed) drag.last = brushPoint;
      }
      this.selCanvas.style.cursor = this.brushCursorMotion.cursor;
      // Position is compositor-only and lands as soon as this input task ends.
      // Raster work below is coalesced to one render per animation frame.
      this.updateScreenBrushCursor();
      drag.dirty = applied || drag.dirty;
      if (applied) this.queueBrushStrokeRender(drag);
      return;
    } else if (this.drag.type === "layer-mask") {
      const l = this.drag.layer || this.activeLayer();
      this.brushCursor = p;
      this.selCanvas.style.cursor = this.pointIsInsideDocument(p) ? this.brushCursorMotion.cursor : "default";
      if (l) {
        const applied = this.applyLayerMaskStroke(l, p, this.drag.last, this.drag.paintWhite !== false);
        this.drag.dirty = applied || this.drag.dirty;
        if (applied) {
          this.drag.last = p;
          this.queuePaintStrokeDraw(this.drag);
        }
      }
      this.updateScreenBrushCursor();
      return;
    } else if (this.drag.type === "output-mask") {
      this.brushCursor = p;
      const samples = event.getCoalescedEvents?.() || [];
      let applied = false;
      for (const sample of [...samples, event]) {
        applied = this.extendOutputMaskStroke(this.drag, this.canvasPoint(sample)) || applied;
      }
      this.drag.dirty = applied || this.drag.dirty;
      if (applied) {
        this.drag.last = p;
        this.queueOutputMaskStrokeRender(this.drag);
      }
      this.updateScreenBrushCursor();
      return;
    } else if (this.drag.type === "cropOut-adjust") {
      this.updateCropOutRectFromDrag(this.drag, p);
    } else if (this.drag.type === "crop" || this.drag.type === "cropOut") {
      this.cropRect = { x1: this.drag.start.x, y1: this.drag.start.y, x2: p.x, y2: p.y };
    } else if (this.drag.type === "shape-rectangle-draft") {
      const start = this.drag.start;
      const snappedPoint = this.snapPoint(p);
      this.shapeDraft = {
        type: this.drag.shapeType || "rectangle",
        angle: this.drag.shapeType === "gradient" ? this.gradientAngleFromDrag(start, snappedPoint) : 0,
        points: [
          { x: start.x, y: start.y },
          { x: snappedPoint.x, y: start.y },
          { x: snappedPoint.x, y: snappedPoint.y },
          { x: start.x, y: snappedPoint.y },
        ],
      };
    } else if (["shape-point", "shape-edge", "shape-rect-edge", "shape-move"].includes(this.drag.type)) {
      const layer = this.drag.layer;
      const record = this.activeShapeItemFor(layer, this.drag.shapeIndex);
      if (!record) return;
      const current = this.shapeLocalPoint(layer, p.x, p.y);
      const rawDx = current.x - this.drag.startLocal.x;
      const rawDy = current.y - this.drag.startLocal.y;
      const delta = this.constrainShapeDelta(rawDx, rawDy, event.shiftKey);
      const points = this.drag.startPoints.map((point) => ({ ...point }));
      if (this.drag.type === "shape-point") {
        const index = this.drag.handle.index;
        points[index] = {
          x: points[index].x + delta.x,
          y: points[index].y + delta.y,
        };
      } else if (this.drag.type === "shape-rect-edge") {
        const index = this.drag.handle.index;
        const next = (index + 1) % points.length;
        for (const pointIndex of [index, next]) {
          points[pointIndex] = {
            x: points[pointIndex].x + delta.x,
            y: points[pointIndex].y + delta.y,
          };
        }
      } else if (this.drag.type === "shape-edge") {
        const index = this.drag.handle.index;
        const next = (index + 1) % points.length;
        for (const pointIndex of [index, next]) {
          points[pointIndex] = {
            x: points[pointIndex].x + delta.x,
            y: points[pointIndex].y + delta.y,
          };
        }
      } else {
        for (let index = 0; index < points.length; index++) {
          points[index] = {
            x: points[index].x + delta.x,
            y: points[index].y + delta.y,
          };
        }
      }
      record.shape.points = points;
      this.renderShapeLayer(layer);
    }
    if (this.isLayerTransformDrag(this.drag)) {
      // Pointer devices can emit far more events than the display can show.
      // Keep only the latest geometry and render it once in the next frame.
      // The Layers panel contains no transform coordinates, so rebuilding its
      // rows here is pure layout work and is intentionally deferred entirely.
      this.queueLayerTransformFrame(this.drag);
      return;
    }
    this.draw();
    if (this.drag?.type === "move" || this.drag?.type === "perspective" || this.drag?.type === "scale" || this.drag?.type === "scale-x" || this.drag?.type === "scale-y") {
      this.updateActiveControls();
    }
    if (!["brush", "eraser", "layer-mask", "output-mask"].includes(this.drag?.type)) this.updateLayerStack();
  }

  pointerUp(event = null) {
    if (!this.drag) {
      if (this.snapGuides) {
        this.snapGuides = null;
        this.drawSelection();
      }
      return;
    }
    const drag = this.drag;
    if (event && ["brush", "eraser", "layer-mask", "output-mask"].includes(drag.type)) {
      const last = this.canvasPoint(event);
      if (last.x !== drag.last?.x || last.y !== drag.last?.y) this.pointerMove(event);
    }
    if (["eraser", "layer-mask"].includes(drag.type)) this.flushPaintStrokeDraw(drag);
    if (this.isLayerTransformDrag(drag)) this.flushLayerTransformFrame(drag);
    const usedGpuMovePreview = !!drag.gpuMovePreview && drag.gpuMovePreview !== false;
    const preview = drag.transformPreview;
    this.drag = null;
    drag.transformPreview = null;
    if (preview) {
      for (const canvas of [preview.lowerCanvas,preview.upperCanvas]) if (canvas) canvas.width = canvas.height = 1;
    }
    this.snapGuides = null;
    if (usedGpuMovePreview) {
      this.releaseGpuMovePreview(drag);
      this.draw();
    } else if (preview) {
      // Commit using the exact layer order; grouped preview planes may differ
      // by a rounding unit at translucent edges while the pointer is held.
      this.draw();
    } else {
      this.drawSelection();
    }
    if (drag.type === "pan") {
      this.selCanvas.style.cursor = (this.tool === "eraser" || this.tool === "brush") ? this.brushCursorMotion.cursor : "default";
      if (drag.resumeBrushPreview) {
        const point = this.canvasPoint({ clientX: drag.lastClientX, clientY: drag.lastClientY });
        this.brushCursor = this.tool === "brush" && this.pointIsInsideDocument(point)
          ? this.snapBrushPoint(point, this.activeLayer())
          : point;
        this.brushPreviewKind = this.tool;
        this.updateScreenBrushCursor();
        if (!this.embedded) this.queueSelectionDraw();
      }
      return;
    }
    if (drag.type === "palette-adjust") {
      if (document.pointerLockElement === this.selCanvas) document.exitPointerLock?.();
      clearTimeout(this.brushPreviewTimer);
      this.brushPreviewTimer = null;
      this.brushPreviewKind = this.tool === "brush" ? "brush" : null;
      this.brushCursor = drag.lockedBrushCursor ? { ...drag.lockedBrushCursor } : null;
      this.updateScreenBrushCursor();
      this.updateCanvasCursor();
      this.drawSelection();
      return;
    }
    if (drag.type === "brush-adjust") {
      this.brushPreviewKind = this.isEditingLayerMask(this.activeLayer()) ? "layer-mask" : "brush";
      this.selCanvas.style.cursor = (this.tool === "eraser" || this.tool === "brush") ? this.brushCursorMotion.cursor : "default";
      this.drawSelection();
      return;
    }
    // A click in Select mode chooses the layer without creating a history
    // entry or leaving the editor in Move mode. A travelling gesture has
    // already used the normal Move path and reaches pushHistory() below.
    if (drag.type === "move" && drag.startedFromSelect && !drag.moved) {
      this.setTool("select");
      return;
    }
    if (drag.type === "lasso") {
      this.applyLasso(drag.points, drag.mode);
      return;
    }
    if (drag.type === "frame") {
      this.applyFrameRect(drag.rect, drag.mode);
      return;
    }
    if (drag.type === "frame-move") {
      this.moveDocumentSelection(drag.dx, drag.dy, drag.base);
      return;
    }
    if (drag.type === "eraser") {
      if (drag.dirty && drag.layer) this.finalizeEraserStroke(drag.layer);
      return;
    }
    if (drag.type === "brush") {
      if (drag.dirty && drag.layer) {
        // Pointerup may beat the queued animation frame. Flush it before the
        // stroke is recorded and encoded so the final sample cannot be lost.
        this.flushBrushStrokeRender(drag);
        this.lastBrushPoint = { x: drag.last.x, y: drag.last.y };
        this.recordBrushStroke(drag.layer, drag.brushStroke);
        drag.brushStroke?.raster?.end();
        this.finalizePaintStroke(drag.layer);
      }
      return;
    }
    if (drag.type === "layer-mask") {
      if (drag.dirty && drag.layer) this.finalizeLayerMaskStroke(drag.layer);
      return;
    }
    if (drag.type === "output-mask") {
      if (drag.dirty) {
        if (drag.renderFrame) cancelAnimationFrame(drag.renderFrame);
        drag.renderFrame = 0;
        this.renderOutputMaskStroke(drag, false, true);
        this.drawOutputMaskStroke(drag);
        this.finalizeOutputMaskStroke();
      }
      return;
    }
    if (drag.type === "crop") {
      if (this.cropRect && drag.layer) this.setStatus("Press Enter or Apply crop to confirm");
      this.drawSelection();
      return;
    }
    if (drag.type === "cropOut" || drag.type === "cropOut-adjust") {
      const crop = this.cropDescriptorFromRect(this.cropRect);
      if (crop) {
        this.setCropOutRect(crop);
        this.setStatus("Press Enter to apply framing; Esc to cancel");
      }
      this.drawSelection();
      return;
    }
    if (drag.type === "shape-rectangle-draft") {
      const points = this.shapeDraft?.points || [];
      const bounds = points.length ? this.boundsFromPoints(points) : null;
      this.shapeDraft = null;
      if (bounds && bounds.width >= 2 && bounds.height >= 2) {
        this.trackOperation(this.createShapeLayer(drag.shapeType || "rectangle", points));
      } else {
        this.setStatus(drag.shapeType === "gradient" ? "Gradient is too small" : "Rectangle is too small");
      }
      this.drawSelection();
      return;
    }
    if (["shape-point", "shape-edge", "shape-rect-edge", "shape-move"].includes(drag.type)) {
      this.commitShapeLayer(drag.layer).catch(() => {});
      this.drawSelection();
      return;
    }
    this.pushHistory();
  }

  layerSource(layer) {
    return layer.editCanvas || layer.img;
  }

  layerCurrentDataURL(layer) {
    const source = this.layerSource(layer);
    if (!source) return layer.dataURL || layer.imageSrc || "";
    const canvas = document.createElement("canvas");
    canvas.width = layer.naturalWidth;
    canvas.height = layer.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, layer.naturalWidth, layer.naturalHeight);
    return canvas.toDataURL("image/png");
  }

  ensureLayerEditCanvas(layer) {
    if (layer.editCanvas && layer.editCanvas.width === layer.naturalWidth && layer.editCanvas.height === layer.naturalHeight) {
      return layer.editCanvas;
    }
    const source = this.layerSource(layer) || layer.img;
    const canvas = document.createElement("canvas");
    canvas.width = layer.naturalWidth;
    canvas.height = layer.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (source) ctx.drawImage(source, 0, 0, layer.naturalWidth, layer.naturalHeight);
    layer.editCanvas = canvas;
    layer.editCtx = ctx;
    layer.img = canvas;
    return canvas;
  }

  ensureLayerBaseCanvas(layer) {
    if (layer.baseCanvas && layer.baseCanvas.width === layer.naturalWidth && layer.baseCanvas.height === layer.naturalHeight) {
      return layer.baseCanvas;
    }
    const source = layer.baseImg || layer.img || layer.editCanvas;
    const canvas = document.createElement("canvas");
    canvas.width = layer.naturalWidth;
    canvas.height = layer.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (source) ctx.drawImage(source, 0, 0, layer.naturalWidth, layer.naturalHeight);
    layer.baseCanvas = canvas;
    return canvas;
  }

  ensureLayerBrushMaskCanvas(layer) {
    if (layer.brushMaskCanvas && layer.brushMaskCanvas.width === layer.naturalWidth && layer.brushMaskCanvas.height === layer.naturalHeight) {
      return layer.brushMaskCanvas;
    }
    const canvas = document.createElement("canvas");
    canvas.width = layer.naturalWidth;
    canvas.height = layer.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (layer.brushMaskImg) {
      ctx.drawImage(layer.brushMaskImg, 0, 0, canvas.width, canvas.height);
    }
    layer.brushMaskCanvas = canvas;
    delete layer.savedBrushMask;
    layer.brushMaskCtx = ctx;
    return canvas;
  }

  hasLayerBrushMask(layer) {
    return !!(layer?.brushMaskCanvas || layer?.brushMaskImg || layer?.brushMaskSrc);
  }

  eraseBrushMaskStroke(layer, p, from = null) {
    if (this.eraser.mode !== "erase" || !this.hasLayerBrushMask(layer)) return false;
    const maskCanvas = this.ensureLayerBrushMaskCanvas(layer);
    const maskCtx = layer.brushMaskCtx || maskCanvas.getContext("2d");
    const radius = this.eraserRadiusForLayer(layer, p);
    const to = this.toLayerLocalWithinBrush(layer, p.x, p.y, radius);
    const start = from ? this.toLayerLocalWithinBrush(layer, from.x, from.y, radius) : null;
    if (!to && !start) return false;
    const settings = this.eraserBrushSettings();
    const softness = clamp(settings.softness / 100, 0, 1);
    const opacity = clamp(settings.opacity, 0.01, 1);
    const { hardRadius } = this.brushFalloff(radius, softness);
    const stamp = (point) => {
      maskCtx.save();
      maskCtx.globalCompositeOperation = "destination-out";
      maskCtx.globalAlpha = opacity;
      this.fillBrushShape(maskCtx, point.x, point.y, radius, hardRadius, softness);
      maskCtx.restore();
    };
    if (start && to) {
      const dx = to.x - start.x;
      const dy = to.y - start.y;
      const distance = Math.hypot(dx, dy);
      const spacing = this.brushStrokeSpacing(radius);
      if (distance < spacing) stamp(to);
      else {
        const steps = Math.max(1, Math.ceil(distance / spacing));
        for (let index = 1; index <= steps; index++) {
          stamp({ x: start.x + dx * (index / steps), y: start.y + dy * (index / steps) });
        }
      }
    } else {
      stamp(to || start);
    }
    layer.brushMaskDirty = true;
    return true;
  }

  eraseBrushMaskWithLocalMask(layer, localMask) {
    if (!localMask || !this.hasLayerBrushMask(layer)) return false;
    const maskCanvas = this.ensureLayerBrushMaskCanvas(layer);
    const maskCtx = layer.brushMaskCtx || maskCanvas.getContext("2d");
    maskCtx.save();
    maskCtx.globalCompositeOperation = "destination-out";
    maskCtx.drawImage(localMask, 0, 0, maskCanvas.width, maskCanvas.height);
    maskCtx.restore();
    layer.brushMaskDirty = true;
    return true;
  }

  copyCanvas(source) {
    const canvas = document.createElement("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d").drawImage(source, 0, 0);
    return canvas;
  }

  layerHasMask(layer) {
    return !!(layer && (layer.hasLayerMask || layer.layerMaskCanvas || layer.layerMaskImg || layer.layerMaskSrc));
  }

  ensureLayerMaskCanvas(layer) {
    if (layer.layerMaskCanvas && layer.layerMaskCanvas.width === layer.naturalWidth && layer.layerMaskCanvas.height === layer.naturalHeight) {
      layer.hasLayerMask = true;
      return layer.layerMaskCanvas;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(layer.naturalWidth || 1));
    canvas.height = Math.max(1, Math.round(layer.naturalHeight || 1));
    const ctx = canvas.getContext("2d");
    if (layer.layerMaskImg) {
      ctx.drawImage(layer.layerMaskImg, 0, 0, canvas.width, canvas.height);
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    layer.hasLayerMask = true;
    layer.layerMaskCanvas = canvas;
    delete layer.savedLayerMask;
    layer.layerMaskCtx = ctx;
    return canvas;
  }

  createActiveLayerMask() {
    const layer = this.activeLayer();
    if (!layer || layer.missingImage) {
      this.setStatus("Select a layer before creating mask");
      return;
    }
    this.ensureLayerMaskCanvas(layer);
    this.maskEditLayerId = layer.id;
    this.setTool("brush");
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
    this.setStatus("Layer mask created");
  }

  deleteActiveLayerMask() {
    const layer = this.activeLayer();
    if (!layer || layer.missingImage || this.maskEditLayerId !== layer.id || !this.layerHasMask(layer)) {
      this.setStatus("Select a layer mask before deleting it");
      return;
    }
    layer.maskEditVersion = (layer.maskEditVersion || 0) + 1;
    layer.hasLayerMask = false;
    this.maskPreviewCache.delete(layer);
    layer.layerMaskCanvas = null;
    delete layer.savedLayerMask;
    layer.layerMaskCtx = null;
    layer.layerMaskImg = null;
    layer.layerMaskSrc = null;
    layer.layerMaskUploadPromise = null;
    this.maskEditLayerId = null;
    this.updateActiveControls();
    this.updateLayerStack();
    this.draw();
    this.pushHistory();
    this.setStatus("Layer mask deleted");
  }

  layerMaskPreviewDataURL(layer) {
    const source = layer.layerMaskCanvas || layer.layerMaskImg;
    const size = 51;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1a1b1f";
    ctx.fillRect(0, 0, size, size);
    if (source) ctx.drawImage(source, 0, 0, size, size);
    else {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
    }
    ctx.strokeStyle = "rgba(0,0,0,.45)";
    ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
    return canvas.toDataURL("image/png");
  }

  invertActiveLayerMask() {
    const layer = this.activeLayer();
    if (!layer || this.maskEditLayerId !== layer.id || !this.layerHasMask(layer)) return false;
    const canvas = this.ensureLayerMaskCanvas(layer);
    const ctx = layer.layerMaskCtx || canvas.getContext("2d");
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    invertOpaqueMaskPixels(data.data);
    ctx.putImageData(data, 0, 0);
    layer.maskRasterVersion = (layer.maskRasterVersion || 0) + 1;
    this.updateLayerStack();
    this.draw();
    this.finalizeLayerMaskStroke(layer, "Layer mask inverted");
    return true;
  }

  brushRadiusForLayerAt(layer, point, screenRadius) {
    if (this.layerHasDeform(layer) && point) {
      const center = this.perspectiveToLayerLocal(layer, point.x, point.y, false);
      if (!center) return null;
      const xPoint = this.perspectiveToLayerLocal(layer, point.x + screenRadius, point.y, false);
      const yPoint = this.perspectiveToLayerLocal(layer, point.x, point.y + screenRadius, false);
      const distances = [xPoint, yPoint]
        .filter(Boolean)
        .map((candidate) => Math.hypot(candidate.x - center.x, candidate.y - center.y))
        .filter((value) => Number.isFinite(value) && value > 0);
      if (center && distances.length) return Math.max(0.25, distances.reduce((sum, value) => sum + value, 0) / distances.length);
    }

    const avgScale = (Math.abs(layer.scaleX || 1) + Math.abs(layer.scaleY || 1)) / 2;
    return Math.max(0.25, screenRadius / Math.max(avgScale, 0.001));
  }

  brushStrokeSpacing(radius) {
    return clamp(radius * 0.12, 0.75, 6);
  }

  eraserRadiusForLayer(layer, point = null) {
    const avgScale = (Math.abs(layer.scaleX || 1) + Math.abs(layer.scaleY || 1)) / 2;
    const eraserSize = this.brush?.size || this.eraser.size;
    const canvasRadius = this.brushDocumentRadius(eraserSize);
    const fallback = Math.max(0.25, canvasRadius / Math.max(avgScale, 0.001));
    if (!this.layerHasDeform(layer)) return fallback;
    return this.brushRadiusForLayerAt(layer, point, canvasRadius) || fallback;
  }

  isEditingLayerMask(layer) {
    return !!(layer && this.maskEditLayerId === layer.id && this.layerHasMask(layer));
  }

  isOutputMaskLayer(layer, index) {
    return !!layer
      && layer.visible !== false
      && !!layer.src
      && !Boolean(layer.isBackground ?? (index === 0))
      && layer.includeInMask !== false
      && index >= this.currentMaskBoundary();
  }

  outputMaskSource(source, width, height) {
    const canvas = this.outputMaskSourceCanvas ||= document.createElement("canvas");
    const w = Math.max(1, Math.round(width || source?.width || 1)), h = Math.max(1, Math.round(height || source?.height || 1));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (source) ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = "#fff"; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.globalCompositeOperation = "source-over";
    return canvas;
  }

  renderOutputMaskLayer(layer, source, canvas = document.createElement("canvas")) {
    if (canvas.width !== this.docW) canvas.width = this.docW;
    if (canvas.height !== this.docH) canvas.height = this.docH;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0,0,this.docW,this.docH);
    const maskSource = this.outputMaskSource(source, layer.naturalWidth, layer.naturalHeight);
    this.drawLayer(ctx, {
      ...layer,
      img: maskSource,
      editCanvas: null,
      hasLayerMask: false,
      layerMaskCanvas: null,
      layerMaskImg: null,
      layerMaskSrc: null,
      emptyPaintLayer: false,
      brushOpacity: 1,
      brushBlur: 0,
      opacity: 1,
      blur: 0,
      blendMode: "Normal",
    });
    return canvas;
  }

  addOutputMask(target, source) {
    const targetCtx = target.getContext("2d", { willReadFrequently: true });
    const sourceCtx = source.getContext("2d", { willReadFrequently: true });
    const targetData = targetCtx.getImageData(0, 0, target.width, target.height);
    const sourceData = sourceCtx.getImageData(0, 0, source.width, source.height);
    for (let index = 0; index < targetData.data.length; index += 4) {
      const alpha = Math.max(targetData.data[index + 3], sourceData.data[index + 3]);
      targetData.data[index] = 255;
      targetData.data[index + 1] = 255;
      targetData.data[index + 2] = 255;
      targetData.data[index + 3] = alpha;
    }
    targetCtx.putImageData(targetData, 0, 0);
  }

  contextMaskImageSourceKey(layer) {
    // Inline PNGs can be megabytes long. Keep their identity in a weak cache
    // instead of serializing the same image bytes on every brush frame.
    this.contextMaskImageSources ||= new WeakMap();
    const value = layer.imageSrc || "";
    let entry = this.contextMaskImageSources.get(layer);
    if (!entry || entry.value !== value) {
      this.contextMaskImageSourceRevision = (this.contextMaskImageSourceRevision || 0) + 1;
      entry = { value, key: this.contextMaskImageSourceRevision };
      this.contextMaskImageSources.set(layer, entry);
    }
    return entry.key;
  }

  contextMaskBaseState() {
    return JSON.stringify({
      width: this.docW,
      height: this.docH,
      boundary: this.currentMaskBoundary(),
      layers: this.layers.map((layer, index) => ({
        id: layer.id,
        src: layer.src || "",
        imageSourceKey: this.contextMaskImageSourceKey(layer),
        visible: layer.visible !== false,
        isBackground: Boolean(layer.isBackground ?? (index === 0)),
        includeInMask: layer.includeInMask !== false,
        cx: layer.cx,
        cy: layer.cy,
        scaleX: layer.scaleX,
        scaleY: layer.scaleY,
        rotation: layer.rotation,
        perspective: layer.perspective || null,
        naturalWidth: layer.naturalWidth,
        naturalHeight: layer.naturalHeight,
        editVersion: layer.editVersion || 0,
        maskEditVersion: layer.maskEditVersion || 0,
        brushMaskSrc: layer.brushMaskSrc || "",
        shapeMaskSrc: layer.shapeMaskSrc || "",
        shapeLayer: layer.shapeLayer || null,
      })),
    });
  }

  automaticContextMaskCanvas(signature = this.contextMaskBaseState()) {
    if (!this.contextMaskBaseCanvas || this.contextMaskBaseSignature !== signature) {
      this.contextMaskBaseCanvas = this.renderAutomaticOutputMask();
      this.contextMaskBaseSignature = signature;
    }
    return this.contextMaskBaseCanvas;
  }

  regularPaintPreviewProtectionCanvas(signature = this.contextMaskBaseState()) {
    if (this.contextMaskRegularPaintCanvas && this.contextMaskRegularPaintSignature === signature) {
      return this.contextMaskRegularPaintCanvas;
    }
    const output = document.createElement("canvas");
    output.width = this.docW;
    output.height = this.docH;
    this.liveMaskRaster ||= new LiveBrushRaster();
    const gpu = this.liveMaskRaster.beginMaskAccumulation(this.docW,this.docH);
    const scratch = document.createElement("canvas");
    for (const layer of this.layers) {
      if (!layer?.emptyPaintLayer || layer.visible === false) continue;
      const source = this.layerSource(layer);
      if (!source) continue;
      const mask = this.renderOutputMaskLayer(layer,source,scratch);
      if (gpu) this.liveMaskRaster.accumulateMask(mask,true,false);
      else this.addOutputMask(output,mask);
    }
    if (gpu) output.getContext("2d").drawImage(this.liveMaskRaster.canvas,0,0);
    scratch.width = scratch.height = 1;
    this.contextMaskRegularPaintCanvas = output;
    this.contextMaskRegularPaintSignature = signature;
    return output;
  }

  renderAutomaticOutputMask() {
    const output = document.createElement("canvas");
    output.width = this.docW;
    output.height = this.docH;
    const authored = [];

    for (const [index, layer] of this.layers.entries()) {
      const source = this.layerSource(layer);
      if (!source || layer.visible === false) continue;
      if (!this.isOutputMaskLayer(layer, index)) continue;

      if (layer.shapeLayer && this.shapeItems(layer).some(shape => Array.isArray(shape?.points) && shape.points.length >= 2)) {
        authored.push({layer, shape: true});
      }
      const brushMask = layer.brushMaskCanvas || layer.brushMaskImg;
      if (brushMask) authored.push({layer, source: brushMask});
    }

    this.liveMaskRaster ||= new LiveBrushRaster();
    const gpu = this.liveMaskRaster.beginMaskAccumulation(this.docW,this.docH);
    const scratch = document.createElement("canvas"), ctx = output.getContext("2d");
    const accumulate = (layer, source, include, occlude) => {
      const mask = this.renderOutputMaskLayer(layer,source,scratch);
      if (gpu) this.liveMaskRaster.accumulateMask(mask,include,occlude);
      else {
        if (occlude) { ctx.globalCompositeOperation="destination-out"; ctx.drawImage(mask,0,0); ctx.globalCompositeOperation="source-over"; }
        if (include) this.addOutputMask(output,mask);
      }
    };
    if (authored.length) {
      for (const item of authored) {
        const source = item.shape ? this.renderShapeCanvas(item.layer,"mask") : item.source;
        if (source) accumulate(item.layer,source,true,false);
      }
    } else {
      for (const [index,layer] of this.layers.entries()) {
        const source = this.layerSource(layer);
        if (source && layer.visible !== false) accumulate(layer,source,this.isOutputMaskLayer(layer,index),true);
      }
    }
    if (gpu) ctx.drawImage(this.liveMaskRaster.canvas,0,0);
    scratch.width = scratch.height = 1;
    return output;
  }

  ensureOutputMaskCanvas() {
    if (this.outputMaskCanvas && this.outputMaskCanvas.width === this.docW && this.outputMaskCanvas.height === this.docH) {
      return this.outputMaskCanvas;
    }
    const canvas = document.createElement("canvas");
    canvas.width = this.docW;
    canvas.height = this.docH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, this.docW, this.docH);
    if (this.outputMaskImg) ctx.drawImage(this.outputMaskImg, 0, 0, this.docW, this.docH);
    this.outputMaskCanvas = canvas;
    return canvas;
  }

  async clearOutputMask() {
    if (this.closed || this.isRestoring || this.drag || !this.manualMaskEdited) return;
    // Finish the previous stroke's history entry before adding the clear entry.
    const version = this.outputMaskEditVersion;
    if (this.outputMaskUploadPromise) await this.outputMaskUploadPromise;
    if (this.closed || this.isRestoring || this.drag || version !== this.outputMaskEditVersion) return;
    this.pushHistory();
    this.outputMaskEditVersion += 1;
    this.outputMaskCanvas = null;
    this.outputMaskImg = null;
    this.manualMaskSrc = "";
    this.manualMaskEdited = false;
    this.manualMaskDirty = false;
    this.outputMaskUploadPromise = null;
    this.contextMaskPreviewCanvas = null;
    this.contextMaskPreviewBaseSignature = "";
    this.draw();
    this.pushHistory();
  }

  toggleOutputMaskEdit() {
    this.outputMaskEditMode = !this.outputMaskEditMode;
    this.layerOutputMaskBtn?.classList.toggle("is-active", this.outputMaskEditMode);
    this.maskEditLayerId = null;
    this.brushCursor = null;
    if (this.outputMaskEditMode) {
      if (this.galleryMode === "compose" && !this.contextMaskBrushInitialized) {
        this.brush.size = 300;
        this.brush.softness = 50;
        this.brushSoftnessEnabled = true;
        this.contextMaskBrushInitialized = true;
      }
      this.ensureOutputMaskCanvas();
      this.setTool("brush");
      this.setStatus("Context mask: LMB adds, RMB removes only your paint");
    } else {
      this.setTool("select");
      this.setStatus("Context mask closed");
    }
    this.updateActiveControls();
    this.updateLayerSelection();
    this.draw();
  }

  contextMaskSceneState(base = this.contextMaskBaseState()) {
    return base + JSON.stringify([this.backgroundEnabled,this.background,this.layers.map(layer => [
      layer.opacity,layer.blur,layer.blendMode,layer.brushOpacity,layer.brushBlur,
      layer.layerMaskSrc,layer.hasLayerMask,layer.maskRasterVersion,
    ])]);
  }

  drawOutputMaskStroke(drag) {
    const scene = drag?.contextPreview?.scene, rect = drag?.previewRect;
    if (!scene || !rect) return;
    const x = Math.max(0,Math.floor(rect.x)), y = Math.max(0,Math.floor(rect.y));
    const w = Math.min(this.docW,Math.ceil(rect.x+rect.width))-x;
    const h = Math.min(this.docH,Math.ceil(rect.y+rect.height))-y;
    if (w <= 0 || h <= 0) return;
    this.ctx.clearRect(x,y,w,h);
    this.ctx.drawImage(scene,x,y,w,h,x,y,w,h);
    this.ctx.save(); this.ctx.globalAlpha = CONTEXT_MASK_PREVIEW_OPACITY;
    this.ctx.drawImage(this.contextMaskPreviewCanvas,x,y,w,h,x,y,w,h);
    this.ctx.restore();
  }

  beginOutputMaskStroke(point, paintWhite) {
    this.ensureOutputMaskCanvas();
    // Layers are immutable during this gesture. Pin the rendered composition
    // and both automatic masks once; pointermove only updates manual paint.
    const signature = this.contextMaskBaseState();
    if (!this.contextMaskSceneCanvas || this.contextMaskSceneSignature !== this.contextMaskSceneState(signature)) this.draw();
    const drag = {
      type: "output-mask",
      points: [point],
      last: point,
      paintWhite,
      dirty: true,
      renderFrame: 0,
      nextCurveIndex: 2,
      renderedTail: point,
      brush: this.outputMaskBrushParameters(),
      pointerView: this.selectionOverlayView(),
      contextPreview: {
        scene: this.contextMaskSceneCanvas,
        automatic: this.automaticContextMaskCanvas(signature),
        protection: this.regularPaintPreviewProtectionCanvas(signature),
      },
    };
    drag.stampCanvas = this.createOutputMaskBrushStamp(drag.brush, paintWhite);
    this.renderOutputMaskStroke(drag, true);
    this.manualMaskEdited = true;
    this.manualMaskDirty = true;
    return drag;
  }

  outputMaskBrushParameters() {
    return {
      radius: this.brushDocumentRadius(this.brush.size),
      softness: clamp(this.brush.softness / 100, 0, 1),
      opacity: clamp(this.brush.opacity, 0.01, 1),
    };
  }

  extendOutputMaskStroke(drag, point) {
    const points = drag.points;
    const previous = points[points.length - 1];
    if (Math.hypot(point.x - previous.x, point.y - previous.y) < 1.25 / Math.max(this.zoom, 0.001)) return false;
    points.push(point);
    return true;
  }

  queueOutputMaskStrokeRender(drag) {
    if (drag.renderFrame) return;
    drag.renderFrame = requestAnimationFrame(() => {
      drag.renderFrame = 0;
      if (this.drag !== drag) return;
      this.renderOutputMaskStroke(drag);
      this.drawOutputMaskStroke(drag);
    });
  }

  midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  renderOutputMaskStroke(drag, initial = false, finish = false) {
    const canvas = this.ensureOutputMaskCanvas();
    const ctx = canvas.getContext("2d");
    const points = drag.points;
    let curveIndex = drag.nextCurveIndex;

    ctx.save();
    ctx.globalCompositeOperation = drag.paintWhite ? "lighten" : "darken";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (initial) this.drawOutputMaskBrushStamp(ctx, drag.stampCanvas, points[0], drag.brush.radius);

    if (curveIndex < points.length) {
      for (; curveIndex < points.length; curveIndex += 1) {
        const start = curveIndex === 2
          ? drag.renderedTail
          : this.midpoint(points[curveIndex - 2], points[curveIndex - 1]);
        const control = points[curveIndex - 1];
        const end = this.midpoint(control, points[curveIndex]);
        this.drawOutputMaskBrushCurve(ctx, drag.stampCanvas, start, control, end, drag.brush.radius);
      }
      drag.nextCurveIndex = curveIndex;
      drag.renderedTail = this.midpoint(points[points.length - 2], points[points.length - 1]);
    }

    if (finish && points.length >= 2) {
      const end = points[points.length - 1];
      this.drawOutputMaskBrushCurve(ctx, drag.stampCanvas, drag.renderedTail, end, end, drag.brush.radius);
    }
    ctx.restore();
    const previewRect = this.outputMaskStrokePreviewRect(drag);
    if (previewRect) this.refreshContextMaskPreviewRegion(previewRect, null, drag.contextPreview);
    drag.previewRect = previewRect;
    if (!finish && drag.nextCurveIndex >= points.length && points.length > 2) {
      drag.points = points.slice(-2);
      drag.nextCurveIndex = 2;
    }
  }

  createOutputMaskBrushStamp(brush, paintWhite) {
    const diameter = brush.radius * 2;
    const resolution = clamp(Math.ceil(diameter * Math.max(this.zoom, 0.001)), 8, 512);
    const canvas = document.createElement("canvas");
    canvas.width = resolution;
    canvas.height = resolution;
    const ctx = canvas.getContext("2d");
    const center = resolution / 2;
    const radius = Math.max(0.5, center - 0.5);
    const noEffect = paintWhite ? 0 : 255;
    ctx.fillStyle = `rgb(${noEffect},${noEffect},${noEffect})`;
    ctx.fillRect(0, 0, resolution, resolution);

    if (brush.softness <= 0.001) {
      const strength = brush.opacity;
      const value = Math.round((paintWhite ? strength : 1 - strength) * 255);
      ctx.fillStyle = `rgb(${value},${value},${value})`;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fill();
      return canvas;
    }

    const gradient = ctx.createRadialGradient(center, center, 0, center, center, radius);
    const hardStop = 1 - brush.softness;
    const colorAt = (strength) => {
      const value = Math.round((paintWhite ? strength : 1 - strength) * 255);
      return `rgb(${value},${value},${value})`;
    };
    gradient.addColorStop(0, colorAt(brush.opacity));
    if (hardStop > 0) gradient.addColorStop(hardStop, colorAt(brush.opacity));
    for (let index = 1; index <= 24; index += 1) {
      const position = index / 24;
      const falloff = softBrushFalloff(position);
      gradient.addColorStop(hardStop + brush.softness * position, colorAt(falloff * brush.opacity));
    }
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.fill();
    return canvas;
  }

  drawOutputMaskBrushCurve(ctx, stamp, start, control, end, radius) {
    const length = Math.hypot(control.x - start.x, control.y - start.y)
      + Math.hypot(end.x - control.x, end.y - control.y);
    const zoom = Math.max(this.zoom, 0.001);
    const spacing = clamp(radius * zoom * 0.05, 1, 4) / zoom;
    const steps = clamp(Math.ceil(length / spacing), 1, 256);
    for (let index = 1; index <= steps; index += 1) {
      const t = index / steps;
      const inverse = 1 - t;
      this.drawOutputMaskBrushStamp(ctx, stamp, {
        x: inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x,
        y: inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y,
      }, radius);
    }
  }

  drawOutputMaskBrushStamp(ctx, stamp, point, radius) {
    ctx.drawImage(stamp, point.x - radius, point.y - radius, radius * 2, radius * 2);
  }

  finalizeOutputMaskStroke() {
    if (!this.outputMaskCanvas || !this.manualMaskDirty) return;
    const editVersion = this.outputMaskEditVersion + 1;
    this.outputMaskEditVersion = editVersion;
    this.outputMaskUploadPromise = this.encodeAndUploadOutputMask(this.outputMaskCanvas, editVersion)
      .then(() => {
        if (editVersion === this.outputMaskEditVersion) {
          this.manualMaskDirty = false;
          this.pushHistory();
        }
      });
  }

  async encodeAndUploadOutputMask(canvas, editVersion) {
    await nextFrame();
    if (editVersion !== this.outputMaskEditVersion) return null;
    const blob = await canvasToBlob(canvas, "image/png");
    if (editVersion !== this.outputMaskEditVersion) return null;
    const filename = await this.uploadAuxBlob(blob, `output_mask_${this.node.id || "node"}`, "manual_mask");
    if (editVersion === this.outputMaskEditVersion) this.manualMaskSrc = filename;
    return filename;
  }

  applyLayerMaskStroke(layer, p, from = null, paintWhite = true) {
    if (this.drag?.type === "layer-mask") this.drag.pointerView ||= this.selectionOverlayView();
    const maskCanvas = this.ensureLayerMaskCanvas(layer);
    const maskCtx = layer.layerMaskCtx || maskCanvas.getContext("2d");
    const radius = this.brushRadiusForLayer(layer, p);
    const to = this.toLayerLocalWithinBrush(layer, p.x, p.y, radius);
    const start = from ? this.toLayerLocalWithinBrush(layer, from.x, from.y, radius) : null;
    if (!to && !start) return false;
    const softness = clamp(this.brush.softness / 100, 0, 1);
    const opacity = clamp(this.brush.opacity, 0.01, 1);
    const stamp = (pt) => this.stampLayerMask(maskCtx, pt.x, pt.y, radius, softness, opacity, paintWhite);
    layer.maskRasterVersion = (layer.maskRasterVersion || 0) + 1;
    if (start && to) {
      const dx = to.x - start.x;
      const dy = to.y - start.y;
      const distance = Math.hypot(dx, dy);
      const spacing = this.brushStrokeSpacing(radius);
      if (distance < spacing) stamp(to);
      else {
        const steps = Math.max(1, Math.ceil(distance / spacing));
        for (let i = 1; i <= steps; i++) stamp({ x: start.x + dx * (i / steps), y: start.y + dy * (i / steps) });
      }
    } else {
      stamp(to || start);
    }
    this.maskPreviewCache.invalidateRegion(layer, maskCanvas, this.brushStrokeRenderRect(maskCanvas, start || to, to || start, radius));
    return true;
  }

  stampLayerMask(ctx, x, y, radius, softness, opacity, paintWhite = true) {
    const { hardRadius } = this.brushFalloff(radius, softness);
    const value = paintWhite ? 255 : 0;
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = opacity;
    if (softness <= 0.001) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${value},${value},${value})`;
      ctx.fill();
    } else {
      const inner = Math.max(0, hardRadius);
      const gradient = ctx.createRadialGradient(x, y, inner, x, y, radius);
      addSoftBrushStops(gradient, strength => `rgba(${value},${value},${value},${strength})`);
      ctx.fillStyle = gradient;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    ctx.restore();
  }

  applyEraserStroke(layer, p, from = null) {
    if (this.drag?.type === "eraser") this.drag.pointerView ||= this.selectionOverlayView();
    const editCanvas = this.ensureLayerEditCanvas(layer);
    const editCtx = layer.editCtx || editCanvas.getContext("2d");
    const baseCanvas = this.ensureLayerBaseCanvas(layer);
    const radius = this.eraserRadiusForLayer(layer, p);
    const to = this.toLayerLocalWithinBrush(layer, p.x, p.y, radius);
    const start = from ? this.toLayerLocalWithinBrush(layer, from.x, from.y, radius) : null;
    if (!to && !start) return false;
    const settings = this.eraserBrushSettings();
    const softness = clamp(settings.softness / 100, 0, 1);
    const opacity = clamp(settings.opacity, 0.01, 1);
    const stamp = (pt) => this.stampEraser(editCtx, baseCanvas, pt.x, pt.y, radius, softness, opacity);
    if (start && to) {
      const dx = to.x - start.x;
      const dy = to.y - start.y;
      const distance = Math.hypot(dx, dy);
      const spacing = this.brushStrokeSpacing(radius);
      if (distance < spacing) stamp(to);
      else {
        const steps = Math.max(1, Math.ceil(distance / spacing));
        for (let i = 1; i <= steps; i++) stamp({ x: start.x + dx * (i / steps), y: start.y + dy * (i / steps) });
      }
    } else {
      stamp(to || start);
    }
    this.eraseBrushMaskStroke(layer, p, from);
    layer.img = editCanvas;
    layer._perspectiveSourceCache = null;
    return true;
  }

  stampEraser(ctx, baseCanvas, x, y, radius, softness, opacity) {
    const { hardRadius } = this.brushFalloff(radius, softness);
    if (this.eraser.mode === "restore") {
      this.restoreBrushStamp(ctx, baseCanvas, x, y, radius, hardRadius, opacity, softness);
      return;
    }
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = opacity;
    this.fillBrushShape(ctx, x, y, radius, hardRadius, softness);
    ctx.restore();
  }

  brushFalloff(radius, softness) {
    const soft = clamp(softness, 0, 1);
    const featherRadius = radius * soft;
    return {
      softness: soft,
      featherRadius,
      hardRadius: Math.max(0, radius - featherRadius),
    };
  }

  fillBrushShape(ctx, x, y, radius, hardRadius, softness) {
    if (softness <= 0.001) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#000";
      ctx.fill();
      return;
    }
    const inner = Math.max(0, hardRadius);
    const gradient = ctx.createRadialGradient(x, y, inner, x, y, radius);
    addSoftBrushStops(gradient, strength => `rgba(0,0,0,${strength})`);
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  restoreBrushStamp(ctx, baseCanvas, x, y, radius, hardRadius, opacity, softness) {
    if (!baseCanvas) return;
    const sx = Math.max(0, Math.floor(x - radius));
    const sy = Math.max(0, Math.floor(y - radius));
    const ex = Math.min(baseCanvas.width, Math.ceil(x + radius));
    const ey = Math.min(baseCanvas.height, Math.ceil(y + radius));
    const sw = Math.max(1, ex - sx);
    const sh = Math.max(1, ey - sy);
    if (!this.brushStampCanvas) this.brushStampCanvas = document.createElement("canvas");
    const stamp = this.brushStampCanvas;
    stamp.width = sw;
    stamp.height = sh;
    const sctx = stamp.getContext("2d");
    sctx.clearRect(0, 0, sw, sh);
    sctx.drawImage(baseCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    sctx.globalCompositeOperation = "destination-in";
    sctx.globalAlpha = 1;
    this.fillBrushShape(sctx, x - sx, y - sy, radius, hardRadius, softness);
    sctx.globalCompositeOperation = "source-over";
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = opacity;
    ctx.drawImage(stamp, sx, sy);
    ctx.restore();
  }

  finalizeEraserStroke(layer) {
    if (!layer.editCanvas) return;
    const editVersion = (layer.editVersion || 0) + 1;
    layer.editVersion = editVersion;
    layer.img = layer.editCanvas;
    this.publishLayerPreview(layer);
    this.setStatus("Preparing eraser stroke");
    const uploads = [this.encodeAndUploadEraserStroke(layer, layer.editCanvas, editVersion)];
    if (layer.brushMaskDirty && layer.brushMaskCanvas) {
      uploads.push(this.encodeAndUploadBrushMask(layer, layer.brushMaskCanvas, editVersion));
    }
    layer.uploadPromise = Promise.all(uploads)
      .then(() => {
        layer.brushMaskDirty = false;
        this.updateLayerStack();
        this.pushHistory();
        if (this.tool === "eraser") this.setStatus(this.eraserStatus());
      })
      .catch(() => {});
  }

  async encodeAndUploadEraserStroke(layer, canvas, editVersion) {
    await nextFrame();
    if (editVersion !== layer.editVersion) return null;

    const blob = await canvasToBlob(canvas, "image/png");
    if (editVersion !== layer.editVersion) return null;

    if (layer.imageObjectUrl) URL.revokeObjectURL(layer.imageObjectUrl);
    layer.imageObjectUrl = URL.createObjectURL(blob);
    layer.imageSrc = layer.imageObjectUrl;
    this.updateLayerStack();

    this.setStatus("Uploading eraser stroke");
    return this.uploadLayerBlob(layer, blob);
  }

  brushRadiusForLayer(layer, point = null) {
    // Convert the fixed screen diameter to document pixels before layer transforms.
    const canvasRadius = this.brushDocumentRadius(this.brush.size);
    const avgScale = (Math.abs(layer.scaleX || 1) + Math.abs(layer.scaleY || 1)) / 2;
    const fallback = Math.max(0.25, canvasRadius / Math.max(avgScale, 0.001));
    if (!this.layerHasDeform(layer)) return fallback;
    return this.brushRadiusForLayerAt(layer, point, canvasRadius) || fallback;
  }

  applyBrushStroke(layer, p, from = null, deferRender = false) {
    const editCanvas = this.ensureLayerEditCanvas(layer);
    const maskCanvas = this.ensureLayerBrushMaskCanvas(layer);
    const radius = this.brushRadiusForLayer(layer, p);
    const to = this.toLayerLocalForStroke(layer, p.x, p.y, radius);
    if (!to) return false;
    const start = from ? this.toLayerLocalForStroke(layer, from.x, from.y, radius) : null;

    const drag = this.drag;
    if (!drag || drag.type !== "brush" || drag.layer !== layer) return false;
    drag.pointerView ||= this.selectionOverlayView();
    if (!drag.brushStroke) {
      const alphaCanvas = document.createElement("canvas");
      alphaCanvas.width = editCanvas.width;
      alphaCanvas.height = editCanvas.height;
      const colorCanvas = document.createElement("canvas");
      colorCanvas.width = 1;
      colorCanvas.height = 1;
      const segmentStart = start || to;
      drag.brushStroke = {
        points: start ? [start, to] : [to],
        radius,
        size: this.brush.size,
        softness: clamp(this.brush.softness / 100, 0, 1),
        opacity: clamp(this.brush.opacity, 0.01, 1),
        color: this.brush.color,
        shape: this.brush.shape === "square" ? "square" : "round",
        editBase: this.copyCanvas(editCanvas),
        maskBase: this.copyCanvas(maskCanvas),
        alphaCanvas,
        colorCanvas,
        renderRect: null,
      };
      if (drag.brushStroke.softness > 0.001) {
        drag.brushStroke.raster = this.liveBrushRaster;
        this.liveBrushRaster.begin(editCanvas.width, editCanvas.height);
      }
      this.rasterizeLiveStroke(drag.brushStroke, segmentStart, to);
      this.extendBrushStrokeRenderRect(drag.brushStroke, alphaCanvas, segmentStart, to, radius);
    } else {
      const points = drag.brushStroke.points;
      const previous = points[points.length - 1];
      // At most one screen pixel between updates, even with a large brush.
      const spacing = Math.max(0.25, drag.brushStroke.radius * 2 / drag.brushStroke.size);
      if (Math.hypot(to.x - previous.x, to.y - previous.y) < spacing) return false;
      points.push(to);
      this.rasterizeLiveStroke(drag.brushStroke, previous, to);
      this.extendBrushStrokeRenderRect(drag.brushStroke, drag.brushStroke.alphaCanvas, previous, to, drag.brushStroke.radius);
    }
    if (deferRender) {
      drag.renderDirty = true;
      return true;
    }
    return this.renderBrushStroke(layer, drag.brushStroke);
  }

  rasterizeLiveStroke(stroke, start, end) {
    if (stroke.raster) {
      stroke.alphaCanvas = stroke.raster.segment(start, end, stroke.radius, stroke.softness, 1, stroke.shape);
    } else {
      this.rasterizeLiveBrushSegment(stroke.alphaCanvas.getContext("2d", {willReadFrequently:true}), start, end, stroke.radius, stroke.softness, stroke.shape);
    }
  }

  brushStrokeRenderRect(canvas, start, end, radius) {
    if (!canvas || !start || !end) return null;
    const padding = Math.ceil(Math.max(0.25, radius) + 2);
    const x = Math.max(0, Math.floor(Math.min(start.x, end.x) - padding));
    const y = Math.max(0, Math.floor(Math.min(start.y, end.y) - padding));
    const right = Math.min(canvas.width, Math.ceil(Math.max(start.x, end.x) + padding));
    const bottom = Math.min(canvas.height, Math.ceil(Math.max(start.y, end.y) + padding));
    if (right <= x || bottom <= y) return null;
    return { x, y, width: right - x, height: bottom - y };
  }

  extendBrushStrokeRenderRect(stroke, canvas, start, end, radius) {
    const next = this.brushStrokeRenderRect(canvas, start, end, radius);
    if (!stroke || !next) return;
    const current = stroke.renderRect;
    if (!current) {
      stroke.renderRect = next;
      return;
    }
    const x = Math.min(current.x, next.x);
    const y = Math.min(current.y, next.y);
    const right = Math.max(current.x + current.width, next.x + next.width);
    const bottom = Math.max(current.y + current.height, next.y + next.height);
    stroke.renderRect = { x, y, width: right - x, height: bottom - y };
  }

  rasterizeLiveBrushSegment(ctx, start, end, radius, softness, shape = "round") {
    if (!ctx || !start || !end || radius <= 0) return;
    if (softness > 0.001) {
      this.rasterizeSoftBrushSegment(ctx, start, end, radius, softness, 1, shape);
      return;
    }
    const square = shape === "square";
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#fff";
    if (Math.hypot(end.x - start.x, end.y - start.y) < 0.001) {
      if (square) ctx.fillRect(end.x - radius, end.y - radius, radius * 2, radius * 2);
      else {
        ctx.beginPath();
        ctx.arc(end.x, end.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.lineWidth = radius * 2;
      ctx.lineCap = square ? "square" : "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    ctx.restore();
  }

  queueBrushStrokeRender(drag) {
    if (!drag?.renderDirty || drag.renderFrame) return;
    drag.renderFrame = requestAnimationFrame(() => {
      drag.renderFrame = 0;
      if (this.drag !== drag) return;
      this.flushBrushStrokeRender(drag);
    });
  }

  flushBrushStrokeRender(drag) {
    if (!drag) return false;
    if (drag.renderFrame) {
      cancelAnimationFrame(drag.renderFrame);
      drag.renderFrame = 0;
    }
    if (!drag.renderDirty || !drag.layer || !drag.brushStroke) return false;
    drag.renderDirty = false;
    const region = this.brushStrokeDocumentRect(drag.layer, drag.brushStroke.renderRect);
    this.renderBrushStroke(drag.layer, drag.brushStroke);
    this.draw(region);
    return true;
  }

  brushStrokeDocumentRect(layer, rect) {
    // Perspective and filtered layers retain the full redraw path. For plain
    // paint, recomposite just the affected document pixels with every layer
    // in its original order, preserving opacity and blend modes.
    if (!rect || this.layerHasDeform(layer) || layer.blur || layer.brushBlur) return null;
    const angle = (layer.rotation || 0) * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const xs = [], ys = [];
    for (const x of [rect.x, rect.x + rect.width]) for (const y of [rect.y, rect.y + rect.height]) {
      const sx = (x - layer.naturalWidth / 2) * (layer.scaleX || 1);
      const sy = (y - layer.naturalHeight / 2) * (layer.scaleY || 1);
      xs.push(layer.cx + sx * cos - sy * sin);
      ys.push(layer.cy + sx * sin + sy * cos);
    }
    const x = Math.max(0, Math.floor(Math.min(...xs)) - 2);
    const y = Math.max(0, Math.floor(Math.min(...ys)) - 2);
    const right = Math.min(this.docW, Math.ceil(Math.max(...xs)) + 2);
    const bottom = Math.min(this.docH, Math.ceil(Math.max(...ys)) + 2);
    return {x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y)};
  }

  queuePaintStrokeDraw(drag) {
    if (!drag) return;
    drag.renderDirty = true;
    if (drag.renderFrame) return;
    drag.renderFrame = requestAnimationFrame(() => {
      drag.renderFrame = 0;
      if (this.drag !== drag || !drag.renderDirty) return;
      drag.renderDirty = false;
      this.draw();
    });
  }

  flushPaintStrokeDraw(drag) {
    if (!drag) return false;
    if (drag.renderFrame) cancelAnimationFrame(drag.renderFrame);
    drag.renderFrame = 0;
    if (!drag.renderDirty) return false;
    drag.renderDirty = false;
    this.draw();
    return true;
  }

  renderBrushStroke(layer, stroke) {
    if (stroke.raster) stroke.alphaCanvas = stroke.raster.source();
    const editCanvas = this.ensureLayerEditCanvas(layer);
    const editCtx = layer.editCtx || editCanvas.getContext("2d");
    const maskCanvas = this.ensureLayerBrushMaskCanvas(layer);
    const maskCtx = layer.brushMaskCtx || maskCanvas.getContext("2d");
    const renderRect = stroke.renderRect || { x: 0, y: 0, width: editCanvas.width, height: editCanvas.height };
    stroke.renderRect = null;
    const { x, y, width, height } = renderRect;
    if (width <= 0 || height <= 0) return false;
    if (stroke.colorCanvas.width !== width) stroke.colorCanvas.width = width;
    if (stroke.colorCanvas.height !== height) stroke.colorCanvas.height = height;
    const colorCtx = stroke.colorCanvas.getContext("2d");
    colorCtx.clearRect(0, 0, width, height);
    colorCtx.globalAlpha = 1;
    colorCtx.globalCompositeOperation = "source-over";
    colorCtx.fillStyle = stroke.color;
    colorCtx.fillRect(0, 0, width, height);
    colorCtx.globalCompositeOperation = "destination-in";
    colorCtx.drawImage(stroke.alphaCanvas, x, y, width, height, 0, 0, width, height);
    // A selected area confines the brush to it, like painting inside a
    // marquee. The clip is computed once per stroke, not per segment.
    if (stroke.clip === undefined) stroke.clip = this.layerSelectionClip(layer);
    if (stroke.clip) colorCtx.drawImage(stroke.clip, x, y, width, height, 0, 0, width, height);
    colorCtx.globalCompositeOperation = "source-over";

    editCtx.clearRect(x, y, width, height);
    editCtx.drawImage(stroke.editBase, x, y, width, height, x, y, width, height);
    editCtx.save();
    editCtx.globalCompositeOperation = "source-over";
    editCtx.globalAlpha = stroke.opacity;
    editCtx.drawImage(stroke.colorCanvas, x, y);
    editCtx.restore();

    maskCtx.clearRect(x, y, width, height);
    maskCtx.drawImage(stroke.maskBase, x, y, width, height, x, y, width, height);
    maskCtx.save();
    maskCtx.globalCompositeOperation = "source-over";
    maskCtx.globalAlpha = stroke.opacity;
    maskCtx.drawImage(stroke.colorCanvas, x, y);
    maskCtx.restore();
    layer.brushColor = stroke.color;
    layer.img = editCanvas;
    layer._perspectiveSourceCache = null;
    return true;
  }

  recordBrushStroke(layer, stroke) {
    if (!Array.isArray(layer?.brushStrokes) || !stroke?.points?.length) return;
    layer.brushStrokes.push({
      points: stroke.points.map((point) => ({ x: point.x, y: point.y })),
      radius: Math.max(0.25, Number(stroke.radius) || 0.25),
      size: clamp(Math.round(Number(stroke.size) || this.brush.size), 2, 300),
      softness: clamp(Number(stroke.softness) || 0, 0, 1),
      opacity: clamp(Number(stroke.opacity ?? 1), 0.01, 1),
      shape: stroke.shape === "square" ? "square" : "round",
    });
    layer.brushSize = clamp(Math.round(Number(stroke.size) || this.brush.size), 2, 300);
  }

  renderStoredBrushLayer(layer) {
    const strokes = layer?.brushStrokes;
    if (!Array.isArray(strokes) || !strokes.length) return false;
    const maskCanvas = this.ensureLayerBrushMaskCanvas(layer);
    const maskCtx = layer.brushMaskCtx || maskCanvas.getContext("2d");
    const size = clamp(Math.round(Number(layer.brushSize) || this.brush.size), 2, 300);
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    for (const stroke of strokes) {
      const points = (stroke.points || []).filter((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y));
      if (!points.length) continue;
      const alphaCanvas = document.createElement("canvas");
      alphaCanvas.width = maskCanvas.width;
      alphaCanvas.height = maskCanvas.height;
      const radius = Math.max(0.25, (Number(stroke.radius) || 0.25) * size / Math.max(1, Number(stroke.size) || size));
      const softness = clamp(Number(stroke.softness) || 0, 0, 1);
      const opacity = clamp(Number(stroke.opacity ?? 1), 0.01, 1);
      const alphaCtx = alphaCanvas.getContext("2d", { willReadFrequently: true });
      if (points.length === 1) {
        this.rasterizeSoftBrushSegment(alphaCtx, points[0], points[0], radius, softness, opacity, stroke.shape);
      } else {
        for (let index = 1; index < points.length; index++) {
          this.rasterizeSoftBrushSegment(alphaCtx, points[index - 1], points[index], radius, softness, opacity, stroke.shape);
        }
      }
      maskCtx.drawImage(alphaCanvas, 0, 0);
    }
    this.recolorBrushLayer(layer, layer.brushColor || this.brush.color, true);
    return true;
  }

  recolorBrushLayer(layer, color, refreshBounds = false) {
    const editCanvas = this.ensureLayerEditCanvas(layer);
    const editCtx = layer.editCtx || editCanvas.getContext("2d");
    const maskCanvas = this.ensureLayerBrushMaskCanvas(layer);
    editCtx.clearRect(0, 0, editCanvas.width, editCanvas.height);
    editCtx.fillStyle = color;
    editCtx.fillRect(0, 0, editCanvas.width, editCanvas.height);
    editCtx.globalCompositeOperation = "destination-in";
    editCtx.drawImage(maskCanvas, 0, 0);
    editCtx.globalCompositeOperation = "source-over";
    layer.brushColor = color;
    layer.img = editCanvas;
    layer._perspectiveSourceCache = null;
    if (refreshBounds) this.refreshDeformedSourceBounds(layer);
    this.draw();
  }

  rasterizeSoftBrushSegment(ctx, start, end, radius, softness, opacity, shape = "round") {
    rasterizeBrushSegment(ctx, start, end, radius, softness, opacity, shape);
  }

  finalizePaintStroke(layer) {
    if (!layer.editCanvas) return;
    const editVersion = (layer.editVersion || 0) + 1;
    layer.editVersion = editVersion;
    layer.img = layer.editCanvas;
    this.publishLayerPreview(layer);
    this.setStatus("Preparing brush stroke");
    layer.uploadPromise = Promise.all([
      this.encodeAndUploadEraserStroke(layer, layer.editCanvas, editVersion),
      this.encodeAndUploadBrushMask(layer, layer.brushMaskCanvas, editVersion),
    ])
      .then(() => {
        this.updateLayerStack();
        this.pushHistory();
        if (this.tool === "brush") this.setStatus(this.brushStatus());
      })
      .catch(() => {});
  }

  async encodeAndUploadBrushMask(layer, canvas, editVersion) {
    if (!canvas) return null;
    await nextFrame();
    if (editVersion !== layer.editVersion) return null;
    const blob = await canvasToBlob(canvas, "image/png");
    if (editVersion !== layer.editVersion) return null;
    const filename = await this.uploadAuxBlob(blob, layer.id, "brush_mask");
    if (editVersion === layer.editVersion) {
      layer.brushMaskSrc = filename;
      layer.savedBrushMask = { canvas, editVersion, src: filename };
    }
    return filename;
  }

  finalizeLayerMaskStroke(layer, successStatus = "Layer mask updated") {
    if (!layer.layerMaskCanvas) return;
    const editVersion = (layer.maskEditVersion || 0) + 1;
    layer.maskEditVersion = editVersion;
    this.setStatus("Preparing layer mask");
    layer.layerMaskUploadPromise = this.encodeAndUploadLayerMask(layer, layer.layerMaskCanvas, editVersion)
      .then(() => {
        if (editVersion !== layer.maskEditVersion) return;
        this.updateLayerStack();
        this.pushHistory();
        this.setStatus(successStatus);
      })
      .catch((err) => {
        console.warn("[RMS Compositor] layer mask upload failed:", err);
      });
  }

  async encodeAndUploadLayerMask(layer, canvas, editVersion) {
    if (!canvas) return null;
    await nextFrame();
    if (editVersion !== layer.maskEditVersion) return null;
    const blob = await canvasToBlob(canvas, "image/png");
    if (editVersion !== layer.maskEditVersion) return null;
    const filename = await this.uploadAuxBlob(blob, layer.id, "layer_mask");
    if (editVersion === layer.maskEditVersion) {
      layer.layerMaskSrc = filename;
      layer.savedLayerMask = { canvas, editVersion, src: filename };
    }
    return filename;
  }

  drawBrushCursor(ctx) {
    const brushKind = (this.drag?.type === "brush" || this.drag?.type === "eraser" || this.drag?.type === "layer-mask")
      ? this.drag.type
      : (this.brushPreviewKind || this.tool);
    const hasCursor = Number.isFinite(this.brushCursor?.x) && Number.isFinite(this.brushCursor?.y);
    if (!["eraser", "brush", "layer-mask"].includes(brushKind) || !hasCursor) return;
    const settings = brushKind === "brush" || brushKind === "layer-mask"
      ? this.brush
      : this.eraserBrushSettings();
    const radius = this.brushCursorRadius(settings);
    const softness = clamp(settings.softness / 100, 0, 1);
    const { hardRadius } = this.brushFalloff(radius, softness);
    const p = this.brushCursor;
    const strokeColor = brushKind === "brush" ? "#78aaff" : brushKind === "layer-mask" ? (this.drag?.paintWhite === false ? "#111111" : "#ffffff") : (this.eraser.mode === "restore" ? "#8cc8ff" : "#ff7878");
    const fillColor = brushKind === "brush" ? this.hexToRgbString(this.brush.color) : brushKind === "layer-mask" ? (this.drag?.paintWhite === false ? "0,0,0" : "255,255,255") : (this.eraser.mode === "restore" ? "140,200,255" : "255,120,120");
    const line = 1.35 / Math.max(this.zoom, 0.001);
    const cross = 11 / Math.max(this.zoom, 0.001);
    const squareBrush = brushKind === "brush" && this.brush.shape === "square";
    ctx.save();
    if (squareBrush) {
      ctx.fillStyle = `rgba(${fillColor},.13)`;
      ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    } else {
      const fill = ctx.createRadialGradient(p.x, p.y, Math.max(0, hardRadius), p.x, p.y, radius);
      addSoftBrushStops(fill, strength => `rgba(${fillColor},${.13 * strength})`);
      ctx.fillStyle = fill;
      ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    }
    ctx.lineWidth = line;
    ctx.strokeStyle = "rgba(0,0,0,.55)";
    if (squareBrush) ctx.strokeRect(p.x - radius - line, p.y - radius - line, (radius + line) * 2, (radius + line) * 2);
    else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius + line, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = strokeColor;
    if (squareBrush) ctx.strokeRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = brushKind === "eraser" ? "rgba(255,200,200,.95)" : "rgba(255,255,255,.95)";
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.moveTo(p.x - cross, p.y);
    ctx.lineTo(p.x + cross, p.y);
    ctx.moveTo(p.x, p.y - cross);
    ctx.lineTo(p.x, p.y + cross);
    ctx.stroke();
    if (softness > 0.01 && hardRadius * Math.max(this.zoom, 0.001) > 1) {
      ctx.setLineDash([4 / Math.max(this.zoom, 0.001), 4 / Math.max(this.zoom, 0.001)]);
      ctx.globalAlpha = .85;
      ctx.strokeStyle = strokeColor;
      if (squareBrush) ctx.strokeRect(p.x - hardRadius, p.y - hardRadius, hardRadius * 2, hardRadius * 2);
      else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, hardRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  perspectiveToLayerLocal(layer, x, y, requireInside = true) {
    const pts = layer.perspective?.points;
    if (!Array.isArray(pts) || pts.length !== 4) return null;
    const invH = this.inverseHomographyFromUnitSquare(pts);
    if (!invH) return null;
    const mappedX = invH[0] * x + invH[3] * y + invH[6];
    const mappedY = invH[1] * x + invH[4] * y + invH[7];
    const mappedZ = invH[2] * x + invH[5] * y + invH[8];
    if (!Number.isFinite(mappedZ) || Math.abs(mappedZ) < 0.00001) return null;
    const u = mappedX / mappedZ;
    const v = mappedY / mappedZ;
    if (requireInside && (u < 0 || v < 0 || u > 1 || v > 1)) return null;
    const sourceBounds = normalizePerspectiveSourceBounds(
      layer.perspective?.sourceBounds,
      layer.naturalWidth,
      layer.naturalHeight,
    );
    return perspectiveUnitToLocal(sourceBounds, u, v);
  }

  toLayerLocal(layer, x, y) {
    const local = this.toLayerLocalUnbounded(layer, x, y);
    if (!local) return null;
    if (local.x < 0 || local.y < 0 || local.x > layer.naturalWidth || local.y > layer.naturalHeight) return null;
    return local;
  }
  toLayerLocalUnbounded(layer, x, y) {
    if (this.layerHasDeform(layer)) return this.perspectiveToLayerLocal(layer, x, y, false);
    const rad = -(layer.rotation || 0) * Math.PI / 180;
    const dx = x - layer.cx;
    const dy = y - layer.cy;
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    const lx = rx / (layer.scaleX || 1) + layer.naturalWidth / 2;
    const ly = ry / (layer.scaleY || 1) + layer.naturalHeight / 2;
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) return null;
    return { x: lx, y: ly };
  }
  toLayerLocalWithinBrush(layer, x, y, radius = 0) {
    const tolerance = Math.max(0, Number(radius) || 0);
    const local = this.toLayerLocalUnbounded(layer, x, y);
    if (!local) return null;
    const clampedX = clamp(local.x, 0, layer.naturalWidth);
    const clampedY = clamp(local.y, 0, layer.naturalHeight);
    if (Math.hypot(local.x - clampedX, local.y - clampedY) > tolerance) return null;
    // Clipping the canvas is enough. Moving the stamp centre onto the edge
    // paints pixels outside the cursor when the pointer is just off the layer.
    return local;
  }

  toLayerLocalForStroke(layer, x, y, radius = 0) {
    const local = this.toLayerLocalUnbounded(layer, x, y);
    if (!local) return null;
    // Preserve the real brush centre until its entire footprint is outside.
    // Past that point no canvas pixel can change, so cap the stored geometry at
    // one radius beyond the layer to avoid unbounded paths and replay cost.
    const extent = Math.max(0, Number(radius) || 0);
    return {
      x: clamp(local.x, -extent, layer.naturalWidth + extent),
      y: clamp(local.y, -extent, layer.naturalHeight + extent),
    };
  }
  layerLocalToCanvas(layer, x, y) {
    if (this.layerHasDeform(layer)) {
      const inverse = this.inverseHomographyFromUnitSquare(layer.perspective.points);
      if (!inverse) return null;
      const forward = this.invertMat3(Array.from(inverse));
      if (!forward) return null;
      const sourceBounds = normalizePerspectiveSourceBounds(
        layer.perspective?.sourceBounds,
        layer.naturalWidth,
        layer.naturalHeight,
      );
      const { u, v } = perspectiveLocalToUnit(sourceBounds, x, y);
      const mappedX = forward[0] * u + forward[3] * v + forward[6];
      const mappedY = forward[1] * u + forward[4] * v + forward[7];
      const mappedZ = forward[2] * u + forward[5] * v + forward[8];
      if (!Number.isFinite(mappedZ) || Math.abs(mappedZ) < 0.00001) return null;
      return { x: mappedX / mappedZ, y: mappedY / mappedZ };
    }
    return this.layerLocalToCanvasAffine(layer, x, y);
  }

  onWheel(event) {
    const point = this.canvasPoint(event);
    // Zoom is viewport navigation, so the empty workspace around the document
    // is a valid anchor just like a point over the document itself.
    event.preventDefault();
    event.stopPropagation();
    const oldZoom = this.zoom;
    const factor = event.deltaY < 0 ? 1.08 : 0.92;
    const nextZoom = clamp(oldZoom * factor, 0.03, 8);
    if (nextZoom === oldZoom) return;
    this.panX += (point.x - this.docW / 2) * (oldZoom - nextZoom);
    this.panY += (point.y - this.docH / 2) * (oldZoom - nextZoom);
    this.zoom = nextZoom;
    this.updateTransform();
    this.drawSelection();
    this.bottomSummary();
  }

  onKey(event) {
    if (this.closed || !this.root.isConnected || event.defaultPrevented || event.isComposing) return;
    const target = event.target;
    // This listener runs in capture phase, before dialogs/menu handlers. Let
    // those controls own Escape, text undo and activation without editing the
    // canvas underneath them.
    if (target?.closest?.("dialog, [role='dialog'], .cs-font-picker")) return;
    if (event.key === "Escape" && this.root.querySelector(".cs-mirror-menu:not([hidden])")) return;
    // The inline textarea owns Enter/Shift+Enter/Escape and regular typing.
    // Returning here also keeps global Undo/Redo from racing a text commit.
    if (target === this.inlineTextEdit?.input) return;
    // Multinode deliberately focuses this hidden textarea while the pointer is
    // over an image viewport so Ctrl/Cmd+C/V can target that image. It is an
    // input transport, not a field the user is typing into, and must not mute
    // the compositor's single-key tool shortcuts (B, A, W, and the rest).
    const isClipboardProxy = target instanceof HTMLTextAreaElement
      && target.classList.contains("ro-clipboard-proxy");
    const editing = !isClipboardProxy && (target instanceof HTMLTextAreaElement
      || target instanceof HTMLSelectElement
      || target?.isContentEditable
      || (target instanceof HTMLInputElement && !["range", "color", "button", "checkbox", "radio"].includes(target.type)));
    if (editing) return;
    if (target instanceof HTMLInputElement && target.type === "range"
      && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
      // Keep native range stepping, but do not let host canvas/gallery key
      // handlers consume the same navigation keys afterwards.
      event.stopPropagation();
      return;
    }
    if ((event.key === "Enter" || event.key === "NumpadEnter") && this.tool === "cropOut") {
      event.preventDefault();
      event.stopPropagation();
      if (this.commitCanvasCrop()) this.setTool("select");
      return;
    }
    if (["Enter", "NumpadEnter", " "].includes(event.key)
      && target?.closest?.("button, [role='button'], input, select")) return;
    if ((event.key === "Enter" || event.key === "NumpadEnter") && !editing && this.tool === "crop" && this.cropRect) {
      event.preventDefault();
      event.stopPropagation();
      this.applyPendingCrop();
      return;
    }
    if ((event.key === "Enter" || event.key === "NumpadEnter") && !editing && this.tool === "deform" && this.layerDeformChanged(this.activeLayer())) {
      event.preventDefault();
      event.stopPropagation();
      this.trackOperation(this.applyActiveDeform());
      return;
    }
    if ((event.key === "Enter" || event.key === "NumpadEnter") && !editing && this.tool === "line" && this.shapeDraft?.type === "line" && this.shapeDraft.points.length >= 2) {
      event.preventDefault();
      event.stopPropagation();
      this.trackOperation(this.finishLineDraft(false));
      this.drawSelection();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (this.eyedropperActive) {
        this.toggleEyedropper();
        return;
      }
      if (this.outputMaskEditMode) {
        this.toggleOutputMaskEdit();
        return;
      }
      if (["frame", "lasso"].includes(this.tool)) {
        this.drag = null;
        this.clearDocumentSelection(true);
        this.setTool("select");
        return;
      }
      if (this.tool === "cropOut" || this.tool === "crop") {
        this.exitCropToSelect();
        return;
      }
      // Outside crop tools, Escape drops the selected area first.
      if (this.hasDocumentSelection()) {
        this.clearDocumentSelection(true);
        this.clearSmartSelection(false);
        return;
      }
      if (this.tool === "line" && this.shapeDraft?.type === "line") {
        this.shapeDraft = null;
        this.shapePreviewPoint = null;
        this.drawSelection();
        this.setStatus("Open line cancelled");
        return;
      }
      if (this.isShapeTool()) {
        if (String(this.drag?.type || "").startsWith("shape-")) this.drag = null;
        this.shapeDraft = null;
        this.shapePreviewPoint = null;
        this.setTool("select");
        if (this.embedded) this.selectLayer(null);
        return;
      }
      if (this.tool === "deform" && this.layerDeformChanged(this.activeLayer())) {
        this.resetActiveDeform();
      }
      if (this.maskEditLayerId) {
        this.maskEditLayerId = null;
        this.brushCursor = null;
        this.updateLayerStack();
        this.updateActiveControls();
        this.drawSelection();
        this.setStatus("Layer mask deselected");
      }
      this.setTool("select");
      if (this.embedded) {
        this.selectLayer(null);
        return;
      }
      this.close();
      return;
    }
    const hasCommandModifier = event.ctrlKey || event.metaKey;
    // event.code identifies the physical key, unlike event.key which follows
    // the active keyboard layout (for example, KeyS becomes "ы" in Russian).
    // Retired editor shortcuts must not reach graph actions behind the editor.
    if ((hasCommandModifier && ["KeyS", "KeyD"].includes(event.code)) || event.key === "Backspace") {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (hasCommandModifier && !event.altKey && event.code === "KeyZ") {
      consumeEditorHistoryShortcut(event, app.extensionManager?.workflow?.activeWorkflow?.changeTracker);
      if (!event.shiftKey) this.undo();
      return;
    }
    if (hasCommandModifier && !event.altKey && !event.shiftKey && event.code === "KeyY") {
      consumeEditorHistoryShortcut(event, app.extensionManager?.workflow?.activeWorkflow?.changeTracker);
      this.redo();
      return;
    }
    if (hasCommandModifier && event.code === "KeyJ") {
      event.preventDefault();
      this.trackOperation(this.duplicateActive());
      return;
    }
    if (
      !editing
      && this.galleryMode === "compose"
      && isMaskInvertShortcut(event)
      && this.isEditingLayerMask(this.activeLayer())
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) this.invertActiveLayerMask();
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyW") {
      event.preventDefault();
      this.setTool("move");
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyA") {
      event.preventDefault();
      this.setTool("select");
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyD") {
      event.preventDefault();
      this.setTool("deform");
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyB") {
      event.preventDefault();
      this.setTool("brush");
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyT") {
      event.preventDefault();
      this.setTool("text");
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyN") {
      event.preventDefault();
      this.trackOperation(this.createEmptyLayer());
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyZ") {
      event.preventDefault();
      this.fit();
      return;
    }
    if (!hasCommandModifier && !event.altKey && event.code === "KeyS") {
      event.preventDefault();
      this.toggleSnap();
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      this.deleteCommand();
    }
  }

  updateTransform() {
    this.canvasWrap.style.transform = `translate(calc(-50% + ${this.panX}px), calc(-50% + ${this.panY}px)) scale(${this.zoom})`;
    // Wheel zoom can happen while a transform drag is still held. Refresh
    // both cached mappings together so the bitmap, hit testing and overlay agree.
    if (this.drag?.pointerView || this.drag?.gpuMovePreview) {
      const view = this.selectionOverlayView();
      this.drag.pointerView = view;
      if (this.drag.gpuMovePreview) this.drag.gpuMovePreview.selectionView = view;
    }
    this.updateInlineTextEditorGeometry();
  }

  fit(resetPan = true) {
    const rect = this.viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    let leftGutter = 0;
    let rightGutter = 0;
    if (this.embedded) {
      const leftPanel = this.toolbar1?.getBoundingClientRect?.();
      const rightPanel = this.toolbar2?.getBoundingClientRect?.();
      if (!this.studio && leftPanel?.width) leftGutter = Math.max(0, leftPanel.right - rect.left + 24);
      if (!this.studio && rightPanel?.width) rightGutter = Math.max(0, rect.right - rightPanel.left + 24);
    }
    // Studio has a separate tools panel, so Fit can use the whole viewport.
    const padding = this.studio ? 0 : 40;
    const safeWidth = Math.max(80, rect.width - leftGutter - rightGutter);
    const scaleX = Math.max(0.03, (safeWidth - padding) / this.docW);
    const scaleY = Math.max(0.03, (rect.height - padding) / this.docH);
    this.zoom = clamp(Math.min(scaleX, scaleY), 0.03, 4);
    if (resetPan) {
      this.panX = (leftGutter - rightGutter) / 2;
      this.panY = 0;
    }
    this.updateTransform();
    // Fit runs on the viewport's ResizeObserver, and the overlay's buffer is
    // the viewport: without this it keeps the size the viewport had when the
    // editor opened.
    this.drawSelection();
    this.bottomSummary();
  }

  serializeShapeLayer(layer) {
    const items = this.shapeItems(layer)
      .filter((shape) => Array.isArray(shape?.points) && shape.points.length >= 2)
      .map((shape) => ({
        type: ["rectangle", "gradient"].includes(shape.type) ? shape.type : "line",
        angle: Number(shape.angle) || 0,
        spread: clamp(Math.round(Number(shape.spread) || 100), 2, 100),
        fade: shape.fade === "color" ? "color" : "transparent",
        color2: shape.color2 || "#000000",
        color: shape.color || "#ffffff",
        renderMode: shape.type === "gradient" ? "fill" : (shape.renderMode === "outline" ? "outline" : "fill"),
        strokeWidth: clamp(Math.round(Number(shape.strokeWidth) || this.brush.size || 1), 1, 600),
        closed: this.shapeIsClosed(shape),
        replacementSrc: shape.replacementSrc || "",
        points: shape.points.map((point) => ({ x: point.x, y: point.y })),
      }));
    if (!items.length) return null;
    // Keep a top-level copy for projects saved by older Composer builds.
    return { ...items[0], items };
  }

  serialize(forOutput = false) {
    // While the frame is being edited the live canvas is intentionally full
    // size. Generation still receives the crop-space document below.
    const outputCrop = forOutput && this.cropOutEditing ? this.canvasCrop : null;
    const offsetX = outputCrop ? -outputCrop.x : 0;
    const offsetY = outputCrop ? -outputCrop.y : 0;
    const savedLayers = this.layers.filter((layer) => layer.src);
    const maskBoundary = this.contextBoundaryEnabled
      ? clamp(this.currentMaskBoundary(), 0, savedLayers.length)
      : 0;
    return {
      version: 1,
      project_id: `rms_ic_${this.node.id || "node"}`,
      doc_w: outputCrop ? outputCrop.w : this.docW,
      doc_h: outputCrop ? outputCrop.h : this.docH,
      background: this.background,
      backgroundEnabled: this.backgroundEnabled,
      uiLang: this.uiLang,
      bgModel: this.bgModel,
      segmentationModel: this.segmentationModel,
      // Paint is a full-canvas image workflow. Its brush pixels must reach
      // the VAE unchanged; the visible white mask belongs only to Compos.
      editorMode: this.galleryMode,
      saveOnlyMask: this.galleryMode === "paint" ? false : !!this.saveOnlyMask,
      saveVisibleMask: this.galleryMode === "paint" ? false : !this.saveOnlyMask,
      manualMaskSrc: this.manualMaskEdited ? this.manualMaskSrc || "" : "",
      manualMaskMode: this.manualMaskEdited ? "additive" : "",
      cropOutputSize: this.cropOutputSize,
      maskBoundary,
      contextBoundaryEnabled: this.contextBoundaryEnabled,
      // Crop metadata makes the applied output reversible. History snapshots
      // also retain whether the editor was showing the full-frame crop UI.
      canvasCrop: this.canvasCrop ? { ...this.canvasCrop } : null,
      canvasCropEditing: !!this.cropOutEditing && !forOutput,
      layers: savedLayers
        .map((layer, index) => ({
          id: layer.id,
          name: layer.name,
          src: layer.src,
          importOrder: Number(layer.importOrder) || index + 1,
          cx: layer.cx + offsetX,
          cy: layer.cy + offsetY,
          scaleX: layer.scaleX,
          scaleY: layer.scaleY,
          rotation: layer.rotation || 0,
          opacity: layer.opacity ?? 1,
          blur: Math.max(0, Number(layer.blur) || 0),
          visible: layer.visible !== false,
          locked: !!layer.locked,
          blendMode: layer.blendMode || "Normal",
          baseSrc: layer.baseSrc || layer.src,
          perspective: layer.perspective ? {
            points: (layer.perspective.points || []).map((p) => ({ x: p.x + offsetX, y: p.y + offsetY })),
            sourceBounds: layer.perspective.sourceBounds ? { ...layer.perspective.sourceBounds } : null,
            committed: layer.perspective.committed === true,
          } : null,
          contentAwareRaster: !!layer.contentAwareRaster,
          isBackground: !!layer.isBackground,
          includeInMask: layer.includeInMask !== false
            && !layer.isBackground
            && (!this.contextBoundaryEnabled || index >= maskBoundary),
          naturalWidth: layer.naturalWidth,
          naturalHeight: layer.naturalHeight,
          textLayer: layer.textLayer || null,
          // Points are local to the shape source canvas. The layer transform
          // carries that canvas into crop space, so they intentionally remain
          // local here.
          shapeLayer: layer.shapeLayer ? this.serializeShapeLayer(layer) : null,
          emptyPaintLayer: !!layer.emptyPaintLayer,
          selectionFill: !!layer.selectionFill,
          brushColor: layer.brushColor || null,
          brushSize: clamp(Math.round(Number(layer.brushSize) || this.brush.size), 2, 300),
          brushBlur: Math.max(0, Number(layer.brushBlur) || 0),
          brushOpacity: clamp(Number(layer.brushOpacity ?? 1), 0, 1),
          brushStrokes: Array.isArray(layer.brushStrokes)
            ? layer.brushStrokes.map((stroke) => ({
              points: (stroke.points || []).map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 })),
              radius: Math.max(0.25, Number(stroke.radius) || 0.25),
              size: clamp(Math.round(Number(stroke.size) || this.brush.size), 2, 300),
              softness: clamp(Number(stroke.softness) || 0, 0, 1),
              opacity: clamp(Number(stroke.opacity ?? 1), 0.01, 1),
              shape: stroke.shape === "square" ? "square" : "round",
            }))
            : null,
          shapeMaskSrc: layer.shapeMaskSrc || null,
          brushMaskSrc: layer.brushMaskSrc || null,
          hasLayerMask: this.layerHasMask(layer),
          layerMaskSrc: layer.layerMaskSrc || null,
        })),
    };
  }

  startRestore(projectJson) {
    this.saveBtn.disabled = true;
    this.setStatus("Restoring session");
    this.restorePromise = Promise.resolve(this.restore(projectJson))
      .finally(() => {
        this.restorePromise = null;
        if (this.closed) return;
        if (!this.saving) this.saveBtn.disabled = false;
        this.updateActiveControls();
      });
  }

  async restore(projectJson) {
    if (this.closed) return false;
    if (!projectJson || projectJson === "{}") {
      this.updateMaskOnlyButton();
      this.pushHistory();
      this.setStatus("Ready");
      return true;
    }
    try {
      const meta = typeof projectJson === "string" ? JSON.parse(projectJson) : projectJson;
      const missingAssets = [];
      const assetLoads = new Map();
      const loadAsset = (filename) => {
        if (!assetLoads.has(filename)) {
          const pending = loadImage(viewUrl(filename));
          // Loads start together; the existing per-asset handlers below report
          // failures and keep saved references intact when each is consumed.
          pending.catch(() => {});
          assetLoads.set(filename, pending);
        }
        return assetLoads.get(filename);
      };
      if (meta.manualMaskMode === "additive" && meta.manualMaskSrc) loadAsset(meta.manualMaskSrc);
      for (const saved of meta.layers || []) {
        if (!saved.src) continue;
        for (const filename of [saved.src, saved.baseSrc, saved.brushMaskSrc, saved.layerMaskSrc]) {
          if (filename) loadAsset(filename);
        }
        for (const shape of saved.shapeLayer?.items?.length ? saved.shapeLayer.items : [saved.shapeLayer]) {
          if (shape?.replacementSrc) loadAsset(shape.replacementSrc);
        }
      }
      const savedMaskBoundary = Number.isFinite(Number(meta.maskBoundary)) ? Number(meta.maskBoundary) : 0;
      this.uiLang = meta.uiLang === "ru" ? "ru" : "en";
      this.bgModel = String(meta.bgModel || this.bgModel || "");
      this.segmentationModel = nativeSamName(meta.segmentationModel || this.segmentationModel);
      this.applyLanguage();
      if (this.bgModelSelect) this.bgModelSelect.value = this.bgModel;
      if (this.smartModelSelect) this.smartModelSelect.value = this.segmentationModel;
      this.docW = Number(meta.doc_w || 1024);
      this.docH = Number(meta.doc_h || 1024);
      const restoredBackground = typeof meta.background === "string" ? meta.background : "";
      this.background = this.embedded
        ? (!restoredBackground || restoredBackground.toLowerCase() === "#242523"
          ? EMBEDDED_DEFAULT_BACKGROUND
          : restoredBackground)
        : (restoredBackground || "#000000");
      this.backgroundEnabled = this.embedded ? true : (meta.backgroundEnabled !== false);
      this.saveOnlyMask = !!meta.saveOnlyMask;
      this.saveVisibleMask = !this.saveOnlyMask;
      this.outputMaskEditMode = false;
      this.outputMaskCanvas = null;
      this.outputMaskImg = null;
      this.contextMaskBaseCanvas = null;
      this.contextMaskBaseSignature = "";
      this.manualMaskSrc = meta.manualMaskMode === "additive" ? String(meta.manualMaskSrc || "").trim() : "";
      this.manualMaskEdited = !!this.manualMaskSrc;
      this.manualMaskDirty = false;
      this.outputMaskUploadPromise = null;
      if (this.manualMaskSrc) {
        try {
          this.outputMaskImg = await loadAsset(this.manualMaskSrc);
        } catch (err) {
          console.warn("[RMS Compositor] output mask restore skipped:", err);
          // A transient download failure must not remove the mask from the
          // project on the next autosave. Keep its reference for retry/backend
          // validation, just as we do for unavailable layer images and masks.
          missingAssets.push(this.manualMaskSrc);
        }
      }
      if (this.closed) return;
      this.cropOutputSize = CROP_OUTPUT_SIZE_OPTIONS.includes(String(meta.cropOutputSize || ""))
        ? String(meta.cropOutputSize)
        : "original";
      if (this.cropOutputSelect) this.cropOutputSelect.value = this.cropOutputSize;
      const savedCrop = meta.canvasCrop;
      this.canvasCrop = this.embedded
        && savedCrop
        && Number.isFinite(Number(savedCrop.originalDocW))
        && Number.isFinite(Number(savedCrop.originalDocH))
        && Number.isFinite(Number(savedCrop.x))
        && Number.isFinite(Number(savedCrop.y))
        ? {
          originalDocW: clamp(Math.round(Number(savedCrop.originalDocW)), 16, 8192),
          originalDocH: clamp(Math.round(Number(savedCrop.originalDocH)), 16, 8192),
          x: Math.round(Number(savedCrop.x)),
          y: Math.round(Number(savedCrop.y)),
          w: Math.max(1, Math.round(Number(savedCrop.w) || this.docW)),
          h: Math.max(1, Math.round(Number(savedCrop.h) || this.docH)),
        }
        : null;
      this.cropOutEditing = !!this.canvasCrop && !!meta.canvasCropEditing;
      this.setCropOutRect(this.cropOutEditing ? this.canvasCrop : null);
      this.updateCropOutControls();
      this.bgInput.value = this.background;
      this.bgToggle.classList.toggle("is-active", this.backgroundEnabled);
      this.updateMaskOnlyButton();
      this.setCanvasSize(this.docW, this.docH, false);
      this.releaseObjectUrls();
      this.layers = [];
      this.maskBoundary = 0;
      for (const saved of meta.layers || []) {
        if (!saved.src) continue;
        const baseSrc = saved.baseSrc || saved.src;
        let img = null;
        let baseImg = null;
        let missingImage = false;
        try {
          img = await loadAsset(saved.src);
        } catch (err) {
          missingImage = true;
          missingAssets.push(saved.src);
          console.warn("[RMS Compositor] layer restore skipped image load:", saved.src, err);
        }
        if (this.closed) return;
        if (img) {
          if (baseSrc === saved.src) {
            baseImg = img;
          } else {
            try {
              baseImg = await loadAsset(baseSrc);
            } catch (err) {
              baseImg = img;
              missingAssets.push(baseSrc);
              console.warn("[RMS Compositor] base image restore fallback:", baseSrc, err);
            }
          }
        }
        if (this.closed) return;
        let brushMaskImg = null;
        if (saved.brushMaskSrc) {
          try {
            brushMaskImg = await loadAsset(saved.brushMaskSrc);
          } catch (err) {
            missingAssets.push(saved.brushMaskSrc);
            console.warn("[RMS Compositor] brush mask restore skipped:", err);
          }
        }
        if (this.closed) return;
        let layerMaskImg = null;
        if (saved.layerMaskSrc) {
          try {
            layerMaskImg = await loadAsset(saved.layerMaskSrc);
          } catch (err) {
            missingAssets.push(saved.layerMaskSrc);
            console.warn("[RMS Compositor] layer mask restore skipped:", err);
          }
        }
        if (this.closed) return;
        const savedShapeItems = Array.isArray(saved.shapeLayer?.items) && saved.shapeLayer.items.length
          ? saved.shapeLayer.items
          : (saved.shapeLayer ? [saved.shapeLayer] : []);
        const restoredShapeItems = [];
        for (const savedShape of savedShapeItems) {
          if (!Array.isArray(savedShape?.points) || savedShape.points.length < 2) continue;
          let replacementImg = null;
          if (savedShape.replacementSrc) {
            try { replacementImg = await loadAsset(savedShape.replacementSrc); }
            catch (err) { missingAssets.push(savedShape.replacementSrc); console.warn("[RMS Compositor] shape replacement restore skipped:", err); }
          }
          if (this.closed) return;
          restoredShapeItems.push({
            type: ["rectangle", "gradient"].includes(savedShape.type) ? savedShape.type : "line",
            angle: this.snapGradientAngle(savedShape.angle),
            spread: clamp(Math.round(Number(savedShape.spread) || 100), 2, 100),
            fade: savedShape.fade === "color" ? "color" : "transparent",
            color2: savedShape.color2 || "#000000",
            color: savedShape.color || "#ffffff",
            renderMode: savedShape.type === "gradient" ? "fill" : (savedShape.renderMode === "outline" ? "outline" : "fill"),
            strokeWidth: clamp(Math.round(Number(savedShape.strokeWidth) || this.brush.size || 1), 1, 600),
            closed: ["rectangle", "gradient"].includes(savedShape.type) ? true : savedShape.closed !== false,
            replacementSrc: savedShape.replacementSrc || "",
            replacementImg,
            points: savedShape.points.map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 })),
          });
        }
        const restoredShapeLayer = restoredShapeItems.length
          ? { ...restoredShapeItems[0], items: restoredShapeItems }
          : null;
        const index = this.layers.length;
        this.layers.push({
          ...saved,
          img,
          imageSrc: viewUrl(saved.src),
          baseSrc,
          perspective: saved.perspective?.points ? {
            points: saved.perspective.points.map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 })).slice(0, 4),
            sourceBounds: saved.perspective.sourceBounds
              ? normalizePerspectiveSourceBounds(saved.perspective.sourceBounds, saved.naturalWidth, saved.naturalHeight)
              : null,
            committed: saved.perspective.committed === true,
          } : null,
          baseImg,
          baseCanvas: null,
          editCanvas: null,
          editCtx: null,
          imageObjectUrl: null,
          naturalWidth: saved.naturalWidth || img?.naturalWidth || img?.width || 1,
          naturalHeight: saved.naturalHeight || img?.naturalHeight || img?.height || 1,
          textLayer: saved.textLayer || null,
          shapeLayer: restoredShapeLayer,
          emptyPaintLayer: !!saved.emptyPaintLayer,
          selectionFill: !!saved.selectionFill,
          brushColor: saved.brushColor || null,
          brushSize: clamp(Math.round(Number(saved.brushSize) || this.brush.size), 2, 300),
          brushBlur: Math.max(0, Number(saved.brushBlur) || 0),
          brushOpacity: clamp(Number(saved.brushOpacity ?? 1), 0, 1),
          brushStrokes: Array.isArray(saved.brushStrokes)
            ? saved.brushStrokes.map((stroke) => ({
              points: (stroke.points || []).map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 })),
              radius: Math.max(0.25, Number(stroke.radius) || 0.25),
              size: clamp(Math.round(Number(stroke.size) || this.brush.size), 2, 300),
              softness: clamp(Number(stroke.softness) || 0, 0, 1),
              opacity: clamp(Number(stroke.opacity ?? 1), 0.01, 1),
              shape: stroke.shape === "square" ? "square" : "round",
            }))
            : null,
          shapeMaskSrc: saved.shapeMaskSrc || null,
          shapeMaskCanvas: null,
          shapeMaskCtx: null,
          brushMaskSrc: saved.brushMaskSrc || null,
          brushMaskImg,
          brushMaskCanvas: null,
          brushMaskCtx: null,
          hasLayerMask: !!(saved.hasLayerMask || saved.layerMaskSrc),
          layerMaskSrc: saved.layerMaskSrc || null,
          layerMaskImg,
          layerMaskCanvas: null,
          layerMaskCtx: null,
          missingImage,
          opacity: saved.opacity ?? 1,
          blur: Math.max(0, Number(saved.blur) || 0),
          visible: saved.visible !== false,
          importOrder: Number(saved.importOrder) || index + 1,
          blendMode: saved.blendMode || "Normal",
          isBackground: saved.isBackground ?? (index === 0),
          includeInMask: saved.includeInMask !== false && !(saved.isBackground ?? (index === 0)),
        });
      }
      this.maskBoundary = this.contextBoundaryEnabled
        ? clamp(Math.round(savedMaskBoundary), 0, this.layers.length)
        : 0;
      this.activeId = this.embedded ? null : (this.layers.length ? this.layers[this.layers.length - 1].id : null);
      if (this.embedded) {
        this.selectedLayerIds.clear();
        this.maskEditLayerId = null;
      }
      this.updateLayerStack();
      this.draw();
      this.pushHistory();
      if (missingAssets.length) {
        this.setStatus(`Restore failed: ${[...new Set(missingAssets)].join(", ")}`);
        this.opts?.onError?.(this.localizedStatus(this.status));
      } else if (!this.embedded && this.canvasCrop && this.cropOutEditing) {
        this.setTool("cropOut");
        this.setStatus("Crop Out editor restored");
      } else if (!this.embedded && this.canvasCrop) {
        this.setTool("select");
        this.setStatus("Crop Out output restored");
      } else {
        this.setStatus("Session restored");
      }
      return true;
    } catch (err) {
      if (this.closed) return;
      this.setStatus(`Restore failed: ${err.message}`);
      this.opts?.onError?.(this.localizedStatus(this.status));
      this.draw();
      // Do not replace the saved project with a partial/empty failed restore.
      return false;
    }
  }

  snapshot() {
    return JSON.stringify(this.serialize());
  }

  pushHistory() {
    if (this.closed || this.isRestoring) return;
    if (this.layers.length && this.layers.some((layer) => !layer.src)) return;
    const snap = this.snapshot();
    if (this.history[this.historyIndex] === snap) return;
    this.history = this.history.slice(0, this.historyIndex + 1);
    this.history.push(snap);
    // Bound the stack: every entry is a full serialized project, and it used to
    // grow for the whole session.
    if (this.history.length > MAX_HISTORY_ENTRIES) {
      const dropped = this.history.length - MAX_HISTORY_ENTRIES;
      this.history = this.history.slice(dropped);
      if (this.historyFloorIndex >= 0) this.historyFloorIndex = Math.max(0, this.historyFloorIndex - dropped);
    }
    this.historyIndex = this.history.length - 1;
    if (this.layers.length && this.historyFloorIndex < 0) this.historyFloorIndex = this.historyIndex;
    this.updateHistoryButtons();
    this.commitState();
  }

  commitState() {
    if (this.closed || this.isRestoring || this.saving) return;
    clearTimeout(this.stateCommitTimer);
    this.stateCommitTimer = setTimeout(() => {
      this.stateCommitTimer = null;
      if (this.closed || this.isRestoring || this.saving) return;
      try {
        const json = JSON.stringify(this.serialize());
        this.onSave(json, null, { autoSave: true });
      } catch (err) {
        console.warn("[RMS Compositor] state commit failed:", err);
      }
    }, 120);
  }

  updateHistoryButtons() {
    const floor = Math.max(0, this.historyFloorIndex);
    this.undoBtn.disabled = this.historyIndex <= floor;
    this.redoBtn.disabled = this.historyIndex >= this.history.length - 1;
  }

  async applySnapshot(snap) {
    this.isRestoring = true;
    try {
      if (await this.restore(snap) === false) return false;
    } finally {
      this.isRestoring = false;
    }
    // Restoring history suppresses pushHistory, including its autosave. Persist
    // the restored document without adding an entry or discarding the redo branch.
    this.commitState();
  }

  navigateHistory(direction) {
    if (this.closed || this.saving) return Promise.resolve();
    // Image decoding is asynchronous. Queue navigation so a slow older restore
    // cannot overwrite a newer Undo/Redo, or mix layers from two snapshots.
    const operation = (this.historyNavigation || Promise.resolve()).then(async () => {
      if (this.closed) return;
      if (this.restorePromise) await this.restorePromise;
      if (this.selectionFillPromise) await this.selectionFillPromise;
      await this.flushLayerCommits();
      if (this.closed) return;
      const next = this.historyIndex + direction;
      if (next < Math.max(0, this.historyFloorIndex) || next >= this.history.length) return;
      if (await this.applySnapshot(this.history[next]) === false) return;
      if (this.closed) return;
      this.historyIndex = next;
      this.updateHistoryButtons();
    });
    // Event handlers intentionally do not await navigation. Handle failure here
    // and keep the queue usable for the next action.
    const navigation = operation.catch((error) => {
      if (!this.closed) this.setStatus(`Restore failed: ${error.message}`);
    }).finally(() => {
      if (this.historyNavigation === navigation) this.historyNavigation = null;
    });
    this.historyNavigation = navigation;
    return navigation;
  }

  async undo() {
    return this.navigateHistory(-1);
  }

  async redo() {
    return this.navigateHistory(1);
  }

  trackOperation(operation) {
    const tracked = Promise.resolve(operation)
      .catch((err) => {
        this.pendingOperationError = err;
        throw err;
      })
      .finally(() => {
        this.pendingOperations.delete(tracked);
      });
    this.pendingOperations.add(tracked);
    tracked.catch(() => {});
    return tracked;
  }

  /** Defer this layer's upload + history entry until the gesture settles. */
  scheduleLayerCommit(layer) {
    this.layerCommits.schedule(layer);
  }

  commitLayerUpload(layer) {
    return this.queueShapeLayerUpload(layer).then(() => this.pushHistory()).catch(() => {});
  }

  /**
   * Run every deferred commit now. Called before anything that must observe a
   * settled state: saving, and undo/redo — so a drag that has not landed yet
   * becomes a real history step the user can then step back over.
   */
  flushLayerCommits() {
    return this.layerCommits.flush();
  }

  cancelLayerCommits() {
    this.layerCommits.cancel();
  }

  async waitPendingOperations() {
    if (this.pendingOperations.size) {
      await Promise.allSettled([...this.pendingOperations]);
    }
    if (this.pendingOperationError) {
      const err = this.pendingOperationError;
      this.pendingOperationError = null;
      throw err;
    }
  }

  async retryFailedUploads() {
    const retriedErrors = new Set();
    for (const layer of this.layers) {
      const failed = new Set();
      await Promise.all(["uploadPromise", "baseUploadPromise", "layerMaskUploadPromise"].map(async (key) => {
        const pending = layer[key];
        try { await pending; }
        catch (error) {
          if (layer[key] === pending) { failed.add(key); retriedErrors.add(error); }
        }
      }));
      if (failed.has("uploadPromise") || failed.has("baseUploadPromise") || layer.uploadError) {
        if (layer.shapeLayer) {
          await this.queueShapeLayerUpload(layer);
        } else {
          if (failed.has("baseUploadPromise") && layer.baseDataURL) {
            layer.baseUploadPromise = this.uploadAuxBlob(await (await fetch(layer.baseDataURL)).blob(), layer.id, "base")
              .then((filename) => { layer.baseSrc = filename; return filename; });
            await layer.baseUploadPromise;
          }
          const dataURL = this.layerCurrentDataURL(layer);
          if (!dataURL) throw new Error(`Layer ${layer.name || "Layer"} has no image to retry`);
          layer.uploadPromise = this.uploadLayer(layer, dataURL, { setBaseSrc: !layer.baseSrc });
          await layer.uploadPromise;
          if (failed.has("baseUploadPromise") && !layer.baseDataURL) layer.baseUploadPromise = layer.uploadPromise;
        }
      }
      if (failed.has("layerMaskUploadPromise")) {
        if (!layer.layerMaskCanvas) throw new Error(`Layer ${layer.name || "Layer"} has no mask to retry`);
        layer.layerMaskUploadPromise = canvasToBlob(layer.layerMaskCanvas, "image/png")
          .then(blob => this.uploadAuxBlob(blob, layer.id, "layer_mask"))
          .then(filename => { layer.layerMaskSrc = filename; return filename; });
        await layer.layerMaskUploadPromise;
      }
    }
    try { await this.outputMaskUploadPromise; }
    catch (error) {
      if (!this.outputMaskCanvas || !this.manualMaskDirty) throw error;
      this.finalizeOutputMaskStroke();
      await this.outputMaskUploadPromise;
      retriedErrors.add(error);
    }
    if (retriedErrors.has(this.pendingOperationError)) this.pendingOperationError = null;
  }

  async flushUploads() {
    const uploads = [];
    if (this.outputMaskUploadPromise) uploads.push(this.outputMaskUploadPromise);
    for (const layer of this.layers) {
      if (layer.uploadPromise) uploads.push(layer.uploadPromise);
      if (layer.baseUploadPromise) uploads.push(layer.baseUploadPromise);
      if (layer.layerMaskUploadPromise) uploads.push(layer.layerMaskUploadPromise);
    }
    await Promise.all([...new Set(uploads)]);
    const failed = this.layers.find((layer) => layer.uploadError);
    if (failed) throw failed.uploadError || new Error(`Upload failed for ${failed.name || "layer"}`);
  }

  async prepareLayersForSave() {
    if (this.historyNavigation) await this.historyNavigation;
    if (this.inlineTextEdit) await this.finishInlineTextEdit(true);
    if (this.drag) this.pointerUp();
    await nextFrame();
    // A slider released moments before Save can still hold a deferred commit.
    await this.flushLayerCommits();
    await this.waitPendingOperations();
    await this.flushUploads();

    const uploads = [];
    for (const layer of this.layers) {
      if (layer?.shapeLayer && this.shapeItems(layer).some((shape) => Array.isArray(shape?.points) && shape.points.length >= 2)) {
        const saved = layer.savedShapeRaster;
        // Skip only geometry whose image AND mask uploads have completed.
        if (!saved || saved.signature !== this.shapeRasterSignature(layer)
          || saved.uploadVersion !== layer.uploadVersion || saved.src !== layer.src || saved.maskSrc !== layer.shapeMaskSrc) {
          const dataURL = this.renderShapeLayer(layer);
          if (!dataURL) throw new Error(`Shape layer ${layer.name || "Layer"} could not be rendered`);
          layer.baseDataURL = dataURL;
          uploads.push(this.queueShapeLayerUpload(layer));
        }
      } else if (!layer.src) {
        const dataURL = this.layerCurrentDataURL(layer);
        if (!dataURL) throw new Error(`Layer ${layer.name || "Layer"} has no saved image`);
        layer.uploadPromise = this.uploadLayer(layer, dataURL, { setBaseSrc: !layer.baseSrc });
        if (!layer.baseSrc) layer.baseUploadPromise = layer.uploadPromise;
        uploads.push(layer.uploadPromise);
      }

      if (layer.brushMaskCanvas && (!layer.brushMaskSrc || layer.savedBrushMask?.canvas !== layer.brushMaskCanvas
        || layer.savedBrushMask.editVersion !== layer.editVersion || layer.savedBrushMask.src !== layer.brushMaskSrc)) {
        const maskCanvas = layer.brushMaskCanvas;
        const editVersion = layer.editVersion;
        const maskPromise = canvasToBlob(maskCanvas, "image/png")
          .then((blob) => this.uploadAuxBlob(blob, layer.id, "brush_mask"))
          .then((filename) => {
            layer.brushMaskSrc = filename;
            layer.savedBrushMask = { canvas: maskCanvas, editVersion, src: filename };
            return filename;
          });
        uploads.push(maskPromise);
      }
      if (layer.layerMaskCanvas && (!layer.layerMaskSrc || layer.savedLayerMask?.canvas !== layer.layerMaskCanvas
        || layer.savedLayerMask.editVersion !== layer.maskEditVersion || layer.savedLayerMask.src !== layer.layerMaskSrc)) {
        const layerMaskCanvas = layer.layerMaskCanvas;
        const editVersion = layer.maskEditVersion;
        const layerMaskPromise = canvasToBlob(layerMaskCanvas, "image/png")
          .then((blob) => this.uploadAuxBlob(blob, layer.id, "layer_mask"))
          .then((filename) => {
            layer.layerMaskSrc = filename;
            layer.savedLayerMask = { canvas: layerMaskCanvas, editVersion, src: filename };
            return filename;
          });
        layer.layerMaskUploadPromise = layerMaskPromise;
        uploads.push(layerMaskPromise);
      }
    }

    if (uploads.length) await Promise.all([...new Set(uploads)]);
    await this.flushUploads();

    const missing = this.layers.find((layer) => !layer.src);
    if (missing) throw new Error(`Layer ${missing.name || "Layer"} was not uploaded`);
  }

  async saveAndClose() {
    if (this.saving) return false;
    this.saving = true;
    this.saveBtn.disabled = true;
    try {
      if (this.restorePromise) {
        this.setStatus("Finishing restore");
        await this.restorePromise;
      }
      this.setStatus("Saving");
      if (this.saveFailed) await this.retryFailedUploads();
      await this.prepareLayersForSave();
      const meta = this.serialize(true);
      if (this.layers.length && !meta.layers.length) {
        throw new Error("No saved layers found");
      }
      const preview = meta.layers.length ? await renderCompositorNodePreview(meta, this.layers) : null;
      if (this.closed) return false;
      const json = JSON.stringify(meta);
      await this.onSave(json, preview);
      this.saveFailed = false;
      if (this.embedded) {
        this.setStatus("Saved");
        this.saveBtn.disabled = false;
        this.saving = false;
      } else {
        this.close();
      }
      return true;
    } catch (err) {
      this.saveFailed = true;
      this.setStatus(`Save failed: ${err.message}`);
      this.opts?.onError?.(this.localizedStatus(this.status));
      this.saveBtn.disabled = false;
      this.saving = false;
      return false;
    }
  }

  close() {
    this.studio?.dockResizeObserver?.disconnect();
    this.studio?.fontPicker?.close();
    this.studio?.closeMirrorMenu?.();
    for (const group of this.studio?.toolGroups || []) group.close();
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.selectionAntsTimer);
    this.layerGestureCleanup?.();
    this.discardInlineTextEdit();
    this.lifecycleVersion += 1;
    this.dropAbortController?.abort();
    clearTimeout(this.stateCommitTimer);
    this.stateCommitTimer = null;
    clearTimeout(this.brushPreviewTimer);
    this.brushPreviewTimer = null;
    if (this.selectionDrawFrame) cancelAnimationFrame(this.selectionDrawFrame);
    this.selectionDrawFrame = 0;
    if (this.drag?.renderFrame) cancelAnimationFrame(this.drag.renderFrame);
    this.releaseGpuMovePreview(this.drag);
    // Save already flushed these; anything still pending belongs to a discarded
    // edit and must not fire against a torn-down editor.
    this.cancelLayerCommits();
    if (this.keyHandler) window.removeEventListener("keydown", this.keyHandler, { capture: true });
    if (this.windowPointerMoveHandler) window.removeEventListener("pointermove", this.windowPointerMoveHandler);
    if (this.windowPointerUpHandler) window.removeEventListener("pointerup", this.windowPointerUpHandler);
    if (this.rawBrushPointerHandler) window.removeEventListener("pointerrawupdate", this.rawBrushPointerHandler);
    if (this.selectionPointerCancel) window.removeEventListener("pointercancel", this.selectionPointerCancel);
    if (this.pointerLockChangeHandler) document.removeEventListener("pointerlockchange", this.pointerLockChangeHandler);
    if (document.pointerLockElement === this.selCanvas) document.exitPointerLock?.();
    if (this.resizeObserver) this.resizeObserver.disconnect();
    this.releaseObjectUrls();
    this.root.remove();
    this.maskPreviewCache.clear();
    this.liveBrushRaster?.dispose();
    this.liveMaskRaster?.dispose();
    this.emptyPaintBase = null;
    this.layerPreviews = null;
    if (this.maskedLayerCanvas) this.maskedLayerCanvas.width = this.maskedLayerCanvas.height = 1;
    // Release display backing stores even if a pending callback temporarily
    // retains this closed editor. Layer/source rasters may still be uploading;
    // only editor-owned rendering surfaces are cleared here.
    for (const canvas of [this.canvas, this.selCanvas, this.transformPreviewCanvas, this.transformUpperCanvas,
      this.contextMaskSceneCanvas,this.contextMaskBaseCanvas,this.contextMaskPreviewCanvas,
      this.contextMaskRegularPaintCanvas,this.outputMaskSourceCanvas]) {
      if (canvas) canvas.width = canvas.height = 1;
    }
    this.layerById?.clear(); this.layerRowById?.clear();
    const renderer = this.perspectiveRenderer;
    if (renderer) {
      const { gl, texture, positionBuffer, program, canvas } = renderer;
      gl.useProgram(null);
      gl.deleteTexture(texture);
      gl.deleteBuffer(positionBuffer);
      gl.deleteProgram(program);
      canvas.width = canvas.height = 1;
      this.perspectiveRenderer = null;
    }
    if (this.node && "_rmsImageCompositor" in this.node) this.node._rmsImageCompositor = null;
    try { this.node && this.node.setDirtyCanvas && this.node.setDirtyCanvas(true, true); } catch {}
  }

  async serializeNow() {
    if (this.restorePromise) await this.restorePromise;
    await this.prepareLayersForSave();
    const meta = this.serialize(true);
    return JSON.stringify(meta);
  }

  releaseObjectUrls() {
    for (const layer of this.layers || []) {
      if (!layer.imageObjectUrl) continue;
      URL.revokeObjectURL(layer.imageObjectUrl);
      layer.imageObjectUrl = null;
    }
  }

  setStatus(text) {
    this.status = text;
    this.bottomSummary();
  }

  localizedStatus(text) {
    const source = String(text || "Ready");
    if (this.uiLang !== "ru") return source;
    if (COMPOSITOR_STATUS_RU[source]) return COMPOSITOR_STATUS_RU[source];
    const prefixes = [
      ["Replace failed:", "Ошибка замены:"],
      ["Text upload failed:", "Ошибка загрузки текста:"],
      ["Layer upload failed:", "Ошибка загрузки слоя:"],
      ["Upload failed:", "Ошибка загрузки:"],
      ["Remove BG failed:", "Ошибка удаления фона:"],
      ["Crop upload failed:", "Ошибка сохранения кадрирования:"],
      ["Restore failed:", "Ошибка восстановления:"],
      ["Save failed:", "Ошибка сохранения:"],
      ["SAM model list failed:", "Ошибка списка моделей SAM:"],
      ["SAM segmentation failed:", "Ошибка сегментации SAM:"],
      ["SAM layer upload failed:", "Ошибка сохранения слоя SAM:"],
    ];
    for (const [english, russian] of prefixes) {
      if (source.startsWith(english)) return source.replace(english, russian);
    }
    return source;
  }

  bottomSummary() {
    this.bottom.textContent = `${this.localizedStatus(this.status)} · ${this.docW}x${this.docH} · ${this.layers.length} ${this.t("layerWord")} · ${Math.round(this.zoom * 100)}%`;
  }
}

/* ===== RMS Multinode bridge =====
 * Mounts the compositor editor inside a caller-provided DOM container so
 * Multinode can embed it in its right pane without forking the editor code.
 */
(function installCompositorBridge() {
  const bridge = (window.Multinode_Bridge_Internal = window.Multinode_Bridge_Internal || {});
  bridge.openCompositor = function openCompositor(container, projectJson, onSave, opts = {}) {
    if (!container) throw new Error("openCompositor: container is required");
    const fakeNode = {
      id: opts.nodeId || `multinode_${Math.random().toString(36).slice(2, 8)}`,
      setDirtyCanvas() {},
      properties: {},
    };
    const editor = new RMSImageCompositorEditor(
      fakeNode,
      typeof projectJson === "string" ? projectJson : "{}",
      (json, preview, meta) => onSave?.(json, preview, meta),
      {
        container,
        startTool: opts.startTool || null,
        editorMode: opts.editorMode || opts.mode || "compose",
        onImageAdded: opts.onImageAdded,
        onImportPreview: opts.onImportPreview,
        onLayersChanged: opts.onLayersChanged,
        onError: opts.onError,
        layoutFullscreen: opts.layoutFullscreen,
        onLayoutToggle: opts.onLayoutToggle,
        settingsExpanded: opts.settingsExpanded,
        onSettingsExpandedChange: opts.onSettingsExpandedChange,
      },
    );
    if (opts.editorMode === "paint") {
      // Paint stays canvas-first: hide its picker and object-isolation tools.
      // Explicit viewport drag/drop is still supported as a direct layer import.
      [
        editor.addBtn,
        editor.removeBgBtn,
        editor.bgModelLabel,
        editor.bgModelSelect,
        editor.smartSelectTool,
        editor.smartBgRow,
        editor.smartControls,
        editor.smartModelLabel,
        editor.smartModelSelect,
      ].forEach((element) => {
        if (element) element.style.setProperty("display", "none", "important");
      });
      try { editor.fileInput?.remove(); } catch {}
    }
    // In embedded mode the picker should add ONE image at a time, so the side-panel
    // button has predictable semantics (one click = one layer).
    try {
      if (editor.fileInput) { editor.fileInput.removeAttribute("multiple"); }
    } catch {}
    let addingImage = false;
    return {
      editor,
      serializeNow: () => editor.serializeNow(),
      async save() {
        if (!await editor.saveAndClose()) throw new Error(editor.status || "Editor save did not complete");
      },
      resizeCanvas: (w, h, offsetX, offsetY) => editor.resizeCanvasAnchored(w, h, offsetX, offsetY),
      addImage() {
        if (addingImage) return;        // re-entrancy guard against double-clicks
        addingImage = true;
        try { editor.fileInput && editor.fileInput.click(); }
        catch (e) { console.warn("[RMS Bridge] addImage:", e); }
        // The picker is modal; releasing on the next tick is enough.
        setTimeout(() => { addingImage = false; }, 250);
      },
      addImageFile(file, options) { return editor.addImageFile(file, options); },
      addImageFileAsContext(file) { return editor.addImageFileAsContext(file); },
      clearAll() { try { editor.clearCanvas && editor.clearCanvas(); } catch (e) { console.warn("[RMS Bridge] clearAll:", e); } },
      dispose() { try { editor.close(); } catch (e) { console.warn("[RMS Bridge] dispose:", e); } },
    };
  };
  bridge.renderCompositorPreview = async function renderProjectPreview(projectJson) {
    const meta = typeof projectJson === "string" ? JSON.parse(projectJson || "{}") : (projectJson || {});
    return Array.isArray(meta.layers) && meta.layers.length ? renderCompositorNodePreview(meta) : null;
  };
})();
