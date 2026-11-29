// Shared Inpaint softness profile for brushes, masks and erasers.
export function softBrushFalloff(progress) {
  const t = Math.max(0, Math.min(1, progress));
  return 1 - t * t * t * (t * (t * 6 - 15) + 10);
}
export function addSoftBrushStops(gradient, colorAt) {
  for (let step = 0; step <= 24; step++) {
    const t = step / 24;
    gradient.addColorStop(t, colorAt(softBrushFalloff(t)));
  }
}

const brushCoverageCache = new Map();

// Binary round-capsule coverage for GPU upload. Find one span per scanline,
// then verify its endpoints with the same double-precision predicate as the
// CPU rasterizer. This avoids both a full-canvas readback and float32 edge
// disagreements for hard brushes. RGBA white is suitable for a mask texture.
export function hardRoundBrushCoverage(start, end, radius, rect, storage) {
  const {x, y, width, height} = rect;
  const count = width * height;
  const pixels = storage?.length >= count ? storage : new Uint32Array(count);
  pixels.fill(0, 0, count);
  const dx = end.x-start.x, dy = end.y-start.y, lengthSquared = dx*dx+dy*dy;
  const inverseLength = lengthSquared < .0001 ? 0 : 1/lengthSquared;
  const radiusSquared = radius*radius;
  const inside = (px, py) => {
    const cx=px-start.x, cy=py-start.y;
    const t=Math.max(0,Math.min(1,(cx*dx+cy*dy)*inverseLength));
    return (cx-dx*t)**2+(cy-dy*t)**2 <= radiusSquared;
  };
  const circles = inverseLength ? [start,end] : [start];
  let corners = [];
  if (inverseLength) {
    const scale=radius/Math.sqrt(lengthSquared), nx=-dy*scale, ny=dx*scale;
    corners=[{x:start.x+nx,y:start.y+ny},{x:end.x+nx,y:end.y+ny},
      {x:end.x-nx,y:end.y-ny},{x:start.x-nx,y:start.y-ny}];
  }
  for (let row=0;row<height;row++) {
    const py=y+row+.5;
    let left=Infinity,right=-Infinity;
    for (const center of circles) {
      const d=py-center.y, squared=radiusSquared-d*d;
      if (squared<0) continue;
      const reach=Math.sqrt(squared);
      left=Math.min(left,center.x-reach);right=Math.max(right,center.x+reach);
    }
    for (let i=0;i<corners.length;i++) {
      const a=corners[i],b=corners[(i+1)%4];
      if (py<Math.min(a.y,b.y)||py>Math.max(a.y,b.y)) continue;
      if (a.y===b.y) {left=Math.min(left,a.x,b.x);right=Math.max(right,a.x,b.x);}
      else {const hit=a.x+(py-a.y)*(b.x-a.x)/(b.y-a.y);left=Math.min(left,hit);right=Math.max(right,hit);}
    }
    if (left>right) continue;
    let first=Math.max(0,Math.ceil(left-x-.5)-1),last=Math.min(width-1,Math.floor(right-x-.5)+1);
    while(first<=last&&!inside(x+first+.5,py))first++;
    while(last>=first&&!inside(x+last+.5,py))last--;
    if(first<=last)pixels.fill(0xffffffff,row*width+first,row*width+last+1);
  }
  return pixels;
}
function brushCoverageThresholds(radius, softness, opacity) {
  const key = `${radius}:${softness}:${opacity}`;
  if (brushCoverageCache.has(key)) return brushCoverageCache.get(key);
  const thresholds = new Float64Array(256);
  const hardRadius = radius * (1 - softness);
  for (let alpha = 1; alpha < Math.round(opacity * 255); alpha++) {
    const target = alpha / (opacity * 255);
    let low = 0, high = 1;
    for (let step = 0; step < 24; step++) {
      const mid = (low + high) / 2;
      if (softBrushFalloff(mid) > target) low = mid;
      else high = mid;
    }
    const distance = hardRadius + radius * softness * high;
    // Conservative bound: skipped pixels could not increase the old byte.
    thresholds[alpha] = distance * distance + radius * radius * 1e-12;
  }
  if (brushCoverageCache.size >= 8) brushCoverageCache.delete(brushCoverageCache.keys().next().value);
  brushCoverageCache.set(key, thresholds);
  return thresholds;
}

