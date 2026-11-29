"use strict";

const $ = (id) => document.getElementById(id);
const palette = ["#146a60", "#284d83", "#a44b45", "#81589a", "#966419", "#507c9b",
  "#6f7f38", "#b47185", "#41747d", "#6b6360", "#a79258", "#496158"];
const partyColour = { Labour: "#a53e54", National: "#255d98" };
const shading = { Labour: "#f9e7ea", National: "#e7eef8" };
const tick = (year) => Date.UTC(year, 5, 30);
const pct = (numerator, denominator) =>
  Number.isFinite(numerator) && denominator > 0 ? 100 * numerator / denominator : null;
const billions = (value) => Number.isFinite(value) ? value / 1000 : null;
const number = (value, digits = 1) => new Intl.NumberFormat("en-NZ", {
  maximumFractionDigits: digits, minimumFractionDigits: digits,
}).format(value);
const defs = {
  non_interest: "Expenses excluding finance costs", prices_population: "CPI × population", housing: "Housing and community development",
  expenses: "Core Crown expenses", net_core_debt: "Net core Crown debt", cpi: "Consumer prices",
  population: "Population", stats_gdp: "Nominal GDP", revenue: "Core Crown revenue",
  primary: "Core Crown primary balance", operating_balance: "Total Crown operating balance",
  welfare: "Welfare and pensions", welfare_other: "Other welfare incl. GSF",
  nz_superannuation: "NZ Superannuation", law_order: "Law and order",
  administration: "Government services", transport: "Transport and comms",
  economic_services: "Economic services", other_functions: "Other functions",
  finance_costs: "Finance costs", fx_losses: "Net FX losses / gains",
  health: "Health", education: "Education", defence: "Defence",
};
const sources = {
  treasury: ["NZ Treasury historical indicators", "https://www.treasury.govt.nz/publications/information-release/data-fiscal-time-series-historical-fiscal-indicators"],
  stats: ["Stats NZ", "https://www.stats.govt.nz/"],
  population: ["Stats NZ population estimates", "https://www.stats.govt.nz/topics/population/"],
  demographics: ["Stats NZ population summary workbook", "https://www.stats.govt.nz/assets/Topics/Population/Summary-figures-for-the-NZ-population-1991-2025-update.xlsx"],
  structural: ["Treasury PREFU underlying fiscal position", "https://www.treasury.govt.nz/publications/efu/supplementary-information-pre-election-economic-and-fiscal-update-2026"],
  annual: ["Treasury annual statements", "https://www.treasury.govt.nz/publications/financial-statements-government/year-end-financial-statements"],
  forecast: ["Treasury forecast vintages", "https://www.treasury.govt.nz/publications/budgets/forecasts"],
};
const names = ["growth", "bridge", "size", "debt", "fiscal", "tax", "composition",
  "population", "population-change", "population-profile"];
const charts = new Map();
const exportsByFigure = new Map();
const compact = () => window.innerWidth <= 650;
let data;
let actualByYear;
let latestFiscal;
let settings;

function selectYears(element, years, selected) {
  element.replaceChildren(...years.map((year) => new Option(String(year), String(year), false, year === selected)));
}

function download(content, file, type) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function csvCell(value) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}

