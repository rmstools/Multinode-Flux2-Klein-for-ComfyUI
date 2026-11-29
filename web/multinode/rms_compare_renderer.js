const positive = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
};

const readyImage = (image) => !!(
  image
  && image.complete
  && positive(image.naturalWidth || image.width)
  && positive(image.naturalHeight || image.height)
);

/**
 * Return one integer device-pixel destination rectangle for a contained image.
 * Both compare sources use this exact rectangle, so Chromium never gets a
 * chance to choose a different sub-pixel sampling phase for either layer.
 */
export function pixelStableCompareGeometry(viewportWidth, viewportHeight, imageWidth, imageHeight, zoom = {}, devicePixelRatio = 1, alignX = 0.5) {
  const cssWidth = positive(viewportWidth);
  const cssHeight = positive(viewportHeight);
  const sourceWidth = positive(imageWidth);
  const sourceHeight = positive(imageHeight);
  if (!cssWidth || !cssHeight || !sourceWidth || !sourceHeight) return null;

  const dpr = positive(devicePixelRatio, 1);
  const canvasWidth = Math.max(1, Math.round(cssWidth * dpr));
  const canvasHeight = Math.max(1, Math.round(cssHeight * dpr));
  const contain = Math.min(canvasWidth / sourceWidth, canvasHeight / sourceHeight);
  const baseWidth = Math.max(1, Math.round(sourceWidth * contain));
  const baseHeight = Math.max(1, Math.round(sourceHeight * contain));
  const scale = Math.max(1, positive(zoom.scale, 1));
  const x = Math.round((canvasWidth - baseWidth) * alignX * scale + (Number(zoom.x) || 0) * dpr);
  const y = Math.round(((canvasHeight - baseHeight) / 2) * scale + (Number(zoom.y) || 0) * dpr);
  const width = Math.max(1, Math.round(baseWidth * scale));
  const height = Math.max(1, Math.round(baseHeight * scale));

  return {
    canvasWidth,
    canvasHeight,
    dpr,
    x,
    y,
    width,
    height,
    cssBounds: {
      left: Math.max(0, x / dpr),
      right: Math.min(cssWidth, (x + width) / dpr),
      top: Math.max(0, y / dpr),
      bottom: Math.min(cssHeight, (y + height) / dpr),
      width: cssWidth,
      height: cssHeight,
    },
  };
}

/** Keep a differently shaped source centred inside the generated canvas. */
export function compareSourceFrame(target, sourceWidth, sourceHeight, resultWidth, resultHeight) {
  const sw = positive(sourceWidth);
  const sh = positive(sourceHeight);
  const rw = positive(resultWidth);
  const rh = positive(resultHeight);
  if (!target || !sw || !sh || !rw || !rh) return { ...target, framed: false };

  // Equal aspect ratios must reuse the target rectangle literally. Recomputing
  // it from a different natural resolution is enough to create a one-pixel lie.
  if (sw * rh === rw * sh) return { ...target, framed: false };

  const scale = Math.min(target.width / sw, target.height / sh);
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));
  return {
    x: target.x + Math.round((target.width - width) / 2),
    y: target.y + Math.round((target.height - height) / 2),
    width,
    height,
    framed: true,
  };
}

function setImageUrl(image, url) {
  const next = typeof url === "string" ? url : "";
  if (!next) {
    image.removeAttribute("src");
    return;
  }
  if (image.getAttribute("src") !== next) image.src = next;
}

/**
 * Shared compare engine used by every Multinode mode. The DOM images only
 * decode/copy the files; the user sees one canvas where before and after are
 * drawn with a single integer-aligned transform and one clipping operation.
 */
