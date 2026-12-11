import TagsInput from "../../upload_schematics/components/tagsInput/TagsInput";
import { ActionIcon, MultiSelect, TextInput } from "@mantine/core";
import { IconSearch, IconX } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import "./browseFilters.scss";

type BrowseFiltersProps = {
  hideCollections?: boolean;
  searchTerm: string;
  selectedTags: string[];
  selectedCollectionIds: string[];
  collectionOptions: Array<{ value: string; label: string }>;
  onSearchTermChange: (value: string) => void;
  onSelectedTagsChange: (tags: string[]) => void;
  onSelectedCollectionIdsChange: (collectionIds: string[]) => void;
  onClearFilters: () => void;
};

function BrowseFilters({
  hideCollections = false,
  searchTerm,
  selectedTags,
  selectedCollectionIds,
  collectionOptions,
  onSearchTermChange,
  onSelectedTagsChange,
  onSelectedCollectionIdsChange,
  onClearFilters,
}: BrowseFiltersProps) {
  const collectionInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const pills = collectionInputRef.current?.closest<HTMLElement>(".browse-filters__pills");
    if (!pills) return;

    // Let an ordinary mouse wheel browse the single-line selection too.
    function scrollSelection(event: WheelEvent) {
      if (!pills || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pills.clientWidth : 1;
      const previous = pills.scrollLeft;
      pills.scrollLeft += event.deltaY * scale;
      if (pills.scrollLeft !== previous) event.preventDefault();
    }

    pills.addEventListener("wheel", scrollSelection, { passive: false });
    return () => pills.removeEventListener("wheel", scrollSelection);
  }, []);

  const hasActiveFilters =
    searchTerm.trim().length > 0 ||
    selectedTags.length > 0 ||
    selectedCollectionIds.length > 0;

  return (
    <div className="browse-filters">
      <TextInput
        aria-label="Search schematics"
        value={searchTerm}
        onChange={(event) => onSearchTermChange(event.currentTarget.value)}
        placeholder="Search name or tags"
        radius="sm"
        leftSection={<IconSearch size={16} />}
        classNames={{
          input: "ui-input-template browse-filters__input",
        }}
      />
      <TagsInput
        label=""
        ariaLabel="Filter by tags"
        showManageLink={false}
        tags={selectedTags}
        setTags={onSelectedTagsChange}
      />
      {!hideCollections && <MultiSelect
        ref={collectionInputRef}
        aria-label="Filter by collections"
        data={collectionOptions}
        value={selectedCollectionIds}
        onChange={onSelectedCollectionIdsChange}
        placeholder="Select collections"
        searchable
        clearable
        hidePickedOptions
        radius="sm"
        nothingFoundMessage="No collections found"
        classNames={{
          input: "ui-input-template browse-filters__input",
          pillsList: "browse-filters__pills",
          pill: "browse-schematics__tag-pill",
          dropdown: "browse-schematics__collections-dropdown",
          option: "browse-schematics__collections-option",
          empty: "browse-schematics__collections-empty",
        }}
      />}
      <ActionIcon
        variant="subtle"
        radius="sm"
        size={36}
        className="ui-icon-button-template ui-icon-button-template--neutral browse-filters__clear"
        aria-label="Clear schematic filters"
        disabled={!hasActiveFilters}
        onClick={onClearFilters}
      >
        <IconX size={16} />
      </ActionIcon>
    </div>
  );
}

export default BrowseFilters;
