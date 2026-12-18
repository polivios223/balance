// Money and date formatting/parsing. Money is always integer cents.

const THOUSANDS = ".";
const DECIMAL = ",";
const MINUS = "\u2212";
const MAX_CENTS = 99_999_999_999; // just under one billion euros

export const MONTH_NAMES = Object.freeze([
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]);

function groupThousands(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS);
}

/** 1234500 -> "12.345", 255 -> "2,55". Decimals are shown only when needed unless forced. */
export function formatNumber(cents, { forceDecimals = false } = {}) {
  const value = Number.isFinite(cents) ? Math.round(cents) : 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const sign = value < 0 ? MINUS : "";
  const body = groupThousands(String(whole));
  if (frac === 0 && !forceDecimals) return `${sign}${body}`;
  return `${sign}${body}${DECIMAL}${String(frac).padStart(2, "0")}`;
}

export function formatMoney(cents, options) {
  return `${formatNumber(cents, options)}\u00a0\u20ac`;
}

/** For estimates and averages, where cents would only be noise: "20.024 €". */
export function formatWholeEuros(cents) {
  return formatMoney(Math.round((cents || 0) / 100) * 100);
}

/** Signed variant for deltas: "+1.250 €" / "−435 €". */
export function formatSigned(cents) {
  const value = Math.round(cents || 0);
  return value > 0 ? `+${formatMoney(value)}` : formatMoney(value);
}

/**
 * Parses what a person types into cents. Both "," and "." work as the decimal
 * mark; a single mark followed by exactly three digits is read as a thousands
 * separator ("2.485" is 2485 euros), because euro amounts never have three decimals.
 * Returns null when the text is not a valid amount.
 */
export function parseAmount(text, { allowNegative = false } = {}) {
  if (typeof text !== "string") return null;
  let raw = text.replace(/[\s\u00a0\u20ac]/g, "").replace(MINUS, "-");
  if (raw === "") return null;
  let negative = false;
  if (raw.startsWith("-")) {
    if (!allowNegative) return null;
    negative = true;
    raw = raw.slice(1);
  }
  if (!/^[\d.,]+$/.test(raw) || !/\d/.test(raw)) return null;

  const lastDot = raw.lastIndexOf(".");
  const lastComma = raw.lastIndexOf(",");
  let decimalAt = -1;
  if (lastDot !== -1 && lastComma !== -1) {
    decimalAt = Math.max(lastDot, lastComma);
  } else {
    const at = Math.max(lastDot, lastComma);
    if (at !== -1) {
      const mark = raw[at];
      const count = raw.split(mark).length - 1;
      const digitsAfter = raw.length - at - 1;
      const digitsBefore = at;
      const looksLikeThousands = digitsAfter === 3 && digitsBefore >= 1 && digitsBefore <= 3;
      if (count === 1 && !looksLikeThousands) decimalAt = at;
    }
  }

  const wholeRaw = decimalAt === -1 ? raw : raw.slice(0, decimalAt);
  if (/[.,]/.test(wholeRaw) && !/^\d{1,3}([.,]\d{3})+$/.test(wholeRaw)) return null;
  const wholePart = wholeRaw.replace(/[.,]/g, "");
  const fracPart = decimalAt === -1 ? "" : raw.slice(decimalAt + 1);
  if (/[.,]/.test(fracPart) || fracPart.length > 2) return null;
  if (wholePart === "" && fracPart === "") return null;

  const cents = Number(wholePart || "0") * 100 + Number(fracPart.padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return null;
  return negative ? -cents : cents;
}

/** Cents -> plain editable text ("2485" or "2,55"), for pre-filling inputs. */
export function toInputText(cents) {
  if (!Number.isFinite(cents)) return "";
  const value = Math.round(cents);
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const sign = value < 0 ? "-" : "";
  return frac === 0 ? `${sign}${whole}` : `${sign}${whole}${DECIMAL}${String(frac).padStart(2, "0")}`;
}

// ---------- dates (all local time, ISO strings) ----------

const pad2 = (n) => String(n).padStart(2, "0");

export function isMonthKey(key) {
  return typeof key === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
}

export function isISODate(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = text.split("-").map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(`${y}-${pad2(m)}`);
}

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function monthKeyOf(isoDate) {
  return isoDate.slice(0, 7);
}

export function yearOf(key) {
  return Number(key.slice(0, 4));
}

export function monthIndexOf(key) {
  return Number(key.slice(5, 7)) - 1;
}

export function makeMonthKey(year, monthIndex) {
  return `${year}-${pad2(monthIndex + 1)}`;
}

export function addMonths(key, delta) {
  const total = yearOf(key) * 12 + monthIndexOf(key) + delta;
  return makeMonthKey(Math.floor(total / 12), ((total % 12) + 12) % 12);
}

export function daysInMonth(key) {
  return new Date(yearOf(key), monthIndexOf(key) + 1, 0).getDate();
}

export function lastDayOf(key) {
  return `${key}-${pad2(daysInMonth(key))}`;
}

export function monthName(key) {
  return MONTH_NAMES[monthIndexOf(key)];
}

export function monthLabel(key) {
  return `${monthName(key)} ${yearOf(key)}`;
}

export function shortMonth(key) {
  return monthName(key).slice(0, 3);
}

/** "2026-12-18" -> "18 Dec" */
export function formatDay(isoDate) {
  const day = Number(isoDate.slice(8, 10));
  return `${day} ${shortMonth(monthKeyOf(isoDate))}`;
}
