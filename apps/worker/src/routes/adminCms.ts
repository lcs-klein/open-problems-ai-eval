import { Hono } from 'hono';
import {
  checkPublicSafe,
  checkTerminology,
  type AdminChallengeUpsertInput,
  type AdminProblemUpsertInput,
  type AdminReferenceRecord,
  type AdminReferenceUpsertInput,
  type AdminSiteConfigResponse,
  type AdminSiteConfigSection,
  type CategoryCode,
  type OpenProblem,
  type OpenProblemZhOverride,
  type ProblemDetailedAnalysis,
  type PublicBundle,
  type ReproducePackage,
  type RubricDimension,
  type SpecificChallenge,
  type SpecificChallengeZhOverride,
  type TerminologyRule,
} from '@opae/core';
import type { AppEnv } from '../env';
import {
  buildAuditInsert,
  DEFAULT_CATEGORIES,
  DEFAULT_PROJECT,
  DEFAULT_TAXONOMY,
  loadTerminologyRules,
  mapAdminOpenProblem,
  mapChallenge,
  mapPublicOpenProblem,
  mapReference,
  normalizeSiteCopy,
  normalizeSiteSettings,
  parseJson,
  type OpenProblemRow,
  type ReferenceRow,
  type SpecificChallengeRow,
} from '../services/mappers';
import { buildXlsx, type XlsxCellValue } from '../services/xlsx';

export const adminCmsRoutes = new Hono<AppEnv>();

const VALID_CATEGORIES = new Set<CategoryCode>(['F', 'T', 'V', 'D', 'L', 'I', 'P']);
const VALID_ALIGNMENTS = new Set<OpenProblem['manuscript_alignment']>([
  'aligned',
  'restructured',
  'new_proposal',
]);

function cleanStringArray(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr.map((x) => String(x ?? '').trim()).filter(Boolean);
}

function cleanDetailedAnalysis(raw: unknown): ProblemDetailedAnalysis | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<ProblemDetailedAnalysis>;
  const problem_landscape = String(obj.problem_landscape ?? '').trim();
  const existing_attempts = String(obj.existing_attempts ?? '').trim();
  const outlook = String(obj.outlook ?? '').trim();
  if (!problem_landscape && !existing_attempts && !outlook) return undefined;
  return { problem_landscape, existing_attempts, outlook };
}

function cleanProblemZh(raw: unknown): OpenProblemZhOverride | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as OpenProblemZhOverride;
  const out: OpenProblemZhOverride = {};
  if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
  if (typeof obj.description === 'string' && obj.description.trim()) {
    out.description = obj.description.trim();
  }
  if (obj.detailed_analysis && typeof obj.detailed_analysis === 'object') {
    const da: Partial<ProblemDetailedAnalysis> = {};
    if (obj.detailed_analysis.problem_landscape?.trim()) {
      da.problem_landscape = obj.detailed_analysis.problem_landscape.trim();
    }
    if (obj.detailed_analysis.existing_attempts?.trim()) {
      da.existing_attempts = obj.detailed_analysis.existing_attempts.trim();
    }
    if (obj.detailed_analysis.outlook?.trim()) {
      da.outlook = obj.detailed_analysis.outlook.trim();
    }
    if (Object.keys(da).length > 0) out.detailed_analysis = da;
  }
  const rt = cleanStringArray(obj.research_targets);
  if (rt.length > 0) out.research_targets = rt;
  const st = cleanStringArray(obj.stakeholders);
  if (st.length > 0) out.stakeholders = st;
  return Object.keys(out).length > 0 ? out : undefined;
}

function cleanChallengeZh(raw: unknown): SpecificChallengeZhOverride | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as SpecificChallengeZhOverride;
  const out: SpecificChallengeZhOverride = {};
  if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
  if (typeof obj.first_milestone === 'string' && obj.first_milestone.trim()) {
    out.first_milestone = obj.first_milestone.trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function cleanReferenceZh(raw: unknown): { title?: string; type?: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as { title?: string; type?: string };
  const out: { title?: string; type?: string } = {};
  if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
  if (typeof obj.type === 'string' && obj.type.trim()) out.type = obj.type.trim();
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeEvidence(raw: unknown): NonNullable<SpecificChallenge['evidence']> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const ev: NonNullable<SpecificChallenge['evidence']>[number] = {};
      if (typeof item.source_id === 'string' && item.source_id.trim()) {
        ev.source_id = item.source_id.trim();
      }
      if (typeof item.source_question_id === 'string' && item.source_question_id.trim()) {
        ev.source_question_id = item.source_question_id.trim();
      }
      if (typeof item.location === 'string' && item.location.trim()) {
        ev.location = item.location.trim();
      }
      if (typeof item.quote === 'string' && item.quote.trim()) {
        ev.quote = item.quote.trim();
      }
      if (typeof item.url === 'string' && item.url.trim()) {
        ev.url = item.url.trim();
      }
      if (typeof item.formulation_type === 'string' && item.formulation_type.trim()) {
        ev.formulation_type = item.formulation_type.trim();
      }
      return ev;
    })
    .filter((ev) => Object.keys(ev).length > 0);
}

// ============================================================================
// 1. Open Problems Full-Field CMS
// ============================================================================

adminCmsRoutes.get('/problems', async (c) => {
  const res = await c.env.DB.prepare(
    `SELECT id, category, title, description, scores_json, paper_section_id,
            manuscript_alignment, status, lineage_json, provenance_json,
            governance_json, terminology_alerts_json, public_extra_json,
            sort_order, updated_at, updated_by
     FROM open_problems
     ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, sort_order ASC, id ASC`
  ).all();

  const problems = ((res.results || []) as unknown as OpenProblemRow[]).map(mapAdminOpenProblem);
  c.header('Cache-Control', 'no-store');
  return c.json({ problems });
});

adminCmsRoutes.put('/problems/reorder', async (c) => {
  const user = c.get('user')!;
  const body = (await c.req.json().catch(() => null)) as { ordered_ids?: string[] } | null;
  const orderedIds = cleanStringArray(body?.ordered_ids);
  if (orderedIds.length === 0) {
    return c.json({ error: 'ordered_ids array is required.' }, 400);
  }
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = orderedIds.map((id, idx) =>
    c.env.DB.prepare(
      'UPDATE open_problems SET sort_order = ?, updated_at = ?, updated_by = ? WHERE id = ?'
    ).bind(idx, now, user.id, id)
  );
  stmts.push(
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'problem.reorder',
      entityType: 'open_problem',
      entityId: 'BATCH',
      after: { ordered_ids: orderedIds },
      reason: `Reordered ${orderedIds.length} Open Problems`,
    })
  );
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, count: orderedIds.length });
});

