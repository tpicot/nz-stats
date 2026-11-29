# Working on The Crown Ledger

- Start with the requirements in `ANALYTICS.md`, the gap analysis in `ROADMAP.md`, and `METHODOLOGY.md` and `SOURCES.md`. Use official source observations only.
- Preserve every accepted vintage. Add a release ID and a separate immutable raw snapshot for revised bytes, even if the publisher reused the URL. Pin SHA-256 and record retrieval and publication dates. Leave an unknown publication date blank.
- Keep the original period, status, units and value. Register series definitions and explicit comparability breaks. Verify workbook titles and column meanings before expanding a parser. Retain exact source locators.
- Rebuild with `python scripts/build.py` and run `python -m unittest discover -s tests -v`. Review observation diffs, check row counts and verify comparative periods against the source. Update release-specific tests when adding a vintage.
- Store published levels and amounts in canonical data. Compute ratios, real values, per-capita amounts, growth, combined categories and residuals downstream.
- Keep actuals, unaudited actuals, forecasts and cash/accrual definitions identifiable in all outputs. Check fiscal period start and end before joining.
- Keep political framing descriptive. Fiscal outcomes can reflect inherited policy, economic conditions, accounting changes and events outside a government’s control.
