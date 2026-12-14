import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseModelEntity, modelEntityPermission, modelEntityReturnPath } from '../src/lib/modelEntityContracts.ts';
const asset = { _id:'a'.repeat(24), studio_id:'b'.repeat(24), project_id:null, name:'Bone Dragon', description:'', kind:'entity', revision:0, created_at:'2026-12-14', last_updated:'2026-12-14', planned:true, file_count:0 };
test('model DTO validation rejects ambiguous IDs, metadata, and counters', () => {
  assert.equal(parseModelEntity(asset),asset);
  for (const fields of [{project_id:'none'},{kind:'schematic'},{revision:-1},{file_count:0.5},{planned:'true'},{name:null}]) assert.throws(()=>parseModelEntity({...asset,...fields}));
});
test('model permissions deny legacy schematic grants and require read with writes', () => {
  assert(modelEntityPermission({role:'owner'},'edit'));
  assert(!modelEntityPermission({role:'studio_user',permissions:{schematic:{edit_schematic:true}}},'edit'));
  assert(!modelEntityPermission({permissions:{model_entity:{edit:true}}},'edit'));
  assert(modelEntityPermission({permissions:{model_entity:{read:true,edit:true}}},'edit'));
});
test('return paths stay within model browsers and preserve search/page context', () => {
  const path='/projects/'+asset._id+'/models-entities?page=2&search=dragon';
  assert.equal(modelEntityReturnPath(path),path);
  for (const path of ['https://example.com','//example.com','/projects/'+asset._id+'/schematics','/library/models-entities/unknown']) assert.equal(modelEntityReturnPath(path),'/library/models-entities');
  assert.equal(modelEntityReturnPath(null,asset._id),'/projects/'+asset._id+'/models-entities');
});