adminCmsRoutes.post('/problems', async (c) => {
  const user = c.get('user')!;
  const body = (await c.req.json().catch(() => null)) as AdminProblemUpsertInput | null;
  if (!body || !body.title?.trim() || !body.description?.trim()) {
    return c.json({ error: 'title and description are required.' }, 400);
  }

  const category = (body.category || 'F') as CategoryCode;
  if (!VALID_CATEGORIES.has(category)) {
    return c.json({ error: 'Invalid category code. Must be one of F, T, V, D, L, I, P.' }, 400);
  }

  const id = (body.id || `H.${category}${Date.now().toString(36).slice(-3).toUpperCase()}`).trim();
  if (!/^[A-Za-z0-9._-]+$/.test(id)) {
    return c.json({ error: 'Problem ID may only contain letters, digits, ., _, -.' }, 400);
  }
  const dup = await c.env.DB.prepare('SELECT id FROM open_problems WHERE id = ?').bind(id).first();
  if (dup) return c.json({ error: `Open Problem ID "${id}" already exists.` }, 409);

  const detailedAnalysis = cleanDetailedAnalysis(body.detailed_analysis);
  const researchTargets = cleanStringArray(body.research_targets);
  const stakeholders = cleanStringArray(body.stakeholders);
  const referenceIds = cleanStringArray(body.reference_ids);
  const zhOverride = cleanProblemZh(body.i18n?.zh);
  const whyChanged = (body.why_changed || 'Created via Admin CMS.').trim();
  const whatChanged = (body.what_changed || `Added new Open Problem ${id}.`).trim();

  const enSafety = checkPublicSafe(
    {
      title: body.title,
      description: body.description,
      detailed_analysis: detailedAnalysis,
      research_targets: researchTargets,
      stakeholders,
      why_changed: whyChanged,
      what_changed: whatChanged,
    },
    { strictCjk: !body.allow_cjk }
  );
  if (!enSafety.passed) {
    return c.json({ error: enSafety.hardViolations[0], warnings: enSafety.hardViolations }, 400);
  }
  if (zhOverride) {
    const zhSafety = checkPublicSafe(zhOverride, { strictCjk: false });
    if (!zhSafety.passed) {
      return c.json({ error: zhSafety.hardViolations[0], warnings: zhSafety.hardViolations }, 400);
    }
  }

  const scores =
    Array.isArray(body.scores) && body.scores.length === 5
      ? body.scores.map((n) => Math.max(0, Math.min(4, Math.round(Number(n) || 0))))
      : [3, 3, 3, 3, 3];
  const paperSectionId = (body.paper_section_id ?? 'NEW_HUMAN_PROPOSAL').trim();
  const alignment =
    body.manuscript_alignment && VALID_ALIGNMENTS.has(body.manuscript_alignment)
      ? body.manuscript_alignment
      : 'new_proposal';
  const status: 'active' | 'retired' = body.status === 'retired' ? 'retired' : 'active';

  const rules = await loadTerminologyRules(c.env.DB);
  const alerts = checkTerminology(
    `${body.title} ${body.description} ${detailedAnalysis?.problem_landscape ?? ''} ${detailedAnalysis?.existing_attempts ?? ''} ${detailedAnalysis?.outlook ?? ''}`,
    rules
  );
  const now = new Date().toISOString();
  const sortRow = await c.env.DB.prepare(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM open_problems'
  ).first<{ next_order: number }>();
  const sortOrder =
    typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.round(body.sort_order)
      : Number(sortRow?.next_order ?? 0);

  const lineage = {
    type: body.lineage_type?.trim() || 'new',
    predecessors: cleanStringArray(body.predecessors),
    what_changed: whatChanged,
    why_changed: whyChanged,
    justification_status: 'documented' as const,
  };
  const provenance = {
    author_type: body.provenance?.author_type || 'human',
    proposer_name: (body.provenance?.proposer_name || user.display_name).trim(),
    known_ai_role: (body.provenance?.known_ai_role || 'None (human authored)').trim(),
  };
  const governance = {
    status: body.governance_status ?? 'moderator_approved',
    moderator_signoff: {
      moderator_name:
        body.moderator_name !== undefined ? body.moderator_name?.trim() || null : user.display_name,
      decision_date:
        body.decision_date !== undefined ? body.decision_date?.trim() || null : now.slice(0, 10),
      notes:
        body.moderator_notes !== undefined ? body.moderator_notes?.trim() || null : whyChanged,
    },
  };

  const pubExtra: Record<string, unknown> = {};
  if (detailedAnalysis) pubExtra.detailed_analysis = detailedAnalysis;
  if (researchTargets.length > 0) pubExtra.research_targets = researchTargets;
  if (stakeholders.length > 0) pubExtra.stakeholders = stakeholders;
  if (referenceIds.length > 0) pubExtra.reference_ids = referenceIds;
  if (zhOverride) pubExtra.i18n = { zh: zhOverride };

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO open_problems (
        id, category, title, description, scores_json, paper_section_id,
        manuscript_alignment, status, lineage_json, provenance_json,
        governance_json, terminology_alerts_json, public_extra_json,
        internal_extra_json, sort_order, updated_at, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?)`
    ).bind(
      id,
      category,
      body.title.trim(),
      body.description.trim(),
      JSON.stringify(scores),
      paperSectionId,
      alignment,
      status,
      JSON.stringify(lineage),
      JSON.stringify(provenance),
      JSON.stringify(governance),
      JSON.stringify(alerts),
      JSON.stringify(pubExtra),
      sortOrder,
      now,
      user.id
    ),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'problem.create',
      entityType: 'open_problem',
      entityId: id,
      after: { id, category, title: body.title.trim(), scores, status },
      reason: whyChanged,
    }),
  ]);

  return c.json({ ok: true, id, terminology_alerts: alerts }, 201);
});

adminCmsRoutes.put('/problems/:id', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as AdminProblemUpsertInput | null;
  if (!body) return c.json({ error: 'Invalid JSON request body.' }, 400);

  const existingRow = await c.env.DB.prepare('SELECT * FROM open_problems WHERE id = ?')
    .bind(id)
    .first<OpenProblemRow>();
  if (!existingRow) return c.json({ error: `Open Problem ${id} not found.` }, 404);

  const before = mapPublicOpenProblem(existingRow);
  const existingExtra = parseJson<Record<string, unknown>>(existingRow.public_extra_json, {});

  const title = (body.title ?? before.title).trim();
  const description = (body.description ?? before.description).trim();
  if (!title || !description) {
    return c.json({ error: 'title and description cannot be empty.' }, 400);
  }

  const category = (body.category ?? before.category) as CategoryCode;
  if (!VALID_CATEGORIES.has(category)) {
    return c.json({ error: 'Invalid category code. Must be one of F, T, V, D, L, I, P.' }, 400);
  }

  const scores =
    Array.isArray(body.scores) && body.scores.length === 5
      ? body.scores.map((n) => Math.max(0, Math.min(4, Math.round(Number(n) || 0))))
      : before.scores;
  const paperSectionId =
    body.paper_section_id !== undefined ? body.paper_section_id.trim() : before.paper_section_id;
  const alignment =
    body.manuscript_alignment && VALID_ALIGNMENTS.has(body.manuscript_alignment)
      ? body.manuscript_alignment
      : before.manuscript_alignment;
  const nextStatus: 'active' | 'retired' = body.status ?? existingRow.status;
  const sortOrder =
    typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.round(body.sort_order)
      : existingRow.sort_order;

  const nextExtra: Record<string, unknown> = { ...existingExtra };
  if (body.detailed_analysis !== undefined) {
    const cleaned = cleanDetailedAnalysis(body.detailed_analysis);
    if (cleaned) nextExtra.detailed_analysis = cleaned;
    else delete nextExtra.detailed_analysis;
  }
  if (body.research_targets !== undefined) {
    const rt = cleanStringArray(body.research_targets);
    if (rt.length > 0) nextExtra.research_targets = rt;
    else delete nextExtra.research_targets;
  }
  if (body.stakeholders !== undefined) {
    const st = cleanStringArray(body.stakeholders);
    if (st.length > 0) nextExtra.stakeholders = st;
    else delete nextExtra.stakeholders;
  }
  if (body.reference_ids !== undefined) {
    const refs = cleanStringArray(body.reference_ids);
    if (refs.length > 0) nextExtra.reference_ids = refs;
    else delete nextExtra.reference_ids;
  }
  if (body.i18n !== undefined) {
    const zh = cleanProblemZh(body.i18n?.zh);
    if (zh) nextExtra.i18n = { zh };
    else delete nextExtra.i18n;
  }

  const whyChanged = (body.why_changed || 'Updated via Admin CMS.').trim();
  const whatChanged = (
    body.what_changed ??
    before.lineage.what_changed ??
    `Edited ${id} via Admin CMS.`
  ).trim();

  const enSafetyPayload: Record<string, unknown> = {
    title,
    description,
    detailed_analysis: nextExtra.detailed_analysis,
    research_targets: nextExtra.research_targets,
    stakeholders: nextExtra.stakeholders,
    why_changed: whyChanged,
    what_changed: whatChanged,
  };
  const enSafety = checkPublicSafe(enSafetyPayload, { strictCjk: !body.allow_cjk });
  if (!enSafety.passed) {
    return c.json({ error: enSafety.hardViolations[0], warnings: enSafety.hardViolations }, 400);
  }
  if (nextExtra.i18n) {
    const zhSafety = checkPublicSafe(nextExtra.i18n, { strictCjk: false });
    if (!zhSafety.passed) {
      return c.json({ error: zhSafety.hardViolations[0], warnings: zhSafety.hardViolations }, 400);
    }
  }

  const da = nextExtra.detailed_analysis as ProblemDetailedAnalysis | undefined;
  const rules = await loadTerminologyRules(c.env.DB);
  const alerts = checkTerminology(
    `${title} ${description} ${da?.problem_landscape ?? ''} ${da?.existing_attempts ?? ''} ${da?.outlook ?? ''}`,
    rules
  );
  const now = new Date().toISOString();

  const nextLineage = {
    ...before.lineage,
    type: body.lineage_type !== undefined ? body.lineage_type.trim() || undefined : before.lineage.type,
    predecessors:
      body.predecessors !== undefined
        ? cleanStringArray(body.predecessors)
        : before.lineage.predecessors,
    what_changed: whatChanged,
    why_changed: body.why_changed?.trim() ? body.why_changed.trim() : before.lineage.why_changed,
    justification_status: 'documented' as const,
  };

  const nextProvenance = {
    author_type: body.provenance?.author_type ?? before.provenance.author_type,
    proposer_name:
      body.provenance?.proposer_name !== undefined
        ? body.provenance.proposer_name.trim()
        : before.provenance.proposer_name,
    known_ai_role:
      body.provenance?.known_ai_role !== undefined
        ? body.provenance.known_ai_role.trim()
        : before.provenance.known_ai_role,
  };

  const nextGov = {
    status: body.governance_status ?? before.governance.status,
    moderator_signoff: {
      moderator_name:
        body.moderator_name !== undefined
          ? body.moderator_name?.trim() || null
          : before.governance.moderator_signoff.moderator_name || user.display_name,
      decision_date:
        body.decision_date !== undefined
          ? body.decision_date?.trim() || null
          : now.slice(0, 10),
      notes:
        body.moderator_notes !== undefined
          ? body.moderator_notes?.trim() || null
          : body.why_changed?.trim() || before.governance.moderator_signoff.notes,
    },
  };

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE open_problems
       SET category = ?, title = ?, description = ?, scores_json = ?,
           paper_section_id = ?, manuscript_alignment = ?, status = ?,
           lineage_json = ?, provenance_json = ?, governance_json = ?,
           terminology_alerts_json = ?, public_extra_json = ?, sort_order = ?,
           updated_at = ?, updated_by = ?
       WHERE id = ?`
    ).bind(
      category,
      title,
      description,
      JSON.stringify(scores),
      paperSectionId,
      alignment,
      nextStatus,
      JSON.stringify(nextLineage),
      JSON.stringify(nextProvenance),
      JSON.stringify(nextGov),
      JSON.stringify(alerts),
      JSON.stringify(nextExtra),
      sortOrder,
      now,
      user.id,
      id
    ),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: nextStatus !== existingRow.status ? `problem.${nextStatus}` : 'problem.edit',
      entityType: 'open_problem',
      entityId: id,
      before: {
        title: before.title,
        category: before.category,
        scores: before.scores,
        status: existingRow.status,
        paper_section_id: before.paper_section_id,
      },
      after: {
        title,
        category,
        scores,
        status: nextStatus,
        paper_section_id: paperSectionId,
      },
      reason: whyChanged,
    }),
  ]);

  return c.json({ ok: true, id, terminology_alerts: alerts });
});

