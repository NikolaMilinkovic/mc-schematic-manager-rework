import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ActionIcon,
  Affix,
  Button,
  Group,
  Pagination,
  Text,
  Tooltip,
  Transition,
} from "@mantine/core";
import {
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconLayoutGrid,
  IconLayoutRows,
} from "@tabler/icons-react";
import { useMediaQuery } from "@mantine/hooks";
import { useSchematicsStore } from "../../store/schematic_store";
import type { SchematicView } from "../../store/schematic_store";
import { useSchematicPersonalStore } from "../../store/schematic_personal_store";
import { useCollectionsStore } from "../../store/collections_store";
import Loading from "../../components/loading/Loading";
import CreateSchematicModal from "../collections/components/collection_details/CreateSchematicModal";
import BrowseFilters from "./components/BrowseFilters";
import EditSchematic from "./components/EditSchematic";
import SchematicCard from "./components/SchematicCard";
import SchematicSelectionToolbar from "./components/SchematicSelectionToolbar";
import { useSchematicSelection } from "./components/useSchematicSelection";
import { refreshSchematicWorkspace } from "../../lib/schematicBulkActions";
import SchematicRow from "./components/SchematicRow";
import { useOpenSchematicPreview } from "../../lib/schematicLinks";
import type { Schematic } from "../../store/schematic_store";
import "./browse-schematics.scss";
import ProjectAssignment from "../projects/ProjectAssignment";
import { useUserStore } from "../../store/user_store";

const LAYOUT_MODE_STORAGE_KEY = "schematic-layout-mode";

