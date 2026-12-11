# Studio asset platform — adversarial review

Reviewed: 2026-12-11. Targets: [scope](studio-asset-platform.md) and
[execution plan](studio-asset-platform-implementation.md), checked against both
repositories' authentication, ownership, hierarchy, upload and S3 implementations.

Outcome: eight actionable gaps. Plan resolutions below are incorporated. S3
metadata/CORS inspection now passes after user updates; actual transfer/storage
acceptance remains a file-activation gate. This is a source/contract review,
not proof that later packages are built.

**Scope amendment:** Schematics is now a flat list under Library, Favorites,
Frequently Used and each project. The scope/execution plan supersedes earlier
schematic collection-tree assumptions in this review. Legacy schematic collections
stay studio-wide compatibility data, with no project hierarchy migration or
assignment inferred from membership. Collection-scope requirements below apply
to new types that support collections. Verify direct schematic lists and upload
destinations and preserve legacy data/links when implementing the new shell.

## R1 — P1 Signed downloads require browser GET CORS

The plan uses in-app fetch to acknowledge a successful retrieval but only explicitly
discusses CORS for future direct uploads. Signed GET does not bypass browser CORS.

**Resolution:** inspect/test GET/HEAD behavior for each actual frontend origin and
needed exposed headers before enabling in-app file retrieval or image capture.
Backend-mediated uploads avoid upload CORS, not download CORS. Remain disabled
if configuration is unknown; do not count merely issuing a signed URL as usage.

**Acceptance:** allowed origin completes fetch/ack once; denied origin, transfer
failure and cancellation never count. Legacy schematic downloads remain usable.

## R2 — P1 Multiple attachments conflict on the same captured revision

Every successful attachment increments the asset revision. Reserving all files
against the initial revision makes later uploads fail even with no competing editor.
Reusing one idempotency key with a refreshed revision also conflicts with the
same-input replay rule.

**Resolution:** initially serialize attachment commits per asset in the UI. Create
each intent against the latest authoritative revision. Parallel clients still use
server conflicts. Keep storage intent fingerprint immutable; a stored upload's
attach retry has its own mutation key and refreshed expected revision. Do not
silently rebase another user's edit or resend bytes after an unknown commit.

**Acceptance:** attach three files without self-conflicts; concurrent replacement
conflicts; unknown-success retry resolves to one file/link, not a duplicate.

## R3 — P1 Project deletion/moves need a common transaction write

Checking for an empty project in a transaction does not prevent a concurrent
asset/collection creation transaction from committing into it. File and relation
scope moves have the same check-then-write issue.

**Resolution:** project create/assign/move/delete and scope-sensitive membership/
relation/file writes acquire the existing owner library guard first, then validate
scope and revision inside the transaction. Use a consistent lock order before
asset/file state writes. Any later lock optimization needs equivalent race tests.

**Acceptance:** independent API processes race project deletion against planned
asset creation, uploads and collection assignment; no dangling project reference
or cross-scope membership survives.

## R4 — P1 Legacy writers remain dangerous after project fields exist

Current schematic ownership/membership handlers and per-owner hierarchy ordering
predate project scope. A new model field or frontend filter cannot constrain old
API binaries or preserve their ordering behavior automatically.

**Resolution:** add a writer/read inventory and require all paths to enforce scope
before enabling project assignment. Keep No project semantics for missing fields.
Coordinate all writers for activation and rollback; disabling the sidebar is not
a compatibility strategy for old binaries processing already-scoped records.

**Acceptance:** regression tests include legacy URL/payload paths, bulk writes,
single/batch review, memberships, hierarchy ordering and personal views, plus mixed
deployment rejection before any scoped data can be written.

## R5 — P1 Copy closure may require unsupported schematic copies

Related references are typed and can target schematics, but independent schematic
copies remain incompatible with current studio-wide content-hash uniqueness.
Copying a model's required schematic dependency cannot retain a live source link.

**Resolution:** preflight every closure endpoint and action before creating records
or S3 objects. Reject unsupported required types until their copy support exists.
Require source read/download/copy and destination create permissions for every
included asset; omit optional out-of-closure links with a result summary.

**Acceptance:** a model requiring a schematic is rejected with no partial copy;
hidden/forbidden dependencies disclose no metadata. Source-independent models copy.

## R6 — P1 Process-local counters do not enforce studio upload limits

