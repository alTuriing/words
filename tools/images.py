"""Подбор картинок к готовому набору из Openverse (изображения со свободными лицензиями).

Запуск:  python tools/images.py quizlet-2           — искать (с кэшем) и скачать всё, чего ещё нет
         python tools/images.py quizlet-2 --sheet   — собрать листы-превью для просмотра глазами
Что искать — tools/queries/<набор>.json: "queries" — по запросу на каждое слово набора (по порядку),
"pick" — {"n": номер результата}, если первый не подошёл; затем удалить картинку и запустить снова.
"""
import html, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
NAME = next((a for a in sys.argv[1:] if not a.startswith('-')), 'quizlet-1')
SET = ROOT / 'sets' / f'{NAME}.txt'
OUT = ROOT / 'sets' / 'img' / NAME
CACHE = TOOLS / 'cache' / NAME
UA = {'User-Agent': 'words-flashcards/1.0 (personal study app)'}

_cfg = json.loads((TOOLS / 'queries' / f'{NAME}.json').read_text(encoding='utf-8'))
QUERIES = _cfg['queries']  # для абстрактных слов — понятный образ
PICK = {int(k): v for k, v in _cfg.get('pick', {}).items()}


def terms():
    return [line.split('\t')[0] for line in SET.read_text(encoding='utf-8').splitlines() if line.strip()]


_openverse_off = False  # без ключа Openverse даёт 10 поисков в день — дальше ищем на Wikimedia Commons


def openverse(n, q):
    url = 'https://api.openverse.org/v1/images/?' + urllib.parse.urlencode({'q': q, 'page_size': 12})
    for attempt in range(6):
        try:
            data = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
            time.sleep(3.5)  # не чаще ~20 запросов в минуту
            return data['results']
        except urllib.error.HTTPError as e:
            wait = int(e.headers.get('Retry-After') or 60)
            if e.code != 429 or wait > 600 or attempt == 5:
                raise
            print(f'  {n:02} Openverse просит подождать {wait} с')
            time.sleep(wait)


def strip_tags(s):
    return html.unescape(re.sub(r'<[^>]+>', '', str(s or ''))).strip()


def commons(q):
    """Поиск фото на Wikimedia Commons; результат в том же виде, что у Openverse."""
    url = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({
        'action': 'query', 'format': 'json', 'generator': 'search', 'gsrnamespace': 6, 'gsrlimit': 12,
        'gsrsearch': f'{q} filetype:bitmap', 'prop': 'imageinfo', 'iiprop': 'url|extmetadata',
        'iiurlwidth': 500})  # Wikimedia отдаёт только стандартные размеры превью (330, 500, 960…)
    for attempt in range(8):
        try:
            data = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 7:
                raise
            data = {'error': {'code': 'http-429'}}
        if 'error' not in data:  # «поиск перегружен» — это не «ничего не найдено»: ждём и повторяем
            break
        if attempt == 7:
            raise RuntimeError(f'Wikimedia: {data["error"].get("code")}')
        print(f'  Wikimedia занята ({data["error"].get("code")}), жду {15 * (attempt + 1)} с')
        time.sleep(15 * (attempt + 1))
    pages = data.get('query', {}).get('pages', {})
    out = []
    for p in sorted(pages.values(), key=lambda p: p.get('index', 0)):
        ii = (p.get('imageinfo') or [{}])[0]
        meta = ii.get('extmetadata', {})
        if not ii.get('thumburl'):
            continue
        out.append({'url': ii['thumburl'], 'title': strip_tags(meta.get('ObjectName', {}).get('value')) or p['title'][5:],
                    'creator': strip_tags(meta.get('Artist', {}).get('value')),
                    'license': strip_tags(meta.get('LicenseShortName', {}).get('value')), 'license_version': '',
                    'foreign_landing_url': ii.get('descriptionurl')})
    time.sleep(3)  # бережно к чужому серверу
    return out


