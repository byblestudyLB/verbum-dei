const CATECHISM = "https://press.vatican.va/archive/compendium_ccc/documents/archive_2005_compendium-ccc_en.html";
const BIBLE_ORIGIN = "https://ebible.org/";
const OLM_ORIGIN = new Set(["olm.org.lb", "www.olm.org.lb"]);

const stopWords = new Set((
  "a an the and as is are am was were be been to for of in by on or with from at me it this that these those they them he her his she i you our your their what why how which who where when did do does can could should would will have has had many much about teach tell explain mean say says said please meaning bible verse verses christian " +
  "في من عن على الي هل ما ماذا لماذا كيف اي اين متي كم هو هي كان كانت حتي اذا هذا هذه هولاء انا انت نحن هم نحن انه انها اشرح معنى معني يقول قال بتقول شو ليش كيف بدي خبرني الكتاب المقدس ايات ايه الايه"
).split(" "));

export function normalize(value) {
  return String(value ?? "").toLowerCase().normalize("NFKD")
    .replace(/[\p{M}\u0640]/gu, "")
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/ٱ/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/['’]/g, "")
    .replace(/\p{L}(?=\p{N})|\p{N}(?=\p{L})/gu, "$& ")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function questionLanguage(question, fallback = "en") {
  if (/\p{Script=Arabic}/u.test(question.replace(/[٠-٩۰-۹]/g, ""))) return "ar";
  return /\p{Script=Latin}/u.test(question) ? "en" : fallback;
}

function stem(word) {
  if (/\p{Script=Arabic}/u.test(word)) return word.length >= 5 ? word.replace(/^(وال|بال|لل|ال)/, "") : word;
  if (word === "marries" || word === "married") return "marry";
  if (word.length > 5) return word.replace(/(ing|ed|es|s)$/, "").replace(/v$/, "ve");
  return word;
}

function words(text) {
  return normalize(text).split(" ").filter(token => token.length > 1 && !stopWords.has(token) && /\p{L}/u.test(token)).map(stem);
}

export function sourceMatchesQuestion(question, source) {
  if (source.kind === "reading") return true;
  const terms = new Set(words(question));
  if (!terms.size) return true;
  const sourceTerms = new Set(words(source.title + " " + source.text));
  const overlap = [...terms].filter(term => sourceTerms.has(term)).length;
  return overlap >= Math.max(Math.min(2, terms.size), Math.ceil(terms.size * .45));
}

function refText(text) {
  // Keep verse punctuation while normalizing Arabic diacritics and numerals.
  return text.normalize("NFKD").toLowerCase().replace(/[\p{M}\u0640]/gu, "")
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/ى/g, "ي").replace(/ة/g, "ه");
}

const escapePattern = value => value.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&");

export function createReferenceParser(rows) {
  const aliases = new Map();
  const names = new Map();
  for (const [id, en, ar, enAliases, arAliases] of rows) {
    names.set(id, { en, ar });
    for (const name of [id, en, ar, ...enAliases.split("|"), ...arAliases.split("|")]) {
      if (name) aliases.set(refText(name).replace(/\s+/g, " "), id);
    }
  }
  const books = [...aliases.keys()].sort((a, b) => b.length - a.length)
    .map(name => escapePattern(name).replace(/ /g, "\\s*")).join("|");
  const compactAliases = new Map([...aliases].map(([name, id]) => [name.replace(/ /g, ""), id]));
  const pattern = new RegExp(
    "(?<![\\p{L}\\p{N}])(" + books + ")\\.?\\s*(\\d{1,3})" +
    "(?:\\s*[:/]\\s*(\\d{1,3})(?:\\s*[-–—]\\s*(?:(\\d{1,3})\\s*:\\s*)?(\\d{1,3}))?)?" +
    "(?![\\p{L}\\p{N}:/])", "gu"
  );
  function parse(text) {
    return [...refText(text).matchAll(pattern)].map(([, book, chapter, from, endChapter, to]) => ({
      book: compactAliases.get(book.replace(/\s/g, "")),
      chapter: Number(chapter),
      from: from === undefined ? null : Number(from),
      endChapter: Number(endChapter ?? chapter),
      to: to === undefined ? null : Number(to)
    })).filter(reference => reference.book);
  }
  return { names, parse, withoutReferences: text => refText(text).replace(pattern, " ") };
}

const explanationRequests = new Set([
  "", "explain", "please explain", "explain verse", "explain the verse", "explain to me",
  "what does mean", "what does the verse mean", "what does mean in context", "what is the meaning of",
  "meaning", "meaning of", "اشرح", "اشرح لي", "اشرحلي", "اشرح الايه", "فسر", "فسر لي", "شرح", "تفسير", "بدي شرح",
  "ما معني", "ما معني الايه", "ما هو معني", "ما تفسير", "شو يعني", "شو معنا", "ماذا يعني", "ماذا تعني"
]);

function referenceKey({ book, chapter, from, endChapter, to }) {
  return [book, chapter, from, endChapter, to].join(":");
}

function indexExplanations(entries, parser) {
  const questions = new Map();
  const references = new Map();
  for (const entry of entries) {
    for (const question of entry.questions ?? []) questions.set(normalize(question), entry);
    for (const text of entry.references ?? []) {
      const [reference] = parser.parse(text);
      if (reference) references.set(referenceKey(reference), entry);
    }
  }
  return { questions, references };
}

function loadJSON(url) {
  return fetch(url).then(response => {
    if (!response.ok) throw new Error("Source HTTP " + response.status);
    return response.json();
  });
}

export function createSourceLibrary({
  booksUrl = new URL("./books.json", import.meta.url),
  teachingsUrl = new URL("./teachings.json?v=3", import.meta.url),
  explanationsUrl = new URL("./explanations.json?v=1", import.meta.url),
  readingsUrl = new URL("../data/daily-readings.json", import.meta.url),
  bibleUrl = language => new URL("./bible-" + language + "-verses.json", import.meta.url),
  read = loadJSON,
  now = () => new Date()
} = {}) {
  let metadata;
  const bibles = new Map();

  function loadMetadata() {
    if (!metadata) {
      metadata = Promise.all([read(booksUrl), read(teachingsUrl), read(explanationsUrl)])
        .then(([rows, teachings, entries]) => {
          const parser = createReferenceParser(rows);
          return { parser, teachings, explanations: indexExplanations(entries, parser) };
        })
        .catch(error => { metadata = undefined; throw error; });
    }
    return metadata;
  }

  function loadBible(language) {
    if (!bibles.has(language)) {
      bibles.set(language, read(bibleUrl(language)).catch(error => { bibles.delete(language); throw error; }));
    }
    return bibles.get(language);
  }

  async function find(question, language) {
    const { parser, teachings, explanations } = await loadMetadata();
    const references = parser.parse(question);
    const normalized = normalize(question);
    const reading = askedForToday(normalized);
    if (reading && !references.length) {
      const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Beirut", dateStyle: "short" }).format(now());
      const url = new URL(readingsUrl);
      url.searchParams.set("day", date);
      try {
        const data = await read(url);
        const evidence = dailyEvidence(data, reading, language, date);
        return evidence ? { sources: [evidence], status: "reading" } : { sources: [], status: "daily-unavailable" };
      } catch {
        return { sources: [], status: "daily-unavailable" };
      }
    }

    let explanation = explanations.questions.get(normalized);
    if (!explanation && references.length === 1 && explanationRequests.has(normalize(parser.withoutReferences(question)))) {
      explanation = explanations.references.get(referenceKey(references[0]));
    }

    const bible = await loadBible(language);
    if (explanation) {
      const checked = explanationEvidence(explanation, bible, parser, language);
      if (checked) return { ...checked, status: "found", reviewedAnswer: true };
    }

    const reviewed = teachings.find(entry => entry.questions?.some(value => normalize(value) === normalized));
    const entries = reviewed ? [reviewed] : matchTeachings(normalized, teachings);
    const sources = [];
    let unknownReference = false;

    for (const reference of references.slice(0, 4)) {
      const excerpts = passagesFor(reference, bible, parser.names, language);
      if (excerpts.length) {
        sources.push(...excerpts);
      } else if (language === "ar" && !bible.books[reference.book]) {
        const english = await loadBible("en");
        const translatedExcerpts = passagesFor(reference, english, parser.names, language);
        sources.push(...translatedExcerpts);
        unknownReference ||= !translatedExcerpts.length;
      } else {
        unknownReference = true;
      }
    }

    if (!sources.length && unknownReference) return { sources: [], status: "invalid-reference" };

    for (const entry of entries) {
      // Related catechesis must never substitute for a different explicit reference.
      if (references.length && !entry.passages?.some(value => parser.parse(value).some(ref =>
        references.some(query => query.book === ref.book && query.chapter === ref.chapter &&
          (query.from === null || query.from >= ref.from && query.from <= (ref.to ?? ref.from))
        )))) continue;
      sources.push(teachingEvidence(entry, language));
      if (!references.length) {
        for (const passage of (entry.passages ?? []).slice(0, 3)) {
          const [reference] = parser.parse(passage);
          if (reference) sources.push(...passagesFor(reference, bible, parser.names, language));
        }
      }
    }

    if (!references.length && !sources.length) {
      const queryLanguage = questionLanguage(question, language);
      const searchEdition = queryLanguage === language ? bible : await loadBible(queryLanguage);
      const hits = await searchBible(searchEdition, parser.names, question, queryLanguage);
      for (const hit of hits) {
        const { book, chapter, first, last } = hit.passage;
        const displayed = queryLanguage === language
          ? hit
          : makeExcerpt(book, chapter, first, last, bible, parser.names, language);
        sources.push(displayed ?? hit);
      }
    }

    const distinct = [...new Map(sources.map(source => [source.key, source])).values()];
    return {
      sources: distinct.slice(0, 5),
      status: distinct.length ? "found" : "no-sources",
      unknownReference,
      reviewedAnswer: Boolean(reviewed)
    };
  }

  return { find };
}

function explanationEvidence(entry, bible, parser, language) {
  const sources = [];
  const explanation = [];
  for (const point of entry.points) {
    const [reference] = parser.parse(point.passage);
    if (!point[language] || !reference || reference.from === null || reference.chapter !== reference.endChapter) return null;
    const { book, chapter, from, to } = reference;
    const last = to ?? from;
    const verses = bible.books[book]?.[chapter];
    if (!verses || last < from) return null;
    for (let verse = from; verse <= last; verse += 1) {
      if (!verses[verse]) return null;
    }
    const source = makeExcerpt(book, chapter, from, last, bible, parser.names, language);
    sources.push({ ...source, url: source.url + "#V" + from });
    explanation.push({ source: sources.length, text: point[language], lang: language });
  }
  return explanation.length ? { sources, explanation } : null;
}

function matchTeachings(normalized, entries) {
  const queryWords = new Set(words(normalized));
  return entries.map(entry => {
    const rank = Math.max(0, ...(entry.terms ?? []).map(term => {
      const phrase = normalize(term);
      if ((" " + normalized + " ").includes(" " + phrase + " ")) return 4 + phrase.split(" ").length * 2;
      const tokens = words(phrase);
      return tokens.length >= 2 && tokens.every(token => queryWords.has(token)) ? tokens.length : 0;
    }));
    return { entry, rank };
  }).filter(match => match.rank >= 2)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 2).map(match => match.entry);
}

