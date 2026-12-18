# Teach-back

Read by `/debrief` when the person asks to explain the change back. The page teaches the change;
this checks it was learned. The person explains the change in their own words, and you check that
account against the evidence and push on what it gets wrong or leaves out.

Test understanding of **behaviour, decisions and risk**, never syntax: the person may decide the
architecture without having written the code. Don't ask for a file name, a function name or a line.

## Steps

1. **Who goes first.** If the person hasn't seen the run (an unattended run, or one finished days
   ago), offer the page first, since there is nothing yet to explain back. If `DEBRIEF.html` already
   exists, point to it rather than regenerating it. If they take the offer and there is no page,
   run the page steps, then come back here. Otherwise go straight on.

2. **Build the answer key, privately.** Read the full evidence, not just the lines the page shows:
   `git diff <base>..HEAD` itself, every commit body, and the whole of `DISCUSSION.md`, `PLAN.md`,
   `ACCEPTANCE_TESTS.md`, `TEST_AUDIT.md` and `VERIFICATION.md` where they exist. Sort what matters
   into four areas:
   - **Behaviour** — what a user, editor or caller now sees differently, and the edge cases: empty,
     missing, failing, the second time, the other path into the same code.
   - **Decisions** — each choice taken and the alternative it beat, from the Decision Logs and the
     plan.
   - **Gaps** — what the tests don't cover: weak tests and holes from `TEST_AUDIT.md`, unresolved or
     accepted-gap criteria, uncovered changes and hand checks from `VERIFICATION.md` and `PLAN.md`,
     and any commit after the range verification covered.
   - **Non-changes** — what someone could assume changed but didn't: the plan's out-of-scope, the
     scope `DISCUSSION.md` dropped, a path the change deliberately leaves alone.

   An absent artifact leaves its area thinner and is said to be absent; never fill it from memory.
   Never show the key: a question that carries the answer turns this into recitation.

3. **Ask for the explanation.** One open prompt: explain what the change does and why, as you would
   to the reviewer. No hints, no list of areas to cover.

4. **Check it.** Mark each claim in the account **right**, **wrong** (with the commit or artifact
   line that says otherwise) or **unsupported** (the evidence neither confirms nor refutes it — say
   so, and don't rule on it). Then name which areas the account didn't reach.

5. **Push, one question at a time.** Start with the gap that would hurt most if misunderstood in
   production, and wait for each answer before the next. Each question has to reach past the page's
   short version, or it only tests what was just read. When an answer is wrong, show the evidence
   and move on, rather than asking the same thing again. When the person asks for the answer, give
   it the same way, with its evidence, and count that area as not yet theirs at the close. Stop when every area has been covered or
   the person says stop.

6. **Close in a few lines.** What they have solid, what's still shaky, and any **mismatch**: where
   what they meant the change to do differs from what was built. A mismatch is not a
   misunderstanding to correct but a possible defect. Name it, with the evidence, and act on
   nothing. At the `/dev-flow` REVIEW gate it is a change to ask for there, and finishing the
   teach-back is not approval: end by saying the gate is still open, to approve or to say what to
   change. Past the gate (a PR open or merged), suggest a follow-up for the person to decide on;
   never open a ticket or a PR.

## Guards
- **Conversation only.** Teach-back itself writes no file. Only the page steps, when the person
  asks for the page, write `DEBRIEF.html`.
- **Grounded.** A correction cites the commit, diff hunk or artifact line it rests on. Without a
  citation it isn't a correction.
