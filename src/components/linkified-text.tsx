"use client";

import { tokenizeLinksAndEmails } from "@/lib/text-links";

/**
 * Renders plain text preserving whitespace while making every http(s) URL
 * and email address directly clickable (external links open in the OS browser).
 */
export function LinkifiedText({ text, className }: { text: string; className?: string }) {
  const tokens = tokenizeLinksAndEmails(text);
  return (
    <span className={className}>
      {tokens.map((tok, i) => {
        if (tok.kind === "url") {
          return (
            <a
              key={i}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-text-accent underline decoration-text-accent/50 underline-offset-2 hover:decoration-text-accent"
            >
              {tok.value}
            </a>
          );
        }
        if (tok.kind === "email") {
          return (
            <a
              key={i}
              href={tok.href}
              className="break-all text-text-accent underline decoration-text-accent/50 underline-offset-2 hover:decoration-text-accent"
            >
              {tok.value}
            </a>
          );
        }
        return <span key={i}>{tok.value}</span>;
      })}
    </span>
  );
}