adminCmsRoutes.delete('/problems/:id', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM open_problems WHERE id = ?')
    .bind(id)
    .first<OpenProblemRow>();
  if (!existing) return c.json({ error: `Open Problem ${id} not found.` }, 404);

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM open_problems WHERE id = ?').bind(id),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'problem.delete',
      entityType: 'open_problem',
      entityId: id,
      before: mapAdminOpenProblem(existing),
      reason: 'Permanently deleted by admin',
    }),
  ]);
  return c.json({ ok: true, id });
});

// ============================================================================
// 2. Specific Challenges CRUD
// ============================================================================

adminCmsRoutes.get('/challenges', async (c) => {
  const res = await c.env.DB.prepare(
    `SELECT id, title, kind, problem_ids_json, status, tractability,
            first_milestone, owners_json, evidence_json, extra_json,
            is_active, sort_order, updated_at
     FROM specific_challenges
     ORDER BY CASE is_active WHEN 1 THEN 0 ELSE 1 END, sort_order ASC, id ASC`
  ).all();

  const challenges = ((res.results || []) as unknown as SpecificChallengeRow[]).map(mapChallenge);
  c.header('Cache-Control', 'no-store');
  return c.json({ challenges });
});

adminCmsRoutes.put('/challenges/reorder', async (c) => {
  const user = c.get('user')!;
  const body = (await c.req.json().catch(() => null)) as { ordered_ids?: string[] } | null;
  const orderedIds = cleanStringArray(body?.ordered_ids);
  if (orderedIds.length === 0) {
    return c.json({ error: 'ordered_ids array is required.' }, 400);
  }
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = orderedIds.map((id, idx) =>
    c.env.DB.prepare(
      'UPDATE specific_challenges SET sort_order = ?, updated_at = ?, updated_by = ? WHERE id = ?'
    ).bind(idx, now, user.id, id)
  );
  stmts.push(
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'challenge.reorder',
      entityType: 'specific_challenge',
      entityId: 'BATCH',
      after: { ordered_ids: orderedIds },
      reason: `Reordered ${orderedIds.length} Specific Challenges`,
    })
  );
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, count: orderedIds.length });
});

