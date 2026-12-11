import {
  notifySchematicSaved,
  schematicWriteError,
  type SchematicWriteResponse,
} from "../../lib/schematicWriteResponse";
import { useEffect, useRef, useState } from "react";
import { Button, Loader, Stack, Text, Textarea, TextInput, Title } from "@mantine/core";
import { useSchematicMetadata } from "./useSchematicMetadata";
import { enqueueUploadBatch } from "../../store/upload_queue_store";
import { loadProjects, platformIdentity, usePlatformStore } from "../../store/platform_store";
import ProjectDestination from "../projects/ProjectDestination";
import { useWorkspaceView } from "../../store/workspace_view_store";
import SchematicMetadataStatus from "./components/SchematicMetadataStatus";
import customFetch from "../../lib/custom_fetch";
import { popupMessage } from "../../lib/popupMessage";
import { encodeToBlurHash } from "../../lib/imageUtils";
import FileInput from "./components/fileInput/FileInput";
import ImgInput from "./components/imgInput/ImgInput";
import TagsInput from "./components/tagsInput/TagsInput";
import AuthenticatedPageBackground from "../../components/authenticatedPageBackground/AuthenticatedPageBackground";
import SchematicRendererInline, {
  type SchematicRendererInlineHandle,
} from "../../components/schematicRendererInline/SchematicRendererInline";
import CollectionsPicker, {
  type Collection,
} from "./components/collectionsPicker/CollectionsPicker";
import { useCollectionsStore } from "../../store/collections_store";
import "./upload-schematic.scss";

const IMG_TYPES = new Set(["png", "jpg", "jpeg"]);
const SCHEM_TYPES = new Set(["schematic", "schem"]);

function fileExt(file: File): string {
  return file.name.split(".").pop()?.toLowerCase() ?? "";
}