def get_json(url):
    for attempt in range(6):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 5:
                raise
            wait = min(int(e.headers.get('Retry-After') or 0) or 20 * (attempt + 1), 180)
            print(f'  Википедия просит подождать {wait} с')
            time.sleep(wait)


def wiki(title):
    """Главная картинка статьи английской Википедии (только со свободной лицензией) — без поиска."""
    api = 'https://en.wikipedia.org/w/api.php?'
    pages = get_json(api + urllib.parse.urlencode({'action': 'query', 'format': 'json', 'titles': title, 'redirects': 1,
                                                   'prop': 'pageimages', 'piprop': 'name', 'pilicense': 'free'}))['query']['pages']
    name = next(iter(pages.values())).get('pageimage')
    if not name:
        return []
    info = get_json('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({
        'action': 'query', 'format': 'json', 'titles': f'File:{name}', 'prop': 'imageinfo',
        'iiprop': 'url|extmetadata', 'iiurlwidth': 500}))['query']['pages']
    ii = (next(iter(info.values())).get('imageinfo') or [{}])[0]
    meta = ii.get('extmetadata', {})
    time.sleep(4)  # бережно к чужому серверу
    if not ii.get('thumburl'):
        return []
    return [{'url': ii['thumburl'], 'title': strip_tags(meta.get('ObjectName', {}).get('value')) or name,
             'creator': strip_tags(meta.get('Artist', {}).get('value')),
             'license': strip_tags(meta.get('LicenseShortName', {}).get('value')), 'license_version': '',
             'foreign_landing_url': ii.get('descriptionurl')}]


def search(n, q):
    global _openverse_off
    f = CACHE / f'{n:02}.json'
    if f.exists():
        return json.loads(f.read_text(encoding='utf-8'))
    results = None
    if q.startswith('wiki:'):  # «wiki:Статья» — картинка статьи Википедии
        results = wiki(q[5:])
    elif not _openverse_off:
        try:
            results = openverse(n, q)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            _openverse_off = True
            print('  Openverse исчерпал дневной лимит — дальше ищу на Wikimedia Commons')
    if results is None:
        results = commons(q)
    if results:  # пустой ответ не запоминаем — в другой раз поищем снова
        f.write_text(json.dumps(results, ensure_ascii=False), encoding='utf-8')
    return results


def license_text(r):
    lic = str(r.get('license') or '')
    if not lic or ' ' in lic or lic.lower().startswith(('cc', 'public')):  # Commons даёт уже готовое «CC BY-SA 4.0»
        return lic or 'свободная лицензия'
    return f"CC {lic.upper()} {r.get('license_version') or ''}".strip()


def fetch_image(url):
    raw = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
    im = Image.open(BytesIO(raw)).convert('RGB')
    im.thumbnail((400, 400))  # на экране карточки картинка не больше ~200pt — 400px хватает и не забивает память
    return im


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    ts = terms()
    assert len(ts) == len(QUERIES), f'слов {len(ts)}, запросов {len(QUERIES)} — должно совпадать'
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
                                  'license': license_text(r),
                                  'source': r.get('foreign_landing_url')}
            print(f'{n:02} {term:<24} ← {q}')
            break
        else:
            print(f'{n:02} {term}: НЕ НАЙДЕНО')
    (OUT / 'credits.json').write_text(json.dumps(credits, ensure_ascii=False, indent=1), encoding='utf-8')
    # Перечень для приложения: слово → файл (по слову, а не по порядку — набор мог измениться).
    (OUT / 'index.json').write_text(json.dumps({ts[n - 1]: f'{n:02}.jpg' for n in range(1, len(ts) + 1) if (OUT / f'{n:02}.jpg').exists()},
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
    for page in range(0, len(ts), 20):
        canvas = Image.new('RGB', (5 * 220, 4 * 250), 'white')
        d = ImageDraw.Draw(canvas)
        for i, n in enumerate(range(page + 1, min(page + 21, len(ts) + 1))):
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
