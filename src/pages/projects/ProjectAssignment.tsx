import { useEffect, useRef, useState } from "react";
import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import AppModal from "../../components/appModal/AppModal";
import ProjectDestination from "./ProjectDestination";
import { projectPermission } from "../../lib/projectContracts";
import { projectRequest, platformIdentity } from "../../store/platform_store";
import { useUserStore } from "../../store/user_store";
import {
  useSchematicsStore,
  type Schematic,
} from "../../store/schematic_store";
import type { SchematicSelection } from "../browse_schematics/components/useSchematicSelection";

export default function ProjectAssignment({
  selection,
  scope,
}: {
  selection: SchematicSelection;
  scope: string;
}) {
  const user = useUserStore((state) => state.activeUser);
  const [opened, setOpened] = useState(false),
    [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("none"),
    [error, setError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [baseline, setBaseline] = useState<Array<{
    id: string;
    expectedVersion: number;
  }> | null>(null);
  const live = useRef(0);
  useEffect(
    () => () => {
      live.current++;
    },
    [scope],
  );
  const ids = [...selection.state.items.keys()];
  if (
    !projectPermission(user, "edit") ||
    !(
      user?.permissions as
        | { schematic?: { edit_schematic?: boolean } }
        | undefined
    )?.schematic?.edit_schematic ||
    !ids.length
  )
    return null;
  async function open() {
    const captured = ++live.current,
      account = platformIdentity();
    setOpened(true);
    setBusy(true);
    setError(null);
    setUnconfirmed(false);
    setBaseline(null);
    try {
      const rows: Schematic[] = [];
      for (let start = 0; start < ids.length; start += 100) {
        const query = new URLSearchParams({
          project: scope,
          ids: ids.slice(start, start + 100).join(","),
          pageSize: "100",
        });
        const result = await projectRequest<{ schematics: Schematic[] }>(
          `/schematics?${query}`,
        );
        if (result.status !== 200 || !Array.isArray(result.data.schematics))
          throw new Error("Could not load current schematic versions.");
        rows.push(...result.data.schematics);
      }
      if (
        rows.length !== ids.length ||
        new Set(rows.map((row) => row._id)).size !== ids.length ||
        rows.some(
          (row) =>
            !ids.includes(row._id) ||
            !Number.isSafeInteger(row.__v) ||
            row.__v! < 0,
        )
      )
        throw new Error("Selection changed. Close, refresh and select again.");
      if (captured !== live.current || account !== platformIdentity()) return;
      setBaseline(
        rows.map((row) => ({ id: row._id, expectedVersion: row.__v! })),
      );
      setTarget(
        rows.every((row) => row.project_id === rows[0].project_id)
          ? (rows[0].project_id ?? "none")
          : "none",
      );
    } catch (error) {
      if (captured === live.current)
        setError(
          error instanceof Error ? error.message : "Could not load selection.",
        );
    } finally {
      if (captured === live.current) setBusy(false);
    }
  }
  async function save() {
    if (!baseline || busy) return;
    const captured = live.current;
    setBusy(true);
    setError(null);
    setUnconfirmed(true);
    try {
      const result = await projectRequest<{
        message?: string;
        outcome?: string;
        schematics?: unknown[];
      }>("/schematics/projects", "PUT", {
        project_id: target === "none" ? null : target,
        schematics: baseline,
      });
      if (captured !== live.current) return;
      if (result.status >= 400 && result.status < 500) setUnconfirmed(false);
      if (result.status !== 200 || result.data.outcome !== "committed")
        throw new Error(
          result.data.message ||
            "Assignment result unconfirmed. Refresh before retrying.",
        );
      if (captured !== live.current) return;
      selection.reset();
      setOpened(false);
      await useSchematicsStore.getState().fetchSchematics();
    } catch (error) {
      if (captured === live.current)
        setError(
          error instanceof Error ? error.message : "Could not assign projects.",
        );
    } finally {
      if (captured === live.current) setBusy(false);
    }
  }
  return (
    <>
      <Button
        size="xs"
        variant="subtle"
        className="ui-button-template ui-button-template--surface"
        disabled={selection.locked || busy}
        onClick={() => void open()}
      >
        Assign project
      </Button>
      {opened && (
        <AppModal
          opened
          onClose={() => {
            live.current++;
            setOpened(false);
          }}
          busy={busy}
          title="Assign project"
        >
          <Stack>
            <Text>
              Move {baseline?.length ?? ids.length} selected schematics to this
              project. Files and favorites stay intact.
            </Text>
            {error && (
              <Alert color="red" role="alert">
                {error}
              </Alert>
            )}
            {unconfirmed && !busy && (
              <Alert>
                Assignment result unconfirmed. Retry the same destination or
                close and refresh to check the result.
              </Alert>
            )}
            <ProjectDestination
              value={target}
              onChange={setTarget}
              disabled={busy || unconfirmed || !baseline}
            />
            <Group justify="flex-end">
              <Button
                variant="subtle"
                className="ui-button-template ui-button-template--surface"
                disabled={busy}
                onClick={() => {
                  live.current++;
                  setOpened(false);
                }}
              >
                Cancel
              </Button>
              <Button
                className="ui-button-template ui-button-template--accent"
                loading={busy}
                disabled={!baseline}
                onClick={() => void save()}
              >
                Assign project
              </Button>
            </Group>
          </Stack>
        </AppModal>
      )}
    </>
  );
}
