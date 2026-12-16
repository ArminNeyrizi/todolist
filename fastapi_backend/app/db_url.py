"""Preserve encoded credentials and adapt standard Postgres URLs to asyncpg."""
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
