import { Alert, Button, Group, Loader, Text } from "@mantine/core";
import type { MetadataStatus } from "../useSchematicMetadata";

export default function SchematicMetadataStatus({ status, error, onRetry, disabled, needsTags }: {
  status: MetadataStatus;
  error: string;
  onRetry: () => void;
  disabled: boolean;
  needsTags: boolean;
}) {
  if (status === "idle") return null;
  if (status === "generating" || status === "waiting") return (
    <Group gap="xs" role="status" aria-live="polite">
      <Loader size="xs" />
      <Text size="sm" c="dimmed">{status === "waiting" ? "Waiting for an upload slot. Your draft is kept." : "Generating details from three views. Existing values are kept."}</Text>
    </Group>
  );
  if (status === "error") return (
    <Alert color="yellow" title="Automatic details unavailable" role="status">
      <Text size="sm">{error}</Text>
      <Button type="button" size="compact-sm" variant="subtle" onClick={onRetry} disabled={disabled} mt="xs">
        Retry generation
      </Button>
    </Alert>
  );
  return <Text size="sm" c="dimmed" role="status">
    {needsTags ? "Details generated. No matching tags found; choose a tag before saving." : "Details generated. Review before saving."}
  </Text>;
}
