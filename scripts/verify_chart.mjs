#!/usr/bin/env node
/**
 * Headless verification for the D3 SCATTER / BUBBLE chart renderer.
 *
 * Bundles chart.js (which imports only d3 submodules) with real d3 via esbuild,
 * then runs drawChart(container, props, dispatch) in jsdom across a property
 * matrix, asserting an <svg> is produced with no exceptions. Catches the bulk of
 * renderer bugs without an authenticated ServiceNow instance.
 *
 * Usage:
 *   node verify_chart.mjs --chart <path-to-chart.js> [--export <fnName>]
 *
 * Deps (d3@7, jsdom, esbuild) auto-install into a temp dir on first run.
 */
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const get = (flag) => { const i = args.indexOf(flag); return i > -1 ? args[i + 1] : undefined; };
const chartPath = get('--chart');
const exportName = get('--export') || 'drawChart';
if (!chartPath) { console.error('Usage: node verify_chart.mjs --chart <path-to-chart.js>'); process.exit(2); }

const DEPS = join(tmpdir(), 'snc-d3-verify-scatter');
if (!existsSync(join(DEPS, 'node_modules', 'esbuild'))) {
  console.log('Installing verify deps (d3@7, jsdom, esbuild) into ' + DEPS + ' ...');
  mkdirSync(DEPS, { recursive: true });
  execSync('npm init -y', { cwd: DEPS, stdio: 'ignore' });
  execSync('npm install d3@7 jsdom esbuild', { cwd: DEPS, stdio: 'inherit' });
}
const req = createRequire(pathToFileURL(join(DEPS, 'package.json')));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');

const outfile = join(DEPS, 'chart.cjs');
esbuild.buildSync({
  entryPoints: [chartPath], bundle: true, format: 'cjs', platform: 'node',
  outfile, nodePaths: [join(DEPS, 'node_modules')], logLevel: 'warning'
});

