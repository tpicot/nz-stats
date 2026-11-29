"""Build the static dashboard from canonical observations."""
import argparse
import base64
import csv
import json
import shutil
from decimal import Decimal
from pathlib import Path

from build import DATA, DEMOGRAPHIC_ROWS, FUNCTIONS

ROOT = DATA.parent
FISCAL = ("expenses", "revenue", "finance_costs", "net_core_debt", "gross_debt", "former_net_core_debt", "net_debt",
          "operating_balance", "obegal", "obegalx", "tax_revenue", "gdp", *FUNCTIONS,
          "fx_losses")
FORECAST_PREFIXES = ("befu_", "prefu_", "hyefu_")


def rows(name):
    with (DATA / name).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def snapshot():
    observations = rows("observations.csv")
    releases = {row["release_id"]: row for row in rows("releases.csv")}
    catalog = {row["series_id"]: row for row in rows("series.csv")}
    definitions = ("nz_superannuation", "interest_revenue", "housing")
    order = {key: index for index, key in enumerate(releases)}
    vintage_order = lambda key: (releases[key]["publication_date"], releases[key]["retrieval_date"], order[key])
    historical = max((key for key in releases if key.startswith("hfi_")), key=vintage_order)
    forecasts = sorted((key for key in releases if key.startswith(FORECAST_PREFIXES)), key=vintage_order)
    values = {}
    quarterly = {"cpi": {}, "population": {}}
    for row in observations:
        end = row["period_end"]
        if row["series_id"] in quarterly and row["status"] == "actual":
            selected = quarterly[row["series_id"]]
            previous = selected.get(end)
            if not previous or vintage_order(row["release_id"]) > vintage_order(previous["release_id"]):
                selected[end] = row
        if not end.endswith("-06-30"):
            continue
        key, series, status = row["release_id"], row["series_id"], row["status"]
        if key == historical and series in FISCAL:
            vintage = "actual"
        elif key == "treasury_prefu2026_adjusted":
            vintage = "prefu_2026" if status == "forecast" else "actual"
        elif key in forecasts and series in FISCAL and status == "forecast":
            vintage = key
        elif series in definitions and key.startswith("annual_") and status == "actual":
            vintage = "actual"
        elif key.startswith("stats_") and series in {"gdp", "cpi", "population"}:
            vintage = "actual"
            if series == "gdp":
                series = "stats_gdp"
        else:
            continue
        index = (vintage, int(end[:4]), series)
        previous = values.get(index)
        if previous and vintage_order(previous["release_id"]) >= vintage_order(key):
            continue
        values[index] = row

    groups = {key: {} for key in ("actual", *forecasts)}
    for (vintage, year, series), row in sorted(values.items()):
        annual = groups[vintage].setdefault(year, {"year": year, "values": {}, "sources": {}})
        annual["values"][series] = Decimal(row["value"])
        annual["sources"][series] = [row["release_id"], row["source_locator"]]

    for annual in groups["actual"].values():
        value = annual["values"]
        if all(key in value for key in ("expenses", "finance_costs", "revenue", "interest_revenue")):
            value["primary"] = value["revenue"] - value["expenses"] + value["finance_costs"] - value["interest_revenue"]
        if "welfare" in value and "nz_superannuation" in value:
            pension = value["nz_superannuation"]
            if not 0 <= pension <= value["welfare"]:
                raise ValueError(f"NZ Superannuation exceeds welfare in {annual['year']}")
            value["welfare_other"] = value["welfare"] - pension

    cpi = quarterly["cpi"]
    population = quarterly["population"]
    fiscal_cpi = {}
    for year, annual in groups["actual"].items():
        values_for_year = annual["values"]
        if "expenses" not in values_for_year:
            continue
        quarter_ends = (f"{year - 1}-09-30", f"{year - 1}-12-31", f"{year}-03-31", f"{year}-06-30")
        if all(end in cpi for end in quarter_ends):
            fiscal_cpi[year] = sum(Decimal(cpi[end]["value"]) for end in quarter_ends) / 4
            annual["spending_cpi_sources"] = [[cpi[end]["release_id"], cpi[end]["source_locator"]]
                                             for end in quarter_ends]
        if all(end in population for end in quarter_ends):
            values_for_year["average_population"] = sum(Decimal(population[end]["value"]) for end in quarter_ends) / 4
            annual["spending_population_sources"] = [[population[end]["release_id"], population[end]["source_locator"]]
                                                    for end in quarter_ends]

    spending_base_year = max(fiscal_cpi, default=None)
    if spending_base_year is not None:
        base_cpi = fiscal_cpi[spending_base_year]
        for year, average in fiscal_cpi.items():
            value = groups["actual"][year]["values"]
            value["fiscal_cpi"] = average
            value["fiscal_deflator"] = base_cpi / average
            if value.get("average_population", 0) > 0:
                value["real_spending_per_person"] = value["expenses"] * value["fiscal_deflator"] * 1_000_000 / value["average_population"]

    demographic_series = {"population", *(row[0] for row in DEMOGRAPHIC_ROWS.values())}
    demographics = {}
    for row in observations:
        sid = row["series_id"]
        if sid not in demographic_series or row["status"] != "actual":
            continue
        period = row["period_end"]
        values_by_series = demographics.setdefault(period, {})
        previous = values_by_series.get(sid)
        if previous and vintage_order(previous["release_id"]) >= vintage_order(row["release_id"]):
            continue
        values_by_series[sid] = row

    demographic_data = []
    for period, group in sorted(demographics.items()):
        demographic_data.append({
            "period": period,
            "values": {sid: Decimal(row["value"]) for sid, row in group.items()},
            "sources": {sid: [row["release_id"], row["source_locator"]] for sid, row in group.items()},
        })

    used = {ref[0] for group in groups.values() for row in group.values() for ref in row["sources"].values()}
    used.update(ref[0] for row in demographic_data for ref in row["sources"].values())
    used.update(ref[0] for row in groups["actual"].values() for ref in row.get("spending_cpi_sources", []))
    used.update(ref[0] for row in groups["actual"].values() for ref in row.get("spending_population_sources", []))
    return {
        "spending_base_year": spending_base_year,
        "demographics": demographic_data,
        "actual": list(groups["actual"].values()),
        "forecasts": {key: list(groups[key].values()) for key in forecasts},
        "governments": rows("governments.csv"),
        "series": catalog,
        "functions": list(FUNCTIONS),
        "releases": {key: releases[key] for key in sorted(used)},
        "fiscal_release": historical,
    }


