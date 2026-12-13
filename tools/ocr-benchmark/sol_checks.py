"""Cross-check recorded synthetic Sol outputs on the same local images. No upload."""
import hashlib
import json
from pathlib import Path
import tempfile

from sol_stress import HERE, cases, score
from vision_trial import DEFAULT_ASSISTED_READER, unique

RECORD = HERE.parents[1] / 'docs/qualification/local-ocr/sol-stress.json'


def easy_read(directory, models, lang, *, standard=False):
    """Reuse a single CPU reader per language. Only accept the fixed fictional images."""
    from importlib.metadata import version
    import cv2
    import easyocr
    import numpy as np
    import torch

    facts = json.loads((HERE / 'models.json').read_text())['configurations']['easyocr']
    for package, expected in facts['runtime'].items():
        if version(package) != expected:
            raise ValueError('runtime_mismatch')
    for file, entry in facts['weights'].items():
        if hashlib.sha256((models / file).read_bytes()).hexdigest() != entry['sha256']:
            raise ValueError('model_hash_mismatch')
    cv2.setNumThreads(1)
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
    hashes = json.loads(RECORD.read_text(), object_pairs_hook=unique)['sha256']
    result = {}
    with tempfile.TemporaryDirectory() as work:
        reader = easyocr.Reader([lang, 'en'], gpu=False, model_storage_directory=str(models),
                                user_network_directory=work, download_enabled=False, verbose=False, quantize=standard)
        if not standard:
            for network in (reader.detector, reader.recognizer):
                if (any('quantized' in type(m).__module__ for m in network.modules())
                        or any(p.dtype != torch.float32 for p in network.parameters())):
                    raise ValueError('full_precision_required')
        for page in cases():
            if page['lang'] != lang:
                continue
            key = page['id']
            data = (directory / (key + '.png')).read_bytes()
            if hashlib.sha256(data).hexdigest() != hashes[key]:
                raise ValueError('fixture_mismatch')
            image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE)
            lines = reader.readtext(image, detail=0, paragraph=False, workers=0,
                                    batch_size=1, canvas_size=960, mag_ratio=1.0,
                                    decoder='greedy')
            result[key] = ' '.join(lines)
    return result


def labelled(index, value, text):
    """A narrow context check for these forms. Never infer the column of a table."""
    import re
    from metrics import normalize
    from sol_stress import LABELS

    text = normalize(text)
    if any(caption in text for labels in LABELS.values() for caption in labels[7:9]):
        return False
    label = r'(?<!\w)(?:' + '|'.join(re.escape(labels[index]) for labels in LABELS.values()) + r')\s*:\s*'
    positions = list(re.finditer(label, text))
    if len(positions) != 1:
        return False
    tail = text[positions[0].end():]
    return re.match(re.escape(normalize(value)) + r'(?=$|\s)(?!\s+\d)', tail) is not None


def compare(first, second, tesseract, easyocr, alternate=None):
    """No answer key. Neither local reader can fill in or change the proposed text."""
    from metrics import critical_metrics, normalize
    from sol_stress import FIELDS
    if len(first) != 4 or len(second) != 2:
        raise ValueError('incomplete_readings')
    if alternate is not None and len(alternate) != 4:
        raise ValueError('incomplete_readings')
    rows = []
    for index, (field, value) in enumerate(zip(FIELDS, first)):
        local = [('tesseract', tesseract), ('easyocr', easyocr)]
        matches = [engine for engine, text in local
                   if value is not None and critical_metrics([value], text)['matched']]
        pairs = [engine for engine, text in local
                 if engine in matches and labelled(index, value, text)]
        if value is None:
            reason = 'unavailable'
        elif index < 2 and second[index] is None:
            reason = 'second_unavailable'
        elif index < 2 and normalize(value) != normalize(second[index]):
            reason = 'sol_conflict'
        elif alternate is not None and alternate[index] is None:
            reason = 'second_unavailable'
        elif alternate is not None and normalize(value) != normalize(alternate[index]):
            reason = 'sol_conflict'
        elif not matches:
            reason = 'no_local_match'
        elif len(matches) == 1:
            reason = 'one_local_only'
        elif len(pairs) < 2:
            reason = 'check_context'
        else:
            reason = 'both_labelled'
        rows.append(dict(field=field, status='unverified', suggestion=value,
                         localMatches=matches, labelledMatches=pairs, reason=reason))
    return rows


