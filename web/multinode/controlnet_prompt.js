// RefControl's model cards use different triggers for Depth and Pose v2.
const DEPTH_TRIGGER = "refcontrol";
const POSE_TRIGGER = "apply pose from image 1 with reference from image 2";
const POSE_PATTERN = /\bapply\s+pose\s+from\s+image\s+1\s+with\s+reference\s+from\s+image\s+2\b/i;
const LEADING_TRIGGER = /^(?:refcontrol|apply\s+pose\s+from\s+image\s+1\s+with\s+reference\s+from\s+image\s+2)(?:\s*[,;:.]\s*|\s*$|\s*\n\s*)/i;

export function controlnetTrigger(layersJson) {
  let layers;
  try { layers = JSON.parse(layersJson || "{}"); } catch { layers = {}; }
  // Match control_depth_mode(): the same flag selects the map and LoRA.
  return layers?.depth?.v ? DEPTH_TRIGGER : POSE_TRIGGER;
}

export function controlnetPrompt(text, layersJson) {
  const trigger = controlnetTrigger(layersJson);
  const original = String(text || "").trim();
  const present = trigger === DEPTH_TRIGGER ? /\brefcontrol\b/i : POSE_PATTERN;
  // Refresh a leading trigger from an older card/run, keeping the description.
  // Saved manual text and custom cards themselves are never rewritten.
  const description = original.replace(LEADING_TRIGGER, "");
  if (present.test(description)) return description;
  return [trigger, description].filter(Boolean).join(", ");
}
