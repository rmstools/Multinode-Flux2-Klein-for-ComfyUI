export function createResultSizeBadge(badge, label) {
  let selectedUrl = '';
  let selectedSize = '';
  let request = 0;
  badge.hidden = true;
  return function sync(url, size = '') {
    url ||= '';
    if (url === selectedUrl && size === selectedSize) return;
    selectedUrl = url;
    selectedSize = size;
    const token = ++request;
    badge.hidden = !size;
    label.textContent = size;
    if (size || !url) return;
    const image = new Image();
    image.onload = () => {
      if (token !== request || !image.naturalWidth || !image.naturalHeight) return;
      label.textContent = `${image.naturalWidth}×${image.naturalHeight}`;
      badge.hidden = false;
    };
    image.src = url;
  };
}
