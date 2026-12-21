import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity';

// All matching is local. Use the original spelling for display and only fold
// accents, invisible characters, leetspeak and lookalikes for comparison.
const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const extra = /\b(?:kys|kill\s*(?:yourself|urself)|(?:heil\s*)?h[i1!]tl[e3]r|n[a@]z[i1!]s?|crap|damn|f[*#]+ck?|sh[*#]+t|b[*#]+tch|c[*#]+nt)\b/i;
const blocked = text => matcher.hasMatch(text) || extra.test(text);

export function offensive(value) {
  const text = value.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{Cf}]/gu, '');
  if (blocked(text)) return true;
  // Catch punctuation and spaced-out letters without joining ordinary words
  // across a sentence ("finish it", for example).
  const joined = text.replace(/[^\p{L}\p{N}\s@$!]/gu, '')
    .replace(/(?<=\b\w)\s+|\s+(?=\w\b)/g, '');
  if (joined !== text && blocked(joined)) return true;
  // Two fragments can evade the single-letter pass. Restrict compaction
  // to complete short words so a phrase like "finish it" stays intact.
  const fragments = joined.replace(/(?<=\b\w{1,3})\s+(?=\w{1,4}\b)/g, '');
  return fragments !== joined && blocked(fragments);
}

export function displayName(value, limit = 18) {
  return String(value ?? '').replace(/[<>\p{Cc}\p{Cf}]/gu, '').trim().slice(0, limit).trimEnd();
}

export function safeName(value, fallback = 'Settler', limit = 18) {
  const name = displayName(value, limit);
  return name && !offensive(name) ? name : fallback;
}

export function chatText(value) {
  const text = typeof value === 'string' ? value.trim().slice(0, 200) : '';
  return text && !offensive(text) ? text : '';
}
