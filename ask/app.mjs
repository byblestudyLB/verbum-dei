import { createSourceLibrary, questionLanguage } from "./sources.mjs?v=8";

const COPY = {
  en: {
    searching: "Searching Scripture and Church sources…",
    found: "Open a reference below to check the source.",
    related: "I couldn’t verify a direct explanation. You can read the related sources below.",
    noSources: "I couldn’t find a source that answers this. Try a specific name, belief, or Bible verse.",
    missingReference: "I couldn’t find that verse or passage. Check the book, chapter, and verse.",
    partial: "I found some references. Check the spelling or verse numbers of any that are missing.",
    missingDaily: "Today’s Maronite reading isn’t available yet. You can check the OLM calendar.",
    sourceFailure: "The sources couldn’t load. Please try again.",
    enable: "Enable AI passage search",
    cancel: "Cancel AI",
    off: "First use downloads a large model. AI runs on this device.",
    modelUnavailable: "This browser can search the sources. The AI model needs WebAssembly and web workers.",
    loading: "Preparing the AI model…",
    loadingPercent: "Preparing the AI model",
    loadingFallback: "Preparing the compatible AI model",
    ready: "AI answers are ready on this device.",
    explaining: "Checking the sources for an answer…",
    unsupported: "I couldn’t verify an answer. You can read the related sources below.",
    modelError: "The model couldn’t start. Ask still works with the linked sources.",
    answerError: "The AI couldn’t check the answer. The related sources are below.",
    citations: "Sources",
    excerpt: "Passage selected by AI",
    explanation: "Explanation from Scripture",
    relatedTeaching: "Related Church teaching",
    dailyReading: "Today’s reading",
    sourceAnswer: "From the sources",
    matchingPassage: "Related passage",
    aiNote: "Check the source links for the wording and context.",
    olm: "Open the OLM calendar",
    samples: ["Who is Jesus?", "Explain John 14:8", "Explain Philippians 4:13", "What is today’s Gospel?"]
  },
  ar: {
    searching: "جارٍ البحث في الكتاب المقدّس ومصادر الكنيسة…",
    found: "افتح أحد المراجع أدناه للتحقّق من المصدر.",
    related: "لم أتمكّن من التحقّق من شرح مباشر. يمكنك قراءة المصادر ذات الصلة أدناه.",
    noSources: "لم أجد مصدرًا يجيب عن هذا السؤال. جرّب اسمًا أو موضوعًا أو آية محدّدة.",
    missingReference: "لم أجد هذا النصّ. تحقّق من اسم السفر والإصحاح ورقم الآية.",
    partial: "وجدت بعض المراجع. تحقّق من كتابة المراجع الناقصة وأرقام آياتها.",
    missingDaily: "قراءة اليوم المارونيّة غير متاحة بعد. يمكنك الرجوع إلى الروزنامة الليتورجيّة.",
    sourceFailure: "تعذّر تحميل المصادر. حاول مرّة أخرى.",
    enable: "فعّل البحث بالذكاء الاصطناعي",
    cancel: "أوقف الذكاء الاصطناعي",
    off: "يُنزَّل النموذج عند الاستخدام الأوّل ويعمل على جهازك.",
    modelUnavailable: "يمكنك البحث في المصادر. يحتاج نموذج الذكاء الاصطناعي إلى متصفّح يدعم WebAssembly.",
    loading: "جارٍ إعداد نموذج الذكاء الاصطناعي…",
    loadingPercent: "جارٍ إعداد نموذج الذكاء الاصطناعي",
    loadingFallback: "جارٍ إعداد نموذج ذكاء اصطناعي متوافق",
    ready: "الشرح بالذكاء الاصطناعي جاهز على جهازك.",
    explaining: "جارٍ التحقّق من الجواب في المصادر…",
    unsupported: "لم أستطع التحقّق من جواب. يمكنك مراجعة المصادر ذات الصلة أدناه.",
    modelError: "تعذّر تشغيل النموذج. يمكنك طرح أسئلتك وقراءة المصادر.",
    answerError: "تعذّر التحقّق من الجواب. يمكنك مراجعة المصادر ذات الصلة أدناه.",
    citations: "المصادر",
    excerpt: "مقطع اختاره الذكاء الاصطناعي",
    explanation: "شرح من الكتاب المقدّس",
    relatedTeaching: "تعليم كنسي ذو صلة",
    dailyReading: "قراءة اليوم",
    sourceAnswer: "الجواب من المصادر",
    matchingPassage: "المقطع الأقرب إلى سؤالك",
    aiNote: "راجع النصّ والسياق في روابط المصادر.",
    olm: "افتح الروزنامة الليتورجيّة",
    samples: ["مين هو يسوع؟", "اشرح يوحنّا ١٤:٨", "اشرح فيلبّي ٤:١٣", "ما هو إنجيل اليوم؟"]
  }
};

