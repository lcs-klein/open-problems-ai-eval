import React, { Suspense, lazy, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import '@fontsource/libre-baskerville/400.css';
import '@fontsource/libre-baskerville/400-italic.css';
import '@fontsource/libre-baskerville/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '../../../packages/ui/src/styles.css';
import { PublicApp } from './public/PublicApp';

let adminModulePromise: Promise<{ default: React.ComponentType<{ onGoPublic: () => void }> }> | null =
  null;

function loadAdminModule() {
  if (!adminModulePromise) {
    adminModulePromise = import('./admin/AdminApp').then((m) => ({ default: m.AdminApp }));
  }
  return adminModulePromise;
}

export function preloadAdminWorkbench(): void {
  void loadAdminModule().catch(() => undefined);
}

// Strict code-splitting: admin UI code loads only when visiting /admin* (or preloaded by an admin)
const AdminApp = lazy(loadAdminModule);

type DocumentWithVT = Document & {
  startViewTransition?: (cb: () => void) => unknown;
};

export function navigatePath(nextPath: string): void {
  if (window.location.pathname === nextPath) return;

  const commitNavigation = () => {
    window.history.pushState(null, '', nextPath);
    window.scrollTo({ top: 0 });
    flushSync(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
  };

  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const doc = document as DocumentWithVT;

  if (!prefersReduced && typeof doc.startViewTransition === 'function') {
    doc.startViewTransition(commitNavigation);
  } else {
    commitNavigation();
  }
}

const RootRouter: React.FC = () => {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');

  if (isAdmin) {
    return (
      <Suspense
        fallback={
          <div className="ed-shell">
            <main className="ed-container ed-portal-stage" style={{ paddingTop: '64px' }}>
              <div className="ed-panel">
                <p className="ed-muted">Loading Editorial Workbench…</p>
              </div>
            </main>
          </div>
        }
      >
        <AdminApp onGoPublic={() => navigatePath('/')} />
      </Suspense>
    );
  }

  return (
    <PublicApp
      onGoAdmin={() => navigatePath('/admin')}
      onPreloadAdmin={preloadAdminWorkbench}
    />
  );
};

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootRouter />
  </React.StrictMode>
);
