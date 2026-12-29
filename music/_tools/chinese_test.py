"""Offline unit tests. Only synthetic response fixtures are used."""
import json
import unittest
from unittest.mock import patch

import chinese as c

SONG = dict(title='Pulse in Flora', artist='Empty old City', album='Strings in Owl', duration=237.5)
MID = '002vRvAl3zPGsn'
SINGLE = '002Gu1RI00QVAR'


def qq_response(mid=MID, name=SONG['title'], singer=SONG['artist']):
    return dict(mid=mid, name=name, singer=singer)


def qq_page(mid=MID, name=SONG['title'], artist=SONG['artist'], album=SONG['album'], duration='PT3M57S'):
    rec = {'@type': 'MusicRecording', 'url': c.QQ_PAGE + mid, 'name': name, 'duration': duration,
           'byArtist': [{'name': artist}], 'inAlbum': {'name': album}}
    return '<script type="application/ld+json">' + json.dumps({'@graph': [rec]}) + '</script>'


def ne_song(sid='2736681111', title=SONG['title'], album=SONG['title'], artists=('Empty old City', 'HoYoFair'), duration=237066):
    return dict(name=title, id=sid, album=dict(name=album), artists=[dict(name=a) for a in artists], duration=duration)


class Tests(unittest.TestCase):
    def setUp(self):
        self.qq = [qq_response(SINGLE, singer='Empty old City/HoYoFair'), qq_response()]
        self.pages = {MID: qq_page()}
        self.suggestions = [ne_song()]
        self.album = {'code': -462}
        p = patch.object(c, '_read', side_effect=self.get)
        self.reader = p.start()
        self.addCleanup(p.stop)

    def get(self, url):
        if url.startswith(c.QQ):
            return json.dumps(dict(code=0, data=dict(song=dict(itemlist=self.qq))))
        if url.startswith(c.QQ_PAGE):
            return self.pages[url.split('/')[-1]]
        if url.startswith(c.NE):
            return json.dumps(dict(code=200, result=dict(songs=self.suggestions, albums=[
                dict(name=SONG['album'], id=368130342, artist=dict(name=SONG['artist']))])))
        if url.startswith(c.NE_ALBUM):
            return json.dumps(self.album)
        raise AssertionError(url)

    def test_qq_album_and_netease_single(self):
        self.assertEqual(c.lookup(SONG), dict(qq=MID, netease='2736681111'))
        self.assertLessEqual(self.reader.call_count, 5)

    def test_prefer_album(self):
        self.album = dict(code=200, album=dict(name=SONG['album'], id=368130342,
            songs=[ne_song('123', album=SONG['album'], artists=('Empty old City',))]))
        self.assertEqual(c.lookup(SONG), dict(qq=MID, netease='123'))

    def test_different_version_or_artist(self):
        self.qq = [qq_response(name='Pulse in Flora (Live)'), qq_response(singer='Another singer')]
        self.suggestions = [ne_song(title='Pulse in Flora (Live)') | {'alias':['Pulse in Flora']},
                            ne_song(artists=('Other',)), ne_song(duration=249000)]
        self.assertEqual(c.lookup(SONG), {})

    def test_crosscheck_duration_and_album(self):
        self.pages[MID] = qq_page(duration='PT4M22S')
        self.suggestions = [ne_song(album='Other recording')]
        self.assertEqual(c.lookup(SONG), {})
        self.pages[MID] = qq_page(album='Live in Tokyo')
        self.assertEqual(c.lookup(SONG), {})

    def test_japanese_unicode_and_aliases(self):
        song = dict(title='夜に駆ける', artist='YOASOBI', duration=261)
        self.qq = [qq_response(name='夜に駆ける', singer='ＹＯＡＳＯＢＩ')]
        self.pages[MID] = qq_page(name='夜に駆ける', artist='YOASOBI', album='THE BOOK', duration='PT4M21S')
        self.suggestions = [ne_song('123', title='向夜晚奔去', artists=('YOASOBI',), duration=261000) | {'alias':['夜に駆ける']}]
        self.assertEqual(c.lookup(song), dict(qq=MID, netease='123'))

    def test_invalid_id_ties_and_missing_artist(self):
        self.assertEqual(c.lookup({'title':'Pulse in Flora'}), {})
        self.assertEqual(self.reader.call_count, 0)
        self.qq = [qq_response('../bad')]
        self.suggestions = [ne_song('../bad'), ne_song('12'), ne_song('13')]
        self.assertEqual(c.lookup(SONG), {})

    def test_one_service_down(self):
        self.reader.side_effect = lambda url: 'Bad response' if url.startswith(c.QQ) else self.get(url)
        self.assertEqual(c.lookup(SONG), dict(netease='2736681111'))

    def test_qq_metadata_missing_accept_unique_exact_match_only(self):
        self.pages[MID] = 'QQ音乐'
        self.assertEqual(c.lookup(SONG)['qq'], MID)
        self.qq = [qq_response(), qq_response(SINGLE)]
        self.pages[SINGLE] = 'QQ音乐'
        self.assertNotIn('qq', c.lookup(SONG))


if __name__ == '__main__':
    unittest.main()
