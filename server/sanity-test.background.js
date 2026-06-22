/**
 * Sanity test for the D3ScatterData Script Include.
 * Run in System Definition -> Scripts - Background (Global scope) AFTER creating
 * the D3ScatterData Script Include. It logs the scatter `series` JSON so you can
 * confirm the { x, y, r?, label? } shape before wiring it into a page. Adjust the
 * cfg objects + field names to your data.
 */
(function () {
	var api = new global.D3ScatterData();

	gs.info('--- fromRows: reshape plain objects into x/y/r series, split by team ---');
	var rows = [
		{ effort: 12, impact: 44, weight: 5, team: 'Team A', id: 'INC0012' },
		{ effort: 25, impact: 61, weight: 14, team: 'Team A', id: 'INC0025' },
		{ effort: 9, impact: 30, weight: 6, team: 'Team B', id: 'CHG0009' },
		{ effort: 33, impact: 45, weight: 16, team: 'Team B', id: 'CHG0033' }
	];
	gs.info(JSON.stringify(api.fromRows(rows, {
		xField: 'effort', yField: 'impact', rField: 'weight',
		seriesField: 'team', labelField: 'id',
		colors: { 'Team A': '#2E93fA', 'Team B': '#66DA26' }
	}), null, 2));

	gs.info('--- fromRows: TIME x-axis (date string passed through as x) ---');
	var trend = [
		{ d: '2025-01-01', open: 12, age: 3 },
		{ d: '2025-02-01', open: 19, age: 6 },
		{ d: '2025-03-15', open: 9, age: 2 }
	];
	gs.info(JSON.stringify(api.fromRows(trend, {
		xField: 'd', yField: 'open', rField: 'age', xIsDate: true, seriesName: 'Open'
	}), null, 2));

	gs.info('--- fromAggregate: one x/y point per group (e.g. count vs avg per priority) ---');
	// x = number of incidents in the group, y = avg reassignment_count, split by category.
	gs.info(JSON.stringify(api.fromAggregate({
		table: 'incident',
		groupField: 'priority',
		seriesField: 'category',
		xMetric: 'count',
		yMetric: 'avg',
		yField: 'reassignment_count',
		rMetric: 'sum',
		rField: 'reassignment_count',
		useDisplayValue: true
	}), null, 2));
})();
