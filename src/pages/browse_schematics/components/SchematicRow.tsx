import {
  memo,
  type MouseEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button, Checkbox, Group, Text } from "@mantine/core";
import {
  IconDownload,
  IconLink,
  IconEdit,
  IconTrash,
  IconCube,
} from "@tabler/icons-react";
import { Blurhash } from "react-blurhash";
import { Link } from "react-router-dom";
import ActionConfirmModal from "../../../components/actionConfirmModal/ActionConfirmModal";
import SchematicImage from "../../../components/schematicImage/SchematicImage";
import type { Schematic } from "../../../store/schematic_store";
import { selectActiveUser, useUserStore } from "../../../store/user_store";
import {
  copySchematicStringAction,
  deleteSchematicAction,
  downloadSchematicAction,
  removeSchematicFromCollectionAction,
} from "./methods/schematic-card-methods";
import { useHoldSelection } from "./useHoldSelection";
import type { SchematicDrag } from "../../library/schematicDragContext";
import "./schematic-row.scss";
import { copySchematicLink } from "../../../lib/schematicLinks";
import SchematicFavoriteButton from "./SchematicFavoriteButton";
import { useSchematicPersonalStore } from "../../../store/schematic_personal_store";

type SchematicPermissionKey =
  | "get_schematic"
  | "edit_schematic"
  | "download_schematic"
  | "remove_schematic";

type PermissionShape = {
  permissions?: {
    schematic?: Partial<Record<SchematicPermissionKey, boolean>>;
  };
};

type SchematicRowProps = {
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
  selectionDrag?: SchematicDrag;
  onAddToCollection?: (schematic: Schematic) => void;
};

function hasSchematicPermission(
  activeUser: unknown,
  permission: SchematicPermissionKey,
): boolean {
  if (!activeUser || typeof activeUser !== "object") {
    return false;
  }

  const permissions = (activeUser as PermissionShape).permissions;
  return Boolean(permissions?.schematic?.[permission]);
}

