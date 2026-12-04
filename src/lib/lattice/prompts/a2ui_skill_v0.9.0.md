# A2UI skill v0.9.0

応答は JSON オブジェクト一つ。markdown で囲まない。

{
  "mode": "compose" | "updateDataModel" | "updateComponents",
  "narration": "string",
  "hypotheses": [
    {
      "id": "h1",
      "title": "string",
      "thesis": "string",
      "stance": "lean" | "hold" | "against",
      "confidence": 0.5,
      "weight": 1,
      "base": 60
    }
  ],
  "drivers": [
    {
      "id": "d1",
      "label": "string",
      "hint": "string",
      "value": 50,
      "unit": "%",
      "effects": { "h1": 18, "h2": -10 }
    }
  ],
  "risks": [
    {
      "id": "r1",
      "hypothesisId": "h1",
      "title": "string",
      "counter": "string",
      "because": "string"
    }
  ],
  "surface": {
    "root": "root",
    "components": [
      { "id": "root", "type": "Column", "children": ["note", "cards", "drivers", "chart", "decision"] },
      { "id": "note", "type": "Note", "bind": "/narration" },
      { "id": "cards", "type": "Row", "children": ["card-h1"] },
      { "id": "card-h1", "type": "HypothesisCard", "bind": "/hypotheses/h1" },
      { "id": "drivers", "type": "Column", "children": ["slider-d1"] },
      { "id": "slider-d1", "type": "DriverSlider", "bind": "/drivers/d1" },
      { "id": "chart", "type": "ScenarioChart", "bind": "/chart" },
      { "id": "decision", "type": "DecisionBar", "bind": "/decision" }
    ]
  }
}

updateDataModel のとき hypotheses/drivers/risks のうち変わるものだけでもよいが、返す配列は完全な置換になる。変えない配列は null。
updateComponents のとき hypotheses, drivers, risks は null。surface は必須。
compose のとき surface を省略しない。

使える type は次だけ:
Column, Row, Note, HypothesisCard, DriverSlider, ScenarioChart, RiskCallout, DecisionBar

バインド:
- HypothesisCard → /hypotheses/{id}
- DriverSlider → /drivers/{id}
- RiskCallout → /risks/{id}
- ScenarioChart → /chart
- DecisionBar → /decision
- Note → /narration
Column と Row は children に他コンポーネントの id を並べる。root はそのどちらか。

id は英小文字・数字・ハイフンのみ。日本語を id にしない。
RiskCallout は surface に入れなくてよい。重みが閾値を超えたときクライアントが挿入する。
