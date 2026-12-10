import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { checkedPoints, prepareEvidence, supportedSpan, verifiedExcerpt } from "../ask/answer.mjs";
import { createReferenceParser, createSourceLibrary, normalize } from "../ask/sources.mjs";

const target = process.argv[2];
const online = target.startsWith("https://");
const base = online ? new URL(target) : pathToFileURL(resolve(target) + sep);
async function read(url) {
  if (!online) return JSON.parse(await readFile(url, "utf8"));
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  assert(response.ok, url.href + " returned HTTP " + response.status);
  return response.json();
}
const sourceOptions = {
  booksUrl: new URL("books.json", base),
  teachingsUrl: new URL("teachings.json?v=3", base),
  explanationsUrl: new URL("explanations.json?v=1", base),
  bibleUrl: language => new URL("bible-" + language + "-verses.json", base),
  read
};
const library = createSourceLibrary(sourceOptions);

for (const [question, language, expected, matthew] of [
  ["who is jesus", "en", "Son of the living God", "https://ebible.org/eng-web-c/MAT16.htm#V15"],
  ["Who's Jesus Christ?", "en", "Son of the living God", "https://ebible.org/eng-web-c/MAT16.htm#V15"],
  ["مَن هو يسوع المسيح؟", "ar", "ابن الله الحيّ", "https://ebible.org/arb-vd/MAT16.htm#V15"],
  ["مين هو يسوع؟", "ar", "ابن الله الحيّ", "https://ebible.org/arb-vd/MAT16.htm#V15"],
  ["Who is Jesus?", "ar", "ابن الله الحيّ", "https://ebible.org/arb-vd/MAT16.htm#V15"]
]) {
  const identity = await library.find(question, language);
  assert.equal(identity.reviewedAnswer, true, question);
  assert.equal(identity.sources[0]?.url, matthew);
  assert(identity.explanation[0]?.text.includes(expected));
}
assert.equal((await library.find("Who is Jesus' mother?", "en")).reviewedAnswer, false);
const catholic = await library.find("What do Catholics believe about Jesus?", "en");
assert.equal(catholic.reviewedAnswer, true);
assert.equal(catholic.sources[0]?.kind, "teaching");

const john = await library.find("Explain John14:8", "en");
assert(john.explanation?.[0]?.text.startsWith("Philip asks Jesus"));
assert.equal(john.sources[0]?.title, "John 14:8–9");

const arabic = await library.find("اشرح يوحنّا ١٤:٨", "ar");
assert(arabic.explanation?.[0]?.text.includes("فيلبّس"));
assert(arabic.sources.some(source => source.url.endsWith("/arb-vd/JHN14.htm#V8") && normalize(source.text).includes("فيلب")));

const [explanations, books, en, ar] = await Promise.all([
  read(sourceOptions.explanationsUrl),
  read(sourceOptions.booksUrl),
  read(sourceOptions.bibleUrl("en")),
  read(sourceOptions.bibleUrl("ar"))
]);
const parser = createReferenceParser(books);
for (const entry of explanations) {
  for (const [language, bible] of [["en", en], ["ar", ar]]) {
    for (const question of [...entry.questions ?? [], ...(entry.references ?? []).map(ref => "Explain " + ref)]) {
      const result = await library.find(question, language);
      assert.equal(result.reviewedAnswer, true, question);
      assert.equal(result.explanation?.length, entry.points.length, question);
      for (const [index, point] of entry.points.entries()) {
        const claim = result.explanation[index];
        assert.deepEqual(claim, { source: index + 1, text: point[language], lang: language }, question);
        const [ref] = parser.parse(point.passage);
        const source = result.sources[index];
        assert.equal(source.lang, language);
        assert.deepEqual(source.passage, { book: ref.book, chapter: ref.chapter, first: ref.from, last: ref.to ?? ref.from });
        assert(source.url.includes("/" + bible.edition + "/") && source.url.endsWith("#V" + ref.from));
        const verses = [];
        for (let verse = ref.from; verse <= (ref.to ?? ref.from); verse += 1) {
          const text = bible.books[ref.book][ref.chapter][verse];
          assert(text, point.passage);
          verses.push(text);
        }
        assert.equal(source.text, verses.join(" "));
      }
    }
  }
}

const context = await library.find("What does Philippians 4:13 mean in context?", "en");
assert(context.explanation[0].text.includes("hungry"));
const translatedContext = await library.find("بدي شرح فيلبي ٤:١٣", "ar");
assert(translatedContext.explanation[0].text.includes("الجوع"));
for (const [question, language] of [
  ["Does Philippians 4:13 guarantee I'll win?", "en"],
  ["Does John 14:8 say Jesus is the Father?", "en"],
  ["اشرح يوحنّا ١٤:٨ ورومية ٨:٢٨", "ar"],
  ["هل فيلبي ٤:١٣ بتوعدني إنّي رح أربح؟", "ar"]
]) {
  assert.equal((await library.find(question, language)).explanation, undefined, question);
}

