# Comparing three vision models with local OCR on 100 fictional pages

**Result on prepared examples, 12 December 2026, #1769.** Sol 6.2 is the default assisted OCR reader for this pilot. It recovered 399 of 400 literal values here. Keep the original in view and have a person resolve differences. The [offline companion](review.md) uses local Tesseract best. It has no model connection. The preprocessing variants below are experiments.

## Review a recorded reading

The pilot replays a recorded fictional reading offline. Opening it makes no provider request, sends nothing to PRISMA and requires no account. A future live connection would need separate authorization, image support and confirmation that the selected account can use Sol. The ordinary local scan command continues to use Tesseract.

Use the [pinned Pillow version](../../../tools/ocr-benchmark/requirements.txt) and run from the repository root.

```sh
tool=tools/ocr-benchmark/vision_trial.py
work=$(mktemp -d)
python3 "$tool" generate "$work/pages" > "$work/hashes.json"
python3 "$tool" review "$work/pages" --case p013 --ui fr --output "$work/sol.html"
printf '%s\n' "$work/sol.html"
```

Open the HTML file and compare the scan with Sol’s suggestion. The first letter in “Ștejar Nord” lost its diacritic. Correct it and download the review. The JSON preserves the recorded text, your edit and the `unverified` status. The `model` field identifies the reader and `trialCase` identifies the fixture. Each PNG has page number 1.

Select a case from `p001` to `p100`. The default is `gpt-6.2-sol`. To inspect an alternative explicitly, add `--reader gpt-6.1-terra` or `--reader gpt-6-luna` and choose a new output file. A mismatched page SHA-256 or missing reading stops the replay without substituting a different model or a reference answer.

## What was measured

[The fixture generator and scorer](../../../tools/ocr-benchmark/vision_trial.py) fix 100 pages before inference. Each language has ten clean pages, ten ruled tables, ten quarter turns in either direction, ten reduced noisy pages and ten with a coloured stamp. Each page has a different fictional organization, leading-zero identifier and date. The staff count is a separate value from shifts and establishes no full-time equivalent. The names and codes test transcription only. They need not be real words or valid registrations.

The first metric counts literal values in the page text using [the existing occurrence check](../../../tools/ocr-benchmark/metrics.py). It preserves case, accents, punctuation and leading zeroes. A value in the wrong place could still count. **Pairs** also require the corresponding printed label and separator immediately before the value. **Four** counts pages with all four values. **Page** requires the full transcription, including shifts and any stamp, in order after NFC and whitespace normalization. These checks do not verify table geometry or authenticate originals.

| Reader                  | Values /400 | Pairs /400 | Four /100 | Page /100 | Name /100 | Code /100 | Date /100 | Staff /100 |
| ----------------------- | ----------: | ---------: | --------: | --------: | --------: | --------: | --------: | ---------: |
| Sol 6.2                 |         399 |        399 |        99 |        99 |        99 |       100 |       100 |        100 |
| Terra 6.1               |         394 |        394 |        94 |        94 |        95 |        99 |       100 |        100 |
| Luna 6                  |         385 |        382 |        86 |        83 |        94 |        91 |       100 |        100 |
| Tesseract best prepared |         357 |        270 |        76 |        32 |        88 |        88 |        91 |         90 |
| Tesseract fast prepared |         355 |        255 |        74 |        31 |        81 |        89 |        91 |         94 |
| Tesseract best turned   |         267 |        188 |        48 |        19 |        61 |        68 |        63 |         75 |
| Tesseract fast turned   |         256 |        176 |        46 |        20 |        57 |        67 |        59 |         73 |
| Tesseract best raw      |         187 |        128 |        28 |        10 |        41 |        48 |        43 |         55 |
| Tesseract fast raw      |         176 |        116 |        26 |        10 |        37 |        47 |        39 |         53 |