DOWNLOADS = ("observations.csv", "series.csv", "releases.csv", "governments.csv",
             "METHODOLOGY.md", "SOURCES.md")


def standalone(destination, path):
    def read(name):
        return (destination / name).read_text(encoding="utf-8")

    def embedded_json(content):
        return content.replace("<", "\\u003c")

    html = read("index.html")
    css = read("style.css").replace("chevron.svg",
                                   "data:image/svg+xml;base64," + base64.b64encode(
                                       (destination / "chevron.svg").read_bytes()).decode("ascii"))
    attachments = json.dumps({name: read(name) for name in DOWNLOADS}, ensure_ascii=False)
    html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>{css}</style>")
    html = html.replace('  <script defer src="vendor/echarts.min.js"></script>\n'
                        '  <script defer src="dashboard.js"></script>\n', "")
    extra = f'<script id="dashboard-data" type="application/json">{embedded_json(read("data.json"))}</script>\n'
    extra += f'<script id="dashboard-files" type="application/json">{embedded_json(attachments)}</script>\n'
    extra += f'<script>{read("vendor/echarts.min.js")}</script>\n<script>{read("dashboard.js")}</script>\n'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(html.replace("</body>", extra + "</body>"), encoding="utf-8")


def build(destination):
    shutil.copytree(ROOT / "site", destination, dirs_exist_ok=True)
    result = snapshot()
    (destination / "data.json").write_text(json.dumps(result, default=float, allow_nan=False,
                                                       separators=(",", ":")) + "\n", encoding="utf-8")
    for name in ("observations.csv", "series.csv", "releases.csv", "governments.csv"):
        shutil.copyfile(DATA / name, destination / name)
    for name in ("METHODOLOGY.md", "SOURCES.md"):
        shutil.copyfile(ROOT / name, destination / name)
    (destination / ".nojekyll").touch()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    parser.add_argument("--standalone", type=Path, help="Also write one offline HTML file")
    args = parser.parse_args()
    build(args.output)
    if args.standalone:
        standalone(args.output, args.standalone)
