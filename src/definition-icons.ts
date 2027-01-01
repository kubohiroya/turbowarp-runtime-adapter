/** Small pictures beside the words for a use and a scope. The words stay, so the pictures are hidden from screen readers. */
export type IconName = 'general' | 'event' | 'all' | 'sprite' | 'stage' | 'missing';

/** Drawn in a box of 16 by 16, in the colour of the text beside it. */
const PATHS: Readonly<Record<IconName, {d: string; filled?: true}>> = {
  // A tag.
  general: {d: 'M2.5 2.5h5l6 6-5 5-6-6zM5.4 5.4h.01'},
  // A flash.
  event: {d: 'M9.2 1.5 3.5 9h3.7l-.9 5.5L12.5 7H8.6z', filled: true},
  // Several figures.
  all: {d: 'M6 7.5a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6M1.7 13.2c0-2.6 1.8-4 4.3-4s4.3 1.4 4.3 4M10.4 3.1a2.3 2.3 0 0 1 0 4.2M11.7 9.5c1.6.5 2.6 1.8 2.6 3.7'},
  // One figure.
  sprite: {d: 'M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M3.3 13.5c0-2.8 1.9-4.2 4.7-4.2s4.7 1.4 4.7 4.2'},
  // A screen.
  stage: {d: 'M2 3h12v8H2zM5.5 13.7h5M8 11v2.7'},
  missing: {d: 'M8 2.2 14.3 13.3H1.7zM8 6.3v3.4M8 11.6h.01'}
};

const SVG = 'http://www.w3.org/2000/svg';

export function drawIcon(document: Document, name: IconName): SVGSVGElement {
  const {d, filled} = PATHS[name];
  const svg = document.createElementNS(SVG, 'svg');
  const path = document.createElementNS(SVG, 'path');
  const set = (element: Element, attributes: Record<string, string>) => {
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  };
  set(svg, {viewBox: '0 0 16 16', width: '16', height: '16', 'aria-hidden': 'true', 'data-icon': name});
  set(path, {
    d, fill: filled ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': '1.5',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round'
  });
  svg.append(path);
  return svg;
}
