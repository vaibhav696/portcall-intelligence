"""Supabase sign-in: token checks and roles, with a local signing key standing in for Supabase."""
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import text

from portcall.db import engine

try:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
except Exception:  # pragma: no cover
    pytest.skip("database not reachable", allow_module_level=True)

from fastapi.testclient import TestClient  # noqa: E402

from portcall.api import auth  # noqa: E402
from portcall.api.main import app  # noqa: E402
from portcall.config import settings  # noqa: E402

URL = "https://example-project.supabase.co"
KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())
ROLES = {"pa-user": "port_authority", "agent-user": "shipping_agent", "no-role": None}


class FakeJwks:
    def get_signing_key_from_jwt(self, token):
        return type("Key", (), {"key": KEY.public_key()})()


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(settings, "supabase_url", URL)
    monkeypatch.setattr(settings, "supabase_jwt_secret", "")
    monkeypatch.setattr(auth, "_jwks_client", lambda base: FakeJwks())
    monkeypatch.setattr(auth, "fetch_role", lambda user_id, token: ROLES.get(user_id))
    auth._roles.clear()
    return TestClient(app)


def token(sub="pa-user", key=KEY, alg="ES256", **over):
    claims = {"sub": sub, "aud": "authenticated", "iss": f"{URL}/auth/v1", "exp": int(time.time()) + 600, "role": "authenticated"}
    claims.update(over)
    return {"Authorization": f"Bearer {jwt.encode(claims, key, algorithm=alg)}"}


def test_health_stays_open(client):
    assert client.get("/api/health").status_code == 200


def test_no_token_is_refused_even_with_a_role_header(client):
    res = client.get("/api/ports", headers={"X-Role": "port_authority"})
    assert res.status_code == 401
    assert res.headers["www-authenticate"] == "Bearer"


def test_valid_token_reads_data(client):
    assert client.get("/api/ports", headers=token()).status_code == 200
    assert client.get("/api/ports/OMSOH/calls", headers=token()).status_code == 200


def test_role_comes_from_the_profile_not_the_header(client):
    headers = token("agent-user") | {"X-Role": "port_authority"}
    res = client.post("/api/calls/3/decisions", headers=headers, json={"option_key": "x", "accept": True})
    assert res.status_code == 403
    assert "Port Authority" in res.json()["detail"]


def test_account_without_a_role_is_refused(client):
    res = client.get("/api/ports", headers=token("no-role"))
    assert res.status_code == 403


@pytest.mark.parametrize("bad", [
    {"key": OTHER_KEY},                       # signed by someone else
    {"exp": int(time.time()) - 10},           # expired
    {"aud": "anon"},                          # not a signed-in user
    {"iss": "https://other.supabase.co/auth/v1"},  # another project
])
def test_bad_tokens_are_refused(client, bad):
    assert client.get("/api/ports", headers=token(**bad)).status_code == 401


def test_shared_secret_tokens_need_a_configured_secret(client, monkeypatch):
    hs = token(key="a-secret-that-is-long-enough-for-hs256!", alg="HS256")
    assert client.get("/api/ports", headers=hs).status_code == 401
    monkeypatch.setattr(settings, "supabase_jwt_secret", "a-secret-that-is-long-enough-for-hs256!")
    assert client.get("/api/ports", headers=hs).status_code == 200
