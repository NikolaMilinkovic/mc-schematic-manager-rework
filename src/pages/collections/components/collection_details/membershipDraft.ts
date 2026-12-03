export const MAX_MEMBERSHIP_CHANGES = 500;

export type MembershipRow = { _id: string; isInCollection: boolean };
export type MembershipDraft = {
  baseline: Map<string, boolean>;
  added: Set<string>;
  removed: Set<string>;
};

export function emptyMembershipDraft(): MembershipDraft {
  return { baseline: new Map(), added: new Set(), removed: new Set() };
}

export function rememberMembership(draft: MembershipDraft, rows: MembershipRow[]): MembershipDraft {
  const baseline = new Map(draft.baseline);
  for (const row of rows) {
    if (!baseline.has(row._id)) baseline.set(row._id, row.isInCollection);
  }
  return { ...draft, baseline };
}

export function isDraftMember(draft: MembershipDraft, id: string): boolean {
  return draft.added.has(id) || (!draft.removed.has(id) && draft.baseline.get(id) === true);
}

// null means the next edit would exceed the cap; undo is always permitted.
export function toggleMembership(draft: MembershipDraft, id: string): MembershipDraft | null {
  if (!draft.baseline.has(id)) return null;
  const selected = !isDraftMember(draft, id);
  const added = new Set(draft.added);
  const removed = new Set(draft.removed);
  added.delete(id);
  removed.delete(id);
  if (selected !== draft.baseline.get(id)) (selected ? added : removed).add(id);
  if (added.size + removed.size > MAX_MEMBERSHIP_CHANGES) return null;
  return { ...draft, added, removed };
}

export function discardUnavailableAdditions(draft: MembershipDraft, ids: string[]): MembershipDraft {
  const added = new Set(draft.added);
  const baseline = new Map(draft.baseline);
  for (const id of ids) {
    if (added.delete(id)) baseline.delete(id);
  }
  return { ...draft, added, baseline };
}
