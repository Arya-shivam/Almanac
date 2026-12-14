const URL_GLOBAL_RE = /https?:\/\/[^\s<>()[\]"']+/gi;
const EMAIL_GLOBAL_RE = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const COMBINED_TOKEN_RE =
  /(https?:\/\/[^\s<>()[\]"']+|\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b)/gi;

const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|svg|webp|ico)$/i;

function trimTrailingPunctuation(raw: string): { clean: string; trailing: string } {
  const match = /^(.+?)([.,;:!?)]*)$/.exec(raw);
  if (!match) return { clean: raw, trailing: "" };
  return { clean: match[1] ?? raw, trailing: match[2] ?? "" };
}

/** Extracts every unique http(s) URL in order of appearance. */
export function extractAllUrls(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.match(URL_GLOBAL_RE) ?? []) {
    const { clean } = trimTrailingPunctuation(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

/** Extracts every unique valid email address in order of appearance. */
export function extractAllEmails(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.match(EMAIL_GLOBAL_RE) ?? []) {
    const addr = raw.toLowerCase();
    if (IMAGE_EXT_RE.test(addr)) continue;
    if (!seen.has(addr)) {
      seen.add(addr);
      out.push(addr);
    }
  }
  return out;
}

export type TextToken =
  | { kind: "text"; value: string }
  | { kind: "url"; value: string; href: string }
  | { kind: "email"; value: string; href: string };

/** Splits freeform text into text runs, clickable URLs, and clickable mailto emails. */
export function tokenizeLinksAndEmails(text: string): TextToken[] {
  const tokens: TextToken[] = [];
  let lastIndex = 0;
  COMBINED_TOKEN_RE.lastIndex = 0;

  for (const match of text.matchAll(COMBINED_TOKEN_RE)) {
    const raw = match[0];
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push({ kind: "text", value: text.slice(lastIndex, start) });
    }

    if (/^https?:\/\//i.test(raw)) {
      const { clean, trailing } = trimTrailingPunctuation(raw);
      tokens.push({ kind: "url", value: clean, href: clean });
      if (trailing) tokens.push({ kind: "text", value: trailing });
    } else if (!IMAGE_EXT_RE.test(raw)) {
      tokens.push({ kind: "email", value: raw, href: `mailto:${raw.toLowerCase()}` });
    } else {
      tokens.push({ kind: "text", value: raw });
    }

    lastIndex = start + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: "text", value: text.slice(lastIndex) });
  }

  return tokens;
}
