from __future__ import annotations

import html
import http.client
import json
import logging
import re
import ssl
import urllib.error
import urllib.request
from typing import Any
from urllib.parse import quote

from app.core.config import settings

logger = logging.getLogger("uvicorn.error")
SAFE_ERROR_NAME_RE = re.compile(r"^[a-z0-9_]{1,40}$")


class EmailDeliveryError(Exception):
    def __init__(self, message: str, code: str = "EMAIL_DELIVERY_FAILED", status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def build_verification_url(raw_token: str) -> str:
    base_url = settings.frontend_url.strip().rstrip("/")
    return f"{base_url}/verify-email?token={quote(raw_token, safe='')}"


def build_verification_email_payload(
    to_email: str,
    verification_url: str,
    sender: str | None = None,
) -> dict[str, Any]:
    ttl_minutes = max(1, settings.verification_token_ttl_seconds // 60)
    escaped_url = html.escape(verification_url, quote=True)

    html_body = f"""<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#08090B;color:#F0F0EC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#121418;border:1px solid #292D34;border-radius:4px;">
      <tr>
        <td style="padding:32px 28px;">
          <p style="margin:0 0 12px;font-family:monospace;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#C5FF70;">
            WHITEBOARD // EMAIL VERIFICATION
          </p>
          <h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:#F0F0EC;">
            Verify your email address
          </h1>
          <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#A5A7AD;">
            Confirm your email address to activate your Whiteboard account and sign in. This single-use link expires in {ttl_minutes} minutes.
          </p>
          <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
            <tr>
              <td style="background-color:#C5FF70;border-radius:2px;">
                <a href="{escaped_url}" style="display:inline-block;padding:12px 20px;color:#08090B;font-size:14px;font-weight:700;text-decoration:none;">
                  Verify email address
                </a>
              </td>
            </tr>
          </table>
          <p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#858993;">
            If the button does not work, copy and paste this link into your browser:
          </p>
          <p style="margin:0 0 20px;font-family:monospace;font-size:11px;line-height:1.5;word-break:break-all;color:#B8C5D6;">
            {escaped_url}
          </p>
          <p style="margin:0;border-top:1px solid #292D34;padding-top:16px;font-size:12px;color:#858993;">
            If you did not create a Whiteboard account, you can safely ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>"""

    text_body = (
        "WHITEBOARD - Verify your email address\n\n"
        f"Confirm your email address to activate your Whiteboard account. "
        f"This single-use link expires in {ttl_minutes} minutes:\n\n"
        f"{verification_url}\n\n"
        "If you did not create a Whiteboard account, you can safely ignore this email.\n"
    )

    resolved_sender = (sender if sender is not None else settings.email_from).strip()
    return {
        "from": resolved_sender,
        "to": [to_email],
        "subject": "Verify your Whiteboard email address",
        "html": html_body,
        "text": text_body,
    }


def _post_resend_json(payload: dict[str, Any], api_key: str) -> dict[str, Any]:
    endpoint = f"{settings.resend_api_base.rstrip('/')}/emails"
    encoded = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        endpoint,
        data=encoded,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "Whiteboard-Auth/1.0",
        },
    )
    context = ssl.create_default_context()
    with urllib.request.urlopen(request, timeout=settings.resend_timeout_seconds, context=context) as response:
        status_code = getattr(response, "status", 200)
        if status_code < 200 or status_code >= 300:
            raise EmailDeliveryError(
                "Unable to send verification email right now. Please try again later.",
                code="EMAIL_DELIVERY_FAILED",
                status_code=502,
            )
        raw_body = response.read().decode("utf-8")
    parsed = json.loads(raw_body)
    if not isinstance(parsed, dict) or not isinstance(parsed.get("id"), str) or not parsed["id"].strip():
        raise EmailDeliveryError(
            "Unable to confirm verification email delivery. Please try again later.",
            code="EMAIL_DELIVERY_FAILED",
            status_code=502,
        )
    return parsed


def _classify_http_error(exc: urllib.error.HTTPError) -> tuple[str, int, str]:
    status_code = int(getattr(exc, "code", 0) or 0)
    category_map = {
        401: "provider_auth_error",
        403: "sender_or_domain_restricted",
        422: "invalid_email_payload",
        429: "provider_rate_limited",
    }
    category = category_map.get(status_code, "provider_http_error")
    provider_error = "unknown"
    try:
        raw = exc.read().decode("utf-8", errors="ignore")
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            name = parsed.get("name")
            if isinstance(name, str) and SAFE_ERROR_NAME_RE.match(name.strip().lower()):
                provider_error = name.strip().lower()
    except Exception:
        pass
    return category, status_code, provider_error


def send_verification_email(*, to_email: str, raw_token: str) -> str:
    api_key = settings.resend_api_key.strip() if settings.resend_api_key else ""
    sender = settings.email_from.strip() if settings.email_from else ""
    if not api_key or not sender:
        logger.warning("Resend delivery aborted: category=unconfigured")
        raise EmailDeliveryError(
            "Email verification delivery is not configured on the server.",
            code="EMAIL_SERVICE_UNCONFIGURED",
            status_code=503,
        )

    verification_url = build_verification_url(raw_token)
    payload = build_verification_email_payload(to_email, verification_url, sender=sender)

    try:
        result = _post_resend_json(payload, api_key)
    except EmailDeliveryError:
        logger.warning("Resend delivery failure: category=unexpected_response")
        raise
    except urllib.error.HTTPError as exc:
        category, status_code, provider_error = _classify_http_error(exc)
        logger.warning(
            "Resend delivery failure: category=%s status=%s provider_error=%s",
            category,
            status_code,
            provider_error,
        )
        raise EmailDeliveryError(
            "Unable to send verification email right now. Please try again later.",
            code="EMAIL_DELIVERY_FAILED",
            status_code=502,
        ) from exc
    except (
        urllib.error.URLError,
        http.client.HTTPException,
        TimeoutError,
        OSError,
        json.JSONDecodeError,
        UnicodeDecodeError,
        UnicodeEncodeError,
        ValueError,
    ) as exc:
        logger.warning(
            "Resend delivery failure: category=transport_or_config error_type=%s",
            type(exc).__name__,
        )
        raise EmailDeliveryError(
            "Unable to send verification email right now. Please try again later.",
            code="EMAIL_DELIVERY_FAILED",
            status_code=502,
        ) from exc

    logger.info("Resend delivery succeeded: category=delivered status=200")
    return str(result["id"])
