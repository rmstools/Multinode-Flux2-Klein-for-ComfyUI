import { sourceText } from './localization.js';
import { createStudioLayout, applyStudioMaterial } from './studio_layout.js?v=20261128-panel-insets';
import { studioIcon } from './studio_icons.js';
import { phosphorIcon } from './phosphor_icons.js';
import { LAYOUT_001_THEME } from './forge_themes.js?build=20261001-stabilize';

const make = (tag, cls, text) => {
  const element = document.createElement(tag);
  element.className = cls;
  if (text) element.textContent = text;
  return element;
};

export function applyForgeTheme(root) {
  root.dataset.forgeTheme = 'layout-001';
  const theme = LAYOUT_001_THEME;
  root.classList.add('ro-compose-material');
  for (const [key, value] of Object.entries(theme.compose || {})) root.style.setProperty(`--forge-compose-${key}`, value);
  const values = {
    '--card': theme['--shell'], '--col': theme['--panel'], '--acc': theme['--accent'],
    '--txt': theme['--fg'], '--txt-hi': theme['--fg'], '--txt-2': theme['--fg'],
    '--muted': theme['--muted'], '--muted2': theme['--muted'],
    '--forge-prompt': theme.prompt, '--forge-prompt-text': theme.promptText,
    '--forge-viewport-image': theme.viewportImage || theme.shellImage,
    '--forge-shell-image': theme.shellImage, '--forge-prompt-image': theme.promptImage,
    '--forge-backdrop': theme.backdrop, '--forge-base': theme.compose ? theme['--shell'] : '#151617',
    '--forge-rail': theme.rail,
    '--forge-viewport': theme.viewport, '--border': 'transparent', '--border-hi': 'transparent',
    '--btn-on-bg': 'var(--surf-hi)', '--btn-on-fg': 'var(--txt)', '--btn-on-border': 'transparent',
    '--btn-on-shadow': 'none', '--range-track': 'color-mix(in srgb, var(--txt) 35%, var(--col))',
    '--surf': 'color-mix(in srgb, var(--col) 95%, var(--txt))',
    '--surf-hi': 'color-mix(in srgb, var(--col) 84%, var(--txt))',
    '--surf-deep': 'color-mix(in srgb, var(--col) 88%, black)',
    '--ctl': 'color-mix(in srgb, var(--col) 95%, var(--txt))',
    '--pill': 'color-mix(in srgb, var(--col) 95%, var(--txt))',
    '--pill-hi': 'color-mix(in srgb, var(--col) 84%, var(--txt))',
    '--tab-bg': 'var(--col)', '--tab-bg-hi': 'var(--surf-hi)',
    '--toggle-bg': 'var(--surf-hi)', '--acc-txt': theme['--shell'],
  };
  for (const [key, value] of Object.entries(values)) root.style.setProperty(key, value);
  applyStudioMaterial(root, theme);
}

export function presetDescription(action, custom) {
  if (custom) return 'Custom prompt';
  if (typeof action?.description === 'string' && action.description.trim()) return action.description.trim();
  const key = `${action.id} ${action.label}`.toLowerCase();
  const descriptions = [
    ['material', 'Replace material'], ['replace', 'Replace object'], ['remove', 'Remove object'], ['delete', 'Delete completely'],
    ['shadow', 'Add shadows'], ['light', 'Adjust lighting'],
    ['add', 'Add object'], ['fill', 'Fill area'], ['refine', 'Refine details'],
    ['detail', 'Enhance details'], ['style', 'Apply style'], ['portrait', 'Create portrait'],
    ['interior', 'Create interior'], ['upscale', 'Increase resolution'],
  ];
  return descriptions.find(([id]) => key.includes(id))?.[1] || 'Apply preset';
}