adminCmsRoutes.post('/challenges', async (c) => {
  const user = c.get('user')!;
  const body = (await c.req.json().catch(() => null)) as AdminChallengeUpsertInput | null;
  if (!body || !body.title?.trim()) {
    return c.json({ error: 'Challenge title is required.' }, 400);
  }

  const id = (body.id || `CH-${Date.now().toString(36).slice(-4).toUpperCase()}`).trim();
  if (!/^[A-Za-z0-9._-]+$/.test(id)) {
    return c.json({ error: 'Challenge ID may only contain letters, digits, ., _, -.' }, 400);
  }
  const dup = await c.env.DB.prepare('SELECT id FROM specific_challenges WHERE id = ?')
    .bind(id)
    .first();
  if (dup) return c.json({ error: `Challenge ID "${id}" already exists.` }, 409);

  const title = body.title.trim();
  const kind = (body.kind || 'Community Challenge').trim();
  const problemIds = cleanStringArray(body.problem_ids);
  const status = body.status?.trim() || null;
  const tractability = body.tractability?.trim() || null;
  const firstMilestone = body.first_milestone?.trim() || null;
  const owners = cleanStringArray(body.owners);
  const evidence = normalizeEvidence(body.evidence);
  const zh = cleanChallengeZh(body.i18n?.zh);
  const isActive = body.is_active === false ? 0 : 1;

  const enSafety = checkPublicSafe(
    { title, kind, status, tractability, first_milestone: firstMilestone, owners, evidence },
    { strictCjk: !body.allow_cjk }
  );
  if (!enSafety.passed) {
    return c.json({ error: enSafety.hardViolations[0], warnings: enSafety.hardViolations }, 400);
  }
  if (zh) {
    const zhSafety = checkPublicSafe(zh, { strictCjk: false });
    if (!zhSafety.passed) {
      return c.json({ error: zhSafety.hardViolations[0], warnings: zhSafety.hardViolations }, 400);
    }
  }

  const extra: Record<string, unknown> = {};
  if (zh) extra.i18n = { zh };

  const sortRow = await c.env.DB.prepare(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM specific_challenges'
  ).first<{ next_order: number }>();
  const sortOrder =
    typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.round(body.sort_order)
      : Number(sortRow?.next_order ?? 0);
  const now = new Date().toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO specific_challenges (
        id, title, kind, problem_ids_json, status, tractability, first_milestone,
        owners_json, evidence_json, extra_json, is_active, sort_order, updated_at, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      title,
      kind,
      JSON.stringify(problemIds),
      status,
      tractability,
      firstMilestone,
      JSON.stringify(owners),
      JSON.stringify(evidence),
      JSON.stringify(extra),
      isActive,
      sortOrder,
      now,
      user.id
    ),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'challenge.create',
      entityType: 'specific_challenge',
      entityId: id,
      after: { id, title, kind, problem_ids: problemIds, is_active: isActive === 1 },
      reason: body.reason?.trim() || 'Created challenge via Admin CMS',
    }),
  ]);

  return c.json({ ok: true, id }, 201);
});

adminCmsRoutes.put('/challenges/:id', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as AdminChallengeUpsertInput | null;
  if (!body) return c.json({ error: 'Invalid JSON request body.' }, 400);

  const existingRow = await c.env.DB.prepare('SELECT * FROM specific_challenges WHERE id = ?')
    .bind(id)
    .first<SpecificChallengeRow>();
  if (!existingRow) return c.json({ error: `Challenge ${id} not found.` }, 404);

  const before = mapChallenge(existingRow);
  const existingExtra = parseJson<Record<string, unknown>>(existingRow.extra_json, {});

  const title = (body.title ?? before.title).trim();
  if (!title) return c.json({ error: 'Challenge title cannot be empty.' }, 400);
  const kind = (body.kind ?? before.kind).trim() || before.kind;
  const problemIds =
    body.problem_ids !== undefined ? cleanStringArray(body.problem_ids) : before.problem_ids;
  const status = body.status !== undefined ? body.status?.trim() || null : existingRow.status;
  const tractability =
    body.tractability !== undefined ? body.tractability?.trim() || null : existingRow.tractability;
  const firstMilestone =
    body.first_milestone !== undefined
      ? body.first_milestone?.trim() || null
      : existingRow.first_milestone;
  const owners = body.owners !== undefined ? cleanStringArray(body.owners) : (before.owners ?? []);
  const evidence =
    body.evidence !== undefined ? normalizeEvidence(body.evidence) : (before.evidence ?? []);
  const isActive =
    body.is_active !== undefined ? (body.is_active ? 1 : 0) : existingRow.is_active;
  const sortOrder =
    typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.round(body.sort_order)
      : existingRow.sort_order;

  const nextExtra: Record<string, unknown> = { ...existingExtra };
  if (body.i18n !== undefined) {
    const zh = cleanChallengeZh(body.i18n?.zh);
    if (zh) nextExtra.i18n = { zh };
    else delete nextExtra.i18n;
  }

  const enSafety = checkPublicSafe(
    { title, kind, status, tractability, first_milestone: firstMilestone, owners, evidence },
    { strictCjk: !body.allow_cjk }
  );
  if (!enSafety.passed) {
    return c.json({ error: enSafety.hardViolations[0], warnings: enSafety.hardViolations }, 400);
  }
  if (nextExtra.i18n) {
    const zhSafety = checkPublicSafe(nextExtra.i18n, { strictCjk: false });
    if (!zhSafety.passed) {
      return c.json({ error: zhSafety.hardViolations[0], warnings: zhSafety.hardViolations }, 400);
    }
  }

  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE specific_challenges
       SET title = ?, kind = ?, problem_ids_json = ?, status = ?, tractability = ?,
           first_milestone = ?, owners_json = ?, evidence_json = ?, extra_json = ?,
           is_active = ?, sort_order = ?, updated_at = ?, updated_by = ?
       WHERE id = ?`
    ).bind(
      title,
      kind,
      JSON.stringify(problemIds),
      status,
      tractability,
      firstMilestone,
      JSON.stringify(owners),
      JSON.stringify(evidence),
      JSON.stringify(nextExtra),
      isActive,
      sortOrder,
      now,
      user.id,
      id
    ),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action:
        isActive !== existingRow.is_active
          ? isActive === 1
            ? 'challenge.restore'
            : 'challenge.retire'
          : 'challenge.edit',
      entityType: 'specific_challenge',
      entityId: id,
      before: { title: before.title, kind: before.kind, is_active: existingRow.is_active === 1 },
      after: { title, kind, problem_ids: problemIds, is_active: isActive === 1 },
      reason: body.reason?.trim() || 'Updated challenge via Admin CMS',
    }),
  ]);

  return c.json({ ok: true, id });
});

adminCmsRoutes.delete('/challenges/:id', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM specific_challenges WHERE id = ?')
    .bind(id)
    .first<SpecificChallengeRow>();
  if (!existing) return c.json({ error: `Challenge ${id} not found.` }, 404);

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM specific_challenges WHERE id = ?').bind(id),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'challenge.delete',
      entityType: 'specific_challenge',
      entityId: id,
      before: mapChallenge(existing),
      reason: 'Permanently deleted challenge by admin',
    }),
  ]);
  return c.json({ ok: true, id });
});

// ============================================================================
// 3. Literature Sources (public_references) CRUD
// ============================================================================

adminCmsRoutes.get('/references', async (c) => {
  const [refsRes, probsRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT id, title, url, type, table2, extraction_counts_json, extra_json, sort_order, updated_at
       FROM public_references
       ORDER BY sort_order ASC, id ASC`
    ),
    c.env.DB.prepare('SELECT id, public_extra_json FROM open_problems'),
  ]);

  const linkedMap: Record<string, string[]> = {};
  for (const row of (probsRes.results || []) as Array<{ id: string; public_extra_json: string }>) {
    const extra = parseJson<{ reference_ids?: string[] }>(row.public_extra_json, {});
    for (const rid of extra.reference_ids ?? []) {
      if (!linkedMap[rid]) linkedMap[rid] = [];
      linkedMap[rid].push(row.id);
    }
  }

  const references: AdminReferenceRecord[] = (
    (refsRes.results || []) as unknown as ReferenceRow[]
  ).map((r) => ({
    ...mapReference(r),
    linked_problem_ids: linkedMap[r.id] ?? [],
  }));

  c.header('Cache-Control', 'no-store');
  return c.json({ references });
});

