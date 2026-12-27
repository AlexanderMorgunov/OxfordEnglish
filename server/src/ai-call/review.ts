import { z } from 'zod';

const quote = z.string().trim().min(1).max(320);
const russian = z.string().trim().min(1).max(400);
const Strength = z.object({ turn: z.number().int().positive(), quote, explanationRu: russian });
const Correction = z.object({
  turn: z.number().int().positive(), original: quote, improved: quote, explanationRu: russian,
  kind: z.enum(['error', 'suggestion']),
});
const Review = z.object({
  summaryRu: russian,
  strengths: z.array(z.unknown()).max(8),
  corrections: z.array(z.unknown()).max(12),
  nextStepRu: russian,
});

const tokenPattern = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
const normalized = (text: string) => Array.from(text.matchAll(tokenPattern), match => match[0].toLowerCase().replace(/’/g, "'"));
const canonical = (text: string) => normalized(text).join(' ');

export function findEvidence(transcript: string, quote: string) {
  const sought = normalized(quote);
  if (!sought.length) return null;
  const actual = Array.from(transcript.matchAll(tokenPattern));
  for (let i = 0; i <= actual.length - sought.length; i++) {
    if (sought.every((word, offset) => word === actual[i + offset][0].toLowerCase().replace(/’/g, "'"))) {
      const end = actual[i + sought.length - 1];
      const first = actual[i].index!;
      const raw = transcript.slice(first, end.index! + end[0].length);
      const direct = transcript.toLowerCase().indexOf(quote.toLowerCase(), Math.max(0, first - 1));
      return direct <= first && direct >= 0 && direct + quote.length >= end.index! + end[0].length
        ? transcript.slice(direct, direct + quote.length) : raw;
    }
  }
  return null;
}

export function validateReview(raw: unknown, history: { learner: string; turnId: string }[]) {
  const review = Review.parse(raw);
  const strengths: { turnId: string; quote: string; explanationRu: string }[] = [];
  const corrections: { turnId: string; original: string; improved: string; explanationRu: string; kind: 'error' | 'suggestion' }[] = [];
  const seen = new Set();
  for (const item of review.strengths) {
    const parsed = Strength.safeParse(item);
    if (!parsed.success) continue;
    const { turn, quote, explanationRu } = parsed.data;
    const entry = history[turn - 1];
    if (!entry) continue;
    const evidence = findEvidence(entry.learner, quote);
    if (evidence && strengths.length < 3 && !strengths.some(value => value.turnId === entry.turnId && value.quote === evidence)) {
      strengths.push({ turnId: entry.turnId, quote: evidence, explanationRu });
    }
  }
  for (const item of review.corrections) {
    const parsed = Correction.safeParse(item);
    if (!parsed.success) continue;
    const { turn, original, improved, explanationRu, kind } = parsed.data;
    const entry = history[turn - 1];
    if (!entry) continue;
    const evidence = findEvidence(entry.learner, original);
    if (!evidence || canonical(evidence) === canonical(improved)) continue;
    const id = entry.turnId + '|' + canonical(evidence) + '|' + canonical(improved);
    if (seen.has(id) || corrections.length >= 8) continue;
    seen.add(id);
    corrections.push({ turnId: entry.turnId, original: evidence, improved, explanationRu, kind });
  }
  return { summaryRu: review.summaryRu, strengths, corrections, nextStepRu: review.nextStepRu };
}
