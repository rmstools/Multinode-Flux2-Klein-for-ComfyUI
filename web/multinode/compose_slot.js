// Legacy projects use layer order; new imports keep their order across reordering.
export function composeSlotLayer(layers, boundary, asContext) {
  let selected = null, newest = -1;
  layers.forEach((layer, index) => {
    if ((index < boundary) !== asContext || layer.visible === false) return;
    if (!layer.dataURL && !layer.imageSrc && !layer.src) return;
    const order = Number(layer.importOrder) || index + 1;
    if (order >= newest) { selected = layer; newest = order; }
  });
  return selected;
}
export function nextComposeImportOrder(layers) {
  return layers.reduce((max, layer, index) => Math.max(max, Number(layer.importOrder) || index + 1), 0) + 1;
}
