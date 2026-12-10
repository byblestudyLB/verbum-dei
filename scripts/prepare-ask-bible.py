"""Build verse indexes from pinned public-domain BibleNLP eBible extracts."""

import json
from pathlib import Path
import re
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parent.parent
CACHE = Path.home() / ".cache" / "verbum-ask-bible-v1"
CORPUS = "https://raw.githubusercontent.com/BibleNLP/ebible/2bde52b4c2cfd7056cf4ed07c48969647df79744/"
VERSE = re.compile(r"^([1-4]?[A-Z]{2,3}) (\d+):(\d+)$")
BOOKS = {row[0] for row in json.loads((ROOT / "ask/books.json").read_text(encoding="utf-8"))}


def read_corpus(path):
    file = CACHE / Path(path).name
    if not file.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        for attempt in range(3):
            try:
                with urlopen(CORPUS + path, timeout=30) as response:
                    content = response.read()
                content.decode("utf-8-sig")
                file.write_bytes(content)
                break
            except (URLError, TimeoutError):
                if attempt == 2:
                    raise
                time.sleep(3 * (attempt + 1))
    return file.read_text(encoding="utf-8-sig").splitlines()


def prepare(references, filename, edition, language, target):
    verses = read_corpus("corpus/" + filename)
    if len(references) != len(verses):
        raise ValueError(f"{filename}: expected {len(references)} lines, got {len(verses)}")
    books = {}
    for reference, text in zip(references, verses, strict=True):
        match = VERSE.fullmatch(reference.strip())
        text = text.strip()
        if not match or not text or text == "<range>":
            continue
        book, chapter, verse = match.groups()
        if book in BOOKS:
            books.setdefault(book, {}).setdefault(chapter, {})[verse] = text

    count = sum(len(chapter) for chapters in books.values() for chapter in chapters.values())
    required = {"GEN", "PSA", "ISA", "MAT", "MRK", "LUK", "JHN", "1CO", "REV"}
    if language == "en":
        required.update(["TOB", "JDT", "WIS", "SIR", "BAR", "1MA", "2MA"])
    if count < 30000 or len(books) < 66 or required - books.keys():
        raise ValueError(
            f"{edition}: incomplete Bible ({len(books)} books, {count} verses, "
            f"missing {sorted(required - books.keys())})."
        )
    if language == "ar" and not re.search(r"[\u0621-\u064a]", books["JHN"]["1"]["1"]):
        raise ValueError("Expected an Arabic text for John 1:1")
    (target / f"bible-{language}.json").write_text(
        json.dumps({"edition": edition, "books": books}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Indexed {count:,} verses across {len(books)} books from {edition}.")


if __name__ == "__main__":
    target = Path(sys.argv[1])
    target.mkdir(parents=True, exist_ok=True)
    references = read_corpus("metadata/vref.txt")
    prepare(references, "eng-eng_web_c.txt", "eng-web-c", "en", target)
    prepare(references, "arb-arb_vd.txt", "arb-vd", "ar", target)
