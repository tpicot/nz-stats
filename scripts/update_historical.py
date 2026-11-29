"""Discover and archive new Treasury Historical Fiscal Indicators workbooks."""
import hashlib
import json
import re
import tempfile
from datetime import date, datetime
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

from openpyxl import load_workbook

from build import DATA, FUNCTIONS, RAW, historical

PUBLICATION = (
    "https://www.treasury.govt.nz/publications/information-release/"
    "data-fiscal-time-series-historical-fiscal-indicators"
)
HOST = urlsplit(PUBLICATION).netloc
FILENAME = re.compile(r"/fiscaltimeseries1972-(\d{4})-year-end\d+\.xlsx$", re.I)


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = set()

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                url = urljoin(PUBLICATION, href)
                if urlsplit(url).netloc == HOST and FILENAME.search(urlsplit(url).path):
                    self.urls.add(url)


def fetch(url, limit):
    request = Request(url, headers={"User-Agent": "The-Crown-Ledger/1.0 (+https://github.com/tpicot/nz-stats)"})
    with urlopen(request, timeout=30) as response:
        if urlsplit(response.geturl()).netloc != HOST:
            raise ValueError(f"Unexpected download host for {url}")
        payload = response.read(limit + 1)
    if len(payload) > limit:
        raise ValueError(f"Download exceeds size limit for {url}")
    return payload


def periods(observations):
    return {(ob["series_id"], ob["period_end"]): Decimal(ob["value"]) for ob in observations}


def verify(candidate, previous, through):
    old = periods(previous)
    new = periods(candidate)
    if old.keys() - new.keys():
        raise ValueError("Treasury release removes previously available observations")
    if max(period for (sid, period) in new if sid == "expenses") != f"{through}-06-30":
        raise ValueError("Treasury workbook does not reach the fiscal year in its filename")
    for year in range(1994, through + 1):
        end = f"{year}-06-30"
        value = sum(new[sid, end] for sid in FUNCTIONS)
        value += new.get(("fx_losses", end), 0)
        if abs(value - new["expenses", end]) > Decimal("0.000001"):
            raise ValueError(f"Functional expenses do not reconcile in {year}")
        for sid in ("gdp", "revenue", "tax_revenue", "net_core_debt", "gross_debt", "operating_balance"):
            if (sid, end) not in new:
                raise ValueError(f"Treasury workbook lacks {sid} for {year}")
        if new["gdp", end] <= 0:
            raise ValueError(f"Invalid GDP denominator in {year}")


def update():
    links = Links()
    links.feed(fetch(PUBLICATION, 2_000_000).decode("utf-8"))
    if not links.urls:
        raise ValueError("Historical Fiscal Indicators workbook link could not be found")
    year = max(int(FILENAME.search(urlsplit(url).path)[1]) for url in links.urls)
    (url,) = [url for url in links.urls if int(FILENAME.search(urlsplit(url).path)[1]) == year]
    payload = fetch(url, 5_000_000)
    digest = hashlib.sha256(payload).hexdigest()
    manifest = DATA / "sources.json"
    sources = json.loads(manifest.read_text(encoding="utf-8"))
    if any(item["sha256"] == digest for item in sources):
        print(f"Treasury historical workbook for {year} is already archived.")
        return

    previous = max((item for item in sources if item["reader"] == "historical"),
                   key=lambda item: (item["publication_date"], item["retrieval_date"], sources.index(item)))
    identifier = f"hfi_{year}_{digest[:12]}"
    path = RAW / f"{identifier}.xlsx"
    with tempfile.TemporaryDirectory() as temporary:
        candidate = Path(temporary) / path.name
        candidate.write_bytes(payload)
        with candidate.open("rb") as stream:
            book = load_workbook(stream, read_only=True, data_only=True)
            published = str(book["Summary"]["A3"].value or "")
            book.close()
        publication_date = datetime.strptime(published.removeprefix("Published "), "%d %B %Y").date()
        if publication_date < date.fromisoformat(previous["publication_date"]) or publication_date > date.today():
            raise ValueError(f"Unexpected Treasury publication date {publication_date}")
        verify(historical(candidate, identifier),
               historical(RAW / previous["file"], previous["release_id"]), year)

    sources.append({
        "release_id": identifier, "publisher": "NZ Treasury",
        "publication_date": publication_date.isoformat(), "retrieval_date": date.today().isoformat(),
        "url": url, "file": path.name, "sha256": digest, "upstream_sha256": digest, "reader": "historical",
    })
    path.write_bytes(payload)
    manifest.write_text(json.dumps(sources, indent=2) + "\n", encoding="utf-8")
    print(f"Archived {identifier}")


if __name__ == "__main__":
    update()
