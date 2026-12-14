"""Credential-safe VeSync failure classification.

Never log exception messages: upstream server error bodies can contain
account or request details. This classifier never retries an API login.
"""
from pyvesync.utils.errors import (
    VeSyncInvalidCredentialsError,
    VeSyncLoginError,
    VeSyncRateLimitError,
    VeSyncServerError,
    VeSyncAPIResponseError,
    VeSyncAPIStatusCodeError,
)


def login_failure_message(exc):
    """Safe, actionable message based ONLY on the exception class."""
    if isinstance(exc, VeSyncInvalidCredentialsError):
        return ("VeSync explicitly rejected the supplied account credentials. "
                "Check the credentials privately in the official app. No automatic retry.")
    if isinstance(exc, VeSyncRateLimitError):
        return ("VeSync API rate limit reported. Stop additional login attempts; "
                "no automatic retry.")
    if isinstance(exc, VeSyncLoginError):
        return ("VeSync authentication did not complete (VeSyncLoginError). "
                "This class alone cannot distinguish a mistyped password, "
                "provider rejection, or other login error. No automatic retry.")
    if isinstance(exc, VeSyncServerError):
        return ("VeSync connection or server error. Authentication could not be verified. "
                "No automatic retry.")
    if isinstance(exc, VeSyncAPIResponseError):
        return ("VeSync authentication response could not be validated. "
                "No automatic retry.")
    if isinstance(exc, VeSyncAPIStatusCodeError):
        return ("VeSync returned an HTTP status error during authentication. "
                "No automatic retry.")
    return ("VeSync authentication failed with " + type(exc).__name__ +
            ". Raw server details withheld; no automatic retry.")
