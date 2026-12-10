"""Build a compact verse index from eBible's two public-domain editions."""

import io
import json
from pathlib import Path
import re
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parent.parent
ARCHIVES = Path.home() / ".cache" / "verbum-ask-bible-v1"
VERSE_LINE = re.compile(r"^([1-4]?[A-Za-z][A-Za-z0-9]{1,11})\s+(\d+):(\d+)\s+(.+)$")
# VPL files can use BibleWorks abbreviations in place of USFM book IDs.
BOOK_CODES = {
    **{row[0]: row[0] for row in json.loads((ROOT / "ask/books.json").read_text())},
    "SOL": "SNG",
    "SON": "SNG",
    "CANT": "SNG",
    "EZE": "EZK",
    "JOE": "JOL",
    "NAH": "NAM",
    "MAR": "MRK",
    "JOH": "JHN",
    "PHI": "PHP",
    "PHM": "PHM",
    "JAM": "JAS",
    "1JO": "1JN",
    "2JO": "2JN",
    "3JO": "3JN",
    "JDE": "JUD",
    "JTH": "JDT",
    "ADD": "ESG",
    "AZA": "S3Y",
    "EPJ": "LJE",
}


def archive_for(edition):
    file = ARCHIVES / (edition + "_vpl.zip")
    if file.exists():
        return file
    ARCHIVES.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        try:
            with urlopen("https://ebible.org/Scriptures/" + file.name, timeout=25) as response:
                archive = response.read()
            with ZipFile(io.BytesIO(archive)) as downloaded:
                if not any(name.lower().endswith("_vpl.txt") for name in downloaded.namelist()):
                    raise ValueError(f"{file.name} lacks its VPL text")
            file.write_bytes(archive)
            return file
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))


def prepare(edition, suffix, target):
    with ZipFile(archive_for(edition)) as archive:
        member, = [name for name in archive.namelist() if name.lower().endswith("_vpl.txt")]
        lines = archive.read(member).decode("utf-8-sig").splitlines()

    books = {}
    unknown = set()
    for line in lines:
        match = VERSE_LINE.fullmatch(line.strip())
        if not match:
            continue
        code, chapter, verse, text = match.groups()
        book = BOOK_CODES.get(code.upper())
        if not book:
            unknown.add(code)
            continue
        books.setdefault(book, {}).setdefault(str(int(chapter)), {})[str(int(verse))] = text

    count = sum(len(verses) for chapters in books.values() for verses in chapters.values())
    required = {"GEN", "PSA", "ISA", "MAT", "MRK", "LUK", "JHN", "1CO", "REV"}
    if suffix == "en":
        required.update(["TOB", "JDT", "WIS", "SIR", "BAR", "1MA", "2MA"])
    if count < 30000 or len(books) < 66 or required - books.keys():
        raise ValueError(
            f"{edition}: incomplete Bible ({len(books)} books, {count} verses, "
            f"missing {sorted(required - books.keys())}, unrecognized book codes {sorted(unknown)})."
        )

    if suffix == "ar" and not re.search(r"[\u0621-\u064a]", books["JHN"]["1"]["1"]):
        raise ValueError("Expected an Arabic text for John 1:1")
    output = {"edition": edition, "books": books}
    (target / f"bible-{suffix}.json").write_text(
        json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(f"Indexed {count:,} verses across {len(books)} books from {edition}.")
    if unknown:
        print(f"Other VPL book codes: {', '.join(sorted(unknown))}")


target = Path(sys.argv[1])
target.mkdir(parents=True, exist_ok=True)
prepare("eng-web-c", "en", target)
prepare("arb-vd", "ar", target)

