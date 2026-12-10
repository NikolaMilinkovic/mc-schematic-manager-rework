import { useCallback, useEffect, useState } from "react";
import { Button, Text } from "@mantine/core";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import AppModal from "../../components/appModal/AppModal";
import SchematicRendererModal from "../../components/schematicRendererModal/SchematicRendererModal";
import customFetch from "../../lib/custom_fetch";
import { schematicBackground } from "../../lib/schematicLinks";
import type { Schematic } from "../../store/schematic_store";
import { useUserStore } from "../../store/user_store";

export default function SchematicAssetRoute() {
  const { schematicId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useUserStore((state) => state.activeUser);
  const epoch = useUserStore((state) => state.sessionEpoch);
  const [result, setResult] = useState<{
    id: string;
    schematic?: Schematic;
    error?: string;
  } | null>(null);
  const background = schematicBackground(location);
  const close = useCallback(() => {
    if (background) navigate(-1);
    else navigate("/library", { replace: true });
  }, [background, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        if (!/^[a-f\d]{24}$/i.test(schematicId)) {
          throw new Error("This schematic link is invalid.");
        }
        const response = await customFetch<Schematic>(
          `/schematics/${schematicId}`, "GET", undefined, {}, controller.signal,
        );
        if (response.status >= 400 || response.data?._id !== schematicId) {
          throw new Error(
            response.status === 404 || response.status === 403
              ? "This schematic was deleted or you do not have access to it."
              : "Could not load this schematic. Close the preview and try again.",
          );
        }
        if (!controller.signal.aborted) setResult({ id: schematicId, schematic: response.data });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({
            id: schematicId,
            error: error instanceof Error ? error.message : "Could not load this schematic.",
          });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [schematicId, user, epoch]);

  const loadFile = useCallback(
    async (signal: AbortSignal) => {
      const response = await customFetch<Response>(
        `/schematics/${schematicId}/file`, "GET", undefined, {}, signal,
      );
      if (!(response.data instanceof Response) || !response.data.ok) {
        throw new Error("Could not fetch schematic binary.");
      }
      return response.data.arrayBuffer();
    },
    [schematicId],
  );

  const current = result?.id === schematicId ? result : null;
  if (!current?.schematic) {
    return (
      <AppModal opened onClose={close} title="Schematic preview">
        <Text role={current?.error ? "alert" : "status"}>
          {current?.error ?? "Loading schematic…"}
        </Text>
        {current?.error && <Button mt="md" onClick={close}>Return to Library</Button>}
      </AppModal>
    );
  }
  return (
    <SchematicRendererModal
      key={`${schematicId}:${epoch}`}
      opened
      onClose={close}
      schematicId={schematicId}
      schematicName={current.schematic.name}
      loadSchematicArrayBuffer={loadFile}
    />
  );
}
