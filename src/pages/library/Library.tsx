import { useEffect, useId, useState, type ReactNode } from "react";
import {
  ActionIcon,
  Alert,
  Breadcrumbs,
  Button,
  Drawer,
  Group,
  Modal,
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
import BrowseSchematics from "../browse_schematics/BrowseSchematics";
import CollectionDetails from "../collections/components/collection_details/CollectionDetails";
import AddCollection from "../collections/components/add_collection/AddCollection";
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
  rememberedCollection,
  type LibraryNode,
} from "./libraryTree";
import "./library.scss";

export function LegacyCollectionRedirect() {
  const { id } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={`${collectionPath(id)}${search}${hash}`} replace />;
}

export default function Library({ restore = false }: { restore?: boolean }) {
  const epoch = useLibraryStore((state) => state.accountEpoch);
  const account = useUserStore((state) => state.activeUser);
  return (
    <SchematicDragProvider key={`${String(account?._id)}:${epoch}`}>
      <LibraryWorkspace restore={restore} />
    </SchematicDragProvider>
  );
}

function LibraryWorkspace({ restore }: { restore: boolean }) {
  const { id } = useParams();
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
  const [moveError, setMoveError] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const sidebarId = useId();
  const routeKey = restore ? "entry" : (id ?? "root");
  const ready = hasLoaded;
  const selected = nodes.find((node) => node._id === id);
  const path = collectionAncestors(nodes, id);
  const expansion = useLibraryExpansion(nodes, id);
  const rootSortMode = useLibraryStore((state) => state.rootSortMode);
  const placementUncertain = useLibraryStore((state) => state.placementUncertain);
  const children = collectionChildren(nodes, id ?? null, rootSortMode);
  const account = libraryAccountKey();
  const storageKey =
    account && studioId ? libraryStorageKey(account, studioId) : null;

  useEffect(() => {
    void fetchTree();
  }, [fetchTree, routeKey, reloadVersion]);

  useEffect(() => {
    const refresh = () => {
      setReloadVersion((value) => value + 1);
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
      const remembered = rememberedCollection(saved, nodes);
      navigate(collectionPath(remembered.id), {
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
      localStorage.setItem(storageKey, JSON.stringify(id ?? null));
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
  ]);

  function handleSidebarAction(action: SidebarAction, node: LibraryNode | null) {
    setFoldersOpen(false);
    if (action === "create") setCreating({ parentId: node?._id ?? null, parentName: node?.name ?? "Library", navigateAfterCreate: false });
    else if (action === "move" && node) { setMoving(node); setDestination(node.parent_id ?? "root"); setMoveError(null); }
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
          selectedId={id} expansion={expansion} onNavigate={() => setFoldersOpen(false)} onAction={handleSidebarAction} />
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
          </SchematicCollectionLink>
        ))}
      </div>
    </section>
  ) : null;

  async function saveMove() {
    if (!moving || !destination) return;
    setMoveError(null);
    const result = await moveCollection(
      moving,
      destination === "root" ? null : destination,
    );
    if (!result.success) {
      setMoveError(result.message);
      return;
    }
    setMoving(null);
    popupMessage(result.message, result.refreshFailed ? "warning" : "success");
  }

  async function reloadMove() {
    const loaded = await fetchTree();
    const current = useLibraryStore
      .getState()
      .nodes.find((node) => node._id === moving?._id);
    if (!loaded || !current) {
      setMoveError(
        loaded
          ? "This collection is no longer available."
          : "Could not reload the tree. Your selection is unchanged.",
      );
      return;
    }
    setMoving(current);
    setDestination(current.parent_id ?? "root");
    setMoveError(null);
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
                aria-current={!id ? "page" : undefined}
              >
                Library
              </Link>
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
            {permissions?.add_collection && (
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
                  setMoveError(null);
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
        {placementUncertain && <Alert color="orange" className="library__notice" title="Collection move result uncertain">
          Reload the tree and review collection placement before another move.
          <Button variant="subtle" onClick={() => void fetchTree()}>Reload collection tree</Button>
        </Alert>}
        <div className="library__body">
          {!ready || restore || (id && !selected) ? (
            error ? (
              <Text className="library__hint">
                Reload collections to continue.
              </Text>
            ) : (
              <Loading />
            )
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
            <BrowseSchematics embedded folderContent={folderContent} />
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
      <Drawer
        opened={Boolean(creating)}
        onClose={() => {
          if (!useCollectionsStore.getState().isSubmitting) setCreating(null);
        }}
        position="right"
        size={360}
        withCloseButton={false}
        classNames={{
          content: "library__drawer",
          body: "library__create-body",
        }}
      >
        {creating && (
          <>
            <Text className="library__hint" mb="md">
              Inside {creating.parentName}
            </Text>
            <AddCollection
              parentId={creating.parentId}
              onCollapse={() => {
                if (!useCollectionsStore.getState().isSubmitting)
                  setCreating(null);
              }}
              onSuccess={(collection) => {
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
          </>
        )}
      </Drawer>
      <Modal
        opened={Boolean(moving)}
        onClose={() => {
          if (!isMoving) setMoving(null);
        }}
        title="Move collection"
        centered
        radius="sm"
        classNames={{
          content: "library__modal",
          header: "library__modal-header",
          title: "library__modal-title",
        }}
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
              input: "ui-input-template library__input",
              label: "library__section-label",
            }}
          />
          {moveError && (
            <Alert color="red" role="alert">
              {moveError}
              <Button
                variant="subtle"
                className="library__button"
                mt="xs"
                disabled={isMoving || isLoading}
                onClick={() => void reloadMove()}
              >
                Reload current location
              </Button>
            </Alert>
          )}
          <Group justify="flex-end">
            <Button
              variant="subtle"
              className="library__button"
              disabled={isMoving}
              onClick={() => setMoving(null)}
            >
              Cancel
            </Button>
            <Button
              variant="subtle"
              className="library__button"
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
      </Modal>
    </section>
  );
}
