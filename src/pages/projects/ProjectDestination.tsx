import { Button, Select, Stack, Text } from "@mantine/core";
import { loadProjects, usePlatformStore } from "../../store/platform_store";
import "../upload_schematics/components/collectionsPicker/collections-picker.scss";
import "./platform.scss";

export default function ProjectDestination({
  value,
  onChange,
  disabled = false,
  label = "Project",
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  const { projects, byId, loading, error, total } = usePlatformStore();
  const rows =
    value !== "none" &&
    value !== "all" &&
    byId[value] &&
    !projects.some((row) => row._id === value)
      ? [...projects, byId[value]]
      : projects;
  return (
    <Stack gap={4} className="project-destination">
      <Select
        label={label}
        aria-label={label}
        searchable
        allowDeselect={false}
        value={value}
        disabled={disabled}
        radius="sm"
        classNames={{
          label: "project-destination__label",
          input: "project-destination__input",
          dropdown: "collections-picker__dropdown",
          option: "collections-picker__option",
        }}
        data={[
          { value: "none", label: "No project" },
          ...rows.map((row) => ({ value: row._id, label: row.name })),
        ]}
        onChange={(next) => {
          if (next) onChange(next);
        }}
        nothingFoundMessage="No matching projects"
      />
      {error && (
        <Text size="sm" c="red" role="alert">
          {error}
        </Text>
      )}
      {(projects.length < total || error) && (
        <Button
          variant="subtle"
          className="ui-button-template ui-button-template--surface"
          size="xs"
          loading={loading}
          disabled={disabled}
          onClick={() => void loadProjects(!error)}
        >
          Load more projects
        </Button>
      )}
    </Stack>
  );
}
