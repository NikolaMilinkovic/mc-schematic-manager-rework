type OperationKind = 'generation' | 'write';
type Waiter = { kind: OperationKind; background: boolean; signal?: AbortSignal; start: () => void; reject: (reason: unknown) => void; abort: () => void };
let active = false;
const cooldowns: Record<OperationKind, number> = { generation: 0, write: 0 };
let wake: ReturnType<typeof setTimeout> | undefined;
const waiting: Waiter[] = [];

export function retryAfterMs(value: string | null | undefined, fallback = 2000): number {
  if (!value) return fallback;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(0, delay) : fallback;
}

function pump() {
  if (active) return;
  clearTimeout(wake);
  if (!waiting.length) return;
  const eligible = waiting.filter(item => cooldowns[item.kind] <= Date.now());
  const next = eligible.find(item => !item.background) ?? eligible[0];
  if (!next) {
    const deadline = Math.min(...waiting.map(item => cooldowns[item.kind]));
    wake = setTimeout(pump, Math.min(deadline - Date.now(), 2147483647));
    return;
  }
  waiting.splice(waiting.indexOf(next), 1);
  next.signal?.removeEventListener('abort', next.abort);
  if (next.signal?.aborted) { next.reject(next.signal.reason); pump(); return; }
  active = true;
  next.start();
}

export function deferSchematicOperations(delay: number, kind: OperationKind = 'write') {
  cooldowns[kind] = Math.max(cooldowns[kind], Date.now() + delay);
}

export async function withSchematicOperation<T>(operation: () => Promise<T>, options: {
  signal?: AbortSignal; background?: boolean; kind?: OperationKind; onWaiting?: () => void;
} = {}): Promise<T> {
  options.signal?.throwIfAborted();
  const kind = options.kind ?? 'write';
  if (active || waiting.length || cooldowns[kind] > Date.now()) options.onWaiting?.();
  await new Promise<void>((resolve, reject) => {
    const item: Waiter = { kind, background: Boolean(options.background), signal: options.signal, start: resolve, reject,
      abort: () => { const index = waiting.indexOf(item); if (index >= 0) waiting.splice(index, 1); reject(options.signal?.reason); } };
    waiting.push(item);
    options.signal?.addEventListener('abort', item.abort, { once: true });
    pump();
  });
  try { options.signal?.throwIfAborted(); return await operation(); }
  finally { active = false; pump(); }
}
