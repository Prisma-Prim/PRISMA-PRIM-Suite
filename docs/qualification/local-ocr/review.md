# Review a fictional scan offline

**Status** — Local companion for [#1769](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1769). Use prepared fictional pages only. This command never updates PRISMA. The original remains authoritative and neither reading is an accepted fact.

## Prepare a page

Use Linux, Python 3.12 with the [pinned Pillow](../../../tools/ocr-benchmark/requirements.txt), Tesseract 5.5.0 on `PATH` and the [pinned best weights](README.md#configurations-and-provenance). The model directory here directly contains `ron.traineddata` for Romanian and `rus.traineddata` for Russian. Only the chosen weight is needed. PDF support also uses the repository's Node 24 and installed API dependencies, including the PDF.js canvas backend. Set these up before working offline. The command downloads nothing.

The default is Tesseract best. The command checks the exact trained data before recognition. It stops if those weights are missing or different. A comparison with the fast baseline requires both its directory and the explicit option `--variant fast`. No local variant guarantees correctness.

Run from the repository root with a local directory for the weights.

```sh
export OCR_MODELS=/absolute/path/to/MODEL_DIRECTORY/best
work=$(mktemp -d)
python3 -B tools/ocr-benchmark/benchmark.py generate --output "$work/pages"
python3 -B tools/ocr-benchmark/review.py "$work/pages/ro-clean.png" \
  --language ro --page 1 --models "$OCR_MODELS" --ui ro --output "$work/ro.html"
python3 -B tools/ocr-benchmark/review.py "$work/pages/ru-clean.png" \
  --language ru --page 1 --models "$OCR_MODELS" --ui ru --output "$work/ru.html"
printf '%s\n' "$work"
```

Open the generated HTML file directly in a browser with JavaScript enabled. Choose actual size and scroll to inspect details. Edit the transcription and expand the original OCR suggestion to compare. **Download the JSON before closing** to keep both versions. Edits are not saved automatically. The file contains `suggestion`, `reviewText`, the SHA-256 of the entire original, one-based page number, requested language, schema `local-ocr-review/v1` and status `unverified`. The HTML embeds the page image and initial suggestion. Keep both files local. Choose a new HTML filename for another run.

The line below the heading identifies the engine and version, variant and language model. The JSON from a local Tesseract run and its `review_ready` result carry the same details in `engineVersion` (for example `tesseract 5.5.0`), `variant` (`best` or `fast`) and `model` (`ron` or `rus`). The `modelSha256` digest identifies the verified trained data used for this page. The download name includes the variant so that comparisons stay separate. [Recorded trials](vision-trial.md) retain their original `model` and `trialCase` fields.

Use `--ui en` (default), `fr`, `ro` or `ru` independently of `--language ro` or `ru`. For a PDF, replace the PNG path with a local `.pdf` and choose the page. The [native extractor](../../../apps/api/src/document-text-extraction/index.ts) runs first on the same bytes. Any native passage on that page takes precedence, including a caption on an otherwise scanned page. The [PDF helper](../../../scripts/ocr-review-pdf.mjs) renders only a page marked both `image_content` and `no_native_text`. A rendering is a view of the selected page. Keep the original file for verification.

## Interpret the result

| Exit | Result                                                                  | Next action                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `review_ready` or `skipped_native_text`                                 | Open the HTML for the first status. For the second, use the native passage. No HTML was written.                                                                                                               |
| 1    | No usable words, text limit, failed, timed out or interrupted inference | Read the original manually or retry with a clearer fictional page. An unreadable page cannot establish missing evidence.                                                                                       |
| 2    | Invalid input, page, environment or output                              | Check the file, page number and new output path. For `model_missing` or `model_hash_mismatch`, check the named model against [models.json](../../../tools/ocr-benchmark/models.json). No other model is tried. |

Only regular files are read. Final symlinks are refused. A PDF may contain up to 200 pages and occupy up to 25 MiB (26,214,400 bytes). The companion reads one document at a time and renders the requested page at 144 dpi. A standalone PNG is a single upright page, numbered 1. Both standalone and rendered PNGs are limited to 5 MiB each, 4,000 pixels per side and 8 million pixels in total. The PDF renderer accepts an embedded scan up to 9 million pixels (including A4 at 300 dpi). If no scan remains after bounded decoding, the page is reported as unreadable.

The Python process has a 1 GiB address limit and a 20-second CPU budget. The PDF subprocess has 25 wall seconds, 20 CPU seconds, an 8 GiB virtual address limit to allow Node's WebAssembly reservation and a 2 GiB data limit. The [shared inference runner](../../../tools/ocr-benchmark/benchmark.py) uses one Tesseract process and one CPU thread for at most 20 seconds, with a 1 GiB address limit and 8 MiB file limit. Suggestions above 16,000 UTF-16 code units are rejected.

Words are grouped visually into approximate lines. There is no table reconstruction, orientation correction, handwriting support, diagram interpretation or quality guarantee. Columns can shift or merge. Noise, rotation and faint or low-resolution text may yield plausible errors. Check identifiers, punctuation, dates, diacritics and cell positions manually.

## Reproduce the checks

The [script tests](../../../scripts/ocr-review.test.mjs) exercise native text and image-only pages in a 25 MiB PDF, reject one extra byte and check the unchanged PNG limits. They use absent models and an in-memory browser document without real inference. The separate [offline Chromium test](../../../tools/ocr-benchmark/review.spec.mjs) needs both pinned weights and the repository's installed Playwright Chromium. Use the same variables as above and a fresh results directory.

```sh
python3 -B -m unittest discover -s tools/ocr-benchmark -p 'test_*.py'
node --test scripts/*ocr*.test.mjs
pnpm --dir apps/web exec playwright test --config ../../tools/ocr-benchmark \
  --workers=1 --output "$work/browser" --reporter=list
```

On the two prepared clean examples, the original fast CPU run recovered both labelled values on each page (`0012345678901` and `18.11.2026`). It substituted cedillas in Romanian `producție` and `Organizație`, and read Russian-page `ISO` as `150`. The test uses [independent labels](../../../tools/ocr-benchmark/fixtures.py) to exercise correction and checks the downloaded JSON. It also checks a blank scan and invalid PNG inputs. Results on these fictional pages establish neither private-corpus accuracy nor human review.
