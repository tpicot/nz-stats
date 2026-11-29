import csv
import gzip
import hashlib
import unittest
from datetime import date, timedelta
from decimal import Decimal

from scripts.build import DATA, FUNCTIONS, RAW


def read(name):
    with (DATA / name).open(newline="", encoding="utf-8") as stream:
        return list(csv.DictReader(stream))


class DataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = read("observations.csv")
        cls.series = {r["series_id"]: r for r in read("series.csv")}
        cls.releases = {r["release_id"]: r for r in read("releases.csv")}
        cls.values = {
            (r["series_id"], r["period_end"], r["release_id"]): Decimal(r["value"])
            for r in cls.rows
        }

    def value(self, series, end, release="hfi_2026"):
        return self.values[series, end, release]

    def test_keys_periods_and_values(self):
        self.assertEqual(len(self.series), len(read("series.csv")))
        self.assertEqual(len(self.releases), len(read("releases.csv")))
        self.assertEqual(len(self.values), len(self.rows))
        self.assertEqual({r["series_id"] for r in self.rows}, set(self.series))
        for row in self.rows:
            sid, rid = row["series_id"], row["release_id"]
            self.assertIn(rid, self.releases)
            self.assertTrue(row["source_locator"])
            self.assertIn(row["status"], ("actual", "forecast"))
            end = date.fromisoformat(row["period_end"])
            value = Decimal(row["value"])
            self.assertTrue(value.is_finite())
            self.assertNotEqual((end + timedelta(days=1)).month, end.month)
            if sid in {"cpi", "population", "gdp"}:
                self.assertGreater(value, 0)
            if sid == "population":
                self.assertEqual(value, value.to_integral_value())
            if self.series[sid]["measure_type"] in {"stock", "index", "snapshot"}:
                self.assertEqual(row["period_start"], "")
            elif row["period_start"]:
                start = date.fromisoformat(row["period_start"])
                self.assertEqual(start.day, 1)
                self.assertIn((end.year - start.year) * 12 + end.month - start.month + 1, (3, 12))
            else:
                self.assertEqual(end.isoformat(), "1990-06-30")
                self.assertIn(sid, {"cash_expenditure", "cash_receipts", "cash_balance"})

    def test_release_artifact_hashes(self):
        for release in self.releases.values():
            self.assertTrue(release["url"].startswith("https://"))
            retrieved = date.fromisoformat(release["retrieval_date"])
            if release["publication_date"]:
                self.assertLessEqual(date.fromisoformat(release["publication_date"]), retrieved)
            path = RAW / release["file"]
            payload = path.read_bytes()
            self.assertEqual(hashlib.sha256(payload).hexdigest(), release["sha256"])
            upstream = gzip.decompress(payload) if path.suffix == ".gz" else payload
            self.assertEqual(hashlib.sha256(upstream).hexdigest(), release["upstream_sha256"])

    def test_functional_expenses_reconcile(self):
        for release, latest in (("hfi_2025", 2025), ("hfi_2026", 2026)):
            for year in range(1994, latest + 1):
                with self.subTest(release=release, year=year):
                    end = f"{year}-06-30"
                    total = sum(self.value(sid, end, release) for sid in FUNCTIONS)
                    fx = ("fx_losses", end, release)
                    self.assertEqual(fx in self.values, year <= 1996)
                    if fx in self.values:
                        total += self.values[fx]
                    self.assertLessEqual(abs(total - self.value("expenses", end, release)), Decimal("0.000001"))

    def test_interim_functions_reconcile(self):
        release, end = "interim_sep_2026", "2026-09-30"
        renamed = {"welfare", "other_functions"}
        detail = ("welfare_excl_gsf", "gsf_pensions", "heritage", "primary_services",
                  "housing", "environment", "other_expenses")
        total = sum(self.value(sid, end, release) for sid in (*(set(FUNCTIONS) - renamed), *detail))
        self.assertEqual(total, self.value("expenses", end, release))

    def test_independent_annual_cross_checks(self):
        for year in (2025, 2026):
            end = f"{year}-06-30"
            for sid in ("tax_revenue", "revenue", "expenses", "obegalx", "net_core_debt", "operating_balance"):
                self.assertEqual(self.value(sid, end, "annual_charts_2026"), self.value(sid, end))
            for sid in ("gross_debt", "finance_costs"):
                self.assertEqual(self.value(sid, end, "annual_2026"), self.value(sid, end))
            for combined, members in {
                "welfare": ("welfare_excl_gsf", "gsf_pensions"),
                "other_functions": ("heritage", "primary_services", "housing", "environment", "other_expenses"),
            }.items():
                self.assertEqual(sum(self.value(sid, end, "annual_2026") for sid in members),
                                 self.value(combined, end))

    def test_annual_pension_and_interest_backfill(self):
        expected = {
            2018: (13699, 1175),
            2019: (14562, 1099),
            2020: (15521, 850),
            2021: (16569, 716),
            2022: (17764, 858),
            2023: (19517, 2862),
            2024: (21574, 4441),
            2025: (23191, 4189),
            2026: (24721, 3519),
        }
        for sid, column in (("nz_superannuation", 0), ("interest_revenue", 1)):
            actuals = {}
            for (series, end, release), value in self.values.items():
                if series == sid and end.endswith("-06-30") and release.startswith("annual_"):
                    actuals.setdefault(int(end[:4]), set()).add(value)
            self.assertEqual(actuals, {year: {values[column]} for year, values in expected.items()})

    def test_debt_concepts_and_coverage(self):
        for sid, start, end, count in [
            ("net_core_debt", "1992-06-30", "2026-06-30", 35),
            ("gross_debt", "1972-03-31", "2026-06-30", 55),
            ("former_net_core_debt", "1972-03-31", "2022-06-30", 51),
            ("net_debt", "2008-06-30", "2026-06-30", 19),
        ]:
            periods = sorted(period for series, period, release in self.values
                             if (series, release) == (sid, "hfi_2026"))
            self.assertEqual((periods[0], periods[-1], len(periods)), (start, end, count))
        self.assertEqual(self.value("net_core_debt", "2026-06-30"), 186784)
        self.assertEqual(self.value("gross_debt", "2026-06-30"), 227448)

    def test_stats_series_and_gdp_vintages(self):
        self.assertEqual(self.value("population", "2026-09-30", "stats_population_sep_2026"), 5372400)
        for sid, rid, start, end, count in [
            ("population", "stats_population_sep_2026", "1991-03-31", "2026-09-30", 143),
            ("cpi", "stats_cpi_sep_2026", "1914-06-30", "2026-09-30", 423),
            ("gdp", "stats_gdp_jun_2026", "1972-03-31", "2026-06-30", 95),
        ]:
            periods = sorted(period for series, period, release in self.values if (series, release) == (sid, rid))
            self.assertEqual((periods[0], periods[-1], len(periods)), (start, end, count))
        self.assertEqual(self.value("gdp", "2026-06-30"), 456843)
        self.assertEqual(self.value("gdp", "2026-06-30", "stats_gdp_jun_2026"), 456842)
        self.assertNotEqual(self.value("gdp", "2025-06-30", "befu_2026"), self.value("gdp", "2025-06-30"))

    def test_actual_and_forecast_vintages(self):
        for release, start, stop in (("befu_2026", 2026, 2030), ("prefu_2026", 2027, 2031)):
            for sid in ("expenses", "gdp", "net_core_debt", "gross_debt", "operating_balance"):
                years = {int(r["period_end"][:4]) for r in self.rows
                         if (r["release_id"], r["series_id"], r["status"]) == (release, sid, "forecast")}
                self.assertEqual(years, set(range(start, stop + 1)))
        (provisional,) = [r for r in self.rows if (r["release_id"], r["series_id"], r["period_end"])
                          == ("prefu_2026", "expenses", "2026-06-30")]
        self.assertEqual((provisional["status"], provisional["source_status"]), ("actual", "Unaudited Actual"))
        self.assertNotEqual(Decimal(provisional["value"]), self.value("expenses", "2026-06-30"))

    def test_government_intervals(self):
        governments = read("governments.csv")
        self.assertLess(date.fromisoformat(governments[0]["start_date"]), date(1972, 3, 31))
        self.assertEqual(governments[-1]["end_date"], "")
        for row, successor in zip(governments, governments[1:]):
            self.assertLess(date.fromisoformat(row["start_date"]), date.fromisoformat(row["end_date"]))
            self.assertEqual(row["end_date"], successor["start_date"])
        for row in governments:
            self.assertIn(row["release_id"], self.releases)
            self.assertEqual(row["lead_party"], row["parties"].split("/")[0])
            self.assertTrue(row["prime_minister"])


if __name__ == "__main__":
    unittest.main()
