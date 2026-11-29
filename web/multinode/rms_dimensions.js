/**
 * Output-size arithmetic shared by the Multinode viewport and mode badges.
 *
 * Lifted out of buildUI() so the pure size functions depend on no `state`, no
 * `current` and no DOM. The callers that do need editor state
 * (plannedOutputDimensions, rememberResultDimensions) stay where they are and
 * call into this module.
 *
 * A "dimensions" value is `{ w, h }` with positive integers, or null.
 */

/** Normalise a width/height pair; null when either side is not positive. */
export function validImageDimensions(width, height) {
  const w = Math.round(Number(width) || 0);
  const h = Math.round(Number(height) || 0);
  return w > 0 && h > 0 ? { w, h } : null;
}

/** Read the intrinsic size of an <img>/<video>/canvas, or of a {img} wrapper. */
export function dimensionsFromImage(image) {
  const element = image?.img || image;
  return validImageDimensions(
    element?.naturalWidth || element?.videoWidth || element?.width,
    element?.naturalHeight || element?.videoHeight || element?.height,
  );
}

export function formatImageDimensions(dimensions) {
  return dimensions ? `${dimensions.w}×${dimensions.h}` : "";
}

/** Resize to an exact longer edge while preserving aspect ratio.
 * A missing/zero preset deliberately means "Original".
 */
export function resizeToLongEdgeDimensions(dimensions, targetLongEdge, round = Math.round) {
  if (!dimensions) return null;
  const target = Math.max(0, Math.round(Number(targetLongEdge) || 0));
  if (!target) return { w: dimensions.w, h: dimensions.h };
  if (dimensions.w >= dimensions.h) {
    return { w: target, h: Math.max(1, round(dimensions.h * target / dimensions.w)) };
  }
  return { w: Math.max(1, round(dimensions.w * target / dimensions.h)), h: target };
}

// ComfyUI's Python resize nodes round exact half-pixels to the even integer.
export function roundHalfEven(value) {
  const lower = Math.floor(value);
  return value - lower === 0.5 ? lower + lower % 2 : Math.round(value);
}

/** Rescale to a megapixel budget, preserving aspect ratio. */
export function scaleDimensionsToPixels(dimensions, megapixels) {
  if (!dimensions) return null;
  const targetPixels = Math.max(1, Number(megapixels) || 1) * 1_000_000;
  const scale = Math.sqrt(targetPixels / (dimensions.w * dimensions.h));
  return validImageDimensions(dimensions.w * scale, dimensions.h * scale);
}

/** I2I target size: a pixel budget in 1024² units, aligned down to 16px. */
export function i2iOutputDimensions(dimensions, totalPixels) {
  if (!dimensions) return null;
  const targetPixels = Math.max(0.01, Number(totalPixels) || 1.5) * 1024 * 1024;
  const scale = Math.sqrt(targetPixels / (dimensions.w * dimensions.h));
  const align = (value) => Math.max(16, Math.floor(Math.round(value) / 16) * 16);
  return validImageDimensions(align(dimensions.w * scale), align(dimensions.h * scale));
}

/** Megapixels of an image, clamped to the range the I2I slider offers. */
export function totalPixelsFromImage(dimensions) {
  if (!dimensions) return 1.5;
  const megapixels = dimensions.w * dimensions.h / (1024 * 1024);
  return Math.max(0.5, Math.min(4, Math.round(megapixels * 10) / 10));
}

/** Room 3D renders from a camera, so the aspect comes from the saved scene. */
export function outputDimensionsForRoom(sceneJson, targetLongEdge) {
  try {
    const scene = typeof sceneJson === "string" ? JSON.parse(sceneJson || "{}") : (sceneJson || {});
    const cameras = Array.isArray(scene.cameras) ? scene.cameras : [];
    const selected = scene.selected_object;
    const active = Number.isInteger(scene.active_camera_index) ? cameras[scene.active_camera_index] : null;
    const camera = active || (selected?.type === "camera" ? cameras[selected.index] : null) || cameras[0];
    const aspect = ({ "16:9": [16, 9], "4:3": [4, 3], "1:1": [1, 1], "3:4": [3, 4], "9:16": [9, 16] })[camera?.aspect || "16:9"] || [16, 9];
    const preview = aspect[0] >= aspect[1]
      ? { w: 2000, h: Math.round(2000 * aspect[1] / aspect[0]) }
      : { w: Math.round(2000 * aspect[0] / aspect[1]), h: 2000 };
    return resizeToLongEdgeDimensions(preview, targetLongEdge, roundHalfEven);
  } catch { return null; }
}
