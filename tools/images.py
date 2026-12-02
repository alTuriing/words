"""Подбор картинок к готовому набору из Openverse (изображения со свободными лицензиями).

Запуск:  python tools/images.py            — искать (с кэшем) и скачать всё, чего ещё нет
         python tools/images.py --sheet    — собрать листы-превью для просмотра глазами
Выбор другой картинки: PICK[n] = номер результата поиска (0 — первый), затем удалить файл и запустить снова.
"""
import html, json, sys, time, urllib.parse, urllib.request
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SET = ROOT / 'sets' / 'quizlet-1.txt'
OUT = ROOT / 'sets' / 'img' / 'quizlet-1'
CACHE = Path(__file__).resolve().parent / 'cache'
UA = {'User-Agent': 'words-flashcards/1.0 (personal study app)'}

# Что искать для каждого слова (по порядку набора). Для абстрактных — понятный образ.
QUERIES = [
    'ancient relic artifact', 'smoked herring', 'first aid kit', 'deer', 'arrow in target',
    'plague doctor mask', 'liquid foundation makeup', 'poppy seed bun', 'reading pile of books', 'handing cup of coffee',
    'shopping receipt', 'hunched posture', 'forgetful thinking', 'coins jar', 'tip jar',
    'raised hand', 'question mark', 'lego bricks', 'peasants painting', 'cabbage',
    'buckwheat porridge', 'morning routine', 'floppy disk', 'measuring tape', 'chess pawn',
    'file folder', 'fresh newspaper', 'pedestrian walking past', 'growing plant coins', 'lifebuoy',
    'kneeling knight', 'storyboard', 'pike fish', 'piggy bank', 'sparrow',
    'thumbs up', 'burnt toast', 'stamp collection', 'domino effect', 'gargoyle',
    'judas kiss', 'fishing lure', 'surprised face', 'spilled coffee', 'judge gavel',
    'garden gnome', 'single red apple', 'sulking child', 'japanese bow greeting', 'planner',
    'umbrella rain', 'compass', 'road distance sign', 'teal color', 'repair tools',
    'referee whistle', 'mind the gap', 'baby bird nest', 'writing a note', 'memorial candle',
    'moose', 'fortress', 'cliff jump', 'high jump', 'handshake',
    'parliament building', 'highlighter', 'high five', 'ceiling', 'headache',
]
PICK = {12: 7, 19: 4, 20: 1, 30: 3, 46: 1, 48: 1, 54: 3, 60: 4, 65: 3, 67: 5, 68: 1, 27: 7, 49: 2, 58: 2, 59: 2}  # n (с 1) → номер результата, если первый не подошёл


def terms():
    return [line.split('\t')[0] for line in SET.read_text(encoding='utf-8').splitlines() if line.strip()]


def search(n, q):
    f = CACHE / f'{n:02}.json'
    if f.exists():
        return json.loads(f.read_text(encoding='utf-8'))
    url = 'https://api.openverse.org/v1/images/?' + urllib.parse.urlencode({'q': q, 'page_size': 12})
    data = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
    f.write_text(json.dumps(data['results'], ensure_ascii=False), encoding='utf-8')
    time.sleep(3.5)  # анонимный лимит Openverse — не чаще ~20 запросов в минуту
    return data['results']


def fetch_image(url):
    raw = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
    im = Image.open(BytesIO(raw)).convert('RGB')
    im.thumbnail((400, 400))  # на экране карточки картинка не больше ~200pt — 400px хватает и не забивает память
    return im


def main():
    CACHE.mkdir(exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    ts = terms()
    assert len(ts) == len(QUERIES) == 70, (len(ts), len(QUERIES))
    credits = json.loads((OUT / 'credits.json').read_text(encoding='utf-8')) if (OUT / 'credits.json').exists() else {}
    for n, (term, q) in enumerate(zip(ts, QUERIES), 1):
        dst = OUT / f'{n:02}.jpg'
        if dst.exists():
            continue
        results = search(n, q)
        for r in results[PICK.get(n, 0):]:
            try:
                fetch_image(r['url']).save(dst, 'JPEG', quality=75, optimize=True)
            except Exception as e:  # битая ссылка — берём следующий результат
                print(f'  {n:02} пропуск: {e}')
                continue
            credits[f'{n:02}'] = {'term': term, 'title': r.get('title'), 'creator': r.get('creator'),
                                  'license': f"CC {r.get('license', '').upper()} {r.get('license_version') or ''}".strip(),
                                  'source': r.get('foreign_landing_url')}
            print(f'{n:02} {term:<24} ← {q}')
            break
        else:
            print(f'{n:02} {term}: НЕ НАЙДЕНО')
    (OUT / 'credits.json').write_text(json.dumps(credits, ensure_ascii=False, indent=1), encoding='utf-8')
    # Перечень для приложения: слово → файл (по слову, а не по порядку — набор мог измениться).
    (OUT / 'index.json').write_text(json.dumps({ts[n - 1]: f'{n:02}.jpg' for n in range(1, 71) if (OUT / f'{n:02}.jpg').exists()},
                                               ensure_ascii=False, indent=1), encoding='utf-8')
    # Авторы и лицензии — лицензии CC требуют указывать источник.
    esc = lambda s: html.escape(str(s or ''))
    rows = ''.join(f'<li><img src="{k}.jpg" alt=""><span><b>{esc(v["term"])}</b> — «{esc(v["title"])}», {esc(v["creator"]) or "автор не указан"}, '
                   f'{esc(v["license"])}, <a href="{esc(v["source"])}">источник</a></span></li>' for k, v in sorted(credits.items()))
    (OUT / 'credits.html').write_text(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>Авторы картинок</title><style>body{font:16px -apple-system,sans-serif;margin:16px;max-width:700px}'
        'ul{padding:0}li{margin:10px 0;list-style:none;display:grid;grid-template-columns:56px 1fr;gap:10px;align-items:center}img{width:56px;height:56px;object-fit:cover;border-radius:8px}</style>'
        f'<h1>Авторы картинок</h1><p>Картинки найдены через Openverse, все под свободными лицензиями Creative Commons.</p><ul>{rows}</ul>',
        encoding='utf-8')


def sheet():
    ts = terms()
    font = ImageFont.truetype('arial.ttf', 18)
    for page in range(0, 70, 20):
        canvas = Image.new('RGB', (5 * 220, 4 * 250), 'white')
        d = ImageDraw.Draw(canvas)
        for i, n in enumerate(range(page + 1, min(page + 21, 71))):
            x, y = (i % 5) * 220, (i // 5) * 250
            p = OUT / f'{n:02}.jpg'
            if p.exists():
                im = Image.open(p)
                im.thumbnail((210, 210))
                canvas.paste(im, (x + 5, y + 5))
            d.text((x + 5, y + 220), f'{n:02} {ts[n - 1]}', fill='black', font=font)
        canvas.save(CACHE / f'sheet-{page // 20 + 1}.jpg', quality=80)
        print(CACHE / f'sheet-{page // 20 + 1}.jpg')


if __name__ == '__main__':
    sheet() if '--sheet' in sys.argv else main()
