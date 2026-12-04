import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { BIAS_THRESHOLD } from "@/lib/lattice/types";
import { scoreHypothesis, weightPercents } from "@/lib/lattice/model";
import { driverByBind, hypothesisByBind, riskByBind } from "@/lib/lattice/surface";
import type { A2Component, LatticeModel, Stance, Surface } from "@/lib/lattice/types";
import * as Slider from "@radix-ui/react-slider";
import { useEffect, useState, type ComponentType } from "react";

const STANCE: Record<Stance, string> = {
  lean: "傾き",
  hold: "保留",
  against: "反対",
};

type Handlers = {
  onWeight: (id: string, weight: number) => void
  onDriver: (id: string, value: number) => void
  onSelect: (id: string) => void
  onRationale: (text: string) => void
  onFinalize: () => void
};

export function SurfaceView({
  model,
  surface,
  readOnly,
  handlers,
}: {
  model: LatticeModel
  surface: Surface
  readOnly: boolean
  handlers: Handlers
}) {
  const byId = new Map(surface.components.map((component) => [component.id, component]));
  const root = byId.get(surface.root);
  if (!root) return null;
  return (
    <div data-testid="lattice-surface">
      <Node component={root} byId={byId} model={model} readOnly={readOnly} handlers={handlers} />
    </div>
  );
}

function Node({
  component,
  byId,
  model,
  readOnly,
  handlers,
}: {
  component: A2Component
  byId: Map<string, A2Component>
  model: LatticeModel
  readOnly: boolean
  handlers: Handlers
}) {
  const children = (component.children ?? [])
    .map((id) => byId.get(id))
    .filter((child): child is A2Component => !!child)
    .map((child) => (
      <Node key={child.id} component={child} byId={byId} model={model} readOnly={readOnly} handlers={handlers} />
    ));

  switch (component.type) {
    case "Column":
      return <div className="flex flex-col gap-4">{children}</div>;
    case "Row":
      return <div className="grid min-w-0 gap-3 md:grid-cols-3">{children}</div>;
    case "Note":
      return <Note model={model} text={component.text} />;
    case "HypothesisCard":
      return (
        <HypothesisCard
          model={model}
          bind={component.bind}
          readOnly={readOnly}
          onWeight={handlers.onWeight}
          onSelect={handlers.onSelect}
        />
      );
    case "DriverSlider":
      return <DriverSlider model={model} bind={component.bind} readOnly={readOnly} onDriver={handlers.onDriver} />;
    case "ScenarioChart":
      return <ChartSlot model={model} />;
    case "RiskCallout":
      return <RiskCallout model={model} bind={component.bind} />;
    case "DecisionBar":
      return <DecisionBar model={model} readOnly={readOnly} handlers={handlers} />;
    default:
      return null;
  }
}

function Note({ model, text }: { model: LatticeModel; text?: string }) {
  const body = text || model.narration;
  if (!body) return null;
  return (
    <p className="border-l border-celadon pl-4 text-sm leading-relaxed text-muted" data-testid="narration">
      {body}
    </p>
  );
}

function HypothesisCard({
  model,
  bind,
  readOnly,
  onWeight,
  onSelect,
}: {
  model: LatticeModel
  bind?: string
  readOnly: boolean
  onWeight: (id: string, weight: number) => void
  onSelect: (id: string) => void
}) {
  const hypothesis = hypothesisByBind(model, bind);
  if (!hypothesis) return null;
  const selected = model.decision.hypothesisId === hypothesis.id;
  const pct = weightPercents(model.hypotheses).get(hypothesis.id) ?? 0;
  const hot = hypothesis.weight >= BIAS_THRESHOLD;
  const score = Math.round(scoreHypothesis(model, hypothesis.id));

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col rounded-3xl border bg-panel p-4",
        selected ? "border-celadon" : "border-line",
      )}
      data-testid="hypothesis-card"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-lg bg-celadon-dim px-2 py-1 text-xs text-celadon">{STANCE[hypothesis.stance]}</span>
        <span className="text-xs tabular-nums text-faint">確信度 {Math.round(hypothesis.confidence * 100)}</span>
      </div>
      <h2 className="mt-3 text-xl font-medium text-paper">{hypothesis.title}</h2>
      <p className="mt-2 flex-1 text-sm leading-relaxed text-muted">{hypothesis.thesis}</p>
      <p className="mt-4 font-display text-3xl tabular-nums text-paper">{score}</p>
      <p className="text-xs text-faint">この前提での成果</p>
      <div className="mt-4">
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-xs text-faint">重み</span>
          <span className={cn("text-sm tabular-nums", hot ? "text-brick" : "text-paper")}>{pct}%</span>
        </div>
        <Axis
          testId={`weight-${hypothesis.id}`}
          label={`${hypothesis.title}の重み`}
          min={5}
          max={90}
          step={1}
          value={Math.min(90, Math.max(5, hypothesis.weight * 100))}
          disabled={readOnly}
          hot={hot}
          onChange={(value) => onWeight(hypothesis.id, value / 100)}
        />
      </div>
      <Button
        variant={selected ? "primary" : "quiet"}
        className="mt-3 w-full"
        disabled={readOnly}
        onClick={() => onSelect(hypothesis.id)}
      >
        {selected ? "選択中" : "この仮説を選ぶ"}
      </Button>
    </article>
  );
}

