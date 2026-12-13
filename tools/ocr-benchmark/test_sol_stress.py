"""Contract for the second, independent Sol qualification set."""
import unittest
from sol_stress import cases, score


class StressTest(unittest.TestCase):
    def test_strata(self):
        pages = cases()
        self.assertEqual(len(pages), 500)
        self.assertEqual(len({p['id'] for p in pages}), 500)
        for lang in ('ro', 'ru'):
            strata = [p['style'] for p in pages if p['lang'] == lang]
            self.assertEqual(len(set(strata)), 25)
            self.assertTrue(all(strata.count(style) == 10 for style in strata))

    def test_unknowns_and_missing_pages(self):
        expected = {p['id']: p['truth'].copy() for p in cases()}
        self.assertEqual(score(expected)['all']['exactPages'], 500)
        page = next(k for k, v in expected.items() if not any(v))
        expected[page][1] = '0000000000000'
        self.assertEqual(score(expected)['all']['unsupported'], 1)
        del expected[page]
        with self.assertRaises(ValueError):
            score(expected)

    def test_strict_separation_of_errors(self):
        expected = {p['id']: p['truth'].copy() for p in cases()}
        key = next(k for k, v in expected.items() if all(v))
        expected[key][1] = expected[key][1][1:]
        expected[key][3] = None
        result = score(expected)
        self.assertEqual(result['all']['wrong'], 1)
        self.assertEqual(result['all']['omitted'], 1)
        self.assertEqual(result['all']['abstained'], 160)
        self.assertEqual(result['all']['matched'], 1838)
        self.assertEqual(result['all']['exactPages'], 499)
        expected[key][1] = 123
        with self.assertRaises(ValueError):
            score(expected)

    def test_second_read_cannot_turn_uncertainty_into_a_fact(self):
        from sol_stress import cross_check
        response = {'s001': [None, '001234567890', '03.06.2026', '123']}
        local = {'s001': 'Other name 0012345678901 03.06.2026 1234'}
        self.assertEqual(cross_check(response, local)['s001'], [False, True, False, True])
        self.assertIsNone(response['s001'][0])
        with self.assertRaises(ValueError):
            cross_check(response, {})

    def test_second_pass_is_only_a_disagreement_signal(self):
        from sol_stress import compare_identity
        first = {'s001': ['Sample AB8B', '0214', '11.11.2025', '14'],
                 's002': [None, '0012', None, None]}
        second = {'s001': ['Sample AB8B', '0274'], 's002': ['Other', '0012']}
        self.assertEqual(compare_identity(first, second),
                         {'s001': ['agrees', 'conflict'], 's002': ['unavailable', 'agrees']})
        self.assertIsNone(first['s002'][0])
        self.assertEqual(first['s001'][1], '0214')
        with self.assertRaises(ValueError):
            compare_identity(first, {'s001': ['Name', '0012']})

    def test_recorded_failures_stay_visible(self):
        import json
        from sol_stress import HERE, summarize
        from vision_trial import unique
        record = HERE.parents[1] / 'docs/qualification/local-ocr/sol-stress.json'
        report = summarize(json.loads(record.read_text(), object_pairs_hook=unique))
        self.assertEqual(report['all'], dict(pages=500, exactPages=492, matched=1832,
                                            wrong=4, omitted=4, abstained=160, unsupported=0))
        errors = {e['page']: e for e in report['errors']}
        self.assertEqual(set(errors), {'s035', 's121', 's170', 's241', 's293', 's415', 's428', 's480'})
        self.assertEqual(errors['s035']['expected'], '0326896578')
        self.assertEqual(errors['s035']['observed'], '0326898578')
        self.assertEqual(report['secondRead']['errorsFlagged'], 4)
        self.assertEqual(report['secondRead']['flaggedValues'], 708)
        checks = report['identityCheck']
        self.assertEqual(checks['counts']['firstError_agrees'], 2)
        self.assertEqual(checks['counts']['firstError_conflict'], 2)
        self.assertEqual(checks['counts']['firstError_unavailable'], 4)
        self.assertEqual([d['page'] for d in checks['differences']], ['s035', 's415', 's498'])
