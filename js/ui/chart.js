// Two small SVG charts for the Year screen. One y-axis each, thin marks,
// recessive grid. Colours come from CSS classes (series-1 / series-2).

import { formatNumber, shortMonth } from "../format.js";
import { esc } from "./dom.js";

const W = 340;
const H = 188;
const PAD = { left: 40, right: 6, top: 10, bottom: 24 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;
const BAR_W = 8;
const BAR_GAP = 2;
const RADIUS = 3;

/** A round step so the axis reads 0 / 500 / 1.000 instead of 0 / 437 / 874. */
export function niceScale(maxValue, targetTicks = 4) {
  if (!(maxValue > 0)) return { max: 100, step: 50 };
  const rough = maxValue / targetTicks;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough);
  return { max: Math.ceil(maxValue / step) * step, step };
}

const yOf = (value, max) => PAD.top + PLOT_H - (value / max) * PLOT_H;
const n = (value) => Number(value.toFixed(2));

function grid(scale) {
  let out = "";
  for (let value = 0; value <= scale.max + 1e-6; value += scale.step) {
    const y = n(yOf(value, scale.max));
    const cls = value === 0 ? "chart__axis" : "chart__grid";
    out += `<line class="${cls}" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y}" y2="${y}"/>`;
    out += `<text class="chart__tick" x="${PAD.left - 6}" y="${y + 3.5}" text-anchor="end">${formatNumber(value * 100)}</text>`;
  }
  return out;
}

function monthLabels(keys, band) {
  return keys.map((key, i) =>
    `<text class="chart__tick" x="${n(PAD.left + band * i + band / 2)}" y="${H - 7}" text-anchor="middle">${shortMonth(key)[0]}</text>`).join("");
}

function hitAreas(keys, band, selected, action) {
  return keys.map((key, i) => {
    const x = n(PAD.left + band * i);
    const on = key === selected;
    return `<rect class="chart__hit${on ? " is-selected" : ""}" data-action="${action}" data-id="${esc(key)}" x="${x}" y="${PAD.top}" width="${n(band)}" height="${PLOT_H}" rx="4"><title>${shortMonth(key)}</title></rect>`;
  }).join("");
}

/** Column with a rounded data end and a square foot on the baseline. */
function column(x, value, max, cls) {
  if (!(value > 0)) return "";
  const top = yOf(value, max);
  const base = PAD.top + PLOT_H;
  const height = base - top;
  const r = Math.min(RADIUS, height, BAR_W / 2);
  return `<path class="${cls}" d="M${n(x)},${n(base)} V${n(top + r)} Q${n(x)},${n(top)} ${n(x + r)},${n(top)} H${n(x + BAR_W - r)} Q${n(x + BAR_W)},${n(top)} ${n(x + BAR_W)},${n(top + r)} V${n(base)} Z"/>`;
}

/**
 * Grouped columns: two values per month (euros, not cents).
 * points: [{ key, a, b }]
 */
export function groupedColumns({ points, selected, action, label }) {
  const scale = niceScale(Math.max(0, ...points.map((p) => Math.max(p.a, p.b))));
  const band = PLOT_W / points.length;
  const pairW = BAR_W * 2 + BAR_GAP;
  const bars = points.map((p, i) => {
    const x = PAD.left + band * i + (band - pairW) / 2;
    return column(x, p.a, scale.max, "series-1") + column(x + BAR_W + BAR_GAP, p.b, scale.max, "series-2");
  }).join("");
  const keys = points.map((p) => p.key);
  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
      ${hitAreas(keys, band, selected, action)}
      ${grid(scale)}
      ${bars}
      ${monthLabels(keys, band)}
    </svg>`;
}

/**
 * One line over the months. points: [{ key, value | null }] (euros).
 * Months without a value are skipped, not drawn as zero.
 */
export function lineChart({ points, selected, action, label }) {
  const known = points.map((p, i) => ({ ...p, i })).filter((p) => p.value !== null);
  const scale = niceScale(Math.max(0, ...known.map((p) => p.value)));
  const band = PLOT_W / points.length;
  const xOf = (i) => PAD.left + band * i + band / 2;
  const coords = known.map((p) => ({ ...p, x: n(xOf(p.i)), y: n(yOf(Math.max(0, p.value), scale.max)) }));
  const line = coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");
  const base = PAD.top + PLOT_H;
  const area = coords.length > 1
    ? `<path class="series-1-wash" d="${line} L${coords[coords.length - 1].x},${base} L${coords[0].x},${base} Z"/>`
    : "";
  const dots = coords
    .filter((c, idx) => c.key === selected || idx === coords.length - 1)
    .map((c) => `<circle class="chart__dot series-1" cx="${c.x}" cy="${c.y}" r="4.5"/>`).join("");
  const keys = points.map((p) => p.key);
  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
      ${hitAreas(keys, band, selected, action)}
      ${grid(scale)}
      ${area}
      ${coords.length > 1 ? `<path class="chart__line series-1-stroke" d="${line}"/>` : ""}
      ${dots}
      ${monthLabels(keys, band)}
    </svg>`;
}
