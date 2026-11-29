import { installGalleryMasonry } from './gallery_masonry.js';
import { studioIcon } from './studio_icons.js';

// Presentation only: results, history, Use and file operations stay owned by Multinode.
export function createUnifiedGenerations({root, panel, head, tools, sizeButton, folderButton, onFilter, onHistory, onClose, onUse, onMore}) {
  if (!document.getElementById('rms-unified-generations')) {
    const link = document.createElement('link');
    link.id = 'rms-unified-generations'; link.rel = 'stylesheet';
    link.href = new URL('./unified_generations.css?v=20261128-panel-insets', import.meta.url).href;
    document.head.append(link);
  }
  const make = (tag, cls, text) => {
    const e = document.createElement(tag); e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const button = (name, icon) => {
    const b = make('button', 'ro-iconbtn'); b.type = 'button';
    b.title = name; b.setAttribute('aria-label', name); b.innerHTML = studioIcon(icon);
    return b;
  };
  panel.classList.add('ro-unified-generations');
  const disposeMasonry = installGalleryMasonry(panel, panel.querySelector('.ro-recent-grid'));
  const title = make('h2', '', 'Generations');
  title.append(make('small', '', 'Results and history in one place'));
  const expand = button('Gallery view', 'arrows-out');
  const close = button('Close Generations', 'x-circle');
  tools.replaceChildren(sizeButton, folderButton, expand, close);
  const arrangements = make('div', 'ro-ug-arrangements');
  arrangements.setAttribute('role', 'group');
  arrangements.setAttribute('aria-label', 'Gallery arrangement');
  const chooseArrangement = value => {
    panel.dataset.arrangement = value;
    arrangements.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.arrangement === value)));
  };
  for (const [value, label] of [['masonry', 'Masonry'], ['grid', 'Grid']]) {
    const b = make('button', '', label); b.type = 'button'; b.dataset.arrangement = value;
    b.addEventListener('click', () => chooseArrangement(value)); arrangements.append(b);
  }
  chooseArrangement('masonry');
  head.replaceChildren(title, arrangements, tools);
  const filters = make('div', 'ro-ug-filters');
  const scope = make('select', ''); scope.setAttribute('aria-label', 'Mode filter');
  scope.addEventListener('pointerdown', () => scope.classList.add('is-pointer-focus'));
  scope.addEventListener('keydown', () => scope.classList.remove('is-pointer-focus'));
  scope.addEventListener('blur', () => scope.classList.remove('is-pointer-focus'));
  for (const [value, label] of [['current','Current mode'], ['all','All modes']]) {
    const o = make('option', '', label); o.value = value; scope.append(o);
  }
  const historyLabel = make('label', '');
  const history = make('input', ''); history.type = 'checkbox';
  historyLabel.append(history, document.createTextNode('Previous sessions'));
  filters.append(scope, historyLabel);
  const status = make('div', 'ro-ug-status');
  const count = make('span', '', '0 results');
  status.append(count, make('span', '', 'Double-click to view'));
  head.after(filters, status);
  const more = make('button', 'ro-ug-more', 'Load more'); more.type = 'button'; more.hidden = true;
  panel.querySelector('.ro-recent-scroll').append(more); more.addEventListener('click', onMore);
  const viewer = make('div', 'ro-ug-viewer'); viewer.hidden = true;
  viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-label', 'Image viewer');
  const viewerHead = make('div', 'ro-ug-viewer-head');
  const filename = make('span', 'ro-ug-filename');
  const use = make('button', 'ro-ug-use', 'Use'); use.type = 'button';
  const previous = button('Previous image', 'arrow-left');
  const next = button('Next image', 'arrow-right');
  const viewerClose = button('Close image', 'x-circle');
  const area = make('div', 'ro-ug-image-area'), inner = make('div', 'ro-ug-image-inner'), image = make('img', '');
  image.decoding = 'async'; viewer.tabIndex = -1;
  inner.append(image); area.append(inner); viewerHead.append(filename, previous, next, use, viewerClose); viewer.append(viewerHead, area); panel.append(viewer);
  let selected = null, returnFocus = null, returnGallery = false, viewerItems = [];
  function display(item) {
    selected = item;
    image.src = item.url; image.alt = item.filename;
    filename.textContent = item.filename; filename.title = item.filename;
  }
  function step(delta) {
    const index = viewerItems.findIndex(item => item.url === selected?.url);
    if (index < 0 || viewerItems.length < 2) return;
    display(viewerItems[(index + delta + viewerItems.length) % viewerItems.length]);
  }
  function large(value) {
    panel.classList.toggle('is-gallery', value);
    expand.title = value ? 'Compact view' : 'Gallery view';
    expand.setAttribute('aria-label', expand.title);
    expand.innerHTML = studioIcon(value ? 'arrows-in' : 'arrows-out');
  }
  function closeImage() {
    if (viewer.hidden) return;
    large(returnGallery);
    viewer.hidden = true; panel.classList.remove('is-viewing'); selected = null;
    image.removeAttribute('src');
    if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
  }
  expand.addEventListener('click', () => large(!panel.classList.contains('is-gallery')));
  close.addEventListener('click', onClose);
  viewerClose.addEventListener('click', closeImage);
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  area.addEventListener('pointerdown', () => viewer.focus({preventScroll:true}));
  scope.addEventListener('change', () => onFilter(scope.value === 'all'));
  history.addEventListener('change', () => onHistory(history.checked));
  use.addEventListener('click', () => {if (selected) onUse(selected);});
  panel.addEventListener('keydown', e => {
    if (e.target.isContentEditable || e.target.closest('input, textarea, select')) return;
    if (!viewer.hidden && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); e.stopPropagation(); step(e.key === 'ArrowLeft' ? -1 : 1); return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (!viewer.hidden) closeImage(); else onClose();
  });
  return {
    show(item, focusTarget) {
      if (viewer.hidden) returnGallery = panel.classList.contains('is-gallery');
      returnFocus = focusTarget; large(true); display(item);
      viewer.hidden = false; panel.classList.add('is-viewing');
      viewerClose.focus({preventScroll:true});
    },
    sync({items, all, includeHistory, loading, shown}) {
      viewerItems = items;
      previous.disabled = next.disabled = items.length < 2;
      more.hidden = items.length <= shown;
      scope.value = all ? 'all' : 'current'; history.checked = includeHistory;
      count.textContent = loading ? 'Loading results…' : `${items.length} results`;
      if (selected && !items.some(item => item.url === selected.url)) closeImage();
    },
    closeImage,
    dispose: disposeMasonry,
  };
}
