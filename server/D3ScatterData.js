/**
 * D3ScatterData — Script Include (global, accessible from all application scopes)
 * ---------------------------------------------------------------------------
 * Reusable transform that turns platform data into the JSON shape expected by
 * the x-2114311-scatter-chart-uic component's "Data · Series data" property:
 *
 *   [ { name: "<series>", color?: "#hex",
 *       data: [ { x, y, r?, label? }, ... ] }, ... ]
 *
 * NOTE on the data shape: this differs from the D3 Line/Column charts. Those
 * charts use { label, value } points (one categorical axis + one value axis).
 * The SCATTER chart uses { x, y } points with BOTH axes continuous, plus an
 * optional `r` (a 3rd dimension mapped to bubble radius) and an optional `label`
 * (the point identity, surfaced in the tooltip + click events). So this Script
 * Include is a SEPARATE one from D3ChartData — it emits x/y points, not
 * label/value points.
 *
 * Two entry points:
 *   - fromRows(rows, cfg)   : reshape an array of already-fetched plain objects
 *                             (e.g. a "Look up records" data resource output)
 *                             into scatter series, grouping by an optional
 *                             series field.
 *   - fromAggregate(cfg)    : GlideAggregate producing one x/y point per group
 *                             (e.g. count vs avg(value) per category), optionally
 *                             split into series by a second field. Best-effort.
 *
 * Written in ES5 for broad scoped/global compatibility (no let/const/arrow funcs
 * or template literals).
 */
