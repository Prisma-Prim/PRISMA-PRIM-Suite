# Checking Sol 6.2 readings against the original and local OCR

**Qualification on fictional pages, 12 December 2026, #1769.** Sol 6.2 remains the preferred assisted reader. When authorized image access is unavailable the local reader uses Tesseract Best. A matching reading is still an unverified suggestion. The [desktop draft](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/pull/1777) tests this preference with a fictional connection. No account or real dossier was used.

## Repeating the blind extraction

Five new Codex sessions of `gpt-6.2-sol` used the highest effort available in this test, `ultra`. Each session read 100 images, ten at a time, with the [first four-field instruction](sol-stress.md) and no answer key. A new shuffle (seed 620501) changed order and file IDs. We joined each result by its original SHA-256. These are the same 500 short forms in 25 styles, with 250 pages per language. This is a repeatability check. One run at each effort, different ordering and a single synthetic corpus cannot establish a general ranking. A future subscription may expose different capabilities.

| Sol 6.2 effort | All four correct / 500 | Correct / 1,840 printed | Wrong | Omitted | Correctly empty / 160 |
| -------------- | ---------------------: | ----------------------: | ----: | ------: | --------------------: |
| Medium         |                    492 |                   1,832 |     4 |       4 |                   160 |
| Ultra          |                    488 |                   1,827 |     5 |       8 |                   160 |

