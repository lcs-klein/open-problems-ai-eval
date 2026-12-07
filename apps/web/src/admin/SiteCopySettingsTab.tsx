import React, { useEffect, useState } from 'react';
import type { PublicTabId, SiteCopyOverrides, SiteSettings } from '@opae/core';
import { RotateCcwIcon, getDefaultZh, type ZhKey } from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

interface CopyFieldSpec {
  key: ZhKey;
  label: string;
  defaultEn: string;
  multiline?: boolean;
}

const COPY_GROUPS: Array<{ id: string; title: string; fields: CopyFieldSpec[] }> = [
  {
    id: 'hero',
    title: 'Hero Masthead & Primary CTAs',
    fields: [
      {
        key: 'masthead.eyebrow',
        label: 'Eyebrow Line',
        defaultEn: 'Participatory Research Agenda · Human Editorial Review · ',
      },
      {
        key: 'hero.title',
        label: 'Hero Main Title',
        defaultEn: 'Open Problems in AI Evaluation',
      },
      {
        key: 'hero.italicSub',
        label: 'Hero Subtitle (Italic)',
        defaultEn: 'A Participatory Research Agenda for AI Evaluation',
      },
      {
        key: 'hero.lead',
        label: 'Hero Lead Paragraph',
        defaultEn:
          'A researcher-maintained catalog of open problems and specific challenges in AI evaluation, anchored to the companion paper with human-reviewed community revisions.',
        multiline: true,
      },
      {
        key: 'hero.submitProposal',
        label: 'Primary CTA Button',
        defaultEn: 'Submit a proposal',
      },
      {
        key: 'hero.readPaper',
        label: 'Secondary External Link Button',
        defaultEn: 'Research Agenda',
      },
    ],
  },
  {
    id: 'brand',
    title: 'Brand Wordmark & Navigation Labels',
    fields: [
      { key: 'brand.line1', label: 'Brand Wordmark Line 1', defaultEn: 'AI' },
      { key: 'brand.line2', label: 'Brand Wordmark Line 2', defaultEn: 'EVALUATION' },
      { key: 'brand.line3', label: 'Brand Wordmark Line 3', defaultEn: 'PROGRAMME' },
      { key: 'nav.problems', label: 'Tab: Open Problems', defaultEn: 'Open Problems' },
      { key: 'nav.challenges', label: 'Tab: Challenges', defaultEn: 'Challenges' },
      { key: 'nav.sources', label: 'Tab: Sources', defaultEn: 'Sources' },
      { key: 'nav.methods', label: 'Tab: Methodology', defaultEn: 'Methodology' },
      { key: 'nav.governance', label: 'Tab: Governance', defaultEn: 'Governance' },
      { key: 'nav.versions', label: 'Tab: Versions', defaultEn: 'Versions' },
      { key: 'nav.newProposal', label: 'Topbar CTA Button', defaultEn: 'New Proposal' },
    ],
  },
  {
    id: 'guide',
    title: 'Platform Guide & Traceability / Provenance',
    fields: [
      {
        key: 'guide.home.lead',
        label: 'Home Guide Strip Lead',
        defaultEn: 'How this platform works:',
      },
      {
        key: 'guide.home.summary',
        label: 'Home Guide Strip Summary (supports {problems}, {challenges}, {sources})',
        defaultEn:
          '{problems} Open Problems from the paper, alongside {challenges} tentative, unvalidated Challenges (launch test) and {sources} Sources.',
        multiline: true,
      },
      {
        key: 'guide.home.toggleOpen',
        label: 'Home Guide Expand Button',
        defaultEn: 'How to use & provenance',
      },
      {
        key: 'guide.home.toggleClose',
        label: 'Home Guide Collapse Button',
        defaultEn: 'Hide guide',
      },
      {
        key: 'guide.home.usageTitle',
        label: 'Home Pill 1 Label: Usage',
        defaultEn: 'How to use this platform',
      },
      {
        key: 'guide.home.usageIntro',
        label: 'Home Guide Intro (supports {problems}, {challenges})',
        defaultEn:
          'The agenda follows a three-tier structure: 7 overarching categories (Foundations, Techniques, Validity, Deployment, Lifecycle, Institutions, Purpose), {problems} Open Problems, and {challenges} Specific Challenges.',
        multiline: true,
      },
      {
        key: 'guide.home.usageDiff',
        label: 'Home Guide: Open Problems vs. Specific Challenges (supports {challenges})',
        defaultEn:
          'Open Problems vs. Specific Challenges: Open Problems (e.g., F.1, T.3) are broad, relatively stable research areas corresponding to Section 4 of the companion paper. Specific Challenges (e.g., F.1.C1–C3) are finer-grained, actionable proposals nested under—and occasionally bridging across—those Open Problems. Note: the current {challenges} challenges are an unvalidated illustrative launch test; human validation and selection have not yet started.',
        multiline: true,
      },
      {
        key: 'guide.home.usageEngage',
        label: 'Home Guide: How to Engage',
        defaultEn:
          'How to engage: Click any Open Problem to read its Section 4 analysis, linked literature, and mapped challenges, or use Submit a proposal to suggest wording revisions, add new challenges, or claim an existing challenge. All submissions undergo human editorial review before publication.',
        multiline: true,
      },
      {
        key: 'guide.home.provenanceTitle',
        label: 'Home Guide Modal Eyebrow',
        defaultEn: 'Platform Guide & Provenance',
      },
      {
        key: 'guide.home.paperVersionTitle',
        label: 'Home Pill 2 Label: Paper Version',
        defaultEn: 'Paper version',
      },
      {
        key: 'guide.home.paperVersion',
        label: 'Home Pill 2 Body: Paper Version (supports {problems}, {version})',
        defaultEn:
          'The {problems} Open Problems currently displayed correspond to the November 30, 2026 pre-release draft of Open Problems in AI Evaluation ({version}). As the manuscript and community deliberations progress, the platform evolves through versioned updates.',
        multiline: true,
      },
      {
        key: 'guide.home.selectionTitle',
        label: 'Home Pill 3 Label: Selection (supports {problems})',
        defaultEn: 'How the {problems} problems were selected',
      },
      {
        key: 'guide.home.selectionProcess',
        label: 'Home Pill 3 Body: Selection Process (supports {problems})',
        defaultEn:
          'Rather than relying on automated bibliometric clustering, the general problems were developed through a top-down, expert-led process structured around 7 meta-research categories (adapted from Ioannidis et al., 2015). Academic directors of the International Programme on AI Evaluation drafted an initial list, cross-checked it against 28 forward-looking agendas, funding calls, and position papers (Table 2) to form 35 problems, and iterated with all co-authors against the broader literature to arrive at the {problems} problems in Section 4.',
        multiline: true,
      },
      {
        key: 'guide.detailsOpen',
        label: 'Challenges/Sources Expand Button',
        defaultEn: 'Source & selection details',
      },
      {
        key: 'guide.detailsClose',
        label: 'Challenges/Sources Collapse Button',
        defaultEn: 'Hide details',
      },
    ],
  },
  {
    id: 'sections',
    title: 'Section Headings & In-Page Notices',
    fields: [
      {
        key: 'heading.challenges.title',
        label: 'Challenges Heading',
        defaultEn: 'Specific Research Challenges',
      },
      {
        key: 'heading.challenges.subtitle',
        label: 'Challenges Subtitle',
        defaultEn:
          'Tentative, illustrative challenge proposals for testing the platform—not yet validated, ranked, or endorsed.',
        multiline: true,
      },
      {
        key: 'challenges.noticeLead',
        label: 'Challenges Caution Strip Lead',
        defaultEn: 'Illustrative launch test — not yet validated:',
      },
      {
        key: 'challenges.noticeBody',
        label: 'Challenges Caution Strip Summary (supports {count}, {problems})',
        defaultEn:
          'These {count} challenges are tentative, unvalidated examples showing how the platform works—they are not by any means endorsed or supported yet. Human inspection, validation, ranking, and selection have not started.',
        multiline: true,
      },
      {
        key: 'challenges.unvalidatedBadge',
        label: 'Unvalidated Challenge Card Badge',
        defaultEn: 'Unvalidated · Launch test',
      },
      {
        key: 'challenges.provenanceEyebrow',
        label: 'Challenges Guide Modal Eyebrow',
        defaultEn: 'Traceability & Provenance',
      },
      {
        key: 'challenges.genTitle',
        label: 'Challenges Pill 1 Label: Launch Test (supports {count})',
        defaultEn: 'Why {count}? (Launch test & 3-per-problem)',
      },
      {
        key: 'challenges.genIntro',
        label: 'Challenges Pill 1 Intro (supports {count})',
        defaultEn:
          'These {count} entries are tentative, illustrative challenge proposals (not {count} standalone papers) generated as an initial launch drill to demonstrate how challenges can be populated and inspected on the platform. Because they are an unvetted test set, individual items may be strong, weak, or uneven—whether AI-assisted or human-written.',
        multiline: true,
      },
      {
        key: 'challenges.genGrounding',
        label: 'Challenges Pill 1 Bullet 1: Why 3 Per Problem (supports {problems}, {near}, {medium}, {long})',
        defaultEn:
          'Why exactly 3 per Open Problem: For this initial test, we used a uniform AI-assisted structured synthesis protocol that distilled three fixed time horizons per Section 4 subsection (from Problem Landscape, Existing Attempts, and Outlook)—{near} near-term (6–18 months, .C1), {medium} medium-term methodological (1–3 years, .C2), and {long} long-term foundational (.C3) entries. This uniform 3-per-problem count is purely an artificial scaffolding choice for the launch drill: in reality, some Open Problems should accumulate many more challenges and others far fewer.',
        multiline: true,
      },
      {
        key: 'challenges.genHorizons',
        label: 'Challenges Pill 1 Bullet 2: Technical Checks Only (supports {citations}, {sources})',
        defaultEn:
          'Technical checks only—not scientific validation: Automated scripts and brief technical spot-checks verified only JSON structure, locked manuscript terminology, and that all {citations} citation IDs (across {sources} references) exist in the parent subsection’s bibliography. No substantive human quality review or endorsement has been performed.',
        multiline: true,
      },
      {
        key: 'challenges.mapTitle',
        label: 'Challenges Pill 2 Label: Problem Mapping',
        defaultEn: 'How they map to problems',
      },
      {
        key: 'challenges.mapIntro',
        label: 'Challenges Pill 2 Intro (supports {problems})',
        defaultEn:
          'Every challenge links to the paper’s {problems} Open Problems through a two-layer mapping structure—like the challenge wording itself, these initial links are tentative and open to human correction:',
        multiline: true,
      },
      {
        key: 'challenges.mapPrimary',
        label: 'Challenges Pill 2 Bullet 1: Primary Anchor (supports {problems})',
        defaultEn:
          'Primary 1-to-1 anchor: Each test entry inherits a single primary parent Open Problem from the Section 4 subsection used to draft it (encoded in its ID, e.g., F.1.C1 → F.1), covering all {problems} Open Problems.',
        multiline: true,
      },
      {
        key: 'challenges.mapCross',
        label: 'Challenges Pill 2 Bullet 2: Cross-Links (supports {single}, {cross}, {intraCat}, {crossCat})',
        defaultEn:
          'Secondary cross-problem links: Where a proposed task spans conceptual, methodological, or citation dependencies across problems, secondary links are attached. Currently, {single} entries link only to their primary Open Problem and {cross} carry cross-links to 2–4 Open Problems ({intraCat} within the same category and {crossCat} bridging across categories).',
        multiline: true,
      },
      {
        key: 'challenges.reviewTitle',
        label: 'Challenges Pill 3 Label: Not Validated & Future Proposals',
        defaultEn: 'Not yet validated · How proposals will work',
      },
      {
        key: 'challenges.genValidation',
        label: 'Challenges Pill 3 Bullet 1: Not Validated Disclaimer (supports {count})',
        defaultEn:
          'Not supported or validated yet: These {count} illustrative challenges are not by any means endorsed, supported, or validated by the paper’s co-authors or the International Programme on AI Evaluation. The platform exists to inspect, validate, rank, refine, merge, split, or reject proposed challenges—and that human review and selection process has not yet started.',
        multiline: true,
      },
      {
        key: 'challenges.mapGovernance',
        label: 'Challenges Pill 3 Bullet 2: Multiple Future Proposal Pathways',
        defaultEn:
          'Multiple pathways for future proposals: Going forward, the platform is designed to welcome challenge proposals created in different ways—following the paper’s top-down structure, emerging fully bottom-up from the broader literature or Table 2 sources (which include our own Programme), or authored directly by human researchers. Ultimately, human editorial review and community selection are what determine which challenges endure; use Claim / Update or Submit a proposal to participate.',
        multiline: true,
      },
      {
        key: 'heading.sources.title',
        label: 'Sources Heading',
        defaultEn: 'Literature Sources',
      },
      {
        key: 'heading.sources.subtitle',
        label: 'Sources Subtitle',
        defaultEn:
          'Evidence backbone for the paper, Table 2 agenda-setting initiatives, and an open input pool for future bottom-up challenge proposals.',
        multiline: true,
      },
      {
        key: 'sources.noticeLead',
        label: 'Sources Notice Lead',
        defaultEn: 'Evidence & agenda catalog:',
      },
      {
        key: 'sources.scopeNote',
        label: 'Sources Summary Line (supports {count}, {linked}, {table2})',
        defaultEn:
          '{count} public sources ({linked} linked to Section 4 Open Problems and {table2} Table 2 agenda-setting programmes & papers).',
        multiline: true,
      },
      {
        key: 'sources.provenanceTitle',
        label: 'Sources Guide Modal Eyebrow',
        defaultEn: 'Sources · Traceability & Role',
      },
      {
        key: 'sources.scopePillTitle',
        label: 'Sources Pill 1 Label: Scope (supports {count})',
        defaultEn: 'What is in the {count} sources?',
      },
      {
        key: 'sources.scopePillBody',
        label: 'Sources Pill 1 Paragraph 1 (supports {count}, {bibOnly}, {table2})',
        defaultEn:
          'This catalog brings together {count} public sources organized into two complementary layers: {bibOnly} papers, technical reports, and policy documents cited across Section 4 of the companion paper, plus {table2} forward-looking core and adjacent sources compiled in Table 2 (spanning international evaluation programmes, funding calls, workshops, coalitions, frameworks, and overview papers).',
        multiline: true,
      },
      {
        key: 'sources.scopePillUsage',
        label: 'Sources Pill 1 Paragraph 2: Navigation (supports {table2})',
        defaultEn:
          'How to navigate: Search by source ID (e.g., S001), author/title, or Open Problem ID; switch to the Table 2 Initiatives & Papers filter to inspect the {table2} agenda-setting sources directly; or click any problem badge on the right to jump straight to the Open Problem it informs.',
        multiline: true,
      },
      {
        key: 'sources.table2PillTitle',
        label: 'Sources Pill 2 Label: Role of Table 2 (supports {table2})',
        defaultEn: 'Role of Table 2 ({table2} agenda sources)',
      },
      {
        key: 'sources.table2PillBody',
        label: 'Sources Pill 2 Paragraph 1 (supports {table2}, {problems})',
        defaultEn:
          'Table 2 served as an external agenda-calibration benchmark during problem selection. After academic directors drafted an initial set of Open Problems across 7 meta-research categories, they cross-checked the list against these {table2} forward-looking agendas, funding initiatives, and evaluation programmes—which include our own International Programme on AI Evaluation (S001) alongside initiatives such as UK AISI, Ada Lovelace Institute, and Schmidt Sciences—to identify blind spots before co-author iteration reached the {problems} problems in Section 4.',
        multiline: true,
      },
      {
        key: 'sources.table2PillUnlinked',
        label: 'Sources Pill 2 Paragraph 2: Unlinked Table 2 Rows (supports {table2Unlinked})',
        defaultEn:
          'Why {table2Unlinked} Table 2 entries show “Agenda cross-check (Table 2)”: Those {table2Unlinked} entries are macro-level programmes, calls, or initiatives that informed the overall scope of the agenda rather than being cited inside a single Section 4 subsection; they are retained here for full provenance and future bottom-up challenge extraction.',
        multiline: true,
      },
      {
        key: 'sources.bottomUpPillTitle',
        label: 'Sources Pill 3 Label: Traceability & Future Pool',
        defaultEn: 'Traceability & future bottom-up challenges',
      },
      {
        key: 'sources.bottomUpPillTrace',
        label: 'Sources Pill 3 Paragraph 1 (supports {linked}, {count}, {challengeSources}, {challenges})',
        defaultEn:
          'Bidirectional evidence traceability: {linked} of the {count} sources are directly linked to specific Section 4 Open Problems, enabling readers to trace any problem back to its literature and any source forward to the problems it informs. Separately, {challengeSources} of these sources also appear as citation links in the current {challenges} unvalidated launch-test challenges.',
        multiline: true,
      },
      {
        key: 'sources.bottomUpPillFuture',
        label: 'Sources Pill 3 Paragraph 2: Future Bottom-Up Pool',
        defaultEn:
          'Living input pool for bottom-up proposals: Beyond acting as a static paper bibliography, this catalog is designed to anchor future community proposals. Researchers can draw fully bottom-up from the broader literature or from Table 2 sources (including our Programme) to propose new specific challenges, attach supporting evidence, or suggest additional literature for human editorial review.',
        multiline: true,
      },
      {
        key: 'sources.table2AgendaRole',
        label: 'Sources Table 2 Unlinked Cell Label',
        defaultEn: 'Agenda cross-check (Table 2)',
      },
      {
        key: 'heading.methods.title',
        label: 'Methodology Heading',
        defaultEn: 'Methodology & Reproducibility',
      },
      {
        key: 'heading.methods.subtitle',
        label: 'Methodology Subtitle',
        defaultEn:
          'How these open problems and challenges were screened from literature, along with exact scoring formulas and downloadable Python replay kits.',
        multiline: true,
      },
      {
        key: 'heading.governance.title',
        label: 'Governance Heading',
        defaultEn: 'Governance & Deliberation Log',
      },
      {
        key: 'heading.governance.subtitle.online',
        label: 'Governance Subtitle',
        defaultEn:
          'Direct community proposals, pre-moderated peer reviews, and signed editorial decisions.',
        multiline: true,
      },
      {
        key: 'heading.versions.title',
        label: 'Versions Heading',
        defaultEn: 'Agenda Versions & Snapshots',
      },
      {
        key: 'heading.versions.subtitle',
        label: 'Versions Subtitle',
        defaultEn:
          'Frozen screening runs and moderated consensus milestones with JSON snapshot downloads.',
        multiline: true,
      },
    ],
  },
  {
    id: 'footer',
    title: 'Guest Gating Banner & Footer',
    fields: [
      {
        key: 'gating.unlockTitle',
        label: 'Guest Unlock Title (supports {total})',
        defaultEn: 'Sign in to unlock all {total} Open Problems & full details',
      },
      {
        key: 'gating.unlockBody',
        label: 'Guest Unlock Body (supports {shown})',
        defaultEn:
          'Guest mode shows only the first {shown} preview entries. Register with email or sign in with GitHub to inspect full problem details, challenges, literature sources, and submit proposals.',
        multiline: true,
      },
      {
        key: 'gating.unlockCta',
        label: 'Guest Unlock Button',
        defaultEn: 'Sign In / Register',
      },
      {
        key: 'footer.online',
        label: 'Footer Left Text',
        defaultEn: 'Open Problems in AI Evaluation · Participatory Research Platform',
      },
      {
        key: 'footer.mainSite',
        label: 'Footer External Link Text',
        defaultEn: 'AI Evaluation Programme',
      },
    ],
  },
];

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
  siteCopy: SiteCopyOverrides;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SiteCopySettingsTab: React.FC<SiteCopySettingsTabProps> = ({
  siteSettings,
  siteCopy,
  onRefresh,
  onNotify,
}) => {
  const [settings, setSettings] = useState<SiteSettings>(siteSettings);
  const [copy, setCopy] = useState<SiteCopyOverrides>(siteCopy);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingCopy, setSavingCopy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSettings(siteSettings);
  }, [siteSettings]);

  useEffect(() => {
    setCopy(siteCopy);
  }, [siteCopy]);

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

  const setCopyField = (key: string, lang: 'en' | 'zh', value: string) => {
    setCopy((prev) => {
      const next = { ...prev };
      const cur = { ...(next[key] ?? {}) };
      if (value === '') delete cur[lang];
      else cur[lang] = value;
      if (cur.en === undefined && cur.zh === undefined) delete next[key];
      else next[key] = cur;
      return next;
    });
  };

  const resetCopyField = (key: string) => {
    setCopy((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSaveCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingCopy(true);
    try {
      await adminApi.updateSiteConfig('site_copy', copy, {
        reason: 'Updated public page copy overrides (EN/ZH)',
      });
      await onRefresh();
      onNotify('Saved & published bilingual page copy overrides.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save page copy.');
    } finally {
      setSavingCopy(false);
    }
  };

  const handleResetAllCopy = async () => {
    if (!window.confirm('Reset ALL custom page copy overrides back to built-in code defaults?')) {
      return;
    }
    setError(null);
    setSavingCopy(true);
    try {
      await adminApi.updateSiteConfig('site_copy', {}, {
        reason: 'Reset all page copy overrides to code defaults',
      });
      setCopy({});
      await onRefresh();
      onNotify('Restored all page copy back to built-in defaults.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset page copy.');
    } finally {
      setSavingCopy(false);
    }
  };

  const overrideCount = Object.keys(copy).length;

  return (
    <div className="ed-stack" style={{ gap: '20px' }}>
      {error && <div className="ed-notice is-accent">{error}</div>}

      {/* Part 1: Visibility Switches, Guest Gating, External Links & Announcement Banner */}
      <form className="ed-panel ed-form" onSubmit={handleSaveSettings}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <span className="ed-section-label">Runtime Controls</span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Navigation Visibility, Guest Preview &amp; Announcement Banner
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
          <span className="ed-section-label">Guest Preview Gating &amp; External Links</span>
          <div className="ed-field-row" style={{ alignItems: 'center' }}>
            <label className="ed-inline ed-small" style={{ gap: '8px', cursor: 'pointer', flex: '1 1 240px' }}>
              <input
                type="checkbox"
                checked={settings.guest_preview_enabled}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, guest_preview_enabled: e.target.checked }))
                }
              />
              <span>Require sign-in for full catalog (enable guest preview gating)</span>
            </label>
            <label className="ed-field" style={{ width: '180px' }}>
              Guest Preview Limit
              <input
                type="number"
                min={0}
                max={200}
                className="ed-input ed-mono"
                disabled={!settings.guest_preview_enabled}
                value={settings.guest_preview_limit}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    guest_preview_limit: Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                  }))
                }
              />
            </label>
          </div>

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

      {/* Part 2: Bilingual Page Copy Overrides */}
      <form className="ed-panel ed-form" onSubmit={handleSaveCopy}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <span className="ed-section-label">
              Bilingual Page Copy Overrides ({overrideCount} customized)
            </span>
            <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
              Edit Public Page Blocks (EN &amp; ZH)
            </h2>
            <p className="ed-small ed-muted" style={{ marginTop: '2px' }}>
              Leave any box empty to use the built-in default shown as placeholder text.
            </p>
          </div>
          <div className="ed-inline" style={{ gap: '8px' }}>
            {overrideCount > 0 && (
              <button
                type="button"
                className="ed-btn is-sm"
                disabled={savingCopy}
                onClick={() => void handleResetAllCopy()}
              >
                <RotateCcwIcon size={12} />
                <span>Reset All to Default</span>
              </button>
            )}
            <button type="submit" className="ed-btn is-primary" disabled={savingCopy}>
              {savingCopy ? 'Saving…' : 'Save Page Copy'}
            </button>
          </div>
        </div>

        {COPY_GROUPS.map((group) => (
          <div key={group.id} className="ed-cms-section">
            <span className="ed-section-label">{group.title}</span>
            <div className="ed-stack" style={{ gap: '14px' }}>
              {group.fields.map((field) => {
                const entry = copy[field.key];
                const isCustom = Boolean(entry && (entry.en !== undefined || entry.zh !== undefined));
                return (
                  <div key={field.key} className="ed-stack" style={{ gap: '6px' }}>
                    <div className="ed-between" style={{ gap: '8px' }}>
                      <div className="ed-inline" style={{ gap: '8px' }}>
                        <strong className="ed-small">{field.label}</strong>
                        <code className="ed-mono ed-faint" style={{ fontSize: '11px' }}>
                          {field.key}
                        </code>
                        {isCustom && (
                          <span className="ed-tag is-add" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                            Customized
                          </span>
                        )}
                      </div>
                      {isCustom && (
                        <button
                          type="button"
                          className="ed-btn is-ghost is-sm"
                          onClick={() => resetCopyField(field.key)}
                        >
                          <RotateCcwIcon size={11} />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>
                    <div className="ed-cms-bilingual">
                      <label className="ed-field">
                        <span className="ed-faint" style={{ fontSize: '11.5px' }}>
                          English (EN)
                        </span>
                        {field.multiline ? (
                          <textarea
                            className="ed-textarea"
                            rows={2}
                            value={entry?.en ?? ''}
                            placeholder={field.defaultEn}
                            onChange={(e) => setCopyField(field.key, 'en', e.target.value)}
                          />
                        ) : (
                          <input
                            type="text"
                            className="ed-input"
                            value={entry?.en ?? ''}
                            placeholder={field.defaultEn}
                            onChange={(e) => setCopyField(field.key, 'en', e.target.value)}
                          />
                        )}
                      </label>
                      <label className="ed-field">
                        <span className="ed-faint" style={{ fontSize: '11.5px' }}>
                          Chinese (ZH)
                        </span>
                        {field.multiline ? (
                          <textarea
                            className="ed-textarea"
                            rows={2}
                            value={entry?.zh ?? ''}
                            placeholder={getDefaultZh(field.key)}
                            onChange={(e) => setCopyField(field.key, 'zh', e.target.value)}
                          />
                        ) : (
                          <input
                            type="text"
                            className="ed-input"
                            value={entry?.zh ?? ''}
                            placeholder={getDefaultZh(field.key)}
                            onChange={(e) => setCopyField(field.key, 'zh', e.target.value)}
                          />
                        )}
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </form>
    </div>
  );
};
