import Modal from "../../../components/animatedModal/AnimatedModal";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Group,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  IconDownload,
  IconFolderSymlink,
  IconTrash,
} from "@tabler/icons-react";
import ActionConfirmModal from "../../../components/actionConfirmModal/ActionConfirmModal";
import "../../collections/components/collection_details/create-schematic-modal.scss";
import "../../upload_schematics/components/collectionsPicker/collections-picker.scss";
import { useLibraryStore } from "../../../store/library_store";
import { useUserStore } from "../../../store/user_store";
import { collectionAncestors } from "../../library/libraryTree";
import type { SelectedSchematic } from "./selectionState";
import type { SchematicSelection } from "./useSchematicSelection";
import "./schematic-selection.scss";

type Props = {
  hideCollections?: boolean;
  extraActions?: React.ReactNode;
  selection: SchematicSelection;
  page: SelectedSchematic[];
  pageLoading: boolean;
  collectionId?: string;
  collectionName?: string;
};

export default function SchematicSelectionToolbar({
  hideCollections = false,
  extraActions,
  selection,
  page,
  pageLoading,
  collectionId,
  collectionName,
}: Props) {
  const { state } = selection;
  const user = useUserStore((store) => store.activeUser);
  const permissions = user?.permissions as
    | {
        schematic?: {
          download_schematic?: boolean;
          remove_schematic?: boolean;
        };
        collection?: { edit_collection?: boolean };
      }
    | undefined;
  const nodes = useLibraryStore((store) => store.nodes);
  const treeLoading = useLibraryStore((store) => store.isLoading);
  const treeError = useLibraryStore((store) => store.error);
  const fetchTree = useLibraryStore((store) => store.fetchTree);
  const dialog = state.dialog;
  const needsDestination =
    dialog?.action === "move" || dialog?.action === "add";
  const [destination, setDestination] = useState<string | null>(null);
  const dialogKey = dialog
    ? JSON.stringify([dialog.generation, dialog.action, dialog.ids])
    : "";
  const [lastDialogKey, setLastDialogKey] = useState(dialogKey);
  if (lastDialogKey !== dialogKey) {
    setLastDialogKey(dialogKey);
    setDestination(null);
  }
  useEffect(() => {
    if (needsDestination) void fetchTree();
  }, [needsDestination, fetchTree]);
  if (!state.items.size && !dialog && !state.unknown && !state.busy) return null;
  const disabled = selection.locked || !state.items.size || pageLoading;
  const title =
    dialog?.action === "delete"
      ? "Delete schematics"
      : dialog?.action === "remove"
        ? "Remove from collection"
        : dialog?.action === "move"
          ? "Move to collection"
          : "Add to collection";
  const options = nodes
    .filter((node) => node._id !== collectionId)
    .map((node) => ({
      value: node._id,
      label: collectionAncestors(nodes, node._id)
        .map((ancestor) => ancestor.name)
        .join(" / "),
    }));

  return (
    <section className="schematic-selection" aria-label="Schematic selection">
      {state.items.size > 0 && <Group gap="xs" wrap="nowrap" className="schematic-selection__controls">
        <Text fw={600} aria-live="polite">
          Selected: {state.items.size}
        </Text>
        <Button
          variant="default"
          size="xs"
          disabled={selection.locked || pageLoading || !page.length}
          onClick={() => selection.selectPage(page)}
        >
          Select page
        </Button>
        <Button
          variant="default"
          size="xs"
          disabled={state.busy || Boolean(dialog)}
          onClick={selection.clear}
        >
          Clear selection
        </Button>
        {permissions?.schematic?.download_schematic && (
          <Button
            variant="default"
            size="xs"
            leftSection={<IconDownload size={15} />}
            disabled={disabled}
            loading={state.busy && !dialog}
            onClick={() => void selection.downloadSelected()}
          >
            Download ZIP
          </Button>
        )}
        {extraActions}
        {!hideCollections && permissions?.collection?.edit_collection && (
          <>
            <Button
              variant="default"
              size="xs"
              leftSection={<IconFolderSymlink size={15} />}
              disabled={disabled}
              onClick={() =>
                selection.open(
                  collectionId ? "move" : "add",
                  collectionId,
                  collectionName,
                )
              }
            >
              {collectionId ? "Move to collection" : "Add to collection"}
            </Button>
            {collectionId && (
              <Button variant="default" size="xs" disabled={disabled}
                onClick={() => selection.open("add", collectionId, collectionName)}>
                Add to collection
              </Button>
            )}
            {collectionId && (
              <Button
                variant="default"
                size="xs"
                disabled={disabled}
                onClick={() =>
                  selection.open("remove", collectionId, collectionName)
                }
              >
                Remove from collection
              </Button>
            )}
          </>
        )}
        {permissions?.schematic?.remove_schematic && (
          <Button
            variant="default"
            size="xs"
            leftSection={<IconTrash size={15} />}
            disabled={disabled}
            onClick={() =>
              selection.open("delete", collectionId, collectionName)
            }
          >
            Delete
          </Button>
        )}
      </Group>}
      {state.busy && !state.items.size && <Text size="sm" role="status">Updating schematic…</Text>}
      {state.unknown && (
        <Alert color="orange" mt="xs" title="Result uncertain">
          Reload and review the library before another action.{" "}
          <Button
            variant="subtle"
            size="compact-sm"
            onClick={() => window.location.reload()}
          >
            Reload and review
          </Button>
        </Alert>
      )}
      <ActionConfirmModal
        opened={Boolean(dialog && !needsDestination)}
        onClose={selection.close}
        onConfirm={() => {
          if (dialog) void selection.execute(dialog);
        }}
        title={title}
        description={
          dialog
            ? `${dialog.ids.length} schematic${dialog.ids.length === 1 ? "" : "s"}, including selections on other pages. ${dialog.action === "delete" ? "This permanently deletes these schematics from the library and every collection. This action cannot be undone." : `Remove from “${dialog.sourceCollectionName}”. Files and other collection memberships are kept.`}`
            : ""
        }
        confirmLabel={`${dialog?.action === "delete" ? "Delete" : "Remove"} ${dialog?.ids.length ?? 0}`}
        isLoading={state.busy}
      />
      <Modal
        opened={Boolean(dialog && needsDestination)}
        onClose={selection.close}
        title={
          <Title order={3} className="create-schematic-modal__title">
            {title}
          </Title>
        }
        centered
        radius="sm"
        closeOnClickOutside={!state.busy}
        closeOnEscape={!state.busy}
        classNames={{
          root: "create-schematic-modal",
          content: "create-schematic-modal__content",
          header: "create-schematic-modal__header",
          title: "create-schematic-modal__title-slot",
          body: "create-schematic-modal__body",
        }}
        closeButtonProps={{
          disabled: state.busy,
          className: "create-schematic-modal__close-button",
        }}
      >
        {dialog && needsDestination && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (
                destination &&
                !state.busy &&
                !treeLoading &&
                !treeError &&
                options.some((option) => option.value === destination)
              )
                void selection.execute(dialog, destination);
            }}
          >
            <Stack gap="md">
              <Text c="var(--text-secondary)" size="sm">
                {dialog.ids.length} schematic
                {dialog.ids.length === 1 ? "" : "s"}
                {dialog.singleItem ? "." : ", including selections on other pages."}
                {dialog.action === "move" &&
                  ` Move from “${dialog.sourceCollectionName}”. Other collection memberships are kept.`}
              </Text>
              {treeError && (
                <Alert color="red" role="alert">
                  {treeError}
                  <Button
                    type="button"
                    size="compact-sm"
                    variant="subtle"
                    className="ui-button-template ui-button-template--surface"
                    onClick={() => void fetchTree()}
                    disabled={state.busy}
                  >
                    Retry
                  </Button>
                </Alert>
              )}
              <Select
                label="Destination collection"
                placeholder={
                  treeLoading ? "Loading collections…" : "Choose collection"
                }
                data={options}
                searchable
                value={destination}
                onChange={setDestination}
                disabled={state.busy || treeLoading}
                radius="sm"
                classNames={{
                  label: "create-schematic-modal__field-label",
                  input: "create-schematic-modal__field-input",
                  dropdown: "collections-picker__dropdown",
                  option: "collections-picker__option",
                }}
                nothingFoundMessage="No collections available"
              />
              <Group grow gap="xs">
                <Button
                  type="button"
                  radius="sm"
                  variant="subtle"
                  className="ui-button-template ui-button-template--surface"
                  onClick={selection.close}
                  disabled={state.busy}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  radius="sm"
                  className="ui-button-template ui-button-template--accent"
                  loading={state.busy}
                  disabled={
                    !destination ||
                    treeLoading ||
                    Boolean(treeError) ||
                    !options.some((option) => option.value === destination)
                  }
                >
                  {dialog.action === "move" ? "Move" : "Add"}{" "}
                  {dialog.ids.length}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </section>
  );
}
