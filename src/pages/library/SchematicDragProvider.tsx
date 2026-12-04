import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  SchematicDragContext,
  type SchematicDragSession,
} from "./schematicDragContext";

export default function SchematicDragProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SchematicDragSession | null>(null);
  const [copy, setCopy] = useState(false);
  const current = useRef<SchematicDragSession | null>(null);
  const begin = useCallback((next: SchematicDragSession) => {
    current.current = next;
    setSession(next);
  }, []);
  const end = useCallback(() => {
    current.current = null;
    setSession(null);
    setCopy(false);
  }, []);
  const drop = useCallback((destinationId: string, adding: boolean) => {
    const pending = current.current;
    end();
    if (pending?.canDrop(destinationId)) pending.drop(destinationId, adding);
  }, [end]);

  useEffect(() => {
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    const modifiers = (event: KeyboardEvent) => {
      if (event.key === "Escape") { end(); return; }
      if (current.current) setCopy(event.altKey);
    };
    window.addEventListener("keydown", modifiers);
    window.addEventListener("keyup", modifiers);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
      window.removeEventListener("keydown", modifiers);
      window.removeEventListener("keyup", modifiers);
    };
  }, [end]);

  return (
    <SchematicDragContext value={{ session, begin, end, drop, copy, updateCopy: setCopy }}>
      {children}
    </SchematicDragContext>
  );
}
