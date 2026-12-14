import Modal from "../../../../components/animatedModal/AnimatedModal";
import { useEffect, useRef, useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Group,
  HoverCard,
  Loader,
  Pagination,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import SchematicImage from "../../../../components/schematicImage/SchematicImage";
import { popupMessage } from "../../../../lib/popupMessage";
import { useCollectionsStore } from "../../../../store/collections_store";
import { useDebouncedValue } from "@mantine/hooks";
import type { PickerSchematic } from "../../../../store/collections_store";
import {
  emptyMembershipDraft, rememberMembership, isDraftMember, toggleMembership,
  discardUnavailableAdditions, MAX_MEMBERSHIP_CHANGES,
} from "./membershipDraft";
import "./manage-schematics-modal.scss";

type ManageSchematicsModalProps = {
  opened: boolean;
  onClose: () => void;
  collectionId: string;
  collectionName: string;
  onSaved?: () => Promise<boolean>;
};

function MembershipCheckboxIcon({ className }: { className: string }) {
  return (
    <svg
      className={`${className} manage-schematics-modal__selection-icon`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path className="manage-schematics-modal__check" d="m5 12 4 4 10-10" fill="none" />
      <path className="manage-schematics-modal__remove" d="m6 6 12 12M18 6 6 18" fill="none" />
    </svg>
  );
}

function ManageSchematicsModal({ opened, onClose, collectionId, collectionName, onSaved }: ManageSchematicsModalProps) {
  const isSubmitting = useCollectionsStore((state) => state.isSubmitting);
  return (
    <Modal
      opened={opened}
      onClose={() => { if (!isSubmitting) onClose(); }}
      centered
      size="xl"
      radius="sm"
      title={<Title order={3} className="manage-schematics-modal__title">Manage - {collectionName}</Title>}
      classNames={{
        content: "manage-schematics-modal__content",
        header: "manage-schematics-modal__header",
        body: "manage-schematics-modal__body",
      }}
      closeButtonProps={{ disabled: isSubmitting }}
    >
      {opened && <MembershipPickerSession key={collectionId} collectionId={collectionId} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

// Mount a fresh draft on open/collection change, without resetting it on page
// changes or parent rerenders. The Modal itself retains its close animation.
function MembershipPickerSession({ collectionId, onClose, onSaved }: Omit<ManageSchematicsModalProps, "opened" | "collectionName">) {
  const fetchSchematicsForSelection = useCollectionsStore((state) => state.fetchSchematicsForSelection);
  const updateCollectionMembership = useCollectionsStore((state) => state.updateCollectionMembership);
  const isSubmitting = useCollectionsStore((state) => state.isSubmitting);
  const [schematics, setSchematics] = useState<PickerSchematic[]>([]);
  const [draft, setDraft] = useState(emptyMembershipDraft);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [draftSearch, setDraftSearch] = useState("");
  const [searchTerm] = useDebouncedValue(draftSearch.trim(), 350);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const active = useRef(true);
  const pendingSave = useRef(false);
  const pageSize = 100;
  const queryKey = JSON.stringify([page, searchTerm, loadAttempt]);
  const isLoading = loadedQuery !== queryKey || draftSearch.trim() !== searchTerm;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const pendingCount = draft.added.size + draft.removed.size;

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchSchematicsForSelection({ collectionId, page, pageSize, search: searchTerm, signal: controller.signal }).then((response) => {
      if (controller.signal.aborted) return;
      if (!response) {
        setLoadError("Failed to load schematics. Retry or reload this page.");
        setSchematics([]);
      } else {
        setLoadError(null);
        setSchematics(response.schematics);
        setTotalCount(response.totalCount);
        setDraft((previous) => rememberMembership(previous, response.schematics));
      }
      setLoadedQuery(queryKey);
    });
    return () => controller.abort();
  }, [collectionId, page, searchTerm, queryKey, fetchSchematicsForSelection]);

  function toggleSchematicSelection(id: string) {
    if (isSubmitting || isLoading) return;
    setDraft((previous) => toggleMembership(previous, id) ?? previous);
    setSaveNotice(null);
  }

  async function handleSubmit() {
    if (pendingSave.current || isSubmitting || isLoading || loadError || !pendingCount) return;
    pendingSave.current = true;
    const result = await updateCollectionMembership({
      collectionId,
      addedSchematicIds: [...draft.added],
      removedSchematicIds: [...draft.removed],
      skipRefresh: Boolean(onSaved),
    });
    if (!active.current) return;
    if (!result.success) {
      pendingSave.current = false;
      const unavailable = (result.invalidAddedSchematicIds || []).filter((id) => draft.added.has(id));
      if (unavailable.length) {
        setDraft((previous) => discardUnavailableAdditions(previous, unavailable));
        const ids = new Set(unavailable);
        setSchematics((previous) => previous.filter((item) => !ids.has(item._id)));
      }
      setSaveNotice(result.message);
      return;
    }
    const refreshed = onSaved ? await onSaved().catch(() => false) : !result.refreshWarning;
    pendingSave.current = false;
    if (!active.current) return;
    onClose();
    popupMessage(refreshed ? result.message : "Saved; reload to refresh the library.", !refreshed ? "warning" : "success");
  }

  return (
    <>
      <div className="manage-schematics-modal__filters">
        <div className="manage-schematics-modal__search-row">
          <TextInput
            value={draftSearch}
            onChange={(event) => { setDraftSearch(event.currentTarget.value); setPage(1); }}
            disabled={isSubmitting}
            placeholder="Search schematics"
            radius="sm"
            leftSection={<IconSearch size={16} />}
            className="manage-schematics-modal__search-field"
            classNames={{
              input: "manage-schematics-modal__search-input",
            }}
          />

          <Group gap="xs" wrap="nowrap">
            <ActionIcon
              radius="sm"
              variant="subtle"
              aria-label="Previous page"
              disabled={page <= 1 || isLoading || isSubmitting}
              onClick={() => setPage(page - 1)}
              className="manage-schematics-modal__page-control"
            >
              {"<"}
            </ActionIcon>
            <ActionIcon
              radius="sm"
              variant="subtle"
              aria-label="Next page"
              disabled={page >= totalPages || isLoading || isSubmitting}
              onClick={() => setPage(page + 1)}
              className="manage-schematics-modal__page-control"
            >
              {">"}
            </ActionIcon>
          </Group>
        </div>
      </div>

      <div className="manage-schematics-modal__body-content">
        {loadError && !isLoading && (
          <Group>
            <Text className="manage-schematics-modal__error-text">{loadError}</Text>
            <Button onClick={() => setLoadAttempt((value) => value + 1)} disabled={isSubmitting}>Retry</Button>
          </Group>
        )}
        {saveNotice && <Text className="manage-schematics-modal__error-text">{saveNotice}</Text>}
        {pendingCount >= MAX_MEMBERSHIP_CHANGES && <Text size="sm">500 changes pending. Save or undo changes before selecting more.</Text>}

        {isLoading ? (
          <Group
            className="manage-schematics-modal__loading-wrap"
            justify="center"
          >
            <Loader size="sm" />
          </Group>
        ) : schematics.length > 0 ? (
          <Stack gap="xs" className="manage-schematics-modal__list">
            {schematics.map((schematic) => {
              const isSelected = isDraftMember(draft, schematic._id);
              return (
                <div
                  key={schematic._id}
                  role="group"
                  aria-disabled={isSubmitting}
                  className={`manage-schematics-modal__item${isSelected ? " manage-schematics-modal__item--selected" : ""}`}
                  onClick={() => toggleSchematicSelection(schematic._id)}
                >
                  <Checkbox
                    icon={MembershipCheckboxIcon}
                    checked={isSelected}
                    disabled={isSubmitting}
                    aria-label={`Include ${schematic.name} in collection`}
                    onChange={() => toggleSchematicSelection(schematic._id)}
                    onClick={(event) => event.stopPropagation()}
                    radius="sm"
                    className="manage-schematics-modal__checkbox"
                  />
                  <HoverCard openDelay={120} closeDelay={80} shadow="md">
                    <HoverCard.Target>
                      <div className="manage-schematics-modal__thumb-wrap">
                        {schematic.image?.url ? (
                          <SchematicImage
                            schematicId={schematic._id}
                            imageUrl={schematic.image.url}
                            alt={`${schematic.name} preview`}
                            className="manage-schematics-modal__thumb"
                            loading="lazy"
                          />
                        ) : (
                          <div className="manage-schematics-modal__thumb-placeholder">
                            No image
                          </div>
                        )}
                      </div>
                    </HoverCard.Target>

                    <HoverCard.Dropdown className="manage-schematics-modal__hover-preview">
                      {schematic.image?.url ? (
                        <SchematicImage
                          schematicId={schematic._id}
                          imageUrl={schematic.image.url}
                          alt={`${schematic.name} enlarged preview`}
                          className="manage-schematics-modal__hover-image"
                          loading="lazy"
                        />
                      ) : (
                        <Text className="manage-schematics-modal__hover-empty">
                          No preview image
                        </Text>
                      )}
                    </HoverCard.Dropdown>
                  </HoverCard>

                  <div className="manage-schematics-modal__item-body">
                    <Text className="manage-schematics-modal__item-title">
                      {schematic.name}
                    </Text>
                    <Group gap={6} className="manage-schematics-modal__tags">
                      {schematic.tags.map((tag) => (
                        <Badge
                          key={`${schematic._id}-${tag}`}
                          size="xs"
                          radius="sm"
                          variant="light"
                          className="manage-schematics-modal__tag"
                        >
                          {tag}
                        </Badge>
                      ))}
                    </Group>
                  </div>
                </div>
              );
            })}
          </Stack>
        ) : (
          <Group
            className="manage-schematics-modal__empty-wrap"
            justify="center"
          >
            <Text className="manage-schematics-modal__status-text">
              {searchTerm
                ? "No schematics match current search."
                : "No schematics available to manage."}
            </Text>
          </Group>
        )}

        <Group className="manage-schematics-modal__pagination" justify="center">
          <Pagination
            disabled={isSubmitting || isLoading}
            total={totalPages}
            value={page}
            onChange={setPage}
            size="sm"
            radius="sm"
          />
        </Group>

        <Group
          justify="space-between"
          className="manage-schematics-modal__actions"
        >
          <Text className="manage-schematics-modal__selected-text">
            {draft.added.size} to add, {draft.removed.size} to remove
          </Text>
          <Group gap="sm">
            <Button
              variant="default"
              radius="sm"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button className="ui-button-template ui-button-template--accent" radius="sm" onClick={handleSubmit} loading={isSubmitting} disabled={isLoading || Boolean(loadError) || !pendingCount}>
              Save Changes
            </Button>
          </Group>
        </Group>
      </div>
    </>
  );
}

export default ManageSchematicsModal;
