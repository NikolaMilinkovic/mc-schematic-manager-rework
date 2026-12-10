import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconX } from "@tabler/icons-react";
import { FocusTrap } from "@mantine/core";
import { useFocusReturn } from "@mantine/hooks";
import type { SchematicRenderer as RendererType } from "schematic-renderer";
import {
  waitForPreviewDelay,
  waitForPreviewFrame,
  waitForPreviewMeshes,
  waitForPreviewTask,
} from "./preview-lifecycle";
import {
  DEFAULT_RESOURCE_PACK_PATH,
  ensurePreviewTextures,
  insetPreviewAtlasUVs,
  loadPreviewPack,
  loadVanillaPreviewPack,
} from "./preview-resources";
import {
  getPreviewErrorMessage,
  getPreviewLoadingMessage,
} from "./preview-messages";
import { useUserStore } from "../../store/user_store";
import { copySchematicStringAction } from "../../pages/browse_schematics/components/methods/schematic-card-methods";
import { copySchematicLink } from "../../lib/schematicLinks";
import "./schematic-renderer-modal.scss";

type SchematicRendererModalProps = {
  opened: boolean;
  onClose: () => void;
  schematicName: string;
  schematicId: string;
  loadSchematicArrayBuffer: (signal: AbortSignal) => Promise<ArrayBuffer>;
  resourcePackBlob?: Blob | null;
};

function disablePreviewHighlights(renderer: unknown): void {
  const rendererAny = renderer as {
    highlightManager?: {
      update?: (delta: number) => void;
      dispose?: () => void;
    } | null;
  };

  try {
    rendererAny.highlightManager?.dispose?.();
    // Keep highlightManager truthy because renderer's animation loop checks it
    // before rendering each frame.
    rendererAny.highlightManager = {
      update: () => {
        // Intentionally no-op for preview modal.
      },
      dispose: () => {
        // Intentionally no-op for preview modal.
      },
    };
  } catch {
    // Best effort only: highlight internals are optional/runtime-defined.
  }
}

function applyPreviewLightingProfile(renderer: unknown): void {
  const rendererAny = renderer as {
    sceneManager?: {
      getLights?: () => Map<string, { intensity?: number }>;
    };
    renderManager?: {
      disableEffect?: (effectName: string) => void;
    };
  };

  try {
    const lights = rendererAny.sceneManager?.getLights?.();
    const ambientLight = lights?.get("ambientLight");
    const directionalLight = lights?.get("directionalLight");

    if (ambientLight) {
      // Use neutral ambient lighting (1.0) for natural colors
      ambientLight.intensity = 1.0;
    }

    if (directionalLight) {
      // Use neutral directional lighting (1.0) for natural colors
      directionalLight.intensity = 1.0;
    }

    // Keep gamma correction enabled for accurate color representation
    // Don't disable it—let it render naturally
  } catch {
    // Best effort only: lighting internals are runtime-defined.
  }
}

function formatUnknownError(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message || error.name || "Unknown Error";
    const cause = error.cause
      ? ` | cause: ${formatUnknownError(error.cause)}`
      : "";
    return `${message}${cause}`;
  }

  if (typeof error === "string") {
    return error;
  }

  if (typeof error === "number" || typeof error === "boolean") {
    return String(error);
  }

  if (error && typeof error === "object") {
    const candidate = error as {
      message?: unknown;
      reason?: unknown;
      error?: unknown;
      name?: unknown;
    };

    if (typeof candidate.message === "string" && candidate.message.trim()) {
      return candidate.message;
    }

    if (typeof candidate.reason === "string" && candidate.reason.trim()) {
      return candidate.reason;
    }

    if (typeof candidate.error === "string" && candidate.error.trim()) {
      return candidate.error;
    }

    if (typeof candidate.name === "string" && candidate.name.trim()) {
      return candidate.name;
    }

    try {
      return JSON.stringify(error);
    } catch {
      return Object.prototype.toString.call(error);
    }
  }

  return "Unknown demo error.";
}

