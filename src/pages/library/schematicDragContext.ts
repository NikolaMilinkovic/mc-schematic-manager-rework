import { createContext, type DragEvent } from "react";

export const SCHEMATIC_DRAG_TYPE = "application/x-schematic-selection";

export type SchematicDrag = {
  start: (event: DragEvent<HTMLElement>, sourceCollectionId?: string) => void;
  end: () => void;
};

export type SchematicDragSession = {
  count: number;
  sourceCollectionId?: string;
  canDrop: (destinationId: string) => boolean;
  drop: (destinationId: string, copy: boolean) => void;
};

export const SchematicDragContext = createContext<{
  session: SchematicDragSession | null;
  begin: (session: SchematicDragSession) => void;
  end: () => void;
  copy: boolean;
  updateCopy: (copy: boolean) => void;
  drop: (destinationId: string, copy: boolean) => void;
} | null>(null);
