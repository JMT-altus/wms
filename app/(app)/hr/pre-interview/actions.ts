"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { hrCandidates, hrFiles, hrPolicies } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { newCandidateToken } from "@/lib/hr/candidate-token";
import { deleteHrFile } from "@/lib/hr/files";
import { sendHrEmail } from "@/lib/email/hr";
import { rateLimitOrError } from "@/lib/rate-limit";
import { getCandidate, candidateName } from "@/lib/hr/candidates/queries";
import { saveInterviewForm } from "@/lib/hr/candidates/save";
import {
  RECOMMENDATIONS, STAGES, readEvaluation, readManagement, stageFor, suggestion,
  type Evaluation, type Management,
} from "@/lib/hr/candidates/evaluation";

type Result = { ok: true } | { ok: false; error: string };
const Id = z.string().uuid();
const NOT_FOUND = { ok: false as const, error: "That candidate no longer exists." };
const BAD = { ok: false as const, error: "Check the details and try again." };

/** Every action starts here: who is asking, and are they going too fast. */
async function gate() {
  const me = await requireHrManager();
  return { me, limited: rateLimitOrError(me.id, "write") };
}
const refresh = () => revalidatePath("/hr/pre-interview", "layout");

const Person = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80).default(""),
  phone: z.string().trim().max(30).regex(/^[0-9+()\-\s]*$/).default(""),
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).default(""),
});

const digits = (s: string) => s.replace(/\D/g, "").slice(-10);

/** A person already on file under this phone number or email, so the two records stay one. */
async function findExisting(phone: string, email: string) {
  const d = digits(phone);
  if (d.length === 10) {
    const [byPhone] = await db.select().from(hrCandidates)
      .where(and(isNull(hrCandidates.deletedAt), sql`right(regexp_replace(coalesce(${hrCandidates.phone}, ''), '[^0-9]', '', 'g'), 10) = ${d}`)).limit(1);
    if (byPhone) return byPhone;
  }
  if (email) {
    const [byEmail] = await db.select().from(hrCandidates)
      .where(and(isNull(hrCandidates.deletedAt), sql`lower(${hrCandidates.email}) = ${email.toLowerCase()}`)).limit(1);
    if (byEmail) return byEmail;
  }
  return null;
}

export async function createCandidate(input: z.input<typeof Person>): Promise<{ ok: true; id: string; existed: boolean } | { ok: false; error: string }> {
  const { me, limited } = await gate();
  if (limited) return limited;
  const p = Person.safeParse(input);
  if (!p.success) return BAD;
  const d = p.data;
  const found = await findExisting(d.phone, d.email);
  if (found) return { ok: true, id: found.id, existed: true };
  const [row] = await db.insert(hrCandidates)
    .values({ firstName: d.firstName, lastName: d.lastName, phone: d.phone || null, email: d.email || null, createdById: me.id })
    .returning({ id: hrCandidates.id });
  refresh();
  return { ok: true, id: row!.id, existed: false };
}

export async function startBlankCandidate(): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { me, limited } = await gate();
  if (limited) return limited;
  const [blank] = await db.select({ id: hrCandidates.id }).from(hrCandidates)
    .where(and(eq(hrCandidates.createdById, me.id), eq(hrCandidates.firstName, ""), eq(hrCandidates.formProgress, 0), isNull(hrCandidates.deletedAt)))
    .limit(1);
  if (blank) return { ok: true, id: blank.id };
  const [row] = await db.insert(hrCandidates).values({ firstName: "", createdById: me.id }).returning({ id: hrCandidates.id });
  refresh();
  return { ok: true, id: row!.id };
}

async function siteOrigin() {
  const env = process.env.NEXT_PUBLIC_SITE_URL;
  if (env) return env.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  return `${h.get("x-forwarded-proto") ?? "https"}://${host}`;
}

/** Issue a fresh link (any earlier one stops working), email it, and hand it back to be copied. */
export async function shareInterviewLink(
  input: z.input<typeof Person>,
): Promise<{ ok: true; link: string; emailError: string | null } | { ok: false; error: string }> {
  const { me, limited } = await gate();
  if (limited) return limited;
  const p = Person.safeParse(input);
  if (!p.success || !p.data.email) return { ok: false, error: "A first name and a valid email address are needed." };
  const d = p.data;
  const found = await findExisting(d.phone, d.email);
  // A link opens the whole form. Never send one candidate's form to a different address because a phone matched.
  if (found) {
    const current = found;
    if (current?.email && current.email.toLowerCase() !== d.email.toLowerCase()) {
      return { ok: false, error: "A candidate with this phone number is already on file under a different email. Use that address, or check the number." };
    }
  }
  const { token, tokenHash, expiresAt } = newCandidateToken();
  const share = { shareTokenHash: tokenHash, shareTokenExpiresAt: expiresAt, email: d.email, updatedAt: new Date() };
  if (found) {
    await db.update(hrCandidates).set({ ...share, ...(d.phone ? { phone: d.phone } : {}) }).where(eq(hrCandidates.id, found.id));
  } else {
    await db.insert(hrCandidates).values({ ...share, firstName: d.firstName, lastName: d.lastName, phone: d.phone || null, createdById: me.id });
  }
  const link = `${await siteOrigin()}/interview/${token}`;
  const sent = await sendHrEmail({
    to: d.email,
    subject: "Your Candidate Interview Form — JMT Drive Solutions",
    text: `Hello ${d.firstName},\n\nPlease fill in your Candidate Interview Form using the link below. No login or password is needed, and you can come back to the same link to edit it, even after you submit.\n\n${link}\n\nThe link is personal to you; please do not forward it. It stays valid for 60 days.\n\nJMT Drive Solutions`,
  });
  refresh();
  return { ok: true, link, emailError: sent.ok ? null : sent.error };
}

