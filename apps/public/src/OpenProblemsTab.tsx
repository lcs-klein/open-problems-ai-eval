import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CategoryCode, OpenProblem, PublicBundle } from '@opae/core';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  BookOpenIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CollapsibleGuideStrip,
  CopyButton,
  EditIcon,
  GuideTopicPills,
  LockIcon,
  MessageSquareIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  SlidersIcon,
  TerminologyAlertsPanel,
  XIcon,
  applyTerminologyFixes,
  pickLocalized,
  useAnimatedPresence,
  useBodyScrollLock,
  useLocale,
} from '@opae/ui';
import type { ProposalPrefill } from './ProposalDrawer';

export type ProblemFilterMode =
  | 'all'
  | 'human'
  | 'ai_assisted'
  | 'term_alert'
  | 'needs_why';

export const OpenProblemsTab: React.FC<{
  bundle: PublicBundle;
  selectedId: string;
  filterMode: ProblemFilterMode;
  onFilterModeChange: (mode: ProblemFilterMode) => void;
  onSelectProblem: (id: string) => void;
  onJumpToChallenge: (problemId: string) => void;
  onOpenSource: (sourceId: string) => void;
  onPropose: (prefill: ProposalPrefill) => void;
  onOpenReview?: (problemId: string) => void;
  onNotify: (msg: string) => void;
  isPreviewLocked?: boolean;
  totalProblemsCount?: number;
  totalChallengesCount?: number;
  totalSourcesCount?: number;
  onRequireAuth?: (reason?: string) => void;
  suspendDetailModal?: boolean;
  onAdminEditProblem?: (problemId: string) => void;
}> = ({
  bundle,
  selectedId,
  filterMode,
  onFilterModeChange,
  onSelectProblem,
  onJumpToChallenge,
  onOpenSource,
  onPropose,
  onOpenReview,
  onNotify,
  isPreviewLocked = false,
  totalProblemsCount,
  totalChallengesCount,
  totalSourcesCount,
  onRequireAuth,
  suspendDetailModal = false,
  onAdminEditProblem,
}) => {
  const { t, isZh, catLabel } = useLocale();
  const [cat, setCat] = useState<'ALL' | CategoryCode>('ALL');
  const [query, setQuery] = useState('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [showAllMappedChallenges, setShowAllMappedChallenges] = useState(false);
  const modalBodyRef = useRef<HTMLDivElement | null>(null);

  const filterLabels: Record<ProblemFilterMode, string> = {
    all: t('problems.filter.all', 'All Open Problems'),
    term_alert: t('problems.filter.term_alert', 'Terminology Alerts'),
    needs_why: t('problems.filter.needs_why', 'Needs Justification'),
    human: t('problems.filter.human', 'Human Retained'),
    ai_assisted: t('problems.filter.ai_assisted', 'AI-Assisted Drafts'),
  };

  useEffect(() => {
    setShowAllMappedChallenges(false);
  }, [selectedId]);

  const refById = useMemo(() => {
    const map: Record<string, { title: string; url?: string }> = {};
    for (const r of bundle.references) {
      map[r.id] = { title: r.title, url: r.url };
    }
    return map;
  }, [bundle.references]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of bundle.open_problems) {
      counts[p.category] = (counts[p.category] ?? 0) + 1;
    }
    return counts;
  }, [bundle.open_problems]);

  const challengeCountByProblem = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of bundle.specific_challenges) {
      for (const pid of c.problem_ids) {
        map[pid] = (map[pid] ?? 0) + 1;
      }
    }
    return map;
  }, [bundle.specific_challenges]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bundle.open_problems.filter((p) => {
      if (cat !== 'ALL' && p.category !== cat) return false;
      if (filterMode === 'human' && p.provenance.author_type !== 'human') return false;
      if (filterMode === 'ai_assisted' && p.provenance.author_type === 'human') return false;
      if (filterMode === 'term_alert' && p.terminology_alerts.length === 0) return false;
      if (
        filterMode === 'needs_why' &&
        p.lineage.justification_status !== 'needs_human_justification'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.paper_section_id.toLowerCase().includes(q) ||
        (p.detailed_analysis?.problem_landscape.toLowerCase().includes(q) ?? false) ||
        (p.detailed_analysis?.existing_attempts.toLowerCase().includes(q) ?? false) ||
        (p.detailed_analysis?.outlook.toLowerCase().includes(q) ?? false)
      );
    });
  }, [bundle.open_problems, cat, query, filterMode]);

  const selected: OpenProblem | undefined = useMemo(
    () =>
      !isPreviewLocked && selectedId
        ? filtered.find((p) => p.id === selectedId) ??
          bundle.open_problems.find((p) => p.id === selectedId)
        : undefined,
    [isPreviewLocked, selectedId, filtered, bundle.open_problems]
  );

  const [renderedProblem, setRenderedProblem] = useState<OpenProblem | null>(selected ?? null);
  const modalOpen = Boolean(selected) && !suspendDetailModal;
  const { shouldRender: shouldRenderModal, isClosing: isModalClosing } =
    useAnimatedPresence(modalOpen);

  useBodyScrollLock(modalOpen);

  useEffect(() => {
    if (selected) {
      setRenderedProblem(selected);
    }
  }, [selected]);

  useEffect(() => {
    if (!shouldRenderModal && !selected) {
      setRenderedProblem(null);
    }
  }, [shouldRenderModal, selected]);

  useEffect(() => {
    if (modalOpen && modalBodyRef.current) {
      modalBodyRef.current.scrollTop = 0;
    }
  }, [selected?.id, modalOpen]);

  const navPool = useMemo(() => {
    if (!renderedProblem) return filtered;
    return filtered.some((p) => p.id === renderedProblem.id)
      ? filtered
      : bundle.open_problems;
  }, [filtered, bundle.open_problems, renderedProblem]);

  const currentIndex = useMemo(
    () => (renderedProblem ? navPool.findIndex((p) => p.id === renderedProblem.id) : -1),
    [navPool, renderedProblem]
  );
  const prevProblem = currentIndex > 0 ? navPool[currentIndex - 1] : undefined;
  const nextProblem =
    currentIndex >= 0 && currentIndex < navPool.length - 1
      ? navPool[currentIndex + 1]
      : undefined;

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSelectProblem('');
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft' && prevProblem) {
        e.preventDefault();
        onSelectProblem(prevProblem.id);
      } else if (e.key === 'ArrowRight' && nextProblem) {
        e.preventDefault();
        onSelectProblem(nextProblem.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, onSelectProblem, prevProblem, nextProblem]);

  const mappedChallenges = useMemo(() => {
    if (!renderedProblem) return [];
    return bundle.specific_challenges.filter((c) =>
      c.problem_ids.includes(renderedProblem.id)
    );
  }, [bundle.specific_challenges, renderedProblem]);

  const hasActiveFilters = cat !== 'ALL' || filterMode !== 'all' || query.trim() !== '';

  const resetAllFilters = () => {
    setCat('ALL');
    onFilterModeChange('all');
    setQuery('');
  };

  const handleProposeRevision = (prob: OpenProblem) => {
    onPropose({
      proposal_type: 'revise',
      target_problem_ids: [prob.id],
      category: prob.category,
      proposed_title: prob.title,
      proposed_description: prob.description,
      what_changed: `Revising wording of ${prob.id}`,
      contextLabel: `Revising ${prob.id} · ${catLabel(prob.category, bundle.categories[prob.category])}`,
    });
  };

  const handleProposeTermFix = (prob: OpenProblem) => {
    const fixedTitle = applyTerminologyFixes(prob.title, prob.terminology_alerts);
    const fixedDesc = applyTerminologyFixes(prob.description, prob.terminology_alerts);
    const pairs = prob.terminology_alerts
      .map((a) => `'${a.found_term}' → '${a.locked_term}'`)
      .join(', ');
    onPropose({
      proposal_type: 'revise',
      target_problem_ids: [prob.id],
      category: prob.category,
      proposed_title: fixedTitle,
      proposed_description: fixedDesc,
      what_changed: `Restores locked manuscript terminology in ${prob.id}: ${pairs}.`,
      why_changed: `The AI-assisted draft replaced intentional human manuscript terminology (${pairs}), diluting technical precision.`,
      contextLabel: `Terminology Alignment · ${prob.id}`,
    });
  };

  const handleProposeChallenge = (prob: OpenProblem) => {
    onPropose({
      proposal_type: 'challenge',
      target_problem_ids: [prob.id],
      category: prob.category,
      what_changed: `Adds a specific challenge under ${prob.id}.`,
      contextLabel: `New Challenge for ${prob.id}`,
    });
  };

  const visibleChallenges = showAllMappedChallenges
    ? mappedChallenges
    : mappedChallenges.slice(0, 3);

  const shareUrl = renderedProblem
    ? `${window.location.href.split('#')[0]}#problems/${encodeURIComponent(renderedProblem.id)}`
    : window.location.href;

  const handleCloseDetail = () => {
    onSelectProblem('');
  };

  const guideProblemCount = totalProblemsCount ?? bundle.open_problems.length;
  const guideChallengeCount = totalChallengesCount ?? bundle.specific_challenges.length;
  const guideSourceCount = totalSourcesCount ?? bundle.references.length;
  const currentVersion = bundle.participation.current_version;

  return (
    <div className="ed-stack" style={{ gap: '16px' }}>
      <CollapsibleGuideStrip
        lead={t('guide.home.lead', 'How this platform works:')}
        summary={t(
          'guide.home.summary',
          '{problems} Open Problems from the paper, alongside {challenges} tentative, unvalidated Challenges (launch test) and {sources} Sources.',
          {
            problems: guideProblemCount,
            challenges: guideChallengeCount,
            sources: guideSourceCount,
          }
        )}
        openLabel={t('guide.home.toggleOpen', 'How to use & provenance')}
        closeLabel={t('guide.home.toggleClose', 'Hide guide')}
      >
        <GuideTopicPills
          eyebrow={t('guide.home.provenanceTitle', 'Platform Guide & Provenance')}
          closeLabel={t('common.close', 'Close')}
          prevLabel={t('problems.prevProblem', 'Previous')}
          nextLabel={t('problems.nextProblem', 'Next')}
          topics={[
            {
              id: 'usage',
              label: t('guide.home.usageTitle', 'How to use this platform'),
              content: (
                <>
                  <p className="ed-guide-text ed-preline">
                    {t(
                      'guide.home.usageIntro',
                      'The agenda follows a three-tier structure: 7 overarching categories (Foundations, Techniques, Validity, Deployment, Lifecycle, Institutions, Purpose), {problems} Open Problems, and {challenges} Specific Challenges.',
                      {
                        problems: guideProblemCount,
                        challenges: guideChallengeCount,
                      }
                    )}
                  </p>
                  <ul className="ed-guide-list">
                    <li className="ed-preline">
                      {t(
                        'guide.home.usageDiff',
                        'Open Problems vs. Specific Challenges: Open Problems (e.g., F.1, T.3) are broad, relatively stable research areas corresponding to Section 4 of the companion paper. Specific Challenges (e.g., F.1.C1–C3) are finer-grained, actionable proposals nested under—and occasionally bridging across—those Open Problems. Note: the current {challenges} challenges are an unvalidated illustrative launch test; human validation and selection have not yet started.',
                        {
                          challenges: guideChallengeCount,
                        }
                      )}
                    </li>
                    <li className="ed-preline">
                      {t(
                        'guide.home.usageEngage',
                        'How to engage: Click any Open Problem to read its Section 4 analysis, linked literature, and mapped challenges, or use Submit a proposal to suggest wording revisions, add new challenges, or claim an existing challenge. All submissions undergo human editorial review before publication.'
                      )}
                    </li>
                  </ul>
                </>
              ),
            },
            {
              id: 'paper-version',
              label: t('guide.home.paperVersionTitle', 'Paper version'),
              content: (
                <p className="ed-guide-text ed-preline">
                  {t(
                    'guide.home.paperVersion',
                    'The {problems} Open Problems currently displayed correspond to the November 30, 2026 pre-release draft of Open Problems in AI Evaluation ({version}). As the manuscript and community deliberations progress, the platform evolves through versioned updates.',
                    {
                      problems: guideProblemCount,
                      version: currentVersion,
                    }
                  )}
                </p>
              ),
            },
            {
              id: 'problem-selection',
              label: t('guide.home.selectionTitle', 'How the {problems} problems were selected', {
                problems: guideProblemCount,
              }),
              content: (
                <p className="ed-guide-text ed-preline">
                  {t(
                    'guide.home.selectionProcess',
                    'Rather than relying on automated bibliometric clustering, the general problems were developed through a top-down, expert-led process structured around 7 meta-research categories (adapted from Ioannidis et al., 2015). Academic directors of the International Programme on AI Evaluation drafted an initial list, cross-checked it against 28 forward-looking agendas, funding calls, and position papers (Table 2) to form 35 problems, and iterated with all co-authors against the broader literature to arrive at the {problems} problems in Section 4.',
                    {
                      problems: guideProblemCount,
                    }
                  )}
                </p>
              ),
            },
          ]}
        />
      </CollapsibleGuideStrip>

      <div className="ed-forum-grid is-two-col">
      {/* Left Minimalist Sidebar */}
      <aside
        className={`ed-sidebar ed-desktop-filters ${mobileFiltersOpen ? '' : 'is-collapsed'}`}
        aria-label="Category filters"
      >
        <div className="ed-sidebar-group">
          <div className="ed-sidebar-head">
            {t('problems.sidebar.categories', 'Categories')}
          </div>
          <button
            type="button"
            className="ed-sidebar-item"
            aria-pressed={cat === 'ALL'}
            onClick={() => setCat('ALL')}
          >
            <span>{t('problems.sidebar.allCategories', 'All Categories')}</span>
            <span className="ed-count">{bundle.open_problems.length}</span>
          </button>
          {(Object.entries(bundle.categories) as Array<[CategoryCode, string]>).map(
            ([code, label]) => (
              <button
                key={code}
                type="button"
                className="ed-sidebar-item"
                aria-pressed={cat === code}
                onClick={() => setCat(code)}
              >
                <span className="ed-inline">
                  <span className="ed-mono" style={{ fontSize: '11.5px', opacity: 0.72 }}>
                    {code}
                  </span>
                  <span>{catLabel(code, label)}</span>
                </span>
                <span className="ed-count">{categoryCounts[code] ?? 0}</span>
              </button>
            )
          )}
        </div>
      </aside>

      {/* Center Editorial Feed */}
      <section className="ed-stack" style={{ gap: '14px' }} aria-label="Open Problems feed">
        <div className="ed-toolbar-top">
          <div className="ed-search-wrap" style={{ maxWidth: 'none' }}>
            <span className="ed-search-icon">
              <SearchIcon size={15} />
            </span>
            <input
              type="search"
              className="ed-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(
                'problems.searchPlaceholder',
                'Search open problems by ID, manuscript §, title, or keyword...'
              )}
              aria-label={t('problems.searchPlaceholder', 'Search open problems')}
            />
          </div>

          <button
            type="button"
            className="ed-chip ed-mobile-only"
            aria-expanded={mobileFiltersOpen}
            onClick={() => setMobileFiltersOpen((v) => !v)}
          >
            <SlidersIcon size={13} />
            <span>
              {t('problems.filtersBtn', 'Filters')}
              {cat !== 'ALL' || filterMode !== 'all'
                ? t('problems.filtersActive', ' (Active)')
                : ''}
            </span>
          </button>
        </div>

        {hasActiveFilters && (
          <div className="ed-active-filters" aria-label="Active filters">
            <span className="ed-faint">{t('problems.filteredLabel', 'Filtered:')}</span>
            {cat !== 'ALL' && (
              <button
                type="button"
                className="ed-tag is-ink"
                onClick={() => setCat('ALL')}
              >
                <span>
                  {cat} · {catLabel(cat, bundle.categories[cat])}
                </span>
                <XIcon size={11} />
              </button>
            )}
            {filterMode !== 'all' && (
              <button
                type="button"
                className="ed-tag is-ink"
                onClick={() => onFilterModeChange('all')}
              >
                <span>{filterLabels[filterMode]}</span>
                <XIcon size={11} />
              </button>
            )}
            {query.trim() && (
              <button
                type="button"
                className="ed-tag is-ink"
                onClick={() => setQuery('')}
              >
                <span>&ldquo;{query.trim()}&rdquo;</span>
                <XIcon size={11} />
              </button>
            )}
            <button
              type="button"
              className="ed-btn is-ghost is-sm"
              style={{ marginLeft: 'auto' }}
              onClick={resetAllFilters}
            >
              <RotateCcwIcon size={12} />
              <span>{t('common.resetAll', 'Reset all')}</span>
            </button>
          </div>
        )}

        <div className="ed-between ed-small ed-faint">
          <span>
            {isPreviewLocked
              ? t(
                  'gating.previewShowing',
                  'Preview mode: showing {shown} of {total} Open Problems (sign in for full access)',
                  {
                    shown: filtered.length,
                    total: totalProblemsCount ?? bundle.open_problems.length,
                  }
                )
              : t('problems.showing', 'Showing {shown} of {total} Open Problems', {
                  shown: filtered.length,
                  total: bundle.open_problems.length,
                })}
          </span>
          <span>{t('problems.tier2Hint', 'Aligned with the companion paper')}</span>
        </div>

        <div key={`${cat}-${filterMode}`} className="ed-card-list ed-substage-enter">
          {filtered.map((p) => {
            const cCount = challengeCountByProblem[p.id] ?? 0;
            const needsWhy = p.lineage.justification_status === 'needs_human_justification';
            const isUnaligned = p.paper_section_id === 'UNALIGNED_PROPOSAL';
            return (
              <button
                key={p.id}
                type="button"
                className={`ed-card ${selected?.id === p.id ? 'is-selected' : ''} ${isPreviewLocked ? 'is-locked' : ''}`}
                onClick={() => {
                  if (isPreviewLocked) {
                    onRequireAuth?.(
                      t(
                        'auth.promptProblemDetail',
                        'Please sign in to inspect full Open Problem details and access the complete agenda.'
                      )
                    );
                    return;
                  }
                  onSelectProblem(p.id);
                }}
              >
                <div className="ed-card-meta">
                  <div className="ed-inline">
                    <span className="ed-mono ed-code">{p.id}</span>
                    <span className="ed-sep">·</span>
                    <span className="ed-mono ed-faint">
                      {isUnaligned
                        ? t('problems.newProposalTag', 'New proposal')
                        : `§ ${p.paper_section_id}`}
                    </span>
                    <span className="ed-sep">·</span>
                    <span className="ed-faint">{catLabel(p.category, bundle.categories[p.category])}</span>
                  </div>
                  <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                    {isPreviewLocked && (
                      <span className="ed-tag is-accent">
                        <LockIcon size={11} />
                        <span>{t('gating.clickToSignIn', 'Sign in for details')}</span>
                      </span>
                    )}
                    {!isPreviewLocked && p.terminology_alerts.length > 0 && (
                      <span className="ed-tag is-accent">
                        <AlertCircleIcon size={12} />
                        <span>
                          {t('problems.termTag', '{count} term', {
                            count: p.terminology_alerts.length,
                          })}
                        </span>
                      </span>
                    )}
                    {!isPreviewLocked && needsWhy && (
                      <span className="ed-tag">
                        {t('problems.needsRationaleTag', 'Needs rationale')}
                      </span>
                    )}
                    {!isPreviewLocked && cCount > 0 && (
                      <span className="ed-tag ed-mono">
                        {t('problems.chTag', '{count} ch.', { count: cCount })}
                      </span>
                    )}
                    {onAdminEditProblem && (
                      <span
                        role="button"
                        tabIndex={0}
                        className="ed-quick-edit-btn"
                        title={`Edit ${p.id} in Admin CMS`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdminEditProblem(p.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            onAdminEditProblem(p.id);
                          }
                        }}
                      >
                        <EditIcon size={11} />
                        <span>{t('cms.quickEdit', 'Edit')}</span>
                      </span>
                    )}
                  </div>
                </div>
                <div className="ed-card-title">
                  {pickLocalized(p.title, p.i18n?.zh?.title, isZh)}
                </div>
                <p className="ed-card-excerpt ed-preline">
                  {pickLocalized(p.description, p.i18n?.zh?.description, isZh)}
                </p>
              </button>
            );
          })}
          {isPreviewLocked && (
            <div className="ed-lock-banner">
              <div className="ed-inline" style={{ gap: '8px', color: 'var(--ed-accent)' }}>
                <LockIcon size={16} />
                <strong>
                  {t(
                    'gating.unlockTitle',
                    'Sign in to unlock all {total} Open Problems & full details',
                    { total: totalProblemsCount ?? bundle.open_problems.length }
                  )}
                </strong>
              </div>
              <p className="ed-small ed-muted" style={{ maxWidth: '520px' }}>
                {t(
                  'gating.unlockBody',
                  'Guest mode shows only the first {shown} preview entries. Register with email or sign in with GitHub to inspect full problem details, challenges, literature sources, and submit proposals.',
                  { shown: bundle.open_problems.length }
                )}
              </p>
              <button
                type="button"
                className="ed-btn is-primary"
                onClick={() =>
                  onRequireAuth?.(
                    t(
                      'auth.promptProblemDetail',
                      'Please sign in to inspect full Open Problem details and access the complete agenda.'
                    )
                  )
                }
              >
                <LockIcon size={14} />
                <span>{t('gating.unlockCta', 'Sign In / Register')}</span>
              </button>
            </div>
          )}
          {filtered.length === 0 && (
            <div className="ed-empty ed-stack" style={{ gap: '10px', justifyItems: 'start' }}>
              <span>{t('problems.empty', 'No Open Problems match your current filter criteria.')}</span>
              <button type="button" className="ed-btn is-sm" onClick={resetAllFilters}>
                <RotateCcwIcon size={13} />
                <span>{t('common.resetAll', 'Reset all filters')}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Centered Problem Detail Modal Card */}
      {shouldRenderModal &&
        renderedProblem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`ed-modal-backdrop ${isModalClosing ? 'is-closing' : ''}`}
            onClick={handleCloseDetail}
          >
          <section
            className={`ed-modal-card is-problem-detail ${isModalClosing ? 'is-closing' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={`${renderedProblem.id}: ${renderedProblem.title}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ed-drawer-head" style={{ alignItems: 'center' }}>
              <div className="ed-inline" style={{ flexWrap: 'wrap', minWidth: 0 }}>
                <span className="ed-mono ed-code">{renderedProblem.id}</span>
                <span className="ed-sep">·</span>
                <span className="ed-muted">
                  {catLabel(renderedProblem.category, bundle.categories[renderedProblem.category])}
                </span>
                <span className="ed-sep">·</span>
                <span className="ed-mono ed-faint">
                  {renderedProblem.paper_section_id === 'UNALIGNED_PROPOSAL'
                    ? t('problems.newProposalUnaligned', 'New proposal (unaligned)')
                    : `§ ${renderedProblem.paper_section_id}`}
                </span>
              </div>

              <div className="ed-inline" style={{ flexShrink: 0, gap: '8px' }}>
                {onAdminEditProblem && (
                  <button
                    type="button"
                    className="ed-quick-edit-btn"
                    onClick={() => onAdminEditProblem(renderedProblem.id)}
                    title={`Edit ${renderedProblem.id} in Admin CMS`}
                  >
                    <EditIcon size={12} />
                    <span>{t('cms.editInCms', 'Edit in CMS')}</span>
                  </button>
                )}
                {navPool.length > 1 && currentIndex >= 0 && (
                  <div
                    className="ed-modal-nav-group"
                    role="group"
                    aria-label={t('problems.detailsTitle', 'Problem details')}
                  >
                    <button
                      type="button"
                      className="ed-modal-nav-btn"
                      disabled={!prevProblem}
                      onClick={() => prevProblem && onSelectProblem(prevProblem.id)}
                      aria-label={t('problems.prevProblem', 'Previous')}
                      title={
                        prevProblem
                          ? `${t('problems.prevProblem', 'Previous')}: ${prevProblem.id}`
                          : t('problems.prevProblem', 'Previous')
                      }
                    >
                      <ChevronLeftIcon size={14} />
                    </button>
                    <span
                      className="ed-modal-nav-pos"
                      title={t('problems.positionCounter', '{current} of {total}', {
                        current: currentIndex + 1,
                        total: navPool.length,
                      })}
                    >
                      {currentIndex + 1} / {navPool.length}
                    </span>
                    <button
                      type="button"
                      className="ed-modal-nav-btn"
                      disabled={!nextProblem}
                      onClick={() => nextProblem && onSelectProblem(nextProblem.id)}
                      aria-label={t('problems.nextProblem', 'Next')}
                      title={
                        nextProblem
                          ? `${t('problems.nextProblem', 'Next')}: ${nextProblem.id}`
                          : t('problems.nextProblem', 'Next')
                      }
                    >
                      <ChevronRightIcon size={14} />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  onClick={handleCloseDetail}
                  aria-label={t('common.close', 'Close')}
                  title={t('common.close', 'Close')}
                >
                  <XIcon size={16} />
                </button>
              </div>
            </div>

            <div ref={modalBodyRef} className="ed-drawer-body">
              <div key={renderedProblem.id} className="ed-inspector-content">
                <div>
                  <h2 className="ed-inspector-title" style={{ marginBottom: '8px' }}>
                    {pickLocalized(renderedProblem.title, renderedProblem.i18n?.zh?.title, isZh)}
                  </h2>
                  <p className="ed-inspector-body ed-preline">
                    {pickLocalized(
                      renderedProblem.description,
                      renderedProblem.i18n?.zh?.description,
                      isZh
                    )}
                  </p>
                </div>

                {renderedProblem.detailed_analysis && (
                  <div className="ed-lineage-box" style={{ gap: '12px' }}>
                    <span className="ed-section-label">
                      {t('problems.detailedAnalysis', 'Detailed Analysis (Manuscript § 4)')}
                    </span>
                    <div className="ed-stack" style={{ gap: '10px' }}>
                      <div>
                        <div
                          className="ed-small"
                          style={{ fontWeight: 600, color: 'var(--ed-ink)', marginBottom: '4px' }}
                        >
                          {t('problems.landscape', 'Core Problem & Current Landscape')}
                        </div>
                        <p
                          className="ed-muted ed-preline"
                          style={{ fontSize: '13.5px', lineHeight: 1.62, margin: 0 }}
                        >
                          {pickLocalized(
                            renderedProblem.detailed_analysis.problem_landscape,
                            renderedProblem.i18n?.zh?.detailed_analysis?.problem_landscape,
                            isZh
                          )}
                        </p>
                      </div>
                      <div>
                        <div
                          className="ed-small"
                          style={{ fontWeight: 600, color: 'var(--ed-ink)', marginBottom: '4px' }}
                        >
                          {t('problems.existingAttempts', 'Existing Attempts & Limitations')}
                        </div>
                        <p
                          className="ed-muted ed-preline"
                          style={{ fontSize: '13.5px', lineHeight: 1.62, margin: 0 }}
                        >
                          {pickLocalized(
                            renderedProblem.detailed_analysis.existing_attempts,
                            renderedProblem.i18n?.zh?.detailed_analysis?.existing_attempts,
                            isZh
                          )}
                        </p>
                      </div>
                      <div>
                        <div
                          className="ed-small"
                          style={{ fontWeight: 600, color: 'var(--ed-ink)', marginBottom: '4px' }}
                        >
                          {t('problems.outlook', 'Short-Term & Long-Term Outlook')}
                        </div>
                        <p
                          className="ed-muted ed-preline"
                          style={{ fontSize: '13.5px', lineHeight: 1.62, margin: 0 }}
                        >
                          {pickLocalized(
                            renderedProblem.detailed_analysis.outlook,
                            renderedProblem.i18n?.zh?.detailed_analysis?.outlook,
                            isZh
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <TerminologyAlertsPanel
                  alerts={renderedProblem.terminology_alerts}
                  onFixTerms={() => handleProposeTermFix(renderedProblem)}
                  fixLabel={t('term.restoreLocked', 'Restore Locked Terms')}
                />

                {renderedProblem.lineage.type !== 'manuscript_v2' &&
                  (renderedProblem.lineage.what_changed || renderedProblem.lineage.why_changed) && (
                    <div className="ed-lineage-grid">
                      <div className="ed-lineage-box">
                        <span className="ed-section-label">
                          {t('problems.whatChanged', 'What Changed')}
                        </span>
                        <p className="ed-muted" style={{ fontSize: '13.5px', lineHeight: 1.55 }}>
                          {renderedProblem.lineage.what_changed}
                        </p>
                        {renderedProblem.lineage.predecessors &&
                          renderedProblem.lineage.predecessors.length > 0 && (
                            <div className="ed-inline" style={{ flexWrap: 'wrap', marginTop: '4px' }}>
                              <span className="ed-faint ed-small">
                                {t('problems.predecessors', 'Predecessors:')}
                              </span>
                              {renderedProblem.lineage.predecessors.map((pred) => (
                                <span key={pred} className="ed-tag ed-mono">
                                  {pred}
                                </span>
                              ))}
                            </div>
                          )}
                      </div>
                      <div className="ed-lineage-box">
                        <span className="ed-section-label">
                          {t('problems.whyChanged', 'Why This Change Was Needed')}
                        </span>
                        <p className="ed-muted" style={{ fontSize: '13.5px', lineHeight: 1.55 }}>
                          {renderedProblem.lineage.why_changed}
                        </p>
                      </div>
                    </div>
                  )}

                {renderedProblem.research_targets && renderedProblem.research_targets.length > 0 && (
                  <div className="ed-lineage-box" style={{ gap: '6px' }}>
                    <span className="ed-section-label">
                      {t('problems.researchTargets', 'Research Targets')}
                    </span>
                    <ul style={{ margin: 0, paddingInlineStart: '18px', display: 'grid', gap: '4px' }}>
                      {(isZh && renderedProblem.i18n?.zh?.research_targets?.length
                        ? renderedProblem.i18n.zh.research_targets
                        : renderedProblem.research_targets
                      ).map((rt, idx) => (
                        <li key={idx} className="ed-small ed-muted">
                          {rt}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {renderedProblem.stakeholders && renderedProblem.stakeholders.length > 0 && (
                  <div className="ed-stack" style={{ gap: '6px' }}>
                    <span className="ed-section-label">
                      {t('problems.stakeholdersHeading', 'Stakeholders')}
                    </span>
                    <div className="ed-chip-row">
                      {(isZh && renderedProblem.i18n?.zh?.stakeholders?.length
                        ? renderedProblem.i18n.zh.stakeholders
                        : renderedProblem.stakeholders
                      ).map((st) => (
                        <span key={st} className="ed-tag">
                          {st}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {renderedProblem.reference_ids && renderedProblem.reference_ids.length > 0 && (
                  <div className="ed-stack" style={{ gap: '8px' }}>
                    <span className="ed-section-label">
                      {t('problems.citedLiterature', 'Cited Literature ({count})', {
                        count: renderedProblem.reference_ids.length,
                      })}
                    </span>
                    <div className="ed-chip-row">
                      {renderedProblem.reference_ids.map((rid) => (
                        <button
                          key={rid}
                          type="button"
                          className="ed-tag ed-mono"
                          title={refById[rid]?.title ?? rid}
                          onClick={() => onOpenSource(rid)}
                        >
                          <BookOpenIcon size={11} />
                          <span>{rid}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="ed-stack" style={{ gap: '8px' }}>
                  <div className="ed-between">
                    <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
                      <span className="ed-section-label">
                        {t('problems.mappedChallenges', 'Specific Challenges ({count})', {
                          count: mappedChallenges.length,
                        })}
                      </span>
                      {mappedChallenges.length > 0 && (
                        <span className="ed-tag is-caution">
                          {t('challenges.unvalidatedBadge', 'Unvalidated · Launch test')}
                        </span>
                      )}
                    </div>
                    {mappedChallenges.length > 0 ? (
                      <button
                        type="button"
                        className="ed-btn is-sm"
                        onClick={() => onJumpToChallenge(renderedProblem.id)}
                      >
                        <span>{t('problems.openInChallenges', 'Open in Challenges')}</span>
                        <ArrowRightIcon size={13} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ed-btn is-sm"
                        onClick={() => handleProposeChallenge(renderedProblem)}
                      >
                        <PlusIcon size={12} />
                        <span>{t('problems.proposeFirstChallenge', 'Propose First Challenge')}</span>
                      </button>
                    )}
                  </div>
                  {visibleChallenges.map((c) => (
                    <div key={c.id} className="ed-lineage-box">
                      <span className="ed-mono ed-faint" style={{ fontSize: '12px' }}>
                        {c.id}
                      </span>
                      <span className="ed-small">{c.title}</span>
                    </div>
                  ))}
                  {mappedChallenges.length > 3 && !showAllMappedChallenges && (
                    <button
                      type="button"
                      className="ed-btn is-ghost is-sm"
                      style={{ justifySelf: 'start' }}
                      onClick={() => setShowAllMappedChallenges(true)}
                    >
                      {t('problems.showAllChallenges', 'Show all {count} mapped challenges', {
                        count: mappedChallenges.length,
                      })}
                    </button>
                  )}
                  {mappedChallenges.length === 0 && (
                    <p className="ed-small ed-faint">
                      {t(
                        'problems.noChallenges',
                        'No specific challenges are linked to {id} yet. Community members can propose concrete challenges directly.',
                        { id: renderedProblem.id }
                      )}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="ed-drawer-foot">
              <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                <CopyButton
                  text={shareUrl}
                  label={t('problems.shareLink', 'Share Link')}
                  copiedLabel={t('problems.linkCopied', 'Link Copied')}
                  className="ed-btn is-ghost is-sm"
                  onCopied={() =>
                    onNotify(
                      t('problems.linkCopiedToast', 'Direct link to {id} copied.', {
                        id: renderedProblem.id,
                      })
                    )
                  }
                />
                {onOpenReview && (
                  <button
                    type="button"
                    className="ed-btn is-sm"
                    onClick={() => onOpenReview(renderedProblem.id)}
                  >
                    <MessageSquareIcon size={13} />
                    <span>{t('problems.peerReview', 'Peer Review')}</span>
                  </button>
                )}
              </div>

              <div className="ed-inline">
                <button type="button" className="ed-btn" onClick={handleCloseDetail}>
                  {t('common.close', 'Close')}
                </button>
                <button
                  type="button"
                  className="ed-btn is-primary"
                  onClick={() => handleProposeRevision(renderedProblem)}
                >
                  <EditIcon size={14} />
                  <span>{t('problems.proposeRevision', 'Propose Revision')}</span>
                </button>
              </div>
            </div>
          </section>
          </div>,
          document.body
        )}
      </div>
    </div>
  );
};