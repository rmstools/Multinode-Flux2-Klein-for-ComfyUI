// Apply after bridge scalar inlining, only to the queued graph. Saved workflows
// and the normal safetensors loader/cache path remain unchanged.
export function routeGGUFLoaders(prompt) {
  for (const node of Object.values(prompt)) {
    const inputs = node.inputs || {};
    if (node.class_type === "UNETLoader" && isGGUF(inputs.unet_name)) {
      node.class_type = "RMSMultinodeGGUFModelLoader";
      delete inputs.weight_dtype;
    } else if (node.class_type === "CLIPLoader" && isGGUF(inputs.clip_name)) {
      node.class_type = "RMSMultinodeGGUFCLIPLoader";
    }
  }
}

function isGGUF(name) {
  return typeof name === "string" && name.toLowerCase().endsWith(".gguf");
}
