import { useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Group, Stack, Text } from "@mantine/core";
import { projectRequest } from "../../store/platform_store";
import type { StudioManagedUser } from "../profile/studioUserManager/components/types";

export default function ProjectPermissions({
  user,
  group = "project",
  onSaved,
  onReload,
}: {
  user: StudioManagedUser;
  group?: "project" | "model_entity";
  onSaved: (permissions: Record<string, boolean>, revision: number) => void;
  onReload: () => void;
}) {
  const actions = group === "project" ? ["read", "create", "edit", "delete"] : ["read", "create", "edit", "delete", "download", "copy"];
  const label = group === "project" ? "Project" : "Models & Entities";
  const revision = (group === "project" ? user.project_permission_revision : user.model_entity_permission_revision) ?? 0;
  const [permissions, setPermissions] = useState(() =>
    Object.fromEntries(
      actions.map((key) => [
        key,
        user.permissions[group]?.[key] === true,
      ]),
    ),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function save() {
    if (!user._id || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await projectRequest<{
        permissions: Record<string, boolean>;
        revision: number;
        member_id: string;
        message?: string;
      }>(`/${group === "project" ? "projects" : "model-entities"}/member-permissions/${user._id}`, "PUT", {
        permissions,
        expected_revision: revision,
      });
      if (
        result.status !== 200 ||
        result.data.member_id !== user._id ||
        result.data.revision !== (revision) + 1 ||
        !actions.every(
          (key) => typeof result.data.permissions?.[key] === "boolean",
        )
      )
        throw new Error(
          result.data.message ||
            "Could not confirm permissions. Reload before retrying.",
        );
      if (mounted.current)
        onSaved(result.data.permissions, result.data.revision);
    } catch (error) {
      if (mounted.current)
        setError(
          error instanceof Error
            ? error.message
            : "Could not save permissions.",
        );
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <Stack
      gap="xs"
      p="sm"
      style={{ border: "1px solid var(--border-subtle)", borderRadius: 4 }}
    >
      <Text fw={600}>{label} access: {user.username}</Text>
      {!user._id && <Text size="sm">Save this new member first.</Text>}
      {error && (
        <Alert color="red" role="alert">
          {error}
          <Button variant="subtle" size="xs" onClick={onReload}>
            Reload members
          </Button>
        </Alert>
      )}
      <Group>
        {(group === "project" ? [
          ["read", "View projects"], ["create", "Create projects"],
          ["edit", "Edit projects and assign assets"], ["delete", "Delete projects"],
        ] : [
          ["read", "View models and entities"], ["create", "Create assets"],
          ["edit", "Edit assets"], ["delete", "Delete assets"],
          ["download", "Download files (when available)"], ["copy", "Copy assets (when available)"],
        ]).map(([key, label]) => (
          <Checkbox
            key={key}
            label={label}
            checked={permissions[key]}
            disabled={busy || !user._id}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setPermissions((current) => ({ ...current, [key]: checked }));
            }}
          />
        ))}
      </Group>
      <Button
        variant="subtle"
        className="ui-button-template ui-button-template--surface"
        size="xs"
        loading={busy}
        disabled={!user._id}
        onClick={() => void save()}
      >
        Save {label.toLowerCase()} access for {user.username}
      </Button>
    </Stack>
  );
}
