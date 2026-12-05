import { relative, sep } from 'node:path';
import { mergeConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import profile from './test-support/api-duration-pilot.json';
import base from './vitest.config';

const millisecondsByFile = new Map(Object.entries(profile.millisecondsByFile));

type Shard = {
  files: TestSpecification[];
  estimatedMilliseconds: number;
};

class DurationBalancedApiSequencer extends BaseSequencer {
  override async shard(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard;
    if (!shard) throw new Error('The API scheduling pilot requires --shard.');

    const weighted = files.map((file) => {
      const path = relative(this.ctx.config.root, file.moduleId)
        .split(sep)
        .join('/');
      const milliseconds =
        millisecondsByFile.get(path) ?? profile.defaultMilliseconds;
      return { file, path, milliseconds };
    });
    weighted.sort(
      (left, right) =>
        right.milliseconds - left.milliseconds ||
        left.path.localeCompare(right.path),
    );

    const shards = Array.from({ length: shard.count }, (): Shard => ({
      files: [],
      estimatedMilliseconds: 0,
    }));
    // Vitest supplies the discovered files after applying the package excludes.
    for (const { file, milliseconds } of weighted) {
      const next = shards.reduce((least, current) =>
        current.estimatedMilliseconds < least.estimatedMilliseconds
          ? current
          : least,
      );
      next.files.push(file);
      next.estimatedMilliseconds += milliseconds;
    }
    const selected = shards[shard.index - 1];
    if (!selected?.files.length)
      throw new Error('The API scheduling pilot produced an empty shard.');
    return selected.files;
  }
}

export default mergeConfig(base, {
  test: { sequence: { sequencer: DurationBalancedApiSequencer } },
});
