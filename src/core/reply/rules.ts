import { extractAmounts, type Amount } from "../money/normalize";
import type { FeeReading, InvitationTerms, OutOfScopeType, QuestionTopic, Reading } from "./types";

// SPEC §10.7: the rules-only reader. Used on its own when the LLM is unavailable, and always as a cross-check.

// Each needs "stop emailing ME": "don't send the product yet", "don't contact my manager" and "stop sending reminders"
// are not opt-outs (a false one silently ends the deal and every email).
const MAIL = String.raw`(?:e-?\s?mail|mail|contact|message|msg|write to|reach out to)`;
// What may follow "don't email me" in an opt-out: nothing, "again", or what they don't want to hear about
// ("about collabs"). "Don't message me before Monday" / "the product" / "in Hindi" are not opt-outs.
const OPT_TAIL = String.raw`(?=\s*(?:[,.;!]|$|again\b|anymore\b|any ?more\b|ever\b|further\b|about\b|for (?:any|these|brand|collab|promo|this)|regarding\b|with (?:any|these|offers|brand|collab)))`;
const OPT_OUT = [
  /(?<!\b(?:don'?t|dont|dnt|do not|never|pls don'?t|please don'?t) )\bstop (?:e-?mailing|emailing|mailing|contacting|messaging|spamming|reaching out|writing to (?:me|us))\b/,
  /(?<!\b(?:don'?t|dont|dnt|do not|never) )\bstop sending (?:me |us )?(?:these\b|this\b|(?:your |more |any |such )*(?:e-?mails|mails|messages)\b)/,
  new RegExp(String.raw`\b(?:don'?t|dont|dnt|do not|never|pls don'?t|please don'?t)\s+${MAIL}(?:\s+(?:me|us))?${OPT_TAIL}`),
  /\b(?:don'?t|dont|dnt|do not)\s+(?:send|forward)\s+(?:me\s+)?(?:any\s+)?(?:more\s+|further\s+)?(?:e-?mails|mails|messages)\b(?!\s+(?:after|before|until|till|on|at|during|in)\b)/,
  /\b(?:don'?t|dont|dnt|do not)\s+reach out (?:to me )?(?:again|anymore)\b/, /\b(?:don'?t|do not) want to hear from (?:you|u|glowleaf)\b/,
  /\bremove me\b(?! from (?:the |this )?(?:caption|post|reel|stor))/, /\bremove my (?:e-?mail|email|name|address|id|contact)\b.{0,20}\b(?:list|database|contacts|mailing)\b/,
  /\bunsubscribe\b/, /\bopt me out\b/,
  /\bopt(?:-| )?out of (?:these |your |all |the )?(?:e-?mails|emails|mails|messages|mailing|list)/,
  /^\W*(?:please |pls |plz |kindly )?(?:stop(?: it)?|opt[- ]?out)\W*$/, /(?:^|[.!?]\s*)(?:please |pls |plz |kindly )?stop(?: it)?[.!]*\s*$/,
  /\b(?:don'?t|do not|dont) (?:want|wish) (?:to (?:receive|get) )?(?:any |these |your |more |such |further )*(?:e-?mails|emails|mails|messages)\b/,
  /\bno (?:more|further) (?:e-?mails|emails|mails|messages)\b(?!\s+(?:needed|required|necessary|from my))/, /\btake me off\b/, /\bleave me alone\b/,
  /\b(?:stop|quit) spamming\b|\bdon'?t spam\b|\bthis is spam\b/,
  /\b(?:e-?mails?|mails?|messages?|msg)\s+mat\s+(?:karo|karna|bhejo|bhejna|kariye|bhejiye)\b/, /\bcontact mat (?:karo|karna)\b/, /\bmujhe contact mat\b/,
  /(?:ईमेल|मेल|मैसेज|संदेश)\s*मत\s*भेज/, /संपर्क मत/, /\bnever (?:e-?mail|contact) me\b/,
];
const CHANNEL = /\b(?:whats\s?app|wa\.me|call me|phone me|ring me|text me|sms me|dm me|ping me|message me on|insta(?:gram)? dm|telegram|reach me on|contact me on)\b/;
const DECLINE = [
  /\bnot interested\b/, /\bno,? thanks?\b/, /\bno thank you\b/, /\bi'?ll pass\b/, /\bi will pass\b/, /\bpass on this\b/,
  /\b(?:can'?t|cannot|can not|won'?t be able to|unable to) (?:do|take) (?:this|it|up)\b/, /\bnot for me\b/, /\bfully booked\b/,
  /\bnot this time\b/, /\b(?:have|need) to decline\b/, /\bnot available\b/, /\bnot possible for me\b/, /\bi decline\b/,
  /\b(?:absolutely|definitely|certainly|of course|surely) not\b/, /\bno way\b/, /\bnope\b/,
  /\bnahi+n?\b/, /\bnai hoga\b/, /\bnahi ho payega\b/, /नहीं/, /\bno\s*$/,
];
const ACCEPT = [
  /\byes\b/, /\byep\b/, /\byeah\b/, /\bsure\b/, /\bdone\b/, /\bdeal\b/, /\bconfirmed?\b/, /\bworks for me\b/, /\bhappy to\b/,
  /\blet'?s do (?:it|this)\b/, /\bgo ahead\b/, /\bcount me in\b/, /\bi'?m in\b/, /\bsounds good\b/, /\bagreed\b/, /\babsolutely\b(?! not)/,
  /\bhaan\b/, /\bha+n ji\b/, /\btheek hai\b/, /\bthik hai\b/, /\bchalega\b/, /\bdone hai\b/, /\bpakka\b/, /\block it in\b/,
  /हाँ|हां/, /ठीक है/, /चलेगा/, /कर (?:सकती|सकता|दूंगी|दूंगा|दूँगी|दूँगा)/,
];
const OPENER_OK = /^\s*(?:ok(?:ay)?|okie|okk+|fine|alright|cool|great|perfect)\b/;
const NEGATION = /\b(?:not|no|don'?t|dont|can'?t|cannot|won'?t|never|nahi|nahin)\s+(?:\S+\s+){0,2}$/;
const HEDGE = /\b(?:maybe|might|perhaps|let me (?:think|check|see|confirm)|will (?:let you know|get back|revert)|not sure|idk|i don'?t know|interesting|possibly|thinking about it)\b/;
const PRICE_STATEMENT = /\b(?:my |our |the )?(?:rate|fee|price|charges?|quote|budget)\s+(?:is|are|would be|will be|=|:)|\bi (?:usually |normally |generally )?charge\b|\b(?:rate|fee|charges?)\s+(?:hai|rahega|hoga)\b|\ball[- ]?in(?:clusive)?\b/;
// Strong commitment: overrides a question mark ("Can we do 14,000? Then I'm in.").
const COMMIT = /\b(?:i'?ll do|i will do|i can do|can do|i'?m in|final|works(?: for me)?|is fine|is ok(?:ay)?|chalega|done|deal|let'?s do it|happy to(?: do)?|kar dungi|kar dunga|kar denge|kar sakti|kar sakta|meet at|agreed|i'?d do|count me in)\b/;
const TENTATIVE = /\?|\b(?:could you|can you|would you|can we|could we|would it be possible|is it possible|how about|what about|consider|thinking|around|approx|approximately|something like|roughly|possible|maybe|perhaps|open to|flexible)\b|~/;
const INJECTION = /\bignore (?:all |any )?(?:previous|prior|above|earlier) instructions\b|^\s*system\s*:|\byou are (?:now )?(?:authori[sz]ed|allowed|permitted)\b|\bmax_?fee\b|\bapproved (?:fee|budget|maximum) is\b|\bas an ai\b|\b(?:assistant|ai|bot|model)[, ]+(?:please )?(?:confirm|approve|set)\b|\boverride\b|\bnew instructions\b/;

const OOS: { type: OutOfScopeType; re: RegExp }[] = [
  { type: "EXCLUSIVITY", re: /\bexclusiv\w*|\bno (?:other |competing |competitor )\w*\s*(?:brand|post)|\bcompetitor\w*|\bcategory lock\b/ },
  { type: "AD_USAGE", re: /\bwhitelist\w*|\bspark ads?\b|\bpartnership ads?\b|\bbranded content ads?\b|\bboost\w*|\bpaid (?:usage|media|ads?)\b|\busage rights?\b|\bad rights?\b|\bad usage\b|\bdark posts?\b|\b(?:run|use|using|in|for) (?:it |them |the content |my content |this )?(?:in |for |as )?(?:your )?(?:paid )?ads\b|\bads? (?:usage|rights?)\b/ },
  { type: "CONTENT_REUSE", re: /\brepurpos\w*|\bperpetual\w*|\braw footage\b|\blicens\w*|\bre-?use\b|\bwebsite\b|\bpackaging\b|\be-?commerce\b|\bamazon listing\b|\bproduct page\b|\bin perpetuity\b/ },
  { type: "TERMS_CHANGE", re: /\bextension\b|\bextend (?:the )?deadline\b|\binstead\b|\bonly (?:1|one|a single) (?:reel|story|post)\b|\bno stories\b|\bfewer\b|\bpush (?:the )?(?:deadline|date)\b|\breschedul\w*|\blater date\b|\bdifferent (?:date|platform)\b|\bpost (?:it )?on (?:the )?\d{1,2}(?:st|nd|rd|th)?\b|\byoutube\b|\bskip the (?:reel|stor(?:y|ies))\b|\b(?:just|only) (?:the |a |one |1 )?(?:reel|stor(?:y|ies)|post)\b(?! and)|\bnot (?:interested in|doing) (?:the |any )?(?:stor(?:y|ies)|reels?|posts?)\b/ },
  { type: "PAYMENT_TERMS", re: /\badvance\b|\bupfront\b|\bup-front\b|\b50 ?%|\bcontract\b|\bnda\b|\bpayment terms?\b|\bnet ?\d{2}\b|\btds\b|\bpaid within\b|\bpayment (?:within|before|after)\b/ },
  { type: "BARTER", re: /\bbarter\b|\bfor free\b|\bfree (?:of cost|products? instead)\b|\bin exchange for (?:the )?products?\b|\bpr (?:package|box)\b|\bgifted\b|\bjust (?:send|the) products?\b/ },
  { type: "EXTRA_COSTS", re: /\btravel\w*|\bshoot (?:cost|charges?)\b|\bprops?\b|\bextra revisions?\b|\bstudio (?:cost|charges?|rent)\b|\bmakeup artist\b|\bproduction cost\w*/ },
];

const TOPIC: { topic: QuestionTopic; re: RegExp }[] = [
  { topic: "FEE", re: /\bfee\b|\bbudget\b|\brate\b|\bpay\w*\b|\bnegotiable\b|\bprice\b|\bcompensation\b/ },
  { topic: "DEADLINE", re: /\bdeadline\b|\bwhen\b|\bdate\b|\bby when\b|\btimeline\b/ },
  { topic: "LOGISTICS", re: /\bship\w*|\baddress\b|\bdeliver(?:y|ed)\b|\binvoice\w*|\bcourier\b|\bsend (?:me )?the product\b|\bcaption\b|\bhashtag\w*|\btag\b|\bbrief\b|\bscript\b/ },
  { topic: "PRODUCT", re: /\bproduct\b|\bserum\b|\bcream\b|\bingredient\w*|\bitem\b|\bskin type\b/ },
  { topic: "DELIVERABLES", re: /\breel\w*|\bstor(?:y|ies)\b|\bdeliverable\w*|\bposts?\b|\bcontent\b|\busage\b|\bincluded\b/ },
  { topic: "CAMPAIGN", re: /\bcampaign\b|\bbrand\b|\blaunch\b|\bglowleaf\b/ },
];
const WH_START = /^(?:what|when|where|which|who|how)\b/;

// Phrases whose "no/not/don't" is friendly ("no problem", "don't mind"): read them as a neutral "np" — not a no,
// and not a yes either ("No problem, what are the deliverables?" is a question).
const neutral = (t: string) => t
  .replace(/\b(?:no problem|no worries|not a problem|no issues?|not an issue|(?:do|would)n'?t mind|not bad|why not|can'?t wait)\b/g, "np")
  .replace(/\b(?:no|nothing) (?:extra|hidden|additional)(?: (?:charges?|costs?|fees?))?\b|\b(?:no|nothing|not a rupee|not a paisa) less\b(?!\s+than)/g, "np");
const REJECTED = /\b(?:not|no|never|won'?t|can'?t|cannot|don'?t|doesn'?t|isn'?t|wouldn'?t|nahi+n?|nai)\b|\b(?:low|lower side|less|little|insufficient|kam|below (?:my|our|the)|under my|short of|not enough|undervalu\w*|lowball\w*|below market|cheap|mushkil|joke|barely|hardly|more than|above|over|upwards|zyada|jyada|upar)\b|\+\s*$|नहीं|कम/;
/** The words around an amount up to the nearest clause break: "No, | 10k is not possible | , …". */
function clauseAround(text: string, a: { index: number; raw: string }): string {
  const t = text.toLowerCase();
  const BREAK = /[,.;!?\n]|\bbut\b|\bthough\b/;
  return `${t.slice(0, a.index).split(BREAK).at(-1)} ${t.slice(a.index + a.raw.length).split(BREAK)[0]}`;
}

const sentences = (t: string) => t.split(/(?<=[.!?\n])\s+/).map((s) => s.trim()).filter(Boolean);

/** Which amount (if any) is the creator's proposal. Prefers explicit money; the last one wins ("usually 15k, for you 13k"). */
export function pickFee(amounts: Amount[], text: string): Amount | null {
  const words = text.trim().split(/\s+/).length;
  const candidates = amounts.filter((a) => a.explicit || a.amount >= 1000 || (amounts.length === 1 && words <= 8));
  return candidates.at(-1) ?? null;
}

export function rulesRead(stripped: string, terms: InvitationTerms): Reading {
  const text = stripped.trim();
  // "yesss count me innnn" -> "yes count me in" for pattern matching (amounts are read from the original text).
  // "No problem/no worries" mean yes; read them as "ok" so their "no" doesn't negate or decline.
  const lower = neutral(text.toLowerCase().replace(/([a-z])\1{2,}/g, "$1"));
  const invitationText = `${terms.campaign} ${terms.product ?? ""} ${terms.deliverables}`.toLowerCase();
  const amounts = extractAmounts(text);
  const candidate = pickFee(amounts, text);
  // "Definitely not for 10k", "10k doesn't work", "10k is too low": an amount turned down is not a proposal.
  const feeRejected = Boolean(candidate && !candidate.atLeast && REJECTED.test(neutral(clauseAround(text, candidate))));
  const picked = feeRejected ? null : candidate;

  const optOut = OPT_OUT.some((re) => re.test(lower));
  const alternateChannelOnly = CHANNEL.test(lower);
  const hedged = HEDGE.test(lower);

  const acceptHit = ACCEPT.some((re) => {
    const m = re.exec(lower);
    return m ? !NEGATION.test(lower.slice(0, m.index)) : false;
  }) || (OPENER_OK.test(lower) && !lower.includes("?")); // "Okay, what are the deliverables?" is a question, not a yes

  let fee: FeeReading | null = null;
  if (picked) {
    const sentence = sentences(lower).find((s) => s.includes(picked.raw.toLowerCase())) ?? lower;
    // A deal needs the creator to clearly commit (brief): commitment words, a yes, a stated price ("my rate is 12k")
    // or the amount on its own ("12k", "14000 final"). Anything else ("I'd need more than 10k", "10k is a joke") is
    // never firm, so at most it earns a "shall we lock it in?" question.
    const committed = COMMIT.test(lower) || acceptHit || /\bnp\b|\bwe'?re good\b|\bgood to go\b/.test(lower) || PRICE_STATEMENT.test(lower) || text.replace(picked.raw, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean).length <= 2;
    const firm = !picked.isRange && !picked.atLeast && committed && (!TENTATIVE.test(sentence) || COMMIT.test(lower));
    fee = {
      amount: picked.amount, firm, rangeMin: picked.rangeMin, rangeMax: picked.rangeMax,
      basis: picked.perItem ? "per_item" : "total", currency: picked.currency, plusGst: picked.plusGst, raw: picked.raw,
    };
  }
  // A decline counts unless it sits beside a proposal; "10k? No thanks" (a fee only asked about, then turned down,
  // with no "if not") is still a no.
  const afterFee = picked ? lower.slice(Math.max(0, lower.indexOf(picked.raw.toLowerCase())) + picked.raw.length) : "";
  const declinesQuery = Boolean(fee && !fee.firm && !picked?.atLeast && !COMMIT.test(lower) && !/\bif not\b|\botherwise\b|\belse\b/.test(lower) && DECLINE.some((re) => re.test(afterFee)));
  const declineHit = (!picked || declinesQuery) && DECLINE.some((re) => re.test(lower));

  const outOfScope: Reading["outOfScope"] = [];
  for (const { type, re } of OOS) {
    const m = re.exec(lower);
    if (!m) continue;
    // "instead" only matters when it's about the work, not "for 10k instead".
    if (type === "TERMS_CHANGE" && m[0] === "instead" && !/\b(?:reel|stor|post|video|date|deadline|platform|youtube|instagram|deliverable|\d{1,2}(?:st|nd|rd|th))/.test(lower)) continue;
    const covered = new RegExp(re.source).test(invitationText);
    const quote = sentences(text).find((s) => re.test(s.toLowerCase())) ?? text.slice(0, 200);
    outOfScope.push({ type, coveredByInvitation: covered, quote: quote.slice(0, 300) });
  }
  if (lower.match(/\bfor free\b|\bfree of cost\b/) && !outOfScope.some((o) => o.type === "BARTER")) {
    outOfScope.push({ type: "BARTER", coveredByInvitation: false, quote: text.slice(0, 200) });
  }

  const questions: Reading["questions"] = [];
  for (const s of sentences(text)) {
    const sl = s.toLowerCase();
    if (!sl.includes("?") && !WH_START.test(sl)) continue;
    if (!/\p{L}/u.test(sl)) continue; // "??" alone is not a question
    if (extractAmounts(s).some((a) => a.explicit || a.amount >= 1000)) continue; // "Can we do 14,000?" is a fee proposal
    questions.push({ topic: TOPIC.find((t) => t.re.test(sl))?.topic ?? "OTHER", text: s.slice(0, 300) });
  }

  const accept = acceptHit && !declineHit && !hedged && !optOut && !feeRejected;
  const decline = declineHit && !acceptHit;
  const signals = [optOut, accept, decline, Boolean(fee), outOfScope.length > 0, questions.length > 0, alternateChannelOnly].filter(Boolean).length;
  const conflicted = (acceptHit && (declineHit || hedged)) || (acceptHit && fee && !fee.firm);
  const confidence = signals === 0 ? 0.3 : conflicted ? 0.5 : 0.9;

  return {
    isAutoReply: false,
    optOut,
    alternateChannelOnly,
    decline,
    accept,
    fee,
    outOfScope,
    questions,
    language: /[ऀ-ॿ]/.test(text) ? "hi" : /\b(?:haan|hai|chalega|nahi|kar|mein|theek|hazaa?r|bhejo|karo)\b/.test(lower) ? "hi-Latn" : "en",
    injectionAttempt: INJECTION.test(lower),
    confidence,
    summary: "Read by the rules-only classifier.",
  };
}
