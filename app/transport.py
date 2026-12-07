"""Outbound envelope is fixed by private settings. Capture never contacts a server."""

import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import format_datetime

from app.email_research import syntax_valid

PREVIEW_ADDRESS = "preview@proofr.invalid"


def send_policy(settings):
    mode = "capture" if settings.public_demo else settings.send_mode
    recipient = (
        PREVIEW_ADDRESS
        if settings.public_demo
        else settings.test_recipient.strip() or PREVIEW_ADDRESS
    )
    sender = PREVIEW_ADDRESS if mode == "capture" else settings.smtp_from.strip()
    problems = []
    if not syntax_valid(recipient):
        problems.append("The configured test recipient must be a single valid address")
    if mode == "smtp":
        if recipient == PREVIEW_ADDRESS or not settings.test_recipient.strip():
            problems.append("Configure your own test recipient before SMTP sending")
        if not settings.smtp_host.strip() or not syntax_valid(sender):
            problems.append("Configure SMTP host and sender")
        if not settings.smtp_username or not settings.smtp_password.get_secret_value():
            problems.append("Configure SMTP username and password privately")
    return {
        "mode": mode,
        "recipient": recipient,
        "sender": sender,
        "ready": not problems,
        "problems": problems,
        "public_demo": settings.public_demo,
        "external_delivery": mode == "smtp",
        "note": "SMTP acceptance is not confirmed delivery. Only the configured self-test destination is permitted."
        if mode == "smtp"
        else "Local preview only. No message leaves the application.",
    }


def message_for(payload, policy, attempt_id, now):
    message = EmailMessage()
    message["From"] = policy["sender"]
    message["To"] = policy["recipient"]
    message["Subject"] = payload["subject"]
    message["Date"] = format_datetime(now)
    message["Message-ID"] = f"<{attempt_id}@proofr.invalid>"
    message.set_content(payload["body"])
    return message


@dataclass
class DeliveryResult:
    status: str
    detail: str


def deliver(settings, message):
    policy = send_policy(settings)
    if (
        not policy["ready"]
        or message.get_all("To") != [policy["recipient"]]
        or message.get_all("From") != [policy["sender"]]
        or message.get("Cc")
        or message.get("Bcc")
    ):
        return DeliveryResult("failed", "Server recipient/sender policy rejected the message")
    if policy["mode"] == "capture":
        return DeliveryResult(
            "captured", "Saved a local email preview. No network delivery attempted."
        )
    server = None
    sending_data = False
    try:
        context = ssl.create_default_context()
        if settings.smtp_security == "ssl":
            server = smtplib.SMTP_SSL(
                settings.smtp_host,
                settings.smtp_port,
                timeout=settings.smtp_timeout,
                context=context,
            )
        else:
            server = smtplib.SMTP(
                settings.smtp_host, settings.smtp_port, timeout=settings.smtp_timeout
            )
            server.ehlo()
            server.starttls(context=context)
            server.ehlo()
        server.login(settings.smtp_username, settings.smtp_password.get_secret_value())
        sending_data = True
        refused = server.send_message(
            message, from_addr=policy["sender"], to_addrs=[policy["recipient"]]
        )
        if refused:
            return DeliveryResult("failed", "SMTP refused the configured test recipient")
        return DeliveryResult(
            "smtp_accepted", "SMTP server accepted the self-test email. Delivery is unconfirmed."
        )
    except (smtplib.SMTPRecipientsRefused, smtplib.SMTPResponseException) as exc:
        return DeliveryResult(
            "failed",
            f"SMTP explicitly rejected the request ({type(exc).__name__}); no automatic retry",
        )
    except (OSError, smtplib.SMTPException):
        return DeliveryResult(
            "unknown" if sending_data else "failed",
            "Connection interrupted during message submission; inspect your own mailbox before any further action"
            if sending_data
            else "Could not connect, authenticate or establish TLS; retry is allowed after fixing configuration",
        )
    finally:
        if server:
            # Failure during cleanup cannot turn an already accepted message into a retryable failure.
            try:
                server.quit()
            except (OSError, smtplib.SMTPException):
                try:
                    server.close()
                except OSError:
                    pass
