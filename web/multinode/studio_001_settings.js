// Compact presentation of the existing live settings. Original controls remain
// authoritative, so changing layouts never replaces their handlers or values.
import { sourceText, translate } from './localization.js';
import { phosphorIcon } from './phosphor_icons.js';
import { studioIcon } from './studio_icons.js';
import { resolutionGuidance } from './memory_guidance.js';

const generationRows = {
  Ratio: ['Aspect ratio', 'ratio'],
  'Resize to (Input)': ['Input size', 'resize'],
  'Resize to (Output)': ['Output size', 'resize'],
  'Resize to (Sampler)': ['Sampler size', 'resize'],
  Size: ['Output size', 'resize'],
  Steps: ['Steps', 'steps'], 'Context area': ['Context area', 'binoculars'],
  Batch: ['Batch', 'copy-outline'], Seed: ['Seed', 'shuffle'],
};
const text = (element, value) => { if (sourceText(element) !== value) element.textContent = value; };
const span = (className, value = '') => {
  const element = document.createElement('span'); element.className = className; element.textContent = value; return element;
};

function markResolution(element, value, guidance, field) {
  const edge = value === 'Original' ? guidance?.context.longEdge : Number(value);
  const size = /^\d+(?:\.\d+)?K \((\d+)\)/.exec(value)?.[1] || edge;
  const mode = guidance?.context.mode;
  const level = mode === 'upscale' && field.dataset.settingHelp === 'Resize to (Input)' ? ''
    : resolutionGuidance(guidance?.hardware?.vram, size, mode);
  if (level) element.dataset.memoryLevel = level;
  else delete element.dataset.memoryLevel;
}

function presentGenerationRow(field, definition, guidance) {
  const select = field.querySelector(':scope > select');
  if (!select) return;
  const [label, icon] = definition;
  let presentation = field.querySelector('.ro-generation-choice');
  if (!presentation) {
    presentation = document.createElement('button');
    presentation.type = 'button'; presentation.className = 'ro-generation-choice';
    presentation.setAttribute('aria-haspopup', 'listbox'); presentation.setAttribute('aria-expanded', 'false');
    const visual = span('ro-generation-visual');
    visual.innerHTML = icon === 'ratio'
      ? '<svg viewBox="0 0 32 32"><rect fill="none" stroke="currentColor" stroke-width="1.2" rx="1"/></svg>'
      : icon === 'copy-outline' ? studioIcon(icon) : phosphorIcon(icon, 25);
    const copy = span('ro-generation-copy');
    copy.append(span('ro-generation-label', label), span('ro-generation-note'));
    presentation.append(visual, copy, span('ro-generation-value'));
    field.append(presentation);
    field.classList.add('ro-generation-row');
    select.classList.add('ro-generation-select');
    select.setAttribute('aria-label', label);
  }
  const selected = sourceText(select.selectedOptions[0]);
  let value = selected, note = '';
  if (icon === 'ratio') {
    const parts = selected.split(':').map(Number);
    const manual = field.closest('.ro-mode-settings-content').querySelectorAll('[data-setting-help="Width"] input[type=range], [data-setting-help="Height"] input[type=range]');
    const [w, h] = parts.length === 2 && parts.every(n => n > 0) ? parts
      : manual.length === 2 ? [...manual].map(input => Number(input.value)) : [4, 3];
    const rect = presentation.querySelector('rect'), width = 26 * w / Math.max(w, h), height = 26 * h / Math.max(w, h);
    for (const [key, number] of Object.entries({x:16-width/2, y:16-height/2, width, height})) rect.setAttribute(key, String(number));
    note = selected === 'Original' ? 'Original' : w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait';
  } else if (icon === 'resize') {
    value = selected.replace(/^(\d+(?:\.\d+)?K) \(\d+\)(?: · Experimental)?$/, '$1');
    note = 'Long edge · px';
  }
  else if (icon === 'steps') note = 'Sampling passes';
  else if (icon === 'binoculars') { note = 'Around selection'; if (Number(selected)) value += '×'; }
  else if (icon === 'copy-outline') note = selected === '1' ? 'One image' : 'Images per run';
  else if (icon === 'shuffle') {
    const random = field.dataset.currentValue === 'randomize';
    value = random ? 'Random' : selected;
    note = random ? 'Changes each run' : 'Seed value';
    field.classList.toggle('ro-seed-manual', !random);
  }
  text(presentation.querySelector('.ro-generation-value'), value);
  text(presentation.querySelector('.ro-generation-note'), note);
  if (icon === 'resize') {
    markResolution(presentation, selected, guidance, field);
    markResolution(presentation.querySelector('.ro-generation-value'), selected, guidance, field);
  }
  presentation.disabled = select.disabled;
}