var D3ScatterData = Class.create();
D3ScatterData.prototype = {
	initialize: function () {},

	/**
	 * Reshape an array of plain objects into scatter series JSON.
	 * cfg: {
	 *   xField   (required) : the numeric/date x value source
	 *   yField   (required) : the numeric y value source
	 *   rField?            : the bubble radius value source (omit for no bubbles)
	 *   seriesField?       : split rows into multiple series by this field
	 *   labelField?        : per-point label/identity (defaults to xField)
	 *   seriesName?        : series name when no seriesField (default 'Series 1')
	 *   colors?            : array ["#..", ..] or map { "<series>": "#.." }
	 *   xIsDate?           : when true, pass x through as a date string (Time axis)
	 * }
	 */
	fromRows: function (rows, cfg) {
		cfg = cfg || {};
		rows = rows || [];
		var xField = this._str(cfg.xField);
		var yField = this._str(cfg.yField);
		if (!xField || !yField) {
			return [];
		}
		var rField = this._str(cfg.rField);
		var seriesField = this._str(cfg.seriesField);
		var labelField = this._str(cfg.labelField) || xField;
		var defaultSeriesName = this._str(cfg.seriesName) || "Series 1";
		var xIsDate = cfg.xIsDate === true || cfg.xIsDate === "true";

		var seriesOrder = [];
		var seriesSeen = {};
		var buckets = {};

		for (var i = 0; i < rows.length; i++) {
			var row = rows[i] || {};
			var xRaw = this._readField(row, xField);
			var yNum = parseFloat(this._readField(row, yField));
			if (isNaN(yNum)) {
				continue;
			}
			var point = { y: yNum };
			point.x = xIsDate ? this._dateStr(xRaw) : this._numOrNull(xRaw);
			if (point.x === null) {
				continue;
			}
			if (rField) {
				var rNum = parseFloat(this._readField(row, rField));
				if (!isNaN(rNum)) {
					point.r = rNum;
				}
			}
			if (labelField) {
				var lbl = this._readField(row, labelField);
				if (lbl !== "" && lbl !== null && lbl !== undefined) {
					point.label = "" + lbl;
				}
			}

			var sLabel = seriesField
				? this._readField(row, seriesField)
				: defaultSeriesName;
			sLabel =
				this._blank(sLabel) === "(empty)"
					? defaultSeriesName
					: this._blank(sLabel);
			if (!seriesSeen[sLabel]) {
				seriesSeen[sLabel] = true;
				seriesOrder.push(sLabel);
				buckets[sLabel] = [];
			}
			buckets[sLabel].push(point);
		}

		return this._assemble(seriesOrder, buckets, cfg);
	},

	/**
	 * Aggregate a table into scatter series — one x/y point per group, where x and
	 * y come from two different aggregates over a grouping field. Best-effort:
	 * GlideAggregate exposes one aggregate per (group) row, so we run it grouped by
	 * `groupField` (and optional `seriesField`) and read both the X aggregate and
	 * the Y aggregate per group.
	 *
	 * cfg: {
	 *   table       (required)
	 *   filter?                : encoded query
	 *   groupField  (required) : field whose distinct values become the points
	 *   seriesField?           : optional second group field -> multiple series
	 *   xMetric     (default 'count') : count | sum | avg | min | max
	 *   xField?                : numeric field for xMetric (required if xMetric!=count)
	 *   yMetric     (default 'avg')   : count | sum | avg | min | max
	 *   yField?                : numeric field for yMetric (required if yMetric!=count)
	 *   rMetric?               : optional bubble metric (count|sum|avg|min|max)
	 *   rField?                : numeric field for rMetric
	 *   useDisplayValue (default true) : label points by group display value
	 *   colors?                : array or { "<series>": "#.." } map
	 * }
	 */
	fromAggregate: function (cfg) {
		cfg = cfg || {};
		var table = this._str(cfg.table);
		var groupField = this._str(cfg.groupField);
		if (!table || !groupField) {
			return [];
		}
		var seriesField = this._str(cfg.seriesField);
		var xMetric = (this._str(cfg.xMetric) || "count").toLowerCase();
		var yMetric = (this._str(cfg.yMetric) || "avg").toLowerCase();
		var rMetric = (this._str(cfg.rMetric) || "").toLowerCase();
		var xField = this._str(cfg.xField);
		var yField = this._str(cfg.yField);
		var rField = this._str(cfg.rField);
		var useDisplay =
			cfg.useDisplayValue !== false && cfg.useDisplayValue !== "false";

		if (xMetric !== "count" && !xField) {
			return [];
		}
		if (yMetric !== "count" && !yField) {
			return [];
		}
		if (rMetric && rMetric !== "count" && !rField) {
			rMetric = "";
		}

		var ga = new GlideAggregate(table);
		if (this._str(cfg.filter)) {
			ga.addEncodedQuery(cfg.filter);
		}
		ga.groupBy(groupField);
		if (seriesField) {
			ga.groupBy(seriesField);
		}
		this._addMetric(ga, xMetric, xField);
		this._addMetric(ga, yMetric, yField);
		if (rMetric) {
			this._addMetric(ga, rMetric, rField);
		}
		ga.orderBy(groupField);
		ga.query();

		var defaultSeriesName = this._str(cfg.seriesName) || "Series 1";
		var seriesOrder = [];
		var seriesSeen = {};
		var buckets = {};

		while (ga.next()) {
			var label = useDisplay
				? ga.getDisplayValue(groupField)
				: ga.getValue(groupField);
			var xVal = this._getMetric(ga, xMetric, xField);
			var yVal = this._getMetric(ga, yMetric, yField);
			if (isNaN(xVal) || isNaN(yVal)) {
				continue;
			}
			var point = { x: xVal, y: yVal };
			if (label !== "" && label !== null && label !== undefined) {
				point.label = "" + label;
			}
			if (rMetric) {
				var rVal = this._getMetric(ga, rMetric, rField);
				if (!isNaN(rVal)) {
					point.r = rVal;
				}
			}

			var sLabel = defaultSeriesName;
			if (seriesField) {
				sLabel = useDisplay
					? ga.getDisplayValue(seriesField)
					: ga.getValue(seriesField);
			}
			sLabel =
				this._blank(sLabel) === "(empty)"
					? defaultSeriesName
					: this._blank(sLabel);
			if (!seriesSeen[sLabel]) {
				seriesSeen[sLabel] = true;
				seriesOrder.push(sLabel);
				buckets[sLabel] = [];
			}
			buckets[sLabel].push(point);
		}

		return this._assemble(seriesOrder, buckets, cfg);
	},

	// ----- internals -------------------------------------------------------

	_addMetric: function (ga, metric, field) {
		if (metric === "count") {
			ga.addAggregate("COUNT");
		} else {
			ga.addAggregate(metric.toUpperCase(), field);
		}
	},

	_getMetric: function (ga, metric, field) {
		var v;
		if (metric === "count") {
			v = parseInt(ga.getAggregate("COUNT"), 10);
		} else {
			v = parseFloat(ga.getAggregate(metric.toUpperCase(), field));
		}
		return v;
	},

	_assemble: function (seriesOrder, buckets, cfg) {
		var parsedColors = this._parseColors(cfg.colors);
		var out = [];
		for (var k = 0; k < seriesOrder.length; k++) {
			var sLabel = seriesOrder[k];
			var entry = { name: String(sLabel), data: buckets[sLabel] };
			var color = this._colorFor(parsedColors, sLabel, k);
			if (color) {
				entry.color = color;
			}
			out.push(entry);
		}
		return out;
	},

	_numOrNull: function (raw) {
		if (raw === undefined || raw === null || raw === "") {
			return null;
		}
		var n = parseFloat(raw);
		return isNaN(n) ? null : n;
	},

	_dateStr: function (raw) {
		if (raw === undefined || raw === null || raw === "") {
			return null;
		}
		// pass through a date string; the component parses ISO/date strings.
		// GlideDateTime-ish strings ("2025-01-01 00:00:00") parse fine client-side.
		return "" + raw;
	},

	_parseColors: function (colors) {
		if (!colors) {
			return null;
		}
		if (typeof colors === "string") {
			var s = colors.replace(/^\s+|\s+$/g, "");
			if (!s) {
				return null;
			}
			try {
				colors = JSON.parse(s);
			} catch (e) {
				colors = s.split(",");
				for (var i = 0; i < colors.length; i++) {
					colors[i] = colors[i].replace(/^\s+|\s+$/g, "");
				}
			}
		}
		if (Object.prototype.toString.call(colors) === "[object Array]") {
			return { type: "array", value: colors };
		}
		if (typeof colors === "object") {
			return { type: "map", value: colors };
		}
		return null;
	},

	_colorFor: function (parsed, label, index) {
		if (!parsed) {
			return null;
		}
		if (parsed.type === "array") {
			if (!parsed.value.length) {
				return null;
			}
			return parsed.value[index % parsed.value.length];
		}
		if (parsed.type === "map") {
			return parsed.value[label] || null;
		}
		return null;
	},

	_readField: function (obj, field) {
		if (!field) {
			return "";
		}
		var v = obj[field];
		if (v && typeof v === "object") {
			if (typeof v.getDisplayValue === "function") {
				return v.getDisplayValue();
			}
			if (v.displayValue !== undefined) {
				return v.displayValue;
			}
			if (v.value !== undefined) {
				return v.value;
			}
		}
		return v === undefined || v === null ? "" : v;
	},

	_str: function (v) {
		return v === undefined || v === null
			? ""
			: ("" + v).replace(/^\s+|\s+$/g, "");
	},

	_blank: function (v) {
		var s = v === undefined || v === null ? "" : "" + v;
		return s === "" ? "(empty)" : s;
	},

	type: "D3ScatterData",
};
