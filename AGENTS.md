# Rules for anyone changing this repo, person or agent

Read this before you change anything. `README.md` says how the app is built. This file says what you may not change on your own.

## Rules that change only on the owner's word

These are promises made to the people who use the app, or decisions the owner made on purpose. Do not change one because a feature needs it. Stop, say which rule is in the way, and ask.

1. **What leaves the phone.** The plan, the checklist, the food log and the chat stay on the phone unless a screen the person agreed to says otherwise. A new request to a server, or a new field in one, is a rule change.
2. **The keys.** The app swaps the keys from a plan link for private keys before it sends anything else, and never sends a link key again once it holds the private one (`claimKeys`, `takeLinkKey` in `index.html`).
3. **Contract versions.** The payload version, the two consent versions and the welcome version are pinned in `rules.test.js`. Changing one locks out, or re-asks, every installed app. The installed iPhone app updates later than the web app, so a server and an older app must keep working together.
4. **How a day is counted.** What counts as eaten, what ticks a meal, what earns points and what keeps a streak. A change here changes what people see about their own day.
5. **The safety notice.** A crisis reply shows the fixed line and nothing else. Text that was streamed before it is removed.
6. **Dates** are local `YYYY-MM-DD` from `BeastCore.todayLocal()`, never `toISOString()`.
7. **One contract.** Log keys, metric names, kinds and prefixes are written once, in `beast-core.js`. Do not write one inline in `index.html`.
8. **Wording a person reads** is the owner's. Mark new lines as DRAFT and say so. Every number carries its unit.
9. **No secrets** in this repo. It is public.

## How a rule is changed

- Say so in the pull request description, in a line that starts with `Rule change:`. Say what changed and who approved it.
- `tools/rule-check.mjs` runs on every pull request, with the tests. It fails when a protected file changes, or when a test whose name starts with `rule:` is removed or renamed, and that line is missing.
- If a `rule:` test fails, the code is wrong, not the test. Do not edit a `rule:` test to make a change pass.
- Do not delete a rule from this file in the same change that breaks it.

## Before you finish

- Run `node --test`. All tests must pass.
- Add an entry to `CHANGELOG.md`.
- A change to `beast-core.js` that the trainer dashboard depends on needs a version bump in `beast-core.js`, `index.html` and the dashboard together. Say so; do not bump one alone.
