export const BIAS_THRESHOLD = 0.65;

export type Stance = "lean" | "hold" | "against";
export type RiskSource = "agent" | "engine";
export type Origin = "template" | "agent";
export type AgentMode = "compose" | "updateDataModel" | "updateComponents";

export type Hypothesis = {
  id: string
  title: string
  thesis: string
  stance: Stance
  confidence: number
  weight: number
  base: number
};

export type Driver = {
  id: string
  label: string
  hint: string
  value: number
  unit: string
  effects: Record<string, number>
};

export type Risk = {
  id: string
  hypothesisId: string
  title: string
  counter: string
  because: string
  source: RiskSource
};

export type DecisionState = {
  hypothesisId: string | null
  rationale: string
  finalizedAt: string | null
};

export type LatticeModel = {
  version: 1
  intent: string
  narration: string
  origin: Origin
  hypotheses: Hypothesis[]
  drivers: Driver[]
  risks: Risk[]
  decision: DecisionState
  activeDriverId: string
  counterMode: boolean
};

export type CatalogType =
  | "Column"
  | "Row"
  | "Note"
  | "HypothesisCard"
  | "DriverSlider"
  | "ScenarioChart"
  | "RiskCallout"
  | "DecisionBar";

export type A2Component = {
  id: string
  type: CatalogType
  children?: string[]
  bind?: string
  text?: string
};

export type Surface = {
  root: string
  components: A2Component[]
};

export type Turn = {
  role: "user" | "agent"
  text: string
};

export type Snapshot = {
  id: string
  createdAt: string
  label: string
  intent: string
  model: LatticeModel
  surface: Surface
};

export type Session = {
  id: string
  createdAt: string
  updatedAt: string
  intent: string
  model: LatticeModel
  surface: Surface
  snapshots: Snapshot[]
  turns: Turn[]
};

export type AgentTurnInput = {
  intent: string
  message: string
  phase: "initial" | "followup"
  model: LatticeModel
  surface: Surface
  history: Turn[]
};

export type AgentTurnResult =
  | {
      ok: true
      mode: AgentMode
      narration: string
      model: LatticeModel
      surface: Surface
    }
  | { ok: false; error: string };
