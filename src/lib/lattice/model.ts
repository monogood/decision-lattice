import { BIAS_THRESHOLD, type AgentMode, type Driver, type Hypothesis, type LatticeModel, type Risk, type Surface } from "@/lib/lattice/types";
import { syncSurface } from "@/lib/lattice/surface";

export function clamp(n: number, min: number, max: number): number {
  if (Number.isNaN(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function normalizeWeights(list: Hypothesis[]): Hypothesis[] {
  if (list.length === 0) return list;
  const raw = list.map((h) => Math.max(0, h.weight));
  const sum = raw.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    const even = 1 / list.length;
    return list.map((h) => ({ ...h, weight: even }));
  }
  return list.map((h, i) => ({ ...h, weight: raw[i]! / sum }));
}

export function setWeight(list: Hypothesis[], id: string, next: number): Hypothesis[] {
  if (!list.some((h) => h.id === id)) return normalizeWeights(list);
  const clamped = clamp(next, 0.05, 0.9);
  const others = list.filter((h) => h.id !== id);
  const remain = 1 - clamped;
  const otherSum = others.reduce((s, h) => s + Math.max(0, h.weight), 0);
  return list.map((h) => {
    if (h.id === id) return { ...h, weight: clamped };
    if (others.length === 0) return h;
    const share = otherSum <= 0 ? remain / others.length : (Math.max(0, h.weight) / otherSum) * remain;
    return { ...h, weight: share };
  });
}

export function weightPercents(list: Hypothesis[]): Map<string, number> {
  const floors = list.map((h) => Math.floor(h.weight * 100 + 1e-9));
  let remain = 100 - floors.reduce((a, b) => a + b, 0);
  const order = list
    .map((h, i) => ({ i, frac: h.weight * 100 - floors[i]! }))
    .sort((a, b) => b.frac - a.frac);
  const pct = floors.slice();
  for (const item of order) {
    if (remain <= 0) break;
    pct[item.i] = (pct[item.i] ?? 0) + 1;
    remain -= 1;
  }
  return new Map(list.map((h, i) => [h.id, pct[i] ?? 0]));
}

export function scoreHypothesis(model: LatticeModel, id: string): number {
  const hypothesis = model.hypotheses.find((h) => h.id === id);
  if (!hypothesis) return 0;
  let score = hypothesis.base;
  for (const driver of model.drivers) {
    const effect = driver.effects[id] ?? 0;
    score += effect * ((driver.value - 50) / 50);
  }
  return clamp(score, 0, 100);
}

export function weightedScore(model: LatticeModel): number {
  return model.hypotheses.reduce((sum, h) => sum + scoreHypothesis(model, h.id) * h.weight, 0);
}

export function maxWeight(model: LatticeModel): number {
  return model.hypotheses.reduce((m, h) => Math.max(m, h.weight), 0);
}

export type ScenarioPoint = { x: number } & Record<string, number>;

export function scenarioSeries(model: LatticeModel): {
  driver: Driver | null
  points: ScenarioPoint[]
} {
  const driver = model.drivers.find((d) => d.id === model.activeDriverId) ?? model.drivers[0] ?? null;
  if (!driver) return { driver: null, points: [] };
  const points: ScenarioPoint[] = [];
  for (let x = 0; x <= 100; x += 10) {
    const projected: LatticeModel = {
      ...model,
      drivers: model.drivers.map((d) => (d.id === driver.id ? { ...d, value: x } : d)),
    };
    const point: ScenarioPoint = { x };
    for (const h of model.hypotheses) point[h.id] = scoreHypothesis(projected, h.id);
    points.push(point);
  }
  return { driver, points };
}

function project(model: LatticeModel, driverId: string, value: number): LatticeModel {
  return {
    ...model,
    drivers: model.drivers.map((d) => (d.id === driverId ? { ...d, value } : d)),
  };
}

function synthesizeRisk(model: LatticeModel, top: Hypothesis): Risk {
  const alts = model.hypotheses.filter((h) => h.id !== top.id);
  let best: {
    driver: Driver
    extreme: number
    alt: Hypothesis
    altScore: number
    topScore: number
    gap: number
  } | null = null;

  for (const driver of model.drivers) {
    for (const extreme of [0, 100]) {
      const projected = project(model, driver.id, extreme);
      const topScore = scoreHypothesis(projected, top.id);
      for (const alt of alts) {
        const altScore = scoreHypothesis(projected, alt.id);
        const gap = altScore - topScore;
        if (!best || gap > best.gap) best = { driver, extreme, alt, altScore, topScore, gap };
      }
    }
  }

  const pct = Math.round(top.weight * 100);
  if (!best) {
    return {
      id: `engine-${top.id}`,
      hypothesisId: top.id,
      title: `${top.title}への集中`,
      counter: `${top.title}以外の道を、同じ前提で採点し直してください。`,
      because: `重み ${pct}% が反証の閾値 ${Math.round(BIAS_THRESHOLD * 100)}% 以上です。`,
      source: "engine",
    };
  }

  const dir = best.extreme >= 100 ? "高い側" : "低い側";
  const counter =
    best.gap > 0
      ? `${best.driver.label}を${dir}（${best.extreme}）まで振ると、${best.alt.title}の成果 ${Math.round(best.altScore)} が ${top.title}の ${Math.round(best.topScore)} を上回ります。`
      : `${best.driver.label}を端まで振っても、いまの感応度では ${top.title} が優位のままです。感応度そのものが偏っていないかを確認してください。`;

  return {
    id: `engine-${top.id}`,
    hypothesisId: top.id,
    title: `${top.title}への集中`,
    counter,
    because: `重み ${pct}% が閾値 ${Math.round(BIAS_THRESHOLD * 100)}% 以上です。反証は、いちばん不利な前提の端で計算しています。`,
    source: "engine",
  };
}

export function applyBias(model: LatticeModel): LatticeModel {
  const hypotheses = normalizeWeights(model.hypotheses);
  const top = [...hypotheses].sort((a, b) => b.weight - a.weight)[0];
  const counter = !!top && top.weight >= BIAS_THRESHOLD - 1e-9;
  let risks = model.risks.filter((risk) => risk.source !== "engine");
  if (counter && top) {
    const covered = risks.some((risk) => risk.hypothesisId === top.id);
    if (!covered) risks = [...risks, synthesizeRisk({ ...model, hypotheses }, top)];
  }
  const activeDriverId = model.drivers.some((d) => d.id === model.activeDriverId)
    ? model.activeDriverId
    : (model.drivers[0]?.id ?? "");
  return { ...model, hypotheses, risks, counterMode: counter, activeDriverId };
}

function clearFinalized(model: LatticeModel): LatticeModel {
  if (!model.decision.finalizedAt) return model;
  return { ...model, decision: { ...model.decision, finalizedAt: null } };
}

export function withWeight(model: LatticeModel, id: string, weight: number): LatticeModel {
  return applyBias(clearFinalized({ ...model, hypotheses: setWeight(model.hypotheses, id, weight) }));
}

export function withDriver(model: LatticeModel, id: string, value: number): LatticeModel {
  const drivers = model.drivers.map((d) => (d.id === id ? { ...d, value: clamp(value, 0, 100) } : d));
  return applyBias(clearFinalized({ ...model, drivers, activeDriverId: id }));
}

export function withSelection(model: LatticeModel, hypothesisId: string): LatticeModel {
  if (!model.hypotheses.some((h) => h.id === hypothesisId)) return model;
  return clearFinalized({
    ...model,
    decision: { ...model.decision, hypothesisId },
  });
}

export function withRationale(model: LatticeModel, rationale: string): LatticeModel {
  return clearFinalized({
    ...model,
    decision: { ...model.decision, rationale: rationale.slice(0, 600) },
  });
}

export function finalizeDecision(model: LatticeModel, at: string): LatticeModel | null {
  if (!model.decision.hypothesisId) return null;
  if (!model.hypotheses.some((h) => h.id === model.decision.hypothesisId)) return null;
  return {
    ...model,
    decision: { ...model.decision, finalizedAt: at },
  };
}

export type AgentDraft = {
  mode: AgentMode
  narration: string
  hypotheses?: Hypothesis[]
  drivers?: Driver[]
  risks?: Risk[]
  surface?: Surface | null
};

export function integrateAgent(
  current: { model: LatticeModel; surface: Surface },
  draft: AgentDraft,
): { model: LatticeModel; surface: Surface; mode: AgentMode } {
  const mode = draft.mode;
  let model = current.model;
  if (mode === "compose" || mode === "updateDataModel") {
    const risks = draft.risks
      ? draft.risks.map((risk) => ({ ...risk, source: "agent" as const }))
      : current.model.risks.filter((risk) => risk.source === "agent");
    model = {
      ...current.model,
      origin: "agent",
      narration: draft.narration || current.model.narration,
      hypotheses: draft.hypotheses && draft.hypotheses.length >= 2 ? draft.hypotheses : current.model.hypotheses,
      drivers: draft.drivers && draft.drivers.length >= 1 ? draft.drivers : current.model.drivers,
      risks,
      decision: {
        hypothesisId: null,
        rationale: current.model.decision.rationale,
        finalizedAt: null,
      },
    };
    const prevId = current.model.decision.hypothesisId;
    if (prevId && model.hypotheses.some((h) => h.id === prevId)) {
      model = { ...model, decision: { ...model.decision, hypothesisId: prevId } };
    }
  } else {
    model = {
      ...current.model,
      origin: "agent",
      narration: draft.narration || current.model.narration,
      decision: { ...current.model.decision, finalizedAt: null },
    };
  }
  model = applyBias(model);
  const surfaceIn = mode === "updateDataModel" || !draft.surface ? current.surface : draft.surface;
  return { model, surface: syncSurface(surfaceIn, model), mode };
}
