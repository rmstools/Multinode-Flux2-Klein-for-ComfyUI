export const INLINE_TEXT_PLACEHOLDER = "Text";

export function canOpenInlineTextFromTool(tool) {
  return tool === "select" || tool === "move";
}

/** Offset a centred line so every line in the block shares one left edge. */
export function inlineTextLineCenterOffset(lineWidth, blockWidth) {
  const line = Math.max(0, Number(lineWidth) || 0);
  const block = Math.max(line, Number(blockWidth) || 0);
  return (line - block) / 2;
}

/** Editing content keeps the authored transform; new glyphs grow the block. */
export function retainedInlineTextScale(scaleX, scaleY) {
  return {
    scaleX: Number(scaleX) || 1,
    scaleY: Number(scaleY) || 1,
  };
}

/**
 * Keep the editor-specific keyboard contract independent from the DOM so it
 * can be exercised without booting ComfyUI in a browser.
 */
export function inlineTextKeyIntent(event = {}) {
  if (event.isComposing) return "input";
  if ((event.ctrlKey || event.metaKey) && (event.code === "KeyS" || String(event.key || "").toLowerCase() === "s")) return "save";
  if (event.key === "Escape") return "cancel";
  if (event.key === "Enter" || event.key === "NumpadEnter") {
    return event.shiftKey ? "newline" : "commit";
  }
  return "input";
}

/** Insert text at a textarea selection and return the next caret position. */
export function replaceInlineTextSelection(value, selectionStart, selectionEnd, replacement = "\n") {
  const source = String(value ?? "");
  const start = Math.max(0, Math.min(source.length, Number(selectionStart) || 0));
  const end = Math.max(start, Math.min(source.length, Number(selectionEnd) || start));
  const inserted = String(replacement ?? "");
  return {
    value: source.slice(0, start) + inserted + source.slice(end),
    caret: start + inserted.length,
  };
}

export function normalizeInlineText(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n").trim();
}
