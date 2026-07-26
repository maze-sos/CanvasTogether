import logoUrl from "../assets/logo.png";

interface Props {
  size?: number;
  /** Renders the wordmark beside the logo. */
  withName?: boolean;
  className?: string;
}

/**
 * The product's mark. Replaces the 🎨 emoji that used to stand in for a logo —
 * emoji render differently on every platform, which is the opposite of what a
 * brand mark is for.
 */
export function BrandMark({ size = 32, withName = false, className }: Props) {
  return (
    <span className={`brandmark ${className ?? ""}`}>
      <img
        src={logoUrl}
        width={size}
        height={size}
        alt=""
        className="brandmark-img"
        style={{ width: size, height: size }}
      />
      {withName && <span className="brandmark-name">CanvasTogether</span>}
    </span>
  );
}
