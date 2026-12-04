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
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconFolder,
  IconFolderOpen,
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
import LibraryFolderSearch from "./LibraryFolderSearch";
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

type BranchProps = {
  node: LibraryNode;
  nodes: LibraryNode[];
  selectedId?: string;
  expanded: Set<string>;
  ancestors: Set<string>;
  collapsed: Set<string>;
  onToggle: (id: string) => void;
  onNavigate: () => void;
};

function FolderBranch({
  node,
  nodes,
  selectedId,
  expanded,
  ancestors,
  collapsed,
  onToggle,
  onNavigate,
}: BranchProps) {
  const contentId = useId();
  const children = collectionChildren(nodes, node._id);
  const open =
    !collapsed.has(node._id) &&
    (expanded.has(node._id) || ancestors.has(node._id));
  return (
    <li>
      <div className="library__tree-row">
        {children.length > 0 ? (
          <button
            type="button"
            className="library__tree-toggle"
            aria-label={`${open ? "Collapse" : "Expand"} ${node.name}`}
            aria-expanded={open}
            aria-controls={contentId}
            onClick={() => onToggle(node._id)}
          >
            {open ? (
              <IconChevronDown size={14} />
            ) : (
              <IconChevronRight size={14} />
            )}
          </button>
        ) : (
          <span className="library__tree-spacer" />
        )}
        <SchematicCollectionLink
          collectionId={node._id}
          to={collectionPath(node._id)}
          onClick={onNavigate}
          title={node.name}
          aria-current={selectedId === node._id ? "page" : undefined}
          className="library__folder-link"
        >
          {selectedId === node._id ? (
            <IconFolderOpen size={16} />
          ) : (
            <IconFolder size={16} />
          )}
          <span>{node.name}</span>
        </SchematicCollectionLink>
      </div>
      {children.length > 0 && open && (
        <ul id={contentId} className="library__tree-children">
          {children.map((child) => (
            <FolderBranch
              key={child._id}
              {...{
                nodes,
                selectedId,
                expanded,
                ancestors,
                collapsed,
                onToggle,
                onNavigate,
              }}
              node={child}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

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
  } = useLibraryStore();
  const user = useUserStore((state) => state.activeUser);
  const permissions = (
    user?.permissions as
      | { collection?: { add_collection?: boolean; edit_collection?: boolean } }
      | undefined
  )?.collection;
  const [expanded, setExpanded] = useState(new Set<string>());
  const [collapsed, setCollapsed] = useState<{
    path: string;
    ids: Set<string>;
  }>({ path: "", ids: new Set() });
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
  } | null>(null);
  const [moving, setMoving] = useState<LibraryNode | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const sidebarId = useId();
  const routeKey = restore ? "entry" : (id ?? "root");
  const ready = hasLoaded;
  const selected = nodes.find((node) => node._id === id);
  const path = collectionAncestors(nodes, id);
  const expansionPath = path.map((node) => node._id).join("/");
  const collapsedFolders =
    collapsed.path === expansionPath ? collapsed.ids : new Set<string>();
  const ancestors = new Set(path.slice(0, -1).map((node) => node._id));
  const children = collectionChildren(nodes, id ?? null);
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

  function toggleFolder(folderId: string) {
    const open =
      !collapsedFolders.has(folderId) &&
      (expanded.has(folderId) || ancestors.has(folderId));
    const nextCollapsed = new Set(collapsedFolders);
    if (open) nextCollapsed.add(folderId);
    else nextCollapsed.delete(folderId);
    setCollapsed({ path: expansionPath, ids: nextCollapsed });
    setExpanded((previous) => {
      const next = new Set(previous);
      if (open) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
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
        <LibraryFolderSearch
          id={`${sidebarId}-${inDrawer ? "drawer" : "rail"}`}
          expanded={show}
          nodes={nodes}
          onNavigate={() => setFoldersOpen(false)}
        >
          <nav
            aria-label="Collection folders"
            className="library__rail-content"
          >
            <Link
              to="/library"
              className="library__folder-link library__root-link"
              aria-current={!id ? "page" : undefined}
              onClick={() => setFoldersOpen(false)}
            >
              <IconFolders size={16} />
              <span>Library</span>
            </Link>
            <ul className="library__tree">
              {collectionChildren(nodes, null).map((node) => (
                <FolderBranch
                  key={node._id}
                  node={node}
                  {...{ nodes, expanded, ancestors }}
                  collapsed={collapsedFolders}
                  selectedId={id}
                  onToggle={toggleFolder}
                  onNavigate={() => setFoldersOpen(false)}
                />
              ))}
            </ul>
            {!nodes.length && !isLoading && !error && (
              <Text className="library__hint">No collections yet.</Text>
            )}
          </nav>
        </LibraryFolderSearch>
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
              onCollectionChanged={() => {
                void fetchTree();
              }}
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
                  if (loaded && collection)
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
