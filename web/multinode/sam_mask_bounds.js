// Position actions at the selected object, ignoring disconnected mask specks.
export function samMaskBounds(pixels, width, height, positive = []) {
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const contains = index => pixels[index * 4 + 3] > 2;
  function component(start) {
    if (visited[start] || !contains(start)) return null;
    let head = 0, tail = 1, left = width, top = height, right = -1, bottom = -1;
    queue[0] = start; visited[start] = 1;
    while (head < tail) {
      const index = queue[head++], x = index % width, y = Math.floor(index / width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (!visited[next] && contains(next)) { visited[next] = 1; queue[tail++] = next; }
        }
      }
    }
    return {left, top, right, bottom, area: tail};
  }
  let chosen = null;
  for (const point of positive) {
    const x = Math.round(point.x), y = Math.round(point.y);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const part = component(y * width + x);
    if (!part) continue;
    chosen = chosen ? {left:Math.min(chosen.left,part.left),top:Math.min(chosen.top,part.top),right:Math.max(chosen.right,part.right),bottom:Math.max(chosen.bottom,part.bottom)} : part;
  }
  // A point can fall in a hole or just outside the returned mask.
  if (!chosen) {
    for (let i = 0; i < visited.length; i++) {
      const part = component(i);
      if (part && (!chosen || part.area > chosen.area)) chosen = part;
    }
  }
  return chosen ? {x:chosen.left,y:chosen.top,width:chosen.right-chosen.left+1,height:chosen.bottom-chosen.top+1} : null;
}
