import React, { useEffect, useMemo, useState } from 'react';
import {
  checkTerminology,
  type AdminReferenceRecord,
  type AuthorType,
  type CategoryCode,
  type GovernanceStatus,
  type OpenProblem,
  type OpenProblemZhOverride,
  type TerminologyRule,
} from '@opae/core';
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  PlusIcon,
  RUBRIC_SHORT,
  RotateCcwIcon,
  SearchIcon,
  TerminologyAlertsPanel,
  TrashIcon,
  XIcon,
  applyTerminologyFixes,
} from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

const CATEGORY_CODES: CategoryCode[] = ['F', 'T', 'V', 'D', 'L', 'I', 'P'];
const RUBRIC_GATES = ['Gate >= 3', 'Gate >= 2', 'Gate >= 2', 'Coverage', 'Coverage'];

interface ProblemsCmsTabProps {
  problems: OpenProblem[];
  references: AdminReferenceRecord[];
  categories: Record<CategoryCode, string>;
  terminologyRules: TerminologyRule[];
  focusRequest: { id: string | null; newMode?: boolean; fixTerms?: boolean; nonce: number } | null;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onOpenPublicHash: (hash: string) => void;
}

export const ProblemsCmsTab: React.FC<ProblemsCmsTabProps> = ({
  problems,
  references,
  categories,
  terminologyRules,
  focusRequest,
  onRefresh,
  onNotify,
  onOpenPublicHash,
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | CategoryCode>('ALL');
  const [statusFilter, setStatusFilter] = useState<'active' | 'retired' | 'all'>('active');
  const [selectedId, setSelectedId] = useState<string>(problems[0]?.id ?? '');
  const [isNewMode, setIsNewMode] = useState(false);

  // Order draft for quick Up/Down reordering
  const [orderIds, setOrderIds] = useState<string[]>(() => problems.map((p) => p.id));
  const [orderDirty, setOrderDirty] = useState(false);

  useEffect(() => {
    setOrderIds(problems.map((p) => p.id));
    setOrderDirty(false);
  }, [problems]);

  // Form states
  const [newId, setNewId] = useState('H.F1');
  const [category, setCategory] = useState<CategoryCode>('F');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [paperSectionId, setPaperSectionId] = useState('');
  const [alignment, setAlignment] = useState<OpenProblem['manuscript_alignment']>('aligned');
  const [status, setStatus] = useState<'active' | 'retired'>('active');

  // Detailed Analysis
  const [landscape, setLandscape] = useState('');
  const [existingAttempts, setExistingAttempts] = useState('');
  const [outlook, setOutlook] = useState('');

  // Structured lists & citations
  const [researchTargets, setResearchTargets] = useState<string[]>([]);
  const [newTargetInput, setNewTargetInput] = useState('');
  const [stakeholders, setStakeholders] = useState<string[]>([]);
  const [newStakeholderInput, setNewStakeholderInput] = useState('');
  const [referenceIds, setReferenceIds] = useState<string[]>([]);
  const [refPickerSearch, setRefPickerSearch] = useState('');

  // Rubric, Governance, Provenance, Lineage
  const [scores, setScores] = useState<number[]>([3, 3, 3, 3, 3]);
  const [govStatus, setGovStatus] = useState<GovernanceStatus>('moderator_approved');
  const [moderatorName, setModeratorName] = useState('');
  const [decisionDate, setDecisionDate] = useState('');
  const [moderatorNotes, setModeratorNotes] = useState('');
  const [authorType, setAuthorType] = useState<AuthorType>('human');
  const [proposerName, setProposerName] = useState('');
  const [knownAiRole, setKnownAiRole] = useState('');
  const [lineageType, setLineageType] = useState('');
  const [predecessorsText, setPredecessorsText] = useState('');
  const [whatChanged, setWhatChanged] = useState('');
  const [whyChanged, setWhyChanged] = useState('');

  // Optional ZH translation override (collapsible)
  const [zhExpanded, setZhExpanded] = useState(false);
  const [zhTitle, setZhTitle] = useState('');
  const [zhDescription, setZhDescription] = useState('');
  const [zhLandscape, setZhLandscape] = useState('');
  const [zhAttempts, setZhAttempts] = useState('');
  const [zhOutlook, setZhOutlook] = useState('');
  const [zhTargetsText, setZhTargetsText] = useState('');
  const [zhStakeholdersText, setZhStakeholdersText] = useState('');

  // Advanced Governance collapsible
  const [govExpanded, setGovExpanded] = useState(false);
  const [allowCjk, setAllowCjk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [cjkWarning, setCjkWarning] = useState<string | null>(null);

  const problemMap = useMemo(() => {
    const map = new Map<string, OpenProblem>();
    for (const p of problems) map.set(p.id, p);
    return map;
  }, [problems]);

  const orderedProblems = useMemo(() => {
    const out: OpenProblem[] = [];
    for (const id of orderIds) {
      const p = problemMap.get(id);
      if (p) out.push(p);
    }
    for (const p of problems) {
      if (!orderIds.includes(p.id)) out.push(p);
    }
    return out;
  }, [orderIds, problemMap, problems]);

  const populateForm = (p: OpenProblem, fixTerms = false) => {
    setIsNewMode(false);
    setSelectedId(p.id);
    setFormError(null);
    setCjkWarning(null);
    setAllowCjk(false);

    const nextTitle = fixTerms ? applyTerminologyFixes(p.title, p.terminology_alerts) : p.title;
    const nextDesc = fixTerms
      ? applyTerminologyFixes(p.description, p.terminology_alerts)
      : p.description;

    setCategory(p.category);
    setTitle(nextTitle);
    setDescription(nextDesc);
    setPaperSectionId(p.paper_section_id ?? '');
    setAlignment(p.manuscript_alignment ?? 'aligned');
    setStatus(p.status ?? 'active');

    setLandscape(p.detailed_analysis?.problem_landscape ?? '');
    setExistingAttempts(p.detailed_analysis?.existing_attempts ?? '');
    setOutlook(p.detailed_analysis?.outlook ?? '');

    setResearchTargets([...(p.research_targets ?? [])]);
    setStakeholders([...(p.stakeholders ?? [])]);
    setReferenceIds([...(p.reference_ids ?? [])]);

    setScores(p.scores?.length === 5 ? [...p.scores] : [3, 3, 3, 3, 3]);
    setGovStatus(p.governance?.status ?? 'moderator_approved');
    setModeratorName(p.governance?.moderator_signoff?.moderator_name ?? '');
    setDecisionDate(p.governance?.moderator_signoff?.decision_date ?? '');
    setModeratorNotes(p.governance?.moderator_signoff?.notes ?? '');

    setAuthorType(p.provenance?.author_type ?? 'human');
    setProposerName(p.provenance?.proposer_name ?? '');
    setKnownAiRole(p.provenance?.known_ai_role ?? '');

    setLineageType(p.lineage?.type ?? '');
    setPredecessorsText((p.lineage?.predecessors ?? []).join(', '));
    setWhatChanged(p.lineage?.what_changed ?? '');
    if (fixTerms && p.terminology_alerts.length > 0) {
      const pairs = p.terminology_alerts
        .map((a) => `'${a.found_term}' -> '${a.locked_term}'`)
        .join(', ');
      setWhyChanged(`Restored locked manuscript terminology (${pairs}).`);
    } else {
      setWhyChanged('');
    }

    const zh = p.i18n?.zh;
    setZhTitle(zh?.title ?? '');
    setZhDescription(zh?.description ?? '');
    setZhLandscape(zh?.detailed_analysis?.problem_landscape ?? '');
    setZhAttempts(zh?.detailed_analysis?.existing_attempts ?? '');
    setZhOutlook(zh?.detailed_analysis?.outlook ?? '');
    setZhTargetsText((zh?.research_targets ?? []).join('\n'));
    setZhStakeholdersText((zh?.stakeholders ?? []).join(', '));
    setZhExpanded(Boolean(zh && Object.keys(zh).length > 0));
  };

  const startNewProblem = () => {
    setIsNewMode(true);
    setFormError(null);
    setCjkWarning(null);
    setAllowCjk(false);
    setNewId(`H.${category}${Date.now().toString(36).slice(-2).toUpperCase()}`);
    setTitle('');
    setDescription('');
    setPaperSectionId('NEW_HUMAN_PROPOSAL');
    setAlignment('new_proposal');
    setStatus('active');
    setLandscape('');
    setExistingAttempts('');
    setOutlook('');
    setResearchTargets([]);
    setStakeholders([]);
    setReferenceIds([]);
    setScores([3, 3, 3, 3, 3]);
    setGovStatus('moderator_approved');
    setModeratorName('');
    setDecisionDate(new Date().toISOString().slice(0, 10));
    setModeratorNotes('');
    setAuthorType('human');
    setProposerName('');
    setKnownAiRole('None (human authored)');
    setLineageType('new');
    setPredecessorsText('');
    setWhatChanged('');
    setWhyChanged('');
    setZhTitle('');
    setZhDescription('');
    setZhLandscape('');
    setZhAttempts('');
    setZhOutlook('');
    setZhTargetsText('');
    setZhStakeholdersText('');
    setZhExpanded(false);
  };

  // Load initial problem once
  useEffect(() => {
    if (!isNewMode && problems.length > 0) {
      const target = problems.find((p) => p.id === selectedId) ?? problems[0];
      if (target) populateForm(target, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problems]);

  // Handle external deep-link / jump focus requests
  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.newMode) {
      startNewProblem();
      return;
    }
    if (focusRequest.id) {
      const target = problems.find((p) => p.id === focusRequest.id);
      if (target) {
        if (target.status === 'retired' && statusFilter === 'active') {
          setStatusFilter('all');
        }
        populateForm(target, Boolean(focusRequest.fixTerms));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orderedProblems.filter((p) => {
      const st = p.status ?? 'active';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (catFilter !== 'ALL' && p.category !== catFilter) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.paper_section_id ?? '').toLowerCase().includes(q)
      );
    });
  }, [orderedProblems, search, catFilter, statusFilter]);

  const filteredRefs = useMemo(() => {
    const q = refPickerSearch.trim().toLowerCase();
    if (!q) return references.slice(0, 60);
    return references
      .filter(
        (r) =>
          r.id.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          (r.type ?? '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [references, refPickerSearch]);

  const liveAlerts = useMemo(
    () =>
      checkTerminology(
        `${title} ${description} ${landscape} ${existingAttempts} ${outlook}`,
        terminologyRules
      ),
    [title, description, landscape, existingAttempts, outlook, terminologyRules]
  );

  const canReorder = search.trim() === '' && catFilter === 'ALL' && statusFilter === 'active';

  const moveItem = (id: string, delta: -1 | 1) => {
    const visibleIds = filteredList.map((p) => p.id);
    const visIdx = visibleIds.indexOf(id);
    const swapIdx = visIdx + delta;
    if (visIdx < 0 || swapIdx < 0 || swapIdx >= visibleIds.length) return;
    const swapId = visibleIds[swapIdx];
    setOrderIds((prev) => {
      const next = [...prev];
      const i1 = next.indexOf(id);
      const i2 = next.indexOf(swapId);
      if (i1 < 0 || i2 < 0) return prev;
      [next[i1], next[i2]] = [next[i2], next[i1]];
      return next;
    });
    setOrderDirty(true);
  };

  const handleSaveOrder = async () => {
    setSaving(true);
    try {
      await adminApi.reorderProblems(orderIds);
      await onRefresh();
      setOrderDirty(false);
      onNotify('Saved Open Problems display order.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to save order.');
    } finally {
      setSaving(false);
    }
  };

  const buildZhOverride = (): OpenProblemZhOverride | undefined => {
    const zh: OpenProblemZhOverride = {};
    if (zhTitle.trim()) zh.title = zhTitle.trim();
    if (zhDescription.trim()) zh.description = zhDescription.trim();
    const da: Partial<{ problem_landscape: string; existing_attempts: string; outlook: string }> =
      {};
    if (zhLandscape.trim()) da.problem_landscape = zhLandscape.trim();
    if (zhAttempts.trim()) da.existing_attempts = zhAttempts.trim();
    if (zhOutlook.trim()) da.outlook = zhOutlook.trim();
    if (Object.keys(da).length > 0) zh.detailed_analysis = da;
    const rt = zhTargetsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rt.length > 0) zh.research_targets = rt;
    const st = zhStakeholdersText
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (st.length > 0) zh.stakeholders = st;
    return Object.keys(zh).length > 0 ? zh : undefined;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCjkWarning(null);
    if (!title.trim() || !description.trim()) {
      setFormError('Title and description are required.');
      return;
    }

    const detailedAnalysis =
      landscape.trim() || existingAttempts.trim() || outlook.trim()
        ? {
            problem_landscape: landscape.trim(),
            existing_attempts: existingAttempts.trim(),
            outlook: outlook.trim(),
          }
        : null;

    const predecessors = predecessorsText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      id: isNewMode ? newId.trim() : undefined,
      category,
      title: title.trim(),
      description: description.trim(),
      paper_section_id: paperSectionId.trim(),
      manuscript_alignment: alignment,
      status,
      detailed_analysis: detailedAnalysis,
      research_targets: researchTargets,
      stakeholders,
      reference_ids: referenceIds,
      scores,
      governance_status: govStatus,
      moderator_name: moderatorName.trim() || null,
      decision_date: decisionDate.trim() || null,
      moderator_notes: moderatorNotes.trim() || null,
      provenance: {
        author_type: authorType,
        proposer_name: proposerName.trim(),
        known_ai_role: knownAiRole.trim(),
      },
      lineage_type: lineageType.trim(),
      predecessors,
      what_changed: whatChanged.trim() || undefined,
      why_changed: whyChanged.trim() || (isNewMode ? 'Created via Admin CMS.' : 'Updated via Admin CMS.'),
      i18n: { zh: buildZhOverride() },
      allow_cjk: allowCjk,
    };

    setSaving(true);
    try {
      if (isNewMode) {
        const res = await adminApi.createProblem(payload);
        setSelectedId(res.id);
        setIsNewMode(false);
        await onRefresh();
        onNotify(`Created & published Open Problem ${res.id}.`);
      } else {
        await adminApi.updateProblem(selectedId, payload);
        await onRefresh();
        onNotify(`Saved & published Open Problem ${selectedId}.`);
      }
      setAllowCjk(false);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.message.includes('CJK characters')) {
          setCjkWarning(err.message);
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('Failed to save Open Problem.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRetire = async () => {
    if (isNewMode || !selectedId) return;
    const nextStatus = status === 'retired' ? 'active' : 'retired';
    const promptMsg =
      nextStatus === 'retired'
        ? `Retire "${selectedId}" from the public site? (You can restore it later.)\nOptional reason:`
        : `Restore "${selectedId}" back to the active public agenda?\nOptional reason:`;
    const reason = window.prompt(promptMsg, nextStatus === 'retired' ? 'Retired via Admin CMS' : 'Restored via Admin CMS');
    if (reason === null) return;
    setSaving(true);
    try {
      await adminApi.updateProblem(selectedId, {
        status: nextStatus,
        why_changed: reason.trim() || `${nextStatus} via Admin CMS`,
      });
      await onRefresh();
      onNotify(
        nextStatus === 'retired'
          ? `Retired ${selectedId} from the active public site.`
          : `Restored ${selectedId} to active status.`
      );
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Status update failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleHardDelete = async () => {
    if (isNewMode || !selectedId) return;
    const confirmed = window.prompt(
      `PERMANENTLY DELETE "${selectedId}"? This cannot be undone (except via Release Rollback).\nType "${selectedId}" to confirm:`
    );
    if (confirmed !== selectedId) return;
    setSaving(true);
    try {
      await adminApi.deleteProblem(selectedId);
      setSelectedId('');
      await onRefresh();
      onNotify(`Permanently deleted ${selectedId}.`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const activeCount = problems.filter((p) => (p.status ?? 'active') === 'active').length;
  const retiredCount = problems.length - activeCount;

  return (
    <div className="ed-cms-grid">
      {/* Left List & Ordering Panel */}
      <aside className="ed-cms-list-panel" aria-label="Open Problems list">
        <div className="ed-between" style={{ gap: '8px' }}>
          <strong className="ed-small">
            Open Problems ({activeCount} active{retiredCount > 0 ? ` · ${retiredCount} retired` : ''})
          </strong>
          <button type="button" className="ed-btn is-primary is-sm" onClick={startNewProblem}>
            <PlusIcon size={12} />
            <span>New</span>
          </button>
        </div>

        <div className="ed-stack" style={{ gap: '8px' }}>
          <div className="ed-search-wrap">
            <span className="ed-search-icon">
              <SearchIcon size={14} />
            </span>
            <input
              type="search"
              className="ed-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, title, section…"
            />
          </div>
          <div className="ed-inline" style={{ gap: '6px' }}>
            <select
              className="ed-select"
              style={{ flex: 1, fontSize: '12.5px', padding: '6px 8px' }}
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as 'ALL' | CategoryCode)}
              aria-label="Filter by category"
            >
              <option value="ALL">All Categories</option>
              {CATEGORY_CODES.map((c) => (
                <option key={c} value={c}>
                  {c} · {categories[c]}
                </option>
              ))}
            </select>
            <select
              className="ed-select"
              style={{ width: '104px', fontSize: '12.5px', padding: '6px 8px' }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'active' | 'retired' | 'all')}
              aria-label="Filter by status"
            >
              <option value="active">Active</option>
              <option value="retired">Retired</option>
              <option value="all">All</option>
            </select>
          </div>
        </div>

        <div className="ed-cms-list-scroll">
          {filteredList.map((p, idx) => {
            const isSel = !isNewMode && p.id === selectedId;
            const isRet = (p.status ?? 'active') === 'retired';
            return (
              <div
                key={p.id}
                role="button"
                tabIndex={0}
                className={`ed-cms-list-item ${isSel ? 'is-selected' : ''} ${isRet ? 'is-retired' : ''}`}
                onClick={() => populateForm(p, false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    populateForm(p, false);
                  }
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="ed-inline" style={{ gap: '6px', flexWrap: 'wrap' }}>
                    <span className="ed-mono ed-code" style={{ fontSize: '12px' }}>
                      {p.id}
                    </span>
                    <span className="ed-tag" style={{ fontSize: '11px', padding: '1px 6px' }}>
                      {p.category}
                    </span>
                    {isRet && (
                      <span className="ed-tag is-del" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                        Retired
                      </span>
                    )}
                    {p.i18n?.zh?.title && (
                      <span className="ed-tag" style={{ fontSize: '10.5px', padding: '1px 5px' }}>
                        ZH
                      </span>
                    )}
                  </div>
                  <div
                    className="ed-small"
                    style={{
                      marginTop: '3px',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {p.title}
                  </div>
                </div>
                {canReorder && (
                  <div className="ed-cms-order-btns" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="ed-cms-order-btn"
                      disabled={idx === 0}
                      title="Move up"
                      onClick={() => moveItem(p.id, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      className="ed-cms-order-btn"
                      disabled={idx === filteredList.length - 1}
                      title="Move down"
                      onClick={() => moveItem(p.id, 1)}
                    >
                      ▼
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {filteredList.length === 0 && (
            <p className="ed-small ed-faint" style={{ padding: '12px 4px' }}>
              No matching Open Problems.
            </p>
          )}
        </div>

        <div className="ed-between" style={{ gap: '6px' }}>
          {orderDirty ? (
            <>
              <button
                type="button"
                className="ed-btn is-primary is-sm"
                disabled={saving}
                onClick={() => void handleSaveOrder()}
              >
                Save Order
              </button>
              <button
                type="button"
                className="ed-btn is-ghost is-sm"
                onClick={() => {
                  setOrderIds(problems.map((p) => p.id));
                  setOrderDirty(false);
                }}
              >
                Reset
              </button>
            </>
          ) : (
            <span className="ed-small ed-faint">
              {canReorder ? 'Use ▲▼ to reorder active list' : 'Clear filters to reorder'}
            </span>
          )}
        </div>
      </aside>

      {/* Right Full-Field Editor */}
      <form className="ed-panel ed-form" onSubmit={handleSubmit}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <span className="ed-section-label">
              {isNewMode ? 'Create Open Problem' : `Editing ${selectedId}`}
            </span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              {isNewMode ? 'New Open Problem' : title || selectedId}
            </h2>
          </div>
          <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
            {!isNewMode && selectedId && status === 'active' && (
              <button
                type="button"
                className="ed-btn is-ghost is-sm"
                onClick={() => onOpenPublicHash(`problems/${encodeURIComponent(selectedId)}`)}
              >
                <span>View Live</span>
                <ArrowUpRightIcon size={12} />
              </button>
            )}
            {isNewMode && problems[0] && (
              <button
                type="button"
                className="ed-btn is-sm"
                onClick={() => populateForm(problems.find((p) => p.id === selectedId) ?? problems[0])}
              >
                <RotateCcwIcon size={12} />
                <span>Cancel New</span>
              </button>
            )}
          </div>
        </div>

        {/* Section 1: Core Fields */}
        <div className="ed-cms-section">
          <span className="ed-section-label">1. Core Identity &amp; Statement</span>
          <div className="ed-field-row">
            <label className="ed-field" style={{ flex: '1 1 150px' }}>
              Problem ID {isNewMode ? '(required)' : '(locked)'}
              <input
                type="text"
                className="ed-input ed-mono"
                value={isNewMode ? newId : selectedId}
                onChange={(e) => setNewId(e.target.value)}
                disabled={!isNewMode}
                required={isNewMode}
              />
            </label>
            <label className="ed-field" style={{ flex: '2 1 200px' }}>
              Fixed Category (Tier 1)
              <select
                className="ed-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as CategoryCode)}
              >
                {CATEGORY_CODES.map((c) => (
                  <option key={c} value={c}>
                    {c} — {categories[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="ed-field" style={{ flex: '1 1 140px' }}>
              Paper Section (§)
              <input
                type="text"
                className="ed-input ed-mono"
                value={paperSectionId}
                onChange={(e) => setPaperSectionId(e.target.value)}
                placeholder="e.g. 4.1.1"
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 150px' }}>
              Alignment
              <select
                className="ed-select"
                value={alignment}
                onChange={(e) =>
                  setAlignment(e.target.value as OpenProblem['manuscript_alignment'])
                }
              >
                <option value="aligned">Aligned</option>
                <option value="restructured">Restructured</option>
                <option value="new_proposal">New Proposal</option>
              </select>
            </label>
          </div>

          <label className="ed-field">
            Title (EN)
            <input
              type="text"
              className="ed-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>

          <label className="ed-field">
            Description (EN · supports multi-paragraph line breaks)
            <textarea
              className="ed-textarea"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </label>
        </div>

        {/* Section 2: Detailed Analysis */}
        <div className="ed-cms-section">
          <span className="ed-section-label">2. Detailed Analysis (Modal § 4 Sections)</span>
          <label className="ed-field">
            Core Problem &amp; Current Landscape
            <textarea
              className="ed-textarea"
              rows={4}
              value={landscape}
              onChange={(e) => setLandscape(e.target.value)}
              placeholder="Explain the core problem and current state of the field..."
            />
          </label>
          <label className="ed-field">
            Existing Attempts &amp; Limitations
            <textarea
              className="ed-textarea"
              rows={4}
              value={existingAttempts}
              onChange={(e) => setExistingAttempts(e.target.value)}
              placeholder="Summarize existing approaches and why they fall short..."
            />
          </label>
          <label className="ed-field">
            Short-Term &amp; Long-Term Outlook
            <textarea
              className="ed-textarea"
              rows={4}
              value={outlook}
              onChange={(e) => setOutlook(e.target.value)}
              placeholder="Describe concrete milestones and long-horizon directions..."
            />
          </label>
        </div>

        {/* Section 3: Research Targets, Stakeholders, Cited Literature */}
        <div className="ed-cms-section">
          <span className="ed-section-label">
            3. Research Targets, Stakeholders &amp; Cited Literature
          </span>

          {/* Research Targets */}
          <div className="ed-stack" style={{ gap: '6px' }}>
            <span className="ed-small" style={{ fontWeight: 500 }}>
              Research Targets ({researchTargets.length})
            </span>
            {researchTargets.map((rt, idx) => (
              <div key={idx} className="ed-inline" style={{ gap: '6px' }}>
                <input
                  type="text"
                  className="ed-input"
                  style={{ flex: 1 }}
                  value={rt}
                  onChange={(e) =>
                    setResearchTargets((prev) =>
                      prev.map((item, i) => (i === idx ? e.target.value : item))
                    )
                  }
                />
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  title="Remove target"
                  onClick={() => setResearchTargets((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <XIcon size={13} />
                </button>
              </div>
            ))}
            <div className="ed-inline" style={{ gap: '6px' }}>
              <input
                type="text"
                className="ed-input"
                style={{ flex: 1 }}
                value={newTargetInput}
                onChange={(e) => setNewTargetInput(e.target.value)}
                placeholder="Add a research target and click Add..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newTargetInput.trim()) {
                    e.preventDefault();
                    setResearchTargets((prev) => [...prev, newTargetInput.trim()]);
                    setNewTargetInput('');
                  }
                }}
              />
              <button
                type="button"
                className="ed-btn is-sm"
                onClick={() => {
                  if (!newTargetInput.trim()) return;
                  setResearchTargets((prev) => [...prev, newTargetInput.trim()]);
                  setNewTargetInput('');
                }}
              >
                <PlusIcon size={12} />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* Stakeholders */}
          <div className="ed-stack" style={{ gap: '6px' }}>
            <span className="ed-small" style={{ fontWeight: 500 }}>
              Stakeholders ({stakeholders.length})
            </span>
            {stakeholders.length > 0 && (
              <div className="ed-chip-row">
                {stakeholders.map((st) => (
                  <button
                    key={st}
                    type="button"
                    className="ed-tag is-ink"
                    onClick={() => setStakeholders((prev) => prev.filter((x) => x !== st))}
                    title="Click to remove"
                  >
                    <span>{st}</span>
                    <XIcon size={11} />
                  </button>
                ))}
              </div>
            )}
            <div className="ed-inline" style={{ gap: '6px' }}>
              <input
                type="text"
                className="ed-input"
                style={{ flex: 1 }}
                value={newStakeholderInput}
                onChange={(e) => setNewStakeholderInput(e.target.value)}
                placeholder="Add stakeholder tag (e.g. Model Developers, Regulators)..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newStakeholderInput.trim()) {
                    e.preventDefault();
                    const v = newStakeholderInput.trim();
                    if (!stakeholders.includes(v)) setStakeholders((prev) => [...prev, v]);
                    setNewStakeholderInput('');
                  }
                }}
              />
              <button
                type="button"
                className="ed-btn is-sm"
                onClick={() => {
                  const v = newStakeholderInput.trim();
                  if (!v) return;
                  if (!stakeholders.includes(v)) setStakeholders((prev) => [...prev, v]);
                  setNewStakeholderInput('');
                }}
              >
                <PlusIcon size={12} />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* Cited Literature Picker */}
          <div className="ed-stack" style={{ gap: '6px' }}>
            <span className="ed-small" style={{ fontWeight: 500 }}>
              Cited Literature ({referenceIds.length})
            </span>
            {referenceIds.length > 0 && (
              <div className="ed-chip-row">
                {referenceIds.map((rid) => (
                  <button
                    key={rid}
                    type="button"
                    className="ed-tag is-ink ed-mono"
                    onClick={() => setReferenceIds((prev) => prev.filter((x) => x !== rid))}
                    title="Click to remove citation"
                  >
                    <span>{rid}</span>
                    <XIcon size={11} />
                  </button>
                ))}
              </div>
            )}
            <input
              type="search"
              className="ed-input"
              value={refPickerSearch}
              onChange={(e) => setRefPickerSearch(e.target.value)}
              placeholder="Search literature sources by ID or title to toggle citation..."
            />
            <div className="ed-cms-picker-list">
              {filteredRefs.map((r) => {
                const checked = referenceIds.includes(r.id);
                return (
                  <label key={r.id} className="ed-cms-picker-row">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setReferenceIds((prev) =>
                          checked ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                        )
                      }
                    />
                    <span className="ed-mono ed-code" style={{ flexShrink: 0 }}>
                      {r.id}
                    </span>
                    <span className="ed-muted">{r.title}</span>
                  </label>
                );
              })}
              {filteredRefs.length === 0 && (
                <span className="ed-small ed-faint">No matching literature sources.</span>
              )}
            </div>
          </div>
        </div>

        {/* Live Terminology Lock Check */}
        <TerminologyAlertsPanel
          alerts={liveAlerts}
          onFixTerms={() => {
            setTitle((prev) => applyTerminologyFixes(prev, liveAlerts));
            setDescription((prev) => applyTerminologyFixes(prev, liveAlerts));
            setLandscape((prev) => applyTerminologyFixes(prev, liveAlerts));
            setExistingAttempts((prev) => applyTerminologyFixes(prev, liveAlerts));
            setOutlook((prev) => applyTerminologyFixes(prev, liveAlerts));
            onNotify('Applied locked terminology replacements.');
          }}
        />

        {/* Section 4: Collapsible Rubric, Governance, Provenance & Lineage */}
        <div style={{ border: '1px solid var(--ed-border)', borderRadius: '10px', overflow: 'hidden' }}>
          <button
            type="button"
            className="ed-disclosure-trigger"
            onClick={() => setGovExpanded((v) => !v)}
          >
            <span>4. Rubric Scores, Governance, Provenance &amp; Lineage</span>
            <ChevronDownIcon
              size={14}
              className={`ed-disclosure-chevron ${govExpanded ? 'is-open' : ''}`}
            />
          </button>
          {govExpanded && (
            <div className="ed-disclosure-body">
              <div className="ed-field-row">
                {RUBRIC_SHORT.map((lbl, idx) => (
                  <label key={lbl} className="ed-field" style={{ flex: '1 1 95px' }}>
                    <span>
                      Q{idx + 1} · {lbl}
                    </span>
                    <span className="ed-faint" style={{ fontSize: '11px' }}>
                      {RUBRIC_GATES[idx]}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      className="ed-input ed-mono"
                      value={scores[idx] ?? 3}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(4, Number(e.target.value) || 0));
                        setScores((prev) => prev.map((s, i) => (i === idx ? val : s)));
                      }}
                    />
                  </label>
                ))}
              </div>

              <div className="ed-field-row">
                <label className="ed-field" style={{ flex: '1 1 180px' }}>
                  Governance Status
                  <select
                    className="ed-select"
                    value={govStatus}
                    onChange={(e) => setGovStatus(e.target.value as GovernanceStatus)}
                  >
                    <option value="moderator_approved">Moderator Approved</option>
                    <option value="under_human_review">Under Human Review</option>
                    <option value="screening_recommendation">Screening Recommendation</option>
                    <option value="draft">Draft</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </label>
                <label className="ed-field" style={{ flex: '1 1 150px' }}>
                  Moderator Name
                  <input
                    type="text"
                    className="ed-input"
                    value={moderatorName}
                    onChange={(e) => setModeratorName(e.target.value)}
                  />
                </label>
                <label className="ed-field" style={{ flex: '1 1 130px' }}>
                  Signoff Date
                  <input
                    type="text"
                    className="ed-input ed-mono"
                    value={decisionDate}
                    onChange={(e) => setDecisionDate(e.target.value)}
                    placeholder="YYYY-MM-DD"
                  />
                </label>
              </div>

              <div className="ed-field-row">
                <label className="ed-field" style={{ flex: '1 1 160px' }}>
                  Author Provenance
                  <select
                    className="ed-select"
                    value={authorType}
                    onChange={(e) => setAuthorType(e.target.value as AuthorType)}
                  >
                    <option value="human">Human Retained</option>
                    <option value="ai_assisted">AI-Assisted Draft</option>
                    <option value="machine_generated">Machine Generated</option>
                  </select>
                </label>
                <label className="ed-field" style={{ flex: '1 1 180px' }}>
                  Proposer Name
                  <input
                    type="text"
                    className="ed-input"
                    value={proposerName}
                    onChange={(e) => setProposerName(e.target.value)}
                  />
                </label>
                <label className="ed-field" style={{ flex: '1 1 200px' }}>
                  Known AI Role
                  <input
                    type="text"
                    className="ed-input"
                    value={knownAiRole}
                    onChange={(e) => setKnownAiRole(e.target.value)}
                  />
                </label>
              </div>

              <div className="ed-field-row">
                <label className="ed-field" style={{ flex: '1 1 160px' }}>
                  Lineage Type
                  <input
                    type="text"
                    className="ed-input ed-mono"
                    value={lineageType}
                    onChange={(e) => setLineageType(e.target.value)}
                    placeholder="manuscript_v2 / revised / new"
                  />
                </label>
                <label className="ed-field" style={{ flex: '2 1 240px' }}>
                  Predecessor IDs (comma-separated)
                  <input
                    type="text"
                    className="ed-input ed-mono"
                    value={predecessorsText}
                    onChange={(e) => setPredecessorsText(e.target.value)}
                    placeholder="e.g. O.01, O.02"
                  />
                </label>
              </div>

              <label className="ed-field">
                What Changed (Lineage summary)
                <input
                  type="text"
                  className="ed-input"
                  value={whatChanged}
                  onChange={(e) => setWhatChanged(e.target.value)}
                />
              </label>

              <label className="ed-field">
                Moderator Notes
                <input
                  type="text"
                  className="ed-input"
                  value={moderatorNotes}
                  onChange={(e) => setModeratorNotes(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>

        {/* Section 5: Optional ZH Translation Override */}
        <div style={{ border: '1px solid var(--ed-border)', borderRadius: '10px', overflow: 'hidden' }}>
          <button
            type="button"
            className="ed-disclosure-trigger"
            onClick={() => setZhExpanded((v) => !v)}
          >
            <span>5. Optional Chinese (ZH) Translation Override</span>
            <ChevronDownIcon
              size={14}
              className={`ed-disclosure-chevron ${zhExpanded ? 'is-open' : ''}`}
            />
          </button>
          {zhExpanded && (
            <div className="ed-disclosure-body">
              <p className="ed-small ed-muted" style={{ margin: 0 }}>
                Leave any field blank to fall back to the English text when users view the site in
                Chinese.
              </p>
              <label className="ed-field">
                Title (ZH)
                <input
                  type="text"
                  className="ed-input"
                  value={zhTitle}
                  onChange={(e) => setZhTitle(e.target.value)}
                />
              </label>
              <label className="ed-field">
                Description (ZH)
                <textarea
                  className="ed-textarea"
                  rows={3}
                  value={zhDescription}
                  onChange={(e) => setZhDescription(e.target.value)}
                />
              </label>
              <label className="ed-field">
                Core Problem &amp; Current Landscape (ZH)
                <textarea
                  className="ed-textarea"
                  rows={3}
                  value={zhLandscape}
                  onChange={(e) => setZhLandscape(e.target.value)}
                />
              </label>
              <label className="ed-field">
                Existing Attempts &amp; Limitations (ZH)
                <textarea
                  className="ed-textarea"
                  rows={3}
                  value={zhAttempts}
                  onChange={(e) => setZhAttempts(e.target.value)}
                />
              </label>
              <label className="ed-field">
                Short-Term &amp; Long-Term Outlook (ZH)
                <textarea
                  className="ed-textarea"
                  rows={3}
                  value={zhOutlook}
                  onChange={(e) => setZhOutlook(e.target.value)}
                />
              </label>
              <label className="ed-field">
                Research Targets (ZH · one per line)
                <textarea
                  className="ed-textarea"
                  rows={3}
                  value={zhTargetsText}
                  onChange={(e) => setZhTargetsText(e.target.value)}
                />
              </label>
              <label className="ed-field">
                Stakeholders (ZH · comma-separated)
                <input
                  type="text"
                  className="ed-input"
                  value={zhStakeholdersText}
                  onChange={(e) => setZhStakeholdersText(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>

        {/* Edit Reason (optional with sensible default) */}
        <label className="ed-field">
          Edit Reason / Audit Note (optional — defaults to &ldquo;Updated via Admin CMS&rdquo;)
          <input
            type="text"
            className="ed-input"
            value={whyChanged}
            onChange={(e) => setWhyChanged(e.target.value)}
            placeholder="Briefly note why this change was made for the audit log..."
          />
        </label>

        {cjkWarning && (
          <div className="ed-notice is-accent ed-stack" style={{ gap: '8px' }}>
            <span className="ed-small">{cjkWarning}</span>
            <label className="ed-inline ed-small" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={allowCjk}
                onChange={(e) => setAllowCjk(e.target.checked)}
              />
              <span>Confirm: CJK text in English fields is intentional (bypass guard)</span>
            </label>
          </div>
        )}

        {formError && <div className="ed-notice is-accent">{formError}</div>}

        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px', paddingTop: '6px' }}>
          <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
            <button type="submit" className="ed-btn is-primary" disabled={saving}>
              {saving ? 'Saving…' : isNewMode ? 'Create & Publish Live' : 'Save & Publish Live'}
            </button>
          </div>

          {!isNewMode && selectedId && (
            <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                className="ed-btn is-sm"
                disabled={saving}
                onClick={() => void handleToggleRetire()}
              >
                {status === 'retired' ? 'Restore to Active' : 'Retire Problem'}
              </button>
              <button
                type="button"
                className="ed-btn is-del-outline is-sm"
                disabled={saving}
                onClick={() => void handleHardDelete()}
              >
                <TrashIcon size={12} />
                <span>Delete Permanently</span>
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
};
