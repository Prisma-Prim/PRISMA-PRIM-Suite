"""Fixed fictional parallel text trial. No customer files or remote inference."""
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import random

from metrics import character_metrics, critical_metrics, normalize

HERE = Path(__file__).resolve().parent
STYLES = ('clean', 'grid', 'rotated', 'noisy', 'stamp')
FIELDS = ('name', 'code', 'date', 'staff')
LABELS = {
    'ro': ('Dosar fictiv', 'Organizație', 'Cod fiscal', 'Data auditului', 'Angajați', 'Schimburi', 'COPIE'),
    'ru': ('Вымышленное дело', 'Организация', 'ИНН', 'Дата аудита', 'Сотрудники', 'Смены', 'КОПИЯ'),
}
NAMES = {
    'ro': ('Ștejar Luncă Măr Pădure Frunză Râu Poiană Grâu Izvor Cetate', 'Nord Sud Vest Est Centru'),
    'ru': ('Берёза Луч Сосна Клён Роща Звезда Река Ручей Озеро Лён', 'Север Юг Запад Восток Центр'),
}


def cases():
    rng = random.Random(1769)
    days = rng.sample(range(730), 100)
    pages = []
    for lang, labels in LABELS.items():
        first, second = NAMES[lang]
        names = [f'{a} {b}' for a in first.split() for b in second.split()]
        rng.shuffle(names)
        for style in STYLES:
            for _ in range(10):
                values = (names.pop(), f'0{rng.randrange(10**12):012d}',
                          (date(2026, 1, 1) + timedelta(days=days.pop())).strftime('%d.%m.%Y'),
                          str(rng.randint(12, 980)))
                rows = list(zip(labels[1:6], (*values, str(rng.randint(1, 4)))))
                rng.shuffle(rows)
                separator = ' ' if style == 'grid' else ': '
                lines = [labels[0], *(separator.join(row) for row in rows)]
                if style == 'stamp':
                    lines.append(labels[6])
                pages.append(dict(lang=lang, style=style, rows=rows, text='\n'.join(lines),
                                  seed=rng.getrandbits(32), **dict(zip(FIELDS, values))))
    rng.shuffle(pages)
    return [dict(page, id=f'p{i:03}') for i, page in enumerate(pages, 1)]


def generate(directory):
    from PIL import Image, ImageDraw, ImageFont, ImageFilter, __version__
    if __version__ != '12.3.0':
        raise ValueError('pillow_version_mismatch')
    font = HERE.parents[1] / 'apps/api/src/commercial-pdf/assets/DejaVuSans.ttf'
    directory.mkdir(exist_ok=False)
    hashes = {}
    for page in cases():
        rng = random.Random(page['seed'])
        style = page['style']
        face = ImageFont.truetype(str(font), rng.randint(21, 25))
        image = Image.new('RGB', (660, 322), 'white')
        draw = ImageDraw.Draw(image)
        for i, line in enumerate(page['text'].splitlines()):
            y = 12 + i * 44
            if style == 'grid':
                draw.rectangle((12, y - 4, 648, y + 40), outline='black', width=2)
                if i:
                    draw.line((289, y - 4, 289, y + 40), fill='black', width=2)
                    line, value = page['rows'][i - 1]
                    draw.text((303, y), value, font=face, fill='black')
            draw.text((25, y), line, font=face, fill='black')
        if style == 'stamp':
            x, y = rng.randrange(115, 310), rng.randrange(75, 201)
            draw.ellipse((x, y, x + 238, y + 100), outline='#687ca6', width=4)
            draw.rectangle((15, 272, 152, 312), outline='#687ca6', width=3)
        if style == 'rotated':
            image = image.rotate(rng.choice((90, 270)), expand=True)
        if style == 'noisy':
            w = rng.randrange(246, 363)
            image = image.resize((w, round(w * 322 / 660)), Image.Resampling.BILINEAR)
            image = image.filter(ImageFilter.GaussianBlur(.38))
            for _ in range(w * 2):
                v = rng.choice((70, 140, 210))
                image.putpixel((rng.randrange(w), rng.randrange(image.height)), (v, v, v))
        path = directory / (page['id'] + '.png')
        image.save(path, dpi=(300, 300))
        hashes[page['id']] = hashlib.sha256(path.read_bytes()).hexdigest()
    return hashes


