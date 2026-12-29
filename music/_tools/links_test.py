"""Offline tests for the direct-link allowlist. No catalog requests are made."""
import unittest
from unittest.mock import patch

from resolve import identify, songlink, flo_rows, flo_match, resolve


LINKS = {
    "yandex": "https://music.yandex.ru/track/",
    "boomplay": "https://www.boomplay.com/songs/",
    "melon": "https://www.melon.com/song/detail.htm?songId=",
    "genie": "https://www.genie.co.kr/detail/songInfo?xgnm=",
    "vibe": "https://vibe.naver.com/track/",
    "flo": "https://m.music-flo.com/detail/track/",
}


class DirectLinks(unittest.TestCase):
    def test_recording_identifiers(self):
        for key, prefix in LINKS.items():
            for value in ("1", "123456789012345"):
                with self.subTest(key=key, value=value):
                    self.assertEqual(identify(prefix + value), {key: value})
            for value in ("", "0", "01", "-1", "12.3", "1234567890123456", "１２", "123x", "1/other"):
                with self.subTest(key=key, value=value):
                    self.assertEqual(identify(prefix + value), {})
        self.assertEqual(identify("https://music.yandex.ru/album/211/track/34030297"), {"yandex": "34030297"})
        self.assertEqual(identify(LINKS["boomplay"] + "3662055?ref=share"), {"boomplay": "3662055"})
        self.assertEqual(identify("https://www.music-flo.com/detail/track/581622120/details"), {"flo": "581622120"})

    def test_fixed_routes(self):
        for url in (
            "https://www.melon.com/album/detail.htm?songId=1",
            "https://www.genie.co.kr/search/searchSong?xgnm=1",
            "https://vibe.naver.com/album/1", "https://music.yandex.ru/search?track=2",
            "https://www.boomplay.com/albums/2", "http://www.boomplay.com/songs/123",
            "https://www.boomplay.com.example.com/songs/123",
            "https://www.music-flo.com/detail/album/581622120/details",
            "https://m.music-flo.com.example.com/detail/track/581622120",
            "https://user@www.boomplay.com/songs/123",
            "https://www.boomplay.com@other.test/songs/123",
            "https://www.boomplay.com:9000/songs/123", "https://[invalid",
            "https://www.boomplay.com/songs/1\n2", "javascript:alert(1)", None,
        ):
            with self.subTest(url=url):
                self.assertEqual(identify(url), {})

    def test_ambiguous_query(self):
        for url in (
            LINKS["melon"] + "123&songId=456",
            LINKS["melon"] + "123&song%49d=",
            LINKS["genie"] + "789&xgnm=789",
            "https://music.apple.com/us/album/_/1888375903?i=1888375909&i=1888375910",
            "https://music.163.com/song?id=123&id=456",
            "https://music.youtube.com/watch?v=7gGnC8EAh28&v=I09_nnUrWm8",
        ):
            with self.subTest(url=url):
                self.assertEqual(identify(url), {})

    def test_apple_and_tidal(self):
        for url in (
            "https://geo.music.apple.com/jp/album/_/1888375903?i=1888375909&app=music&mt=1",
            "https://music.apple.com/us/album/1888375903?i=1888375909",
            "https://geo.music.apple.com/jp/song/pulse-in-flora/1888375909",
            "https://music.apple.com/us/song/1888375909",
        ):
            self.assertEqual(identify(url), {"apple": "1888375909"})
        self.assertEqual(identify("https://geo.music.apple.com/jp/album/1888375903"), {})
        for host in ("tidal.com", "listen.tidal.com"):
            for path in ("track/", "browse/track/", "album/510561160/track/", "browse/album/510561160/track/"):
                self.assertEqual(identify("https://" + host + "/" + path + "510561165"), {"tidal": "510561165"})
        self.assertEqual(identify("https://tidal.com/browse/album/510561160"), {})

    def test_songlink_requires_source_and_title(self):
        tid = "0tgVpDi06FyKpA1z0VMD4v"
        fixture = '<meta property="og:title" content="Perfect by Ed Sheeran">'
        fixture += f'<a href="https://open.spotify.com/track/{tid}">Spotify</a>'
        fixture += ''.join(f'<a href="{prefix}123">link</a>' for prefix in LINKS.values())
        fixture += '<a href="https://www.boomplay.com.other.test/songs/321">other</a>'
        with patch("resolve.read", return_value=fixture) as read:
            self.assertEqual(songlink({"id": tid, "title": "Perfect"})["links"], dict.fromkeys(LINKS, "123"))
            self.assertEqual(songlink({"id": tid, "title": "Perfect (Live)"}), {})
            self.assertEqual(songlink({"id": "1" * 22, "title": "Perfect"}), {})
            self.assertEqual(read.call_count, 3)


