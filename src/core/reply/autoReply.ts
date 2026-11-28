// SPEC §10.4 step 2: out-of-office and other automatic replies. Either headers or wording is enough.

const header = (headers: Record<string, string>, name: string) => {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key ? String(headers[key]).trim().toLowerCase() : null;
};

const SUBJECT = /^\s*(?:automatic reply|auto(?:matic)?[\s-]?reply|auto:|out of (?:the )?office|ooo\b|autoreply|away\b|abwesenheit|réponse automatique)/i;
const BODY = [
  /\bi am (?:currently )?out of (?:the )?office\b/i,
  /\bi'?m (?:currently )?out of (?:the )?office\b/i,
  /\bi'?m currently away\b/i,
  /\bi am currently away\b/i,
  /\bwill (?:respond|reply|get back to you) (?:to your (?:email|message) )?(?:when|once|after|on my return|upon my return)/i,
  /\bthis is an automated (?:reply|response|message)\b/i,
  /\bon (?:annual |maternity |sick )?leave until\b/i,
  /\blimited access to (?:my )?email\b/i,
];

export function isAutoReply(headers: Record<string, string>, subject: string, body: string): boolean {
  const auto = header(headers, "auto-submitted");
  if (auto && auto !== "no") return true;
  if (header(headers, "x-autoreply") || header(headers, "x-autorespond") || header(headers, "x-auto-response-suppress")) return true;
  const precedence = header(headers, "precedence");
  if (precedence && /auto_reply|bulk|junk/.test(precedence)) return true;
  if (SUBJECT.test(subject ?? "")) return true;
  const head = (body ?? "").slice(0, 1500);
  return BODY.some((re) => re.test(head));
}
