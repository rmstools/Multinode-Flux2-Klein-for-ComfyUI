// Chromium limits custom cursor images to 128 CSS pixels. Leave room for the
// outline; larger brushes retain their exact outline on the isolated DOM layer.
const MAX_DIAMETER = 120;
const cache = new Map();

export function nativeBrushCursor(document, {size, softness=0, square=false, stroke, fill, cross=11}) {
  if (!document || !Number.isFinite(size) || size < 2 || size > MAX_DIAMETER) return null;
  const key = [size, softness, square, stroke, fill, cross].join(':');
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  const extent = Math.ceil(size + 6);
  canvas.width = canvas.height = extent;
  const ctx = canvas.getContext('2d');
  const center = Math.floor(extent / 2), radius = size / 2;
  const outline = (r) => {
    ctx.beginPath();
    if (square) ctx.rect(center-r, center-r, r*2, r*2);
    else ctx.arc(center, center, r, 0, Math.PI*2);
  };
  if (square) ctx.fillStyle = `rgba(${fill},.13)`;
  else {
    const gradient = ctx.createRadialGradient(center, center, 0, center, center, radius);
    gradient.addColorStop(0, `rgba(${fill},.13)`);
    gradient.addColorStop(1-softness, `rgba(${fill},.13)`);
    for (let i=1;i<=16;i++) {
      const t=i/16, falloff=1-t*t*t*(t*(t*6-15)+10);
      gradient.addColorStop(1-softness+softness*t, `rgba(${fill},${.13*falloff})`);
    }
    ctx.fillStyle = gradient;
  }
  outline(Math.max(0, radius-.75));
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = stroke; ctx.lineWidth = 1.35; ctx.stroke();
  if (softness>.01 && softness<1) {
    ctx.setLineDash([3,3]);
    outline(radius*(1-softness));
    ctx.strokeStyle='rgba(0,0,0,.8)'; ctx.lineWidth=3; ctx.stroke();
    ctx.strokeStyle=stroke; ctx.lineWidth=1; ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.beginPath();
  ctx.moveTo(center-cross/2,center); ctx.lineTo(center+cross/2,center);
  ctx.moveTo(center,center-cross/2); ctx.lineTo(center,center+cross/2);
  ctx.strokeStyle='rgba(0,0,0,.55)'; ctx.lineWidth=3; ctx.stroke();
  ctx.strokeStyle='rgba(255,255,255,.95)'; ctx.lineWidth=1.35; ctx.stroke();
  const value = `url("${canvas.toDataURL('image/png')}") ${center} ${center}, crosshair`;
  if (cache.size>=16) cache.delete(cache.keys().next().value);
  cache.set(key, value);
  return value;
}