adminCmsRoutes.put('/references/reorder', async (c) => {
  const user = c.get('user')!;
  const body = (await c.req.json().catch(() => null)) as { ordered_ids?: string[] } | null;
  const orderedIds = cleanStringArray(body?.ordered_ids);
  if (orderedIds.length === 0) {
    return c.json({ error: 'ordered_ids array is required.' }, 400);
  }
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = orderedIds.map((id, idx) =>
    c.env.DB.prepare('UPDATE public_references SET sort_order = ?, updated_at = ? WHERE id = ?').bind(
      idx,
      now,
      id
    )
  );
  stmts.push(
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'reference.reorder',
      entityType: 'public_reference',
      entityId: 'BATCH',
      after: { ordered_ids: orderedIds },
      reason: `Reordered ${orderedIds.length} Literature Sources`,
    })
  );
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, count: orderedIds.length });
});

adminCmsRoutes.post('/references', async (c) => {
  const user = c.get('user')!;
  const body = (await c.req.json().catch(() => null)) as AdminReferenceUpsertInput | null;
  if (!body || !body.title?.trim()) {
    return c.json({ error: 'Reference title is required.' }, 400);
  }

  const id = (body.id || `REF-${Date.now().toString(36).slice(-4).toUpperCase()}`).trim();
  if (!/^[A-Za-z0-9._-]+$/.test(id)) {
    return c.json({ error: 'Reference ID may only contain letters, digits, ., _, -.' }, 400);
  }
  const dup = await c.env.DB.prepare('SELECT id FROM public_references WHERE id = ?').bind(id).first();
  if (dup) return c.json({ error: `Reference ID "${id}" already exists.` }, 409);

  const title = body.title.trim();
  const url = body.url?.trim() || null;
  const type = body.type?.trim() || null;
  const table2 = body.table2 ? 1 : 0;
  const extractionCounts =
    body.extraction_counts && typeof body.extraction_counts === 'object'
      ? body.extraction_counts
      : {};
  const zh = cleanReferenceZh(body.i18n?.zh);

  const enSafety = checkPublicSafe({ title, url, type }, { strictCjk: !body.allow_cjk });
  if (!enSafety.passed) {
    return c.json({ error: enSafety.hardViolations[0], warnings: enSafety.hardViolations }, 400);
  }
  if (zh) {
    const zhSafety = checkPublicSafe(zh, { strictCjk: false });
    if (!zhSafety.passed) {
      return c.json({ error: zhSafety.hardViolations[0], warnings: zhSafety.hardViolations }, 400);
    }
  }

  const extra: Record<string, unknown> = {};
  if (zh) extra.i18n = { zh };

  const sortRow = await c.env.DB.prepare(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM public_references'
  ).first<{ next_order: number }>();
  const sortOrder =
    typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.round(body.sort_order)
      : Number(sortRow?.next_order ?? 0);
  const now = new Date().toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO public_references (
        id, title, url, type, table2, extraction_counts_json, extra_json, sort_order, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      title,
      url,
      type,
      table2,
      JSON.stringify(extractionCounts),
      JSON.stringify(extra),
      sortOrder,
      now
    ),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'reference.create',
      entityType: 'public_reference',
      entityId: id,
      after: { id, title, url, type, table2: table2 === 1 },
      reason: body.reason?.trim() || 'Created literature source via Admin CMS',
    }),
  ]);

  return c.json({ ok: true, id }, 201);
});

adminCmsRoutes.put('/references/:id', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as AdminReferenceUpsertInput | null;
  if (!body) return c.json({ error: 'Invalid JSON request body.' }, 400);

  const existingRow = await c.env.DB.prepare('SELECT * FROM public_references WHERE id = ?')
    .bind(id)
    .first<ReferenceRow>();
  if (!existingRow) return c.json({ error: `Reference ${id} not found.` }, 404);

  const before = mapReference(existingRow);
  const existingExtra = parseJson<Record<string, unknown>>(existingRow.extra_json, {});

  const title = (body.title ?? before.title).trim();
  if (!title) return c.json({ error: 'Reference title cannot be empty.' }, 400);
  const url = body.url !== undefined ? body.url?.trim() || null : existingRow.url;
  const type = body.type !== undefined ? body.type?.trim() || null : existingRow.type;
  const table2 = body.table2 !== undefined ? (body.table2 ? 1 : 0) : existingRow.table2;
  const extractionCounts =
    body.extraction_counts !== undefined
      ? body.extraction_counts
      : (before.extraction_counts ?? {});
  const sortOrder =
    typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.round(body.sort_order)
      : Number(existingRow.sort_order ?? 0);

  const nextExtra: Record<string, unknown> = { ...existingExtra };
  if (body.i18n !== undefined) {
    const zh = cleanReferenceZh(body.i18n?.zh);
    if (zh) nextExtra.i18n = { zh };
    else delete nextExtra.i18n;
  }

  const enSafety = checkPublicSafe({ title, url, type }, { strictCjk: !body.allow_cjk });
  if (!enSafety.passed) {
    return c.json({ error: enSafety.hardViolations[0], warnings: enSafety.hardViolations }, 400);
  }
  if (nextExtra.i18n) {
    const zhSafety = checkPublicSafe(nextExtra.i18n, { strictCjk: false });
    if (!zhSafety.passed) {
      return c.json({ error: zhSafety.hardViolations[0], warnings: zhSafety.hardViolations }, 400);
    }
  }

  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE public_references
       SET title = ?, url = ?, type = ?, table2 = ?, extraction_counts_json = ?,
           extra_json = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      title,
      url,
      type,
      table2,
      JSON.stringify(extractionCounts),
      JSON.stringify(nextExtra),
      sortOrder,
      now,
      id
    ),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'reference.edit',
      entityType: 'public_reference',
      entityId: id,
      before: { title: before.title, url: before.url, table2: before.table2 },
      after: { title, url, type, table2: table2 === 1 },
      reason: body.reason?.trim() || 'Updated literature source via Admin CMS',
    }),
  ]);

  return c.json({ ok: true, id });
});

