import { Button } from "@/components/ui/button";
import { SurfaceView } from "@/components/lattice/SurfaceView";
import { composeLattice } from "@/lib/lattice/agent.functions";
import { finalizeDecision, maxWeight, withDriver, withRationale, withSelection, withWeight } from "@/lib/lattice/model";
import { syncSurface } from "@/lib/lattice/surface";
import { loadStore, saveSession } from "@/lib/lattice/storage";
import { templateFromIntent } from "@/lib/lattice/template";
import { BIAS_THRESHOLD, type LatticeModel, type Session, type Snapshot, type Turn } from "@/lib/lattice/types";
import { useEffect, useRef, useState } from "react";

const EXAMPLES = [
  "来期、大阪拠点を縮小してリモートに寄せるべきか",
  "価格を二倍にしてから資金調達するか、今の単価のまま進むか",
  "競合より低い条件のオファーを、今週中に受けるか",
];

const FOLLOWUPS = [
  { label: "反証を強く", message: "支配的な仮説への反証を、どの前提がどう動くと順位が変わるかが分かる形で書いて。枠は維持して。" },
  { label: "前提を足す", message: "見落としている不確実性をドライバーとして一つ足して。仮説の枠は維持して。" },
  { label: "チャートを先に", message: "データの意味は変えず、シナリオチャートが先に来る構成にして。" },
];