// The original controls are moved, never cloned: their handlers and state stay intact.
export function createForgeLayout({ root, stack, work, side, sideScroll, dock, modeBadge, headButtons, state, persist, applyTheme, memoryGuidance }) {
  let outpaintFeatherLocked = true;
  let stylesheet = document.getElementById('rms-forge-layout');
  if (!stylesheet) {
    stylesheet = document.createElement('link');
    stylesheet.id = 'rms-forge-layout'; stylesheet.rel = 'stylesheet';
    document.head.appendChild(stylesheet);
  }
  const stylesheetUrl = new URL('./forge_layout.css?build=20261021-control-modes', import.meta.url).href;
  if (stylesheet.href !== stylesheetUrl) stylesheet.href = stylesheetUrl;
  root.classList.add('ro-forge');
  const bottom = make('div', 'ro-forge-bottom');
  const uploads = make('div', 'ro-forge-inputs');
  const settings = make('div', 'ro-forge-settings');
  const cards = make('div', 'ro-forge-cards');
  const cardHead = make('div', 'ro-forge-card-head');
  cardHead.append(make('div', 'ro-forge-caption', 'Prompt templates'));
  cards.append(cardHead, dock);
  settings.append(sideScroll);
  const right = make('div', 'ro-forge-right');
  right.append(side, cards);
  bottom.append(uploads, settings);
  stack.append(bottom, right);

  const view = make('select', 'ro-select'); view.setAttribute('aria-label', 'Card view');
  for (const [id, title] of [['list','List'], ['grid','Grid'], ['tiles','Tiles']]) view.append(new Option(title, id));
  view.value = state.forgeCardView || 'grid';
  const syncView = () => { root.dataset.cardView = view.value; };
  view.addEventListener('change', () => { state.forgeCardView = view.value; syncView(); persist(); });
  syncView();
  const viewPicker = make('div', 'ro-forge-card-view');
  const viewButton = make('button', 'ro-forge-icon');
  viewButton.type = 'button'; viewButton.title = 'Card view';
  viewButton.setAttribute('aria-label', 'Card view options');
  viewButton.setAttribute('aria-expanded', 'false');
  viewButton.innerHTML = phosphorIcon('squares-four', 14);
  const viewPopup = make('div', 'ro-forge-popup');
  viewPopup.append(make('label', '', 'Card view'), view);
  const openView = (open) => {
    viewPicker.classList.toggle('is-open', open);
    viewButton.setAttribute('aria-expanded', String(open));
  };
  viewButton.addEventListener('click', () => openView(true));
  viewPicker.addEventListener('pointerenter', () => openView(true));
  viewPicker.addEventListener('pointerleave', () => openView(false));
  viewPicker.addEventListener('keydown', event => { if (event.key === 'Escape') openView(false); });
  viewPicker.append(viewButton, viewPopup);
  cardHead.append(viewPicker);
  const studio = createStudioLayout({ root, work, side, uploads, settings, cards, headButtons, state, persist, applyTheme, memoryGuidance });
  return {
    dispose: studio.dispose,
    restore: studio.restore,
    mount(content, mode) {
      studio.mount(mode);
      root.dataset.forgeMode = mode;
      uploads.replaceChildren();
      const slots = sideScroll.querySelector('.ro-uploads');
      if (slots) uploads.append(slots);
      const hasExternalInputs = !!slots && !['t2i', 'paint', 'room_3d'].includes(mode);
      uploads.hidden = !hasExternalInputs;
      root.classList.toggle('ro-inputs-hidden', !hasExternalInputs);
      root.classList.toggle('ro-has-editor-inputs', hasExternalInputs && !!slots.querySelector('.ro-slot'));
      bottom.classList.toggle('has-inputs', hasExternalInputs);
      modeBadge.querySelector('.ro-mode-workflow-open')?.remove();
      headButtons.querySelector('.ro-mode-workflow-open')?.remove();
      root.querySelector('.ro-brand .ro-mode-workflow-open')?.remove();
      root.querySelector('.ro-studio-workflow-slot .ro-mode-workflow-open')?.remove();
      const workflow = content.querySelector('.ro-mode-workflow-open');
      if (workflow) {
        workflow.title = 'Open workflow';
        workflow.setAttribute('aria-label', 'Open workflow');
        workflow.innerHTML = studioIcon('git-branch');
        workflow.classList.remove('ro-btn');
        workflow.classList.add('ro-iconbtn');
        root.querySelector('.ro-studio-workflow-slot').append(workflow);
      }
      content.querySelector('.ro-mode-workflow-block')?.remove();
      content.querySelector('.ro-advanced-options-label')?.remove();
      // Common run controls stay together; model fields get their own full-width section.
      const generation = content.querySelector('.ro-generation-pickers');
      const models = [...content.querySelectorAll('.ro-models')];
      if (generation) {
        for (const label of ['Seed', 'Batch', 'Metadata']) {
          const picker = [...generation.children].find(item => sourceText(item.querySelector('.ro-label, .ro-format-trigger-label')) === label);
          if (picker) {
            picker.dataset.generationSetting = label.toLowerCase();
            generation.append(picker);
          }
        }

      }
      for (const child of [...content.children]) {
        if (!child.childNodes.length) child.remove();
      }
      if (mode === 'inpaint') {
        const controls = make('div', 'ro-forge-controls');
        const brush = content.querySelector('.ro-forge-brush');
        if (brush) { controls.append(...brush.children); brush.remove(); }
        controls.append(...content.querySelectorAll(':scope > .ro-block'));
        const fields = [...controls.children];
        ['Context area', 'Resize to', 'Steps', 'Brush size', 'Brush softness', 'Mask blend'].forEach((label, index) => {
          const field = fields.find(item => (sourceText(item.querySelector('.ro-label')) || '').startsWith(label));
          if (field) {
            field.style.gridColumn = String(index % 3 + 1);
            field.style.gridRow = String(Math.floor(index / 3) + 1);
          }
        });
        content.prepend(controls);
      } else {
        const controls = make('div', 'ro-forge-controls ro-forge-mode-controls');
        const items = [];
        for (const child of [...content.children]) {
          if (child === generation || models.includes(child)) continue;
          if (child.matches('.ro-format-pickers') ||
              (!child.matches('.ro-control-detector-options') && child.children.length && [...child.children].every(item => item.matches('.ro-block')))) {
            items.push(...child.children); child.remove();
          } else items.push(child);
        }
        const labelOf = item => sourceText(item.querySelector('.ro-label')) || '';
        const place = (item, column, row, span = 1) => {
          item.style.gridColumn = `${column} / span ${span}`;
          item.style.gridRow = String((column === 3 && steps) || (["compose", "faceswap"].includes(mode) && column < 3) ? 3 - row : row);
          controls.append(item);
        };
        const take = predicate => {
          const index = items.findIndex(predicate);
          return index < 0 ? null : items.splice(index, 1)[0];
        };
        const steps = take(item => /^Steps\b/.test(labelOf(item)));
        if (steps) { steps.dataset.setting = 'steps'; place(steps, 3, 2); }
        if (mode === 'i2i') {
          const resize = take(item => /^Resize to/.test(labelOf(item)));
          if (resize) place(resize, 2, 1);
        } else if (mode === 't2i') {
          const size = take(item => item.dataset.setting === 'size');
          const ratio = take(item => item.dataset.setting === 'ratio');
          const snap = take(item => item.dataset.setting === 'snap');
          const canvas = take(item => item.matches('.ro-op-size-card'));
          if (size) place(size, 2, 1);
          if (ratio) place(ratio, 1, 1);
          if (snap) place(snap, 3, 1);
          if (canvas) {
            canvas.querySelector('.ro-op-preview')?.remove();
            canvas.classList.add('ro-forge-t2i-sliders');
            place(canvas, 1, 2, 2);
          }
        } else if (mode === 'paint') {
          const canvas = take(item => item.matches('.ro-op-grid'));
          const size = take(item => item.dataset.setting === 'size' || /^Size\b/.test(labelOf(item)));
          const ratio = take(item => item.dataset.setting === 'ratio');
          const snap = take(item => item.dataset.setting === 'snap');
          if (canvas) {
            canvas.classList.add('ro-forge-paint-canvas');
            place(canvas, 1, 2, 2);
          }
          if (size) place(size, 2, 1);
          if (ratio) place(ratio, 1, 1);
          if (snap) place(snap, 3, 1);
        } else if (mode === 'outpaint') {
          const ratio = take(item => item.dataset.setting === 'ratio');
          const snap = take(item => item.dataset.setting === 'snap');
          const feather = take(item => /^Feather/.test(labelOf(item)));
          if (feather) {
            feather.classList.add('ro-forge-feather-slider');
            const value = feather.querySelector('.ro-label .v');
            if (value) feather.append(value);
            const slider = feather.querySelector('input[type=range]');
            const lock = make('button', 'ro-feather-lock');
            lock.type = 'button';
            const syncLock = () => {
              slider.disabled = outpaintFeatherLocked;
              lock.innerHTML = studioIcon(outpaintFeatherLocked ? 'lock' : 'lock-open');
              lock.setAttribute('aria-pressed', String(outpaintFeatherLocked));
              lock.title = outpaintFeatherLocked ? 'Unlock Feather' : 'Lock Feather';
              lock.setAttribute('aria-label', lock.title);
            };
            lock.addEventListener('click', () => {
              outpaintFeatherLocked = !outpaintFeatherLocked;
              syncLock();
            });
            syncLock();
            feather.append(lock);
          }
          const extensions = take(item => item.matches('.ro-op-grid'));
          if (ratio) place(ratio, 1, 1);
          if (snap) place(snap, 2, 1);
          const anchor = extensions?.querySelector('.ro-op-anchorbox');
          if (feather && anchor) {
            const group = make('div', 'ro-forge-feather-anchor');
            anchor.querySelector('.ro-op-cap')?.remove();
            anchor.setAttribute('aria-label', 'Anchor');
            anchor.title = 'Anchor';
            group.append(anchor, feather);
            place(group, 3, 1);
          } else if (feather) place(feather, 3, 1);
          if (extensions) { extensions.classList.add('ro-forge-extensions'); place(extensions, 1, 2, 2); }
        } else if (mode === 'room_3d') {
          const resize = take(item => /^Resize to/.test(labelOf(item)));
          if (resize) place(resize, 3, 1);
          const actions = take(item => item.matches('.ro-room-editor-actions'));
          const projects = take(item => item.matches('.ro-room-project-controls'));
          const projectPanel = make('div', 'ro-forge-room-project-panel');
          if (actions) projectPanel.append(actions);
          if (projects) {
            projects.classList.add('ro-room-project-compact');
            const fields = [...projects.querySelectorAll(':scope > .ro-room-project-field')];
            const fieldFor = title => fields.find(field => sourceText(field.querySelector('.ro-label')) === title);
            const projectRow = make('div', 'ro-room-project-primary');
            const selected = fieldFor('Saved projects');
            const save = fieldFor('Save project');
            if (selected) {
              selected.querySelector('.ro-room-project-value')?.setAttribute('aria-label', 'Saved projects');
              projectRow.append(selected);
            }
            if (save) {
              const button = save.querySelector('button');
              button.innerHTML = studioIcon('floppy-disk') + '<span>Save</span>';
              projectRow.append(save);
            }
            const primary = make('div', 'ro-room-project-compact-row');
            primary.append(make('span', 'ro-room-project-caption', 'Project'), projectRow);
            projects.prepend(primary);
            const icons = make('div', 'ro-room-project-icon-row');
            for (const [title, icon] of [
              ['New project','file-plus'],['Duplicate project','copy'],['Rename project','pencil-simple'],['Delete project','trash'],
              ['Import project','upload-simple'],['Export project','download-simple'],['Projects folder','folder-open'],['Export scene','cube'],
            ]) {
              const field = fieldFor(title);
              if (!field) continue;
              field.classList.add('ro-room-project-icon-field');
              field.querySelector(':scope > button').innerHTML = studioIcon(icon);
              icons.append(field);
            }
            projects.append(icons);
            projectPanel.append(projects);
          }
          place(projectPanel, 1, 1, 2);
          projectPanel.style.gridRow = '1 / span 2';
        } else if (mode === 'controlnet') {
          const resize = take(item => /^Resize to/.test(labelOf(item)));
          if (resize) place(resize, 3, 1);
          const actions = take(item => item.matches('.ro-control-editor-actions'));
          const modeSwitch = take(item => item.matches('.ro-control-mode-switch'));
          const detectorPanel = make('div', 'ro-forge-detector-panel');
          if (modeSwitch) detectorPanel.append(modeSwitch);
          // The inspector header delegates to these editor actions.
          if (actions) { actions.hidden = true; detectorPanel.append(actions); }
          place(detectorPanel, 1, 1, 2);
          detectorPanel.style.gridRow = '1 / span 2';
        } else {
          const inlineGroup = (title, children) => {
            const wrap = make('div', 'ro-block ro-settings-inline-group');
            wrap.append(make('div', 'ro-label', title), ...children);
            return wrap;
          };
          for (let index = 0; index < items.length; index++) {
            const item = items[index];
            if (item.children.length > 2 && [...item.children].every(child => child.matches('.ro-btn'))) {
              if (mode === 'compose') {
                // Open Edit delegates to the original action; keep it mounted without a settings row.
                item.hidden = true;
                item.style.display = 'none';
              } else items[index] = inlineGroup('Editor', [item]);
            }
          }
          const canvas = take(item => item.matches('.ro-op-grid'));
          if (canvas) items.push(inlineGroup('Canvas', [canvas]));
          const resize = take(item => /^Resize to/.test(labelOf(item)));
          if (resize) place(resize, 2, 2);
          items.splice(0).forEach(item => controls.append(item));
        }
        // Keep any future mode additions reachable without changing the fixed Steps cell.
        items.forEach(item => controls.append(item));
        if (mode === 'faceswap') {
          ['Brush size', 'Brush softness', 'Mask blend'].forEach((label, index) => {
            const field = [...controls.children].find(item => labelOf(item).startsWith(label));
            if (field) {
              field.style.gridColumn = String(index + 1);
              field.style.gridRow = '2';
            }
          });
        }
        content.prepend(controls);
      }
      // Reuse the live controls, but let their content determine row height and placement.
      const controls = content.querySelector(':scope > .ro-forge-controls');
      if (controls) {
        const runPriorities = [/^Ratio\b/, /^Resize to\b/, /^Steps\b/, /^Context area\b/];
        const priorities = [/^Size\b/, /^Ratio\b/, /^Resize to \(Input\)/, /^Resize to \(Output\)/, /^Brush size/, /^Brush softness/, /^Mask expand/, /^Mask blend/];
        const fields = [...controls.children];
        const labelOf = field => sourceText(field.querySelector('.ro-label, .ro-format-trigger-label')) || '';
        const runRank = field => runPriorities.findIndex(pattern => pattern.test(labelOf(field)));
        const rank = field => {
          if (mode === 'room_3d' && field.matches('.ro-forge-room-project-panel')) return -1;
          if (mode === 'outpaint' && field.matches('.ro-outpaint-dimensions')) return -1;
          if (field.dataset.setting === 'size') return 0;
          if (mode === 'paint' && field.dataset.setting === 'snap') return priorities.length;
          const priority = priorities.findIndex(pattern => pattern.test(labelOf(field)));
          return priority < 0 ? 100 : priority;
        };
        const modeFields = fields.filter(field => runRank(field) < 0).sort((a, b) => rank(a) - rank(b));
        const runFields = fields.filter(field => runRank(field) >= 0).sort((a, b) => runRank(a) - runRank(b));
        // Separate grids keep mode-specific controls above the common generation
        // settings even when the inspector uses multiple columns.
        for (const [section, sectionFields] of [['mode', modeFields], ['generation', runFields]]) {
          if (!sectionFields.length) continue;
          const grid = make('div', 'ro-forge-controls ro-forge-mode-controls ro-settings-grid');
          for (const field of sectionFields) {
            field.style.removeProperty('grid-column');
            field.style.removeProperty('grid-row');
            if (field.matches('.ro-op-grid, .ro-op-size-card, .ro-settings-inline-group, .ro-forge-detector-panel, .ro-forge-room-project-panel')) field.classList.add('ro-settings-wide');
            grid.append(field);
          }
          const fieldCount = [...grid.children].filter(field => !field.matches('.ro-settings-wide, [hidden]') && field.style.display !== 'none').length;
          // Balance small groups instead of leaving a four-column row half empty.
          const columns = fieldCount <= 2 ? Math.max(1, fieldCount) : fieldCount % 3 === 0 ? 3 : 4;
          const compactColumns = ['controlnet', 'room_3d'].includes(mode) ? 2 : Math.ceil(columns / 2);
          grid.style.setProperty('--settings-field-columns', String(compactColumns));
          const group = make('section', 'ro-settings-section');
          group.dataset.settingsSection = section;
          group.setAttribute('aria-label', section === 'mode' ? 'Mode settings' : 'Generation settings');
          group.append(grid);
          controls.before(group);
        }
        controls.remove();
      }
      if (generation) {
        // Keep the editable seed beside its mode in the same row.
        const seedValue = generation.querySelector('.ro-format-seed-edit');
        const seed = generation.querySelector('[data-generation-setting="seed"]');
        if (seed && seedValue) {
          seedValue.querySelector('input').setAttribute('aria-label', 'Seed value');
          seed.append(seedValue);
        }
        let group = content.querySelector('[data-settings-section="generation"]');
        if (!group) {
          group = make('section', 'ro-settings-section');
          group.dataset.settingsSection = 'generation';
          group.append(make('div', 'ro-settings-grid'));
          content.append(group);
        }
        const grid = group.firstElementChild;
        for (const name of ['batch', 'seed']) {
          const field = generation.querySelector(`[data-setting="${name}"]`);
          if (field) grid.append(field);
        }
      }
      const support = make('div', 'ro-generation-switches');
      for (const name of ['snap', 'metadata']) {
        const field = content.querySelector(`[data-setting="${name}"]`) || generation?.querySelector(`[data-setting="${name}"]`);
        if (field) support.append(field);
      }
      if (support.children.length) content.append(support);
      for (const section of content.querySelectorAll('.ro-settings-section')) {
        if (!section.firstElementChild.children.length) section.remove();
      }
      generation?.remove();
      content.append(...models);
      for (const segment of content.querySelectorAll('.ro-seg')) {
        // The editor launcher lives in the viewport and is hidden here; it must not reserve a column.
        const visibleActions = [...segment.children].filter(action => !action.matches('[hidden], .ro-editor-action') && action.style.display !== 'none');
        segment.style.setProperty('--settings-segment-columns', String(Math.min(4, Math.max(1, visibleActions.length))));
      }
      content.querySelectorAll('.ro-label > span:first-child').forEach(label => {
        if (sourceText(label).startsWith('Brush')) label.insertAdjacentHTML('afterbegin', phosphorIcon('paint-brush', 12));
      });
    },
  };
}

export function createPromptSaver(parent, onSave) {
  const wrap = make('div', 'ro-forge-save');
  const popup = make('form', 'ro-forge-popup');
  const name = make('input', 'ro-input'); name.placeholder = 'Preset name'; name.maxLength = 48; name.required = true;
  name.setAttribute('aria-label', 'Preset name');
  const save = make('button', 'ro-btn', 'Save preset'); save.type = 'submit';
  popup.append(make('label', '', 'Save prompt'), name, save);
  popup.addEventListener('submit', event => {
    event.preventDefault();
    if (!name.value.trim()) return;
    if (onSave(name.value.trim()) === false) return;
    name.value = ''; wrap.classList.remove('is-open');
  });
  wrap.addEventListener('keydown', event => { if (event.key === 'Escape') wrap.classList.remove('is-open'); });
  wrap.addEventListener('pointerleave', () => wrap.classList.remove('is-open'));
  wrap.append(popup); parent.append(wrap);
  return wrap;
}
