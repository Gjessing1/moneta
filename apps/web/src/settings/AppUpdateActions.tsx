import { describeUpdate, type AppUpdater, type UpdateState } from '../app-updater';

// The status line and the one button that moves the update on; shared by Settings and the banner.
export function AppUpdateActions({ updater, state }: { updater: AppUpdater; state: UpdateState }) {
  const status = describeUpdate(state, 'Moneta');
  return (
    <>
      {status !== '' && <p className="note">{status}</p>}
      {state.phase === 'downloading' && (
        <progress className="app-update__progress" max={100} value={state.percent} />
      )}
      {(state.phase === 'available' || state.phase === 'failed') && (
        <button
          type="button"
          className="button button--primary"
          onClick={function install() {
            void updater.install();
          }}
        >
          Update
        </button>
      )}
      {state.phase === 'needsPermission' && (
        <button
          type="button"
          className="button button--primary"
          onClick={function allow() {
            void updater.openInstallSettings();
          }}
        >
          Allow installing
        </button>
      )}
    </>
  );
}
