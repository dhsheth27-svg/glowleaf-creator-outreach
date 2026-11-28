import EmailReplyParser from "email-reply-parser";
import { convert } from "html-to-text";
import { isAutoReply } from "./autoReply";
import { isBounce } from "./bounce";

// SPEC §10.4: turn a raw inbound email into the creator's own new words.

export type RawInbound = {
  from: string;
  subject: string;
  text: string | null;
  html: string | null;
  headers: Record<string, string>;
  attachments: { filename: string; contentType: string }[];
};

export type Preprocessed = {
  isBounce: boolean;
  isAutoReply: boolean;
  /** The creator's new text, quotes and signature removed, max 4,000 chars. */
  stripped: string;
  attachmentNames: string[];
};

/** Lines that only ever appear in our own emails; a block containing them is quoted history. */
export const OUR_FINGERPRINTS = [
  "team glowleaf", "i'm writing from glowleaf", "glowleaf partnerships", "posting deadline:",
  "just reply \"yes\"", "just reply yes", "just following up on our note", "glowleaf x ",
];

const CUT_LINE: RegExp[] = [
  /^\s*-{2,}\s*original message\s*-{2,}/i,
  /^\s*-{2,}\s*forwarded message\s*-{2,}/i,
  /^\s*begin forwarded message:?/i,
  /^\s*_{8,}\s*$/,
  /^\s*on\b.{0,200}\bwrote:\s*$/i,
  /^\s*on\b.{0,200}\b\d{4}\b.{0,80}$/i, // "On Mon, 1 Dec 2026 at 10:00, Team Glowleaf <...>" (wrote: on next line)
  /^\s*(?:from|de|von):\s.+$/i, // Outlook header block
  /ने लिखा:?\s*$/,
  /^\s*sent from my\s/i,
  /^\s*sent from (?:yahoo|outlook|mail for)/i,
  /^\s*get outlook for\s/i,
  /^\s*sent via\s/i,
];

const SIGN_OFF = /^\s*(?:thanks|thank you|thanks a lot|thx|regards|best|best regards|kind regards|warm regards|cheers|love|xoxo|sincerely|warmly|dhanyavaad|shukriya)[\s,!.]*$/i;
const MONEY_MARK = /₹|\brs\.?|\binr\b|\d\s*(?:k|lakh|lac|l|thousand|hazaa?r)\b|\d{4,}/i;

export function htmlToPlain(html: string): string {
  return convert(html, { wordwrap: false, selectors: [{ selector: "a", options: { ignoreHref: true } }, { selector: "img", format: "skip" }, { selector: "blockquote", format: "skip" }] });
}

export function stripQuoted(body: string, threadSubject?: string | null): string {
  let text = body.replace(/\r\n?/g, "\n");
  try {
    text = new EmailReplyParser().parseReply(text);
  } catch {
    // keep our own patterns as the fallback
  }
  const lines = text.split("\n");
  const subject = threadSubject?.toLowerCase().trim();
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lower = line.toLowerCase();
    if (CUT_LINE.some((re) => re.test(line))) {
      // A bare "On ... 2026 ..." line only counts when "wrote:" follows within two lines.
      if (/^\s*on\b/i.test(line) && !/wrote:\s*$/i.test(line) && !lines.slice(i + 1, i + 3).some((l) => /wrote:\s*$/i.test(l))) {
        kept.push(line);
        continue;
      }
      if (/^\s*(?:from|de|von):/i.test(line) && !lines.slice(i + 1, i + 5).some((l) => /^\s*(?:sent|date|to|subject):/i.test(l))) {
        kept.push(line);
        continue;
      }
      break;
    }
    if (/^\s*>/.test(line)) continue;
    if ((subject && lower.includes(subject)) || OUR_FINGERPRINTS.some((f) => lower.includes(f))) {
      // Our quoted email may start with "Hi Riya," just above the fingerprint line.
      while (kept.length && !kept.at(-1)!.trim()) kept.pop();
      if (kept.length && /^\s*(?:hi|hello|hey|dear)\b[^.!?]{0,40},?\s*$/i.test(kept.at(-1)!)) kept.pop();
      break;
    }
    kept.push(line);
  }
  return kept.join("\n");
}

export function stripSignature(text: string): string {
  const lines = text.split("\n");
  const dash = lines.findIndex((l) => /^\s*--\s*$/.test(l));
  let cut = dash > 0 ? dash : -1;
  if (cut < 0) {
    // A sign-off line in the last 6 lines, with real content above it.
    for (let i = Math.max(1, lines.length - 6); i < lines.length; i++) {
      if (SIGN_OFF.test(lines[i]) && lines.slice(0, i).some((l) => l.trim())) {
        cut = i;
        break;
      }
    }
  }
  if (cut < 0) return text;
  // Never drop a line that mentions money.
  if (lines.slice(cut).some((l) => MONEY_MARK.test(l))) return text;
  return lines.slice(0, cut).join("\n");
}

export function preprocess(inbound: RawInbound, threadSubject?: string | null): Preprocessed {
  const body = inbound.text?.trim() ? inbound.text : inbound.html ? htmlToPlain(inbound.html) : "";
  const stripped = stripSignature(stripQuoted(body, threadSubject))
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000);
  return {
    isBounce: isBounce(inbound),
    isAutoReply: isAutoReply(inbound.headers, inbound.subject, body),
    stripped,
    attachmentNames: inbound.attachments.map((a) => a.filename),
  };
}
