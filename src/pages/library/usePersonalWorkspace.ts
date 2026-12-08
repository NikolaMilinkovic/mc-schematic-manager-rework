import { useEffect } from "react";
import { useSchematicPersonalStore } from "../../store/schematic_personal_store";

export function usePersonalWorkspace() {
  useEffect(() => {
    let dragging = false;
    const update = () => {
      const blocked = dragging || Boolean(document.querySelector('[role="dialog"]'));
      if (useSchematicPersonalStore.getState().workspaceBlocked !== blocked)
        useSchematicPersonalStore.setState({ workspaceBlocked: blocked });
    };
    const start = (event: DragEvent) => { if (!event.defaultPrevented) { dragging = true; update(); } };
    const end = () => { dragging = false; update(); };
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
      useSchematicPersonalStore.setState({ workspaceBlocked: false });
    };
  }, []);
}
