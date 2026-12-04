import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  SchematicDragContext,
  type SchematicDragSession,
} from "./schematicDragContext";

export default function SchematicDragProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SchematicDragSession | null>(null);
  const current = useRef<SchematicDragSession | null>(null);
  const begin = useCallback((next: SchematicDragSession) => {
    current.current = next;
    setSession(next);
  }, []);
  const end = useCallback(() => {
    current.current = null;
    setSession(null);
  }, []);
  const drop = useCallback((destinationId: string) => {
    const pending = current.current;
    end();
    if (pending?.canDrop(destinationId)) pending.drop(destinationId);
  }, [end]);

  useEffect(() => {
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, [end]);

  return (
    <SchematicDragContext value={{ session, begin, end, drop }}>
      {children}
    </SchematicDragContext>
  );
}