const root = document.querySelector("#ask");
const form = root.querySelector("#ask-form");
const field = root.querySelector("#ask-question");
const languageSelect = root.querySelector("#ask-answer-language");
const submit = form.querySelector("button[type=submit]");
const exampleList = root.querySelector("#ask-examples");
const status = root.querySelector("#ask-status");
const results = root.querySelector("#ask-results");
const list = root.querySelector("#ask-sources");
const sourceHeading = root.querySelector("#ask-source-heading");
const modelToggle = root.querySelector("#ask-model-toggle");
const modelStatus = root.querySelector("#ask-model-status");
const aiAnswer = root.querySelector("#ask-ai-answer");
const library = createSourceLibrary();

let sequence = 0;
let current;
let worker;
let ready = false;
let busy = false;
let modelMessage = "off";
let percent = null;
const canRunAI = Boolean(window.Worker && window.WebAssembly);

function interfaceLanguage() {
  return document.documentElement.lang === "ar" ? "ar" : "en";
}

function answerLanguage(question = "") {
  return languageSelect.value === "auto" ? questionLanguage(question, interfaceLanguage()) : languageSelect.value;
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

function updateModelStatus(message, progress = null) {
  modelMessage = message;
  percent = progress;
  const responseStatus = ["explaining", "unsupported", "answerError"].includes(message);
  const copy = COPY[(responseStatus && current?.language) || interfaceLanguage()];
  modelStatus.textContent = percent === null ? copy[modelMessage] : copy.loadingPercent + " " + percent + "%";
  modelToggle.textContent = worker ? copy.cancel : copy.enable;
  modelToggle.disabled = !canRunAI;
}

function linkTo(url, label) {
  const link = node("a", label);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function renderSources(sources, language, message) {
  const words = COPY[language];
  const text = node("span", words[message]);
  if (message === "missingDaily") {
    text.append(" ", linkTo("https://olm.org.lb/" + language + "/liturgical-calendar", words.olm));
  }
  status.replaceChildren(text);
  status.lang = language;
  status.dir = language === "ar" ? "rtl" : "ltr";
  results.lang = language;
  results.dir = status.dir;
  sourceHeading.textContent = words.citations;
  list.replaceChildren();
  for (const [index, source] of sources.entries()) {
    const item = node("li");
    item.id = "ask-source-" + (index + 1);
    const link = linkTo(source.url, source.title);
    const credit = node("p", source.credit);
    credit.className = "ask-credit";
    const quote = node("p", source.text);
    quote.lang = source.lang;
    quote.dir = source.lang === "ar" ? "rtl" : "ltr";
    item.append(link, credit, quote);
    list.append(item);
  }
  results.hidden = sources.length === 0;
}

function showAnswer(points, title) {
  aiAnswer.replaceChildren(node("h3", title));
  aiAnswer.lang = current.language;
  aiAnswer.dir = current.language === "ar" ? "rtl" : "ltr";
  for (const point of points) {
    const source = current.sources[point.source - 1];
    const paragraph = node("p", point.text + " ");
    paragraph.lang = point.lang ?? current.language;
    paragraph.dir = paragraph.lang === "ar" ? "rtl" : "ltr";
    paragraph.append(linkTo(source.url, "[" + point.source + "] " + source.title));
    aiAnswer.append(paragraph);
  }
  aiAnswer.hidden = false;
}

function renderAnswer(points) {
  if (!points.length) {
    updateModelStatus("unsupported");
    return;
  }
  const copy = COPY[current.language];
  showAnswer(points, copy.excerpt);
  const note = node("p", copy.aiNote);
  note.className = "ask-model-note";
  aiAnswer.append(note);
  updateModelStatus("ready");
}

function maybeExplain() {
  if (!ready || busy || !current?.sources?.length) return;
  if (current.reviewedAnswer) {
    updateModelStatus("ready");
    return;
  }
  busy = true;
  updateModelStatus("explaining");
  worker.postMessage({ type: "explain", ...current });
}

function stopModel(message = "off") {
  worker?.terminate();
  worker = undefined;
  ready = false;
  busy = false;
  updateModelStatus(message);
}

modelToggle.addEventListener("click", () => {
  if (worker) {
    stopModel();
    return;
  }
  try {
    const instance = new Worker(new URL("./model-worker.mjs?v=6", import.meta.url), { type: "module" });
    worker = instance;
    updateModelStatus("loading");
    instance.addEventListener("error", () => { if (worker === instance) stopModel("modelError"); });
    instance.addEventListener("message", ({ data }) => {
      if (worker !== instance) return;
      if (data.type === "progress") {
        const fraction = Number.isFinite(data.fraction) ? data.fraction : 0;
        updateModelStatus(data.cpu ? "loadingFallback" : "loading", Math.round(100 * Math.min(1, Math.max(0, fraction))));
      } else if (data.type === "extraction-mode") {
        updateModelStatus("loadingFallback");
      } else if (data.type === "ready") {
        ready = true;
        updateModelStatus("ready");
        maybeExplain();
      } else if (data.type === "answer" || data.type === "error" && data.operation === "explain") {
        busy = false;
        if (data.sequence !== current?.sequence) {
          updateModelStatus("ready");
          maybeExplain();
        } else if (data.type === "answer") {
          renderAnswer(data.points);
        } else {
          updateModelStatus("answerError");
        }
      } else if (data.type === "error") {
        console.error("Ask Verbum Dei model:", data.message);
        stopModel("modelError");
      }
    });
    instance.postMessage({ type: "load" });
  } catch {
    stopModel("modelError");
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  const question = field.value.trim();
  if (!question) {
    field.focus();
    return;
  }
  const language = answerLanguage(question);
  const request = ++sequence;
  current = { question, language, sequence: request };
  field.blur();
  submit.disabled = true;
  aiAnswer.hidden = true;
  renderSources([], language, "searching");
  try {
    const match = await library.find(question, language);
    if (request !== sequence) return;
    const message = match.unknownReference ? "partial" : ({
      "daily-unavailable": "missingDaily",
      "invalid-reference": "missingReference",
      "no-sources": "noSources",
      found: match.reviewedAnswer ? "found" : "related",
      reading: "found"
    })[match.status];
    current.sources = match.sources;
    current.reviewedAnswer = match.reviewedAnswer;
    renderSources(match.sources, language, message);
    const copy = COPY[language];
    if (match.explanation?.length) {
      showAnswer(match.explanation, copy.explanation);
    } else if (match.sources.length) {
      const teaching = match.sources.findIndex(source => source.kind === "teaching");
      const index = Math.max(0, teaching);
      const source = match.sources[index];
      const title = source.kind === "reading" ? copy.dailyReading :
        teaching === -1 ? copy.matchingPassage : (match.reviewedAnswer ? copy.sourceAnswer : copy.relatedTeaching);
      showAnswer([{ source: index + 1, text: source.text, lang: source.lang }], title);
    }
    if (!aiAnswer.hidden) aiAnswer.firstElementChild.scrollIntoView({ block: "nearest" });
    maybeExplain();
  } catch (error) {
    if (request !== sequence) return;
    console.error("Ask Verbum Dei sources:", error);
    renderSources([], language, "sourceFailure");
  } finally {
    if (request === sequence) submit.disabled = false;
  }
});

function updateLanguage() {
  const language = answerLanguage();
  exampleList.replaceChildren();
  for (const sample of COPY[language].samples) {
    const button = node("button", sample);
    button.type = "button";
    button.lang = language;
    button.addEventListener("click", () => {
      field.value = sample;
      form.requestSubmit();
    });
    exampleList.append(button);
  }
  updateModelStatus(modelMessage, percent);
}

for (const button of document.querySelectorAll("[data-open-ask]")) {
  button.addEventListener("click", () => {
    const menu = button.closest("dialog");
    if (menu?.open) menu.close();
    if (window.location.hash !== "#ask") window.location.hash = "ask";
    else root.scrollIntoView({ block: "start" });
  });
}

if (!canRunAI) modelMessage = "modelUnavailable";
languageSelect.addEventListener("change", () => {
  updateLanguage();
  if (current && field.value.trim() === current.question) form.requestSubmit();
});
updateLanguage();
new MutationObserver(updateLanguage).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["lang"]
});

