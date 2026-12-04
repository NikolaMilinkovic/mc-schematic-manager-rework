import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type KeyboardEvent,
} from "react";
import { ActionIcon, Group, Menu, Portal, Text } from "@mantine/core";
import {
  IconChevronDown,
  IconChevronRight,
  IconDots,
  IconFolder,
  IconFolderOpen,
  IconFolders,
  IconFold,
  IconArrowsMaximize,
  IconFocus2,
} from "@tabler/icons-react";
import { Link } from "react-router-dom";
import { useLibraryStore } from "../../store/library_store";
import { useUserStore } from "../../store/user_store";
import { useCollectionsStore } from "../../store/collections_store";
import { popupMessage } from "../../lib/popupMessage";
import {
  collectionAncestors,
  collectionPath,
  indexCollectionChildren,
  type LibraryNode,
} from "./libraryTree";
import {
  collectionPlacement,
  type DropZone,
  type CollectionPlacement,
} from "./collectionPlacement";
import { SchematicDragContext } from "./schematicDragContext";
import LibraryFolderSearch from "./LibraryFolderSearch";
import SchematicCollectionLink from "./SchematicCollectionLink";
import type { useLibraryExpansion } from "./useLibraryExpansion";

const COLLECTION_DRAG_TYPE = "application/x-library-collection";
export type SidebarAction =
  | "create"
  | "edit"
  | "upload"
  | "manage"
  | "move"
  | "delete";
type CollectionDrag = {
  node: LibraryNode;
  version: number;
  epoch: number;
  path: string;
};
type Preview = CollectionPlacement & {
  targetId: string;
  zone: DropZone;
  label: string;
};

