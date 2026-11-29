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
