// Turns everything in the app into an Excel workbook laid out like the
// user's own spreadsheet: a Summary sheet and a Monthly Statements sheet per
// year, followed by the full list of payments.

import { fixedStatus, knownYears, yearSummary } from "./calc.js";
import { monthName, monthKeyOf, todayISO, yearOf } from "./format.js";
import { buildXlsx } from "./xlsx.js";

const euros = (cents) => Math.round(cents) / 100;
const bold = (v) => ({ v, b: true });
const TYPE_LABEL = { expense: "Expense", income: "Other income", transfer: "Transfer", fixed: "Fixed expense", adjust: "Balance adjustment" };
const MONTHS_PER_BAND = 4;
const BLOCK_WIDTH = 4; // label, expense amount, income amount, spacer

// ---------- Summary ----------

function summarySheet(state, y, name) {
  const accounts = state.accounts.filter((a) =>
    !a.archived || y.months.some((m) => m.accounts.find((x) => x.account.id === a.id)?.opening));
  const grid = [];
  const at = (row) => {
    while (grid.length <= row) grid.push([]);
    return grid[row];
  };
  const put = (row, col, value) => {
    at(row)[col] = value;
  };

  put(0, 0, { v: `ANNUAL SAVINGS AND EXPENSES 1/1/${y.year} - 31/12/${y.year}`, title: true });

  // Opening balances per account
  put(3, 1, bold("Monthly Opening Balances in Accounts"));
  put(4, 1, bold("Month"));
  accounts.forEach((a, i) => put(4, 2 + i, bold(a.name)));
  put(4, 2 + accounts.length, bold("Total"));
  y.months.forEach((m, i) => {
    const row = 5 + i;
    put(row, 1, monthName(m.key));
    if (m.opening.source === "none") return;
    accounts.forEach((a, c) => put(row, 2 + c, euros(m.opening.byAccount[a.id] ?? 0)));
    put(row, 2 + accounts.length, bold(euros(m.opening.total)));
  });

  // Income, expenses, savings
  let row = 19;
  put(row, 1, bold("Monthly Net Savings and Expenses"));
  put(row + 1, 1, bold("Month"));
  put(row + 1, 2, bold("Income"));
  put(row + 1, 3, bold("Expenses"));
  put(row + 1, 4, bold("Savings"));
  y.months.forEach((m, i) => {
    put(row + 2 + i, 1, monthName(m.key));
    if (!m.active) return;
    put(row + 2 + i, 2, euros(m.income));
    put(row + 2 + i, 3, euros(m.paidByMe));
    put(row + 2 + i, 4, euros(m.saved));
  });
  put(row + 14, 1, bold("Total Savings:"));
  put(row + 14, 2, bold(euros(y.saved)));

  // Fixed expenses
  row += 17;
  put(row, 1, bold("Fixed Expenses"));
  put(row, 2, bold("Per year"));
  put(row, 3, bold("Paid by me"));
  put(row, 4, bold("Paid by parents"));
  put(row, 5, bold("Left to pay"));
  y.fixed.items.forEach((item, i) => {
    put(row + 1 + i, 1, item.item.name);
    put(row + 1 + i, 2, euros(item.item.annual));
    put(row + 1 + i, 3, euros(item.paidMe));
    put(row + 1 + i, 4, euros(item.paidParents));
    put(row + 1 + i, 5, euros(item.left));
  });
  row += 1 + y.fixed.items.length;
  put(row, 1, bold("Total:"));
  put(row, 2, bold(euros(y.fixed.annual)));
  put(row, 3, bold(euros(y.fixed.paidMe)));
  put(row, 4, bold(euros(y.fixed.paidParents)));
  put(row, 5, bold(euros(y.fixed.left)));
  put(row + 1, 1, bold("Monthly Average:"));
  put(row + 1, 2, bold(euros(y.fixed.monthly)));

  // What the year costs, whoever paid
  row += 4;
  put(row, 1, bold("Yearly Cost"));
  put(row + 1, 1, "Everyday expenses so far");
  put(row + 1, 2, euros(y.variable));
  put(row + 2, 1, "Total cost so far (with fixed share)");
  put(row + 2, 2, euros(y.totalCost));
  put(row + 3, 1, "Covered by parents");
  put(row + 3, 2, euros(y.parentsCovered));
  put(row + 4, 1, bold("Money needed per year (estimate)"));
  put(row + 4, 2, bold(euros(y.annualNeed)));

  return { name, widths: [3, 36, ...accounts.map(() => 15), 15, 15, 15], grid };
}

// ---------- Monthly Statements ----------