function teachingEvidence(entry, language) {
  const catechism = Boolean(entry.section);
  const paragraph = entry.section ?? entry.compendium;
  const title = entry.title?.[language] ?? (language === "ar"
    ? (catechism ? "التعليم المسيحي، الفقرة " : "مختصر التعليم المسيحي، السؤال ") + paragraph
    : (catechism ? "Catechism §" : "Catechism Compendium, no. ") + paragraph);
  return {
    key: "teaching:" + (paragraph ?? entry.page),
    kind: "teaching",
    lang: language,
    title,
    credit: entry.credit?.[language] ?? (language === "ar" ? "الفاتيكان · المصدر بالإنكليزية" : "The Holy See"),
    text: entry[language],
    url: entry.page ?? CATECHISM
  };
}

function askedForToday(question) {
  const today = /(?:\btodays?\b|اليوم|لهاليوم)/u.test(question);
  if (!today) return null;
  if (/\b(epistle|letter)\b|رسال[هة]/u.test(question)) return "epistle";
  if (/\b(gospel|readings|lectionary|maronite)\b|انجيل|قراءات|ماروني/u.test(question)) return "gospel";
  return null;
}

function dailyEvidence(data, reading, language, date) {
  const item = data?.[reading];
  if (data?.date !== date || !item) return null;
  let url;
  try { url = new URL(data.source); } catch { return null; }
  if (url.protocol !== "https:" || !OLM_ORIGIN.has(url.hostname)) return null;
  const arabic = language === "ar" ? Boolean(item.arabic) : !item.english;
  const text = arabic ? item.arabic : item.english;
  const title = arabic ? item.reference : item.englishReference;
  if (!text || !title) return null;
  return {
    key: "olm:" + date + ":" + reading,
    kind: "reading",
    lang: arabic ? "ar" : "en",
    title,
    credit: language === "ar" ? "الرهبانيّة اللبنانيّة المارونيّة · " + date : "Lebanese Maronite Order · " + date,
    text,
    url: url.href
  };
}