export async function saveCandidateForm(id: string, values: Record<string, unknown>, submit: boolean): Promise<Result> {
  const { limited } = await gate();
  if (limited) return limited;
  const candidate = await getCandidate(id);
  if (!candidate) return NOT_FOUND;
  const res = await saveInterviewForm(candidate, values, submit === true);
  if (res.ok) refresh();
  return res;
}

export async function deleteCandidate(id: string): Promise<Result> {
  const { limited } = await gate();
  if (limited) return limited;
  if (!Id.safeParse(id).success) return BAD;
  await db.update(hrCandidates).set({ deletedAt: new Date(), shareTokenHash: null, shareTokenExpiresAt: null }).where(eq(hrCandidates.id, id));
  refresh();
  return { ok: true };
}

export async function setCandidateStage(id: string, stage: string): Promise<Result> {
  const { limited } = await gate();
  if (limited) return limited;
  const s = z.enum(STAGES).safeParse(stage);
  if (!s.success || !Id.safeParse(id).success) return BAD;
  await db.update(hrCandidates).set({ stage: s.data, updatedAt: new Date() }).where(and(eq(hrCandidates.id, id), isNull(hrCandidates.deletedAt)));
  refresh();
  return { ok: true };
}

/** Email the published firm policies to the chosen candidates. Addresses come from their records only. */
export async function sendPolicies(ids: string[]): Promise<{ ok: true; sent: number; skipped: number } | { ok: false; error: string }> {
  const { limited } = await gate();
  if (limited) return limited;
  const p = z.array(Id).min(1).max(50).safeParse(ids);
  if (!p.success) return { ok: false, error: "Pick between 1 and 50 candidates." };
  const policies = await db.select().from(hrPolicies)
    .where(and(eq(hrPolicies.status, "published"), eq(hrPolicies.category, "firm"))).orderBy(hrPolicies.title);
  if (!policies.length) return { ok: false, error: "No firm policy is published yet. Publish one under Policies first." };
  const people = await db.select().from(hrCandidates).where(and(inArray(hrCandidates.id, p.data), isNull(hrCandidates.deletedAt)));
  const body = policies.map((x) => [x.title.toUpperCase(), x.description, x.body].filter(Boolean).join("\n\n")).join("\n\n———\n\n");
  let sent = 0;
  let failure = "";
  for (const c of people) {
    if (!c.email) continue;
    const res = await sendHrEmail({
      to: c.email,
      subject: "Company policies — JMT Drive Solutions",
      text: `Hello ${candidateName(c)},\n\nPlease read the company policies below.\n\n${body}\n\nJMT Drive Solutions`,
    });
    if (res.ok) sent++;
    else failure = res.error;
  }
  if (!sent) return { ok: false, error: failure || "None of the selected candidates has an email address." };
  return { ok: true, sent, skipped: people.length - sent };
}

const key = z.string().max(80);
const long = z.string().max(5000);
const Draft = z.object({
  gates: z.record(key, z.enum(["yes", "no", "na"])),
  exceptions: long,
  notes: z.record(key, z.string().max(2000)),
  ratings: z.record(key, z.union([z.number().min(0).max(10).multipleOf(0.5), z.literal("cs")])),
  confidence: z.record(key, z.number().int().min(0).max(10)),
  tested: z.record(key, z.enum(["yes", "no"])),
  sales: z.enum(["", "yes", "no"]),
  interviewedBy: z.string().max(120),
  gut: z.number().min(0).max(10).nullable(),
  insights: z.record(z.string().max(40), long).and(z.object({ generatedAt: z.string().max(40) })).nullable(),
  narrative: z.record(z.string().max(40), long),
});

