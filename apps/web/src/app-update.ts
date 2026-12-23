import { useSyncExternalStore } from 'react';
import { AppUpdater, parseRelease, type AppRelease, type UpdateState } from './app-updater';
import { nativeInstaller } from './native';

let updater: AppUpdater | null | undefined;

/** Null where nothing can be updated: in a browser, and on an APK without the installer. */
export function appUpdater(): AppUpdater | null {
  if (updater !== undefined) {
    return updater;
  }
  const shell = nativeInstaller();
  if (shell === null) {
    updater = null;
    return updater;
  }
  updater = new AppUpdater({
    shell,
    installedVersionCode: async () => (await shell.getInfo()).versionCode,
    fetchRelease: fetchPublishedRelease,
  });
  return updater;
}

async function fetchPublishedRelease(): Promise<AppRelease | null> {
  const response = await fetch('/api/app/version', { cache: 'no-store' });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return parseRelease(await response.json(), window.location.origin);
}

const IDLE: UpdateState = { phase: 'idle' };

export function useAppUpdate(subject: AppUpdater | null): UpdateState {
  return useSyncExternalStore(
    function subscribe(onChange) {
      return subject ? subject.subscribe(onChange) : function none() {};
    },
    function snapshot() {
      return subject ? subject.getState() : IDLE;
    },
  );
}
