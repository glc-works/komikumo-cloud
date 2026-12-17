export interface TextSegment {
  type: "text" | "spoiler";
  content: string;
}

const INLINE_SPOILER_RE = /~!([\s\S]+?)!~/g;

/**
 * Splits a comment or review body into plain text and AniList-style inline spoiler
 * segments (`~!hidden text!~`). Unclosed delimiters remain plain text.
 */
export function parseInlineSpoilers(input: string): TextSegment[] {
  if (!input) return [];
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  INLINE_SPOILER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_SPOILER_RE.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", content: input.slice(lastIndex, match.index) });
    }
    const inner = match[1];
    if (inner.length > 0) {
      segments.push({ type: "spoiler", content: inner });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < input.length) {
    segments.push({ type: "text", content: input.slice(lastIndex) });
  }
  return segments;
}