function DriverSlider({
  model,
  bind,
  readOnly,
  onDriver,
}: {
  model: LatticeModel
  bind?: string
  readOnly: boolean
  onDriver: (id: string, value: number) => void
}) {
  const driver = driverByBind(model, bind);
  if (!driver) return null;
  const active = model.activeDriverId === driver.id;
  return (
    <section className={cn("rounded-3xl border bg-panel p-4", active ? "border-celadon" : "border-line")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-medium text-paper">{driver.label}</h2>
        <span className="shrink-0 text-sm tabular-nums text-celadon">{formatDriver(driver.value, driver.unit)}</span>
      </div>
      {driver.hint ? <p className="mt-1 text-sm text-muted">{driver.hint}</p> : null}
      <div className="mt-2">
        <Axis
          testId={`driver-${driver.id}`}
          label={driver.label}
          min={0}
          max={100}
          step={1}
          value={driver.value}
          disabled={readOnly}
          onChange={(value) => onDriver(driver.id, value)}
        />
      </div>
    </section>
  );
}

function RiskCallout({ model, bind }: { model: LatticeModel; bind?: string }) {
  const risk = riskByBind(model, bind);
  if (!risk) return null;
  return (
    <aside className="rise rounded-3xl border border-brick bg-brick-dim p-4" data-testid="risk-callout">
      <p className="text-xs tracking-widest text-brick">反証</p>
      <h2 className="mt-2 text-lg font-medium text-paper">{risk.title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-paper">{risk.counter}</p>
      <p className="mt-2 text-sm leading-relaxed text-muted">{risk.because}</p>
    </aside>
  );
}

function DecisionBar({
  model,
  readOnly,
  handlers,
}: {
  model: LatticeModel
  readOnly: boolean
  handlers: Handlers
}) {
  const selected = model.hypotheses.find((h) => h.id === model.decision.hypothesisId);
  const done = !!model.decision.finalizedAt;
  return (
    <section className="rounded-3xl border border-line bg-panel p-4" data-testid="decision-bar">
      <p className="text-xs tracking-widest text-faint">判断</p>
      <h2 className="mt-2 text-xl font-medium text-paper">{selected ? selected.title : "まだ仮説を選んでいません"}</h2>
      <label className="mt-4 block text-sm text-muted" htmlFor="rationale">
        根拠
      </label>
      <textarea
        id="rationale"
        value={model.decision.rationale}
        disabled={readOnly}
        maxLength={600}
        rows={3}
        onChange={(event) => handlers.onRationale(event.target.value)}
        placeholder="何を見て、何を捨てたか"
        className="mt-2 w-full resize-y rounded-lg border border-line bg-ink px-3 py-3 text-base text-paper placeholder:text-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-celadon disabled:opacity-60"
      />
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-faint">{done ? `確定 ${formatStamp(model.decision.finalizedAt!)}` : "確定すると、この表面を記録します。"}</p>
        <Button variant="primary" disabled={readOnly || !selected} onClick={handlers.onFinalize} data-testid="finalize">
          判断を確定
        </Button>
      </div>
    </section>
  );
}

function ChartSlot({ model }: { model: LatticeModel }) {
  const [Chart, setChart] = useState<ComponentType<{ model: LatticeModel }> | null>(null);
  useEffect(() => {
    let live = true;
    void import("@/components/lattice/ScenarioChart").then((mod) => {
      if (live) setChart(() => mod.ScenarioChart);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!Chart) return <div className="h-56 rounded-3xl border border-line bg-panel" data-testid="chart" />;
  return <Chart model={model} />;
}

function Axis({
  value,
  min,
  max,
  step,
  onChange,
  label,
  disabled,
  testId,
  hot = false,
}: {
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  label: string
  disabled: boolean
  testId: string
  hot?: boolean
}) {
  return (
    <Slider.Root
      data-testid={testId}
      className="relative flex h-11 w-full touch-none items-center select-none"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      value={[value]}
      onValueChange={(next) => {
        const incoming = next[0];
        if (typeof incoming === "number") onChange(incoming);
      }}
      aria-label={label}
    >
      <Slider.Track className="relative h-px grow bg-line">
        <Slider.Range className={cn("absolute h-px", hot ? "bg-brick" : "bg-celadon")} />
      </Slider.Track>
      <Slider.Thumb
        className={cn(
          "block size-4 rounded-full border bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-celadon",
          hot ? "border-brick" : "border-celadon",
        )}
      />
    </Slider.Root>
  );
}

function formatDriver(value: number, unit: string): string {
  const n = Math.round(value);
  if (unit === "%" || unit === "％") return `${n}%`;
  return `${n} ${unit}`;
}

function formatStamp(iso: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}
