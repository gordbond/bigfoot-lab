export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Draws pixel art from rows of characters. '.' is empty; 'e' gets the "eye" class (it blinks). */
export function pixelArt(rows: string[], size: number, colors: Record<string, string>): SVGSVGElement {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width * size));
  svg.setAttribute('height', String(height * size));
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  rows.forEach((row, y) => {
    Array.from(row).forEach((ch, x) => {
      const fill = colors[ch];
      if (!fill) return;
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', '1');
      rect.setAttribute('height', '1');
      rect.setAttribute('fill', fill);
      if (ch === 'e') rect.setAttribute('class', 'eye');
      svg.append(rect);
    });
  });
  return svg;
}
