import fs from "node:fs/promises";
import path from "node:path";
import dailyReadings from "../netlify/functions/daily-readings.js";

const outputDir = path.resolve("_site/data");
await fs.mkdir(outputDir, { recursive: true });
// Preserve Google Search Console ownership verification in the published site.
await fs.copyFile("googled9cadf9a3fffa8db.html", path.resolve("_site/googled9cadf9a3fffa8db.html"));

const beirutDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Beirut",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
}).format(new Date());

const readingsResponse = await dailyReadings();
const readings = await readingsResponse.json();
if (
  !readingsResponse.ok ||
  readings.error ||
  readings.date !== beirutDate ||
  !readings.epistle?.arabic ||
  !readings.epistle?.english ||
  !readings.gospel?.arabic ||
  !readings.gospel?.english
) {
  throw new Error(
    "OLM daily readings could not be verified for " + beirutDate + ": " +
    (readings.error || `returned date ${readings.date || "unknown"} or incomplete English/Arabic reading texts. Epistle English: ${Boolean(readings.epistle?.english)}; Gospel English: ${Boolean(readings.gospel?.english)}.`)
  );
}
console.log(`Verified OLM date ${readings.date} from ${readings.source}; Epistle: ${readings.epistle.reference}; Gospel: ${readings.gospel.reference}.`);
console.log("Epistle English version: " + (readings.epistle.englishVersion || "missing") + "; English characters: " + readings.epistle.english.length);
console.log("Gospel English version: " + (readings.gospel.englishVersion || "missing") + "; English characters: " + readings.gospel.english.length);
await fs.writeFile(path.join(outputDir, "daily-readings.json"), JSON.stringify(readings, null, 2) + "\n", "utf8");

const explanationPath = path.resolve("data/gospel-explanation.json");
await fs.mkdir(path.dirname(explanationPath), { recursive: true });

let savedExplanation = null;
try {
  savedExplanation = JSON.parse(await fs.readFile(explanationPath, "utf8"));
} catch {}