adminCmsRoutes.delete('/references/:id', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const detach = c.req.query('detach') === 'true';

  const existing = await c.env.DB.prepare('SELECT * FROM public_references WHERE id = ?')
    .bind(id)
    .first<ReferenceRow>();
  if (!existing) return c.json({ error: `Reference ${id} not found.` }, 404);

  const probsRes = await c.env.DB.prepare('SELECT id, public_extra_json FROM open_problems').all<{
    id: string;
    public_extra_json: string;
  }>();
  const linkedProblems: Array<{ id: string; extra: Record<string, unknown> }> = [];
  for (const row of probsRes.results || []) {
    const extra = parseJson<Record<string, unknown>>(row.public_extra_json, {});
    const refs = Array.isArray(extra.reference_ids) ? (extra.reference_ids as string[]) : [];
    if (refs.includes(id)) {
      linkedProblems.push({ id: row.id, extra });
    }
  }

  if (linkedProblems.length > 0 && !detach) {
    return c.json(
      {
        error: `Reference ${id} is cited by ${linkedProblems.length} Open Problem(s): ${linkedProblems.map((p) => p.id).join(', ')}. Pass ?detach=true to unlink and delete.`,
        linked_problem_ids: linkedProblems.map((p) => p.id),
      },
      409
    );
  }

  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  if (detach && linkedProblems.length > 0) {
    for (const lp of linkedProblems) {
      const nextRefs = ((lp.extra.reference_ids as string[]) || []).filter((rid) => rid !== id);
      const nextExtra = { ...lp.extra };
      if (nextRefs.length > 0) nextExtra.reference_ids = nextRefs;
      else delete nextExtra.reference_ids;
      stmts.push(
        c.env.DB.prepare(
          'UPDATE open_problems SET public_extra_json = ?, updated_at = ?, updated_by = ? WHERE id = ?'
        ).bind(JSON.stringify(nextExtra), now, user.id, lp.id)
      );
    }
  }

  stmts.push(
    c.env.DB.prepare('DELETE FROM public_references WHERE id = ?').bind(id),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'reference.delete',
      entityType: 'public_reference',
      entityId: id,
      before: mapReference(existing),
      after: detach && linkedProblems.length > 0 ? { detached_from: linkedProblems.map((p) => p.id) } : null,
      reason: detach ? 'Deleted reference and detached links' : 'Deleted reference by admin',
    })
  );

  await c.env.DB.batch(stmts);
  return c.json({ ok: true, id, detached_problem_ids: linkedProblems.map((p) => p.id) });
});

// ============================================================================
// 4. Site Copy, Visibility Switches & Agenda Meta/Rules
// ============================================================================

const CONFIG_KEYS = [
  'site_settings',
  'site_copy',
  'project',
  'taxonomy',
  'categories',
  'rubric',
  'terminology_rules',
  'reproduce_packages',
] as const;

adminCmsRoutes.get('/site-config', async (c) => {
  const res = await c.env.DB.prepare(
    `SELECT key, value_json FROM agenda_meta WHERE key IN (${CONFIG_KEYS.map(() => '?').join(', ')})`
  )
    .bind(...CONFIG_KEYS)
    .all<{ key: string; value_json: string }>();

  const metaMap: Record<string, unknown> = {};
  for (const row of res.results || []) {
    metaMap[row.key] = parseJson(row.value_json, null);
  }

  const response: AdminSiteConfigResponse = {
    site_settings: normalizeSiteSettings(metaMap.site_settings),
    site_copy: normalizeSiteCopy(metaMap.site_copy),
    project: (metaMap.project as PublicBundle['project']) ?? DEFAULT_PROJECT,
    taxonomy: (metaMap.taxonomy as PublicBundle['taxonomy']) ?? DEFAULT_TAXONOMY,
    categories: (metaMap.categories as PublicBundle['categories']) ?? DEFAULT_CATEGORIES,
    rubric: Array.isArray(metaMap.rubric) ? (metaMap.rubric as RubricDimension[]) : [],
    terminology_rules: Array.isArray(metaMap.terminology_rules)
      ? (metaMap.terminology_rules as TerminologyRule[])
      : [],
    reproduce_packages: Array.isArray(metaMap.reproduce_packages)
      ? (metaMap.reproduce_packages as ReproducePackage[])
      : [],
  };

  c.header('Cache-Control', 'no-store');
  return c.json(response);
});

const EDITABLE_SECTIONS = new Set<AdminSiteConfigSection>([
  'site_settings',
  'site_copy',
  'project',
  'taxonomy',
  'rubric',
  'terminology_rules',
  'reproduce_packages',
]);

