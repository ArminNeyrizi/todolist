"""Preserve encoded credentials and adapt standard Postgres URLs to asyncpg."""
import ssl

import certifi
from sqlalchemy.engine import URL, make_url


def async_database_url(raw: str) -> URL:
    url = make_url(raw)
    if url.drivername in ("postgres", "postgresql", "postgresql+asyncpg"):
        url = url.set(drivername="postgresql+asyncpg")
        query = dict(url.query)
        sslmode = query.pop("sslmode", None)
        if sslmode is not None:
            query["ssl"] = sslmode
        # asyncpg does not support libpq's channel_binding DSN option.
        # If required by a provider, use authenticated TLS instead of weakening it.
        channel_binding = query.pop("channel_binding", None)
        if channel_binding == "require":
            query["ssl"] = "verify-full"
        url = url.set(query=query)
    return url


def database_connect_args(url: URL) -> dict:
    # asyncpg 0.29 expects ~/.postgresql/root.crt for verify-full DSNs.
    # Serverless deployments have no home-dir certificate; use trusted CA roots
    # while still validating the database hostname and certificate chain.
    if url.drivername == "postgresql+asyncpg" and url.query.get("ssl") == "verify-full":
        return {"ssl": ssl.create_default_context(cafile=certifi.where())}
    return {}
