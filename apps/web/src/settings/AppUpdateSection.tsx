import { appUpdater, useAppUpdate } from '../app-update';
import { isBusy } from '../app-updater';
import { AppUpdateActions } from './AppUpdateActions';

// Inside the Android app only: "Check for updates" and the in-app install.
export function AppUpdateSection() {
  const updater = appUpdater();
  const state = useAppUpdate(updater);
  if (!updater) {
    return null;
  }
  return (
    <section className="settings-section" aria-labelledby="app-update-heading">
      <h2 id="app-update-heading" className="section-title">
        Android app
      </h2>
      <div className="app-update">
        <button
          type="button"
          className="button"
          disabled={isBusy(state)}
          onClick={function check() {
            void updater.check(true);
          }}
        >
          Check for updates
        </button>
        <AppUpdateActions updater={updater} state={state} />
      </div>
    </section>
  );
}
