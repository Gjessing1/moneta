// Daily balance snapshots, one JSON file per day under the data dir (A6). Files are
// small and few (one a day), so reading them all for the history is fine for years.
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseSnapshot, type Snapshot } from '@moneta/banking/snapshots';

export interface SnapshotStore {
  save(snapshot: Snapshot): Promise<void>;
  list(): Promise<Snapshot[]>;
}

const FILE_NAME = /^\d{4}-\d{2}-\d{2}\.json$/;

export function fileSnapshotStore(dataDir: string): SnapshotStore {
  const dir = join(dataDir, 'snapshots');
  let pending = Promise.resolve();

  return {
    save(snapshot) {
      // The overview and background job can write the same day at the same time.
      const saved = pending.then(async function write() {
        await mkdir(dir, { recursive: true });
        const file = join(dir, `${snapshot.date}.json`);
        // Write then rename, so a crash mid-write can't leave a half day behind.
        const tmp = `${file}.tmp`;
        await writeFile(tmp, JSON.stringify(snapshot, null, 2) + '\n', { mode: 0o600 });
        await rename(tmp, file);
      });
      pending = saved.catch(function continueAfterFailure() {});
      return saved;
    },

    async list() {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return [];
        }
        throw err;
      }
      const snapshots: Snapshot[] = [];
      for (const name of names) {
        if (!FILE_NAME.test(name)) {
          continue;
        }
        try {
          const snapshot = parseSnapshot(JSON.parse(await readFile(join(dir, name), 'utf8')));
          if (snapshot) {
            snapshots.push(snapshot);
          }
        } catch {
          // A damaged day is skipped; the rest of the history still shows.
        }
      }
      return snapshots;
    },
  };
}

export function memorySnapshotStore(): SnapshotStore & { byDate: Map<string, Snapshot> } {
  const byDate = new Map<string, Snapshot>();
  return {
    byDate,
    async save(snapshot) {
      byDate.set(snapshot.date, snapshot);
    },
    async list() {
      return [...byDate.values()];
    },
  };
}
