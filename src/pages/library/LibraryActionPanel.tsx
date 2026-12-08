import { useEffect, useRef, useState } from "react";
import { Alert, Button, Text } from "@mantine/core";
import {
  useCollectionsStore,
  type CollectionDetail,
} from "../../store/collections_store";
import { libraryAccountKey, useLibraryStore } from "../../store/library_store";
import { useSchematicsStore } from "../../store/schematic_store";
import { refreshSchematicWorkspace } from "../../lib/schematicBulkActions";
import customFetch from "../../lib/custom_fetch";
import { popupMessage } from "../../lib/popupMessage";
import ActionConfirmModal from "../../components/actionConfirmModal/ActionConfirmModal";
import Loading from "../../components/loading/Loading";
import AppModal from "../../components/appModal/AppModal";
import CollectionEditor from "../collections/components/collection_details/CollectionEditor";
import CreateSchematicModal from "../collections/components/collection_details/CreateSchematicModal";
import ManageSchematicsModal from "../collections/components/collection_details/ManageSchematicsModal";
import type { LibraryNode } from "./libraryTree";
import type { SidebarAction } from "./LibrarySidebar";

export type LibraryAction = { kind: SidebarAction; node: LibraryNode };

export default function LibraryActionPanel({
  action,
  onClose,
  onRemoved,
}: {
  action: LibraryAction;
  onClose: () => void;
  onRemoved: (node: LibraryNode) => void;
}) {
  const { node, kind } = action;
  const [loaded, setLoaded] = useState<{
    collection?: CollectionDetail;
    error?: string;
  }>({});
  const [retry, setRetry] = useState(0);
  const [remove, setRemove] = useState(kind === "delete");
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editorBusy, setEditorBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const submitting = useCollectionsStore((state) => state.isSubmitting);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (kind !== "edit") return;
    const controller = new AbortController();
    void customFetch<{ collection?: CollectionDetail; message?: string }>(
      `/get-collection/${node._id}?page=1&pageSize=1`,
      "GET",
      undefined,
      {},
      controller.signal,
    )
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.status >= 400 || !response.data?.collection)
          throw new Error(
            response.data?.message || "Could not load collection.",
          );
        setLoaded({ collection: response.data.collection });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setLoaded({
            error:
              error instanceof Error
                ? error.message
                : "Could not load collection.",
          });
      });
    return () => controller.abort();
  }, [kind, node._id, retry]);

  async function deleteCollection() {
    if (pending.current || submitting) return;
    pending.current = true;
    setBusy(true);
    const account = libraryAccountKey();
    const epoch = useLibraryStore.getState().accountEpoch;
    const current = () =>
      mounted.current &&
      account === libraryAccountKey() &&
      epoch === useLibraryStore.getState().accountEpoch;
    try {
      const result = await useCollectionsStore
        .getState()
        .removeCollection(node._id);
      if (!current()) return;
      if (!result.success) {
        setRemoveError(result.message);
        return;
      }
      onRemoved(node);
      // Deletion does not alter another collection's membership. Avoid re-reading
      // the deleted route while its parent navigation is committing.
      const reads = await Promise.allSettled([
        useLibraryStore.getState().fetchTree(),
        useCollectionsStore.getState().fetchCollections(),
        useCollectionsStore.getState().fetchCollectionOptions(),
        useSchematicsStore.getState().fetchSchematics(undefined, true),
      ]);
      if (!current()) return;
      const refreshed = reads.every(
        (read) => read.status === "fulfilled" && read.value !== false,
      );
      popupMessage(
        refreshed ? result.message : "Deleted; reload to refresh the library.",
        refreshed ? "success" : "warning",
      );
      onClose();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          document
            .querySelector<HTMLElement>(
              '.library__sidebar [aria-current="page"], .library__sidebar .library__root-link, button[aria-label="Open collections"]',
            )
            ?.focus({ preventScroll: true });
        }),
      );
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }
  function close() {
    if (!busy && !editorBusy && !submitting && !remove) onClose();
  }
  return (
    <>
      <AppModal
        opened={kind === "edit"}
        onClose={close}
        size="lg"
        title="Edit collection"
        busy={busy || editorBusy || submitting}
      >
        {loaded.collection ? (
          <CollectionEditor
            collection={loaded.collection}
            onDelete={() => setRemove(true)}
            onSubmittingChange={setEditorBusy}
          />
        ) : loaded.error ? (
          <Alert color="red">
            {loaded.error}
            <Button
              variant="subtle"
              onClick={() => setRetry((value) => value + 1)}
            >
              Retry
            </Button>
          </Alert>
        ) : (
          <Loading />
        )}
      </AppModal>
      {kind === "upload" && (
        <CreateSchematicModal
          opened
          onClose={close}
          onSuccess={() => {
            void refreshSchematicWorkspace();
          }}
          preselectedCollection={{
            collection_id: node._id,
            collection_name: node.name,
          }}
        />
      )}
      {kind === "manage" && (
        <ManageSchematicsModal
          opened
          onClose={close}
          collectionId={node._id}
          collectionName={node.name}
          onSaved={refreshSchematicWorkspace}
        />
      )}
      <ActionConfirmModal
        opened={remove}
        onClose={() => {
          if (!busy) {
            if (kind === "delete") onClose();
            else setRemove(false);
          }
        }}
        onConfirm={() => void deleteCollection()}
        title="Delete collection"
        description={`Delete “${node.name}”? Schematic files and their other memberships are kept. Child collections must be moved or removed first.`}
        confirmLabel="Delete collection"
        isLoading={busy}
        error={removeError}
        zIndex={450}
      />
      {busy && (
        <Text className="sr-only" role="status">
          Deleting collection…
        </Text>
      )}
    </>
  );
}
