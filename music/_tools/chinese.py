"""Resolve one recording against public Chinese catalog metadata, without audio."""
import html
import json
import re
import unicodedata
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor


QQ = 'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?format=json&key='
QQ_PAGE = 'https://y.qq.com/n/ryqq_v2/songDetail/'
NE = 'https://music.163.com/api/search/suggest/web?s='
NE_ALBUM = 'https://music.163.com/api/album/'
MID = re.compile(r'[A-Za-z0-9]{14}')
NUM = re.compile(r'[1-9][0-9]{0,14}')
LD = re.compile(r'<script[^>]*\btype=["\']application/ld\+json["\'][^>]*>(.*?)</script>', re.I | re.S)
UA = 'MusicJournal/1.0 (+https://github.com/cwecvchan/cwecvchan.github.io)'


def _read(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=6) as res:
        if res.headers.get_content_type().split('/')[0] not in ('text', 'application'):
            return ''
        return res.read(1_500_000).decode('utf-8', 'replace')


def _json(url):
    try:
        data = json.loads(_read(url))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _key(s):
    # Retain all words, including version qualifiers such as Live and Remix.
    s = unicodedata.normalize('NFKC', html.unescape(str(s or ''))).casefold()
    return ''.join(c for c in s if unicodedata.category(c)[0] not in 'ZPC')


def _names(*fields):
    result = set()
    for field in fields:
        for value in (field if isinstance(field, (list, tuple)) else [field]):
            if isinstance(value, str) and _key(value):
                result.add(_key(value))
    return result


def _seconds(value):
    try:
        return float(value or 0)
    except (ValueError, TypeError):
        return 0


def _rank(t, title, artists, album='', sec=0, aliases=()):
    """Compare whole normalized names. Missing evidence never resolves a tie."""
    wanted = _names(t['title'], t.get('titleAliases'))
    if not wanted.intersection(_names(title, aliases)) or not artists:
        return 0
    exact = _key(title) in wanted
    if not exact and re.search(r'live|remix|instrumental|acoustic|cover|remaster|伴奏|翻唱|现场|ライブ|カバー', str(title), re.I):
        return 0
    source = _names(t['artist'], t.get('artistAliases'))
    primary = artists[0]
    full = _names(' '.join(a.get('name', '') for a in artists))
    direct = bool(full & source) or (len(artists) == 1 and bool(primary['names'] & source))
    duration = _seconds(t.get('duration'))
    timed = bool(sec and duration)
    if timed and abs(sec - duration) > 3:
        return 0
    if not direct and not (primary['names'] & source and timed and abs(sec - duration) <= 1.5):
        return 0
    same_album = _key(album) in _names(t.get('album'), t.get('albumAliases'))
    single = _key(album) in wanted
    if t.get('album') and album and not same_album and not (single and timed):
        return 0
    return 1 + 16 * same_album + 8 * direct + 4 * exact + 2 * timed + single


def _artist(obj):
    if isinstance(obj, str):
        obj = {'name': obj}
    name = obj.get('name', '')
    return {'name': name, 'names': _names(name, obj.get('alias'), obj.get('trans'), obj.get('transNames'))}


def _pick(scores):
    if scores:
        best = max(scores.values())
        winners = [key for key, score in scores.items() if score == best]
        if len(winners) == 1 and best:
            return winners[0]
    return None


def _qq_info(mid):
    try:
        page = _read(QQ_PAGE + mid)
        for content in LD.findall(page):
            data = json.loads(content)
            for obj in data.get('@graph', [data]):
                if obj.get('@type') == 'MusicRecording' and obj.get('url', '').rstrip('/').endswith('/' + mid):
                    return obj
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    return {}


def _qq(t):
    valid = {}
    for query in (t['title'], t['title'] + ' ' + t['artist']):
        data = _json(QQ + urllib.parse.quote(query, safe=''))
        if data.get('code') != 0:
            break
        for obj in data['data']['song']['itemlist'][:8]:
            mid = obj.get('mid', '')
            if not MID.fullmatch(mid):
                continue
            names = [_artist(name) for name in obj.get('singer', '').split('/')]
            if _rank(t, obj.get('name'), names):
                valid[mid] = obj
        if valid:
            break
    if len(valid) > 2:
        return None
    scores = {}
    for mid, song in valid.items():
        obj = _qq_info(mid)
        if not obj:
            # Some regions serve only the QQ Music landing page. A unique
            # full title + complete artist credit from the suggestion API
            # can still identify the song, but it cannot prove the album.
            if len(valid) == 1 and _key(song.get('name')) == _key(t['title']):
                scores[mid] = 1
            continue
        artists = obj.get('byArtist') or []
        if isinstance(artists, dict):
            artists = [artists]
        duration = re.fullmatch(r'PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?', obj.get('duration', ''))
        sec = sum(_seconds(d) * c for d, c in zip(duration.groups(), (3600, 60, 1))) if duration else 0
        scores[mid] = _rank(t, obj.get('name'), [_artist(a) for a in artists],
                            (obj.get('inAlbum') or {}).get('name'), sec)
    return _pick(scores)


def _netease(t):
    scores = {}

    def collect(songs, default_album=''):
        for obj in songs:
            sid = str(obj.get('id', ''))
            if not NUM.fullmatch(sid) or obj.get('status') == -1:
                continue
            artists = [_artist(a) for a in obj.get('artists') or []]
            album = (obj.get('album') or {}).get('name') or default_album
            score = _rank(t, obj.get('name'), artists, album, _seconds(obj.get('duration')) / 1000, obj.get('alias'))
            scores[sid] = max(score, scores.get(sid, 0))

    for query in (t['title'], t['title'] + ' ' + t['artist']):
        data = _json(NE + urllib.parse.quote(query, safe=''))
        if data.get('code') != 200:
            break
        collect((data.get('result') or {}).get('songs') or [])
        if _pick(scores):
            break
    album = t.get('album')
    if album and _key(album) != _key(t['title']) and max(scores.values(), default=0) < 17:
        data = _json(NE + urllib.parse.quote(album, safe=''))
        for row in (data.get('result') or {}).get('albums') or []:
            aid = str(row.get('id', ''))
            if not NUM.fullmatch(aid) or _key(row.get('name')) != _key(album):
                continue
            if not _artist(row.get('artist') or {})['names'] & _names(t['artist'], t.get('artistAliases')):
                continue
            data = _json(NE_ALBUM + aid)
            if data.get('code') == 200:
                obj = data.get('album') or {}
                if str(obj.get('id')) == aid and _key(obj.get('name')) == _key(album):
                    collect(obj.get('songs') or [], album)
            break
    return _pick(scores)


def lookup(track: dict) -> dict:
    """Return verified IDs only. The caller stores them and renders search links for misses."""
    if not all(isinstance(track.get(k), str) and _key(track[k]) and len(track[k]) <= 300
               for k in ('title', 'artist')):
        return {}
    result = {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = {'qq': pool.submit(_qq, track), 'netease': pool.submit(_netease, track)}
        for name, job in jobs.items():
            try:
                found = job.result()
                if found:
                    result[name] = found
            except (AttributeError, KeyError, IndexError, TypeError, ValueError, OSError):
                continue
    return result
