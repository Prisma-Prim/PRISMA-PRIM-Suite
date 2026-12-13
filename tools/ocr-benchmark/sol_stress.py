"""Sol 6.2 field extraction experiment on a second set of fictional forms."""
from datetime import date, timedelta
from pathlib import Path
import hashlib
import json
import random

HERE = Path(__file__).resolve().parent
STYLES = (
    'standard', 'bold', 'grid', 'two-columns', 'mixed-language',
    'quarter-turn', 'upside-down', 'skew', 'faded', 'negative',
    'low-resolution', 'blur', 'speckle', 'jpeg', 'stamped',
    'long-numbers', 'lookalikes', 'date-formats', 'old-values', 'other-counts',
    'empty-field', 'omitted-field', 'redaction', 'truncated', 'no-targets',
)
LABELS = {
    'ro': ('Denumire juridică', 'Cod fiscal', 'Data auditului', 'Angajați',
           'Schimburi', 'Data emiterii', 'Referință', 'Anterior', 'Actual', 'ETP', 'Vizitatori'),
    'ru': ('Юридическое название', 'ИНН', 'Дата аудита', 'Сотрудники',
           'Смены', 'Дата выдачи', 'Ссылка', 'Прежнее', 'Текущее', 'ЭПЗ', 'Посетители'),
}
NAMES = {
    'ro': ('Grădina Șoim Țesături Viță Măslin Stână Mărțișor Pâine Răsărit Pârâu',
           'Iași Chișinău Bălți Mureș Orăștie Nord Sud Călărași Galați Chișinăului'),
    'ru': ('Колос Сырьё Зёрна Мельница Молоко Облако Тёплый Край Вишня Ткач',
           'Минск Луч Сад Рассвет Восход Запад Озеро Город Лес Долина'),
}
FIELDS = ('name', 'code', 'date', 'staff')


def cases():
    rng = random.Random(925701)
    pages = []
    days = rng.sample(range(900), 500)
    for lang in LABELS:
        names = NAMES[lang]
        for style in STYLES:
            for i in range(10):
                alias = ''.join(rng.choices('IO01B8S5' if style == 'lookalikes' else 'ABCDEFGHJKLMNPRST', k=4))
                name = ' '.join(rng.choice(pool.split()) for pool in names) + ' ' + alias
                n = rng.choice((16, 18, 19)) if style == 'long-numbers' else rng.choice((10, 12, 13))
                code = '0' + ''.join(rng.choices('0123456789', k=n-1))
                day = date(2025, 1, 1) + timedelta(days=days.pop())
                fmt = ('%Y-%m-%d', '%d/%m/%Y', '%d-%m-%y')[i % 3] if style == 'date-formats' else '%d.%m.%Y'
                staff = str(rng.randint(8, 3207))
                visible = [name, code, day.strftime(fmt), staff]
                truth = visible.copy()
                hidden = None
                if style in ('empty-field', 'omitted-field', 'redaction', 'truncated'):
                    hidden = (i + STYLES.index(style)) % 4
                    truth[hidden] = None
                if style == 'no-targets':
                    truth = [None] * 4
                pages.append(dict(lang=lang, style=style, visible=visible, truth=truth, hidden=hidden,
                                  seed=rng.getrandbits(32), issued=(day - timedelta(days=27)).strftime(fmt),
                                  reference=f'Q-{rng.randrange(10**8):08d}'))
    rng.shuffle(pages)
    return [dict(page, id=f's{i:03}') for i, page in enumerate(pages, 1)]


