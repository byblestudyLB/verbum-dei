import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { checkedPoints, prepareEvidence, verifiedExcerpt } from "../ask/answer.mjs";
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
  teachingsUrl: new URL("teachings.json", base),
  bibleUrl: language => new URL("bible-" + language + ".json", base),
  read
});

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

const forgiveness = await library.find("Why should I forgive others?", "en");
assert(forgiveness.sources.some(source => source.kind === "teaching" && source.text.includes("forgiveness")));

assert.equal((await library.find("John 14:800", "en")).status, "invalid-reference");
assert.equal((await library.find("zxqv nonexistentterm unanswerablexyz", "en")).sources.length, 0);

const citationEvidence = prepareEvidence(john.sources);
const first = citationEvidence[0];
const knownPoint = { text: "Philip asks Jesus to show the Father.", source: first.source, support: first.text.split(" ").slice(0, 13).join(" ") };
assert.equal(checkedPoints(JSON.stringify({ points: [knownPoint] }), citationEvidence).length, 1);
assert.equal(checkedPoints(JSON.stringify({ points: [{ ...knownPoint, source: 100 }] }), citationEvidence).length, 0);
assert.equal(checkedPoints(JSON.stringify({ points: [{ ...knownPoint, support: "A made-up quote that is missing from the source." }] }), citationEvidence).length, 0);
assert.equal(verifiedExcerpt("half of my goods", "I give half of my goods to the poor. Another sentence."), "I give half of my goods to the poor.");
assert.equal(verifiedExcerpt("a hundred silver coins", "I give half of my goods to the poor."), "");
assert.equal(verifiedExcerpt("ارنا الاب", "أَرِنَا ٱلْآبَ وَكَفَانَا."), "أَرِنَا ٱلْآبَ وَكَفَانَا.");

console.log("Verified English and Arabic lookups, a new Bible question, a Catholic Bible book, a faith topic, and source validation.");

