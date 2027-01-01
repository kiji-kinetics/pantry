"""The Mac as a shared kitchen device. A manager pairs it with a code, and nobody signs in on it.

It has the rights of a paired kitchen screen: short commands, and the decisions that the kitchen may take.
"""
import json
import time
import uuid
from dataclasses import asdict, dataclass
from email.message import Message
from pathlib import Path
from urllib.parse import quote

from . import platform_api, state

PAIRING_POLL_SECONDS = 3
# "No" and a number answer a question for this long. Its phrase works until the card closes.
ANSWER_SECONDS = 60
SESSION_COOKIE = "pantry_session"
CSRF_COOKIE = "pantry_csrf"


@dataclass(frozen=True)
class KitchenSession:
    token: str
    csrf: str
    language: str


def _path() -> Path:
    return state.home() / "kitchen.json"


def save_session(session: KitchenSession) -> None:
    state.write_private(_path(), json.dumps(asdict(session)))


def load_session() -> KitchenSession | None:
    try:
        return KitchenSession(**json.loads(_path().read_text()))
    except FileNotFoundError:
        return None


def forget_session() -> None:
    _path().unlink(missing_ok=True)


def _cookies(answered: Message) -> dict[str, str]:
    pairs = (cookie.partition(";")[0].partition("=") for cookie in answered.get_all("Set-Cookie", []))
    return {name.strip(): value for name, _, value in pairs}


def pair(origin: str, language: str, show_code) -> KitchenSession | None:
    """Shows a code, and waits until a manager types it in the Portal. None means that the code expired."""
    pairings = f"{origin}/v1/control/shared-screen/pairings"
    opened, _ = platform_api.call(pairings, "POST", {"Origin": origin}, {})
    show_code(opened["code"])
    while time.time() * 1000 < opened["expiresAt"]:
        try:
            answer, answered = platform_api.call(f"{pairings}/{opened['pairingId']}/session", "POST",
                                                 {"Origin": origin, "Authorization": f"Bearer {opened['secret']}"}, {})
        except platform_api.PlatformRefused as refused:
            if refused.status == 404:
                return None
            raise
        if answer.get("state") == "paired":
            cookies = _cookies(answered)
            return KitchenSession(cookies[SESSION_COOKIE], cookies[CSRF_COOKIE], language)
        time.sleep(PAIRING_POLL_SECONDS)
    return None


class Kitchen:
    """One voice session with Pantry. It keeps the last question, so that a phrase, a number or "no" answers it."""

    def __init__(self, origin: str, organisation_id: str, session: KitchenSession) -> None:
        self._origin = origin
        self._organisation = f"{origin}/v1/control/organisations/{quote(organisation_id, safe='')}"
        self._session = session
        self._conversation_id = f"conv_{uuid.uuid4()}"
        self._waiting: dict | None = None
        self._asked_at: float | None = None

    @property
    def language(self) -> str:
        return self._session.language

    @property
    def asks(self) -> bool:
        """The last answer asked something, so the next words need no wake phrase."""
        return self._asked_at is not None and time.monotonic() - self._asked_at < ANSWER_SECONDS

    def _headers(self) -> dict[str, str]:
        return {"Origin": self._origin, "X-Pantry-Csrf": self._session.csrf,
                "Cookie": f"{SESSION_COOKIE}={self._session.token}; {CSRF_COOKIE}={self._session.csrf}"}

    def keep(self) -> None:
        """Renews the session. A manager who removed this device ends it: the Platform answers 401."""
        platform_api.call(f"{self._origin}/v1/control/session", "GET", self._headers(), None)

    def say(self, text: str, engine: str) -> dict:
        """The answer of Pantry to one sentence. A lost answer is asked once more with the same key, so that
        nothing happens twice."""
        body = {"text": text[:500], "language": self.language, "hearers": "shop", "cards": "phone",
                "conversationId": self._conversation_id, "transcriptionPath": "shop_mac",
                "transcriptionEngine": engine, "waiting": self._waiting, "askedLast": self.asks}
        headers = {**self._headers(), "Idempotency-Key": f"spoken-{uuid.uuid4()}"}
        try:
            answer, _ = platform_api.call(f"{self._organisation}/voice/turns", "POST", headers, body)
        except (OSError, platform_api.PlatformAnswerInvalid):
            answer, _ = platform_api.call(f"{self._organisation}/voice/turns", "POST", headers, body)
        if answer.get("heard") is True:
            self._waiting = answer.get("waiting")
        self._asked_at = time.monotonic() if answer.get("heard") is True and self._waiting is not None else None
        return answer
