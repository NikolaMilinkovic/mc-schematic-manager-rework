import { useTagsStore } from "../../../../store/tags_store";
import { useId, useState } from "react";
import {
  ActionIcon,
  Button,
  Stack,
  TextInput,
  Title,
} from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { IconChevronRight, IconChevronLeft, IconX } from "@tabler/icons-react";
import { popupMessage } from "../../../../lib/popupMessage";
import { compressImage, encodeToBlurHash } from "../../../../lib/imageUtils";
import {
  useCollectionsStore,
  type Collection,
} from "../../../../store/collections_store";
import ImgInput from "../../../upload_schematics/components/imgInput/ImgInput";
import TagsInput from "../../../upload_schematics/components/tagsInput/TagsInput";
import "./add-collection.scss";

type AddCollectionProps = {
  onSuccess?: (collection?: Collection) => void;
  onCollapse?: () => void;
  parentId?: string | null;
};

function uniqueTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
}

function fileExt(file: File): string {
  return file.name.split(".").pop()?.toLowerCase() ?? "";
}

async function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
  });
}

function AddCollection({
  onSuccess,
  onCollapse,
  parentId,
}: AddCollectionProps) {
  const createCollection = useCollectionsStore(
    (state) => state.createCollection,
  );
  const isSubmitting = useCollectionsStore((state) => state.isSubmitting);
  const [sidebarExpanded, setSidebarExpanded] = useLocalStorage<boolean>({
    key: "collection-add-expanded",
    defaultValue: true,
    getInitialValueInEffect: false,
  });
  const expanded = Boolean(onCollapse) || sidebarExpanded;
  const contentId = useId();
  const [name, setName] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);

  function resetForm() {
    setName("");
    setTags([]);
    setImageFile(null);
  }

  function routeDroppedFile(files: FileList) {
    const file = files[0];
    if (!file) {
      return;
    }

    const ext = fileExt(file);
    if (["png", "jpg", "jpeg", "webp"].includes(ext)) {
      setImageFile(file);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const normalizedName = name.trim();
    const normalizedTags = uniqueTags(tags);
    setName(normalizedName);
    setTags(normalizedTags);

    if (!normalizedName) {
      popupMessage("Please provide a collection name.", "error");
      return;
    }

    try {
      const formData = new FormData();
      formData.append("collection_name", normalizedName);
      if (parentId !== undefined) formData.append("parent_id", parentId ?? "");
      formData.append("tag_ids", JSON.stringify(normalizedTags));

      if (imageFile) {
        const compressedImage = await compressImage(imageFile);
        const imageBase64 = await toBase64(compressedImage);
        formData.append("avatar", imageBase64);

        const { blurHash, width, height } =
          await encodeToBlurHash(compressedImage);
        formData.append("blurHash", blurHash);
        formData.append("blurHashWidth", String(width));
        formData.append("blurHashHeight", String(height));
      }

      const result = await createCollection(formData);
      if (!result.success) {
        if (result.code === "TAG_SELECTION_UNAVAILABLE")
          void useTagsStore.getState().fetchTags();
        popupMessage(result.message, "error");
        return;
      }

      popupMessage(result.message, "success");
      resetForm();
      onSuccess?.(result.data);
    } catch (error) {
      popupMessage(
        error instanceof Error
          ? error.message
          : "Failed to add collection. Please try again.",
        "error",
      );
    }
  }

  return (
    <div className="add-collection-panel" data-collapsed={!expanded}>
      <div className="add-collection-panel__header">
        <Title order={3} className="add-collection-panel__title">
          Add New Collection
        </Title>
        <ActionIcon
          variant="subtle"
          radius="sm"
          className={`add-collection-panel__collapse${onCollapse ? " ui-close-button" : ""}`}
          disabled={Boolean(onCollapse) && isSubmitting}
          onClick={onCollapse ?? (() => setSidebarExpanded((value) => !value))}
          aria-label={
            onCollapse ? "Close add collection" : expanded ? "Collapse add collection" : "Expand add collection"
          }
          aria-expanded={onCollapse ? undefined : expanded}
          aria-controls={contentId}
        >
          {onCollapse ? <IconX size={18} /> : expanded ? (
            <IconChevronLeft size={16} />
          ) : (
            <IconChevronRight size={16} />
          )}
        </ActionIcon>
      </div>
      <form
        id={contentId}
        inert={!expanded}
        aria-hidden={!expanded}
        className="add-collection-panel__form"
        onSubmit={handleSubmit}
        onDrop={(event) => {
          event.preventDefault();
          routeDroppedFile(event.dataTransfer.files);
        }}
        onDragOver={(event) => event.preventDefault()}
        onPaste={(event) => routeDroppedFile(event.clipboardData.files)}
      >
        <Stack gap="md">
          <TextInput
            label="Collection name"
            placeholder="Enter collection name"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            required
            withAsterisk={false}
            radius="sm"
            classNames={{
              label: "add-collection-panel__field-label",
              input: "add-collection-panel__field-input",
            }}
          />

          <ImgInput
            file={imageFile}
            onChange={setImageFile}
            label="Collection image"
            placeholder="Click to upload image"
          />

          <TagsInput tags={tags} setTags={setTags} />

          <Button
            type="submit"
            radius="xs"
            loading={isSubmitting}
            className="add-collection-panel__button"
          >
            Add Collection
          </Button>
        </Stack>
      </form>
    </div>
  );
}

export default AddCollection;
