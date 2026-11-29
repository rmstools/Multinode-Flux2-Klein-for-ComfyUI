// Scroll node panels without zooming the ComfyUI graph or editor viewports.
export function handlePanelWheel(root, event) {
    const origin = event.composedPath?.()[0] || event.target;
    const target = origin instanceof Element ? origin : null;
    if (!target) return;
    let editor = target.closest(".ro-mask-editor-tools, .rms-ic-toolbar-2, .pe-control-side, .rp-right-stack");
    if (!editor && target.closest(".ro-forge-inputs") && root.classList.contains("ro-editor-open")) {
        editor = root.querySelector(".ro-mask-editor-tools:not([hidden]), .rms-ic-toolbar-2, .pe-control-side");
    }
    const editorPane = editor?.querySelector(".ro-mask-settings-scroll, .cs-settings-scroll, .pe-settings-scroll, .rp-settings-scroll") || editor;
    if (!editorPane && target.closest(".ro-bridge-host")) return;
    const cardRow = target.closest(".ro-action-chips")
      || target.closest(".ro-forge-cards")?.querySelector(".ro-action-chips");
    if (cardRow && root.contains(cardRow)) {
      const vertical = root.dataset.studioLayout !== "001" && (root.dataset.studioLayout === "cinema" || root.dataset.studioCardSize === "small");
      const extent = vertical ? cardRow.scrollHeight - cardRow.clientHeight : cardRow.scrollWidth - cardRow.clientWidth;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (extent <= 1) return;
      const unit = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? (vertical ? cardRow.clientHeight : cardRow.clientWidth) : 1);
      if (vertical) cardRow.scrollTop += (event.deltaY || event.deltaX) * unit;
      else cardRow.scrollLeft += (event.deltaX || event.deltaY) * unit;
      event.preventDefault();
      return;
    }
    const inspector = target.closest(".ro-forge-settings");
    const infoPane = target.closest(".if-map-description, .if-navigation-detail");
    const pane = editorPane || infoPane || (root.dataset.studioLayout === "001" ? inspector?.querySelector(".ro-side-scroll") : inspector) || target.closest(".if-nav, .if-content, .ro-deps-body, .ro-side-scroll, .ro-recent-scroll, .ro-ov-body, .ro-rail-modes");
    if (!pane || !(root.contains(pane) || (editorPane && root.contains(event.target)))) return;
    const unit = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? pane.clientHeight : 1);
    const canScrollY = pane.scrollHeight > pane.clientHeight + 1;
    const canScrollX = pane.scrollWidth > pane.clientWidth + 1;
    if (!canScrollY && !canScrollX && !editorPane && !target.closest(".if-panel")) return;
    if (canScrollY && event.deltaY) pane.scrollTop += event.deltaY * unit;
    if (canScrollX && event.deltaX) pane.scrollLeft += event.deltaX * unit;
    event.preventDefault();
    event.stopImmediatePropagation();
}