function generationMenu(settings, guidance) {
  let menu = null, trigger = null, selected = null, listeners = null;
  const close = (focus = false) => {
    const button = trigger;
    listeners?.abort(); listeners = null;
    menu?.remove(); menu = null; selected = null; trigger = null;
    button?.setAttribute('aria-expanded', 'false');
    if (focus && button?.isConnected) button.focus({preventScroll:true});
  };
  const open = button => {
    if (button === trigger) { close(); return; }
    close();
    const field = button.parentElement, select = field.querySelector(':scope > select');
    if (select.disabled) return;
    trigger = button; selected = select;
    const bounds = button.getBoundingClientRect(), scale = bounds.width / button.offsetWidth;
    const root = settings.closest('.rms-one');
    menu = document.createElement('div'); menu.className = 'ro-generation-menu';
    menu.setAttribute('popover', 'manual'); menu.setAttribute('role', 'dialog');
    const label = sourceText(button.querySelector('.ro-generation-label'));
    menu.setAttribute('aria-label', translate(label));
    menu.style.setProperty('--menu-scale', String(scale));
    menu.style.setProperty('--menu-accent', getComputedStyle(root).getPropertyValue('--acc'));
    menu.style.width = `${Math.min(window.innerWidth - 16, Math.max(bounds.width, 240 * scale))}px`;
    menu.style.maxHeight = `${window.innerHeight - 16}px`;
    const header = document.createElement('header'), dismiss = document.createElement('button');
    dismiss.type = 'button'; dismiss.textContent = '×'; dismiss.setAttribute('aria-label', translate('Close'));
    dismiss.addEventListener('click', () => close(true));
    header.append(span('', translate(label)), dismiss);
    const list = document.createElement('div'); list.className = 'ro-generation-options';
    list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', translate(label));
    for (const option of select.options) {
      const item = document.createElement('button'); item.type = 'button';
      item.className = 'ro-generation-option'; item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.selected)); item.disabled = option.disabled;
      item.dataset.value = option.value;
      if (field.dataset.settingHelp === 'Ratio') {
        const preview = button.querySelector('.ro-generation-visual').cloneNode(true);
        const parts = sourceText(option).split(':').map(Number);
        const rect = preview.querySelector('rect');
        if (parts.length === 2 && parts.every(n => n > 0)) {
          const [w, h] = parts, width = 26 * w / Math.max(w, h), height = 26 * h / Math.max(w, h);
          for (const [key, value] of Object.entries({x:16-width/2, y:16-height/2, width, height})) rect.setAttribute(key, String(value));
        }
        const orientation = parts.length === 2 ? parts[0] === parts[1] ? 'Square' : parts[0] > parts[1] ? 'Landscape' : 'Portrait' : sourceText(option);
        item.append(preview, span('', option.textContent), span('ro-generation-option-note', translate(orientation)));
      } else {
        const value = span('ro-generation-option-value', option.textContent);
        item.append(value);
        if (generationRows[field.dataset.settingHelp]?.[1] === 'resize') {
          markResolution(item, sourceText(option), guidance, field);
          markResolution(value, sourceText(option), guidance, field);
        }
        if (option.selected) item.append(span('ro-generation-option-check', '✓'));
      }
      item.addEventListener('click', () => {
        close(true);
        select.value = option.value;
        select.dispatchEvent(new Event('change', {bubbles:true}));
      });
      list.append(item);
    }
    menu.addEventListener('wheel', event => event.stopPropagation(), {passive:true});
    menu.append(header, list); root.append(menu); menu.showPopover();
    const size = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(bounds.left, window.innerWidth - size.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(bounds.bottom + 6 * scale, window.innerHeight - size.height - 8))}px`;
    trigger.setAttribute('aria-expanded', 'true');
    (list.querySelector('[aria-selected=true]:not(:disabled)') || list.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
    listeners = new AbortController();
    const signal = listeners.signal;
    document.addEventListener('pointerdown', event => { if (!menu.contains(event.target) && !trigger.contains(event.target)) close(); }, {capture:true, signal});
    document.addEventListener('focusin', event => { if (!menu.contains(event.target) && !trigger.contains(event.target)) close(); }, {signal});
    document.addEventListener('scroll', event => { if (!menu.contains(event.target)) close(); }, {capture:true, signal});
    window.addEventListener('resize', () => close(), {signal});
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const items = [...list.querySelectorAll('button:not(:disabled)')], index = items.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    });
  };
  const onClick = event => { const button = event.target.closest('.ro-generation-choice'); if (button) open(button); };
  const onKey = event => {
    if (!event.target.matches('.ro-generation-choice') || !['ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation(); open(event.target);
  };
  settings.addEventListener('click', onClick); settings.addEventListener('keydown', onKey);
  return {
    sync() {
      if (selected && (selected.disabled || !trigger.isConnected || !trigger.getClientRects().length)) close();
      if (!selected || generationRows[trigger.parentElement.dataset.settingHelp]?.[1] !== 'resize') return;
      for (const item of menu.querySelectorAll('.ro-generation-option')) {
        const option = [...selected.options].find(option => option.value === item.dataset.value);
        markResolution(item, sourceText(option), guidance, trigger.parentElement);
        markResolution(item.querySelector('.ro-generation-option-value'), sourceText(option), guidance, trigger.parentElement);
      }
    },
    dispose() { close(); settings.removeEventListener('click', onClick); settings.removeEventListener('keydown', onKey); },
  };
}

function presentSwitch(field) {
  const segment = field.querySelector('.ro-seg');
  if (!segment) return;
  let toggle = field.querySelector('.ro-generation-switch');
  if (!toggle) {
    toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'ro-generation-switch';
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-label', field.dataset.settingHelp === 'Snap' ? 'Snap, 16 px' : 'Metadata');
    toggle.append(span('ro-studio-switch-track'));
    toggle.addEventListener('click', () => [...segment.children].find(chip => !chip.classList.contains('is-active'))?.click());
    field.append(toggle);
    field.classList.add('ro-generation-switch-field');
  }
  toggle.setAttribute('aria-checked', String(sourceText(segment.querySelector('.is-active')) === 'On'));
  toggle.disabled = [...segment.children].every(chip => chip.disabled);
}

const settingIcons = {
  'Resize to (Input)': 'image-square', 'Resize to (Output)': 'resize', 'Resize to (Sampler)': 'scan',
  Ratio: 'frame-corners', Snap: 'crop', Width: 'arrows-horizontal', Height: 'arrows-vertical',
  Steps: 'steps', Seed: 'shuffle', Batch: 'stack', Metadata: 'note',
  'Mask expand': 'selection-plus', 'Mask blend': 'drop', 'Context area': 'selection',
  'Brush size': 'paint-brush', 'Brush softness': 'drop', Feather: 'feather',
  'Detect body': 'person', 'Detect hands': 'hand', 'Detect face': 'smiley',
  'Remove depth bg': 'selection-background', 'Max persons': 'users', Resolution: 'resize',
  Project: 'folder-open', Models: 'share-network', LoRA: 'puzzle-piece',
};

export function install001Settings(settings, guidance) {
  const menu = generationMenu(settings, guidance);
  function syncToggleStates() {
    for (const select of settings.querySelectorAll('select')) {
      const off = [...select.options].find(option => /^(Off|Disabled)$/.test(sourceText(option)));
      select.classList.toggle('ro-setting-on', !!off && !!select.selectedOptions.length && select.value !== off.value);
      select.classList.toggle('ro-setting-numeric', /^[\d\s.:×/%+-]+(?:px)?$/.test(select.selectedOptions[0]?.textContent.trim() || ''));
      // Keep the native dropdown interaction, with the shared glyph in its current text color.
      const color = getComputedStyle(select).color;
      const arrow = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="18"><text x="3" y="13" font-family="Segoe UI, sans-serif" font-size="12" fill="${color}">⌄</text></svg>`;
      select.style.setProperty('--settings-chevron', `url("data:image/svg+xml,${encodeURIComponent(arrow)}")`);
    }
  }
  settings.addEventListener('change', refresh);
  function syncSlider(input) {
    const min = Number(input.min || 0), max = Number(input.max || 100);
    const fill = max > min ? (Number(input.value) - min) / (max - min) * 100 : 0;
    input.style.setProperty('--cs-fill', `${Math.max(0, Math.min(100, fill))}%`);
  }
  const onInput = event => {
    if (event.target.matches('input[type=range]')) syncSlider(event.target);
  };
  settings.addEventListener('input', onInput);
  const observer = new MutationObserver(refresh);
  const observe = () => observer.observe(settings, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'disabled', 'hidden', 'aria-pressed', 'data-current-value'],
  });
  function refresh() {
    observer.disconnect();
    for (const input of settings.querySelectorAll('input[type=range]')) syncSlider(input);
    for (const segment of settings.querySelectorAll('.ro-seg')) {
      if (segment.closest('[role=dialog]')) continue;
      const chips = [...segment.children].filter(el => el.matches('.ro-chip') && !el.hidden && !el.classList.contains('ro-editor-action'));
      if (chips.length < 2) continue;
      let select = segment.nextElementSibling;
      if (!select?.classList.contains('ro-001-setting-select')) {
        select = document.createElement('select');
        select.className = 'ro-select ro-001-setting-select';
        segment.after(select);
        segment.classList.add('ro-001-segment-source');
        segment.parentElement.classList.add('ro-001-setting-row');
        select.addEventListener('change', () => {
          const action = select.value === ''
            ? select._actions.find(el => el.classList.contains('is-active'))
            : select._actions[Number(select.value)];
          if (action && !action.disabled) action.click();
          refresh();
        });
      }
      select._actions = chips;
      const label = segment.getAttribute('aria-label') || segment.parentElement.querySelector('.ro-label,.ro-format-trigger-label')?.textContent.trim() || 'Setting';
      select.setAttribute('aria-label', label);
      const textOf = el => el.textContent.trim() || el.getAttribute('aria-label') || el.title;
      const signature = JSON.stringify([segment.dataset.emptyLabel, ...chips.map(el => [textOf(el), !!el.disabled])]);
      if (select.dataset.options !== signature) {
        select.replaceChildren(...chips.map((el, index) => {
          const option = new Option(textOf(el), String(index));
          option.disabled = !!el.disabled;
          return option;
        }));
        if (segment.dataset.emptyLabel) select.prepend(new Option(segment.dataset.emptyLabel, ''));
        select.dataset.options = signature;
      }
      const active = chips.findIndex(el => el.classList.contains('is-active') || el.getAttribute('aria-pressed') === 'true');
      select.value = active < 0 ? '' : String(active);
      select.disabled = chips.every(el => el.disabled);
    }
    for (const models of settings.querySelectorAll('.ro-models-inline')) {
      if (models.querySelector('.ro-001-model-toggle')) continue;
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'ro-001-model-toggle';
      button.textContent = sourceText(models.querySelector('.ro-models-label')); button.setAttribute('aria-expanded', 'false');
      button.dataset.settingHelp = button.textContent;
      button.addEventListener('click', () => {
        const open = models.classList.toggle('ro-001-models-open');
        button.setAttribute('aria-expanded', String(open));
      });
      models.querySelector('.ro-models-label').before(button);
    }
    for (const label of settings.querySelectorAll('.ro-label,.ro-format-trigger-label,.ro-op-slider>label,.ro-room-project-caption,.ro-001-model-toggle')) {
      if (label.closest('[role=dialog],.ro-models-body')) continue;
      const caption = label.querySelector(':scope > span:not(.v)') || label;
      if (label.classList.contains('ro-room-project-caption')) caption.dataset.settingHelp = 'Project';
      const icon = settingIcons[sourceText(caption)];
      if (!icon) continue;
      caption.classList.add('ro-setting-caption');
      if (!caption.querySelector('.ro-setting-icon')) {
        // A brush caption may already have the shared Phosphor glyph.
        caption.querySelector(':scope > .ph-light')?.remove();
        caption.insertAdjacentHTML('afterbegin', phosphorIcon(icon, 13, 'ro-setting-icon'));
      }
    }
    for (const field of settings.querySelectorAll('.ro-settings-grid > [data-setting-help]')) {
      const definition = generationRows[field.dataset.settingHelp];
      if (definition) presentGenerationRow(field, definition, guidance);
    }
    for (const field of settings.querySelectorAll('.ro-generation-switches > .ro-settings-picker')) presentSwitch(field);
    for (const models of settings.querySelectorAll('.ro-models-inline')) {
      const button = models.querySelector('.ro-001-model-toggle');
      let summary = button.querySelector('.ro-generation-model-value');
      if (!summary) { summary = span('ro-generation-model-value'); summary.dataset.i18nUser = ''; button.append(summary); }
      const enabled = models.querySelector('.ro-lora-enabled');
      const selected = models.querySelector('.ro-workflow-lora') || models.querySelector('.ro-models-body select')?.selectedOptions[0];
      text(summary, enabled?.value === 'false' ? translate('Off') : sourceText(selected));
    }
    syncToggleStates();
    menu.sync();
    observe();
  }
  refresh();
  const unsubscribe = guidance?.subscribe(refresh);
  return () => { unsubscribe?.(); observer.disconnect(); menu.dispose(); settings.removeEventListener('input', onInput); settings.removeEventListener('change', refresh); };
}
