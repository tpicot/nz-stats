import json
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_site import build, snapshot, standalone
from update_historical import Links, PUBLICATION, verify


class DashboardTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = snapshot()
        cls.actual = {row["year"]: row for row in cls.data["actual"]}

    def test_fiscal_metrics_use_actuals_and_matching_sources(self):
        row = self.actual[2026]
        values = row["values"]
        self.assertEqual(values["gdp"], Decimal("456843"))
        self.assertEqual(values["stats_gdp"], Decimal("456842"))
        self.assertEqual(values["primary"], Decimal("-2134"))
        self.assertEqual(values["welfare_other"] + values["nz_superannuation"], values["welfare"])
        self.assertEqual(row["sources"]["expenses"][0], self.data["fiscal_release"])
        self.assertNotIn("primary", self.actual[2017]["values"])
        self.assertNotIn("welfare_other", self.actual[2017]["values"])

    def test_forecast_denominators_and_no_placeholder_values(self):
        for release in ("befu_2026", "prefu_2026"):
            for row in self.data["forecasts"][release]:
                self.assertEqual(row["sources"]["expenses"][0], release)
                self.assertEqual(row["sources"]["gdp"][0], release)
                self.assertNotIn("population", row["values"])
                self.assertNotIn("primary", row["values"])

    def test_real_spending_matches_complete_fiscal_years(self):
        from build_site import rows

        cpi = {row["period_end"]: Decimal(row["value"]) for row in rows("observations.csv")
               if row["series_id"] == "cpi"}
        population = {row["period_end"]: Decimal(row["value"]) for row in rows("observations.csv")
                      if row["series_id"] == "population"}

        def index(series, year):
            return sum(series[period] for period in (
                f"{year-1}-09-30", f"{year-1}-12-31", f"{year}-03-31", f"{year}-06-30",
            )) / 4

        base = self.data["spending_base_year"]
        for year in (2018, base):
            row = self.actual[year]
            value = row["values"]
            expected = value["expenses"] * (index(cpi, base) / index(cpi, year)) * 1_000_000 / index(population, year)
            self.assertEqual(value["real_spending_per_person"], expected)
            self.assertEqual(len(row["spending_cpi_sources"]), 4)
            self.assertEqual(len(row["spending_population_sources"]), 4)
        self.assertNotIn("real_spending_per_person", self.actual[1992]["values"])

    def test_treasury_adjusted_balance_preserves_scope_and_vintage(self):
        row = self.actual[2026]
        self.assertEqual(row["values"]["structural_obegalx"], Decimal("-0.9003447270809181"))
        self.assertEqual(row["sources"]["structural_obegalx"], ["treasury_prefu2026_adjusted", "Data 8!E16"])
        forecast = next(row for row in self.data["forecasts"]["prefu_2026"] if row["year"] == 2027)
        self.assertEqual(forecast["values"]["cyclic_obegalx"], Decimal("-0.6740457357654646"))
        self.assertNotIn("structural_primary", row["values"])

    def test_demographics_retain_original_periods_and_sources(self):
        from build_site import rows

        by_date = {row["period"]: row for row in self.data["demographics"]}
        self.assertEqual(len([row for row in by_date.values() if "median_age" in row["values"]]), 35)
        december = by_date["2025-12-31"]
        self.assertEqual(december["values"]["median_age"], Decimal("38.4"))
        self.assertEqual(december["values"]["fertility_rate"], Decimal("1.55"))
        self.assertEqual(december["sources"]["live_births"][0], "stats_demographics_2025")
        self.assertEqual(by_date["2026-09-30"]["values"]["population"], 5372400)
        migration = {row["period_end"]: row["basis"] for row in rows("observations.csv")
                     if row["series_id"] == "net_migration"}
        self.assertEqual(migration["2000-12-31"], "Intentions-based")
        self.assertEqual(migration["2001-12-31"], "Outcomes-based")

    def test_historical_workbook_discovery_uses_treasury_source(self):
        links = Links()
        path = "/sites/default/files/2026-11/fiscaltimeseries1972-2026-year-end26.xlsx"
        links.feed(f'<a href="{path}">Workbook</a><a href="https://example.org{path}">Other</a>')
        self.assertEqual(links.urls, {PUBLICATION.split("/publications")[0] + path})

    def test_historical_validation_rejects_lost_data_and_bad_totals(self):
        from build import RAW, historical

        previous = list(historical(RAW / "hfi25.xlsx", "hfi_2025"))
        current = list(historical(RAW / "hfi26.xlsx", "hfi_2026"))
        verify(current, previous, 2026)
        with self.assertRaisesRegex(ValueError, "removes"):
            verify(current[1:], previous, 2026)
        bad = [{**row, "value": "1"} if row["series_id"] == "health" and
               row["period_end"] == "2026-06-30" else row for row in current]
        with self.assertRaisesRegex(ValueError, "do not reconcile"):
            verify(bad, previous, 2026)

    def test_static_and_standalone_artifacts(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary)
            build(path / "dist")
            standalone(path / "dist", path / "website.html")
            dist = path / "dist"
            self.assertEqual(json.loads((dist / "data.json").read_text())["fiscal_release"],
                             self.data["fiscal_release"])
            html = (path / "website.html").read_text()
            self.assertIn('id="dashboard-data"', html)
            self.assertIn('id="dashboard-files"', html)
            self.assertNotIn('src="dashboard.js"', html)
            self.assertTrue((dist / "vendor" / "NOTICE").is_file())


if __name__ == "__main__":
    unittest.main()
