import unittest

from review_priority import QUESTIONS, page_status, request_for, assess, responses, record_set


class ReviewPriorityTest(unittest.TestCase):
    def test_blind_request_exposes_no_answers(self):
        image = b'fictional'
        body = request_for(image)
        self.assertEqual(body['images'], ['data:image/png;base64,ZmljdGlvbmFs'])
        self.assertEqual(body['model'], 'clef-2')
        self.assertEqual(set(body), {'model', 'state', 'images', 'questions'})
        self.assertTrue(all(q['type'] == 'noul' for q in body['questions'].values()))

    def test_missing_result_cannot_clear_review_or_substitute_another_model(self):
        answers = {k:dict(type='noul', noul=0.1) for k in QUESTIONS}
        valid = dict(model='clef-2', answers=answers)
        self.assertEqual(responses(valid), [])
        for bad in (None, {}, dict(valid, model='clef'), dict(valid, answers={})):
            with self.assertRaises(ValueError):
                responses(bad)
        for risk in (-1, 2, True, float('nan'), '0.5'):
            with self.assertRaises(ValueError):
                responses(dict(valid, answers={**answers, 'blur':dict(type='noul', noul=risk)}))
        answers['blur']['noul'] = 0.5
        self.assertEqual(responses(valid), ['blur'])

    def test_agreement_does_not_cancel_a_visual_flag_and_absence_never_passes(self):
        first = ['A', '0012', '01.02.2026', '12']
        for left, right, signals in ((first, first, ['colour']), (first, None, []), (first, first, None),
                                     (first, [*first[:3], '13'], []), ([None]*4, [None]*4, [])):
            self.assertEqual(page_status(left, right, signals), 'human_review_required')
        self.assertEqual(page_status(first, first, []), 'unverified')

    def test_known_bad_agreement_stays_in_the_review_queue(self):
        first, second, hashes = record_set()
        with self.assertRaises(ValueError):
            assess({}, first, second)
        alerts = {k: [] for k in hashes}
        alerts['s035'] = ['colour']
        check = assess(alerts, first, second)
        self.assertIn('s035', check['mandatory'])
        self.assertEqual(check['medium']['missed'], ['s241', 's480'])