The Ultra run had 245 fully correct Romanian pages and 243 Russian pages. Of the 1,840 printed targets, the two runs both got 1,824 right, both missed three and both supplied the same wrong answer twice. Eleven other positions differed. Ultra recovered three of the first eight misses and lost eight previously correct values. Higher effort alone does not justify replacing the first answer. The separate targeted [identity reread](sol-stress.md#checks-on-the-same-images) also repeated both wrong names.

| Case | Printed target               | Ultra response        |
| ---- | ---------------------------- | --------------------- |
| s018 | 05.10.2025                   | Empty                 |
| s026 | 15.05.2026                   | Empty                 |
| s071 | `0875383069525`              | `0875383069325`       |
| s115 | Stână Sud PMFR               | Empty                 |
| s121 | Колос Город HKRA             | Empty                 |
| s167 | Viță Chișinăului SBSD        | Vită Chișinăului SBSD |
| s241 | Сырьё Луч GHGT               | Сырьё Луч GNGT        |
| s293 | Ткач Восход HGGG             | Empty                 |
| s351 | Viță Chișinău PCDJ           | Vită Chișinău PCDJ    |
| s391 | `038462664088533976` and 771 | Both empty            |
| s428 | `0508022638730`              | Empty                 |
| s480 | Ткач Луч TPPN                | Ткач Луч TPRN         |

## Cross-checks

The same PNGs went through two portable Tesseract weight sets and two EasyOCR configurations on a Linux CPU. The first column counts exact printed values occurring anywhere in full text. It measures literal recovery, not field extraction. The remaining columns count non-empty Sol suggestions that the check flagged. An empty suggestion remains open separately. No blank is automatically treated as an absent fact.

| Check            | Printed literals / 1,840 | Medium wrong flagged / 4 | Medium correct flagged | Ultra wrong flagged / 5 | Ultra correct flagged |
| ---------------- | -----------------------: | -----------------------: | ---------------------: | ----------------------: | --------------------: |
| Portable Best    |                    1,153 |                        3 |                    679 |                       5 |                   677 |
| Portable Fast    |                    1,122 |                        4 |                    710 |                       5 |                   708 |
| EasyOCR FP32     |                    1,409 |                        4 |                    425 |                       5 |                   422 |
| EasyOCR standard |                    1,409 |                        4 |                    425 |                       5 |                   422 |
| Priority         |                        — |                        4 |                    358 |                       5 |                   353 |
| All checks       |                        — |                        4 |                  1,071 |                       5 |                 1,066 |

For each local reader we flag a suggestion if its literal text cannot be found, with punctuation, diacritics, script and leading zeroes preserved. **Priority** covers a missing literal in both Best and FP32 or a conflict or missing counterpart from another Sol reading. The two full passes cover all fields, the targeted reread only names and codes. **All checks** additionally flags a lone local match or unclear label association. The narrow label check requires an unambiguous original label immediately before the text in each local reading and rejects recognized previous/current columns. OCR can still misread a heading, cross a line or confuse a visitor count with staff. The checker records each reading and never infers an FTE value, fills an empty field or approves a proposal.

On s035 both Best and the first Sol run produced the same incorrect fiscal ID `0326898578` in place of `0326896578`. The two Sol efforts and the targeted reread all produced the same wrong names on s241 and s480. Check identifiers and suffixes character by character against the original. Ask for a better scan when a stamp, blur or low resolution prevents confirmation.

FP32 and standard have the same aggregate literal count but differed in full text on 93 pages. For Ultra, priority review alone would flag 358 suggestions on 163 pages, of which 353 suggestions were correct. The stricter checks would flag 1,071 suggestions on 425 pages. This is substantial work. Neither approach guarantees detection on new pages.

## Checking the image before seeing any OCR

The optional visual check marks pages below 400 pixels on the longest side or with at least 0.1% of pixels showing an RGB channel spread above 48. We chose these signals after seeing the examples. They flagged the 20 low-resolution and 20 coloured-stamp pages, including s035. This is a page warning. A colour signal cannot determine that a stamp covers a specific digit. A company logo could trigger it, a monochrome stamp could escape it.

Among 1,154 nonempty Medium suggestions also present in Best text, 45 occurred on flagged pages. These included the single wrong agreement and 44 correct readings. Of the 40 flagged pages, five had a Medium error or omission. The rule caught three wrong values and two omissions and missed three other problems. On Ultra it also caught three wrong values and two omissions, missing eight other problems. One wrong agreement provides too little evidence to estimate sensitivity.

To prioritize those agreements, we looked for both an image alert and a missing literal in EasyOCR FP32. That reduced 45 Medium candidates to eight. One was the wrong ID on s035, where FP32 actually read the right number. The other seven were correct. On the Ultra repeat there were seven such alerts, all on correct values. The `visual` command lists these cases under `imageAlertAndEasyMismatch`. This exploratory intersection can miss errors outside either condition. Never use it to clear a disputed or high-impact field.

A future [Clef 2](https://developers.cloudflare.com/ai/models/@cf/cloudflare/clef-2/) trial could inspect the original and a field crop without seeing either answer. Ask whether the label and current column are clear and whether the entire field is legible. Test on a fresh set of human-labelled scans, including clean controls, old values, blurred digits and monochrome stamps. Measure additional wrong agreements found, wrong agreements missed and unnecessary escalations. No Clef model has run here. Follow the [calibration guidance](https://developers.cloudflare.com/workers-ai/concepts/decision-models/) before choosing thresholds. A probability cannot validate a tax ID. No external service receives a page in this pilot.

## Engines and limitations

- The portable Tesseract.js core 6.1.2 LSTM engine ran under Node 24.19.0 with the [pinned Romanian and Russian weights](../../../tools/ocr-benchmark/models.json), the known language, OEM 1 and page segmentation mode 6. Best is the local default. Fast is a comparison baseline. Both use the same engine. The [original native Fast run](sol-stress.md) and [prepared 100-page trial](vision-trial.md) used different pipelines.
- EasyOCR 1.7.2 used CRAFT with Latin or Cyrillic generation 2 recognition, English as a second language, Torch 2.9.1+cpu, torchvision 0.24.1+cpu and OpenCV headless 5.1.0.95. Both settings used greedy decoding on original-size grayscale pages with a 960-pixel canvas limit. The FP32 run disabled quantization and checked the detector and recognizer modules and parameter types. The standard baseline used the library's default CPU quantization setting. A separate beam search trial (width 10) produced numerical overflow warnings and was stopped. No beam search results enter the table.
- EasyOCR remains a research comparison. Its [code licence](https://github.com/JaidedAI/EasyOCR/blob/v1.7.2/LICENSE) does not by itself settle [redistribution of CRAFT weights](https://github.com/clovaai/CRAFT-pytorch/issues/222). The pinned [torch](https://pypi.org/project/torch/2.9.1/#files) and [torchvision](https://pypi.org/project/torchvision/0.24.1/#files) versions lack Intel Mac wheels for this Python 3.12 environment. The desktop draft bundles Tesseract only. This experiment provides no assurance on handwritten, complex, confidential or previously unseen material.

## Reproduce the comparison

The [checker](../../../tools/ocr-benchmark/sol_checks.py) reads the [first record](sol-stress.json) and [new readings](sol-checks.json) with Python's standard library. The default inspection shows the Ultra response and keeps the other readings alongside it. No model connection or download is required.

```sh
tool=tools/ocr-benchmark/sol_checks.py
python3 "$tool" summarize
python3 "$tool" summarize --effort medium
python3 "$tool" inspect --case s035 --effort medium
python3 "$tool" inspect --case s241
python3 -m unittest discover -s tools/ocr-benchmark -p test_sol_checks.py
```

For optional local inference, [regenerate the fixed pages](sol-stress.md#reproduce). Use a staged desktop reader with its sibling files and Node 24.19.0. For the research-only EasyOCR comparison, provision the pinned runtime and matching local weight files separately. The commands below emit one JSON object per invocation. Compare by case ID against `portableBest`, `portableFast`, `easyFp32` or `easyStandard`. Repeat the EasyOCR commands for `ru`. These commands reject pages whose bytes differ from the recorded corpus.

```sh
python3 "$tool" visual --pages "$work/pages"
python3 "$tool" portable --pages "$work/pages" --reader "$payload/desktop/ocr/read.mjs"
python3 "$tool" portable --pages "$work/pages" --reader "$payload/desktop/ocr/read.mjs" --variant fast
python3 "$tool" read --pages "$work/pages" --language ro --models "$weights"
python3 "$tool" read --pages "$work/pages" --language ro --models "$weights" --standard
```
