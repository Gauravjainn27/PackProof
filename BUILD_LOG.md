# PackProof · Track 03 build log

## The decision a reviewer needs to make

For P2 Rosemary Hair Growth Oil, a perfectly readable ₹499 is still wrong. The product master says ₹449. A reviewer needs the exact line, the expected price and a way to stop the wrong revision reaching a printer. A designer needs the rejection reason beside the next upload. The vendor needs to know which file actually received all five approvals.

PackProof is designed around that handoff. A clean automatic check leaves the artwork waiting for people. The rules are the supplied challenge sheet, with synthetic products and accounts. The tool makes no legal certification.

## How information moves

```mermaid
flowchart TD
 A[Signed-in designer] --> B[Next.js route handlers]
 B --> C[Supabase Auth and team profile]
 B --> D[Private Storage and version record]
 D --> E{Matching extraction available?}
 E -->|No| F[Gemini reads image without master]
 F --> G[Schema validation and stored observations]
 E -->|Yes| G
 G --> H[17 TypeScript checks and pixel measurements]
 I[Selected product master] --> H
 H --> J[Report with evidence and CSV export]
 J --> K[Submit pinned report to review]
 K --> L{Current reviewer decision}
 L -->|Reject with reason| M[Closed revision kept in history]
 M -->|Revised image| D
 L -->|Approve steps 1 to 4| K2[Advance one step]
 K2 --> L
 L -->|Step 5 and release checks| N[One printable version]
 K --> O[PostgreSQL history and audit verification]
 L --> O
```

## Decisions and trade-offs

- **Separate reading from judgment.** A single prompt could return a quick verdict, but showing the expected master text to the reader risks silently correcting a misspelling. Gemini transcribes occurrences and locations without the master. Runtime validation constrains the response shape. The server checks the linked product, text, numbers, units, ordered ingredients and claims. An uncertain match needs attention. A plausible transcription can still be wrong.
- **Absence requires evidence.** A reader failing to locate small print is weak evidence of absence. A designer can confirm a missing field after checking both panels. Unreadable text stays unresolved. A genuinely absent field has a search scope instead of a made-up rectangle.
- **Measure printed ink.** A model box includes padding. Rule 2.1 uses connected components in image crops and a half-pixel uncertainty band. For repeated quantity text, use the largest readable declaration while checking the values across panels. Review ambiguous measurements. This is a relative raster check, sensitive to crop quality and contrast.
- **Reuse only the reading.** An identical upload to the same artwork is a duplicate. Another draft can use the stored model observation when the file hash, provider, model and prompt, schema and preprocessing versions agree. A concurrent read has a lease. Rules run separately. A previous inspection stays attached to the report submitted for review.
- **Keep release authority in the database.** The server obtains the user from Supabase Auth and the role from the linked profile. PostgreSQL applies the expected report, step, role and uploader checks under lock. A rejection closes that version and requires a reason. A revision starts at Design lead. An older printable file remains active until its replacement clears the chain. Only one printable version is allowed per artwork.
- **Explain what verification proves.** The application cannot edit or delete decisions through its normal permissions. Verification replays the per-artwork hash chain, checks the head and compares the approval records against the logged decisions. A privileged database owner able to rewrite both records and hashes remains a trust boundary. An external signed checkpoint would strengthen that guarantee.

## What the supplied files demonstrated

The reference `output/check_results.csv` is produced by running the deterministic checks on original image pixels and separately reviewed visual transcriptions in `tests/fixtures/observations`. These inputs are labelled `VISUAL_TRANSCRIPTION` and linked by file digest. They are **offline test inputs**. The upload route uses Gemini or a cached model result. This exercise checks the validators independently of provider accuracy. The expected outcomes are an interpretation of the rule sheet, without an official answer key.

