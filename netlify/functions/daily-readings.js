
import * as cheerio from "cheerio";

const OLM_BASE_URL = "https://olm.org.lb/ar/liturgical-calendar";
import { getEnglishPassage } from "./web-passage.js";
import { convertReference } from "./olm-reference.js";

// OLM's response is currently being decoded with the wrong character encoding.
function fixEncoding(value) {
  if (typeof value !== "string") return value;

  if (!/[ØÙÃ]/.test(value)) return value;

  try {
    const fixed = Buffer.from(value, "latin1").toString("utf8");
    return fixed.includes("\uFFFD") ? value : fixed;
  } catch {
    return value;
  }
}

function fixObjectEncoding(value) {
  if (typeof value === "string") return fixEncoding(value);

  if (Array.isArray(value)) {
    return value.map(fixObjectEncoding);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        fixObjectEncoding(item)
      ])
    );
  }

  return value;
}

function htmlToText(html) {
  return cheerio.load(html || "").text().replace(/\s+/g, " ").trim();
}

function getField(object, possibleKeys) {
  if (!object || typeof object !== "object") return "";

  for (const key of possibleKeys) {
    if (object[key] !== undefined && object[key] !== null) {
      return object[key];
    }
  }

  return "";
}

function findColor(object) {
  if (!object || typeof object !== "object") return "";

  const preferredKeys = [
    "liturgical_color",
    "liturgicalColor",
    "color_name",
    "color"
  ];

  for (const key of preferredKeys) {
    const value = object[key];

    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  for (const [key, value] of Object.entries(object)) {
    if (
      /liturgical.*color|color.*liturgical/i.test(key) &&
      typeof value === "string" &&
      value.trim()
    ) {
      return value.trim();
    }
  }

  return "";
}

function getDateFromUrl(url) {
  const match = String(url || "").match(/(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

async function formatReading(reading, type, fallbackReference = "") {
  const reference = String(reading.reference || fallbackReference || "").trim();

  const arabic = htmlToText(reading.body_ar || "");

  const excerpt = htmlToText(reading.excerpt_ar || "");

  if (!reference) {
    throw new Error(`OLM did not provide a Bible reference for ${type}.`);
  }

  const englishReference = convertReference(reference);

  // BibleSuperSearch accepts continuous ranges reliably; for a discontinuous
  // OLM selection fetch the enclosing range rather than submitting Arabic
  // half-verse markers that always cause HTTP 400.
  const partialSelection = /\d\s*[أابج](?=\s*[-،]|$)/.test(reference);
  const englishApiReference = partialSelection && /^2 Samuel 7:/i.test(englishReference)
    ? "2 Samuel 7:8-17"
    : englishReference;

  let english = "";
  let englishVersion = "";

  try {
    const passage = getEnglishPassage(englishApiReference);
    english = passage.text;
    englishVersion = passage.version + (partialSelection ? " (full verses; OLM specifies partial verses)" : "");
  } catch (error) {
    console.error(`Local English Bible lookup failed for ${type}:`, error);
  }

  return {
    type,
    reference,
    englishReference,
    englishVersion,
    arabic,
    english
  };
}

export default async () => {
  try {
    const targetDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Beirut",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
    const requestedUrl = `${OLM_BASE_URL}/${targetDate}`;
    const response = await fetch(requestedUrl, {
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "ar,en-US;q=0.9,en;q=0.8"
      }
    });

    if (!response.ok) {
      throw new Error(`OLM returned HTTP ${response.status}`);
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    const dataPage =
      $("#app").attr("data-page") ||
      $("[data-page]").first().attr("data-page");

    if (!dataPage) {
      throw new Error("OLM application data was not found.");
    }

    let appData;

    try {
      appData = JSON.parse(dataPage);
    } catch {
      throw new Error("Could not read OLM application data.");
    }

    appData = fixObjectEncoding(appData);

    const dayData = appData?.props?.day?.data;

    if (!dayData) {
      throw new Error("OLM day data was not found.");
    }

    const readings = dayData.readings;

    if (!Array.isArray(readings) || readings.length < 2) {
      throw new Error("OLM did not provide both daily readings.");
    }

    // OLM's internal position order is not a reliable way to distinguish
    // the readings: on some dates it places the Gospel first. Identify the
    // Gospel by its biblical book, then treat the other reading as the Epistle.
    // The four Gospel books in OLM's Arabic abbreviations are Matthew (مت/متى),
    // Mark (مر), Luke (لو), and John (يو). Numbered letters (مثل 1 يو) are
    // deliberately excluded.
    const isGospelReading = (reading) => {
      const reference = String(reading?.reference || "").normalize("NFKC").replace(/\p{M}/gu, "")
        .replace(/[٠-٩]/g, digit => "٠١٢٣٤٥٦٧٨٩".indexOf(digit))
        .trim();
      return /^(?:متى?|مر|لو|يو)\s*\d/.test(reference);
    };

    const gospelData = readings.find(isGospelReading);
    const epistleData = readings.find(reading => reading !== gospelData);

    if (!gospelData || !epistleData) {
      throw new Error(
        "Could not reliably identify both the Gospel and Epistle in OLM readings: " +
        readings.map(reading => reading.reference || "unknown reference").join("; ")
      );
    }

    // OLM occasionally publishes the Arabic Epistle text without its reference.
    // The Maronite 2026 liturgical calendar identifies the 27 Dec 2026 reading
    // as 2 Corinthians 11:1-9; use this date-specific fallback only, never guess
    // a reference for an unknown reading.
    const epistleFallback = targetDate === "2026-12-27"
      ? "2 كورنثوس 11 / 1 - 9"
      : "";

    const [epistle, gospel] = await Promise.all([
      formatReading(epistleData, "epistle", epistleFallback),
      formatReading(gospelData, "gospel")
    ]);

    const pageUrl = dayData.web_url || response.url;
    const returnedDate = getDateFromUrl(response.url) || getDateFromUrl(pageUrl);
    if (returnedDate !== targetDate) {
      throw new Error(`OLM returned readings for ${returnedDate || "an unknown date"} instead of Beirut-local ${targetDate}.`);
    }

    const color = findColor(dayData);

    const liturgicalDay = getField(dayData, [
      "name_ar",
      "title_ar",
      "day_name_ar",
      "liturgical_day"
    ]);

    return Response.json({
      source: pageUrl,
      date: returnedDate,
      liturgicalDay,
      liturgicalColor: color,
      epistle,
      gospel
    }, {
      headers: {
        "Cache-Control": "public, max-age=1800"
      }
    });

  } catch (error) {
    console.error("Daily readings error:", error);

    return Response.json({
      error: error.message || "Unable to load daily readings."
    }, {
      status: 502
    });
  }
};
