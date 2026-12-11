import { test } from "node:test";
import assert from "node:assert/strict";
import { assetTypes } from "../src/lib/assetTypes.ts";
import {
  parseProject,
  compareProjects,
  platformLocation,
  projectPermission,
} from "../src/lib/projectContracts.ts";
const project = {
  _id: "a".repeat(24),
  studio_id: "b".repeat(24),
  name: "Bone Kingdom",
  description: "",
  is_pinned: false,
  revision: 0,
  created_at: "2026-12-11",
  last_updated: "2026-12-11",
};
test("asset registry keeps data keys separate from routes and labels", () => {
  assert.deepEqual(Object.keys(assetTypes), ["schematic", "model_entity"]);
  assert.equal(assetTypes.model_entity.label, "Models & Entities");
  assert.equal(assetTypes.model_entity.segment, "models-entities");
});
test("project DTO requires stable identity and a guarded revision", () => {
  assert.equal(parseProject(project), project);
  for (const value of [
    null,
    {},
    { ...project, _id: "../path" },
    { ...project, revision: -1 },
    { ...project, revision: 0.5 },
    { ...project, name: null },
    { ...project, is_pinned: "true" },
  ])
    assert.throws(() => parseProject(value));
});
test("legacy projects default unpinned and pins sort before recency", () => {
  const { is_pinned, ...legacy } = project;
  assert.equal(parseProject(legacy).is_pinned, false);
  assert.equal(is_pinned, false);
  const pinned = {
    ...project,
    _id: "c".repeat(24),
    is_pinned: true,
    created_at: "2020-01-01",
  };
  const recent = { ...project, _id: "d".repeat(24), created_at: "2026-12-12" };
  assert.deepEqual(
    [project, recent, pinned].sort(compareProjects).map((row) => row._id),
    [pinned._id, recent._id, project._id],
  );
});
test("remembered locations reject external, asset and legacy collection destinations", () => {
  for (const path of [
    "/library",
    `/projects/${project._id}/schematics`,
    "/library/favorites",
  ])
    assert.equal(platformLocation(JSON.stringify(path)), path);
  assert.equal(platformLocation(JSON.stringify("/projects")), "/library");
  assert.equal(
    platformLocation(JSON.stringify(`/projects/${project._id}`)),
    `/projects/${project._id}/schematics`,
  );
  for (const value of [
    '"https://example.test"',
    '"//example.test"',
    '"/library/collections/old"',
    '{"view":"collection"}',
    '"/projects/invalid"',
    "broken",
  ])
    assert.equal(platformLocation(value), "/library");
});
test("project permissions never inherit collection or schematic grants", () => {
  assert.equal(projectPermission({ role: "owner" }, "edit"), true);
  assert.equal(
    projectPermission(
      {
        role: "studio_user",
        permissions: {
          schematic: { edit_schematic: true },
          collection: { edit_collection: true },
        },
      },
      "edit",
    ),
    false,
  );
  assert.equal(
    projectPermission(
      { role: "studio_user", permissions: { project: { read: true } } },
      "read",
    ),
    true,
  );
  assert.equal(projectPermission(null, "read"), false);
});
