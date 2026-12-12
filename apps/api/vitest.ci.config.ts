import { relative, sep } from 'node:path';
import { mergeConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import profile from './test-support/api-shard-profile.json';
import base from './vitest.config';

// #1631: per-file median Vitest endTime - startTime in the listed PR runs,
// rounded to seconds. Keep entries >= 15 s. The remaining REST and other
// files have medians of 5 s and 0 s. The per-file overhead is the median
// unused worker time (2 × Test API duration minus summed file times) per file.
const secondsByFile = new Map(Object.entries(profile.secondsByFile));

function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

class ApiSequencer extends BaseSequencer {
  override async shard(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (!shard) throw new Error('API partitioning requires --shard.');

    // The profile influences placement only. Vitest discovers the inventory
    // and applies the package's serial PostgreSQL exclusions before this call.
    const weighted = files.map((file) => {
      const path = relative(root, file.moduleId).split(sep).join('/');
      const seconds =
        secondsByFile.get(path) ??
        (path.endsWith('.rest.test.ts') ? profile.defaultRestSeconds : 0);
      return { file, path, seconds: seconds + profile.fileOverheadSeconds };
    });
    weighted.sort(
      (a, b) => b.seconds - a.seconds || comparePaths(a.path, b.path),
    );

    const parts = Array.from({ length: shard.count }, () => ({
      files: new Array<TestSpecification>(),
      seconds: 0,
    }));
    for (const { file, seconds } of weighted) {
      const next = parts.reduce((a, b) => (a.seconds <= b.seconds ? a : b));
      next.files.push(file);
      next.seconds += seconds;
    }
    const selected = parts[shard.index - 1];
    if (!selected?.files.length)
      throw new Error('API partitioning produced an empty shard.');
    return selected.files;
  }
}

export default mergeConfig(base, {
  test: {
    globalSetup: ['./test-support/ci-rest-template.ts'],
    sequence: { sequencer: ApiSequencer },
  },
});
