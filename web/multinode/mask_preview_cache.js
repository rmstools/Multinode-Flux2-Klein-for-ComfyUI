// Cache only the grayscale-to-alpha conversion. Source image edits are always
// composited afresh, so painting never reuses a stale masked image.
export class MaskPreviewCache {
  constructor(convert, maxBytes = 256 * 1024 * 1024) {
    this.convert = convert;
    this.maxBytes = maxBytes;
    this.entries = new Map();
    this.bytes = 0;
    this.frameLayers = null;
  }

  renderFrame(draw) {
    const previous = this.frameLayers;
    this.frameLayers = previous || new Set();
    try { return draw(); }
    finally { this.frameLayers = previous; }
  }

  get(layer, source, width, height) {
    width = Math.max(1, Math.round(width || source?.width || 1));
    height = Math.max(1, Math.round(height || source?.height || 1));
    const revision = layer.maskRasterVersion || 0;
    const entry = this.entries.get(layer);
    if (entry && entry.source === source && entry.width === width && entry.height === height &&
        entry.dirty && entry.pendingRevision === revision) {
      this.convert(source, width, height, entry.canvas, entry.dirty);
      entry.revision = revision;
      entry.dirty = null;
    }
    if (entry && entry.source === source && entry.width === width &&
        entry.height === height && entry.revision === revision) {
      this.entries.delete(layer);
      this.entries.set(layer, entry);
      this.frameLayers?.add(layer);
      return entry.canvas;
    }
    this.delete(layer);
    const bytes = width * height * 4;
    if (bytes <= this.maxBytes) {
      for (const candidate of this.entries.keys()) {
        if (this.bytes + bytes <= this.maxBytes) break;
        // A sequential scene scan must not evict masks already used this frame.
        // Otherwise a working set just above the budget misses on every layer.
        if (!this.frameLayers?.has(candidate)) this.delete(candidate);
      }
    }
    const canvas = this.convert(source, width, height);
    if (this.bytes + bytes <= this.maxBytes) {
      this.entries.set(layer, {source, width, height, revision, canvas, bytes});
      this.bytes += bytes;
      this.frameLayers?.add(layer);
    }
    return canvas;
  }

  release(layer, canvas) {
    if (this.entries.get(layer)?.canvas !== canvas) canvas.width = canvas.height = 1;
  }

  invalidateRegion(layer, source, rect) {
    const entry = this.entries.get(layer), revision = layer.maskRasterVersion || 0;
    if (!entry || entry.source !== source || !rect ||
        (entry.pendingRevision ?? entry.revision) !== revision - 1) return;
    const previous = entry.dirty || rect;
    const x = Math.min(previous.x, rect.x), y = Math.min(previous.y, rect.y);
    const right = Math.max(previous.x + previous.width, rect.x + rect.width);
    const bottom = Math.max(previous.y + previous.height, rect.y + rect.height);
    entry.dirty = {x, y, width: right-x, height: bottom-y};
    entry.pendingRevision = revision;
  }

  delete(layer) {
    const entry = this.entries.get(layer);
    if (!entry) return;
    this.entries.delete(layer);
    this.bytes -= entry.bytes;
    // These canvases belong exclusively to this cache.
    entry.canvas.width = entry.canvas.height = 1;
  }

  retain(layers) {
    const live = new Set(layers);
    for (const layer of this.entries.keys()) if (!live.has(layer)) this.delete(layer);
  }

  clear() {
    for (const layer of this.entries.keys()) this.delete(layer);
  }
}
