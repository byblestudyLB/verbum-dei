import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { checkedPoints, prepareEvidence, supportedSpan, verifiedExcerpt } from "../ask/answer.mjs";
import { createSourceLibrary, normalize } from "../ask/sources.mjs";

const target = process.argv[2];
const online = target.startsWith("https://");
const base = online ? new URL(target) : pathToFileURL(resolve(target) + sep);
async function read(url) {
  if (!online) return JSON.parse(await readFile(url, "utf8"));
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  assert(response.ok, url.href + " returned HTTP " + response.status);
  return response.json();
}
const library = createSourceLibrary({
  booksUrl: new URL("books.json", base),
  teachingsUrl: new URL("teachings.json?v=2", base),
  bibleUrl: language => new URL("bible-" + language + "-verses.json", base),
  read
});

for (const [question, language, expected, matthew] of [
  ["who is jesus", "en", "eternal Son of God", "https://ebible.org/eng-web-c/MAT16.htm"],
  ["Who's Jesus Christ?", "en", "eternal Son of God", "https://ebible.org/eng-web-c/MAT16.htm"],
  ["مَن هو يسوع المسيح؟", "ar", "ابن الله الأزليّ", "https://ebible.org/arb-vd/MAT16.htm"],
  ["مين هو يسوع؟", "ar", "ابن الله الأزليّ", "https://ebible.org/arb-vd/MAT16.htm"],
  ["Who is Jesus?", "ar", "ابن الله الأزليّ", "https://ebible.org/arb-vd/MAT16.htm"]
]) {
  const identity = await library.find(question, language);
  assert.equal(identity.reviewedAnswer, true, question);
  assert.equal(identity.sources[0]?.kind, "teaching");
  assert(identity.sources[0].text.includes(expected));
  assert(identity.sources.some(source => source.url === matthew));
}
assert.equal((await library.find("Who is Jesus' mother?", "en")).reviewedAnswer, false);

const john = await library.find("Explain John14:8", "en");
assert(john.sources.some(source => source.url.endsWith("/JHN14.htm") && source.title.startsWith("John 14:8")));
assert(john.sources.some(source => source.title === "Catechism §516"));

const arabic = await library.find("اشرح يوحنّا ١٤:٨", "ar");
assert(arabic.sources.some(source => source.url.includes("/arb-vd/JHN14.htm") && normalize(source.text).includes("فيلب")));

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

console.log("Verified exact citations, edition numbering, both languages, and abstention on unsupported answers.");