if (
  (savedExplanation?.date !== beirutDate || savedExplanation?.gospelReference !== readings.gospel.reference) &&
  readings.date === beirutDate
) {
  try {
    if (!readings.gospel?.english || !readings.gospel?.arabic) {
      throw new Error("Both Gospel language texts are required before generating an explanation.");
    }

    const prompt = `/no_think
You are preparing a careful, accessible daily Gospel reflection for Verbum Dei, a bilingual Christian Scripture website serving readers from Catholic, Eastern Orthodox, and Maronite backgrounds.

Use ONLY the Gospel passage and metadata supplied below. Explain what the passage says in simple language. Do not invent events, quotations, historical details, Church rules, or doctrinal claims. Do not claim that an interpretation is universally agreed if Christians may differ. Do not settle disputed theological questions; say briefly when the passage itself does not settle something. Do not present this reflection as official teaching of any Church. Focus on the shared Christian meaning of this particular Gospel.

Write four short sections in English and Arabic, with equivalent meaning in both languages:
- whatHappened: 2-3 simple sentences describing what happens in the passage.
- jesusTeaches: 2-3 simple sentences explaining the main message grounded in the passage.
- liveToday: 1-2 practical, gentle ways a person can live this message today.
- prayer: a short original prayer inspired by the passage, not presented as a traditional or official liturgical prayer.

IMPORTANT LANGUAGE QUALITY:
- Write the Arabic in natural, correct, simple Modern Standard Arabic that an ordinary Lebanese Arabic speaker can easily understand.
- Use familiar words and short sentences. Do not use strange expressions, word-for-word translation, or unnecessary diacritics.
- Do NOT copy the Arabic Bible passage as the explanation. Explain its meaning in your own clear words.
- The Arabic must sound like a careful human-written explanation, not machine-translated text. If you cannot express an idea naturally, use a simpler sentence.
- Keep the English and Arabic meaning equivalent.
PASSAGE COVERAGE:
- In whatHappened, cover the important movement from the beginning to the end of the supplied passage. Do not stop after the first verse or repeat only one idea.
- Mention the people's different reactions when those reactions appear in the passage.
Keep each section concise, warm, respectful, and understandable to a young reader. Avoid preaching, guilt, invented certainty, and denominational arguments. Return ONLY valid JSON with this exact shape:
{"english":{"whatHappened":"...","jesusTeaches":"...","liveToday":"...","prayer":"..."},"arabic":{"whatHappened":"...","jesusTeaches":"...","liveToday":"...","prayer":"..."}}

Date: ${beirutDate}
Liturgical day: ${readings.liturgicalDay || "Not supplied"}
OLM Gospel reference: ${readings.gospel.reference}
English Gospel text: ${readings.gospel.english}
Arabic Gospel text: ${readings.gospel.arabic}`;

    const required = ["whatHappened", "jesusTeaches", "liveToday", "prayer"];
    let generated = null;
    let validationError = null;

    // Small local models can occasionally omit a key on the first structured response.
    // Retry once with a shorter, stricter instruction instead of silently publishing nothing.
    for (let attempt = 1; attempt <= 2; attempt++) {
      const retryPrompt = attempt === 1 ? prompt : `Return a COMPLETE JSON object only. Include every one of these exact keys at the top level: "english" and "arabic". Under EACH language include all four non-empty string fields: "whatHappened", "jesusTeaches", "liveToday", and "prayer". Do not omit or rename any field. Keep each value short (one or two sentences). Use only the Gospel text below; do not invent details or make disputed doctrinal claims. English must be in English. Arabic must be natural, correct, simple Modern Standard Arabic with short sentences and familiar words, as if carefully written by a human for young readers. Do not copy the Arabic Bible text, use awkward literal translations, or add unnecessary diacritics. The "whatHappened" section must cover the whole passage, including how people react at the end.

Gospel reference: ${readings.gospel.reference}
English passage: ${readings.gospel.english}
Arabic passage: ${readings.gospel.arabic}

Required JSON shape:
{"english":{"whatHappened":"...","jesusTeaches":"...","liveToday":"...","prayer":"..."},"arabic":{"whatHappened":"...","jesusTeaches":"...","liveToday":"...","prayer":"..."}}`;

      const response = await fetch("http://127.0.0.1:11434/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "qwen3:4b",
          prompt: retryPrompt,
          stream: false,
          format: "json",
          think: false,
          options: { temperature: 0.1, num_predict: 2400 }
        })
      });
      if (!response.ok) throw new Error("Local model returned HTTP " + response.status);
      const result = await response.json();
      try {
        const parsed = JSON.parse(result.response || "{}");
        const getLanguage = name => parsed[name] || parsed[name.toUpperCase()] || parsed[name[0].toUpperCase() + name.slice(1)];
        const candidate = { english: getLanguage("english"), arabic: getLanguage("arabic") };
        const missing = [];
        for (const language of ["english", "arabic"]) {
          for (const field of required) {
            if (typeof candidate[language]?.[field] !== "string" || !candidate[language][field].trim()) {
              missing.push(language + "." + field);
            }
          }
        }
        if (!missing.length) {
          generated = candidate;
          break;
        }
        validationError = "Missing or empty fields: " + missing.join(", ");
        console.warn("Gospel explanation attempt " + attempt + " was incomplete: " + validationError);
      } catch (error) {
        validationError = "Invalid JSON response: " + error.message;
        console.warn("Gospel explanation attempt " + attempt + " failed: " + validationError);
      }
    }
    if (!generated) throw new Error("The model did not return a complete bilingual explanation after two attempts. " + (validationError || ""));

    // Translate the approved English draft in a separate pass. A focused translation
    // task is easier for the small local model than writing both languages at once.
    const translationPrompt = `Translate the following four short Gospel-explanation sections into clear, natural, simple Modern Standard Arabic for ordinary readers, including young readers in Lebanon.

Rules:
- Use familiar, correct Arabic and short sentences.
- Preserve the meaning exactly; do not add ideas, theological claims, or details.
- Do not copy the Bible passage or use awkward word-for-word phrasing.
- Avoid unnecessary diacritics.
- Return ONLY JSON with an "arabic" object containing all four exact keys: whatHappened, jesusTeaches, liveToday, prayer.

English text to translate:
${JSON.stringify(generated.english)}

Required shape:
{"arabic":{"whatHappened":"...","jesusTeaches":"...","liveToday":"...","prayer":"..."}}`;
    const translationResponse = await fetch("http://127.0.0.1:11434/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "qwen3:4b",
        prompt: translationPrompt,
        stream: false,
        format: "json",
        think: false,
        options: { temperature: 0.05, num_predict: 1200 }
      })
    });
    if (!translationResponse.ok) throw new Error("Arabic translation returned HTTP " + translationResponse.status);
    const translationResult = await translationResponse.json();
    const translated = JSON.parse(translationResult.response || "{}");
    const arabicDraft = translated.arabic || translated.Arabic || {};
    for (const field of required) {
      const value = arabicDraft[field];
      if (typeof value !== "string" || !value.trim() || !/[\u0600-\u06FF]/.test(value)) {
        throw new Error("Arabic translation is missing or invalid for " + field);
      }
    }
    generated.arabic = arabicDraft;

    savedExplanation = {
      date: beirutDate,
      gospelReference: readings.gospel.reference,
      model: "Qwen3 4B · locally run",
      generatedAt: new Date().toISOString(),
      english: Object.fromEntries(required.map(key => [key, generated.english[key].trim()])),
      arabic: Object.fromEntries(required.map(key => [key, generated.arabic[key].trim()]))
    };
    await fs.writeFile(explanationPath, JSON.stringify(savedExplanation, null, 2) + "\n", "utf8");
    console.log("Generated and saved today's bilingual Gospel explanation.");
  } catch (error) {
    console.warn("Today's Gospel explanation was not generated; the readings site will still build:", error.message);
    savedExplanation = null;
  }
}

