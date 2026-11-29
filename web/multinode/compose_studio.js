import { sourceAttribute } from './localization.js';
import { studioIcon } from './studio_icons.js';
// The approved Compose layout reparents live controls; it does not replace the editor engine.
export const COMPOSE_STUDIO_TOOLS = [
  'selectTool', 'moveTool', 'brushTool', 'removeBgBtn', 'lassoTool', 'smartSelectTool',
  'lineTool', 'deformTool', 'mirrorHBtn', 'cropTool', 'gradientTool', 'textTool',
];

// Paint shares the presentation, but does not expose Compose's AI tools.
export const PAINT_STUDIO_TOOLS = COMPOSE_STUDIO_TOOLS.filter(key =>
  !['smartSelectTool', 'removeBgBtn'].includes(key));

const make = (tag, cls, text) => {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
};

function createFontPicker(ed) {
  const element = make('div', 'cs-font-picker');
  const trigger = make('button', 'cs-font-trigger');
  trigger.type = 'button';
  trigger.setAttribute('aria-label', 'Choose font');
  trigger.setAttribute('aria-haspopup', 'listbox');
  const menu = make('div', 'cs-font-menu');
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', 'Fonts');
  menu.hidden = true;
  element.append(trigger, menu);
  let outside = null;
  const close = () => {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    outside?.abort(); outside = null;
  };
  const sync = () => {
    trigger.textContent = ed.textFontSelect.selectedOptions[0]?.textContent || 'Choose font';
    trigger.disabled = ed.textFontSelect.disabled;
    if (!ed.isTextSettingsMode()) close();
  };
  const render = () => {
    const focusedValue = menu.contains(document.activeElement) ? document.activeElement.dataset.fontValue : null;
    menu.replaceChildren();
    for (const option of ed.textFontSelect.options) {
      const item = make('button', 'cs-font-option', option.textContent);
      item.type = 'button'; item.setAttribute('role', 'option');
      item.dataset.fontValue = option.value;
      item.setAttribute('aria-selected', String(option.value === ed.textFontSelect.value));
      item.addEventListener('click', () => {
        ed.textFontSelect.value = option.value;
        ed.textFontSelect.dispatchEvent(new Event('change'));
        sync(); close(); trigger.focus();
      });
      menu.append(item);
      if (focusedValue === option.value) item.focus({preventScroll:true});
    }
  };
  trigger.addEventListener('click', () => {
    if (!menu.hidden) { close(); return; }
    render(); menu.hidden = false; trigger.setAttribute('aria-expanded', 'true');
    const dock = ed.studio.toolDock, bounds = dock.getBoundingClientRect(), button = trigger.getBoundingClientRect();
    const scale = bounds.height / Math.max(1, dock.clientHeight);
    const below = (bounds.bottom - button.bottom) / scale - 8;
    const above = (button.top - bounds.top) / scale - 8;
    const upwards = below < Math.min(280, menu.scrollHeight) && above > below;
    menu.style.top = upwards ? 'auto' : 'calc(100% + 5px)';
    menu.style.bottom = upwards ? 'calc(100% + 5px)' : 'auto';
    menu.style.maxHeight = `${Math.max(40, Math.min(280, upwards ? above : below))}px`;
    outside = new AbortController();
    document.addEventListener('pointerdown', event => { if (!element.contains(event.target)) close(); }, { capture: true, signal: outside.signal });
    Promise.resolve(ed.loadCustomTextFonts()).then(() => { if (!menu.hidden) render(); }).catch(() => {});
  });
  trigger.addEventListener('wheel', event => {
    if (trigger.disabled || !ed.isTextSettingsMode() || !event.deltaY) return;
    event.preventDefault();
    event.stopPropagation();
    const select = ed.textFontSelect;
    const next = Math.max(0, Math.min(select.options.length - 1, select.selectedIndex + Math.sign(event.deltaY)));
    if (next === select.selectedIndex) return;
    select.selectedIndex = next;
    select.dispatchEvent(new Event('change'));
    sync();
    if (!menu.hidden) render();
  }, { passive: false });
  element.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); trigger.focus(); }
    if (!menu.hidden && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = [...menu.children], index = items.indexOf(document.activeElement);
      let next;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else if (index < 0) next = event.key === 'ArrowDown' ? 0 : items.length - 1;
      else next = (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  });
  element.addEventListener('focusout', event => { if (!element.contains(event.relatedTarget)) close(); });
  close();
  return { element, sync, close };
}