The plan describes per-studio limits and pending-byte reservations but leaves
their cross-process enforcement undefined. Each API process could admit the full
allowance; replacement could release bytes while shared files are still referenced.

**Resolution:** reserve pending counts/bytes and studio upload slots using shared
DB leases with owner/scope validation. Keep only worker slots process-local.
Release expired leases through reconciliation, not a TTL that loses cleanup state.
Budget previews/temporary disk, exports and pending replacements explicitly.

**Acceptance:** two processes cannot exceed studio/pending reservations; worker
death eventually releases slots without losing stored objects or committed links.

## R7 — P2 Permissions must survive managed-user edits

Current User/StudioUser schemas and `updateStudioUsers.js` explicitly list only
schematic/collection/profile groups. A pure permission helper does not persist new
grants, and stale admin payloads could clear them or broaden access.

**Resolution:** define explicit new read/write flags; extend schema persistence and
editor/server allowlists with the relevant feature package. Omitted groups retain
existing grants; unsupported keys cannot grant permissions. Missing managed-user
grants deny new actions. Use authenticated model identity, not just role text.

**Acceptance:** save legacy admin payloads without changing new grants; owner can
edit new grants; member cannot escalate or obtain model access via schematic flags.

## R8 — P2 P0 live audit blocks unrelated offline work

The sequence puts bucket inspection before all project foundations, while the
configured app identity may only have object permissions. Treating denied reads
as either safe or a universal implementation blocker is incorrect.

**Resolution:** distinguish offline P0 contracts from environment activation.
Proceed with verified offline code while keeping file capabilities false. Record
unknown checks and use an operator's read-only audit identity rather than silently
expanding runtime IAM. Storage inspection alone never asserts upload readiness.

**Acceptance:** denied metadata calls remain unknown; existing schematic services
and offline tests work; no env flag can activate an unimplemented file service.

## Implementation follow-up

Started P0: typed references/project filter contracts, strict separate limits,
permission rules, authenticated no-store capabilities with all new features false,
and a redacted read-only bucket audit. See backend
[preparation/runbook](../../../mc-schematic-manager-server/docs/studio-asset-platform.md).

Verification: 9 foundation tests passed with loopback access; 17 existing backend
metadata regression tests passed with mocked provider calls. Syntax, changed-file
whitespace and documentation link checks passed. No frontend source changed;
frontend build/browser suites were not run. The initial audit returned eight
`AccessDenied` responses. After user IAM/CORS updates, all eight metadata checks
resolve; GET/HEAD and Content-Disposition exposure match all four app origins.
Actual private/signed browser transfers, conditional/checksum writes and cleanup
still need verification. No AWS/DB configuration was changed by the agent.

P1 Project catalog APIs and persisted owner-managed grants are now implemented.
Catalog defaults off and has a separate readiness/capability gate. Direct schematic
assignment/scoped queries are now implemented with another default-off index gate;
UI remains pending. Creation has a unique retry identity, updates
and permission changes require revisions, and empty-project deletion keeps a
tombstone to prevent retry resurrection. Legacy user edits preserve project grants.

Verification: 22 project tests passed, including 13 real HTTP/auth/transaction
integration cases on an isolated local replica set, plus 9 platform checks.
Checks cover concurrent create/edit requests, assignment/deletion races under the
shared owner guard, contents guards, cross-studio rejection, permission/session
revocation and legacy grant preservation. No configured app DB or S3 data changed.
The 62 existing personal-state regression checks also passed on isolated local
databases; no checks were skipped. No frontend source was changed in this step.

Schematic scope follow-up: the mounted path inventory is recorded in the backend
runbook. Explicit single/batch assignment and captured project uploads share the
owner guard with project deletion. New queries filter Library/Favorites/Frequently
Used before count/page, including null/missing legacy scope, with snapshot reads.
Assignment preserves file bytes, FAWE timestamps, memberships and personal state;
it increments schematic version to invalidate stale review. Metadata PATCH rejects
project changes. New file/relation modules must extend these guards before activation.

Scope verification: 173-check regression run and final 16-check scope run passed
(174 distinct checks overall), none failed/skipped. Final scope coverage includes
500-item atomic assignment, concurrent moves/deletion, captured upload revalidation,
revoked grants/inactive studios, null/missing scope and legacy data preservation.
Tests used isolated local MongoDB and mocked FAWE/S3; no app environment activation
or frontend changes were included.
