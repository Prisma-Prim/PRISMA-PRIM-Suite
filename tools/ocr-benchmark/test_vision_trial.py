"""The fixed trial must count every page and preserve significant digits."""
import unittest
from vision_trial import cases, score


class TrialTest(unittest.TestCase):
    def test_population(self):
        pages = cases()
        self.assertEqual(len(pages), 100)
        for key in ('name', 'code', 'date'):
            self.assertEqual(len({p[key] for p in pages}), 100)
        for language in ('ro', 'ru'):
            for style in ('clean', 'grid', 'rotated', 'noisy', 'stamp'):
                self.assertEqual(sum(p['lang'] == language and p['style'] == style for p in pages), 10)

    def test_complete_comparison(self):
        pages = cases()
        observed = {p['id']: p['text'] for p in pages}
        self.assertEqual(score(observed)['all']['fields'], 400)
        p = pages[0]
        observed[p['id']] = p['text'].replace(p['code'], p['code'][1:])
        self.assertEqual(score(observed)['all']['fields'], 399)
        del observed[p['id']]
        with self.assertRaises(ValueError):
            score(observed)

    def test_pairing_and_counting(self):
        pages = cases()
        observed = {p['id']: p['text'] for p in pages}
        p = pages[0]
        observed[p['id']] = p['text'].replace(p['name'], 'XXX').replace(p['code'], p['name']).replace('XXX', p['code'])
        result = score(observed)
        self.assertEqual(result['all']['fields'], 400)
        self.assertEqual(result['all']['pairs'], 398)
        self.assertEqual(result['all']['exact'], 99)
        observed[p['id']] = ''
        self.assertEqual(score(observed)['all']['four'], 99)

    def test_duplicate_keys_are_not_overwritten(self):
        from vision_trial import unique
        with self.assertRaises(ValueError):
            unique([('p001', ''), ('p001', 'text')])

    def test_assisted_review_uses_the_recorded_sol_reading(self):
        import hashlib
        import json
        from vision_trial import REPLAY_RECORD, replay
        trial = json.loads(REPLAY_RECORD.read_bytes())
        # Use a synthetic digest so this check needs no raster library.
        pixels = b'fictional page bytes'
        trial['sha256']['p013'] = hashlib.sha256(pixels).hexdigest()
        identity, suggestion = replay(trial, 'p013', pixels)
        self.assertEqual(identity['model'], 'gpt-6.2-sol')
        self.assertEqual(identity['trialCase'], 'p013')
        self.assertEqual((identity['page'], identity['language']), (1, 'ro'))
        self.assertIn('Stejar Nord', suggestion)
        self.assertNotIn('Ștejar Nord', suggestion)
        with self.assertRaises(ValueError):
            replay(trial, 'p013', pixels + b'changed')
        with self.assertRaises(ValueError):
            replay(trial, 'p101', pixels)
        del trial['transcriptions']['gpt-6.2-sol']['p013']
        with self.assertRaises(ValueError):
            replay(trial, 'p013', pixels)
        alternate, _ = replay(trial, 'p013', pixels, 'gpt-6.1-terra')
        self.assertEqual(alternate['model'], 'gpt-6.1-terra')
