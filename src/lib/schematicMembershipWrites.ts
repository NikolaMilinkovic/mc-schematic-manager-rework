// Membership reads wait for writes; reads already in flight cannot publish
// a snapshot from before an optimistic move.
let revision = 0;
const pending = new Set<Promise<void>>();
export const schematicMembershipWrites = {
  get revision() { return revision; },
  get pending() { return pending.size > 0; },
  async wait() { while (pending.size) await Promise.all(pending); },
  begin() {
    let resolve!: () => void;
    const done = new Promise<void>((finish) => { resolve = finish; });
    pending.add(done);
    revision++;
    return () => { pending.delete(done); revision++; resolve(); };
  },
};
