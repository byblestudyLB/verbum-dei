"""Build verse indexes from pinned public-domain BibleNLP eBible extracts."""

import json
from pathlib import Path
import re
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parent.parent
CACHE = Path.home() / ".cache" / "verbum-ask-bible-v2"
CORPUS = "https://raw.githubusercontent.com/BibleNLP/ebible/2bde52b4c2cfd7056cf4ed07c48969647df79744/"
VERSE = re.compile(r"^([1-4]?[A-Z]{2,3}) (\d+):(\d+)$")
RANGE = re.compile(r"([1-4]?[A-Z]{2,3}) (\d+):(\d+)(?:-(\d+))?")
BOOKS = {row[0] for row in json.loads((ROOT / "ask/books.json").read_text(encoding="utf-8"))}
ADDITIONS = {"TOB", "JDT", "ESG", "1MA", "2MA", "WIS", "SIR", "BAR", "LJE", "DAG", "SUS", "BEL", "S3Y"}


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


def english_numbering(lines):
    """Map the shared books from the corpus's original versification to the editions' numbering."""
    positions = {}
    for line in lines:
        mapping = line.partition("#")[0].strip()
        if " = " not in mapping:
            continue
        native, original = (RANGE.fullmatch(part) for part in mapping.split(" = ", 1))
        if not native or not original:
            continue
        book, chapter, first, last = native.groups()
        source_book, source_chapter, source_first, source_last = original.groups()
        if book != source_book or book not in BOOKS or book in ADDITIONS:
            continue
        verses = range(int(first), int(last or first) + 1)
        originals = range(int(source_first), int(source_last or source_first) + 1)
        if len(verses) != len(originals):
            continue
        for source_verse, verse in zip(originals, verses, strict=True):
            positions[(book, source_chapter, str(source_verse))] = (book, chapter, str(verse))
    return positions


def prepare(references, numbering, filename, edition, language, target):
    verses = read_corpus("corpus/" + filename)
    if len(references) != len(verses):
        raise ValueError(f"{filename}: expected {len(references)} lines, got {len(verses)}")
    books = {}
    remapped_positions = set(numbering.values())
    for reference, text in zip(references, verses, strict=True):
        match = VERSE.fullmatch(reference.strip())
        text = text.strip()
        if not match or not text or text == "<range>":
            continue
        position = match.groups()
        if position not in numbering and position in remapped_positions:
            continue
        book, chapter, verse = numbering.get(position, position)
        if book not in BOOKS:
            continue
        chapter_verses = books.setdefault(book, {}).setdefault(chapter, {})
        # A few captions occupy two original verse numbers.
        if verse in chapter_verses and chapter_verses[verse] != text:
            chapter_verses[verse] += " " + text
        else:
            chapter_verses[verse] = text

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
    (target / f"bible-{language}-verses.json").write_text(
        json.dumps({"edition": edition, "books": books}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Indexed {count:,} verses across {len(books)} books from {edition}.")


if __name__ == "__main__":
    target = Path(sys.argv[1])
    target.mkdir(parents=True, exist_ok=True)
    references = read_corpus("metadata/vref.txt")
    numbering = english_numbering(read_corpus("metadata/eng.vrs"))
    prepare(references, numbering, "eng-eng_web_c.txt", "eng-web-c", "en", target)
    prepare(references, numbering, "arb-arb_vd.txt", "arb-vd", "ar", target)
