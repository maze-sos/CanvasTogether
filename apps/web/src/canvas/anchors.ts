import type Konva from "konva";

/**
 * The rotate handle used to be another blue dot, identical to the eight resize
 * handles — nothing about it said "this one spins the object". This paints it
 * as a circular arrow instead.
 *
 * Konva anchors are plain Rects, so the glyph arrives as a fill pattern. The
 * SVG carries its own disc and border because a Konva shape has one fill, and
 * `fillPriority("pattern")` replaces the solid colour rather than layering over
 * it. Konva sizes and centres every anchor before calling this, so the rotater
 * has to restate both.
 */
const ROTATE_PX = 40; // source artwork size
const ROTATE_SIZE = 20; // rendered size

const ROTATE_SVG = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="${ROTATE_PX}" height="${ROTATE_PX}" viewBox="0 0 40 40">`,
  `<circle cx="20" cy="20" r="18" fill="%230f1117" stroke="%2360a5fa" stroke-width="2.5"/>`,
  `<g fill="none" stroke="%23e8ebf1" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">`,
  `<path d="M28.5 20a8.5 8.5 0 1 1-2.7-6.2"/>`,
  `<path d="M29 12v6.2h-6.2"/>`,
  `</g></svg>`,
].join("");

let rotateImage: HTMLImageElement | null = null;
let rotateReady = false;

function rotateGlyph(anchor: Konva.Rect): HTMLImageElement {
  if (!rotateImage) {
    rotateImage = new Image();
    rotateImage.onload = () => {
      rotateReady = true;
      // The first transformer update happens before the image decodes; without
      // this the handle stays blank until something else triggers a redraw.
      anchor.getLayer()?.batchDraw();
    };
    rotateImage.src = `data:image/svg+xml;utf8,${ROTATE_SVG}`;
  }
  return rotateImage;
}

/** Called by Konva for every anchor on every transformer update. */
export function styleAnchor(anchor: Konva.Rect): void {
  if (!anchor.hasName("rotater")) {
    anchor.cornerRadius(2);
    return;
  }

  const image = rotateGlyph(anchor);
  anchor.width(ROTATE_SIZE);
  anchor.height(ROTATE_SIZE);
  anchor.offsetX(ROTATE_SIZE / 2);
  anchor.offsetY(ROTATE_SIZE / 2);
  anchor.cornerRadius(ROTATE_SIZE / 2);
  anchor.strokeEnabled(false);

  if (rotateReady) {
    anchor.fillPriority("pattern");
    anchor.fillPatternImage(image);
    anchor.fillPatternRepeat("no-repeat");
    anchor.fillPatternScale({
      x: ROTATE_SIZE / ROTATE_PX,
      y: ROTATE_SIZE / ROTATE_PX,
    });
  }
}
