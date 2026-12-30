# Change Advisory Board

A change management board for a small clinic group: change requests with a transparent risk score, conflict checks against other work, blackout periods and clinic hours, role-based CAB approvals with separation of duties, post-implementation reviews, and the change metrics an auditor asks for. Upcoming work is shown as a station departure board.

**Live demo:** https://afthab-change-board.vercel.app

Cedarline Health is a fictional outpatient group with 9 clinics and 162 staff. Every person, system and change in the demo is made up, and the data never leaves your browser.

![Departure board: upcoming changes with their window, systems, type, risk, sites and status, three of them blocked by a conflict](docs/screenshots/departures.png)

## The problem

Most outages in a small IT team are self-inflicted: a firewall update on the night the billing team closes the month, two people working on Microsoft 365 in the same hour, an EHR update nobody told the clinics about. The usual fix is a Change Advisory Board, and the usual CAB is a spreadsheet and a weekly meeting where nobody can say why one change is "high risk" and another is not.

An auditor then asks three questions: were changes approved before they went in, by someone other than the person doing the work; were they tested and could they be backed out; and what happened when one failed. Answering from a spreadsheet takes days.

This board makes the rules explicit and checks them as you type. Every score shows its working, every conflict says what it clashes with and why, and the evidence for SOC 2 CC8.1, ISO 27001 A.8.32 and HIPAA 164.308(a)(8) falls out of the same records the team works from.

## What it does

- **Departure board.** Every planned change in window order, with split-flap times, the systems it touches, type, risk, sites and a one-line status: blocked (and by what), awaiting CAB with signatures counted, scheduled, in progress. Below it: the last ten days of finished work, open reviews, and blackouts coming up.
- **Change requests** of three types:
  - **Standard**: picked from a catalogue of ten pre-approved templates (monthly workstation updates, a printer swap at one site, VoIP handset firmware, adding an approved address to a firewall allow-list). The board checks each use against its template's limits (length, sites, opening hours, risk) and refuses it as standard if it breaks one.
  - **Normal**: needs the CAB, and 3 business days of notice (5 when high risk). Later submissions are flagged as late.
  - **Emergency**: tied to an incident number, approved by the Emergency CAB (by phone, recorded afterwards), and always followed by a review within 5 business days.