class FloTests(unittest.TestCase):
    def setUp(self):
        self.track = dict(id="4T95OyIQ7TcRPZukiXdzmq", title="Pulse in Flora", artist="Empty old City",
                          duration=237.533, album="Strings in Owl")
        self.record = dict(id=581622120, name=self.track["title"], album={"title": self.track["album"]},
                           artistList=[{"name": self.track["artist"]}], playTime="03:57",
                           svcStreamingYn="Y", dimYn="N")
        self.single = dict(self.record, id=551862726, album={"title": self.track["title"]},
                           artistList=[{"name": "Empty old City"}, {"name": "HoYoFair"}])

    def test_track_metadata_and_credits(self):
        response = {"data": {"list": [{"list": [self.single, self.record]}]}}
        with patch("resolve.read", return_value=response) as fetch:
            rows = flo_rows(self.track["title"])
            fetch.assert_called_once_with("https://www.music-flo.com/api/search/v2/search?"
                                          "keyword=Pulse%20in%20Flora&searchType=TRACK&sortType=ACCURACY&size=5")
        self.assertEqual(flo_match(self.track, rows), {"flo": "581622120"})
        self.assertEqual(flo_match(dict(self.track, album="Pulse in Flora", artist="Empty old City & HoYoFair"),
                                   rows), {"flo": "551862726"})

    def test_reject_mismatches_and_ambiguity(self):
        for attrs in (dict(id="012"), dict(id="1" * 16), dict(dimYn="Y"), dict(svcStreamingYn="N"),
                      dict(name="Pulse in Flora (Live)"), dict(album={"title": "Other release"}),
                      dict(artistList=[{"name": "Other group"}]), dict(playTime="04:01"), dict(playTime="2:99")):
            self.assertEqual(flo_match(self.track, [dict(self.record, **attrs)]), {})
        self.assertEqual(flo_match(self.track, [self.record, dict(self.record, id=123)]), {})
        self.assertEqual(flo_match(self.track, [self.record, self.record]), {"flo": "581622120"})

    def test_must_have_album_or_duration(self):
        bare = dict(title=self.track["title"], artist=self.track["artist"])
        self.assertEqual(flo_match(bare, [self.record]), {})
        for attrs in (dict(album="Strings in Owl"), dict(duration=240)):
            self.assertEqual(flo_match(dict(bare, **attrs), [self.record]), {"flo": "581622120"})

    def test_wait_for_other_metadata_and_preserve_existing_link(self):
        bare = dict(id=self.track["id"], title=self.track["title"])
        with (patch("resolve.songlink", return_value={}) as source,
              patch("resolve.deezer", return_value={}), patch("resolve.apple", return_value={"duration": 237.533}),
              patch("resolve.mb.lookup", return_value={}), patch("resolve.chinese.lookup", return_value={}),
              patch("resolve.flo_rows", return_value=[self.record]) as fetch):
            self.assertEqual(resolve(bare)["links"], {})
            fetch.assert_not_called()
            source.return_value = {"artist": self.track["artist"]}
            self.assertEqual(resolve(dict(bare, links={"flo": "111"}))["links"]["flo"], "111")
            fetch.assert_not_called()
            self.assertEqual(resolve(bare)["links"]["flo"], "581622120")
            fetch.assert_called_once_with(self.track["title"])


if __name__ == "__main__":
    unittest.main()
