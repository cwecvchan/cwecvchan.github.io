import unittest
from unittest.mock import patch
import mb


TRACK = dict(id="4T95OyIQ7TcRPZukiXdzmq", title="Pulse in Flora", artist="Empty old City",
             album="Strings in Owl", duration=237, number=5)
ISRC = "JPY392503471"
DIRECT = "https://www.deezer.com/track/3924520881"
ALBUM = "https://www.deezer.com/album/948546501"


def relation(link, ended=False):
    return {"type": "free streaming", "ended": ended, "url": {"resource": link}}


def candidate(**kwargs):
    edition = {"id": "digital", "title": TRACK["album"], "country": "XW", "status": "Official",
               "media": [{"format": "Digital Media", "track": [{"number": "5"}]}]}
    cd = dict(edition, id="cd", media=[{"format": "CD", "track": [{"number": "5"}]}])
    rec = dict(id="r", title=TRACK["title"], length=237067, isrcs=[ISRC], releases=[cd, edition])
    rec["artist-credit"] = [{"name": TRACK["artist"], "joinphrase": " & "}, {"name": "HoYoFair"}]
    return {**rec, **kwargs}


def data():
    rec = candidate(relations=[relation(DIRECT), relation(DIRECT), relation("https://dead.test", True),
                               relation("https://open.spotify.com/track/wrong"), relation("javascript:void(0)")])
    item = {"number": "5", "recording": rec, "artist-credit": [{"name": TRACK["artist"]}]}
    release = dict(id="digital", barcode="4573696007333", relations=[relation(ALBUM)],
                   media=[{"tracks": [item]}])
    return {"recordings": [rec]}, release


class Lookup(unittest.TestCase):
    def test_isrc_and_edition(self):
        with patch("mb._get", side_effect=data()) as get:
            result = mb.lookup(dict(TRACK, isrc=ISRC))
            self.assertEqual(get.call_args_list[0].kwargs["query"], "isrc:" + ISRC)
            self.assertEqual(get.call_args_list[1].args[0], "release/digital")
            self.assertEqual(result, dict(isrc=ISRC, upc="4573696007333", artist=TRACK["artist"],
                                          links=[DIRECT], albums=[ALBUM]))

    def test_text_lookup(self):
        with patch("mb._get", side_effect=data()) as get:
            result = mb.lookup(TRACK)
            self.assertIn('release:"Strings in Owl"', get.call_args_list[0].kwargs["query"])
            self.assertEqual(result["isrc"], ISRC)
            self.assertEqual(result["links"], [DIRECT])

    def test_no_guessing(self):
        with patch("mb._get", return_value=data()[0]):
            for kwargs in (dict(duration=142), dict(artist="Someone"), dict(title="Cover"),
                           dict(number=4), dict(album="Other"), dict(isrc="ABCDEFGHIJK1")):
                self.assertEqual(mb.lookup({**TRACK, **kwargs}), {"links": [], "albums": []})
        with patch("mb._get", return_value={"recordings": [candidate(), candidate(id="r2")]}):
            self.assertNotIn("isrc", mb.lookup(TRACK))

    def test_different_upc(self):
        with patch("mb._get", side_effect=[*data(), {"relations": [relation(DIRECT)]}]):
            result = mb.lookup(dict(TRACK, upc="4573696007334"))
            self.assertEqual(result["albums"], [])
            self.assertEqual(result["links"], [DIRECT])

    def test_no_metadata(self):
        with patch("mb._get") as get:
            self.assertEqual(mb.lookup({"title": "In the End"}), {"links": [], "albums": []})
            get.assert_not_called()

    def test_limits_and_network(self):
        with patch("mb.urlopen", side_effect=TimeoutError()), patch("mb.time.sleep") as sleep:
            self.assertFalse(mb.lookup(TRACK)["links"])
            self.assertFalse(mb.lookup(TRACK)["links"])
            self.assertTrue(sleep.called)


if __name__ == "__main__":
    unittest.main()