| Literal values          | Romanian /200 | Russian /200 | Clean /80 | Grid /80 | Turned /80 | Noisy /80 | Stamp /80 |
| ----------------------- | ------------: | -----------: | --------: | -------: | ---------: | --------: | --------: |
| Sol 6.2                 |           199 |          200 |        80 |       80 |         80 |        79 |        80 |
| Terra 6.1               |           194 |          200 |        78 |       80 |         78 |        79 |        79 |
| Luna 6                  |           190 |          195 |        79 |       80 |         72 |        77 |        77 |
| Tesseract best prepared |           177 |          180 |        80 |       80 |         80 |        47 |        70 |
| Tesseract fast prepared |           173 |          182 |        80 |       80 |         80 |        47 |        68 |
| Tesseract best turned   |           126 |          141 |        80 |        0 |         80 |        53 |        54 |
| Tesseract fast turned   |           121 |          135 |        80 |        0 |         80 |        42 |        54 |
| Tesseract best raw      |            86 |          101 |        80 |        0 |          0 |        53 |        54 |
| Tesseract fast raw      |            81 |           95 |        80 |        0 |          0 |        42 |        54 |

Sol recovered all 43 values missed by prepared best, but lost one value that best read correctly. On p013 it printed “Stejar Nord” for “Ștejar Nord”. Terra changed the identifier on p048. Luna missed nine identifiers. The prepared variant helped grids and stamps but reduced best's noisy-page count from 53 to 47. Choosing whichever answer matches the key after the fact would inflate results.

## Reproduce the comparison

The [record](vision-trial.json) holds all nine sets of fictional transcriptions, page hashes and observed timings. Generate and compare from the repository root with Python, Pillow 12.3.0, the bundled DejaVu Sans font and the [pinned weights](../../../tools/ocr-benchmark/models.json). The summary needs only Python's standard library. All recorded scoring and classic runs completed with exit code zero.

```sh
tool=tools/ocr-benchmark/vision_trial.py
record=docs/qualification/local-ocr/vision-trial.json
python3 "$tool" summarize "$record"
work=$(mktemp -d)
python3 "$tool" generate "$work/pages" > "$work/hashes.json"
python3 -c 'import json,sys; assert json.load(open(sys.argv[1])) == json.load(open(sys.argv[2]))["sha256"]' "$work/hashes.json" "$record"
for engine in fast best; do
  time python3 "$tool" "$engine" "$work/pages" --models MODEL_DIRECTORY > "$work/$engine.json"
done
python3 -m unittest discover -s tools/ocr-benchmark -p test_vision_trial.py
```

The two local configurations share Tesseract 5.5.0, one CPU thread per call, OEM 1, PSM 6 and the known page language. Raw and turned outputs agreed across two passes. Turned tries both rotations on tall slips and selects by summed word confidence. After seeing the raw grid failure we tested the exploratory prepared variant on the same fixtures, without selecting per-page answers by score. It also removes long dark grid lines, enlarges small scans and thresholds coloured pages. These rules depend on the fixture layout. The prepared result is one pass and needs an independent corpus before adoption.

Three separate Codex sessions used gpt-6-luna, gpt-6.2-sol and gpt-6.1-terra at medium reasoning effort. One pass each, ten consecutive batches of ten in the same shuffled page order, with context retained within each session. Only numbered PNGs were provided for reading. No reference text, OCR tool, corrections, retries or consensus. The original ten-page smoke set was excluded. The common transcription instruction was as follows.

> Transcribe each image independently, exactly as printed, including labels, identifiers, accents, punctuation and visible stamps. Read rotated text upright, top to bottom, left to right, each table row on one line with a single space between cells. No translation, correction, inferred values, commentary or markdown. Use [?] for genuinely unreadable fragments.

To rescore a candidate, save a JSON object with one text string per key from p001 to p100 and run `python3 tools/ocr-benchmark/vision_trial.py score candidate.json`. Duplicate, absent or extra keys invalidate the comparison. A blank transcription counts as a miss.

## Limits

Local suite wall times were 85.5 s for fast and 122.5 s for best, each including several variants and the fixture check on a shared machine. For the vision sessions the nine intervals between consecutive batch files ranged from 21.7 to 26.1 s for Luna, 22.3 to 24.3 s for Sol and 20.8 to 23.5 s for Terra. The first batch is excluded. File intervals include viewing and writing. These observations cannot establish comparable inference latency, throughput, subscription quotas or costs.

Short slips, one font and repeated layouts limit generalization. Real client scans, handwriting, dense forms, bilingual pages, official signatures and professional interpretation were outside this test. No customer data, personal subscription or separate paid API was used. Access in Codex does not establish access to a model or image input through a particular ChatGPT plan or a PRISMA integration. Any future external reading would require a separately authorized path and representative evaluation.
