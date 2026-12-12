import React, {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

interface IndicatorRect {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

/**
 * Horizontal / wrapping navigation container with a smoothly gliding bottom underline
 * tracking the active `[aria-current="page"]` button.
 */
export const SlidingUnderlineNav: React.FC<{
  className?: string;
  ariaLabel: string;
  activeKey: string;
  children: React.ReactNode;
}> = ({ className = '', ariaLabel, activeKey, children }) => {
  const navRef = useRef<HTMLElement | null>(null);
  const readyTimerRef = useRef<number | null>(null);
  const hasMeasuredRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [rect, setRect] = useState<IndicatorRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 2,
    visible: false,
  });

  const measure = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const activeEl = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!activeEl) {
      setRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const x = activeEl.offsetLeft;
    const y = activeEl.offsetTop + activeEl.offsetHeight - 2;
    const width = activeEl.offsetWidth;

    setRect((prev) => {
      if (prev.x === x && prev.y === y && prev.width === width && prev.visible) {
        return prev;
      }
      return { x, y, width, height: 2, visible: width > 0 };
    });

    if (!hasMeasuredRef.current && width > 0) {
      hasMeasuredRef.current = true;
      readyTimerRef.current = window.requestAnimationFrame(() => {
        setReady(true);
      });
    }
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [activeKey, children, measure]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const onResize = () => measure();
    window.addEventListener('resize', onResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(nav);
      nav.querySelectorAll<HTMLElement>('button, a').forEach((el) => ro?.observe(el));
    }

    if (typeof document !== 'undefined' && 'fonts' in document) {
      void document.fonts.ready.then(() => measure()).catch(() => undefined);
    }

    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      if (readyTimerRef.current !== null) {
        window.cancelAnimationFrame(readyTimerRef.current);
      }
    };
  }, [activeKey, children, measure]);

  return (
    <nav
      ref={navRef}
      className={`${className} has-sliding-indicator`.trim()}
      aria-label={ariaLabel}
    >
      {children}
      <span
        aria-hidden="true"
        className={`ed-sliding-indicator ${ready ? 'is-ready' : ''} ${rect.visible ? 'is-visible' : ''}`}
        style={{
          width: `${rect.width}px`,
          transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
        }}
      />
    </nav>
  );
};

/**
 * Secondary sub-tab bar (`.ed-subtabs`) with a smoothly gliding dark pill background
 * tracking the active `[aria-selected="true"]` tab button.
 */
export const SlidingSubtabs: React.FC<{
  className?: string;
  ariaLabel: string;
  activeKey: string;
  children: React.ReactNode;
}> = ({ className = 'ed-subtabs', ariaLabel, activeKey, children }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hasMeasuredRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [rect, setRect] = useState<IndicatorRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    visible: false,
  });

  const measure = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const activeEl = wrap.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!activeEl) {
      setRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const x = activeEl.offsetLeft;
    const y = activeEl.offsetTop;
    const width = activeEl.offsetWidth;
    const height = activeEl.offsetHeight;

    setRect((prev) => {
      if (
        prev.x === x &&
        prev.y === y &&
        prev.width === width &&
        prev.height === height &&
        prev.visible
      ) {
        return prev;
      }
      return { x, y, width, height, visible: width > 0 && height > 0 };
    });

    if (!hasMeasuredRef.current && width > 0) {
      hasMeasuredRef.current = true;
      window.requestAnimationFrame(() => setReady(true));
    }
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [activeKey, children, measure]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(wrap);
      wrap.querySelectorAll<HTMLElement>('[role="tab"], button').forEach((el) => ro?.observe(el));
    }

    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [activeKey, children, measure]);

  return (
    <div
      ref={wrapRef}
      className={`${className} has-glider`.trim()}
      role="tablist"
      aria-label={ariaLabel}
    >
      <span
        aria-hidden="true"
        className={`ed-subtabs-glider ${ready ? 'is-ready' : ''} ${rect.visible ? 'is-visible' : ''}`}
        style={{
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
        }}
      />
      {children}
    </div>
  );
};

/**
 * Keeps modal/overlay DOM mounted briefly on close so exit animations can play cleanly.
 */
export function useAnimatedPresence(
  open: boolean,
  exitDurationMs = 185
): { shouldRender: boolean; isClosing: boolean } {
  const [shouldRender, setShouldRender] = useState(open);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setShouldRender(true);
      setIsClosing(false);
      return;
    }
    if (!shouldRender) return;
    setIsClosing(true);
    const timer = window.setTimeout(() => {
      setShouldRender(false);
      setIsClosing(false);
    }, exitDurationMs);
    return () => window.clearTimeout(timer);
  }, [open, shouldRender, exitDurationMs]);

  return { shouldRender: open || shouldRender, isClosing: !open && isClosing };
}

let activeScrollLocks = 0;
let savedBodyOverflow = '';

/**
 * Reference-counted body scroll lock safe across overlapping modal handoffs.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined') return;
    if (activeScrollLocks === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeScrollLocks += 1;
    return () => {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        document.body.style.overflow = savedBodyOverflow;
      }
    };
  }, [locked]);
}

/**
 * Progressively expands the rendered item count after mount so large lists
 * (e.g. 100+ cards or 400+ table rows) do not stall the opening frames of
 * tab and hero transitions. Search/filtering still runs over the full dataset.
 */
export function useProgressiveCount(
  total: number,
  initialCount: number,
  batchSize: number,
  initialDelayMs = 310
): number {
  const [limit, setLimit] = useState(initialCount);

  useEffect(() => {
    if (total <= limit) return;
    let cancelled = false;
    let rafId: number | null = null;
    const delay = limit <= initialCount ? initialDelayMs : 16;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        startTransition(() => {
          setLimit((prev) => Math.min(total, prev + batchSize));
        });
      });
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [total, limit, initialCount, batchSize, initialDelayMs]);

  return Math.min(total, limit);
}
