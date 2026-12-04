export type SelectedSchematic = { _id: string; name: string };
export type BulkAction = "delete" | "remove" | "move" | "add";
export type SelectionDialog = {
  action: BulkAction;
  ids: string[];
  scope: string;
  generation: number;
  sourceCollectionId?: string;
  sourceCollectionName?: string;
  selectionIds?: string[];
  singleItem?: boolean;
};
export type SelectionState = {
  scope: string;
  generation: number;
  active: boolean;
  items: Map<string, SelectedSchematic>;
  dialog: SelectionDialog | null;
  busy: boolean;
  unknown: boolean;
};

export const MAX_SELECTION = 500;

export function emptySelection(scope: string, generation = 0): SelectionState {
  return {
    scope,
    generation,
    active: false,
    items: new Map(),
    dialog: null,
    busy: false,
    unknown: false,
  };
}

export function addSelectionPage(
  items: Map<string, SelectedSchematic>,
  page: SelectedSchematic[],
): Map<string, SelectedSchematic> | null {
  const next = new Map(items);
  for (const item of page)
    next.set(item._id, { _id: item._id, name: item.name });
  return next.size <= MAX_SELECTION ? next : null;
}

export function selectSchematic(
  state: SelectionState,
  item: SelectedSchematic,
  toggle: boolean,
): SelectionState {
  if (state.busy || state.dialog || state.unknown) return state;
  const items = new Map(state.items);
  if (toggle && items.has(item._id)) items.delete(item._id);
  else if (items.has(item._id) || items.size < MAX_SELECTION)
    items.set(item._id, { _id: item._id, name: item.name });
  else return state;
  return { ...state, active: items.size > 0, items };
}

export function frozenSelection(
  state: SelectionState,
  action: BulkAction,
  sourceCollectionId?: string,
  sourceCollectionName?: string,
): SelectionDialog {
  return {
    action,
    ids: [...state.items.keys()],
    scope: state.scope,
    generation: state.generation,
    sourceCollectionId,
    sourceCollectionName,
  };
}

export function currentDialog(
  state: SelectionState,
  dialog: SelectionDialog,
  draftPending: boolean,
): boolean {
  return (
    !draftPending &&
    !state.busy &&
    !state.unknown &&
    state.dialog === dialog &&
    state.scope === dialog.scope &&
    state.generation === dialog.generation
  );
}

export function currentDrop(
  state: SelectionState,
  snapshot: SelectionDialog,
  draftPending: boolean,
  destinationId: string,
): boolean {
  return (
    !draftPending && !state.busy && !state.dialog && !state.unknown &&
    state.scope === snapshot.scope && state.generation === snapshot.generation &&
    (snapshot.action === "add" || snapshot.action === "move") &&
    Boolean(destinationId) && destinationId !== snapshot.sourceCollectionId &&
    snapshot.ids.length > 0 && state.items.size === (snapshot.selectionIds ?? snapshot.ids).length &&
    (snapshot.selectionIds ?? snapshot.ids).every((id) => state.items.has(id))
  );
}

export function frozenDragSelection(state: SelectionState, id: string, sourceCollectionId?: string): SelectionDialog {
  return {
    ...frozenSelection(state, sourceCollectionId ? "move" : "add", sourceCollectionId),
    ids: state.items.has(id) ? [...state.items.keys()] : [id],
    selectionIds: [...state.items.keys()],
  };
}
