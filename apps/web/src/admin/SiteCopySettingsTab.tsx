import React, { useEffect, useState } from 'react';
import type { PublicTabId, SiteSettings } from '@opae/core';
import { getDefaultZh } from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

const PUBLIC_TABS_META: Array<{ id: PublicTabId; label: string; locked?: boolean }> = [
  { id: 'problems', label: 'Open Problems (Home — Always Visible)', locked: true },
  { id: 'challenges', label: 'Specific Challenges' },
  { id: 'sources', label: 'Literature Sources' },
  { id: 'methods', label: 'Methodology & Reproducibility' },
  { id: 'governance', label: 'Governance & Deliberation' },
  { id: 'versions', label: 'Agenda Versions & Snapshots' },
];

interface SiteCopySettingsTabProps {
  siteSettings: SiteSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SiteCopySettingsTab: React.FC<SiteCopySettingsTabProps> = ({
  siteSettings,
  onRefresh,
  onNotify,
}) => {
  const [settings, setSettings] = useState<SiteSettings>(siteSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSettings(siteSettings);
  }, [siteSettings]);

  const toggleTab = (id: PublicTabId) => {
    if (id === 'problems') return;
    setSettings((prev) => {
      const has = prev.visible_tabs.includes(id);
      const next = has
        ? prev.visible_tabs.filter((t) => t !== id)
        : [...prev.visible_tabs, id];
      return { ...prev, visible_tabs: next };
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingSettings(true);
    try {
      await adminApi.updateSiteConfig('site_settings', settings, {
        reason: 'Updated public visibility switches and site settings',
      });
      await onRefresh();
      onNotify('Saved & published site visibility switches and runtime settings.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save site settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="ed-stack" style={{ gap: '20px' }}>
      {error && <div className="ed-notice is-accent">{error}</div>}

      {/* Runtime Controls: Visibility Switches, External Links & Announcement Banner */}
      <form className="ed-panel ed-form" onSubmit={handleSaveSettings}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <span className="ed-section-label">Runtime Controls</span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Navigation Visibility, External Links &amp; Announcement Banner
            </h2>
          </div>
          <button type="submit" className="ed-btn is-primary" disabled={savingSettings}>
            {savingSettings ? 'Saving…' : 'Save Runtime Controls'}
          </button>
        </div>

        <div className="ed-cms-section">
          <span className="ed-section-label">Public Navigation Tabs</span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '8px',
            }}
          >
            {PUBLIC_TABS_META.map((tabMeta) => {
              const checked = settings.visible_tabs.includes(tabMeta.id);
              return (
                <label
                  key={tabMeta.id}
                  className="ed-inline ed-small"
                  style={{
                    gap: '8px',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--ed-border)',
                    background: 'var(--ed-surface)',
                    cursor: tabMeta.locked ? 'default' : 'pointer',
                    opacity: tabMeta.locked ? 0.8 : 1,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={tabMeta.locked}
                    onChange={() => toggleTab(tabMeta.id)}
                  />
                  <span>{tabMeta.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="ed-cms-section">
          <span className="ed-section-label">Admin Workbench Tabs</span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: '8px',
            }}
          >
            <label
              className="ed-inline ed-small"
              style={{
                gap: '8px',
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--ed-border)',
                background: 'var(--ed-surface)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={Boolean(settings.show_admin_research_tab)}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    show_admin_research_tab: e.target.checked,
                  }))
                }
              />
              <span>Research &amp; Corpus (Admin Navigation)</span>
            </label>
          </div>
        </div>

        <div className="ed-cms-section">
          <span className="ed-section-label">External Links</span>
          <div className="ed-field-row">
            <label className="ed-field" style={{ flex: '1 1 260px' }}>
              Hero &ldquo;Research Agenda&rdquo; External URL
              <input
                type="url"
                className="ed-input"
                value={settings.external_links.research_agenda_url}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    external_links: { ...prev.external_links, research_agenda_url: e.target.value },
                  }))
                }
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 260px' }}>
              Footer Main Site URL
              <input
                type="url"
                className="ed-input"
                value={settings.external_links.main_site_url}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    external_links: { ...prev.external_links, main_site_url: e.target.value },
                  }))
                }
              />
            </label>
          </div>
        </div>

        <div className="ed-cms-section">
          <div className="ed-between">
            <span className="ed-section-label">Top Site Announcement Banner</span>
            <label className="ed-inline ed-small" style={{ gap: '8px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.announcement_banner.enabled}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    announcement_banner: { ...prev.announcement_banner, enabled: e.target.checked },
                  }))
                }
              />
              <span>Show banner on public site</span>
            </label>
          </div>
          <div className="ed-cms-bilingual">
            <label className="ed-field">
              Banner Text (EN)
              <input
                type="text"
                className="ed-input"
                value={settings.announcement_banner.text_en}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    announcement_banner: { ...prev.announcement_banner, text_en: e.target.value },
                  }))
                }
                placeholder="e.g. Call for 2026 community proposals is now open."
              />
            </label>
            <label className="ed-field">
              Banner Text (ZH)
              <input
                type="text"
                className="ed-input"
                value={settings.announcement_banner.text_zh}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    announcement_banner: { ...prev.announcement_banner, text_zh: e.target.value },
                  }))
                }
                placeholder="Optional Chinese announcement text..."
              />
            </label>
          </div>
          <div className="ed-field-row">
            <label className="ed-field" style={{ flex: '2 1 220px' }}>
              Optional Link URL
              <input
                type="url"
                className="ed-input"
                value={settings.announcement_banner.link_url ?? ''}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    announcement_banner: { ...prev.announcement_banner, link_url: e.target.value },
                  }))
                }
                placeholder="https://..."
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 140px' }}>
              Link Label (EN)
              <input
                type="text"
                className="ed-input"
                value={settings.announcement_banner.link_label_en ?? ''}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    announcement_banner: {
                      ...prev.announcement_banner,
                      link_label_en: e.target.value,
                    },
                  }))
                }
                placeholder="Learn more"
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 140px' }}>
              Link Label (ZH)
              <input
                type="text"
                className="ed-input"
                value={settings.announcement_banner.link_label_zh ?? ''}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    announcement_banner: {
                      ...prev.announcement_banner,
                      link_label_zh: e.target.value,
                    },
                  }))
                }
                placeholder={getDefaultZh('banner.learnMore')}
              />
            </label>
          </div>
        </div>
      </form>
    </div>
  );
};
