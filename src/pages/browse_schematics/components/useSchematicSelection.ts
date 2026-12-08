import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { popupMessage } from "../../../lib/popupMessage";
import {
  downloadSchematicArchive,
  refreshSchematicWorkspace,
  runSchematicBulkAction,
} from "../../../lib/schematicBulkActions";
import {
  libraryAccountKey,
  useLibraryStore,
} from "../../../store/library_store";
import { useUserStore } from "../../../store/user_store";
import { personalAssetLocked, useSchematicPersonalStore } from "../../../store/schematic_personal_store";
import { SCHEMATIC_DRAG_TYPE, SchematicDragContext, type SchematicDrag } from "../../library/schematicDragContext";
import {
  addSelectionPage,
  currentDialog,
  currentDrop,
  emptySelection,
  frozenSelection,
  frozenDragSelection,
  MAX_SELECTION,
  selectSchematic,
  type BulkAction,
  type SelectedSchematic,
  type SelectionDialog,
} from "./selectionState";

export function useSchematicSelection(scope: string, draftPending = false) {
  const dragContext = useContext(SchematicDragContext);
  const endDrag = dragContext?.end;
  const actor = useUserStore((state) => state.activeUser);
  const sessionEpoch = useUserStore((state) => state.sessionEpoch);
  const epoch = useLibraryStore((state) => state.accountEpoch);
  const studio = useLibraryStore((state) => state.studioId);
  const [studioIdentity, setStudioIdentity] = useState({
    id: studio,
    version: 0,
  });
  if (studio && studio !== studioIdentity.id) {
    // Learning the initial studio from the folder tree is hydration, not a
    // navigation event. A later change of known studio still resets selection.
    setStudioIdentity({
      id: studio,
      version: studioIdentity.id
        ? studioIdentity.version + 1
        : studioIdentity.version,
    });
  }
  const fullScope = JSON.stringify([
    actor?._id,
    actor?.role,
    actor?.parent_user_id,
    epoch,
    sessionEpoch,
    studioIdentity.version,
    scope,
  ]);
  const [state, setState] = useState(() => emptySelection(fullScope));
  if (state.scope !== fullScope)
    setState(emptySelection(fullScope, state.generation + 1));
  else if (draftPending && state.dialog) setState({ ...state, dialog: null });
  const live = useRef({ state, draftPending, mounted: true });
  useEffect(() => useSchematicPersonalStore.subscribe((next, previous) => {
    if (next.unavailable === previous.unavailable || !next.unavailable.length) return;
    setState((current) => {
      const items = new Map(current.items);
      for (const id of next.unavailable) items.delete(id);
      if (items.size === current.items.size) return current;
      return { ...current, items, active: items.size > 0, dialog: null, generation: current.generation + (current.busy ? 0 : 1) };
    });
  }), []);
  const request = useRef<symbol | null>(null);
  const download = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    live.current = { state, draftPending, mounted: true };
  }, [state, draftPending]);
  useEffect(
    () => () => {
      live.current.mounted = false;
      download.current?.abort();
    },
    [],
  );
  useLayoutEffect(() => {
    download.current?.abort();
    request.current = null;
  }, [fullScope]);
  useLayoutEffect(() => () => endDrag?.(), [endDrag, fullScope]);

  const select = useCallback((item: SelectedSchematic, toggle = false) => {
    if (personalAssetLocked(item._id)) return;
    const current = live.current;
    if (
      current.draftPending ||
      current.state.busy ||
      current.state.dialog ||
      current.state.unknown
    )
      return;
    if (
      !current.state.items.has(item._id) &&
      current.state.items.size >= MAX_SELECTION
    ) {
      popupMessage(
        "Select at most 500 schematics. Unselect an item to make room.",
        "info",
      );
      return;
    }
    setState((previous) => selectSchematic(previous, item, toggle));
  }, []);

  const reset = useCallback(() => {
    if (live.current.state.busy) return;
    setState((previous) => ({
      ...emptySelection(previous.scope, previous.generation + 1), unknown: previous.unknown,
    }));
  }, []);
  useEffect(() => {
    const clearOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented ||
          !live.current.state.items.size || live.current.state.busy ||
          document.querySelector('[role="dialog"], [role="menu"]')) return;
      endDrag?.();
      reset();
    };
    window.addEventListener("keydown", clearOnEscape);
    return () => window.removeEventListener("keydown", clearOnEscape);
  }, [endDrag, reset]);
  const forget = useCallback((id: string) => {
    setState((previous) => {
      const items = new Map(previous.items);
      items.delete(id);
      return {
        ...previous,
        items,
        active: items.size > 0,
        dialog: previous.dialog?.ids.includes(id) ? null : previous.dialog,
      };
    });
  }, []);
  const selectPage = useCallback((items: SelectedSchematic[]) => {
    items = items.filter((item) => !personalAssetLocked(item._id));
    if (!items.length) return;
    const current = live.current;
    if (
      current.draftPending ||
      current.state.busy ||
      current.state.dialog ||
      current.state.unknown
    )
      return;
    if (!addSelectionPage(current.state.items, items)) {
      popupMessage(
        `Page does not fit. ${MAX_SELECTION - current.state.items.size} selection slots remain.`,
        "info",
      );
      return;
    }
    setState((previous) => ({
      ...previous,
      active: true,
      items: addSelectionPage(previous.items, items) ?? previous.items,
    }));
  }, []);
  const open = useCallback(
    (action: BulkAction, sourceId?: string, sourceName?: string, item?: SelectedSchematic) => {
      const current = live.current;
      if ((item ? [item._id] : [...current.state.items.keys()]).some(personalAssetLocked)) return;
      if (
        (!current.state.items.size && !item) ||
        current.state.busy ||
        current.state.unknown ||
        current.draftPending ||
        request.current
      )
        return;
      setState((previous) => ({
        ...previous,
        dialog: {
          ...frozenSelection(previous, action, sourceId, sourceName),
          ...(item ? { ids: [item._id], singleItem: true } : {}),
        },
      }));
    },
    [],
  );
  const close = useCallback(() => {
    if (!request.current)
      setState((previous) => ({ ...previous, dialog: null }));
  }, []);
  const markUnknown = useCallback(
    () =>
      setState((previous) => ({
        ...previous,
        active: previous.items.size > 0,
        unknown: true,
        dialog: null,
      })),
    [],
  );

  async function execute(dialog: SelectionDialog, destinationId?: string, fromDrop = false) {
    const silentSuccess = fromDrop || dialog.action === "move";
    if (
      request.current ||
      !(fromDrop
        ? currentDrop(live.current.state, dialog, live.current.draftPending, destinationId ?? "")
        : currentDialog(live.current.state, dialog, live.current.draftPending))
    )
      return;
    const token = Symbol();
    request.current = token;
    const account = libraryAccountKey();
    const epochAtStart = useLibraryStore.getState().accountEpoch;
    const sameAccount = () =>
      account === libraryAccountKey() &&
      epochAtStart === useLibraryStore.getState().accountEpoch;
    const isCurrent = () =>
      live.current.mounted &&
      sameAccount() &&
      live.current.state.scope === dialog.scope &&
      live.current.state.generation === dialog.generation;
    setState((previous) => ({ ...previous, busy: true, ...(dialog.action === "move" ? { dialog: null } : {}) }));
    try {
      const result = await runSchematicBulkAction(dialog, destinationId);
      if (isCurrent()) {
        setState((previous) => {
          const items = new Map(previous.items);
          for (const id of result.succeededIds) items.delete(id);
          for (const failure of result.failed)
            if (failure.code === "UNAVAILABLE") items.delete(failure.id);
          return {
            ...previous,
            items,
            active: items.size > 0,
            dialog: null,
            unknown: result.outcome === "unknown",
          };
        });
      }
      const refreshed = sameAccount() && (dialog.action !== "move" || result.outcome === "committed")
        ? await refreshSchematicWorkspace(account)
        : false;
      if (isCurrent() && (!silentSuccess || result.outcome !== "committed")) {
        const message =
          result.outcome === "committed"
            ? !refreshed
              ? "Saved; reload to refresh the library."
              : result.warnings.length
                ? `${result.message} Image cleanup needs attention.`
                : result.message
            : result.message;
        popupMessage(
          message,
          result.outcome === "committed"
            ? result.warnings.length || !refreshed
              ? "warning"
              : "success"
            : "error",
        );
      }
    } finally {
      if (request.current === token) request.current = null;
      if (isCurrent()) setState((previous) => ({ ...previous, busy: false }));
    }
  }

  function canEditCollections() {
    return Boolean((useUserStore.getState().activeUser?.permissions as
      { collection?: { edit_collection?: boolean } } | undefined)?.collection?.edit_collection);
  }

  function startDrag(event: DragEvent<HTMLElement>, sourceCollectionId?: string) {
    const current = live.current;
    const schematicId = event.currentTarget.dataset.schematicId;
    if (!dragContext || !canEditCollections() || request.current ||
        current.draftPending || current.state.busy || current.state.dialog || current.state.unknown ||
        !schematicId) {
      event.preventDefault();
      return;
    }
    const snapshot = frozenDragSelection(current.state, schematicId, sourceCollectionId);
    if (snapshot.ids.some(personalAssetLocked)) { event.preventDefault(); return; }
    const account = libraryAccountKey();
    const epochAtStart = useLibraryStore.getState().accountEpoch;
    const pathname = window.location.pathname;
    dragContext.begin({
      count: snapshot.ids.length,
      sourceCollectionId,
      canDrop: (destinationId) => {
        const tree = useLibraryStore.getState();
        return live.current.mounted && account === libraryAccountKey() &&
          epochAtStart === tree.accountEpoch && pathname === window.location.pathname &&
          canEditCollections() && !request.current && !tree.isLoading && !tree.error &&
          tree.nodes.some((node) => node._id === destinationId) &&
          currentDrop(live.current.state, snapshot, live.current.draftPending, destinationId);
      },
      drop: (destinationId, copy) => {
        void execute(copy ? { ...snapshot, action: "add" } : snapshot, destinationId, true);
      },
    });
    dragContext.updateCopy(event.altKey);
    event.dataTransfer.effectAllowed = sourceCollectionId ? "copyMove" : "copy";
    event.dataTransfer.setData(SCHEMATIC_DRAG_TYPE, String(snapshot.ids.length));
    const preview = document.createElement("div");
    preview.className = "schematic-drag-preview";
    preview.textContent = `${snapshot.ids.length} schematic${snapshot.ids.length === 1 ? "" : "s"}`;
    document.body.appendChild(preview);
    event.dataTransfer.setDragImage(preview, 16, 16);
    requestAnimationFrame(() => preview.remove());
  }

  async function downloadSelected() {
    const current = live.current;
    if (
      !current.state.items.size ||
      current.state.busy ||
      current.state.dialog ||
      current.state.unknown ||
      current.draftPending ||
      request.current
    )
      return;
    const snapshot = frozenSelection(current.state, "delete");
    const token = Symbol();
    request.current = token;
    const controller = new AbortController();
    download.current = controller;
    const sameSession = () =>
      live.current.mounted &&
      live.current.state.scope === snapshot.scope &&
      live.current.state.generation === snapshot.generation;
    setState((previous) => ({ ...previous, busy: true }));
    try {
      await downloadSchematicArchive(snapshot.ids, controller.signal);
      if (sameSession()) popupMessage("Download started.", "success");
    } catch (error) {
      if (sameSession() && !controller.signal.aborted)
        popupMessage(
          error instanceof Error
            ? error.message
            : "Could not download archive.",
          "error",
        );
    } finally {
      if (request.current === token) request.current = null;
      if (download.current === controller) download.current = null;
      if (sameSession()) setState((previous) => ({ ...previous, busy: false }));
    }
  }

  return {
    state,
    select,
    reset,
    forget,
    selectPage,
    open,
    close,
    execute,
    downloadSelected,
    markUnknown,
    drag: dragContext && canEditCollections() && !state.busy && !state.dialog && !state.unknown && !draftPending
      ? { start: startDrag, end: dragContext.end } satisfies SchematicDrag
      : undefined,
    clear: reset,
    locked:
      state.busy || Boolean(state.dialog) || state.unknown || draftPending,
    interactionScope: `${state.scope}:${state.generation}:${state.active}`,
  };
}

export type SchematicSelection = ReturnType<typeof useSchematicSelection>;
