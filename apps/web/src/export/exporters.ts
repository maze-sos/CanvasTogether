import Konva from "konva";
import { contentBounds, inflate } from "../canvas/geometry";
import { loadImage } from "../canvas/useLoadedImage";
import type { CanvasObj } from "../yjs/objects";

function download(dataUrl: string, filename: string) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

function safeName(name: string) {
  return name.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "canvas";
}

/** Vertex list matching Konva.RegularPolygon's own convention — first point
 * straight up from center, so the SVG export lines up with the canvas. */
function regularPolygonPoints(
  cx: number,
  cy: number,
  sides: number,
  radius: number,
): string {
  const pts: string[] = [];
  for (let n = 0; n < sides; n++) {
    const a = (n * 2 * Math.PI) / sides;
    pts.push(`${cx + radius * Math.sin(a)},${cy - radius * Math.cos(a)}`);
  }
  return pts.join(" ");
}

/** Vertex list matching Konva.Star's own convention. */
function starPolygonPoints(
  cx: number,
  cy: number,
  points: number,
  innerRadius: number,
  outerRadius: number,
): string {
  const pts: string[] = [`${cx},${cy - outerRadius}`];
  for (let n = 1; n < points * 2; n++) {
    const r = n % 2 === 0 ? outerRadius : innerRadius;
    const a = (n * Math.PI) / points;
    pts.push(`${cx + r * Math.sin(a)},${cy - r * Math.cos(a)}`);
  }
  return pts.join(" ");
}

export function exportJSON(objects: CanvasObj[], roomName: string) {
  const payload = {
    format: "rcic-canvas",
    version: 1,
    exportedAt: new Date().toISOString(),
    objects,
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  );
  download(url, `${safeName(roomName)}.json`);
  URL.revokeObjectURL(url);
}

/**
 * PNG: rebuild the scene on an offscreen Konva stage sized to content bounds.
 * Images must have loaded with crossOrigin=anonymous or toDataURL throws.
 */
export async function exportPNG(objects: CanvasObj[], roomName: string) {
  if (objects.length === 0) throw new Error("Nothing to export");
  const bounds = inflate(contentBounds(objects)!, 40);
  const maxSide = Math.max(bounds.w, bounds.h);
  const scale = Math.min(1, 4096 / maxSide);

  const holder = document.createElement("div");
  holder.style.display = "none";
  document.body.appendChild(holder);
  const stage = new Konva.Stage({
    container: holder,
    width: Math.ceil(bounds.w * scale),
    height: Math.ceil(bounds.h * scale),
    scaleX: scale,
    scaleY: scale,
    x: -bounds.x * scale,
    y: -bounds.y * scale,
  });
  const layer = new Konva.Layer();
  stage.add(layer);

  const images = new Map<string, HTMLImageElement>();
  await Promise.all(
    objects
      .filter((o) => o.type === "image" && o.url)
      .map(async (o) => {
        try {
          images.set(o.id, await loadImage(o.url));
        } catch {
          // image failed to load — export continues without it
        }
      }),
  );

  try {
    layer.add(
      new Konva.Rect({
        x: bounds.x,
        y: bounds.y,
        width: bounds.w,
        height: bounds.h,
        fill: "#0f1117",
      }),
    );
    for (const o of [...objects].sort((a, b) => a.z - b.z)) {
      const group = new Konva.Group({ x: o.x, y: o.y, rotation: o.rotation });
      addShapeTo(group, o, images.get(o.id));
      layer.add(group);
    }
    const dataUrl = stage.toDataURL({ pixelRatio: 2, mimeType: "image/png" });
    download(dataUrl, `${safeName(roomName)}.png`);
  } finally {
    stage.destroy();
    holder.remove();
  }
}

