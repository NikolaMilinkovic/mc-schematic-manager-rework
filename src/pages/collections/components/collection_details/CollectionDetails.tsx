import { useTagsStore } from "../../../../store/tags_store";
import TagsInput from "../../../upload_schematics/components/tagsInput/TagsInput";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Drawer,
  FileButton,
  Group,
  Image,
  Pagination,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import {
  IconAdjustmentsHorizontal,
  IconArrowLeft,
  IconChevronLeft,
  IconChevronRight,
  IconDeviceFloppy,
  IconLayoutGrid,
  IconLayoutRows,
  IconPhoto,
  IconSearch,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useNavigate, useParams } from "react-router-dom";
import ActionConfirmModal from "../../../../components/actionConfirmModal/ActionConfirmModal";
import SchematicRendererModal from "../../../../components/schematicRendererModal/SchematicRendererModal";
import customFetch from "../../../../lib/custom_fetch";
import { popupMessage } from "../../../../lib/popupMessage";
import { useCollectionsStore } from "../../../../store/collections_store";
import type { Schematic } from "../../../../store/schematic_store";
import SchematicCard from "../../../browse_schematics/components/SchematicCard";
import SchematicSelectionToolbar from "../../../browse_schematics/components/SchematicSelectionToolbar";
import { useSchematicSelection } from "../../../browse_schematics/components/useSchematicSelection";
import { refreshSchematicWorkspace } from "../../../../lib/schematicBulkActions";
import EditSchematic from "../../../browse_schematics/components/EditSchematic";
import SchematicRow from "../../../browse_schematics/components/SchematicRow";
import ManageSchematicsModal from "./ManageSchematicsModal";
import CreateSchematicModal from "./CreateSchematicModal";
import { buildCollectionUpdateFormData } from "./methods/buildCollectionUpdateFormData";
import { getCollectionFormValues } from "./methods/getCollectionFormValues";
import { validateCollectionForm } from "./methods/validateCollectionForm";
import "./collectionDetails.scss";
import Loading from "../../../../components/loading/Loading";
import { useUserStore } from "../../../../store/user_store";

const LAYOUT_MODE_STORAGE_KEY = "collection-details-layout-mode";

