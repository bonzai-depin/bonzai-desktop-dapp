# Company standards: the test for each

[Team outcomes](TEAM_OUTCOMES.md#company-context-approvals-schedules-and-sources) sets eight standards for every company team and says each has a test anyone can run. This page names that test, standard by standard, says how to run it, and marks what it does not cover.

Last run: 2026-12-11, on an extract of commit `88f24ab9`. 8 unit files, 107 tests, all pass; 7 screen files, 29 tests, all pass. No standard is without a test. Four things are marked, under "Marked" below.

## Running them

The unit tests need nothing running:

```bash
node --test test/company-register.test.mjs test/context-selection.test.mjs test/approval-card.test.mjs test/approval-arguments.test.mjs test/company-team-schedule.test.mjs test/citations.test.mjs test/work-found.test.mjs test/agent-connector.test.mjs
```

The screen tests need the renderer served, on a port of your own, and its address in `BONZAI_UI_URL`:

```bash
npx vite --config vite.renderer.config.ts --port 5199 --strictPort
```

```bash
BONZAI_UI_URL="http://[::1]:5199" node --test test/company-register.browser.test.mjs test/context-sent.browser.test.mjs test/approval-card.browser.test.mjs test/team-schedule.browser.test.mjs test/sources.browser.test.mjs test/work-found.browser.test.mjs test/agent-connector.browser.test.mjs
```

A screen test refuses a server that reloaded a source after it started. While sources are being saved in the checkout, serve a frozen copy instead (`git archive HEAD | tar -x -C <folder>`).

## The tests

Each row gives the test whose title is the standard's "Delivered when", then the tests that prove the rest of the standard.

| # | Standard | Delivered when | Proved by | On screen |
| --- | --- | --- | --- | --- |
| 1 | Company context | A customer's address changed in one team's record appears, with its source and date, in every other team's next prompt and screen. | `company-register.test.mjs`: "a customer's address changed in one team reaches every other team, cited, and a disagreement waits for the owner" (a database that took every migration); "no team prompt says that a newer record supersedes an older one; every prompt carries the register" | `company-register.browser.test.mjs`: "the register shows every fact with its source and date, and a disagreement waits for the owner’s choice"; "each record a value comes from opens where it lives, in its own team" |
| 2 | Conflicts go to the owner | Two disagreeing records produce one question in the owner's brief, and no proposal uses either value. | `company-register.test.mjs`: the first test above; "an action that carries a disputed value is recognised however the value is written"; "a disagreement stays with its records through a rename or a save, and an agent's write never settles it" | `company-register.browser.test.mjs`: "two records that disagree make one question in the brief, answered there for every team"; "a step held by the register says why in the owner’s language" |
| 3 | Only what changes the answer | Context per call shrinks and success on the team's test sentences does not fall; the owner can see what was sent. | `context-selection.test.mjs`: "on the team's tasks, each call sends a tenth of what it sent, and every record a task needs is still sent" (measured: 21,757 characters per call before, 3,058 after; 10 of 14 tasks were sent every record they need before, 14 of 14 after); "the list of what a call sent names every part of it by its source, and the parts add up to the request" | `context-sent.browser.test.mjs`: "a draft says in one line what its request carried, and opens every part of it by its source" |
| 4 | Approval cards | A test renders every action of every action source with its effect sentence in all seven languages and its arguments. | `approval-card.test.mjs`: "every action a team can request shows its effect in each of the seven languages, with its arguments" (239 action types, counted from their executors); "paying, sending, publishing and cancelling are allowed once each time, and only work that stays here and can be changed is allowed for a task". `approval-arguments.test.mjs`: "every argument a team can write has a label in each of the seven languages" | `approval-card.browser.test.mjs`: "each waiting action shows its effect, its arguments, and only the choices it allows" |
| 5 | Schedule | Every schedule and heartbeat of the team appears, its next run computed by code and its last outcome read from records. | `company-team-schedule.test.mjs`: "every schedule and heartbeat of a team appears, its next run computed and its last run read from records"; "a run's ending is read from what it left, never guessed"; "a paused lane's timer passes, and the owner's run now still runs it" | `team-schedule.browser.test.mjs`: "every schedule and heartbeat lane shows what runs, its next run in local time and how its last run ended" |
| 6 | Sources on every answer | A test over a team's answers finds, for each claim, a citation or a "no source" mark. | `citations.test.mjs`: "every claim of a team's answers carries a citation or says it has no source"; "the numbers a model cites are the numbers it was given"; "an exception a cited source holds is stated with the answer" | `sources.browser.test.mjs`: "an answer cites each claim by number or says it has none, and lists its sources dated and openable" |
| 7 | Work found from day one | The team proposes the work found in the owner's mail and calendar, each item with its source, and acts on none of it. (The standard states no "Delivered when".) | `work-found.test.mjs`: "the team proposes the work found in its own mail and calendar, each with its source, and does none of it"; "reading proposes and changes nothing it was given"; "the team only reads: the view hands work over on the owner's click, and the migration only adds a table" | `work-found.browser.test.mjs`: "each piece of work found shows what it is, who it is from and where it was found, and the team does none of it" |
| 8 | Agents elsewhere | Company context is never sent to an outside assistant; the connector on this device is off by default, honours each team's privacy rule and lists what it served. (No "Delivered when" either.) | `agent-connector.test.mjs`: "an agent on this device reads only what each team's privacy rule allows, with the owner's token, and every call is listed"; "the connector listens on this device only and opens no connection of its own"; "the switch is the owner's, off on a new device, and the token is kept only as a hash" | `agent-connector.browser.test.mjs`: "off until the owner switches it on; then the address and a token shown once; the team says what it keeps and what was served" |

## Marked

1. **Standards 5, 7 and 8 are proved by unit tests no script runs.** `company-team-schedule.test.mjs`, `work-found.test.mjs` and `agent-connector.test.mjs` are in no `npm` script, so `npm run test:company` passes without them. The other five unit files are in `test:company`.
2. **No script runs the seven screen tests.** `test:ui` lists other files. They run by name, as above, or with every `test/*.browser.test.mjs`.
3. **Standards 3 and 6 are proved on written answers, not on a model's.** The tests run the team's fourteen task sentences (`test/fixtures/team-task-corpus.mjs`) through the code that selects context and reads citations, with answers written in the test: one that cites, one that cites a number it was never given, one with no source. For standard 3, "success" is counted as every record a task needs being sent. Whether a given local model cites as asked is not measured here.
4. **Standard 7 reads mail and calendar from files.** The tests give the reader messages and an `.ics` file. No test runs against a connected mailbox or calendar; that run is the maintenance entry's missing item 5 in [Team outcomes](TEAM_OUTCOMES.md#maintenance-hvac_gmao-template-hvac_residential).
