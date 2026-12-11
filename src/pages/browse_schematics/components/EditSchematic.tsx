import {
  notifySchematicSaved,
  schematicWriteError,
  type SchematicWriteResponse,
} from "../../../lib/schematicWriteResponse";
import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Loader,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import customFetch from "../../../lib/custom_fetch";
import AppModal from "../../../components/appModal/AppModal";
import { encodeToBlurHash } from "../../../lib/imageUtils";
import { popupMessage } from "../../../lib/popupMessage";
import type { Schematic } from "../../../store/schematic_store";
import { useCollectionsStore } from "../../../store/collections_store";
import SchematicImage from "../../../components/schematicImage/SchematicImage";
import CollectionsPicker, {
  type Collection as PickerCollection,
} from "../../upload_schematics/components/collectionsPicker/CollectionsPicker";
import FileInput from "../../upload_schematics/components/fileInput/FileInput";
import ImgInput from "../../upload_schematics/components/imgInput/ImgInput";
import TagsInput from "../../upload_schematics/components/tagsInput/TagsInput";
import "./editSchematic.scss";

type SchematicCollectionsResponse = {
  currentCollections: Array<{
    collection_id: string;
    collection_name: string;
  }>;
};

type EditSchematicProps = {
  hideCollections?: boolean;
  opened: boolean;
  schematic: Schematic | null;
  onClose: () => void;
  onUpdated?: (payload: {
    schematicId: string;
    schematicName: string;
    description: string;
    tags: string[];
    tag_ids: string[];
    imageBase64?: string;
    blurHash?: {
      hash: string;
      width: number;
      height: number;
    };
    originalFileName?: string;
  }) => void;
};

type CollectionRecord = {
  collection_id: string;
  collection_name: string;
};

function uniqueTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
}

function normalizeCollection(input: unknown): CollectionRecord | null {
  if (!input || typeof input !== "object") {
    return null;
  }

  const record = input as Record<string, unknown>;
  const rawId = record.collection_id ?? record._id ?? record.id;
  if (rawId === null || rawId === undefined) {
    return null;
  }

  const collection_id = String(rawId).trim();
  if (!collection_id) {
    return null;
  }

  const rawName = record.collection_name ?? record.name ?? record.label;
  const collection_name =
    typeof rawName === "string" && rawName.trim()
      ? rawName.trim()
      : `Collection ${collection_id}`;

  return { collection_id, collection_name };
}

async function fetchSchematicCollections(
  schematicId: string,
): Promise<CollectionRecord[]> {
  const response = await customFetch<SchematicCollectionsResponse>(
    `/schematics/${schematicId}/collections`,
    "GET",
  );

  if (response.status >= 400 || !response.data?.currentCollections) {
    return [];
  }

  return response.data.currentCollections
    .map((entry) => normalizeCollection(entry))
    .filter((entry): entry is CollectionRecord => Boolean(entry));
}

async function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
  });
}

function buildCollectionDiff(
  initialCollections: CollectionRecord[],
  nextCollections: PickerCollection[],
): {
  updatedCollections: Array<{ collection_id: string }>;
  removedCollections: Array<{ collection_id: string }>;
} {
  const initialIds = new Set(
    initialCollections.map((item) => item.collection_id),
  );
  const nextIds = new Set(nextCollections.map((item) => item.collection_id));

  const updatedCollections = nextCollections
    .filter((collection) => !initialIds.has(collection.collection_id))
    .map((collection) => ({ collection_id: collection.collection_id }));

  const removedCollections = initialCollections
    .filter((collection) => !nextIds.has(collection.collection_id))
    .map((collection) => ({ collection_id: collection.collection_id }));

  return { updatedCollections, removedCollections };
}