SCHEMA = 'fictional-local-check/v1'
ENGINE = 'tesseract.js-core/6.1.2'
VARIANTS = ('portableBest', 'portableFast', 'easyFp32', 'easyStandard')


def configuration():
    pins = json.loads((HERE / 'models.json').read_text())['configurations']
    return dict(schema=SCHEMA, model=DEFAULT_ASSISTED_READER, effort='ultra', engine=ENGINE,
                decoder='greedy', modelsSha256=hashlib.sha256(json.dumps(pins, sort_keys=True).encode()).hexdigest())


def validate(record, extra):
    if any(extra.get(k) != v for k, v in configuration().items()):
        raise ValueError('configuration_mismatch')
    if extra.get('sha256') != record['sha256']:
        raise ValueError('fixture_mismatch')
    for variant in VARIANTS:
        readings = extra.get(variant)
        if (not isinstance(readings, dict) or set(readings) != set(record['sha256'])
                or any(not isinstance(text, str) or len(text) > 16000 for text in readings.values())):
            raise ValueError('incomplete_coverage')
    from sol_stress import summarize
    return {'medium': summarize(record), 'ultra': score(extra.get('solUltra'))}


def inspect(record, extra, key, effort):
    tesseract = extra['portableBest'][key]
    easy = extra['easyFp32'][key]
    current, alternate = extra['solUltra'][key], record['responses'][key]
    if effort == 'medium':
        current, alternate = alternate, current
    elif effort != 'ultra':
        raise ValueError('invalid_effort')
    return dict(case=key, sha256=record['sha256'][key], effort=effort, otherEffort=alternate,
                rows=compare(current, record['identityCheck'][key], tesseract, easy, alternate),
                identityCheck=record['identityCheck'][key], portableBest=tesseract, easyFp32=easy)


def evaluate(record, extra, effort):
    from sol_stress import outcome
    from metrics import critical_metrics
    validate(record, extra)
    totals = {}
    counts = dict(omitted=0, abstained=0, wrong=0, matched=0, unsupported=0)
    reasons = {}
    printed = {name: 0 for name in VARIANTS}
    for page in cases():
        key = page['id']
        targets = [v for v in page['truth'] if v is not None]
        for name in VARIANTS:
            printed[name] += critical_metrics(targets, extra[name][key])['matched']
        rows = inspect(record, extra, key, effort)['rows']
        seen = set()
        for row, expected in zip(rows, page['truth']):
            reading = row['suggestion']
            result = outcome(expected, reading)
            counts[result] += 1
            reason = row['reason']
            reasons[reason] = reasons.get(reason, 0) + 1
            if reading is None:
                continue
            matches = row['localMatches']
            tests = {
                'portableBest': 'tesseract' not in matches,
                'portableFast': not critical_metrics([reading], extra['portableFast'][key])['matched'],
                'easyFp32': 'easyocr' not in matches,
                'easyStandard': not critical_metrics([reading], extra['easyStandard'][key])['matched'],
                'neither': not matches,
                'priority': not matches or reason in ('sol_conflict', 'second_unavailable'),
                'allChecks': reason != 'both_labelled',
            }
            for mode, flag in tests.items():
                group = totals.setdefault(mode, dict(flags=0, wrongFlagged=0, correctFlagged=0, pages=0))
                if flag:
                    group['flags'] += 1
                    category = 'correctFlagged' if result == 'matched' else 'wrongFlagged'
                    group[category] += 1
                    seen.add(mode)
        for mode in seen:
            totals[mode]['pages'] += 1
    return dict(sol=counts, reasons=reasons, nonempty=totals, printedLiterals=printed,
                emptyLocalPages={name: sum(not text for text in extra[name].values()) for name in VARIANTS})


def read_portable(directory, reader, variant, record):
    import subprocess
    output = {}
    for page in cases():
        key = page['id']
        path = directory / (key + '.png')
        digest = record['sha256'][key]
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('fixture_mismatch')
        command = ['node', str(reader), str(path), page['lang'], variant]
        process = subprocess.run(command, capture_output=True, timeout=40)
        answer = json.loads(process.stdout, object_pairs_hook=unique)
        if answer == dict(status='unavailable', reason='unreadable_page') and process.returncode == 1:
            output[key] = ''
        elif (process.returncode == 0 and answer['status'] == 'unverified' and answer['sourceSha256'] == digest
              and answer['engine'] == ENGINE and answer['variant'] == variant and answer['language'] == page['lang']):
            output[key] = answer['suggestion']
        else:
            raise ValueError('unexpected_portable_response')
    return output


