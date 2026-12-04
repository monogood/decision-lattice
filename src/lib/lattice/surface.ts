import type { A2Component, CatalogType, Driver, Hypothesis, LatticeModel, Risk, Surface } from "@/lib/lattice/types";

const TYPES = new Set<CatalogType>([
  "Column",
  "Row",
  "Note",
  "HypothesisCard",
  "DriverSlider",
  "ScenarioChart",
  "RiskCallout",
  "DecisionBar",
]);

export function defaultSurface(model: LatticeModel): Surface {
  const components: A2Component[] = [{ id: "note", type: "Note", bind: "/narration" }];
  const rootChildren = ["note"];

  const cardIds = model.hypotheses.map((h) => {
    const id = `card-${h.id}`;
    components.push({ id, type: "HypothesisCard", bind: `/hypotheses/${h.id}` });
    return id;
  });
  components.push({ id: "cards", type: "Row", children: cardIds });
  rootChildren.push("cards");

  const driverIds = model.drivers.map((d) => {
    const id = `slider-${d.id}`;
    components.push({ id, type: "DriverSlider", bind: `/drivers/${d.id}` });
    return id;
  });
  components.push({ id: "drivers", type: "Column", children: driverIds });
  rootChildren.push("drivers");

  components.push({ id: "chart", type: "ScenarioChart", bind: "/chart" });
  rootChildren.push("chart");
  components.push({ id: "decision", type: "DecisionBar", bind: "/decision" });
  rootChildren.push("decision");
  components.push({ id: "root", type: "Column", children: rootChildren });
  return { root: "root", components };
}

export function hypothesisByBind(model: LatticeModel, bind: string | undefined): Hypothesis | undefined {
  const id = bindId(bind, "hypotheses");
  return id ? model.hypotheses.find((h) => h.id === id) : undefined;
}

export function driverByBind(model: LatticeModel, bind: string | undefined): Driver | undefined {
  const id = bindId(bind, "drivers");
  return id ? model.drivers.find((d) => d.id === id) : undefined;
}

export function riskByBind(model: LatticeModel, bind: string | undefined): Risk | undefined {
  const id = bindId(bind, "risks");
  return id ? model.risks.find((r) => r.id === id) : undefined;
}

function bindId(bind: string | undefined, head: string): string | null {
  if (!bind) return null;
  const parts = bind.split("/").filter(Boolean);
  if (parts[0] !== head || !parts[1]) return null;
  return parts[1];
}

function bindOk(component: A2Component, model: LatticeModel): boolean {
  switch (component.type) {
    case "Column":
    case "Row":
    case "Note":
    case "ScenarioChart":
    case "DecisionBar":
      return true;
    case "HypothesisCard":
      return !!hypothesisByBind(model, component.bind);
    case "DriverSlider":
      return !!driverByBind(model, component.bind);
    case "RiskCallout":
      return model.counterMode && !!riskByBind(model, component.bind);
    default:
      return false;
  }
}

export function repairSurface(surface: Surface | null | undefined, model: LatticeModel): Surface {
  if (!surface || !Array.isArray(surface.components) || surface.components.length === 0) {
    return defaultSurface(model);
  }
  const seen = new Set<string>();
  const prelim = surface.components.filter((component) => {
    if (!component || !TYPES.has(component.type) || !component.id || seen.has(component.id)) return false;
    if (!bindOk(component, model)) return false;
    seen.add(component.id);
    return true;
  });
  const root = prelim.find(
    (component) => component.id === surface.root && (component.type === "Column" || component.type === "Row"),
  );
  if (!root) return defaultSurface(model);
  const ids = new Set(prelim.map((component) => component.id));
  return {
    root: root.id,
    components: prelim.map((component) => ({
      ...component,
      children: component.children?.filter((id) => ids.has(id) && id !== component.id),
    })),
  };
}

export function syncSurface(surface: Surface | null | undefined, model: LatticeModel): Surface {
  const base = repairSurface(surface, model);
  const components: A2Component[] = base.components.map((component) => ({
    ...component,
    children: component.children ? [...component.children] : undefined,
  }));
  const byId = new Map<string, A2Component>(components.map((component) => [component.id, component]));

  if (model.counterMode) {
    const present = new Set(
      components.filter((component) => component.type === "RiskCallout").map((component) => component.bind),
    );
    for (const risk of model.risks) {
      const bind = `/risks/${risk.id}`;
      if (present.has(bind)) continue;
      const id = uniqueId(components, `callout-${risk.id}`);
      const callout: A2Component = { id, type: "RiskCallout", bind };
      components.push(callout);
      byId.set(id, callout);
      const root = byId.get(base.root);
      if (root?.children) {
        const decisionIndex = root.children.findIndex((cid) => byId.get(cid)?.type === "DecisionBar");
        if (decisionIndex >= 0) root.children.splice(decisionIndex, 0, id);
        else root.children.push(id);
      }
    }
  }

  return { root: base.root, components };
}

function uniqueId(components: A2Component[], base: string): string {
  const ids = new Set(components.map((component) => component.id));
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
