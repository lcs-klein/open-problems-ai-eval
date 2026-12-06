import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuthUser,
  PublicBootstrapResponse,
  PublicBundle,
  PublicTabId,
  ReleaseRecord,
  StoredProposal,
} from '@opae/core';
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  EditIcon,
  EditorialMark,
  LocaleProvider,
  LockIcon,
  LogInIcon,
  LogOutIcon,
  MailIcon,
  PlusIcon,
  RotateCcwIcon,
  ShieldIcon,
  SlidingUnderlineNav,
  Toast,
  useLocale,
} from '@opae/ui';
import { OpenProblemsTab, type ProblemFilterMode } from '../../../public/src/OpenProblemsTab';
import { ChallengesTab } from '../../../public/src/ChallengesTab';
import { MethodsAuditTab, SourcesTab } from '../../../public/src/SourcesMethodsVersionsTabs';
import { authApi, publicApi } from '../api/client';
import { AuthModal, ChangePasswordModal } from '../components/AuthModal';
import { InboxDrawer, type InboxTab } from '../components/InboxDrawer';
import { OnlineGovernanceTab } from './OnlineGovernanceTab';
import {
  OnlineProposalDrawer,
  type OnlineProposalPrefill,
} from './OnlineProposalDrawer';
import { PublicVersionsTab } from './PublicVersionsTab';

type TabId = PublicTabId;

const VALID_TABS: TabId[] = [
  'problems',
  'challenges',
  'sources',
  'methods',
  'governance',
  'versions',
];

const DEFAULT_VISIBLE_TABS: TabId[] = ['problems', 'challenges', 'sources'];

function parseHash(visibleTabs?: ReadonlySet<TabId>): {
  tab: TabId;
  itemId?: string;
  problemFilter?: string;
  redirectedFromHidden?: boolean;
} {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (!hash) return { tab: 'problems' };
  const [pathPart, queryPart] = hash.split('?');
  const [rawTab, itemId] = pathPart.split('/');
  const resolvedTab: TabId = VALID_TABS.includes(rawTab as TabId)
    ? (rawTab as TabId)
    : rawTab === 'participate'
      ? 'governance'
      : 'problems';
  if (visibleTabs && !visibleTabs.has(resolvedTab)) {
    return { tab: 'problems', redirectedFromHidden: true };
  }
  const params = new URLSearchParams(queryPart || '');
  return {
    tab: resolvedTab,
    itemId: itemId ? decodeURIComponent(itemId) : undefined,
    problemFilter: params.get('problem') ?? undefined,
  };
}

