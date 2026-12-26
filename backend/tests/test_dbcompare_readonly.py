"""A compared PostgreSQL database cannot be written to through Database Compare: every session starts with
default_transaction_read_only = on, on top of the read-only transactions the comparison uses. Real PostgreSQL."""
import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://x:y@127.0.0.1:1/z")
from pg_helper import TempPg  # noqa: E402

_pg = TempPg()
pytestmark = pytest.mark.skipif(not _pg.url, reason="no PostgreSQL available")


def teardown_module(_):
    _pg.stop()


def _params():
    from urllib.parse import urlparse
    u = urlparse(_pg.url.replace("+asyncpg", ""))
    return {"host": u.hostname, "port": u.port, "database": u.path.lstrip("/"), "username": u.username or "postgres",
            "tls": {"mode": "disable"}, "schemas": ["public"]}, u.password or ""


def test_a_session_of_the_comparison_cannot_write():
    import asyncpg
    from dbcompare import adapters as A
    params, pw = _params()

    async def go():
        setup = await asyncpg.connect(_pg.url.replace("+asyncpg", ""))
        await setup.execute("CREATE TABLE IF NOT EXISTS t_ro (id int primary key); INSERT INTO t_ro VALUES (1) ON CONFLICT DO NOTHING")
        await setup.close()
        ad = A.make("postgres", params, pw)
        await ad._connect()
        try:
            assert await ad.conn.fetchval("SHOW default_transaction_read_only") == "on"
            assert await ad.conn.fetchval("SELECT count(*) FROM t_ro") == 1, "reading works"
            for sql in ("INSERT INTO t_ro VALUES (2)", "UPDATE t_ro SET id = 3", "DELETE FROM t_ro", "CREATE TABLE t_x (a int)",
                        "DROP TABLE t_ro", "TRUNCATE t_ro"):
                with pytest.raises(asyncpg.exceptions.ReadOnlySQLTransactionError):
                    await ad.conn.execute(sql)
        finally:
            await ad.conn.close()
        check = await asyncpg.connect(_pg.url.replace("+asyncpg", ""))
        assert await check.fetchval("SELECT count(*) FROM t_ro") == 1, "nothing changed"
        await check.close()
    asyncio.run(go())