adminCmsRoutes.put('/site-config/:section', async (c) => {
  const user = c.get('user')!;
  const section = c.req.param('section') as AdminSiteConfigSection;
  if (!EDITABLE_SECTIONS.has(section)) {
    return c.json({ error: `Unsupported site config section: ${section}` }, 400);
  }

  const body = (await c.req.json().catch(() => null)) as {
    value?: unknown;
    reason?: string;
    recompute_alerts?: boolean;
  } | null;
  if (!body || body.value === undefined) {
    return c.json({ error: 'Request body must include value.' }, 400);
  }

  const safety = checkPublicSafe(body.value, { strictCjk: false });
  if (!safety.passed) {
    return c.json({ error: safety.hardViolations[0], warnings: safety.hardViolations }, 400);
  }

  let normalizedValue: unknown = body.value;
  if (section === 'site_settings') {
    normalizedValue = normalizeSiteSettings(body.value);
  } else if (section === 'site_copy') {
    normalizedValue = normalizeSiteCopy(body.value);
  } else if (section === 'rubric' || section === 'terminology_rules' || section === 'reproduce_packages') {
    if (!Array.isArray(body.value)) {
      return c.json({ error: `${section} must be an array.` }, 400);
    }
  } else if (!body.value || typeof body.value !== 'object') {
    return c.json({ error: `${section} must be an object.` }, 400);
  }

  const existingRow = await c.env.DB.prepare('SELECT value_json FROM agenda_meta WHERE key = ?')
    .bind(section)
    .first<{ value_json: string }>();
  const beforeVal = existingRow ? parseJson(existingRow.value_json, null) : null;
  const now = new Date().toISOString();

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      'INSERT OR REPLACE INTO agenda_meta (key, value_json, updated_at) VALUES (?, ?, ?)'
    ).bind(section, JSON.stringify(normalizedValue), now),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: `site_config.${section}`,
      entityType: 'agenda_meta',
      entityId: section,
      before: beforeVal,
      after: normalizedValue,
      reason: body.reason?.trim() || `Updated ${section} via Admin CMS`,
    }),
  ];

  let recomputedCount = 0;
  if (section === 'terminology_rules' && body.recompute_alerts !== false) {
    const rules = normalizedValue as TerminologyRule[];
    const probs = await c.env.DB.prepare(
      'SELECT id, title, description, public_extra_json FROM open_problems'
    ).all<{ id: string; title: string; description: string; public_extra_json: string }>();
    for (const p of probs.results || []) {
      const extra = parseJson<{ detailed_analysis?: ProblemDetailedAnalysis }>(
        p.public_extra_json,
        {}
      );
      const da = extra.detailed_analysis;
      const alerts = checkTerminology(
        `${p.title} ${p.description} ${da?.problem_landscape ?? ''} ${da?.existing_attempts ?? ''} ${da?.outlook ?? ''}`,
        rules
      );
      stmts.push(
        c.env.DB.prepare(
          'UPDATE open_problems SET terminology_alerts_json = ?, updated_at = ? WHERE id = ?'
        ).bind(JSON.stringify(alerts), now, p.id)
      );
      recomputedCount++;
    }
  }

  await c.env.DB.batch(stmts);
  return c.json({ ok: true, section, value: normalizedValue, recomputed_problems: recomputedCount });
});

// ============================================================================
// 5. Full Public Bundle JSON Export (Backup / Offline Sync)
// ============================================================================

adminCmsRoutes.get('/export-bundle', async (c) => {
  const actor = c.get('user')!;
  const db = c.env.DB;
  const [metaRes, probsRes, chalsRes, refsRes, relsRes] = await db.batch([
    db.prepare('SELECT key, value_json FROM agenda_meta'),
    db.prepare(
      `SELECT id, category, title, description, scores_json, paper_section_id,
              manuscript_alignment, status, lineage_json, provenance_json,
              governance_json, terminology_alerts_json, public_extra_json,
              sort_order, updated_at, updated_by
       FROM open_problems WHERE status = 'active' ORDER BY sort_order ASC, id ASC`
    ),
    db.prepare(
      `SELECT id, title, kind, problem_ids_json, status, tractability,
              first_milestone, owners_json, evidence_json, extra_json,
              is_active, sort_order, updated_at
       FROM specific_challenges WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
    ),
    db.prepare(
      `SELECT id, title, url, type, table2, extraction_counts_json, extra_json, sort_order, updated_at
       FROM public_references ORDER BY sort_order ASC, id ASC`
    ),
    db.prepare(
      `SELECT id, title, kind, summary, problem_ids_json, is_current, published_by_name, published_at
       FROM agenda_releases ORDER BY published_at DESC`
    ),
  ]);

  const metaMap: Record<string, unknown> = {};
  for (const row of (metaRes.results || []) as Array<{ key: string; value_json: string }>) {
    metaMap[row.key] = parseJson(row.value_json, null);
  }

  const bundle: PublicBundle = {
    schema_version: Number(metaMap.schema_version ?? 2),
    taxonomy: (metaMap.taxonomy as PublicBundle['taxonomy']) ?? DEFAULT_TAXONOMY,
    project: (metaMap.project as PublicBundle['project']) ?? DEFAULT_PROJECT,
    site_settings: normalizeSiteSettings(metaMap.site_settings),
    site_copy: normalizeSiteCopy(metaMap.site_copy),
    categories: (metaMap.categories as PublicBundle['categories']) ?? DEFAULT_CATEGORIES,
    rubric: (metaMap.rubric as PublicBundle['rubric']) ?? [],
    terminology_rules: (metaMap.terminology_rules as PublicBundle['terminology_rules']) ?? [],
    open_problems: ((probsRes.results || []) as unknown as OpenProblemRow[]).map(mapPublicOpenProblem),
    specific_challenges: ((chalsRes.results || []) as unknown as SpecificChallengeRow[]).map(
      mapChallenge
    ),
    references: ((refsRes.results || []) as unknown as ReferenceRow[]).map(mapReference),
    source_audit: (metaMap.source_audit as Record<string, unknown>) ?? {},
    participation: {
      current_version:
        typeof metaMap.current_version === 'string'
          ? metaMap.current_version
          : 'screening-2026-11-11-v1',
      proposals: [],
      reviews: [],
      decisions: [],
      challenges: [],
      releases: (relsRes.results || []) as unknown as Array<Record<string, unknown>>,
      challenge_updates: [],
    },
    version_snapshots: {},
    generation_method: (metaMap.generation_method as Record<string, unknown>) ?? {},
    provenance_audit: (metaMap.provenance_audit as Record<string, unknown>) ?? {},
    editorial_audit: (metaMap.editorial_audit as Record<string, unknown>) ?? {},
    screening_alternatives: (metaMap.screening_alternatives as Record<string, unknown>) ?? {},
    screening_frontier: (metaMap.screening_frontier as PublicBundle['screening_frontier']) ?? [],
    manuscript_review: (metaMap.manuscript_review as Record<string, unknown>) ?? {},
    generation_upstream: (metaMap.generation_upstream as Record<string, unknown>) ?? {},
    openness_review: (metaMap.openness_review as Record<string, unknown>) ?? {},
    reproduce_packages: (metaMap.reproduce_packages as PublicBundle['reproduce_packages']) ?? [],
  };

  await db.batch([
    buildAuditInsert(db, {
      actor,
      action: 'bundle.export',
      entityType: 'public_bundle',
      entityId: 'LIVE',
      after: {
        open_problems: bundle.open_problems.length,
        specific_challenges: bundle.specific_challenges.length,
        references: bundle.references.length,
      },
      reason: 'Admin exported live public bundle JSON backup',
    }),
  ]);

  const dateStamp = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(bundle, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="opae-public-bundle-${dateStamp}.json"`,
      'Cache-Control': 'no-store',
    },
  });
});

// ============================================================================
// 6. Live Public Data Excel (.xlsx) Export
// ============================================================================

type ExcelExportEntity = 'problems' | 'challenges' | 'sources';

const VALID_EXCEL_ENTITIES = new Set<ExcelExportEntity>(['problems', 'challenges', 'sources']);