function EditSchematic({
  opened,
  schematic,
  onClose,
  onUpdated,
  hideCollections = false,
}: EditSchematicProps) {
  const collectionsList = useCollectionsStore(
    (state) => state.collectionOptions,
  );
  const fetchCollectionOptions = useCollectionsStore(
    (state) => state.fetchCollectionOptions,
  );

  const [tags, setTags] = useState<string[]>([]);
  const [schematicName, setSchematicName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedCollections, setSelectedCollections] = useState<
    PickerCollection[]
  >([]);
  const [initialCollections, setInitialCollections] = useState<
    CollectionRecord[]
  >([]);
  const [schematicFile, setSchematicFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFetchingCollections, setIsFetchingCollections] = useState(false);

  useEffect(() => {
    if (!opened || !schematic) {
      return;
    }

    if (!hideCollections) void fetchCollectionOptions();
  }, [fetchCollectionOptions, opened, schematic, hideCollections]);

  useEffect(() => {
    if (!opened || !schematic) {
      return;
    }

    setSchematicName(schematic.name ?? "");
    setDescription(schematic.description ?? "");
    setTags(uniqueTags(schematic.tag_ids ?? []));
    setInitialCollections([]);
    setSelectedCollections([]);
    setSchematicFile(null);
    setImageFile(null);

    let canceled = false;

    async function loadCollections() {
      setIsFetchingCollections(true);
      try {
        const fetched = await fetchSchematicCollections(schematic!._id);
        if (!canceled) {
          setInitialCollections(fetched);
          setSelectedCollections(fetched);
        }
      } finally {
        if (!canceled) {
          setIsFetchingCollections(false);
        }
      }
    }

    if (!hideCollections) void loadCollections();

    return () => {
      canceled = true;
    };
  }, [opened, schematic, hideCollections]);

  function handleClose() {
    if (isSubmitting) {
      return;
    }

    onClose();
  }

  const currentImageUrl = useMemo(() => {
    if (!schematic?.image?.url) {
      return "";
    }

    return schematic.image.url;
  }, [schematic?.image?.url]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!schematic?._id) {
      popupMessage("Schematic not found.", "error");
      return;
    }

    const normalizedName = schematicName.trim();
    const normalizedTags = uniqueTags(tags);
    setSchematicName(normalizedName);
    setTags(normalizedTags);

    if (!normalizedName) {
      popupMessage("Please enter a schematic name.", "error");
      return;
    }

    if (normalizedTags.length < 1) {
      popupMessage("Please add at least one tag.", "error");
      return;
    }

    setIsSubmitting(true);

    try {
      const formData = new FormData();
      const { updatedCollections, removedCollections } = buildCollectionDiff(
        initialCollections,
        selectedCollections,
      );

      formData.append("tag_ids", JSON.stringify(normalizedTags));
      formData.append("schematicName", normalizedName);
      formData.append("description", description.trim());
      if (!hideCollections) {
        formData.append("updatedCollections", JSON.stringify(updatedCollections));
        formData.append("removedCollections", JSON.stringify(removedCollections));
      }

      if (schematicFile) {
        formData.append("schematicFile", schematicFile);
      }

      let imageBase64: string | undefined;
      let blurHashPayload:
        | {
            hash: string;
            width: number;
            height: number;
          }
        | undefined;

      if (imageFile) {
        // Preserve original pixels; canvas export can be altered by browser privacy protection.
        const uploadImage = imageFile;
        imageBase64 = await toBase64(uploadImage);

        const { blurHash, width, height } = await encodeToBlurHash(uploadImage);

        formData.append("image", imageBase64);
        formData.append("blurHash", blurHash);
        formData.append("blurHashWidth", String(width));
        formData.append("blurHashHeight", String(height));

        blurHashPayload = {
          hash: blurHash,
          width,
          height,
        };
      }

      const response = await customFetch<SchematicWriteResponse>(
        `/schematics/${schematic._id}`,
        "PATCH",
        formData,
      );

      if (response.status !== 200 && response.status !== 201) {
        popupMessage(
          schematicWriteError(response.data, "Failed to update schematic."),
          "error",
        );
        return;
      }

      onUpdated?.({
        schematicId: schematic._id,
        schematicName: normalizedName,
        description: response.data.description ?? description.trim(),
        tags: response.data.tags ?? schematic.tags,
        tag_ids: response.data.tag_ids ?? normalizedTags,
        imageBase64,
        blurHash: blurHashPayload,
        originalFileName: schematicFile?.name,
      });

      notifySchematicSaved(response.data, "Schematic updated successfully.");
      onClose();
    } catch (error) {
      console.error(error);
      popupMessage("Unexpected error while updating schematic.", "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AppModal
      opened={opened}
      onClose={handleClose}
      size="xl"
      title="Edit Schematic"
      busy={isSubmitting}
    >
      <form className="edit-schematic__form" onSubmit={handleSubmit}>
        <Stack gap="md" className="edit-schematic__fields">
          <Text size="sm" c="var(--text-secondary)">
            Update metadata, files, and collection assignment.
          </Text>
          <TextInput
            label="Name"
            placeholder="Enter a name..."
            value={schematicName}
            onChange={(event) => setSchematicName(event.currentTarget.value)}
            required
            withAsterisk={false}
            radius="sm"
            classNames={{
              label: "app-modal__field-label",
              input: "app-modal__field-input",
            }}
          />

          <Textarea
            label="Description"
            placeholder="Optional description…"
            value={description}
            onChange={(event) => setDescription(event.currentTarget.value)}
            maxLength={5000}
            autosize
            minRows={3}
            maxRows={8}
            disabled={isSubmitting}
            classNames={{
              label: "app-modal__field-label",
              input: "app-modal__field-input",
            }}
          />

          <TagsInput tags={tags} setTags={setTags} />

          {!hideCollections && (isFetchingCollections ? (
            <div className="edit-schematic__collections-loading">
              <Loader size="xs" />
              <Text
                size="xs"
                className="edit-schematic__collections-loading-text"
              >
                Loading collections…
              </Text>
            </div>
          ) : (
            <CollectionsPicker
              collectionsData={collectionsList}
              currentCollectionsData={initialCollections}
              updateSchematicCollections={setSelectedCollections}
            />
          ))}

          <FileInput
            file={schematicFile}
            onChange={setSchematicFile}
            label="Replace schematic file (optional)"
          />

          <ImgInput
            file={imageFile}
            onChange={setImageFile}
            label="Replace preview image (optional)"
          />

          {currentImageUrl && !imageFile && schematic ? (
            <div className="edit-schematic__current-image-wrap">
              <Text size="xs" className="edit-schematic__current-image-label">
                Current preview image
              </Text>
              <SchematicImage
                schematicId={schematic._id}
                imageUrl={currentImageUrl}
                alt={`${schematic.name} preview`}
                className="edit-schematic__current-image"
                loading="lazy"
              />
            </div>
          ) : null}

          <Button
            type="submit"
            radius="sm"
            loading={isSubmitting}
            disabled={isFetchingCollections}
            className="ui-button-template ui-button-template--accent edit-schematic__submit"
          >
            Save Changes
          </Button>
        </Stack>
      </form>
    </AppModal>
  );
}

export default EditSchematic;
