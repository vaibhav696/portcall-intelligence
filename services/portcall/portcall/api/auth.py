"""Sign-in with Supabase Auth.

When PORTCALL_SUPABASE_URL is set, every data endpoint needs a Supabase access token
(Authorization: Bearer ...). The token proves who the user is; their PortCall role is
read from the `profiles` table in the same Supabase project (supabase/migrations),
using the user's own token, so row level security applies. Roles are cached for a
minute, so a role changed on the profile page takes effect within that time.

Supabase signs tokens with an asymmetric key (ES256 or RS256, published as JWKS) on
current projects, or with the shared JWT secret (HS256) on older ones. Both work; HS256
needs PORTCALL_SUPABASE_JWT_SECRET.
"""
import json
import time
import urllib.parse
import urllib.request
from functools import lru_cache

import jwt

from portcall.config import settings

ROLES = ("port_authority", "shipping_agent", "terminal_operator", "marine")
ROLE_TTL_SECONDS = 60


class AuthError(Exception):
    """The token is missing, expired, or not signed by this Supabase project."""


def enabled() -> bool:
    return bool(settings.supabase_url)


def _base() -> str:
    return settings.supabase_url.rstrip("/")


@lru_cache(maxsize=4)
def _jwks_client(base: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{base}/auth/v1/.well-known/jwks.json", cache_keys=True, lifespan=600)


def verify(token: str) -> dict:
    """Return the token's claims, or raise AuthError."""
    try:
        alg = jwt.get_unverified_header(token).get("alg")
        if alg == "HS256":
            # Only accept a shared-secret token when a secret is configured, so a public
            # key can never be used as an HMAC secret.
            if not settings.supabase_jwt_secret:
                raise AuthError("This project expects tokens signed with its signing key.")
            key, algorithms = settings.supabase_jwt_secret, ["HS256"]
        else:
            key, algorithms = _jwks_client(_base()).get_signing_key_from_jwt(token).key, ["ES256", "RS256"]
        return jwt.decode(
            token, key, algorithms=algorithms, audience="authenticated", issuer=f"{_base()}/auth/v1",
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError as e:
        raise AuthError("Your session is not valid any more. Sign in again.") from e


_roles: dict[str, tuple[str | None, float]] = {}


def fetch_role(user_id: str, token: str) -> str | None:
    """Read the user's role from Supabase (profiles table, own row only)."""
    query = urllib.parse.urlencode({"id": f"eq.{user_id}", "select": "role"})
    req = urllib.request.Request(
        f"{_base()}/rest/v1/profiles?{query}",
        headers={"apikey": settings.supabase_publishable_key, "Authorization": f"Bearer {token}", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=5) as res:
        rows = json.load(res)
    return rows[0]["role"] if rows else None


def role_for(claims: dict, token: str) -> str | None:
    user_id = claims["sub"]
    cached = _roles.get(user_id)
    if cached and cached[1] > time.monotonic():
        return cached[0]
    role = fetch_role(user_id, token)
    role = role if role in ROLES else None
    _roles[user_id] = (role, time.monotonic() + ROLE_TTL_SECONDS)
    return role