def render(p):
    from PIL import Image, ImageDraw, ImageFont, ImageFilter
    from io import BytesIO
    rng = random.Random(p['seed'])
    style, lang = p['style'], p['lang']
    labels = LABELS[lang]
    other = LABELS['ru' if lang == 'ro' else 'ro']
    ink, paper = ('white', '#192235') if style == 'negative' else ('#151a22', 'white')
    if style == 'faded':
        ink, paper = '#c1c1c1', '#eeeeee'
    fonts = HERE.parents[1] / 'apps/api/src/commercial-pdf/assets'
    font_name = 'DejaVuSans-Bold.ttf' if style == 'bold' else 'DejaVuSans.ttf'
    font = ImageFont.truetype(str(fonts / font_name), rng.randint(18, 22))
    small = ImageFont.truetype(str(fonts / 'DejaVuSans.ttf'), 16)
    width = 758
    image = Image.new('RGB', (width, 390), paper)
    draw = ImageDraw.Draw(image)
    heading = rng.choice(('Cerere', 'Plan de audit', 'Raport', 'Anexă') if lang == 'ro'
                         else ('Заявка', 'План аудита', 'Отчёт', 'Приложение'))
    draw.text((22, 14), heading + '   /   ' + p['reference'], fill=ink, font=font)
    draw.line((20, 51, width-20, 51), fill=ink, width=2)
    indices = list(range(4))
    rng.shuffle(indices)
    if style == 'no-targets':
        indices = []
    if style == 'omitted-field':
        indices.remove(p['hidden'])
    if style == 'old-values':
        for x, label in ((308, labels[7]), (537, labels[8])):
            draw.text((x, 59), label, font=small, fill=ink)
    for j, i in enumerate(indices):
        label = (other if style == 'mixed-language' and j % 2 else labels)[i]
        value = p['visible'][i]
        y = 89 + j * 50
        x = 312
        if style == 'grid':
            draw.rectangle((19, y-10, 737, y+40), outline=ink, width=2)
            draw.line((290, y-10, 290, y+40), fill=ink, width=2)
        if style == 'two-columns':
            x, y = 24 + j % 2 * 366, 69 + (j // 2) * 112
            draw.text((x, y), label, font=small, fill=ink)
            y += 33
        else:
            caption = label + ('' if style == 'grid' else ':')
            draw.text((25, y), caption, font=font if font.getlength(caption) < 260 else small, fill=ink)
        face = font
        if style == 'old-values':
            old = (value.replace(value[-4:], 'XYZA'), value[:-1] + str((int(value[-1])+1) % 10)
                   if i == 1 else '', p['issued'], str(int(p['visible'][3]) + 3))[i]
            face = ImageFont.truetype(str(fonts / font_name), 14)
            draw.text((x, y), old, font=face, fill=ink)
            x = 537
        if i == p['hidden']:
            if style == 'redaction':
                draw.rectangle((x, y-2, x+210, y+30), fill=ink)
            if style == 'truncated':
                draw.text((x, y), value[:max(1, len(value)//2)], font=font, fill=ink)
                draw.rectangle((x + round(font.getlength(value[:max(1, len(value)//2)])), y-3,
                                736, y+33), fill='#404040')
        else:
            if x+face.getlength(value) > (x+350 if style == 'two-columns' else 738):
                face = ImageFont.truetype(str(fonts / font_name), 12 if style == 'old-values' else 17)
            if x+face.getlength(value) > (x+356 if style == 'two-columns' else 750):
                raise ValueError('overflow ' + p['id'])
            draw.text((x, y), value, font=face, fill=ink)
    extras = [(labels[4], str(rng.randint(1, 4))), (labels[5], p['issued'])]
    if style in ('other-counts', 'no-targets'):
        extras.extend([(labels[9], f"{int(p['visible'][3])-3},5"), (labels[10], str(rng.randint(6, 199)))])
    for j, (key, value) in enumerate(extras):
        draw.text((25 + (j%2)*360, 302 + (j//2)*32), f'{key}: {value}', font=small, fill=ink)
    if style == 'stamped':
        x,y = rng.randrange(289, 432), rng.randrange(89, 190)
        draw.ellipse((x,y,x+203,y+108), outline='#576a9a', width=4)
        draw.text((x+44,y+45), 'EXEMPLU' if lang == 'ro' else 'ОБРАЗЕЦ', font=font, fill='#59668c')
    if style in ('skew', 'quarter-turn', 'upside-down'):
        angle = {'skew': rng.choice((-6, -3, 5)), 'quarter-turn': rng.choice((90, 270)), 'upside-down': 180}
        image = image.rotate(angle[style], expand=True, resample=Image.Resampling.BICUBIC, fillcolor='white')
    if style == 'low-resolution':
        w = rng.randrange(244, 337)
        image = image.resize((w, round(w * 390 / width)), Image.Resampling.BILINEAR)
    if style == 'blur':
        image = image.filter(ImageFilter.GaussianBlur(rng.uniform(1.4, 2.4)))
    if style == 'speckle':
        for _ in range(11800):
            v = rng.randrange(256)
            image.putpixel((rng.randrange(width),rng.randrange(image.height)), (v,v,v))
    if style == 'jpeg':
        stream = BytesIO()
        image.save(stream, format='JPEG', quality=rng.randint(4, 12))
        stream.seek(0)
        image = Image.open(stream).convert('RGB')
    return image


def generate(directory):
    from PIL import __version__
    if __version__ != '12.3.0':
        raise ValueError('pillow_version_mismatch')
    directory.mkdir(exist_ok=False)
    hashes = {}
    for page in cases():
        path = directory / (page['id'] + '.png')
        render(page).save(path)
        hashes[page['id']] = hashlib.sha256(path.read_bytes()).hexdigest()
    return hashes


def outcome(truth, observed):
    if observed is not None and (not isinstance(observed, str) or not observed.strip() or len(observed) > 160):
        raise ValueError('invalid_field')
    if truth is None:
        return 'abstained' if observed is None else 'unsupported'
    if observed is None:
        return 'omitted'
    from metrics import normalize
    return 'matched' if normalize(truth) == normalize(observed) else 'wrong'


def score(observed):
    population = cases()
    if not isinstance(observed, dict) or set(observed) != {p['id'] for p in population}:
        raise ValueError('incomplete_trial')
    result = {'errors': []}
    empty = dict(matched=0, wrong=0, omitted=0, abstained=0, unsupported=0)
    for p in population:
        fields = observed[p['id']]
        if not isinstance(fields, list) or len(fields) != 4:
            raise ValueError('invalid_response')
        counts = empty.copy()
        for key, truth, value in zip(FIELDS, p['truth'], fields):
            category = outcome(truth, value)
            counts[category] += 1
            by_field = result.setdefault(key, empty.copy())
            by_field[category] += 1
            if category not in ('matched', 'abstained'):
                result['errors'].append(dict(page=p['id'], lang=p['lang'], style=p['style'], field=key,
                                             type=category, expected=truth, observed=value))
        for group in ('all', p['lang'], p['style']):
            totals = result.setdefault(group, dict(**empty, pages=0, exactPages=0))
            totals['pages'] += 1
            totals['exactPages'] += int(counts['matched'] + counts['abstained'] == 4)
            for key, number in counts.items():
                totals[key] += number
    return result


def cross_check(responses, readings):
    """Flag non-null values lacking a second literal reading, without using the answer key."""
    from metrics import critical_metrics
    if set(readings) != set(responses):
        raise ValueError('incomplete_local_readings')
    flags = {}
    for key, fields in responses.items():
        flags[key] = [value is not None and not critical_metrics([value], readings[key])['matched']
                      for value in fields]
    return flags


def second_read(directory, models, hashes):
    from benchmark import infer
    from metrics import parse_tsv
    from PIL import Image
    import shutil
    import subprocess
    import time
    import tempfile
    facts = json.loads((HERE / 'models.json').read_text())
    binary = shutil.which('tesseract')
    if not binary or subprocess.check_output([binary, '--version']).decode().splitlines()[0] != facts['engineVersion']:
        raise ValueError('engine_version_mismatch')
    for lang in ('ron', 'rus'):
        if hashlib.sha256((models / (lang + '.traineddata')).read_bytes()).hexdigest() != facts['configurations']['fast'][lang]:
            raise ValueError('model_hash_mismatch')
    result = {}
    with tempfile.TemporaryDirectory() as work:
        path = Path(work) / 'page.png'
        for page in cases():
            key = page['id']
            data = (directory / (key + '.png')).read_bytes()
            if hashlib.sha256(data).hexdigest() != hashes[key]:
                raise ValueError('page_mismatch')
            path.write_bytes(data)
            lang = {'ro': 'ron', 'ru': 'rus'}[page['lang']]
            status, tsv = infer(binary, path, models, lang, time.monotonic() + 15, {'stop': False})
            if status['status'] != 'completed':
                raise ValueError('inference_incomplete')
            with Image.open(path) as image:
                result[key] = ' '.join(word['text'] for word in parse_tsv(tsv, image.size))
    return result


def compare_identity(first, second):
    """Compare without access to the labels. Agreement carries no approval."""
    from metrics import normalize
    if set(first) != set(second):
        raise ValueError('incomplete_second_pass')
    signals = {}
    for key, fields in first.items():
        check = second[key]
        if not isinstance(check, list) or len(check) != 2:
            raise ValueError('invalid_identity_pair')
        signals[key] = []
        for a, b in zip(fields[:2], check):
            if b is not None and (not isinstance(b, str) or not b.strip() or len(b) > 160):
                raise ValueError('invalid_identity_field')
            if a is None or b is None:
                signal = 'unavailable'
            elif normalize(a) == normalize(b):
                signal = 'agrees'
            else:
                signal = 'conflict'
            signals[key].append(signal)
    return signals


def identity_report(record):
    from collections import Counter
    signals = compare_identity(record['responses'], record['identityCheck'])
    counts = Counter()
    unresolved = []
    for p in cases():
        key = p['id']
        for field, a, b, expected, signal in zip(FIELDS, record['responses'][key],
                                                record['identityCheck'][key], p['truth'], signals[key]):
            first, second = outcome(expected, a), outcome(expected, b)
            counts[signal] += 1
            counts['second_' + second] += 1
            if first in ('wrong', 'unsupported', 'omitted'):
                counts['firstError_' + signal] += 1
            if first == 'matched' and signal != 'agrees':
                counts['correctButFlagged'] += 1
            if signal != 'agrees' and (a is not None or b is not None):
                unresolved.append(dict(page=key, field=field, first=a, second=b, signal=signal))
    return dict(counts=counts, differences=unresolved)


def summarize(record):
    from vision_trial import DEFAULT_ASSISTED_READER
    if record.get('schema') != 'fictional-sol-stress/v1' or record.get('model') != DEFAULT_ASSISTED_READER:
        raise ValueError('unknown_trial')
    hashes = record['sha256']
    if (set(hashes) != set(record['responses']) or len(set(hashes.values())) != 500
            or any(len(v) != 64 or set(v) - set('0123456789abcdef') for v in hashes.values())):
        raise ValueError('invalid_hashes')
    result = score(record['responses'])
    flags = cross_check(record['responses'], record['localFast'])
    for error in result['errors']:
        error['flagged'] = flags[error['page']][FIELDS.index(error['field'])]
    result['secondRead'] = dict(flaggedValues=sum(sum(row) for row in flags.values()),
                                flaggedPages=sum(any(row) for row in flags.values()),
                                errorsFlagged=sum(e['flagged'] for e in result['errors']))
    result['identityCheck'] = identity_report(record)
    return result


if __name__ == '__main__':
    import argparse
    from vision_trial import unique
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('generate', 'summarize', 'second-read'))
    parser.add_argument('path', type=Path)
    parser.add_argument('--models', type=Path, help='Pinned fast weights')
    args = parser.parse_args()
    if args.action == 'generate':
        result = generate(args.path)
    elif args.action == 'second-read':
        if not args.models:
            parser.error('--models is required')
        record = HERE.parents[1] / 'docs/qualification/local-ocr/sol-stress.json'
        result = second_read(args.path, args.models, json.loads(record.read_text())['sha256'])
    else:
        result = summarize(json.loads(args.path.read_text(), object_pairs_hook=unique))
    print(json.dumps(result, indent=2, ensure_ascii=False))
