"""Rebuild canonical CSVs from the archived release snapshots."""
import calendar
import csv
import gzip
import hashlib
import html
import json
import re
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from openpyxl import load_workbook

DATA = Path(__file__).resolve().parents[1] / "data"
RAW = DATA / "raw"
SPENDING = "Spending"
REVENUE = "Revenue, Surplus measures"
DEBT = "Debt, Net Worth"

# Historical workbook columns and expected headings, in source order.
HFI = {
    SPENDING: {
        "C": ("cash_expenditure", "Financial Net Expenditure"),
        "D": ("expenses", "Core Crown Expenses"),
        "E": ("total_expenses", "Total Crown Expenses"),
        "G": ("welfare", "Social security and welfare, GSF"),
        "H": ("health", "Health"),
        "I": ("education", "Education"),
        "J": ("administration", "Core Government Services"),
        "K": ("law_order", "Law and order"),
        "L": ("defence", "Defence"),
        "M": ("transport", "Transport and communications"),
        "N": ("economic_services", "Economic and Industrial Services"),
        "O": ("other_functions", "Heritage, culture and recreation; Primary Services, Housing and community development, Environemntal protection, Other"),
        "P": ("finance_costs", "Finance costs"),
        "Q": ("fx_losses", "Net foreign exchange gains(-)/losses"),
    },
    REVENUE: {
        "C": ("cash_balance", "Adjusted Financial Balance"),
        "D": ("operating_balance", "Total Crown Operating Balance"),
        "E": ("obegalx", "Total Crown OBEGALx"),
        "F": ("obegal", "Total Crown OBEGAL"),
        "J": ("tax_revenue", "Core Crown Tax Revenue"),
        "L": ("cash_receipts", "Cash Receipts"),
        "M": ("revenue", "Core Crown  Revenue"),
        "N": ("total_revenue", "Total Crown Revenue"),
    },
    DEBT: {
        "C": ("borrowings", "Total Crown Borrowings"),
        "D": ("sovereign_debt", "Gross Sovereign-issued Debt"),
        "E": ("gross_debt", "Gross debt"),
        "J": ("former_net_core_debt", "(Former) Core Crown Net Debt"),
        "K": ("net_core_debt", "Core Crown Net Debt"),
        "L": ("net_debt", "Net Debt"),
    },
    "Nominal GDP": {"C": ("gdp", "Nominal GDP")},
}
FUNCTIONS = tuple(item[0] for column, item in HFI[SPENDING].items() if column in "GHIJKLMNOP")

FORECASTS = {
    "Core Crown tax revenue": "tax_revenue",
    "Core Crown revenue": "revenue",
    "Total Crown revenue": "total_revenue",
    "Core Crown expenses": "expenses",
    "Total Crown expenses": "total_expenses",
    "Operating balance (excluding minority interests)": "operating_balance",
    "OBEGAL (excluding ACC)": "obegalx",
    "OBEGAL (excluding minority interests)": "obegal",
    "Net debt": "net_debt",
    "Gross debt1": "gross_debt",
    "Net core Crown debt2": "net_core_debt",
    "Nominal expenditure GDP (revised)": "gdp",
}

OBS_FIELDS = (
    "series_id", "period_start", "period_end", "value", "status", "release_id",
    "source_locator", "basis", "source_status",
)


def record(series, end, value, release, locator, *, basis="", status="actual",
           source_status="", months=None, unknown_start=False):
    if isinstance(value, bool):
        raise ValueError(f"{release} {locator}: unexpected boolean")
    number = Decimal(str(value))
    if not number.is_finite():
        raise ValueError(f"{release} {locator}: non-finite number")
    start = ""
    if months and not unknown_start:
        index = end.year * 12 + end.month - months
        year, month = divmod(index, 12)
        start = date(year, month + 1, 1).isoformat()
    return dict(zip(OBS_FIELDS, (
        series, start, end.isoformat(), format(number, "f"), status, release,
        locator, basis, source_status,
    )))


def end_of_month(year, month):
    return date(year, month, calendar.monthrange(year, month)[1])


