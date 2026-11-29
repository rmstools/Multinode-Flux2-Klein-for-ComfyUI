// Copyright (c) 2026 RMS. Saved editor assets are independent of model choice.
export const NATIVE_DEPTH = "depth_anything_3";
export const NATIVE_DEPTH_CKPT = "depth_anything_3_mono_large.safetensors";
export const NATIVE_SAM = "sam3.1_multiplex_fp16.safetensors";
const oldDepth = new Set(["depth_anything_v1", "depth_anything_v2", "midas", "zoe", "leres"]);

export function nativeSamName(name) {
  const value = String(name || "");
  return !value || /(?:^|[/\\])sam2?(?:[._/\\-]|$)/i.test(value) && !/sam3/i.test(value)
    ? NATIVE_SAM : value;
}

export function migrateNativeModels(params, mode) {
  if (mode === "controlnet" && (!params.control_depth_model || oldDepth.has(params.control_depth_model))) {
    params.control_depth_model = NATIVE_DEPTH;
    params.control_depth_ckpt = NATIVE_DEPTH_CKPT;
  }
  if (mode === "compose") params.compositor_detector = nativeSamName(params.compositor_detector);
  return params;
}