function createToolPair(ed, primary, alternate, primaryTool, alternateTool) {
  const menu = make('div', 'cs-mirror-menu cs-tool-pair-menu');
  menu.hidden = true;
  menu.append(alternate);
  ed.viewport.append(menu);
  let current = primary, timer = 0, held = false, outside = null;
  const cancelHold = () => { clearTimeout(timer); timer = 0; };
  const close = () => {
    cancelHold();
    menu.hidden = true;
    current.setAttribute('aria-expanded', 'false');
    outside?.abort(); outside = null;
  };
  const choose = button => {
    if (button === current) return;
    current.replaceWith(button);
    menu.append(current);
    current.removeAttribute('aria-haspopup');
    current.removeAttribute('aria-expanded');
    current = button;
    current.setAttribute('aria-haspopup', 'true');
    close();
  };
  const open = () => {
    if (current.disabled || !ed.root.isConnected) return;
    ed.studio?.closeMirrorMenu();
    for (const group of ed.studio?.toolGroups || []) group.close();
    held = true;
    menu.hidden = false;
    const viewportRect = ed.viewport.getBoundingClientRect(), buttonRect = current.getBoundingClientRect();
    const scale = viewportRect.height / Math.max(1, ed.viewport.clientHeight);
    menu.style.top = `${Math.max(8, Math.min(ed.viewport.clientHeight - menu.offsetHeight - 8, (buttonRect.top - viewportRect.top) / scale))}px`;
    current.setAttribute('aria-expanded', 'true');
    outside = new AbortController();
    document.addEventListener('pointerdown', event => {
      if (!menu.contains(event.target) && !current.contains(event.target)) close();
    }, {capture:true, signal:outside.signal});
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); current.focus(); }
    }, {capture:true, signal:outside.signal});
    ed.studio.toolDock.addEventListener('scroll', close, {passive:true, signal:outside.signal});
  };
  primary.setAttribute('aria-haspopup', 'true');
  primary.setAttribute('aria-expanded', 'false');
  for (const button of [primary, alternate]) {
    button.addEventListener('pointerdown', event => {
      if (button !== current || event.button !== 0 || button.disabled) return;
      cancelHold(); held = false;
      timer = setTimeout(open, 450);
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, cancelHold);
    button.addEventListener('click', event => {
      cancelHold();
      if (button === current && held && event.detail !== 0) {
        event.preventDefault(); event.stopImmediatePropagation(); held = false;
        return;
      }
      choose(button); close(); held = false;
    }, true);
    button.addEventListener('keydown', event => {
      if (button === current && event.key === 'ArrowDown') {
        event.preventDefault(); open(); menu.firstElementChild.focus();
      }
    });
  }
  return { close, sync() {
    if (ed.tool === primaryTool) choose(primary);
    else if (ed.tool === alternateTool) choose(alternate);
  } };
}