export async function saveEvaluation(id: string, draft: z.input<typeof Draft>): Promise<Result> {
  const { limited } = await gate();
  if (limited) return limited;
  const p = Draft.safeParse(draft);
  if (!p.success) return BAD;
  const candidate = await getCandidate(id);
  if (!candidate) return NOT_FOUND;
  const stored = readEvaluation(candidate.evaluation);
  const rated = Object.keys(p.data.ratings).length > 0 || Object.keys(p.data.gates).length > 0;
  const next: Evaluation = {
    ...stored,
    ...p.data,
    insights: p.data.insights as Evaluation["insights"],
    interviewedAt: stored.interviewedAt ?? (rated ? new Date().toISOString() : null),
  };
  await db.update(hrCandidates).set({ evaluation: next as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(hrCandidates.id, candidate.id));
  return { ok: true };
}

/** Choose the recommendation. Departing from the suggestion needs a reason, and every change is kept. */
export async function setRecommendation(
  id: string,
  choice: string,
  reason: string,
): Promise<{ ok: true; evaluation: Evaluation; stage: (typeof STAGES)[number] } | { ok: false; error: string }> {
  const { me, limited } = await gate();
  if (limited) return limited;
  const c = z.enum(RECOMMENDATIONS).safeParse(choice);
  const r = long.safeParse(reason);
  if (!c.success || !r.success) return BAD;
  const candidate = await getCandidate(id);
  if (!candidate) return NOT_FOUND;
  const stored = readEvaluation(candidate.evaluation);
  const suggested = suggestion(stored);
  const overriding = suggested !== null && c.data !== suggested;
  if (overriding && !r.data.trim()) return { ok: false, error: "Give a reason for overriding the suggestion." };
  const from = stored.recommendation ?? suggested;
  const next: Evaluation = {
    ...stored,
    recommendation: c.data,
    overrideReason: overriding ? r.data.trim() : "",
    history: from && from !== c.data
      ? [...stored.history, { from, to: c.data, at: new Date().toISOString(), by: me.name, reason: r.data.trim() }].slice(-50)
      : stored.history,
  };
  const stage = stageFor(c.data);
  await db.update(hrCandidates).set({ evaluation: next as unknown as Record<string, unknown>, stage, updatedAt: new Date() }).where(eq(hrCandidates.id, candidate.id));
  refresh();
  return { ok: true, evaluation: next, stage };
}

/** Fold a separately filled interview form into a record that has none. */
export async function linkInterviewForm(targetId: string, sourceId: string): Promise<Result> {
  const { limited } = await gate();
  if (limited) return limited;
  if (targetId === sourceId) return BAD;
  const [target, source] = await Promise.all([getCandidate(targetId), getCandidate(sourceId)]);
  if (!target || !source) return NOT_FOUND;
  if (target.formProgress > 0) return { ok: false, error: "This record already has an interview form." };
  if (Object.keys(source.evaluation).length || Object.keys(source.management).length) {
    return { ok: false, error: "That record has its own evaluation, so it cannot be merged." };
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(hrFiles).set({ ownerId: target.id }).where(and(eq(hrFiles.ownerKind, "candidate"), eq(hrFiles.ownerId, source.id)));
    await tx.update(hrCandidates).set({
      formData: source.formData, formProgress: source.formProgress, formStatus: source.formStatus,
      email: target.email ?? source.email, phone: target.phone ?? source.phone, position: source.position ?? target.position,
      shareTokenHash: null, shareTokenExpiresAt: null, updatedAt: now,
    }).where(eq(hrCandidates.id, target.id));
    await tx.update(hrCandidates).set({ deletedAt: now, shareTokenHash: null, shareTokenExpiresAt: null }).where(eq(hrCandidates.id, source.id));
  });
  refresh();
  return { ok: true };
}

const Mgmt = z.object({
  ratings: z.record(z.string().max(4), z.number().min(0).max(10).multipleOf(0.5)),
  recommendation: z.union([z.literal(""), z.enum(RECOMMENDATIONS)]),
  reason: long,
  notes: z.string().max(20_000),
});

export async function saveManagement(id: string, input: z.input<typeof Mgmt>): Promise<Result> {
  const { me, limited } = await gate();
  if (limited) return limited;
  const p = Mgmt.safeParse(input);
  if (!p.success) return BAD;
  const candidate = await getCandidate(id);
  if (!candidate) return NOT_FOUND;
  const before = readManagement(candidate.management);
  if (p.data.recommendation && p.data.recommendation !== readEvaluation(candidate.evaluation).recommendation && !p.data.reason.trim()) {
    return { ok: false, error: "Give a reason when management differs from the interviewer." };
  }
  const next: Management = { ...p.data, savedAt: new Date().toISOString(), savedBy: me.name };
  const changed = p.data.recommendation && p.data.recommendation !== before.recommendation;
  await db.update(hrCandidates).set({
    management: next as unknown as Record<string, unknown>,
    ...(changed && p.data.recommendation ? { stage: stageFor(p.data.recommendation) } : {}),
    updatedAt: new Date(),
  }).where(eq(hrCandidates.id, candidate.id));
  refresh();
  return { ok: true };
}

export async function deleteAssessmentFile(candidateId: string, fileId: string): Promise<Result> {
  const { limited } = await gate();
  if (limited) return limited;
  if (!Id.safeParse(candidateId).success || !Id.safeParse(fileId).success) return BAD;
  await deleteHrFile(fileId, "assessment", candidateId);
  refresh();
  return { ok: true };
}
