// Shared authentic data extracted from data/public/public_bundle.json & packages/ui/src/zhCatalog.json
// Used strictly for isolated Phase 1 design previews (no production code modified).

window.OPAE_PREVIEW_DATA = {
  meta: {
    version: "screening-2026-11-11-v1",
    dateEn: "November 10, 2026",
    dateZh: "2026 年 11 月 10 日",
    schemaVersion: 2,
    counts: {
      problems: 48,
      challenges: 60,
      sources: 28,
      categories: 7,
      human: 4,
      needsWhy: 15,
      aiAssisted: 44
    }
  },
  categories: [
    { code: "F", en: "Foundations", zh: "基础概念", count: 4 },
    { code: "T", en: "Techniques", zh: "评测技术", count: 10 },
    { code: "V", en: "Validity", zh: "效度检验", count: 8 },
    { code: "D", en: "Deployment", zh: "实际部署", count: 7 },
    { code: "L", en: "Lifecycle", zh: "生命周期", count: 5 },
    { code: "I", en: "Institutions", zh: "制度治理", count: 7 },
    { code: "P", en: "Purpose", zh: "评测目标", count: 7 }
  ],
  copy: {
    en: {
      brandTop: "AI",
      brandMid: "EVALUATION",
      brandBot: "AGENDA",
      brandInline: "AI Evaluation Agenda",
      nav: {
        problems: "Open Problems",
        challenges: "Challenges",
        sources: "Sources",
        methods: "Methodology",
        governance: "Governance",
        versions: "Versions"
      },
      signIn: "Sign In",
      newProposal: "New Proposal",
      heroTitle: "Open Problems in AI Evaluation",
      heroSubtitle: "Exploring Participatory vs Shadow Research Agendas",
      heroLead: "A human-led participatory research agenda anchored in locked manuscript terminology, normative change justifications, and zero-gap numerical reproducibility.",
      heroPrimaryCta: "Explore the Agenda",
      heroSecondaryCta: "Read Methodology",
      sidebarCats: "Categories",
      sidebarAllCats: "All Categories",
      sidebarGov: "Governance & Provenance",
      filterAll: "All Open Problems",
      filterNeedsWhy: "Needs Rationale",
      filterHuman: "Human Retained",
      filterAi: "AI-Assisted Drafts",
      searchPlaceholder: "Search open problems by ID, manuscript §, title, or keyword...",
      showingPrefix: "Showing",
      showingOf: "of 48 Open Problems (14 representative items loaded in preview)",
      tierHint: "Tier 2 · Aligned with manuscript",
      tagHuman: "Human retained",
      tagNeedsWhy: "Needs rationale",
      tagAi: "AI-assisted draft",
      refsLabel: "sources",
      challengesLabel: "challenges",
      inspectAction: "Inspect",
      drawerClose: "Close",
      drawerSection: "Manuscript Section",
      drawerProvenance: "Provenance",
      drawerJustification: "Justification Status",
      drawerDocumented: "Documented",
      drawerNeedsJust: "Needs human justification",
      drawerProposeRev: "Propose Revision",
      drawerViewChallenges: "View Mapped Challenges",
      footerLeft: "Open Problems in AI Evaluation · Live Participatory Platform (Sanitized Public Edition)",
      footerRight: "Schema v2 · screening-2026-11-11-v1"
    },
    zh: {
      brandTop: "AI",
      brandMid: "评测研究",
      brandBot: "开放议程",
      brandInline: "AI 评测研究议程",
      nav: {
        problems: "开放问题",
        challenges: "具体挑战",
        sources: "文献来源",
        methods: "方法与复现",
        governance: "社区治理",
        versions: "版本快照"
      },
      signIn: "登录 / 注册",
      newProposal: "提交提案",
      heroTitle: "人工智能评测中的开放问题",
      heroSubtitle: "探索参与式研究议程与影子研究议程的边界",
      heroLead: "由人类主导的参与式研究议程，锚定论文锁定术语、规范变更理由与零缺口数值复现。",
      heroPrimaryCta: "浏览开放问题",
      heroSecondaryCta: "阅读方法与复现",
      sidebarCats: "固定顶层类别",
      sidebarAllCats: "全部类别",
      sidebarGov: "治理与溯源筛选",
      filterAll: "全部开放问题",
      filterNeedsWhy: "待补规范理由",
      filterHuman: "人类原稿保留",
      filterAi: "AI 辅助草稿",
      searchPlaceholder: "按编号、论文章节 §、标题或关键词检索开放问题...",
      showingPrefix: "当前展示",
      showingOf: "/ 48 项开放问题（预览载入 14 项代表性真实条目）",
      tierHint: "第二层 · 与论文结构对齐",
      tagHuman: "人类原稿保留",
      tagNeedsWhy: "待补规范理由",
      tagAi: "AI 辅助草稿",
      refsLabel: "篇文献",
      challengesLabel: "项挑战",
      inspectAction: "查看详情",
      drawerClose: "关闭",
      drawerSection: "对应论文章节",
      drawerProvenance: "作者溯源",
      drawerJustification: "理由文档状态",
      drawerDocumented: "已归档",
      drawerNeedsJust: "需人类补充规范理由",
      drawerProposeRev: "发起修订提案",
      drawerViewChallenges: "查看关联具体挑战",
      footerLeft: "人工智能评测中的开放问题 · 在线参与式平台（脱敏公开版）",
      footerRight: "Schema v2 · screening-2026-11-11-v1"
    }
  },
  problems: [
    {
      id: "C.F1a",
      category: "F",
      title: "Unclear boundaries of evaluated systems",
      description: "A model, its tools and the people using it can jointly determine what happens. Evaluators need rules for deciding what belongs to the system a claim covers, and when evidence about one component applies to the whole.",
      paper_section_id: "T.4",
      author_type: "ai_assisted",
      justification_status: "needs_human_justification",
      ref_count: 3,
      challenge_count: 2
    },
    {
      id: "C.F2a",
      category: "F",
      title: "Unclear definitions of capabilities and propensities",
      description: "A test score alone cannot tell us what an AI system can do or what it tends to do in practice. We need definitions that distinguish these properties and can be revised when new evidence about behaviour or its causes disagrees with them.",
      paper_section_id: "F.2",
      author_type: "ai_assisted",
      justification_status: "needs_human_justification",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "R.T2",
      category: "T",
      title: "Weak experimental control and causal diagnosis",
      description: "The same outcome can arise from very different mechanisms. Evaluation needs controlled comparisons and interventions that separate model, scaffold, human and environmental contributions. The open problem is to obtain explanations useful for diagnosis while retaining realistic conditions.",
      paper_section_id: "T.2",
      author_type: "ai_assisted",
      justification_status: "documented",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "C.T.BASELINE",
      category: "T",
      title: "Choosing fair and realistic human and human–AI baselines",
      description: "What comparison workflow, participant experience, resource budget and prior access make human, AI and hybrid performance meaningfully comparable? The evaluation must distinguish an artificial control from the best feasible baseline.",
      paper_section_id: "T.5",
      author_type: "human",
      justification_status: "documented",
      ref_count: 1,
      challenge_count: 2
    },
    {
      id: "C.V1a",
      category: "V",
      title: "Scores can support the wrong conclusions",
      description: "An evaluation score can reflect shortcuts or features of the test instead of the capability or risk it is meant to measure. Evaluators need to show which conclusions a result supports, for which people or settings, and what evidence rules out other explanations.",
      paper_section_id: "V.1",
      author_type: "human",
      justification_status: "documented",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "C.V3a",
      category: "V",
      title: "Overconfidence in rankings and risk estimates",
      description: "Small or repeatedly selected samples can make model rankings unstable and rare failures hard to estimate. Evaluators need uncertainty estimates that reflect how tests were collected and show which conclusions hold across groups.",
      paper_section_id: "V.2",
      author_type: "ai_assisted",
      justification_status: "needs_human_justification",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "R.D1",
      category: "D",
      title: "Weak prediction beyond tested conditions",
      description: "Evaluation is useful when it informs behaviour in conditions that were not directly tested. We need models of how results transfer across tasks, users, interfaces and operational settings rather than treating a benchmark score as a universal deployment forecast.",
      paper_section_id: "D.1",
      author_type: "human",
      justification_status: "documented",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "C.D2a",
      category: "D",
      title: "Forecasts break when AI systems change",
      description: "Tests of current systems give only partial evidence about later models or systems that learn during use. We need forecasts that state what changes they assume, how far ahead they apply, and how their uncertainty changes when the system evolves.",
      paper_section_id: "D.2",
      author_type: "ai_assisted",
      justification_status: "documented",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "R.L3",
      category: "L",
      title: "Untraceable system and evidence changes",
      description: "A result applies to a particular system and procedure, yet both change over time. We need to trace versions, configurations, data and derived claims, and determine which evidence remains applicable after a change.",
      paper_section_id: "L.5",
      author_type: "ai_assisted",
      justification_status: "needs_human_justification",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "R.L4",
      category: "L",
      title: "Inadequate access for independent verification",
      description: "Independent verification requires access appropriate to the claim, while unrestricted disclosure can compromise privacy, security and legitimate confidentiality. We need technical and procedural arrangements that expose sufficient evidence without creating unnecessary risks.",
      paper_section_id: "L.5",
      author_type: "ai_assisted",
      justification_status: "documented",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "R.I1",
      category: "I",
      title: "Unclear rules connecting evidence to action",
      description: "Evidence does not determine action without rules about acceptable uncertainty, stakes and available alternatives. Institutions need defensible ways to connect findings and missing evidence to approval, restrictions, remediation or withdrawal.",
      paper_section_id: "I.1",
      author_type: "ai_assisted",
      justification_status: "documented",
      ref_count: 3,
      challenge_count: 2
    },
    {
      id: "N.I2.capacity",
      category: "I",
      title: "Unequal capacity to evaluate AI independently",
      description: "Independent evaluations require expertise, stable resources and facilities. Which arrangements let less-resourced groups run consequential evaluations and sustain their capacity as the systems and methods change?",
      paper_section_id: "I.2",
      author_type: "ai_assisted",
      justification_status: "needs_human_justification",
      ref_count: 1,
      challenge_count: 0
    },
    {
      id: "R.P1",
      category: "P",
      title: "Missing voices in evaluation agendas",
      description: "Evaluation agendas can overlook those affected by AI who do not build or directly use it. We need ways for different forms of knowledge and underrepresented perspectives to influence question selection, concepts and interpretation.",
      paper_section_id: "P.2",
      author_type: "ai_assisted",
      justification_status: "needs_human_justification",
      ref_count: 2,
      challenge_count: 2
    },
    {
      id: "R.P3",
      category: "P",
      title: "Misallocated evaluation effort",
      description: "No agenda can investigate every important question. We need principled ways to allocate effort across immediate harms, future risks, benefits and neglected evidence gaps, resisting the propensity to equate convenient tests with importance.",
      paper_section_id: "P.1",
      author_type: "ai_assisted",
      justification_status: "documented",
      ref_count: 2,
      challenge_count: 2
    }
  ]
};

