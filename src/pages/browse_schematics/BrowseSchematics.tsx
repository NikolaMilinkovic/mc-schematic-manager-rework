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
import SchematicRendererModal from "../../components/schematicRendererModal/SchematicRendererModal";
import CreateSchematicModal from "../collections/components/collection_details/CreateSchematicModal";
import BrowseFilters from "./components/BrowseFilters";
import EditSchematic from "./components/EditSchematic";
import SchematicCard from "./components/SchematicCard";
import SchematicSelectionToolbar from "./components/SchematicSelectionToolbar";
import { useSchematicSelection } from "./components/useSchematicSelection";
import { refreshSchematicWorkspace } from "../../lib/schematicBulkActions";
import SchematicRow from "./components/SchematicRow";
import customFetch from "../../lib/custom_fetch";
import type { Schematic } from "../../store/schematic_store";
import "./browse-schematics.scss";

const LAYOUT_MODE_STORAGE_KEY = "schematic-layout-mode";

function BrowseSchematics({
  embedded = false,
  folderContent,
  view = "library",
}: {
  embedded?: boolean;
  folderContent?: ReactNode;
  view?: SchematicView;
}) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [visibleCardsCount, setVisibleCardsCount] = useState(0);
  const [draftSearchTerm, setDraftSearchTerm] = useState("");
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingSchematic, setEditingSchematic] = useState<Schematic | null>(
    null,
  );
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [demoSchematicId, setDemoSchematicId] = useState<string | null>(null);
  const [demoSchematicName, setDemoSchematicName] = useState<string | null>(
    null,
  );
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
    JSON.stringify([view, displayMode, searchTerm, [...selectedTags].sort(), [...selectedCollectionIds].sort()]),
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
    useSchematicsStore.getState().setView(view);
    void fetchSchematics();
    return () => { useSchematicsStore.setState({ active: false }); };
  }, [fetchSchematics, view, personalScope]);

  useEffect(() => {
    void fetchCollectionOptions();
  }, [fetchCollectionOptions]);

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
    setEditModalOpen(true);
  }, []);

  function handleCloseEditModal() {
    setEditModalOpen(false);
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
            <Button
              variant="subtle"
              radius="sm"
              onClick={() => setUploadModalOpen(true)}
              className="ui-button-template ui-button-template--surface browse-schematics__upload-button"
            >
              Upload Schematic
            </Button>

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

        {<SchematicSelectionToolbar selection={selection} page={schematics} pageLoading={isLoading} />}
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
                      onAddToCollection={(item) => selection.open("add", undefined, undefined, item)}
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
                      onAddToCollection={(item) => selection.open("add", undefined, undefined, item)}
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
        opened={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onSuccess={() => {
          void refreshSchematicWorkspace();
        }}
      />

      <EditSchematic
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

      <SchematicRendererModal
        opened={demoModalOpen}
        onClose={() => setDemoModalOpen(false)}
        schematicName={demoSchematicName ?? "Schematic"}
        loadSchematicArrayBuffer={loadSchematicArrayBuffer}
      />
    </section>
  );
}

export default BrowseSchematics;