function makeExcerpt(book, chapter, first, last, bible, names, language) {
  const verses = bible.books[book]?.[chapter];
  if (!verses) return null;
  const entries = Object.entries(verses).filter(([number]) => Number(number) >= first && Number(number) <= last);
  if (!entries.length) return null;
  const [start] = entries[0];
  const [end] = entries.at(-1);
  const formatted = names.get(book)[language] + " " + chapter + ":" + start + (end === start ? "" : "–" + end);
  const arabic = bible.edition === "arb-vd";
  return {
    key: bible.edition + ":" + book + ":" + chapter + ":" + start + ":" + end,
    kind: "scripture",
    passage: { book, chapter, first: Number(start), last: Number(end) },
    lang: arabic ? "ar" : "en",
    title: formatted,
    credit: arabic ? "فان دايك" : "World English Bible (Catholic)",
    text: entries.map(([, verse]) => verse).join(" "),
    url: BIBLE_ORIGIN + bible.edition + "/" + book + String(chapter).padStart(book === "PSA" ? 3 : 2, "0") + ".htm"
  };
}

function passagesFor(reference, bible, names, language) {
  const { book, chapter, from, endChapter, to } = reference;
  const firstChapter = bible.books[book]?.[chapter];
  const finalChapter = bible.books[book]?.[endChapter];
  if (!firstChapter || !finalChapter || (from !== null && !firstChapter[from]) || (to !== null && !finalChapter[to]) ||
      endChapter < chapter || endChapter - chapter > 2 || (endChapter === chapter && to !== null && to < from)) return [];

  if (from !== null && to === null) {
    const context = makeExcerpt(book, chapter, from, from + 2, bible, names, language);
    return context ? [context] : [];
  }

  const sources = [];
  for (let number = chapter; number <= endChapter; number += 1) {
    const start = number === chapter ? (from ?? 1) : 1;
    const end = number === endChapter ? (to ?? start + 11) : start + 11;
    const excerpt = makeExcerpt(book, number, start, Math.min(end, start + 19), bible, names, language);
    if (excerpt) sources.push(excerpt);
  }
  return sources;
}

