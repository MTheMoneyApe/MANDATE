"""Offline regression tests for the exact reader published in the guide."""
import io
import subprocess
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

DOC = Path("docs/M11_PREPROD_ASSET_ORACLE_DISCOVERY.md")
READER = compile(DOC.read_text().split("```python\n")[1].split("```")[0], str(DOC), "exec")
KEY = "offline-only-test-value"


def reply(body=b"[]", status=b"200", code=0):
    return subprocess.CompletedProcess([], code, body + b"\n" + status)


class Discovery(unittest.TestCase):
    def execute(self, responses, error=None):
        output = io.StringIO()
        with patch("getpass.getpass", return_value=KEY), patch("time.time", return_value=500), \
             patch("time.sleep") as sleep, patch("subprocess.run", side_effect=responses) as run, \
             redirect_stdout(output):
            if error:
                with self.assertRaises(SystemExit) as exc:
                    exec(READER, {})
                self.assertEqual(exc.exception.code, error)
            else:
                exec(READER, {})
        self.assertNotIn(KEY, output.getvalue())
        self.assertEqual(run.call_count, len(responses))
        self.assertEqual(sleep.call_count, run.call_count)
        for call in sleep.call_args_list:
            self.assertEqual(call.args, (1.1,))
        for call in run.call_args_list:
            args = call.args[0]
            self.assertEqual(args[:2], ["curl", "-q"])
            self.assertFalse(set(args) & {"-k", "--insecure", "-L", "--location"})
            self.assertTrue(args[-1].startswith("https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0/"))
            for flag, value in [("--request", "GET"), ("--header", "@-"), ("--retry", "0"),
                                ("--max-time", "20"), ("--max-redirs", "0"), ("--proto", "=https")]:
                self.assertEqual(args[args.index(flag)+1], value)
            self.assertNotIn(KEY, repr((args, call.kwargs["env"])))
            self.assertFalse(call.kwargs["shell"])
            self.assertEqual(call.kwargs["stderr"], subprocess.DEVNULL)
            self.assertEqual(call.kwargs["input"], f"dmtr-api-key: {KEY}\n".encode())
        return output.getvalue()

    def test_complete_sample(self):
        tip = reply(b'{"time":499}')
        output = self.execute([reply(b'{"network_magic":1}'), tip, reply(status=b"404"),
                               *[reply() for _ in range(8)], tip])
        self.assertIn("null", output)
        self.assertEqual(output.count("/blocks/latest"), 2)

    def test_http_stops(self):
        for status in ("302", "403", "429", "500"):
            self.execute([reply(KEY.encode(), status.encode())], "HTTP_"+status)

    def test_transport(self):
        self.execute([reply(code=60)], "TRANSPORT_CURL_60")
        self.execute([subprocess.TimeoutExpired("curl", 22)], "TRANSPORT_FAILED")
        self.execute([reply(status=b"000")], "TRANSPORT_STATUS")

    def test_redaction(self):
        self.execute([reply(b'{"echo":"offline-only-test-value"}')], "RESPONSE_BLOCKED")
        self.execute([reply(KEY.encode())], "READ_BLOCKED")

    def test_network_and_freshness(self):
        self.execute([reply(b'{"network_magic":2}')], "NETWORK_BLOCKED")
        for t in (199, 501):
            self.execute([reply(b'{"network_magic":1}'), reply(('{"time":%d}' % t).encode())],
                         "TIP_BLOCKED")


if __name__ == "__main__":
    unittest.main()
