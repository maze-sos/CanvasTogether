import type Konva from "konva";

/**
 * Records a replay to a WebM file.
 *
 * A Konva stage is several stacked <canvas> elements, so `captureStream` on any
 * one of them would record a single layer. Instead each frame is composited via
 * `stage.toCanvas()` onto one recording canvas, and *that* is what the stream
 * captures.
 *
 * The clip is driven by an explicit tick rather than wall-clock playback, so the
 * output is deterministic and a long session doesn't produce an hour of video.
 */
export interface RecorderOptions {
  stage: Konva.Stage;
  /** Solid backdrop; WebM has no alpha channel worth relying on. */
  background: string;
  fps?: number;
  onProgress?: (fraction: number) => void;
}

function pickMimeType(): string {
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

export function canRecordReplay(): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function"
  );
}

export class ReplayRecorder {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly recorder: MediaRecorder;
  private readonly chunks: BlobPart[] = [];
  private stopped = false;

  constructor(private readonly options: RecorderOptions) {
    const { stage, fps = 30 } = options;
    this.canvas = document.createElement("canvas");
    this.canvas.width = stage.width();
    this.canvas.height = stage.height();
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is unavailable in this browser");
    this.ctx = ctx;

    const stream = this.canvas.captureStream(fps);
    this.recorder = new MediaRecorder(stream, {
      ...(pickMimeType() ? { mimeType: pickMimeType() } : {}),
      videoBitsPerSecond: 6_000_000,
    });
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.start();
  }

  /** Composite the stage's current contents as one frame. */
  captureFrame(): void {
    if (this.stopped) return;
    const { stage, background } = this.options;
    this.ctx.fillStyle = background;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(stage.toCanvas(), 0, 0);
  }

  async finish(): Promise<Blob> {
    if (this.stopped) throw new Error("Recorder already finished");
    this.stopped = true;
    return new Promise((resolve) => {
      this.recorder.onstop = () =>
        resolve(new Blob(this.chunks, { type: "video/webm" }));
      this.recorder.stop();
    });
  }

  cancel(): void {
    if (this.stopped) return;
    this.stopped = true;
    try {
      this.recorder.stop();
    } catch {
      // Already stopped; nothing to clean up.
    }
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Revoke on the next tick so the click has consumed the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
