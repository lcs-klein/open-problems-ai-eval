import React, { useEffect, useMemo, useState } from 'react';
import type {
  AdminReferenceRecord,
  OpenProblem,
  SpecificChallenge,
  SpecificChallengeZhOverride,
} from '@opae/core';
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  TrashIcon,
  XIcon,
} from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

type EvidenceEntry = NonNullable<SpecificChallenge['evidence']>[number];

interface ChallengesCmsTabProps {
  challenges: SpecificChallenge[];
  problems: OpenProblem[];
  references: AdminReferenceRecord[];
  focusRequest: { id: string | null; newMode?: boolean; nonce: number } | null;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onOpenPublicHash: (hash: string) => void;
}

export const ChallengesCmsTab: React.FC<ChallengesCmsTabProps> = ({
  challenges,
  problems,
  references,
  focusRequest,
  onRefresh,
  onNotify,
  onOpenPublicHash,
}) => {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'active' | 'retired' | 'all'>('active');
  const [selectedId, setSelectedId] = useState<string>(challenges[0]?.id ?? '');
  const [isNewMode, setIsNewMode] = useState(false);

  const [orderIds, setOrderIds] = useState<string[]>(() => challenges.map((c) => c.id));
  const [orderDirty, setOrderDirty] = useState(false);

  useEffect(() => {
    setOrderIds(challenges.map((c) => c.id));
    setOrderDirty(false);
  }, [challenges]);

  // Form fields
  const [newId, setNewId] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('Community Challenge');
  const [problemIds, setProblemIds] = useState<string[]>([]);
  const [probPickerSearch, setProbPickerSearch] = useState('');
  const [tractability, setTractability] = useState('');
  const [status, setStatus] = useState('');
  const [firstMilestone, setFirstMilestone] = useState('');
  const [owners, setOwners] = useState<string[]>([]);
  const [newOwnerInput, setNewOwnerInput] = useState('');
  const [evidence, setEvidence] = useState<EvidenceEntry[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [reason, setReason] = useState('');

  // Optional ZH override
  const [zhExpanded, setZhExpanded] = useState(false);
  const [zhTitle, setZhTitle] = useState('');
  const [zhMilestone, setZhMilestone] = useState('');

  const [allowCjk, setAllowCjk] = useState(false);
  const [cjkWarning, setCjkWarning] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const challengeMap = useMemo(() => {
    const map = new Map<string, SpecificChallenge>();
    for (const c of challenges) map.set(c.id, c);
    return map;
  }, [challenges]);

  const orderedChallenges = useMemo(() => {
    const out: SpecificChallenge[] = [];
    for (const id of orderIds) {
      const c = challengeMap.get(id);
      if (c) out.push(c);
    }
    for (const c of challenges) {
      if (!orderIds.includes(c.id)) out.push(c);
    }
    return out;
  }, [orderIds, challengeMap, challenges]);

  const kinds = useMemo(
    () => Array.from(new Set(challenges.map((c) => c.kind).filter(Boolean))).sort(),
    [challenges]
  );

  const populateForm = (c: SpecificChallenge) => {
    setIsNewMode(false);
    setSelectedId(c.id);
    setFormError(null);
    setCjkWarning(null);
    setAllowCjk(false);
    setTitle(c.title);
    setKind(c.kind || 'Community Challenge');
    setProblemIds([...(c.problem_ids ?? [])]);
    setTractability(c.tractability ?? '');
    setStatus(c.status ?? '');
    setFirstMilestone(c.first_milestone ?? '');
    setOwners([...(c.owners ?? [])]);
    setEvidence((c.evidence ?? []).map((ev) => ({ ...ev })));
    setIsActive(c.is_active !== false);
    setReason('');

    const zh = c.i18n?.zh;
    setZhTitle(zh?.title ?? '');
    setZhMilestone(zh?.first_milestone ?? '');
    setZhExpanded(Boolean(zh && (zh.title || zh.first_milestone)));
  };

  const startNew = () => {
    setIsNewMode(true);
    setFormError(null);
    setCjkWarning(null);
    setAllowCjk(false);
    setNewId(`CH-${Date.now().toString(36).slice(-4).toUpperCase()}`);
    setTitle('');
    setKind('Community Challenge');
    setProblemIds([]);
    setTractability('');
    setStatus('open');
    setFirstMilestone('');
    setOwners([]);
    setEvidence([]);
    setIsActive(true);
    setReason('');
    setZhTitle('');
    setZhMilestone('');
    setZhExpanded(false);
  };

  useEffect(() => {
    if (!isNewMode && challenges.length > 0) {
      const target = challenges.find((c) => c.id === selectedId) ?? challenges[0];
      if (target) populateForm(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challenges]);

  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.newMode) {
      startNew();
      return;
    }
    if (!focusRequest.id) return;
    const target = challenges.find((c) => c.id === focusRequest.id);
    if (target) {
      if (target.is_active === false && statusFilter === 'active') {
        setStatusFilter('all');
      }
      populateForm(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orderedChallenges.filter((c) => {
      const active = c.is_active !== false;
      if (statusFilter === 'active' && !active) return false;
      if (statusFilter === 'retired' && active) return false;
      if (kindFilter !== 'ALL' && c.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.kind.toLowerCase().includes(q) ||
        c.problem_ids.some((pid) => pid.toLowerCase().includes(q))
      );
    });
  }, [orderedChallenges, search, kindFilter, statusFilter]);

  const filteredProblems = useMemo(() => {
    const q = probPickerSearch.trim().toLowerCase();
    const activeProbs = problems.filter((p) => (p.status ?? 'active') === 'active');
    if (!q) return activeProbs.slice(0, 60);
    return activeProbs
      .filter((p) => p.id.toLowerCase().includes(q) || p.title.toLowerCase().includes(q))
      .slice(0, 60);
  }, [problems, probPickerSearch]);

  const canReorder = search.trim() === '' && kindFilter === 'ALL' && statusFilter === 'active';

  const moveItem = (id: string, delta: -1 | 1) => {
    const vis = filteredList.map((c) => c.id);
    const idx = vis.indexOf(id);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= vis.length) return;
    const swapId = vis[swapIdx];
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
      await adminApi.reorderChallenges(orderIds);
      await onRefresh();
      setOrderDirty(false);
      onNotify('Saved Specific Challenges display order.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to save order.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCjkWarning(null);
    if (!title.trim()) {
      setFormError('Challenge title is required.');
      return;
    }

    const zh: SpecificChallengeZhOverride = {};
    if (zhTitle.trim()) zh.title = zhTitle.trim();
    if (zhMilestone.trim()) zh.first_milestone = zhMilestone.trim();

    const payload = {
      id: isNewMode ? newId.trim() : undefined,
      title: title.trim(),
      kind: kind.trim() || 'Community Challenge',
      problem_ids: problemIds,
      tractability: tractability.trim() || null,
      status: status.trim() || null,
      first_milestone: firstMilestone.trim() || null,
      owners,
      evidence,
      is_active: isActive,
      i18n: Object.keys(zh).length > 0 ? { zh } : {},
      reason: reason.trim() || undefined,
      allow_cjk: allowCjk,
    };

    setSaving(true);
    try {
      if (isNewMode) {
        const res = await adminApi.createChallenge(payload);
        setSelectedId(res.id);
        setIsNewMode(false);
        await onRefresh();
        onNotify(`Created & published Challenge ${res.id}.`);
      } else {
        await adminApi.updateChallenge(selectedId, payload);
        await onRefresh();
        onNotify(`Saved & published Challenge ${selectedId}.`);
      }
      setAllowCjk(false);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.message.includes('CJK characters')) setCjkWarning(err.message);
        else setFormError(err.message);
      } else {
        setFormError('Failed to save challenge.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async () => {
    if (isNewMode || !selectedId) return;
    const nextActive = !isActive;
    setSaving(true);
    try {
      await adminApi.updateChallenge(selectedId, {
        is_active: nextActive,
        reason: nextActive ? 'Restored via Admin CMS' : 'Retired via Admin CMS',
      });
      await onRefresh();
      onNotify(
        nextActive ? `Restored Challenge ${selectedId}.` : `Retired Challenge ${selectedId}.`
      );
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Status update failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (isNewMode || !selectedId) return;
    const confirmed = window.prompt(
      `PERMANENTLY DELETE Challenge "${selectedId}"?\nType "${selectedId}" to confirm:`
    );
    if (confirmed !== selectedId) return;
    setSaving(true);
    try {
      await adminApi.deleteChallenge(selectedId);
      setSelectedId('');
      await onRefresh();
      onNotify(`Deleted Challenge ${selectedId}.`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const activeCount = challenges.filter((c) => c.is_active !== false).length;
  const retiredCount = challenges.length - activeCount;

  return (
    <div className="ed-cms-grid">
      <aside className="ed-cms-list-panel" aria-label="Specific Challenges list">
        <div className="ed-between" style={{ gap: '8px' }}>
          <strong className="ed-small">
            Challenges ({activeCount} active{retiredCount > 0 ? ` · ${retiredCount} retired` : ''})
          </strong>
          <button type="button" className="ed-btn is-primary is-sm" onClick={startNew}>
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
              placeholder="Search ID, title, Problem…"
            />
          </div>
          <div className="ed-inline" style={{ gap: '6px' }}>
            <select
              className="ed-select"
              style={{ flex: 1, fontSize: '12.5px', padding: '6px 8px' }}
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              aria-label="Filter by origin kind"
            >
              <option value="ALL">All Origins</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {k}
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
          {filteredList.map((c, idx) => {
            const isSel = !isNewMode && c.id === selectedId;
            const isRet = c.is_active === false;
            return (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                className={`ed-cms-list-item ${isSel ? 'is-selected' : ''} ${isRet ? 'is-retired' : ''}`}
                onClick={() => populateForm(c)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    populateForm(c);
                  }
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="ed-inline" style={{ gap: '6px', flexWrap: 'wrap' }}>
                    <span className="ed-mono ed-code" style={{ fontSize: '12px' }}>
                      {c.id}
                    </span>
                    <span className="ed-tag" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                      {c.kind}
                    </span>
                    {isRet && (
                      <span className="ed-tag is-del" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                        Retired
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
                    {c.title}
                  </div>
                </div>
                {canReorder && (
                  <div className="ed-cms-order-btns" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="ed-cms-order-btn"
                      disabled={idx === 0}
                      onClick={() => moveItem(c.id, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      className="ed-cms-order-btn"
                      disabled={idx === filteredList.length - 1}
                      onClick={() => moveItem(c.id, 1)}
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
              No matching Challenges.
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
                  setOrderIds(challenges.map((c) => c.id));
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

      <form className="ed-panel ed-form" onSubmit={handleSubmit}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <span className="ed-section-label">
              {isNewMode ? 'Create Specific Challenge' : `Editing ${selectedId}`}
            </span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              {isNewMode ? 'New Specific Challenge' : title || selectedId}
            </h2>
          </div>
          <div className="ed-inline" style={{ gap: '8px' }}>
            {!isNewMode && isActive && (
              <button
                type="button"
                className="ed-btn is-ghost is-sm"
                onClick={() =>
                  onOpenPublicHash(
                    problemIds[0]
                      ? `challenges?problem=${encodeURIComponent(problemIds[0])}`
                      : 'challenges'
                  )
                }
              >
                <span>View Live</span>
                <ArrowUpRightIcon size={12} />
              </button>
            )}
            {isNewMode && challenges[0] && (
              <button
                type="button"
                className="ed-btn is-sm"
                onClick={() =>
                  populateForm(challenges.find((c) => c.id === selectedId) ?? challenges[0])
                }
              >
                <RotateCcwIcon size={12} />
                <span>Cancel New</span>
              </button>
            )}
          </div>
        </div>

        <div className="ed-cms-section">
          <span className="ed-section-label">1. Challenge Core Details</span>
          <div className="ed-field-row">
            <label className="ed-field" style={{ flex: '1 1 150px' }}>
              Challenge ID {isNewMode ? '(required)' : '(locked)'}
              <input
                type="text"
                className="ed-input ed-mono"
                value={isNewMode ? newId : selectedId}
                onChange={(e) => setNewId(e.target.value)}
                disabled={!isNewMode}
                required={isNewMode}
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 180px' }}>
              Origin / Kind
              <input
                type="text"
                className="ed-input"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                placeholder="e.g. Manuscript, Literature, Community Challenge"
                required
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 140px' }}>
              Tractability
              <input
                type="text"
                className="ed-input"
                value={tractability}
                onChange={(e) => setTractability(e.target.value)}
                placeholder="e.g. Short-term / Medium"
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 130px' }}>
              Workflow Status
              <input
                type="text"
                className="ed-input"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                placeholder="e.g. open / claimed"
              />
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
            First Milestone (EN · supports multi-paragraph line breaks)
            <textarea
              className="ed-textarea"
              rows={3}
              value={firstMilestone}
              onChange={(e) => setFirstMilestone(e.target.value)}
              placeholder="Describe the first concrete research or engineering milestone..."
            />
          </label>
        </div>

        <div className="ed-cms-section">
          <span className="ed-section-label">2. Parent Open Problems &amp; Owners</span>

          <div className="ed-stack" style={{ gap: '6px' }}>
            <span className="ed-small" style={{ fontWeight: 500 }}>
              Mapped Open Problems ({problemIds.length})
            </span>
            {problemIds.length > 0 && (
              <div className="ed-chip-row">
                {problemIds.map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    className="ed-tag is-ink ed-mono"
                    onClick={() => setProblemIds((prev) => prev.filter((x) => x !== pid))}
                  >
                    <span>{pid}</span>
                    <XIcon size={11} />
                  </button>
                ))}
              </div>
            )}
            <input
              type="search"
              className="ed-input"
              value={probPickerSearch}
              onChange={(e) => setProbPickerSearch(e.target.value)}
              placeholder="Search Open Problems to link..."
            />
            <div className="ed-cms-picker-list">
              {filteredProblems.map((p) => {
                const checked = problemIds.includes(p.id);
                return (
                  <label key={p.id} className="ed-cms-picker-row">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setProblemIds((prev) =>
                          checked ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                        )
                      }
                    />
                    <span className="ed-mono ed-code" style={{ flexShrink: 0 }}>
                      {p.id}
                    </span>
                    <span className="ed-muted">{p.title}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="ed-stack" style={{ gap: '6px' }}>
            <span className="ed-small" style={{ fontWeight: 500 }}>
              Owners / Stewards ({owners.length})
            </span>
            {owners.length > 0 && (
              <div className="ed-chip-row">
                {owners.map((ow) => (
                  <button
                    key={ow}
                    type="button"
                    className="ed-tag is-ink"
                    onClick={() => setOwners((prev) => prev.filter((x) => x !== ow))}
                  >
                    <span>{ow}</span>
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
                value={newOwnerInput}
                onChange={(e) => setNewOwnerInput(e.target.value)}
                placeholder="Add owner name / affiliation..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newOwnerInput.trim()) {
                    e.preventDefault();
                    const v = newOwnerInput.trim();
                    if (!owners.includes(v)) setOwners((prev) => [...prev, v]);
                    setNewOwnerInput('');
                  }
                }}
              />
              <button
                type="button"
                className="ed-btn is-sm"
                onClick={() => {
                  const v = newOwnerInput.trim();
                  if (!v) return;
                  if (!owners.includes(v)) setOwners((prev) => [...prev, v]);
                  setNewOwnerInput('');
                }}
              >
                <PlusIcon size={12} />
                <span>Add</span>
              </button>
            </div>
          </div>
        </div>

        {/* Section 3: Structured Literature Evidence */}
        <div className="ed-cms-section">
          <div className="ed-between">
            <span className="ed-section-label">3. Literature Evidence ({evidence.length})</span>
            <button
              type="button"
              className="ed-btn is-sm"
              onClick={() =>
                setEvidence((prev) => [
                  ...prev,
                  { source_id: '', location: '', quote: '', url: '' },
                ])
              }
            >
              <PlusIcon size={12} />
              <span>Add Evidence Row</span>
            </button>
          </div>
          {evidence.length === 0 && (
            <p className="ed-small ed-faint" style={{ margin: 0 }}>
              No literature evidence rows attached yet.
            </p>
          )}
          {evidence.map((ev, idx) => (
            <div key={idx} className="ed-lineage-box" style={{ gap: '8px' }}>
              <div className="ed-between">
                <span className="ed-mono ed-small ed-faint">Evidence #{idx + 1}</span>
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  onClick={() => setEvidence((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <TrashIcon size={12} />
                  <span>Remove</span>
                </button>
              </div>
              <div className="ed-field-row">
                <label className="ed-field" style={{ flex: '1 1 160px' }}>
                  Source ID
                  <input
                    type="text"
                    list="cms-reference-ids"
                    className="ed-input ed-mono"
                    value={ev.source_id ?? ''}
                    onChange={(e) =>
                      setEvidence((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, source_id: e.target.value } : item
                        )
                      )
                    }
                    placeholder="e.g. R01"
                  />
                </label>
                <label className="ed-field" style={{ flex: '1 1 160px' }}>
                  Location (Section / Page)
                  <input
                    type="text"
                    className="ed-input"
                    value={ev.location ?? ''}
                    onChange={(e) =>
                      setEvidence((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, location: e.target.value } : item
                        )
                      )
                    }
                    placeholder="e.g. Section 3.2"
                  />
                </label>
                <label className="ed-field" style={{ flex: '1 1 200px' }}>
                  Direct URL (optional)
                  <input
                    type="url"
                    className="ed-input"
                    value={ev.url ?? ''}
                    onChange={(e) =>
                      setEvidence((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item))
                      )
                    }
                    placeholder="https://..."
                  />
                </label>
              </div>
              <label className="ed-field">
                Quote / Excerpt
                <textarea
                  className="ed-textarea"
                  rows={2}
                  value={ev.quote ?? ''}
                  onChange={(e) =>
                    setEvidence((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, quote: e.target.value } : item))
                    )
                  }
                />
              </label>
            </div>
          ))}
          <datalist id="cms-reference-ids">
            {references.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title.slice(0, 70)}
              </option>
            ))}
          </datalist>
        </div>

        {/* Section 4: Optional ZH Override */}
        <div style={{ border: '1px solid var(--ed-border)', borderRadius: '10px', overflow: 'hidden' }}>
          <button
            type="button"
            className="ed-disclosure-trigger"
            onClick={() => setZhExpanded((v) => !v)}
          >
            <span>4. Optional Chinese (ZH) Translation Override</span>
            <ChevronDownIcon
              size={14}
              className={`ed-disclosure-chevron ${zhExpanded ? 'is-open' : ''}`}
            />
          </button>
          {zhExpanded && (
            <div className="ed-disclosure-body">
              <label className="ed-field">
                Challenge Title (ZH)
                <input
                  type="text"
                  className="ed-input"
                  value={zhTitle}
                  onChange={(e) => setZhTitle(e.target.value)}
                />
              </label>
              <label className="ed-field">
                First Milestone (ZH)
                <textarea
                  className="ed-textarea"
                  rows={2}
                  value={zhMilestone}
                  onChange={(e) => setZhMilestone(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>

        <label className="ed-field">
          Audit Note (optional)
          <input
            type="text"
            className="ed-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional note for audit log..."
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
              <span>Confirm: CJK text in English fields is intentional</span>
            </label>
          </div>
        )}

        {formError && <div className="ed-notice is-accent">{formError}</div>}

        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <button type="submit" className="ed-btn is-primary" disabled={saving}>
            {saving ? 'Saving…' : isNewMode ? 'Create & Publish Live' : 'Save & Publish Live'}
          </button>

          {!isNewMode && selectedId && (
            <div className="ed-inline" style={{ gap: '8px' }}>
              <button
                type="button"
                className="ed-btn is-sm"
                disabled={saving}
                onClick={() => void handleToggleActive()}
              >
                {isActive ? 'Retire Challenge' : 'Restore to Active'}
              </button>
              <button
                type="button"
                className="ed-btn is-del-outline is-sm"
                disabled={saving}
                onClick={() => void handleDelete()}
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
