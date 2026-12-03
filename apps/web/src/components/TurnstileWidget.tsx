import React, { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'timeout-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const SCRIPT_ID = 'cf-turnstile-script';
let scriptPromise: Promise<void> | null = null;

function ensureTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const handleError = (msg: string) => {
      scriptPromise = null;
      reject(new Error(msg));
    };
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => handleError('Failed to load Turnstile'), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => handleError('Failed to load Turnstile widget script.');
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export const TurnstileWidget: React.FC<{
  action: 'proposal_submit' | 'review_submit' | 'register';
  resetNonce: number;
  onTokenChange: (token: string) => void;
}> = ({ action, resetNonce, onTokenChange }) => {
  const siteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  const isDevBypass = !siteKey && import.meta.env.DEV;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (isDevBypass) {
      onTokenChangeRef.current('dev-turnstile-bypass');
      return;
    }
    if (!siteKey) {
      setLoadError('Turnstile site key (VITE_TURNSTILE_SITE_KEY) is not configured.');
      onTokenChangeRef.current('');
      return;
    }

    let cancelled = false;
    setLoadError(null);
    onTokenChangeRef.current('');

    ensureTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          window.turnstile.remove(widgetIdRef.current);
          widgetIdRef.current = null;
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: 'light',
          callback: (token) => {
            setLoadError(null);
            onTokenChangeRef.current(token);
          },
          'expired-callback': () => onTokenChangeRef.current(''),
          'timeout-callback': () => onTokenChangeRef.current(''),
          'error-callback': () => {
            onTokenChangeRef.current('');
            setLoadError('Verification challenge failed to load. Please refresh.');
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load verification widget.');
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, action, isDevBypass]);

  useEffect(() => {
    if (resetNonce === 0) return;
    if (isDevBypass) {
      onTokenChangeRef.current('dev-turnstile-bypass');
      return;
    }
    if (widgetIdRef.current && window.turnstile) {
      onTokenChangeRef.current('');
      window.turnstile.reset(widgetIdRef.current);
    }
  }, [resetNonce, isDevBypass]);

  if (isDevBypass) {
    return (
      <div className="ed-small ed-faint" style={{ padding: '6px 10px', border: '1px dashed var(--ed-line)', borderRadius: '6px' }}>
        Local dev mode · Turnstile human verification auto-satisfied
      </div>
    );
  }

  return (
    <div className="ed-stack" style={{ gap: '6px' }}>
      <div ref={containerRef} style={{ minHeight: '65px' }} />
      {loadError && <span className="ed-field-error">{loadError}</span>}
    </div>
  );
};
