import { useId, type ReactNode, type CSSProperties } from "react";
import { useLocalStorage } from "@mantine/hooks";
import { useUserStore } from "../../store/user_store";

export default function EntityFileSplit({ list, preview }: { list: ReactNode; preview: ReactNode }) {
  const user = useUserStore(state => state.activeUser);
  const [width, setWidth] = useLocalStorage<number>({
    key: `entity-file-pane:${String(user?.role)}:${String(user?._id)}`, defaultValue: 38,
  });
  const id = useId();
  const clamped = Math.max(20, Math.min(65, Number.isFinite(width) ? width : 38));
  return <div className="entity-split" style={{ "--entity-left": `${clamped}fr`, "--entity-right": `${100 - clamped}fr` } as CSSProperties}>
    <div className="entity-split__panes">
      <div id={`${id}-files`} className="entity-files__list">{list}</div>
      <div role="separator" tabIndex={0} aria-label="Resize file list and preview" aria-orientation="vertical"
        aria-controls={`${id}-files ${id}-preview`} aria-valuemin={20} aria-valuemax={65} aria-valuenow={Math.round(clamped)}
        className="entity-split__handle"
        onPointerDown={event => { if (event.button === 0) { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); } }}
        onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const bounds = event.currentTarget.parentElement!.getBoundingClientRect();
          setWidth(Math.max(20, Math.min(65, (event.clientX - bounds.left) / bounds.width * 100)));
        }}
        onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
        onDoubleClick={() => setWidth(38)}
        onKeyDown={event => {
          const next = event.key === "ArrowLeft" ? clamped - 2 : event.key === "ArrowRight" ? clamped + 2 : event.key === "Home" ? 20 : event.key === "End" ? 65 : null;
          if (next !== null) { event.preventDefault(); setWidth(Math.max(20, Math.min(65, next))); }
        }} />
      <div id={`${id}-preview`} className="entity-files__preview">{preview}</div>
    </div>
  </div>;
}
