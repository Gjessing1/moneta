import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk/wght.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/frame.css';
import './styles/screens.css';
import './styles/archive.css';
import './styles/document.css';
import { App } from './App';
import { legacyBankingPath } from './banking/route';

const legacyPath = legacyBankingPath(window.location.pathname, window.location.hash);
if (legacyPath !== null) window.history.replaceState(window.history.state, '', legacyPath);

const root = document.getElementById('root');
if (!root) {
  throw new Error('#root missing from index.html');
}
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(function reportRegistrationError(error) {
    console.warn('Moneta could not register its offline page.', error);
  });
}
