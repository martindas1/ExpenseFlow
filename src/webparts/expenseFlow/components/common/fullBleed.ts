export const CANVAS_STYLE_ID = 'expenseFlowCanvasOverride';

const CANVAS_CSS = [
  '[class*="CanvasSection_"],[class*="CanvasZone_"],[class*="canvasWrapper_"],[class*="workbenchWidth_"],',
  '[class*="ms-webpart-zone"],[class*="sp-webpart-zone"],[class*="contentBox_"],[class*="pageContent_"],',
  '[class*="mainContent_"],[class*="fullbleed_"]',
  '{ max-width:100% !important; width:100% !important; padding:0 !important;',
  ' margin-left:0 !important; box-sizing:border-box !important; }',
  '[class*="webPartWrapper_"],[class*="webPartContainer_"],.ms-webPartzone-cell,.ms-webPartzone',
  '{ width:100% !important; max-width:100% !important; padding:0 !important; }'
].join('\n');

export function injectCanvasStyles(styleId: string = CANVAS_STYLE_ID): void {
  if (document.getElementById(styleId)) { return; }
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = CANVAS_CSS;
  document.head.appendChild(style);
}

export function removeCanvasStyles(styleId: string = CANVAS_STYLE_ID): void {
  const style = document.getElementById(styleId);
  if (style && style.parentNode) { style.parentNode.removeChild(style); }
}

const CHROME_PROBES = [
  '#SuiteNavWrapper', '#spCommandBar', '[data-automationid="pageCommandBar"]',
  '[data-sp-feature-tag="pageCommandBar"]', '.ms-compositeHeader-commandBar'
];
const MIN_OFFSET = 48;
const MAX_OFFSET = 300;
const clamp = (v: number): number => Math.max(MIN_OFFSET, Math.min(MAX_OFFSET, Math.round(v)));

/** Bottom edge (px from the top of the window) of the SharePoint chrome still visible, so the app can start below it. */
export function measureHeaderOffset(domElement: HTMLElement): number {
  const limit = window.innerHeight * 0.35;
  let bottom = 0;
  CHROME_PROBES.forEach((selector) => {
    const elements = document.querySelectorAll(selector);
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i] as HTMLElement;
      if (window.getComputedStyle(element).display === 'none') { continue; }
      const rect = element.getBoundingClientRect();
      if (rect.height <= 0 || rect.top > limit) { continue; }
      bottom = Math.max(bottom, rect.bottom);
    }
  });
  if (bottom <= 0) {
    let smallest = 0;
    let node: HTMLElement | undefined = domElement.parentElement || undefined;
    while (node) {
      const top = node.getBoundingClientRect().top;
      if (top > 0 && (smallest === 0 || top < smallest)) { smallest = top; }
      node = node.parentElement || undefined;
    }
    bottom = smallest;
  }
  return clamp(bottom);
}
