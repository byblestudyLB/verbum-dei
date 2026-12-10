import { normalize, sourceMatchesQuestion } from "./sources.mjs?v=6";

export function prepareEvidence(sources, question = "") {
  return sources.map((source, index) => ({ source, id: index + 1 }))
    .filter(({ source }) => sourceMatchesQuestion(question, source))
    .slice(0, 4).map(({ source, id }) => ({
      source: id,
      title: source.title,
      text: source.text.slice(0, 720),
      original: source.text
    }));
}

export function answerSchema(evidence) {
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
          required: ["source", "support"],
          properties: {
            source: { type: "integer", enum: evidence.map(item => item.source) },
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
    const { source, support } = point ?? {};
    const input = evidence.find(item => item.source === source);
    if (!input || typeof support !== "string") return [];
    const quote = normalize(support);
    if (quote.length < 14 || !(" " + normalize(input.text) + " ").includes(" " + quote + " ")) return [];
    const text = verifiedExcerpt(support, input.original);
    if (!text) return [];
    checked.push({ text, source });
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

export function supportedSpan(inputs, startScores, endScores, separator, specialTokens) {
  const tokens = Array.from(inputs, Number);
  const contextStart = tokens.indexOf(separator) + 1;
  if (contextStart === 0) return null;
  const noAnswerScore = startScores[0] + endScores[0];
  let best = null;
  for (let start = contextStart; start < tokens.length; start += 1) {
    if (specialTokens.has(tokens[start])) continue;
    const endLimit = Math.min(tokens.length, start + 24);
    for (let end = start; end < endLimit; end += 1) {
      if (specialTokens.has(tokens[end])) break;
      const margin = startScores[start] + endScores[end] - noAnswerScore;
      if (margin >= 2 && (!best || margin > best.margin)) best = { start, end, margin };
    }
  }
  return best;
}

