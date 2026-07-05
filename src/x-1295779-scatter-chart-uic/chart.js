/**
 * D3 scatter / bubble-chart renderer.
 *
 * `drawChart` fully (re)renders the chart into `container` on every call. It owns
 * the SVG subtree imperatively while the Seismic/snabbdom view only provides the
 * stable host container. Re-rendering on each property change keeps the
 * look-and-feel fully driven by the UI Builder property panel.
 *
 * We import the specific d3 functions we use as NAMED imports (rather than
 * `import * as d3`): the ServiceNow production build tree-shakes a namespace
 * object that's passed around, which would strip methods like `select`.
 *
 * No `d3-transition` — it gets tree-shaken out of the prod bundle. The scale-in
 * animation grows each point's radius via requestAnimationFrame instead.
 *
 * dispatch(actionName, payload) emits the custom actions declared in now-ui.json
 * (CHART_CLICKED / POINT_CLICKED / POINT_HOVERED) so page authors can hook them
 * as event handlers in UI Builder.
 */
import { select } from 'd3-selection';
import { scaleLinear, scaleLog, scaleSqrt, scaleTime } from 'd3-scale';
import {
	schemeCategory10, schemeTableau10, schemeSet2, schemeSet3,
	schemePaired, schemeDark2, schemePastel1, schemeAccent
} from 'd3-scale-chromatic';
import { axisBottom, axisLeft } from 'd3-axis';
import { format } from 'd3-format';
import { timeFormat, isoParse } from 'd3-time-format';
import { color } from 'd3-color';
import { extent } from 'd3-array';
import {
	easeLinear, easeCubicOut, easeCubicInOut, easeQuadOut,
	easeExpOut, easeBackOut, easeBounceOut, easeElasticOut
} from 'd3-ease';

// Named categorical schemes selectable via the `colorScheme` property.
const COLOR_SCHEMES = {
	category10: schemeCategory10,
	tableau10: schemeTableau10,
	set2: schemeSet2,
	set3: schemeSet3,
	paired: schemePaired,
	dark2: schemeDark2,
	pastel1: schemePastel1,
	accent: schemeAccent
};

// Easing curves selectable via the `animationEasing` property.
const EASINGS = {
	linear: easeLinear,
	cubicOut: easeCubicOut,
	cubicInOut: easeCubicInOut,
	quadOut: easeQuadOut,
	expOut: easeExpOut,
	backOut: easeBackOut,
	bounceOut: easeBounceOut,
	elasticOut: easeElasticOut
};

const num = (v, fallback) => {
	const n = typeof v === 'string' ? parseFloat(v) : v;
	return Number.isFinite(n) ? n : fallback;
};

const isBlank = (v) => v === undefined || v === null || v === '';

/** Parse a point's `x` into a Date (number = epoch ms, string = ISO/date string). */
const parseDate = (v) => {
	if (v === undefined || v === null || v === '') return null;
	if (typeof v === 'number') return new Date(v);
	if (v instanceof Date) return v;
	const iso = isoParse(String(v));
	if (iso) return iso;
	const d = new Date(String(v));
	return isNaN(d.getTime()) ? null : d;
};

/** Point path centered at (cx,cy) with "radius" r, for the chosen shape. */
const symbolPath = (shape, cx, cy, r) => {
	if (shape === 'square') {
		return `M${cx - r},${cy - r}h${2 * r}v${2 * r}h${-2 * r}z`;
	}
	if (shape === 'diamond') {
		return `M${cx},${cy - r}L${cx + r},${cy}L${cx},${cy + r}L${cx - r},${cy}z`;
	}
	if (shape === 'triangle') {
		return `M${cx},${cy - r}L${cx + r},${cy + r}L${cx - r},${cy + r}z`;
	}
	// circle (default) as an arc path so every point is a uniform <path>
	return `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0z`;
};

/** Deterministic pseudo-random in [-1,1] from a seed, so jitter is stable across redraws. */
const seededOffset = (seed) => {
	const s = Math.sin(seed * 12.9898) * 43758.5453;
	return (s - Math.floor(s)) * 2 - 1;
};

/** Least-squares linear regression over [{x,y}] -> { m, b } or null. */
const linearRegression = (pairs) => {
	const cleaned = pairs.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
	const n = cleaned.length;
	if (n < 2) return null;
	let sx = 0;
	let sy = 0;
	let sxy = 0;
	let sxx = 0;
	for (let i = 0; i < n; i++) { sx += cleaned[i].x; sy += cleaned[i].y; sxy += cleaned[i].x * cleaned[i].y; sxx += cleaned[i].x * cleaned[i].x; }
	const denom = n * sxx - sx * sx;
	if (denom === 0) return null;
	const m = (n * sxy - sx * sy) / denom;
	const b = (sy - m * sx) / n;
	return { m, b };
};

