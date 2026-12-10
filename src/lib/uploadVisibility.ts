export async function waitForUploadVisibility(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  if (document.visibilityState !== 'hidden') return;
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => { document.removeEventListener('visibilitychange', visible); signal.removeEventListener('abort', abort); };
    const visible = () => { if (document.visibilityState !== 'hidden') { cleanup(); resolve(); } };
    const abort = () => { cleanup(); reject(signal.reason); };
    document.addEventListener('visibilitychange', visible);
    signal.addEventListener('abort', abort, { once: true });
    visible();
  });
}
