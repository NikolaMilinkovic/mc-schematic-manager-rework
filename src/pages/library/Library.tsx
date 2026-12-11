import { useEffect, useId, useState, type ReactNode } from "react";
import {
  ActionIcon,
  Alert,
  Breadcrumbs,
  Button,
  Drawer,
  Group,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useLocalStorage, useMediaQuery } from "@mantine/hooks";
import {
  IconChevronLeft,
  IconChevronRight,
  IconFolder,
  IconFolderPlus,
  IconFolders,
  IconFolderSymlink,
  IconPin,
  IconX,
} from "@tabler/icons-react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { libraryAccountKey, useLibraryStore } from "../../store/library_store";
import { useUserStore } from "../../store/user_store";
import { useCollectionsStore } from "../../store/collections_store";
import { popupMessage } from "../../lib/popupMessage";
import Loading from "../../components/loading/Loading";
import AppModal from "../../components/appModal/AppModal";
import BrowseSchematics from "../browse_schematics/BrowseSchematics";
import CollectionDetails from "../collections/components/collection_details/CollectionDetails";
import AddCollectionModal from "../collections/components/add_collection/AddCollectionModal";
import LibraryFileDrop from "./LibraryFileDrop";
import LibrarySidebar, { type SidebarAction } from "./LibrarySidebar";
import LibraryActionPanel, { type LibraryAction } from "./LibraryActionPanel";
import { useLibraryExpansion } from "./useLibraryExpansion";
import SchematicDragProvider from "./SchematicDragProvider";
import SchematicCollectionLink from "./SchematicCollectionLink";
import {
  collectionAncestors,
  collectionChildren,
  collectionPath,
  libraryStorageKey,
  moveDestinations,
  type LibraryNode,
} from "./libraryTree";
import "./library.scss";
import { useSchematicPersonalStore } from "../../store/schematic_personal_store";
import type { SchematicView } from "../../store/schematic_store";
import { rememberedLibraryLocation, personalViewTitle } from "./libraryLocation";
import { usePersonalWorkspace } from "./usePersonalWorkspace";
import { refreshSchematicWorkspace } from "../../lib/schematicBulkActions";
import PlatformLibrary from "../projects/PlatformLibrary";
import { usePlatformStore } from "../../store/platform_store";
import WorkspaceViewToggle from "../projects/WorkspaceViewToggle";
import { useWorkspaceView } from "../../store/workspace_view_store";

export function LegacyCollectionRedirect() {
  const { id } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={`${collectionPath(id)}${search}${hash}`} replace />;
}

export default function Library({ restore = false, view = "library" }: { restore?: boolean; view?: SchematicView }) {
  const epoch = useLibraryStore((state) => state.accountEpoch);
  const account = useUserStore((state) => state.activeUser);
  const platform = usePlatformStore((state) => state.projectsEnabled);
  const platformStatus = usePlatformStore((state) => state.status);
  const legacy = useWorkspaceView((state) => state.legacy);
  const { id } = useParams();
  if (!id && (platformStatus === "idle" || platformStatus === "loading")) return <Loading />;
  if (!id && platform && !legacy) {
    return <PlatformLibrary key={`${String(account?._id)}:${epoch}`} restore={restore} view={view} />;
  }
  return (
    <SchematicDragProvider key={`${String(account?._id)}:${epoch}`}>
      <LibraryWorkspace restore={restore} systemView={view} />
    </SchematicDragProvider>
  );
}

