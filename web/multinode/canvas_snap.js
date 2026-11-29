export function snapDimension(value, step) {
  const size = Math.max(1, Math.round(Number(value) || 1));
  step = Math.max(0, Math.round(Number(step) || 0));
  return step > 1 ? Math.min(size, Math.max(step, Math.floor(size / step) * step)) : size;
}

export function snapDimensions(size, step) {
  return size ? { w: snapDimension(size.w, step), h: snapDimension(size.h, step) } : null;
}

export function snapCrop(size, step) {
  if (!size) return null;
  const target = snapDimensions(size, step);
  return target.w === size.w && target.h === size.h ? null
    : { width: target.w / size.w, height: target.h / size.h,
        x: Math.floor((size.w - target.w) / 2) / size.w,
        y: Math.floor((size.h - target.h) / 2) / size.h };
}

// Clip only the presentation. The original pixels, masks and editor coordinates stay intact.
const previousStyles = new WeakMap();
export function applySnapPreview(element, crop) {
  const previous = previousStyles.get(element);
  if (previous) {
    for (const [key, value, priority] of previous) {
      if (value) element.style.setProperty(key, value, priority);
      else element.style.removeProperty(key);
    }
    previousStyles.delete(element);
  }
  delete element.dataset.snapCrop;
  if (!crop) return;
  const w = element.naturalWidth || element.width, h = element.naturalHeight || element.height;
  const viewport = element.parentElement;
  if (!w || !h || !viewport?.clientWidth || !viewport.clientHeight) return;
  const cw = w * crop.width, ch = h * crop.height;
  const x = w * crop.x, y = h * crop.y;
  const scale = Math.min(viewport.clientWidth / cw, viewport.clientHeight / ch);
  const left = (viewport.clientWidth - cw * scale) / 2 - x * scale;
  const top = (viewport.clientHeight - ch * scale) / 2 - y * scale;
  const values = {
    width: `${w * scale}px`, height: `${h * scale}px`, 'max-width': 'none', 'max-height': 'none',
    left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto',
    // Navigation is measured from the viewport, including the fitted image's inset.
    'transform-origin': `${-left}px ${-top}px`,
    'object-fit': 'fill', 'clip-path': `inset(${y * scale}px ${(w - cw - x) * scale}px ${(h - ch - y) * scale}px ${x * scale}px)`,
  };
  previousStyles.set(element, Object.keys(values).map(key => [key, element.style.getPropertyValue(key), element.style.getPropertyPriority(key)]));
  for (const [key, value] of Object.entries(values)) element.style.setProperty(key, value, 'important');
  element.dataset.snapCrop = `${crop.width},${crop.height},${crop.x},${crop.y}`;
}

export async function croppedComparisonSource(url, crop) {
  if (!url || !crop) return url;
  const image = new Image(); image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * crop.width));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * crop.height));
  canvas.getContext('2d').drawImage(image, -image.naturalWidth * crop.x, -image.naturalHeight * crop.y);
  return canvas.toDataURL('image/png');
}
