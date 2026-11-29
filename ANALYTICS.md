# The Crown Ledger fiscal analytics and visualisation specification

## 1. Objective

Develop New Zealand's leading independent, evidence-based fiscal monitoring website. Help readers understand changes in the size and composition of government, fiscal performance across governments, fiscal sustainability, allocation of additional expenditure and changes in service delivery. Prioritise analytical insight, statistical integrity, political neutrality and accessibility.

## 2. Core fiscal dashboard

Implement these in priority order.

1. **Size of government.** Stack core Crown finance costs and other expenditure as percentages of fiscal-year GDP over the longest comparable period. Shade governing parties. Offer nominal NZ dollars, real NZ dollars and real NZ dollars per capita.
2. **Functional expenditure bridge.** Use a horizontal waterfall and grouped horizontal bars for changes between selected years and across successive governments. Break out welfare and social security, NZ Superannuation, health, education, finance costs, transport, law and order, defence, administration, housing and other expenditure where comparable detail permits. Default to percentage points of GDP. Offer nominal and real NZ$ billions, real expenditure per capita and annualised change. Include handover subtotals and reconcile functions to the aggregate. Separate pensions where possible.
3. **Fiscal balance and structural position.** Use diverging annual bars centred on zero. Offer OBEGAL or its applicable successor, primary fiscal balance, cyclically adjusted fiscal balance and structural primary fiscal balance as GDP shares. Use official Treasury estimates when available. Label Treasury's denominator and accounting scope, document breaks and leave unsupported structural adjustments absent. The aim is to distinguish financing costs, cyclical effects and temporary shocks.
4. **Government indebtedness.** Show historical lines with net core Crown debt as a share of GDP by default. Offer nominal debt, real debt, real debt per capita, gross debt and alternative official net debt definitions. Preserve distinctions between definitions and between actuals and forecasts.
5. **Real expenditure per capita.** Index each selected series to 100 in a selectable baseline. Include total and non-interest expenditure, health, education, welfare, superannuation and other major functions. Support series selection and sector-specific denominators where defensible, such as pupils or people aged 65 and over. Align fiscal price and population periods.
6. **Taxation and revenue.** Plot core Crown tax and total revenue as shares of GDP, plus personal income tax, corporate income tax, GST and other taxes. Offer nominal, real and per-capita measures.
7. **Cost of servicing debt.** Plot interest expense divided by tax revenue, nominal GDP and expenditure. Also show real interest expense per resident.
8. **Growth relative to the economy.** Plot indexed nominal spending, nominal non-interest spending, government debt, nominal GDP, CPI, population and the combined CPI and population benchmark. Default to 2018 and let readers select the baseline. Multiply the CPI and population growth factors.
9. **Public sector workforce.** Plot public service FTEs, wider public sector employment, FTEs per 1,000 residents, wider public sector employment as a share of total employment, real personnel expenditure and real personnel expenditure per resident where comparable. Distinguish core public servants, teachers, healthcare workers and other frontline staff. Explain organisational boundary changes and outsourcing.
10. **Forecast accuracy and fiscal credibility.** Show historical actuals alongside selectable Budget and fiscal-update vintages for expenditure, tax revenue, fiscal balance, net debt and nominal GDP. Preserve vintages and measure forecast errors at consistent horizons against later outcomes.

## 3. Government comparisons

Provide a dedicated page for individual parliamentary terms and continuous periods of government with comparable data. Include a functional expenditure bridge per selected period.

| Metric | Entry | Latest or exit | Total change | Annualised change |
| --- | --- | --- | --- | --- |
| Expenditure / GDP | | | | |
| Non-interest expenditure / GDP | | | | |
| Tax revenue / GDP | | | | |
| Net debt / GDP | | | | |
| Primary fiscal balance / GDP | | | | |
| Structural primary balance / GDP | | | | |
| Interest expense / tax revenue | | | | |
| Real GDP per capita | | | | |
| Real expenditure per capita | | | | |
| Public service FTEs per capita | | | | |

Maintain exact dates of governments taking office separately from election dates. Document how fiscal years map to political terms, which annual observations anchor entry and exit, and where inherited budgets matter. Report cumulative and annualised changes using the same method across governments. Show when a change occurred without attributing causation. Exclude composite grades and subjective political weightings.

## 4. Public service outcomes

Build outcome coverage after establishing reliable core fiscal analysis.