export function drawChart(container, props, dispatch) {
	// ----- normalize props (values may arrive as strings from the panel) -----
	const legendInteractive = props.legendInteractive === true;
	const allSeries = (Array.isArray(props.series) ? props.series.filter((s) => s && Array.isArray(s.data)) : [])
		.map((s, i) => Object.assign({}, s, { _idx: i }));
	const nameOf = (s) => s.name || `Series ${s._idx + 1}`;
	const hidden = legendInteractive
		? (container.__scHidden instanceof Set ? container.__scHidden : (container.__scHidden = new Set()))
		: new Set();
	const series = allSeries.filter((s) => !hidden.has(nameOf(s)));

	const xAxisType = props.xAxisType === 'time' ? 'time' : 'linear';
	const xScaleType = ['linear', 'log', 'sqrt'].includes(props.xScaleType) ? props.xScaleType : 'linear';
	const yScaleType = ['linear', 'log', 'sqrt'].includes(props.yScaleType) ? props.yScaleType : 'linear';
	const colorScheme = props.colorScheme || 'custom';
	const palette = Array.isArray(props.colorPalette) && props.colorPalette.length
		? props.colorPalette
		: ['#2E93fA', '#66DA26', '#546E7A', '#E91E63', '#FF9800', '#9C27B0'];
	const effectivePalette = (colorScheme !== 'custom' && COLOR_SCHEMES[colorScheme]) ? COLOR_SCHEMES[colorScheme] : palette;
	const useSeriesColors = props.useSeriesColors !== false;

	const xTickCount = Math.max(1, Math.round(num(props.xTickCount, 6)));
	const yTickCount = Math.max(1, Math.round(num(props.yTickCount, 5)));
	const titleFontSize = num(props.titleFontSize, 18);
	const labelFontSize = num(props.labelFontSize, 11);
	const shadowBlur = Math.max(0, num(props.shadowBlur, 4));
	const animationDuration = Math.max(0, num(props.animationDuration, 800));
	const animate = props.animate !== false && animationDuration > 0;
	const animationStagger = Math.max(0, num(props.animationStagger, 0));
	const easeFn = EASINGS[props.animationEasing] || easeCubicOut;

	// point look-and-feel
	const pointShape = ['circle', 'square', 'diamond', 'triangle'].includes(props.pointShape) ? props.pointShape : 'circle';
	const pointSize = Math.max(0.5, num(props.pointSize, 6));
	const pointOpacity = Math.max(0, Math.min(1, num(props.pointOpacity, 0.8)));
	const pointStrokeWidth = Math.max(0, num(props.pointStrokeWidth, 1));
	const pointStrokeColor = props.pointStrokeColor || '';

	// bubble sizing
	const bubbleSizing = props.bubbleSizing === true;
	const bubbleMinRadius = Math.max(0.5, num(props.bubbleMinRadius, 4));
	const bubbleMaxRadius = Math.max(bubbleMinRadius, num(props.bubbleMaxRadius, 28));
	const bubbleScaleType = props.bubbleScaleType === 'linear' ? 'linear' : 'sqrt';

	const jitter = Math.max(0, num(props.jitter, 0));

	const showTrendLine = props.showTrendLine === true;
	const trendLineColor = props.trendLineColor || '';

	// reference line: a number, or 'avg'/'mean' to auto-draw the mean of the (visible) y data
	const refColor = props.referenceLineColor || '#ef4444';
	const refLabel = props.referenceLineLabel || '';

	const showCrosshair = props.showCrosshair !== false;

	const showLabels = props.showLabels === true;
	const labelField = props.labelField || 'label';
	const labelColor = props.labelColor || '';

	const dropShadow = props.dropShadow === true;
	const showGridlines = props.showGridlines !== false;
	const showXGridlines = props.showXGridlines !== false;
	const showLegend = props.showLegend !== false && allSeries.length > 0;
	const hoverHighlight = props.hoverHighlight !== false;
	const hoverDimOthers = props.hoverDimOthers === true;
	const legendPosition = ['top', 'right', 'bottom'].includes(props.legendPosition) ? props.legendPosition : 'bottom';
	const axisColor = props.axisColor || '#6b7280';
	const gridColor = props.gridColor || '#e5e7eb';
	const quadrantColor = props.quadrantColor || '#9ca3af';
	const backgroundColor = props.backgroundColor || 'transparent';
	const fontFamily = props.fontFamily || 'inherit';
	const chartTitle = props.chartTitle || '';
	const xAxisLabel = props.xAxisLabel || '';
	const yAxisLabel = props.yAxisLabel || '';
	const hoverColor = props.hoverColor || '';
	const showTooltip = props.showTooltip !== false;
	const tooltipTemplate = isBlank(props.tooltipTemplate)
		? '<strong>{label}</strong><br/>{swatch}{seriesName}<br/>x: {formattedX} · y: {formattedY}'
		: props.tooltipTemplate;
	const tooltipFollowCursor = props.tooltipFollowCursor !== false;
	const tooltipBackground = props.tooltipBackground || 'rgba(17,24,39,0.92)';
	const tooltipTextColor = props.tooltipTextColor || '#ffffff';
	const tooltipFontSize = num(props.tooltipFontSize, 12);
	const titleColor = props.titleColor || '#374151';
	const axisTextColor = props.axisTextColor || '#6b7280';
	const axisFontSize = num(props.axisFontSize, 12);
	const axisFontFamily = props.axisFontFamily || fontFamily;
	const legendFontSize = num(props.legendFontSize, 12);

	const makeFmt = (spec) => {
		if (isBlank(spec)) return (n) => `${n}`;
		try { return format(spec); } catch (e) { return (n) => `${n}`; }
	};
	const yFmt = makeFmt(props.yAxisFormat);
	const xNumFmt = makeFmt(props.xAxisFormat);
	const tFmt = isBlank(props.xAxisFormat) ? null : timeFormat(props.xAxisFormat);
	// tooltip date formatter for time-x values (independent of the axis tick format)
	const dateFormatSpec = isBlank(props.dateFormat) ? '%b %-d, %Y' : props.dateFormat;
	let fmtDate;
	try { fmtDate = timeFormat(dateFormatSpec); } catch (e) { fmtDate = timeFormat('%b %-d, %Y'); }

	const colorFor = (s, i) => (useSeriesColors && s && s.color ? s.color : effectivePalette[i % effectivePalette.length]);
	const darker = (base) => { const c = color(base); return c ? c.darker(0.7).toString() : base; };
	const hoverStroke = (base) => {
		if (hoverColor) return hoverColor;
		const c = color(base);
		return c ? c.brighter(0.5).toString() : base;
	};

	// ----- clear previous render -----
	const root = select(container);
	root.selectAll('*').remove();

	// ----- dimensions -----
	const rect = container.getBoundingClientRect();
	const measuredW = Math.floor(rect.width) || container.clientWidth || 0;
	const width = Math.max(220, measuredW || 600);
	const height = Math.max(120, num(props.chartHeight, 360));

	// ----- flatten points; compute x (raw value / Date) per point -----
	const allPts = [];
	const pts = series.map((s, si) => {
		const arr = [];
		s.data.forEach((d, pi) => {
			let xv;
			if (xAxisType === 'time') {
				const dt = parseDate(d.x);
				if (!dt) return;
				xv = dt;
			} else {
				xv = num(d.x, NaN);
				if (!Number.isFinite(xv)) return;
			}
			const yv = num(d.y, NaN);
			if (!Number.isFinite(yv)) return;
			const rv = isBlank(d.r) ? null : num(d.r, null);
			const p = {
				xv, y: yv, r: rv, raw: d,
				label: isBlank(d.label) ? '' : String(d.label),
				si, pi,
				seedX: (si + 1) * 131 + pi * 17,
				seedY: (si + 1) * 71 + pi * 29
			};
			arr.push(p);
			allPts.push(p);
		});
		return arr;
	});

	// ----- root svg + click target -----
	const svg = root
		.append('svg')
		.attr('class', 'sc-svg')
		.attr('width', width)
		.attr('height', height)
		.attr('viewBox', `0 0 ${width} ${height}`)
		.style('font-family', fontFamily)
		.style('display', 'block')
		.on('click', () => {
			dispatch('CHART_CLICKED', { seriesCount: series.length, pointCount: allPts.length });
		});

	svg.append('rect')
		.attr('class', 'sc-bg')
		.attr('width', width)
		.attr('height', height)
		.attr('fill', backgroundColor);

	if (dropShadow) {
		const defs = svg.append('defs');
		const filter = defs.append('filter')
			.attr('id', 'sc-shadow')
			.attr('x', '-50%').attr('y', '-50%')
			.attr('width', '200%').attr('height', '200%');
		filter.append('feDropShadow')
			.attr('dx', 0).attr('dy', 1)
			.attr('stdDeviation', shadowBlur)
			.attr('flood-color', props.shadowColor || 'rgba(0,0,0,0.25)');
	}

	if (!series.length || !allPts.length) {
		svg.append('text')
			.attr('x', width / 2).attr('y', height / 2)
			.attr('text-anchor', 'middle')
			.attr('fill', axisColor)
			.style('font-size', `${labelFontSize}px`)
			.text('No data to display');
		return;
	}

	// ----- layout margins -----
	const margin = { top: 12, right: 16, bottom: Math.max(28, axisFontSize + 14), left: Math.max(48, axisFontSize * 3.2) };
	if (chartTitle) margin.top += titleFontSize + 22;
	if (xAxisLabel) margin.bottom += axisFontSize + 10;
	if (yAxisLabel) margin.left += axisFontSize + 8;

	const legendRowH = legendFontSize + 12;
	const allSeriesNames = allSeries.map((s) => nameOf(s));
	const legendItemW = (name) => 18 + name.length * (legendFontSize * 0.62) + 16;
	if (showLegend) {
		if (legendPosition === 'top') margin.top += legendRowH;
		else if (legendPosition === 'bottom') margin.bottom += legendRowH + 12;
		else margin.right += Math.min(180, Math.max(...allSeriesNames.map(legendItemW)) + 8);
	}

	const innerW = Math.max(10, width - margin.left - margin.right);
	const innerH = Math.max(10, height - margin.top - margin.bottom);
	const plot = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

	// ----- bubble size scale -----
	let sizeScale = null;
	if (bubbleSizing) {
		const rVals = allPts.map((p) => p.r).filter((v) => Number.isFinite(v));
		const rDomain = rVals.length ? extent(rVals) : [0, 1];
		if (rDomain[0] === rDomain[1]) { rDomain[0] = 0; if (rDomain[1] === 0) rDomain[1] = 1; }
		sizeScale = (bubbleScaleType === 'linear' ? scaleLinear() : scaleSqrt())
			.domain(rDomain).range([bubbleMinRadius, bubbleMaxRadius]).clamp(true);
	}
	const radiusOf = (p) => {
		if (bubbleSizing && Number.isFinite(p.r) && sizeScale) return sizeScale(p.r);
		return pointSize;
	};

	// ----- x domain / scale -----
	let x;
	if (xAxisType === 'time') {
		const xExtent = extent(allPts, (p) => p.xv);
		let lo = xExtent[0];
		let hi = xExtent[1];
		if (+lo === +hi) { lo = new Date(+lo - 86400000); hi = new Date(+hi + 86400000); }
		x = scaleTime().domain([lo, hi]).range([0, innerW]).nice(xTickCount);
	} else {
		const xExtent = extent(allPts, (p) => p.xv);
		let lo = isBlank(props.xMin) ? xExtent[0] : num(props.xMin, xExtent[0]);
		let hi = isBlank(props.xMax) ? xExtent[1] : num(props.xMax, xExtent[1]);
		if (lo === hi) { lo -= 1; hi += 1; }
		if (xScaleType === 'log') {
			const posMin = Math.min.apply(null, allPts.map((p) => p.xv).filter((v) => v > 0).concat([Infinity]));
			const floor = Number.isFinite(posMin) ? posMin : 1;
			lo = isBlank(props.xMin) ? floor : Math.max(1e-6, num(props.xMin, floor));
			hi = isBlank(props.xMax) ? Math.max(hi, lo * 10) : num(props.xMax, Math.max(hi, lo * 10));
			x = scaleLog().domain([lo, hi]).range([0, innerW]).clamp(true);
		} else if (xScaleType === 'sqrt') {
			x = scaleSqrt().domain([Math.min(0, lo), hi]).range([0, innerW]).clamp(true);
			if (isBlank(props.xMin) && isBlank(props.xMax)) x.nice(xTickCount);
		} else {
			x = scaleLinear().domain([lo, hi]).range([0, innerW]).clamp(true);
			if (isBlank(props.xMin) && isBlank(props.xMax)) x.nice(xTickCount);
		}
	}

	// ----- y domain / scale -----
	const yExtent = extent(allPts, (p) => p.y);
	let yLo = isBlank(props.yMin) ? yExtent[0] : num(props.yMin, yExtent[0]);
	let yHi = isBlank(props.yMax) ? yExtent[1] : num(props.yMax, yExtent[1]);
	if (yLo === yHi) { yLo -= 1; yHi += 1; }
	let y;
	if (yScaleType === 'log') {
		const posMin = Math.min.apply(null, allPts.map((p) => p.y).filter((v) => v > 0).concat([Infinity]));
		const floor = Number.isFinite(posMin) ? posMin : 1;
		const lo = isBlank(props.yMin) ? floor : Math.max(1e-6, num(props.yMin, floor));
		const hi = isBlank(props.yMax) ? Math.max(yHi, lo * 10) : num(props.yMax, Math.max(yHi, lo * 10));
		y = scaleLog().domain([lo, hi]).range([innerH, 0]).clamp(true);
	} else if (yScaleType === 'sqrt') {
		y = scaleSqrt().domain([Math.min(0, yLo), yHi]).range([innerH, 0]).clamp(true);
		if (isBlank(props.yMin) && isBlank(props.yMax)) y.nice(yTickCount);
	} else {
		y = scaleLinear().domain([yLo, yHi]).range([innerH, 0]).clamp(true);
		if (isBlank(props.yMin) && isBlank(props.yMax)) y.nice(yTickCount);
	}

	// pixel position helpers (with optional deterministic jitter)
	const pxOf = (p) => x(p.xv) + (jitter ? seededOffset(p.seedX) * jitter : 0);
	const pyOf = (p) => y(p.y) + (jitter ? seededOffset(p.seedY) * jitter : 0);

	// ----- gridlines -----
	if (showGridlines) {
		const grid = plot.append('g').attr('class', 'sc-grid')
			.call(axisLeft(y).ticks(yTickCount).tickSize(-innerW).tickFormat(''));
		grid.call((g) => g.select('.domain').remove())
			.call((g) => g.selectAll('line').attr('stroke', gridColor).attr('stroke-dasharray', '2,2'));
	}
	if (showXGridlines) {
		const xgrid = plot.append('g').attr('class', 'sc-grid sc-grid-x')
			.attr('transform', `translate(0,${innerH})`)
			.call(axisBottom(x).ticks(xTickCount).tickSize(-innerH).tickFormat(''));
		xgrid.call((g) => g.select('.domain').remove())
			.call((g) => g.selectAll('line').attr('stroke', gridColor).attr('stroke-dasharray', '2,2'));
	}

	// ----- axes -----
	const xAxisGen = axisBottom(x).ticks(xTickCount).tickSizeOuter(0);
	if (xAxisType === 'time' && tFmt) xAxisGen.tickFormat(tFmt);
	else if (xAxisType !== 'time' && !isBlank(props.xAxisFormat)) xAxisGen.tickFormat(xNumFmt);
	const yAxisGen = axisLeft(y).ticks(yTickCount).tickFormat(yFmt);

	const xAxis = plot.append('g').attr('class', 'sc-axis sc-axis-x')
		.attr('transform', `translate(0,${innerH})`).call(xAxisGen);
	const yAxis = plot.append('g').attr('class', 'sc-axis sc-axis-y').call(yAxisGen);

	[xAxis, yAxis].forEach((axis) => {
		axis.selectAll('path,line').attr('stroke', axisColor);
		axis.selectAll('text').attr('fill', axisTextColor)
			.style('font-size', `${axisFontSize}px`).style('font-family', axisFontFamily);
	});

	// ----- quadrant / reference divider lines -----
	const resolveDivider = (raw, accessor) => {
		if (isBlank(raw)) return null;
		const rs = String(raw).trim().toLowerCase();
		if (rs === 'avg' || rs === 'mean') {
			let sum = 0;
			let cnt = 0;
			allPts.forEach((p) => { const v = accessor(p); if (Number.isFinite(v)) { sum += v; cnt += 1; } });
			return cnt ? sum / cnt : null;
		}
		const n = num(raw, NaN);
		return Number.isFinite(n) ? n : null;
	};
	const quadX = resolveDivider(props.quadrantX, (p) => (xAxisType === 'time' ? +p.xv : p.xv));
	const quadY = resolveDivider(props.quadrantY, (p) => p.y);
	if (quadX !== null || quadY !== null) {
		const qg = plot.append('g').attr('class', 'sc-quadrant').style('pointer-events', 'none');
		if (quadX !== null) {
			const xv = xAxisType === 'time' ? new Date(quadX) : quadX;
			const px = x(xv);
			qg.append('line').attr('x1', px).attr('x2', px).attr('y1', 0).attr('y2', innerH)
				.attr('stroke', quadrantColor).attr('stroke-width', 1.5).attr('stroke-dasharray', '6,4');
		}
		if (quadY !== null) {
			const py = y(quadY);
			qg.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', py).attr('y2', py)
				.attr('stroke', quadrantColor).attr('stroke-width', 1.5).attr('stroke-dasharray', '6,4');
		}
	}

	// ----- trend line(s) (least-squares regression) -----
	if (showTrendLine) {
		const tg = plot.append('g').attr('class', 'sc-trend').style('pointer-events', 'none');
		series.forEach((s, si) => {
			const pairs = pts[si].map((p) => ({ x: xAxisType === 'time' ? +p.xv : p.xv, y: p.y }));
			const reg = linearRegression(pairs);
			if (!reg) return;
			const col = trendLineColor || colorFor(s, s._idx);
			const xs = pairs.map((p) => p.x);
			const xMinD = Math.min.apply(null, xs);
			const xMaxD = Math.max.apply(null, xs);
			const toPx = (xd) => x(xAxisType === 'time' ? new Date(xd) : xd);
			tg.append('line')
				.attr('x1', toPx(xMinD)).attr('y1', y(reg.m * xMinD + reg.b))
				.attr('x2', toPx(xMaxD)).attr('y2', y(reg.m * xMaxD + reg.b))
				.attr('stroke', col).attr('stroke-width', 2).attr('stroke-dasharray', '5,4').attr('stroke-opacity', 0.9);
		});
	}

	// ----- tooltip + interaction helpers (declared before point handlers use them) -----
	const tooltipEl = showTooltip
		? root.append('div').attr('class', 'sc-tooltip')
			.style('background', tooltipBackground).style('color', tooltipTextColor)
			.style('font-size', `${tooltipFontSize}px`).style('font-family', fontFamily)
			.style('opacity', 0).style('display', 'none')
		: null;
	const hoverDots = plot.append('g').attr('class', 'sc-hoverdots').style('pointer-events', 'none');

	// crosshair guide lines that track the hovered (nearest) point across the plot
	const crosshair = showCrosshair ? plot.append('g').attr('class', 'sc-crosshair').style('pointer-events', 'none') : null;
	const crosshairX = crosshair
		? crosshair.append('line').attr('y1', 0).attr('y2', innerH)
			.attr('stroke', axisColor).attr('stroke-width', 1).attr('stroke-dasharray', '3,3').style('opacity', 0)
		: null;
	const crosshairY = crosshair
		? crosshair.append('line').attr('x1', 0).attr('x2', innerW)
			.attr('stroke', axisColor).attr('stroke-width', 1).attr('stroke-dasharray', '3,3').style('opacity', 0)
		: null;
	const showCrosshairAt = (px, py) => {
		if (crosshairX) crosshairX.attr('x1', px).attr('x2', px).style('opacity', 1);
		if (crosshairY) crosshairY.attr('y1', py).attr('y2', py).style('opacity', 1);
	};

	const rawX = (d) => (xAxisType === 'time' ? d.xv.toISOString() : d.xv);
	const fmtX = (d) => (xAxisType === 'time' ? fmtDate(d.xv) : (isBlank(props.xAxisFormat) ? String(d.xv) : xNumFmt(d.xv)));

	const escapeHtml = (s) => String(s)
		.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
	const swatchHtml = (cssColor) => {
		const safe = String(cssColor).replace(/[^a-zA-Z0-9#(),.%\s-]/g, '');
		return `<span class="sc-tt-swatch" style="background:${safe}"></span>`;
	};
	const renderTooltip = (d, si) => {
		const col = colorFor(series[si], series[si]._idx);
		const ctx = Object.assign({}, d.raw || {}, {
			label: d.label, x: rawX(d), y: d.y, r: isBlank(d.r) ? '' : d.r,
			formattedX: fmtX(d), formattedY: yFmt(d.y),
			seriesName: nameOf(series[si]), seriesIndex: si, pointIndex: d.pi, color: col
		});
		return tooltipTemplate.replace(/\{(\w+)\}/g, (m, key) => {
			if (key === 'swatch') return swatchHtml(col);
			const v = ctx[key];
			return (v === undefined || v === null) ? '' : escapeHtml(v);
		});
	};

	const placeTooltip = (clientX, clientY, anchorPx, anchorPy) => {
		if (!tooltipEl) return;
		const cr = container.getBoundingClientRect();
		const node = tooltipEl.node();
		const tw = node.offsetWidth;
		const th = node.offsetHeight;
		let xPos;
		let yPos;
		if (tooltipFollowCursor) {
			xPos = clientX - cr.left + 14;
			yPos = clientY - cr.top + 14;
			if (yPos + th > cr.height) yPos = clientY - cr.top - th - 14;
		} else {
			xPos = margin.left + anchorPx - tw / 2;
			yPos = margin.top + anchorPy - th - 12;
			if (yPos < 0) yPos = margin.top + anchorPy + 12;
		}
		if (xPos + tw > cr.width) xPos = cr.width - tw - 4;
		if (xPos < 0) xPos = 4;
		if (yPos < 0) yPos = 4;
		tooltipEl.style('left', `${xPos}px`).style('top', `${yPos}px`);
	};
	const hideHover = () => {
		hoverDots.selectAll('path').remove();
		if (crosshairX) crosshairX.style('opacity', 0);
		if (crosshairY) crosshairY.style('opacity', 0);
		if (tooltipEl) tooltipEl.style('opacity', 0).style('display', 'none');
		if (hoverDimOthers) seriesGroups.forEach((g) => g.style('opacity', 1));
	};

	// ----- draw points -----
	const layer = plot.append('g').attr('class', 'sc-points-layer')
		.attr('filter', dropShadow ? 'url(#sc-shadow)' : null);

	const seriesGroups = [];
	series.forEach((s, si) => {
		const col = colorFor(s, s._idx);
		const stroke = pointStrokeColor || darker(col);
		const g = layer.append('g').attr('class', 'sc-series');
		seriesGroups.push(g);

		g.selectAll('path').data(pts[si]).join('path')
			.attr('class', 'sc-point')
			.attr('d', (d) => symbolPath(pointShape, pxOf(d), pyOf(d), animate ? 0.001 : radiusOf(d)))
			.attr('fill', col)
			.attr('fill-opacity', pointOpacity)
			.attr('stroke', pointStrokeWidth > 0 ? stroke : 'none')
			.attr('stroke-width', pointStrokeWidth)
			.on('mouseenter', function (event, d) {
				if (hoverHighlight) {
					select(this).attr('stroke', hoverStroke(col)).attr('stroke-width', Math.max(2, pointStrokeWidth + 1));
					hoverDots.selectAll('path').data([d]).join('path')
						.attr('d', symbolPath(pointShape, pxOf(d), pyOf(d), radiusOf(d) + 3))
						.attr('fill', 'none').attr('stroke', col).attr('stroke-width', 2);
				}
				if (hoverDimOthers) seriesGroups.forEach((gg, gi) => gg.style('opacity', gi === si ? 1 : 0.25));
				showCrosshairAt(pxOf(d), pyOf(d));
				if (tooltipEl) { tooltipEl.html(renderTooltip(d, si)).style('display', 'block').style('opacity', 1); placeTooltip(event.clientX, event.clientY, pxOf(d), pyOf(d)); }
				dispatch('POINT_HOVERED', { seriesName: nameOf(s), label: d.label, x: rawX(d), y: d.y });
			})
			.on('mousemove', function (event, d) { if (tooltipEl) placeTooltip(event.clientX, event.clientY, pxOf(d), pyOf(d)); })
			.on('mouseleave', function () {
				if (hoverHighlight) select(this).attr('stroke', pointStrokeWidth > 0 ? stroke : 'none').attr('stroke-width', pointStrokeWidth);
				hideHover();
			})
			.on('click', function (event, d) {
				event.stopPropagation();
				dispatch('POINT_CLICKED', { seriesName: nameOf(s), label: d.label, x: rawX(d), y: d.y, r: d.r, seriesIndex: si, pointIndex: d.pi });
			});
	});

	// ----- point labels -----
	if (showLabels) {
		series.forEach((s, si) => {
			const lg = plot.append('g').attr('class', 'sc-point-labels').style('pointer-events', 'none');
			lg.selectAll('text').data(pts[si]).join('text')
				.attr('x', (d) => pxOf(d) + radiusOf(d) + 3)
				.attr('y', (d) => pyOf(d))
				.attr('dominant-baseline', 'middle')
				.attr('fill', labelColor || axisTextColor)
				.style('font-size', `${labelFontSize}px`)
				.style('font-family', fontFamily)
				.style('opacity', animate ? 0 : 1)
				.text((d) => { const v = d.raw ? d.raw[labelField] : ''; return isBlank(v) ? d.label : String(v); });
		});
	}

	// ----- scale-in animation (grow each point's radius) -----
	const maxDelay = animationStagger * Math.max(0, series.length - 1);
	if (animate && typeof requestAnimationFrame === 'function') {
		const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : new Date().getTime());
		const t0 = now();
		const tick = () => {
			const elapsed = now() - t0;
			series.forEach((s, si) => {
				const k = easeFn(Math.max(0, Math.min(1, (elapsed - animationStagger * si) / animationDuration)));
				seriesGroups[si].selectAll('.sc-point')
					.attr('d', function (d) { return symbolPath(pointShape, pxOf(d), pyOf(d), Math.max(0.001, radiusOf(d) * k)); });
			});
			if (elapsed < animationDuration + maxDelay) requestAnimationFrame(tick);
			else {
				series.forEach((s, si) => seriesGroups[si].selectAll('.sc-point')
					.attr('d', function (d) { return symbolPath(pointShape, pxOf(d), pyOf(d), radiusOf(d)); }));
			}
		};
		requestAnimationFrame(tick);
		if (showLabels) {
			const labels = plot.selectAll('.sc-point-labels text');
			labels.style('transition', `opacity 300ms ease ${Math.round((animationDuration + maxDelay) * 0.6)}ms`);
			requestAnimationFrame(() => labels.style('opacity', 1));
		}
	}

	// ----- reference line -----
	// Horizontal threshold across the plot at the y pixel y(refValue). Drawn after the
	// points/labels so it overlays them; reuses the y scale (a value outside the domain
	// clamps to the axis edge). Value is a number, or 'avg'/'mean' for the mean of all y.
	let refValue = null;
	if (!isBlank(props.referenceLineValue)) {
		const rs = String(props.referenceLineValue).trim().toLowerCase();
		if (rs === 'avg' || rs === 'mean') {
			let sum = 0;
			let cnt = 0;
			allPts.forEach((p) => { if (Number.isFinite(p.y)) { sum += p.y; cnt += 1; } });
			refValue = cnt ? sum / cnt : null;
		} else {
			const n = num(props.referenceLineValue, NaN);
			refValue = Number.isFinite(n) ? n : null;
		}
	}
	if (refValue !== null && Number.isFinite(refValue)) {
		const p = y(refValue);
		const refG = plot.append('g').attr('class', 'sc-refline').style('pointer-events', 'none');
		refG.append('line')
			.attr('x1', 0).attr('y1', p).attr('x2', innerW).attr('y2', p)
			.attr('stroke', refColor).attr('stroke-width', 1.5).attr('stroke-dasharray', '6,4');
		if (refLabel) {
			refG.append('text')
				.attr('x', innerW - 4).attr('y', p - 4)
				.attr('text-anchor', 'end')
				.attr('fill', refColor)
				.style('font-size', `${axisFontSize}px`)
				.style('font-family', axisFontFamily)
				.style('font-weight', '600')
				.text(refLabel);
		}
	}

	// ----- title -----
	if (chartTitle) {
		svg.append('text').attr('class', 'sc-title')
			.attr('x', width / 2)
			.attr('y', (showLegend && legendPosition === 'top' ? legendRowH : 0) + titleFontSize + 2)
			.attr('text-anchor', 'middle').attr('fill', titleColor)
			.style('font-size', `${titleFontSize}px`).style('font-weight', '600').text(chartTitle);
	}

	// ----- axis titles -----
	const plotBottom = margin.top + innerH;
	let bottomCursor = plotBottom + Math.max(20, axisFontSize + 10);
	if (xAxisLabel) {
		svg.append('text').attr('class', 'sc-axis-title')
			.attr('x', margin.left + innerW / 2).attr('y', bottomCursor + axisFontSize)
			.attr('text-anchor', 'middle').attr('fill', axisTextColor)
			.style('font-size', `${axisFontSize}px`).style('font-family', axisFontFamily).text(xAxisLabel);
		bottomCursor += axisFontSize + 14;
	}
	if (yAxisLabel) {
		svg.append('text').attr('class', 'sc-axis-title')
			.attr('transform', `translate(${14},${margin.top + innerH / 2}) rotate(-90)`)
			.attr('text-anchor', 'middle').attr('fill', axisTextColor)
			.style('font-size', `${axisFontSize}px`).style('font-family', axisFontFamily).text(yAxisLabel);
	}

	// ----- legend -----
	if (showLegend) {
		const isHidden = (s) => hidden.has(nameOf(s));
		const legend = svg.append('g').attr('class', 'sc-legend');
		const items = legend.selectAll('g').data(allSeries).join('g')
			.style('cursor', legendInteractive ? 'pointer' : 'default')
			.style('opacity', (s) => (isHidden(s) ? 0.4 : 1));
		items.append('path')
			.attr('d', () => symbolPath(pointShape, 6, -3, 5))
			.attr('fill', (s) => colorFor(s, s._idx))
			.attr('stroke', (s) => darker(colorFor(s, s._idx))).attr('stroke-width', 1);
		items.append('text').attr('x', 18).attr('y', 0).attr('dominant-baseline', 'middle')
			.attr('fill', axisTextColor).style('font-size', `${legendFontSize}px`)
			.style('text-decoration', (s) => (isHidden(s) ? 'line-through' : 'none'))
			.text((s) => nameOf(s));

		if (legendInteractive) {
			items.on('click', function (event, s) {
				event.stopPropagation();
				const nm = nameOf(s);
				if (hidden.has(nm)) hidden.delete(nm);
				else if (allSeries.length - hidden.size > 1) hidden.add(nm);
				else return;
				drawChart(container, Object.assign({}, props, { animate: false }), dispatch);
			});
		}

		if (legendPosition === 'right') {
			const totalH = allSeries.length * legendRowH;
			let yy = margin.top + Math.max(0, (innerH - totalH) / 2);
			items.attr('transform', () => { const tr = `translate(${width - margin.right + 12},${yy + legendFontSize})`; yy += legendRowH; return tr; });
		} else {
			const widths = allSeriesNames.map(legendItemW);
			const totalW = widths.reduce((a, b) => a + b, 0);
			let xx = Math.max(8, margin.left + innerW / 2 - totalW / 2);
			const yPos = legendPosition === 'top' ? legendFontSize + 4 : bottomCursor + legendFontSize;
			items.attr('transform', (s, i) => { const tr = `translate(${xx},${yPos})`; xx += widths[i]; return tr; });
		}
	}
}
