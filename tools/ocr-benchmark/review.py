"""Prepare one fictional PNG or PDF page for offline review. Never modifies the original."""
import argparse
import base64
import hashlib
import html
import io
import json
import os
from pathlib import Path
import re
import resource
import secrets
import shutil
import signal
from string import Template
import struct
import subprocess
import sys
import tempfile
import time
import warnings

from benchmark import (MAX_CASE_SECONDS, MAX_FILE_BYTES, MAX_PIXELS, child_limits,
                       infer, read_bounded)
from metrics import parse_tsv

HERE = Path(__file__).resolve().parent
LANGUAGES = {'ro': 'ron', 'ru': 'rus'}
MAX_PDF_BYTES = 25 * 1024 * 1024


class InvalidInput(Exception):
    """Only fixed status codes cross the command boundary."""


def pdf_limits():
    # Node's TypeScript loader reserves a large address range for WebAssembly.
    child_limits(8 * 1024**3)
    resource.setrlimit(resource.RLIMIT_DATA, (2 * 1024**3, 2 * 1024**3))


def prepare_page(source, data, page, image):
    if not 1 <= page <= 200:
        raise InvalidInput('invalid_page')
    if source.suffix.lower() == '.png' and data.startswith(b'\x89PNG\r\n\x1a\n'):
        if page != 1:
            raise InvalidInput('invalid_page')
        image.write_bytes(data)
        return data
    if source.suffix.lower() != '.pdf' or not data.startswith(b'%PDF-'):
        raise InvalidInput('unsupported_input')
    # Incremental updates may repeat %%EOF. A fresh header after it starts another PDF.
    if not data.rstrip().endswith(b'%%EOF') or re.search(rb'[\r\n]%%EOF\s*%PDF-\d\.\d', data):
        raise InvalidInput('unreadable_pdf_page')
    native = subprocess.run(
        ['node', '--max-old-space-size=256', '--disable-wasm-trap-handler',
         str(HERE.parents[1] / 'scripts/ocr-review-pdf.mjs'), str(page), str(image)],
        input=data, timeout=25, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        preexec_fn=pdf_limits)
    if native.returncode == 0:
        return None
    if native.returncode != 3:
        raise InvalidInput('unreadable_pdf_page')
    return read_bounded(image, MAX_FILE_BYTES)


def check_png_end(data):
    # Pillow stops at the first IEND without verifying that chunk or trailing bytes.
    offset = 8  # PNG signature
    while offset + 12 <= len(data):
        length, kind = struct.unpack_from('>I4s', data, offset)
        if kind == b'IEND':
            if data[offset:] == bytes.fromhex('00000000 49454e44 ae426082'):
                return
            break
        offset += length + 12  # length, type, payload and CRC
    raise InvalidInput('invalid_image')


def validate_image(data):
    from PIL import Image
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error')
            with Image.open(io.BytesIO(data), formats=['PNG']) as image:
                if max(image.size) > 4000 or image.width * image.height > MAX_PIXELS:
                    raise InvalidInput('invalid_image')
                image.verify()
            with Image.open(io.BytesIO(data), formats=['PNG']) as image:
                if image.is_animated or image.getexif().get(274, 1) != 1:
                    raise InvalidInput('invalid_image')
                image.load()
                return image.size
    except (OSError, EOFError, ValueError, SyntaxError, struct.error,
            Image.DecompressionBombError, Warning) as error:
        raise InvalidInput('invalid_image') from error


def prepare_tesseract(models, model, temporary, variant):
    name = f'{model}.traineddata'
    try:
        weight = read_bounded(models / name, 32 * 1024 * 1024)
    except FileNotFoundError as error:
        raise InvalidInput('model_missing') from error
    facts = json.loads((HERE / 'models.json').read_bytes())
    digest = hashlib.sha256(weight).hexdigest()
    if digest != facts['configurations'][variant][model]:
        raise InvalidInput('model_hash_mismatch')
    (temporary / name).write_bytes(weight)
    binary = shutil.which('tesseract')
    if not binary:
        raise InvalidInput('tesseract_unavailable')
    version = subprocess.run([binary, '--version'], capture_output=True, timeout=5)
    if version.returncode or version.stdout.splitlines()[:1] != [facts['engineVersion'].encode()]:
        raise InvalidInput('tesseract_unavailable')
    return binary, dict(engineVersion=facts['engineVersion'], model=model,
                        variant=variant, modelSha256=digest)


