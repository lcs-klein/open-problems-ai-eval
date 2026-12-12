import React, { useMemo, useState } from 'react';
import type { CategoryCode, PublicBundle, SpecificChallenge } from '@opae/core';
import {
  ArrowUpRightIcon,
  BookOpenIcon,
  CollapsibleGuideStrip,
  EditIcon,
  GuideTopicPills,
  RotateCcwIcon,
  SearchIcon,
  XIcon,
  pickLocalized,
  useLocale,
  useProgressiveCount,
} from '@opae/ui';
import type { ProposalPrefill } from './ProposalDrawer';

export const ChallengesTab: React.FC<{
  bundle: PublicBundle;
  problemFilter: string;
  onProblemFilterChange: (problemId: string) => void;
  onOpenProblem: (problemId: string) => void;
  onOpenSource?: (sourceId: string) => void;
  onProposeChallengeUpdate: (prefill: ProposalPrefill) => void;
  onAdminEditChallenge?: (challengeId: string) => void;
}> = ({
  bundle,
  problemFilter,
  onProblemFilterChange,
  onOpenProblem,
  onOpenSource,
  onProposeChallengeUpdate,
  onAdminEditChallenge,
}) => {
  const { t, isZh, catLabel } = useLocale();
  const [catFilter, setCatFilter] = useState<'ALL' | CategoryCode>('ALL');
  const [kindFilter, setKindFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');

  const problemById = useMemo(() => {
    const map: Record<string, { title: string; category: CategoryCode }> = {};
    for (const p of bundle.open_problems) {
      map[p.id] = { title: p.title, category: p.category };
    }
    return map;
  }, [bundle.open_problems]);

  const kinds = useMemo(
    () => Array.from(new Set(bundle.specific_challenges.map((c) => c.kind))).sort(),
    [bundle.specific_challenges]
  );

  const provenanceStats = useMemo(() => {
    let near = 0;
    let medium = 0;
    let long = 0;
    let single = 0;
    let cross = 0;
    let intraCat = 0;
    let crossCat = 0;
    let citations = 0;
    const uniqueSources = new Set<string>();

    for (const c of bundle.specific_challenges) {
      const k = `${c.kind ?? ''} ${c.tractability ?? ''}`.toLowerCase();
      if (k.includes('near-term') || k.includes('near term')) near += 1;
      else if (k.includes('medium-term') || k.includes('medium term')) medium += 1;
      else if (
        k.includes('long-term') ||
        k.includes('long term') ||
        k.includes('foundational')
      ) {
        long += 1;
      }

      const pids = c.problem_ids ?? [];
      if (pids.length <= 1) {
        single += 1;
      } else {
        cross += 1;
        const cats = new Set(
          pids.map((pid) => problemById[pid]?.category ?? pid.split('.')[0])
        );
        if (cats.size <= 1) intraCat += 1;
        else crossCat += 1;
      }

      for (const ev of c.evidence ?? []) {
        citations += 1;
        if (ev.source_id) uniqueSources.add(ev.source_id);
      }
    }

    return {
      near,
      medium,
      long,
      single,
      cross,
      intraCat,
      crossCat,
      citations,
      sources: uniqueSources.size,
    };
  }, [bundle.specific_challenges, problemById]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bundle.specific_challenges.filter((c) => {
      if (problemFilter && !c.problem_ids.includes(problemFilter)) return false;
      if (catFilter !== 'ALL') {
        const matchesCat = c.problem_ids.some(
          (pid) => problemById[pid]?.category === catFilter
        );
        if (!matchesCat) return false;
      }
      if (kindFilter !== 'ALL' && c.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.problem_ids.some((id) => id.toLowerCase().includes(q)) ||
        (c.evidence ?? []).some((ev) =>
          `${ev.source_id ?? ''} ${ev.location ?? ''}`.toLowerCase().includes(q)
        )
      );
    });
  }, [bundle.specific_challenges, problemFilter, catFilter, kindFilter, query, problemById]);

  const hasFilters =
    Boolean(problemFilter) ||
    catFilter !== 'ALL' ||
    kindFilter !== 'ALL' ||
    query.trim() !== '';

  const visibleCount = useProgressiveCount(filtered.length, 14, 28, 310);
  const visibleChallenges = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const resetAll = () => {
    onProblemFilterChange('');
    setCatFilter('ALL');
    setKindFilter('ALL');
    setQuery('');
  };

  const handleClaimOrUpdate = (c: SpecificChallenge) => {
    const parentId = c.problem_ids[0];
    const parentCat = (parentId && problemById[parentId]?.category) || 'F';
    onProposeChallengeUpdate({
      proposal_type: 'challenge_update',
      target_problem_ids: [c.id],
      category: parentCat,
      proposed_title: c.title,
      challenge_milestone: c.first_milestone ?? '',
      what_changed: `Proposes owner or wording update for challenge ${c.id}.`,
      contextLabel: `Claim / Update · ${c.id}`,
    });
  };

  return (
    <div className="ed-stack">
      <CollapsibleGuideStrip
        tone="caution"
        lead={t('challenges.noticeLead', 'Illustrative launch test — not yet validated:')}
        summary={t(
          'challenges.noticeBody',
          'These {count} challenges are tentative, unvalidated examples showing how the platform works—they are not by any means endorsed or supported yet. Human inspection, validation, ranking, and selection have not started.',
          {
            count: bundle.specific_challenges.length,
            problems: bundle.open_problems.length,
          }
        )}
        openLabel={t('guide.detailsOpen', 'Source & selection details')}
        closeLabel={t('guide.detailsClose', 'Hide details')}
      >
        <GuideTopicPills
          eyebrow={t('challenges.provenanceEyebrow', 'Traceability & Provenance')}
          closeLabel={t('common.close', 'Close')}
          prevLabel={t('problems.prevProblem', 'Previous')}
          nextLabel={t('problems.nextProblem', 'Next')}
          topics={[
            {
              id: 'generation',
              label: t(
                'challenges.genTitle',
                'Why {count}? (Launch test & 3-per-problem)',
                {
                  count: bundle.specific_challenges.length,
                }
              ),
              content: (
                <>
                  <p className="ed-guide-text ed-preline">
                    {t(
                      'challenges.genIntro',
                      'These {count} entries are tentative, illustrative challenge proposals (not {count} standalone papers) generated as an initial launch drill to demonstrate how challenges can be populated and inspected on the platform. Because they are an unvetted test set, individual items may be strong, weak, or uneven—whether AI-assisted or human-written.',
                      {
                        count: bundle.specific_challenges.length,
                      }
                    )}
                  </p>
                  <ul className="ed-guide-list">
                    <li className="ed-preline">
                      {t(
                        'challenges.genGrounding',
                        'Why exactly 3 per Open Problem: For this initial test, we used a uniform AI-assisted structured synthesis protocol that distilled three fixed time horizons per Section 4 subsection (from Problem Landscape, Existing Attempts, and Outlook)—{near} near-term (6–18 months, .C1), {medium} medium-term methodological (1–3 years, .C2), and {long} long-term foundational (.C3) entries. This uniform 3-per-problem count is purely an artificial scaffolding choice for the launch drill: in reality, some Open Problems should accumulate many more challenges and others far fewer.',
                        {
                          problems: bundle.open_problems.length,
                          near: provenanceStats.near,
                          medium: provenanceStats.medium,
                          long: provenanceStats.long,
                        }
                      )}
                    </li>
                    <li className="ed-preline">
                      {t(
                        'challenges.genHorizons',
                        'Technical checks only—not scientific validation: Automated scripts and brief technical spot-checks verified only JSON structure, locked manuscript terminology, and that all {citations} citation IDs (across {sources} references) exist in the parent subsection’s bibliography. No substantive human quality review or endorsement has been performed.',
                        {
                          citations: provenanceStats.citations,
                          sources: provenanceStats.sources,
                        }
                      )}
                    </li>
                  </ul>
                </>
              ),
            },
            {
              id: 'mapping',
              label: t('challenges.mapTitle', 'How they map to problems'),
              content: (
                <>
                  <p className="ed-guide-text ed-preline">
                    {t(
                      'challenges.mapIntro',
                      'Every challenge links to the paper’s {problems} Open Problems through a two-layer mapping structure—like the challenge wording itself, these initial links are tentative and open to human correction:',
                      {
                        problems: bundle.open_problems.length,
                      }
                    )}
                  </p>
                  <ul className="ed-guide-list">
                    <li className="ed-preline">
                      {t(
                        'challenges.mapPrimary',
                        'Primary 1-to-1 anchor: Each test entry inherits a single primary parent Open Problem from the Section 4 subsection used to draft it (encoded in its ID, e.g., F.1.C1 → F.1), covering all {problems} Open Problems.',
                        {
                          problems: bundle.open_problems.length,
                        }
                      )}
                    </li>
                    <li className="ed-preline">
                      {t(
                        'challenges.mapCross',
                        'Secondary cross-problem links: Where a proposed task spans conceptual, methodological, or citation dependencies across problems, secondary links are attached. Currently, {single} entries link only to their primary Open Problem and {cross} carry cross-links to 2–4 Open Problems ({intraCat} within the same category and {crossCat} bridging across categories).',
                        {
                          single: provenanceStats.single,
                          cross: provenanceStats.cross,
                          intraCat: provenanceStats.intraCat,
                          crossCat: provenanceStats.crossCat,
                        }
                      )}
                    </li>
                  </ul>
                </>
              ),
            },
            {
              id: 'review',
              label: t('challenges.reviewTitle', 'Not yet validated · How proposals will work'),
              content: (
                <ul className="ed-guide-list">
                  <li className="ed-preline">
                    {t(
                      'challenges.genValidation',
                      'Not supported or validated yet: These {count} illustrative challenges are not by any means endorsed, supported, or validated by the paper’s co-authors or the International Programme on AI Evaluation. The platform exists to inspect, validate, rank, refine, merge, split, or reject proposed challenges—and that human review and selection process has not yet started.',
                      {
                        count: bundle.specific_challenges.length,
                      }
                    )}
                  </li>
                  <li className="ed-preline">
                    {t(
                      'challenges.mapGovernance',
                      'Multiple pathways for future proposals: Going forward, the platform is designed to welcome challenge proposals created in different ways—following the paper’s top-down structure, emerging fully bottom-up from the broader literature or Table 2 sources (which include our own Programme), or authored directly by human researchers. Ultimately, human editorial review and community selection are what determine which challenges endure; use Claim / Update or Submit a proposal to participate.'
                    )}
                  </li>
                </ul>
              ),
            },
          ]}
        />
      </CollapsibleGuideStrip>

      <div className="ed-toolbar" style={{ marginBottom: 0 }}>
        <div className="ed-toolbar-top">
          <div className="ed-search-wrap">
            <span className="ed-search-icon">
              <SearchIcon size={15} />
            </span>
            <input
              type="search"
              className="ed-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(
                'challenges.searchPlaceholder',
                'Search challenges by ID, title, Open Problem, or source...'
              )}
              aria-label={t('challenges.searchPlaceholder', 'Search specific challenges')}
            />
          </div>

          <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
            <select
              className="ed-select"
              style={{ width: 'auto', minWidth: '220px', maxWidth: '100%' }}
              aria-label="Filter by parent Open Problem"
              value={problemFilter}
              onChange={(e) => onProblemFilterChange(e.target.value)}
            >
              <option value="">{t('challenges.allProblems', 'All Open Problems')}</option>
              {bundle.open_problems.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id} — {p.title.slice(0, 48)}
                </option>
              ))}
            </select>

            <select
              className="ed-select"
              style={{ width: 'auto' }}
              aria-label="Filter by challenge origin kind"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
            >
              <option value="ALL">{t('challenges.allOrigins', 'All Origins')}</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="ed-chip-row" role="group" aria-label="Filter challenges by category">
          <button
            type="button"
            className="ed-chip"
            aria-pressed={catFilter === 'ALL'}
            onClick={() => setCatFilter('ALL')}
          >
            {t('challenges.allCategories', 'All Categories')}
          </button>
          {(Object.entries(bundle.categories) as Array<[CategoryCode, string]>).map(
            ([code, label]) => (
              <button
                key={code}
                type="button"
                className="ed-chip"
                aria-pressed={catFilter === code}
                onClick={() => setCatFilter(code)}
              >
                <span className="ed-mono" style={{ opacity: 0.7 }}>{code}</span>
                <span>{catLabel(code, label)}</span>
              </button>
            )
          )}
        </div>
      </div>

      {hasFilters && (
        <div className="ed-active-filters" aria-label="Active challenge filters">
          <span className="ed-faint">
            {t('challenges.showing', 'Showing {shown} of {total}:', {
              shown: filtered.length,
              total: bundle.specific_challenges.length,
            })}
          </span>
          {problemFilter && (
            <button
              type="button"
              className="ed-tag is-ink ed-mono"
              onClick={() => onProblemFilterChange('')}
            >
              <span>
                {t('challenges.problemChip', 'Problem: {id}', { id: problemFilter })}
              </span>
              <XIcon size={11} />
            </button>
          )}
          {catFilter !== 'ALL' && (
            <button
              type="button"
              className="ed-tag is-ink"
              onClick={() => setCatFilter('ALL')}
            >
              <span>
                {catFilter} · {catLabel(catFilter, bundle.categories[catFilter])}
              </span>
              <XIcon size={11} />
            </button>
          )}
          {kindFilter !== 'ALL' && (
            <button
              type="button"
              className="ed-tag is-ink"
              onClick={() => setKindFilter('ALL')}
            >
              <span>{kindFilter}</span>
              <XIcon size={11} />
            </button>
          )}
          <button
            type="button"
            className="ed-btn is-ghost is-sm"
            style={{ marginLeft: 'auto' }}
            onClick={resetAll}
          >
            <RotateCcwIcon size={12} />
            <span>{t('common.resetAll', 'Reset all')}</span>
          </button>
        </div>
      )}

      <div className="ed-card-list">
        {visibleChallenges.map((c) => (
          <article
            key={c.id}
            className="ed-panel ed-stack"
            style={{ gap: '12px', padding: '18px 20px' }}
          >
            <div className="ed-between">
              <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                <span className="ed-mono ed-code">{c.id}</span>
                <span className="ed-sep">·</span>
                <span className="ed-tag">{c.kind}</span>
                {c.tractability && <span className="ed-tag">{c.tractability}</span>}
                {c.status !== 'Validated' && c.status !== 'Approved' && (
                  <span className="ed-tag is-caution">
                    {t('challenges.unvalidatedBadge', 'Unvalidated · Launch test')}
                  </span>
                )}
              </div>
              <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                {c.problem_ids.map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    className="ed-tag is-ink ed-mono"
                    title={`Open ${pid}: ${problemById[pid]?.title ?? ''}`}
                    onClick={() => onOpenProblem(pid)}
                  >
                    {pid}
                  </button>
                ))}
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  onClick={() => handleClaimOrUpdate(c)}
                >
                  <EditIcon size={12} />
                  <span>{t('challenges.claimUpdate', 'Claim / Update')}</span>
                </button>
                {onAdminEditChallenge && (
                  <button
                    type="button"
                    className="ed-quick-edit-btn"
                    onClick={() => onAdminEditChallenge(c.id)}
                    title={`Edit ${c.id} in Admin CMS`}
                  >
                    <EditIcon size={11} />
                    <span>{t('cms.quickEdit', 'Edit')}</span>
                  </button>
                )}
              </div>
            </div>

            <h3 style={{ fontSize: '15.5px', fontWeight: 600, lineHeight: 1.45 }}>
              {pickLocalized(c.title, c.i18n?.zh?.title, isZh)}
            </h3>

            {c.first_milestone && (
              <div className="ed-small ed-muted ed-preline" style={{ lineHeight: 1.55 }}>
                <strong style={{ color: 'var(--ed-ink)' }}>
                  {t('challenges.firstMilestone', 'First Milestone')}:
                </strong>{' '}
                {pickLocalized(c.first_milestone, c.i18n?.zh?.first_milestone, isZh)}
              </div>
            )}

            {c.evidence && c.evidence.length > 0 && (
              <div className="ed-lineage-box" style={{ gap: '6px' }}>
                <span className="ed-section-label">
                  {t('challenges.evidence', 'Literature Evidence ({count})', {
                    count: c.evidence.length,
                  })}
                </span>
                <div className="ed-stack" style={{ gap: '6px' }}>
                  {c.evidence.map((ev, idx) => (
                    <div key={`${c.id}-ev-${idx}`} className="ed-small ed-muted">
                      {ev.source_id && onOpenSource ? (
                        <button
                          type="button"
                          className="ed-tag ed-mono"
                          style={{ marginRight: '8px', verticalAlign: 'middle' }}
                          onClick={() => onOpenSource(ev.source_id!)}
                        >
                          <BookOpenIcon size={11} />
                          <span>{ev.source_id}</span>
                        </button>
                      ) : (
                        <span className="ed-mono ed-code" style={{ marginRight: '6px' }}>
                          {ev.source_id}
                        </span>
                      )}
                      {ev.url ? (
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="ed-inline"
                        >
                          <span>{ev.location || ev.url}</span>
                          <ArrowUpRightIcon size={12} />
                        </a>
                      ) : (
                        <span>{ev.location}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </article>
        ))}

        {filtered.length === 0 && (
          <div className="ed-empty ed-stack" style={{ gap: '10px', justifyItems: 'start' }}>
            <span>{t('challenges.empty', 'No specific challenges match the current filter.')}</span>
            <button type="button" className="ed-btn is-sm" onClick={resetAll}>
              <RotateCcwIcon size={13} />
              <span>{t('common.resetAll', 'Reset all filters')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
