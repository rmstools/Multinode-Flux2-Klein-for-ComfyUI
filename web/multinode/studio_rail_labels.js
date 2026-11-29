const selector = '.ro-rail-modes .ro-rail-btn';

// A root-level surface escapes the scrolling rail without changing its hit areas.
export function installStudioRailLabels(root) {
  const surface = document.createElement('div');
  surface.className = 'ro-rail-flyout';
  surface.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'ro-rail-flyout-label';
  const cap = document.createElement('span');
  cap.className = 'ro-rail-flyout-cap';
  surface.append(label, cap);
  let owner = null, frame = 0;
  const clear = () => {
    cancelAnimationFrame(frame); frame = 0;
    surface.remove(); surface.classList.remove('is-open'); owner = null;
  };
  const position = () => {
    if (!root.isConnected || !owner?.isConnected) { clear(); return false; }
    const rect = owner.getBoundingClientRect(), bounds = root.getBoundingClientRect();
    const rail = owner.parentElement.getBoundingClientRect();
    const sx = bounds.width / root.offsetWidth, sy = bounds.height / root.offsetHeight;
    if (!sx || !sy || !rect.width || rect.top < rail.top - 1 || rect.bottom > rail.bottom + 1) { clear(); return false; }
    const width = rect.width / sx, height = rect.height / sy;
    Object.assign(surface.style, {
      left: `${(rect.left - bounds.left) / sx - root.clientLeft + root.scrollLeft}px`,
      top: `${(rect.top - bounds.top) / sy - root.clientTop + root.scrollTop}px`,
      width: `${width}px`, height: `${height}px`,
    });
    // CSS custom properties must use setProperty; assigning JS fields leaves
    // calc() unresolved and puts the label's first letters underneath the cap.
    surface.style.setProperty('--rail-cap-width', `${width}px`);
    surface.style.setProperty('--rail-label-limit', `${Math.max(width, (Math.min(bounds.right, innerWidth) - rect.left) / sx - 8)}px`);
    const text = owner.getAttribute('aria-label') || '';
    const description = owner.getAttribute('aria-description');
    const value = description ? `${text} — ${description}` : text;
    if (label.textContent !== value) label.textContent = value;
    return true;
  };
  const follow = () => {
    if (!position()) return;
    surface.classList.add('is-open');
    frame = requestAnimationFrame(follow);
  };
  const show = next => {
    if (next === owner) return;
    clear(); owner = next;
    cap.replaceChildren(...[...owner.childNodes].map(node => node.cloneNode(true)));
    root.append(surface);
    if (!position()) return;
    // Establish the collapsed state, then slide out immediately (no hover delay).
    surface.getBoundingClientRect();
    frame = requestAnimationFrame(follow);
  };
  const enter = event => {
    if (event.pointerType === 'touch' || event.buttons) { clear(); return; }
    if (surface.contains(event.target)) return;
    const next = event.target.closest?.(selector);
    if (next && root.contains(next)) show(next); else clear();
  };
  const focus = event => {
    const next = event.target.closest?.(selector);
    if (next && next.matches(':focus-visible')) show(next);
  };
  const leave = event => { if (!surface.contains(event.relatedTarget)) clear(); };
  const key = event => { if (event.key === 'Escape') clear(); };
  label.addEventListener('click', event => { event.stopPropagation(); const button = owner; clear(); button?.click(); });
  root.addEventListener('pointerover', enter, true);
  root.addEventListener('pointerleave', clear);
  root.addEventListener('focusin', focus);
  root.addEventListener('focusout', leave);
  root.addEventListener('scroll', clear, true);
  root.addEventListener('keydown', key);
  window.addEventListener('blur', clear);
  return () => {
    clear();
    root.removeEventListener('pointerover', enter, true);
    root.removeEventListener('pointerleave', clear);
    root.removeEventListener('focusin', focus);
    root.removeEventListener('focusout', leave);
    root.removeEventListener('scroll', clear, true);
    root.removeEventListener('keydown', key);
    window.removeEventListener('blur', clear);
  };
}