async function searchBible(bible, names, question, language) {
  const terms = [...new Set(words(question))].slice(0, 14);
  if (!terms.length) return [];
  const requestedTerms = new Set(terms);
  const hits = [];
  const frequencies = new Map(terms.map(term => [term, 0]));
  let chaptersScanned = 0;
  for (const [book, chapters] of Object.entries(bible.books)) {
    for (const [chapter, verses] of Object.entries(chapters)) {
      const matching = Object.entries(verses).map(([number, text]) => {
        const found = new Set(words(text).filter(word => requestedTerms.has(word)));
        return { number: Number(number), found };
      });
      for (const { number, found } of matching) {
        if (!found.size) continue;
        for (const word of found) frequencies.set(word, frequencies.get(word) + 1);
        const nearby = new Set(matching.filter(verse => Math.abs(verse.number - number) <= 1).flatMap(verse => [...verse.found]));
        hits.push({ book, chapter, number, found, nearby });
      }
      // Yield periodically so the homepage stays responsive on mobile.
      if (++chaptersScanned % 80 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  const weights = new Map(terms.map(word => [word, Math.log(34000 / (12 + frequencies.get(word)))]));
  const weight = list => [...list].reduce((total, word) => total + weights.get(word), 0);
  hits.forEach(hit => { hit.score = weight(hit.found) + 0.65 * weight(hit.nearby); });
  hits.sort((a, b) => b.score - a.score);
  const selected = [];
  const usedChapters = new Set();
  for (const hit of hits) {
    if (hit.score < hits[0].score * .7) break;
    const rare = [...hit.found].some(word => frequencies.get(word) <= 30);
    if (!rare && hit.nearby.size < Math.ceil(terms.length * .45)) continue;
    const key = hit.book + ":" + hit.chapter;
    if (usedChapters.has(key)) continue;
    usedChapters.add(key);
    const excerpt = makeExcerpt(hit.book, hit.chapter, Math.max(1, hit.number - 1), hit.number + 2, bible, names, language);
    if (excerpt) selected.push(excerpt);
    if (selected.length === 4) break;
  }
  return selected;
}