def historical(path, release):
    work = load_workbook(path, data_only=True)
    for name, columns in HFI.items():
        sheet = work[name]
        basis = ""
        for column, (_, heading) in columns.items():
            header = 3 if name == "Nominal GDP" else 4
            if str(sheet[f"{column}{header}"].value).strip() != heading:
                raise ValueError(f"{release}: unexpected {name} column {column}")
        for row in range(5, sheet.max_row + 1):
            token = sheet[f"B{row}"].value
            match = re.fullmatch(r"(\d{4})[†*^#]*", str(token).strip())
            if not match:
                break
            year = int(match[1])
            if year != 1972 + row - 5:
                raise ValueError(f"{release}: unexpected {name} period in row {row}")
            month = 3 if year < 1990 else 6
            if sheet[f"A{row}"].value:
                basis = str(sheet[f"A{row}"].value).strip()
            for column, (series, _) in columns.items():
                cell = sheet[f"{column}{row}"]
                if cell.value in (None, "-", "–", "n/a", "NA"):
                    continue
                if year < 1994 and series in FUNCTIONS:
                    # Historical cash classifications are retained in the raw workbook.
                    continue
                stock = name == DEBT
                yield record(
                    series, end_of_month(year, month), cell.value, release,
                    f"{name}!{cell.coordinate}", basis=basis,
                    months=None if stock else 12,
                    unknown_start=year == 1990 and name != "Nominal GDP",
                )


def forecast(path, release):
    sheet = load_workbook(path, data_only=True)["Fiscal Time Series"]
    used = set()
    for row in sheet.iter_rows(min_row=6):
        if row[1].value == "% GDP":
            break
        heading = str(row[2].value or row[1].value).strip()
        heading = heading.removesuffix("3") if heading.startswith("Nominal expenditure GDP") else heading
        if heading not in FORECASTS:
            continue
        series = FORECASTS[heading]
        if series in used:
            raise ValueError(f"{release}: repeated forecast row {heading}")
        used.add(series)
        for cell in row[3:]:
            year_label = str(sheet.cell(4, cell.column).value).strip()
            if not re.fullmatch(r"\d{4}", year_label):
                continue
            year = int(year_label)
            published = str(sheet.cell(5, cell.column).value).strip()
            if published.lower() not in {"actual", "unaudited actual", "forecast", "estimate", "estimated actual"}:
                raise ValueError(f"{release}: unexpected vintage status {published}")
            yield record(
                series, date(year, 6, 30), cell.value, release,
                f"{sheet.title}!{cell.coordinate}",
                status="actual" if published.lower() in {"actual", "unaudited actual"} else "forecast",
                source_status=published,
                months=None if series in {"gross_debt", "net_core_debt", "net_debt"} else 12,
            )
    if used != set(FORECASTS.values()):
        raise ValueError(f"{release}: missing forecast series {set(FORECASTS.values()) - used}")


def stats_csv(path, release, source_series, *, months=None):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            code = row["Series_reference"]
            value = row["Data_value"]
            if code not in source_series or value in {"", "NA"}:
                continue
            year, month = map(int, row["Period"].split("."))
            if months and (row["UNITS"], row["MAGNITUDE"]) != ("Dollars", "6"):
                raise ValueError(f"{release}: unexpected GDP units for {code}")
            if not months and row["UNITS"] != "Index":
                raise ValueError(f"{release}: unexpected CPI units for {code}")
            yield record(source_series[code], end_of_month(year, month), value, release,
                         f"{code}/{row['Period']}", source_status=row["STATUS"], months=months)


def population(path, release):
    page = html.unescape(path.read_text(encoding="utf-8")).replace(r"\/", "/")
    payloads = re.findall(r'"GraphCsvData":("(?:[^"\\]|\\.)*")', page)
    (population_csv,) = (json.loads(payload) for payload in payloads
                         if "Estimated resident population," in payload)
    header, values = csv.reader(population_csv.splitlines())
    if header[0] != "As at" or values[0] != "Estimated resident population":
        raise ValueError("Unexpected Stats NZ population chart")
    for label, value in zip(header[1:], values[1:], strict=True):
        month, year = label.split("-")
        year = int(year)
        when = datetime.strptime(f"{month} {1900 + year if year >= 91 else 2000 + year}", "%b %Y")
        yield record("population", end_of_month(when.year, when.month), value, release,
                     f"GraphCsvData/{label}")


DEMOGRAPHIC_ROWS = {
    10: ("median_age", "Median age (years)", None),
    13: ("live_births", "Live births(2)(3)", 12),
    14: ("registered_deaths", "Deaths(3)(4)", 12),
    16: ("natural_increase", "Natural increase (births minus deaths)(3)", 12),
    20: ("net_migration", "Net migration", 12),
    26: ("fertility_rate", "Total fertility rate (births per woman)(8)", 12),
}


