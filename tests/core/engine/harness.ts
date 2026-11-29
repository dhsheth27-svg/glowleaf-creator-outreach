import { decide } from "@/core/engine/decide";
import { newInvitation, type Action, type Decision, type EngineConfig, type EngineInvitation } from "@/core/engine/states";
import { evaluateTimers, markInviteSent } from "@/core/engine/timers";
import { renderCreatorEmail, type CreatorEmailSpec } from "@/core/email/templates";
import { extractAmounts } from "@/core/money/normalize";
import { merge } from "@/core/reply/merge";
import { preprocess } from "@/core/reply/preprocess";
import { rulesRead } from "@/core/reply/rules";
import type { ReplyInterpretation } from "@/core/reply/types";

export const MIN = 60_000;
export const T0 = Date.UTC(2026, 11, 1, 4, 30);

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  belowStandardPolicy: "accept_ask", gstPolicy: "clarify", postDeclineAcceptPolicy: "stay_declined",
  engagedSilenceStatus: "DECLINED", maxOutboundPerInvitation: 6, maxInfoAnswers: 2,
  reminderAfterMs: 20 * MIN, followupWaitMs: 25 * MIN, finalizeAfterReminderMs: 25 * MIN,
};

export type Sim = ReturnType<typeof setup>;

/** One invitation driven through the real rules pipeline: preprocess -> rules -> merge -> decide. */
export function setup(opts: { S?: number; M?: number; deliverables?: string; product?: string | null; config?: Partial<EngineConfig>; summarySent?: boolean } = {}) {
  const config = { ...DEFAULT_ENGINE_CONFIG, ...opts.config };
  const ctx = {
    inviteId: "INV-001", creatorName: "Riya Kapoor", niche: "Skincare", campaign: "Glow Serum Launch",
    product: opts.product ?? null, deliverables: opts.deliverables ?? "1 Reel and 2 Stories", postDeadline: "2026-12-15",
  };
  let now = T0;
  const hardDeadlineAt = T0 + 100 * MIN;
  let inv: EngineInvitation = newInvitation(opts.S ?? 10000, opts.M ?? 14000);
  inv = { ...inv, ...markInviteSent(inv, now) };
  const sent: CreatorEmailSpec[] = [{ kind: "INVITE", fee: inv.standardFee }];
  const managerEmails: Action[] = [];
  const allActions: Action[] = [];

  const apply = <T extends Decision>(d: T): T => {
    inv = { ...inv, ...d.patch };
    for (const a of d.actions) {
      allActions.push(a);
      if (a.type === "EMAIL_CREATOR") sent.push(a.spec);
      if (a.type === "EMAIL_MANAGER_ESCALATION") managerEmails.push(a);
    }
    return d;
  };

  const interpret = (text: string, extra: { headers?: Record<string, string>; subject?: string; from?: string } = {}): ReplyInterpretation => {
    const pre = preprocess(
      { from: extra.from ?? "riya.kapoor@example.com", subject: extra.subject ?? "[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch", text, html: null, headers: extra.headers ?? {}, attachments: [] },
      "[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch",
    );
    const rules = rulesRead(pre.stripped, { campaign: ctx.campaign, product: ctx.product, deliverables: ctx.deliverables, postDeadline: ctx.postDeadline });
    return merge({ rules, llm: null, amounts: extractAmounts(pre.stripped), isBounce: pre.isBounce, isAutoReply: pre.isAutoReply, empty: !pre.stripped, text: pre.stripped, threshold: 0.7 });
  };

  return {
    get inv() { return inv; },
    get now() { return now; },
    sent,
    managerEmails,
    allActions,
    interpret,
    reply(text: string, extra?: Parameters<typeof interpret>[1]) {
      return apply(decide(inv, interpret(text, extra), { now, config, summarySent: opts.summarySent ?? false }));
    },
    decideWith(r: ReplyInterpretation) {
      return apply(decide(inv, r, { now, config, summarySent: opts.summarySent ?? false }));
    },
    advance(ms: number) {
      now += ms;
      return apply(evaluateTimers(inv, now, config, hardDeadlineAt));
    },
    last: () => sent.at(-1)!,
    lastText: () => renderCreatorEmail(ctx, sent.at(-1)!).text,
    render: (spec: CreatorEmailSpec) => renderCreatorEmail(ctx, spec),
  };
}
