import { useId, useState } from "react";
import { IconEye, IconEyeOff } from "./icons";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  minLength?: number;
  required?: boolean;
  placeholder?: string;
  /** Shown under the field; use for rules rather than waiting for a server error. */
  hint?: string;
}

/**
 * Password input with a reveal toggle.
 *
 * Hiding the characters with no way to check them is a common source of failed
 * sign-ins, and typing a long passphrase blind is worse than the shoulder-surf
 * risk it guards against. The toggle is a button so it is reachable by keyboard
 * and announces its state.
 */
export function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  minLength,
  required,
  placeholder,
  hint,
}: Props) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-wrap">
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          minLength={minLength}
          required={required}
          placeholder={placeholder}
          aria-describedby={hint ? hintId : undefined}
        />
        <button
          type="button"
          className="password-toggle"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          tabIndex={0}
        >
          {visible ? <IconEyeOff size={16} /> : <IconEye size={16} />}
        </button>
      </div>
      {hint && (
        <span className="field-hint" id={hintId}>
          {hint}
        </span>
      )}
    </div>
  );
}