function formatChallengeEvidence(evidence: SpecificChallenge['evidence']): string {
  if (!Array.isArray(evidence) || evidence.length === 0) return '';
  return evidence
    .map((ev) => {
      const parts: string[] = [];
      if (ev.source_id?.trim()) parts.push(`[${ev.source_id.trim()}]`);
      if (ev.location?.trim()) parts.push(`(${ev.location.trim()})`);
      if (ev.quote?.trim()) parts.push(`"${ev.quote.trim()}"`);
      if (ev.url?.trim()) parts.push(ev.url.trim());
      return parts.join(' ');
    })
    .filter(Boolean)
    .join('\n');
}

function formatExtractionCounts(counts: Record<string, number> | undefined): string {
  if (!counts || typeof counts !== 'object') return '';
  return Object.entries(counts)
    .map(([key, value]) => `${key}: ${value}`)
    .join('; ');
}

adminCmsRoutes.get('/export-excel', async (c) => {
  const actor = c.get('user')!;
  const rawEntity = (c.req.query('entity') ?? '').trim();
  if (!VALID_EXCEL_ENTITIES.has(rawEntity as ExcelExportEntity)) {
    return c.json(
      { error: 'Invalid entity query parameter. Must be one of: problems, challenges, sources.' },
      400
    );
  }

  const entity = rawEntity as ExcelExportEntity;
  const db = c.env.DB;
  const dateStamp = new Date().toISOString().slice(0, 10);

  let sheetName: string;
  let filename: string;
  let headers: string[];
  let rows: XlsxCellValue[][];

  if (entity === 'problems') {
    const [probsRes, catMetaRes] = await db.batch([
      db.prepare(
        `SELECT id, category, title, description, scores_json, paper_section_id,
                manuscript_alignment, status, lineage_json, provenance_json,
                governance_json, terminology_alerts_json, public_extra_json,
                sort_order, updated_at, updated_by
         FROM open_problems
         WHERE status = 'active'
         ORDER BY sort_order ASC, id ASC`
      ),
      db.prepare("SELECT value_json FROM agenda_meta WHERE key = 'categories'"),
    ]);

    const catRow = ((catMetaRes.results || []) as Array<{ value_json: string }>)[0];
    const parsedCats = catRow
      ? parseJson<Partial<PublicBundle['categories']> | null>(catRow.value_json, null)
      : null;
    const categories: PublicBundle['categories'] = {
      ...DEFAULT_CATEGORIES,
      ...(parsedCats && typeof parsedCats === 'object' ? parsedCats : {}),
    };

    const problems = ((probsRes.results || []) as unknown as OpenProblemRow[]).map(
      mapAdminOpenProblem
    );

    sheetName = 'Open Problems';
    filename = `opae-open-problems-${dateStamp}.xlsx`;
    headers = [
      'ID',
      'Category',
      'Paper Section',
      'Title',
      'Description',
      'Problem Landscape',
      'Existing Attempts',
      'Outlook',
      'Alignment',
      'Scores',
      'Research Targets',
      'Stakeholders',
      'Reference IDs',
      'Updated At',
    ];
    rows = problems.map((p) => {
      const catLabel = categories[p.category];
      const categoryDisplay = catLabel ? `${p.category}: ${catLabel}` : p.category;
      return [
        p.id,
        categoryDisplay,
        p.paper_section_id ?? '',
        p.title,
        p.description,
        p.detailed_analysis?.problem_landscape ?? '',
        p.detailed_analysis?.existing_attempts ?? '',
        p.detailed_analysis?.outlook ?? '',
        p.manuscript_alignment ?? '',
        Array.isArray(p.scores) ? p.scores.join(', ') : '',
        (p.research_targets ?? []).join('\n'),
        (p.stakeholders ?? []).join(', '),
        (p.reference_ids ?? []).join(', '),
        p.updated_at ?? '',
      ];
    });
  } else if (entity === 'challenges') {
    const chalsRes = await db
      .prepare(
        `SELECT id, title, kind, problem_ids_json, status, tractability,
                first_milestone, owners_json, evidence_json, extra_json,
                is_active, sort_order, updated_at
         FROM specific_challenges
         WHERE is_active = 1
         ORDER BY sort_order ASC, id ASC`
      )
      .all();

    const challenges = ((chalsRes.results || []) as unknown as SpecificChallengeRow[]).map(
      mapChallenge
    );

    sheetName = 'Challenges';
    filename = `opae-challenges-${dateStamp}.xlsx`;
    headers = [
      'ID',
      'Title',
      'Kind',
      'Open Problem IDs',
      'Status',
      'Tractability',
      'First Milestone',
      'Owners',
      'Evidence',
      'Updated At',
    ];
    rows = challenges.map((ch) => [
      ch.id,
      ch.title,
      ch.kind,
      (ch.problem_ids ?? []).join(', '),
      ch.status ?? '',
      ch.tractability ?? '',
      ch.first_milestone ?? '',
      (ch.owners ?? []).join(', '),
      formatChallengeEvidence(ch.evidence),
      ch.updated_at ?? '',
    ]);
  } else {
    const [refsRes, probsRes] = await db.batch([
      db.prepare(
        `SELECT id, title, url, type, table2, extraction_counts_json, extra_json, sort_order, updated_at
         FROM public_references
         ORDER BY sort_order ASC, id ASC`
      ),
      db.prepare(
        `SELECT id, public_extra_json
         FROM open_problems
         WHERE status = 'active'
         ORDER BY sort_order ASC, id ASC`
      ),
    ]);

    const linkedMap: Record<string, string[]> = {};
    for (const row of (probsRes.results || []) as Array<{ id: string; public_extra_json: string }>) {
      const extra = parseJson<{ reference_ids?: string[] }>(row.public_extra_json, {});
      for (const rid of extra.reference_ids ?? []) {
        if (!linkedMap[rid]) linkedMap[rid] = [];
        if (!linkedMap[rid].includes(row.id)) {
          linkedMap[rid].push(row.id);
        }
      }
    }

    const references = ((refsRes.results || []) as unknown as ReferenceRow[]).map(mapReference);

    sheetName = 'Sources';
    filename = `opae-sources-${dateStamp}.xlsx`;
    headers = [
      'ID',
      'Title',
      'Type',
      'URL',
      'Table 2',
      'Linked Problems',
      'Extraction Counts',
      'Updated At',
    ];
    rows = references.map((ref) => [
      ref.id,
      ref.title,
      ref.type ?? '',
      ref.url ?? '',
      ref.table2 ? 'Yes' : 'No',
      (linkedMap[ref.id] ?? []).join(', '),
      formatExtractionCounts(ref.extraction_counts),
      ref.updated_at ?? '',
    ]);
  }

  const xlsxBytes = buildXlsx({ sheetName, headers, rows });

  await db.batch([
    buildAuditInsert(db, {
      actor,
      action: 'excel.export',
      entityType: entity,
      entityId: 'LIVE',
      after: { entity, row_count: rows.length },
      reason: `Admin exported live ${entity} to Excel (.xlsx)`,
    }),
  ]);

  return new Response(xlsxBytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
});
