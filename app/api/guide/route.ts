import { staffDenied } from "@/src/lib/access/session";
import { checkActualDate, schedule } from "@/src/lib/guide/dates";
import { sameOrigin } from "@/src/lib/security/origin";
import { loadManualSnapshot } from "@/src/lib/manuals/server";
import { getManualRepository } from "@/src/lib/notion";
import { manualIndex } from "@/src/lib/notion/initial-manual";
import { guideService } from "@/src/lib/guide/config";
import { BadInput, cleanText, Expired, Unavailable } from "@/src/lib/guide/records";
import { nonce, RateLimited, NotAttempted } from "@/src/lib/guide/service";
import { ask, answerSearch } from "@/src/lib/guide/ai";
import { buildPlan, practiceSafety, focusOptions, situationOptions, directFeedback, directRecords, eligibleIdeas, feedback, propose, replaceExercise, savedPlans, settings, validPlan, type Plan } from "@/src/lib/guide/menu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function manual() {
  const data = await loadManualSnapshot();
  if (!data.ok || data.data.source === "stale") throw new Unavailable();
  return data.data.snapshot;
}

function variantFor(input: Record<string, unknown>) {
  const variant = input.variant === undefined ? 0 : input.variant;
  if (typeof variant !== "number" || !Number.isSafeInteger(variant) || variant < 0 || variant > 10000) throw new BadInput();
  return variant;
}

async function preview(input: Record<string, unknown>) {
  const fields = ["action", "course", "date", "month", "people", "minutes", "count", "focus", "variant"];
  if (Object.keys(input).some(key => !fields.includes(key))) throw new BadInput();
  const options = settings(input);
  const variant = variantFor(input);
  if (!options.date || schedule(options.date, options.count, "").error) throw new BadInput();
  const supported = [...focusOptions[options.course], ...situationOptions[options.course]];
  if (options.focus && !supported.includes(options.focus)) throw new BadInput();

  const data = await loadManualSnapshot();
  if (!data.ok) throw new Unavailable();
  const { snapshot, source } = data.data;
  // During startup only use authorized titles and links. If the selected
  // articles changed, rebuild without body text and check the replacement links.
  const makePlan = (linksOnly: boolean) => buildPlan(options, linksOnly ? manualIndex(snapshot) : snapshot,
    undefined, undefined, variant);
  const verify = async (plan: Plan) => {
    const links = new Set(plan.rounds.flat().map(item => item.href).filter(Boolean));
    const pages = snapshot.pages.filter(page => links.has("/manual/" + encodeURIComponent(page.slug)));
    if (pages.length !== links.size) throw new Unavailable();
    return getManualRepository().checkAccess(pages, snapshot, true).catch(() => {
      throw new Unavailable("指導記事を確認できません。ホームで「更新を確認」を押して、もう一度お試しください。");
    });
  };
  let linksOnly = source === "stale";
  let plan = makePlan(linksOnly);
  const unchanged = await verify(plan);
  if (!unchanged && plan.rounds.flat().some(item => practiceSafety(item.name))) {
    throw new Unavailable("安全上の注意を確認できません。ホームで「更新を確認」を押してください。");
  }
  if (!unchanged && !linksOnly) {
    linksOnly = true;
    plan = makePlan(true);
    await verify(plan);
  }
  // A body-free index can retain verified block IDs. Only a changed source
  // invalidates these IDs, including when the fallback plan was rebuilt.
  if (!unchanged) for (const exercise of plan.rounds.flat()) delete exercise.practiceAnchor;
  return { plan, linksOnly };
}

