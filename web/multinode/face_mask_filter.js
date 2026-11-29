let nextFilterId = 0;

// The editable canvas stays untouched. Preview includes object-fit margins;
// export uses the full source, with radii measured in source pixels in both.
export function createFaceMaskFilter(source, host) {
  const ns = 'http://www.w3.org/2000/svg';
  const make = (name, attrs = {}) => {
    const element = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    return element;
  };
  const id = `rms-face-mask-filter-${++nextFilterId}`;
  const svg = make('svg', {'aria-hidden': 'true'});
  svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
  const createFilter = filterId => {
    const filter = make('filter', {id:filterId, x:0, y:0, width:1, height:1,
      filterUnits:'objectBoundingBox', primitiveUnits:'objectBoundingBox', 'color-interpolation-filters':'sRGB'});
    const expand = make('feMorphology', {operator:'dilate', radius:0});
    const blur = make('feGaussianBlur', {stdDeviation:0});
    filter.append(expand, blur); svg.append(filter);
    return {filter, expand, blur};
  };
  const output = createFilter(id), overlay = createFilter(id+'-preview');
  host.append(svg);
  const previousClip = source.style.clipPath;
  const imageClip = 'inset(var(--rms-mask-inset-y, 0px) var(--rms-mask-inset-x, 0px))';
  source.style.clipPath = imageClip;
  let settings = null, preview = true, renderFilter = '';
  const sync = () => {
    const w = Math.max(1, source.width), h = Math.max(1, source.height);
    const growth = Math.max(0, Math.min(64, Number(settings?.expand) || 0));
    const softness = Math.max(0, Math.min(64, Number(settings?.blend) || 0));
    output.expand.setAttribute('radius', `${growth / w} ${growth / h}`);
    output.blur.setAttribute('stdDeviation', `${softness / w} ${softness / h}`);
    const style = getComputedStyle(source);
    const boxW = parseFloat(style.width) || w, boxH = parseFloat(style.height) || h;
    const scale = Math.min(boxW / w, boxH / h);
    const width = w * scale / boxW, height = h * scale / boxH;
    // Clip after CSS filtering, inside the actual image rather than its letterbox.
    // Snap can temporarily override clip-path; these variables survive its restore.
    source.style.setProperty('--rms-mask-inset-x', `${(boxW-w*scale)/2}px`);
    source.style.setProperty('--rms-mask-inset-y', `${(boxH-h*scale)/2}px`);
    overlay.filter.setAttribute('x', (1-width)/2);
    overlay.filter.setAttribute('y', (1-height)/2);
    overlay.filter.setAttribute('width', width);
    overlay.filter.setAttribute('height', height);
    overlay.expand.setAttribute('radius', `${growth * scale / boxW} ${growth * scale / boxH}`);
    overlay.blur.setAttribute('stdDeviation', `${softness * scale / boxW} ${softness * scale / boxH}`);
    renderFilter = settings && (growth || softness) ? `url(#${id})` : '';
    source.style.filter = preview && renderFilter ? `url(#${id}-preview)` : '';
  };
  const observer = new MutationObserver(sync);
  observer.observe(source, {attributes:true, attributeFilter:['width', 'height']});
  const resize = new ResizeObserver(sync);
  resize.observe(source);
  return {
    configure(value, showPreview = true) { settings = value; preview = showPreview; sync(); },
    render(input = source) {
      sync();
      const output = document.createElement('canvas');
      output.width = input.width; output.height = input.height;
      const context = output.getContext('2d');
      // Editing can hide the processed overlay without changing generation.
      context.filter = renderFilter || 'none';
      context.drawImage(input, 0, 0);
      return output;
    },
    dispose() {
      observer.disconnect(); resize.disconnect(); svg.remove(); source.style.filter = '';
      if (source.style.clipPath === imageClip) source.style.clipPath = previousClip;
      source.style.removeProperty('--rms-mask-inset-x'); source.style.removeProperty('--rms-mask-inset-y');
    },
  };
}
