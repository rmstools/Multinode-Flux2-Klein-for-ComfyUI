// Only generated thumbnails are warmed; old history and originals stay on demand.
export class GalleryThumbnailCache {
  constructor({ capacity = 60, concurrency = 2, createImage = () => new Image() } = {}) {
    this.capacity = capacity;
    this.concurrency = concurrency;
    this.createImage = createImage;
    this.entries = new Map();
    this.active = new Set();
    this.disposed = false;
  }

  warm(urls) {
    if (this.disposed) return;
    for (const url of urls) {
      if (!url || this.entries.has(url)) continue;
      this.entries.set(url, { url, image: null, ready: false });
    }
    while (this.entries.size > this.capacity) this.remove(this.entries.keys().next().value, false);
    this.pump();
  }

  pump() {
    if (this.disposed) return;
    for (const entry of this.entries.values()) {
      if (this.active.size >= this.concurrency) break;
      if (entry.image) continue;
      const image = entry.image = this.createImage();
      this.active.add(entry);
      image.decoding = 'async';
      image.onload = async () => {
        try {
          await image.decode();
          this.finish(entry, true);
        } catch { this.finish(entry, false); }
      };
      image.onerror = () => this.finish(entry, false);
      image.src = entry.url;
    }
  }

  finish(entry, ready) {
    if (!this.active.delete(entry)) return;
    entry.image.onload = entry.image.onerror = null;
    entry.ready = ready;
    if (!ready) this.entries.delete(entry.url);
    this.pump();
  }

  // Transfer the decoded element to its card, without another fetch or decode.
  take(url) {
    const entry = this.entries.get(url);
    if (!entry?.ready) return null;
    this.entries.delete(url);
    return entry.image;
  }

  remove(url, pump = true) {
    const entry = this.entries.get(url);
    if (!entry) return;
    this.entries.delete(url);
    this.active.delete(entry);
    if (entry.image) {
      entry.image.onload = entry.image.onerror = null;
      entry.image.removeAttribute('src');
    }
    if (pump) this.pump();
  }

  dispose() {
    this.disposed = true;
    for (const url of this.entries.keys()) this.remove(url, false);
  }
}
