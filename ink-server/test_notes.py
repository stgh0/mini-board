"""Run with python -B ink-server/test_notes.py. Only loopback is used."""
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import build_opener, ProxyHandler

from fastapi import HTTPException, Request, Response
import notes
import notes_core


class SharingTest(unittest.TestCase):
    def setUp(self):
        self.manager = notes.Notes(HTTPException)
        self.addCleanup(self.manager.stop)
        self.http = build_opener(ProxyHandler({}))

    def test_teacher_only(self):
        def check(client="127.0.0.1", host="127.0.0.1:5175", origin="http://127.0.0.1:5175"):
            request = Request(dict(type="http", client=(client, 12345), headers=[
                (b"host", host.encode()), (b"origin", origin.encode()), (b"x-mini-board", b"notes"),
            ]))
            notes.teacher_only(request, Response())
        check()
        for invalid in (dict(client="192.168.1.2"), dict(host="board.example"), dict(origin="https://example.org")):
            with self.assertRaises(HTTPException):
                check(**invalid)

    @patch.object(notes_core, "PORT", 0)
    @patch.object(notes_core, "LIFETIME", 0.8)
    def test_expiry_and_rotation(self):
        first = self.manager.start("127.0.0.1", "<example>", b"%PDF-sample%%EOF")
        server = self.manager.server
        try:
            with self.http.open(first["url"], timeout=2) as result:
                self.assertIn(b"&lt;example&gt;", result.read())
            next_share = self.manager.renew(first["session"])
            self.assertNotEqual(first["url"], next_share["url"])
            with self.assertRaises(HTTPError) as error:
                self.http.open(first["url"], timeout=2)
            error.exception.close()
            self.assertEqual(error.exception.code, 404)
            with self.assertRaises(HTTPException):
                self.manager.stop(first["session"])
            self.manager.timer.join(3)
            self.assertIsNone(self.manager.status())
            self.assertIsNone(server.pdf)
            self.assertLessEqual(server.deadline, time.monotonic())
        finally:
            self.manager.stop()


if __name__ == "__main__":
    unittest.main()
