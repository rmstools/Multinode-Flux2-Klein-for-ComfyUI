import { app } from "../../scripts/app.js";

// Stable serialized widget order for RMSMultinodeInpaintCrop. Saved LiteGraph workflows
// store widget values positionally, so schema changes need an owner-side
// migration even though API-format workflows use named inputs.
const CROP_WIDGET_DEFAULTS = [
  "bilinear", "bicubic", false, false, 0, true, 1024, 1024,
  "0", "gpu (much faster)", false, 16, 64, 1, 32,
];

function normalizeCropWidgetValues(values) {
  if (!Array.isArray(values)) return [...CROP_WIDGET_DEFAULTS];

  // Before the paint/object split, the four object controls occupied widget
  // slots 3, 5, 7 and 14. Never assign that legacy positional payload to the
  // newer local paint controls.
  const legacy = typeof values[3] === "number" && typeof values[8] === "boolean";
  if (legacy) {
    return [
      values[0] ?? "bilinear",
      values[1] ?? "bicubic",
      Boolean(values[2]),
      Boolean(values[4]),
      Number.isFinite(values[6]) ? values[6] : 0,
      Boolean(values[8]),
      Number.isFinite(values[9]) ? values[9] : 1024,
      Number.isFinite(values[10]) ? values[10] : 1024,
      typeof values[11] === "string" ? values[11] : "0",
      typeof values[12] === "string" ? values[12] : "gpu (much faster)",
      Boolean(values[13]),
      16, 64, 1, 32,
    ];
  }

  const current = values.length >= CROP_WIDGET_DEFAULTS.length
    && typeof values[3] === "boolean"
    && typeof values[4] === "number"
    && typeof values[5] === "boolean"
    && Number.isFinite(values[6])
    && Number.isFinite(values[7])
    && typeof values[8] === "string"
    && typeof values[9] === "string"
    && typeof values[10] === "boolean"
    && Number.isFinite(values[11])
    && Number.isFinite(values[12])
    && Number.isFinite(values[13])
    && Number.isFinite(values[14]);
  return current ? values : [...CROP_WIDGET_DEFAULTS];
}

function installCropWidgetMigration(node) {
  const originalConfigure = node.onConfigure;
  node.onConfigure = function (info) {
    if (info && Array.isArray(info.widgets_values)) {
      info.widgets_values = normalizeCropWidgetValues(info.widgets_values);
    }
    return originalConfigure?.apply(this, arguments);
  };
}

app.registerExtension({
  name: "RMS.Multinode.InpaintCropStitch",
  nodeCreated(node) {
    if (["RMSMultinodeInpaintCrop", "RMSMultinodeComposeCrop"].includes(node.comfyClass)) installCropWidgetMigration(node);
  },
});

export { CROP_WIDGET_DEFAULTS, normalizeCropWidgetValues };
