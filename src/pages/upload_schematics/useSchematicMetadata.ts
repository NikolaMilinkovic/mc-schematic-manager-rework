import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { SchematicRendererInlineHandle } from "../../components/schematicRendererInline/SchematicRendererInline";
import customFetch from "../../lib/custom_fetch";
import { fillEmptyMetadata, type SchematicMetadataDraft } from "../../lib/schematicMetadataDraft";
import { useTagsStore } from "../../store/tags_store";
import { useUserStore } from "../../store/user_store";

const emptyDraft = (): SchematicMetadataDraft => ({ name: "", description: "", tag_ids: [] });
export type MetadataStatus = "idle" | "generating" | "ready" | "error";
type GenerationState = { file: File | null; status: MetadataStatus; error: string };

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Could not prepare preview images."));
    reader.readAsDataURL(blob);
  });
}

export function useSchematicMetadata(
  schematicFile: File | null,
  previewRef: RefObject<SchematicRendererInlineHandle | null>,
  enabled = true,
) {
  const [draft, setDraft] = useState(emptyDraft);
  const draftRef = useRef(draft);
  const [readyFile, setReadyFile] = useState<File | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [generation, setGeneration] = useState<GenerationState>({ file: null, status: "idle", error: "" });
  const requestRef = useRef<AbortController | null>(null);
  const user = useUserStore((state) => state.activeUser);

  useEffect(() => { draftRef.current = draft; }, [draft]);
  useEffect(() => useUserStore.subscribe((state, previous) => {
    if (state.activeUser !== previous.activeUser) requestRef.current?.abort();
  }), []);

  useEffect(() => {
    if (!enabled || !schematicFile || readyFile !== schematicFile || !user) return;
    const initial = draftRef.current;
    if (initial.name.trim() && initial.description.trim() && initial.tag_ids.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    requestRef.current = controller;
    const current = () => !signal.aborted && useUserStore.getState().activeUser === user;

    async function generate() {
      // Start after this effect so cancellation also covers a replaced import.
      await Promise.resolve();
      if (!current()) return;
      setGeneration({ file: schematicFile, status: "generating", error: "" });
      const timeout = window.setTimeout(() => {
        if (!current()) return;
        controller.abort();
        setGeneration({ file: schematicFile, status: "error", error: "Generation timed out. Retry or enter details manually." });
      }, 60000);
      const clearTimeoutOnAbort = () => window.clearTimeout(timeout);
      signal.addEventListener("abort", clearTimeoutOnAbort, { once: true });
      try {
        if (!previewRef.current) throw new Error("The 3D preview is unavailable.");
        const views = await previewRef.current.captureViews(signal);
        const images = await Promise.all(views.map(dataUrl));
        signal.throwIfAborted();
        const response = await customFetch<SchematicMetadataDraft & { message?: string }>(
          "/schematics/generate-metadata", "POST", JSON.stringify({ images }),
          { "Content-Type": "application/json" }, signal,
        );
        if (!current()) return;
        if (response.status !== 200) throw new Error(response.data?.message || "Could not generate details. Retry or enter them manually.");
        const generated = response.data;
        if (typeof generated?.name !== "string" || !generated.name.trim() ||
            typeof generated.description !== "string" || !Array.isArray(generated.tag_ids) ||
            generated.tag_ids.some((id) => typeof id !== "string")) {
          throw new Error("Generated details were invalid. Retry or enter them manually.");
        }
        if (!initial.tag_ids.length && !useTagsStore.getState().hasLoaded) {
          await useTagsStore.getState().fetchTags();
        }
        if (!current()) return;
        const availableTags = new Set(useTagsStore.getState().tags.map((tag) => tag._id));
        const suggestion = { ...generated, tag_ids: generated.tag_ids.filter((id) => availableTags.has(id)) };
        setDraft((latest) => current() ? fillEmptyMetadata(latest, initial, suggestion) : latest);
        setGeneration({ file: schematicFile, status: "ready", error: "" });
      } catch (error) {
        if (current()) setGeneration({
          file: schematicFile, status: "error",
          error: error instanceof Error ? error.message : "Could not generate details. Enter them manually or retry.",
        });
      } finally {
        window.clearTimeout(timeout);
        signal.removeEventListener("abort", clearTimeoutOnAbort);
      }
    }
    void generate();
    return () => { controller.abort(); };
  }, [schematicFile, readyFile, previewRef, enabled, attempt, user]);

  const cancelGeneration = useCallback(() => {
    requestRef.current?.abort();
    setGeneration({ file: null, status: "idle", error: "" });
  }, []);
  const resetMetadata = useCallback(() => {
    cancelGeneration();
    setDraft(emptyDraft());
  }, [cancelGeneration]);

  return {
    schematicName: draft.name,
    description: draft.description,
    tags: draft.tag_ids,
    setSchematicName: useCallback((name: string) => setDraft((value) => ({ ...value, name })), []),
    setDescription: useCallback((description: string) => setDraft((value) => ({ ...value, description })), []),
    setTags: useCallback((tag_ids: string[]) => setDraft((value) => ({ ...value, tag_ids })), []),
    onPreviewReady: useCallback((file: File) => setReadyFile(file), []),
    retry: useCallback(() => setAttempt((value) => value + 1), []),
    resetMetadata,
    cancelGeneration,
    status: enabled && generation.file === schematicFile ? generation.status : "idle" as MetadataStatus,
    error: enabled && generation.file === schematicFile ? generation.error : "",
  };
}