/** One month as a block of lines: [label, expense amount, income amount]. */
function monthBlock(m, incomeRows, categoryRows) {
  const lines = [
    [bold(monthName(m.key))],
    [bold("Income")],
    ["Salary", null, m.active ? euros(m.salary) : null],
  ];
  for (let i = 0; i < incomeRows; i++) {
    const source = m.bySource[i];
    lines.push(source ? [source.source.name, null, euros(source.total)] : i === 0 ? ["Other", null, m.active ? 0 : null] : []);
  }
  lines.push([bold("Total:"), null, m.active ? bold(euros(m.income)) : null]);
  lines.push([bold("Expenses")]);
  lines.push([bold("Expense Description"), bold("Amount")]);
  lines.push(["Fixed Expenses", m.active ? euros(m.fixedPaidMe) : null]);
  for (let i = 0; i < categoryRows; i++) {
    const row = m.byCategory[i];
    lines.push(row ? [row.category.name, euros(row.total)] : []);
  }
  lines.push([bold("Total:"), m.active ? bold(euros(m.paidByMe)) : null]);
  lines.push([bold("Savings")]);
  lines.push([bold("Total:"), null, m.active ? bold(euros(m.saved)) : null]);
  return lines;
}

function statementsSheet(y, name) {
  const grid = [[]];
  for (let start = 0; start < y.months.length; start += MONTHS_PER_BAND) {
    const band = y.months.slice(start, start + MONTHS_PER_BAND);
    // Pad every block of a band to the same shape so the totals line up across months.
    const incomeRows = Math.max(1, ...band.map((m) => m.bySource.length));
    const categoryRows = Math.max(1, ...band.map((m) => m.byCategory.length));
    const blocks = band.map((m) => monthBlock(m, incomeRows, categoryRows));
    const height = blocks[0].length;
    for (let line = 0; line < height; line++) {
      const row = [null];
      blocks.forEach((block, b) => {
        const cells = block[line] ?? [];
        for (let c = 0; c < BLOCK_WIDTH; c++) row[1 + b * BLOCK_WIDTH + c] = cells[c] ?? null;
      });
      grid.push(row);
    }
    grid.push([], []);
  }
  const widths = [3];
  for (let b = 0; b < MONTHS_PER_BAND; b++) widths.push(22, 12, 12, 4);
  return { name, widths, grid };
}

// ---------- Payments ----------

function paymentsSheet(state) {
  const accounts = new Map(state.accounts.map((a) => [a.id, a.name]));
  const sources = new Map(state.sources.map((s) => [s.id, s.name]));
  const rows = state.entries
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((e) => {
      const key = monthKeyOf(e.date);
      let item = "";
      if (e.type === "expense") item = state.months[key]?.categories.find((c) => c.id === e.categoryId)?.name ?? "";
      else if (e.type === "income") item = sources.get(e.sourceId) ?? "";
      else if (e.type === "fixed") item = state.years[String(yearOf(key))]?.fixed.find((f) => f.id === e.fixedId)?.name ?? "";
      else if (e.type === "adjust") item = e.direction === "down" ? "Decrease" : "Increase";
      const paidBy = e.type === "fixed" ? (e.paidBy === "parents" ? "Parents" : "Me") : "";
      const remark = e.inOpening ? "Already in the opening amount" : e.summary ? "Monthly total (imported)" : "";
      return [
        e.date, yearOf(key), monthName(key), TYPE_LABEL[e.type], item, euros(e.amount),
        accounts.get(e.accountId) ?? "", accounts.get(e.toAccountId) ?? "", paidBy, e.note || "", remark,
      ];
    });
  return {
    name: "Payments",
    columns: [
      { title: "Date", type: "date", width: 12 }, { title: "Year", type: "int", width: 7 }, { title: "Month", width: 11 },
      { title: "Type", width: 14 }, { title: "Category / item", width: 22 }, { title: "Amount (€)", type: "money", width: 12 },
      { title: "Account", width: 14 }, { title: "To account", width: 14 }, { title: "Paid by", width: 9 },
      { title: "Note", width: 30 }, { title: "Remark", width: 28 },
    ],
    rows,
  };
}

/**
 * Sheets for the workbook. With one year of data they are called "Summary"
 * and "Monthly Statements", as in the original spreadsheet; with more, the
 * year is added to each name.
 */
export function buildSheets(state, currentKey = monthKeyOf(todayISO())) {
  const years = knownYears(state, yearOf(currentKey))
    .map((year) => yearSummary(state, year, currentKey))
    .filter((y) => y.activeCount > 0 || fixedStatus(state, y.year).items.length > 0);
  const single = years.length <= 1;
  const sheets = years.flatMap((y) => [
    summarySheet(state, y, single ? "Summary" : `Summary ${y.year}`),
    statementsSheet(y, single ? "Monthly Statements" : `Statements ${y.year}`),
  ]);
  return [...sheets, paymentsSheet(state)];
}

/** Returns a File holding the workbook, ready to share or download. */
export function buildExcelFile(state) {
  const bytes = buildXlsx(buildSheets(state));
  return new File([bytes], `balance-${todayISO()}.xlsx`, {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
