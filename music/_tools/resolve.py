"""Enrich new public track records using public metadata only, no playback or API keys."""
import concurrent.futures
from html.parser import HTMLParser
from pathlib import Path
import json
import re
import sys
import time
import unicodedata
from urllib.parse import quote, urlencode, urlsplit, parse_qs
from urllib.request import Request, urlopen
import chinese
import mb

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / 'matches.json'
USER_AGENT = 'MusicJournal/1.1 (+https://github.com/cwecvchan/cwecvchan.github.io)'
VALID_TRACK = re.compile(r'[a-zA-Z0-9]{22}')


def read(url, json_result=True):
    req = Request(url, headers={'User-Agent': USER_AGENT})
    with urlopen(req, timeout=9) as res:
        ctype = res.headers.get_content_type()
        if not (ctype.startswith('text/') or ctype in ('application/json', 'application/javascript')):
            raise ValueError('metadata expected')
        data = res.read(1200000).decode('utf-8')
        return json.loads(data) if json_result else data


def attempt(name, callback, default=None):
    try:
        return callback()
    except Exception as err:
        # Each catalog is optional. Never copy network error bodies into a public log.
        print(name, type(err).__name__, file=sys.stderr)
        return {} if default is None else default


def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFKC', str(s or '')).casefold() if c.isalnum())


def close_match(track, title, artist, album, duration):
    if norm(title) != norm(track.get('title')) or not norm(artist):
        return 0
    if not norm(track.get('artist')) or norm(track['artist']) != norm(artist):
        return 0
    seconds = track.get('duration')
    if duration and seconds and abs(seconds - duration) > 3:
        return 0
    exact = bool(album and track.get('album') and norm(album) == norm(track['album']))
    if track.get('album') and not exact and not (duration and seconds and norm(title) == norm(album)):
        return 0
    return 2 if exact else 1


def best(items):
    if items:
        high = max(score for score, _, _ in items)
        rows = [(key, result) for score, key, result in items if score == high and score]
        if len(set(key for key, _ in rows)) == 1:
            return rows[0][1]
    return {}


class SongPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.title = ''

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'meta' and a.get('property') == 'og:title':
            self.title = a.get('content', '')
        if tag == 'a' and a.get('href', '').startswith('https://'):
            self.links.append(a['href'])


# Never follow a link from another service. Keep only a bounded platform identifier.
def identify(url):
    if not isinstance(url, str) or len(url) > 2048 or re.search(r'[\x00-\x20\\\x7f]', url):
        return {}
    try:
        parsed = urlsplit(url)
        q = parse_qs(parsed.query, keep_blank_values=True, max_num_fields=64)
    except ValueError:
        return {}
    # Reject credentials, ports, blank or repeated ID parameters. Keep no query
    # string in the output, including tracking tags and possible redirect URLs.
    if parsed.scheme != 'https' or parsed.netloc.lower() != parsed.hostname:
        return {}
    host = parsed.hostname.removeprefix('www.')
    path = parsed.path.removesuffix('/')

    def arg(key):
        values = q.get(key, [])
        return values[0] if len(values) == 1 else ''

    if host == 'geo.music.apple.com':
        host = 'music.apple.com'
    if host == 'music.apple.com' and 'i' in q:
        if re.fullmatch(r'/(?:[a-zA-Z]{2}/)?album/(?:[^/]+/)?[0-9]{5,14}', path) and re.fullmatch(r'[0-9]{5,14}', arg('i')):
            return {'apple': arg('i')}
        return {}
    for domain, endpoint, parameter, key in (
        ('melon.com', '/song/detail.htm', 'songId', 'melon'),
        ('genie.co.kr', '/detail/songInfo', 'xgnm', 'genie'),
    ):
        if host == domain and path == endpoint and re.fullmatch(r'[1-9][0-9]{0,14}', arg(parameter)):
            return {key: arg(parameter)}
    if host in ('music.youtube.com', 'youtube.com') and path == '/watch' and re.fullmatch(r'[\w-]{11}', arg('v'), re.ASCII):
        return {'youtube': arg('v')}
    if host == 'music.amazon.com' and re.fullmatch('/albums/[A-Z0-9]{10}', path) and re.fullmatch('[A-Z0-9]{10}', arg('trackAsin')):
        return {'amazon': path.split('/')[-1] + '.' + arg('trackAsin')}
    if host == 'music.163.com' and path in ('/song', '/m/song') and re.fullmatch(r'[1-9]\d{0,14}', arg('id')):
        return {'netease': arg('id')}
    if parsed.hostname in ('m.music-flo.com', 'www.music-flo.com'):
        match = re.fullmatch(r'/detail/track/([1-9][0-9]{0,14})(?:/details)?', path)
        return {'flo': match[1]} if match else {}
    tidal = ('tidal', r'/(?:browse/)?(?:album/[0-9]+/)?track/([0-9]{1,14})')
    patterns = {
        'music.apple.com': ('apple', r'/(?:\w{2}/)?song/(?:[^/]+/)?(\d{5,14})'),
        'youtu.be': ('youtube', r'/([\w-]{11})'),
        'deezer.com': ('deezer', r'/(?:\w{2}/)?track/(\d{1,14})'),
        'tidal.com': tidal,
        'listen.tidal.com': tidal,
        'music.yandex.ru': ('yandex', r'/(?:album/[1-9][0-9]{0,14}/)?track/([1-9][0-9]{0,14})'),
        'boomplay.com': ('boomplay', r'/songs/([1-9][0-9]{0,14})'),
        'vibe.naver.com': ('vibe', r'/track/([1-9][0-9]{0,14})'),
        'pandora.com': ('pandora', r'/(?:artist/[^/]+/[^/]+/[^/]+/)?(TR:?[A-Za-z0-9]{4,28})'),
        's.awa.fm': ('awa', r'/track/([a-f0-9]{12,32})'),
        'soundcloud.com': ('soundcloud', r'/([\w-]{1,80}/[\w-]{1,160})'),
        'open.qobuz.com': ('qobuz', r'/track/(\d{1,15})'),
        'play.anghami.com': ('anghami', r'/song/(\d{1,15})'),
        'music.bugs.co.kr': ('bugs', r'/track/(\d{1,15})'),
        'kkbox.com': ('kkbox', r'/\w{2}/\w{2}/song/([\w.-]{5,100})'),
        'y.qq.com': ('qq', r'/n/ryqq(?:_v2)?/songDetail/([A-Za-z0-9]{14})'),
    }
    if host in patterns:
        key, pattern = patterns[host]
        match = re.fullmatch(pattern, path, re.ASCII)
        if match:
            return {key: match[1]}
    return {}


