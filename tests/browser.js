"use strict";

// This file is loaded after the dashboard script on a temporary CI page.
const timer = setInterval(() => {
  if (!document.getElementById("status").hidden) return;
  const analysis = document.getElementById("analysis");
  if (!analysis.open) {
    if (charts.size || document.querySelectorAll(".briefing-chart canvas").length < 3 ||
        document.getElementById("briefing").hidden ||
        document.getElementById("briefing-drivers").children.length !== 3) {
      document.body.dataset.smoke = "failed";
      document.body.dataset.smokeError = "Overview should show its own three trend charts and three spending drivers before opening detailed charts";
      clearInterval(timer);
      return;
    }
    analysis.querySelector("summary").click();
    return;
  }
  if (!charts.size) return;
  clearInterval(timer);
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  function choose(id, value) {
    const select = document.getElementById(id);
    select.value = value;
    assert(select.value === value, `Option ${value} is missing from ${id}`);
    select.dispatchEvent(new Event("change"));
  }
  try {
    assert(charts.size === 10, "Expected ten charts");
    assert(window.innerWidth + 1 >= document.documentElement.scrollWidth, "Page overflows its viewport");
    const chapters = [...document.querySelectorAll("#dashboard > .chapter")].map((chapter) => chapter.id);
    assert(chapters.join(",") === "demographics,spending", "Population should open the dashboard before spending");
    assert(document.getElementById("population-takeaway").textContent.includes("June 2018"),
      "Population takeaway should identify its baseline");
    const spendingTakeaway = document.getElementById("spending-takeaway").textContent;
    assert(spendingTakeaway.includes("nominal dollars") && spendingTakeaway.includes("of GDP"),
      "Spending takeaway should distinguish nominal amounts from GDP shares");
    const realSpending = exportsByFigure.get("growth").at(-1);
    assert(realSpending[4] === "NZ$ per person" && realSpending[3] > 0, "Real spending should be the default view");
    choose("spending-view", "nominal");
    assert(exportsByFigure.get("growth").at(-1)[4] === "NZ$bn", "Nominal spending did not render");
    choose("spending-view", "gdp");
    assert(exportsByFigure.get("growth").at(-1)[4] === "% of GDP", "GDP share did not render");
    choose("spending-view", "comparison");
    const growthBase = exportsByFigure.get("growth").slice(1).filter(([year]) => year === 2018);
    assert(growthBase.length === 7 && growthBase.every((row) => row[3] === 100), "Baseline does not rebase all seven series");
    assert(charts.get("growth").getOption().series[0].markArea.data
      .some(([left]) => left.xAxis === Date.parse("2023-11-27")), "Government shading lost the exact transition date");

    choose("baseline", "2020");
    assert(exportsByFigure.get("growth").slice(1).every(([year]) => year >= 2020), "Growth predates the new baseline");
    const size = exportsByFigure.get("size").slice(1);
    assert(size[0][0] === 1994 && charts.get("size").getOption().series[0].stack === "functions",
      "Size chart must show complete stacked history by default");
    const latestSize = size.filter(([year]) => year === latestFiscal.year).reduce((total, row) => total + row[3], 0);
    assert(Math.abs(latestSize - 100 * latestFiscal.values.expenses / latestFiscal.values.gdp) < 1e-9,
      "Size chart components do not reconcile");
    choose("size-unit", "capita");
    assert(exportsByFigure.get("size").at(-1)[4] === "real NZ$ per person", "Size per capita did not render");
    choose("fiscal-series", "structural_obegalx");
    assert(exportsByFigure.get("fiscal").at(-1)[1] === "Treasury estimate" &&
      exportsByFigure.get("fiscal").at(-1)[4] === "% of nominal potential GDP", "Structural fiscal estimate was relabelled");
    choose("spending-view", "real_index");
    assert(exportsByFigure.get("growth").slice(1).filter(([year]) => year === 2020).every((row) => row[3] === 100),
      "Functional spending index did not start at 100");
    choose("bridge-unit", "gdp");
    const bridge = exportsByFigure.get("bridge").slice(1);
    assert(bridge.some(([label]) => label.includes("subtotal")), "Bridge lacks a government subtotal");
    assert(bridge.every((row) => row.at(-1) === "pp of GDP"), "Bridge units did not change");
    assert(bridge.some((row) => row[0] === "June 2023 subtotal"), "Bridge did not anchor the 2023 handover");
    choose("bridge-unit", "annualised");
    assert(document.getElementById("bridge-view").disabled && exportsByFigure.get("bridge").at(-1)[7] === "% per year",
      "Annualised growth must use grouped bars");
    choose("bridge-unit", "gdp");
    choose("start-year", "1994");
    assert(exportsByFigure.get("bridge").some(([label]) => label === "Net FX losses / gains"), "Bridge omits old-GAAP FX line");
    choose("debt-unit", "capita");
    assert(exportsByFigure.get("debt").at(-1)[3] > 30000, "Per-capita debt was not calculated in dollars");
    choose("debt-unit", "real");
    const real = exportsByFigure.get("debt").at(-1);
    const observed = actualByYear.get(real[0]).values;
    const expected = observed.net_core_debt / 1000 * latestFiscal.values.cpi / observed.cpi;
    assert(Math.abs(real[3] - expected) < 1e-9, "Real debt did not use base-year CPI");
    choose("debt-unit", "gdp");
    const vintage = [...document.getElementById("forecast").options].at(-1).value;
    if (vintage) {
      choose("forecast", vintage);
      assert(exportsByFigure.get("debt").some(([year, status]) => year > latestFiscal.year && status === vintage),
        "Forecast vintage was not rendered");
      assert(charts.get("debt").getOption().series.some((series) => series.lineStyle.type === "dashed"),
        "Forecast line is not dashed");
    }
    choose("composition-unit", "nominal");
    assert(exportsByFigure.get("composition").at(-1).at(-1) === "NZ$bn", "Composition unit did not change");
    document.getElementById("reset").click();
    assert(document.getElementById("baseline").value === "2018", "Reset did not restore the baseline");
    assert(charts.get("growth").getDataURL({ type: "png" }).startsWith("data:image/png"), "PNG export failed");
    assert(exportsByFigure.get("population").at(-1)[0] === data.demographics.at(-1).period,
      "Population chart omits the latest quarter");
    choose("population-change", "migration");
    const migration = exportsByFigure.get("population-change").slice(1);
    assert(migration.some(([period, title]) => period === "2000-12-31" && title.startsWith("Intentions")),
      "Migration omits the pre-2001 basis");
    assert(migration.some(([period, title]) => period === "2001-12-31" && title.startsWith("Outcomes")),
      "Migration omits the post-2000 basis");
    choose("population-profile", "fertility_rate");
    assert(exportsByFigure.get("population-profile").at(-1)[3] === "births per woman",
      "Fertility control did not switch series");
    document.body.dataset.smoke = "passed";
  } catch (error) {
    document.body.dataset.smoke = "failed";
    document.body.dataset.smokeError = error.message;
  }
}, 20);