if (
  savedExplanation?.date === beirutDate &&
  savedExplanation?.gospelReference === readings.gospel.reference &&
  readings.date === beirutDate
) {
  await fs.copyFile(explanationPath, path.join(outputDir, "gospel-explanation.json"));
  console.log("Published a Gospel explanation matching today's OLM date and reference.");
} else {
  throw new Error("Refusing to publish without an explanation matching the verified OLM date and Gospel reference. Explanation date: " + (savedExplanation?.date || "missing") + "; reference: " + (savedExplanation?.gospelReference || "missing") + "; expected: " + beirutDate + " / " + readings.gospel.reference + ".");
}


const botDataSource = await fs.readFile("botData.js", "utf8");
const refsMatch = botDataSource.match(/randomVerses:\s*(\[[\s\S]*?\])/);
if (!refsMatch) throw new Error("Could not find random Bible references in botData.js.");
const references = JSON.parse(refsMatch[1]);

async function getPassage(reference, bible) {
  const url = new URL("https://api.biblesupersearch.com/api");
  url.searchParams.set("bible", bible);
  url.searchParams.set("reference", reference);
  url.searchParams.set("data_format", "minimal");
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Bible API returned " + response.status);
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.join("; "));
  const verses = payload.results?.[bible];
  if (!Array.isArray(verses) || !verses.length) throw new Error("No verses returned for " + reference);
  return verses.map(v => v.text || "").join(" ");
}

const verses = {};
for (const reference of references) {
  const [english, arabic] = await Promise.allSettled([
    getPassage(reference, "web"),
    getPassage(reference, "svd")
  ]);
  verses[reference] = {
    english: english.status === "fulfilled" ? english.value : "",
    arabic: arabic.status === "fulfilled" ? arabic.value : ""
  };
}
await fs.writeFile(path.join(outputDir, "bible-verses.json"), JSON.stringify({ generatedAt: new Date().toISOString(), verses }, null, 2) + "\n", "utf8");
console.log("Generated OLM readings and " + references.length + " bilingual Bible verse entries.");
