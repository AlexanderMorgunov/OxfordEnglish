import { normalizeAnswer } from '@/features/practice/normalize';

const forms = new Map(Object.entries({
  "i'm": 'i am', "i'll": 'i will', "it's": 'it is', "that's": 'that is', "let's": 'let us', "door's": 'door is',
  "you're": 'you are', "we've": 'we have', "can't": 'cannot', "didn't": 'did not',
  okay: 'ok', joe: 'jo', '4': 'four', '6': 'six', '7': 'seven',
}));

export type Word = { text: string; matched: boolean };

function tokenize(text: string) {
  const words: Word[] = [];
  const tokens: { key: string; word: Word }[] = [];
  for (const [raw] of text.matchAll(/[\p{L}\p{N}]+(?:['’`][\p{L}]+)*/gu)) {
    const word = { text: raw, matched: true };
    words.push(word);
    const key = normalizeAnswer(raw).normalize('NFD').replace(/\p{M}/gu, '');
    for (const part of (forms.get(key) ?? key).split(' ')) tokens.push({ key: part, word });
  }
  return { words, tokens };
}

// Align expanded forms but highlight the original words, including contractions.
function align(reference: string, transcript: string) {
  const expected = tokenize(reference);
  const heard = tokenize(transcript);
  const a = expected.tokens, b = heard.tokens;
  const n = a.length, m = b.length;
  if (n === 0 || m === 0 || n > 120 || m > 240) {
    for (const word of [...expected.words, ...heard.words]) word.matched = false;
    return { distance: Infinity, expected: expected.words, heard: heard.words, cutShort: false };
  }
  const d = Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: m + 1 }, (_, j) => i + j));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      d[i]![j] = a[i-1]!.key === b[j-1]!.key ? d[i-1]![j-1]! :
        1 + Math.min(d[i-1]![j]!, d[i]![j-1]!, d[i-1]![j-1]!);
    }
  }
  let i = n, j = m;
  while (i || j) {
    if (i && j && a[i-1]!.key === b[j-1]!.key) { i--; j--; }
    else if (i && d[i]![j] === d[i-1]![j]! + 1) a[--i]!.word.matched = false;
    else if (j && d[i]![j] === d[i]![j-1]! + 1) b[--j]!.word.matched = false;
    else { a[--i]!.word.matched = false; b[--j]!.word.matched = false; }
  }
  const cutShort = m < n && a[n-1]!.key !== b[m-1]!.key && d[n]![m] === d[n-1]![m]! + 1;
  return { distance: d[n]![m]!, expected: expected.words, heard: heard.words, cutShort };
}

export function compareReply(text: string, target: string, alternatives: string[] = []) {
  const original = align(target, text);
  if (original.distance === 0) return original;
  let cutShort = original.cutShort;
  for (const answer of alternatives) {
    const other = align(answer, text);
    if (other.distance === 0) return other;
    if (other.cutShort && other.distance < original.distance) cutShort = true;
  }
  return { ...original, cutShort };
}