function BrowseSchematics({
  embedded = false,
  folderContent,
  view = "library",
  projectScope,
  flat = false,
}: {
  embedded?: boolean;
  folderContent?: ReactNode;
  view?: SchematicView;
  projectScope?: string;
  flat?: boolean;
}) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const user = useUserStore((state) => state.activeUser);
  const canUpload = !flat ||
    (user?.permissions as { schematic?: { edit_schematic?: boolean } })?.schematic?.edit_schematic === true;
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [visibleCardsCount, setVisibleCardsCount] = useState(0);
  const [draftSearchTerm, setDraftSearchTerm] = useState("");
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingSchematic, setEditingSchematic] = useState<Schematic | null>(
    null,
  );
  const handleOpenDemo = useOpenSchematicPreview();
  const [displayMode, setDisplayMode] = useState<"cards" | "rows">(() => {
    const saved = localStorage.getItem(LAYOUT_MODE_STORAGE_KEY);
    return saved === "rows" ? "rows" : "cards";
  });

  const schematics = useSchematicsStore((state) => state.schematics);
  const searchTerm = useSchematicsStore((state) => state.searchTerm);
  const selectedTags = useSchematicsStore((state) => state.selectedTags);
  const selectedCollectionIds = useSchematicsStore(
    (state) => state.selectedCollectionIds,
  );
  const isLoading = useSchematicsStore((state) => state.isLoading);
  const error = useSchematicsStore((state) => state.error);
  const currentPage = useSchematicsStore((state) => state.currentPage);
  const pageSize = useSchematicsStore((state) => state.pageSize);
  const totalCount = useSchematicsStore((state) => state.totalCount);
  const fetchSchematics = useSchematicsStore((state) => state.fetchSchematics);
  const personalScope = useSchematicPersonalStore((state) => state.scope);
  const setSearchTerm = useSchematicsStore((state) => state.setSearchTerm);
  const setSelectedTags = useSchematicsStore((state) => state.setSelectedTags);
  const setSelectedCollectionIds = useSchematicsStore(
    (state) => state.setSelectedCollectionIds,
  );
  const clearFilters = useSchematicsStore((state) => state.clearFilters);
  const setPage = useSchematicsStore((state) => state.setPage);
  const updateSchematicLocal = useSchematicsStore(
    (state) => state.updateSchematicLocal,
  );
  const collectionOptions = useCollectionsStore(
    (state) => state.collectionOptions,
  );
  const fetchCollectionOptions = useCollectionsStore(
    (state) => state.fetchCollectionOptions,
  );

  const selection = useSchematicSelection(
    JSON.stringify([
      view, projectScope, flat, displayMode, searchTerm,
      [...selectedTags].sort(), [...selectedCollectionIds].sort(),
    ]),
    draftSearchTerm !== searchTerm,
  );
  const forgetSelectedSchematic = selection.forget;
  const handleCardRemoved = useCallback(async (schematicId: string) => {
    forgetSelectedSchematic(schematicId);
    await refreshSchematicWorkspace();
  }, [forgetSelectedSchematic]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  useEffect(() => {
    setDraftSearchTerm(searchTerm);
  }, [searchTerm]);

  useEffect(() => {
    localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, displayMode);
  }, [displayMode]);

  useLayoutEffect(() => {
    useSchematicsStore.getState().setContext(view, projectScope, flat);
    void fetchSchematics();
    return () => { useSchematicsStore.setState({ active: false }); };
  }, [fetchSchematics, view, projectScope, flat, personalScope]);

  useEffect(() => {
    if (!flat) void fetchCollectionOptions();
  }, [fetchCollectionOptions, flat]);

  useEffect(() => {
    if (draftSearchTerm === searchTerm) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setSearchTerm(draftSearchTerm);
    }, 350);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [draftSearchTerm, searchTerm, setSearchTerm]);

  useEffect(() => {
    if (isLoading || schematics.length === 0) {
      setVisibleCardsCount(0);
      return;
    }

    const initialBatchSize = 14;
    const chunkSize = 24;
    let timeoutId: number | null = null;
    let cancelled = false;

    setVisibleCardsCount(Math.min(initialBatchSize, schematics.length));

    function renderNextChunk() {
      if (cancelled) {
        return;
      }

      setVisibleCardsCount((previous) => {
        if (previous >= schematics.length) {
          return previous;
        }

        const next = Math.min(previous + chunkSize, schematics.length);

        if (next < schematics.length) {
          timeoutId = window.setTimeout(renderNextChunk, 28);
        }

        return next;
      });
    }

    if (schematics.length > initialBatchSize) {
      timeoutId = window.setTimeout(renderNextChunk, 28);
    }

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [isLoading, schematics]);

  useEffect(() => {
    const contentElement = contentRef.current;
    if (!contentElement) {
      return;
    }

    function handleListScroll(event: Event) {
      const target = event.currentTarget as HTMLElement;
      const shouldShowButton = target.scrollTop > 140;
      setShowScrollTop((previous) =>
        previous === shouldShowButton ? previous : shouldShowButton,
      );
    }

    contentElement.addEventListener("scroll", handleListScroll, {
      passive: true,
    });

    return () => {
      contentElement.removeEventListener("scroll", handleListScroll);
    };
  }, []);

  function handleScrollListToTop() {
    contentRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handlePageChange(page: number) {
    setPage(page);
    contentRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handlePreviousPage() {
    if (currentPage <= 1) {
      return;
    }

    handlePageChange(currentPage - 1);
  }

  function handleNextPage() {
    if (currentPage >= totalPages) {
      return;
    }

    handlePageChange(currentPage + 1);
  }


  const handleOpenEdit = useCallback((schematic: Schematic) => {
    setEditingSchematic(schematic);
    setEditModalOpen(true);
  }, []);

  function handleCloseEditModal() {
    setEditModalOpen(false);
    setEditingSchematic(null);
  }


  const hasSchematics = schematics.length > 0;
  const collectionFilterOptions = useMemo(
    () =>
      collectionOptions.map((collection) => ({
        value: collection.collection_id,
        label: collection.collection_name,
      })),
    [collectionOptions],
  );
  const visibleSchematics = useMemo(
    () => schematics.slice(0, visibleCardsCount),
    [schematics, visibleCardsCount],
  );
  const hasMoreCardsToRender = visibleCardsCount < schematics.length;
  const isSmallScreen = useMediaQuery("(max-width: 980px)");
  const isCompactHeaderLayout = embedded || isSmallScreen;
  const filtersProps = {
    hideCollections: flat,
    searchTerm: draftSearchTerm,
    selectedTags,
    selectedCollectionIds,
    collectionOptions: collectionFilterOptions,
    onSearchTermChange: setDraftSearchTerm,
    onSelectedTagsChange: setSelectedTags,
    onSelectedCollectionIdsChange: setSelectedCollectionIds,
    onClearFilters: () => {
      setDraftSearchTerm("");
      clearFilters();
    },
  };

  return (
    <section
      className={`browse-schematics${embedded ? " browse-schematics--embedded" : " page-fade-in"}`}
    >
      <main className="browse-schematics__content">
        <div
          className={`browse-schematics__content-header${
            isCompactHeaderLayout
              ? " browse-schematics__content-header--compact"
              : ""
          }`}
        >
          <div className="browse-schematics__header-left">
            <BrowseFilters {...filtersProps} />
          </div>

          {!embedded && (
            <Text
              className={`browse-schematics__title${
                isCompactHeaderLayout
                  ? " browse-schematics__title--compact"
                  : ""
              }`}
            >
              Browse Schematics
            </Text>
          )}

          <Group
            gap="xs"
            className={`browse-schematics__header-actions${
              isCompactHeaderLayout
                ? " browse-schematics__header-actions--compact"
                : ""
            }`}
          >
            {canUpload && (
              <Button
                variant="subtle"
                radius="sm"
                onClick={() => setUploadModalOpen(true)}
                className="ui-button-template ui-button-template--surface browse-schematics__upload-button"
              >
                Upload Schematic
              </Button>
            )}

            <Group
              gap={4}
              wrap="nowrap"
              className="browse-schematics__layout-toggle"
            >
              <Tooltip label="Show as cards" withArrow position="bottom">
                <ActionIcon
                  variant="default"
                  radius="sm"
                  aria-label="Show as cards"
                  aria-pressed={displayMode === "cards"}
                  className={`browse-schematics__view-toggle-btn${
                    displayMode === "cards"
                      ? " browse-schematics__view-toggle-btn--active"
                      : ""
                  }`}
                  onClick={() => setDisplayMode("cards")}
                >
                  <IconLayoutGrid size={16} />
                </ActionIcon>
              </Tooltip>
              <Tooltip label="Show as rows" withArrow position="bottom">
                <ActionIcon
                  variant="default"
                  radius="sm"
                  aria-label="Show as rows"
                  aria-pressed={displayMode === "rows"}
                  className={`browse-schematics__view-toggle-btn${
                    displayMode === "rows"
                      ? " browse-schematics__view-toggle-btn--active"
                      : ""
                  }`}
                  onClick={() => setDisplayMode("rows")}
                >
                  <IconLayoutRows size={16} />
                </ActionIcon>
              </Tooltip>
            </Group>

            <ActionIcon
              variant="default"
              radius="sm"
              className="browse-schematics__page-nav-button"
              aria-label="Previous page"
              onClick={handlePreviousPage}
              disabled={isLoading || currentPage <= 1}
            >
              <IconChevronLeft size={16} />
            </ActionIcon>
            <ActionIcon
              variant="default"
              radius="sm"
              className="browse-schematics__page-nav-button"
              aria-label="Next page"
              onClick={handleNextPage}
              disabled={isLoading || currentPage >= totalPages}
            >
              <IconChevronRight size={16} />
            </ActionIcon>
          </Group>
        </div>

        <SchematicSelectionToolbar
          selection={selection}
          page={schematics}
          pageLoading={isLoading}
          hideCollections={flat}
          extraActions={flat ? <ProjectAssignment selection={selection} scope={projectScope ?? "all"} /> : undefined}
        />
        <div className="browse-schematics__content-body" ref={contentRef} data-schematic-list tabIndex={-1} role="region" aria-label="Schematics" aria-busy={isLoading}>
          {folderContent}
          {error && (
            <Text
              className="browse-schematics__status browse-schematics__status--error"
              mb="md"
            >
              {error}
            </Text>
          )}

          {isLoading ? (
            <Loading />
          ) : hasSchematics ? (
            <>
              {displayMode === "cards" ? (
                <div className="browse-schematics__grid">
                  {visibleSchematics.map((schematic) => (
                    <SchematicCard
                      key={schematic._id}
                      schematic={schematic}
                      onRemoved={handleCardRemoved}
                      onOpenDemo={handleOpenDemo}
                      onEdit={handleOpenEdit}
                      selectionMode={selection.state.active}
                      selected={selection.state.items.has(schematic._id)}
                      onSelect={selection.select}
                      onAddToCollection={flat ? undefined : (item) => selection.open("add", undefined, undefined, item)}
                      actionsDisabled={selection.locked}
                      interactionScope={selection.interactionScope}
                      onUncertain={selection.markUnknown}
                      selectionDrag={isLoading ? undefined : selection.drag}
                    />
                  ))}
                </div>
              ) : (
                <div className="browse-schematics__list">
                  {visibleSchematics.map((schematic) => (
                    <SchematicRow
                      key={schematic._id}
                      schematic={schematic}
                      onRemoved={handleCardRemoved}
                      onOpenDemo={handleOpenDemo}
                      onEdit={handleOpenEdit}
                      selectionMode={selection.state.active}
                      selected={selection.state.items.has(schematic._id)}
                      onSelect={selection.select}
                      onAddToCollection={flat ? undefined : (item) => selection.open("add", undefined, undefined, item)}
                      actionsDisabled={selection.locked}
                      interactionScope={selection.interactionScope}
                      selectionDrag={isLoading ? undefined : selection.drag}
                    />
                  ))}
                </div>
              )}

              {hasMoreCardsToRender && <Loading />}

              <Group
                className="browse-schematics__pagination"
                justify="center"
                mt="lg"
                pb="md"
              >
                <Pagination
                  total={totalPages}
                  value={currentPage}
                  onChange={handlePageChange}
                  size="sm"
                  radius="sm"
                />
              </Group>
            </>
          ) : (
            <Group className="browse-schematics__empty-wrap" justify="center">
              <Text className="browse-schematics__status">
                No schematics match your current filters.
              </Text>
            </Group>
          )}
        </div>
      </main>

      <CreateSchematicModal
        projectId={flat ? projectScope && !["all", "none"].includes(projectScope) ? projectScope : null : undefined}
        hideCollections={flat}
        opened={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onSuccess={() => {
          void refreshSchematicWorkspace();
        }}
      />

      <EditSchematic
        hideCollections={flat}
        opened={editModalOpen}
        schematic={editingSchematic}
        onClose={handleCloseEditModal}
        onUpdated={(payload) => {
          selection.reset();
          const imageUpdate = payload.imageBase64
            ? {
                image: {
                  key: editingSchematic?.image?.key ?? "",
                  url: payload.imageBase64,
                },
              }
            : {};

          updateSchematicLocal(payload.schematicId, {
            name: payload.schematicName,
            description: payload.description,
            tags: payload.tags,
            tag_ids: payload.tag_ids,
            original_file_name: payload.originalFileName,
            blur_hash: payload.blurHash,
            ...imageUpdate,
            last_updated: new Date().toISOString(),
          });
          void refreshSchematicWorkspace(undefined, "edit");
        }}
      />

      <Affix position={{ bottom: 24, right: 24 }}>
        <Transition transition="slide-up" mounted={showScrollTop}>
          {(transitionStyles) => (
            <div style={transitionStyles}>
              <ActionIcon
                aria-label="Scroll list to top"
                radius="md"
                size={44}
                variant="filled"
                className="browse-schematics__scroll-top-button"
                onClick={handleScrollListToTop}
              >
                <IconArrowUp size={21} stroke={2.25} />
              </ActionIcon>
            </div>
          )}
        </Transition>
      </Affix>
    </section>
  );
}

export default BrowseSchematics;
