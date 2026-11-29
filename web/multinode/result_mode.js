// Gallery history has no per-run state. Its output folder identifies the mode.
const MODES = new Set(['t2i','i2i','inpaint','outpaint','compose','paint','faceswap','controlnet','room_3d','upscale']);
export function resultMode(item, fallback = '') {
  if (MODES.has(item?.mode)) return item.mode;
  const parts = String(item?.subfolder || '').replaceAll('\\', '/').split('/').filter(Boolean);
  const root = parts.findIndex(part => part.toLowerCase() === 'multinode');
  const folderMode = root >= 0 ? parts[root + 1] : '';
  if (MODES.has(folderMode)) return folderMode;
  return MODES.has(fallback) ? fallback : '';
}