const partialChapter = { ...en.books.JHN[14] };
delete partialChapter[11];
const incomplete = createSourceLibrary({
  ...sourceOptions,
  read: url => url.href === sourceOptions.bibleUrl("en").href
    ? Promise.resolve({ ...en, books: { ...en.books, JHN: { ...en.books.JHN, 14: partialChapter } } })
    : read(url)
});
const unsupported = await incomplete.find("Explain John 14:8", "en");
assert.equal(unsupported.reviewedAnswer, false);
assert.equal(unsupported.explanation, undefined);

const unrelatedSample = await library.find("Zacchaeus", "en");
assert(unrelatedSample.sources.some(source => source.url.endsWith("/LUK19.htm")), "Zacchaeus should link to Luke 19");

const arabicAnswer = await library.find("Zacchaeus", "ar");
assert(arabicAnswer.sources.some(source => source.lang === "ar" && source.url.endsWith("/arb-vd/LUK19.htm")),
  "An English search with Arabic selected should link to the Arabic passage");

const deuterocanon = await library.find("Tobit 4:7", "en");
assert(deuterocanon.sources[0]?.url.endsWith("/TOB04.htm"));

const fish = await library.find("Jonah 1:17", "en");
assert.match(normalize(fish.sources[0]?.text), /three days and three nights/);
const jonahPrayer = await library.find("يونان ٢:١", "ar");
assert.match(normalize(jonahPrayer.sources[0]?.text), /^فصلي يونان الي الرب/);
const psalm = await library.find("Psalm 3:1", "en");
assert.match(normalize(psalm.sources[0]?.text), /^(?:lord|yahweh) how my adversaries/);

const forgiveness = await library.find("Why should I forgive others?", "en");
assert(forgiveness.sources.some(source => source.kind === "teaching" && source.text.includes("forgiveness")));

assert.equal((await library.find("John 14:800", "en")).status, "invalid-reference");
assert.equal((await library.find("zxqv nonexistentterm unanswerablexyz", "en")).sources.length, 0);

const citationEvidence = prepareEvidence(john.sources);
const first = citationEvidence[0];
const knownPoint = { text: "Philip asks Jesus to show the Father.", source: first.source, support: first.text.split(" ").slice(0, 13).join(" ") };
const cited = checkedPoints(JSON.stringify({ points: [knownPoint] }), citationEvidence);
assert.equal(cited.length, 1);
assert(first.original.includes(cited[0].text));
assert.equal(checkedPoints(JSON.stringify({ points: [{ ...knownPoint, source: 100 }] }), citationEvidence).length, 0);
assert.equal(checkedPoints(JSON.stringify({ points: [{ ...knownPoint, support: "A made-up quote that is missing from the source." }] }), citationEvidence).length, 0);
const misleading = { ...knownPoint, text: "Philip promised Zacchaeus a hundred silver coins." };
assert.deepEqual(checkedPoints(JSON.stringify({ points: [misleading] }), citationEvidence), cited);
assert.equal(prepareEvidence(unrelatedSample.sources, "How many sisters did Zacchaeus have?").length, 0);
assert.equal(prepareEvidence(arabicAnswer.sources, "كم أختًا كان لزكّا؟").length, 0);
assert.equal(verifiedExcerpt("half of my goods", "I give half of my goods to the poor. Another sentence."), "I give half of my goods to the poor.");
assert.equal(verifiedExcerpt("a hundred silver coins", "I give half of my goods to the poor."), "");
assert.equal(verifiedExcerpt("ارنا الاب", "أَرِنَا ٱلْآبَ وَكَفَانَا."), "أَرِنَا ٱلْآبَ وَكَفَانَا.");

const tokens = [0, 10, 2, 2, 20, 21, 2];
const special = new Set([0, 2]);
assert.equal(supportedSpan(tokens, [9, 0, 0, 0, 4, 0, 0], [9, 0, 0, 0, 0, 4, 0], 2, special), null);
assert.deepEqual(supportedSpan(tokens, [1, 0, 0, 0, 5, 0, 0], [1, 0, 0, 0, 0, 5, 0], 2, special),
  { start: 4, end: 5, margin: 8 });

console.log("Verified Scripture explanations, exact passage links, verse numbering in both editions, and abstention on unsupported answers.");

