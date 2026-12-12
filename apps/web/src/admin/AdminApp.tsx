import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AdminReferenceRecord,
  AdminSiteConfigResponse,
  AuthUser,
  InternalBundle,
  InternalCrosswalkResponse,
  ModerationQueueResponse,
  OpenProblem,
  SpecificChallenge,
  StoredProposal,
} from '@opae/core';
import {
  EditorialMark,
  LockIcon,
  RotateCcwIcon,
  SlidingSubtabs,
  SlidingUnderlineNav,
  Toast,
} from '@opae/ui';
import { CompareTab } from '../../../internal/src/CompareTab';
import { ApiError, adminApi, authApi, internalApi } from '../api/client';
import { AccountsAuditTab } from './AccountsAuditTab';
import { ChallengesCmsTab } from './ChallengesCmsTab';
import { ForcePasswordChangeModal, LoginPage } from './LoginPage';
import { ModerationQueueTab } from './ModerationQueueTab';
import { OnlineInternalSourcesTab } from './OnlineInternalSourcesTab';
import { ProblemsCmsTab } from './ProblemsCmsTab';
import { SiteCopySettingsTab } from './SiteCopySettingsTab';
import { SourcesCmsTab } from './SourcesCmsTab';

export type AdminSection = 'cms' | 'moderation' | 'research' | 'system';
export type CmsSubTab = 'problems' | 'challenges' | 'sources' | 'site';
export type ResearchSubTab = 'compare' | 'sources';

interface ParsedAdminHash {
  section: AdminSection;
  cmsTab: CmsSubTab;
  researchTab: ResearchSubTab;
  itemId?: string;
}

const VALID_CMS_TABS = new Set<CmsSubTab>(['problems', 'challenges', 'sources', 'site']);
const VALID_RESEARCH_TABS = new Set<ResearchSubTab>(['compare', 'sources']);

const GITHUB_AUTH_ERROR_MESSAGES: Record<string, string> = {
  github_cancelled: 'GitHub sign-in was cancelled.',
  github_state_mismatch: 'GitHub sign-in security check expired. Please try again.',
  account_disabled: 'This account has been disabled. Please contact an administrator.',
  github_no_verified_email:
    'No verified email was found on your GitHub account. Please verify an email on GitHub or sign in with email and password.',
  github_not_configured:
    'GitHub OAuth is not configured on this deployment yet. Please sign in with email and password.',
  github_failed: 'GitHub sign-in failed. Please try again.',
};

function parseAdminHash(): ParsedAdminHash {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const fallback: ParsedAdminHash = {
    section: 'cms',
    cmsTab: 'problems',
    researchTab: 'compare',
  };
  if (!raw) return fallback;
  const parts = raw.split('/').map((s) => decodeURIComponent(s));
  const [sec, sub, itemId] = parts;

  if (sec === 'cms') {
    const cmsTab = VALID_CMS_TABS.has(sub as CmsSubTab) ? (sub as CmsSubTab) : 'problems';
    return { ...fallback, section: 'cms', cmsTab, itemId };
  }
  if (sec === 'moderation' || sec === 'queue') {
    return { ...fallback, section: 'moderation', itemId: sub };
  }
  if (sec === 'research') {
    const researchTab = VALID_RESEARCH_TABS.has(sub as ResearchSubTab)
      ? (sub as ResearchSubTab)
      : 'compare';
    return { ...fallback, section: 'research', researchTab, itemId };
  }
  if (sec === 'system') {
    return { ...fallback, section: 'system', itemId };
  }
  return fallback;
}