| Artwork | Reference observation |
| --- | --- |
| A01, A08, A12 | No automated findings |
| A02 → A02_v2 | ₹499 versus ₹449 on v1. Corrected v2 is checked separately and excluded from the numbered CSV |
| A03, A06 | Quantity missing on A03. Batch and expiry missing on A06 |
| A04 | Medical and absolute promises each have one finding with related rule references |
| A05, A07 | Missing Ascorbyl Glucoside versus three distinct spelling locations on A07 |
| A09 | Both panels say 200 g. P2 calls for 200 ml. One unit finding with both locations |
| A10 | Missing manufacturer details, licence and customer care |
| A11 | MRP measured at 4 px against 10 px on the ingredient reference crop. The tax phrase is also absent |

The baseline has 19 data rows across 12 IDs, including three NONE rows. `node --import tsx scripts/check-pack.ts` checks all 13 images. `npm run validate:csv` checks formatting and coverage. Neither command calls Gemini. `scripts/check-saved.ts` compares actual stored inspections when available. Differences need visual review.

## What happened in the sandbox on 21 December 2026

The Windows app ran on localhost with hosted Supabase Auth, Storage and PostgreSQL. These observations cover selected live reads and the review workflow. The numbered CSV above remains a separate offline regression run.

| Example | What the reviewer saw | What the saved data showed |
| --- | --- | --- |
| A02, Rosemary Hair Growth Oil | The back panel showed ₹499 against a ₹449 master. The Design lead accepted the layout. Brand returned v1 with a Rule 1.3 correction. | A fresh model read produced the price. The app required a rejection reason and retained both decisions on v1. |
| A02_v2, same artwork | The price fell by ₹50 and the finding count went from one to zero. The first approval had to be repeated. | The corrected image had already been processed in another draft. The cache supplied the transcription and the inspector ran all 17 checks again. Five distinct reviewers approved v2 in order. Only v2 became printable. The verifier checked 16 events across both versions. |
| A04, shampoo | Selecting the guarantee finding highlighted the line on the front panel. | The fresh extraction led to two CSV rows. The cure and guarantee claims each violated the approved claims rule (3.1) and a separate wording rule (3.2 or 3.3). Grouping by claim gives the designer two edits to make. |
| A11, Red Vine Face Serum | The ₹649 price matched the master, but the digits measured 4 px against 10 px for the ingredient reference. | Rule 2.1 failed on the original pixels. The first report kept Rule 1.4 open for a human check because the reader could not find the tax phrase. The original has no such phrase beside the price. |

Two checks mattered during the handoff. Regulatory could see the corrected artwork while Brand was still reviewing it, but the approval button was unavailable. The rejected version retained its original finding and comment after release of v2. A reviewer can inspect both states in Version history and use Verify history to compare the decisions with the audit log.

## Corrections and failure cases

- The Windows A07 trial hit a 503 and then a 90 s timeout on Gemini 3.8 Flash. The first Flash-Lite call failed without a usable HTTP status. The next Gemini 3.5 Flash-Lite read took 7.313 s and reported 1,525 input and 2,132 output tokens. That is one successful call. All three deliberate misspellings were present in its console output.
- The same run returned a standalone PILGRIM logo as a product name and dropped “MRP” from the price. Replaying these text changes on the reference boxes exposed two extra failures. The prompt now requests the printed prefixes and excludes logos. For this pack family a standalone brand mark is ignored only beside a separate multiword name on the same panel. Other names remain subject to comparison.
- When the reader returns just a price, batch identifier or expiry date, the designer can check the adjacent prefix on the original. Eligible checks are restricted by the server, recorded in the inspection report and shown to the approvers. An unchecked prefix requires review. The amount must still match. Raw model output stays unchanged. The prompt and inspection versions were incremented. The original A07 timing predates these changes.

- The first Windows run passed 133 of 134 tests. A 6 px SVG price tag yielded no measurable height on that machine. The test had assumed a specific system font. Fixed bitmap glyphs make the input reproducible, and the A01 and A11 checks still use the original artwork. The Windows rerun at commit 82ca216 passed all 134 tests and the Next.js build.

