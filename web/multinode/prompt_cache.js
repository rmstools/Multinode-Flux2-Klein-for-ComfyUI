// Bridge scalars are known before queueing. Keeping loaders linked to the whole
// params_json makes a new seed/image invalidate their ComfyUI cache entries.
const MODEL_FIELDS = [
  "diffusion_model", "clip", "vae",
  "lora_1", "lora_1_strength", "lora_2", "lora_2_strength", "lora_3", "lora_3_strength",
];
const SCALAR_FIELDS = new Map([
  ...MODEL_FIELDS.map((name, slot) => [slot, name]),
  [16, "text"],
]);
const STRENGTHS = new Set(["lora_1_strength", "lora_2_strength", "lora_3_strength"]);

export function inlineBridgeModelSettings(prompt) {
  const values = new Map();
  for (const [id, node] of Object.entries(prompt)) {
    if (node.class_type !== "RMSBridgeInput") continue;
    const params = JSON.parse(node.inputs.params_json);
    const slots = new Map();
    for (const [slot, field] of SCALAR_FIELDS) {
      if (!Object.hasOwn(params, field)) continue;
      const value = params[field];
      if (STRENGTHS.has(field)) {
        if (value != null && Number.isFinite(Number(value))) slots.set(slot, Number(value));
      } else if (value == null || typeof value === "string") {
        slots.set(slot, value || "");
      }
    }
    values.set(id, slots);
  }
  for (const node of Object.values(prompt)) {
    for (const [field, link] of Object.entries(node.inputs || {})) {
      if (!Array.isArray(link) || link.length !== 2) continue;
      const slots = values.get(String(link[0]));
      if (slots?.has(link[1])) node.inputs[field] = slots.get(link[1]);
    }
  }
}
