import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyMembershipDraft, rememberMembership, isDraftMember, toggleMembership,
  discardUnavailableAdditions,
} from '../src/pages/collections/components/collection_details/membershipDraft.ts';

const row = (id, isInCollection) => ({ _id: String(id), isInCollection });

test('paging/search baselines and toggles produce only intended deltas', () => {
  let draft = rememberMembership(emptyMembershipDraft(), [row('member', true)]);
  draft = toggleMembership(draft, 'member');
  draft = rememberMembership(draft, [row('new', false)]);
  draft = toggleMembership(draft, 'new');
  draft = rememberMembership(draft, [row('member', false), row('new', true)]);
  assert.deepEqual([...draft.added], ['new']);
  assert.deepEqual([...draft.removed], ['member']);
  assert.equal(draft.baseline.get('member'), true);
  assert.equal(isDraftMember(draft, 'member'), false);
  assert.equal(isDraftMember(draft, 'new'), true);
  draft = toggleMembership(draft, 'new');
  draft = toggleMembership(draft, 'member');
  assert.equal(draft.added.size + draft.removed.size, 0);
});

test('500-change cap blocks growth, permits undo, then permits a new choice', () => {
  let draft = rememberMembership(emptyMembershipDraft(), Array.from({ length: 501 }, (_, i) => row(i, false)));
  for (let i = 0; i < 500; i++) draft = toggleMembership(draft, String(i));
  assert.equal(draft.added.size, 500);
  assert.equal(toggleMembership(draft, '500'), null);
  draft = toggleMembership(draft, '0');
  assert.equal(draft.added.size, 499);
  draft = toggleMembership(draft, '500');
  assert.equal(draft.added.size, 500);
  assert.equal(draft.added.has('0'), false);
});

test('unavailable additions are discarded without losing valid changes or removals', () => {
  let draft = rememberMembership(emptyMembershipDraft(), [row('gone', false), row('valid', false), row('remove', true)]);
  for (const id of ['gone', 'valid', 'remove']) draft = toggleMembership(draft, id);
  draft = discardUnavailableAdditions(draft, ['gone', 'remove', 'unrelated']);
  assert.deepEqual([...draft.added], ['valid']);
  assert.deepEqual([...draft.removed], ['remove']);
  assert.equal(draft.baseline.has('gone'), false);
  assert.equal(draft.baseline.get('remove'), true);
});

test('viewing 250 members without editing never creates a replacement payload', () => {
  let draft = emptyMembershipDraft();
  for (let page = 0; page < 3; page++) {
    draft = rememberMembership(draft, Array.from({ length: page === 2 ? 50 : 100 }, (_, i) => row(page * 100 + i, true)));
  }
  assert.equal(draft.baseline.size, 250);
  assert.equal(draft.added.size + draft.removed.size, 0);
  assert.equal(emptyMembershipDraft().baseline.size, 0);
});