export function LatticeApp() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [frozen, setFrozen] = useState<Snapshot | null>(null);
  const [intent, setIntent] = useState("");
  const [note, setNote] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [agentStatus, setAgentStatus] = useState<"idle" | "thinking" | "error">("idle");
  const [agentError, setAgentError] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const dirty = useRef(0);
  const requestGen = useRef(0);

  useEffect(() => {
    setSessions(loadStore().sessions);
  }, []);

  function remember(next: Session) {
    sessionRef.current = next;
    setSession(next);
    setSessions(saveSession(next).sessions);
  }

  function begin(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 4) return;
    const model = templateFromIntent(trimmed);
    const surface = syncSurface(null, model);
    const now = new Date().toISOString();
    const next: Session = {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      intent: trimmed,
      model,
      surface,
      snapshots: [],
      turns: [],
    };
    dirty.current = 0;
    setFrozen(null);
    setAgentError(null);
    setNote("");
    remember(next);
    void ask(next, trimmed, "initial", 0);
  }

  function edit(recipe: (model: LatticeModel) => LatticeModel) {
    const current = sessionRef.current;
    if (!current || frozen) return;
    dirty.current += 1;
    const model = recipe(current.model);
    const surface = syncSurface(current.surface, model);
    remember({ ...current, model, surface, updatedAt: new Date().toISOString() });
  }

  async function ask(base: Session, message: string, phase: "initial" | "followup", dirtyMark: number) {
    const id = ++requestGen.current;
    setAgentStatus("thinking");
    setAgentError(null);
    try {
      const result = await composeLattice({
        data: {
          intent: base.intent,
          message,
          phase,
          model: base.model,
          surface: base.surface,
          history: base.turns,
        },
      });
      if (id !== requestGen.current) return;
      const current = sessionRef.current;
      if (!current || current.id !== base.id) {
        setAgentStatus("idle");
        return;
      }
      if (!result.ok) {
        setAgentStatus("error");
        setAgentError(result.error);
        return;
      }
      const changed = dirty.current !== dirtyMark;
      const turns = appendTurns(current.turns, message, result.narration);
      if (changed) {
        remember({
          ...current,
          turns,
          model: {
            ...current.model,
            narration: `${result.narration} 操作を優先したので、数値は置き換えていません。`,
          },
          updatedAt: new Date().toISOString(),
        });
      } else {
        remember({
          ...current,
          turns,
          model: result.model,
          surface: result.surface,
          updatedAt: new Date().toISOString(),
        });
      }
      setAgentStatus("idle");
    } catch {
      if (id !== requestGen.current) return;
      setAgentStatus("error");
      setAgentError("エージェントに届きませんでした。暫定の格子で続けられます。");
    }
  }

  function finalize() {
    const current = sessionRef.current;
    if (!current || frozen) return;
    const at = new Date().toISOString();
    const model = finalizeDecision(current.model, at);
    if (!model) return;
    const surface = syncSurface(current.surface, model);
    const selected = model.hypotheses.find((h) => h.id === model.decision.hypothesisId);
    const snap: Snapshot = {
      id: crypto.randomUUID(),
      createdAt: at,
      label: selected?.title ?? "判断",
      intent: current.intent,
      model: structuredClone(model),
      surface: structuredClone(surface),
    };
    remember({
      ...current,
      model,
      surface,
      snapshots: [snap, ...current.snapshots].slice(0, 20),
      updatedAt: at,
    });
  }

  function resume(snap: Snapshot) {
    const now = new Date().toISOString();
    const model = structuredClone(snap.model);
    model.decision = { ...model.decision, finalizedAt: null };
    const next: Session = {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      intent: snap.intent,
      model,
      surface: structuredClone(snap.surface),
      snapshots: [],
      turns: [],
    };
    dirty.current = 0;
    setFrozen(null);
    setLibraryOpen(false);
    setAgentError(null);
    remember(next);
  }

  const shown = frozen ?? session;
  const model = shown && ("model" in shown ? shown.model : null);
  const surface = shown && ("surface" in shown ? shown.surface : null);

  return (
    <div className="min-h-dvh overflow-x-clip bg-ink text-paper">
      {session && model && surface ? (
        <Lattice
          session={session}
          model={frozen ? frozen.model : model}
          surface={frozen ? frozen.surface : surface}
          frozen={frozen}
          agentStatus={agentStatus}
          agentError={agentError}
          note={note}
          onNote={setNote}
          onBack={() => {
            requestGen.current += 1;
            setFrozen(null);
            setSession(null);
            sessionRef.current = null;
            setAgentStatus("idle");
          }}
          onLibrary={() => setLibraryOpen(true)}
          onWeight={(id, weight) => edit((current) => withWeight(current, id, weight))}
          onDriver={(id, value) => edit((current) => withDriver(current, id, value))}
          onSelect={(id) => edit((current) => withSelection(current, id))}
          onRationale={(text) => edit((current) => withRationale(current, text))}
          onFinalize={finalize}
          onUnfreeze={() => setFrozen(null)}
          onResume={() => frozen && resume(frozen)}
          onAsk={(message) => {
            const current = sessionRef.current;
            if (!current) return;
            setNote("");
            void ask(current, message, "followup", dirty.current);
          }}
        />
      ) : (
        <Intake
          intent={intent}
          sessions={sessions}
          onIntent={setIntent}
          onBegin={() => begin(intent)}
          onExample={(text) => {
            setIntent(text);
            begin(text);
          }}
          onOpenSession={(item) => {
            sessionRef.current = item;
            setSession(item);
            setFrozen(null);
          }}
          onOpenSnapshot={(item, snap) => {
            sessionRef.current = item;
            setSession(item);
            setFrozen(snap);
          }}
          onLibrary={() => setLibraryOpen(true)}
        />
      )}
      {libraryOpen ? (
        <Library
          sessions={sessions}
          onClose={() => setLibraryOpen(false)}
          onOpenSession={(item) => {
            sessionRef.current = item;
            setSession(item);
            setFrozen(null);
            setLibraryOpen(false);
          }}
          onOpenSnapshot={(item, snap) => {
            sessionRef.current = item;
            setSession(item);
            setFrozen(snap);
            setLibraryOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function Intake({
  intent,
  sessions,
  onIntent,
  onBegin,
  onExample,
  onOpenSession,
  onOpenSnapshot,
  onLibrary,
}: {
  intent: string
  sessions: Session[]
  onIntent: (value: string) => void
  onBegin: () => void
  onExample: (text: string) => void
  onOpenSession: (session: Session) => void
  onOpenSnapshot: (session: Session, snap: Snapshot) => void
  onLibrary: () => void
}) {
  const recent = sessions.flatMap((item) => item.snapshots.map((snap) => ({ item, snap }))).slice(0, 4);
  return (
    <div className="mx-auto grid min-h-dvh max-w-5xl md:grid-cols-2">
      <section className="lattice-grid border-b border-line px-5 py-8 md:border-r md:border-b-0 md:px-10 md:py-16">
        <Mark />
        <p className="mt-6 text-xs tracking-widest text-celadon uppercase md:mt-8">Decision Lattice</p>
        <h1 className="mt-3 max-w-md text-3xl leading-tight font-medium text-paper md:text-4xl">
          判断を、
          <br />
          格子にほどく。
        </h1>
        <p className="mt-5 max-w-md text-base leading-relaxed text-muted">
          一つの問いを、対立する仮説と、動かせる前提と、重みが偏ったときの反証に分けます。スライダーはすぐ計算に反映されます。
        </p>
      </section>
      <section className="flex flex-col px-5 py-6 md:px-10 md:py-16">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-medium">何を決めるか</h2>
          <button type="button" className="min-h-11 text-sm text-muted" onClick={onLibrary}>
            記録
          </button>
        </div>
        <textarea
          data-testid="intent"
          value={intent}
          onChange={(event) => onIntent(event.target.value)}
          maxLength={400}
          rows={4}
          placeholder="例: 来期、このプロダクトの価格を上げるべきか"
          className="mt-3 w-full resize-y rounded-lg border border-line bg-panel px-3 py-3 text-base text-paper placeholder:text-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-celadon"
        />
        <Button className="mt-3" data-testid="begin" disabled={intent.trim().length < 4} onClick={onBegin}>
          探索を始める
        </Button>
        <p className="mt-8 text-xs tracking-widest text-faint">例</p>
        <ul className="mt-2 flex flex-col">
          {EXAMPLES.map((example) => (
            <li key={example}>
              <button
                type="button"
                className="min-h-11 w-full py-2 text-left text-sm leading-relaxed text-muted hover:text-paper"
                onClick={() => onExample(example)}
              >
                {example}
              </button>
            </li>
          ))}
        </ul>
        {sessions[0] ? (
          <div className="mt-6">
            <p className="text-xs tracking-widest text-faint">続き</p>
            <button
              type="button"
              className="mt-2 min-h-11 w-full text-left text-sm text-paper"
              onClick={() => onOpenSession(sessions[0]!)}
            >
              {sessions[0].intent}
            </button>
          </div>
        ) : null}
        {recent.length > 0 ? (
          <div className="mt-6">
            <p className="text-xs tracking-widest text-faint">確定した表面</p>
            <ul className="mt-2">
              {recent.map(({ item, snap }) => (
                <li key={snap.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-baseline justify-between gap-3 text-left"
                    onClick={() => onOpenSnapshot(item, snap)}
                  >
                    <span className="text-sm text-paper">
                      {snap.label}
                      <span className="ml-2 text-muted">{snap.intent}</span>
                    </span>
                    <span className="shrink-0 text-xs text-faint">{formatWhen(snap.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function Lattice({
  session,
  model,
  surface,
  frozen,
  agentStatus,
  agentError,
  note,
  onNote,
  onBack,
  onLibrary,
  onWeight,
  onDriver,
  onSelect,
  onRationale,
  onFinalize,
  onUnfreeze,
  onResume,
  onAsk,
}: {
  session: Session
  model: LatticeModel
  surface: Session["surface"]
  frozen: Snapshot | null
  agentStatus: "idle" | "thinking" | "error"
  agentError: string | null
  note: string
  onNote: (value: string) => void
  onBack: () => void
  onLibrary: () => void
  onWeight: (id: string, weight: number) => void
  onDriver: (id: string, value: number) => void
  onSelect: (id: string) => void
  onRationale: (text: string) => void
  onFinalize: () => void
  onUnfreeze: () => void
  onResume: () => void
  onAsk: (message: string) => void
}) {
  const bias = maxWeight(model);
  const hot = model.counterMode;
  return (
    <div data-testid="lattice">
      <header className="sticky top-0 z-20 border-b border-line bg-ink">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
          <button type="button" className="min-h-11 shrink-0 text-sm text-muted" onClick={onBack}>
            別の問い
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-paper">{session.intent}</p>
            <p className="text-xs text-faint">{model.origin === "agent" ? "エージェント面" : "暫定面"}</p>
          </div>
          <div className="hidden w-28 sm:block">
            <BiasMeter value={bias} hot={hot} />
          </div>
          <button type="button" className="min-h-11 shrink-0 text-sm text-muted" onClick={onLibrary}>
            記録
          </button>
        </div>
        <div className="mx-auto max-w-5xl px-4 pb-3 sm:hidden">
          <BiasMeter value={bias} hot={hot} />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pt-5 pb-36">
        {frozen ? (
          <div className="mb-4 flex flex-col gap-3 rounded-3xl border border-line bg-panel p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted">
              確定時の表面 · {frozen.label} · {formatWhen(frozen.createdAt)}
            </p>
            <div className="flex gap-2">
              <Button variant="quiet" onClick={onUnfreeze}>
                ライブに戻る
              </Button>
              <Button onClick={onResume}>ここから再開</Button>
            </div>
          </div>
        ) : null}
        {agentStatus === "thinking" ? (
          <p className="mb-4 text-sm text-celadon">エージェントが表面を組み直しています</p>
        ) : null}
        {model.decision.finalizedAt && !frozen ? (
          <p className="mb-4 text-sm text-celadon">スナップショットを保存しました。記録から、この表面を再現できます。</p>
        ) : null}
        <SurfaceView
          model={model}
          surface={surface}
          readOnly={!!frozen}
          handlers={{ onWeight, onDriver, onSelect, onRationale, onFinalize }}
        />
      </main>
      {frozen ? null : (
        <form
          className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          onSubmit={(event) => {
            event.preventDefault();
            if (note.trim()) onAsk(note.trim());
          }}
        >
          <div className="mx-auto max-w-5xl px-4 py-3">
            {agentError ? <p className="mb-2 text-sm text-brick">{agentError}</p> : null}
            <div className="mb-2 flex gap-2 overflow-x-auto">
              {FOLLOWUPS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={agentStatus === "thinking"}
                  className="shrink-0 rounded-lg border border-line px-3 py-2 text-sm text-muted disabled:opacity-40"
                  onClick={() => onAsk(item.message)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={note}
                onChange={(event) => onNote(event.target.value)}
                maxLength={300}
                placeholder="前提を変える。例: ダウンサイドはもっと深い"
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-base text-paper placeholder:text-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-celadon"
              />
              <Button type="submit" disabled={agentStatus === "thinking" || note.trim().length === 0}>
                更新
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

function BiasMeter({ value, hot }: { value: number; hot: boolean }) {
  const pct = Math.round(value * 100);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <span className={hot ? "text-xs text-brick" : "text-xs text-faint"}>{hot ? "反証" : "偏り"}</span>
        <span className="text-xs tabular-nums text-paper">{pct}%</span>
      </div>
      <div
        className="relative h-px bg-line"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="最大の重み"
      >
        <div className={hot ? "h-px bg-brick" : "h-px bg-celadon"} style={{ width: `${Math.min(100, pct)}%` }} />
        <span
          className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-faint"
          style={{ left: `${BIAS_THRESHOLD * 100}%` }}
        />
      </div>
    </div>
  );
}

function Library({
  sessions,
  onClose,
  onOpenSession,
  onOpenSnapshot,
}: {
  sessions: Session[]
  onClose: () => void
  onOpenSession: (session: Session) => void
  onOpenSnapshot: (session: Session, snap: Snapshot) => void
}) {
  const snaps = sessions
    .flatMap((item) => item.snapshots.map((snap) => ({ item, snap })))
    .sort((a, b) => b.snap.createdAt.localeCompare(a.snap.createdAt));
  return (
    <div className="fixed inset-0 z-40">
      <button type="button" className="absolute inset-0 bg-ink/80" aria-label="閉じる" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 w-full max-w-md overflow-y-auto border-l border-line bg-ink p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-medium">記録</h2>
          <button type="button" className="min-h-11 text-sm text-muted" onClick={onClose}>
            閉じる
          </button>
        </div>
        <p className="mt-6 text-xs tracking-widest text-faint">進行中</p>
        <ul className="mt-2">
          {sessions.length === 0 ? <li className="text-sm text-muted">まだありません。</li> : null}
          {sessions.map((item) => (
            <li key={item.id}>
              <button type="button" className="min-h-11 w-full py-2 text-left text-sm text-paper" onClick={() => onOpenSession(item)}>
                {item.intent}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-xs tracking-widest text-faint">確定した表面</p>
        <ul className="mt-2">
          {snaps.length === 0 ? <li className="text-sm text-muted">確定すると、ここに表面が残ります。</li> : null}
          {snaps.map(({ item, snap }) => (
            <li key={snap.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-baseline justify-between gap-3 py-2 text-left"
                onClick={() => onOpenSnapshot(item, snap)}
              >
                <span className="text-sm text-paper">
                  {snap.label}
                  <span className="mt-1 block text-muted">{snap.intent}</span>
                </span>
                <span className="shrink-0 text-xs text-faint">{formatWhen(snap.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 text-celadon" aria-hidden="true">
      <path d="M6 24 L16 6 L26 24" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <path d="M10 24 H22" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <circle cx="16" cy="6" r="1.6" fill="currentColor" />
      <circle cx="6" cy="24" r="1.6" fill="currentColor" />
      <circle cx="26" cy="24" r="1.6" fill="currentColor" />
      <circle cx="16" cy="24" r="1.6" fill="var(--color-brick)" />
    </svg>
  );
}

function appendTurns(turns: Turn[], user: string, agent: string): Turn[] {
  return [...turns, { role: "user" as const, text: user }, { role: "agent" as const, text: agent }].slice(-8);
}

function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}
