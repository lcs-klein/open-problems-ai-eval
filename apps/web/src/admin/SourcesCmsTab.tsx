import React, { useEffect, useMemo, useState } from 'react';
import type { AdminReferenceRecord } from '@opae/core';
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  TrashIcon,
} from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

interface SourcesCmsTabProps {
  references: AdminReferenceRecord[];
  focusRequest: { id: string | null; nonce: number } | null;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onOpenPublicHash: (hash: string) => void;
  onJumpToProblem: (problemId: string) => void;
}

export const SourcesCmsTab: React.FC<SourcesCmsTabProps> = ({
  references,
  focusRequest,
  onRefresh,
  onNotify,
  onOpenPublicHash,
  onJumpToProblem,
}) => {
  const [search, setSearch] = useState('');
  const [onlyTable2, setOnlyTable2] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(references[0]?.id ?? '');
  const [isNewMode, setIsNewMode] = useState(false);

  const [orderIds, setOrderIds] = useState<string[]>(() => references.map((r) => r.id));
  const [orderDirty, setOrderDirty] = useState(false);

  useEffect(() => {
    setOrderIds(references.map((r) => r.id));
    setOrderDirty(false);
  }, [references]);

  // Form fields
  const [newId, setNewId] = useState('');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [type, setType] = useState('');
  const [table2, setTable2] = useState(false);
  const [reason, setReason] = useState('');

  // Optional ZH override
  const [zhExpanded, setZhExpanded] = useState(false);
  const [zhTitle, setZhTitle] = useState('');
  const [zhType, setZhType] = useState('');

  const [allowCjk, setAllowCjk] = useState(false);
  const [cjkWarning, setCjkWarning] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const refMap = useMemo(() => {
    const map = new Map<string, AdminReferenceRecord>();
    for (const r of references) map.set(r.id, r);
    return map;
  }, [references]);

  const orderedRefs = useMemo(() => {
    const out: AdminReferenceRecord[] = [];
    for (const id of orderIds) {
      const r = refMap.get(id);
      if (r) out.push(r);
    }
    for (const r of references) {
      if (!orderIds.includes(r.id)) out.push(r);
    }
    return out;
  }, [orderIds, refMap, references]);

  const selectedRef = !isNewMode ? refMap.get(selectedId) : undefined;

  const populateForm = (r: AdminReferenceRecord) => {
    setIsNewMode(false);
    setSelectedId(r.id);
    setFormError(null);
    setCjkWarning(null);
    setAllowCjk(false);
    setTitle(r.title);
    setUrl(r.url ?? '');
    setType(r.type ?? '');
    setTable2(Boolean(r.table2));
    setReason('');

    const zh = r.i18n?.zh;
    setZhTitle(zh?.title ?? '');
    setZhType(zh?.type ?? '');
    setZhExpanded(Boolean(zh && (zh.title || zh.type)));
  };

  const startNew = () => {
    setIsNewMode(true);
    setFormError(null);
    setCjkWarning(null);
    setAllowCjk(false);
    setNewId(`REF-${Date.now().toString(36).slice(-4).toUpperCase()}`);
    setTitle('');
    setUrl('');
    setType('Literature');
    setTable2(false);
    setReason('');
    setZhTitle('');
    setZhType('');
    setZhExpanded(false);
  };

  useEffect(() => {
    if (!isNewMode && references.length > 0) {
      const target = references.find((r) => r.id === selectedId) ?? references[0];
      if (target) populateForm(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [references]);

  useEffect(() => {
    if (!focusRequest?.id) return;
    const target = references.find((r) => r.id === focusRequest.id);
    if (target) populateForm(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orderedRefs.filter((r) => {
      if (onlyTable2 && !r.table2) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        (r.type ?? '').toLowerCase().includes(q) ||
        r.linked_problem_ids.some((pid) => pid.toLowerCase().includes(q))
      );
    });
  }, [orderedRefs, search, onlyTable2]);

  const canReorder = search.trim() === '' && !onlyTable2;

  const moveItem = (id: string, delta: -1 | 1) => {
    const vis = filteredList.map((r) => r.id);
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
      await adminApi.reorderReferences(orderIds);
      await onRefresh();
      setOrderDirty(false);
      onNotify('Saved Literature Sources display order.');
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
      setFormError('Reference title is required.');
      return;
    }

    const zh: { title?: string; type?: string } = {};
    if (zhTitle.trim()) zh.title = zhTitle.trim();
    if (zhType.trim()) zh.type = zhType.trim();

    const payload = {
      id: isNewMode ? newId.trim() : undefined,
      title: title.trim(),
      url: url.trim() || null,
      type: type.trim() || null,
      table2,
      i18n: Object.keys(zh).length > 0 ? { zh } : {},
      reason: reason.trim() || undefined,
      allow_cjk: allowCjk,
    };

    setSaving(true);
    try {
      if (isNewMode) {
        const res = await adminApi.createReference(payload);
        setSelectedId(res.id);
        setIsNewMode(false);
        await onRefresh();
        onNotify(`Created & published Literature Source ${res.id}.`);
      } else {
        await adminApi.updateReference(selectedId, payload);
        await onRefresh();
        onNotify(`Saved & published Literature Source ${selectedId}.`);
      }
      setAllowCjk(false);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.message.includes('CJK characters')) setCjkWarning(err.message);
        else setFormError(err.message);
      } else {
        setFormError('Failed to save literature source.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (isNewMode || !selectedId || !selectedRef) return;
    const linked = selectedRef.linked_problem_ids;
    if (linked.length > 0) {
      const ok = window.confirm(
        `Literature Source "${selectedId}" is currently cited by ${linked.length} Open Problem(s): ${linked.join(', ')}.\n\nDetach this citation from those Open Problems and permanently delete "${selectedId}"?`
      );
      if (!ok) return;
    } else {
      const ok = window.confirm(`Permanently delete Literature Source "${selectedId}"?`);
      if (!ok) return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await adminApi.deleteReference(selectedId, linked.length > 0);
      setSelectedId('');
      await onRefresh();
      onNotify(`Deleted Literature Source ${selectedId}.`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const table2Count = references.filter((r) => r.table2).length;

  return (
    <div className="ed-cms-grid">
      <aside className="ed-cms-list-panel" aria-label="Literature Sources list">
        <div className="ed-between" style={{ gap: '8px' }}>
          <strong className="ed-small">
            Sources ({references.length} · {table2Count} Table 2)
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
          <label className="ed-inline ed-small" style={{ cursor: 'pointer', gap: '6px' }}>
            <input
              type="checkbox"
              checked={onlyTable2}
              onChange={(e) => setOnlyTable2(e.target.checked)}
            />
            <span>Table 2 initiatives &amp; core papers only</span>
          </label>
        </div>

        <div className="ed-cms-list-scroll">
          {filteredList.map((r, idx) => {
            const isSel = !isNewMode && r.id === selectedId;
            return (
              <div
                key={r.id}
                role="button"
                tabIndex={0}
                className={`ed-cms-list-item ${isSel ? 'is-selected' : ''}`}
                onClick={() => populateForm(r)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    populateForm(r);
                  }
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="ed-inline" style={{ gap: '6px', flexWrap: 'wrap' }}>
                    <span className="ed-mono ed-code" style={{ fontSize: '12px' }}>
                      {r.id}
                    </span>
                    {r.table2 && (
                      <span className="ed-tag" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                        Table 2
                      </span>
                    )}
                    {r.linked_problem_ids.length > 0 && (
                      <span className="ed-mono ed-faint" style={{ fontSize: '11px' }}>
                        {r.linked_problem_ids.length} cited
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
                    {r.title}
                  </div>
                </div>
                {canReorder && (
                  <div className="ed-cms-order-btns" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="ed-cms-order-btn"
                      disabled={idx === 0}
                      onClick={() => moveItem(r.id, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      className="ed-cms-order-btn"
                      disabled={idx === filteredList.length - 1}
                      onClick={() => moveItem(r.id, 1)}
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
              No matching Literature Sources.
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
                  setOrderIds(references.map((r) => r.id));
                  setOrderDirty(false);
                }}
              >
                Reset
              </button>
            </>
          ) : (
            <span className="ed-small ed-faint">
              {canReorder ? 'Use ▲▼ to reorder list' : 'Clear filters to reorder'}
            </span>
          )}
        </div>
      </aside>

      <form className="ed-panel ed-form" onSubmit={handleSubmit}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <span className="ed-section-label">
              {isNewMode ? 'Create Literature Source' : `Editing ${selectedId}`}
            </span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              {isNewMode ? 'New Literature Source' : title || selectedId}
            </h2>
          </div>
          <div className="ed-inline" style={{ gap: '8px' }}>
            {!isNewMode && selectedId && (
              <button
                type="button"
                className="ed-btn is-ghost is-sm"
                onClick={() => onOpenPublicHash(`sources/${encodeURIComponent(selectedId)}`)}
              >
                <span>View Live</span>
                <ArrowUpRightIcon size={12} />
              </button>
            )}
            {isNewMode && references[0] && (
              <button
                type="button"
                className="ed-btn is-sm"
                onClick={() =>
                  populateForm(references.find((r) => r.id === selectedId) ?? references[0])
                }
              >
                <RotateCcwIcon size={12} />
                <span>Cancel New</span>
              </button>
            )}
          </div>
        </div>

        <div className="ed-cms-section">
          <span className="ed-section-label">1. Bibliographic Fields</span>
          <div className="ed-field-row">
            <label className="ed-field" style={{ flex: '1 1 150px' }}>
              Source ID {isNewMode ? '(required)' : '(locked)'}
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
              Type / Category
              <input
                type="text"
                className="ed-input"
                value={type}
                onChange={(e) => setType(e.target.value)}
                placeholder="e.g. Paper, Programme, Report, Benchmark"
              />
            </label>
          </div>

          <label className="ed-field">
            Citation Title (EN)
            <input
              type="text"
              className="ed-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>

          <label className="ed-field">
            External URL (DOI / arXiv / Project page)
            <input
              type="url"
              className="ed-input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
            />
          </label>

          <label className="ed-inline ed-small" style={{ cursor: 'pointer', gap: '8px' }}>
            <input
              type="checkbox"
              checked={table2}
              onChange={(e) => setTable2(e.target.checked)}
            />
            <span>Mark as Table 2 Core Programme / Initiative</span>
          </label>
        </div>

        {!isNewMode && selectedRef && (
          <div className="ed-cms-section">
            <span className="ed-section-label">
              Reverse Links — Cited By Open Problems ({selectedRef.linked_problem_ids.length})
            </span>
            {selectedRef.linked_problem_ids.length > 0 ? (
              <div className="ed-chip-row">
                {selectedRef.linked_problem_ids.map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    className="ed-tag is-ink ed-mono"
                    onClick={() => onJumpToProblem(pid)}
                    title={`Edit Open Problem ${pid}`}
                  >
                    {pid}
                  </button>
                ))}
              </div>
            ) : (
              <p className="ed-small ed-faint" style={{ margin: 0 }}>
                Not currently linked in any Open Problem&rsquo;s <code>reference_ids</code>.
              </p>
            )}
          </div>
        )}

        {/* Optional ZH Override */}
        <div style={{ border: '1px solid var(--ed-border)', borderRadius: '10px', overflow: 'hidden' }}>
          <button
            type="button"
            className="ed-disclosure-trigger"
            onClick={() => setZhExpanded((v) => !v)}
          >
            <span>2. Optional Chinese (ZH) Translation Override</span>
            <ChevronDownIcon
              size={14}
              className={`ed-disclosure-chevron ${zhExpanded ? 'is-open' : ''}`}
            />
          </button>
          {zhExpanded && (
            <div className="ed-disclosure-body">
              <label className="ed-field">
                Citation Title (ZH)
                <input
                  type="text"
                  className="ed-input"
                  value={zhTitle}
                  onChange={(e) => setZhTitle(e.target.value)}
                />
              </label>
              <label className="ed-field">
                Type / Category (ZH)
                <input
                  type="text"
                  className="ed-input"
                  value={zhType}
                  onChange={(e) => setZhType(e.target.value)}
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
            <button
              type="button"
              className="ed-btn is-del-outline is-sm"
              disabled={saving}
              onClick={() => void handleDelete()}
            >
              <TrashIcon size={12} />
              <span>Delete Source</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