export function mountComposeStudio(ed) {
  if (!ed.embedded || !['compose', 'paint'].includes(ed.galleryMode) || ed.studio) return;
  if (!document.getElementById('rms-compose-studio-css')) {
    const css = document.createElement('link');
    css.id = 'rms-compose-studio-css';
    css.rel = 'stylesheet';
    css.href = new URL('./compose_studio.css?build=20261114-paint-studio', import.meta.url).href;
    document.head.append(css);
  }
  ed.root.classList.add('rms-ic-studio');
  const compose = ed.galleryMode === 'compose';
  ed.root.classList.toggle('rms-ic-compose-studio', compose);
  ed.root.classList.toggle('rms-ic-paint-studio', ed.galleryMode === 'paint');
  ed.toolbar1.removeAttribute('style');
  ed.toolbar2.removeAttribute('style');
  ed.root.querySelector('.rms-ic-work-area').removeAttribute('style');
  ed.viewport.removeAttribute('style');

  const settings = make('section', 'cs-settings');
  const header = make('header', 'cs-settings-header');
  header.append(make('strong', '', 'Settings'));
  ed.studioActionsSlot = make('div', 'cs-actions-slot');
  header.append(ed.studioActionsSlot);
  const tools = ed.galleryMode === 'paint' ? PAINT_STUDIO_TOOLS : COMPOSE_STUDIO_TOOLS;
  const perRow = tools.length / 2;
  const toolRows = [0, 1].map(index => {
    const row = make('div', 'cs-tool-row');
    row.setAttribute('role', 'group');
    row.append(...tools.slice(index * perRow, (index + 1) * perRow).map(key => ed[key]));
    return row;
  });
  ed.toolbar1.replaceChildren(...toolRows);
  ed.toolbar1.classList.add('cs-viewport-rail');
  const toolDock = make('div', 'cs-tool-dock');
  toolDock.setAttribute('aria-label', 'Editor tools');
  toolDock.addEventListener('wheel', event => event.stopPropagation(), {passive:true});
  ed.toolbar1.addEventListener('wheel', event => event.stopPropagation(), {passive:true});
  const mirrorMenu = make('div', 'cs-mirror-menu');
  mirrorMenu.hidden = true;
  mirrorMenu.append(ed.mirrorVBtn);
  ed.viewport.append(mirrorMenu);
  ed.mirrorHBtn.setAttribute('aria-haspopup', 'true');
  ed.mirrorHBtn.setAttribute('aria-expanded', 'false');
  let mirrorTimer = 0, heldMirror = false, mirrorOutside = null;
  let mirrorAxis = 'x';
  const mirrorIcons = {
    x: ed.mirrorHBtn.querySelector('.rms-ic-phosphor').cloneNode(true),
    y: ed.mirrorVBtn.querySelector('.rms-ic-phosphor').cloneNode(true),
  };
  const syncMirrorDirection = () => {
    for (const [button, axis] of [[ed.mirrorHBtn, mirrorAxis], [ed.mirrorVBtn, mirrorAxis === 'x' ? 'y' : 'x']]) {
      button.querySelector('.rms-ic-phosphor').replaceWith(mirrorIcons[axis].cloneNode(true));
      const label = axis === 'x' ? 'Mirror H' : 'Mirror V';
      ed.setButtonLabel(button, label);
      button.setAttribute('aria-label', label);
    }
  };

  const cancelMirrorHold = () => { clearTimeout(mirrorTimer); mirrorTimer = 0; };
  const closeMirrorMenu = () => {
    cancelMirrorHold();
    mirrorMenu.hidden = true;
    ed.mirrorHBtn.setAttribute('aria-expanded', 'false');
    mirrorOutside?.abort(); mirrorOutside = null;
  };
  const openMirrorMenu = () => {
    if (ed.mirrorHBtn.disabled || !ed.root.isConnected) return;
    for (const group of ed.studio?.toolGroups || []) group.close();
    heldMirror = true;
    mirrorMenu.hidden = false;
    const viewportRect = ed.viewport.getBoundingClientRect();
    const buttonRect = ed.mirrorHBtn.getBoundingClientRect();
    const scale = viewportRect.height / Math.max(1, ed.viewport.clientHeight);
    mirrorMenu.style.top = `${Math.max(8, Math.min(ed.viewport.clientHeight - mirrorMenu.offsetHeight - 8, (buttonRect.top - viewportRect.top) / scale))}px`;
    ed.mirrorHBtn.setAttribute('aria-expanded', 'true');
    mirrorOutside?.abort(); mirrorOutside = new AbortController();
    document.addEventListener('pointerdown', event => {
      if (!mirrorMenu.contains(event.target) && !ed.mirrorHBtn.contains(event.target)) closeMirrorMenu();
    }, {capture:true, signal:mirrorOutside.signal});
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') { closeMirrorMenu(); ed.mirrorHBtn.focus(); }
    }, {capture:true, signal:mirrorOutside.signal});
    toolDock.addEventListener('scroll', closeMirrorMenu, {passive:true, signal:mirrorOutside.signal});
  };
  ed.mirrorHBtn.addEventListener('pointerdown', event => {
    if (event.button !== 0 || ed.mirrorHBtn.disabled) return;
    cancelMirrorHold(); heldMirror = false;
    mirrorTimer = setTimeout(openMirrorMenu, 450);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) ed.mirrorHBtn.addEventListener(type, cancelMirrorHold);
  ed.mirrorHBtn.addEventListener('click', event => {
    cancelMirrorHold();
    if (heldMirror) { event.preventDefault(); event.stopImmediatePropagation(); heldMirror = false; }
    else {
      event.preventDefault(); event.stopImmediatePropagation();
      closeMirrorMenu(); ed.mirrorActive(mirrorAxis);
    }
  }, true);
  ed.mirrorHBtn.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); openMirrorMenu(); ed.mirrorVBtn.focus(); }
  });
  ed.mirrorVBtn.addEventListener('click', event => {
    event.preventDefault(); event.stopImmediatePropagation();
    mirrorAxis = mirrorAxis === 'x' ? 'y' : 'x';
    heldMirror = false;
    syncMirrorDirection(); closeMirrorMenu(); ed.mirrorActive(mirrorAxis);
  }, true);


  // Preserve the three context-sensitive sliders (brush, text, shapes, gradients).
  const size = ed.brushSizeInput.closest('.rms-ic-option-group');
  const opacity = ed.brushOpacityInput.closest('.rms-ic-option-group');
  const compact = make('div', 'cs-brush-grid');
  const palette = make('div', 'cs-palette');
  const sliders = make('div', 'cs-sliders');
  palette.append(ed.brushColorSv, ed.brushHueInput);
  sliders.append(size, ed.brushSoftnessGroup, opacity);
  compact.append(palette, sliders);
  const colorRow = make('div', 'cs-color-row');
  const hex = document.createElement('input');
  hex.className = 'cs-hex';
  hex.type = 'text';
  hex.maxLength = 7;
  hex.setAttribute('aria-label', 'Hex color');
  hex.addEventListener('change', () => {
    if (/^#[0-9a-f]{6}$/i.test(hex.value)) ed.updateBrushSetting('color', hex.value);
    syncComposeStudio(ed);
  });
  // Shape and font controls remain available in their tool contexts.
  const options = make('div', 'cs-tool-modes');
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', 'Tool options');
  options.append(ed.shapeRenderRow);
  const background = make('div', 'cs-background');
  const backgroundLabel = make('span', '', 'Background');
  background.append(backgroundLabel, ed.bgInput);
  colorRow.append(hex, options, ed.eyedropperTool, background);
  ed.eyedropperTool.classList.add('cs-header-pipette');
  const settingsTitle = make('span', 'cs-settings-title');
  settingsTitle.append(make('span', 'cs-settings-name', 'Settings'), ed.brushToolLabel);
  header.firstChild.replaceChildren(ed.layersLabel);
  settings.append(settingsTitle);
  ed.brushControls.hidden = false;
  ed.brushHeader.replaceChildren();
  ed.brushControls.replaceChildren(compact, colorRow, ed.brushColorInput);
  settings.append(ed.brushControls);

  const layers = make('section', 'cs-layers');
  const addIcon = ed.layerAddEmptyBtn.querySelector('i');
  if (addIcon) addIcon.className = 'ph-light ph-stack-plus rms-ic-phosphor';
  ed.layerActionBar.replaceChildren(ed.layerOutputMaskBtn, ed.layerClearOutputMaskBtn, ed.layerPropertiesBtn, ed.saveDiskBtn, ed.openDiskFolderBtn, ed.duplicateBtn, ed.layerAddEmptyBtn);
  layers.append(ed.layerHeader, ed.layerActionBar, ed.layerControls, ed.layerStack);
  const settingsScroll = make('div', 'cs-settings-scroll');
  settingsScroll.append(layers);
  ed.toolbar2.replaceChildren(header, settingsScroll);
  ed.toolbar2.addEventListener('pointerdown', event => {
    if (event.button !== 0 || ![ed.toolbar2, settingsScroll, layers].includes(event.target)) return;
    event.stopPropagation();
    ed.selectLayer(null);
  });
  const work = ed.root.querySelector('.rms-ic-work-area');
  work.replaceChildren(ed.viewport, toolDock, ed.toolbar2);

  const viewportActions = make('div', 'cs-viewport-actions cs-navigation-actions cs-viewport-rail');
  viewportActions.addEventListener('wheel', event => event.stopPropagation(), {passive:true});
  for (const [key, name] of Object.entries({
    undoBtn: 'arrow-fat-left', fitBtn: 'arrows-in-cardinal', redoBtn: 'arrow-fat-right',
    cropOutTool: 'selection-background', cropOutResetBtn: 'arrow-counter-clockwise',
    adjustSizeBtn: 'resize', snapBtn: 'magnet-straight',
    smartSelectionBtn: 'selection-foreground',
  })) {
    const icon = ed[key]?.querySelector('i');
    if (icon) icon.className = `ph-fill ph-${name} rms-ic-phosphor`;
  }
  viewportActions.setAttribute('aria-label', 'Viewport controls');
  if (ed.viewportNav) viewportActions.append(ed.viewportNav);
  const maskActions = make('div', 'cs-viewport-actions cs-mask-actions');
  if (ed.maskStatusBadge) maskActions.append(ed.maskStatusBadge);
  ed.layerHeader.append(maskActions);
  toolDock.append(ed.toolbar1, settings, viewportActions);
  ed.root.querySelector('.rms-ic-viewport-status')?.remove();

  const canvasActions = make('div', 'cs-canvas-actions');
  canvasActions.setAttribute('aria-label', 'Canvas controls');
  canvasActions.append(ed.cropOutControl, ...(!compose ? [ed.adjustSizeBtn] : []), ed.snapBtn);
  ed.viewportNav.replaceChildren(ed.undoBtn, ed.redoBtn, ed.fitBtn);
  viewportActions.append(canvasActions);
  for (const button of [...ed.toolbar1.querySelectorAll('button'), ...viewportActions.querySelectorAll('button'), ed.frameTool, ed.rectangleTool, ed.mirrorVBtn]) {
    if (button === ed.cropOutResetBtn) continue;
    button.dataset.csLabelled = 'true';
    button.removeAttribute('title');
  }
  for (const button of toolDock.querySelectorAll('button[data-shortcut]')) {
    button.style.setProperty('--cs-key', JSON.stringify(` (${button.dataset.shortcut})`));
  }
  if (ed.galleryMode === 'compose') ed.viewport.append(ed.smartControls);
  ed.smartControls.classList.add('cs-sam-actions');
  const cropActions = make('div', 'cs-crop-actions');
  cropActions.hidden = true;
  const applyCrop = make('button', '', 'Apply crop');
  const cancelCrop = make('button', '', 'Cancel');
  applyCrop.type = cancelCrop.type = 'button';
  applyCrop.addEventListener('click', () => ed.applyPendingCrop());
  cancelCrop.addEventListener('click', () => { ed.cropRect = null; ed.drawSelection(); });
  cropActions.append(applyCrop, cancelCrop);
  ed.viewport.append(cropActions);
  const selectionClose = make('button', 'cs-selection-close');
  selectionClose.innerHTML = studioIcon('panel-close');
  selectionClose.type = 'button';
  selectionClose.title = 'Clear selection and exit tool';
  selectionClose.setAttribute('aria-label', selectionClose.title);
  selectionClose.hidden = true;
  selectionClose.addEventListener('pointerdown', event => event.stopPropagation());
  selectionClose.addEventListener('click', () => { ed.clearDocumentSelection(true); ed.setTool('select'); });
  const selectionFill = make('button', 'cs-selection-close cs-selection-fill');
  selectionFill.innerHTML = studioIcon('stack-plus');
  selectionFill.type = 'button';
  selectionFill.title = 'Create filled layer from selection';
  selectionFill.setAttribute('aria-label', selectionFill.title);
  selectionFill.hidden = true;
  selectionFill.addEventListener('pointerdown', event => event.stopPropagation());
  selectionFill.addEventListener('click', () => ed.trackOperation(ed.createSelectionFillLayer()));
  ed.viewport.append(selectionClose, selectionFill);
  const toolGroups = [
    createToolPair(ed, ed.lassoTool, ed.frameTool, 'lasso', 'frame'),
    createToolPair(ed, ed.lineTool, ed.rectangleTool, 'line', 'rectangle'),
  ];
  ed.studio = { closeMirrorMenu, toolGroups, toolDock, hex, options, colorRow, backgroundLabel, settings, cropActions, selectionClose, selectionFill, fontPicker: createFontPicker(ed) };
  const fitDock = () => {
    const height = ed.toolbar1.offsetHeight + settings.offsetHeight + viewportActions.offsetHeight + 12;
    const scale = Math.min(1, Math.max(.72, (work.clientHeight - 2) / Math.max(1, height)));
    toolDock.style.zoom = String(scale);
  };
  ed.studio.dockResizeObserver = new ResizeObserver(fitDock);
  for (const element of [work, ed.toolbar1, settings, viewportActions]) ed.studio.dockResizeObserver.observe(element);
  fitDock();
  syncComposeStudio(ed);
}

