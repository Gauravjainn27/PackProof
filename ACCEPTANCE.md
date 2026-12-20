# PackProof hosted acceptance protocol

These are expected outcomes. Record actual observations separately with the release commit, domain, time in IST, browser, model ID and test artwork code. Use PASS, FAIL or UNTESTED. Leave credentials, cookies, private images and raw provider responses out of evidence.

## 1 · Access and data

1. Run `node scripts/smoke-live.mjs https://YOUR-PRODUCTION-DOMAIN`. Expect five passes. Visit the same origin in a clean browser. A user should see PackProof login without any hosting-provider prompt.
2. Sign in as each of the six synthetic team members. Confirm the workspace role. Use separate browser profiles or sign out before signing in again. Multiple InPrivate windows can share cookies. Verify a signed-out reload of an artwork URL returns to login.
3. Confirm all eight products. In Supabase, Storage → artwork-files must be private. After upload, open the image while logged in. Sign out and retry the app's protected image endpoint without cookies. Expect no image. The protected route is /api/versions/[version UUID]/image. Use the original request URL from the Network panel in a new signed-out window. Keep session data private.

## 2 · Reviewer journey on P2

Pick an unused title such as **Hair oil · release test 01**. Use the supplied PNGs from `tests/fixtures/artworks`. Note the artwork code. Refresh after each handoff.

| # | Action | Expected result |
| --- | --- | --- |
| 01 | Designer → New artwork → P2 Rosemary Hair Growth Oil → Create draft. Choose image → A02 original → Save version | One v1. Reload retains the private image |
| 02 | Try to save that identical file again on this same record, before the review | Duplicate blocked, still one version |
| 03 | Extract with Gemini. Observe the fresh or saved message. Compare the extracted text with the pixels. Run 17 checks | Rule 1.3 reports ₹499 where ₹449 is expected. Select the issue and check the back panel |
| 04 | Export CSV and open in a text editor. Reload | Correct version, actual and expected price, rule and location. Report persists |
| 05 | Designer → Submit for review. Check Designer and then Brand before Design lead acts | Waiting for Design lead. Neither user can approve this step |
| 06 | Design lead → Approve step → Confirm approval. Optional comment “Layout reviewed. Brand to resolve price.” | One approval. Now waiting on Brand manager. Early layout approval does not authorize printing |
| 07 | Brand manager → Reject. Try blank spaces first, then enter “Back-panel MRP reads ₹499. Change it to ₹449 to match P2 and upload a revision.” → Confirm rejection | Blank reason blocked. The second attempt closes v1. Reload preserves the comment. No next approval |
| 08 | Designer → same artwork → Choose revision → A02_v2 → Save version → Extract with Gemini → Run 17 checks | v2 shows ₹449 and no automated issues if read correctly. v1 remains rejected. No inherited approval. Stop to investigate any uncertainty |
| 09 | Submit v2. Design lead opens two tabs on that step, approves in one, then attempts the same action in the older tab | A refresh or conflict replaces the stale action. Only one first-step approval exists |
| 10 | Brand manager, Regulatory and Quality each refresh, inspect and approve in order | After four approvals, Print vendor is next and the file is still unreleased |
| 11 | Print vendor → Approve for print → Confirm print release | v2 alone is Ready to print. Check the actual image and report |
| 12 | Reopen the artwork. Select v1 and v2 in Version history. Verify history | v1 feedback, v2 five decisions, actor roles, timestamps and step durations survive refresh. History verified. Event count depends on actions |

If verification fails, record the first failure and stop release. Do not rewrite history. If a role is missing its next action, check the account, current step, selected revision and refresh before retrying.

## 3 · Fresh file and cache

1. Run `node scripts/rehearsal-image.mjs`. Compare `.local/carton-trial.png` to A01. It is a synthetic copy with the batch row removed. The originals and submission CSV stay untouched.
2. On a separate P1 Red Vine Face Serum draft, upload this image. First use with this configuration should say **Gemini transcription saved**. Record elapsed time and compare extraction to both panels. If already cached, use a genuinely different challenge-derived test image to verify a fresh call. Renaming changes no pixels or bytes.
3. If the reader marks batch as missing, visually inspect both panels before ticking that one field. Run checks. Expect rule 1.5, with no fabricated location. A guessed batch, unreadable result or unrelated issue is a discrepancy. Preserve it. Do not tick a field that is present.
4. Create a second test draft for P1, upload the exact same bytes and extract. Expect **Reused saved extraction** for the same model and versions. Run checks again. This draft gets its own report. Do not label a cache replay as live inference.
5. Optional stress examples, as free quota permits, are P3/A07 for three spelling locations, P1/A11 for tiny MRP and absent tax wording, P2/A09 for one wrong unit on both panels, and clean P1/A01 for false positives. Compare wording and boxes, not just counts.

## 4 · Additional checks within the time budget

- In a separate test draft try an empty file, unsupported type or file over 4 MiB. Confirm no phantom version appears. Do not change production credentials to manufacture a provider outage.
- If enough time remains, submit a second draft of A02 through steps 1–4 with the unresolved finding. Print vendor must be unable to approve it. Reject with a reason. Keep this separate from the recording.
- Older printable artwork should survive a subsequent revision in progress. A new upload withdraws an unfinished review. Test this only on a separate record. The original recording example should remain intact.
- To exercise role enforcement below the UI use the repository's local database tests. Stale-tab rejection and disabled controls alone do not prove server enforcement.
- In a fresh browser test the final recording link, repository access and deployed URL again after the last deployment. Document any untested or failed items in the build log and portal.

## Private run sheet

Copy this table to a local note outside Git. Keep actual timings, links and observations. Do not fill unobserved rows with PASS.

| Test | Result | Observed evidence or issue |
| --- | --- | --- |
| Public origin and login gate | UNTESTED | |
| Six roles, products and private storage | UNTESTED | |
| A02 report, evidence and export | UNTESTED | |
| Duplicate, role and stale-tab checks | UNTESTED | |
| Required rejection reason and retained v1 | UNTESTED | |
| Corrected v2 and five approvals | UNTESTED | |
| History, timing and single release | UNTESTED | |
| Fresh Gemini and independent cache reuse | UNTESTED | |
| Repo, final domain and full video accessible | UNTESTED | |