def songlink(track):
    doc = SongPage()
    doc.feed(read('https://song.link/s/' + track['id'], False))
    if not any(u.split('?')[0] == 'https://open.spotify.com/track/' + track['id'] for u in doc.links):
        return {}
    title, sep, artist = doc.title.rpartition(' by ')
    if not sep or norm(title) != norm(track['title']) or not (0 < len(artist) <= 130):
        return {}
    links = {}
    for url in doc.links:
        links.update(attempt('link', lambda: identify(url)))
    return {'artist': artist, 'links': links}


def deezer(t, known):
    # Some regions return localized artist names. The source's exact Deezer
    # link and title identify that listing without comparing translated names.
    if known and re.fullmatch(r'\d{1,14}',known) and not t.get('album'):
        record = attempt('Deezer entry',lambda:read('https://api.deezer.com/track/'+known))
        if (str(record.get('id')) == known and norm(record.get('title')) == norm(t['title'])
                and (not t.get('isrc') or record.get('isrc') == t['isrc'])):
            return {'deezer':known, 'album':record.get('album',{}).get('title'),
                    'duration':record.get('duration'), 'number':record.get('track_position'), 'isrc':record.get('isrc')}
    term = t['title'] + ' ' + t['artist']
    rows = read('https://api.deezer.com/search?q=' + quote(term, safe='') + '&limit=12').get('data', [])
    picks = []
    for row in rows:
        key = str(row.get('id', ''))
        if not re.fullmatch(r'\d{1,14}', key):
            continue
        album = row.get('album', {}).get('title')
        duration = row.get('duration')
        score = close_match(t, row['title'], row['artist']['name'], album, duration)
        if not score:
            continue
        if known == key and (not t.get('album') or score == 2):
            score += 3
        isrc = row.get('isrc', '')
        if t.get('isrc') and isrc and t['isrc'] != isrc:
            continue
        picks.append((score, isrc or key, {'deezer': key, 'album': album, 'duration': duration,
                      'number': row.get('track_position'), 'isrc': isrc}))
    return best(picks)


def apple(t):
    params = {'term': t['title'] + ' ' + t['artist'], 'entity': 'song', 'limit': 18}
    items = read('https://itunes.apple.com/search?' + urlencode(params))['results']
    picks = []
    for row in items:
        album = re.sub(r' - (?:Single|EP)$','', row['collectionName'])
        seconds = row['trackTimeMillis'] / 1000
        score = close_match(t, row['trackName'], row['artistName'], album, seconds)
        if score:
            key = str(row['trackId'])
            identity = (norm(album), seconds, row.get('trackExplicitness'), row.get('trackNumber'))
            picks.append((score, identity, {'apple': key, 'album': album, 'duration': seconds, 'number': row.get('trackNumber')}))
    return best(picks)


