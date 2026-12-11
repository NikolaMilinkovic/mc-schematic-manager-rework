import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Group,
  Stack,
  Textarea,
  TextInput,
} from "@mantine/core";
import AppModal from "../../components/appModal/AppModal";
import { saveProject, usePlatformStore } from "../../store/platform_store";
import type { Project } from "../../lib/projectContracts";
import { useReducedMotion } from "@mantine/hooks";

export default function ProjectEditor({
  project,
  onClose,
  onSaved,
}: {
  project: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
}) {
  const pending = usePlatformStore((state) => state.createDraft);
  const reducedMotion = useReducedMotion();
  const [name, setName] = useState(project?.name ?? pending?.name ?? "");
  const [description, setDescription] = useState(
    project?.description ?? pending?.description ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    // Mount closed, then let Mantine run the same entrance transition as Upload.
    const frame = requestAnimationFrame(() => setOpened(true));
    return () => {
      cancelAnimationFrame(frame);
      mounted.current = false;
    };
  }, []);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const row = await saveProject(project, name.trim(), description.trim());
      if (mounted.current) onSaved(row);
    } catch (error) {
      if (mounted.current)
        setError(
          error instanceof Error ? error.message : "Could not save project.",
        );
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const frozen = busy || (!project && Boolean(pending));
  return (
    <AppModal
      opened={opened}
      transitionProps={reducedMotion ? { duration: 0 } : undefined}
      onClose={onClose}
      busy={busy}
      title={project ? "Edit project" : "Create project"}
    >
      <form onSubmit={(event) => void save(event)}>
        <Stack>
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          {!project && pending && error && (
            <Alert>
              Save result unconfirmed. Retry the same details to check whether
              it completed.
            </Alert>
          )}
          <TextInput
            data-autofocus
            label="Project name"
            required
            withAsterisk={false}
            placeholder="Enter project name"
            classNames={{
              label: "app-modal__field-label",
              input: "app-modal__field-input",
            }}
            maxLength={120}
            value={name}
            disabled={frozen}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <Textarea
            label="Description"
            maxLength={4000}
            minRows={3}
            autosize
            maxRows={6}
            placeholder="Describe the project…"
            classNames={{
              label: "app-modal__field-label",
              input: "app-modal__field-input",
            }}
            value={description}
            disabled={frozen}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button
              variant="subtle"
              className="ui-button-template ui-button-template--surface"
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="ui-button-template ui-button-template--accent"
              loading={busy}
              disabled={!name.trim()}
            >
              Save project
            </Button>
          </Group>
        </Stack>
      </form>
    </AppModal>
  );
}
