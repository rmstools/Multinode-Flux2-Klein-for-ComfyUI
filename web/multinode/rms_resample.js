/**
 * One resampling rule for every Multinode *image* resize.
 *
 * The backend already downscales with Pillow's LANCZOS everywhere: directly in
 * `internal_nodes/compositor.py` and through `comfy.utils.common_upscale`
 * (whose "lanczos" branch is Pillow) in `bridge_nodes.py`. The browser used to
 * hand the same job to canvas `drawImage`, so one "Resize to" preset produced a
 * different picture depending on which side of the wire it ran on — visibly so
 * on a large downscale, where the canvas filter aliases and Lanczos does not.
 *
 * This module reimplements Pillow's resampler (`ImagingResample`, separable
 * horizontal-then-vertical passes, kernel support scaled by the reduction
 * factor, 8-bit intermediate) so both sides agree.
 *
 * Masks deliberately do NOT go through here. A binary mask is nearest-sampled
 * (`exportMaskBlob` in multinode.js) and the compositor uses BILINEAR, because
 * a Lanczos kernel rings around a hard mask edge and a ringing mask leaks.
 */

/** Lanczos-3: the `a` Pillow uses for `Image.Resampling.LANCZOS`. */
export const LANCZOS_SUPPORT = 3;

function lanczosKernel(value) {
  const x = value < 0 ? -value : value;
  if (x === 0) return 1;
  if (x >= LANCZOS_SUPPORT) return 0;
  const pix = Math.PI * x;
  return (Math.sin(pix) / pix) * (Math.sin(pix / LANCZOS_SUPPORT) / (pix / LANCZOS_SUPPORT));
}

/**
 * Pillow's per-axis coefficient table (`precompute_coeffs`).
 *
 * When shrinking, the kernel is stretched by the reduction factor so every
 * source pixel contributes — that is what makes Lanczos an area-correct
 * downscale instead of point sampling with a sharpening kernel.
 */
export function lanczosAxisWeights(sourceSize, targetSize) {
  const scale = sourceSize / targetSize;
  const filterScale = scale < 1 ? 1 : scale;
  const support = LANCZOS_SUPPORT * filterScale;
  const kernelSize = Math.ceil(support) * 2 + 1;
  const weights = new Float32Array(targetSize * kernelSize);
  const starts = new Int32Array(targetSize);
  const counts = new Int32Array(targetSize);

  for (let index = 0; index < targetSize; index += 1) {
    const center = (index + 0.5) * scale;
    let min = Math.floor(center - support + 0.5);
    let max = Math.floor(center + support + 0.5);
    if (min < 0) min = 0;
    if (max > sourceSize) max = sourceSize;
    const count = max - min;
    const base = index * kernelSize;
    let total = 0;
    for (let k = 0; k < count; k += 1) {
      const weight = lanczosKernel((k + min - center + 0.5) / filterScale);
      weights[base + k] = weight;
      total += weight;
    }
    if (total !== 0) {
      for (let k = 0; k < count; k += 1) weights[base + k] /= total;
    }
    starts[index] = min;
    counts[index] = count;
  }

  return { weights, starts, counts, kernelSize };
}

function clamp8(value) {
  const rounded = Math.round(value);
  if (rounded < 0) return 0;
  if (rounded > 255) return 255;
  return rounded;
}

function resampleHorizontal(source, sourceWidth, height, targetWidth) {
  const { weights, starts, counts, kernelSize } = lanczosAxisWeights(sourceWidth, targetWidth);
  const out = new Uint8ClampedArray(targetWidth * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sourceRow = y * sourceWidth * 4;
    const targetRow = y * targetWidth * 4;
    for (let x = 0; x < targetWidth; x += 1) {
      const base = x * kernelSize;
      const start = sourceRow + starts[x] * 4;
      const count = counts[x];
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < count; k += 1) {
        const weight = weights[base + k];
        const pixel = start + k * 4;
        r += source[pixel] * weight;
        g += source[pixel + 1] * weight;
        b += source[pixel + 2] * weight;
        a += source[pixel + 3] * weight;
      }
      const target = targetRow + x * 4;
      out[target] = clamp8(r);
      out[target + 1] = clamp8(g);
      out[target + 2] = clamp8(b);
      out[target + 3] = clamp8(a);
    }
  }
  return out;
}

function resampleVertical(source, width, sourceHeight, targetHeight) {
  const { weights, starts, counts, kernelSize } = lanczosAxisWeights(sourceHeight, targetHeight);
  const out = new Uint8ClampedArray(width * targetHeight * 4);
  const stride = width * 4;
  for (let y = 0; y < targetHeight; y += 1) {
    const base = y * kernelSize;
    const start = starts[y];
    const count = counts[y];
    const targetRow = y * stride;
    for (let x = 0; x < width; x += 1) {
      const column = x * 4;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < count; k += 1) {
        const weight = weights[base + k];
        const pixel = (start + k) * stride + column;
        r += source[pixel] * weight;
        g += source[pixel + 1] * weight;
        b += source[pixel + 2] * weight;
        a += source[pixel + 3] * weight;
      }
      const target = targetRow + column;
      out[target] = clamp8(r);
      out[target + 1] = clamp8(g);
      out[target + 2] = clamp8(b);
      out[target + 3] = clamp8(a);
    }
  }
  return out;
}

/**
 * Resize RGBA bytes with Lanczos-3. Returns the source array untouched when the
 * requested size is the current one, so callers can keep the original upload.
 */
export function lanczosResizeRgba(source, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const sw = Math.max(0, Math.round(Number(sourceWidth) || 0));
  const sh = Math.max(0, Math.round(Number(sourceHeight) || 0));
  const tw = Math.max(0, Math.round(Number(targetWidth) || 0));
  const th = Math.max(0, Math.round(Number(targetHeight) || 0));
  if (!sw || !sh || !tw || !th) throw new Error("lanczosResizeRgba: sizes must be positive");
  if (source.length < sw * sh * 4) throw new Error("lanczosResizeRgba: source is shorter than its size");
  if (sw === tw && sh === th) return source;

  // Pillow runs the two passes over an 8-bit intermediate; matching that keeps
  // the browser result within a rounding step of the backend instead of
  // accumulating a second round of ringing in float.
  let pixels = source;
  if (tw !== sw) pixels = resampleHorizontal(pixels, sw, sh, tw);
  if (th !== sh) pixels = resampleVertical(pixels, tw, sh, th);
  return pixels;
}

/**
 * Canvas-level convenience: draw `image` into a new canvas of the requested
 * size using the shared Lanczos path rather than the browser's own filter.
 */
export function lanczosResizeToCanvas(image, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const source = document.createElement("canvas");
  source.width = sourceWidth;
  source.height = sourceHeight;
  source.getContext("2d").drawImage(image, 0, 0, sourceWidth, sourceHeight);
  const sourceData = source.getContext("2d").getImageData(0, 0, sourceWidth, sourceHeight);

  const resized = lanczosResizeRgba(sourceData.data, sourceWidth, sourceHeight, targetWidth, targetHeight);
  const target = document.createElement("canvas");
  target.width = targetWidth;
  target.height = targetHeight;
  target.getContext("2d").putImageData(new ImageData(resized, targetWidth, targetHeight), 0, 0);
  return target;
}
