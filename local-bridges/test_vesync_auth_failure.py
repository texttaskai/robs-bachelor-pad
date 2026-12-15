"""No-network proof that diagnostic text never displays upstream auth details."""
import unittest
from pyvesync.utils.errors import (
    VeSyncLoginError, VeSyncInvalidCredentialsError, VeSyncRateLimitError,
    VeSyncServerError, VeSyncAPIResponseError, VeSyncAPIStatusCodeError,
)
from vesync_auth_failure import login_failure_message


class SafeVeSyncLoginTests(unittest.TestCase):
    def test_generic_login_error_does_not_claim_wrong_password(self):
        msg = login_failure_message(VeSyncLoginError("private response containing user@example.com"))
        self.assertIn("cannot distinguish", msg)
        self.assertNotIn("user@example.com", msg)
        self.assertIn("No automatic retry", msg)

    def test_definitive_credentials_rejection_has_separate_classification(self):
        msg = login_failure_message(VeSyncInvalidCredentialsError("password=TOP_SECRET"))
        self.assertIn("explicitly rejected", msg)
        self.assertNotIn("TOP_SECRET", msg)

    def test_rate_limit_is_not_mislabeled_as_invalid_password(self):
        msg = login_failure_message(VeSyncRateLimitError())
        self.assertIn("rate limit", msg)
        self.assertNotIn("rejected the supplied account credentials", msg)

    def test_server_response_and_status_errors_never_echo_private_payload(self):
        cases = [
            VeSyncServerError("password=SECRET"),
            VeSyncAPIResponseError("email=PRIVATE"),
            VeSyncAPIStatusCodeError("internal"),
        ]
        for exc in cases:
            with self.subTest(type=type(exc).__name__):
                msg = login_failure_message(exc)
                self.assertNotIn("password=", msg)
                self.assertNotIn("email=", msg)
                self.assertIn("No automatic retry", msg)

    def test_unknown_failure_is_also_sanitized(self):
        msg = login_failure_message(RuntimeError("account=PRIVATE"))
        self.assertIn("RuntimeError", msg)
        self.assertNotIn("PRIVATE", msg)


if __name__ == "__main__":
    unittest.main()
