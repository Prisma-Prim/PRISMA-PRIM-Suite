import unittest
from sol_checks import compare


class CrossReadTest(unittest.TestCase):
    def test_preserve_first_and_escalate_unconfirmed_or_conflicting_readings(self):
        raw = ['Молоко Город GNTS', '0326898578', '14.10.2026', None]
        rows = compare(raw, ['Молоко Город GNTS', '0326896578'],
                       'Молоко Город GNTS 0326898578 2192', '0326896578 14.10.2026 2192')
        self.assertEqual([r['reason'] for r in rows],
                         ['one_local_only', 'sol_conflict', 'one_local_only', 'unavailable'])
        self.assertEqual([r['suggestion'] for r in rows], raw)
        self.assertEqual(rows[1]['localMatches'], ['tesseract'])
        self.assertEqual(rows[2]['localMatches'], ['easyocr'])
        self.assertTrue(all(r['status'] == 'unverified' for r in rows))

    def test_keep_human_check_when_sol_repeats_a_mistake(self):
        rows = compare(['A', '0012', None, '46'], ['A', '0012'], 'A 00123 146', 'A 012')
        self.assertEqual(rows[1]['reason'], 'no_local_match')
        self.assertEqual(rows[3]['reason'], 'no_local_match')

    def test_unavailable_second_read_never_clears_the_first(self):
        rows = compare(['A', '0012', None, None], [None, '0012'], 'A', '')
        self.assertEqual(rows[0]['reason'], 'second_unavailable')
        self.assertEqual(rows[0]['suggestion'], 'A')

    def test_duplicates_and_other_fields_cannot_confirm_the_requested_label(self):
        for text in ('Vizitatori: 14 Angajați: 116 Data emiterii: 03.01.2026',
                     'Anterior Actual Angajați: 14 116 Data auditului: 03.01.2026 10.01.2026'):
            rows = compare([None, None, '03.01.2026', '14'], [None, None], text, text)
            for row in rows[2:]:
                self.assertEqual(row['reason'], 'check_context')
                self.assertEqual(row['status'], 'unverified')

    def test_two_labelled_literals_are_still_unverified(self):
        text = 'Cod fiscal: 0012 Angajați: 14'
        rows = compare([None, '0012', None, '14'], [None, '0012'], text, text)
        self.assertEqual(rows[1]['reason'], 'both_labelled')
        self.assertEqual(rows[3]['reason'], 'both_labelled')
        self.assertTrue(all(r['status'] == 'unverified' for r in rows))

    def test_any_effort_disagreement_keeps_both_values_open(self):
        first = [None, None, '03.01.2026', '14']
        text = 'Data auditului: 03.01.2026 Angajați: 14'
        rows = compare(first, [None, None], text, text, [None, None, None, '41'])
        self.assertEqual(rows[2]['reason'], 'second_unavailable')
        self.assertEqual(rows[3]['reason'], 'sol_conflict')
        self.assertEqual([r['suggestion'] for r in rows], first)

    def test_trial_rejects_mixed_pages_settings_and_missing_results(self):
        import json
        from sol_checks import RECORD, validate
        from vision_trial import unique
        record = json.loads(RECORD.read_text(), object_pairs_hook=unique)
        extra = json.loads(RECORD.with_name('sol-checks.json').read_text(), object_pairs_hook=unique)
        for override in ({'sha256': {}}, {'easyFp32': {}}, {'portableBest': {}},
                         {'effort': 'other'}, {'decoder': 'other'}, {'modelsSha256': 'unknown'}):
            with self.subTest(key=next(iter(override))), self.assertRaises(ValueError):
                validate(record, {**extra, **override})

    def test_visual_alerts_need_no_model_answer(self):
        from sol_checks import image_alerts
        histogram = [0] * 256
        histogram[48] = 1000000
        self.assertEqual(image_alerts((1000, 1000), histogram), [])
        self.assertEqual(image_alerts((300, 180), histogram), ['small'])
        histogram[49] = 1000
        self.assertEqual(image_alerts((1000, 1000), histogram), ['colour'])

    def test_paired_record_keeps_wrong_agreements_and_omissions_visible(self):
        import json
        from sol_checks import RECORD, evaluate, inspect
        from vision_trial import unique
        record = json.loads(RECORD.read_text(), object_pairs_hook=unique)
        extra = json.loads(RECORD.with_name('sol-checks.json').read_text(), object_pairs_hook=unique)
        result = evaluate(record, extra, 'ultra')
        self.assertEqual(result['sol'], dict(matched=1827, wrong=5, omitted=8, abstained=160, unsupported=0))
        self.assertEqual(result['nonempty']['priority'],
                         dict(flags=358, wrongFlagged=5, correctFlagged=353, pages=163))
        self.assertEqual(result['printedLiterals'],
                         dict(portableBest=1153, portableFast=1122, easyFp32=1409, easyStandard=1409))
        tax_id = inspect(record, extra, 's035', 'medium')['rows'][1]
        self.assertEqual(tax_id['localMatches'], ['tesseract'])
        self.assertEqual(tax_id['suggestion'], '0326898578')
        self.assertEqual(tax_id['reason'], 'sol_conflict')
        for key in ('s241', 's480'):
            name = inspect(record, extra, key, 'ultra')['rows'][0]
            self.assertEqual(name['reason'], 'no_local_match')
            self.assertEqual(name['status'], 'unverified')
