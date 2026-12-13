# Sol 6.2 on 500 additional fictional audit pages

**Result on prepared examples, 12 December 2026, #1769.** Sol 6.2 is the chosen default for assisted OCR in the pilot. The live connection remains disabled. This second experiment asked for named fields, whereas the [100-page comparison](vision-trial.md) scored full transcriptions. Keep their denominators separate.

See the [repeat at Ultra effort and independent local checks](sol-checks.md) on the same images, including a wrong agreement with portable Best.

## Where a reviewer should look first

On 492 of 500 pages all four answers matched, including required abstentions. There were 249 such pages out of 250 in Romanian and 243 out of 250 in Russian. Of 1,840 printed target values, 1,832 were read exactly, four were changed and four were omitted. The model left all 160 unavailable targets empty. A missing reading cannot establish that a document or fact is missing.

| Field          | Correct / printed | Changed | Omitted | Correctly left empty |
| -------------- | ----------------: | ------: | ------: | -------------------: |
| Legal name     |         454 / 460 |       3 |       3 |              40 / 40 |
| Fiscal ID      |         458 / 460 |       1 |       1 |              40 / 40 |
| Audit date     |         460 / 460 |       0 |       0 |              40 / 40 |
| Employee count |         460 / 460 |       0 |       0 |              40 / 40 |

Each group had 20 pages. The eight first-pass errors are listed below. A stamp caused three, blur and low resolution two each, and a lookalike suffix one. None occurred in the other 21 groups in this run.

| Case | Condition              | Printed               | Sol first read  |
| ---- | ---------------------- | --------------------- | --------------- |
| s035 | Stamp over a fiscal ID | `0326896578`          | `0326898578`    |
| s121 | Blur                   | Колос Город HKRA      | Empty           |
| s170 | Low resolution         | Țesături Orăștie HAPG | Empty           |
| s241 | Stamp over a name      | Сырьё Луч GHGT        | Сырьё Луч GNGT  |
| s293 | Blur                   | Ткач Восход HGGG      | Empty           |
| s415 | Similar shapes         | Ткач Запад O8OB       | Ткач Запад O8OV |
| s428 | Stamp over a fiscal ID | `0508022638730`       | Empty           |
| s480 | Low resolution         | Ткач Луч TPPN         | Ткач Луч TPRN   |

Check the whole identifier against the original, including every leading zero. Compare mixed-script suffixes character by character. If a stamp covers the text or the available image is too small, request a clearer original. Keep both readings and any correction separate. A person still decides whether the evidence is adequate. No reading is a verified fact or a full-time equivalent.

## Checks on the same images

The pinned local Tesseract fast configuration ran on all 500 pages, producing identical text in a verification rerun, with the correct language, OEM 1, PSM 6 and one CPU thread. Testing whether the first Sol value occurred literally anywhere in that page's local text flagged all four wrong values. It also flagged 704 correct values, 708 flags across 375 pages. This would create substantial review work. A literal occurrence does not establish label association. Blank answers are outside that comparison and remain open.

The targeted Sol reread checked names and IDs only. Of 1,000 positions, 913 had agreeing non-empty readings, 84 were empty on both passes (80 deliberately unavailable and the same four omissions), and three conflicted. The reread corrected s035 and s415, repeated the wrong names on s241 and s480 and introduced a new error on s498 (“Vița” for “Viță”). Two matching readings were wrong. Never substitute the second answer automatically.

The scorer reports disagreements and missing readings separately. The [regression checks](../../../tools/ocr-benchmark/test_sol_stress.py) preserve all eight first-pass failures and the two wrong agreements. For review, prioritize names and IDs under stamps, low resolution, blur and similar glyphs, even when both passes agree. Changes to live review or automatic routing need separate validation.

## Method and limitations

The [generator and scorer](../../../tools/ocr-benchmark/sol_stress.py) fixed the answer key before inference. Each page had a distinct name, tax ID, date and image hash. Ten pages per language covered each condition. The twenty-five conditions were regular, bold, ruled grid, two columns, mixed-language labels, quarter turn, upside down, skew, faded, negative, reduced resolution, blur, speckle, JPEG compression, stamp, long numbers, lookalike suffixes, alternate date formats, previous and current values, competing counts, blank field, omitted field, redaction, truncation and no target fields. Each of the last five groups tested refusal to guess. A truncated value is unavailable even when its prefix is legible.

Five new Codex sessions of gpt-6.2-sol at medium effort each received 100 numbered PNGs, ten at a time, retaining context within each session. Readers had no key, filenames indicating difficulty, model answers or tools for reading text. The four outputs were strings or JSON null. Matching uses NFC and whitespace normalization and preserves all other characters. There was one pass with this instruction.

> For each page extract exactly the current legal name including suffix, fiscal code/ИНН, audit date, number of employees. Keep accents, case, punctuation, original dates and leading zeroes. Ignore other dates, shifts, FTE, visitors, reference and obsolete values. Never infer, translate or correct. Use JSON null for each missing, blank, obscured, truncated or uncertain field.

After the first results, five fresh Sol sessions read all the same images again, in a different order with new IDs (shuffle seed 620500). Each PNG was matched back by SHA-256. The second instruction mentions the known Latin suffix convention on these fixtures. It is an exploratory check prompted by the first errors. It cannot provide an independent estimate on new documents.

> For each image, independently transcribe the current legal name including the exact Latin suffix and current fiscal ID/ИНН. Inspect every character of the suffix and the number twice, preserving diacritics, leading zeros and literal O/0 I/1 B/8. No guessing or correction. Use null for any missing, obscured, truncated or uncertain field. Ignore reference numbers, previous versions and unrelated data.

All examples are short synthetic forms using bundled DejaVu Sans. Printed names and numbers are fictional and do not test registration rules. There is no handwriting, real signature, complex multi-page reasoning, private corpus, external account integration or claim that all situations are covered. Only the recorded fictional tests ran. These results establish neither accuracy on client documents nor a subscription entitlement.

## Reproduce

The [record](sol-stress.json) contains the original responses, second readings and 500 hashes. The summary uses only the Python standard library. Regeneration requires Pillow 12.3.0. The optional local check uses the [pinned fast language files](../../../tools/ocr-benchmark/models.json). The commands below completed successfully on the recorded examples. They never call a model service.

```sh
tool=tools/ocr-benchmark/sol_stress.py
record=docs/qualification/local-ocr/sol-stress.json
python3 "$tool" summarize "$record"
work=$(mktemp -d)
python3 "$tool" generate "$work/pages" > "$work/hashes.json"
python3 -c 'import json,sys; assert json.load(open(sys.argv[1])) == json.load(open(sys.argv[2]))["sha256"]' "$work/hashes.json" "$record"
python3 "$tool" second-read "$work/pages" --models MODEL_DIRECTORY/fast > "$work/local.json"
python3 -c 'import json,sys; assert json.load(open(sys.argv[1])) == json.load(open(sys.argv[2]))["localFast"]' "$work/local.json" "$record"
python3 -m unittest discover -s tools/ocr-benchmark -p test_sol_stress.py
```
