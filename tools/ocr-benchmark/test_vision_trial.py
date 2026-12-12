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
