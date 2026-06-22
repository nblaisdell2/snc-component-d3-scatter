# CLAUDE.md — D3 Scatter Chart UI component

Context for Claude Code (or any agent) continuing work on this project.

## What this is

A ServiceNow **Next Experience / UI Builder** custom component that renders a
configurable, multi-series **scatter / bubble chart** with D3 v7. It is a sibling
of the **D3 Line Chart** and **D3 Column Chart** components and was built to mirror
their architecture and conventions — but with a different, two-continuous-axis
data shape.

- Component tag: `x-1295779-scatter-chart-uic`  ·  Scope: `x_1295779_scat_0` (scopeName must be ≤ 18 chars)
- Vendor prefix `x_1295779` is shared with the line/column charts.
- CSS class prefix: `sc-` (e.g. `.sc-root`, `.sc-svg`, `.sc-tooltip`, `.sc-point`).

## Architecture (important conventions)

- **Seismic + D3 split.** The snabbdom `view` renders only a single stable
  `<div class="sc-root">`. D3 owns the SVG imperatively.
  `drawChart(container, props, dispatch)` in
  `src/x-1295779-scatter-chart-uic/chart.js` fully re-renders on every property
  change. Never mix snabbdom virtual DOM with D3 mutation on the same nodes.
- **Lifecycle** (`index.js`): redraw on `COMPONENT_RENDERED` and
  `COMPONENT_PROPERTY_CHANGED`; a `ResizeObserver` (wired in
  `COMPONENT_DOM_READY`) redraws on width changes only, and skips re-animating so
  the scale-in isn't snapped to its end state. State stashed on the host uses
  `_sc*` keys (`host._scLast`, `host._scWidth`, `host._scResizeObserver`).
- **D3 imports must be NAMED submodule imports** (`import { select } from
  'd3-selection'`), not `import * as d3`. The ServiceNow prod build tree-shakes a
  passed-around namespace object and would strip methods. Only the `d3`
  meta-package is a dependency; submodules resolve through it. Submodules used:
  `d3-selection`, `d3-scale`, `d3-scale-chromatic`, `d3-axis`, `d3-format`,
  `d3-time-format`, `d3-color`, `d3-array`, `d3-ease`.
- **No `d3-transition`.** The scale-in animation grows each point's radius via
  `requestAnimationFrame` (re-rendering each point's `<path>` `d` at an eased
  fraction of its full radius). Don't introduce `d3-transition` — it gets
  tree-shaken out of the prod bundle.
- **Indentation is TABS** in JS (see `.editorconfig`); ESLint uses
  `@tectonic/tectonic/servicenow`.
- **Server files are ES5** (`server/*.js`) — scoped/global ServiceNow
  compatibility (no `let`/arrow funcs/template literals there).

## Files

- `src/x-1295779-scatter-chart-uic/index.js` — `createCustomElement`: property
  defaults + lifecycle.
- `src/x-1295779-scatter-chart-uic/chart.js` — the D3 renderer (the bulk of the
  logic): scales (linear/log/sqrt/time on both axes), bubble size scale, jitter,
  trend lines (least-squares), quadrant dividers, points, labels, tooltip, legend.
- `src/x-1295779-scatter-chart-uic/sampleData.js` — `SAMPLE_SERIES` fallback
  (x/y/r points).
- `src/x-1295779-scatter-chart-uic/styles.scss` — host/container/tooltip styles.
- `now-ui.json` — UI Builder manifest: every property (section-prefixed labels) +
  the `CHART_CLICKED` / `POINT_CLICKED` / `POINT_HOVERED` actions. **Keep this in
  sync with the `properties` block in `index.js` and the prop reads in
  `chart.js` — the three-places rule.** JSON-typed props (`series`,
  `colorPalette`) carry NO `defaultValue` in `now-ui.json`; their default lives in
  `index.js`.
- `scripts/verify_chart.mjs` — headless render harness (55 scenarios).
- `server/` — platform-side sources (Script Include + Data Transform + properties
  JSON + sanity-test). NOT shipped by `snc ui-component deploy`; created as
  platform records on the instance. See `server/README.md`.

## Data contract

`series` = `[ { name, color?, data: [ { x, y, r?, label? } ] } ]`.

**This differs from the line/column charts**, whose points are `{ label, value }`
(one categorical axis + one value axis). A scatter point has **two continuous
axes** (`x`, `y`), an optional 3rd `r` dimension (bubble radius value, mapped
through a size scale when `bubbleSizing` is on), and an optional `label` (point
identity, surfaced in the tooltip and click events). `x` may be an ISO date string
when `xAxisType` is `time`. Because the shape differs, the server side has its own
Script Include `server/D3ScatterData.js` (`fromRows` / `fromAggregate`) — it does
NOT reuse the line/column `D3ChartData`.

## Build / dev / deploy

```bash
npm install
snc ui-component develop --open          # local hot-reload harness (example/element.js)
snc ui-component generate-update-set --offline
snc ui-component deploy                   # push to the connected instance
```
Requires the `snc` CLI (`npm i -g @servicenow/cli`) + a configured profile
(`snc configure profile set`). The CLI needs a real instance connection; it can't
run in a sandbox without one.

## How to verify changes without an instance

`chart.js` imports only d3 submodules, so it can be bundled and run headless:

```bash
node scripts/verify_chart.mjs --chart src/x-1295779-scatter-chart-uic/chart.js
```

It esbuild-bundles `chart.js` with real d3 (`nodePaths` -> the temp
`node_modules`), boots jsdom (stubbing `getBoundingClientRect`,
`requestAnimationFrame`, `performance`, `ResizeObserver`), and runs `drawChart`
across the `SCENARIOS` matrix, asserting an `<svg>` with no exceptions. All 55
scenarios pass as of the initial build. Extend `SCENARIOS` whenever you add a
property or branch. Server logic: load `server/D3ScatterData.js` with
`Class = { create: () => function(){} }` stubbed and exercise `fromRows(...)`
(pure JS; `fromAggregate` needs Glide, verify on the instance via
`server/sanity-test.background.js`).

## If you add a property

Update all THREE places: `now-ui.json` (manifest panel), `index.js` (`properties`
default), and the normalized read in `chart.js`. Add a scenario to
`scripts/verify_chart.mjs`.

## Likely next tasks / ideas

- Add unit tests under `__tests__/` (currently a stub) using the jsdom approach.
- Optional: marginal histograms/density, point clustering, color-by-value (a
  continuous color scale keyed off a 4th field), lasso selection.
- A `D3ScatterData.fromAggregate` is best-effort; flesh out alternative shapes
  (e.g. metric-vs-metric with a breakdown) if needed.