export const AdminApp: React.FC<{ onGoPublic: (hash?: string) => void }> = ({ onGoPublic }) => {
  const initialRoute = useMemo(() => parseAdminHash(), []);

  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [githubOAuthEnabled, setGithubOAuthEnabled] = useState(false);
  const [initialAuthError, setInitialAuthError] = useState<string | null>(null);
  const [githubAuthCompleted, setGithubAuthCompleted] = useState(false);

  const [section, setSection] = useState<AdminSection>(initialRoute.section);
  const [cmsTab, setCmsTab] = useState<CmsSubTab>(initialRoute.cmsTab);
  const [researchTab, setResearchTab] = useState<ResearchSubTab>(initialRoute.researchTab);

  const [queue, setQueue] = useState<ModerationQueueResponse | null>(null);
  const [crosswalk, setCrosswalk] = useState<InternalCrosswalkResponse['bundle'] | null>(null);
  const [adminProblems, setAdminProblems] = useState<OpenProblem[]>([]);
  const [adminChallenges, setAdminChallenges] = useState<SpecificChallenge[]>([]);
  const [adminReferences, setAdminReferences] = useState<AdminReferenceRecord[]>([]);
  const [siteConfig, setSiteConfig] = useState<AdminSiteConfigResponse | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [compareOnlyTermAlerts, setCompareOnlyTermAlerts] = useState(false);
  const [focusCrosswalkRequest, setFocusCrosswalkRequest] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const [problemFocusRequest, setProblemFocusRequest] = useState<{
    id: string | null;
    newMode?: boolean;
    fixTerms?: boolean;
    nonce: number;
  } | null>(
    initialRoute.section === 'cms' && initialRoute.cmsTab === 'problems' && initialRoute.itemId
      ? { id: initialRoute.itemId, nonce: 1 }
      : null
  );
  const [challengeFocusRequest, setChallengeFocusRequest] = useState<{
    id: string | null;
    newMode?: boolean;
    nonce: number;
  } | null>(
    initialRoute.section === 'cms' && initialRoute.cmsTab === 'challenges' && initialRoute.itemId
      ? { id: initialRoute.itemId, nonce: 1 }
      : null
  );
  const [sourceFocusRequest, setSourceFocusRequest] = useState<{
    id: string | null;
    nonce: number;
  } | null>(
    initialRoute.section === 'cms' && initialRoute.cmsTab === 'sources' && initialRoute.itemId
      ? { id: initialRoute.itemId, nonce: 1 }
      : null
  );
  const [toast, setToast] = useState<string | null>(null);

  const showResearchTab = Boolean(siteConfig?.site_settings?.show_admin_research_tab);

  const syncAdminHash = useCallback(
    (nextSection: AdminSection, sub?: string, itemId?: string) => {
      const segs = [nextSection, ...(sub ? [sub] : []), ...(itemId ? [encodeURIComponent(itemId)] : [])];
      const nextHash = `#${segs.join('/')}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    },
    []
  );

  const navigateSection = useCallback(
    (nextSection: AdminSection) => {
      if (nextSection === 'research' && !showResearchTab) {
        setSection('cms');
        setCmsTab('problems');
        syncAdminHash('cms', 'problems');
        return;
      }
      if (window.scrollY > 90) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setSection(nextSection);
      if (nextSection === 'cms') syncAdminHash('cms', cmsTab);
      else if (nextSection === 'research') syncAdminHash('research', researchTab);
      else if (nextSection === 'system') syncAdminHash('system');
      else syncAdminHash('moderation');
    },
    [cmsTab, researchTab, showResearchTab, syncAdminHash]
  );

  useEffect(() => {
    if (siteConfig && !showResearchTab && section === 'research') {
      setSection('cms');
      setCmsTab('problems');
      syncAdminHash('cms', 'problems');
    }
  }, [siteConfig, showResearchTab, section, syncAdminHash]);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseAdminHash();
      setSection(parsed.section);
      setCmsTab(parsed.cmsTab);
      setResearchTab(parsed.researchTab);
      if (parsed.section === 'cms' && parsed.cmsTab === 'problems' && parsed.itemId) {
        setProblemFocusRequest({ id: parsed.itemId, nonce: Date.now() });
      } else if (parsed.section === 'cms' && parsed.cmsTab === 'challenges' && parsed.itemId) {
        setChallengeFocusRequest({ id: parsed.itemId, nonce: Date.now() });
      } else if (parsed.section === 'cms' && parsed.cmsTab === 'sources' && parsed.itemId) {
        setSourceFocusRequest({ id: parsed.itemId, nonce: Date.now() });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Handle GitHub OAuth callback query parameters (?auth=github_ok or ?auth_error=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authStatus = params.get('auth');
    const authError = params.get('auth_error');
    if (!authStatus && !authError) return;

    params.delete('auth');
    params.delete('auth_error');
    const remainingSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${remainingSearch ? `?${remainingSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', cleanUrl);

    if (authStatus === 'github_ok') {
      setGithubAuthCompleted(true);
    } else if (authError) {
      setInitialAuthError(
        GITHUB_AUTH_ERROR_MESSAGES[authError] || 'GitHub sign-in failed. Please try again.'
      );
    }
  }, []);

  useEffect(() => {
    authApi
      .me()
      .then((res) => {
        setGithubOAuthEnabled(Boolean(res.github_oauth_enabled));
        if (res.authenticated && res.user) setUser(res.user);
      })
      .catch(() => {
        setUser(null);
        setGithubOAuthEnabled(false);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!githubAuthCompleted || !authChecked) return;
    setGithubAuthCompleted(false);
    if (user && user.role === 'admin') {
      setToast(`Signed in via GitHub as ${user.display_name}.`);
    }
  }, [githubAuthCompleted, authChecked, user]);

  const refreshWorkspace = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    try {
      const [qRes, cRes, pRes, chRes, refRes, cfgRes] = await Promise.all([
        adminApi.getQueue(),
        internalApi.getCrosswalk(),
        adminApi.getProblems(),
        adminApi.getChallenges(),
        adminApi.getReferences(),
        adminApi.getSiteConfig(),
      ]);
      setQueue(qRes);
      setCrosswalk(cRes.bundle);
      setAdminProblems(pRes.problems);
      setAdminChallenges(chRes.challenges);
      setAdminReferences(refRes.references);
      setSiteConfig(cfgRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        return;
      }
      setDataError(err instanceof Error ? err.message : 'Failed to load editorial workspace.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (user && user.role === 'admin' && !user.must_change_password) {
      void refreshWorkspace();
    }
  }, [user, refreshWorkspace]);

  const compatInternalBundle: InternalBundle | null = useMemo(() => {
    if (!crosswalk) return null;
    return {
      ...crosswalk,
      programme: [],
      literature: [],
    };
  }, [crosswalk]);

  const workingIdSet = useMemo(
    () => new Set((crosswalk?.open_problems ?? []).map((p) => p.id)),
    [crosswalk]
  );

  const handleRetireProblem = async (problemId: string) => {
    const reason = window.prompt(
      `Retire Open Problem "${problemId}" from the active public agenda?\nEnter a justification:`,
      'Retired via Crosswalk'
    );
    if (!reason || !reason.trim()) return;
    try {
      await adminApi.updateProblem(problemId, {
        status: 'retired',
        why_changed: reason.trim(),
      });
      await refreshWorkspace();
      setToast(`Retired ${problemId} from the active agenda.`);
    } catch (err) {
      setToast(err instanceof ApiError ? err.message : 'Failed to retire problem.');
    }
  };

  const handleLogout = async () => {
    await authApi.logout().catch(() => undefined);
    setInitialAuthError(null);
    setUser(null);
    setQueue(null);
    setCrosswalk(null);
  };

  if (!authChecked) {
    return (
      <div className="ed-shell">
        <main className="ed-container" style={{ paddingTop: '64px' }}>
          <div className="ed-panel">
            <p className="ed-muted">Checking editorial session…</p>
          </div>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        githubOAuthEnabled={githubOAuthEnabled}
        initialError={initialAuthError}
        onAuthenticated={(u) => {
          setInitialAuthError(null);
          setUser(u);
        }}
        onGoPublic={() => onGoPublic()}
      />
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="ed-shell">
        <header className="ed-topbar">
          <div className="ed-topbar-inner is-minimal">
            <button type="button" className="ed-brand" onClick={() => onGoPublic()}>
              <EditorialMark size={34} />
              <span className="ed-brand-divider" aria-hidden="true" />
              <span className="ed-brand-wordmark">
                <span>AI EVALUATION</span>
                <span>EDITORIAL</span>
              </span>
            </button>
            <button type="button" className="ed-btn is-sm" onClick={() => onGoPublic()}>
              ← Back to Public Site
            </button>
          </div>
        </header>
        <main className="ed-container" style={{ maxWidth: '520px', paddingTop: '64px' }}>
          <div className="ed-panel ed-stack" style={{ gap: '14px' }}>
            <div className="ed-inline" style={{ gap: '8px', color: 'var(--ed-accent)' }}>
              <LockIcon size={18} />
              <span className="ed-section-label">403 · Administrator Access Required</span>
            </div>
            <h1 className="ed-panel-title">Restricted Admin Workbench</h1>
            <p className="ed-small ed-muted">
              You are signed in as <strong>{user.display_name}</strong> ({user.email}) with a{' '}
              <strong>standard user</strong> account. Only administrator accounts can access the
              editorial &amp; management workbench.
            </p>
            <div className="ed-actions-row">
              <button type="button" className="ed-btn is-primary" onClick={() => onGoPublic()}>
                Back to Public Site
              </button>
              <button type="button" className="ed-btn" onClick={() => void handleLogout()}>
                Sign Out &amp; Switch to Admin Account
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (user.must_change_password) {
    return (
      <div className="ed-shell">
        <main className="ed-container">
          <ForcePasswordChangeModal
            user={user}
            onCompleted={() =>
              setUser((prev) => (prev ? { ...prev, must_change_password: false } : null))
            }
          />
        </main>
      </div>
    );
  }

  const pendingTotal = queue?.counts.pending_proposals ?? 0;
  const approvedManualCount = queue?.counts.approved_manual_proposals ?? 0;
  const moderationBadgeCount = pendingTotal + approvedManualCount;
  const activeProblemCount = adminProblems.filter((p) => (p.status ?? 'active') === 'active').length;
  const activeChallengeCount = adminChallenges.filter((c) => c.is_active !== false).length;

  const headerTitle = (() => {
    if (section === 'cms') {
      if (cmsTab === 'problems') return 'Open Problems Full-Field CMS';
      if (cmsTab === 'challenges') return 'Specific Challenges CMS';
      if (cmsTab === 'sources') return 'Literature Sources CMS';
      return 'Navigation Visibility, External Links & Announcement Banner';
    }
    if (section === 'moderation') return 'Community Moderation & One-Click Publishing';
    if (section === 'research' && showResearchTab) {
      if (researchTab === 'compare') return 'Manuscript Crosswalk & Live Agenda';
      return 'Unredacted Internal Evidence Corpus';
    }
    return 'Team Accounts, Backup & Immutable Audit Log';
  })();

  const primaryNavItems: Array<[AdminSection, string]> = [
    ['cms', 'Content CMS'],
    [
      'moderation',
      moderationBadgeCount > 0 ? `Moderation (${moderationBadgeCount})` : 'Moderation',
    ],
    ...(showResearchTab
      ? ([['research', 'Research & Corpus']] as Array<[AdminSection, string]>)
      : []),
    ['system', 'Users & Audit Log'],
  ];

  return (
    <div className="ed-shell">
      <header className="ed-topbar">
        <div className="ed-topbar-inner">
          <button
            type="button"
            className="ed-brand"
            onClick={() => navigateSection('cms')}
            title="Editorial CMS Workbench home"
          >
            <EditorialMark size={34} />
            <span className="ed-brand-divider" aria-hidden="true" />
            <span className="ed-brand-wordmark">
              <span>AI EVALUATION</span>
              <span>ADMIN CMS</span>
            </span>
          </button>

          <SlidingUnderlineNav
            className="ed-nav is-admin-nav"
            ariaLabel="Admin workbench primary sections"
            activeKey={section}
          >
            {primaryNavItems.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="ed-nav-pill"
                aria-current={section === id ? 'page' : undefined}
                onClick={() => navigateSection(id)}
              >
                {label}
              </button>
            ))}
          </SlidingUnderlineNav>

          <div className="ed-topbar-actions">
            <button
              type="button"
              className="ed-btn is-ghost is-sm"
              onClick={() => void refreshWorkspace()}
              disabled={loadingData}
              title="Refresh from D1"
            >
              <RotateCcwIcon size={13} />
            </button>
            <button type="button" className="ed-btn is-sm" onClick={() => onGoPublic()}>
              Public Site ↗
            </button>
            <button
              type="button"
              className="ed-btn is-ghost is-sm"
              onClick={() => void handleLogout()}
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="ed-container ed-portal-stage">
        {dataError && (
          <div className="ed-notice is-accent" style={{ marginBottom: '16px' }}>
            <span>{dataError}</span>
            <button
              type="button"
              className="ed-btn is-sm"
              onClick={() => void refreshWorkspace()}
            >
              Retry
            </button>
          </div>
        )}

        {(!queue || !crosswalk || !compatInternalBundle || !siteConfig) && loadingData ? (
          <div className="ed-panel">
            <p className="ed-muted">Loading authenticated Admin CMS workspace from D1…</p>
          </div>
        ) : (
          queue &&
          crosswalk &&
          compatInternalBundle &&
          siteConfig && (
            <div className="ed-stack" style={{ gap: '16px' }}>
              <header className="ed-compact-header">
                <div>
                  <span className="ed-section-label">
                    Authenticated Admin CMS · {user.display_name} ({user.role})
                  </span>
                  <h1 className="ed-compact-title" style={{ marginTop: '4px' }}>
                    {headerTitle}
                  </h1>
                </div>
                <span className="ed-mono ed-faint ed-small">
                  {activeProblemCount} problems · {activeChallengeCount} challenges ·{' '}
                  {adminReferences.length} sources · {pendingTotal} pending
                  {approvedManualCount > 0 ? ` · ${approvedManualCount} to edit` : ''}
                </span>
              </header>

              {/* Secondary Sub-Navigation Bar per Section */}
              {section === 'cms' && (
                <SlidingSubtabs ariaLabel="Content CMS sub-navigation" activeKey={cmsTab}>
                  {(
                    [
                      ['problems', `Open Problems (${activeProblemCount})`, 'Full-field CRUD, ordering & ZH'],
                      ['challenges', `Challenges (${activeChallengeCount})`, 'Tier 3 entries & evidence'],
                      ['sources', `Sources (${adminReferences.length})`, 'Literature & Table 2'],
                      ['site', 'Site Switches', 'Nav visibility, links & banner'],
                    ] as Array<[CmsSubTab, string, string]>
                  ).map(([id, title, desc]) => (
                    <button
                      key={id}
                      type="button"
                      className="ed-subtab-btn"
                      role="tab"
                      aria-selected={cmsTab === id}
                      onClick={() => {
                        setCmsTab(id);
                        syncAdminHash('cms', id);
                      }}
                    >
                      <span className="ed-subtab-title">{title}</span>
                      <span className="ed-subtab-desc">{desc}</span>
                    </button>
                  ))}
                </SlidingSubtabs>
              )}

              {section === 'research' && showResearchTab && (
                <SlidingSubtabs ariaLabel="Research & corpus sub-navigation" activeKey={researchTab}>
                  {(
                    [
                      ['compare', 'Manuscript Crosswalk', 'Diff live agenda vs manuscript'],
                      ['sources', 'Internal Sources', 'Unredacted experts & literature'],
                    ] as Array<[ResearchSubTab, string, string]>
                  ).map(([id, title, desc]) => (
                    <button
                      key={id}
                      type="button"
                      className="ed-subtab-btn"
                      role="tab"
                      aria-selected={researchTab === id}
                      onClick={() => {
                        setResearchTab(id);
                        syncAdminHash('research', id);
                      }}
                    >
                      <span className="ed-subtab-title">{title}</span>
                      <span className="ed-subtab-desc">{desc}</span>
                    </button>
                  ))}
                </SlidingSubtabs>
              )}

              {/* Active Stage Content */}
              <div key={`${section}-${cmsTab}-${researchTab}`} className="ed-tab-stage">
                {section === 'cms' && cmsTab === 'problems' && (
                  <ProblemsCmsTab
                    problems={adminProblems}
                    references={adminReferences}
                    categories={siteConfig.categories}
                    terminologyRules={siteConfig.terminology_rules}
                    focusRequest={problemFocusRequest}
                    onRefresh={refreshWorkspace}
                    onNotify={setToast}
                    onOpenPublicHash={(hash) => onGoPublic(hash)}
                  />
                )}

                {section === 'cms' && cmsTab === 'challenges' && (
                  <ChallengesCmsTab
                    challenges={adminChallenges}
                    problems={adminProblems}
                    references={adminReferences}
                    focusRequest={challengeFocusRequest}
                    onRefresh={refreshWorkspace}
                    onNotify={setToast}
                    onOpenPublicHash={(hash) => onGoPublic(hash)}
                  />
                )}

                {section === 'cms' && cmsTab === 'sources' && (
                  <SourcesCmsTab
                    references={adminReferences}
                    focusRequest={sourceFocusRequest}
                    onRefresh={refreshWorkspace}
                    onNotify={setToast}
                    onOpenPublicHash={(hash) => onGoPublic(hash)}
                    onJumpToProblem={(pid) => {
                      setProblemFocusRequest({ id: pid, nonce: Date.now() });
                      setCmsTab('problems');
                      syncAdminHash('cms', 'problems', pid);
                    }}
                  />
                )}

                {section === 'cms' && cmsTab === 'site' && (
                  <SiteCopySettingsTab
                    siteSettings={siteConfig.site_settings}
                    onRefresh={refreshWorkspace}
                    onNotify={setToast}
                  />
                )}

                {section === 'moderation' && (
                  <ModerationQueueTab
                    user={user}
                    queue={queue}
                    categories={siteConfig.categories}
                    terminologyRules={siteConfig.terminology_rules}
                    openProblems={crosswalk.open_problems}
                    specificChallenges={adminChallenges}
                    onRefresh={refreshWorkspace}
                    onNotify={setToast}
                    onJumpToCms={(proposal: StoredProposal, targetId?: string) => {
                      if (proposal.proposal_type === 'challenge') {
                        setChallengeFocusRequest({ id: null, newMode: true, nonce: Date.now() });
                        setSection('cms');
                        setCmsTab('challenges');
                        syncAdminHash('cms', 'challenges');
                        return;
                      }
                      if (proposal.proposal_type === 'challenge_update') {
                        const cid = targetId || proposal.target_problem_ids[0] || null;
                        setChallengeFocusRequest({ id: cid, newMode: false, nonce: Date.now() });
                        setSection('cms');
                        setCmsTab('challenges');
                        syncAdminHash('cms', 'challenges', cid || undefined);
                        return;
                      }
                      if (proposal.proposal_type === 'add') {
                        setProblemFocusRequest({ id: null, newMode: true, nonce: Date.now() });
                        setSection('cms');
                        setCmsTab('problems');
                        syncAdminHash('cms', 'problems');
                        return;
                      }
                      const pid = targetId || proposal.target_problem_ids[0] || null;
                      setProblemFocusRequest({ id: pid, newMode: false, nonce: Date.now() });
                      setSection('cms');
                      setCmsTab('problems');
                      syncAdminHash('cms', 'problems', pid || undefined);
                    }}
                  />
                )}

                {section === 'research' && showResearchTab && researchTab === 'compare' && (
                  <CompareTab
                    bundle={compatInternalBundle}
                    problems={crosswalk.open_problems}
                    edits={{}}
                    onlyTermAlerts={compareOnlyTermAlerts}
                    onOnlyTermAlertsChange={setCompareOnlyTermAlerts}
                    focusProblemRequest={focusCrosswalkRequest}
                    onJumpToEdit={(id, fixTerms = false) => {
                      setProblemFocusRequest({ id, fixTerms, newMode: false, nonce: Date.now() });
                      setSection('cms');
                      setCmsTab('problems');
                      syncAdminHash('cms', 'problems', id);
                    }}
                    onToggleDelete={(id) => void handleRetireProblem(id)}
                  />
                )}

                {section === 'research' && showResearchTab && researchTab === 'sources' && (
                  <OnlineInternalSourcesTab
                    counts={{
                      experts: crosswalk.experts.length,
                      originals: crosswalk.originals.length,
                      programme: crosswalk.programme_count,
                      literature: crosswalk.literature_count,
                    }}
                    workingIds={workingIdSet}
                    onOpenProblem={(id) => {
                      setCompareOnlyTermAlerts(false);
                      setFocusCrosswalkRequest({ id, nonce: Date.now() });
                      setResearchTab('compare');
                      syncAdminHash('research', 'compare');
                    }}
                  />
                )}

                {section === 'system' && (
                  <AccountsAuditTab user={user} onNotify={setToast} />
                )}
              </div>
            </div>
          )
        )}
      </main>

      <Toast message={toast} onDismiss={() => setToast(null)} />

      <footer className="ed-footer">
        <span>
          Internal Editorial CMS · Authenticated Session · All edits audited in Cloudflare D1
        </span>
        <span className="ed-mono">
          {user.email} ({user.role})
        </span>
      </footer>
    </div>
  );
};
