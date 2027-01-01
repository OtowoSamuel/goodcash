import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles.css';
import { captureReferral } from './lib/referral';
import { reportInviteLink } from './lib/inviteSteps';
import { PayPage } from './components/PayPage';
import { parseAskPath } from './lib/profile';

// A friend's link: remember it on this device until the first top-up
captureReferral();
reportInviteLink();

// Look for a new version every minute, so fixes reach people quickly instead of waiting for a restart
registerSW({
  immediate: true,
  onRegisteredSW(_url: string, registration: ServiceWorkerRegistration | undefined) {
    if (registration) setInterval(() => void registration.update().catch(() => undefined), 60_000);
  },
});

// goodcash.xyz/@name: someone asks for money. A small page of its own, not the whole app.
const ask = parseAskPath(window.location.pathname, window.location.search);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{ask ? <PayPage ask={ask} /> : <App />}</React.StrictMode>
);
