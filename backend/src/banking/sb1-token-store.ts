// Keeps the SpareBank 1 tokens in the data dir (A6), so a restart doesn't need a new
// bank login for the 30 days the refresh token lasts. The file grants access to bank
// accounts, so only the owner may read it.
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TokenSet } from '@moneta/banking/sb1';

export interface TokenStore {
  load(): Promise<TokenSet | null>;
  save(tokens: TokenSet): Promise<void>;
  clear(): Promise<void>;
}

export function fileTokenStore(dataDir: string): TokenStore {
  const file = join(dataDir, 'sb1-tokens.json');

  return {
    async load() {
      try {
        return JSON.parse(await readFile(file, 'utf8')) as TokenSet;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return null;
        }
        throw err;
      }
    },

    async save(tokens) {
      await mkdir(dataDir, { recursive: true });
      // Write then rename, so a crash mid-write can't leave a half file behind.
      const tmp = `${file}.tmp`;
      await writeFile(tmp, JSON.stringify(tokens, null, 2) + '\n', { mode: 0o600 });
      await chmod(tmp, 0o600);
      await rename(tmp, file);
    },

    async clear() {
      await rm(file, { force: true });
    },
  };
}
