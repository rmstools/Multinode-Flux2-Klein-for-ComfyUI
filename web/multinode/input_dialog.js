import { attachLocalization, translate } from './localization.js';
const pendingOwners = new WeakSet();
let nextDialogId = 0;

/** In-page input works in embedded browsers where window.prompt is unavailable. */
export function requestEditorValue({ owner = document.body, title, label = title, value = '', positiveNumber = false, maxLength = 120, returnFocus = null }) {
  // Room 3D lives in a shadow root. Never append a form to the canvas itself:
  // canvas fallback children are not exposed as ordinary interactive content.
  const host = owner.closest?.('.rms-one') || owner.getRootNode?.().host?.closest('.rms-one') || document.body;
  if (!owner.isConnected || !host.isConnected || pendingOwners.has(owner)) return Promise.resolve(null);
  pendingOwners.add(owner);
  const dialog = document.createElement('dialog');
  dialog.className = 'ro-editor-input-dialog';
  dialog.style.cssText = 'width:min(420px,calc(100vw - 40px));box-sizing:border-box;padding:24px;border:1px solid #ffffff40;border-radius:22px;background:var(--studio-prompt-background,#ffffff12);background-image:var(--studio-prompt-image,none);backdrop-filter:blur(28px);-webkit-backdrop-filter:blur(28px);color:var(--studio-prompt-color,#f3f4ef);box-shadow:0 14px 40px #0003;font:14px/1.5 system-ui,sans-serif';
  const style = document.createElement('style');
  style.textContent = '.ro-editor-input-dialog::backdrop{background:#1118;backdrop-filter:blur(6px)}.ro-editor-input-dialog input{box-sizing:border-box;width:100%;margin:12px 0 20px;padding:10px 12px;border:1px solid #fff5;border-radius:10px;background:#ffffff12;color:inherit;font:inherit}.ro-editor-input-dialog button{min-height:36px;min-width:80px;padding:8px 16px;border:1px solid #ffffff30;border-radius:18px;background:#ffffff12;color:inherit;font:inherit;cursor:pointer}.ro-editor-input-dialog button[type=submit]{background:#dce5cc;color:#283026}.ro-editor-input-dialog button:hover{filter:brightness(1.15)}.ro-editor-input-dialog :focus-visible{outline:2px solid #c4d5a8;outline-offset:3px}';
  const form = document.createElement('form');
  const heading = document.createElement('h2');
  heading.id = `rms-editor-dialog-title-${++nextDialogId}`;
  heading.textContent = title;
  heading.style.cssText = 'font-size:18px;margin:0 0 16px';
  const fieldLabel = document.createElement('label');
  fieldLabel.textContent = label;
  const input = document.createElement('input');
  input.value = value;
  input.required = true;
  input.maxLength = maxLength;
  if (positiveNumber) { input.type = 'number'; input.min = '0'; input.step = 'any'; }
  fieldLabel.append(input);
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap';
  const cancel = document.createElement('button');
  cancel.type = 'button'; cancel.textContent = 'Cancel';
  const apply = document.createElement('button');
  apply.type = 'submit'; apply.textContent = 'Apply';
  actions.append(cancel, apply); form.append(heading, fieldLabel, actions); dialog.append(style, form);
  dialog.setAttribute('aria-labelledby', heading.id);
  host.append(dialog);
  let previousFocus = returnFocus || document.activeElement;
  while (previousFocus?.shadowRoot?.activeElement) previousFocus = previousFocus.shadowRoot.activeElement;
  const stopLocalization = attachLocalization(dialog);
  return new Promise(resolve => {
    let finished = false;
    const removed = new MutationObserver(() => { if (!dialog.isConnected || !owner.isConnected) finish(null); });
    function finish(result) {
      if (finished) return;
      finished = true; pendingOwners.delete(owner); removed.disconnect(); stopLocalization.dispose(); dialog.remove();
      if (previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
      resolve(result);
    }
    cancel.addEventListener('click', () => finish(null));
    dialog.addEventListener('cancel', event => {event.preventDefault();finish(null);});
    dialog.addEventListener('close', () => finish(null));
    dialog.addEventListener('keydown', event => event.stopPropagation());
    input.addEventListener('input', () => input.setCustomValidity(''));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const result = input.value.trim();
      if (!result || (positiveNumber && (!Number.isFinite(Number(result)) || Number(result) <= 0))) {
        input.setCustomValidity(translate(positiveNumber ? 'Enter a number greater than zero.' : 'Enter a value.'));
        input.reportValidity(); return;
      }
      finish(result);
    });
    removed.observe(document.body, {childList:true,subtree:true});
    dialog.showModal(); input.focus(); input.select();
  });
}
