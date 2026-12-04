import { createServerFn } from "@tanstack/react-start";
import { maxWeight } from "@/lib/lattice/model";
import { materialize } from "@/lib/lattice/parse";
import type { AgentTurnInput, AgentTurnResult, LatticeModel, Surface, Turn } from "@/lib/lattice/types";
import systemPrompt from "@/lib/lattice/prompts/system_v1.0.0.md?raw";
import skillPrompt from "@/lib/lattice/prompts/a2ui_skill_v0.9.0.md?raw";
import contextTemplate from "@/lib/lattice/prompts/context_template_v1.0.0.md?raw";

export const composeLattice = createServerFn({ method: "POST" })
  .validator((input: unknown): AgentTurnInput => {
    if (!input || typeof input !== "object") throw new Error("入力が不正です");
    const row = input as Partial<AgentTurnInput>;
    if (!row.model || !row.surface || typeof row.message !== "string") throw new Error("入力が不正です");
    return {
      intent: typeof row.intent === "string" ? row.intent.slice(0, 400) : "",
      message: row.message.slice(0, 400),
      phase: row.phase === "initial" ? "initial" : "followup",
      model: row.model,
      surface: row.surface,
      history: Array.isArray(row.history) ? row.history.slice(-8) : [],
    };
  })
  .handler(async ({ data }): Promise<AgentTurnResult> => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) {
      return { ok: false, error: "エージェントはいま接続できません。暫定の格子のまま探索できます。" };
    }
    if (!data.message.trim()) {
      return { ok: false, error: "伝える内容が空です。" };
    }

    const context = fillContext(data);
    let extra = "";
    let allowFormat = true;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let response: Response;
      try {
        response = await fetch("https://api.x.ai/v1/chat/completions", {
          method: "POST",
          signal: AbortSignal.timeout(25_000),
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: "grok-4.5",
            temperature: 0.3,
            max_tokens: 2200,
            ...(allowFormat ? { response_format: { type: "json_object" } } : {}),
            messages: [
              { role: "system", content: `${systemPrompt}\n\n${skillPrompt}` },
              { role: "user", content: `${context}${extra}` },
            ],
          }),
        });
      } catch {
        return { ok: false, error: "エージェントに届きませんでした。暫定の格子で続けられます。" };
      }

      if (!response.ok) {
        if (allowFormat && response.status === 400) {
          allowFormat = false;
          continue;
        }
        return {
          ok: false,
          error: `エージェントが応答しませんでした。暫定の格子で続けられます。`,
        };
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        extra = "\n\n直前の出力は読めませんでした。スキーマどおりの JSON だけを返してください。";
        continue;
      }

      try {
        const text = messageText(payload);
        const integrated = materialize({ model: data.model, surface: data.surface }, parseLoose(text), data.phase);
        return {
          ok: true,
          mode: integrated.mode,
          narration: integrated.model.narration,
          model: integrated.model,
          surface: integrated.surface,
        };
      } catch {
        extra = "\n\n直前の出力は格子にできませんでした。スキーマどおりの JSON だけを返してください。";
      }
    }

    return { ok: false, error: "エージェントの応答を格子にできませんでした。暫定の面で続けられます。" };
  });

function parseLoose(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced?.[1] ?? trimmed;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("JSON がありません");
  return JSON.parse(raw.slice(start, end + 1)) as unknown;
}

function messageText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const choices = (payload as { choices?: { message?: { content?: unknown } }[] }).choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String((part as { text: unknown }).text);
        return "";
      })
      .join("");
  }
  return "";
}

function fillContext(input: AgentTurnInput): string {
  const compact = compactModel(input.model);
  return contextTemplate
    .replaceAll("{{PHASE}}", input.phase)
    .replaceAll("{{INTENT}}", input.intent)
    .replaceAll("{{COUNTER_MODE}}", String(input.model.counterMode))
    .replaceAll("{{MAX_WEIGHT}}", maxWeight(input.model).toFixed(2))
    .replaceAll("{{ACTIVE_DRIVER}}", input.model.activeDriverId)
    .replaceAll("{{MODEL_JSON}}", JSON.stringify(compact))
    .replaceAll("{{SURFACE_JSON}}", JSON.stringify(compactSurface(input.surface)))
    .replaceAll("{{HISTORY}}", formatHistory(input.history))
    .replaceAll("{{USER_TURN}}", input.message);
}

function compactModel(model: LatticeModel) {
  return {
    intent: model.intent,
    narration: model.narration,
    hypotheses: model.hypotheses,
    drivers: model.drivers,
    risks: model.risks.map(({ source: _source, ...risk }) => risk),
    activeDriverId: model.activeDriverId,
    decision: { hypothesisId: model.decision.hypothesisId },
  };
}

function compactSurface(surface: Surface) {
  return {
    root: surface.root,
    components: surface.components.map((component) => ({
      id: component.id,
      type: component.type,
      bind: component.bind,
      children: component.children,
    })),
  };
}

function formatHistory(turns: Turn[]): string {
  if (turns.length === 0) return "(なし)";
  return turns.map((turn) => `${turn.role}: ${turn.text}`).join("\n");
}
