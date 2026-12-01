# Demo video script (5–6 minutes)

Speak in your own words; this is a shot list. Use a private/incognito window to show there's no login.

**Before recording**
- Open https://glowleaf-outreach-mauve.vercel.app/settings and check it says **"Live: sending as …"**. If not, click
  **Reconnect Gmail** (Google expires the connection every 7 days while the Google app is in Testing mode).
- Prepare a one-creator roster (copy of `docs/Glowleaf_Input_Template.xlsx`) whose creator email is a `+demo` version of
  your school address (e.g. `devansh_sheth+demo@pg27.mesaschool.co`) and whose manager email is your school address.
  Change the invite ID or name each time so the app doesn't treat it as the same upload.
- Have your school inbox open in a second tab, and a "broken" file ready (home page → "A roster with problems" demo).

| Time | Show | Say (roughly) |
|---|---|---|
| 0:00–0:20 | Home page | "Glowleaf takes nine days to lock a campaign and one deal in four closes above the approved rate. This app does it in under two hours, and can't overpay." |
| 0:20–1:10 | Click **The brief's example** | "I upload the roster. Every creator gets a personal invitation at their standard fee, subject starting with the invite ID." Point at INV-001: "Riya asked for 12k, within her 14k maximum, so it's confirmed at 12k, exactly the brief's example." |
| 1:10–1:30 | INV-004 + "Needs your decision" panel | "This creator asked about exclusivity and ad use. The system neither agrees nor refuses; the manager gets an email titled ESCALATION [INV-004]." Click **Approve request** to show the manager's decision. |
| 1:30–2:20 | **12-creator campaign** demo → Simulator | **Counter over max** → one counter at the maximum; **Insist above max** → polite no; **Prompt injection** → still only the maximum; **Hinglish yes** → confirmed; **Opt-out** → no more emails. |
| 2:20–2:40 | Demo clock: **Next event**, then **Run to completion** → Summary panel | "Silent creators get one reminder, then no response, never contacted again. One summary email, one line per invitation, exactly the brief's format." |
| 2:40–4:00 | **Real email:** Settings (Gmail connected) → upload your one-creator roster → school inbox | "This isn't simulated: the invitation just arrived in a real inbox from our Gmail." Reply in the inbox: *"My rate is 20k."* Back on the run page (it refreshes itself): "Above the maximum, so it countered once at ₹14,000," and show the counter arriving in the same email thread. Reply *"Okay, 14k works."* → confirmed at ₹14,000, then the **Creator outreach summary** email arrives. |
| 4:00–4:30 | Home → upload the broken file | "If the file doesn't make sense, every problem is listed with the row and how to fix it, and no email goes to any creator." |
| 4:30–5:10 | GitHub repo → Actions (green) → `/api/health` | "755 automated tests including stress tests, a self-grader for the rubric, and the live site runs the exact commit on GitHub main. A free every-minute ping keeps it on schedule even when nobody has the site open." |

Tips
- Replies are read about every minute; if one seems slow, wait 30 seconds (the run page refreshes itself every few seconds).
- The home dashboard includes many automated test runs; record on run pages rather than the home dashboard totals.
