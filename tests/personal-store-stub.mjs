import { readFile } from 'node:fs/promises';
import ts from 'typescript';
export const membershipModuleURL = `data:text/javascript;base64,${Buffer.from(ts.transpileModule(
  await readFile(new URL('../src/lib/schematicMembershipWrites.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } },
).outputText).toString('base64')}`;
export const resolveMembershipImports = source => source.replace(/from "(?:\.\.\/lib\/|\.\/)?schematicMembershipWrites"/g, `from ${JSON.stringify(membershipModuleURL)}`);
// Existing feature suites isolate personal state; its behavior has its own suite.
export function stubPersonalImports(source) {
  return resolveMembershipImports(source).replace(/import \{[^}]*\} from "\.\/schematic_personal_store";/, `
    const useSchematicPersonalStore = { subscribe: () => () => {}, getState: () => ({ pending: new Set(), merge() {} }) };
    const capturePersonalRead = () => null;
    const personalReadCurrent = () => true;
    const personalReadScopeCurrent = () => true;
  `);
}
