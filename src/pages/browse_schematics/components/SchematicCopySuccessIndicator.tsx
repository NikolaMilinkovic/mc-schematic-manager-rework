import { useEffect, useState } from "react";
import "./schematic-copy-success-indicator.scss";

type SchematicCopySuccessIndicatorProps = {
  visible: boolean;
  persistent?: boolean;
};

const EXIT_ANIMATION_MS = 220;

export default function SchematicCopySuccessIndicator({
  visible,
  persistent = false,
}: SchematicCopySuccessIndicatorProps) {
  const [display, setDisplay] = useState({
    visible,
    mounted: visible,
    exiting: false,
  });
  if (display.visible !== visible) {
    setDisplay({
      visible,
      mounted: visible || display.mounted,
      exiting: !visible && display.mounted,
    });
  }
  useEffect(() => {
    if (display.visible || !display.mounted) return;
    const timeoutId = window.setTimeout(() => {
      setDisplay((previous) =>
        previous.visible
          ? previous
          : { ...previous, mounted: false, exiting: false },
      );
    }, EXIT_ANIMATION_MS);
    return () => window.clearTimeout(timeoutId);
  }, [display.visible, display.mounted]);
  if (!display.mounted) return null;

  return (
    <div
      className={`schematic-copy-success${persistent ? " schematic-copy-success--persistent" : ""}${display.exiting ? " schematic-copy-success--exit" : ""}`}
      aria-hidden="true"
    >
      <div className="schematic-copy-success__backdrop" />
      <div className="schematic-copy-success__badge">
        <svg
          className="schematic-copy-success__check"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M5 12.5L10 17.5L19 7.5" />
        </svg>
      </div>
    </div>
  );
}
