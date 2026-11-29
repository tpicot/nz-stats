# The Crown Ledger

The Crown Ledger is an independent, politically neutral project tracking New Zealand’s public finances. The dashboard covers spending growth, spending by function, debt and fiscal performance.

Python reads pinned official source snapshots and builds canonical CSVs. The build runs offline after the Python dependency is installed. A second Python build produces JSON for a static dashboard written in vanilla JavaScript with Apache ECharts 5.6.0. The chart library is vendored with its Apache licence and notice so the website and offline copy work without a third-party CDN.

## Rebuild and validate

Run these commands from the repository root with Python 3.10 or later.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python scripts/build.py
python -m unittest discover -s tests -v
git diff --exit-code -- data/observations.csv data/releases.csv
```

The final command checks that rebuilding an unchanged checkout reproduces the tracked outputs. On an intentional source update, review and commit the data diff.

## Repository layout

| Path | Contents |
| --- | --- |
| `data/observations.csv` | Source observations with period dates, status, release ID, exact source locator and source basis where supplied |
| `data/series.csv` | Series IDs, metric definitions, units, frequency, accounting scope and measure type |
| `data/governments.csv` | Exact leadership and government-composition intervals with lead and participating parties |
| `data/releases.csv` | Release IDs, publisher, dates, URLs, filenames and SHA-256 hashes |
| `data/sources.json` | Input manifest pinning every archived artifact and its parser |
| `data/raw/` | Source snapshots. The Stats NZ GDP CSV is stored as lossless gzip |
| `data/statement_extracts.csv` | Reviewed statement table transcriptions with page references |
| `scripts/build.py`, `tests/test_data.py` | Deterministic ingestion and validation |

See [Methodology](METHODOLOGY.md), [Sources and coverage](SOURCES.md) and [Roadmap](ROADMAP.md).

## Build and publish the website

```sh
python scripts/build_site.py --standalone /tmp/the-crown-ledger.html
python -m http.server 8000 --directory dist
```

Open `http://localhost:8000` for the static site or open the standalone HTML directly in a browser. The standalone file includes the chart library, data and downloads.

The **Validate and publish dashboard** workflow validates the source data, builds the site, checks desktop, mobile and offline rendering in Chrome, and uploads a downloadable offline build. To publish on GitHub Pages, an administrator must select **GitHub Actions** as the source under the repository’s **Settings → Pages**. Availability for a private repository depends on the GitHub plan. The scheduled job checks for a new Treasury historical workbook weekly and commits and publishes only after the workbook and build pass validation. Forecasts, additional statements and Stats NZ snapshots use the manifest review process in [AGENTS.md](AGENTS.md).
