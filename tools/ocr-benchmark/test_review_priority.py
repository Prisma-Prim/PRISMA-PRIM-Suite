import json
import os
from pathlib import Path
import subprocess
import sys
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
        trial = record_set()
        with self.assertRaises(ValueError):
            assess({}, trial)
        alerts = {k: [] for k in trial.hashes}
        alerts['s035'] = ['colour']
        check = assess(alerts, trial)
        self.assertIn('s035', check['mandatory'])
        self.assertEqual(check['medium']['missed'], ['s241', 's480'])

    @unittest.skipUnless(os.environ.get('OCR_REVIEW_PAGES'), 'Set OCR_REVIEW_PAGES to the 500 fictional scans')
    def test_local_command_flags_s035_visually_and_reproduces_the_review_queue(self):
        tool = Path(__file__).with_name('review_priority.py')
        output = subprocess.check_output(
            [sys.executable, '-B', tool, 'local', '--pages', os.environ['OCR_REVIEW_PAGES']],
            timeout=180)
        report = json.loads(output)
        self.assertEqual(report['source'], 'local')
        # A disagreement also routes s035 to review. Check the image-only result separately.
        self.assertNotIn('s035', report['medium']['visualMissed'])
        self.assertIn('s035', report['mandatory'])
        self.assertEqual(report['visualOnly'], 80)
        self.assertEqual(report['visualOrDisagreement'], 85)
        self.assertEqual(report['mandatoryCount'], 185)
        self.assertEqual(len(set(report['mandatory'])), 185)
        self.assertEqual(report['medium']['visualCaught'], 7)
        self.assertEqual(report['ultra']['visualCaught'], 8)
        self.assertEqual(report['either'], dict(affectedPages=15, missed=[], extra=170))