// The mask is a max-union of capsules, not repeated source-over stamps.
// Keep that opacity/softness contract while avoiding hypot and falloff work
// for the solid core, untouched pixels and already saturated paint.
export function rasterizeBrushSegment(ctx, start, end, radius, softness, opacity = 1, shape = "round", erase = false, color = null) {
  if (!ctx || !start || !end || radius <= 0 || opacity <= 0) return;
  const minX = Math.max(0, Math.floor(Math.min(start.x, end.x) - radius - 1));
  const minY = Math.max(0, Math.floor(Math.min(start.y, end.y) - radius - 1));
  const maxX = Math.min(ctx.canvas.width, Math.ceil(Math.max(start.x, end.x) + radius + 1));
  const maxY = Math.min(ctx.canvas.height, Math.ceil(Math.max(start.y, end.y) + radius + 1));
  const width = maxX - minX, height = maxY - minY;
  if (width <= 0 || height <= 0) return;
  const dx = end.x - start.x, dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const inverseLength = lengthSquared < .0001 ? 0 : 1 / lengthSquared;
  const hardRadius = radius * (1 - softness);
  const radiusSquared = radius * radius, hardSquared = hardRadius * hardRadius;
  const feather = Math.max(.0001, radius - hardRadius);
  const maxAlpha = Math.round(opacity * 255);
  const hard = softness <= .001, square = shape === "square";
  const coverage = !erase && !hard ? brushCoverageThresholds(radius, softness, opacity) : null;
  const image = ctx.getImageData(minX, minY, width, height);
  const pixels = image.data;
  let changed = false;
  for (let y = 0, index = 3; y < height; y++) {
    const cy = minY + y + .5 - start.y;
    for (let x = 0; x < width; x++, index += 4) {
      const previous = pixels[index];
      if (erase ? previous === 0 : previous >= maxAlpha) continue;
      const cx = minX + x + .5 - start.x;
      const t = Math.max(0, Math.min(1, (cx * dx + cy * dy) * inverseLength));
      const px = cx - dx * t, py = cy - dy * t;
      const squared = square ? Math.max(px * px, py * py) : px * px + py * py;
      if (squared > radiusSquared) continue;
      if (coverage && previous && squared > coverage[previous]) continue;
      let value = hard || squared <= hardSquared
        ? opacity * 255
        : softBrushFalloff((Math.sqrt(squared) - hardRadius) / feather) * opacity * 255;
      // sqrt and hypot can differ by one floating-point bit. Only at a byte
      // rounding boundary use the original calculation to keep saved masks
      // identical (the slow path is rare, outside the solid core).
      if (!hard && squared > hardSquared && Math.abs(value - Math.floor(value) - .5) < 1e-10) {
        const originalT = lengthSquared < .0001 ? 0 : Math.max(0, Math.min(1, (cx * dx + cy * dy) / lengthSquared));
        const ox = minX + x + .5 - (start.x + dx * originalT);
        const oy = minY + y + .5 - (start.y + dy * originalT);
        const distance = square ? Math.max(Math.abs(ox), Math.abs(oy)) : Math.hypot(ox, oy);
        value = softBrushFalloff((distance - hardRadius) / feather) * opacity * 255;
      }
      const alpha = Math.round(value);
      if (erase) {
        const next = Math.round(previous * (1 - alpha / 255));
        if (next === previous) continue;
        pixels[index] = next;
      } else {
        if (alpha <= previous) continue;
        pixels[index] = alpha;
        if (color) {
          pixels[index - 3] = color[0];
          pixels[index - 2] = color[1];
          pixels[index - 1] = color[2];
        }
      }
      changed = true;
    }
  }
  if (changed) ctx.putImageData(image, minX, minY);
}
