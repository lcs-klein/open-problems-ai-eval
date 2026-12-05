import React, { useEffect, useState } from 'react';
import type {
  AdminSiteConfigResponse,
  PublicBundle,
  ReproducePackage,
  RubricDimension,
  TerminologyRule,
} from '@opae/core';
import { PlusIcon, TrashIcon } from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

interface AgendaMetaRulesTabProps {
  siteConfig: AdminSiteConfigResponse;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const AgendaMetaRulesTab: React.FC<AgendaMetaRulesTabProps> = ({
  siteConfig,
  onRefresh,
  onNotify,
}) => {
  const [project, setProject] = useState<PublicBundle['project']>(siteConfig.project);
  const [taxonomy, setTaxonomy] = useState<PublicBundle['taxonomy']>(siteConfig.taxonomy);
  const [rubric, setRubric] = useState<RubricDimension[]>(siteConfig.rubric);
  const [rules, setRules] = useState<TerminologyRule[]>(siteConfig.terminology_rules);
  const [recomputeAlerts, setRecomputeAlerts] = useState(true);
  const [packages, setPackages] = useState<ReproducePackage[]>(siteConfig.reproduce_packages);

  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setProject(siteConfig.project);
    setTaxonomy(siteConfig.taxonomy);
    setRubric(siteConfig.rubric);
    setRules(siteConfig.terminology_rules);
    setPackages(siteConfig.reproduce_packages);
  }, [siteConfig]);

  const saveSection = async (
    section: 'project' | 'taxonomy' | 'rubric' | 'terminology_rules' | 'reproduce_packages',
    value: unknown,
    label: string,
    extra?: { recompute_alerts?: boolean }
  ) => {
    setError(null);
    setSavingSection(section);
    try {
      const res = await adminApi.updateSiteConfig(section, value, {
        reason: `Updated ${label} via Admin CMS`,
        ...extra,
      });
      await onRefresh();
      const extraNote =
        section === 'terminology_rules' && res.recomputed_problems
          ? ` (recomputed alerts on ${res.recomputed_problems} problems)`
          : '';
      onNotify(`Saved ${label}${extraNote}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Failed to save ${label}.`);
    } finally {
      setSavingSection(null);
    }
  };

  return (
    <div className="ed-stack" style={{ gap: '20px' }}>
      {error && <div className="ed-notice is-accent">{error}</div>}

      {/* 1. Project Metadata & Taxonomy */}
      <form
        className="ed-panel ed-form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveSection('project', project, 'Project Metadata');
        }}
      >
        <div className="ed-between">
          <div>
            <span className="ed-section-label">1. Companion Paper &amp; Project Info</span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Project Metadata
            </h2>
          </div>
          <button
            type="submit"
            className="ed-btn is-primary is-sm"
            disabled={savingSection === 'project'}
          >
            {savingSection === 'project' ? 'Saving…' : 'Save Project Info'}
          </button>
        </div>

        <div className="ed-cms-bilingual">
          <label className="ed-field">
            Project Title (EN)
            <input
              type="text"
              className="ed-input"
              value={project.title}
              onChange={(e) => setProject((prev) => ({ ...prev, title: e.target.value }))}
            />
          </label>
          <label className="ed-field">
            Project Title (ZH optional)
            <input
              type="text"
              className="ed-input"
              value={project.i18n?.zh?.title ?? ''}
              onChange={(e) =>
                setProject((prev) => ({
                  ...prev,
                  i18n: { zh: { ...prev.i18n?.zh, title: e.target.value } },
                }))
              }
            />
          </label>
        </div>

        <div className="ed-cms-bilingual">
          <label className="ed-field">
            Subtitle (EN)
            <input
              type="text"
              className="ed-input"
              value={project.subtitle}
              onChange={(e) => setProject((prev) => ({ ...prev, subtitle: e.target.value }))}
            />
          </label>
          <label className="ed-field">
            Subtitle (ZH optional)
            <input
              type="text"
              className="ed-input"
              value={project.i18n?.zh?.subtitle ?? ''}
              onChange={(e) =>
                setProject((prev) => ({
                  ...prev,
                  i18n: { zh: { ...prev.i18n?.zh, subtitle: e.target.value } },
                }))
              }
            />
          </label>
        </div>

        <div className="ed-field-row">
          <label className="ed-field" style={{ flex: '2 1 220px' }}>
            Manuscript Citation / Reference
            <input
              type="text"
              className="ed-input"
              value={project.manuscript}
              onChange={(e) => setProject((prev) => ({ ...prev, manuscript: e.target.value }))}
            />
          </label>
          <label className="ed-field" style={{ flex: '1 1 140px' }}>
            Manuscript Date
            <input
              type="text"
              className="ed-input ed-mono"
              value={project.manuscript_date}
              onChange={(e) => setProject((prev) => ({ ...prev, manuscript_date: e.target.value }))}
            />
          </label>
          <label className="ed-field" style={{ flex: '2 1 220px' }}>
            Paper URL (optional)
            <input
              type="url"
              className="ed-input"
              value={project.paper_url ?? ''}
              onChange={(e) => setProject((prev) => ({ ...prev, paper_url: e.target.value }))}
            />
          </label>
        </div>
      </form>

      {/* 2. Taxonomy Labels (Fixed 7 Categories are read-only notice) */}
      <form
        className="ed-panel ed-form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveSection('taxonomy', taxonomy, 'Taxonomy Labels');
        }}
      >
        <div className="ed-between">
          <div>
            <span className="ed-section-label">2. Three-Tier Taxonomy Labels</span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Taxonomy Tier Names (7 Fixed Categories: F · T · V · D · L · I · P)
            </h2>
          </div>
          <button
            type="submit"
            className="ed-btn is-primary is-sm"
            disabled={savingSection === 'taxonomy'}
          >
            {savingSection === 'taxonomy' ? 'Saving…' : 'Save Taxonomy'}
          </button>
        </div>

        <div className="ed-field-row">
          <label className="ed-field" style={{ flex: '1 1 180px' }}>
            Tier 1 Label (EN)
            <input
              type="text"
              className="ed-input"
              value={taxonomy.tier1_label}
              onChange={(e) => setTaxonomy((prev) => ({ ...prev, tier1_label: e.target.value }))}
            />
          </label>
          <label className="ed-field" style={{ flex: '1 1 180px' }}>
            Tier 2 Label (EN)
            <input
              type="text"
              className="ed-input"
              value={taxonomy.tier2_label}
              onChange={(e) => setTaxonomy((prev) => ({ ...prev, tier2_label: e.target.value }))}
            />
          </label>
          <label className="ed-field" style={{ flex: '1 1 180px' }}>
            Tier 3 Label (EN)
            <input
              type="text"
              className="ed-input"
              value={taxonomy.tier3_label}
              onChange={(e) => setTaxonomy((prev) => ({ ...prev, tier3_label: e.target.value }))}
            />
          </label>
        </div>
      </form>

      {/* 3. Screening Rubric (Q1-Q5) */}
      <form
        className="ed-panel ed-form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveSection('rubric', rubric, 'Screening Rubric');
        }}
      >
        <div className="ed-between">
          <div>
            <span className="ed-section-label">3. Five-Dimension Rubric ({rubric.length})</span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Screening Rubric Dimensions
            </h2>
          </div>
          <button
            type="submit"
            className="ed-btn is-primary is-sm"
            disabled={savingSection === 'rubric'}
          >
            {savingSection === 'rubric' ? 'Saving…' : 'Save Rubric'}
          </button>
        </div>

        {rubric.map((dim, idx) => (
          <div key={dim.id || idx} className="ed-cms-section">
            <div className="ed-field-row">
              <label className="ed-field" style={{ width: '90px' }}>
                ID
                <input
                  type="text"
                  className="ed-input ed-mono"
                  value={dim.id}
                  onChange={(e) =>
                    setRubric((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, id: e.target.value } : r))
                    )
                  }
                />
              </label>
              <label className="ed-field" style={{ flex: '1 1 200px' }}>
                Label (EN)
                <input
                  type="text"
                  className="ed-input"
                  value={dim.label}
                  onChange={(e) =>
                    setRubric((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r))
                    )
                  }
                />
              </label>
              <label className="ed-field" style={{ flex: '1 1 200px' }}>
                Rule / Gate Note (EN)
                <input
                  type="text"
                  className="ed-input"
                  value={dim.rule ?? ''}
                  onChange={(e) =>
                    setRubric((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, rule: e.target.value } : r))
                    )
                  }
                />
              </label>
            </div>
            <label className="ed-field">
              Description (EN)
              <textarea
                className="ed-textarea"
                rows={2}
                value={dim.description}
                onChange={(e) =>
                  setRubric((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r))
                  )
                }
              />
            </label>
          </div>
        ))}
      </form>

      {/* 4. Terminology Lock Rules */}
      <form
        className="ed-panel ed-form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveSection('terminology_rules', rules, 'Terminology Lock Rules', {
            recompute_alerts: recomputeAlerts,
          });
        }}
      >
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <span className="ed-section-label">4. Terminology Lock ({rules.length} rules)</span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Locked Manuscript Terminology Rules
            </h2>
          </div>
          <div className="ed-inline" style={{ gap: '8px' }}>
            <button
              type="button"
              className="ed-btn is-sm"
              onClick={() =>
                setRules((prev) => [
                  ...prev,
                  {
                    id: `TERM-${prev.length + 1}`,
                    locked_term: '',
                    disallowed_substitutes: [],
                    severity: 'warning',
                    paper_context: '',
                    rationale: '',
                  },
                ])
              }
            >
              <PlusIcon size={12} />
              <span>Add Rule</span>
            </button>
            <button
              type="submit"
              className="ed-btn is-primary is-sm"
              disabled={savingSection === 'terminology_rules'}
            >
              {savingSection === 'terminology_rules' ? 'Saving…' : 'Save Terminology Rules'}
            </button>
          </div>
        </div>

        <label className="ed-inline ed-small" style={{ gap: '8px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={recomputeAlerts}
            onChange={(e) => setRecomputeAlerts(e.target.checked)}
          />
          <span>Recompute terminology alerts across all Open Problems immediately on save</span>
        </label>

        {rules.map((rule, idx) => (
          <div key={idx} className="ed-cms-section">
            <div className="ed-between">
              <span className="ed-mono ed-small ed-faint">Rule #{idx + 1}</span>
              <button
                type="button"
                className="ed-btn is-ghost is-sm"
                onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
              >
                <TrashIcon size={12} />
                <span>Remove</span>
              </button>
            </div>
            <div className="ed-field-row">
              <label className="ed-field" style={{ flex: '1 1 120px' }}>
                Rule ID
                <input
                  type="text"
                  className="ed-input ed-mono"
                  value={rule.id}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, id: e.target.value } : r))
                    )
                  }
                />
              </label>
              <label className="ed-field" style={{ flex: '1 1 180px' }}>
                Locked Term
                <input
                  type="text"
                  className="ed-input"
                  value={rule.locked_term}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, locked_term: e.target.value } : r))
                    )
                  }
                  required
                />
              </label>
              <label className="ed-field" style={{ flex: '2 1 220px' }}>
                Disallowed Substitutes (comma-separated)
                <input
                  type="text"
                  className="ed-input"
                  value={rule.disallowed_substitutes.join(', ')}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) =>
                        i === idx
                          ? {
                              ...r,
                              disallowed_substitutes: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            }
                          : r
                      )
                    )
                  }
                />
              </label>
              <label className="ed-field" style={{ width: '120px' }}>
                Severity
                <select
                  className="ed-select"
                  value={rule.severity}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) =>
                        i === idx
                          ? { ...r, severity: e.target.value as 'error' | 'warning' }
                          : r
                      )
                    )
                  }
                >
                  <option value="warning">Warning</option>
                  <option value="error">Error</option>
                </select>
              </label>
            </div>
            <div className="ed-field-row">
              <label className="ed-field" style={{ flex: '1 1 180px' }}>
                Paper Context
                <input
                  type="text"
                  className="ed-input"
                  value={rule.paper_context}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, paper_context: e.target.value } : r))
                    )
                  }
                />
              </label>
              <label className="ed-field" style={{ flex: '2 1 260px' }}>
                Rationale
                <input
                  type="text"
                  className="ed-input"
                  value={rule.rationale}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, rationale: e.target.value } : r))
                    )
                  }
                />
              </label>
            </div>
          </div>
        ))}
      </form>

      {/* 5. Methodology Reproduce Packages */}
      <form
        className="ed-panel ed-form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveSection('reproduce_packages', packages, 'Reproduce Packages');
        }}
      >
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <span className="ed-section-label">
              5. Methodology Replay Kits ({packages.length})
            </span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Downloadable Reproduce Packages
            </h2>
          </div>
          <div className="ed-inline" style={{ gap: '8px' }}>
            <button
              type="button"
              className="ed-btn is-sm"
              onClick={() =>
                setPackages((prev) => [
                  ...prev,
                  {
                    id: `pkg-${prev.length + 1}`,
                    title: '',
                    href: '',
                    command: '',
                    description: '',
                  },
                ])
              }
            >
              <PlusIcon size={12} />
              <span>Add Package</span>
            </button>
            <button
              type="submit"
              className="ed-btn is-primary is-sm"
              disabled={savingSection === 'reproduce_packages'}
            >
              {savingSection === 'reproduce_packages' ? 'Saving…' : 'Save Packages'}
            </button>
          </div>
        </div>

        {packages.map((pkg, idx) => (
          <div key={idx} className="ed-cms-section">
            <div className="ed-between">
              <span className="ed-mono ed-small ed-faint">Package #{idx + 1}</span>
              <button
                type="button"
                className="ed-btn is-ghost is-sm"
                onClick={() => setPackages((prev) => prev.filter((_, i) => i !== idx))}
              >
                <TrashIcon size={12} />
                <span>Remove</span>
              </button>
            </div>
            <div className="ed-field-row">
              <label className="ed-field" style={{ flex: '1 1 140px' }}>
                ID
                <input
                  type="text"
                  className="ed-input ed-mono"
                  value={pkg.id}
                  onChange={(e) =>
                    setPackages((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, id: e.target.value } : p))
                    )
                  }
                />
              </label>
              <label className="ed-field" style={{ flex: '2 1 220px' }}>
                Title
                <input
                  type="text"
                  className="ed-input"
                  value={pkg.title}
                  onChange={(e) =>
                    setPackages((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, title: e.target.value } : p))
                    )
                  }
                />
              </label>
              <label className="ed-field" style={{ flex: '2 1 220px' }}>
                Download Href
                <input
                  type="text"
                  className="ed-input ed-mono"
                  value={pkg.href}
                  onChange={(e) =>
                    setPackages((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, href: e.target.value } : p))
                    )
                  }
                />
              </label>
            </div>
            <label className="ed-field">
              Replay Command
              <input
                type="text"
                className="ed-input ed-mono"
                value={pkg.command}
                onChange={(e) =>
                  setPackages((prev) =>
                    prev.map((p, i) => (i === idx ? { ...p, command: e.target.value } : p))
                  )
                }
              />
            </label>
            <label className="ed-field">
              Description
              <textarea
                className="ed-textarea"
                rows={2}
                value={pkg.description}
                onChange={(e) =>
                  setPackages((prev) =>
                    prev.map((p, i) => (i === idx ? { ...p, description: e.target.value } : p))
                  )
                }
              />
            </label>
          </div>
        ))}
      </form>
    </div>
  );
};