function LibraryWorkspace({ restore, systemView }: { restore: boolean; systemView: SchematicView }) {
  const { id } = useParams();
  const view = id ? "collection" : systemView;
  const personal = view === "favorites" || view === "frequently-used";
  const capability = useSchematicPersonalStore((state) => state.capability);
  const personalScope = useSchematicPersonalStore((state) => state.scope);
  const uncertain = useSchematicPersonalStore((state) => state.uncertain);
  usePersonalWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    nodes,
    studioId,
    isLoading,
    error,
    fetchTree,
    isMoving,
    moveCollection,
    hasLoaded,
    supportsOrdering,
  } = useLibraryStore();
  const user = useUserStore((state) => state.activeUser);
  const permissions = (
    user?.permissions as
      | { collection?: { add_collection?: boolean; edit_collection?: boolean } }
      | undefined
  )?.collection;
  const [sidebarExpanded, setSidebarExpanded] = useLocalStorage({
    key: "library-folders-expanded",
    defaultValue: true,
    getInitialValueInEffect: false,
  });
  const isSmallScreen = useMediaQuery("(max-width: 980px)");
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [creating, setCreating] = useState<{
    parentId: string | null;
    parentName: string;
    navigateAfterCreate?: boolean;
  } | null>(null);
  const [sidebarAction, setSidebarAction] = useState<LibraryAction | null>(null);
  const [moving, setMoving] = useState<LibraryNode | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const sidebarId = useId();
  const routeKey = restore ? "entry" : (id ?? view);
  const ready = hasLoaded;
  const selected = nodes.find((node) => node._id === id);
  const path = collectionAncestors(nodes, id);
  const expansion = useLibraryExpansion(nodes, id);
  const rootSortMode = useLibraryStore((state) => state.rootSortMode);
  const placementUncertain = useLibraryStore((state) => state.placementUncertain);
  const children = personal ? [] : collectionChildren(nodes, id ?? null, rootSortMode);
  const account = libraryAccountKey();
  const storageKey =
    account && studioId ? libraryStorageKey(account, studioId) : null;

  useEffect(() => {
    void fetchTree();
  }, [fetchTree, routeKey, reloadVersion]);

  useEffect(() => { void useSchematicPersonalStore.getState().loadCapabilities(); }, [studioId, account, personalScope]);

  useEffect(() => {
    const refresh = () => {
      setReloadVersion((value) => value + 1);
      void refreshSchematicWorkspace(undefined, "focus");
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => {
    if (!ready || error || isLoading || !storageKey) return;
    // The route's read effect can start a refresh earlier in this same commit.
    // Check the live store too, before restoring or replacing browser preference.
    const current = useLibraryStore.getState();
    if (current.isLoading || current.error || !current.hasLoaded) return;
    // BrowserRouter updates history before a concurrent route commit. An old
    // route must not replace that navigation or overwrite its remembered folder.
    if (window.location.pathname !== location.pathname) return;
    if (restore) {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(storageKey);
      } catch {
        /* Storage may be disabled. */
      }
      const remembered = rememberedLibraryLocation(saved, nodes);
      navigate(remembered.path, {
        replace: true,
        state: remembered.unavailable
          ? {
              libraryNotice:
                "Your last collection is no longer available. Showing the library.",
            }
          : null,
      });
      return;
    }
    if (id && !selected) {
      navigate("/library", {
        replace: true,
        state: {
          libraryNotice:
            "This collection is no longer available. Showing the library.",
        },
      });
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(id ? id : personal ? { view } : null));
    } catch {
      /* Navigation works without browser storage. */
    }
  }, [
    ready,
    error,
    isLoading,
    storageKey,
    restore,
    nodes,
    id,
    selected,
    navigate,
    location.pathname,
    personal,
    view,
  ]);

  function handleSidebarAction(action: SidebarAction, node: LibraryNode | null) {
    setFoldersOpen(false);
    if (action === "create") setCreating({ parentId: node?._id ?? null, parentName: node?.name ?? "Library", navigateAfterCreate: false });
    else if (action === "move" && node) { setMoving(node); setDestination(node.parent_id ?? "root"); }
    else if (node) setSidebarAction({ kind: action, node });
  }

  function renderNavigation(inDrawer: boolean): ReactNode {
    const show = inDrawer || sidebarExpanded;
    return (
      <div className="library__rail" data-collapsed={!show}>
        <div className="library__rail-header">
          <Title order={2} className="library__rail-title">
            Collections
          </Title>
          <ActionIcon
            variant="subtle"
            radius="sm"
            className={`library__rail-toggle${inDrawer ? " ui-close-button" : ""}`}
            aria-label={
              inDrawer
                ? "Close collections"
                : show
                  ? "Collapse collections"
                  : "Expand collections"
            }
            aria-expanded={show}
            aria-controls={`${sidebarId}-${inDrawer ? "drawer" : "rail"}`}
            onClick={() =>
              inDrawer
                ? setFoldersOpen(false)
                : setSidebarExpanded((value) => !value)
            }
          >
            {inDrawer ? (
              <IconX size={16} />
            ) : show ? (
              <IconChevronLeft size={16} />
            ) : (
              <IconChevronRight size={16} />
            )}
          </ActionIcon>
        </div>
        <LibrarySidebar id={`${sidebarId}-${inDrawer ? "drawer" : "rail"}`} expanded={show}
          selectedId={id} view={view} expansion={expansion} onNavigate={() => setFoldersOpen(false)} onAction={handleSidebarAction} />
      </div>
    );
  }

  const folderContent = children.length ? (
    <section className="library__folders" aria-label="Child collections">
      <div className="library__folder-grid">
        {children.map((node) => (
          <SchematicCollectionLink
            key={node._id}
            collectionId={node._id}
            to={collectionPath(node._id)}
            className="library__folder-tile"
            title={node.name}
          >
            <IconFolder size={20} />
            <span>{node.name}</span>
            {node.is_pinned && <IconPin size={14} aria-label="Pinned collection" className="library__pin" />}
          </SchematicCollectionLink>
        ))}
      </div>
    </section>
  ) : null;

  async function saveMove() {
    if (!moving || !destination) return;
    const pending = moveCollection(
      moving,
      destination === "root" ? null : destination,
    );
    setMoving(null);
    const result = await pending;
    if (!result.success) popupMessage(result.message, "error");
  }

  const moveOptions = moving
    ? [
        { value: "root", label: "Library (root)" },
        ...moveDestinations(nodes, moving._id).map((node) => ({
          value: node._id,
          label: collectionAncestors(nodes, node._id)
            .map((item) => item.name)
            .join(" / "),
        })),
      ]
    : [];
  const notice = (location.state as { libraryNotice?: string } | null)
    ?.libraryNotice;

  return (
    <section className="library page-fade-in" data-collapsed={!sidebarExpanded}>
      {!isSmallScreen && (
        <aside className="library__sidebar">{renderNavigation(false)}</aside>
      )}
      <LibraryFileDrop collection={selected ? {
        collection_id: selected._id, collection_name: selected.name,
      } : undefined} />
      <main className="library__workspace">
        <header className="library__header">
          <Group gap="xs" wrap="nowrap" className="library__navigation">
            {isSmallScreen && (
              <ActionIcon
                variant="subtle"
                className="library__icon-button"
                aria-label="Open collections"
                onClick={() => setFoldersOpen(true)}
              >
                <IconFolders size={18} />
              </ActionIcon>
            )}
            <Breadcrumbs
              className="library__breadcrumbs"
              separator={<IconChevronRight size={14} />}
            >
              <Link
                to="/library"
                className="library__crumb"
                aria-current={view === "library" ? "page" : undefined}
              >
                Library
              </Link>
              {personal && <span className="library__crumb" aria-current="page">{personalViewTitle(view)}</span>}
              {path.map((node) => (
                <Link
                  key={node._id}
                  to={collectionPath(node._id)}
                  className="library__crumb"
                  aria-current={node._id === id ? "page" : undefined}
                >
                  {node.name}
                </Link>
              ))}
            </Breadcrumbs>
          </Group>
          <Group gap="xs" className="library__header-actions">
            <WorkspaceViewToggle />
            {!personal && permissions?.add_collection && (
              <Button
                variant="subtle"
                className="library__button"
                leftSection={<IconFolderPlus size={16} />}
                disabled={!ready || Boolean(error) || isLoading}
                onClick={() =>
                  setCreating({
                    parentId: id ?? null,
                    parentName: selected?.name ?? "Library",
                  })
                }
              >
                New collection
              </Button>
            )}
            {selected && permissions?.edit_collection && (
              <ActionIcon
                variant="subtle"
                className="library__icon-button"
                title="Move collection"
                aria-label="Move collection"
                disabled={!ready || Boolean(error) || isLoading}
                onClick={() => {
                  setMoving(selected);
                  setDestination(selected.parent_id ?? "root");
                }}
              >
                <IconFolderSymlink size={18} />
              </ActionIcon>
            )}
          </Group>
        </header>
        {notice && (
          <Alert className="library__notice" color="yellow">
            {notice}
          </Alert>
        )}
        {error && (
          <Alert
            className="library__notice"
            color="red"
            title="Could not load collections"
          >
            <Group justify="space-between">
              <span>{error}</span>
              <Button
                variant="subtle"
                className="library__button"
                onClick={() => setReloadVersion((value) => value + 1)}
                loading={isLoading}
              >
                Retry collections
              </Button>
            </Group>
          </Alert>
        )}
        {ready && !isLoading && !error && !supportsOrdering && permissions?.edit_collection && (
          <Alert className="library__notice" color="yellow" title="Collection ordering unavailable">
            Reload collections to check whether ordering is available.
            <Button variant="subtle" className="library__button" onClick={() => void fetchTree()}>
              Reload collections
            </Button>
          </Alert>
        )}
        {placementUncertain && <Alert color="orange" className="library__notice" title="Reload collection order">
          Reload the tree and review collection order before making another change.
          <Button variant="subtle" onClick={() => void fetchTree()}>Reload collection tree</Button>
        </Alert>}
        <div className="library__body">
          {uncertain.size > 0 && <Alert color="orange" title="Favorite save result uncertain">
            Reload personal state before trying those favorites again.
            <Button variant="subtle" onClick={() => void useSchematicPersonalStore.getState().refreshMetadata([...uncertain])}>Reload personal state</Button>
          </Alert>}
          {!ready || restore || (id && !selected) ? (
            error ? (
              <Text className="library__hint">
                Reload collections to continue.
              </Text>
            ) : (
              <Loading />
            )
          ) : personal && capability !== "supported" ? (
            capability === "loading" || capability === "idle" ? <Loading /> :
              <Alert title={`${personalViewTitle(view)} unavailable`}>
                Personal schematic features are unavailable. Your library is still available.
                <Button variant="subtle" onClick={() => void useSchematicPersonalStore.getState().loadCapabilities(true)}>Retry personal features</Button>
              </Alert>
          ) : id ? (
            <CollectionDetails
              key={id}
              embedded
              backPath={collectionPath(selected?.parent_id)}
              folderContent={folderContent}
              onCollectionRemoved={() => {
                navigate(collectionPath(selected?.parent_id), {
                  replace: true,
                });
                void fetchTree();
              }}
            />
          ) : (
            <BrowseSchematics key={systemView} embedded view={systemView} folderContent={folderContent} />
          )}
        </div>
      </main>
      {sidebarAction && <LibraryActionPanel key={`${sidebarAction.kind}:${sidebarAction.node._id}`} action={sidebarAction}
        onClose={() => setSidebarAction(null)} onRemoved={(node) => {
          if (id === node._id) navigate(collectionPath(node.parent_id), { replace: true });
        }} />}
      <Drawer
        opened={foldersOpen && Boolean(isSmallScreen)}
        onClose={() => setFoldersOpen(false)}
        position="left"
        size={300}
        withCloseButton={false}
        classNames={{
          content: "library__drawer",
          body: "library__drawer-body",
        }}
      >
        {renderNavigation(true)}
      </Drawer>
      <AddCollectionModal
        key={creating?.parentId ?? "root"}
        opened={Boolean(creating)}
        onClose={() => {
          if (!useCollectionsStore.getState().isSubmitting) setCreating(null);
        }}
        parentId={creating?.parentId}
        parentName={creating?.parentName}
        onSuccess={(collection) => {
          if (!creating) return;
          setCreating(null);
          void fetchTree().then((loaded) => {
            if (loaded && collection && creating.navigateAfterCreate !== false)
              navigate(collectionPath(collection._id));
            else if (!loaded)
              popupMessage(
                "Collection saved; reload to refresh the library.",
                "warning",
              );
          });
        }}
      />
      <AppModal
        opened={Boolean(moving)}
        onClose={() => {
          if (!isMoving) setMoving(null);
        }}
        title="Move collection"
        busy={isMoving}
      >
        <Stack gap="md">
          <Text className="library__hint">
            Move “{moving?.name}” and its child collections. Schematic
            assignments stay unchanged.
          </Text>
          <Select
            label="Parent collection"
            searchable
            data={moveOptions}
            value={destination}
            onChange={setDestination}
            disabled={isMoving}
            allowDeselect={false}
            classNames={{
              input: "app-modal__field-input",
              label: "app-modal__field-label",
            }}
          />
          <Group grow gap="xs">
            <Button
              variant="subtle"
              className="ui-button-template ui-button-template--surface"
              disabled={isMoving}
              onClick={() => setMoving(null)}
            >
              Cancel
            </Button>
            <Button
              className="ui-button-template ui-button-template--accent"
              loading={isMoving}
              disabled={
                !destination || destination === (moving?.parent_id ?? "root")
              }
              onClick={() => void saveMove()}
            >
              Move
            </Button>
          </Group>
        </Stack>
      </AppModal>
    </section>
  );
}
