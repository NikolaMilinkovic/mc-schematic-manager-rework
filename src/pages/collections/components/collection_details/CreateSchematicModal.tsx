import Modal from "../../../../components/animatedModal/AnimatedModal";
import {
  notifySchematicSaved,
  schematicWriteError,
  type SchematicWriteResponse,
} from "../../../../lib/schematicWriteResponse";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Stack, Text, Textarea, TextInput, Title } from "@mantine/core";
import { useSchematicMetadata } from "../../../upload_schematics/useSchematicMetadata";
import { enqueueUploadBatch } from "../../../../store/upload_queue_store";
import SchematicMetadataStatus from "../../../upload_schematics/components/SchematicMetadataStatus";
import customFetch from "../../../../lib/custom_fetch";
import { encodeToBlurHash } from "../../../../lib/imageUtils";
import { popupMessage } from "../../../../lib/popupMessage";
import { useCollectionsStore } from "../../../../store/collections_store";
import SchematicRendererInline, {
  type SchematicRendererInlineHandle,
} from "../../../../components/schematicRendererInline/SchematicRendererInline";
import CollectionsPicker, {
  type Collection as PickerCollection,
} from "../../../upload_schematics/components/collectionsPicker/CollectionsPicker";
import FileInput from "../../../upload_schematics/components/fileInput/FileInput";
import ImgInput from "../../../upload_schematics/components/imgInput/ImgInput";
import TagsInput from "../../../upload_schematics/components/tagsInput/TagsInput";
import "./create-schematic-modal.scss";
import ProjectDestination from "../../../projects/ProjectDestination";
import { loadProjects, platformIdentity } from "../../../../store/platform_store";

type CreateSchematicModalProps = {
  projectId?: string | null;
  hideCollections?: boolean;
  opened: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  preselectedCollection?: PickerCollection;
  initialFile?: File;
};

const IMG_TYPES = new Set(["png", "jpg", "jpeg"]);
const SCHEM_TYPES = new Set(["schematic", "schem"]);

function fileExt(file: File): string {
  return file.name.split(".").pop()?.toLowerCase() ?? "";
}

function uniqueTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
}

async function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
  });
}

