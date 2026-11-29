// Classic script injected before ComfyUI loads: no app/store initialization dependency.
(() => {
  const script = document.currentScript;
  if (!script || window.__rmsMultinodeIcon) return;
  const icon = new URL(script.src);
  icon.pathname = icon.pathname.replace(/\/favicon\.js$/, "/favicon.ico");
  const url = icon.href;
  const observe = () => observer.observe(document.head, {childList: true, subtree: true,
    attributes: true, attributeFilter: ["href", "rel", "type", "sizes"]});
  const sync = () => {
    observer.disconnect();
    // Also yield if Helper is enabled later in this page's lifetime.
    if (document.getElementById("rms-helper-favicon-script")) { observe(); return; }
    let links = [...document.head.querySelectorAll('link[rel~="icon"]')];
    if (!links.length) {
      const link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
      links = [link];
    }
    for (const link of links) {
      if (link.href !== url) link.href = url;
      link.type = "image/x-icon";
      link.removeAttribute("sizes");
    }
    observe();
  };
  const observer = new MutationObserver(records => {
    if (records.some(record => record.target instanceof HTMLLinkElement ||
      [...record.addedNodes, ...record.removedNodes].some(node =>
        node instanceof HTMLLinkElement || node.id === "rms-helper-favicon-script"))) sync();
  });
  window.__rmsMultinodeIcon = observer;
  sync();
})();
