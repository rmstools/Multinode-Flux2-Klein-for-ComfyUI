export function saveEditorBridge(activeBridge) {
  if (!activeBridge?.handle?.save) return Promise.reject(new Error("Editor is not ready to save"));
  if (!activeBridge.savePromise) {
    activeBridge.savePromise = Promise.resolve().then(() => activeBridge.handle.save())
      .finally(() => { activeBridge.savePromise = null; });
  }
  return activeBridge.savePromise;
}

// Call after restoration. The same clean-project check applies to Save & close
// and leaving the mode, so tab navigation cannot re-encode unchanged assets.
export function editorBridgePristine(activeBridge, projectFingerprint) {
  if (activeBridge?.kind !== "compositor") return false;
  const ed = activeBridge.handle?.editor;
  // Pixel uploads can precede their history/snapshot update. A matching JSON
  // must never let close discard an unfinished stroke, mask or deferred edit.
  if (!ed || ed.drag || ed.inlineTextEdit || ed.isRestoring || ed.manualMaskDirty
    || ed.outputMaskUploadPromise || ed.pendingOperations?.size || ed.pendingOperationError
    || ed.layerCommits?.pending || ed.layers?.some(layer => !layer.src || layer.uploadPromise
      || layer.baseUploadPromise || layer.layerMaskUploadPromise || layer.uploadError)) return false;
  const baseline = activeBridge.mode === "compose" ? activeBridge.baselineFingerprint : "";
  return !ed.saving && !ed.saveFailed && !ed.historyNavigation && (baseline
    ? baseline === projectFingerprint(ed.snapshot?.() || "{}")
    : ed.historyFloorIndex >= 0 && ed.historyIndex <= ed.historyFloorIndex
      && ed.history[ed.historyFloorIndex] === ed.snapshot?.());
}

export function createEditorLifecycle({ getMode, getBridge, getParams,
  projectFingerprint, getClosingControl, onClose, onError }) {
  async function closeEditor(kind, modes) {
    if (!modes.includes(getMode())) return;
    const activeBridge = getBridge();
    if (activeBridge?.kind !== kind) return;
    const closingControl = getClosingControl(kind);
    const params = getParams();
    try {
      let pristine = false;
      if (kind === "compositor") {
        // Re-saving an unchanged composition creates new mask filenames and
        // invalidates Compare. Wait for restore before checking its baseline.
        const ed = activeBridge.handle?.editor;
        if (ed?.restorePromise) await ed.restorePromise;
        pristine = editorBridgePristine(activeBridge, projectFingerprint);
      }
      if (!pristine) await saveEditorBridge(activeBridge);
    } catch (error) {
      if (getBridge() === activeBridge) onError(error);
      return;
    }
    if (getBridge() !== activeBridge) return;
    params._editorOpen = false;
    onClose(closingControl);
  }
  return {
    closeCompositorEditor: () => closeEditor("compositor", ["compose", "paint"]),
    closeRoomPlannerEditor: () => closeEditor("room_planner", ["room_3d"]),
    closeControlEditor: () => closeEditor("control_editor", ["controlnet"]),
  };
}
