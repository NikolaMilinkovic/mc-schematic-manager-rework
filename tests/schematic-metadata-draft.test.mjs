import test from 'node:test';
import assert from 'node:assert/strict';
import { fillEmptyMetadata } from '../src/lib/schematicMetadataDraft.ts';

const empty = () => ({ name: '', description: '', tag_ids: [] });
const generated = { name: 'Pine Tree', description: 'Layered foliage.', tag_ids: ['tree'] };

test('fills empty and whitespace-only fields', () => {
  assert.deepEqual(fillEmptyMetadata(empty(), empty(), generated), generated);
  assert.deepEqual(fillEmptyMetadata({ name: ' ', description: '\n', tag_ids: [] }, empty(), generated), generated);
});

test('preserves each existing field independently', () => {
  for (const field of ['name', 'description', 'tag_ids']) {
    const initial = { ...empty(), [field]: field === 'tag_ids' ? ['manual-tag'] : 'Manual value' };
    const result = fillEmptyMetadata(initial, initial, generated);
    assert.deepEqual(result[field], initial[field]);
    for (const other of ['name', 'description', 'tag_ids'].filter(key => key !== field)) assert.deepEqual(result[other], generated[other]);
  }
});

test('edits made while generation runs always win', () => {
  const edited = { name: 'My Tree', description: 'My notes', tag_ids: ['mine'] };
  assert.deepEqual(fillEmptyMetadata(edited, empty(), generated), edited);
});

test('fields present when generation started stay untouched even if later cleared', () => {
  assert.deepEqual(fillEmptyMetadata(empty(), generated, generated), empty());
});

test('no-match tags stay empty; inputs are not mutated', () => {
  const initial = empty(), current = empty(), suggestion = { ...generated, tag_ids: [] };
  assert.deepEqual(fillEmptyMetadata(current, initial, suggestion), suggestion);
  assert.deepEqual(initial, empty());
  assert.deepEqual(current, empty());
});
