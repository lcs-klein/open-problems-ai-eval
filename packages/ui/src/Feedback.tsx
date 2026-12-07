import React, { useCallback, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  XIcon,
} from './Icons';
import { useAnimatedPresence, useBodyScrollLock } from './Motion';

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export const CopyButton: React.FC<{
  text: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  onCopied?: () => void;
}> = ({
  text,
  label = 'Copy',
  copiedLabel = 'Copied',
  className = 'ed-btn',
  onCopied,
}) => {
  const [copied, setCopied] = useState(false);

  const handleClick = async () => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      onCopied?.();
    }
  };

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  return (
    <button type="button" className={className} onClick={handleClick}>
      {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
};

export const Toast: React.FC<{
  message: string | null;
  onDismiss: () => void;
}> = ({ message, onDismiss }) => {
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(onDismiss, 2800);
    return () => window.clearTimeout(t);
  }, [message, onDismiss]);

  if (!message) return null;
  return (
    <div className="ed-toast" role="status" aria-live="polite">
      <CheckIcon size={14} />
      <span>{message}</span>
    </div>
  );
};

export const CollapsibleGuideStrip: React.FC<{
  lead: string;
  summary: string;
  openLabel: string;
  closeLabel: string;
  defaultOpen?: boolean;
  tone?: 'default' | 'caution';
  children: React.ReactNode;
}> = ({
  lead,
  summary,
  openLabel,
  closeLabel,
  defaultOpen = false,
  tone = 'default',
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <section
      className={`ed-guide-strip ${tone === 'caution' ? 'is-caution' : ''}`}
      aria-label={lead.replace(/[:：]\s*$/, '')}
    >
      <div className="ed-guide-bar">
        <span className="ed-guide-summary">
          <strong>{lead}</strong> {summary}
        </span>
        <button
          type="button"
          className="ed-guide-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          <span>{open ? closeLabel : openLabel}</span>
          <span className="ed-guide-chevron" aria-hidden="true">
            <ChevronDownIcon size={13} />
          </span>
        </button>
      </div>
      <div
        id={panelId}
        className={`ed-guide-collapse ${open ? 'is-open' : ''}`}
        aria-hidden={!open}
      >
        <div className="ed-guide-collapse-inner">
          <div className="ed-guide-body">{children}</div>
        </div>
      </div>
    </section>
  );
};

export interface GuideTopicItem {
  id: string;
  label: string;
  title?: string;
  content: React.ReactNode;
}

