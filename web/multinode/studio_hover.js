const controls = 'button, [role=button], [role=option], [role=tab], [role=switch], a[href], summary, select, input[type=color], .ro-presetbtn, .ro-iconbtn, .ro-pillbtn, .ro-editbtn, .ro-slot:not(.ro-outpaint-anchor-slot), .ro-studio-switch, .ro-btn, .ro-chip, .ro-format-trigger, .ro-format-option, .ro-toggle-row, .ro-models-head, .rms-ic-layer-row, .rms-ic-layer-action, .rp-switch, .pe-toggle';
const disabled = ':disabled, [disabled], [aria-disabled=true], .is-disabled, .is-locked, .is-dragging';

// One root-level surface can follow controls inside clipped panes and Shadow DOM.
export function installStudioHover(root) {
  const glow = document.createElement('div');
  glow.className = 'ro-hover-feedback';
  glow.setAttribute('aria-hidden', 'true');
  root.append(glow);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Set();
  let owner = null, frame = 0, pointer = null, motion = null, hitRect = null;
  const animate = (element, from, to) => {
    const animation = element.animate([{translate:from},{translate:to}], {duration:180,easing:'cubic-bezier(.3,.9,.4,1)',fill:'forwards'});
    animations.add(animation);
    return animation;
  };
  const clear = () => {
    if (motion) {
      const { element, animation, rest } = motion;
      const current = getComputedStyle(element).translate;
      animation.cancel(); animations.delete(animation);
      if (element.isConnected && !reducedMotion.matches) {
        const returning = animate(element, current, rest);
        returning.onfinish = () => { returning.cancel(); animations.delete(returning); };
      }
      motion = null;
    }
    owner?.classList.remove('ro-hover-lift');
    owner = null;
    glow.style.opacity = '0';
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const paint = () => {
    if (!owner?.isConnected || owner.matches(disabled) || owner.querySelector('input:disabled,select:disabled')) { clear(); return; }
    let hit = document.elementFromPoint(pointer.x, pointer.y);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(pointer.x, pointer.y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    const inside = hitRect && pointer.x >= hitRect.left && pointer.x < hitRect.right && pointer.y >= hitRect.top && pointer.y < hitRect.bottom;
    if (!owner.contains(hit) && !(inside && owner.parentElement?.contains(hit))) { clear(); return; }
    const rect = owner.getBoundingClientRect(), bounds = root.getBoundingClientRect();
    const sx = bounds.width / root.offsetWidth, sy = bounds.height / root.offsetHeight;
    const style = getComputedStyle(owner);
    Object.assign(glow.style, {
      left: `${(rect.left - bounds.left) / sx - root.clientLeft + root.scrollLeft}px`,
      top: `${(rect.top - bounds.top) / sy - root.clientTop + root.scrollTop}px`,
      width: `${rect.width / sx}px`, height: `${rect.height / sy}px`,
      // Transparent fields/labels may have no surface radius. Their feedback
      // still uses the shared control shape, including inside editor shadows.
      borderRadius: style.borderRadius === '0px' ? 'var(--studio-control-radius,16px)' : style.borderRadius, opacity: '1',
    });
    frame = requestAnimationFrame(paint);
  };
  const enter = event => {
    if (event.pointerType === 'touch' || event.buttons) { clear(); return; }
    const path = event.composedPath();
    const local = path.slice(0, path.indexOf(root));
    // A layer's thumbnail and name are one row target, not a nested pill.
    const control = local.find(el => el instanceof Element && el.matches(controls) && !el.matches('.rms-ic-layer-main'));
    const next = control?.closest('.ro-launch-picker') || control;
    pointer = { x: event.clientX, y: event.clientY };
    if (next === owner) return;
    if (owner && !next && hitRect && pointer.x >= hitRect.left && pointer.x < hitRect.right && pointer.y >= hitRect.top && pointer.y < hitRect.bottom) return;
    clear();
    // Flat prompt tabs already have hover colors and keyboard focus rings.
    // Keep their surface stationary, without a second floating glow outline.
    const flatPromptCard = root.dataset.studioLayout === '001'
      && next?.matches('.ro-forge-cards .ro-action-chip, .ro-forge-cards .ro-forge-custom-prompt');
    if (!next || flatPromptCard || next.matches('.ro-rail-modes .ro-rail-btn') || next.matches(disabled) || next.querySelector('input:disabled,select:disabled')) return;
    owner = next;
    hitRect = owner.getBoundingClientRect();
    owner.classList.add('ro-hover-lift');
    if (!reducedMotion.matches) {
      // Move the glyph where possible, keeping the control's hit area stationary.
      const element = [...owner.querySelectorAll('.ro-studio-glyph,.rms-ic-phosphor,i,svg')].find(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0) || owner;
      for (const animation of animations) if (animation.effect.target === element) { animation.cancel(); animations.delete(animation); }
      const rest = getComputedStyle(element).translate;
      motion = { element, rest, animation: animate(element, rest, '0 -1px') };
    }
    paint();
  };
  root.addEventListener('pointerover', enter, true);
  root.addEventListener('pointermove', enter, true);
  root.addEventListener('pointerup', enter, true);
  root.addEventListener('pointerleave', clear);
  root.addEventListener('pointerdown', clear, true);
  window.addEventListener('blur', clear);
  return () => {
    clear();
    for (const animation of animations) animation.cancel();
    animations.clear();
    root.removeEventListener('pointerover', enter, true);
    root.removeEventListener('pointermove', enter, true);
    root.removeEventListener('pointerup', enter, true);
    root.removeEventListener('pointerleave', clear);
    root.removeEventListener('pointerdown', clear, true);
    window.removeEventListener('blur', clear);
    glow.remove();
  };
}