export function syncComposeStudio(ed) {
  if (!ed.studio) return;
  const { hex, backgroundLabel, options } = ed.studio;
  for (const group of ed.studio.toolGroups) group.sync();
  if (document.activeElement !== hex) hex.value = ed.activePaletteColor().toUpperCase();
  hex.disabled = !!ed.brushColorInput.disabled;
  backgroundLabel.textContent = sourceAttribute(ed.bgInput, 'title') || 'Background';
  // Font/shape settings are required in their contexts, not merely decorative options.
  const textMode = ed.isTextSettingsMode();
  const hasOptions = textMode || !!ed.shapeSettingsType() || ['brush', 'eraser', 'line', 'rectangle', 'gradient'].includes(ed.tool);
  if (['compose', 'paint'].includes(ed.galleryMode)) {
    const active = ed.settingsToolIsActive();
    ed.studio.settings.classList.toggle('is-inactive', !active);
    ed.studio.settings.inert = !active && ed.bgInput.disabled;
    const mirrorLabel = ed.mirrorHBtn.querySelector('span');
    const label = ed.uiLang === 'ru' ? 'Отразить' : 'Mirror';
    if (mirrorLabel.textContent !== label) mirrorLabel.textContent = label;
  }
  options.classList.toggle('is-text', textMode);
  options.classList.toggle('is-unavailable', !hasOptions);
  ed.studio.colorRow?.classList.toggle('is-text', textMode);
  ed.studio.colorRow?.classList.toggle('has-tool-options', hasOptions);
  if (ed.brushToolLabel) {
    const title = ed.settingsTitle();
    ed.brushToolLabel.textContent = title === 'Settings' ? '' : title.replace(/ Settings$/, '');
    ed.brushToolLabel.hidden = ed.tool !== 'brush';
    ed.brushToolLabel.title = ed.brushToolLabel.textContent;
  }
  ed.studio.fontPicker?.sync();
  for (const input of [ed.brushSizeInput, ed.brushSoftnessInput, ed.brushOpacityInput, ed.opacityInput, ed.blurInput]) {
    input.closest?.('.rms-ic-option-group')?.classList.toggle('is-control-disabled', input.disabled);
    const min = Number(input.min) || 0, max = Number(input.max) || 100;
    input.style.setProperty('--cs-fill', `${Math.max(0, Math.min(100, (Number(input.value) - min) / (max - min) * 100))}%`);
  }
}