function footer(name, keys) {
  const foot = document.querySelector(`[data-figure="${name}"]`);
  const attribution = document.createElement("div");
  attribution.append("Sources ");
  keys.forEach((key, index) => {
    if (index) attribution.append(" · ");
    const link = document.createElement("a");
    [link.textContent, link.href] = sources[key];
    attribution.append(link);
  });
  const releaseIDs = {
    treasury: [data.fiscal_release],
    structural: ["treasury_prefu2026_adjusted"],
    forecast: Object.keys(data.forecasts),
    annual: data.actual.flatMap((row) => ["housing", "interest_revenue", "nz_superannuation"]
      .map((id) => row.sources[id]?.[0]).filter(Boolean)),
    stats: Object.keys(data.releases).filter((release) => /^stats_(cpi|gdp|population)_/.test(release)),
    population: Object.keys(data.releases).filter((release) => release.startsWith("stats_population_")),
    demographics: Object.keys(data.releases).filter((release) => release.startsWith("stats_demographics_")),
  };
  const releaseDates = keys.flatMap((key) => releaseIDs[key] ?? []).map((release) => data.releases[release])
    .filter(Boolean).map((release) => release.publication_date || release.retrieval_date).sort();
  if (releaseDates.length) {
    const when = new Date(releaseDates.at(-1));
    const label = new Intl.DateTimeFormat("en-NZ", { dateStyle: "medium", timeZone: "UTC" }).format(when);
    const update = document.createElement("div");
    update.textContent = `Latest source release or snapshot ${label}`;
    attribution.append(update);
  }
  const controls = document.createElement("div");
  controls.className = "actions";
  for (const [label, handler] of [
    ["CSV", () => {
      const table = exportsByFigure.get(name);
      download(table.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n",
        `crown-ledger-${name}.csv`, "text/csv;charset=utf-8");
    }],
    ["PNG", () => {
      const link = document.createElement("a");
      link.href = charts.get(name).getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff" });
      link.download = `crown-ledger-${name}.png`;
      link.click();
    }],
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-label", `Download ${name} chart ${label}`);
    button.addEventListener("click", handler);
    controls.append(button);
  }
  foot.replaceChildren(attribution, controls);
}

function governmentAreas(start, end) {
  return data.governments.flatMap((term) => {
    const a = Math.max(start, Date.parse(term.start_date));
    const b = Math.min(end, term.end_date ? Date.parse(term.end_date) : end);
    return a < b ? [[{ xAxis: a, itemStyle: { color: shading[term.lead_party] || "#f2f3f3" } }, { xAxis: b }]] : [];
  });
}

function selected() {
  return {
    from: Number($("start-year").value),
    to: Number($("end-year").value),
    baseline: Number($("baseline").value),
    forecast: $("forecast").value,
    bridgeUnit: $("bridge-unit").value,
    debtUnit: $("debt-unit").value,
    compositionUnit: $("composition-unit").value,
  };
}

function selectRange(changed) {
  const latest = latestFiscal.year;
  const earliest = data.actual.find((row) => row.values.net_core_debt != null).year;
  const range = Array.from({ length: latest - earliest + 1 }, (_, i) => earliest + i);
  const vintage = $("forecast").value;
  const maxYear = vintage ? data.forecasts[vintage].at(-1).year : latest;
  const previousStart = Number($("start-year").value) || Math.max(earliest, Math.min(2018, latest - 1));
  const previousEnd = Number($("end-year").value) || latest;
  let end = changed === "forecast" ? maxYear : Math.min(previousEnd, maxYear);
  let start = previousStart;
  if (start >= end) {
    if (changed === "start-year") end = start + 1;
    else start = end - 1;
  }
  selectYears($("start-year"), range.filter((year) => year < maxYear), start);
  selectYears($("end-year"), Array.from({ length: maxYear - earliest }, (_, i) => earliest + i + 1), end);
}

function baseLine(name, colour, points, options = {}) {
  return {
    name, type: "line", data: points, showSymbol: false, symbol: "circle", connectNulls: false,
    itemStyle: { color: colour }, lineStyle: { color: colour, width: 2.2 }, emphasis: { focus: "series" },
    ...options,
  };
}

function timeChart(id, labels, calculate, unit, options = {}) {
  const start = options.start ?? settings.from;
  const from = Math.min(settings.to - 1, Math.max(start, options.minYear ?? start));
  const actual = data.actual.filter((row) => row.year >= from && row.year <= settings.to);
  const last = latestFiscal;
  const forecast = settings.forecast && options.forecast
    ? data.forecasts[settings.forecast].filter((row) => row.year > last.year &&
        row.year >= settings.from && row.year <= settings.to) : [];
  const min = tick(from);
  const max = tick(settings.to);
  const points = (rows, key) => rows.map((row) => [tick(row.year), calculate(key, row.values, row.year)]);
  const values = [];
  const series = labels.flatMap(([key, name], index) => {
    const colour = palette[index % palette.length];
    const observed = points(actual, key);
    const projected = points(forecast, key);
    const lines = [];
    observed.forEach(([when, value]) => {
      if (value != null) values.push([new Date(when).getUTCFullYear(), options.observedStatus ?? "actual", name, value, unit]);
    });
    projected.forEach(([when, value]) => {
      if (value != null) values.push([new Date(when).getUTCFullYear(), settings.forecast, name, value, unit]);
    });
    if (observed.some(([, value]) => value != null)) {
      const stack = options.stack ? { stack: "functions", stackStrategy: "all", areaStyle: { opacity: 0.84 },
        lineStyle: { width: 0.9 } } : {};
      if (options.bars) {
        lines.push({ name, type: "bar", data: observed, barMaxWidth: 24, itemStyle: { color: colour } });
      } else {
        lines.push(baseLine(name, colour, observed, stack));
      }
    }
    if (projected.some(([, value]) => value != null)) {
      const anchor = calculate(key, last.values, last.year);
      const connected = anchor != null && last.year >= settings.from
        ? [[tick(last.year), anchor], ...projected] : projected;
      if (options.bars) {
        lines.push({ name: `${name} · forecast`, type: "bar", data: projected, barMaxWidth: 24,
          itemStyle: { color: "#fff", borderColor: colour, borderWidth: 1.4, borderType: "dashed" } });
      } else {
        lines.push(baseLine(`${name} · forecast`, colour, connected, {
          lineStyle: { color: colour, width: 2.2, type: "dashed" },
        }));
      }
    }
    return lines;
  });
  exportsByFigure.set(id, [["fiscal_year_ended_june", "status_or_vintage", "series", "value", "unit"], ...values]);
  const chart = charts.get(id);
  if (!series.length) {
    chart.setOption({ animation: false, title: { text: "No observations in this date range", left: "center", top: "middle",
      textStyle: { fontSize: 15, fontWeight: "normal", color: "#526563" } } }, true);
    return;
  }
  series[0].markArea = { silent: true, label: { show: false }, data: governmentAreas(min, max) };
  if (options.shocks) {
    const shocks = [[2008, "GFC"], [2011, "Canterbury earthquakes"], [2020, "COVID-19"]];
    series[0].markLine = { silent: true, symbol: "none", label: { show: false },
      lineStyle: { color: "#788b86", type: "dotted" },
      data: shocks.filter(([year]) => year > from && year < settings.to)
        .map(([year, name]) => ({ name, xAxis: tick(year) })) };
  }
  chart.setOption({
    useUTC: true, animation: false, backgroundColor: "#ffffff",
    aria: { enabled: true },
    grid: { left: 12, right: 17, top: 28, bottom: compact() ? 78 : 67, containLabel: true },
    legend: { type: "scroll", bottom: 7, left: 4, right: 4,
      textStyle: { fontSize: 12, color: "#364b49" } },
    tooltip: {
      trigger: "axis", confine: true, order: "seriesAsc",
      formatter(items) {
        const date = new Date(items[0].axisValue);
        const day = date.toISOString().slice(0, 10);
        const term = data.governments.find((g) => g.start_date <= day && (!g.end_date || day < g.end_date));
        const rows = items.filter((item) => Number.isFinite(item.value?.[1])).map((item) =>
          `${item.marker}${item.seriesName} &nbsp; <strong>${number(item.value[1], options.digits ?? 1)} ${unit}</strong>`);
        return [`<strong>June ${date.getUTCFullYear()}</strong>`,
          ...(term ? [`${term.prime_minister} · ${term.lead_party}-led`] : []), ...rows].join("<br>");
      },
    },
    xAxis: { type: "time", min, max, splitNumber: compact() ? 4 : 8,
      axisLabel: { color: "#526563", hideOverlap: true, formatter: (value) => String(new Date(value).getUTCFullYear()) },
      axisLine: { lineStyle: { color: "#b8c8c4" } }, axisPointer: { snap: true } },
    yAxis: { type: "value", name: unit, nameTextStyle: { color: "#526563", align: "left" },
      axisLabel: { color: "#526563" }, splitLine: { lineStyle: { color: "#dce5e2" } } },
    series,
  }, true);
}

function bridge() {
  const id = "bridge";
  const chart = charts.get(id);
  const measure = settings.bridgeUnit;
  const annualised = measure === "annualised";
  const grouped = annualised || $("bridge-view").value === "grouped";
  $("bridge-view").disabled = annualised;
  const unit = annualised ? "% per year" : measure === "gdp" ? "pp of GDP" : flowUnits[measure];
  const matching = data.actual.filter((row) => row.year >= settings.from && row.year <= settings.to
    && flowMeasure(measure, row.values.expenses, row.values) != null
    && data.functions.every((key) => Number.isFinite(row.values[key])));
  const first = matching[0];
  const last = matching.at(-1);
  const headers = ["label", "from_fiscal_year", "to_fiscal_year", "lead_party", "bar_start", "bar_end", "value", "unit"];
  if (!first || first === last) {
    exportsByFigure.set(id, [headers]);
    $("bridge-note").textContent = "Select a range with at least two June observations for functional expenses.";
    chart.setOption({ animation: false, title: { text: "No bridge for this range", left: "center", top: "middle" } }, true);
    return;
  }
  const value = (row, key) => {
    const amount = key === "other_functions" && housing
      ? row.values.other_functions - row.values.housing : row.values[key] ?? 0;
    return flowMeasure(measure, amount, row.values);
  };
  const changeBetween = (a, b, key) => {
    const firstValue = value(a, key);
    const lastValue = value(b, key);
    if (!annualised) return lastValue - firstValue;
    return firstValue > 0 && lastValue >= 0 ? 100 * ((lastValue / firstValue) ** (1 / (b.year - a.year)) - 1) : null;
  };
  const handovers = data.governments.filter((term, i) => i && term.lead_party !== data.governments[i - 1].lead_party);
  const boundaries = new Map([[first.year, null], [last.year, null]]);
  for (const term of handovers) {
    const year = Number(term.start_date.slice(0, 4)) - (term.start_date.slice(5) < "06-30" ? 1 : 0);
    if (year > first.year && year < last.year && actualByYear.has(year)) boundaries.set(year, term);
  }
  const eligibleYears = new Set(matching.map((row) => row.year));
  const filled = [...boundaries].filter(([year]) => eligibleYears.has(year)).sort(([a], [b]) => a - b);
  const housing = filled.every(([year]) => Number.isFinite(actualByYear.get(year).values.housing));
  const split = filled.every(([year]) => Number.isFinite(actualByYear.get(year).values.welfare_other));
  const functions = data.functions.flatMap((key) => key === "welfare" && split
    ? ["welfare_other", "nz_superannuation"] : [key]);
  if (first.year <= 1996) functions.push("fx_losses");
  if (housing) functions.splice(functions.indexOf("other_functions"), 0, "housing");

  const bars = [];
  const add = (label, from, to, party, start, end, total = false) => {
    bars.push({ label, from, to, party, start, end, total });
  };
  if (!grouped) add(`June ${first.year} total`, first.year, first.year, "", 0, value(first, "expenses"), true);
  for (let i = 1; i < filled.length; i++) {
    const [from, transition] = filled[i - 1];
    const [to] = filled[i];
    const a = actualByYear.get(from);
    const b = actualByYear.get(to);
    const anchor = new Date(tick(from)).toISOString().slice(0, 10);
    const party = transition?.lead_party ?? data.governments.find((term) => term.start_date <= anchor &&
      (!term.end_date || term.end_date > anchor))?.lead_party ?? "";
    let running = value(a, "expenses");
    for (const key of functions) {
      const change = value(b, key) - value(a, key);
      const measured = changeBetween(a, b, key);
      if (grouped) add(defs[key], from, to, party, 0, measured);
      else add(defs[key], from, to, party, running, running + change);
      running += change;
    }
    const total = value(b, "expenses");
    if (Math.abs(running - total) > 0.000001) throw new Error(`Bridge failed to reconcile in ${to}`);
    if (grouped) add("Total core Crown expenses", from, to, party, 0, changeBetween(a, b, "expenses"), true);
    else add(`June ${to} ${i === filled.length - 1 ? "total" : "subtotal"}`, from, to, "", 0, total, true);
  }
  const mode = annualised ? "Compound annual growth in real expenditure. Rates cannot be added, so this measure uses grouped bars."
    : measure === "gdp" ? "Percentage-point changes in share of GDP." : flowBasis(measure);
  const drivers = functions.map((key) => [key, changeBetween(first, last, key)])
    .filter(([, change]) => change > 0.005).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const leading = drivers.map(([key, change]) => `${defs[key]} (+${number(change, 2)} ${unit})`);
  const takeaway = leading.length
    ? `From June ${first.year} to June ${last.year}, the largest increases were in ${new Intl.ListFormat("en-NZ").format(leading)}. `
    : "";
  $("bridge-note").textContent = `${takeaway}${mode} ${split ? "NZ Superannuation is shown separately." : "Pensions are included in welfare where separate verified figures are unavailable."} ${housing ? "Housing is shown separately." : "Housing remains within other functions when verified detail is missing at an interval endpoint."}`;
  exportsByFigure.set(id, [headers, ...bars.map((b) =>
    [b.label, b.from, b.to, b.party, b.start, b.end, b.end == null ? null : b.end - b.start, unit])]);
  if (grouped) {
    groupedBridge(chart, bars, unit);
    return;
  }
  const element = $("bridge-chart");
  element.style.height = `${Math.max(380, 28 * bars.length + 65)}px`;
  chart.resize();
  chart.setOption({
    animation: false, backgroundColor: "#ffffff", aria: { enabled: true },
    grid: { top: 30, right: 22, bottom: 27, left: compact() ? 134 : 173 },
    xAxis: { type: "value", name: unit, nameLocation: "start", nameGap: 7,
      nameTextStyle: { color: "#526563" }, axisLabel: { color: "#526563" },
      splitLine: { lineStyle: { color: "#dce5e2" } } },
    yAxis: { type: "category", inverse: true, data: bars.map((b) => b.label),
      axisTick: { show: false }, axisLine: { show: false },
      axisLabel: { interval: 0, color: "#364b49", width: compact() ? 123 : 160, overflow: "truncate" } },
    tooltip: { confine: true, formatter(item) {
      const bar = bars[item.dataIndex];
      const amount = bar.end - bar.start;
      return `<strong>${bar.label}</strong><br>${bar.from}–${bar.to}<br>${amount > 0 && !bar.total ? "+" : ""}${number(amount, 2)} ${unit}${bar.party ? `<br>${bar.party}-led interval` : ""}`;
    } },
    series: [{
      type: "custom", encode: { x: [1, 2], y: 0 },
      data: bars.map((bar, index) => [index, bar.start, bar.end]),
      renderItem(params, api) {
        const b = bars[params.dataIndex];
        const a = api.coord([b.start, api.value(0)]);
        const z = api.coord([b.end, api.value(0)]);
        const height = api.size([0, 1])[1] * .61;
        return { type: "rect", shape: { x: Math.min(a[0], z[0]), y: a[1] - height / 2,
          width: Math.max(1, Math.abs(z[0] - a[0])), height }, style: {
          fill: b.total ? "#174d48" : partyColour[b.party] || "#778a86", opacity: b.end < b.start ? .61 : 1,
        } };
      },
    }],
  }, true);
}

function groupedBridge(chart, bars, unit) {
  const labels = [...new Set(bars.map((bar) => bar.label))];
  const intervals = new Map();
  for (const bar of bars) {
    const key = `${bar.from}–${bar.to}`;
    if (!intervals.has(key)) intervals.set(key, []);
    intervals.get(key).push(bar);
  }
  $("bridge-chart").style.height = `${Math.max(410, labels.length * (16 + intervals.size * 8) + 100)}px`;
  chart.resize();
  chart.setOption({
    animation: false, backgroundColor: "#ffffff", aria: { enabled: true },
    grid: { left: compact() ? 125 : 195, right: 20, top: 28, bottom: 68 },
    xAxis: { type: "value", name: unit, nameLocation: "start", nameGap: 6 },
    yAxis: { type: "category", inverse: true, data: labels,
      axisLabel: { width: compact() ? 115 : 180, overflow: "truncate", interval: 0 } },
    legend: { type: "scroll", bottom: 6, left: 4, right: 4 },
    tooltip: { trigger: "item", confine: true, formatter: (item) =>
      `${item.name}<br>${item.seriesName}<br>${number(item.value, 2)} ${unit}` },
    series: [...intervals].map(([name, rows], index) => ({
      name: `${name} ${rows[0].party}`.trim(), type: "bar",
      data: rows.map((bar) => bar.end),
      itemStyle: { color: partyColour[rows[0].party] ?? palette[index % palette.length],
        opacity: index % 2 ? .7 : 1 },
    })),
  }, true);
}

function renderSpending() {
  const view = $("spending-view").value;
  $("spending-baseline-control").hidden = !["comparison", "real_index"].includes(view);
  if (view === "real_index") {
    const base = actualByYear.get(settings.baseline).values;
    const keys = ["expenses", "non_interest", "health", "education", "welfare_other", "nz_superannuation",
      "transport", "law_order", "defence", "administration", "economic_services", "other_functions"];
    if (!Number.isFinite(base.welfare_other)) keys.splice(4, 2, "welfare");
    const amount = (key, v) => key === "non_interest" ? v.expenses - v.finance_costs : v[key];
    const baseValue = (key) => flowMeasure("capita", amount(key, base), base);
    timeChart("growth", keys.filter((key) => baseValue(key) > 0).map((key) => [key, defs[key]]), (key, v, year) => {
      const current = flowMeasure("capita", amount(key, v), v);
      return year < settings.baseline || current == null ? null : 100 * (current / baseValue(key));
    }, "index", { minYear: settings.baseline });
    $("growth-note").textContent = `Real spending per person, indexed to 100 in June ${settings.baseline}. Click the legend to show or hide expenditure categories. ${flowBasis("capita")}`;
    return;
  }
  if (view === "comparison") {
    const baseline = actualByYear.get(settings.baseline).values;
    const growthKeys = ["expenses", "non_interest", "net_core_debt", "stats_gdp", "cpi", "population", "prices_population"];
    const amount = (key, v) => {
      if (key === "non_interest") return v.expenses - v.finance_costs;
      if (key === "prices_population") return v.cpi * v.population;
      return v[key];
    };
    timeChart("growth", growthKeys.map((key) => [key, defs[key]]), (key, value, year) => {
      const start = amount(key, baseline);
      const current = amount(key, value);
      return year < settings.baseline || !Number.isFinite(current) || !Number.isFinite(start) || start === 0
        ? null : 100 * (current / start);
    }, "index", { minYear: settings.baseline });
    $("growth-note").textContent = `Baseline June ${settings.baseline}. The baseline equals 100. The CPI and population benchmark multiplies the two growth factors. The series use June actuals.`;
    return;
  }
  const modes = {
    real: ["NZ$ per person", (v) => v.real_spending_per_person,
      `In year-to-June ${data.spending_base_year} dollars using the average all-groups CPI over each fiscal year and the average of four quarter-end population estimates. CPI measures household prices. It does not measure the cost of delivering government services.`],
    nominal: ["NZ$bn", (v) => billions(v.expenses), "Published annual core Crown expenses in nominal dollars."],
    gdp: ["% of GDP", (v) => pct(v.expenses, v.gdp), "Annual core Crown expenses divided by Treasury’s matching nominal GDP."],
  };
  const [unit, value, note] = modes[view];
  timeChart("growth", [["expenses", defs.expenses]], (_, v) => value(v), unit, { digits: view === "real" ? 0 : 1 });
  $("growth-note").textContent = note;
}

function flowMeasure(mode, amount, values) {
  if (!Number.isFinite(amount)) return null;
  if (mode === "gdp") return pct(amount, values.gdp);
  if (mode === "nominal") return billions(amount);
  if (!Number.isFinite(values.fiscal_deflator)) return null;
  const real = amount * values.fiscal_deflator;
  if (mode === "real" || mode === "annualised") return billions(real);
  return values.average_population > 0 ? real * 1e6 / values.average_population : null;
}

const flowUnits = { gdp: "% of GDP", nominal: "NZ$bn", real: "real NZ$bn", capita: "real NZ$ per person" };

function flowBasis(mode) {
  if (mode === "real" || mode === "capita") {
    return `In year-to-June ${data.spending_base_year} dollars using fiscal-year average CPI${mode === "capita" ? " and population" : ""}.`;
  }
  return mode === "gdp" ? "Uses nominal GDP for the matching fiscal year." : "Annual amounts at published prices.";
}

function renderFiscal() {
  const mode = $("size-unit").value;
  const size = (amount, v) => flowMeasure(mode, amount, v);
  timeChart("size", [
    ["non_interest", "Expenses excluding finance costs"], ["finance_costs", "Finance costs"],
    ["expenses", "Total core Crown expenses"],
  ], (key, v, year) => {
    if (key === "expenses") return year > latestFiscal.year ? size(v.expenses, v) : null;
    return size(key === "non_interest" ? v.expenses - v.finance_costs : v.finance_costs, v);
  }, flowUnits[mode], { stack: true, start: $("size-full").checked ? 1994 : settings.from,
    forecast: mode === "gdp" || mode === "nominal", shocks: true });
  $("size-basis").textContent = `${flowBasis(mode)} Dotted markers identify the global financial crisis (2008), Canterbury earthquakes (2011) and COVID-19 (2020) fiscal years.`;

  const key = $("fiscal-series").value;
  const measures = {
    obegalx: ["OBEGAL excluding ACC", "Total Crown operating balance before gains and losses, excluding ACC."],
    obegal: ["OBEGAL", "Total Crown operating balance before gains and losses, including ACC."],
    primary: ["Core Crown primary balance", "Core Crown revenue less expenses, plus finance costs and less interest revenue. Verified inputs start in 2018."],
    cyclic_obegalx: ["Cyclically adjusted OBEGALx", "Treasury’s model estimate removes the estimated impact of the economic cycle."],
    structural_obegalx: ["Structural OBEGALx", "Treasury’s model estimate also removes identified one-offs. A comparable structural primary balance is unavailable."],
    operating_balance: ["Total Crown operating balance", "Total Crown operating balance including gains and losses."],
  };
  const [label, note] = measures[key];
  const adjusted = key === "cyclic_obegalx" || key === "structural_obegalx";
  timeChart("fiscal", [[key, label]], (_, v) => adjusted ? v[key] : pct(v[key], v.gdp),
    adjusted ? "% of nominal potential GDP" : "% of GDP", {
      bars: true, forecast: true, observedStatus: adjusted ? "Treasury estimate" : "actual",
    });
  $("fiscal-basis").textContent = `${note} ${adjusted ? "PREFU 2026 figures use nominal potential GDP. Choose that vintage to see forecasts." : "Uses nominal GDP for the matching fiscal year."}`;

  const taxMode = $("tax-unit").value;
  timeChart("tax", [["tax_revenue", "Core Crown tax revenue"], ["revenue", "Total core Crown revenue"]],
    (key, v) => flowMeasure(taxMode, v[key], v), flowUnits[taxMode], { forecast: ["gdp", "nominal"].includes(taxMode) });
  $("tax-basis").textContent = flowBasis(taxMode);
}

function render() {
  settings = selected();
  renderSpending();
  bridge();
  renderFiscal();
  const latest = latestFiscal;
  const debtBase = data.actual.findLast((row) => row.year <= latest.year && row.values.cpi > 0);
  const debt = settings.debtUnit;
  const debtKey = $("debt-series").value;
  const debtTitle = $("debt-series").selectedOptions[0].textContent;
  const debtLabels = { gdp: "% of GDP", nominal: "NZ$bn", real: "NZ$bn", capita: "real NZ$ per person" };
  timeChart("debt", [[debtKey, debtTitle]], (_, v) => {
    const amount = v[debtKey];
    if (debt === "gdp") return pct(amount, v.gdp);
    if (debt === "nominal") return billions(amount);
    if (!(v.cpi > 0 && Number.isFinite(amount))) return null;
    const real = amount * debtBase.values.cpi / v.cpi;
    return debt === "real" ? billions(real) : v.population > 0 ? real * 1e6 / v.population : null;
  }, debtLabels[debt], { forecast: debt === "gdp" || debt === "nominal", digits: debt === "capita" ? 0 : 1 });
  const debtDate = debtBase.year;
  const definitions = {
    net_core_debt: "Excludes the NZ Superannuation Fund and core Crown advances.",
    gross_debt: "Gross debt is distinct from total Crown borrowings and the former gross sovereign-issued debt series.",
    net_debt: "Treasury’s consolidated net debt indicator includes the NZ Superannuation Fund and core Crown advances.",
    former_net_core_debt: "The historical definition is shown separately through its last published year.",
  };
  $("debt-note").textContent = `${definitions[debtKey]} ${["real", "capita"].includes(debt) ? `In June ${debtDate} dollars using June CPI${debt === "capita" ? " and June-end population" : ""}.` : ""}`;

  const compositionFrom = Math.max(settings.from, 1994);
  const split = compositionFrom >= 2018;
  const keys = data.functions.flatMap((key) => key === "welfare" && split
    ? ["welfare_other", "nz_superannuation"] : [key]);
  if (compositionFrom <= 1996) keys.push("fx_losses");
  const share = settings.compositionUnit === "share";
  timeChart("composition", keys.map((key) => [key, defs[key]]), (key, v) => {
    if (!Number.isFinite(v.expenses)) return null;
    const amount = key === "fx_losses" ? (v[key] ?? 0) : v[key];
    return share ? pct(amount, v.expenses) : billions(amount);
  }, share ? "% of expenses" : "NZ$bn", { stack: true, minYear: 1994 });
  $("composition-note").textContent = split ? "NZ Superannuation is shown separately from other welfare."
    : "Pensions are included in welfare for a consistent breakdown across the selected range.";
}

function demographicChart(id, metrics, unit, digits = 0) {
  const exports = [["period_end", "series", "value", "unit", "source_release"]];
  const series = metrics.map(([key, title, accepts], index) => {
    const points = [];
    for (const row of data.demographics) {
      const value = row.values[key];
      if (!Number.isFinite(value) || (accepts && !accepts(row.period))) continue;
      points.push([Date.parse(row.period), value]);
      exports.push([row.period, title, value, unit, row.sources[key][0]]);
    }
    return baseLine(title, palette[index], points);
  });
  exportsByFigure.set(id, exports);
  charts.get(id).setOption({
    animation: false, useUTC: true, backgroundColor: "#fff", aria: { enabled: true },
    grid: { left: 12, right: 20, top: 28, bottom: series.length > 1 ? 50 : 24, containLabel: true },
    legend: { show: series.length > 1, type: "scroll", bottom: 4 },
    tooltip: {
      trigger: "axis", confine: true,
      formatter(items) {
        const date = new Date(items[0].axisValue);
        const period = new Intl.DateTimeFormat("en-NZ", {
          dateStyle: "medium", timeZone: "UTC",
        }).format(date);
        return [`<strong>${period}</strong>`, ...items.map((item) =>
          `${item.marker}${item.seriesName} &nbsp; <strong>${number(item.value[1], digits)} ${unit}</strong>`)].join("<br>");
      },
    },
    xAxis: { type: "time", axisLabel: { hideOverlap: true }, axisPointer: { snap: true } },
    yAxis: { type: "value", name: unit, scale: id !== "population-change",
      nameTextStyle: { align: "left", color: "#526563" }, splitLine: { lineStyle: { color: "#dce5e2" } } },
    series,
  }, true);
}

function renderDemographics() {
  const latest = data.demographics.findLast((row) => Number.isFinite(row.values.population));
  const date = new Intl.DateTimeFormat("en-NZ", { dateStyle: "long", timeZone: "UTC" })
    .format(new Date(latest.period));
  $("population-latest").textContent = `${number(latest.values.population, 0)} people at ${date}. Quarterly estimates may be revised.`;
  demographicChart("population", [["population", "Estimated resident population"]], "people");
  const migration = $("population-change").value === "migration";
  demographicChart("population-change", migration ? [
    ["net_migration", "Intentions-based estimates", (period) => period < "2001-01-01"],
    ["net_migration", "Outcomes-based estimates", (period) => period >= "2001-01-01"],
  ] : [
    ["live_births", "Registered live births"],
    ["registered_deaths", "Registered deaths"],
    ["natural_increase", "Natural increase"],
  ], "people");
  $("population-change-note").textContent = migration
    ? "Calendar-year estimates. Stats NZ changed from an intentions-based to an outcomes-based measure in 2001. Recent estimates are provisional."
    : "Calendar-year registrations. Stats NZ applies confidentiality rounding to these series.";
  const fertility = $("population-profile").value === "fertility_rate";
  demographicChart("population-profile", fertility ? [["fertility_rate", "Total fertility rate"]]
    : [["median_age", "Median age"]], fertility ? "births per woman" : "years", fertility ? 2 : 1);
  $("population-profile-note").textContent = fertility
    ? "The average number of births per woman implied by the age-specific fertility rates for each calendar year."
    : "Half the estimated resident population at 31 December is younger than the median age.";
}

function renderTakeaways(baselineYear) {
  const baseline = actualByYear.get(baselineYear);
  const latestPopulation = data.actual.findLast((row) =>
    row.year <= latestFiscal.year && Number.isFinite(row.values.population));
  if (latestPopulation && baseline.values.population > 0) {
    const from = baseline.values.population;
    const to = latestPopulation.values.population;
    const change = 100 * (to / from - 1);
    const direction = change > 0 ? "grew" : change < 0 ? "fell" : "held steady";
    $("population-takeaway").textContent = `New Zealand’s population ${direction}${change ? ` by ${number(Math.abs(change))}%` : ""}, from ${number(from / 1e6, 2)} million in June ${baselineYear} to ${number(to / 1e6, 2)} million in June ${latestPopulation.year}.`;
  }

  const from = baseline.values;
  const to = latestFiscal.values;
  const change = 100 * (to.expenses / from.expenses - 1);
  const direction = change > 0 ? "rose" : change < 0 ? "fell" : "held steady";
  const fromShare = pct(from.expenses, from.gdp);
  const toShare = pct(to.expenses, to.gdp);
  const share = Number.isFinite(fromShare) && Number.isFinite(toShare)
    ? ` Spending went from ${number(fromShare)}% to ${number(toShare)}% of GDP.` : "";
  const latestReal = actualByYear.get(data.spending_base_year);
  const realChange = latestReal && from.real_spending_per_person > 0
    ? 100 * (latestReal.values.real_spending_per_person / from.real_spending_per_person - 1) : null;
  const realDirection = realChange > 0 ? "rose" : realChange < 0 ? "fell" : "held steady";
  const realSummary = realChange == null ? "" : `After inflation and population growth, spending per person ${realDirection}${realChange ? ` by ${number(Math.abs(realChange))}%` : ""} from the year to June ${baselineYear} to ${latestReal.year}.`;
  const nominal = `Core Crown spending ${direction}${change ? ` by ${number(Math.abs(change))}%` : ""} in nominal dollars from the year to June ${baselineYear} to ${latestFiscal.year}.`;
  $("spending-takeaway").textContent = [realSummary, nominal + share].filter(Boolean).join(" ");
}

function briefingLine(id, rows, getValue, format, title) {
  const chart = echarts.init($(id));
  chart.setOption({
    animation: false,
    aria: { enabled: true },
    grid: { top: 15, right: 22, bottom: 30, left: 8, containLabel: true },
    xAxis: {
      type: "category", boundaryGap: false,
      data: rows.map((row) => String(row.year)),
      axisLabel: { color: "#526563", hideOverlap: true, showMinLabel: true, showMaxLabel: true },
      axisTick: { show: false }, axisLine: { lineStyle: { color: "#b8c8c4" } },
    },
    yAxis: {
      type: "value", scale: true, splitNumber: 4,
      axisLabel: { formatter: format, color: "#526563" },
      splitLine: { lineStyle: { color: "#dce5e2" } },
    },
    tooltip: {
      trigger: "axis", confine: true,
      formatter: ([item]) => `June ${item.name}<br>${item.value == null ? "No observation" : format(item.value)}`,
    },
    series: [baseLine(title, palette[0], rows.map(({ values }) => {
      const value = getValue(values);
      return Number.isFinite(value) ? value : null;
    }), { showSymbol: true, symbolSize: 5 })],
  });
  const observer = new ResizeObserver(() => chart.resize());
  observer.observe($(id));
}

function renderBriefing(baselineYear) {
  const start = actualByYear.get(baselineYear);
  const end = data.actual.findLast(({ values }) =>
    ["population", "real_spending_per_person", "net_core_debt", "gdp"]
      .every((key) => Number.isFinite(values[key])));
  const a = start.values;
  const b = end.values;
  const rows = data.actual.filter(({ year }) => year >= start.year && year <= end.year);
  briefingLine("briefing-population-chart", rows, (v) => v.population,
    (v) => `${number(v / 1e6, 2)}m`, "Population");
  briefingLine("briefing-spending-chart", rows, (v) => v.real_spending_per_person,
    (v) => `NZ$${number(v, 0)}`, "Annual spending per person after inflation");
  briefingLine("briefing-debt-chart", rows, (v) => pct(v.net_core_debt, v.gdp),
    (v) => `${number(v, 1)}%`, "Net core Crown debt as a share of GDP");
  const percent = (first, last) => 100 * (last / first - 1);
  const change = (value) => value > 0 ? `rose ${number(value)}%`
    : value < 0 ? `fell ${number(Math.abs(value))}%` : "held steady";
  $("briefing-period").textContent = `June ${start.year} to June ${end.year} · actual figures`;
  $("briefing-population").textContent = `The population ${change(percent(a.population, b.population))}, from ${number(a.population / 1e6, 2)} million to ${number(b.population / 1e6, 2)} million.`;
  $("briefing-spending").textContent = `Spending per person ${change(percent(a.real_spending_per_person, b.real_spending_per_person))} after inflation.`;
  $("briefing-spending-context").textContent = `Core Crown spending went from ${number(pct(a.expenses, a.gdp))}% to ${number(pct(b.expenses, b.gdp))}% of the economy. The per-person figure divides central government spending by the population.`;
  $("briefing-debt").textContent = `Net core Crown debt went from ${number(pct(a.net_core_debt, a.gdp))}% to ${number(pct(b.net_core_debt, b.gdp))}% of the economy.`;

  const separatePensions = [a, b].every((row) => Number.isFinite(row.welfare_other) &&
    Number.isFinite(row.nz_superannuation));
  const functions = data.functions.flatMap((key) => key === "welfare" && separatePensions
    ? ["welfare_other", "nz_superannuation"] : [key]);
  const drivers = functions.map((key) => [key, billions(b[key] - a[key])])
    .filter(([, amount]) => amount > 0).sort((left, right) => right[1] - left[1]).slice(0, 3);
  const labels = { welfare_other: "Other welfare and social security", welfare: "Welfare and pensions" };
  $("briefing-drivers").replaceChildren(...drivers.map(([key, amount]) => {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = labels[key] ?? defs[key];
    const total = document.createElement("strong");
    total.textContent = `+NZ$${number(amount)} billion`;
    const bar = document.createElement("span");
    bar.className = "briefing-bar";
    bar.style.width = `${100 * amount / drivers[0][1]}%`;
    bar.setAttribute("aria-hidden", "true");
    item.append(name, total, bar);
    return item;
  }));
}

async function init() {
  const embedded = $("dashboard-data");
  if (embedded) {
    data = JSON.parse(embedded.textContent);
    const files = JSON.parse($("dashboard-files").textContent);
    document.querySelectorAll(".downloads a").forEach((link) => {
      const name = link.getAttribute("href");
      link.addEventListener("click", (event) => {
        event.preventDefault();
        download(files[name], name, "text/plain;charset=utf-8");
      });
    });
  } else {
    const response = await fetch("data.json");
    if (!response.ok) throw new Error(`Data request returned ${response.status}`);
    data = await response.json();
  }
  actualByYear = new Map(data.actual.map((row) => [row.year, row]));
  latestFiscal = data.actual.findLast((row) => Number.isFinite(row.values.expenses));
  for (const [id, rows] of Object.entries(data.forecasts)) {
    if (!rows.some((row) => row.year > latestFiscal.year)) continue;
    const [kind, year] = id.split("_");
    const label = { befu: "Budget", prefu: "Pre-election", hyefu: "Half-year" }[kind];
    const qualifiers = id.split("_").slice(2);
    $("forecast").add(new Option(`${label} ${year}${qualifiers.length ? " · " + qualifiers.join(" ") : ""}`, id));
  }
  const latest = latestFiscal;
  $("snapshot-date").textContent = `Year ended 30 June ${latest.year} · actuals`;
  for (const [id, key] of [["expenses", "expenses"], ["debt", "net_core_debt"], ["tax", "tax_revenue"]]) {
    $("stat-" + id).textContent = `NZ$${number(billions(latest.values[key]))}b`;
    $("share-" + id).textContent = `${number(pct(latest.values[key], latest.values.gdp))}% of GDP`;
  }
  const baselines = data.actual.filter((row) => ["expenses", "net_core_debt", "cpi", "population", "stats_gdp"]
    .every((key) => Number.isFinite(row.values[key]) && row.values[key] !== 0)).map((row) => row.year);
  const defaultBaseline = baselines.includes(2018) ? 2018 : baselines[0];
  selectYears($("baseline"), baselines, defaultBaseline);
  renderTakeaways(defaultBaseline);
  selectRange();
  $("briefing").hidden = false;
  renderBriefing(defaultBaseline);
  const analysis = $("analysis");
  analysis.hidden = false;
  const openForLink = () => {
    const target = document.getElementById(location.hash.slice(1));
    if (!target || !analysis.contains(target)) return;
    analysis.open = true;
    requestAnimationFrame(() => target.scrollIntoView());
  };
  window.addEventListener("hashchange", openForLink);
  openForLink();
  const showCharts = () => {
    if (!analysis.open) return;
    if (!charts.size) setupCharts(defaultBaseline);
    else charts.forEach((chart) => chart.resize());
  };
  analysis.addEventListener("toggle", showCharts);
  showCharts();
  $("status").hidden = true;
}

function setupCharts(defaultBaseline) {
  const analysis = $("analysis");
  for (const name of names) charts.set(name, echarts.init($(`${name}-chart`)));
  footer("growth", ["treasury", "stats"]);
  footer("bridge", ["treasury", "annual"]);
  footer("size", ["treasury", "stats", "forecast"]);
  footer("debt", ["treasury", "stats", "forecast"]);
  footer("fiscal", ["treasury", "annual", "structural", "forecast"]);
  footer("tax", ["treasury", "stats", "forecast"]);
  footer("composition", ["treasury", "annual"]);
  footer("population", ["population"]);
  footer("population-change", ["demographics"]);
  footer("population-profile", ["demographics"]);
  for (const id of ["population-change", "population-profile"]) {
    $(id).addEventListener("change", renderDemographics);
  }
  for (const id of ["start-year", "end-year", "baseline", "spending-view", "forecast", "bridge-unit", "bridge-view", "size-unit", "size-full", "fiscal-series", "tax-unit", "debt-unit", "debt-series", "composition-unit"]) {
    $(id).addEventListener("change", () => {
      if (["start-year", "end-year", "forecast"].includes(id)) selectRange(id);
      render();
    });
  }
  $("reset").addEventListener("click", () => {
    $("forecast").value = "";
    $("start-year").value = defaultBaseline;
    $("end-year").selectedIndex = $("end-year").length - 1;
    $("baseline").value = defaultBaseline;
    $("spending-view").value = "real";
    $("bridge-unit").value = "gdp";
    $("bridge-view").value = "waterfall";
    $("size-unit").value = "gdp";
    $("size-full").checked = true;
    $("tax-unit").value = "gdp";
    $("fiscal-series").value = "obegalx";
    $("debt-series").value = "net_core_debt";
    $("debt-unit").value = "gdp";
    $("composition-unit").value = "share";
    selectRange();
    render();
  });
  let timer;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!analysis.open) return;
      charts.forEach((chart) => chart.resize());
      render();
    }, 100);
  });
  render();
  renderDemographics();
}

init().catch((error) => {
  console.error(error);
  $("analysis").hidden = true;
  $("briefing").hidden = true;
  $("status").textContent = "The dashboard could not load. Source data is available below.";
});