export const GuideTopicPills: React.FC<{
  topics: GuideTopicItem[];
  eyebrow: string;
  closeLabel?: string;
  prevLabel?: string;
  nextLabel?: string;
}> = ({
  topics,
  eyebrow,
  closeLabel = 'Close',
  prevLabel = 'Previous',
  nextLabel = 'Next',
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [lastTopic, setLastTopic] = useState<GuideTopicItem | null>(null);
  const titleId = useId();

  const activeIndex = activeId ? topics.findIndex((item) => item.id === activeId) : -1;
  const activeTopic = activeIndex >= 0 ? topics[activeIndex] : null;

  useEffect(() => {
    if (activeTopic) {
      setLastTopic(activeTopic);
    }
  }, [activeTopic]);

  const { shouldRender, isClosing } = useAnimatedPresence(Boolean(activeTopic));
  useBodyScrollLock(Boolean(activeTopic));

  const renderedTopic = activeTopic ?? lastTopic;
  const renderedIndex = renderedTopic
    ? topics.findIndex((item) => item.id === renderedTopic.id)
    : -1;

  const handleClose = useCallback(() => {
    setActiveId(null);
  }, []);

  const handlePrev = useCallback(() => {
    if (renderedIndex <= 0) return;
    setActiveId(topics[renderedIndex - 1].id);
  }, [renderedIndex, topics]);

  const handleNext = useCallback(() => {
    if (renderedIndex < 0 || renderedIndex >= topics.length - 1) return;
    setActiveId(topics[renderedIndex + 1].id);
  }, [renderedIndex, topics]);

  useEffect(() => {
    if (!activeTopic) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      } else if (e.key === 'ArrowLeft') {
        if (renderedIndex > 0) {
          e.preventDefault();
          handlePrev();
        }
      } else if (e.key === 'ArrowRight') {
        if (renderedIndex >= 0 && renderedIndex < topics.length - 1) {
          e.preventDefault();
          handleNext();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTopic, handleClose, handleNext, handlePrev, renderedIndex, topics.length]);

  const modalNode =
    shouldRender && renderedTopic ? (
      <div
        className={`ed-modal-backdrop ${isClosing ? 'is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => {
          if (e.target === e.currentTarget) handleClose();
        }}
      >
        <div
          className={`ed-modal-card is-guide-topic ${isClosing ? 'is-closing' : ''}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="ed-drawer-head">
            <span className="ed-section-label">{eyebrow}</span>
            <div className="ed-inline" style={{ gap: '8px' }}>
              {topics.length > 1 && renderedIndex >= 0 && (
                <div className="ed-modal-nav-group">
                  <button
                    type="button"
                    className="ed-modal-nav-btn"
                    disabled={renderedIndex <= 0}
                    onClick={handlePrev}
                    aria-label={prevLabel}
                    title={
                      renderedIndex > 0 ? `${prevLabel}: ${topics[renderedIndex - 1].label}` : prevLabel
                    }
                  >
                    <ChevronLeftIcon size={14} />
                  </button>
                  <span className="ed-modal-nav-pos">
                    {renderedIndex + 1} / {topics.length}
                  </span>
                  <button
                    type="button"
                    className="ed-modal-nav-btn"
                    disabled={renderedIndex >= topics.length - 1}
                    onClick={handleNext}
                    aria-label={nextLabel}
                    title={
                      renderedIndex < topics.length - 1
                        ? `${nextLabel}: ${topics[renderedIndex + 1].label}`
                        : nextLabel
                    }
                  >
                    <ChevronRightIcon size={14} />
                  </button>
                </div>
              )}
              <button
                type="button"
                className="ed-btn is-ghost is-sm"
                onClick={handleClose}
                aria-label={closeLabel}
                title={closeLabel}
              >
                <XIcon size={16} />
              </button>
            </div>
          </div>

          <div className="ed-drawer-body">
            <div key={renderedTopic.id} className="ed-inspector-content ed-guide-modal-content">
              <h2 id={titleId} className="ed-inspector-title" style={{ margin: 0 }}>
                {renderedTopic.title ?? renderedTopic.label}
              </h2>
              {renderedTopic.content}
            </div>
          </div>

          {topics.length > 1 && (
            <div className="ed-guide-modal-footer">
              <div className="ed-guide-pill-row">
                {topics.map((topic) => {
                  const isActive = renderedTopic.id === topic.id;
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      className={`ed-guide-pill is-compact ${isActive ? 'is-active' : ''}`}
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => setActiveId(topic.id)}
                    >
                      {topic.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    ) : null;

  return (
    <>
      <div className="ed-guide-pill-row">
        {topics.map((topic) => {
          const isActive = activeId === topic.id;
          return (
            <button
              key={topic.id}
              type="button"
              className={`ed-guide-pill ${isActive ? 'is-active' : ''}`}
              aria-haspopup="dialog"
              aria-expanded={isActive}
              onClick={() => setActiveId(topic.id)}
            >
              <span>{topic.label}</span>
              <span className="ed-guide-pill-chevron" aria-hidden="true">
                <ChevronRightIcon size={13} />
              </span>
            </button>
          );
        })}
      </div>
      {modalNode && typeof document !== 'undefined'
        ? createPortal(modalNode, document.body)
        : null}
    </>
  );
};