- An early AI suggestion treated A09 as a disagreement between panels. Reading both labels showed the same wrong unit. The comparison must use the master even when both panels agree.
- A proposed fixed 1.15 size multiplier would flag the clean A01 MRP at approximately 11 px against 10 px. The sheet requires at least the reference size. The current measurement separates uncertainty from a definite failure.
- On A11, filtering at 85% of the upper glyph-height estimate left too little ink evidence. The current 80% component filter retains small digits. This filter selects samples for measurement. It does not relax the compliance threshold.
- An empty MRP crop could imply a spurious tax-placement finding. Placement now needs a usable reference. A missing phrase is checked separately.
- Further cases covered by the workflow include stale tabs, repeated decisions, blank rejection reasons, a mid-review revision and two competing attempts to release a file.

## Verification boundaries and AI assistance

On 21 December 2026, the AI-assisted Supabase setup combined the six scripts and seed into one hosted migration. The live check matched all eight products against the CSV, including ingredient order and prices in paise. The artwork bucket was private with a 10 MiB limit. Direct browser access to the ten application tables and timing view was denied. The server checks the authenticated identity and role before using an elevated key.

The Supabase security advisor flagged nine functions with a session-dependent search path. A follow-up migration pinned their lookup paths. Migration 001 includes the same settings for fresh installs. All 15 application functions had restricted execution grants. A temporary two-event audit chain verified under Asia/Kolkata, and the trigger blocked an update and a deletion. The test transaction rolled back its sample rows. These checks covered database permissions and integrity. The sandbox run above separately exercised account sign-in, image transfer and model extraction.

The local reference build exercised the workflow with test accounts, a local PostgreSQL database and stand-ins for hosted services. The reference suite tests the rule engine, permissions and database transitions. In a clean Linux workspace with Node 24, the AI-assisted release check ran a lockfile install, type checking, 134 tests across 14 files and the production Webpack build successfully. Against that local production server, the login page returned 200, both page redirects returned 307 and both protected API checks returned 401 with private, no-store caching. The offline run reproduced the numbered CSV byte for byte. Local passes do not establish live Gemini accuracy, hosted sign-in or public availability. The reproducible hosted checks are in `ACCEPTANCE.md`.

The first commit consolidates the earlier AI-assisted working files. Earlier layers were distributed as downloads without a shared Git history. Subsequent commits document changes actually made during packaging and verification. The first 131 tests preceded the integration pass. Two tests reproduced a substring bug where “noninclusive of all taxes” was accepted. Word boundaries fixed it. A further test exercises account generation, recovery after partial setup and rejection of unrelated accounts using a test client.

In a local Chromium rehearsal, an automated driver used six separate test sessions to open A02, export its report, try an empty rejection, record a price correction, create v2 and complete all five approvals. History verification and a reload succeeded. The local service doubles provided transcription data and simulated hosted Auth and Storage. A separate local PostgreSQL race admitted one of eight concurrent approvals at the same step.

Claude helped draft the initial core and planning. ChatGPT/Codex helped implement and review application code, SQL, tests, release scripts and documentation. Gemini is the runtime reader. AI-generated proposals were checked against the rule sheet, artwork pixels and executable tests. Reviewers can trace the main decisions in `src/domain/compliance/inspect.ts` and `migrations/006_review_workflow.sql`.

## Running cost, limitations and next work

The operating target is ₹0 in incremental charges on the permitted free tiers while within quota. A new uncached extraction makes one application-level Gemini request per attempt. A cache hit, report rerun, export or approval adds zero Gemini requests. A cold pass over all 13 files therefore budgets 13 successful attempts plus any retries. Failed attempts may also consume capacity. The first configured model serves uploads. Rate limits or a provider outage require an explicit retry.

For a usage estimate, multiply total input tokens by the chosen model's input rate per million, add billable output tokens including separately reported thinking tokens times the output rate per million, then divide by one million. Use the provider's usage page for actual billing. Free capacity, hosting and storage allowances can change.

The main residual risks are tiny type, incorrect model boxes, ambiguous paraphrases, manual confirmation of absence and reviewers needing to refresh queues. With more time, the first improvement would be a targeted second crop on uncertain text, measured against fresh images with known changes. Next would be notifications and an independently stored audit checkpoint.
