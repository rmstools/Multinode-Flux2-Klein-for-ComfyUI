// Browser drags and copied images may contain HTML/URLs instead of a File.
export function browserImageReference(transfer) {
  const read = type => { try { return transfer?.getData(type) || ''; } catch { return ''; } };
  const reference = value => {
    const raw = String(value || '').trim();
    if (!/^(?:https?:\/\/|data:image\/|blob:)/i.test(raw)) return null;
    try {
      const url = new URL(raw);
      if (url.username || url.password) return null;
      if (url.protocol === 'blob:' && url.origin !== location.origin) return null;
      const name = url.searchParams.get('filename') || decodeURIComponent(url.pathname.split('/').pop() || '');
      return { url: url.href, filename: /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i.test(name) ? name : '' };
    } catch { return null; }
  };
  const html = read('text/html');
  if (html) {
    // A template stays inert: pasted markup must never execute or load resources.
    const template = document.createElement('template');
    template.innerHTML = html;
    const image = template.content.querySelector('img');
    const found = reference(image?.getAttribute('src'));
    if (found) return found;
  }
  for (const type of ['text/uri-list', 'text/plain']) {
    for (const line of read(type).split(/\r?\n/)) {
      if (line.trim().startsWith('#')) continue;
      const found = reference(line);
      if (found) return found;
    }
  }
  return null;
}

export async function fetchBrowserImage(reference, { signal, importUrl } = {}) {
  const url = new URL(reference.url, location.href);
  const external = url.origin !== location.origin && /^https?:$/.test(url.protocol);
  let response;
  try {
    response = await fetch(url.href, { signal, ...(external ? { credentials: 'omit', referrerPolicy: 'no-referrer' } : {}) });
  } catch (error) {
    if (error.name === 'AbortError' || !external) throw error;
    if (!importUrl) throw new Error('The website did not allow loading this image. Copy the image itself or download it and drop the file.');
    response = await fetch(importUrl, { method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: url.href }) });
    if (response.status === 404) throw new Error('Restart ComfyUI once to enable images from websites.');
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.error || `Image request failed (${response.status})`);
    }
  }
  if (!response.ok) throw new Error(`Image request failed (${response.status})`);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('This link is a page, not an image. Copy or drag the image itself.');
  const extension = ({ 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' })[blob.type] || blob.type.slice(6).split(';')[0];
  return new File([blob], reference.filename || `browser_image.${extension}`, { type: blob.type });
}
