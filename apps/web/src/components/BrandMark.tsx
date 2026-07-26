import { useTheme } from "../lib/theme";

interface Props {
  /**
   * `lockup` shows the full logo (mark + wordmark) and is the default anywhere
   * there is horizontal room. `icon` shows only the square app mark, for tight
   * chrome like the canvas top bar where a wordmark would be unreadable anyway.
   */
  variant?: "lockup" | "icon";
  /** Rendered height in px; the lockup's width follows from it. */
  size?: number;
  className?: string;
}

/**
 * The product mark, using the real brand files rather than the emoji that used
 * to stand in for a logo.
 *
 * Two artwork variants exist — one drawn for dark surfaces, one for light — and
 * the app's resolved theme decides which is used, because a logo has to
 * contrast with what is actually behind it rather than with the OS setting.
 * (The favicon switches on the browser's colour scheme directly; that mark sits
 * on the browser's own chrome. See index.html.)
 *
 * The source artwork is square with the lockup floating in the middle, so the
 * CSS crops the empty margin away — see `.brandmark-lockup`.
 */
export function BrandMark({ variant = "lockup", size = 32, className }: Props) {
  const { theme } = useTheme();
  const isIcon = variant === "icon";

  const src = isIcon
    ? `/icons/${theme}/android-icon-192x192.png`
    : `/logo-${theme}.png`;

  return (
    <span
      className={`brandmark brandmark-${variant} ${className ?? ""}`}
      style={{ ["--bm-size" as string]: `${size}px` }}
    >
      <img
        src={src}
        alt="CanvasTogether"
        className="brandmark-img"
        decoding="async"
      />
    </span>
  );
}
