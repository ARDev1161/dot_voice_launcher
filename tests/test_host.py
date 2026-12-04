import io
import struct
import unittest
from host.launcher import normalize, is_wake, send, read_message

class NativeProtocol(unittest.TestCase):
    def test_framing(self):
        stream = io.BytesIO()
        send("ready", stream)
        send("speech", stream)
        stream.seek(0)
        self.assertEqual(read_message(stream), {"event":"ready"})
        self.assertEqual(read_message(stream), {"event":"speech"})
        self.assertIsNone(read_message(stream))

    def test_rejects_bad_length(self):
        with self.assertRaises(ValueError):
            read_message(io.BytesIO(struct.pack("=I", 65537)))

    def test_exact_normalized_phrase_only(self):
        phrase = normalize("Привет, Нота!")
        self.assertTrue(is_wake("привет нота", phrase))
        self.assertFalse(is_wake("я сказал привет нота", phrase))
        self.assertFalse(is_wake("привет", phrase))
        self.assertFalse(is_wake("", ""))

if __name__ == "__main__":
    unittest.main()
