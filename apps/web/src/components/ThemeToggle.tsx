import type { ThemePreference } from "../lib/theme";
import { useTheme } from "../lib/theme";
import { IconMoon, IconSun, IconSystem } from "./icons";

const OPTIONS: {
  value: ThemePreference;
  label: string;
  Icon: (p: { size?: number }) => JSX.Element;
}[] = [
  { value: "light", label: "Light", Icon: IconSun },
  { value: "dark", label: "Dark", Icon: IconMoon },
  { value: "system", label: "System", Icon: IconSystem },
];

/**
 * Three-way appearance control. "System" is the default and follows the
 * browser; picking light or dark overrides it and is remembered.
 *
 * A segmented control rather than a two-state switch, because a switch can't
 * express "follow the browser" — and without that option, choosing once means
 * never following the OS again.
 */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { preference, setPreference } = useTheme();

  return (
    <div
      className={`theme-toggle ${compact ? "compact" : ""}`}
      role="radiogroup"
      aria-label="Appearance"
    >
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={preference === value}
          className={preference === value ? "active" : ""}
          onClick={() => setPreference(value)}
          title={`${label} appearance`}
        >
          <Icon size={15} />
          {!compact && <span>{label}</span>}
          {compact && <span className="sr-only">{label}</span>}
        </button>
      ))}
    </div>
  );
}