function UploadSchematic() {
  const enabled = usePlatformStore((state) => state.projectsEnabled);
  const legacy = useWorkspaceView((state) => state.legacy);
  const flat = enabled && !legacy;
  const platformStatus = usePlatformStore((state) => state.status);
  const [destination, setDestination] = useState("none");
  const [isPageEntering, setIsPageEntering] = useState(true);
  const [selectedCollections, setSelectedCollections] = useState<Collection[]>(
    [],
  );
  const [schematicFile, setSchematicFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const previewRef = useRef<SchematicRendererInlineHandle>(null);
  const {
    schematicName, setSchematicName, tags, setTags, description, setDescription,
    onPreviewReady, resetMetadata, cancelGeneration, status, error, retry,
  } = useSchematicMetadata(schematicFile, previewRef);
  const collectionsList = useCollectionsStore(
    (state) => state.collectionOptions,
  );
  const fetchCollectionOptions = useCollectionsStore(
    (state) => state.fetchCollectionOptions,
  );

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setIsPageEntering(false);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle(
      "page-scroll-lock",
      isPageEntering,
    );
    document.body.classList.toggle("page-scroll-lock", isPageEntering);

    return () => {
      document.documentElement.classList.remove("page-scroll-lock");
      document.body.classList.remove("page-scroll-lock");
    };
  }, [isPageEntering]);

  useEffect(() => {
    if (platformStatus === "idle" || platformStatus === "loading") return;
    if (!flat) void fetchCollectionOptions();
    else void loadProjects();
  }, [fetchCollectionOptions, flat, platformStatus]);

  function resetForm() {
    resetMetadata();
    setSchematicFile(null);
    setImageFile(null);
    setSelectedCollections([]);
  }

  function changeSchematicFile(file: File | null) {
    cancelGeneration();
    setSchematicFile(file);
  }

  async function submitSchematic(event: React.FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;
    const account = platformIdentity();

    if (!schematicName.trim()) {
      popupMessage("Please enter a schematic name to continue.", "error");
      return;
    }
    if (!schematicFile) {
      popupMessage("Please select a schematic file to continue.", "error");
      return;
    }
    if (tags.length < 1) {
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

      const toBase64 = (blob: Blob): Promise<string> =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
        });

      const imageBase64 = await toBase64(uploadImage);
      formData.append("image", imageBase64);

      const { blurHash, width, height } = await encodeToBlurHash(uploadImage);
      formData.append("blurHash", blurHash);
      formData.append("blurHashWidth", String(width));
      formData.append("blurHashHeight", String(height));

      formData.append("schematicFile", schematicFile);
      formData.append("tag_ids", JSON.stringify(tags));
      formData.append("schematicName", schematicName);
      formData.append("description", description);
      formData.append("collectionsList", JSON.stringify(flat ? [] : selectedCollections));
      if (flat) formData.append("project_id", destination === "none" ? "null" : destination);

      if (account !== platformIdentity()) return;

      const response = await customFetch<SchematicWriteResponse>(
        "/schematics/upload",
        "POST",
        formData,
      );
      if (account !== platformIdentity()) return;

      if (response.status === 201) {
        resetForm();
        notifySchematicSaved(response.data, "Schematic uploaded successfully!");
      } else {
        popupMessage(
          schematicWriteError(response.data, "Error uploading the schematic."),
          "error",
        );
      }
    } catch (err) {
      console.error(err);
      popupMessage("Unexpected error during upload.", "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  function startBatch(files: File[]) {
    if (isSubmitting) return;
    if (enqueueUploadBatch(files, flat ? [] : selectedCollections, flat ? destination === "none" ? null : destination : undefined)) resetForm();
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

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    routeDroppedFile(event.dataTransfer.files);
  }

  function handlePaste(event: React.ClipboardEvent) {
    routeDroppedFile(event.clipboardData.files);
  }

  const displaySchematicName =
    schematicName.trim() || schematicFile?.name || "No schematic selected";

  if (platformStatus === "idle" || platformStatus === "loading") return <Loader />;

  return (
    <AuthenticatedPageBackground
      className={`upload-schematic${isPageEntering ? " page-fade-in" : ""}`}
      onDrop={handleDrop}
      onDragOver={(e) => e.preventDefault()}
      onPaste={handlePaste}
      onAnimationEnd={(event) => {
        if (event.animationName === "page-fade-in") {
          setIsPageEntering(false);
        }
      }}
    >
      <div className="upload-schematic__content">
        <form
          className="upload-schematic__form"
          onSubmit={submitSchematic}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
        >
          <div className="upload-schematic__form-header">
            <Title order={2} className="upload-schematic__title">
              Upload Schematic
            </Title>

            <Text className="upload-schematic__hint" size="sm">
              Drag and drop files anywhere on the page, or paste from clipboard.
            </Text>
          </div>

          <div className="upload-schematic__body">
            <div className="upload-schematic__file">
              <FileInput
                file={schematicFile}
                onChange={changeSchematicFile}
                onMultiple={startBatch}
                label="Schematic file"
                placeholder="Choose a file, or drop it here"
              />
              <Text className="upload-schematic__file-hint">
                .schem, .schematic or .zip
              </Text>
            </div>
            <div className="upload-schematic__card-content">
              <Stack gap="md" className="upload-schematic__fields">
                <TextInput
                  label="Name"
                  placeholder="Enter a name..."
                  value={schematicName}
                  onChange={(e) => setSchematicName(e.target.value)}
                  required
                  withAsterisk={false}
                  classNames={{
                    label: "upload-schematic__field-label",
                    input: "upload-schematic__field-input",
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
                    label: "upload-schematic__field-label",
                    input: "upload-schematic__field-input",
                  }}
                />

                <TagsInput tags={tags} setTags={setTags} />
                {!flat && <CollectionsPicker
                  label="Collections"
                  collectionsData={collectionsList}
                  updateSchematicCollections={setSelectedCollections}
                />}
                <SchematicMetadataStatus
                  status={status}
                  error={error}
                  onRetry={retry}
                  disabled={isSubmitting}
                  needsTags={tags.length === 0}
                />
              </Stack>

              <Stack
                gap="lg"
                className="upload-schematic__preview-column"
                data-has-file={Boolean(schematicFile)}
              >
                <SchematicRendererInline
                  ref={previewRef}
                  onReady={onPreviewReady}
                  className="upload-schematic__preview"
                  schematicFile={schematicFile}
                  schematicName={displaySchematicName}
                />
                {flat && <ProjectDestination value={destination} onChange={setDestination} disabled={isSubmitting} />}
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
              </Stack>
            </div>
          </div>
          <div className="upload-schematic__footer">
            <Button
              type="submit"
              loading={isSubmitting}
              className="ui-button-template ui-button-template--accent upload-schematic__submit"
            >
              Upload Schematic
            </Button>
          </div>
        </form>
      </div>
    </AuthenticatedPageBackground>
  );
}

export default UploadSchematic;
