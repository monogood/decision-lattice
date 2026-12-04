import { applyBias } from "@/lib/lattice/model";
import type { LatticeModel } from "@/lib/lattice/types";

export function templateFromIntent(intent: string): LatticeModel {
  const short = intent.trim().replace(/\s+/g, " ").slice(0, 400);
  const title = short.length > 48 ? `${short.slice(0, 47)}…` : short;
  return applyBias({
    version: 1,
    intent: short,
    origin: "template",
    narration: "暫定の格子です。三つの立場に分けてあります。前提を動かすと成果の線が変わり、重みが 65% を超えると反証が入ります。",
    hypotheses: [
      {
        id: "h-proceed",
        title: "進める",
        thesis: `「${title}」を、いまの条件のまま実行する。`,
        stance: "lean",
        confidence: 0.56,
        weight: 1,
        base: 64,
      },
      {
        id: "h-conditional",
        title: "条件付き",
        thesis: "不確実性が閾値を超えたときだけ進め、否則は保留する。",
        stance: "hold",
        confidence: 0.62,
        weight: 1,
        base: 57,
      },
      {
        id: "h-defer",
        title: "見送る",
        thesis: "現状を維持し、新しい情報が出るまで実行しない。",
        stance: "against",
        confidence: 0.48,
        weight: 1,
        base: 46,
      },
    ],
    drivers: [
      {
        id: "d-upside",
        label: "アップサイドの確度",
        hint: "うまくいったとき、見込んだ成果が本当に出るか。",
        value: 55,
        unit: "%",
        effects: { "h-proceed": 22, "h-conditional": 12, "h-defer": -4 },
      },
      {
        id: "d-downside",
        label: "ダウンサイドの深さ",
        hint: "失敗したとき、どれだけ戻りにくいか。高いほど痛い。",
        value: 42,
        unit: "深さ",
        effects: { "h-proceed": -26, "h-conditional": -8, "h-defer": 14 },
      },
      {
        id: "d-reversible",
        label: "可逆性",
        hint: "決めたあと、引き返すコストの低さ。",
        value: 48,
        unit: "可逆",
        effects: { "h-proceed": 10, "h-conditional": 16, "h-defer": 4 },
      },
      {
        id: "d-time",
        label: "時間圧力",
        hint: "今期中に決めないと機会が消える度合い。",
        value: 50,
        unit: "圧力",
        effects: { "h-proceed": 14, "h-conditional": -2, "h-defer": -12 },
      },
    ],
    risks: [],
    decision: { hypothesisId: null, rationale: "", finalizedAt: null },
    activeDriverId: "d-upside",
    counterMode: false,
  });
}