// Shared interactive controller for Plan A, Plan B, and Plan C
window.initOpaePreview = function () {
  const data = window.OPAE_PREVIEW_DATA;
  let lang = "en";
  let activeCat = "ALL";
  let activeGov = "all";
  let query = "";
  let selectedId = null;

  const els = {
    langBtn: document.getElementById("lang-toggle"),
    catList: document.getElementById("cat-list"),
    govList: document.getElementById("gov-list"),
    searchInput: document.getElementById("search-input"),
    feedList: document.getElementById("feed-list"),
    resultCount: document.getElementById("result-count"),
    drawer: document.getElementById("detail-drawer"),
    drawerBackdrop: document.getElementById("drawer-backdrop"),
    drawerBody: document.getElementById("drawer-body"),
    drawerClose: document.getElementById("drawer-close"),
    mobileFilterBtn: document.getElementById("mobile-filter-btn"),
    sidebar: document.getElementById("filter-sidebar")
  };

  function getCatLabel(code) {
    const c = data.categories.find((x) => x.code === code);
    return c ? (lang === "zh" ? c.zh : c.en) : code;
  }

  function updateStaticCopy() {
    const t = data.copy[lang];
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      const val = key.split(".").reduce((acc, k) => (acc ? acc[k] : null), t);
      if (typeof val === "string") el.textContent = val;
    });
    if (els.searchInput) els.searchInput.placeholder = t.searchPlaceholder;
    if (els.langBtn) els.langBtn.textContent = lang === "en" ? "中文" : "EN";
    const dateEl = document.getElementById("hero-date");
    if (dateEl) dateEl.textContent = lang === "zh" ? data.meta.dateZh : data.meta.dateEn;
  }

  function renderSidebar() {
    const t = data.copy[lang];
    if (els.catList) {
      const allBtn = `
        <button type="button" class="filter-item ${activeCat === "ALL" ? "is-active" : ""}" data-cat="ALL">
          <span>${t.sidebarAllCats}</span>
          <span class="filter-count">${data.meta.counts.problems}</span>
        </button>`;
      const catBtns = data.categories
        .map(
          (c) => `
        <button type="button" class="filter-item ${activeCat === c.code ? "is-active" : ""}" data-cat="${c.code}">
          <span class="filter-label-wrap"><span class="cat-code">${c.code}</span><span>${lang === "zh" ? c.zh : c.en}</span></span>
          <span class="filter-count">${c.count}</span>
        </button>`
        )
        .join("");
      els.catList.innerHTML = allBtn + catBtns;
      els.catList.querySelectorAll("[data-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeCat = btn.getAttribute("data-cat");
          renderAll();
        });
      });
    }

    if (els.govList) {
      const govItems = [
        { id: "all", label: t.filterAll, count: data.meta.counts.problems },
        { id: "needs_why", label: t.filterNeedsWhy, count: data.meta.counts.needsWhy },
        { id: "human", label: t.filterHuman, count: data.meta.counts.human },
        { id: "ai_assisted", label: t.filterAi, count: data.meta.counts.aiAssisted }
      ];
      els.govList.innerHTML = govItems
        .map(
          (g) => `
        <button type="button" class="filter-item ${activeGov === g.id ? "is-active" : ""}" data-gov="${g.id}">
          <span>${g.label}</span>
          <span class="filter-count">${g.count}</span>
        </button>`
        )
        .join("");
      els.govList.querySelectorAll("[data-gov]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeGov = btn.getAttribute("data-gov");
          renderAll();
        });
      });
    }
  }

  function renderFeed() {
    const t = data.copy[lang];
    const q = query.trim().toLowerCase();
    const filtered = data.problems.filter((p) => {
      if (activeCat !== "ALL" && p.category !== activeCat) return false;
      if (activeGov === "human" && p.author_type !== "human") return false;
      if (activeGov === "ai_assisted" && p.author_type === "human") return false;
      if (activeGov === "needs_why" && p.justification_status !== "needs_human_justification") return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.paper_section_id.toLowerCase().includes(q)
      );
    });

    if (els.resultCount) {
      els.resultCount.textContent = `${t.showingPrefix} ${filtered.length} ${t.showingOf}`;
    }

    if (els.feedList) {
      els.feedList.innerHTML = filtered
        .map((p) => {
          const isHuman = p.author_type === "human";
          const needsWhy = p.justification_status === "needs_human_justification";
          return `
          <article class="problem-item ${selectedId === p.id ? "is-selected" : ""}" data-id="${p.id}" tabindex="0" role="button">
            <div class="problem-meta-row">
              <div class="problem-codes">
                <span class="mono-id">${p.id}</span>
                <span class="meta-dot">·</span>
                <span class="mono-sec">§ ${p.paper_section_id}</span>
                <span class="meta-dot">·</span>
                <span class="meta-cat">${getCatLabel(p.category)}</span>
              </div>
              <div class="problem-tags">
                ${isHuman ? `<span class="badge badge-human">${t.tagHuman}</span>` : ""}
                ${needsWhy ? `<span class="badge badge-plum">${t.tagNeedsWhy}</span>` : ""}
                ${!isHuman && !needsWhy ? `<span class="badge badge-neutral">${t.tagAi}</span>` : ""}
              </div>
            </div>
            <h3 class="problem-title">${p.title}</h3>
            <p class="problem-desc">${p.description}</p>
            <div class="problem-foot">
              <span>${p.ref_count} ${t.refsLabel} · ${p.challenge_count} ${t.challengesLabel}</span>
              <span class="inspect-link">${t.inspectAction} →</span>
            </div>
          </article>`;
        })
        .join("");

      els.feedList.querySelectorAll(".problem-item").forEach((card) => {
        const open = () => {
          selectedId = card.getAttribute("data-id");
          renderFeed();
          openDrawer(selectedId);
        };
        card.addEventListener("click", open);
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        });
      });
    }
  }

  function openDrawer(id) {
    const p = data.problems.find((x) => x.id === id);
    if (!p || !els.drawer || !els.drawerBody) return;
    const t = data.copy[lang];
    const isHuman = p.author_type === "human";
    const needsWhy = p.justification_status === "needs_human_justification";

    els.drawerBody.innerHTML = `
      <div class="drawer-kicker">
        <span class="mono-id">${p.id}</span>
        <span class="meta-dot">·</span>
        <span>${getCatLabel(p.category)}</span>
      </div>
      <h2 class="drawer-title">${p.title}</h2>
      <p class="drawer-desc">${p.description}</p>
      <dl class="drawer-meta-grid">
        <div>
          <dt>${t.drawerSection}</dt>
          <dd class="mono-sec">§ ${p.paper_section_id}</dd>
        </div>
        <div>
          <dt>${t.drawerProvenance}</dt>
          <dd>${isHuman ? t.tagHuman : t.tagAi}</dd>
        </div>
        <div>
          <dt>${t.drawerJustification}</dt>
          <dd>${needsWhy ? t.drawerNeedsJust : t.drawerDocumented}</dd>
        </div>
        <div>
          <dt>${t.nav.sources} / ${t.nav.challenges}</dt>
          <dd>${p.ref_count} ${t.refsLabel} · ${p.challenge_count} ${t.challengesLabel}</dd>
        </div>
      </dl>
      <div class="drawer-actions">
        <button type="button" class="btn-pill-primary">${t.drawerProposeRev}</button>
        <button type="button" class="btn-pill-outline-dark">${t.drawerViewChallenges}</button>
      </div>
    `;
    els.drawer.classList.add("is-open");
    if (els.drawerBackdrop) els.drawerBackdrop.classList.add("is-open");
  }

  function closeDrawer() {
    selectedId = null;
    if (els.drawer) els.drawer.classList.remove("is-open");
    if (els.drawerBackdrop) els.drawerBackdrop.classList.remove("is-open");
    renderFeed();
  }

  function renderAll() {
    updateStaticCopy();
    renderSidebar();
    renderFeed();
  }

  if (els.langBtn) {
    els.langBtn.addEventListener("click", () => {
      lang = lang === "en" ? "zh" : "en";
      renderAll();
      if (selectedId) openDrawer(selectedId);
    });
  }
  if (els.searchInput) {
    els.searchInput.addEventListener("input", (e) => {
      query = e.target.value;
      renderFeed();
    });
  }
  if (els.drawerClose) els.drawerClose.addEventListener("click", closeDrawer);
  if (els.drawerBackdrop) els.drawerBackdrop.addEventListener("click", closeDrawer);
  if (els.mobileFilterBtn && els.sidebar) {
    els.mobileFilterBtn.addEventListener("click", () => {
      els.sidebar.classList.toggle("is-mobile-open");
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });

  renderAll();
};
