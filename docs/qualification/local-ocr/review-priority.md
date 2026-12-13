# When to require a second human review

**Local pilot on 500 fictional scans.** Every reading stays unverified. A visual risk, an incomplete reading or a disagreement adds a mandatory human check. Nobody can approve a value with this tool. The experiment is separate from the desktop installer, production ingestion and any live account.

**Clef 2 has not run.** On 12 December 2026 the Cloudflare API, Playground and Hugging Face model files were inaccessible from the test environment. We prepared 500 blind requests and checked every input against [Cloudflare's published schema](https://github.com/cloudflare/cloudflare-docs/blob/bc813aea25f61510d78263bf2d84b96aa26dc553/src/content/workers-ai-models/clef-2.json). Zero submissions. No inference cost or accuracy estimate for Clef 2 follows from schema validation.

## What the local check found

The [two Sol 6.2 readings](sol-checks.md) had at least one error or omission on 15 distinct pages. Of these, eight affected the Medium run and twelve affected Ultra. A third check must catch even a plausible result on a difficult image. On s035 the first Sol reading and Tesseract Best both produced an incorrect ID. The image alone triggered the colour warning.

| Page selection                      | Pages / 500 | Medium affected pages caught / 8 | Ultra affected pages caught / 12 | Pages with neither run in error |
| ----------------------------------- | ----------: | -------------------------------: | -------------------------------: | ------------------------------: |
| Visual warning                      |          80 |                                7 |                                8 |                              70 |
| Visual warning or different answers |          85 |                                8 |                               12 |                              70 |
| Either of those or an empty field   |         185 |                                8 |                               12 |                             170 |

The last row is the conservative pilot rule. The 100 additional pages intentionally withhold at least one target. A correct abstention still leaves the reviewer to check the source. Of the 315 pages left, none contained a known mistake in this test. All 315 remain unverified. The same images informed the experiment and the rules. A new, independently labelled population is essential before using any miss rate for operational decisions.

The image-only baseline is a fixed OpenCV rule. It flags a short side below 300 pixels, a difference below 64 between the 99.5th and 0.5th brightness percentiles, a grayscale Laplacian variance below 100 or at least 0.02% of pixels with an RGB channel range of 48 or more. This extends the [two-signal image experiment](sol-checks.md#checking-the-image-before-seeing-any-ocr) with different thresholds. It is sensitive to logos and resolution. A large scan with one blurred digit can evade it. Two Sol readings also take extra time and allowance. No second inference is run automatically.

## Run locally

[Regenerate the original 500 PNGs](sol-stress.md#reproduce) first. Use the same `$work/pages` directory. The [offline experiment](../../../tools/ocr-benchmark/review_priority.py) accepts only those exact hashes. The local rule requires NumPy and OpenCV, with no neural weights. All other modes require only Python's standard library.

```sh
tool=tools/ocr-benchmark/review_priority.py
python3 "$tool" local --pages "$work/pages"
python3 "$tool" prepare --pages "$work/pages" --directory "$work/requests"
python3 -m unittest discover -s tools/ocr-benchmark -p test_review_priority.py
```

Set `OCR_REVIEW_PAGES` to include the optional NumPy and OpenCV test. It runs the local command on all 500 PNGs, checks that the image warning catches s035 and verifies the review totals above. The standard-library suite skips this test when the variable is unset.

```sh
OCR_REVIEW_PAGES="$work/pages" python3 -m unittest discover -s tools/ocr-benchmark -p test_review_priority.py
```

Preparation writes one System One input per page for [Clef 2](https://developers.cloudflare.com/ai/models/@cf/cloudflare/clef-2/) and a private comparison manifest. Each input contains only a fictional PNG, a task description and five binary questions about blur, coverage, layout, similar characters and incomplete fields. Keep the manifest separate. No OCR suggestion, page ID, answer key or account information is in the request body. The tool has no network client.

## Evaluate a future authorized trial

An approved evaluator would run the exact prepared requests with `@cf/cloudflare/clef-2` and record each result under the same filename in a new directory. Each record contains `sourceSha256` and `requestSha256` from the corresponding manifest entry, plus `result` with the actual model and answers. The digests bind the measurement to the request but cannot authenticate the service. Retain the original provider receipts separately. A partial set, mismatched digest, different model, invalid probability or missing answer stops evaluation. No missing response clears review.

```sh
python3 "$tool" score-clef --pages "$work/pages" --directory "$work/responses"
```

The proposed experiment uses a provisional 0.5 threshold on each risk question. It measures the model alone and alongside the same two Sol readings. A question above or at that threshold can only add review. Record additional errors caught beyond the local baseline, misses, review volume and cost. Include examples with both readers agreeing incorrectly, monochrome stamps, logos, unknown layouts, poor scans and handwriting. [Calibrate thresholds](https://developers.cloudflare.com/workers-ai/concepts/decision-models/) on a separate development set, then lock the rule before measuring on unseen evidence. A person must still decide whether the evidence is adequate.
