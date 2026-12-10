import { normalize } from "./sources.mjs?v=3";

export function prepareEvidence(sources) {
  return sources.slice(0, 4).map((source, index) => ({
    source: index + 1,
    title: source.title,
    text: source.text.slice(0, 720)
  }));
}

export function answerSchema(count) {
  return JSON.stringify({
    type: "object",
    additionalProperties: false,
    required: ["points"],
    properties: {
      points: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "source", "support"],
          properties: {
            text: { type: "string" },
            source: { type: "integer", enum: Array.from({ length: count }, (_, index) => index + 1) },
            support: { type: "string" }
          }
        }
      }
    }
  });
}

export function checkedPoints(rawAnswer, evidence) {
  let payload;
  try { payload = JSON.parse(rawAnswer); } catch { return []; }
  if (!Array.isArray(payload?.points) || payload.points.length > 3) return [];
  const checked = [];
  for (const point of payload.points) {
    const { source, support, text } = point ?? {};
    const input = evidence.find(item => item.source === source);
    if (!input || typeof text !== "string" || typeof support !== "string" ||
        !text.trim() || text.length > 650 || /\b(?:https?:|www\.)/i.test(text)) return [];
    const quote = normalize(support);
    if (quote.length < 14 || !(" " + normalize(input.text) + " ").includes(" " + quote + " ")) return [];
    checked.push({ text: text.trim(), source });
  }
  return checked;
}

export function verifiedExcerpt(answer, context) {
  const phrase = normalize(answer);
  if (phrase.length < 2) return "";
  const sentences = context.match(/[^.!?؟]+(?:[.!?؟]+[”»"'’]*)?/gu) ?? [context];
  return sentences.find(sentence =>
    (" " + normalize(sentence) + " ").includes(" " + phrase + " ")
  )?.trim() ?? "";
}

