import { integrateAgent, type AgentDraft } from "@/lib/lattice/model";
import type { AgentMode, Driver, Hypothesis, LatticeModel, Risk, Stance, Surface } from "@/lib/lattice/types";

const STANCES = new Set<Stance>(["lean", "hold", "against"]);
const MODES = new Set<AgentMode>(["compose", "updateDataModel", "updateComponents"]);

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced?.[1] ?? trimmed;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("JSON がありません");
  return JSON.parse(raw.slice(start, end + 1)) as unknown;
}

export function draftFromUnknown(value: unknown, phase: "initial" | "followup"): AgentDraft {
  if (!value || typeof value !== "object") throw new Error("オブジェクトではありません");
  const record = value as Record<string, unknown>;
  let mode = typeof record.mode === "string" && MODES.has(record.mode as AgentMode) ? (record.mode as AgentMode) : null;
  const narration = cleanText(record.narration, 280);
  const hypotheses = parseHypotheses(record.hypotheses);
  const drivers = parseDrivers(record.drivers, hypotheses);
  const risks = parseRisks(record.risks, hypotheses);
  const surface = parseSurface(record.surface);

  if (phase === "initial") mode = "compose";
  if (!mode) {
    if (surface && hypotheses.length >= 2) mode = "compose";
    else if (surface && hypotheses.length === 0 && drivers.length === 0) mode = "updateComponents";
    else mode = "updateDataModel";
  }
  if (mode === "compose" && hypotheses.length < 2) throw new Error("仮説が足りません");
  if (mode === "compose" && drivers.length < 1) throw new Error("ドライバーがありません");
  if (mode === "updateComponents" && !surface) throw new Error("表面がありません");

  return {
    mode,
    narration,
    hypotheses: hypotheses.length ? hypotheses : undefined,
    drivers: drivers.length ? drivers : undefined,
    risks: Array.isArray(record.risks) ? risks : undefined,
    surface,
  };
}

export function materialize(
  current: { model: LatticeModel; surface: Surface },
  value: unknown,
  phase: "initial" | "followup",
) {
  const draft = draftFromUnknown(value, phase);
  return integrateAgent(current, draft);
}

function parseHypotheses(value: unknown): Hypothesis[] {
  if (!Array.isArray(value)) return [];
  const used = new Set<string>();
  const list: Hypothesis[] = [];
  for (const item of value.slice(0, 4)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = cleanText(row.title, 40);
    const thesis = cleanText(row.thesis, 180);
    if (!title || !thesis) continue;
    const id = uniqueId(cleanId(row.id, `h${list.length + 1}`), used);
    const stance = typeof row.stance === "string" && STANCES.has(row.stance as Stance) ? (row.stance as Stance) : "hold";
    list.push({
      id,
      title,
      thesis,
      stance,
      confidence: num(row.confidence, 0.5, 0, 1),
      weight: Math.max(0.05, num(row.weight, 1, 0, 20)),
      base: num(row.base, 50, 0, 100),
    });
  }
  return list;
}

function parseDrivers(value: unknown, hypotheses: Hypothesis[]): Driver[] {
  if (!Array.isArray(value)) return [];
  const ids = hypotheses.map((h) => h.id);
  const used = new Set<string>();
  const list: Driver[] = [];
  for (const item of value.slice(0, 5)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const label = cleanText(row.label, 32);
    if (!label) continue;
    const id = uniqueId(cleanId(row.id, `d${list.length + 1}`), used);
    const effects: Record<string, number> = {};
    if (row.effects && typeof row.effects === "object") {
      for (const [key, raw] of Object.entries(row.effects as Record<string, unknown>)) {
        const hid = cleanId(key, "");
        if (!hid || (ids.length > 0 && !ids.includes(hid))) continue;
        effects[hid] = num(raw, 0, -40, 40);
      }
    }
    for (const hid of ids) if (!(hid in effects)) effects[hid] = 0;
    list.push({
      id,
      label,
      hint: cleanText(row.hint, 120),
      value: num(row.value, 50, 0, 100),
      unit: cleanText(row.unit, 8) || "度",
      effects,
    });
  }
  return list;
}

function parseRisks(value: unknown, hypotheses: Hypothesis[]): Risk[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set(hypotheses.map((h) => h.id));
  const used = new Set<string>();
  const list: Risk[] = [];
  for (const item of value.slice(0, 4)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const hypothesisId = cleanId(row.hypothesisId, "");
    const title = cleanText(row.title, 40);
    const counter = cleanText(row.counter, 220);
    const because = cleanText(row.because, 180);
    if (!hypothesisId || (ids.size > 0 && !ids.has(hypothesisId)) || !title || !counter) continue;
    list.push({
      id: uniqueId(cleanId(row.id, `r${list.length + 1}`), used),
      hypothesisId,
      title,
      counter,
      because,
      source: "agent",
    });
  }
  return list;
}

function parseSurface(value: unknown): Surface | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.components) || typeof record.root !== "string") return null;
  return {
    root: cleanId(record.root, "root"),
    components: record.components.slice(0, 40).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const type = row.type;
      if (
        type !== "Column" &&
        type !== "Row" &&
        type !== "Note" &&
        type !== "HypothesisCard" &&
        type !== "DriverSlider" &&
        type !== "ScenarioChart" &&
        type !== "RiskCallout" &&
        type !== "DecisionBar"
      ) {
        return [];
      }
      const id = cleanId(row.id, "");
      if (!id) return [];
      const children = Array.isArray(row.children)
        ? row.children.map((child) => cleanId(child, "")).filter(Boolean).slice(0, 12)
        : undefined;
      return [
        {
          id,
          type,
          children,
          bind: typeof row.bind === "string" ? cleanBind(row.bind) : undefined,
          text: cleanText(row.text, 280) || undefined,
        },
      ];
    }),
  };
}

function cleanBind(value: string): string {
  return value
    .trim()
    .slice(0, 80)
    .split("/")
    .map((part, index) => {
      if (!part || index <= 1) return part.toLowerCase();
      return part.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    })
    .join("/");
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanId(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const id = value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 32);
  return id || fallback;
}

function uniqueId(id: string, used: Set<string>): string {
  let next = id || "x";
  let n = 2;
  while (used.has(next)) {
    next = `${id}-${n}`;
    n += 1;
  }
  used.add(next);
  return next;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