def demographics(path, release):
    sheet = load_workbook(path, data_only=True)["Table 1"]
    if sheet["A4"].value != "Year ended 31 December":
        raise ValueError(f"{release}: unexpected demographic reporting period")
    for row, (series, heading, months) in DEMOGRAPHIC_ROWS.items():
        if sheet.cell(row, 1).value != heading:
            raise ValueError(f"{release}: unexpected demographic row {row}")
        for cell in sheet[row][1:]:
            year = sheet.cell(4, cell.column).value
            if not isinstance(year, int) or cell.value in (None, ".."):
                continue
            basis = ""
            if series == "net_migration":
                basis = "Intentions-based" if year <= 2000 else "Outcomes-based"
            yield record(series, date(year, 12, 31), cell.value, release,
                         f"Table 1!{cell.coordinate}", months=months, basis=basis)


def adjusted_balances(path, release):
    sheet = load_workbook(path, data_only=True)["Data 8"]
    headings = ("Cyclically adjusted OBEGALx", "Structural OBEGALx")
    if tuple(sheet.cell(5, col).value for col in (4, 5)) != headings or sheet["C6"].value != "% of nominal potential GDP":
        raise ValueError("Unexpected Treasury underlying fiscal position workbook format")
    forecast_start = None
    for row in sheet.iter_rows(min_row=7, min_col=2, max_col=8):
        year_label = str(row[0].value)
        if not re.fullmatch(r"\d{4}", year_label):
            break
        year = int(year_label)
        if row[6].value == "forecast":
            forecast_start = year
        for sid, cell in zip(("cyclic_obegalx", "structural_obegalx"), row[2:4]):
            yield record(sid, date(year, 6, 30), cell.value, release, f"Data 8!{cell.coordinate}",
                         months=12, status="forecast" if forecast_start else "actual",
                         source_status="Treasury model estimate" if not forecast_start else "Forecast",
                         basis="% of nominal potential GDP")
    if forecast_start != 2027:
        raise ValueError("Unexpected PREFU 2026 underlying fiscal position forecast boundary")


def annual(path, release):
    work = load_workbook(path, data_only=True)
    sheet = work["Table 1. Key financial results"]
    for row, series, heading in [
        (10, "tax_revenue", "Core Crown tax revenue"), (11, "revenue", "Core Crown revenue"),
        (12, "expenses", "Core Crown expenses"), (13, "obegalx", "OBEGALx1"),
        (15, "net_core_debt", "Net core Crown debt"), (16, "operating_balance", "Operating balance1"),
    ]:
        if str(sheet[f"B{row}"].value).strip() != heading:
            raise ValueError(f"{release}: unexpected annual row {row}")
        for column in "DE":
            year = int(sheet[f"{column}8"].value)
            cell = sheet[f"{column}{row}"]
            yield record(series, date(year, 6, 30), cell.value, release,
                         f"{sheet.title}!{cell.coordinate}", months=None if series == "net_core_debt" else 12)


def transcribed():
    """Read reviewed table values from the retained annual and interim PDFs."""
    with (DATA / "statement_extracts.csv").open(newline="", encoding="utf-8") as stream:
        for row in csv.DictReader(stream):
            yield record(row["series_id"], date.fromisoformat(row["period_end"]), row["value"],
                         row["release_id"], row["source_locator"],
                         months=int(row["months"]) if row["months"] else None)


def write_csv(name, fields, rows):
    with (DATA / name).open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def build():
    manifest = json.loads((DATA / "sources.json").read_text(encoding="utf-8"))
    releases = []
    observations = list(transcribed())
    readers = {
        "historical": historical, "forecast": forecast, "population": population, "annual": annual,
        "demographics": demographics, "adjusted_balances": adjusted_balances,
        "cpi": lambda path, release: stats_csv(path, release, {"CPIQ.SE9A": "cpi"}),
        "gdp": lambda path, release: stats_csv(
            path, release, {"SNEA.SG00NAC00B15": "gdp", "SNEA.SG00NAC00B15J": "gdp"}, months=12),
    }
    for item in manifest:
        path = RAW / item["file"]
        key = item["release_id"]
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest != item["sha256"]:
            raise ValueError(f"{key}: archived bytes differ from pinned SHA-256")
        releases.append({field: value for field, value in item.items() if field != "reader"})
        if item["reader"]:
            observations.extend(readers[item["reader"]](path, key))
    observations.sort(key=lambda row: (row["series_id"], row["period_end"], row["release_id"]))
    keys = [(r["series_id"], r["period_end"], r["release_id"], r["status"]) for r in observations]
    if len(keys) != len(set(keys)):
        raise ValueError("Duplicate observation key")
    write_csv("observations.csv", OBS_FIELDS, observations)
    write_csv("releases.csv", tuple(releases[0]), releases)


if __name__ == "__main__":
    build()
