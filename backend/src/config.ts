// All configuration comes from env vars, read once at startup. Secrets never
// leave the backend.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Sb1Client } from '@moneta/banking/sb1';

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  logLevel: string;
  gitSha: string;
  version: string;
  // Built web app, served same-origin. Absent in dev (Vite serves the UI).
  webRoot: string;
  // maily's address in the browser, for "open in maily" links. Not MAILY_URL:
  // that one is the bridge address only containers can reach (A9).
  mailyPublicUrl: string;
  mailyUrl: string;
  sb1: Sb1Client | null;
  bankingUrl: string;
}

function readVersion(): string {
  const pkgUrl = new URL('../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8')) as { version: string };
  return pkg.version;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 3047);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`PORT must be a positive integer, got ${env.PORT}`);
  }
  return {
    port,
    host: env.HOST ?? '0.0.0.0',
    dataDir: resolve(env.MONETA_DATA_DIR ?? './data'),
    logLevel: env.LOG_LEVEL ?? 'info',
    gitSha: env.GIT_SHA ?? '',
    version: readVersion(),
    webRoot: resolve(env.MONETA_WEB_ROOT ?? new URL('../public', import.meta.url).pathname),
    mailyPublicUrl: (env.MAILY_PUBLIC_URL ?? '').replace(/\/+$/, ''),
    sb1: loadSb1(env, port),
    bankingUrl: env.MONETA_BANKING_URL ?? '/banking',
    mailyUrl: (env.MAILY_URL ?? '').replace(/\/+$/, ''),
  };
}

function loadSb1(env: NodeJS.ProcessEnv, port: number): Sb1Client | null {
  const clientId = env.SB1_CLIENT_ID ?? '';
  const clientSecret = env.SB1_CLIENT_SECRET ?? '';
  if (clientId === '' || clientSecret === '') {
    return null;
  }
  return {
    clientId,
    clientSecret,
    redirectUri: env.SB1_REDIRECT_URI ?? `http://localhost:${port}/api/sb1/callback`,
    finInst: env.SB1_FIN_INST ?? '',
  };
}