const PublicAppShell: React.FC<{
  onGoAdmin: (adminHash?: string) => void;
  onPreloadAdmin?: () => void;
}> = ({ onGoAdmin, onPreloadAdmin }) => {
  const { t, isZh, setLocale, setOverrides } = useLocale();

  // Temporarily keep the Cloudflare online site in English while the language toggle is hidden
  useEffect(() => {
    if (isZh) {
      setLocale('en');
    }
  }, [isZh, setLocale]);
  const initialRoute = parseHash();

  const [bundle, setBundle] = useState<PublicBundle | null>(null);
  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  const [accessLevel, setAccessLevel] = useState<'preview' | 'full'>('preview');
  const [serverCounts, setServerCounts] = useState<PublicBootstrapResponse['counts']>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Auth & inbox state
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [githubOAuthEnabled, setGithubOAuthEnabled] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [authPrompt, setAuthPrompt] = useState<string | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxInitialTab, setInboxInitialTab] = useState<InboxTab>('messages');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [changePwOpen, setChangePwOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  // Navigation & view state
  const [tab, setTab] = useState<TabId>(initialRoute.tab);
  const [focusedProblemId, setFocusedProblemId] = useState<string>(
    initialRoute.tab === 'problems' && initialRoute.itemId ? initialRoute.itemId : ''
  );
  const [problemFilterMode, setProblemFilterMode] = useState<ProblemFilterMode>('all');
  const [challengeProblemFilter, setChallengeProblemFilter] = useState(
    initialRoute.tab === 'challenges' && initialRoute.problemFilter
      ? initialRoute.problemFilter
      : ''
  );
  const [focusedSourceId, setFocusedSourceId] = useState<string>(
    initialRoute.tab === 'sources' && initialRoute.itemId ? initialRoute.itemId : ''
  );
  const [reviewTargetId, setReviewTargetId] = useState<string>('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPrefill, setDrawerPrefill] = useState<OnlineProposalPrefill | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lastCompactTab, setLastCompactTab] = useState<Exclude<TabId, 'problems'>>(
    initialRoute.tab !== 'problems' ? initialRoute.tab : 'challenges'
  );

  useEffect(() => {
    if (tab !== 'problems') {
      setLastCompactTab(tab);
    }
  }, [tab]);

  const visibleTabsSet = useMemo<ReadonlySet<TabId>>(() => {
    const configured = bundle?.site_settings?.visible_tabs;
    const list = configured && configured.length > 0 ? configured : DEFAULT_VISIBLE_TABS;
    return new Set<TabId>(['problems', ...list]);
  }, [bundle?.site_settings?.visible_tabs]);

  useEffect(() => {
    setOverrides(bundle?.site_copy);
  }, [bundle?.site_copy, setOverrides]);

  const knownProblemIds = useMemo(
    () => new Set<string>((bundle?.open_problems ?? []).map((p) => p.id)),
    [bundle?.open_problems]
  );

  const openInbox = useCallback((initialTab: InboxTab = 'messages') => {
    setInboxInitialTab(initialTab);
    setInboxOpen(true);
  }, []);

  const isAuthenticated = Boolean(currentUser);
  const isAdmin = currentUser?.role === 'admin';
  const isPreviewLocked = accessLevel === 'preview';

  const openAuthPrompt = useCallback((message: string | null = null, mode: 'login' | 'register' = 'login') => {
    setAuthPrompt(message);
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const loadAllData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [bootRes, meRes] = await Promise.all([
        publicApi.getBootstrap(),
        authApi.me().catch(() => ({
          authenticated: false,
          user: null,
          unread_notifications: 0,
          github_oauth_enabled: false,
        })),
      ]);
      setBundle(bootRes.bundle);
      setReleases(bootRes.releases);
      setAccessLevel(bootRes.access_level);
      setServerCounts(bootRes.counts);
      setReviewTargetId((prev) => prev || bootRes.bundle.open_problems[0]?.id || '');

      setCurrentUser(meRes.authenticated ? meRes.user : null);
      setUnreadCount(meRes.unread_notifications ?? 0);
      setGithubOAuthEnabled(Boolean(meRes.github_oauth_enabled));
      setAuthChecked(true);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load agenda data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Handle GitHub OAuth callback query parameters (?auth=github_ok or ?auth_error=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authStatus = params.get('auth');
    const authError = params.get('auth_error');
    if (!authStatus && !authError) return;

    const cleanUrl = `${window.location.pathname}${window.location.hash}`;
    window.history.replaceState(null, '', cleanUrl);

    if (authStatus === 'github_ok') {
      setToast(t('auth.welcomeBack', 'Welcome back, {name}.', { name: 'GitHub' }));
    } else if (authError) {
      const msgMap: Record<string, string> = {
        github_cancelled: t('auth.errGithubCancelled', 'GitHub sign-in was cancelled.'),
        github_state_mismatch: t(
          'auth.errGithubState',
          'GitHub sign-in security check expired. Please try again.'
        ),
        admin_password_only: t(
          'auth.errGithubAdminOnly',
          'Administrator accounts must sign in with email and password.'
        ),
        account_disabled: t(
          'auth.errGithubDisabled',
          'This account has been disabled. Please contact an administrator.'
        ),
        github_no_verified_email: t(
          'auth.errGithubNoEmail',
          'No verified email was found on your GitHub account. Please register with email.'
        ),
        github_not_configured: t(
          'auth.githubUnavailable',
          'GitHub OAuth is not configured on this deployment yet. Please sign in or register with email.'
        ),
      };
      openAuthPrompt(
        msgMap[authError] || t('auth.errGithubFailed', 'GitHub sign-in failed. Please try again.'),
        'login'
      );
    }
  }, [openAuthPrompt, t]);

  // Enforce gating on initial direct deep links (e.g. #problems/C.F1a or #challenges) when preview-locked
  useEffect(() => {
    if (!authChecked || !bundle) return;
    if (!visibleTabsSet.has(tab)) {
      setTab('problems');
      window.history.replaceState(null, '', '#problems');
      return;
    }
    if (!isPreviewLocked) return;
    if (tab !== 'problems') {
      setTab('problems');
      window.history.replaceState(null, '', '#problems');
      openAuthPrompt(
        t('auth.promptProblemDetail', 'Please sign in to access full Open Problem details and all sections.')
      );
    } else if (focusedProblemId) {
      setFocusedProblemId('');
      window.history.replaceState(null, '', '#problems');
      openAuthPrompt(
        t('auth.promptProblemDetail', 'Please sign in to inspect full Open Problem details.')
      );
    }
  }, [authChecked, bundle, isPreviewLocked, visibleTabsSet, tab, focusedProblemId, openAuthPrompt, t]);

  // Refresh unread badge when returning focus to the browser tab
  useEffect(() => {
    if (!isAuthenticated) return;
    const onFocus = () => {
      authApi
        .me()
        .then((res) => {
          if (res.authenticated) {
            setUnreadCount(res.unread_notifications ?? 0);
          }
        })
        .catch(() => undefined);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [isAuthenticated]);

  // Close user menu on outside click
  useEffect(() => {
    if (!userMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [userMenuOpen]);

  const syncHash = useCallback((nextHash: string) => {
    if (window.location.hash !== `#${nextHash}`) {
      window.history.pushState(null, '', `#${nextHash}`);
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHash(visibleTabsSet);
      if (parsed.redirectedFromHidden) {
        setTab('problems');
        setFocusedProblemId('');
        window.history.replaceState(null, '', '#problems');
        return;
      }
      if (isPreviewLocked && (parsed.tab !== 'problems' || parsed.itemId)) {
        setTab('problems');
        setFocusedProblemId('');
        openAuthPrompt(
          t('auth.promptProblemDetail', 'Please sign in to view full Open Problem details and all sections.')
        );
        return;
      }
      setTab(parsed.tab);
      if (parsed.tab === 'problems') setFocusedProblemId(parsed.itemId ?? '');
      if (parsed.tab === 'challenges') setChallengeProblemFilter(parsed.problemFilter ?? '');
      if (parsed.tab === 'sources') setFocusedSourceId(parsed.itemId ?? '');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [isPreviewLocked, visibleTabsSet, openAuthPrompt, t]);

  const handleAuthSuccess = async (user: AuthUser, isNewRegistration: boolean) => {
    setAuthModalOpen(false);
    setAuthPrompt(null);
    setCurrentUser(user);
    await loadAllData();
    setToast(
      isNewRegistration
        ? t('auth.registeredToast', 'Account created! Welcome, {name}.', { name: user.display_name })
        : t('auth.welcomeBack', 'Welcome back, {name}.', { name: user.display_name })
    );
  };

  const handleLogout = async () => {
    setUserMenuOpen(false);
    setInboxOpen(false);
    await authApi.logout().catch(() => undefined);
    setCurrentUser(null);
    setUnreadCount(0);
    setFocusedProblemId('');
    setTab('problems');
    syncHash('problems');
    await loadAllData();
    setToast(t('auth.loggedOutToast', 'You have signed out.'));
  };

  const handleResubmitFromInbox = (proposal: StoredProposal, feedbackNote: string) => {
    setDrawerPrefill({
      proposal_type: proposal.proposal_type,
      target_problem_ids: proposal.target_problem_ids,
      category: proposal.category,
      proposed_title: proposal.proposed_title,
      proposed_description: proposal.proposed_description,
      what_changed: proposal.what_changed,
      why_changed: proposal.why_changed,
      is_original_synthesis: proposal.is_original_synthesis,
      source_url: proposal.source_url,
      source_verification: proposal.source_verification,
      used_ai_assistance: proposal.used_ai_assistance,
      ai_disclosure_details: proposal.ai_disclosure_details,
      human_verification_steps: proposal.human_verification_steps,
      coi_statement: proposal.coi_statement,
      proposer_name: proposal.proposer_name,
      challenge_milestone: proposal.challenge_milestone,
      contextLabel: `Revising ${proposal.id}`,
      feedbackNote,
    });
    setDrawerOpen(true);
  };

  if (loading && !bundle) {
    return (
      <div className="ed-shell">
        <main className="ed-container" style={{ paddingTop: '64px' }}>
          <div className="ed-panel">
            <p className="ed-muted">
              {t('loading.agenda', 'Loading Open Problems in AI Evaluation…')}
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (loadError || !bundle) {
    return (
      <div className="ed-shell">
        <main className="ed-container" style={{ paddingTop: '64px' }}>
          <div className="ed-panel ed-stack" style={{ gap: '12px' }}>
            <h1 className="ed-panel-title">
              {t('error.apiTitle', 'Unable to reach Agenda API')}
            </h1>
            <p className="ed-small ed-muted">
              {loadError || t('error.noData', 'No data returned.')}
            </p>
            <div>
              <button type="button" className="ed-btn is-primary" onClick={() => void loadAllData()}>
                <RotateCcwIcon size={14} />
                <span>{t('common.retry', 'Retry')}</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const compactHeadings: Record<Exclude<TabId, 'problems'>, { title: string; subtitle: string }> = {
    challenges: {
      title: t('heading.challenges.title', 'Specific Research Challenges'),
      subtitle: t(
        'heading.challenges.subtitle',
        'Preliminary research challenges grounded in literature, open for community ownership and refinement.'
      ),
    },
    sources: {
      title: t('heading.sources.title', 'Literature Sources'),
      subtitle: t(
        'heading.sources.subtitle',
        'References cited in the paper alongside Table 2 programmes and initiatives, with reverse links to Open Problems.'
      ),
    },
    methods: {
      title: t('heading.methods.title', 'Methodology & Reproducibility'),
      subtitle: t(
        'heading.methods.subtitle',
        'How these open problems and challenges were screened from literature, along with exact scoring formulas and downloadable Python replay kits.'
      ),
    },
    versions: {
      title: t('heading.versions.title', 'Agenda Versions & Snapshots'),
      subtitle: t(
        'heading.versions.subtitle',
        'Frozen screening runs and moderated consensus milestones with JSON snapshot downloads.'
      ),
    },
    governance: {
      title: t('heading.governance.title', 'Governance & Deliberation Log'),
      subtitle: t(
        'heading.governance.subtitle.online',
        'Direct community proposals, pre-moderated peer reviews, and signed editorial decisions.'
      ),
    },
  };

  const scrollTopForTabSwitch = () => {
    if (window.scrollY > 90) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const navigateTab = (next: TabId, label?: string) => {
    if (!visibleTabsSet.has(next)) {
      setTab('problems');
      syncHash('problems');
      return;
    }
    if (isPreviewLocked && next !== 'problems') {
      openAuthPrompt(
        t('auth.promptTab', 'Please sign in to access "{tab}" and all platform content.', {
          tab: label || next,
        })
      );
      return;
    }
    if (next !== tab) {
      scrollTopForTabSwitch();
    }
    setTab(next);
    if (next === 'challenges') {
      setChallengeProblemFilter('');
      syncHash('challenges');
      return;
    }
    if (next === 'sources') {
      setFocusedSourceId('');
      syncHash('sources');
      return;
    }
    if (next === 'problems') {
      syncHash(focusedProblemId ? `problems/${encodeURIComponent(focusedProblemId)}` : 'problems');
      return;
    }
    syncHash(next);
  };

  const handleOpenProblem = (problemId: string) => {
    if (isPreviewLocked) {
      openAuthPrompt(
        t('auth.promptProblemDetail', 'Please sign in to inspect full Open Problem details.')
      );
      return;
    }
    if (tab !== 'problems') {
      scrollTopForTabSwitch();
    }
    setFocusedProblemId(problemId);
    setProblemFilterMode('all');
    setTab('problems');
    syncHash(`problems/${encodeURIComponent(problemId)}`);
  };

  const handleJumpToChallenge = (problemId: string) => {
    if (!visibleTabsSet.has('challenges')) return;
    if (isPreviewLocked) {
      openAuthPrompt(
        t('auth.promptTab', 'Please sign in to access "{tab}" and all platform content.', {
          tab: t('nav.challenges', 'Challenges'),
        })
      );
      return;
    }
    setFocusedProblemId('');
    scrollTopForTabSwitch();
    setChallengeProblemFilter(problemId);
    setTab('challenges');
    syncHash(`challenges?problem=${encodeURIComponent(problemId)}`);
  };

  const handleOpenSource = (sourceId: string) => {
    if (!visibleTabsSet.has('sources')) return;
    if (isPreviewLocked) {
      openAuthPrompt(
        t('auth.promptTab', 'Please sign in to access "{tab}" and all platform content.', {
          tab: t('nav.sources', 'Sources'),
        })
      );
      return;
    }
    setFocusedProblemId('');
    scrollTopForTabSwitch();
    setFocusedSourceId(sourceId);
    setTab('sources');
    syncHash(`sources/${encodeURIComponent(sourceId)}`);
  };

  const handleOpenProposal = (prefill: OnlineProposalPrefill | null = null) => {
    if (!isAuthenticated) {
      openAuthPrompt(
        t(
          'auth.promptProposal',
          'Please sign in before submitting a proposal so review decisions and revision feedback can be delivered to your inbox.'
        )
      );
      return;
    }
    setDrawerPrefill(prefill);
    setDrawerOpen(true);
  };

  const handleOpenReviewFor = (problemId: string) => {
    if (!visibleTabsSet.has('governance')) {
      return;
    }
    if (isPreviewLocked) {
      openAuthPrompt(
        t('auth.promptTab', 'Please sign in to access "{tab}" and all platform content.', {
          tab: t('nav.governance', 'Governance'),
        })
      );
      return;
    }
    setFocusedProblemId('');
    scrollTopForTabSwitch();
    setReviewTargetId(problemId);
    setTab('governance');
    syncHash('governance');
  };

  const totalOpenProblems = serverCounts?.open_problems ?? bundle.open_problems.length;
  const totalChallenges = serverCounts?.specific_challenges ?? bundle.specific_challenges.length;
  const totalRefs = serverCounts?.references ?? bundle.references.length;
  const govRecordCount =
    serverCounts?.governance_records ??
    (bundle.participation.proposals?.length ?? 0) +
      (bundle.participation.reviews?.length ?? 0) +
      (bundle.participation.decisions?.length ?? 0);
  const totalReleases = serverCounts?.releases ?? releases.length;

  const allNavItems: Array<{ id: TabId; label: string; count?: number }> = [
    {
      id: 'problems',
      label: t('nav.problems', 'Open Problems'),
      count: totalOpenProblems,
    },
    {
      id: 'challenges',
      label: t('nav.challenges', 'Challenges'),
      count: totalChallenges,
    },
    {
      id: 'sources',
      label: t('nav.sources', 'Sources'),
      count: totalRefs,
    },
    {
      id: 'methods',
      label: t('nav.methods', 'Methodology'),
    },
    {
      id: 'governance',
      label: t('nav.governance', 'Governance'),
      count: govRecordCount > 0 ? govRecordCount : undefined,
    },
    {
      id: 'versions',
      label: t('nav.versions', 'Versions'),
      count: totalReleases > 0 ? totalReleases : undefined,
    },
  ];
  const navItems = allNavItems.filter((item) => visibleTabsSet.has(item.id));

  const researchAgendaUrl =
    bundle.site_settings?.external_links?.research_agenda_url ||
    'https://ai-evaluation.org/research-agenda';
  const mainSiteUrl =
    bundle.site_settings?.external_links?.main_site_url ||
    'https://ai-evaluation.org/research-agenda';
  const banner = bundle.site_settings?.announcement_banner;
  const bannerText = isZh
    ? banner?.text_zh?.trim() || banner?.text_en?.trim() || ''
    : banner?.text_en?.trim() || banner?.text_zh?.trim() || '';
  const bannerLinkLabel = isZh
    ? banner?.link_label_zh?.trim() ||
      banner?.link_label_en?.trim() ||
      t('banner.learnMore', 'Learn more')
    : banner?.link_label_en?.trim() || banner?.link_label_zh?.trim() || 'Learn more';

  const heroTitleText = isZh
    ? bundle.site_copy?.['hero.title']?.zh?.trim() ||
      bundle.project.i18n?.zh?.title?.trim() ||
      t('hero.title', 'Open Problems in AI Evaluation')
    : bundle.site_copy?.['hero.title']?.en?.trim() ||
      bundle.project.title ||
      'Open Problems in AI Evaluation';

  const userInitial = (currentUser?.display_name || currentUser?.email || 'U')
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <div className="ed-shell">
      {banner?.enabled && bannerText && (
        <div className="ed-announce-bar" role="status">
          <span>{bannerText}</span>
          {banner.link_url && (
            <a href={banner.link_url} target="_blank" rel="noopener noreferrer">
              {bannerLinkLabel} ↗
            </a>
          )}
          {isAdmin && (
            <button
              type="button"
              className="ed-quick-edit-btn"
              onClick={() => onGoAdmin('cms/site')}
            >
              <EditIcon size={11} />
              <span>{t('cms.editBanner', 'Edit Banner')}</span>
            </button>
          )}
        </div>
      )}
      <header className="ed-topbar">
        <div className="ed-topbar-inner is-minimal">
          <a
            href={researchAgendaUrl}
            className="ed-brand"
            title={t('brand.researchAgendaTitle', 'AI Evaluation Programme — Research Agenda')}
          >
            <EditorialMark size={40} />
            <span className="ed-brand-divider" aria-hidden="true" />
            <span className="ed-brand-wordmark">
              <span>{t('brand.line1', 'AI')}</span>
              <span>{t('brand.line2', 'EVALUATION')}</span>
              <span>{t('brand.line3', 'PROGRAMME')}</span>
            </span>
          </a>

          <div className="ed-topbar-right">
            <SlidingUnderlineNav
              className="ed-topbar-links"
              ariaLabel="Primary navigation"
              activeKey={tab}
            >
              {navItems.map((item) => {
                const lockedTab = isPreviewLocked && item.id !== 'problems';
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="ed-topbar-link"
                    aria-current={tab === item.id ? 'page' : undefined}
                    onClick={() => {
                      if (item.id === 'problems') {
                        setProblemFilterMode('all');
                      }
                      navigateTab(item.id, item.label);
                    }}
                  >
                    <span>{item.label}</span>
                    {item.count !== undefined && (
                      <span className="ed-topbar-link-count">{item.count}</span>
                    )}
                    {lockedTab && <LockIcon size={11} className="ed-tab-lock-icon" />}
                  </button>
                );
              })}
            </SlidingUnderlineNav>

            <div className="ed-topbar-actions">
              {currentUser?.role === 'admin' && (
              <button
                type="button"
                className="ed-btn is-ghost is-sm ed-topbar-editorial"
                onClick={() => onGoAdmin()}
                onMouseEnter={onPreloadAdmin}
                onFocus={onPreloadAdmin}
                title={t('auth.adminWorkbench', 'Admin Workbench')}
                aria-label={t('auth.adminWorkbench', 'Admin Workbench')}
              >
                <ShieldIcon size={13} />
                <span className="ed-topbar-editorial-label">
                  {t('auth.adminWorkbench', 'Admin')}
                </span>
              </button>
            )}

            <button
              type="button"
              className="ed-btn is-primary ed-topbar-cta"
              onClick={() => handleOpenProposal(null)}
            >
              <PlusIcon size={14} />
              <span>{t('nav.newProposal', 'New Proposal')}</span>
            </button>

            {currentUser ? (
              <>
                <button
                  type="button"
                  className="ed-mail-btn"
                  onClick={() => openInbox('messages')}
                  aria-label={t('inbox.openAria', 'Open Message Inbox')}
                  title={t('inbox.title', 'Message Inbox')}
                >
                  <MailIcon size={16} />
                  {unreadCount > 0 && (
                    <span className="ed-unread-badge">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                <div className="ed-user-menu" ref={userMenuRef}>
                  <button
                    type="button"
                    className="ed-user-trigger"
                    aria-expanded={userMenuOpen}
                    onClick={() => setUserMenuOpen((v) => !v)}
                  >
                    {currentUser.avatar_url ? (
                      <img
                        src={currentUser.avatar_url}
                        alt=""
                        className="ed-avatar"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="ed-avatar" aria-hidden="true">
                        {userInitial}
                      </span>
                    )}
                    <span className="ed-user-name-trunc">{currentUser.display_name}</span>
                    <ChevronDownIcon size={12} />
                  </button>

                  {userMenuOpen && (
                    <div className="ed-user-dropdown" role="menu">
                      <div className="ed-user-dropdown-head">
                        <div className="ed-between">
                          <strong className="ed-small">{currentUser.display_name}</strong>
                          <span
                            className={`ed-tag ${currentUser.role === 'admin' ? 'is-ink' : ''}`}
                          >
                            {currentUser.role === 'admin'
                              ? t('auth.roleAdmin', 'Admin')
                              : t('auth.roleUser', 'User')}
                          </span>
                        </div>
                        <span className="ed-mono ed-small ed-faint">{currentUser.email}</span>
                        {currentUser.github_login && (
                          <span className="ed-mono ed-small ed-faint">
                            GitHub: @{currentUser.github_login}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        className="ed-user-dropdown-item"
                        role="menuitem"
                        onClick={() => {
                          setUserMenuOpen(false);
                          openInbox('messages');
                        }}
                      >
                        <MailIcon size={14} />
                        <span>
                          {t('inbox.title', 'Message Inbox')}
                          {unreadCount > 0 ? ` (${unreadCount})` : ''}
                        </span>
                      </button>

                      {currentUser.role === 'admin' && (
                        <button
                          type="button"
                          className="ed-user-dropdown-item"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            onGoAdmin();
                          }}
                        >
                          <ShieldIcon size={14} />
                          <span>{t('auth.adminWorkbench', 'Admin Workbench')}</span>
                        </button>
                      )}

                      {currentUser.has_password && (
                        <button
                          type="button"
                          className="ed-user-dropdown-item"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            setChangePwOpen(true);
                          }}
                        >
                          <LockIcon size={14} />
                          <span>{t('auth.changePassword', 'Change Password')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="ed-user-dropdown-item is-danger"
                        role="menuitem"
                        onClick={() => void handleLogout()}
                      >
                        <LogOutIcon size={14} />
                        <span>{t('auth.signOut', 'Sign Out')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <button
                type="button"
                className="ed-btn is-sm"
                onClick={() => openAuthPrompt(null, 'login')}
              >
                <LogInIcon size={14} />
                <span>{t('auth.signInRegister', 'Sign In / Register')}</span>
              </button>
            )}
              {/* LanguageToggle temporarily hidden for Cloudflare online deployment */}
            </div>
          </div>
        </div>
      </header>

      <section className={`ed-hero ${tab !== 'problems' ? 'is-compact' : ''}`}>
        <div
          className={`ed-hero-collapse ${tab !== 'problems' ? 'is-collapsed' : ''}`}
          aria-hidden={tab !== 'problems'}
        >
          <div className="ed-hero-collapse-inner">
            <div className="ed-hero-inner">
              <div className="ed-hero-meta-row">
                <span>
                  {t(
                    'masthead.eyebrow',
                    'Participatory Research Agenda · Human Editorial Review · '
                  )}
                  <span className="ed-mono">{bundle.participation.current_version}</span>
                </span>
                <span className="ed-inline" style={{ gap: '10px' }}>
                  <span className="ed-hero-meta-date ed-mono">
                    {totalOpenProblems} {t('nav.problems', 'Open Problems')}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      className="ed-quick-edit-btn"
                      onClick={() => onGoAdmin('cms/site')}
                      title="Edit Hero copy & visibility switches in Admin CMS"
                    >
                      <EditIcon size={11} />
                      <span>{t('cms.editPageCopy', 'Edit Page Copy')}</span>
                    </button>
                  )}
                </span>
              </div>

              <div className="ed-hero-grid">
                <div className="ed-hero-copy">
                  <h1 className="ed-hero-title">{heroTitleText}</h1>
                  <p className="ed-hero-subtitle">
                    {t(
                      'hero.italicSub',
                      'A Participatory Research Agenda for AI Evaluation'
                    )}
                  </p>
                  <p className="ed-hero-lead ed-preline">
                    {t(
                      'hero.lead',
                      'A researcher-maintained catalog of open problems and specific challenges in AI evaluation, anchored to the companion paper with human-reviewed community revisions.'
                    )}
                  </p>
                </div>

                <div className="ed-hero-ctas">
                  <button
                    type="button"
                    className="ed-hero-pill is-sage"
                    tabIndex={tab === 'problems' ? 0 : -1}
                    onClick={() => handleOpenProposal(null)}
                  >
                    <PlusIcon size={15} />
                    <span>{t('hero.submitProposal', 'Submit a proposal')}</span>
                  </button>
                  <a
                    href={researchAgendaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ed-hero-pill is-outline"
                    tabIndex={tab === 'problems' ? 0 : -1}
                  >
                    <span>{t('hero.readPaper', 'Research Agenda')}</span>
                    <ArrowUpRightIcon size={15} />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div
          className={`ed-hero-collapse ${tab === 'problems' ? 'is-collapsed' : ''}`}
          aria-hidden={tab === 'problems'}
        >
          <div className="ed-hero-collapse-inner">
            <div className="ed-hero-inner is-compact-pad">
              <div
                key={tab !== 'problems' ? tab : lastCompactTab}
                className="ed-hero-compact-row ed-hero-compact-anim"
              >
                <div>
                  <h1 className="ed-hero-compact-title">
                    {compactHeadings[tab !== 'problems' ? tab : lastCompactTab].title}
                  </h1>
                  <p className="ed-hero-compact-sub">
                    {compactHeadings[tab !== 'problems' ? tab : lastCompactTab].subtitle}
                  </p>
                </div>
                <div className="ed-inline" style={{ gap: '10px' }}>
                  {isAdmin && (
                    <button
                      type="button"
                      className="ed-quick-edit-btn"
                      onClick={() => onGoAdmin('cms/site')}
                    >
                      <EditIcon size={11} />
                      <span>{t('cms.editHeading', 'Edit Heading')}</span>
                    </button>
                  )}
                  <span className="ed-hero-meta-date ed-mono">
                    {bundle.participation.current_version}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="ed-container ed-portal-stage">
        <div key={tab} className="ed-tab-stage">
          {tab === 'problems' && (
            <OpenProblemsTab
              bundle={bundle}
              selectedId={isPreviewLocked ? '' : focusedProblemId}
              filterMode={problemFilterMode}
              onFilterModeChange={setProblemFilterMode}
              onSelectProblem={(id) => {
                if (isPreviewLocked) {
                  openAuthPrompt(
                    t(
                      'auth.promptProblemDetail',
                      'Please sign in to inspect full Open Problem details and access the complete agenda.'
                    )
                  );
                  return;
                }
                setFocusedProblemId(id);
                syncHash(id ? `problems/${encodeURIComponent(id)}` : 'problems');
              }}
              onJumpToChallenge={handleJumpToChallenge}
              onOpenSource={handleOpenSource}
              onPropose={handleOpenProposal}
              onOpenReview={visibleTabsSet.has('governance') ? handleOpenReviewFor : undefined}
              onNotify={setToast}
              isPreviewLocked={isPreviewLocked}
              totalProblemsCount={totalOpenProblems}
              totalChallengesCount={totalChallenges}
              totalSourcesCount={totalRefs}
              onRequireAuth={(reason) => openAuthPrompt(reason ?? null, 'login')}
              suspendDetailModal={drawerOpen}
              onAdminEditProblem={
                isAdmin ? (pid) => onGoAdmin(`cms/problems/${encodeURIComponent(pid)}`) : undefined
              }
            />
          )}
          {tab === 'challenges' && !isPreviewLocked && visibleTabsSet.has('challenges') && (
            <ChallengesTab
              bundle={bundle}
              problemFilter={challengeProblemFilter}
              onProblemFilterChange={(pid) => {
                setChallengeProblemFilter(pid);
                syncHash(pid ? `challenges?problem=${encodeURIComponent(pid)}` : 'challenges');
              }}
              onOpenProblem={handleOpenProblem}
              onOpenSource={handleOpenSource}
              onProposeChallengeUpdate={handleOpenProposal}
              onAdminEditChallenge={
                isAdmin ? (cid) => onGoAdmin(`cms/challenges/${encodeURIComponent(cid)}`) : undefined
              }
            />
          )}
          {tab === 'sources' && !isPreviewLocked && visibleTabsSet.has('sources') && (
            <SourcesTab
              bundle={bundle}
              highlightedSourceId={focusedSourceId}
              onClearHighlight={() => setFocusedSourceId('')}
              onOpenProblem={handleOpenProblem}
              onAdminEditSource={
                isAdmin ? (rid) => onGoAdmin(`cms/sources/${encodeURIComponent(rid)}`) : undefined
              }
            />
          )}
          {tab === 'methods' && !isPreviewLocked && visibleTabsSet.has('methods') && (
            <MethodsAuditTab bundle={bundle} onNotify={setToast} />
          )}
          {tab === 'versions' && !isPreviewLocked && visibleTabsSet.has('versions') && (
            <PublicVersionsTab
              bundle={bundle}
              releases={releases}
              onOpenProblem={handleOpenProblem}
            />
          )}
          {tab === 'governance' && !isPreviewLocked && visibleTabsSet.has('governance') && (
            <OnlineGovernanceTab
              bundle={bundle}
              currentUser={currentUser}
              initialTargetId={reviewTargetId}
              onNewProposal={() => handleOpenProposal(null)}
              onOpenProblem={handleOpenProblem}
              onGoAdmin={() => onGoAdmin()}
              onNotify={setToast}
            />
          )}
        </div>
      </main>

      <OnlineProposalDrawer
        open={drawerOpen}
        bundle={bundle}
        prefill={drawerPrefill}
        defaultAuthorName={currentUser?.display_name}
        onClose={() => setDrawerOpen(false)}
        onViewInInbox={() => {
          setDrawerOpen(false);
          openInbox('proposals');
        }}
        onNotify={setToast}
      />

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        promptMessage={authPrompt}
        githubOAuthEnabled={githubOAuthEnabled}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthPrompt(null);
        }}
        onAuthenticated={(u, isNew) => void handleAuthSuccess(u, isNew)}
      />

      {currentUser && (
        <InboxDrawer
          open={inboxOpen}
          initialTab={inboxInitialTab}
          categories={bundle.categories}
          knownProblemIds={knownProblemIds}
          onClose={() => setInboxOpen(false)}
          onUnreadCountChange={setUnreadCount}
          onResubmitProposal={handleResubmitFromInbox}
          onOpenProblem={handleOpenProblem}
          onNotify={setToast}
        />
      )}

      {currentUser && currentUser.has_password && (
        <ChangePasswordModal
          open={changePwOpen || currentUser.must_change_password}
          user={currentUser}
          forceChange={currentUser.must_change_password}
          onClose={() => setChangePwOpen(false)}
          onSuccess={() => {
            setChangePwOpen(false);
            setCurrentUser((prev) => (prev ? { ...prev, must_change_password: false } : null));
            setToast(t('auth.passwordUpdated', 'Password updated.'));
          }}
        />
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />

      <footer className="ed-footer">
        <span>
          {t(
            'footer.online',
            'Open Problems in AI Evaluation · Participatory Research Platform'
          )}
        </span>
        <div className="ed-inline" style={{ gap: '14px', flexWrap: 'wrap' }}>
          <a
            href={mainSiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ed-inline"
            style={{ gap: '4px' }}
          >
            <span>{t('footer.mainSite', 'AI Evaluation Programme')}</span>
            <ArrowUpRightIcon size={12} />
          </a>
          {currentUser?.role === 'admin' && (
            <button type="button" className="ed-btn is-ghost is-sm" onClick={() => onGoAdmin()}>
              {t('auth.adminWorkbench', 'Admin Workbench')}
            </button>
          )}
          <span className="ed-mono">
            Schema v{bundle.schema_version} · {bundle.participation.current_version}
          </span>
        </div>
      </footer>
    </div>
  );
};

export const PublicApp: React.FC<{
  onGoAdmin: (adminHash?: string) => void;
  onPreloadAdmin?: () => void;
}> = ({ onGoAdmin, onPreloadAdmin }) => (
  <LocaleProvider>
    <PublicAppShell onGoAdmin={onGoAdmin} onPreloadAdmin={onPreloadAdmin} />
  </LocaleProvider>
);
