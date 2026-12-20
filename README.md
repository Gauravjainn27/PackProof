# PackProof · artwork review for Track 03

Find label errors, see the evidence and follow a revision through five accountable decisions. All example artwork and product data are synthetic.

## Try the deployed app

Use the private access details supplied in the hiring portal. Start at `/login`. Open an existing artwork to inspect the report, export CSV, compare versions and **Verify history**. For an independent run, sign in as Designer, select **New artwork**, choose P2 and name a new draft. Upload A02, extract and run the checks. Use A02_v2 as a revision on that same artwork. Refresh the page between accounts. Roles come from the authenticated session.

| Where to look | What it demonstrates |
| --- | --- |
| [Build log](BUILD_LOG.md) | Design choices, test provenance, trade-offs and cost |
| [Numbered outputs](output/check_results.csv) | One row per finding or NONE for A01–A12 |
| [Acceptance protocol](ACCEPTANCE.md) | Reproducible live test with expected observations |
| [Checks](src/domain/compliance/inspect.ts) | Rules tied to evidence |
| [Review transaction](migrations/006_review_workflow.sql) | Approval, rejection and audit verification |

## Develop locally

Use Node.js 24, npm and a dedicated Supabase test project. Run from the repository root in PowerShell.

~~~powershell
npm.cmd ci
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm.cmd run seed
~~~

For a **fresh** project only, apply `migrations/001` through `006` in numeric order in the Supabase SQL Editor, using the full .sql filenames. Review and execute `.local/products.sql`. Create six confirmed synthetic email/password test users in Supabase Auth. Fill UUIDs in a private copy of `scripts/link-profiles.sql` and run that copy once. Verify six distinct roles, eight products and a private artwork-files bucket.

Configure the nine settings from `.env.example` in `.env.local`. Use the same Supabase project for all three Supabase settings. The first configured Gemini model must support the extraction schema and images on the project's free quota. Never check in keys, login details or private outputs.

~~~powershell
npm.cmd run config:check
npm.cmd run preflight
node --import tsx scripts/check-pack.ts
npm.cmd run validate:csv
node scripts/release-check.mjs
npm.cmd run dev
~~~

Open http://localhost:3000/login. Stop the dev server before a production build. Run `npm.cmd run build` then `npm.cmd run start`. For hosted verification, run `node scripts/smoke-live.mjs https://YOUR-PRODUCTION-DOMAIN` using the actual HTTPS origin. This is a Node.js application with server routes. Use the Next.js preset and the repository lockfile.

The offline inputs in `tests/fixtures/observations` are visual transcriptions. They support reproducible checks independent of Gemini. Production uploads require a real model call or a compatible cached model result.