- **Risk scoring** from nine questions with visible weights (41 points at most): sites affected, EHR or lab downtime, whether staff will notice (worked out from the window, the systems and each clinic's hours), complexity, testing, how fast it can be undone, track record, security controls and patient data. Low is under 10, medium 10 to 19, high 20 or more, plus four floor rules (for example, more than an hour of clinical downtime is always high).
- **Approvals by role.** Change manager, a technical reviewer, the owner of each system touched, clinical operations when a clinical system or downtime is involved, the privacy and security officer for security controls or patient data, and the COO for high risk. Nobody can approve work they are implementing, the COO signs as delegate when the IT manager is doing the work, and every change needs at least two different people. Switch **Acting as** in the header to sign as someone else.
- **Conflict detection**, each one explained in plain English:
  - another change on the **same system** in an overlapping window (blocker);
  - a change on a **dependent system** (warning that names the chain, for example "EHR interface engine depends on ChartWell EHR");
  - **blackouts** (blocker): month-end billing close, payroll runs, flu-clinic Saturdays and company holidays. A blackout freezes its systems and everything they depend on, so the firewall is frozen during billing close because the clearinghouse link runs through it;
  - **clinic hours** (warning) for systems staff use directly, read on each site's own clock.
- **Calendar**: a fourteen-day timetable with one row per system, hatched where a blackout covers it, and a month view with every window and blackout.
- **Outcomes and reviews.** Record a change as successful, done with issues or failed, and whether it was rolled back. Failed, rolled-back, emergency and high-risk changes need a post-implementation review within 5 business days, counted on the Eastern calendar and skipping holidays.
- **Metrics**: success rate, failed change rate, emergency change rate, mean and median lead time, review timeliness, changes per system, a monthly trend, and a control mapping table with the evidence counted for the chosen period.
- **Policy page** that writes out every rule, weight, threshold, template, blackout and opening hour from the same constants the code uses, with a clickable dependency map.
- **Exports**: the register as CSV (with spreadsheet formula injection guarded), each change and the evidence pack as JSON, and print styles for a change record and the metrics page.

### Nine months of history

The seed builds 139 changes: 122 from April to December 2026 and 17 still to come, with a fixed demo clock of Wednesday 30 December 2026, 09:30 Eastern. Routine work is generated only into windows the board itself would accept, so the history has no conflicts it should not have. On top of that sit the stories a real team would have:

- a Wi-Fi RADIUS change that failed and was rolled back, then retried two weeks later;
- an EHR interface engine upgrade that failed on the night, and the retry a month later;
- a standard DNS change that deleted an MX record and bounced inbound mail overnight;
- six emergency changes after incidents, one of them in a payroll blackout during clinic hours, one with a review that came in late and one due today;
- a Wi-Fi band change rejected by clinical operations, and a print server migration cancelled.

The upcoming fortnight has something to look at in every state: a backup change in progress, a VPN certificate change blocked by month-end close, two Microsoft 365 changes blocking each other, a Wi-Fi upgrade booked on a flu-clinic Saturday, a payroll change inside the payroll run, and the quarterly EHR update waiting on three more signatures.

![A change blocked by another change on the same system, with its approvals by role](docs/screenshots/change.png)

## How it works

```mermaid
flowchart LR
  S[Fixed seed and<br/>demo clock] ==> G[Seed builder<br/>stories + routine work]
  O[Org model<br/>sites, hours, people,<br/>systems, dependencies] ==> G
  C[Business calendar<br/>holidays, paydays,<br/>month ends] ==> B[Blackouts]
  G ==> DB[(IndexedDB<br/>changes, settings)]
  DB ==> A[Assessment<br/>risk score, conflicts,<br/>approvals, lead time]
  B ==> A
  O ==> A
  A ==> UI[Board, register,<br/>change page, calendar]
  UI ==> W[Workflow<br/>submit, approve, reject,<br/>reschedule, start,<br/>complete, review]
  W ==> DB
  DB ==> M[Metrics and<br/>control evidence]
```

Everything that decides something lives in `src/domain/` as plain TypeScript with no React or storage code: time zones, the business calendar, blackouts, risk, conflicts, approvals, the workflow state machine, reviews, metrics and audit evidence. Each workflow step takes a change and a context (all changes, blackouts, the clock and who is acting) and returns either the updated change with a history entry or a reason it was refused. The React views call those functions and save the result to IndexedDB.

All times are stored as UTC instants and shown in Eastern time. Wall-clock times are converted with the browser's time zone database, so a window across the March or November clock change is the right length, an ambiguous 01:30 resolves to the first occurrence, and opening hours are read on each site's own clock.

### Project layout

```
src/domain/      time zones, business calendar, blackouts, org model, risk, conflicts, policy and
                 approvals, workflow, reviews, metrics, audit evidence, CSV, and the seed
src/state/       Dexie (IndexedDB) storage and the React store
src/views/       board, register, change page, change form, calendar, metrics, policy
src/components/  shell, split-flap tiles, marks, conflict list, form fields
e2e/             Playwright smoke tests and the screenshot script
```

![Calendar: a fourteen-day timetable by system with blackouts hatched, above the month view](docs/screenshots/calendar.png)

## Framework mapping

| Feature                                                                                | HIPAA (45 CFR)                                                                     | SOC 2 (2017 TSC)                                          | ISO/IEC 27001:2022 Annex A                                             | NIST CSF 2.0                                |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------- |
| Change requests with backout plan, test evidence and a window, approved before work    | 164.308(a)(8) Evaluation; 164.308(a)(1)(ii)(B) Risk management                     | CC8.1 Authorises, designs, tests, approves and implements | A.8.32 Change management                                               | PR.PS-01 Configuration management; ID.RA-07 |
| Transparent risk score with floor rules                                                | 164.308(a)(1)(ii)(B) Risk management                                               | CC3.4 Identifies and assesses changes; CC8.1              | A.8.32; A.5.8 Information security in project management               | ID.RA-07 Changes assessed for risk          |
| Role-based approvals, separation of duties, two distinct approvers                     | 164.308(a)(2) Assigned security responsibility; 164.308(a)(3)(ii)(A) Authorization | CC8.1; CC5.1 Control activities (segregation of duties)   | A.5.3 Segregation of duties; A.8.32                                    | GV.RR-02 Roles and responsibilities         |
| Conflict detection: same system, dependencies, blackouts, clinic hours                 | 164.308(a)(7)(ii)(E) Applications and data criticality analysis                    | A1.2 Availability; CC8.1                                  | A.8.32; A.5.30 ICT readiness for business continuity                   | PR.IR-03 Resilience; ID.AM-08               |
| Standard change catalogue with enforced limits                                         | 164.316(b)(1) Policies and procedures                                              | CC8.1                                                     | A.5.37 Documented operating procedures; A.8.9 Configuration management | PR.PS-01                                    |
| Emergency changes tied to incidents, ECAB approval and a review within 5 business days | 164.308(a)(6)(ii) Security incident procedures                                     | CC7.4 Responds to incidents; CC8.1                        | A.5.26 Response to incidents; A.8.32                                   | RS.MA-01; RC.RP-01                          |
| Post-implementation reviews, failed and emergency change rates, lead time              | 164.308(a)(8) Evaluation; 164.316(b)(1) Documentation                              | CC4.1 Monitoring activities; CC8.1                        | A.5.27 Learning from incidents; A.8.32                                 | ID.IM-01 Improvements from evaluations      |
| History log on every change, CSV and JSON evidence exports, printed change record      | 164.316(b)(1) Documentation; 164.312(b) Audit controls                             | CC8.1; CC2.1 Information quality                          | A.5.33 Protection of records; A.8.15 Logging                           | GV.OV-02; ID.IM-01                          |

The metrics page carries the same mapping with the evidence counted for the chosen period, for example "114 of 114 standard and normal changes approved before work started; 0 approved by their own implementer". The mapping is a practical reading of which control each feature gives evidence for. It is not legal advice and does not make an organisation compliant on its own.

![Metrics: success, failed, emergency, lead time and review KPIs, the monthly outcome chart and the rate trend](docs/screenshots/metrics.png)

## Run it locally

Requires Node 22 and pnpm.

```sh
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install
pnpm dev          # http://localhost:5403
```

Other scripts:

| Script             | What it does                                                                       |
| ------------------ | ---------------------------------------------------------------------------------- |
| `pnpm build`       | Typecheck and build the static site into `dist/`                                   |
| `pnpm preview`     | Serve the build on port 5403 with the same security headers as production          |
| `pnpm lint`        | ESLint and Prettier check                                                          |
| `pnpm typecheck`   | TypeScript in strict mode, no emit                                                 |
| `pnpm test`        | Unit tests (Vitest)                                                                |
| `pnpm test:e2e`    | Builds, serves and runs the Playwright smoke tests in your installed Google Chrome |
| `pnpm screenshots` | Regenerates the README screenshots                                                 |

No environment variables, keys or accounts are needed. **Reset demo data** in the header puts the seeded calendar back.

## Tests

- **156 unit tests** in `src/domain/` cover:
  - time zones: Eastern wall-clock conversion either side of both clock changes, the skipped and repeated hours, every hour of a clock-change day, windows across midnight, and EST or EDT in the right place;
  - the business calendar: observed holidays when the day falls on a weekend (including New Year's Day observed in the previous year), Thanksgiving and MLK Day rules, business-day arithmetic across holidays, month ends and paydays, and every blackout's start and end;
  - risk: each question's weights, the derived answers for reach and staff impact, the band edges at 10 and 20 points, and every floor rule;
  - conflicts: same-system overlaps with half-open windows (back-to-back is fine), dependency chains in both directions with the shortest path named, blackouts that freeze upstream systems, emergencies getting warnings instead of blockers, opening hours per site with Saturday clinics and holidays, and ordering;
  - policy: required approvals for every type and combination of systems, delegation when the IT manager or a system owner is doing the work, the second-reviewer rule when one person holds every role, two distinct approvers, standard change limits, lead time and late submissions, and form validation;
  - the workflow: submit, approve, reject (a note is required), reschedule (approvals cleared), start, complete (notes required unless clean, rolled back cannot be successful) and review, each refusing the steps that should not be allowed;
  - reviews due in 5 business days, over Christmas and New Year, for weekend work, and up to the end of the due date in Eastern time, and every review state;
  - metrics and audit evidence: rates, lead time, months by Eastern date, review timeliness, approvals given after work started, self-approval;
  - the seed: deterministic output, volume and months, no blockers in past routine work, no self-approval, every failure reviewed, nothing recorded after the demo clock, and no dashes that break the copy rules.
- **21 Playwright smoke tests** run against the production build served with the production Content Security Policy. They cover the board and Start here panel, the blocked filter, search, type and outcome filters and CSV export, the full approval flow with separation of duties and reset, a new change scored and conflict-checked as it is typed then moved out of a blackout, a failed change with its review, calendar navigation, metrics with period switching and JSON export, the policy page, the printed change record, not-found pages, the skip link and focus ring, no sideways scrolling at 375px on eight pages, the response headers, and a check that the built HTML has no inline scripts or styles. Any console error or CSP violation fails the test.
- CI (`.github/workflows/ci.yml`) runs install, lint, typecheck, unit tests, build and the smoke tests on every push.

## Security notes

- **No server, no data leaves the browser.** Changes are built in the browser from a seed and stored in this browser's IndexedDB. There is no analytics, tracking or third-party request.
- **Strict headers** (see `vercel.json`, also applied by `pnpm preview`):
  - `Content-Security-Policy` with `default-src 'self'`, `script-src 'self'` and `style-src 'self'` (no `unsafe-inline`, no `unsafe-eval`), `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`.
  - `Strict-Transport-Security` (two years, preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`.
  - `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy` set to `same-origin`.
  - `Permissions-Policy` disabling camera, microphone, geolocation, payment, USB, serial and Bluetooth.
- **No inline scripts or style attributes.** Charts, the timetable and the dependency map are SVG drawn with attributes and class names, so the strict `style-src` holds.
- **Text is always text.** Titles, notes and reviews are rendered by React as text, never as HTML.
- **CSV exports guard against formula injection**: cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed so spreadsheet apps treat them as text.
- **Only reserved names.** The company, people, vendors and incidents are invented, and every domain ends in `.example`.
- **Fonts are self-hosted** (Instrument Sans and IBM Plex Mono via Fontsource). No font CDN.
- **Honest limits.** This is a single-user demo with no sign-in. "Acting as" is a picker, so who approved a change is chosen rather than proven, and anyone with the browser can reset the data. A real CAB would sign approvals with each person's own identity, keep the history somewhere the approvers cannot edit, and pull the system list and dependencies from a CMDB instead of a file.

## Built by

Built by [Syed Afthab](https://afthab-in.github.io/).

MIT licensed. See [LICENSE](LICENSE).