function shouldAttemptBlockEntitiesAutoHeal(error: unknown): boolean {
  return formatUnknownError(error).includes('Missing tag "BlockEntities"');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function waitForAnimationFrames(
  signal: AbortSignal,
  frameCount = 1,
): Promise<void> {
  for (let index = 0; index < frameCount; index += 1) {
    await waitForPreviewFrame(signal);
  }
}

async function waitForCanvasReady(
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  timeoutMs = 3000,
  pollMs = 50,
): Promise<void> {
  const startedAt = Date.now();

  while (
    (canvas.clientWidth <= 0 || canvas.clientHeight <= 0) &&
    Date.now() - startedAt < timeoutMs
  ) {
    await waitForPreviewDelay(pollMs, signal);
  }
}

function getSchematicManager(
  renderer: RendererType,
): NonNullable<RendererType["schematicManager"]> {
  const manager = renderer.schematicManager;
  if (manager && typeof manager.loadSchematic === "function") {
    return manager;
  }
  throw new Error("Renderer schematic manager is not available.");
}

async function patchMissingBlockEntitiesTag(
  schematicBuffer: ArrayBuffer,
): Promise<ArrayBuffer | null> {
  try {
    const { TAG, TAG_TYPE, read, write } = await import("nbtify");
    const nbt = await read(schematicBuffer);
    const root = nbt.data;

    if (!root || typeof root !== "object" || Array.isArray(root)) {
      return null;
    }

    const rootCompound = root as Record<string, unknown>;

    // Schematic v3 expects BlockEntities, even when no block entities exist.
    // Empty NBT lists should carry the intended element type.
    const emptyBlockEntities: unknown[] = [];
    (emptyBlockEntities as unknown as { [key: symbol]: number })[TAG_TYPE] =
      TAG.COMPOUND;

    const candidates: Record<string, unknown>[] = [];
    const visited = new Set<Record<string, unknown>>();

    const visitAll = (node: unknown, depth: number) => {
      if (depth > 8 || !isRecord(node) || visited.has(node)) {
        return;
      }

      visited.add(node);
      candidates.push(node);

      for (const value of Object.values(node)) {
        if (isRecord(value)) {
          visitAll(value, depth + 1);
          continue;
        }

        if (Array.isArray(value)) {
          for (const item of value) {
            if (isRecord(item)) {
              visitAll(item, depth + 1);
            }
          }
        }
      }
    };

    visitAll(rootCompound, 0);

    let patchedAny = false;
    for (const candidate of candidates) {
      if (!Object.prototype.hasOwnProperty.call(candidate, "BlockEntities")) {
        const newList = [...emptyBlockEntities];
        (newList as unknown as { [key: symbol]: number })[TAG_TYPE] =
          TAG.COMPOUND;
        candidate.BlockEntities = newList;
        patchedAny = true;
      }

      // Compatibility fallback for parsers expecting the legacy key.
      if (!Object.prototype.hasOwnProperty.call(candidate, "TileEntities")) {
        const legacyList: unknown[] = [];
        (legacyList as unknown as { [key: symbol]: number })[TAG_TYPE] =
          TAG.COMPOUND;
        candidate.TileEntities = legacyList;
        patchedAny = true;
      }
    }

    if (!patchedAny) {
      return null;
    }

    const patched = await write(nbt);
    return new Uint8Array(patched).buffer;
  } catch (error) {
    console.warn(
      "[SchematicRendererModal] BlockEntities auto-heal patch failed",
      error,
    );
    return null;
  }
}

function SchematicRendererModal({
  opened,
  onClose,
  schematicName,
  schematicId,
  loadSchematicArrayBuffer,
  resourcePackBlob,
}: SchematicRendererModalProps) {
  const user = useUserStore((state) => state.activeUser);
  const epoch = useUserStore((state) => state.sessionEpoch);
  const canGet = Boolean(
    (user?.permissions as { schematic?: { get_schematic?: boolean } } | undefined)
      ?.schematic?.get_schematic,
  );
  const [getting, setGetting] = useState(false);
  const [copied, setCopied] = useState(false);
  const getRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => { getRequest.current?.abort(); };
  }, [opened, schematicId, epoch]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1200);
    return () => window.clearTimeout(timer);
  }, [copied]);
  async function getSchematic() {
    if (!opened || !canGet || getRequest.current) return;
    const controller = new AbortController();
    getRequest.current = controller;
    setGetting(true);
    setCopied(false);
    try {
      const success = await copySchematicStringAction(schematicId, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setCopied(success);
    } finally {
      if (!controller.signal.aborted) setGetting(false);
      if (getRequest.current === controller) getRequest.current = null;
    }
  }
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<RendererType | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [status, setStatus] = useState<
    "idle" | "loading" | "ready" | "empty" | "error"
  >("idle");
  const [stage, setStage] = useState("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [isResettingView, setIsResettingView] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);

  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runIdRef = useRef(0);
  const hasInitializedForOpenRef = useRef(false);
  const loadSchematicArrayBufferRef = useRef(loadSchematicArrayBuffer);

  const titleId = useId();
  useFocusReturn({ opened: opened || isVisible });

  useEffect(() => {
    if (opened && isVisible)
      closeButtonRef.current?.focus({ preventScroll: true });
  }, [opened, isVisible]);

  function retryPreview() {
    closeButtonRef.current?.focus();
    setStatus("loading");
    setRetryAttempt((attempt) => attempt + 1);
  }

  async function resetView() {
    const renderer = rendererRef.current;
    if (!renderer || status !== "ready" || isResettingView) return;

    setIsResettingView(true);
    setResetFailed(false);
    try {
      await renderer.cameraManager.focusOnSchematics({
        preserveCamera: false,
        animationDuration: 0,
      });
    } catch (error) {
      if (rendererRef.current === renderer) {
        setResetFailed(true);
        console.error("[SchematicRendererModal] Reset view failed", error);
      }
    } finally {
      if (rendererRef.current === renderer) setIsResettingView(false);
    }
  }

  useEffect(() => {
    if (!opened) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [opened, onClose]);

  useEffect(() => {
    loadSchematicArrayBufferRef.current = loadSchematicArrayBuffer;
  }, [loadSchematicArrayBuffer]);

  useEffect(() => {
    if (opened) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setIsClosing(false);
      setIsVisible(true);
    } else if (isVisible) {
      setIsClosing(true);
      closeTimerRef.current = setTimeout(() => {
        setIsVisible(false);
        setIsClosing(false);
      }, 300);
    }

    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, [opened]);

  useEffect(() => {
    if (!opened) {
      return;
    }

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      console.error("[SchematicRendererModal] Unhandled promise rejection", {
        reason: event.reason,
      });
    };

    const onWindowError = (event: ErrorEvent) => {
      console.error("[SchematicRendererModal] Window error", {
        message: event.message,
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
        error: event.error,
      });
    };

    window.addEventListener("unhandledrejection", onUnhandledRejection);
    window.addEventListener("error", onWindowError);

    return () => {
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      window.removeEventListener("error", onWindowError);
    };
  }, [opened]);

  useEffect(() => {
    if (!opened) {
      return;
    }

    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      const firstArg = args[0];
      if (
        typeof firstArg === "string" &&
        firstArg.includes("[ResourcePackManager] Pack already loaded with id")
      ) {
        return;
      }

      originalWarn(...args);
    };

    return () => {
      console.warn = originalWarn;
    };
  }, [opened]);

  useEffect(() => {
    if (!opened) {
      hasInitializedForOpenRef.current = false;
      return;
    }

    if (hasInitializedForOpenRef.current) {
      return;
    }
    hasInitializedForOpenRef.current = true;

    const abortController = new AbortController();
    const { signal } = abortController;
    let rendererForRun: RendererType | null = null;
    const runId = ++runIdRef.current;

    const disposeRenderer = () => {
      const renderer = rendererForRun;
      rendererForRun = null;
      if (rendererRef.current === renderer) rendererRef.current = null;

      try {
        renderer?.dispose();
      } catch (error) {
        console.warn("[SchematicRendererModal] Renderer cleanup failed", error);
      }
    };

    async function initRenderer() {
      setStatus("loading");
      setIsResettingView(false);
      setResetFailed(false);

      let currentStage = "loading-renderer";
      const updateStage = (nextStage: string) => {
        signal.throwIfAborted();
        currentStage = nextStage;
        setStage(nextStage);
      };

      const log = (message: string, data?: Record<string, unknown>) => {
        console.info(`[SchematicRendererModal#${runId}] ${message}`, {
          stage: currentStage,
          ...(data || {}),
        });
      };

      const throwIfCanceled = () => signal.throwIfAborted();

      updateStage("loading-renderer");
      setErrorMessage("");
      log("init start", { schematicName });

      const prepareRenderer = async () => {
        // Dynamic import to defer loading until modal opens
        const { SchematicRenderer } = await waitForPreviewTask(
          import("schematic-renderer"),
          signal,
        );
        throwIfCanceled();

        const canvas = canvasRef.current;

        if (!canvas) {
          throw new Error("Canvas ref not available.");
        }

        await waitForCanvasReady(canvas, signal);
        throwIfCanceled();

        updateStage("constructing-renderer");

        const renderer = new SchematicRenderer(
          canvas,
          {},
          {},
          {
            showGrid: false,
            enableDragAndDrop: false,
            enableAdaptiveFPS: true,
            targetFPS: 60,
            // Keep animated textures moving without rendering an idle scene at 60 FPS.
            idleFPS: 20,
            idleThreshold: 1000,
            rendererOptions: {
              maxPixelRatio: 1.5,
              antialias: true,
              preserveDrawingBuffer: false,
            },
            sidebarOptions: {
              enabled: false,
            },
            postProcessingOptions: {
              enabled: false,
              enableSSAO: false,
              enableSMAA: false,
              enableGamma: false,
            },
          },
        );

        rendererForRun = renderer;
        rendererRef.current = renderer;
        updateStage("initializing-renderer");
        await waitForPreviewTask(
          renderer.initializationPromise,
          signal,
          20000,
          "Renderer initialization timed out after 20s",
        );
        throwIfCanceled();
        disablePreviewHighlights(renderer);
        applyPreviewLightingProfile(renderer);
        throwIfCanceled();

        updateStage("loading-resource-pack");
        if (!renderer.packs) {
          throw new Error("Renderer pack manager is not available.");
        }

        // Batch pack updates to avoid repeated expensive rebuild cascades.
        renderer.packs.setPackAutoRebuild?.(false);

        // initializationPromise has already restored and loaded enabled packs.
        const enabledBefore = renderer.packs.getEnabledPacks();
        throwIfCanceled();
        if (enabledBefore.length > 0) {
          log("reusing auto-restored resource packs", {
            enabledPackCount: enabledBefore.length,
          });
        } else {
          const allPacks = renderer.packs.getAllPacks?.() ?? [];
          const existingLocalPack = allPacks.find(
            (pack: { id?: string; name?: string }) =>
              pack.id === "local-vanilla" || pack.name === "local-vanilla",
          );

          if (existingLocalPack?.id) {
            await waitForPreviewTask(
              Promise.resolve(
                renderer.packs.enablePack?.(existingLocalPack.id),
              ),
              signal,
            );
            throwIfCanceled();
            log("enabled existing local resource pack", {
              packId: existingLocalPack.id,
            });
          } else {
            const packBlob =
              resourcePackBlob ?? (await loadVanillaPreviewPack(signal));
            throwIfCanceled();
            await waitForPreviewTask(
              loadPreviewPack(renderer.packs, packBlob),
              signal,
            );
            throwIfCanceled();
            log("fallback local resource pack loaded");
          }

          // Single explicit rebuild after all pack mutations above.
          await waitForPreviewTask(
            Promise.resolve(renderer.packs.rebuildPackAtlas?.()),
            signal,
          );
          throwIfCanceled();
        }

        // Keep preview stable: no runtime pack mutation/rebuild while user is viewing.
        renderer.packs.setPackAutoRebuild?.(false);

        updateStage("validating-resource-packs");
        const enabledPacks = renderer.packs.getEnabledPacks();
        if (!enabledPacks || enabledPacks.length === 0) {
          const allPacks = renderer.packs.getAllPacks();
          const packSummary = allPacks
            .map((pack) => `${pack.name}(enabled=${pack.enabled})`)
            .join(", ");
          throw new Error(
            `No enabled resource packs loaded from ${DEFAULT_RESOURCE_PACK_PATH}. Found: ${packSummary || "none"}.`,
          );
        }

        updateStage("validating-textures");
        await ensurePreviewTextures(renderer, signal);
        throwIfCanceled();
        insetPreviewAtlasUVs(renderer.cubane.getAssetLoader());

        updateStage("fetching-schematic");
        return renderer;
      };

      let schematicFailure: { error: unknown } | undefined;
      try {
        // Start the file request immediately, alongside module/renderer/pack setup.
        const loadSchematic = loadSchematicArrayBufferRef.current;
        const schematicBufferPromise = waitForPreviewTask(
          Promise.resolve().then(() => {
            throwIfCanceled();
            return loadSchematic(signal);
          }),
          signal,
        ).catch((error: unknown) => {
          schematicFailure = { error };
          throw error;
        });
        const [renderer, schematicBuffer] = await Promise.all([
          prepareRenderer(),
          schematicBufferPromise,
        ]);
        throwIfCanceled();
        log("schematic buffer fetched", { bytes: schematicBuffer.byteLength });
        const loadWithTimeout = async (buffer: ArrayBuffer) => {
          const schematicManager = getSchematicManager(renderer);
          throwIfCanceled();
          await waitForPreviewTask(
            schematicManager.loadSchematic("demo", buffer),
            signal,
            20000,
            "loadSchematic timed out after 20s",
          );
        };

        updateStage("loading-schematic");
        try {
          await loadWithTimeout(schematicBuffer);
          throwIfCanceled();
          log("loadSchematic completed");
        } catch (schematicError) {
          throwIfCanceled();
          if (shouldAttemptBlockEntitiesAutoHeal(schematicError)) {
            updateStage("repairing-schematic");
            log("attempting one-time BlockEntities auto-heal");

            const patchedBuffer = await waitForPreviewTask(
              patchMissingBlockEntitiesTag(schematicBuffer),
              signal,
            );
            throwIfCanceled();

            if (patchedBuffer) {
              updateStage("loading-schematic-retry");
              await loadWithTimeout(patchedBuffer);
              throwIfCanceled();
              log("loadSchematic completed after BlockEntities auto-heal", {
                patchedBufferBytes: patchedBuffer.byteLength,
              });
            } else {
              console.warn(
                "[SchematicRendererModal] BlockEntities auto-heal skipped (no patch produced)",
              );
              throw schematicError;
            }
          } else {
            throw schematicError;
          }
        }

        updateStage("waiting-mesh-build");
        const schematic = getSchematicManager(renderer).getSchematic("demo");
        if (!schematic) {
          throw new Error("The schematic loaded without a preview object.");
        }
        // getMeshes waits for the entire build, including progressive scene uploads.
        const meshes = await waitForPreviewMeshes(schematic, signal);
        throwIfCanceled();
        if (meshes.length === 0 || schematic.getTightBoundsMin() === null) {
          disposeRenderer();
          setStatus("empty");
          updateStage("empty");
          log("schematic has no visible blocks");
          return;
        }
        throwIfCanceled();
        log("schematic meshes ready");

        updateStage("focusing-camera");
        // Re-apply after init path in case library recreated highlight manager.
        disablePreviewHighlights(renderer);
        await waitForPreviewTask(
          renderer.cameraManager.focusOnSchematics(),
          signal,
        );
        await waitForAnimationFrames(signal, 2);
        throwIfCanceled();
        log("camera focus settled");

        if (!signal.aborted) {
          setStatus("ready");
          updateStage("ready");
          log("renderer ready");
        }
      } catch (error) {
        const wasCanceled = signal.aborted;
        if (schematicFailure && error === schematicFailure.error) {
          currentStage = "fetching-schematic";
        }
        abortController.abort();
        disposeRenderer();
        if (!wasCanceled) {
          setStatus("error");
          setStage(currentStage);
          setErrorMessage(formatUnknownError(error));
          console.error("[SchematicRendererModal] Preview load failed", {
            stage: currentStage,
            runId,
            schematicName,
            error,
          });
        }
      }
    }

    initRenderer();

    return () => {
      abortController.abort();
      hasInitializedForOpenRef.current = false;
      disposeRenderer();

      setStatus("idle");
      setStage("idle");
      setErrorMessage("");
    };
  }, [opened, retryAttempt]);

  useEffect(() => {
    if (!opened) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [opened]);

  if (!isVisible) {
    return null;
  }

  return createPortal(
    <div
      className={`schematic-renderer-modal${isClosing ? " schematic-renderer-modal--closing" : ""}`}
      role="presentation"
      onClick={opened ? onClose : undefined}
    >
      <FocusTrap active={isVisible}>
        <div
          className={`schematic-renderer-modal__dialog${isClosing ? " schematic-renderer-modal__dialog--closing" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-hidden={!opened || undefined}
          inert={!opened}
          aria-labelledby={titleId}
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="schematic-renderer-modal__header">
            <h2 id={titleId} className="schematic-renderer-modal__title">
              3D Preview: {schematicName}
            </h2>
            <div className="schematic-renderer-modal__actions">
              {canGet && (
                <button
                  type="button"
                  className="schematic-renderer-modal__action"
                  onClick={() => void getSchematic()}
                  disabled={!opened || getting}
                  aria-label="Get schematic"
                >
                  {getting ? "Copying…" : copied ? "Copied!" : "Get schematic"}
                </button>
              )}
              <button
                type="button"
                className="schematic-renderer-modal__action"
                onClick={() => void copySchematicLink(schematicId)}
                disabled={!opened}
              >
                Copy link
              </button>
              <button
                type="button"
                className="schematic-renderer-modal__action"
                onClick={resetView}
                disabled={!opened || status !== "ready" || isResettingView}
                aria-label="Reset camera view"
              >
                {isResettingView ? "Resetting..." : "Reset view"}
              </button>
              <button
                ref={closeButtonRef}
                type="button"
                className="schematic-renderer-modal__close ui-close-button"
                onClick={onClose}
                disabled={!opened}
                aria-label="Close preview"
                data-autofocus
              >
                <IconX size={18} />
              </button>
            </div>
          </div>

          <div
            className="schematic-renderer-modal__viewport"
            aria-busy={status === "loading"}
          >
            {resetFailed && (
              <div className="schematic-renderer-modal__notice" role="alert">
                Could not reset the view. Try again.
              </div>
            )}
            <canvas
              ref={canvasRef}
              className="schematic-renderer-modal__canvas"
              aria-label="Schematic preview canvas"
              tabIndex={opened && status === "ready" ? 0 : -1}
            />

            {status !== "ready" && (
              <div className="schematic-renderer-modal__overlay">
                {status === "loading" && (
                  <div
                    className="schematic-renderer-modal__loading"
                    role="status"
                  >
                    <div className="schematic-renderer-modal__spinner" />
                    <span>{getPreviewLoadingMessage(stage)}</span>
                  </div>
                )}
                {status === "error" && (
                  <div className="schematic-renderer-modal__error" role="alert">
                    <span>{getPreviewErrorMessage(stage)}</span>
                    <button
                      type="button"
                      className="schematic-renderer-modal__action"
                      onClick={retryPreview}
                      disabled={!opened}
                    >
                      Retry preview
                    </button>
                    <details className="schematic-renderer-modal__details">
                      <summary tabIndex={opened ? 0 : -1}>
                        Technical details
                      </summary>
                      <p>
                        Stage: {stage}. {errorMessage}
                      </p>
                    </details>
                  </div>
                )}
                {status === "empty" && (
                  <div
                    className="schematic-renderer-modal__empty"
                    role="status"
                  >
                    <span>
                      This schematic has no visible blocks to preview.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </FocusTrap>
    </div>,
    document.body,
  );
}

export default SchematicRendererModal;
