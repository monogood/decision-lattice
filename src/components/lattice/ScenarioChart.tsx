import { scenarioSeries, scoreHypothesis, weightedScore } from "@/lib/lattice/model";
import type { LatticeModel } from "@/lib/lattice/types";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const STROKES = ["var(--color-celadon)", "var(--color-paper)", "var(--color-muted)", "var(--color-faint)"];

export function ScenarioChart({ model }: { model: LatticeModel }) {
  const { driver, points } = scenarioSeries(model);
  const expectation = weightedScore(model);

  return (
    <section className="rounded-3xl border border-line bg-panel p-4" data-testid="chart">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs tracking-widest text-faint">シナリオ</p>
          <h2 className="mt-1 text-lg font-medium text-paper">
            {driver ? `${driver.label}を動かしたときの成果` : "成果"}
          </h2>
        </div>
        <p className="shrink-0 text-right">
          <span className="block text-xs text-faint">期待成果</span>
          <span className="font-display text-2xl tabular-nums text-paper">{expectation.toFixed(0)}</span>
        </p>
      </div>
      {driver ? (
        <div className="h-52 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--color-line)" vertical={false} />
              <XAxis
                dataKey="x"
                tick={{ fill: "var(--color-faint)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                width={28}
                tick={{ fill: "var(--color-faint)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<ChartTip />} />
              <ReferenceLine x={Math.round(driver.value)} stroke="var(--color-celadon)" strokeDasharray="2 3" />
              {model.hypotheses.map((hypothesis, index) => (
                <Line
                  key={hypothesis.id}
                  type="monotone"
                  dataKey={hypothesis.id}
                  name={hypothesis.title}
                  stroke={STROKES[index % STROKES.length]}
                  strokeWidth={hypothesis.id === model.decision.hypothesisId ? 2.5 : 1.5}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-sm text-muted">動かす前提がまだありません。</p>
      )}
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
        {model.hypotheses.map((hypothesis, index) => (
          <li key={hypothesis.id} className="flex items-center gap-2 text-sm text-muted">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: STROKES[index % STROKES.length] }}
            />
            <span className="text-paper">{hypothesis.title}</span>
            <span className="tabular-nums">{Math.round(scoreHypothesis(model, hypothesis.id))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChartTip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: { name?: string; value?: number }[]
  label?: string | number
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-ink px-3 py-2 text-sm">
      <p className="tabular-nums text-faint">{label}</p>
      {payload.map((item) => (
        <p key={item.name} className="tabular-nums text-paper">
          {item.name} {Math.round(Number(item.value))}
        </p>
      ))}
    </div>
  );
}
