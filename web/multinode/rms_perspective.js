/**
 * Geometry rules for the Deform tool's four-corner quad.
 *
 * The deform is rendered by inverse-mapping every fragment through the
 * homography that takes the unit square to those four points. That mapping is
 * a bijection only while the quad stays convex. Fold one corner past the
 * opposite edge and it stops being one: the browser then draws a handful of
 * one-pixel-per-row hairlines stretched across the canvas, and the backend —
 * which inverse-maps the whole document rather than the two triangles — paints
 * a large mirrored ghost instead. Neither is anything the user asked for, and
 * the two do not even agree, so an invalid quad must never be stored.
 *
 * A "point" here is `{ x, y }` in document pixels; a "quad" is four of them in
 * corner order (top-left, top-right, bottom-right, bottom-left). Mirroring
 * reverses that winding, so validity is orientation-agnostic: the four turns
 * only have to agree with each other.
 */

/** Cross product of the two edges meeting at `b`. Sign = direction of the turn. */
function turn(a, b, c) {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

/**
 * Whether a quad is strictly convex, in either winding.
 *
 * Strict on purpose: three collinear corners give a singular homography, which
 * the renderers answer by drawing nothing at all. That is the frame right
 * before the fold, so it is refused together with the fold itself.
 */
export function quadIsConvex(points) {
  if (!Array.isArray(points) || points.length !== 4) return false;
  let sign = 0;
  for (let index = 0; index < 4; index++) {
    const a = points[index];
    const b = points[(index + 1) % 4];
    const c = points[(index + 2) % 4];
    if (!Number.isFinite(a?.x) || !Number.isFinite(a?.y)) return false;
    const value = turn(a, b, c);
    if (!Number.isFinite(value) || value === 0) return false;
    const current = value > 0 ? 1 : -1;
    if (!sign) sign = current;
    else if (sign !== current) return false;
  }
  return true;
}

/**
 * Move one corner of a deform quad by (dx, dy).
 *
 * Returns the new four points, or null when the move would fold the quad — the
 * caller keeps the last accepted position, so the corner simply stops at the
 * limit instead of following the pointer into a shape that cannot be rendered.
 *
 * A quad that is *already* folded (a project saved before this rule existed)
 * accepts every move: refusing there would freeze the corner and leave no way
 * to drag the layer back into a valid shape.
 */
export function movePerspectiveCorner(startPoints, index, dx, dy) {
  if (!Array.isArray(startPoints) || startPoints.length !== 4) return null;
  if (!(index >= 0 && index < 4)) return null;
  const moved = startPoints.map((point) => ({ x: point.x, y: point.y }));
  moved[index] = { x: startPoints[index].x + dx, y: startPoints[index].y + dy };
  if (quadIsConvex(moved)) return moved;
  return quadIsConvex(startPoints) ? null : moved;
}

/** Rotate all four perspective corners around one document-space origin. */
export function rotatePerspectivePoints(startPoints, origin, radians) {
  if (!Array.isArray(startPoints) || startPoints.length !== 4) return null;
  if (!Number.isFinite(origin?.x) || !Number.isFinite(origin?.y) || !Number.isFinite(radians)) return null;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const rotated = [];
  for (const point of startPoints) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return null;
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    rotated.push({
      x: origin.x + dx * cosine - dy * sine,
      y: origin.y + dx * sine + dy * cosine,
    });
  }
  return rotated;
}

/**
 * Clamp a deform's source rectangle to real source pixels.
 *
 * Generated text, shapes and brush layers often live on a document-sized
 * transparent bitmap. Deform must warp only their visible-content rectangle,
 * not squeeze that entire transparent bitmap into the four handles. Integer
 * edges keep the browser canvas and Pillow backend sampling the same pixels.
 */
export function normalizePerspectiveSourceBounds(bounds, width, height) {
  const fullWidth = Math.max(1, Math.round(Number(width) || 1));
  const fullHeight = Math.max(1, Math.round(Number(height) || 1));
  const full = { x: 0, y: 0, width: fullWidth, height: fullHeight, cx: fullWidth / 2, cy: fullHeight / 2 };
  if (!bounds || !Number.isFinite(Number(bounds.x)) || !Number.isFinite(Number(bounds.y))
    || !Number.isFinite(Number(bounds.width)) || !Number.isFinite(Number(bounds.height))) return full;

  const left = Math.max(0, Math.floor(Number(bounds.x)));
  const top = Math.max(0, Math.floor(Number(bounds.y)));
  const right = Math.min(fullWidth, Math.ceil(Number(bounds.x) + Number(bounds.width)));
  const bottom = Math.min(fullHeight, Math.ceil(Number(bounds.y) + Number(bounds.height)));
  if (right <= left || bottom <= top) return full;
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    cx: (left + right) / 2,
    cy: (top + bottom) / 2,
  };
}

/** Convert a source-local point to the unit square consumed by the homography. */
export function perspectiveLocalToUnit(bounds, x, y) {
  const width = Math.max(1, Number(bounds?.width) || 1);
  const height = Math.max(1, Number(bounds?.height) || 1);
  return {
    u: (Number(x) - (Number(bounds?.x) || 0)) / width,
    v: (Number(y) - (Number(bounds?.y) || 0)) / height,
  };
}

/** Convert a homography unit-square point back into source-local coordinates. */
export function perspectiveUnitToLocal(bounds, u, v) {
  return {
    x: (Number(bounds?.x) || 0) + Number(u) * Math.max(1, Number(bounds?.width) || 1),
    y: (Number(bounds?.y) || 0) + Number(v) * Math.max(1, Number(bounds?.height) || 1),
  };
}