export default function LibrarySidebar({
  selectedId,
  expanded,
  id,
  expansion,
  onNavigate,
  onAction,
}: {
  selectedId?: string;
  expanded: boolean;
  id: string;
  expansion: ReturnType<typeof useLibraryExpansion>;
  onNavigate: () => void;
  onAction: (action: SidebarAction, node: LibraryNode | null) => void;
}) {
  const tree = useLibraryStore();
  const user = useUserStore((state) => state.activeUser);
  const permissions = user?.permissions as
    | {
        collection?: {
          add_collection?: boolean;
          edit_collection?: boolean;
          remove_collection?: boolean;
        };
        schematic?: { edit_schematic?: boolean };
      }
    | undefined;
  const schematics = useContext(SchematicDragContext);
  const groups = useMemo(
    () => indexCollectionChildren(tree.nodes, tree.rootSortMode),
    [tree.nodes, tree.rootSortMode],
  );
  const byId = useMemo(
    () => new Map(tree.nodes.map((node) => [node._id, node])),
    [tree.nodes],
  );
  const [searching, setSearching] = useState(false);
  const [clearVersion, setClearVersion] = useState(0);
  const [dragging, setDragging] = useState<string | null>(null);
  const drag = useRef<CollectionDrag | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const hover = useRef<{ id: string; timer: number } | null>(null);
  const [menu, setMenu] = useState<{
    node: LibraryNode | null;
    x: number;
    y: number;
    origin: HTMLElement;
    version: number;
  } | null>(null);
  const menuDropdown = useRef<HTMLDivElement>(null);
  const submitting = useCollectionsStore((state) => state.isSubmitting);
  const writable = Boolean(
    permissions?.collection?.edit_collection &&
      tree.supportsOrdering &&
      !tree.isMoving &&
      !submitting &&
      !tree.isLoading &&
      !tree.error &&
      !tree.placementUncertain,
  );
  useEffect(() => {
    if (!menu) return;
    const frame = requestAnimationFrame(() =>
      menuDropdown.current
        ?.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')
        ?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [menu]);

  function cancelHover() {
    if (hover.current) window.clearTimeout(hover.current.timer);
    hover.current = null;
  }
  function endDrag() {
    drag.current = null;
    setDragging(null);
    setPreview(null);
    cancelHover();
  }
  useEffect(() => {
    const end = () => {
      drag.current = null;
      setDragging(null);
      setPreview(null);
      if (hover.current) window.clearTimeout(hover.current.timer);
      hover.current = null;
    };
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") end();
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
      window.removeEventListener("keydown", escape);
      if (hover.current) window.clearTimeout(hover.current.timer);
    };
  }, []);

  function openMenu(
    event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>,
    node: LibraryNode | null,
  ) {
    if ((event.target as HTMLElement).closest("input, textarea")) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const pointer = "clientX" in event && (event.clientX || event.clientY);
    setMenu({
      node,
      x: pointer ? event.clientX : rect.left,
      y: pointer ? event.clientY : rect.bottom,
      origin: event.currentTarget,
      version: tree.layoutVersion,
    });
  }
  function closeMenu() {
    const origin = menu?.origin;
    const target = origin?.matches("a,button,[tabindex]")
      ? origin
      : document
          .getElementById(id)
          ?.querySelector<HTMLElement>(".library__root-link");
    target?.focus({ preventScroll: true });
    setMenu(null);
  }
  function action(kind: SidebarAction) {
    const node = menu?.node ?? null;
    closeMenu();
    onAction(kind, node);
  }
  async function copyLink(node: LibraryNode) {
    try {
      await navigator.clipboard.writeText(
        new URL(collectionPath(node._id), location.origin).href,
      );
      popupMessage("Collection link copied.", "success");
    } catch {
      popupMessage("Could not copy collection link.", "error");
    }
  }
  async function savePlacement(
    node: LibraryNode,
    placement: CollectionPlacement,
    version: number,
  ) {
    const result = await tree.placeCollection(
      node,
      placement.parent,
      placement.placement,
      version,
    );
    popupMessage(
      result.message,
      !result.success ? "error" : result.refreshFailed ? "warning" : "success",
    );
  }
  async function resetOrder() {
    if (!menu) return;
    const parent = menu.node?.parent_id ?? null;
    const version = menu.version;
    closeMenu();
    const result = await tree.resetOrder(parent, version);
    popupMessage(
      result.message,
      !result.success ? "error" : result.refreshFailed ? "warning" : "success",
    );
  }
  function step(direction: -1 | 1) {
    if (!menu?.node) return;
    const node = menu.node;
    const siblings = groups.get(node.parent_id) ?? [];
    const index = siblings.findIndex((value) => value._id === node._id);
    const target = siblings[index + direction];
    const placement =
      target &&
      collectionPlacement(
        node,
        target,
        direction === -1 ? "before" : "after",
        groups,
        byId,
      );
    const version = menu.version;
    closeMenu();
    if (placement) void savePlacement(node, placement, version);
  }
  function reveal() {
    cancelHover();
    expansion.reveal();
    setSearching(false);
    setClearVersion((value) => value + 1);
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document
          .getElementById(id)
          ?.querySelector('[aria-current="page"]')
          ?.scrollIntoView({ block: "nearest" }),
      ),
    );
  }
  function start(event: DragEvent<HTMLElement>, node: LibraryNode) {
    if (
      !writable ||
      searching ||
      (event.target as HTMLElement).closest("button")
    ) {
      event.preventDefault();
      return;
    }
    schematics?.end();
    setMenu(null);
    drag.current = {
      node,
      version: tree.layoutVersion,
      epoch: tree.accountEpoch,
      path: window.location.pathname,
    };
    setDragging(node._id);
    event.dataTransfer.setData(COLLECTION_DRAG_TYPE, node._id);
    event.dataTransfer.effectAllowed = "move";
  }
  function accepts(event: DragEvent<HTMLElement>) {
    const current = useLibraryStore.getState();
    return (
      event.dataTransfer.types.includes(COLLECTION_DRAG_TYPE) &&
      drag.current &&
      writable &&
      !searching &&
      drag.current.epoch === current.accountEpoch &&
      drag.current.version === current.layoutVersion &&
      drag.current.path === window.location.pathname
    );
  }
  function over(event: DragEvent<HTMLElement>, target: LibraryNode | null) {
    if (!event.dataTransfer.types.includes(COLLECTION_DRAG_TYPE)) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / rect.height;
    const zone: DropZone =
      !target || (fraction >= 0.25 && fraction <= 0.75)
        ? "inside"
        : fraction < 0.25
          ? "before"
          : "after";
    const placement =
      accepts(event) && drag.current
        ? collectionPlacement(drag.current.node, target, zone, groups, byId)
        : null;
    event.dataTransfer.dropEffect = placement ? "move" : "none";
    if (!placement) {
      setPreview(null);
      cancelHover();
      return;
    }
    const parentName = placement.parent
      ? collectionAncestors(tree.nodes, placement.parent)
          .map((node) => node.name)
          .join(" / ")
      : "Library";
    const label =
      zone === "inside"
        ? `Move into ${parentName}`
        : `Move ${zone} ${target?.name} in ${parentName}`;
    setPreview((previous) =>
      previous?.targetId === (target?._id ?? "root") && previous.zone === zone
        ? previous
        : { ...placement, targetId: target?._id ?? "root", zone, label },
    );
    if (
      target &&
      zone === "inside" &&
      groups.has(target._id) &&
      !expansion.open.has(target._id)
    ) {
      if (hover.current?.id !== target._id) {
        cancelHover();
        hover.current = {
          id: target._id,
          timer: window.setTimeout(() => {
            expansion.toggle(target._id);
            hover.current = null;
          }, 600),
        };
      }
    } else cancelHover();
  }
  function drop(event: DragEvent<HTMLElement>, target: LibraryNode | null) {
    if (!event.dataTransfer.types.includes(COLLECTION_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    const pending = drag.current;
    const value = preview;
    const valid =
      accepts(event) &&
      pending &&
      value &&
      value.targetId === (target?._id ?? "root");
    endDrag();
    if (valid) void savePlacement(pending.node, value, pending.version);
  }
  function folder(node: LibraryNode, label = node.name, searchResult = false) {
    const open = expansion.open.has(node._id);
    const hasChildren = groups.has(node._id);
    return (
      <div
        className="library__tree-row"
        draggable={writable && !searching && !searchResult}
        data-dragging={dragging === node._id || undefined}
        onDragStart={(event) => start(event, node)}
        onDragEnd={endDrag}
        onDragOver={(event) => over(event, node)}
        onDrop={(event) => drop(event, node)}
        onDragLeave={(event) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !event.currentTarget.contains(event.relatedTarget)
          )
            cancelHover();
        }}
      >
        <SchematicCollectionLink
          collectionId={node._id}
          to={collectionPath(node._id)}
          title={label}
          aria-current={selectedId === node._id ? "page" : undefined}
          aria-expanded={hasChildren ? !searchResult && open : undefined}
          aria-controls={hasChildren ? `${id}-${node._id}-children` : undefined}
          className="library__folder-link"
          onClick={(event) => {
            if (
              event.button !== 0 ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            if (searchResult) {
              setSearching(false);
              setClearVersion((value) => value + 1);
            }
            if (selectedId === node._id) {
              event.preventDefault();
              if (hasChildren) {
                if (searchResult) expansion.expand(node._id);
                else expansion.toggle(node._id);
              }
            } else if (hasChildren) expansion.expand(node._id);
            if (!hasChildren) onNavigate();
          }}
          onContextMenu={(event) => openMenu(event, node)}
          onKeyDown={(event) => {
            if (
              event.key === "ContextMenu" ||
              (event.shiftKey && event.key === "F10")
            )
              openMenu(event, node);
            else if (
              event.key === " " &&
              hasChildren &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              !event.shiftKey
            ) {
              event.preventDefault();
              if (!event.repeat) event.currentTarget.click();
            }
          }}
        >
          {hasChildren ? (
            open && !searchResult ? (
              <IconChevronDown
                size={14}
                className="library__tree-indicator"
                aria-hidden="true"
              />
            ) : (
              <IconChevronRight
                size={14}
                className="library__tree-indicator"
                aria-hidden="true"
              />
            )
          ) : (
            <span className="library__tree-indicator" aria-hidden="true" />
          )}
          {selectedId === node._id ? (
            <IconFolderOpen size={16} />
          ) : (
            <IconFolder size={16} />
          )}
          <span>{label}</span>
        </SchematicCollectionLink>
        <ActionIcon
          variant="subtle"
          className="library__folder-menu"
          aria-label={`Actions for ${node.name}`}
          onClick={(event) => openMenu(event, node)}
        >
          <IconDots size={15} />
        </ActionIcon>
      </div>
    );
  }
  function branch(node: LibraryNode) {
    return (
      <li
        key={node._id}
        data-collection-drop={
          preview?.targetId === node._id ? preview.zone : undefined
        }
      >
        {folder(node)}
        {expansion.open.has(node._id) && groups.has(node._id) && (
          <ul
            id={`${id}-${node._id}-children`}
            className="library__tree-children"
          >
            {groups.get(node._id)!.map(branch)}
          </ul>
        )}
      </li>
    );
  }
  const siblings = groups.get(menu?.node?.parent_id ?? null) ?? [];
  const menuIndex = siblings.findIndex((node) => node._id === menu?.node?._id);
  const menuMode = menu?.node?.parent_id
    ? byId.get(menu.node.parent_id)?.child_sort_mode
    : tree.rootSortMode;
  const busyDrag = Boolean(dragging || schematics?.session);
  const orderMode = selectedId
    ? byId.get(selectedId)?.child_sort_mode
    : tree.rootSortMode;
  return (
    <div
      id={id}
      className="library__sidebar-browser"
      inert={!expanded}
      aria-hidden={!expanded}
      onContextMenu={(event) => openMenu(event, null)}
    >
      <Group gap={4} className="library__tree-actions" wrap="nowrap">
        <ActionIcon
          variant="subtle"
          aria-label="Expand all collections"
          title={searching ? "Expand all when search is cleared" : "Expand all"}
          disabled={expansion.allOpen || busyDrag}
          onClick={() => {
            cancelHover();
            expansion.expandAll();
          }}
        >
          <IconArrowsMaximize size={17} />
        </ActionIcon>
        <ActionIcon
          variant="subtle"
          aria-label="Collapse all collections"
          title={
            searching ? "Collapse all when search is cleared" : "Collapse all"
          }
          disabled={expansion.allClosed || busyDrag}
          onClick={() => {
            cancelHover();
            expansion.collapseAll();
          }}
        >
          <IconFold size={17} />
        </ActionIcon>
        <ActionIcon
          variant="subtle"
          aria-label="Reveal current collection"
          title="Reveal current collection"
          disabled={!selectedId || busyDrag}
          onClick={reveal}
        >
          <IconFocus2 size={17} />
        </ActionIcon>
        <Text
          size="xs"
          c="dimmed"
          ml="auto"
          title={
            selectedId
              ? `Subcollection order in ${byId.get(selectedId)?.name ?? "current collection"}`
              : "Root collection order"
          }
        >
          Order: {orderMode === "manual" ? "Manual" : "A–Z"}
        </Text>
      </Group>
      {searching && permissions?.collection?.edit_collection && (
        <Text size="xs" c="dimmed">
          Clear search to reorder.
        </Text>
      )}
      <LibraryFolderSearch
        id={`${id}-search`}
        expanded={expanded}
        nodes={tree.nodes}
        onNavigate={onNavigate}
        onSearchChange={setSearching}
        clearVersion={clearVersion}
        renderFolder={(nodeId, label) => {
          const node = byId.get(nodeId);
          return node ? (
            folder(node, label, true)
          ) : (
            <Link
              className="library__folder-link"
              to={collectionPath(nodeId)}
              onClick={onNavigate}
            >
              {label}
            </Link>
          );
        }}
      >
        <nav
          aria-label="Collection folders"
          className="library__rail-content"
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes(COLLECTION_DRAG_TYPE)) {
              const rect = event.currentTarget.getBoundingClientRect();
              event.currentTarget.scrollTop +=
                event.clientY < rect.top + 35
                  ? -18
                  : event.clientY > rect.bottom - 35
                    ? 18
                    : 0;
            }
          }}
        >
          <Link
            to="/library"
            className="library__folder-link library__root-link"
            aria-current={!selectedId ? "page" : undefined}
            data-collection-drop={
              preview?.targetId === "root" ? "inside" : undefined
            }
            onClick={onNavigate}
            onContextMenu={(event) => openMenu(event, null)}
            onKeyDown={(event) => {
              if (
                event.key === "ContextMenu" ||
                (event.shiftKey && event.key === "F10")
              )
                openMenu(event, null);
            }}
            draggable={false}
            onDragOver={(event) => over(event, null)}
            onDrop={(event) => drop(event, null)}
          >
            <IconFolders size={16} />
            <span>Library</span>
          </Link>
          <ul className="library__tree">
            {(groups.get(null) ?? []).map(branch)}
          </ul>
          {!tree.nodes.length && !tree.isLoading && (
            <Text className="library__hint">No collections yet.</Text>
          )}
        </nav>
      </LibraryFolderSearch>
      {preview && (
        <Text size="xs" role="status" className="library__drag-status">
          {preview.label}
          {preview.zone !== "inside" ? " · Manual order" : ""}
        </Text>
      )}
      <Menu
        opened={Boolean(menu)}
        onChange={(opened) => {
          if (!opened) closeMenu();
        }}
        withinPortal
        width={250}
        position="bottom-start"
        offset={0}
        floatingStrategy="fixed"
        returnFocus={false}
        trapFocus
        zIndex={400}
        classNames={{
          dropdown: "schematic-context-menu library__context-menu",
          item: "schematic-context-menu__item",
        }}
      >
        <Portal>
          <Menu.Target>
            <span
              aria-hidden="true"
              style={{
                position: "fixed",
                left: menu?.x ?? 0,
                top: menu?.y ?? 0,
                width: 0,
                height: 0,
                pointerEvents: "none",
              }}
            />
          </Menu.Target>
        </Portal>
        <Menu.Dropdown ref={menuDropdown}>
          {menu?.node && (
            <>
              <Menu.Item
                component="a"
                href={collectionPath(menu.node._id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in new tab
              </Menu.Item>
              <Menu.Item
                onClick={() => {
                  if (menu.node) void copyLink(menu.node);
                }}
              >
                Copy link
              </Menu.Item>
              <Menu.Divider />
              {permissions?.collection?.edit_collection && (
                <Menu.Item onClick={() => action("edit")}>
                  Edit collection
                </Menu.Item>
              )}
              {permissions?.schematic?.edit_schematic && (
                <Menu.Item onClick={() => action("upload")}>
                  Upload schematic
                </Menu.Item>
              )}
              {permissions?.collection?.edit_collection && (
                <Menu.Item onClick={() => action("manage")}>
                  Manage schematics
                </Menu.Item>
              )}
            </>
          )}
          {permissions?.collection?.add_collection && (
            <Menu.Item
              disabled={tree.isMoving || submitting}
              onClick={() => action("create")}
            >
              {menu?.node ? "New subcollection" : "New collection"}
            </Menu.Item>
          )}
          {permissions?.collection?.edit_collection && (
            <>
              <Menu.Divider />
              {menu?.node && (
                <>
                  <Menu.Item
                    disabled={tree.isMoving || submitting}
                    onClick={() => action("move")}
                  >
                    Move to…
                  </Menu.Item>
                  <Menu.Item
                    disabled={!writable || searching || menuIndex <= 0}
                    onClick={() => step(-1)}
                  >
                    Move up
                  </Menu.Item>
                  <Menu.Item
                    disabled={
                      !writable ||
                      searching ||
                      menuIndex < 0 ||
                      menuIndex === siblings.length - 1
                    }
                    onClick={() => step(1)}
                  >
                    Move down
                  </Menu.Item>
                </>
              )}
              <Menu.Item
                disabled={!writable || menuMode !== "manual"}
                onClick={() => void resetOrder()}
              >
                {menu?.node
                  ? "Sort this level alphabetically"
                  : "Sort root collections alphabetically"}
              </Menu.Item>
            </>
          )}
          {!menu?.node && (
            <>
              <Menu.Divider />
              <Menu.Item
                disabled={expansion.allOpen || busyDrag}
                onClick={expansion.expandAll}
              >
                Expand all
              </Menu.Item>
              <Menu.Item
                disabled={expansion.allClosed || busyDrag}
                onClick={expansion.collapseAll}
              >
                Collapse all
              </Menu.Item>
              <Menu.Item disabled={!selectedId || busyDrag} onClick={reveal}>
                Reveal current collection
              </Menu.Item>
            </>
          )}
          {menu?.node && permissions?.collection?.remove_collection && (
            <>
              <Menu.Divider />
              <Menu.Item
                color="red"
                disabled={
                  tree.isMoving || submitting || groups.has(menu.node._id)
                }
                title={
                  groups.has(menu.node._id)
                    ? "Move or remove child collections first"
                    : undefined
                }
                onClick={() => action("delete")}
              >
                Delete collection
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
