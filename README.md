# The Crown Ledger

The Crown Ledger is an independent, politically neutral project tracking New Zealand’s public finances. This first release contains the data foundation for the dashboard.

Python reads pinned official source snapshots and builds canonical CSVs. The build runs offline after the Python dependency is installed. Later phases will use these CSVs to build static JSON for a vanilla JavaScript and Apache ECharts dashboard on GitHub Pages.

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