const dom = new JSDOM('<!DOCTYPE html><body><div id="c"></div></body>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
try { if (!global.navigator) global.navigator = dom.window.navigator; } catch (_) { /* read-only: fine */ }
global.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
global.cancelAnimationFrame = (id) => clearTimeout(id);
global.performance = global.performance || { now: () => Date.now() };
global.ResizeObserver = class { observe() {} disconnect() {} };
const container = document.getElementById('c');
container.getBoundingClientRect = () => ({ width: 640, height: 360, left: 0, top: 0, right: 640, bottom: 360 });
Object.defineProperty(container, 'clientWidth', { value: 640, configurable: true });

const bundle = req(outfile);
const drawChart = bundle[exportName];
if (typeof drawChart !== 'function') { console.error('Export "' + exportName + '" not found in bundle.'); process.exit(2); }

// ---- scatter sample data: points are { x, y, r?, label? } on TWO continuous axes ----
const SAMPLE = [
  { name: 'Team A', color: '#2E93fA', data: [
    { x: 12, y: 44, r: 5, label: 'INC0012' }, { x: 18, y: 52, r: 9, label: 'INC0018' },
    { x: 25, y: 61, r: 14, label: 'INC0025' }, { x: 31, y: 48, r: 7, label: 'INC0031' },
    { x: 39, y: 73, r: 20, label: 'INC0039' }, { x: 47, y: 66, r: 11, label: 'INC0047' } ] },
  { name: 'Team B', color: '#66DA26', data: [
    { x: 9, y: 30, r: 6, label: 'CHG0009' }, { x: 16, y: 38, r: 10, label: 'CHG0016' },
    { x: 22, y: 27, r: 4, label: 'CHG0022' }, { x: 33, y: 45, r: 16, label: 'CHG0033' },
    { x: 52, y: 58, r: 22, label: 'CHG0052' }, { x: 60, y: 49, r: 12, label: 'CHG0060' } ] }
];
const TIME = [
  { name: 'Open', data: [
    { x: '2025-01-01', y: 12, r: 3, label: 'Jan' }, { x: '2025-02-01', y: 19, r: 6, label: 'Feb' },
    { x: '2025-03-15', y: 9, r: 2, label: 'Mar' }, { x: '2025-05-01', y: 28, r: 9, label: 'May' },
    { x: '2025-08-20', y: 22, r: 7, label: 'Aug' } ] }
];
const NOR = [{ name: 'NoR', data: [{ x: 1, y: 5 }, { x: 2, y: 8 }, { x: 3, y: 6 }, { x: 4, y: 11 }] }];
const NEG = [{ name: 'Neg', data: [{ x: -10, y: -4, label: 'a' }, { x: -3, y: 7, label: 'b' }, { x: 5, y: -9, label: 'c' }, { x: 12, y: 3, label: 'd' }] }];
const DENSE = [{ name: 'Dense', data: Array.from({ length: 40 }, (_, i) => ({ x: 10 + (i % 8), y: 20 + Math.floor(i / 8), r: 1 + (i % 5), label: 'p' + i })) }];
const POS = [{ name: 'Pos', data: [{ x: 1, y: 1 }, { x: 10, y: 100 }, { x: 100, y: 1000 }, { x: 1000, y: 10000 }] }];

// ---- scenario matrix ----
const base = { series: SAMPLE, chartHeight: 360, chartTitle: 'Test' };
const SCENARIOS = [
  ['defaults', {}],
  ['no title', { chartTitle: '' }],
  ['animate off', { animate: false }],
  ['animation staggered', { animate: true, animationStagger: 80 }],
  ['empty series', { series: [] }],
  ['single point', { series: [{ name: 'X', data: [{ x: 5, y: 7, label: 'Only' }] }] }],
  ['no r values (no bubble)', { series: NOR }],
  ['negative coords', { series: NEG }],
  ['bubble sizing on', { bubbleSizing: true }],
  ['bubble sizing linear scale', { bubbleSizing: true, bubbleScaleType: 'linear' }],
  ['bubble sizing custom radii', { bubbleSizing: true, bubbleMinRadius: 6, bubbleMaxRadius: 40 }],
  ['bubble sizing, points missing r', { bubbleSizing: true, series: [{ name: 'mix', data: [{ x: 1, y: 2, r: 4 }, { x: 3, y: 5 }, { x: 6, y: 1, r: 12 }] }] }],
  ['time x-axis', { xAxisType: 'time', series: TIME }],
  ['time x-axis with format', { xAxisType: 'time', xAxisFormat: '%b %Y', series: TIME }],
  ['log x scale', { xScaleType: 'log', series: POS }],
  ['log y scale', { yScaleType: 'log', series: POS }],
  ['log both scales', { xScaleType: 'log', yScaleType: 'log', series: POS }],
  ['sqrt x scale', { xScaleType: 'sqrt' }],
  ['sqrt y scale', { yScaleType: 'sqrt' }],
  ['fixed x bounds', { xMin: 0, xMax: 70 }],
  ['fixed y bounds', { yMin: 0, yMax: 100 }],
  ['fixed all bounds', { xMin: 0, xMax: 70, yMin: 0, yMax: 100 }],
  ['trend line on (multi)', { showTrendLine: true }],
  ['trend line single series', { showTrendLine: true, series: NOR }],
  ['trend line colored', { showTrendLine: true, trendLineColor: '#000000' }],
  ['quadrant x only', { quadrantX: '30' }],
  ['quadrant y only', { quadrantY: '50' }],
  ['quadrant x+y', { quadrantX: '30', quadrantY: '50' }],
  ['quadrant avg', { quadrantX: 'avg', quadrantY: 'mean' }],
  ['jitter on', { jitter: 6, series: DENSE }],
  ['point labels on', { showLabels: true }],
  ['point labels custom field', { showLabels: true, labelField: 'label' }],
  ['point labels custom color', { showLabels: true, labelColor: '#111827' }],
  ['reference line number', { referenceLineValue: '50' }],
  ['reference line avg with label', { referenceLineValue: 'avg', referenceLineLabel: 'Target', referenceLineColor: '#000000' }],
  ['tooltip date format (time x)', { xAxisType: 'time', series: TIME, dateFormat: '%Y-%m' }],
  ['crosshair off', { showCrosshair: false }],
  ['shape circle', { pointShape: 'circle' }],
  ['shape square', { pointShape: 'square' }],
  ['shape diamond', { pointShape: 'diamond' }],
  ['shape triangle', { pointShape: 'triangle' }],
  ['point stroke custom', { pointStrokeWidth: 2, pointStrokeColor: '#111827' }],
  ['point no stroke', { pointStrokeWidth: 0 }],
  ['low opacity', { pointOpacity: 0.3 }],
  ['legend top', { showLegend: true, legendPosition: 'top' }],
  ['legend right', { showLegend: true, legendPosition: 'right' }],
  ['legend off', { showLegend: false }],
  ['legend interactive', { legendInteractive: true }],
  ['color scheme tableau10', { useSeriesColors: false, colorScheme: 'tableau10' }],
  ['custom palette', { useSeriesColors: false, colorScheme: 'custom', colorPalette: ['#111', '#222'] }],
  ['drop shadow', { dropShadow: true }],
  ['hover dim others', { hoverDimOthers: true }],
  ['no gridlines', { showGridlines: false, showXGridlines: false }],
  ['axis labels', { xAxisLabel: 'Effort', yAxisLabel: 'Impact' }],
  ['tooltip off', { showTooltip: false }],
  ['tooltip custom template', { tooltipTemplate: '{label}: ({x},{y}) r={r}' }],
  ['everything on', { bubbleSizing: true, showTrendLine: true, quadrantX: 'avg', quadrantY: 'avg', showLabels: true, labelColor: '#333', referenceLineValue: 'avg', referenceLineLabel: 'Avg', showCrosshair: true, jitter: 3, dropShadow: true, legendInteractive: true, xAxisLabel: 'X', yAxisLabel: 'Y' }],
  ['string number props', { pointSize: '8', pointOpacity: '0.5', jitter: '4', xTickCount: '8', yTickCount: '4', chartHeight: '300' }],
  ['all same x (vertical)', { series: [{ name: 'v', data: [{ x: 5, y: 1 }, { x: 5, y: 9 }, { x: 5, y: 4 }] }] }],
  ['all same y (horizontal)', { series: [{ name: 'h', data: [{ x: 1, y: 5 }, { x: 9, y: 5 }, { x: 4, y: 5 }] }] }]
];

let pass = 0;
let fail = 0;
for (const [name, override] of SCENARIOS) {
  container.innerHTML = '';
  try {
    drawChart(container, Object.assign({}, base, override), () => {});
    const svg = container.querySelector('svg');
    if (!svg) throw new Error('no <svg> produced');
    pass += 1;
    console.log('  ok    ' + name);
  } catch (e) {
    fail += 1;
    console.log('  FAIL  ' + name + ': ' + (e && e.message ? e.message : e));
  }
}
console.log('');
console.log('RESULT: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
