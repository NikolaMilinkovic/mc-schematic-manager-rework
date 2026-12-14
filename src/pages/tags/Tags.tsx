import Modal from "../../components/animatedModal/AnimatedModal";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconEdit, IconPlus, IconSearch, IconTrash } from "@tabler/icons-react";
import AuthenticatedPageBackground from "../../components/authenticatedPageBackground/AuthenticatedPageBackground";
import ActionConfirmModal from "../../components/actionConfirmModal/ActionConfirmModal";
import { useTagsStore, type StudioTag } from "../../store/tags_store";
import { popupMessage } from "../../lib/popupMessage";
import "./tags.scss";

export default function Tags() {
  const {
    tags,
    canManage,
    isLoading,
    hasLoaded,
    error,
    fetchTags,
    createTag,
    renameTag,
    deleteTag,
  } = useTagsStore();
  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<StudioTag | null>(null);
  const [editName, setEditName] = useState("");
  const [removing, setRemoving] = useState<StudioTag | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    void fetchTags();
  }, [fetchTags]);

  async function loadCurrentName() {
    if (!editing) return;
    setBusy(true);
    const loaded = await fetchTags();
    const current = useTagsStore
      .getState()
      .tags.find((tag) => tag._id === editing._id);
    setBusy(false);
    if (!loaded || !current) {
      setActionError(
        loaded
          ? "This tag no longer exists."
          : "Could not load the current name. Your draft is unchanged.",
      );
      return;
    }
    setEditing(current);
    setEditName(current.name);
    setActionError(null);
  }

  async function save(action: "create" | "rename" | "delete") {
    setBusy(true);
    setActionError(null);
    const result =
      action === "create"
        ? await createTag(newName)
        : action === "rename" && editing
          ? await renameTag(editing, editName)
          : action === "delete" && removing
            ? await deleteTag(removing)
            : { success: false, message: "Select a tag first." };
    setBusy(false);
    if (!result.success) {
      setActionError(result.message);
      return;
    }
    if (action === "create") setNewName("");
    setEditing(null);
    setRemoving(null);
    popupMessage(
      result.refreshFailed
        ? result.message
        : action === "delete"
          ? "Tag deleted."
          : "Tag saved.",
      result.refreshFailed ? "warning" : "success",
    );
  }

  const visible = tags.filter((tag) =>
    tag.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <AuthenticatedPageBackground className="tag-settings">
      <Stack className="tag-settings__content" gap="md">
        <Stack className="tag-settings__controls" gap="md">
          <div className="tag-settings__heading">
            <Title order={2} className="tag-settings__title">
              Studio tags
            </Title>
            <Text className="tag-settings__subtitle">
              Manage tags for schematics and collections. Renaming keeps
              assignments; tags in use cannot be deleted.
            </Text>
          </div>
          {error && (
            <Alert color="red" title="Could not load tags">
              {error}
              <Button
                variant="subtle"
                className="tag-settings__button tag-settings__button--muted"
                onClick={() => void fetchTags()}
              >
                Retry
              </Button>
            </Alert>
          )}
          {actionError && !editing && !removing && (
            <Alert color="red">{actionError}</Alert>
          )}
          <Paper p="md" className="tag-settings__create-panel">
            <Stack gap="md">
              {canManage && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void save("create");
                  }}
                >
                  <Group align="flex-end" wrap="nowrap">
                    <TextInput
                      label="New tag"
                      placeholder="Tag name"
                      value={newName}
                      maxLength={80}
                      required
                      disabled={busy}
                      onChange={(event) =>
                        setNewName(event.currentTarget.value)
                      }
                      className="tag-settings__new-name"
                      classNames={{
                        input: "ui-input-template tag-settings__input",
                        label: "tag-settings__label",
                      }}
                    />
                    <Button
                      type="submit"
                      variant="subtle"
                      className="tag-settings__button tag-settings__button--add"
                      leftSection={<IconPlus size={14} aria-hidden="true" />}
                      loading={busy}
                      disabled={!newName.trim()}
                    >
                      Add tag
                    </Button>
                  </Group>
                </form>
              )}
              <TextInput
                aria-label="Search tags"
                placeholder="Search tags"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
                leftSection={<IconSearch size={16} aria-hidden="true" />}
                classNames={{ input: "ui-input-template tag-settings__input" }}
              />
            </Stack>
          </Paper>
          {hasLoaded && !canManage && (
            <Text className="tag-settings__subtitle">
              Only the studio owner can create, rename, or delete tags.
            </Text>
          )}

          {isLoading && <Loader size="sm" aria-label="Loading tags" />}
          {hasLoaded && !tags.length && (
            <Text className="tag-settings__subtitle">
              No tags yet.{" "}
              {canManage
                ? "Add a tag to start organizing assets."
                : "Ask the studio owner to add tags."}
            </Text>
          )}
          {tags.length > 0 && !visible.length && (
            <Text className="tag-settings__subtitle">
              No tags match your search.
            </Text>
          )}
        </Stack>
        <ul className="tag-settings__list" aria-label="Studio tags">
          {visible.map((tag) => (
            <li className="tag-settings__row" key={tag._id}>
              <Text className="tag-settings__name">{tag.name}</Text>
              {canManage && (
                <Group gap={6} wrap="nowrap" className="tag-settings__actions">
                  <Button
                    size="xs"
                    variant="subtle"
                    className="tag-settings__button tag-settings__button--muted"
                    aria-label={`Rename tag ${tag.name}`}
                    title="Rename tag"
                    disabled={busy}
                    onClick={() => {
                      setActionError(null);
                      setEditing(tag);
                      setEditName(tag.name);
                    }}
                  >
                    <IconEdit size={14} aria-hidden="true" />
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    className="tag-settings__button tag-settings__button--danger"
                    aria-label={`Delete tag ${tag.name}`}
                    title="Delete tag"
                    disabled={busy}
                    onClick={() => {
                      setActionError(null);
                      setRemoving(tag);
                    }}
                  >
                    <IconTrash size={14} aria-hidden="true" />
                  </Button>
                </Group>
              )}
            </li>
          ))}
        </ul>
      </Stack>
      <Modal
        opened={Boolean(editing)}
        onClose={() => {
          if (!busy) {
            setEditing(null);
            setActionError(null);
          }
        }}
        title="Rename tag"
        closeOnEscape={!busy}
        closeOnClickOutside={!busy}
        classNames={{
          content: "tag-settings__modal-content",
          header: "tag-settings__modal-header",
          title: "tag-settings__modal-title",
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save("rename");
          }}
        >
          <Stack>
            <TextInput
              label="Tag name"
              classNames={{
                input: "ui-input-template tag-settings__input",
                label: "tag-settings__label",
              }}
              value={editName}
              maxLength={80}
              required
              disabled={busy}
              onChange={(event) => setEditName(event.currentTarget.value)}
              autoFocus
            />
            {actionError && (
              <Alert color="red">
                {actionError}
                <Button
                  variant="subtle"
                  className="tag-settings__button tag-settings__button--muted"
                  disabled={busy}
                  onClick={() => void loadCurrentName()}
                >
                  Load current name
                </Button>
              </Alert>
            )}
            <Group justify="flex-end">
              <Button
                variant="subtle"
                className="tag-settings__button tag-settings__button--muted"
                disabled={busy}
                onClick={() => {
                  setEditing(null);
                  setActionError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="subtle"
                className="tag-settings__button tag-settings__button--add"
                loading={busy}
                disabled={!editName.trim()}
              >
                Save name
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
      <ActionConfirmModal
        opened={Boolean(removing)}
        onClose={() => {
          if (!busy) {
            setRemoving(null);
            setActionError(null);
          }
        }}
        onConfirm={() => void save("delete")}
        title="Delete tag"
        description={`Delete “${removing?.name ?? ""}”? Tags assigned to a schematic or collection cannot be deleted.`}
        confirmLabel="Delete"
        isLoading={busy}
        error={actionError}
      />
    </AuthenticatedPageBackground>
  );
}
