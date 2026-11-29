// Sparse grid placement preserves DOM chronology; dense placement would backfill
// earlier gaps with older results. Rows are one pixel, so cards retain their height.
export function installGalleryMasonry(panel, grid) {
  let frame = 0;
  const cards = new Set();
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(layout);
  };
  const resize = new ResizeObserver(schedule);
  function layout() {
    frame = 0;
    if (panel.classList.contains('is-collapsed') || panel.classList.contains('is-viewing')) return;
    const masonry = !panel.classList.contains('is-gallery') || panel.dataset.arrangement === 'masonry';
    for (const card of cards) {
      if (card.parentElement !== grid) { resize.unobserve(card); cards.delete(card); }
    }
    const spans = [];
    for (const card of grid.children) {
      if (!card.matches('.ro-recent-card')) continue;
      if (!cards.has(card)) { cards.add(card); resize.observe(card); }
      const height = masonry ? card.offsetHeight : 0;
      spans.push([card, height > 0 ? `span ${Math.ceil(height) + 12}` : '']);
    }
    // Read every height before changing spans: interleaving forces a full grid
    // layout for each card, especially while the panel changes width.
    for (const [card, span] of spans) {
      if (card.style.gridRowEnd !== span) card.style.gridRowEnd = span;
    }
  }
  resize.observe(grid);
  const changes = new MutationObserver(schedule);
  changes.observe(grid, {childList:true, attributes:true, attributeFilter:['class']});
  changes.observe(panel, {attributes:true, attributeFilter:['class', 'data-arrangement']});
  schedule();
  return () => { cancelAnimationFrame(frame); resize.disconnect(); changes.disconnect(); };
}
