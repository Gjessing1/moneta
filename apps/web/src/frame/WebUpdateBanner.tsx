import { useEffect, useState } from 'react';

const buildSha = import.meta.env.VITE_MONETA_GIT_SHA;
const CHECK_INTERVAL = 60_000;

export function WebUpdateBanner() {
  const [available, setAvailable] = useState(false);

  useEffect(
    function watchForDeploys() {
      if (!buildSha || available) return;
      const controller = new AbortController();
      let checking = false;

      async function check() {
        if (checking || document.visibilityState !== 'visible') return;
        checking = true;
        try {
          const response = await fetch('/api/health', {
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!response.ok) return;
          const report = (await response.json()) as { gitSha?: unknown } | null;
          const gitSha = report?.gitSha;
          if (!controller.signal.aborted && typeof gitSha === 'string' && gitSha !== '') {
            setAvailable(gitSha !== buildSha);
          }
        } catch {
          // An offline connection or an expired SSO session can recover on a later check.
        } finally {
          checking = false;
        }
      }

      void check();
      const timer = window.setInterval(check, CHECK_INTERVAL);
      window.addEventListener('focus', check);
      document.addEventListener('visibilitychange', check);
      return function stop() {
        controller.abort();
        window.clearInterval(timer);
        window.removeEventListener('focus', check);
        document.removeEventListener('visibilitychange', check);
      };
    },
    [available],
  );

  if (!available) return null;
  return (
    <aside className="app-update app-update--banner" aria-label="Moneta update">
      <p className="note" role="status">
        A new version of Moneta is available.
      </p>
      <button
        type="button"
        className="button"
        onClick={function reload() {
          window.location.reload();
        }}
      >
        Reload Moneta
      </button>
    </aside>
  );
}
