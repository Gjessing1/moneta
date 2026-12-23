import { useEffect } from 'react';
import { appUpdater, useAppUpdate } from '../app-update';
import { isBusy } from '../app-updater';
import { AppUpdateActions } from '../settings/AppUpdateActions';

// Checks once when the app opens and speaks up only while a newer APK is on offer or installing.
// A manual check's answer ("up to date") belongs to Settings, where the button is.
export function AppUpdateBanner({ hidden }: { hidden: boolean }) {
  const updater = appUpdater();
  const state = useAppUpdate(updater);

  useEffect(
    function checkOnOpen() {
      void updater?.check(false);
    },
    [updater],
  );

  const quiet =
    state.phase === 'idle' ||
    state.phase === 'checking' ||
    state.phase === 'upToDate' ||
    state.phase === 'checkFailed';
  if (!updater || quiet || hidden) {
    return null;
  }
  return (
    <aside className="app-update app-update--banner" role="status">
      <AppUpdateActions updater={updater} state={state} />
      {!isBusy(state) && (
        <button
          type="button"
          className="button"
          onClick={function dismiss() {
            updater.dismiss();
          }}
        >
          Not now
        </button>
      )}
    </aside>
  );
}