function SchematicRow({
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
  selectionDrag,
  onAddToCollection,
}: SchematicRowProps) {
  const personalLocked = useSchematicPersonalStore((state) => state.pending.has(schematic._id) || state.uncertain.has(schematic._id));
  const actionsDisabled = externalActionsDisabled || personalLocked;
  const activeUser = useUserStore(selectActiveUser);
  const [copied, setCopied] = useState(false);
  const [loadedImage, setLoadedImage] = useState<string | null>(null);
  const isImageLoaded = Boolean(
    schematic.image?.url && loadedImage === schematic.image.url,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMode, setConfirmMode] = useState<"delete" | "remove">("delete");
  const [isBusy, setIsBusy] = useState(false);

  const blurHash = schematic.blur_hash?.hash?.trim() ?? "";
  const hasBlurHash = blurHash.length > 0;
  const blurWidth = schematic.blur_hash?.width ?? 32;
  const blurHeight = schematic.blur_hash?.height ?? 32;

  const canGetSchematic = hasSchematicPermission(activeUser, "get_schematic");
  const canEditSchematic = hasSchematicPermission(activeUser, "edit_schematic");
  const canDownloadSchematic = hasSchematicPermission(
    activeUser,
    "download_schematic",
  );
  const canRemoveSchematic = hasSchematicPermission(
    activeUser,
    "remove_schematic",
  );
  const isDeleteMode = confirmMode === "delete";

  const copy = useRef({
    generation: 0,
    controller: null as AbortController | null,
    timer: null as number | null,
  });
  const mounted = useRef(false);
  const [feedbackScope, setFeedbackScope] = useState(interactionScope);
  if (feedbackScope !== interactionScope) {
    setFeedbackScope(interactionScope);
    setCopied(false);
    setConfirmOpen(false);
  }
  useLayoutEffect(() => {
    const state = copy.current;
    mounted.current = true;
    state.generation++;
    state.controller?.abort();
    if (state.timer !== null) window.clearTimeout(state.timer);
    return () => {
      mounted.current = false;
      state.generation++;
      state.controller?.abort();
      if (state.timer !== null) window.clearTimeout(state.timer);
    };
  }, [interactionScope]);
  const hold = useHoldSelection(
    () => onSelect?.(schematic),
    actionsDisabled || isBusy,
    interactionScope,
  );

  function openConfirm(mode: "delete" | "remove") {
    if (actionsDisabled || isBusy) return;
    setConfirmMode(mode);
    setConfirmOpen(true);
  }

  async function handleDownload() {
    if (actionsDisabled || isBusy) return;
    setIsBusy(true);
    try {
      await downloadSchematicAction({
        schematicId: schematic._id,
        schematicName: schematic.name,
        originalFileName: schematic.original_file_name,
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function handleGetSchematic() {
    if (actionsDisabled || isBusy) return;
    setIsBusy(true);
    copy.current.controller?.abort();
    const generation = ++copy.current.generation;
    const controller = new AbortController();
    copy.current.controller = controller;
    const isCurrent = () =>
      mounted.current && copy.current.generation === generation;
    try {
      const copiedSchematic = await copySchematicStringAction(schematic._id, {
        signal: controller.signal,
        isCurrent,
      });
      if (copiedSchematic && isCurrent()) {
        setCopied(true);
        copy.current.timer = window.setTimeout(() => {
          if (isCurrent()) setCopied(false);
        }, 900);
      }
    } finally {
      if (mounted.current) setIsBusy(false);
    }
  }

  function handleRowClick(event: MouseEvent<HTMLButtonElement>) {
    if (hold.consumeClick(event.detail) || actionsDisabled || isBusy) return;
    if (selectionMode) onSelect?.(schematic, true);
    else if (canGetSchematic) void handleGetSchematic();
    else onSelect?.(schematic);
  }

  async function handleDeleteSchematic() {
    if (actionsDisabled || isBusy) return;
    setIsBusy(true);
    try {
      const deleted = await deleteSchematicAction(schematic._id);
      if (deleted) {
        await onRemoved?.(schematic._id);
        setConfirmOpen(false);
      }
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRemoveFromCollection() {
    if (!collectionId || actionsDisabled || isBusy) {
      return;
    }

    setIsBusy(true);
    try {
      const removedFromCollection = await removeSchematicFromCollectionAction(
        schematic._id,
        collectionId,
      );
      if (removedFromCollection) {
        await onRemoved?.(schematic._id);
        setConfirmOpen(false);
      }
    } finally {
      setIsBusy(false);
    }
  }

  function handleConfirmAction() {
    if (confirmMode === "delete") {
      void handleDeleteSchematic();
      return;
    }

    void handleRemoveFromCollection();
  }

  return (
    <>
      <ActionConfirmModal
        opened={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirmAction}
        title={isDeleteMode ? "Delete Schematic" : "Remove From Collection"}
        description={
          isDeleteMode
            ? "This will permanently delete the schematic. This action cannot be undone."
            : "This will only remove the schematic from the current collection."
        }
        confirmLabel={isDeleteMode ? "Delete" : "Remove"}
        isLoading={isBusy}
      />
      <div
        className={`schematic-row schematic-row--clickable${selected ? " schematic-row--selected" : ""}`}
      >
        <button
          type="button"
          className="schematic-row__primary"
          data-schematic-id={schematic._id}
          aria-label={`${selectionMode ? (selected ? "Unselect" : "Select") : canGetSchematic ? "Copy" : "Select"} ${schematic.name}`}
          aria-pressed={selectionMode ? selected : undefined}
          aria-disabled={actionsDisabled || isBusy}
          aria-description={copied ? "Copied!" : undefined}
          onClick={handleRowClick}
          draggable={Boolean(selectionDrag) && !actionsDisabled && !isBusy}
          onDragStart={(event) => {
            hold.cancel();
            copy.current.generation++;
            copy.current.controller?.abort();
            if (copy.current.timer !== null) window.clearTimeout(copy.current.timer);
            setCopied(false);
            if (actionsDisabled || isBusy || !selectionDrag) event.preventDefault();
            else selectionDrag.start(event, collectionId);
          }}
          onDragEnd={() => {
            hold.cancel();
            selectionDrag?.end();
          }}
          {...hold.handlers}
          onContextMenu={(event) => {
            if (hold.isTouchPress()) event.preventDefault();
          }}
        />
        <div className="schematic-row__image-wrap">
          {!isImageLoaded && hasBlurHash && (
            <div className="schematic-row__blurhash" aria-hidden="true">
              <Blurhash
                hash={blurHash}
                width={blurWidth}
                height={blurHeight}
                resolutionX={16}
                resolutionY={16}
                punch={1}
              />
            </div>
          )}
          {schematic.image?.url ? (
            <SchematicImage
              schematicId={schematic._id}
              imageUrl={schematic.image.url}
              alt={`${schematic.name} preview`}
              className="schematic-row__image"
              onLoad={() => setLoadedImage(schematic.image?.url ?? null)}
              onError={() => setLoadedImage(null)}
              loading="lazy"
            />
          ) : (
            <div className="schematic-row__image-placeholder">
              <IconCube size={20} />
            </div>
          )}
        </div>

        <Text className="schematic-row__title">{schematic.name}</Text>

        <Group gap={6} className="schematic-row__actions" wrap="nowrap">
          <SchematicFavoriteButton schematic={schematic} className="schematic-row__favorite-button schematic-row__button schematic-row__button--muted"
            disabled={actionsDisabled || isBusy || selectionMode || confirmOpen} />
          {Boolean((activeUser?.permissions as { collection?: { edit_collection?: boolean } } | undefined)?.collection?.edit_collection) && onAddToCollection && (
            <Button variant="subtle" size="xs" disabled={actionsDisabled || isBusy}
              className="schematic-row__button schematic-row__button--muted"
              onClick={() => onAddToCollection(schematic)}>Add to collection</Button>
          )}

          {onOpenDemo && (
            <Button
              type="button"
              radius="xs"
              variant="subtle"
              size="xs"
              className="schematic-row__button schematic-row__button--muted schematic-row__demo-button"
              onClick={(event) => {
                event.stopPropagation();
                onOpenDemo(schematic._id, schematic.name);
              }}
              aria-label="Open 3D demo"
              title="3D preview"
            >
              <IconCube size={16} />
            </Button>
          )}

          <Button
            type="button"
            radius="xs"
            variant="subtle"
            size="xs"
            className="schematic-row__button schematic-row__button--muted"
            disabled={actionsDisabled || isBusy}
            aria-label="Copy schematic link"
            title="Copy link"
            onClick={(event) => {
              event.stopPropagation();
              void copySchematicLink(schematic._id);
            }}
          >
            <IconLink size={16} />
          </Button>
          {canEditSchematic &&
            (onEdit ? (
              <Button
                radius="xs"
                variant="subtle"
                size="xs"
                aria-label="Edit schematic"
                onClick={(event) => {
                  event.stopPropagation();
                  if (!actionsDisabled && !isBusy) onEdit(schematic);
                }}
                disabled={actionsDisabled || isBusy}
                className="schematic-row__button schematic-row__button--muted"
              >
                <IconEdit size={14} />
              </Button>
            ) : (
              <Button
                radius="xs"
                variant="subtle"
                size="xs"
                component={Link}
                to={`/edit-schematic/${schematic._id}`}
                aria-label="Edit schematic"
                onClick={(event) => {
                  event.stopPropagation();
                }}
                disabled={actionsDisabled || isBusy}
                className="schematic-row__button schematic-row__button--muted"
              >
                <IconEdit size={14} />
              </Button>
            ))}

          {canDownloadSchematic && (
            <Button
              radius="xs"
              variant="subtle"
              size="xs"
              onClick={(event) => {
                event.stopPropagation();
                void handleDownload();
              }}
              loading={isBusy}
              disabled={actionsDisabled || isBusy}
              className="schematic-row__button schematic-row__button--muted"
            >
              <IconDownload size={14} />
            </Button>
          )}

          {canRemoveSchematic && (
            <Button
              radius="xs"
              variant="subtle"
              size="xs"
              onClick={(event) => {
                event.stopPropagation();
                openConfirm("delete");
              }}
              disabled={actionsDisabled || isBusy}
              className="schematic-row__button schematic-row__button--danger"
            >
              <IconTrash size={14} />
            </Button>
          )}

          {collectionId && canRemoveSchematic && (
            <Button
              radius="xs"
              variant="subtle"
              size="xs"
              leftSection={<IconTrash size={14} />}
              onClick={(event) => {
                event.stopPropagation();
                openConfirm("remove");
              }}
              disabled={actionsDisabled || isBusy}
              className="schematic-row__button schematic-row__button--danger"
            >
              Remove from collection
            </Button>
          )}
          {onSelect && (
            <Checkbox
              className="schematic-row__checkbox"
              checked={selected}
              disabled={actionsDisabled || isBusy}
              onChange={() => onSelect(schematic, true)}
              aria-label={`${selected ? "Unselect" : "Select"} ${schematic.name}`}
            />
          )}
        </Group>
      </div>
    </>
  );
}

export default memo(SchematicRow);
