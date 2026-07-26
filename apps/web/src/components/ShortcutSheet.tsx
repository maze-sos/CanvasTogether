import { SHORTCUTS } from "../lib/shortcuts";
import { Modal } from "./Modal";

/**
 * In-canvas keyboard reference, opened with `?`.
 *
 * Reads from the same table as the tutorials page, so the two can never
 * disagree about what a key does.
 */
export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} width={640}>
      <div className="shortcut-grid">
        {SHORTCUTS.map((group) => (
          <div className="shortcut-group" key={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.items.map((item) => (
                <div className="shortcut-row" key={item.label}>
                  <dt>
                    {item.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </dt>
                  <dd>{item.label}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </Modal>
  );
}