async function handle(input: Record<string, unknown>) {
  if (input.action === "preview") return preview(input);
  const service = guideService();
  if (input.action === "save-reflection" || input.action === "save-direct-reflection") {
    if (!Array.isArray(input.notes) || input.notes.length !== 2) throw new BadInput();
    cleanText(input.notes[0], 600);
  }
  const checkIdeas = async (plan: Plan) => {
    const links = plan.rounds.flat().filter(item => item.idea);
    if (!links.length) return;
    const current = await service.posts("");
    if (links.some(item => !current.some(row => row.id === item.idea))) {
      throw new Unavailable("この練習例は公開を終了しました。");
    }
  };
  const plans = async () => savedPlans(await service.store.list("class"));
  const signed = (plan: Plan) => ({ plan, signature: service.signPlan(plan) });
  const approved = () => {
    if (!input.plan || input.signature !== service.signPlan(input.plan)) throw new BadInput();
    const plan = validPlan(input.plan as Plan);
    if (!plan.dates) throw new BadInput();
    return plan;
  };
  switch (input.action) {
    case "posts":
      return { posts: await service.posts(input.browser ? nonce(input.browser) : "") };
    case "post":
      return service.post(input);
    case "cancel":
      await service.cancel(input);
      return { ok: true };
    case "react":
      await service.react(input.id, nonce(input.browser));
      return { ok: true };
    case "search": {
      const snapshot = await manual();
      return { answers: await answerSearch(service, snapshot, cleanText(input.query, 120), ask,
        ids => getManualRepository().verifyPages(snapshot, ids)) };
    }
    case "plans": {
      const rows = await service.store.list("class");
      const records = savedPlans(rows);
      const withIdeas = records.some(({ plan }) => plan.rounds.flat().some(item => item.idea));
      const available = withIdeas ? await service.posts("") : [];
      for (const { plan } of records) {
        for (const item of plan.rounds.flat()) {
          if (item.idea && !available.some(row => row.id === item.idea)) {
            delete item.idea;
            delete item.note;
          }
        }
      }
      return { plans: records, direct: directRecords(rows) };
    }
    case "draft": {
      const options = settings(input);
      const variant = variantFor(input);
      if (!options.date || schedule(options.date, options.count, options.group).error) throw new BadInput();
      const snapshot = await manual();
      const idea = input.idea ? eligibleIdeas(await service.posts(""), Date.now()).find(item => item.id === input.idea) : undefined;
      if (input.idea && !idea) throw new Unavailable("この練習例は利用できません。公開後60秒以上経った例をお選びください。");
      const draft = signed(buildPlan(options, snapshot, undefined, idea, variant));
      if (!options.group) return { draft };
      try {
        const rows = await service.store.list("class");
        const proposal = await propose(options, savedPlans(rows), ask, directRecords(rows));
        return { draft, proposal, adjusted: proposal ? signed(buildPlan(options, snapshot, proposal, idea, variant)) : undefined };
      } catch {
        return { draft, trendError: true };
      }
    }
    case "replace": {
      const plan = approved();
      const updated = await replaceExercise(plan, Number(input.round), Number(input.index), cleanText(input.condition, 16),
        await manual(), await service.posts(""), ask);
      await checkIdeas(updated);
      return signed(updated);
    }
    case "adopt": {
      await checkIdeas(approved());
      return { ok: true };
    }
    case "save": {
      const plan = approved();
      if (!plan.group) throw new BadInput();
      await checkIdeas(plan);
      const id = await service.saveClass(input.key, "案", plan.course + "/" + plan.group + "/" + plan.month, "", JSON.stringify(plan), input.retry === true);
      return { id };
    }
    case "save-direct-reflection": {
      const value = directFeedback(input);
      checkActualDate(value.date);
      if (value.status !== undefined) throw new BadInput();
      return service.saveReflection(nonce(input.key), { value }, input.retry === true, input.retryPublication === true);
    }
    case "save-reflection": {
      const id = cleanText(input.id, 64);
      let records;
      try {
        records = await plans();
      } catch (error) {
        if (input.retry !== true) throw new NotAttempted();
        throw error;
      }
      const record = records.find(item => item.id === id);
      if (!record || input.course !== record.plan.course || input.group !== record.plan.group || input.month !== record.plan.month) throw new BadInput();
      const value = feedback(input, record.plan);
      checkActualDate(value.date);
      if (value.status !== undefined) throw new BadInput();
      return service.saveReflection(nonce(input.key), { planId: id, plan: record.plan, value }, input.retry === true, input.retryPublication === true);
    }
    default:
      throw new BadInput();
  }
}

export async function POST(request: Request) {
  const denied = await staffDenied(request);
  if (denied) return denied;
  if (!sameOrigin(request) || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "送信元を確認できません。" }, { status: 403 });
  }
  try {
    const raw = await request.text();
    if (raw.length > 100_000) throw new BadInput();
    const input = JSON.parse(raw);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadInput();
    return Response.json(await handle(input), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof BadInput || error instanceof SyntaxError) {
      return Response.json({ error: "入力内容や公開状態を確認してください。" }, { status: 400 });
    }
    if (error instanceof RateLimited) {
      return Response.json({ error: "保存先が混み合っています。少し待って再送してください。" }, { status: 429 });
    }
    if (error instanceof NotAttempted) {
      return Response.json({ retryable: true, error: "保存先に接続できません。時間をおいて再試行してください。" }, { status: 503 });
    }
    if (error instanceof Expired) {
      return Response.json({ error: "取り消し期限を過ぎました。" }, { status: 409 });
    }
    return Response.json({
      error: error instanceof Unavailable && error.message ? error.message : "現在利用できません。時間をおいてお試しください。",
    }, { status: 503 });
  }
}
