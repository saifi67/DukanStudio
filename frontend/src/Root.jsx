// Chooses between the marketing landing page and the Studio app.
// The app opens at /app, or whenever a job id is present (?job=... or a saved
// job in localStorage), so refresh recovery keeps working.

import { useCallback, useEffect, useState } from 'react';
import App from './App.jsx';
import Landing from './components/Landing.jsx';

const APP_PATH = '/app';

function hasSavedJob() {
  try {
    if (new URLSearchParams(window.location.search).get('job')) return true;
    return Boolean(window.localStorage.getItem('dukaanstudio.jobId'));
  } catch {
    return false;
  }
}

const inApp = () => window.location.pathname.startsWith(APP_PATH) || hasSavedJob();

export default function Root() {
  const [showApp, setShowApp] = useState(inApp);

  useEffect(() => {
    const onPop = () => setShowApp(inApp());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const start = useCallback(() => {
    window.history.pushState({}, '', APP_PATH);
    window.scrollTo(0, 0);
    setShowApp(true);
  }, []);

  return showApp ? <App /> : <Landing onStart={start} />;
}
