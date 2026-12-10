import {
  memo,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { Card, Menu, Portal, Text } from "@mantine/core";
import {
  IconDots,
  IconLink,
  IconCheck,
  IconCube,
  IconDownload,
  IconEdit,
  IconTrash,
  IconFolderMinus,
  IconFolderPlus,
} from "@tabler/icons-react";
import { Blurhash } from "react-blurhash";
import { useNavigate } from "react-router-dom";
import ActionConfirmModal from "../../../components/actionConfirmModal/ActionConfirmModal";
import SchematicImage from "../../../components/schematicImage/SchematicImage";
import type { Schematic } from "../../../store/schematic_store";
import { selectActiveUser, useUserStore } from "../../../store/user_store";
import { popupMessage } from "../../../lib/popupMessage";
import {
  refreshSchematicWorkspace,
  runSchematicBulkAction,
} from "../../../lib/schematicBulkActions";
import {
  libraryAccountKey,
  useLibraryStore,
} from "../../../store/library_store";
import { copySchematicLink } from "../../../lib/schematicLinks";
import SchematicCopySuccessIndicator from "./SchematicCopySuccessIndicator";
import { useHoldSelection } from "./useHoldSelection";
import type { SchematicDrag } from "../../library/schematicDragContext";
import {
  copySchematicStringAction,
  downloadSchematicAction,
} from "./methods/schematic-card-methods";
import "./schematic-card.scss";
import SchematicFavoriteButton from "./SchematicFavoriteButton";
import { useSchematicPersonalStore } from "../../../store/schematic_personal_store";

type SchematicCardProps = {
  schematic: Schematic;
  onRemoved?: (schematicId: string) => void | Promise<unknown>;
  collectionId?: string;
  onOpenDemo?: (schematicId: string, schematicName: string) => void;
  onEdit?: (schematic: Schematic) => void;
  selectionMode?: boolean;
  selected?: boolean;
  onSelect?: (schematic: Schematic, toggle?: boolean) => void;
  actionsDisabled?: boolean;
  interactionScope?: string;
  onUncertain?: () => void;
  selectionDrag?: SchematicDrag;
  onAddToCollection?: (schematic: Schematic) => void;
};

function SchematicCard({
  schematic,
  onRemoved,
  collectionId,
  onOpenDemo,
  onEdit,
  selectionMode = false,
  selected = false,
  onSelect,
  actionsDisabled: externalActionsDisabled = false,
  interactionScope = "",
  onUncertain,
  selectionDrag,
  onAddToCollection,
}: SchematicCardProps) {
  const personalLocked = useSchematicPersonalStore((state) => state.pending.has(schematic._id) || state.uncertain.has(schematic._id));
  const personalSupported = useSchematicPersonalStore((state) => state.capability === "supported");
  const actionsDisabled = externalActionsDisabled || personalLocked;
  const activeUser = useUserStore(selectActiveUser);
  const navigate = useNavigate();
  const permissions = activeUser?.permissions as
    | {
        schematic?: Record<string, boolean>;
        collection?: Record<string, boolean>;
      }
    | undefined;
  const canCopy = Boolean(permissions?.schematic?.get_schematic);
  const canEdit = Boolean(permissions?.schematic?.edit_schematic);
  const canDownload = Boolean(permissions?.schematic?.download_schematic);
  const canDelete = Boolean(permissions?.schematic?.remove_schematic);
  const canRemove = Boolean(
    collectionId && permissions?.collection?.edit_collection,
  );
  const [copied, setCopied] = useState(false);
  const [loadedImage, setLoadedImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "remove" | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuReturnTarget = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const copy = useRef({
    generation: 0,
    controller: null as AbortController | null,
    timer: null as number | null,
  });
  const mounted = useRef(false);
  const actionPending = useRef(false);
  const imageUrl = schematic.image?.url ?? null;
  const blurHash = schematic.blur_hash?.hash?.trim() ?? "";
  const isImageLoaded = Boolean(imageUrl && loadedImage === imageUrl);
  const copyScope = `${interactionScope}:${selectionMode}`;
  const [lastCopyScope, setLastCopyScope] = useState(copyScope);
  if (lastCopyScope !== copyScope) {
    setLastCopyScope(copyScope);
    setCopied(false);
    setMenu(null);
    setConfirm(null);
  }

  const invalidateCopy = useCallback(() => {
    copy.current.generation++;
    copy.current.controller?.abort();
    if (copy.current.timer !== null) window.clearTimeout(copy.current.timer);
    copy.current.timer = null;
  }, []);
  function cancelCopy() {
    invalidateCopy();
    setCopied(false);
  }
  const hold = useHoldSelection(
    () => onSelect?.(schematic),
    actionsDisabled || busy,
    copyScope,
  );
  useLayoutEffect(() => {
    mounted.current = true;
    invalidateCopy();
    return () => {
      mounted.current = false;
      invalidateCopy();
    };
  }, [copyScope, invalidateCopy]);
  function openMenu(x?: number, y?: number, target = primary.current) {
    if (actionsDisabled || busy) return;
    hold.cancel();
    menuReturnTarget.current = target;
    const bounds = target?.getBoundingClientRect();
    setMenu({ x: x ?? bounds?.left ?? 0, y: y ?? bounds?.bottom ?? 0 });
  }
  function closeMenu() {
    setMenu(null);
    menuReturnTarget.current?.focus({ preventScroll: true });
  }
  async function handleCopy() {
    if (!canCopy || actionsDisabled || busy) return;
    cancelCopy();
    const generation = copy.current.generation;
    const controller = new AbortController();
    copy.current.controller = controller;
    const isCurrent = () =>
      mounted.current && generation === copy.current.generation;
    const success = await copySchematicStringAction(schematic._id, {
      signal: controller.signal,
      isCurrent,
    });
    if (success && isCurrent() && !selectionMode) {
      setCopied(true);
      copy.current.timer = window.setTimeout(() => {
        if (isCurrent()) setCopied(false);
      }, 900);
    }
  }
  function handlePrimaryClick(event: MouseEvent<HTMLButtonElement>) {
    if (hold.consumeClick(event.detail)) return;
    if (actionsDisabled || busy) return;
    if (selectionMode) onSelect?.(schematic, true);
    else if (canCopy) void handleCopy();
    else openMenu();
  }
  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      event.preventDefault();
      event.stopPropagation();
      openMenu(undefined, undefined, event.currentTarget);
    }
  }
  function requestConfirm(mode: "delete" | "remove") {
    cancelCopy();
    setConfirmError(null);
    setConfirm(mode);
  }
  async function handleConfirm() {
    if (!confirm || actionPending.current || actionsDisabled) return;
    actionPending.current = true;
    setBusy(true);
    const actionGeneration = copy.current.generation;
    const account = libraryAccountKey();
    const epoch = useLibraryStore.getState().accountEpoch;
    const list = card.current?.closest<HTMLElement>("[data-schematic-list]");
    const buttons = [
      ...(list?.querySelectorAll<HTMLButtonElement>(
        ".schematic-card__primary",
      ) ?? []),
    ];
    const index = buttons.indexOf(primary.current!);
    const nextId = buttons[index + 1]?.dataset.schematicId,
      previousId = buttons[index - 1]?.dataset.schematicId;
    const actionPath = window.location.pathname;
    const restoreFocus = () => requestAnimationFrame(() => {
      if (!list?.isConnected || window.location.pathname !== actionPath || account !== libraryAccountKey() || epoch !== useLibraryStore.getState().accountEpoch) return;
      const candidates = [...list.querySelectorAll<HTMLButtonElement>(".schematic-card__primary")];
      (candidates.find((button) => button.dataset.schematicId === nextId) ??
        candidates.find((button) => button.dataset.schematicId === previousId) ?? list).focus({ preventScroll: true });
    });
    try {
      const result = await runSchematicBulkAction({
        action: confirm,
        ids: [schematic._id],
        scope: interactionScope,
        generation: 0,
        sourceCollectionId: collectionId,
      });
      if (!mounted.current || actionGeneration !== copy.current.generation) {
        if (
          account === libraryAccountKey() &&
          epoch === useLibraryStore.getState().accountEpoch &&
          result.outcome !== "rejected"
        ) {
          await refreshSchematicWorkspace(account);
          if (result.outcome === "committed") restoreFocus();
        }
        return;
      }
      if (result.outcome === "unknown") {
        setConfirm(null);
        onUncertain?.();
        popupMessage(result.message, "error");
      } else if (
        result.outcome === "committed" ||
        result.failed.some(
          (item) => item.id === schematic._id && item.code === "UNAVAILABLE",
        )
      ) {
        setConfirm(null);
        popupMessage(
          result.warnings.length
            ? `${result.message} Image cleanup needs attention.`
            : result.message,
          result.outcome === "committed"
            ? result.warnings.length
              ? "warning"
              : "success"
            : "error",
        );
        await onRemoved?.(schematic._id);
        restoreFocus();
      } else setConfirmError(result.message);
    } finally {
      actionPending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function handleDownload() {
    if (actionsDisabled || busy || actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    try {
      await downloadSchematicAction({
        schematicId: schematic._id,
        schematicName: schematic.name,
        originalFileName: schematic.original_file_name,
      });
    } finally {
      actionPending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <>
      <ActionConfirmModal
        opened={Boolean(confirm)}
        onClose={() => {
          if (!busy) setConfirm(null);
        }}
        onConfirm={() => void handleConfirm()}
        title={
          confirm === "delete" ? "Delete schematic" : "Remove from collection"
        }
        description={
          confirm === "delete"
            ? "This permanently deletes the schematic from the library and every collection. This action cannot be undone."
            : "This only removes the schematic from the current collection. The file is kept."
        }
        confirmLabel={confirm === "delete" ? "Delete" : "Remove"}
        isLoading={busy}
        error={confirmError}
      />
      <Card
        ref={card}
        className={`schematic-card schematic-card--clickable${selected && selectionMode ? " schematic-card--selected" : ""}`}
        radius="sm"
        p="md"
      >
        <button
          type="button"
          ref={primary}
          className="schematic-card__primary"
          data-schematic-id={schematic._id}
          aria-label={`${selectionMode ? (selected ? "Unselect" : "Select") : canCopy ? "Copy" : "Actions for"} ${schematic.name}`}
          aria-describedby={titleId}
          aria-pressed={selectionMode ? selected : undefined}
          aria-haspopup="menu"
          aria-expanded={Boolean(menu)}
          aria-disabled={actionsDisabled || busy}
          onClick={handlePrimaryClick}
          onKeyDown={handleKeyDown}
          draggable={Boolean(selectionDrag) && !actionsDisabled && !busy}
          onDragStart={(event) => {
            hold.cancel();
            cancelCopy();
            if (actionsDisabled || busy || !selectionDrag) event.preventDefault();
            else selectionDrag.start(event, collectionId);
          }}
          onDragEnd={() => {
            hold.cancel();
            selectionDrag?.end();
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            if (hold.isTouchPress()) return;
            openMenu(event.clientX, event.clientY);
          }}
          {...hold.handlers}
        />
        <SchematicCopySuccessIndicator
          visible={selectionMode ? selected : copied}
          persistent={selectionMode}
        />
        <Text id={titleId} className="schematic-card__title">
          {schematic.name}
        </Text>
        <div className="schematic-card__image-wrap">
          {blurHash && (
            <div
              className={`schematic-card__blurhash${isImageLoaded ? " schematic-card__blurhash--hidden" : ""}`}
              aria-hidden="true"
            >
              <Blurhash
                hash={blurHash}
                width={schematic.blur_hash?.width ?? 32}
                height={schematic.blur_hash?.height ?? 32}
                resolutionX={32}
                resolutionY={32}
                punch={1}
              />
            </div>
          )}
          {imageUrl ? (
            <SchematicImage
              schematicId={schematic._id}
              imageUrl={imageUrl}
              alt={`${schematic.name} preview`}
              className={`schematic-card__image${isImageLoaded ? " schematic-card__image--loaded" : ""}`}
              onLoad={() => setLoadedImage(imageUrl)}
              onError={() => setLoadedImage(null)}
              loading="lazy"
            />
          ) : (
            <div className="schematic-card__image-placeholder">
              No preview image
            </div>
          )}
        </div>
        <button
          ref={menuTrigger}
          type="button"
          className="schematic-card__menu-button"
          data-has-preview={Boolean(onOpenDemo)}
          data-has-favorite={personalSupported}
          aria-label={`Actions for ${schematic.name}`}
          aria-haspopup="menu"
          aria-expanded={Boolean(menu)}
          disabled={actionsDisabled || busy}
          onClick={() => openMenu(undefined, undefined, menuTrigger.current)}
          onKeyDown={handleKeyDown}
        >
          <IconDots size={18} />
        </button>
        <SchematicFavoriteButton schematic={schematic} className="schematic-card__favorite-button"
          hasPreview={Boolean(onOpenDemo)} disabled={actionsDisabled || busy || selectionMode || Boolean(confirm)} />
        {onOpenDemo && (
          <button
            type="button"
            className="schematic-card__demo-button"
            onClick={() => onOpenDemo(schematic._id, schematic.name)}
            aria-label={`Open 3D preview for ${schematic.name}`}
            title="Open 3D preview"
          >
            <IconCube size={18} />
          </button>
        )}
      </Card>
      <Menu
        opened={Boolean(menu)}
        onChange={(opened) => {
          if (!opened) closeMenu();
        }}
        withinPortal
        width={260}
        classNames={{
          dropdown: "schematic-context-menu",
          item: "schematic-context-menu__item",
        }}
        position="bottom-start"
        floatingStrategy="fixed"
        offset={0}
        middlewares={{ flip: true, shift: true }}
        returnFocus={false}
        trapFocus
        zIndex={400}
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
        <Menu.Dropdown
          onClick={(event) => event.stopPropagation()}
        >
          <Menu.Item
            leftSection={<IconCheck size={16} />}
            disabled={actionsDisabled || busy}
            onClick={() => onSelect?.(schematic)}
          >
            Select
          </Menu.Item>
          {permissions?.collection?.edit_collection && onAddToCollection && (
            <Menu.Item leftSection={<IconFolderPlus size={16} />} disabled={actionsDisabled || busy} onClick={() => onAddToCollection(schematic)}>
              Add to collection
            </Menu.Item>
          )}
          <Menu.Item
            leftSection={<IconLink size={16} />}
            disabled={actionsDisabled || busy}
            onClick={() => void copySchematicLink(schematic._id)}
          >
            Copy link
          </Menu.Item>
          {canEdit && (
            <Menu.Item
              leftSection={<IconEdit size={16} />}
              disabled={actionsDisabled || busy}
              onClick={() =>
                onEdit
                  ? onEdit(schematic)
                  : navigate(`/edit-schematic/${schematic._id}`)
              }
            >
              Edit
            </Menu.Item>
          )}
          {canDownload && (
            <Menu.Item
              leftSection={<IconDownload size={16} />}
              disabled={actionsDisabled || busy}
              onClick={() => void handleDownload()}
            >
              Download
            </Menu.Item>
          )}
          {canRemove && (
            <Menu.Item
              leftSection={<IconFolderMinus size={16} />}
              disabled={actionsDisabled || busy}
              onClick={() => requestConfirm("remove")}
            >
              Remove from collection
            </Menu.Item>
          )}
          {canDelete && (
            <Menu.Item
              color="red"
              leftSection={<IconTrash size={16} />}
              disabled={actionsDisabled || busy}
              onClick={() => requestConfirm("delete")}
            >
              Delete
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    </>
  );
}

export default memo(SchematicCard);