def preprocess(image):
    """Exploratory baseline for monochrome forms, using only pixels."""
    from PIL import ImageDraw, Image
    dark = image.convert('L').point(lambda value: 0 if value < 110 else 255)
    rows = [y for y in range(image.height)
            if dark.crop((0, y, image.width, y + 1)).histogram()[0] > .8 * image.width]
    cols = [x for x in range(image.width)
            if dark.crop((x, 0, x + 1, image.height)).histogram()[0] > .5 * image.height]
    if len(rows) >= 3 and len(cols) >= 2:
        draw = ImageDraw.Draw(dark)
        for y in rows:
            draw.line((0, y, image.width, y), fill=255)
        for x in cols:
            draw.line((x, 0, x, image.height), fill=255)
        return dark
    if max(image.size) < 400:
        return image.resize((image.width * 3, image.height * 3), Image.Resampling.LANCZOS)
    # A light coloured stamp can obscure characters. Use the brightest channel.
    if image.convert('HSV').getchannel('S').getextrema()[1] > 45:
        return image.convert('HSV').getchannel('V').point(lambda value: 0 if value < 115 else 255)
    return image


def classic(directory, models, engine):
    """Same pinned Tesseract as benchmark.py. Also try both turns on tall slips."""
    from benchmark import infer
    from metrics import parse_tsv
    from PIL import Image
    import shutil
    import subprocess
    import tempfile
    import time

    facts = json.loads((HERE / 'models.json').read_text())
    binary = shutil.which('tesseract')
    if not binary or subprocess.check_output([binary, '--version']).decode().splitlines()[0] != facts['engineVersion']:
        raise ValueError('engine_version_mismatch')
    for lang in ('ron', 'rus'):
        if hashlib.sha256((models / engine / f'{lang}.traineddata').read_bytes()).hexdigest() != facts['configurations'][engine][lang]:
            raise ValueError('model_hash_mismatch')

    def read(path, size, lang):
        status, tsv = infer(binary, path, models / engine, lang, time.monotonic() + 15, {'stop': False})
        if status['status'] != 'completed':
            raise ValueError('inference_incomplete')
        words = parse_tsv(tsv, size)
        confidence = sum(float(row.split('\t')[10]) for row in tsv.splitlines()[1:] if row.startswith('5\t'))
        return confidence, ' '.join(word['text'] for word in words)

    raw, turned, cleaned = {}, {}, {}
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'page.png'
        for page in cases():
            key = page['id']
            lang = {'ro': 'ron', 'ru': 'rus'}[page['lang']]
            source = directory / (key + '.png')
            with Image.open(source) as image:
                result = read(source, image.size, lang)
                raw[key] = result[1]
                if image.height > image.width:
                    candidates = []
                    for angle in (90, 270):
                        candidate = image.rotate(angle, expand=True)
                        candidate.save(path, dpi=(300, 300))
                        candidates.append(read(path, candidate.size, lang))
                    result = max(candidates, key=lambda x: x[0])
                turned[key] = result[1]
                prepared = preprocess(image)
                if prepared is not image:
                    prepared.save(path, dpi=(300, 300))
                    result = read(path, prepared.size, lang)
                cleaned[key] = result[1]
    return raw, turned, cleaned


def score(observed):
    pages = cases()
    if not isinstance(observed, dict) or set(observed) != {p['id'] for p in pages}:
        raise ValueError('incomplete_trial')
    groups = {}
    for p in pages:
        text = observed[p['id']]
        if not isinstance(text, str) or len(text) > 4000:
            raise ValueError('invalid_response')
        expected = normalize(p["text"])
        chars = ({"edits": 0, "expected": len(expected)} if normalize(text) == expected
                 else character_metrics(expected, text))
        hits = {key: critical_metrics([p[key]], text)['matched'] for key in FIELDS}
        sep = ' ' if p['style'] == 'grid' else ': '
        paired = sum(critical_metrics([sep.join((key, value))], text)['matched']
                     for key, value in p['rows'] if key != LABELS[p['lang']][5])
        counts = dict(**hits, fields=sum(hits.values()), four=int(all(hits.values())),
                      pairs=paired, exact=int(not chars['edits']), edits=chars['edits'],
                      characters=chars['expected'], pages=1)
        for group in ('all', p['lang'], p['style']):
            totals = groups.setdefault(group, {})
            for key, count in counts.items():
                totals[key] = totals.get(key, 0) + count
    return groups


