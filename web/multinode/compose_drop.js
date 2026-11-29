export function composeDropRole(viewport, event) {
  const rect = viewport.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? 'reference' : 'context';
}
export function createComposeDropZones(viewport, enabled) {
  return createImageDropZones(viewport, () => enabled() ? imageDropSlots('compose') : []);
}

export function imageDropSlots(mode, needs = {}) {
  if (mode === 'compose') return [
    { role: 'reference', label: 'Reference' }, { role: 'context', label: 'Context' },
  ];
  if (mode === 'controlnet') return [
    { role: 'source', label: 'Reference Pose' }, { role: 'reference', label: 'Source' },
  ];
  if (needs.image && needs.reference) return [
    { role: 'reference', label: 'Reference' }, { role: 'source', label: 'Source' },
  ];
  if (mode === 'paint') return [{ role: 'source', label: 'Layer' }];
  return needs.image ? [{ role: 'source', label: 'Source' }] : [];
}

export function createImageDropZones(viewport, getSlots) {
  let overlay;
  return {
    role(event) {
      const slots = getSlots();
      const rect = viewport.getBoundingClientRect();
      const index = event.clientY < rect.top + rect.height / 2 ? 0 : slots.length - 1;
      return slots[index]?.role || null;
    },
    update(event) {
      const slots = getSlots();
      if (!slots.length) return this.clear();
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'ro-compose-drop-zones';
        viewport.appendChild(overlay);
      }
      const key = JSON.stringify(slots);
      if (overlay.dataset.slots !== key) {
        overlay.replaceChildren();
        overlay.dataset.slots = key;
        overlay.style.gridTemplateRows = `repeat(${slots.length}, 1fr)`;
        for (const { role, label } of slots) {
          const zone = document.createElement('div');
          zone.dataset.role = role;
          zone.textContent = label;
          overlay.appendChild(zone);
        }
      }
      overlay.hidden = false;
      overlay.dataset.active = this.role(event);
      for (const zone of overlay.children) zone.classList.toggle('is-active', zone.dataset.role === overlay.dataset.active);
      viewport.classList.add('ro-compose-drop-active');
    },
    clear() {
      if (overlay) overlay.hidden = true;
      viewport.classList.remove('ro-compose-drop-active');
    },
  };
}