export function createPixelStableCompareRenderer({
  viewport,
  canvas,
  beforeImage,
  afterImage,
  handle,
  getZoom = () => ({ scale: 1, x: 0, y: 0 }),
  getAlignX = () => 0.5,
  getBeforeCrop = () => null,
  getHeldBeforeImage = () => null,
  isInteractionBlocked = () => false,
}) {
  let splitPct = 50;
  let viewMode = "hover";
  let pointerInside = false;
  let disposed = false;
  let lastGeometry = null;
  let retainPendingFrame = false;
  let heldPointerId = null;
  const activeBeforeImage = () => {
    const held = heldPointerId !== null ? getHeldBeforeImage() : null;
    return readyImage(held) ? held : beforeImage;
  };

  beforeImage.classList.add("ro-compare-source");
  afterImage.classList.add("ro-compare-source");
  beforeImage.draggable = false;
  afterImage.draggable = false;
  beforeImage.setAttribute("aria-hidden", "true");
  afterImage.setAttribute("aria-hidden", "true");

  const updateHandle = (beforeReady, afterReady, geometry) => {
    const comparable = beforeReady && afterReady;
    handle.style.display = comparable ? "block" : "none";
    if (!comparable || (viewMode !== "split" && (viewMode !== "hover" || !pointerInside)) || !geometry) {
      handle.style.visibility = "hidden";
      return;
    }
    const bounds = geometry.cssBounds;
    const x = (splitPct / 100) * bounds.width;
    handle.style.visibility = x >= bounds.left && x <= bounds.right ? "visible" : "hidden";
    handle.style.left = `${splitPct}%`;
    handle.style.top = `${bounds.top}px`;
    handle.style.bottom = `${Math.max(0, bounds.height - bounds.bottom)}px`;
  };

  const draw = () => {
    if (disposed) return;
    const sourceImage = activeBeforeImage();
    const beforeReady = readyImage(sourceImage);
    const afterReady = readyImage(afterImage);
    // Same-view preview replacements are atomic: keep the last painted frame
    // until all requested sources are ready, including rapid slider updates.
    if (retainPendingFrame && lastGeometry) {
      const pending = (sourceImage.getAttribute("src") && !beforeReady)
        || (afterImage.getAttribute("src") && !afterReady);
      if (pending) return;
      retainPendingFrame = false;
    }
    const reference = afterReady ? afterImage : (beforeReady ? sourceImage : null);
    const beforeCrop = beforeReady && !afterReady ? getBeforeCrop() : null;
    // Empty comparisons need no geometry. This path runs repeatedly while
    // switching modes and must not flush the shell's pending style changes.
    const viewportWidth = reference ? viewport.clientWidth || 0 : 0;
    const viewportHeight = reference ? viewport.clientHeight || 0 : 0;
    if (!viewportWidth || !viewportHeight || !reference) {
      lastGeometry = null;
      canvas.style.display = "none";
      updateHandle(beforeReady, afterReady, null);
      return;
    }

    const dpr = positive(globalThis.devicePixelRatio, 1);
    const geometry = pixelStableCompareGeometry(
      viewportWidth,
      viewportHeight,
      (reference.naturalWidth || reference.width) * (beforeCrop?.width || 1),
      (reference.naturalHeight || reference.height) * (beforeCrop?.height || 1),
      getZoom() || {},
      dpr,
      getAlignX(),
    );
    if (!geometry) return;
    lastGeometry = geometry;
    if (canvas.width !== geometry.canvasWidth) canvas.width = geometry.canvasWidth;
    if (canvas.height !== geometry.canvasHeight) canvas.height = geometry.canvasHeight;
    canvas.style.display = "block";

    const context = canvas.getContext("2d");
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, geometry.canvasWidth, geometry.canvasHeight);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    if (beforeReady) {
      const frame = afterReady
        ? compareSourceFrame(
            geometry,
            sourceImage.naturalWidth || sourceImage.width,
            sourceImage.naturalHeight || sourceImage.height,
            afterImage.naturalWidth || afterImage.width,
            afterImage.naturalHeight || afterImage.height,
          )
        : { ...geometry, framed: false };
      if (frame.framed) {
        context.fillStyle = "#000";
        context.fillRect(geometry.x, geometry.y, geometry.width, geometry.height);
      }
      if (beforeCrop) {
        context.drawImage(sourceImage,
          (sourceImage.naturalWidth || sourceImage.width) * beforeCrop.x,
          (sourceImage.naturalHeight || sourceImage.height) * beforeCrop.y,
          (sourceImage.naturalWidth || sourceImage.width) * beforeCrop.width,
          (sourceImage.naturalHeight || sourceImage.height) * beforeCrop.height,
          frame.x, frame.y, frame.width, frame.height);
      } else context.drawImage(sourceImage, frame.x, frame.y, frame.width, frame.height);
    }

    if (afterReady && (viewMode !== "before" || !beforeReady)) {
      if (beforeReady && (viewMode === "split" || (viewMode === "hover" && pointerInside))) {
        const splitPixel = Math.max(0, Math.min(
          geometry.canvasWidth,
          Math.round((splitPct / 100) * geometry.canvasWidth),
        ));
        context.save();
        context.beginPath();
        context.rect(splitPixel, 0, geometry.canvasWidth - splitPixel, geometry.canvasHeight);
        context.clip();
        context.drawImage(afterImage, geometry.x, geometry.y, geometry.width, geometry.height);
        context.restore();
      } else {
        context.drawImage(afterImage, geometry.x, geometry.y, geometry.width, geometry.height);
      }
    }
    updateHandle(beforeReady, afterReady, geometry);
  };

  const followPointer = (event) => {
    if (isInteractionBlocked()) return;
    if (viewMode === "before" || viewMode === "after") return;
    const beforeReady = readyImage(activeBeforeImage());
    const afterReady = readyImage(afterImage);
    // Pointer motion changes pixels only when there are two decoded sources.
    // A single source (or an empty viewport) must not repaint on every move.
    if (!beforeReady || !afterReady) return;
    const wasInside = pointerInside;
    const previousSplit = splitPct;
    const bounds = lastGeometry?.cssBounds;
    const rect = viewport.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    pointerInside = !!(beforeReady && afterReady && bounds)
      && x >= bounds.left && x <= bounds.right
      && y >= bounds.top && y <= bounds.bottom;
    if (pointerInside && rect.width) splitPct = Math.max(0, Math.min(100, (x / rect.width) * 100));
    if (splitPct !== previousSplit || (viewMode === "hover" && pointerInside !== wasInside)) draw();
  };
  const leavePointer = () => {
    const wasInside = pointerInside;
    pointerInside = false;
    if (viewMode === "hover" && wasInside) draw();
  };
  const releaseHeldSource = (event) => {
    if (heldPointerId === null || (event && event.pointerId !== heldPointerId)) return;
    const id = heldPointerId;
    heldPointerId = null;
    if (viewport.hasPointerCapture?.(id)) viewport.releasePointerCapture(id);
    draw();
  };
  const holdSource = (event) => {
    if (event.button !== 0 || heldPointerId !== null || isInteractionBlocked()
      || event.target?.closest?.('button,input,select,textarea,a')
      || !readyImage(afterImage) || !readyImage(getHeldBeforeImage())) return;
    event.preventDefault();
    event.stopPropagation();
    heldPointerId = event.pointerId;
    viewport.setPointerCapture?.(event.pointerId);
    followPointer(event);
    draw();
  };
  const imageLoaded = () => draw();
  const imageFailed = (event) => {
    event.currentTarget?.removeAttribute("src");
    draw();
  };

  viewport.addEventListener("pointerenter", followPointer);
  viewport.addEventListener("pointermove", followPointer);
  viewport.addEventListener("pointerleave", leavePointer);
  viewport.addEventListener("pointerdown", holdSource);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) viewport.addEventListener(type, releaseHeldSource);
  beforeImage.addEventListener("load", imageLoaded);
  afterImage.addEventListener("load", imageLoaded);
  beforeImage.addEventListener("error", imageFailed);
  afterImage.addEventListener("error", imageFailed);
  const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(draw) : null;
  resizeObserver?.observe(viewport);

  return {
    setMode(mode) {
      viewMode = ["before", "after", "split", "hover"].includes(mode) ? mode : "hover";
      draw();
    },
    setSources(beforeUrl = "", afterUrl = "", { retainFrame = false } = {}) {
      releaseHeldSource();
      pointerInside = false;
      retainPendingFrame = retainFrame && !!(beforeUrl || afterUrl);
      setImageUrl(beforeImage, beforeUrl);
      setImageUrl(afterImage, afterUrl);
      draw();
    },
    setBefore(beforeUrl = "") {
      pointerInside = false;
      setImageUrl(beforeImage, beforeUrl);
      draw();
    },
    setAfter(afterUrl = "") {
      pointerInside = false;
      setImageUrl(afterImage, afterUrl);
      draw();
    },
    setSplit(value) {
      splitPct = Math.max(0, Math.min(100, Number(value) || 0));
      draw();
    },
    resetInteraction() {
      releaseHeldSource();
      pointerInside = false;
      draw();
    },
    draw,
    clear() {
      releaseHeldSource();
      pointerInside = false;
      retainPendingFrame = false;
      setImageUrl(beforeImage, "");
      setImageUrl(afterImage, "");
      lastGeometry = null;
      const context = canvas.getContext("2d");
      context.clearRect(0, 0, canvas.width, canvas.height);
      canvas.style.display = "none";
      updateHandle(false, false, null);
    },
    dispose() {
      disposed = true;
      releaseHeldSource();
      resizeObserver?.disconnect();
      viewport.removeEventListener("pointerenter", followPointer);
      viewport.removeEventListener("pointermove", followPointer);
      viewport.removeEventListener("pointerleave", leavePointer);
      viewport.removeEventListener("pointerdown", holdSource);
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) viewport.removeEventListener(type, releaseHeldSource);
      beforeImage.removeEventListener("load", imageLoaded);
      afterImage.removeEventListener("load", imageLoaded);
      beforeImage.removeEventListener("error", imageFailed);
      afterImage.removeEventListener("error", imageFailed);
    },
  };
}
