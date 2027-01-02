import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';

import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';

import './app.css';
import { router } from '@/router';
import { initAnalytics } from '@/features/analytics/analytics';
import { initAccountActivity } from '@/features/analytics/accountActivity';
import { initMetrica } from '@/features/analytics/metrica';
import { captureAttribution } from '@/features/analytics/attribution';
import { initPwaInstall } from '@/features/pwa/install';
import { initAppUpdate } from '@/features/pwa/update';
import { initFeedback } from '@/features/feedback/service';
import { initUpdates } from '@/content/course-updates';
import { connectCourseFiles } from '@/content/course-files';
import { initSync } from '@/features/sync/run';
import { isMirrorHost, migrateThenRedirect } from '@/features/migration/sender';
import {
  isReceiverPath,
  receiveMigration,
} from '@/features/migration/receiver';
import { connectCaptureLinks } from '@/features/capture/native';

// Migration hooks run BEFORE the app boots, so neither the .online sender nor the .ru receiver
// registers a service worker or logs analytics for what is only a data-handoff hop.
// `?stay` is an escape hatch: open the .online mirror WITHOUT migrating/redirecting (support/debug).
const stayOnMirror = new URLSearchParams(location.search).has('stay');
if (isMirrorHost() && !stayOnMirror) {
  // .online mirror: carry this origin's data to canonical .ru, then redirect.
  void migrateThenRedirect();
} else if (isReceiverPath()) {
  // .ru receiver (served as index.html at /migrate): import the handed-off snapshot, then redirect.
  void receiveMigration();
} else {
  const rootEl = document.getElementById('root');
  if (!rootEl) throw new Error('Root element #root not found');

  // Capture first-touch acquisition (utm/referrer) BEFORE init, so Metrica's userParams get it.
  captureAttribution();
  initAnalytics();
  initAccountActivity();
  initMetrica();
  initPwaInstall();
  initAppUpdate();
  initFeedback();
  initSync();

  const render = () =>
    createRoot(rootEl).render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>
    );
  void connectCaptureLinks((path) => router.navigate(path))
    .catch(() => {})
    .finally(async () => {
      await initUpdates().catch(() => undefined);
      connectCourseFiles();
      render();
    });
}
