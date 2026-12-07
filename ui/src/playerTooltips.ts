/** Upstream players can restore title after ready. Keep names without hover tooltips. */
export function suppressPlayerTooltips(root: HTMLElement): () => void {
  const clean = () => {
    for (const media of root.querySelectorAll<HTMLElement>("video, iframe")) {
      const title = media.getAttribute("title");
      if (title && !media.hasAttribute("aria-label")) media.setAttribute("aria-label", title);
      for (let element: HTMLElement | null = media; element && root.contains(element); element = element.parentElement) {
        if (element.hasAttribute("title")) element.removeAttribute("title");
      }
    }
  };
  clean();
  const observer = new MutationObserver(clean);
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });
  return () => observer.disconnect();
}
