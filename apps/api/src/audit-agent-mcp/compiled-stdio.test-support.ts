import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';

/** Both stdio test suites start the same compiled bridge in a real Node process. */
export async function compileStdioEntry(): Promise<{
  entry: string;
  cleanup: () => Promise<void>;
}> {
  const directory = await mkdtemp(join(tmpdir(), 'prisma-audit-agent-stdio-'));
  const cleanup = () => rm(directory, { recursive: true, force: true });
  try {
    for (const name of [
      'audit-agent-mcp/configuration',
      'audit-agent-mcp/wire',
      'audit-agent-mcp/protocol',
      'audit-agent-mcp/rest-client',
      'audit-agent-mcp/server',
      'audit-agent-mcp/stdio.main',
      'audit-assistance/dossier-name-search',
      'audit-assistance/draft-field-key',
    ]) {
      const fileName = resolve('src', `${name}.ts`);
      const source = await readFile(fileName, 'utf8');
      const compiled = transpileModule(source, {
        fileName,
        compilerOptions: {
          module: ModuleKind.CommonJS,
          target: ScriptTarget.ES2023,
          esModuleInterop: true,
        },
      });
      const compiledFile = join(directory, `${name}.js`);
      await mkdir(dirname(compiledFile), { recursive: true });
      await writeFile(compiledFile, compiled.outputText);
    }
    // A junction needs no Windows symlink privilege; other platforms ignore the type.
    await symlink(
      resolve('node_modules'),
      join(directory, 'node_modules'),
      'junction',
    );
  } catch (error) {
    await cleanup();
    throw error;
  }
  return {
    entry: join(directory, 'audit-agent-mcp', 'stdio.main.js'),
    cleanup,
  };
}
