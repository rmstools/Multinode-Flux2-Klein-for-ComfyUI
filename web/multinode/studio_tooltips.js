import { settingHelp } from './setting_help.js?v=20261114-center-snap';
import { getLanguage, onLanguageChange, sourceAttribute, translate } from './localization.js';

// One delayed hint for both inspector descriptions and existing action titles.
export function installStudioTooltips(root) {
  const hint = document.createElement('div');
  hint.className = 'ro-studio-tooltip';
  hint.setAttribute('role', 'tooltip');
  hint.setAttribute('popover', 'manual');
  hint.style.cssText = 'position:fixed;inset:auto;margin:0;z-index:2147483647;pointer-events:none;max-width:300px;padding:7px 10px;border:1px solid #444;border-radius:8px;background:#242424;color:#c7c7c4;font:400 12px/1.5 "Segoe UI",Arial,sans-serif;box-shadow:0 18px 55px #0008;';
  let owner = null, title = '', timer = 0;
  const titles = new Map();
  const clear = () => {
    clearTimeout(timer); timer = 0;
    hint.remove();
    for (const [element, value] of titles) if (!element.hasAttribute('title')) element.setAttribute('title', value);
    titles.clear();
    owner = null;
  };
  const suppressTitles = path => {
    for (const element of path) {
      if (element === root) break;
      if (!(element instanceof Element) || !element.hasAttribute('title')) continue;
      titles.set(element, sourceAttribute(element, 'title'));
      element.removeAttribute('title');
    }
  };
  const show = () => {
    timer = 0;
    if (!root.isConnected || !owner?.isConnected) { clear(); return; }
    hint.textContent = settingHelp(owner) || translate(title);
    const language = getLanguage().language;
    hint.lang = language;
    hint.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.body.append(hint);
    hint.showPopover();
    const rect = owner.getBoundingClientRect();
    const box = hint.getBoundingClientRect();
    hint.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, rect.left + (rect.width - box.width) / 2))}px`;
    hint.style.top = `${rect.bottom + box.height + 16 < innerHeight ? rect.bottom + 8 : Math.max(8, rect.top - box.height - 8)}px`;
  };
  const enter = event => {
    if (event.pointerType === 'touch' || event.buttons) return;
    if (event.type === 'focusin' && event.target.closest('[aria-hidden="true"]')) return;
    const path = event.composedPath();
    if (owner && path.includes(owner)) { suppressTitles(path); return; }
    const elements = path.slice(0, path.indexOf(root)).filter(el => el instanceof Element);
    const next = elements.find(el => settingHelp(el)) || elements.find(el => el.getAttribute('title')?.trim());
    clear();
    if (!next || next === root) return;
    owner = next;
    title = sourceAttribute(next, 'title');
    suppressTitles(path);
    timer = setTimeout(show, 1000);
  };
  const hide = () => { clearTimeout(timer); timer = 0; hint.remove(); };
  const leave = event => {
    if (event.type === 'focusout' && event.relatedTarget?.closest('[aria-hidden="true"]')) return;
    if (owner && !owner.contains(event.relatedTarget)) clear();
  };
  const keydown = event => { if (event.key === 'Escape') hide(); };
  const unsubscribe = onLanguageChange(() => { if (hint.isConnected) show(); });
  root.addEventListener('pointerover', enter, true);
  root.addEventListener('pointermove', enter, true);
  root.addEventListener('pointerleave', clear);
  root.addEventListener('pointerout', leave);
  root.addEventListener('focusin', enter);
  root.addEventListener('focusout', leave);
  root.addEventListener('pointerdown', hide, true);
  window.addEventListener('keydown', keydown, true);
  window.addEventListener('scroll', clear, true);
  window.addEventListener('resize', clear);
  window.addEventListener('blur', clear);
  return () => {
    unsubscribe();
    clear();
    root.removeEventListener('pointerover', enter, true);
    root.removeEventListener('pointermove', enter, true);
    root.removeEventListener('pointerleave', clear);
    root.removeEventListener('pointerout', leave);
    root.removeEventListener('focusin', enter);
    root.removeEventListener('focusout', leave);
    root.removeEventListener('pointerdown', hide, true);
    window.removeEventListener('keydown', keydown, true);
    window.removeEventListener('scroll', clear, true);
    window.removeEventListener('resize', clear);
    window.removeEventListener('blur', clear);
  };
}
