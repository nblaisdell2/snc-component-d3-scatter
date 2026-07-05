# D3 Scatter Chart — UI Builder custom component

A configurable, multi-series **scatter / bubble chart** for ServiceNow UI Builder,
rendered with [D3.js](https://d3js.org/). The entire look-and-feel is driven by
component properties, so page builders can restyle it from the UI Builder property
panel without touching code. Both axes are **continuous** (numeric or time), with
optional **bubble sizing** (a 3rd dimension encoded as point radius), quadrant /
reference divider lines, per-series **least-squares trend lines**, point labels,
jitter for dense clusters, and click/hover events you can hook.

- **Component tag:** `x-2114311-scatter-chart-uic`
- **Scope:** `x_2114311_scat_0`
- **Renderer:** Seismic (`@servicenow/ui-renderer-snabbdom`) + D3 v7

> **Sibling of the D3 Line / Column charts.** This component shares the family's
> vendor prefix (`x_2114311`). But its data shape is **different** — see
> [Data shape — how it differs from the line/column chart](#data-shape--how-it-differs-from-the-linecolumn-chart).

---

## Project layout

```
src/x-2114311-scatter-chart-uic/
├── index.js        # createCustomElement: properties, view (stable container), lifecycle handlers
├── chart.js        # drawChart(container, props, dispatch) — the D3 rendering
├── sampleData.js   # SAMPLE_SERIES fallback so it renders on drop
├── styles.scss     # host + container sizing, tooltip, point affordances
└── __tests__/
now-ui.json         # UI Builder manifest: properties + actions exposed to authors
now-cli.json        # CLI build config
package.json        # deps incl. d3
scripts/verify_chart.mjs  # headless render harness (no instance needed)
server/             # platform-side Script Include + Data Transform sources (see below)
```

D3 owns the SVG imperatively. The Seismic view renders only a single `.sc-root`
div; the chart is (re)drawn from the `COMPONENT_RENDERED` / `COMPONENT_DOM_READY`
lifecycle actions, and a `ResizeObserver` redraws it when the UI Builder slot
resizes. This keeps snabbdom's virtual DOM and D3's direct DOM mutation on
separate elements.

---

## Develop & deploy

> Requires the `snc` CLI with the `ui-component` extension and a configured
> connection profile.

```powershell
# One-time: install the CLI and point it at your instance
npm install -g @servicenow/cli
snc configure profile set            # enter instance URL + credentials

# Install JS deps for this project
npm install

# Local dev harness (hot-reloading), opens example/element.js
snc ui-component develop --open

# Build the deployable update set XML without contacting the instance
snc ui-component generate-update-set --offline

# Build and push the component to the connected instance
snc ui-component deploy
```

After deploying, open **UI Builder -> add component -> "D3 Scatter Chart"**
(category _Primitives_). Bind `series` to a data resource (or leave it empty to
show sample data), tune the look-and-feel in the property panel, and wire the
events under the component's **Events** section.

---

## Data shape — how it differs from the line/column chart

This is the key difference in the family. **Line and column charts** plot one
**categorical** axis against one **value** axis, so their point is `{ label, value }`:

```jsonc
// LINE / COLUMN chart series (one categorical axis + one value axis)
[
  {
    "name": "Submitted",
    "color": "#2E93fA",
    "data": [
      { "label": "Jan", "value": 44 },
      { "label": "Feb", "value": 55 },
    ],
  },
]
```

A **scatter / bubble chart** plots **two continuous** axes against each other, so
its point is `{ x, y }`, with an optional 3rd `r` dimension (bubble radius) and an
optional `label` (the point identity):

```jsonc
// SCATTER / BUBBLE chart series (BOTH axes continuous + optional r/label)
[
  {
    "name": "Team A",
    "color": "#2E93fA",
    "data": [
      { "x": 12, "y": 44, "r": 5, "label": "INC0012" },
      { "x": 25, "y": 61, "r": 14, "label": "INC0025" },
    ],
  },
]
```

|                | Line / Column point                      | Scatter / Bubble point                  |
| -------------- | ---------------------------------------- | --------------------------------------- |
| Axes           | 1 category (`label`) + 1 value (`value`) | **2 continuous** (`x`, `y`)             |
| 3rd dimension  | —                                        | optional `r` (bubble radius value)      |
| Point identity | the `label` (also the x position)        | optional `label` (tooltip + click only) |
| X spacing      | evenly-spaced categories                 | true proportional / time spacing        |

Notes:

- `x` and `y` are **numeric**. When **Data · X-axis type** is **Time**, `x` may be
  an ISO date string (e.g. `"2025-01-01"`) or an epoch-ms number.
- `r` is optional. It is only used when **Points · Bubble sizing** is on, where it
  is mapped through a size scale (square-root by default so bubble _area_ is
  proportional to `r`).
- `label` is optional; it appears in the tooltip and is returned by
  `POINT_CLICKED` / `POINT_HOVERED`.
- Leave `series` empty/unbound to render the built-in sample data.

The **`D3ScatterData`** server transform (in `server/`) produces exactly this
shape from platform data. Because the shape differs from `{ label, value }`, the
scatter chart has its **own** Script Include — it does not reuse the line/column
`D3ChartData`.

---

## Feeding data from the platform (Data Transform)

You rarely want to hand-write `series`. The recommended pattern turns real table
data into scatter `series` JSON **on the server** and binds it straight to
_Data · Series data_. All transform logic lives in a reusable **Script Include**
(`server/D3ScatterData.js`); a **Transform data resource** calls it and exposes
its output to UI Builder.

```
Rows / GlideAggregate ─▶ D3ScatterData (Script Include) ─▶ Transform data resource
                                                                │ @data.<name>.output
                                                                ▼
                                                      Data · Series data
```

`D3ScatterData` has two entry points:

- **`fromRows(rows, cfg)`** (the shipped default transform) — reshape an array of
  already-fetched rows (e.g. a "Look up records" output) into x/y(/r) series.
  `cfg`: `xField`, `yField`, `rField?`, `seriesField?`, `labelField?`,
  `seriesName?`, `xIsDate?`, `colors?`.
- **`fromAggregate(cfg)`** — one x/y point per group via GlideAggregate (e.g.
  `count` vs `avg(value)` per category). `cfg`: `table`, `filter?`, `groupField`,
  `seriesField?`, `xMetric`, `xField?`, `yMetric`, `yField?`, `rMetric?`,
  `rField?`, `useDisplayValue?`, `colors?`. Best-effort.

Full setup (Script Include + data resource + the required **execute ACL**) is in
**`server/README.md`**.

---

## Properties

All properties are configured in the UI Builder panel. Labels are section-prefixed
(`Section · Property`) to emulate the native Data Visualization layout.

### Data

| Property    | `name`      | Default     | Description                                            |
| ----------- | ----------- | ----------- | ------------------------------------------------------ |
| Series data | `series`    | sample data | `[ { name, color?, data:[ { x, y, r?, label? } ] } ]`. |
| X-axis type | `xAxisType` | `Linear`    | **Linear** (numeric x) or **Time** (date x).           |

### Header & border

| Property                      | `name`                                         | Default             |
| ----------------------------- | ---------------------------------------------- | ------------------- |
| Title                         | `chartTitle`                                   | `Effort vs. Impact` |
| Title font size / color       | `titleFontSize` / `titleColor`                 | `18` / `#374151`    |
| Width                         | `componentWidth`                               | `50%`               |
| Padding                       | `componentPadding`                             | `12px`              |
| Background color              | `backgroundColor`                              | `transparent`       |
| Border color / width / radius | `borderColor` / `borderWidth` / `borderRadius` | blank / `0` / `0`   |

### Display

| Property                              | `name`                                                       | Default                            |
| ------------------------------------- | ------------------------------------------------------------ | ---------------------------------- |
| Chart height (px)                     | `chartHeight`                                                | `360`                              |
| Base font family                      | `fontFamily`                                                 | blank (inherit)                    |
| Drop shadow / color / blur            | `dropShadow` / `shadowColor` / `shadowBlur`                  | `false` / `rgba(0,0,0,0.25)` / `4` |
| Hover highlight                       | `hoverHighlight`                                             | `true`                             |
| Hover color                           | `hoverColor`                                                 | blank (auto-brighten)              |
| Dim others on hover                   | `hoverDimOthers`                                             | `false`                            |
| Animate                               | `animate`                                                    | `true` (points scale in)           |
| Animation duration / easing / stagger | `animationDuration` / `animationEasing` / `animationStagger` | `800` / `cubicOut` / `0`           |

### Points

| Property                | `name`                                  | Default                   | Description                           |
| ----------------------- | --------------------------------------- | ------------------------- | ------------------------------------- |
| Shape                   | `pointShape`                            | `Circle`                  | Circle / Square / Diamond / Triangle. |
| Base size (radius px)   | `pointSize`                             | `6`                       | Radius when bubble sizing is off.     |
| Fill opacity            | `pointOpacity`                          | `0.8`                     | Lower helps dense overlapping points. |
| Outline width / color   | `pointStrokeWidth` / `pointStrokeColor` | `1` / blank (darker fill) |                                       |
| Bubble sizing (use `r`) | `bubbleSizing`                          | `false`                   | Map `r` to radius (bubble chart).     |
| Bubble min / max radius | `bubbleMinRadius` / `bubbleMaxRadius`   | `4` / `28`                |                                       |
| Bubble scale            | `bubbleScaleType`                       | `Square root`             | Sqrt (area-true) or Linear.           |
| Jitter (px)             | `jitter`                                | `0`                       | Random spread for dense clusters.     |

### Colors

| Property              | `name`            | Default                                                                 |
| --------------------- | ----------------- | ----------------------------------------------------------------------- |
| Use per-series colors | `useSeriesColors` | `true`                                                                  |
| Color scheme          | `colorScheme`     | `Custom` (+ Category10/Tableau10/Set2/Set3/Paired/Dark2/Pastel1/Accent) |
| Color palette         | `colorPalette`    | `["#2E93fA","#66DA26","#546E7A","#E91E63","#FF9800","#9C27B0"]`         |

### X-axis

| Property          | `name`           | Default   | Description                                  |
| ----------------- | ---------------- | --------- | -------------------------------------------- |
| Title             | `xAxisLabel`     | blank     |                                              |
| Tick format       | `xAxisFormat`    | blank     | d3-format (linear) or d3-time-format (time). |
| Scale type        | `xScaleType`     | `Linear`  | Linear / Log / Sqrt (ignored for Time).      |
| Minimum / Maximum | `xMin` / `xMax`  | automatic |                                              |
| Tick count        | `xTickCount`     | `6`       |                                              |
| Show gridlines    | `showXGridlines` | `true`    | Vertical gridlines.                          |

### Y-axis

| Property               | `name`                        | Default            | Description                  |
| ---------------------- | ----------------------------- | ------------------ | ---------------------------- |
| Title                  | `yAxisLabel`                  | blank              |                              |
| Scale type             | `yScaleType`                  | `Linear`           | Linear / Log / Sqrt.         |
| Minimum / Maximum      | `yMin` / `yMax`               | automatic          |                              |
| Tick count             | `yTickCount`                  | `5`                |                              |
| Label format           | `yAxisFormat`                 | blank              | d3-format for y tick labels. |
| Show gridlines / color | `showGridlines` / `gridColor` | `true` / `#e5e7eb` | Horizontal gridlines.        |

### Axes (shared)

| Property           | `name`                            | Default      |
| ------------------ | --------------------------------- | ------------ |
| Line color         | `axisColor`                       | `#6b7280`    |
| Text color         | `axisTextColor`                   | `#6b7280`    |
| Font size / family | `axisFontSize` / `axisFontFamily` | `12` / blank |

### Trend line

| Property        | `name`           | Default | Description                               |
| --------------- | ---------------- | ------- | ----------------------------------------- |
| Show trend line | `showTrendLine`  | `false` | Per-series least-squares regression line. |
| Color           | `trendLineColor` | blank   | Blank = each series' own color.           |

### Quadrant

| Property               | `name`          | Default   | Description                             |
| ---------------------- | --------------- | --------- | --------------------------------------- |
| Vertical divider (x)   | `quadrantX`     | blank     | A number, or `avg`/`mean`. Blank = off. |
| Horizontal divider (y) | `quadrantY`     | blank     | A number, or `avg`/`mean`. Blank = off. |
| Divider color          | `quadrantColor` | `#9ca3af` |                                         |

### Legend

| Property                   | `name`              | Default                         |
| -------------------------- | ------------------- | ------------------------------- |
| Show legend                | `showLegend`        | `true`                          |
| Position                   | `legendPosition`    | `Bottom` (Top / Right / Bottom) |
| Font size                  | `legendFontSize`    | `12`                            |
| Clickable to toggle series | `legendInteractive` | `false`                         |

### Data label

| Property    | `name`          | Default | Description                        |
| ----------- | --------------- | ------- | ---------------------------------- |
| Show labels | `showLabels`    | `false` | Text next to each point.           |
| Label field | `labelField`    | `label` | Which point key supplies the text. |
| Font size   | `labelFontSize` | `11`    |                                    |

### Tooltip

| Property                | `name`                                   | Default                           | Description                                                                                                                                                                                                      |
| ----------------------- | ---------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show tooltip            | `showTooltip`                            | `true`                            |                                                                                                                                                                                                                  |
| Template                | `tooltipTemplate`                        | `<strong>{label}</strong>…`       | Tokens: `{label}`, `{x}`, `{y}`, `{r}`, `{formattedX}`, `{formattedY}`, `{seriesName}`, `{seriesIndex}`, `{pointIndex}`, `{swatch}`, `{color}`, plus any custom point key. Interpolated values are HTML-escaped. |
| Follow cursor           | `tooltipFollowCursor`                    | `true`                            |                                                                                                                                                                                                                  |
| Background / Text color | `tooltipBackground` / `tooltipTextColor` | `rgba(17,24,39,0.92)` / `#ffffff` |                                                                                                                                                                                                                  |
| Font size               | `tooltipFontSize`                        | `12`                              |                                                                                                                                                                                                                  |

---

## Events (actions)

| Action          | When                                      | Payload                                                           |
| --------------- | ----------------------------------------- | ----------------------------------------------------------------- |
| `CHART_CLICKED` | Click anywhere on the chart (not a point) | `seriesCount`, `pointCount`                                       |
| `POINT_CLICKED` | Click a data point (drill-in)             | `seriesName`, `label`, `x`, `y`, `r`, `seriesIndex`, `pointIndex` |
| `POINT_HOVERED` | Hover a data point                        | `seriesName`, `label`, `x`, `y`                                   |

In UI Builder, add an event handler on (for example) `POINT_CLICKED` to navigate,
open a record, or set a page parameter using the payload of the clicked point.

---

## Verify without an instance

`chart.js` imports only d3 submodules, so it can be bundled and run headless:

```bash
node scripts/verify_chart.mjs --chart src/x-2114311-scatter-chart-uic/chart.js
```

The harness esbuild-bundles the renderer with real d3, runs `drawChart` in jsdom
across 55 property scenarios (defaults, bubble sizing, time axis, log/sqrt scales,
trend line, quadrant lines, jitter, point labels, every shape, animate off,
interactive legend, negative coords, single point, empty series, degenerate
data, …) and asserts an `<svg>` is produced with no exceptions. Deps (d3@7, jsdom,
esbuild) auto-install into a temp dir on first run.