function addShapeTo(group: Konva.Group, o: CanvasObj, img?: HTMLImageElement) {
  switch (o.type) {
    case "shape":
      if (o.shape === "rect")
        group.add(
          new Konva.Rect({
            width: o.w,
            height: o.h,
            fill: o.fill,
            stroke: o.stroke,
            strokeWidth: 2,
            cornerRadius: 6,
          }),
        );
      else if (o.shape === "ellipse")
        group.add(
          new Konva.Ellipse({
            x: o.w / 2,
            y: o.h / 2,
            radiusX: o.w / 2,
            radiusY: o.h / 2,
            fill: o.fill,
            stroke: o.stroke,
            strokeWidth: 2,
          }),
        );
      else if (o.shape === "triangle")
        group.add(
          new Konva.Line({
            points: [o.w / 2, 0, o.w, o.h, 0, o.h],
            closed: true,
            fill: o.fill,
            stroke: o.stroke,
            strokeWidth: 2,
          }),
        );
      else if (o.shape === "polygon")
        group.add(
          new Konva.RegularPolygon({
            x: o.w / 2,
            y: o.h / 2,
            sides: Math.max(3, Math.round(o.sides)),
            radius: Math.min(o.w, o.h) / 2,
            fill: o.fill,
            stroke: o.stroke,
            strokeWidth: 2,
          }),
        );
      else if (o.shape === "star")
        group.add(
          new Konva.Star({
            x: o.w / 2,
            y: o.h / 2,
            numPoints: Math.max(3, Math.round(o.starPoints)),
            innerRadius:
              (Math.min(o.w, o.h) / 2) *
              Math.min(0.95, Math.max(0.05, o.innerRadius)),
            outerRadius: Math.min(o.w, o.h) / 2,
            fill: o.fill,
            stroke: o.stroke,
            strokeWidth: 2,
          }),
        );
      else if (o.shape === "arrow")
        group.add(
          new Konva.Arrow({
            points: o.flip ? [o.w, 0, 0, o.h] : [0, 0, o.w, o.h],
            stroke: o.stroke,
            fill: o.stroke,
            strokeWidth: 2,
            pointerLength: 10,
            pointerWidth: 10,
          }),
        );
      else
        // Plain line, or a connector rendered from its last-committed box —
        // exports are a point-in-time snapshot, not a live view.
        group.add(
          new Konva.Line({
            points: o.flip ? [o.w, 0, 0, o.h] : [0, 0, o.w, o.h],
            stroke: o.stroke,
            strokeWidth: 2,
          }),
        );
      break;
    case "text":
      group.add(
        new Konva.Text({
          text: o.text,
          fontSize: o.fontSize,
          fill: o.fill === "#fde68a" ? "#111827" : o.fill,
          width: o.w,
          fontFamily: `${o.fontFamily}, Inter, system-ui, sans-serif`,
          fontStyle:
            [o.bold ? "bold" : "", o.italic ? "italic" : ""]
              .filter(Boolean)
              .join(" ") || "normal",
          textDecoration: o.underline ? "underline" : "",
          align: o.textAlign,
        }),
      );
      break;
    case "sticky":
      group.add(
        new Konva.Rect({
          width: o.w,
          height: o.h,
          fill: o.fill,
          cornerRadius: 4,
        }),
      );
      group.add(
        new Konva.Text({
          x: 10,
          y: 10,
          width: o.w - 20,
          height: o.h - 20,
          text: o.text,
          fontSize: o.fontSize,
          fill: "#111827",
          fontFamily: `${o.fontFamily}, Inter, system-ui, sans-serif`,
          fontStyle:
            [o.bold ? "bold" : "", o.italic ? "italic" : ""]
              .filter(Boolean)
              .join(" ") || "normal",
          textDecoration: o.underline ? "underline" : "",
          align: o.textAlign,
          wrap: "word",
        }),
      );
      break;
    case "image":
      if (img)
        group.add(new Konva.Image({ image: img, width: o.w, height: o.h }));
      else
        group.add(new Konva.Rect({ width: o.w, height: o.h, fill: "#e5e7eb" }));
      break;
    case "audio":
      group.add(
        new Konva.Rect({
          width: o.w,
          height: o.h,
          fill: "#1f2937",
          cornerRadius: 12,
        }),
      );
      group.add(
        new Konva.Text({
          x: 14,
          y: o.h / 2 - 8,
          text: "▶ Voice note",
          fontSize: 15,
          fill: "#e5e7eb",
        }),
      );
      break;
  }
}

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const FONT_STACK = "Inter, system-ui, sans-serif";

