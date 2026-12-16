from __future__ import annotations

import base64
import hashlib
import hmac
import secrets

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
SCRYPT_MAXMEM = 32 * 1024 * 1024

PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 128

COMMON_PASSWORDS: frozenset[str] = frozenset(
    {
        "123456789012",
        "1234567890123",
        "000000000000",
        "111111111111",
        "password1234",
        "password12345",
        "password123456",
        "passw0rd1234",
        "qwerty123456",
        "qwertyuiop12",
        "qwertyuiopasdf",
        "admin1234567",
        "administrator",
        "welcome12345",
        "letmein12345",
        "iloveyou1234",
        "football1234",
        "monkey123456",
        "dragon123456",
        "abc123456789",
        "changeme1234",
        "trustno12345",
        "whiteboard12",
        "whiteboard123",
        "correcthorse",
    }
)

_SEQUENTIAL_RUNS = (
    "01234567890123456789",
    "98765432109876543210",
    "abcdefghijklmnopqrstuvwxyz",
    "zyxwvutsrqponmlkjihgfedcba",
    "qwertyuiopasdfghjklzxcvbnm",
)


def _is_simple_pattern(password: str) -> bool:
    lowered = password.lower()
    if len(set(lowered)) <= 2:
        return True
    if any(lowered in run for run in _SEQUENTIAL_RUNS):
        return True
    return False


def validate_password_strength(password: str) -> str:
    """Validate password strength without altering or trimming the caller's input."""
    if len(password) < PASSWORD_MIN_LENGTH:
        raise ValueError(f"Password must be at least {PASSWORD_MIN_LENGTH} characters long.")
    if len(password) > PASSWORD_MAX_LENGTH:
        raise ValueError(f"Password must be {PASSWORD_MAX_LENGTH} characters or fewer.")

    lowered = password.lower()
    stripped_lowered = password.strip().lower()
    if (
        lowered in COMMON_PASSWORDS
        or stripped_lowered in COMMON_PASSWORDS
        or _is_simple_pattern(password)
    ):
        raise ValueError("Choose a less common, harder-to-guess password.")

    return password


def normalize_email(email: str) -> str:
    return email.strip().lower()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        maxmem=SCRYPT_MAXMEM,
        dklen=SCRYPT_DKLEN,
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    derived_b64 = base64.b64encode(derived).decode("ascii")
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt_b64}${derived_b64}"


def verify_password(password: str, encoded_hash: str) -> bool:
    try:
        scheme, n_str, r_str, p_str, salt_b64, expected_b64 = encoded_hash.split("$", 5)
        if scheme != "scrypt":
            return False
        n = int(n_str)
        r = int(r_str)
        p = int(p_str)
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(expected_b64.encode("ascii"))
    except (ValueError, TypeError):
        return False

    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=n,
        r=r,
        p=p,
        maxmem=SCRYPT_MAXMEM,
        dklen=len(expected),
    )
    return hmac.compare_digest(derived, expected)


def _hash_opaque_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_session_token(raw_token: str) -> str:
    return _hash_opaque_token(raw_token)


def generate_verification_token() -> str:
    return secrets.token_urlsafe(32)


def hash_verification_token(raw_token: str) -> str:
    return _hash_opaque_token(raw_token)
