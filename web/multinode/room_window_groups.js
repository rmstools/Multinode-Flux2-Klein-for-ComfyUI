// Connected windows share one assembly. Test each pending window against the
// current frontier, rather than retesting every previously visited member.
export function groupTouchingWindows(rects, canGroup) {
  const groups = [];
  const used = new Set();
  for (let i = 0; i < rects.length; i++) {
    if (used.has(i)) continue;
    const queue = [i];
    used.add(i);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = rects[queue[cursor]];
      for (let j = 0; j < rects.length; j++) {
        if (!used.has(j) && canGroup(current, rects[j])) {
          used.add(j);
          queue.push(j);
        }
      }
    }
    groups.push({
      firstIndex: i,
      indices: queue,
      items: [...queue].sort((a, b) => a - b).map(index => rects[index]),
    });
  }
  return groups;
}
