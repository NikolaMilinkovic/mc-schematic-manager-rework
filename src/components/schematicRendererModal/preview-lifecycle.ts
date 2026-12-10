export function waitForPreviewTask<T>(
  task: Promise<T>,
  signal: AbortSignal,
  timeoutMs?: number,
  timeoutMessage = "Preview operation timed out",
  pauseWhenHidden = false,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (pauseWhenHidden && typeof document !== "undefined") document.removeEventListener("visibilitychange", visibility);
      signal.removeEventListener("abort", onAbort);
      complete();
    };
    let remaining = timeoutMs ?? 0;
    let started = Date.now();
    const expire = () => finish(() => reject(new DOMException(timeoutMessage, "TimeoutError")));
    const visibility = () => {
      clearTimeout(timeout);
      if (document.visibilityState === "hidden") remaining = Math.max(0, remaining - (Date.now() - started));
      else { started = Date.now(); timeout = setTimeout(expire, remaining); }
    };
    const onAbort = () => finish(() => reject(signal.reason));

    signal.addEventListener("abort", onAbort, { once: true });
    // Always observe the task, including rejection after cancellation or timeout.
    task.then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    );

    if (signal.aborted) {
      onAbort();
    } else if (timeoutMs !== undefined) {
      if (pauseWhenHidden && typeof document !== "undefined") {
        document.addEventListener("visibilitychange", visibility);
        if (document.visibilityState !== "hidden") timeout = setTimeout(expire, remaining);
      } else timeout = setTimeout(expire, timeoutMs);
    }
  });
}

export async function waitForPreviewDelay(
  delayMs: number,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await waitForPreviewTask(
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, delayMs);
      }),
      signal,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function waitForPreviewFrame(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  let frame: number | undefined;
  try {
    await waitForPreviewTask(
      new Promise<void>((resolve) => {
        frame = requestAnimationFrame(() => resolve());
      }),
      signal,
    );
  } finally {
    if (frame !== undefined) cancelAnimationFrame(frame);
  }
}

export async function waitForPreviewMeshes(
  schematic: { getMeshes: () => Promise<unknown[]> },
  signal: AbortSignal,
): Promise<unknown[]> {
  signal.throwIfAborted();
  return waitForPreviewTask(
    schematic.getMeshes(),
    signal,
    120000,
    "Building the 3D preview took longer than 2 minutes. Try a smaller schematic.",
  );
}
