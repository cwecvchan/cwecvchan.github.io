"""Resolve a recording and, independently, its digital release via MusicBrainz."""
import json
import re
import threading
import time
import unicodedata
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


_AGENT = "MusicJournal/1.0 ( https://github.com/cwecvchan/cwecvchan.github.io/issues )"
_lock = threading.Lock()
_next_call = 0.0
_ISRC = re.compile(r"[A-Z]{2}[A-Z0-9]{3}\d{7}")


def _get(path, **params):
    """Respect the service-wide one request per second limit, including retries."""
    global _next_call
    url = "https://musicbrainz.org/ws/2/" + path + "?" + urlencode({**params, "fmt": "json"})
    request = Request(url, headers={"User-Agent": _AGENT})
    with _lock:
        for attempt in range(2):
            delay = _next_call - time.monotonic()
            if delay > 5:
                return {}
            if delay > 0:
                time.sleep(delay)
            _next_call = time.monotonic() + 1.15
            try:
                with urlopen(request, timeout=9) as response:
                    data = json.loads(response.read(4_000_000))
                return data if isinstance(data, dict) else {}
            except HTTPError as exc:
                if exc.code not in (429, 503):
                    return {}
                after = exc.headers.get("Retry-After", "3")
                _next_call = time.monotonic() + max(3, int(after) if after.isdecimal() else 60)
                if attempt or exc.code == 429:
                    return {}
            except (OSError, ValueError, HTTPException):
                return {}
    return {}


def _norm(text):
    return "".join(c for c in unicodedata.normalize("NFKC", text or "").casefold() if c.isalnum())


def _artist(entity):
    return "".join(c.get("name", "") + c.get("joinphrase", "") for c in entity.get("artist-credit", []))


def _matches(track, recording, code):
    if recording.get("video") or (code and code not in recording.get("isrcs", [])):
        return False
    if track.get("title") and _norm(track["title"]) != _norm(recording.get("title")):
        return False
    if track.get("artist"):
        credits = recording.get("artist-credit", [])
        names = [_artist(recording)] + [n for c in credits for n in (c.get("name"), c.get("artist", {}).get("name"))]
        if _norm(track["artist"]) not in {_norm(name) for name in names}:
            return False
    try:
        seconds = float(track.get("duration") or 0)
    except (ValueError, TypeError):
        return False
    length = (recording.get("length") or 0) / 1000
    if seconds and length and abs(seconds - length) > 3:
        return False
    return bool(code or track.get("album") or (seconds and length))


def _editions(track, recording):
    """The search index lists the specific song under media[].track (singular)."""
    album = _norm(track.get("album"))
    if not album:
        return []
    editions = []
    for release in recording.get("releases", []):
        if _norm(release.get("title")) != album or release.get("status") not in ("Official", None):
            continue
        for medium in release.get("media", []):
            if medium.get("format") != "Digital Media":
                continue
            if track.get("number") and not any(str(t.get("number")) == str(track["number"])
                                               for t in medium.get("track", [])):
                continue
            editions.append(release)
            break
    return sorted(editions, key=lambda r: r.get("country") != "XW")


def _streams(entity, track_id=""):
    links = []
    for relation in entity.get("relations", []):
        if relation.get("ended") or relation.get("type") not in {"free streaming", "streaming", "paid streaming"}:
            continue
        url = relation.get("url", {}).get("resource", "")
        try:
            parts = urlsplit(url)
            valid = parts.scheme == "https" and parts.hostname and not (parts.username or parts.password or parts.port)
        except ValueError:
            continue
        if not valid:
            continue
        if track_id and parts.hostname == "open.spotify.com" and parts.path != "/track/" + track_id:
            continue
        if url not in links:
            links.append(url)
    return links


def _quoted(value):
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def lookup(track: dict) -> dict:
    """Return separate streaming links for the recording and an exact digital edition."""
    result = {"links": [], "albums": []}
    code = re.sub(r"[- ]", "", str(track.get("isrc") or "")).upper()
    if code and not _ISRC.fullmatch(code):
        return result
    if code:
        query = "isrc:" + code
    elif _norm(track.get("title")) and _norm(track.get("artist")) and (track.get("album") or track.get("duration")):
        query = "recording:" + _quoted(track["title"]) + " AND artist:" + _quoted(track["artist"])
        if track.get("album"):
            query += " AND release:" + _quoted(track["album"])
    else:
        return result
    results = _get("recording", query=query, limit=15)
    candidates = [(r, _editions(track, r)) for r in results.get("recordings", []) if _matches(track, r, code)]
    with_album = [pair for pair in candidates if pair[1]]
    if with_album or (not code and track.get("album")):
        candidates = with_album
    if len(candidates) != 1:
        return result
    rec, editions = candidates[0]
    codes = [i for i in rec.get("isrcs", []) if _ISRC.fullmatch(i)]
    if code or len(codes) == 1:
        result["isrc"] = code or codes[0]
    if _artist(rec) and not track.get("artist"):
        result["artist"] = _artist(rec)
    # Prefer a global digital release. Never use another barcode as the requested edition.
    upc = str(track.get("upc") or "")
    global_editions = [e for e in editions if e.get("country") == "XW"]
    if not upc and len(editions) > 1:
        editions = global_editions if len(global_editions) == 1 else []
    if editions:
        for edition in editions[:2 if upc else 1]:
            release = _get("release/" + edition["id"],
                           inc="recordings recording-level-rels url-rels artist-credits isrcs")
            barcode = release.get("barcode") or ""
            if upc and barcode.lstrip("0") != upc.lstrip("0"):
                continue
            for medium in release.get("media", []):
                for item in medium.get("tracks", []):
                    if item.get("recording", {}).get("id") != rec["id"]:
                        continue
                    if track.get("number") and str(item.get("number")) != str(track["number"]):
                        continue
                    result["albums"] = _streams(release)
                    result["links"] = _streams(item["recording"], track.get("id"))
                    if re.fullmatch(r"\d{12,14}", barcode):
                        result["upc"] = barcode
                    if _artist(item):
                        result["artist"] = _artist(item)
                    return result
    if not editions or upc:
        recording = _get("recording/" + rec["id"], inc="url-rels")
        result["links"] = _streams(recording, track.get("id"))
    return result
