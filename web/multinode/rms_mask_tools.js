export function isMaskInvertShortcut(event) {
  return !!event
    && (event.ctrlKey || event.metaKey)
    && !event.altKey
    && !event.shiftKey
    && event.code === "KeyI";
}

export function invertOpaqueMaskPixels(pixels) {
  if (!pixels || typeof pixels.length !== "number") return pixels;
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    pixels[index] = 255 - pixels[index];
    pixels[index + 1] = 255 - pixels[index + 1];
    pixels[index + 2] = 255 - pixels[index + 2];
    // Layer masks are stored as opaque grayscale images. Keeping them opaque
    // avoids transparent pixels being interpreted differently by previews,
    // the compositor renderer and the backend mask loader.
    pixels[index + 3] = 255;
  }
  return pixels;
}