function CollectionDetails({
  embedded = false,
  folderContent,
  onCollectionChanged,
  onCollectionRemoved,
  backPath = "/collections",
}: {
  embedded?: boolean;
  folderContent?: ReactNode;
  onCollectionChanged?: () => void;
  onCollectionRemoved?: () => void;
  backPath?: string;
}) {
  const navigate = useNavigate();
  const { id } = useParams();
  const user = useUserStore((state) => state.activeUser);
  const permissions = user?.permissions as
    | {
        collection?: { edit_collection?: boolean; remove_collection?: boolean };
        schematic?: { edit_schematic?: boolean };
      }
    | undefined;
  const canEdit = Boolean(permissions?.collection?.edit_collection);
  const canRemove = Boolean(permissions?.collection?.remove_collection);
  const storedActiveCollection = useCollectionsStore(
    (state) => state.activeCollection,
  );
  const activeCollection =
    storedActiveCollection?._id === id ? storedActiveCollection : null;
  const isDetailLoading = useCollectionsStore((state) => state.isDetailLoading);
  const isSubmitting = useCollectionsStore((state) => state.isSubmitting);
  const detailError = useCollectionsStore((state) => state.detailError);
  const activeCollectionPage = useCollectionsStore(
    (state) => state.activeCollectionPage,
  );
  const activeCollectionPageSize = useCollectionsStore(
    (state) => state.activeCollectionPageSize,
  );
  const activeCollectionTotalCount = useCollectionsStore(
    (state) => state.activeCollectionTotalCount,
  );
  const fetchCollection = useCollectionsStore((state) => state.fetchCollection);
  const setActiveCollectionPage = useCollectionsStore(
    (state) => state.setActiveCollectionPage,
  );
  const updateCollection = useCollectionsStore(
    (state) => state.updateCollection,
  );
  const removeCollection = useCollectionsStore(
    (state) => state.removeCollection,
  );
  const clearActiveCollection = useCollectionsStore(
    (state) => state.clearActiveCollection,
  );

  const [name, setName] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [displayMode, setDisplayMode] = useState<"cards" | "rows">(() => {
    const saved = localStorage.getItem(LAYOUT_MODE_STORAGE_KEY);
    return saved === "rows" ? "rows" : "cards";
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [draftSearchValue, setDraftSearchValue] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const selection = useSchematicSelection(JSON.stringify([id, displayMode, searchTerm]), draftSearchValue.trim() !== searchTerm);
  const forgetSelectedSchematic = selection.forget;
  const handleCardRemoved = useCallback(async (schematicId: string) => {
    forgetSelectedSchematic(schematicId);
    await refreshSchematicWorkspace();
  }, [forgetSelectedSchematic]);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [editingSchematic, setEditingSchematic] = useState<Schematic | null>(
    null,
  );
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [demoSchematicId, setDemoSchematicId] = useState<string | null>(null);
  const [demoSchematicName, setDemoSchematicName] = useState<string | null>(
    null,
  );
  const [createSchematicOpen, setCreateSchematicOpen] = useState(false);
  const [addSchematicsOpen, setAddSchematicsOpen] = useState(false);
  const [sidebarOpened, { open: openSidebar, close: closeSidebar }] =
    useDisclosure(false);
  const isSmallScreen = useMediaQuery("(max-width: 980px)");
  const isCompactLayout = embedded || isSmallScreen;
  const sectionClass = `collection-details${embedded ? " collection-details--embedded" : " page-fade-in"}`;
  const totalPages = Math.max(
    1,
    Math.ceil(activeCollectionTotalCount / activeCollectionPageSize),
  );

  useEffect(() => {
    if (!id) {
      navigate(backPath, { replace: true });
      return;
    }
  }, [id, navigate, backPath]);

  useEffect(() => {
    if (!id) {
      return;
    }

    void fetchCollection(id, {
      page: activeCollectionPage,
      pageSize: activeCollectionPageSize,
      search: searchTerm,
    });
  }, [
    activeCollectionPage,
    activeCollectionPageSize,
    fetchCollection,
    id,
    searchTerm,
  ]);

  useEffect(() => {
    return () => {
      clearActiveCollection(id);
    };
  }, [clearActiveCollection, id]);

  useEffect(() => {
    const normalizedSearchTerm = draftSearchValue.trim();

    if (normalizedSearchTerm === searchTerm) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setSearchTerm(normalizedSearchTerm);
      setActiveCollectionPage(1);
    }, 350);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [draftSearchValue, searchTerm, setActiveCollectionPage]);

  useEffect(() => {
    const values = getCollectionFormValues(activeCollection);
    setName(values.name);
    setTags(values.tags);
    setImagePreview(values.imagePreview);
    setImageFile(null);
  }, [activeCollection]);

  useEffect(() => {
    if (!imageFile) {
      return;
    }

    const nextPreviewUrl = URL.createObjectURL(imageFile);
    setImagePreview(nextPreviewUrl);

    return () => {
      URL.revokeObjectURL(nextPreviewUrl);
    };
  }, [imageFile]);

  useEffect(() => {
    if (!isCompactLayout) {
      closeSidebar();
    }
  }, [closeSidebar, isCompactLayout]);

  useEffect(() => {
    localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, displayMode);
  }, [displayMode]);

  const collectionSchematics = activeCollection?.schematics ?? [];

  function renderEditorCard(collection: NonNullable<typeof activeCollection>) {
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
                onChange={setImageFile}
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
                    onClick={() => {
                      setRemoveError(null);
                      setRemoveConfirmOpen(true);
                    }}
                    disabled={isSubmitting || !canRemove}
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

  const handleOpenDemo = useCallback(
    (schematicId: string, schematicName: string) => {
      setDemoSchematicId(schematicId);
      setDemoSchematicName(schematicName);
      setDemoModalOpen(true);
    },
    [],
  );

  const handleOpenEdit = useCallback((schematic: Schematic) => {
    setEditingSchematic(schematic);
    setEditDrawerOpen(true);
  }, []);

  function handleCloseEditDrawer() {
    setEditDrawerOpen(false);
    setEditingSchematic(null);
  }

  const loadSchematicArrayBuffer = useCallback(
    async (signal: AbortSignal) => {
      if (!demoSchematicId) {
        throw new Error("No schematic ID provided");
      }

      const response = await customFetch<Response>(
        `/schematics/${demoSchematicId}/file`,
        "GET",
        undefined,
        {},
        signal,
      );

      if (!(response.data instanceof Response) || !response.data.ok) {
        throw new Error("Could not fetch schematic binary.");
      }

      return response.data.arrayBuffer();
    },
    [demoSchematicId],
  );

  async function handleSaveChanges(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!activeCollection) {
      return;
    }

    const validatedForm = validateCollectionForm({ name, tags });
    setName(validatedForm.name);
    setTags(validatedForm.tags);

    if (validatedForm.error) {
      popupMessage(validatedForm.error, "error");
      return;
    }

    try {
      const formData = await buildCollectionUpdateFormData({
        name: validatedForm.name,
        tags: validatedForm.tags,
        imageFile,
      });

      const result = await updateCollection(activeCollection._id, formData);
      if (!result.success) {
        if (result.code === "TAG_SELECTION_UNAVAILABLE")
          void useTagsStore.getState().fetchTags();
        popupMessage(result.message, "error");
        return;
      }

      popupMessage(result.message, "success");
      onCollectionChanged?.();
    } catch (error) {
      popupMessage(
        error instanceof Error ? error.message : "Failed to update collection.",
        "error",
      );
    }
  }

  async function handleRemoveCollection() {
    if (!activeCollection) {
      return;
    }

    const result = await removeCollection(activeCollection._id);
    if (!result.success) {
      setRemoveError(result.message);
      return;
    }

    popupMessage(result.message, "success");
    if (onCollectionRemoved) onCollectionRemoved();
    else navigate(backPath, { replace: true });
  }

  if (isDetailLoading && !activeCollection) {
    return (
      <section className={sectionClass}>
        <div className="collection-details__background" aria-hidden="true" />
        <Loading />
      </section>
    );
  }

  if (!activeCollection) {
    return (
      <section className={sectionClass}>
        <div className="collection-details__background" aria-hidden="true" />
        <div className="collection-details__frame">
          <Card className="collection-details__status-card" radius="sm" p="lg">
            <Stack gap="sm" align="center">
              <Title order={3} className="collection-details__title">
                Collection unavailable
              </Title>
              <Text className="collection-details__status-text">
                {detailError ?? "This collection could not be loaded."}
              </Text>
              <Group>
                <Button radius="sm" onClick={() => navigate(backPath)}>
                  Back
                </Button>
                {id && (
                  <Button
                    radius="sm"
                    variant="default"
                    onClick={() => {
                      void fetchCollection(id, {
                        page: activeCollectionPage,
                        pageSize: activeCollectionPageSize,
                        search: searchTerm,
                      });
                    }}
                  >
                    Retry
                  </Button>
                )}
              </Group>
            </Stack>
          </Card>
        </div>
      </section>
    );
  }

  const collection = activeCollection;

  return (
    <section className={sectionClass}>
      <div className="collection-details__background" aria-hidden="true" />
      <div className="collection-details__frame">
        <SchematicRendererModal
          opened={demoModalOpen}
          onClose={() => setDemoModalOpen(false)}
          schematicName={demoSchematicName ?? "Schematic"}
          loadSchematicArrayBuffer={loadSchematicArrayBuffer}
        />
        <ActionConfirmModal
          opened={removeConfirmOpen}
          onClose={() => {
            if (!isSubmitting) {
              setRemoveConfirmOpen(false);
              setRemoveError(null);
            }
          }}
          onConfirm={() => {
            void handleRemoveCollection();
          }}
          title="Remove Collection"
          description="This permanently removes the collection while keeping its schematics in the library. Move or remove child collections first."
          confirmLabel="Remove"
          isLoading={isSubmitting}
          error={removeError}
          zIndex={300}
        />
        <CreateSchematicModal
          opened={createSchematicOpen}
          onClose={() => setCreateSchematicOpen(false)}
          onSuccess={() => {
            if (!id) {
              return;
            }

            void useCollectionsStore
              .getState()
              .refreshCollectionsAfterWrite(id);
          }}
          preselectedCollection={{
            collection_id: collection._id,
            collection_name: collection.name,
          }}
        />
        <EditSchematic
          opened={editDrawerOpen}
          schematic={editingSchematic}
          onClose={handleCloseEditDrawer}
          onUpdated={() => {
            selection.reset();
            if (!id) {
              return;
            }

            void useCollectionsStore
              .getState()
              .refreshCollectionsAfterWrite(id);
          }}
        />
        <ManageSchematicsModal
          opened={addSchematicsOpen}
          onClose={() => setAddSchematicsOpen(false)}
          collectionId={activeCollection._id}
          collectionName={activeCollection.name}
        />
        <Drawer
          opened={sidebarOpened}
          onClose={closeSidebar}
          position="left"
          size={380}
          withCloseButton={false}
          classNames={{
            content: "collection-details__drawer",
            body: "collection-details__drawer-body",
          }}
        >
          <div className="collection-details__drawer-header">
            <Text className="collection-details__drawer-title">
              Collection Details
            </Text>
            <ActionIcon
              variant="subtle"
              radius="sm"
              onClick={closeSidebar}
              className="collection-details__drawer-close ui-close-button"
              aria-label="Close collection details"
            >
              <IconX size={16} />
            </ActionIcon>
          </div>

          <div className="collection-details__drawer-content">
            {renderEditorCard(collection)}
          </div>
        </Drawer>

        <main className="collection-details__content">
          <div className="collection-details__layout">
            {!isCompactLayout && renderEditorCard(collection)}

            <Card
              className="collection-details__schematics-card"
              radius="sm"
              p="lg"
            >
              <div className="collection-details__schematics-header">
                {isCompactLayout && (
                  <div className="collection-details__schematics-title-wrap">
                    <Title
                      order={2}
                      className="collection-details__schematics-title"
                    >
                      {collection.name}
                    </Title>
                  </div>
                )}

                <div className="collection-details__schematics-toolbar">
                  <div className="collection-details__schematics-actions">
                    {isCompactLayout && (
                      <>
                        <ActionIcon
                          radius="sm"
                          variant="subtle"
                          aria-label="Back to collections"
                          onClick={() => navigate(backPath)}
                          className="ui-icon-button-template ui-icon-button-template--neutral collection-details__schematics-action collection-details__schematics-back-button"
                        >
                          <IconArrowLeft size={18} />
                        </ActionIcon>
                        <Button
                          radius="sm"
                          variant="subtle"
                          leftSection={<IconAdjustmentsHorizontal size={16} />}
                          onClick={openSidebar}
                          className="ui-button-template ui-button-template--surface collection-details__schematics-action collection-details__schematics-action--sidebar"
                        >
                          Details
                        </Button>
                      </>
                    )}
                    <Button
                      radius="sm"
                      variant="subtle"
                      onClick={() => setCreateSchematicOpen(true)}
                      className="ui-button-template ui-button-template--surface collection-details__schematics-action collection-details__schematics-action--upload"
                      disabled={!permissions?.schematic?.edit_schematic}
                    >
                      Upload
                    </Button>
                    <Button
                      radius="sm"
                      variant="subtle"
                      onClick={() => setAddSchematicsOpen(true)}
                      className="ui-button-template ui-button-template--surface collection-details__schematics-action collection-details__schematics-action--manage"
                      disabled={!canEdit}
                    >
                      Manage
                    </Button>
                  </div>

                  <TextInput
                    value={draftSearchValue}
                    onChange={(event) =>
                      setDraftSearchValue(event.currentTarget.value)
                    }
                    placeholder="Search schematics or tags"
                    radius="sm"
                    leftSection={<IconSearch size={16} />}
                    className="collection-details__search-field"
                    classNames={{
                      input:
                        "collection-details__search-input ui-input-template ui-input-template--transparent",
                    }}
                  />

                  <div className="collection-details__toolbar-trailing">
                    <Group
                      gap={4}
                      wrap="nowrap"
                      className="collection-details__layout-toggle"
                    >
                      <ActionIcon
                        size="input-sm"
                        radius="sm"
                        variant="default"
                        aria-label="Show schematics as cards"
                        aria-pressed={displayMode === "cards"}
                        className={`collection-details__view-toggle-btn${
                          displayMode === "cards"
                            ? " collection-details__view-toggle-btn--active"
                            : ""
                        }`}
                        onClick={() => setDisplayMode("cards")}
                      >
                        <IconLayoutGrid size={16} />
                      </ActionIcon>
                      <ActionIcon
                        size="input-sm"
                        radius="sm"
                        variant="default"
                        aria-label="Show schematics as rows"
                        aria-pressed={displayMode === "rows"}
                        className={`collection-details__view-toggle-btn${
                          displayMode === "rows"
                            ? " collection-details__view-toggle-btn--active"
                            : ""
                        }`}
                        onClick={() => setDisplayMode("rows")}
                      >
                        <IconLayoutRows size={16} />
                      </ActionIcon>
                    </Group>

                    <Group
                      gap="xs"
                      wrap="nowrap"
                      className="collection-details__page-controls"
                    >
                      <ActionIcon
                        size="input-sm"
                        radius="sm"
                        variant="default"
                        aria-label="Previous page"
                        disabled={activeCollectionPage <= 1 || isDetailLoading}
                        onClick={() =>
                          setActiveCollectionPage(activeCollectionPage - 1)
                        }
                        className="collection-details__page-control"
                      >
                        <IconChevronLeft size={16} />
                      </ActionIcon>
                      <ActionIcon
                        size="input-sm"
                        radius="sm"
                        variant="default"
                        aria-label="Next page"
                        disabled={
                          activeCollectionPage >= totalPages || isDetailLoading
                        }
                        onClick={() =>
                          setActiveCollectionPage(activeCollectionPage + 1)
                        }
                        className="collection-details__page-control"
                      >
                        <IconChevronRight size={16} />
                      </ActionIcon>
                    </Group>
                  </div>
                </div>
              </div>

              {<SchematicSelectionToolbar selection={selection} page={collectionSchematics} pageLoading={isDetailLoading} collectionId={collection._id} collectionName={collection.name} />}
              <div className="collection-details__schematics-body" data-schematic-list tabIndex={-1} role="region" aria-label="Schematics">
                {folderContent}
                {detailError && (
                  <Group justify="space-between" mb="sm">
                    <Text
                      role="alert"
                      className="collection-details__error-text"
                    >
                      {detailError}
                    </Text>
                    <Button
                      radius="sm"
                      variant="default"
                      onClick={() => {
                        if (id)
                          void fetchCollection(id, {
                            page: activeCollectionPage,
                            pageSize: activeCollectionPageSize,
                            search: searchTerm,
                          });
                      }}
                    >
                      Retry
                    </Button>
                  </Group>
                )}
                {collectionSchematics.length > 0 ? (
                  displayMode === "cards" ? (
                    <div className="collection-details__schematics-grid">
                      {collectionSchematics.map((schematic) => (
                        <SchematicCard
                          key={schematic._id}
                          schematic={schematic}
                          collectionId={collection._id}
                          onRemoved={handleCardRemoved}
                          onOpenDemo={handleOpenDemo}
                          onEdit={handleOpenEdit}
                          selectionMode={selection.state.active}
                          selected={selection.state.items.has(schematic._id)}
                          onSelect={selection.select}
                          actionsDisabled={selection.locked}
                          interactionScope={selection.interactionScope}
                          onUncertain={selection.markUnknown}
                          selectionDrag={isDetailLoading ? undefined : selection.drag}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="collection-details__schematics-list">
                      {collectionSchematics.map((schematic) => (
                        <SchematicRow
                          key={schematic._id}
                          schematic={schematic}
                          collectionId={collection._id}
                          onRemoved={handleCardRemoved}
                          onOpenDemo={handleOpenDemo}
                          onEdit={handleOpenEdit}
                          selectionMode={selection.state.active}
                          selected={selection.state.items.has(schematic._id)}
                          onSelect={selection.select}
                          actionsDisabled={selection.locked}
                          interactionScope={selection.interactionScope}
                          selectionDrag={isDetailLoading ? undefined : selection.drag}
                        />
                      ))}
                    </div>
                  )
                ) : isDetailLoading ? (
                  <Loading />
                ) : detailError ? null : (
                  <div className="collection-details__empty-state">
                    <Text className="collection-details__status-text">
                      {draftSearchValue.trim()
                        ? "No schematics match current filter."
                        : "This collection is empty."}
                    </Text>
                  </div>
                )}

                {/* {totalPages > 1 && ( */}
                <Group
                  className="collection-details__pagination"
                  justify="center"
                >
                  <Pagination
                    total={totalPages}
                    value={activeCollectionPage}
                    onChange={setActiveCollectionPage}
                    size="sm"
                    radius="sm"
                  />
                </Group>
                {/* )} */}
              </div>
            </Card>
          </div>
        </main>
      </div>
    </section>
  );
}

export default CollectionDetails;
