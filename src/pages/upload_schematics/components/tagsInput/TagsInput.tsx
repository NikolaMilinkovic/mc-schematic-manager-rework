import { useEffect } from "react";
import { Anchor, Button, Group, MultiSelect, Text } from "@mantine/core";
import { Link } from "react-router-dom";
import { useTagsStore } from "../../../../store/tags_store";
import "./tags-input.scss";

type TagsInputProps = {
  tags: string[];
  setTags: (tags: string[]) => void;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
  showManageLink?: boolean;
};

function TagsInput({
  tags,
  setTags,
  label = "Tags",
  ariaLabel,
  disabled = false,
  showManageLink = true,
}: TagsInputProps) {
  const {
    tags: vocabulary,
    canManage,
    hasLoaded,
    isLoading,
    error,
    fetchTags,
  } = useTagsStore();
  useEffect(() => {
    void fetchTags();
  }, [fetchTags]);
  const available = new Set(vocabulary.map((tag) => tag._id));
  const missing = tags.filter((id) => !available.has(id));
  const options = [
    ...vocabulary.map((tag) => ({ value: tag._id, label: tag.name })),
    ...missing.map((id) => ({
      value: id,
      label: hasLoaded && !error ? "Unavailable tag" : "Loading tag…",
    })),
  ];

  return (
    <div className="tags-input">
      <MultiSelect
        label={label}
        aria-label={ariaLabel}
        placeholder="Select studio tags"
        data={options}
        value={tags}
        onChange={setTags}
        onDropdownOpen={() => void fetchTags()}
        searchable
        clearable
        hidePickedOptions
        disabled={disabled}
        maxValues={100}
        nothingFoundMessage={isLoading ? "Loading tags…" : "No matching tags"}
        error={
          error ||
          (hasLoaded && missing.length
            ? "Some selected tags are unavailable. Remove them and select existing tags."
            : undefined)
        }
        classNames={{
          label: "tags-input__label",
          input: "tags-input__input",
          pillsList: "tags-input__pills-list",
          dropdown: "tags-input__dropdown",
          option: "tags-input__option",
          pill: "tags-input__pill",
        }}
      />
      {(error || (canManage && showManageLink) || (hasLoaded && !vocabulary.length && !canManage)) && (
        <Group gap="xs" mt={4}>
          {error && (
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() => void fetchTags()}
            >
              Retry tags
            </Button>
          )}
          {canManage && showManageLink && (
            <Anchor
              component={Link}
              to="/settings/tags"
              target="_blank"
              rel="noopener noreferrer"
              className="tags-input__manage-link"
              size="xs"
            >
              Manage tags
            </Anchor>
          )}
          {hasLoaded && !vocabulary.length && !canManage && (
            <Text size="xs" c="dimmed">
              Ask the studio owner to add tags.
            </Text>
          )}
        </Group>
      )}
    </div>
  );
}

export default TagsInput;