def image_alerts(size, histogram):
    """Page-level experiment only. A logo can trigger the colour signal too."""
    flags = []
    if sum(histogram[49:]) * 1000 >= size[0] * size[1]:
        flags.append('colour')
    if max(size) < 400:
        flags.append('small')
    return flags


def visual_review(directory, record, extra):
    """Screen the raw page before inspecting either transcription."""
    from io import BytesIO
    from PIL import Image, ImageChops
    from metrics import critical_metrics
    from sol_stress import FIELDS, outcome
    scores = validate(record, extra)
    flags = {}
    for key, digest in record['sha256'].items():
        data = (directory / (key + '.png')).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('fixture_mismatch')
        with Image.open(BytesIO(data)) as page:
            red, green, blue = page.convert('RGB').split()
            high = ImageChops.lighter(ImageChops.lighter(red, green), blue)
            low = ImageChops.darker(ImageChops.darker(red, green), blue)
            signals = image_alerts(page.size, ImageChops.subtract(high, low).histogram())
            if signals:
                flags[key] = signals
    result = dict(flaggedPages=len(flags), alerts=flags)
    for effort, readings in [('medium', record['responses']), ('ultra', extra['solUltra'])]:
        errors = scores[effort]['errors']
        catches = [e for e in errors if e['page'] in flags]
        agreement = [(p['id'], field, value, outcome(truth, value))
                     for p in cases() for field, truth, value in zip(FIELDS, p['truth'], readings[p['id']])
                     if value and critical_metrics([value], extra['portableBest'][p['id']])['matched']]
        combined = [dict(case=k, field=field, outcome=category)
                    for k, field, value, category in agreement
                    if k in flags and not critical_metrics([value], extra['easyFp32'][k])['matched']]
        result[effort] = dict(imageAlertAndEasyMismatch=combined,
                              pagesWithErrorsFlagged=len({e['page'] for e in catches}),
                              wrongFlagged=sum(e['type'] == 'wrong' for e in catches),
                              omissionsFlagged=sum(e['type'] == 'omitted' for e in catches),
                              literalMatches=len(agreement),
                              wrongMatches=[k for k, _, _, v in agreement if v != 'matched'],
                              flaggedMatches=sum(k in flags for k, *_ in agreement))
    return result


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('inspect', 'summarize', 'read', 'portable', 'visual'))
    parser.add_argument('--case')
    parser.add_argument('--effort', choices=('medium', 'ultra'), default='ultra')
    parser.add_argument('--pages', type=Path)
    parser.add_argument('--models', type=Path)
    parser.add_argument('--language', choices=('ro', 'ru'))
    parser.add_argument('--reader', type=Path)
    parser.add_argument('--variant', choices=('best', 'fast'), default='best')
    parser.add_argument('--standard', action='store_true', help='Repeat the EasyOCR comparison baseline')
    args = parser.parse_args()
    record = json.loads(RECORD.read_text(), object_pairs_hook=unique)
    if args.action == 'read':
        if not (args.pages and args.language and args.models):
            parser.error('read requires --pages, --language and --models')
        data = easy_read(args.pages, args.models, args.language, standard=args.standard)
    elif args.action == 'portable':
        if not (args.pages and args.reader):
            parser.error('portable requires --pages and --reader')
        data = read_portable(args.pages, args.reader, args.variant, record)
    else:
        extra = json.loads(RECORD.with_name('sol-checks.json').read_text(), object_pairs_hook=unique)
        if args.action == 'visual':
            if not args.pages:
                parser.error('visual requires --pages')
            data = visual_review(args.pages, record, extra)
        elif args.action == 'summarize':
            data = evaluate(record, extra, args.effort)
            trial = score(extra['solUltra'] if args.effort == 'ultra' else record['responses'])
            data.update(effort=args.effort, exactPages=trial['all']['exactPages'], errors=trial['errors'])
        elif args.case in record['sha256']:
            validate(record, extra)
            data = inspect(record, extra, args.case, args.effort)
        else:
            parser.error('select a case in s001 through s500')
    print(json.dumps(data, ensure_ascii=False, indent=2))