def unique(items):
    result = dict(items)
    if len(result) != len(items):
        raise ValueError('duplicate_item')
    return result


DEFAULT_ASSISTED_READER = 'gpt-6.2-sol'
ASSISTED_READERS = ('gpt-6-luna', DEFAULT_ASSISTED_READER, 'gpt-6.1-terra')
REPLAY_RECORD = HERE.parents[1] / 'docs/qualification/local-ocr/vision-trial.json'
ENGINES = (*ASSISTED_READERS,
           *(f'{weight}-{mode}' for weight in ('fast', 'best') for mode in ('raw', 'turned', 'prepared')))


def replay(trial, case, pixels, model=DEFAULT_ASSISTED_READER):
    """Match the exact recorded page. Never substitute labels or another reader."""
    page = next((p for p in cases() if p['id'] == case), None)
    if not page or model not in ASSISTED_READERS or trial.get('schema') != 'fictional-vision-trial/v1':
        raise ValueError('unknown_trial')
    digest = hashlib.sha256(pixels).hexdigest()
    if trial['sha256'].get(case) != digest:
        raise ValueError('fixture_mismatch')
    text = trial['transcriptions'].get(model, {}).get(case)
    if not isinstance(text, str) or not text.strip() or len(text) > 4000:
        raise ValueError('missing_transcription')
    return dict(sourceSha256=digest, page=1, language=page['lang'], trialCase=case, model=model), text


def review_recorded(options):
    from benchmark import MAX_FILE_BYTES, read_bounded
    from review import review_html, write_review
    if options.case not in {p['id'] for p in cases()} or options.output.suffix.lower() != '.html':
        raise ValueError('invalid_case_or_output')
    pixels = read_bounded(options.path / (options.case + '.png'), MAX_FILE_BYTES)
    trial = json.loads(read_bounded(REPLAY_RECORD, 1024 * 1024), object_pairs_hook=unique)
    identity, text = replay(trial, options.case, pixels, options.reader)
    write_review(options.output, review_html(identity, pixels, text, options.ui))
    return dict(identity, status='review_ready')


def summarize(trial):
    outputs = trial['transcriptions']
    if set(outputs) != set(ENGINES):
        raise ValueError('incomplete_engine_set')
    if set(trial['sha256']) != {p['id'] for p in cases()} or len(set(trial['sha256'].values())) != 100:
        raise ValueError('incomplete_page_set')
    return {engine: score(outputs[engine]) for engine in ENGINES}


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('generate', 'fast', 'best', 'score', 'summarize', 'review'))
    parser.add_argument('path', type=Path, help='Image directory, single transcription for score or trial JSON for summarize')
    parser.add_argument('--models', type=Path)
    parser.add_argument('--case', help='Fictional page ID for review, e.g. p013')
    parser.add_argument('--reader', choices=ASSISTED_READERS, default=DEFAULT_ASSISTED_READER,
                        help='Recorded assisted OCR reader (default: %(default)s)')
    parser.add_argument('--ui', choices=('en', 'fr', 'ro', 'ru'), default='en')
    parser.add_argument('--output', type=Path, help='New local HTML review file')
    args = parser.parse_args()
    if args.action == 'generate':
        result = generate(args.path)
    elif args.action == 'review':
        if not args.case or not args.output:
            parser.error('review requires --case and --output')
        try:
            result = review_recorded(args)
        except FileExistsError:
            parser.error('output_exists')
        except (ValueError, KeyError, TypeError, AttributeError, OSError):
            parser.error('Recorded review unavailable. Check the original fixture, reader and output path.')
    elif args.action == 'summarize':
        result = summarize(json.loads(args.path.read_text(), object_pairs_hook=unique))
    elif args.action == 'score':
        result = score(json.loads(args.path.read_text(), object_pairs_hook=unique))
    else:
        if not args.models:
            parser.error('--models is required to run Tesseract')
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / 'blind'
            hashes = generate(directory)
            if any(hashlib.sha256((args.path / (key + '.png')).read_bytes()).hexdigest() != expected
                   for key, expected in hashes.items()):
                raise ValueError('fixture_mismatch')
            raw, corrected, cleaned = classic(directory, args.models, args.action)
            result = {'raw': raw, 'turned': corrected, 'prepared': cleaned}
    print(json.dumps(result, ensure_ascii=False, indent=2))