let measureCtx: CanvasRenderingContext2D | null = null;
/** Word-wrap with real text metrics (same font the canvas renders with). */
function wrapText(text: string, fontSize: number, maxWidth: number): string[] {
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d")!;
  }
  measureCtx.font = `${fontSize}px ${FONT_STACK}`;
  const width = (s: string) => measureCtx!.measureText(s).width;
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    let line = "";
    for (const word of raw.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (width(candidate) <= maxWidth || !line) {
        line = candidate;
        // A single word wider than the box: hard-break it by characters.
        while (width(line) > maxWidth && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && width(line.slice(0, cut)) > maxWidth) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Fetch-free image inlining: reuse the (crossOrigin-clean) loader cache. */
async function imageDataUri(url: string): Promise<string | null> {
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/** SVG: parallel serializer over the object model (the renderer is WebGL/canvas). */
export async function exportSVG(objects: CanvasObj[], roomName: string) {
  if (objects.length === 0) throw new Error("Nothing to export");
  const b = inflate(contentBounds(objects)!, 40);

  // Inline every image as a data URI so the SVG is fully self-contained
  // (opens offline, no CORS dependency on the bucket).
  const inlined = new Map<string, string>();
  await Promise.all(
    objects
      .filter((o) => o.type === "image" && o.url)
      .map(async (o) => {
        const uri = await imageDataUri(o.url);
        if (uri) inlined.set(o.id, uri);
      }),
  );

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${Math.round(b.w)}" height="${Math.round(b.h)}">`,
    `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#0f1117"/>`,
  );
  for (const o of [...objects].sort((a, c) => a.z - c.z)) {
    const cx = o.x + o.w / 2;
    const cy = o.y + o.h / 2;
    const tf = o.rotation
      ? ` transform="rotate(${o.rotation} ${cx} ${cy})"`
      : "";
    switch (o.type) {
      case "shape":
        if (o.shape === "rect")
          parts.push(
            `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="6" fill="${o.fill}" stroke="${o.stroke}" stroke-width="2"${tf}/>`,
          );
        else if (o.shape === "ellipse")
          parts.push(
            `<ellipse cx="${cx}" cy="${cy}" rx="${o.w / 2}" ry="${o.h / 2}" fill="${o.fill}" stroke="${o.stroke}" stroke-width="2"${tf}/>`,
          );
        else if (o.shape === "triangle")
          parts.push(
            `<polygon points="${cx},${o.y} ${o.x + o.w},${o.y + o.h} ${o.x},${o.y + o.h}" fill="${o.fill}" stroke="${o.stroke}" stroke-width="2"${tf}/>`,
          );
        else if (o.shape === "polygon")
          parts.push(
            `<polygon points="${regularPolygonPoints(cx, cy, Math.max(3, Math.round(o.sides)), Math.min(o.w, o.h) / 2)}" fill="${o.fill}" stroke="${o.stroke}" stroke-width="2"${tf}/>`,
          );
        else if (o.shape === "star")
          parts.push(
            `<polygon points="${starPolygonPoints(
              cx,
              cy,
              Math.max(3, Math.round(o.starPoints)),
              (Math.min(o.w, o.h) / 2) *
                Math.min(0.95, Math.max(0.05, o.innerRadius)),
              Math.min(o.w, o.h) / 2,
            )}" fill="${o.fill}" stroke="${o.stroke}" stroke-width="2"${tf}/>`,
          );
        else {
          // Plain line/arrow, or a connector at its last-committed box —
          // exports are a point-in-time snapshot, not a live view.
          const [x1, y1, x2, y2] = o.flip
            ? [o.x + o.w, o.y, o.x, o.y + o.h]
            : [o.x, o.y, o.x + o.w, o.y + o.h];
          parts.push(
            `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.stroke}" stroke-width="2"${tf}/>`,
          );
        }
        break;
      case "text":
        parts.push(
          svgText(o, o.x, o.y, o.fill === "#fde68a" ? "#111827" : o.fill, tf),
        );
        break;
      case "sticky":
        parts.push(
          `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="4" fill="${o.fill}"${tf}/>`,
        );
        parts.push(svgText(o, o.x + 10, o.y + 10, "#111827", tf));
        break;
      case "image":
        parts.push(
          `<image x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" href="${esc(inlined.get(o.id) ?? o.url)}" preserveAspectRatio="none"${tf}/>`,
        );
        break;
      case "audio": {
        // Same card the canvas renders, hyperlinked to the recording so the
        // exported SVG stays playable (a static image can't embed a player).
        const r = o.h / 3;
        parts.push(`<a xlink:href="${esc(o.url)}" href="${esc(o.url)}">`);
        parts.push(
          `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="12" fill="#1f2937" stroke="${esc(o.stroke)}"${tf}/>`,
          `<circle cx="${o.x + o.h / 2}" cy="${o.y + o.h / 2}" r="${r}" fill="#10b981"${tf}/>`,
          `<polygon points="${o.x + o.h / 2 - 4},${o.y + o.h / 2 - 8} ${o.x + o.h / 2 - 4},${o.y + o.h / 2 + 8} ${o.x + o.h / 2 + 9},${o.y + o.h / 2}" fill="#fff"${tf}/>`,
          `<text x="${o.x + o.h}" y="${o.y + o.h / 2 + 5}" font-size="15" fill="#e5e7eb" font-family="${FONT_STACK}"${tf}>Voice note</text>`,
        );
        parts.push(`</a>`);
        break;
      }
    }
  }
  parts.push("</svg>");
  const url = URL.createObjectURL(
    new Blob([parts.join("\n")], { type: "image/svg+xml" }),
  );
  download(url, `${safeName(roomName)}.svg`);
  URL.revokeObjectURL(url);
}

function svgText(
  o: CanvasObj,
  x: number,
  y: number,
  color: string,
  tf: string,
): string {
  // SVG has no automatic wrapping — wrap with real metrics for the same font
  // the canvas uses, so exports line-break where the editor did.
  const maxWidth = o.type === "sticky" ? o.w - 20 : o.w;
  const lines = wrapText(o.text || "", o.fontSize, Math.max(20, maxWidth));
  const spans = lines
    .map(
      (l, i) =>
        `<tspan x="${x}" dy="${i === 0 ? o.fontSize * 0.9 : o.fontSize}">${esc(l)}</tspan>`,
    )
    .join("");
  const weight = o.bold ? ` font-weight="bold"` : "";
  const style = o.italic ? ` font-style="italic"` : "";
  const decoration = o.underline ? ` text-decoration="underline"` : "";
  return `<text x="${x}" y="${y}" font-size="${o.fontSize}" fill="${color}" font-family="${o.fontFamily}, ${FONT_STACK}"${weight}${style}${decoration}${tf}>${spans}</text>`;
}
