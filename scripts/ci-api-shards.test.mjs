import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../apps/api/', import.meta.url));
const requireApi = createRequire(join(root, 'package.json'));
const { createVitest, parseCLI } = await import(
  pathToFileURL(requireApi.resolve('vitest/node')).href
);
const { scripts } = requireApi('./package.json');
const parallel = parseCLI(scripts['test:parallel']);
const serial = parseCLI(scripts['test:postgres:serial']);

async function apiContext(t) {
  const ctx = await createVitest('test', {
    root,
    ...parallel.options,
    config: join(root, 'vitest.ci.config.ts'),
    shard: '1/6',
    watch: false,
  });
  t.after(() => ctx.close());
  return ctx;
}

// Vitest list --filesOnly bypasses sharding. Apply the configured sequencer
// to the actual discovered specifications, as Vitest does before execution.
async function partition(ctx, files, count) {
  const parts = [];
  for (let index = 1; index <= count; index++) {
    ctx.config.shard = { index, count };
    const sequencer = new ctx.config.sequence.sequencer(ctx);
    const part = await sequencer.shard(files);
    assert.ok(part.length > 0);
    parts.push(
      part.map(({ moduleId }) => relative(root, moduleId).split(sep).join('/')),
    );
  }
  return parts;
}

test('the six API shards and the serial PostgreSQL group cover the complete Vitest inventory exactly once', async (t) => {
  const ctx = await apiContext(t);
  const base = await createVitest('test', { root, watch: false });
  t.after(() => base.close());
  const all = await base.globTestSpecifications();
  const files = await ctx.globTestSpecifications(parallel.filter);
  const parts = await partition(ctx, files, 6);
  assert.equal(serial.options.fileParallelism, false);
  assert.deepEqual(
    serial.filter.toSorted(),
    parallel.options.exclude.toSorted(),
  );
  assert.deepEqual(
    [...parts.flat(), ...serial.filter].toSorted(),
    all
      .map(({ moduleId }) => relative(root, moduleId).split(sep).join('/'))
      .sort(),
  );
  assert.deepEqual(await partition(ctx, files.toReversed(), 6), parts);
});

test('API shards separate long files and assign new or renamed tests deterministically', async (t) => {
  const ctx = await apiContext(t);
  const paths = [
    'src/contract/contract.rest.test.ts',
    'src/offer/offer.rest.test.ts',
    'src/new.rest.test.ts',
    'src/renamed.test.ts',
  ];
  const files = paths.map((path) => ({ moduleId: join(root, path) }));
  assert.deepEqual(await partition(ctx, files.toReversed(), 2), [
    [paths[0]],
    paths.slice(1),
  ]);
  await assert.rejects(partition(ctx, files, 5), /empty shard/);
});
