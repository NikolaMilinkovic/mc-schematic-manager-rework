import { useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Group, Stack, Text } from "@mantine/core";
import { projectRequest } from "../../store/platform_store";
import type { StudioManagedUser } from "../profile/studioUserManager/components/types";

export default function ProjectPermissions({
  user,
  onSaved,
  onReload,
}: {
  user: StudioManagedUser;
  onSaved: (permissions: Record<string, boolean>, revision: number) => void;
  onReload: () => void;
}) {
  const [permissions, setPermissions] = useState(() =>
    Object.fromEntries(
      ["read", "create", "edit", "delete"].map((key) => [
        key,
        user.permissions.project?.[key] === true,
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
      }>(`/projects/member-permissions/${user._id}`, "PUT", {
        permissions,
        expected_revision: user.project_permission_revision ?? 0,
      });
      if (
        result.status !== 200 ||
        result.data.member_id !== user._id ||
        result.data.revision !== (user.project_permission_revision ?? 0) + 1 ||
        !["read", "create", "edit", "delete"].every(
          (key) => typeof result.data.permissions?.[key] === "boolean",
        )
      )
        throw new Error(
          result.data.message ||
            "Could not confirm project permissions. Reload before retrying.",
        );
      if (mounted.current)
        onSaved(result.data.permissions, result.data.revision);
    } catch (error) {
      if (mounted.current)
        setError(
          error instanceof Error
            ? error.message
            : "Could not save project permissions.",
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
      <Text fw={600}>Project access: {user.username}</Text>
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
        {(
          [
            ["read", "View projects"],
            ["create", "Create projects"],
            ["edit", "Edit projects and assign assets"],
            ["delete", "Delete projects"],
          ] as const
        ).map(([key, label]) => (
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
        Save project access for {user.username}
      </Button>
    </Stack>
  );
}