def recognize(binary, image, model, size):
    control = {'stop': False}

    def stop(_signum, _frame):
        control['stop'] = True

    previous = {s: signal.signal(s, stop) for s in (signal.SIGINT, signal.SIGTERM)}
    try:
        observation, tsv = infer(binary, image, image.parent, model,
                                 time.monotonic() + MAX_CASE_SECONDS, control)
    finally:
        for signum, handler in previous.items():
            signal.signal(signum, handler)
    if tsv is None:
        return observation['status'], None
    words = parse_tsv(tsv, size)
    if not any(char.isalnum() for word in words for char in word['text']):
        return 'unreadable_page', None
    lines = []
    bottom = 0
    for word in words:
        _, top, _, height = word['box']
        if top >= bottom:
            lines.append([])
        lines[-1].append(word['text'])
        bottom = top + height
    text = '\n'.join(' '.join(line) for line in lines)
    if len(text.encode('utf-16-le')) // 2 > 16000:
        return 'text_limit', None
    return 'review_ready', text


def review_html(identity, pixels, suggestion, ui):
    copy = json.loads((HERE / 'review-copy.json').read_text(encoding='utf-8'))[ui]
    template = Template((HERE / 'review.html').read_text(encoding='utf-8'))
    if 'trialCase' in identity:
        reader = (copy['recorded'], identity['model'], identity['trialCase'])
    else:
        reader = (identity['engineVersion'], identity['variant'], identity['model'])
    return template.substitute(**identity, **copy, ui=ui, nonce=secrets.token_urlsafe(),
                               reader=html.escape(' · '.join(reader)),
                               identityJson=html.escape(json.dumps(identity)),
                               pixels=base64.b64encode(pixels).decode('ascii'),
                               suggestion=html.escape(suggestion))


def review(options, temporary):
    if options.output.suffix.lower() != '.html':
        raise InvalidInput('html_output_required')
    if options.output.exists():
        raise InvalidInput('output_exists')
    source_limit = MAX_PDF_BYTES if options.source.suffix.lower() == '.pdf' else MAX_FILE_BYTES
    try:
        data = read_bounded(options.source, source_limit)
    except (OSError, ValueError) as error:
        raise InvalidInput('invalid_source') from error
    if not data:
        raise InvalidInput('invalid_source')
    identity = {'sourceSha256': hashlib.sha256(data).hexdigest(),
                'page': options.page, 'language': options.language}
    image = temporary / 'page.png'
    pixels = prepare_page(options.source, data, options.page, image)
    if pixels is None:
        return 0, dict(identity, status='skipped_native_text')

    check_png_end(pixels)
    model = LANGUAGES[options.language]
    try:
        binary, reader = prepare_tesseract(options.models, model, temporary, options.variant)
    except InvalidInput as error:
        return 2, dict(identity, status=str(error), model=model)
    size = validate_image(pixels)
    status, suggestion = recognize(binary, image, model, size)
    if suggestion is None:
        return 1, dict(identity, status=status)
    identity.update(reader)
    page = review_html(identity, pixels, suggestion, options.ui)
    write_review(options.output, page)
    return 0, dict(identity, status=status)


def write_review(output, page):
    # Expose only complete output. Link cannot replace an earlier review.
    with tempfile.NamedTemporaryFile(dir=output.parent) as staged:
        staged.write(page.encode('utf-8'))
        staged.flush()
        os.link(staged.name, output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--page', type=int, required=True)
    parser.add_argument('--language', choices=LANGUAGES, required=True)
    parser.add_argument('--ui', choices=('en', 'fr', 'ro', 'ru'), default='en')
    parser.add_argument('--models', type=Path, required=True,
                        help='Directory holding pinned language files for the selected variant')
    parser.add_argument('--variant', choices=('best', 'fast'), default='best',
                        help='Use best by default. Fast requires an explicit selection.')
    parser.add_argument('--output', type=Path, required=True, help='New local .html file')
    options = parser.parse_args()
    try:
        # Keep parent raster decoding and result parsing bounded too. A soft
        # limit leaves the PDF child room for Node's separate address budget.
        for key, limit in [(resource.RLIMIT_AS, 1024**3), (resource.RLIMIT_CPU, 20)]:
            soft, hard = resource.getrlimit(key)
            if soft == resource.RLIM_INFINITY or soft > limit:
                resource.setrlimit(key, (limit, hard))
        with tempfile.TemporaryDirectory(prefix='ocr-review-') as temporary:
            code, result = review(options, Path(temporary))
    except InvalidInput as error:
        code, result = 2, {'status': str(error)}
    except FileExistsError:
        code, result = 2, {'status': 'output_exists'}
    except subprocess.TimeoutExpired:
        code, result = 2, {'status': 'preparation_timeout'}
    except (OSError, ValueError, ImportError, MemoryError, subprocess.SubprocessError):
        code, result = 2, {'status': 'invalid_input_or_environment'}
    print(json.dumps(result))
    return code


if __name__ == '__main__':
    sys.exit(main())
