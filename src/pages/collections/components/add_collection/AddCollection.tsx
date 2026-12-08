import { useTagsStore } from "../../../../store/tags_store";
import { useRef, useState } from "react";
import { Button, Stack, TextInput } from "@mantine/core";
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
  onSubmittingChange?: (busy: boolean) => void;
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
  onSubmittingChange,
  parentId,
}: AddCollectionProps) {
  const createCollection = useCollectionsStore(
    (state) => state.createCollection,
  );
  const submitting = useCollectionsStore((state) => state.isSubmitting);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const isSubmitting = busy || submitting;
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
    if (pending.current || isSubmitting) return;

    const normalizedName = name.trim();
    const normalizedTags = uniqueTags(tags);
    setName(normalizedName);
    setTags(normalizedTags);

    if (!normalizedName) {
      popupMessage("Please provide a collection name.", "error");
      return;
    }

    pending.current = true;
    setBusy(true);
    onSubmittingChange?.(true);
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
    } finally {
      pending.current = false;
      setBusy(false);
      onSubmittingChange?.(false);
    }
  }

  return (
    <div className="add-collection-panel">
      <form
        className="add-collection-panel__form"
        onSubmit={handleSubmit}
        onDrop={(event) => {
          event.preventDefault();
          if (!isSubmitting) routeDroppedFile(event.dataTransfer.files);
        }}
        onDragOver={(event) => event.preventDefault()}
        onPaste={(event) => {
          if (!isSubmitting) routeDroppedFile(event.clipboardData.files);
        }}
      >
        <Stack gap="md">
          <TextInput
            data-autofocus
            label="Collection name"
            placeholder="Enter collection name"
            value={name}
            disabled={isSubmitting}
            onChange={(event) => setName(event.currentTarget.value)}
            required
            withAsterisk={false}
            radius="sm"
            classNames={{
              label: "app-modal__field-label",
              input: "app-modal__field-input",
            }}
          />

          <ImgInput
            file={imageFile}
            onChange={(file) => {
              if (!isSubmitting) setImageFile(file);
            }}
            label="Collection image"
            placeholder="Click to upload image"
          />

          <TagsInput tags={tags} setTags={setTags} disabled={isSubmitting} />

          <Button
            type="submit"
            radius="xs"
            loading={isSubmitting}
            className="ui-button-template ui-button-template--accent add-collection-panel__button"
          >
            Add Collection
          </Button>
        </Stack>
      </form>
    </div>
  );
}

export default AddCollection;