function CreateSchematicModal({
  opened,
  onClose,
  onSuccess,
  preselectedCollection,
  initialFile,
  projectId,
  hideCollections = false,
}: CreateSchematicModalProps) {
  const collectionsList = useCollectionsStore(
    (state) => state.collectionOptions,
  );
  const fetchCollectionOptions = useCollectionsStore(
    (state) => state.fetchCollectionOptions,
  );

  const preselectedCollections = useMemo(
    () => preselectedCollection ? [preselectedCollection] : [],
    [preselectedCollection],
  );
  const collectionOptions = useMemo(
    () => [...new Map([...preselectedCollections, ...collectionsList]
      .map(collection => [collection.collection_id, collection])).values()],
    [preselectedCollections, collectionsList],
  );
  const [selectedCollections, setSelectedCollections] = useState<
    PickerCollection[]
  >(preselectedCollection ? [preselectedCollection] : []);
  const [schematicFile, setSchematicFile] = useState<File | null>(initialFile ?? null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [destination, setDestination] = useState(projectId ?? "none");
  const previewRef = useRef<SchematicRendererInlineHandle>(null);
  const {
    schematicName, setSchematicName, tags, setTags, description, setDescription,
    onPreviewReady, resetMetadata, cancelGeneration, status, error, retry,
  } = useSchematicMetadata(schematicFile, previewRef, opened);

  useEffect(() => {
    if (!opened) {
      return;
    }

    if (!hideCollections) void fetchCollectionOptions();
    else void loadProjects();
  }, [fetchCollectionOptions, opened, hideCollections]);

  function resetForm() {
    resetMetadata();
    setSchematicFile(null);
    setImageFile(null);
    setSelectedCollections(
      preselectedCollection ? [preselectedCollection] : [],
    );
  }

  function handleClose() {
    if (isSubmitting) {
      return;
    }

    resetForm();
    onClose();
  }

  function changeSchematicFile(file: File | null) {
    cancelGeneration();
    setSchematicFile(file);
  }

  function startBatch(files: File[]) {
    if (isSubmitting) return;
    if (enqueueUploadBatch(files, hideCollections ? [] : selectedCollections, hideCollections ? destination === "none" ? null : destination : undefined)) handleClose();
  }

  function routeDroppedFile(files: FileList) {
    if (isSubmitting) return;
    if (files.length > 1) { startBatch([...files]); return; }
    const file = files[0];
    if (!file) return;

    const ext = fileExt(file);
    if (IMG_TYPES.has(ext)) setImageFile(file);
    if (SCHEM_TYPES.has(ext)) changeSchematicFile(file);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    const account = platformIdentity();

    const normalizedName = schematicName.trim();
    const normalizedTags = uniqueTags(tags);
    setSchematicName(normalizedName);
    setTags(normalizedTags);

    if (!normalizedName) {
      popupMessage("Please enter a schematic name to continue.", "error");
      return;
    }
    if (!schematicFile) {
      popupMessage("Please select a schematic file to continue.", "error");
      return;
    }
    if (normalizedTags.length < 1) {
      popupMessage("Please add at least one tag to continue.", "error");
      return;
    }

    cancelGeneration();
    setIsSubmitting(true);
    popupMessage("Schematic is being processed...", "info");

    try {
      // Preserve original pixels; canvas export can be altered by browser privacy protection.
      let uploadImage = imageFile;
      if (!uploadImage) {
        try {
          if (!previewRef.current) {
            throw new Error(
              "The 3D preview is unavailable. Please upload a preview image.",
            );
          }
          uploadImage = await previewRef.current.captureImage();
        } catch (error) {
          popupMessage(
            error instanceof Error ? error.message : "Could not capture the 3D preview.",
            "error",
          );
          return;
        }
      }
      const formData = new FormData();
      const imageBase64 = await toBase64(uploadImage);

      formData.append("image", imageBase64);

      const { blurHash, width, height } = await encodeToBlurHash(uploadImage);
      formData.append("blurHash", blurHash);
      formData.append("blurHashWidth", String(width));
      formData.append("blurHashHeight", String(height));

      formData.append("schematicFile", schematicFile);
      formData.append("tag_ids", JSON.stringify(normalizedTags));
      formData.append("schematicName", normalizedName);
      formData.append("description", description);
      formData.append("collectionsList", JSON.stringify(hideCollections ? [] : selectedCollections));
      if (hideCollections) formData.append("project_id", destination === "none" ? "null" : destination);

      if (account !== platformIdentity()) return;

      const response = await customFetch<SchematicWriteResponse>(
        "/schematics/upload",
        "POST",
        formData,
      );
      if (account !== platformIdentity()) return;

      if (response.status === 201) {
        notifySchematicSaved(response.data, "Schematic uploaded successfully!");
        resetForm();
        onClose();
        onSuccess?.();
        return;
      }

      popupMessage(
        schematicWriteError(response.data, "Error uploading the schematic."),
        "error",
      );
    } catch (error) {
      console.error(error);
      popupMessage("Unexpected error during upload.", "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  const displaySchematicName =
    schematicName.trim() || schematicFile?.name || "No schematic selected";

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      centered
      size="xl"
      radius="sm"
      title={
        <div className="create-schematic-modal__title-wrap">
          <Title order={3} className="create-schematic-modal__title">
            Upload New Schematic
          </Title>
        </div>
      }
      classNames={{
        root: "create-schematic-modal",
        content: "create-schematic-modal__content",
        header: "create-schematic-modal__header",
        title: "create-schematic-modal__title-slot",
        body: "create-schematic-modal__body",
      }}
      closeButtonProps={{
        disabled: isSubmitting,
        className: "create-schematic-modal__close-button",
      }}
    >
      <form
        className="create-schematic-modal__form"
        onSubmit={handleSubmit}
        onDrop={(event) => {
          event.preventDefault();
          routeDroppedFile(event.dataTransfer.files);
        }}
        onDragOver={(event) => event.preventDefault()}
        onPaste={(event) => routeDroppedFile(event.clipboardData.files)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
          }
        }}
      >
        <div className="create-schematic-modal__layout">
          <Stack gap="md" className="create-schematic-modal__fields">
            <TextInput
              label="Name"
              placeholder="Enter a name..."
              value={schematicName}
              onChange={(event) => setSchematicName(event.currentTarget.value)}
              required
              withAsterisk={false}
              radius="sm"
              classNames={{
                label: "create-schematic-modal__field-label",
                input: "create-schematic-modal__field-input",
              }}
            />

            <Textarea
              label="Description"
              placeholder="Describe the schematic..."
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
              maxLength={5000}
              autosize
              minRows={2}
              maxRows={5}
              classNames={{
                label: "create-schematic-modal__field-label",
                input: "create-schematic-modal__field-input",
              }}
            />

            <FileInput
              file={schematicFile}
              onChange={changeSchematicFile}
              onMultiple={startBatch}
              label="Schematic file"
            />

            <ImgInput
              file={imageFile}
              onChange={setImageFile}
              label="Preview image (optional)"
              placeholder="Upload an image to override the 3D preview"
              clearLabel="Use 3D preview instead"
            />
            <Text size="sm" c="dimmed">
              Position the 3D preview before saving. Its current view is used
              unless you upload an image.
            </Text>

            <TagsInput tags={tags} setTags={setTags} />
            {!hideCollections && <CollectionsPicker
              label="Collections"
              collectionsData={collectionOptions}
              currentCollectionsData={preselectedCollections}
              updateSchematicCollections={setSelectedCollections}
            />}
            <SchematicMetadataStatus
              status={status}
              error={error}
              onRetry={retry}
              disabled={isSubmitting}
              needsTags={tags.length === 0}
            />

            <Button
              type="submit"
              radius="sm"
              loading={isSubmitting}
              className="ui-button-template ui-button-template--accent create-schematic-modal__submit"
            >
              Upload
            </Button>
          </Stack>

          <Stack gap="md" className="create-schematic-modal__preview-column">
          <SchematicRendererInline
            ref={previewRef}
            onReady={onPreviewReady}
            className="create-schematic-modal__preview"
            schematicFile={schematicFile}
            schematicName={displaySchematicName}
          />
          {hideCollections && <ProjectDestination value={destination} onChange={setDestination} disabled={isSubmitting} />}
          </Stack>
        </div>
      </form>
    </Modal>
  );
}

export default CreateSchematicModal;
