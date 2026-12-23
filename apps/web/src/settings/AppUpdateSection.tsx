import { useEffect, useState } from 'react';
import { appUpdater, useAppUpdate } from '../app-update';
import { isBusy } from '../app-updater';
import { installedAppInfo, isAndroidShell } from '../native';
import { AppUpdateActions } from './AppUpdateActions';

export function AppUpdateSection() {
  const updater = appUpdater();
  const state = useAppUpdate(updater);
  const android = isAndroidShell();
  const [version, setVersion] = useState('Checking…');

  useEffect(
    function loadInstalledVersion() {
      if (!android) return;
      let active = true;
      const info = installedAppInfo();
      if (info === null) {
        setVersion('Unavailable on this APK');
      } else {
        void info.then(
          function show({ versionName, versionCode }) {
            if (active) setVersion(`${versionName} (build ${versionCode})`);
          },
          function failed() {
            if (active) setVersion('Could not read the installed version');
          },
        );
      }
      return function cancel() {
        active = false;
      };
    },
    [android],
  );

  return (
    <section className="settings-section" aria-labelledby="app-update-heading">
      <h2 id="app-update-heading" className="section-title">
        Android app
      </h2>
      <div className="app-update">
        {android && (
          <dl className="list">
            <div className="list__row">
              <dt>Installed version</dt>
              <dd className="list__value">{version}</dd>
            </div>
          </dl>
        )}
        {updater ? (
          <>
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
          </>
        ) : (
          <a href="/api/app/download" className="button">
            Download APK
          </a>
        )}
      </div>
    </section>
  );
}
