/**
 * Built-in sample data so the component renders something meaningful the moment
 * it is dropped onto a page, before the author binds the `series` property to a
 * real data resource. Mirrors the `series` default in index.js.
 *
 * Shape: Array<{ name: string, color?: string,
 *                data: Array<{ x: number|string, y: number, r?: number, label?: string }> }>
 *
 * Unlike the line/column chart (whose points are { label, value } — one
 * categorical axis + one value axis), a scatter point is { x, y } with BOTH
 * axes continuous, plus an optional `r` (bubble radius value, a 3rd dimension)
 * and an optional `label` (the point identity, used in the tooltip and click
 * events). When the X-axis type is Time, `x` may be an ISO date string instead
 * of a number.
 */
export const SAMPLE_SERIES = [
	{
		name: 'Team A',
		color: '#2E93fA',
		data: [
			{ x: 12, y: 44, r: 5, label: 'INC0012' },
			{ x: 18, y: 52, r: 9, label: 'INC0018' },
			{ x: 25, y: 61, r: 14, label: 'INC0025' },
			{ x: 31, y: 48, r: 7, label: 'INC0031' },
			{ x: 39, y: 73, r: 20, label: 'INC0039' },
			{ x: 47, y: 66, r: 11, label: 'INC0047' },
			{ x: 55, y: 81, r: 26, label: 'INC0055' }
		]
	},
	{
		name: 'Team B',
		color: '#66DA26',
		data: [
			{ x: 9, y: 30, r: 6, label: 'CHG0009' },
			{ x: 16, y: 38, r: 10, label: 'CHG0016' },
			{ x: 22, y: 27, r: 4, label: 'CHG0022' },
			{ x: 33, y: 45, r: 16, label: 'CHG0033' },
			{ x: 41, y: 40, r: 8, label: 'CHG0041' },
			{ x: 52, y: 58, r: 22, label: 'CHG0052' },
			{ x: 60, y: 49, r: 12, label: 'CHG0060' }
		]
	},
	{
		name: 'Team C',
		color: '#E91E63',
		data: [
			{ x: 14, y: 18, r: 8, label: 'PRB0014' },
			{ x: 27, y: 24, r: 13, label: 'PRB0027' },
			{ x: 36, y: 33, r: 5, label: 'PRB0036' },
			{ x: 44, y: 29, r: 17, label: 'PRB0044' },
			{ x: 58, y: 41, r: 24, label: 'PRB0058' }
		]
	}
];
