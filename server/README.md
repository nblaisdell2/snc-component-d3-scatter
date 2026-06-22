# server/

Platform-side sources for binding real data to the **D3 Scatter Chart** component.
Create these as records on the instance — they are **NOT** shipped by
`snc ui-component deploy`; the files here are the version-controlled source.

The scatter chart's data contract is `[ { name, color?, data: [ { x, y, r?, label? } ] } ]`
— **both axes continuous**, with an optional `r` (bubble size) and `label`
(point identity). This is a different shape from the line/column charts'
`{ label, value }` points, so the scatter chart has its **own** Script Include,
`D3ScatterData` (it does not reuse `D3ChartData`).

| File | What it is |
|---|---|
| `D3ScatterData.js` | Script Include — `fromRows()` and `fromAggregate()` producing x/y(/r) scatter series |
| `d3-scatter-chart-data.transform.js` | Transform data resource script (delegates to `fromRows` on `input.rows`) |
| `d3-scatter-chart-data.properties.json` | The data resource's input definitions (bare JSON array) |
| `sanity-test.background.js` | Background script to verify the series shape before wiring it into a page |

## Setup (one time)

1. **Create the Script Include.** *System Definition -> Script Includes -> New*.
   Name it `D3ScatterData`, set **Accessible from = All application scopes**,
   **Client callable = false**, and paste `D3ScatterData.js`. Save.

2. **Create the Transform data resource.** In UI Builder: **Add data resource ->
   Transform** (creates a `sys_ux_data_broker_transform` record).
   - Name it e.g. `D3 Scatter Chart Data`, leave **Mutates server data**
     unchecked (read-only).
   - Paste `d3-scatter-chart-data.transform.js` into the **Script** field.
   - Paste the **bare JSON array** from `d3-scatter-chart-data.properties.json`
     into the **Properties** field. It must be just the `[ ... ]` array — if it is
     wrapped in an object or carries a `"readOnly"` entry, the config panel stays
     blank and **Add** is disabled.

3. **Create the execute ACL** (required — the resource fails silently otherwise,
   with "ACL failed for databroker"):
   - Get the data broker's **sys_id**: `sys_ux_data_broker_transform.list` -> open
     the record -> copy sys_id.
   - **Elevate roles:** profile menu -> **Elevate role** -> **security_admin**.
   - **System Security -> Access Control (ACL) -> New**:
     - **Type** = `ux_data_broker`
     - **Operation** = `execute`
     - **Name** = paste the data broker **sys_id** (click the padlock to switch
       Name to free text)
     - **Active** = true
     - Add **one** permissive criterion (newer instances reject a fully empty
       ACL): Security Attribute **`UserIsAuthenticated`** (any logged-in user), a
       specific role, or Advanced script `answer = gs.isLoggedIn();`.
   - **Submit**, then reload UI Builder.

4. **Bind the output** in UI Builder: the component's *Data · Series data* property
   -> `@data.<data_resource_name>.output`.

## Feeding rows (default transform: `fromRows`)

The shipped `transform.js` delegates to `fromRows(input.rows, input)`. Bind a
**"Look up records"** data resource to the resource's `rows` input (e.g.
`@data.look_up_records.results`), then map the fields:

- `xField` (required) — numeric x value (or a date field with `xIsDate` on for a
  Time axis).
- `yField` (required) — numeric y value.
- `rField` (optional) — bubble radius value (turn on the component's
  *Points · Bubble sizing*).
- `seriesField` (optional) — split rows into colored series.
- `labelField` (optional) — point identity for tooltips/clicks (defaults to
  `xField`).
- `colors` (optional) — array or `{ "<series>": "#hex" }` map.

## Aggregating a table instead (`fromAggregate`)

To plot one x/y point per group straight from a table, change the transform body
to `return new global.D3ScatterData().fromAggregate(input);` and expose the
`fromAggregate` inputs (`table`, `filter`, `groupField`, `seriesField`, `xMetric`,
`xField`, `yMetric`, `yField`, `rMetric`, `rField`, `useDisplayValue`, `colors`).
Each distinct value of `groupField` becomes one point: its x is the `xMetric`
(e.g. `count`) and its y is the `yMetric` (e.g. `avg` of `yField`). `fromAggregate`
is best-effort — it relies on GlideAggregate returning one row per group, so it
fits "metric vs metric per category" charts well; for arbitrary per-record x/y
pairs use `fromRows`.

## Verify the shape first

Run `sanity-test.background.js` in **Scripts - Background (Global scope)** and
check the logged JSON matches `[ { name, color?, data:[ { x, y, r?, label? } ] } ]`
before binding it into a page.
