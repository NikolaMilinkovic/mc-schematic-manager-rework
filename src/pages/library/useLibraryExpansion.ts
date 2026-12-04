import { useState } from "react";
import { collectionAncestors, type LibraryNode } from "./libraryTree";

export function useLibraryExpansion(nodes: LibraryNode[], selectedId?: string) {
  const [state, setState] = useState(() => ({
    selectedId,
    open: new Set(
      collectionAncestors(nodes, selectedId)
        .slice(0, -1)
        .map((node) => node._id),
    ),
  }));
  const path = collectionAncestors(nodes, selectedId)
    .slice(0, -1)
    .map((node) => node._id);
  // Reveal on navigation, not on every tree refresh: Collapse all remains closed.
  if (state.selectedId !== selectedId)
    setState({ selectedId, open: new Set([...state.open, ...path]) });
  const [revealed, setRevealed] = useState("");
  const pathKey = path.join("/");
  if (revealed !== pathKey) {
    setRevealed(pathKey);
    if (path.some((id) => !state.open.has(id)))
      setState({ selectedId, open: new Set([...state.open, ...path]) });
  }
  const expandable = new Set(
    nodes.flatMap((node) => (node.parent_id ? [node.parent_id] : [])),
  );
  return {
    open: state.open,
    expand(id: string) {
      setState((previous) => ({
        ...previous,
        open: new Set([...previous.open, id]),
      }));
    },
    toggle(id: string) {
      setState((previous) => {
        const open = new Set(previous.open);
        if (open.has(id)) open.delete(id);
        else open.add(id);
        return { selectedId: previous.selectedId, open };
      });
    },
    expandAll: () => setState({ selectedId, open: expandable }),
    collapseAll: () => setState({ selectedId, open: new Set() }),
    reveal: () =>
      setState({ selectedId, open: new Set([...state.open, ...path]) }),
    allOpen: [...expandable].every((id) => state.open.has(id)),
    allClosed: [...expandable].every((id) => !state.open.has(id)),
  };
}
