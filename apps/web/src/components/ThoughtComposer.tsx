import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";

interface Props {
  onPost: (text: string) => void;
}

const MAX_LEN = 140;

/**
 * Floating input for the "thought" tool.
 * Appears at screen center when the tool is active; stays fixed so that
 * constant mousemove-driven re-renders can never blur it away mid-type.
 * Posts on Enter, cancels on Escape.
 */
export function ThoughtComposer({ onPost }: Props) {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const active = tool === "thought";
  const [visible, setVisible] = useState(false);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (active) {
      setVisible(true);
      setText("");
      // Wait one frame so the input is in the DOM before focusing.
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setVisible(false);
      setText("");
    }
  }, [active]);

  if (!visible) return null;

  const post = () => {
    const trimmed = text.trim();
    if (trimmed) onPost(trimmed);
    setTool("select");
  };

  return (
    <input
      ref={inputRef}
      className="thought-input"
      style={{
        left: "50%",
        top: "50%",
        transform: "translate(-50%, -50%)",
      }}
      value={text}
      placeholder="Share a thought… (Enter to post)"
      maxLength={MAX_LEN}
      aria-label="Post a thought"
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") post();
        else if (e.key === "Escape") setTool("select");
      }}
    />
  );
}