| Sector | Spending and outcomes |
| --- | --- |
| Health | Real expenditure and elective procedures per capita, waiting times, emergency department performance, age-standardised outcomes when available |
| Education | Real expenditure per pupil, literacy and numeracy, attendance, attainment, international assessments |
| Welfare | Real expenditure per working-age resident, benefit recipients as a share of working-age population, long-term dependency, employment and participation, superannuation spending relative to the eligible population |
| Law and order | Real expenditure per capita, Police staffing, victimisation, recorded crime, resolution rates |
| Transport | Real expenditure, infrastructure investment, road condition, journey reliability, deaths and serious injuries |
| Housing | Real housing expenditure, social housing stock and waiting lists, affordability |
| Public administration | Real administrative expenses, public service employment, processing times and service delivery indicators |

Use paired charts, comparable indexes and defensible expenditure-per-output measures. Account for demographics, demand, sector inflation, lags, reporting changes and external factors. Keep correlations descriptive and qualify expenditure-to-outcome ratios.

## 5. Analytical standards

- Store original observations and calculate ratios, deflation, per-capita values, indexes and annualised changes programmatically. Use matching annual nominal GDP. GDP-share differences are percentage points. Annualised nominal or real growth uses CAGR, and annualised GDP-share change divides percentage-point change by elapsed years.
- Use fiscal-year average population and prices where appropriate for flows. Use corresponding point-in-time denominators for balances. Document methods.
- Use authoritative sources, preserve original files and release metadata, retain forecast vintages, flag revisions and methodology changes, and distinguish actuals, estimates and forecasts. Leave missing observations absent. Reconcile functions and validate automatically.
- Keep core Crown, total Crown and general government scopes distinct. Separate operating expenditure and capital investment.
- Use neutral titles and factual explanations, apply identical methods to all governments, show full available histories with user-selectable periods, and annotate the GFC, Canterbury earthquakes, COVID-19 and other material shocks. Keep description separate from causal claims.

## 6. Chart design

Use muted red for Labour, muted blue for National and appropriately neutral or distinct styling for other governments. Shade terms subtly and keep fiscal series neutral. Draw forecasts with dashed lines or distinct styling. Use clear, consistent units and number formats, zero for ordinary bars, clearly labelled line scales and minimal dual axes. Avoid decorative visuals, 3D and unnecessary animation. Ensure accessibility and mobile responsiveness.

Give every chart a descriptive title, explanation, units and measurement basis, direct source attribution, latest update date, relevant qualifications, exact period/value/unit tooltips, underlying CSV and chart image download.

## 7. Information architecture

The overview has six flagship charts covering expenditure/GDP, the functional bridge, structural primary balance, net debt/GDP, real expenditure per capita and tax/GDP. Consolidate detailed sections for expenditure, taxation and revenue, debt and sustainability, government comparisons, workforce, outcomes, forecasts and credibility, and data and methodology. Avoid unnecessary pages or navigation. Share date ranges, baseline, term, actual/forecast and nominal/real, per-capita and GDP-share controls where meaningful. Exclude mathematically inappropriate choices.

## 8. Technical implementation

Retain Python acquisition and transformation, canonical CSVs, DuckDB where useful, generated JSON, vanilla HTML/CSS/JavaScript, Apache ECharts, GitHub Actions and GitHub Pages. Reuse chart and data components. Keep fiscal observations out of frontend code. Add a backend, persistent database or framework only for a compelling, documented need. Keep the site fast, accessible and maintainable.

## 9. Delivery phases

1. **Core fiscal intelligence.** Validate and extend history, build the six flagship charts and common measures, document sources and verify against canonical data.
2. **Government comparisons.** Build scorecards, functional bridges and annualised comparisons. Add interest burden and workforce analysis.
3. **Fiscal credibility.** Backfill forecast vintages and add consistent-horizon forecast-error and Budget versus actual comparisons.
4. **Value for money.** Add sector expenditure and outcome data, then publish qualified comparative and expenditure-per-output views.

## 10. Acceptance criteria

Before marking a phase complete, verify all sources, test material calculations, reconcile functional expenditures, distinguish actuals and forecasts, document political attribution, verify desktop/mobile and source/download links, preserve missing values and confirm automated deployment.

## 11. Instructions for agents

Review the repository, sources, methodology and existing implementation. Conduct a gap analysis, update the roadmap and implement the highest-priority outstanding work incrementally. Preserve existing working behaviour and avoid unnecessary rewrites. Document unavailable or incompatible data and proceed with supported work. Maintain this file as `ANALYTICS.md` and reference it from `AGENTS.md`.

Report features, source changes, analytical decisions, validation, remaining data gaps and the next recommended task. Prioritise reliable insight.
