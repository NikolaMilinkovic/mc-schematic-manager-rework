import TagsInput from "../../upload_schematics/components/tagsInput/TagsInput";
import { useId } from "react";
import {
  ActionIcon,
  Button,
  Drawer,
  MultiSelect,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useDisclosure, useLocalStorage, useMediaQuery } from "@mantine/hooks";
import {
  IconAdjustmentsHorizontal,
  IconChevronRight,
  IconChevronLeft,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import "./browseFilters.scss";

type BrowseFiltersProps = {
  searchTerm: string;
  selectedTags: string[];
  selectedCollectionIds: string[];
  collectionOptions: Array<{ value: string; label: string }>;
  onSearchTermChange: (value: string) => void;
  onSelectedTagsChange: (tags: string[]) => void;
  onSelectedCollectionIdsChange: (collectionIds: string[]) => void;
  onClearFilters: () => void;
  forceToggle?: boolean;
};

function BrowseFilters({
  searchTerm,
  selectedTags,
  selectedCollectionIds,
  collectionOptions,
  onSearchTermChange,
  onSelectedTagsChange,
  onSelectedCollectionIdsChange,
  onClearFilters,
  forceToggle,
}: BrowseFiltersProps) {
  const isSmallScreen = useMediaQuery("(max-width: 980px)");
  const showToggle = forceToggle ?? isSmallScreen;
  const [opened, { open, close }] = useDisclosure(false);
  const [sidebarExpanded, setSidebarExpanded] = useLocalStorage<boolean>({
    key: "schematic-filters-expanded",
    defaultValue: true,
    getInitialValueInEffect: false,
  });
  const expanded = showToggle || sidebarExpanded;
  const contentId = useId();
  const hasActiveFilters =
    searchTerm.trim().length > 0 ||
    selectedTags.length > 0 ||
    selectedCollectionIds.length > 0;

  const filtersContent = (
    <Paper
      className="browse-schematics__filters-panel"
      radius="sm"
      p="md"
      data-collapsed={!expanded}
    >
      <Stack gap="md">
        <div className="browse-schematics__filters-header">
          <Title order={3} className="browse-schematics__filters-title">
            Filters
          </Title>
          <ActionIcon
            variant="subtle"
            radius="sm"
            className="browse-schematics__filters-collapse"
            onClick={
              showToggle ? close : () => setSidebarExpanded((value) => !value)
            }
            aria-label={expanded ? "Collapse filters" : "Expand filters"}
            aria-expanded={expanded}
            aria-controls={contentId}
          >
            {expanded ? (
              <IconChevronLeft size={16} />
            ) : (
              <IconChevronRight size={16} />
            )}
          </ActionIcon>
        </div>

        <div
          id={contentId}
          className="browse-schematics__filters-body"
          inert={!expanded}
          aria-hidden={!expanded}
        >
          <Stack gap="md">
            <div>
              <Text className="browse-schematics__filters-label" mb={6}>
                Search
              </Text>
              <TextInput
                value={searchTerm}
                onChange={(event) =>
                  onSearchTermChange(event.currentTarget.value)
                }
                placeholder="Search name or tags"
                radius="sm"
                leftSection={<IconSearch size={16} />}
                classNames={{
                  input: "ui-input-template browse-schematics__search-input",
                }}
              />
            </div>

            <div>
              <Text className="browse-schematics__filters-label" mb={8}>
                Tags
              </Text>
              <TagsInput
                label=""
                tags={selectedTags}
                setTags={onSelectedTagsChange}
              />
            </div>

            <div>
              <Text className="browse-schematics__filters-label" mb={8}>
                Collections
              </Text>
              <MultiSelect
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
                  input: "ui-input-template browse-schematics__search-input",
                  pill: "browse-schematics__tag-pill",
                  dropdown: "browse-schematics__collections-dropdown",
                  option: "browse-schematics__collections-option",
                  empty: "browse-schematics__collections-empty",
                }}
              />
            </div>

            <Button
              radius="sm"
              variant="subtle"
              onClick={() => {
                if (!hasActiveFilters) {
                  return;
                }
                onClearFilters();
              }}
              disabled={!hasActiveFilters}
              className="browse-schematics__clear-button"
            >
              Clear filters
            </Button>
          </Stack>
        </div>
      </Stack>
    </Paper>
  );

  if (showToggle) {
    return (
      <div className="browse-filters">
        <Button
          variant="subtle"
          radius="sm"
          className={`ui-button-template ${hasActiveFilters ? "ui-button-template--accent" : "ui-button-template--surface"} browse-filters__toggle${hasActiveFilters ? " browse-filters__toggle--active" : ""}`}
          aria-expanded={opened}
          leftSection={<IconAdjustmentsHorizontal size={16} />}
          onClick={open}
        >
          Filters
        </Button>

        {hasActiveFilters && (
          <ActionIcon
            variant="subtle"
            radius="sm"
            size={36}
            className="ui-icon-button-template ui-icon-button-template--neutral browse-filters__clear"
            aria-label="Clear schematic filters"
            onClick={onClearFilters}
          >
            <IconX size={16} />
          </ActionIcon>
        )}

        <Drawer
          opened={opened}
          onClose={close}
          position="left"
          size={300}
          withCloseButton={false}
          classNames={{
            content: "browse-filters__drawer",
            body: "browse-filters__drawer-body",
          }}
        >
          <div className="browse-filters__drawer-header">
            <Text className="browse-filters__drawer-title">Filters</Text>
            <ActionIcon
              variant="subtle"
              radius="sm"
              onClick={close}
              className="browse-filters__drawer-close ui-close-button"
              aria-label="Close filters"
            >
              <IconX size={16} />
            </ActionIcon>
          </div>

          <div className="browse-filters__drawer-content">{filtersContent}</div>
        </Drawer>
      </div>
    );
  }

  return <aside className="browse-schematics__filters">{filtersContent}</aside>;
}

export default BrowseFilters;
