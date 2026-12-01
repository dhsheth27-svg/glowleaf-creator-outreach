import { it } from "vitest";
import { evaluateEntry } from "@/server/llm/evaluate";
import { rulesRead } from "@/core/reply/rules";

const T = { campaign: "Glow Serum Launch", product: null, deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15" };
const cases: [string, string?][] = [
  // wrong confirms
  ["No problem, what are the deliverables?"], ["No worries, let me know the details?"], ["Not bad, but can you do better?"],
  ["Not bad. Can you do better?"], ["Can't wait to hear more! When is the deadline?"], ["Why not? What's the product?"],
  ["10k is a bit low for me"], ["10k is low for 3 deliverables"], ["10k is to low"], ["10k is not enough"], ["10k is less"],
  ["10k thoda kam hai yaar"], ["10k bahut kam hai"], ["10k is on the lower side"], ["10k won't cut it"], ["10k is not enough for me"],
  ["10k is way below my rate"], ["Honestly 10k is under my rate"], ["10k? that's low"], ["10k is insufficient"], ["10k nahi chalega"],
  ["Yes, at least 12k"], ["12k minimum"], ["I can't do less than 12k"], ["Sure, 13k works, not 10k"], ["I'd do 13k, not 10k"],
  ["Yes 12k, no GST"], ["Yes 12k no gst"], ["I charge 15k usually, can't do 10k"],
  // decline lost
  ["No worries, I'll pass this time"], ["No problem, I'm not interested"], ["Not a problem, fully booked this month"],
  ["No way! I love Glowleaf, count me in"],
  // opt-out FP
  ["Yes 10k works! Don't send the product until next week though."], ["Done at 10k. Don't message me on Instagram, email is better"],
  ["Deal at 10k. Don't contact my manager, deal with me directly"], ["Yes! Please don't email my old address, use this one"],
  ["Haan done 10k, abhi product mat bhejo"], ["Stop sending reminders, I'll reply by Friday"], ["Sounds good! No more messages needed, see you soon"],
  // opt-out misses
  ["Please stop."], ["Please don't mail me again"], ["Kindly remove my email from your list"], ["Stop spamming me"],
  ["Please don't reach out again"], ["I do not wish to receive further emails"], ["Don't write to me again"], ["dont mail me"],
  ["pls stop"], ["Stop it."], ["mujhe mail mat karo"], ["no more mails pls"], ["Please do not e mail me"],
];
it("probe", async () => {
  for (const [text] of cases) {
    const r = await evaluateEntry({ id: "x", cat: "x", text, expect: { state: "?" } }, false);
    const rr = rulesRead(text, T);
    console.log(`${r.got.padEnd(40)} | opt=${rr.optOut} acc=${rr.accept} dec=${rr.decline} fee=${rr.fee?.amount ?? "-"}/${rr.fee?.firm} conf=${rr.confidence} oos=${rr.outOfScope.map(o=>o.type)} | ${text}`);
  }
});