def flo_rows(title):
    url = 'https://www.music-flo.com/api/search/v2/search?keyword=' + quote(title, safe='')
    data = read(url + '&searchType=TRACK&sortType=ACCURACY&size=5')
    groups = data.get('data', {}).get('list') or []
    return (groups[0].get('list') or [])[:5] if groups else []


def flo_match(track, rows):
    """Require exact artist credits and corroborate with the album or playing time."""
    title, artist, album = (norm(track.get(k)) for k in ('title', 'artist', 'album'))
    seconds = track.get('duration') or 0
    if not title or not artist or not (album or seconds > 0):
        return {}
    matches = set()
    for row in rows:
        if row.get('svcStreamingYn') != 'Y' or row.get('dimYn') != 'N':
            continue
        sid = str(row.get('id', ''))
        if not re.fullmatch(r'[1-9][0-9]{0,14}', sid) or norm(row.get('name')) != title:
            continue
        names = [norm(a.get('name')) for a in row.get('artistList') or []]
        if not all(names) or ''.join(names) != artist:
            continue
        if album and norm((row.get('album') or {}).get('title')) != album:
            continue
        clock = re.fullmatch(r'([0-9]{1,3}):([0-5][0-9])', row.get('playTime') or '')
        if not clock:
            continue
        duration = 60 * int(clock[1]) + int(clock[2])
        if not duration or (seconds and abs(seconds - duration) > 3):
            continue
        matches.add(sid)
    return {'flo': matches.pop()} if len(matches) == 1 else {}


def merge(t, attrs):
    for key in ('artist','album','number','duration','isrc','upc'):
        if attrs.get(key) and not t.get(key):
            t[key] = attrs[key]


def resolve(track):
    if not VALID_TRACK.fullmatch(track.get('id','')) or not track.get('title'):
        raise ValueError('invalid input')
    t = dict(track)
    source = attempt('Songlink',lambda: songlink(t))
    merge(t,source)
    links = dict(source.get('links',{}))
    saved_flo = t.get('flo') or (t.get('links') or {}).get('flo')
    if isinstance(saved_flo, str) and re.fullmatch(r'[1-9][0-9]{0,14}', saved_flo):
        links['flo'] = saved_flo
    if t.get('artist'):
        details = attempt('Deezer',lambda: deezer(t, links.get('deezer')))
        if details.get('deezer'):
            links['deezer'] = details['deezer']
            merge(t, details)
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            cn = pool.submit(attempt,'CN',lambda: chinese.lookup(dict(t)))
            brain = pool.submit(attempt,'MusicBrainz',lambda: mb.lookup(dict(t)))
            itunes = pool.submit(attempt,'Apple',lambda: apple(dict(t)))
            flo = None
            if 'flo' not in links and norm(t['artist']) and norm(t['title']):
                flo = pool.submit(attempt, 'FLO', lambda: flo_rows(t['title']), [])
            apple_data, musicbrainz, chinese_data = itunes.result(), brain.result(), cn.result()
        merge(t, apple_data)
        merge(t, musicbrainz)
        for url in musicbrainz.get('links', []):
            for key, value in attempt('MB link', lambda: identify(url)).items():
                links.setdefault(key, value)
        if apple_data.get('apple'):
            links['apple'] = apple_data['apple']
        links.update(chinese_data)
        if flo and 'flo' not in links:
            links.update(attempt('FLO match', lambda: flo_match(t, flo.result())))
    # Explicit manual mappings win in the browser even if a service is temporarily unavailable.
    out = {k:t[k] for k in ('artist','album','duration','isrc','upc') if t.get(k)}
    out['links'] = links
    return out


def main():
    tracks = {}
    for filename in sorted((ROOT / 'tracks').glob('*.json')):
        record = next(line[7:] for line in filename.read_text(encoding='utf-8').splitlines() if line.startswith('track: '))
        track = json.loads(record)
        if VALID_TRACK.fullmatch(filename.stem) and track['id'] == filename.stem:
            tracks[track['id']] = track
    cache = json.loads(CACHE.read_text(encoding='utf-8')) if CACHE.exists() else {}
    cache = {k:v for k,v in cache.items() if k in tracks}
    for key, track in sorted(tracks.items(), key=lambda item: item[1].get('added',''), reverse=True):
        old = cache.get(key, {})
        version = [track.get(field,'') for field in ('title','artist','album','added','isrc')]
        unchanged = old.get('source') == version
        if unchanged and old.get('links') and '--refresh' not in sys.argv:
            continue
        result = resolve(track)
        if unchanged:
            result['links'] = {**old.get('links',{}), **result['links']}
            result = {**old, **result}
        cache[key] = {**result, 'source':version}
        print('Matched', key, sorted(result['links']), flush=True)
        time.sleep(1)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
