import { todayJst, validDate } from "./dates";
import { reflectionCourses } from "./menu";
import { NotionGuideStore } from "./notion";
import { BadInput, cleanText, Unavailable, type Entry } from "./records";
import { GuideService, nonce } from "./service";

const sources = {
  class: "44539952-7efd-8144-976e-000be1a45246",
  private: "44539952-7efd-81df-86fb-000b4352ff80",
  public: "",
};

function feedbackToken() {
  const token = process.env.GUIDE_NOTION_TOKEN?.trim();
  const official = process.env.NOTION_TOKEN?.trim();
  return process.env.REPLIT_DEPLOYMENT === "1" && token && official && token !== official ? token : undefined;
}

export function feedbackAvailable() {
  return !!feedbackToken();
}

let current: { token: string; store: NotionGuideStore; service: GuideService } | undefined;

function connection() {
  const token = feedbackToken();
  if (!token) throw new Unavailable();
  if (current?.token !== token) {
    const store = new NotionGuideStore(token, sources);
    current = { token, store, service: new GuideService(store, token) };
  }
  return current;
}

function checkFields(input: Record<string, unknown>, fields: string[]) {
  if (Object.keys(input).some(key => !fields.includes(key))) throw new BadInput();
}

function reflection(input: Record<string, unknown>) {
  const { course, date } = input;
  if (!reflectionCourses.includes(course as typeof reflectionCourses[number]) ||
    !validDate(date) || date > todayJst()) throw new BadInput();
  return {
    course: course as string,
    date,
    observation: cleanText(input.observation, 600),
    idea: cleanText(input.idea ?? "", 600, true),
  };
}

export type SharedNote = ReturnType<typeof reflection>;

function sharedNote(row: Entry) {
  if (row.kind !== "振り返り" || row.state !== "保存" || row.parent ||
    row.target !== "staff-reflection-v1" || !row.id.startsWith("staff-")) return [];
  try {
    nonce(row.id.slice(6));
    const value = reflection(JSON.parse(row.body));
    if (JSON.stringify(value) !== row.body) return [];
    return [value];
  } catch (error) {
    if (error instanceof BadInput || error instanceof SyntaxError || error instanceof TypeError) return [];
    throw error;
  }
}

export async function staffFeedback(input: Record<string, unknown>) {
  const { store, service } = connection();
  if (input.action === "list") {
    checkFields(input, ["action"]);
    const rows = await store.sharedReflections();
    return { notes: rows.sort((a, b) => Date.parse(b.created) - Date.parse(a.created)).flatMap(sharedNote) };
  }
  let submission;
  try {
    submission = validateSubmission(input);
  } catch (error) {
    if (error instanceof BadInput) return { error: "入力内容を確認してください。", retryable: true };
    throw error;
  }
  await service.saveStaffFeedback(submission.source, submission.row, input.retry === true);
  return { ok: true };
}

function validateSubmission(input: Record<string, unknown>): { source: "class" | "private"; row: Entry } {
  const common = ["action", "key", "retry"];
  if (input.retry !== undefined && typeof input.retry !== "boolean") throw new BadInput();
  const base = { id: "staff-" + nonce(input.key), parent: "", created: new Date().toISOString() };
  if (input.action === "share") {
    checkFields(input, [...common, "course", "date", "observation", "idea"]);
    return { source: "class", row: {
      ...base, kind: "振り返り", state: "保存", target: "staff-reflection-v1",
      body: JSON.stringify(reflection(input)),
    } };
  } else if (input.action === "request") {
    checkFields(input, [...common, "body"]);
    return { source: "private", row: {
      ...base, kind: "投稿", state: "受付", target: "staff-request-v1", body: cleanText(input.body, 1200),
    } };
  }
  throw new BadInput();
}
