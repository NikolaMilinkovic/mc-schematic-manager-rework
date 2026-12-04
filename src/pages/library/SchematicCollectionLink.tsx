import { useContext, useState, type ComponentProps, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { SCHEMATIC_DRAG_TYPE, SchematicDragContext, type SchematicDragSession } from "./schematicDragContext";

export default function SchematicCollectionLink({
  collectionId,
  children,
  title,
  ...props
}: ComponentProps<typeof Link> & { collectionId: string }) {
  const drag = useContext(SchematicDragContext);
  const [hovered, setHovered] = useState<SchematicDragSession | null>(null);
  const over = Boolean(drag?.session && hovered === drag.session);
  const allowed = Boolean(drag?.session?.canDrop(collectionId));
  const hint = allowed && drag?.session
    ? `${drag.session.sourceCollectionId ? "Move" : "Add"} ${drag.session.count} schematic${drag.session.count === 1 ? "" : "s"} to ${title}`
    : undefined;
  function accepts(event: DragEvent<HTMLAnchorElement>) {
    return event.dataTransfer.types.includes(SCHEMATIC_DRAG_TYPE);
  }

  return (
    <Link
      {...props}
      title={over && hint ? hint : title}
      draggable={false}
      data-drop-allowed={allowed || undefined}
      data-drop-active={allowed && over || undefined}
      onDragEnter={(event) => {
        if (accepts(event) && allowed) {
          event.preventDefault();
          setHovered(drag?.session ?? null);
        }
      }}
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = allowed
          ? drag?.session?.sourceCollectionId ? "move" : "copy"
          : "none";
        setHovered(allowed ? drag?.session ?? null : null);
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
          setHovered(null);
      }}
      onDrop={(event) => {
        setHovered(null);
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        drag?.drop(collectionId);
      }}
    >
      {children}
      {allowed && over && <span className="library__drop-label">{drag?.session?.sourceCollectionId ? "Move" : "Add"} {drag?.session?.count}</span>}
    </Link>
  );
}
