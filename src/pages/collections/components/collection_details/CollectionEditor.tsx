import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Badge,
  Button,
  Card,
  FileButton,
  Group,
  Image,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconDeviceFloppy, IconPhoto, IconTrash } from "@tabler/icons-react";
import {
  useCollectionsStore,
  type CollectionDetail,
} from "../../../../store/collections_store";
import {
  libraryAccountKey,
  useLibraryStore,
} from "../../../../store/library_store";
import { useUserStore } from "../../../../store/user_store";
import { useTagsStore } from "../../../../store/tags_store";
import { refreshSchematicWorkspace } from "../../../../lib/schematicBulkActions";
import { popupMessage } from "../../../../lib/popupMessage";
import TagsInput from "../../../upload_schematics/components/tagsInput/TagsInput";
import { buildCollectionUpdateFormData } from "./methods/buildCollectionUpdateFormData";
import { validateCollectionForm } from "./methods/validateCollectionForm";
import "./collectionDetails.scss";

export default function CollectionEditor({
  collection,
  compact = true,
  onDelete,
  onSaved,
}: {
  collection: CollectionDetail;
  compact?: boolean;
  onDelete?: () => void;
  onSaved?: () => void;
}) {
  const user = useUserStore((state) => state.activeUser);
  const permissions = user?.permissions as
    | {
        collection?: { edit_collection?: boolean; remove_collection?: boolean };
      }
    | undefined;
  const canEdit = Boolean(permissions?.collection?.edit_collection);
  const canRemove = Boolean(permissions?.collection?.remove_collection);
  const [name, setName] = useState(collection.name);
  const [tags, setTags] = useState(collection.tag_ids ?? []);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState(collection.image?.url ?? "");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const submitting = useCollectionsStore((state) => state.isSubmitting);
  const isSubmitting = busy || submitting;
  const isCompactLayout = compact;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (imagePreview.startsWith("blob:")) URL.revokeObjectURL(imagePreview);
    },
    [imagePreview],
  );
  function chooseImage(file: File | null) {
    setImageFile(file);
    setImagePreview(
      file ? URL.createObjectURL(file) : (collection.image?.url ?? ""),
    );
  }
  async function handleSaveChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || pending.current || isSubmitting) return;
    const validated = validateCollectionForm({ name, tags });
    setName(validated.name);
    setTags(validated.tags);
    if (validated.error) {
      popupMessage(validated.error, "error");
      return;
    }
    pending.current = true;
    setBusy(true);
    const account = libraryAccountKey();
    const epoch = useLibraryStore.getState().accountEpoch;
    const current = () =>
      mounted.current &&
      account === libraryAccountKey() &&
      epoch === useLibraryStore.getState().accountEpoch;
    try {
      const form = await buildCollectionUpdateFormData({
        name: validated.name,
        tags: validated.tags,
        imageFile,
      });
      if (!current()) return;
      const result = await useCollectionsStore
        .getState()
        .updateCollection(collection._id, form, { refresh: false });
      if (!current()) return;
      if (!result.success) {
        if (result.code === "TAG_SELECTION_UNAVAILABLE")
          void useTagsStore.getState().fetchTags();
        popupMessage(result.message, "error");
        return;
      }
      const refreshed = await refreshSchematicWorkspace(account);
      if (!current()) return;
      setImageFile(null);
      popupMessage(
        refreshed ? result.message : "Saved; reload to refresh the library.",
        refreshed ? "success" : "warning",
      );
      onSaved?.();
    } catch (error) {
      if (current())
        popupMessage(
          error instanceof Error
            ? error.message
            : "Failed to update collection.",
          "error",
        );
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }
  return (
    <Card
      className={`collection-details__editor-card${
        isCompactLayout ? " collection-details__editor-card--sidebar" : ""
      }`}
      radius="sm"
      p="lg"
    >
      <div className="collection-details__editor-header">
        <div className="collection-details__editor-heading">
          <Title order={1} className="collection-details__editor-title">
            {collection.name}
          </Title>
        </div>
      </div>
      <Group gap="xs" className="collection-details__editor-meta">
        <Badge
          radius="sm"
          variant="light"
          className="collection-details__badge"
        >
          {collection.schematicCount} schematics
        </Badge>
        <Badge
          radius="sm"
          variant="light"
          className="collection-details__badge"
        >
          {collection.tags.length} tags
        </Badge>
      </Group>

      <form className="collection-details__form" onSubmit={handleSaveChanges}>
        <div className="collection-details__form-grid">
          <div className="collection-details__preview-column">
            <FileButton
              accept="image/*"
              onChange={chooseImage}
              disabled={!canEdit || isSubmitting}
            >
              {(buttonProps) => (
                <button
                  type="button"
                  {...buttonProps}
                  className="collection-details__preview-trigger"
                  aria-label="Choose new image"
                >
                  <div className="collection-details__preview-shell">
                    {imagePreview ? (
                      <Image
                        src={imagePreview}
                        alt={`${collection.name} preview`}
                        className="collection-details__preview-image"
                        radius="sm"
                      />
                    ) : (
                      <div className="collection-details__preview-empty">
                        <IconPhoto size={28} />
                        <Text>No preview image</Text>
                      </div>
                    )}
                    <span className="collection-details__preview-caption">
                      Click to change image
                    </span>
                  </div>
                </button>
              )}
            </FileButton>
          </div>

          <div className="collection-details__fields-column">
            <Stack gap="md">
              <TextInput
                label="Collection name"
                placeholder="Collection name"
                value={name}
                disabled={!canEdit || isSubmitting}
                onChange={(event) => setName(event.currentTarget.value)}
                radius="sm"
                classNames={{
                  label: "collection-details__field-label",
                  input: "collection-details__field-input ui-input-template",
                }}
              />

              <TagsInput
                tags={tags}
                setTags={setTags}
                disabled={!canEdit || isSubmitting}
              />

              <Group
                grow
                wrap="nowrap"
                className="collection-details__form-actions"
              >
                <Button
                  type="submit"
                  radius="sm"
                  leftSection={<IconDeviceFloppy size={16} />}
                  loading={isSubmitting}
                  disabled={!canEdit}
                  className="ui-button-template ui-button-template--accent collection-details__action-button"
                >
                  Save
                </Button>
                <Button
                  type="button"
                  radius="sm"
                  variant="default"
                  leftSection={<IconTrash size={16} />}
                  onClick={onDelete}
                  disabled={isSubmitting || !canRemove || !onDelete}
                  className="collection-details__action-button collection-details__action-button--danger"
                >
                  Remove
                </Button>
              </Group>
            </Stack>
          </div>
        </div>
      </form>
    </Card>
  );
}
