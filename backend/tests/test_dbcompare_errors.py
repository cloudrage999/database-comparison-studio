"""Database Compare never answers a database problem with a bare HTTP 500. Errors raised by the
Oracle driver inside schema discovery, key analysis and snapshots (a missing privilege, a dictionary view this account cannot
see, a lost connection) escaped untranslated, so the API failed with 500. Every adapter query now turns them into an
AdapterError with what happened and what to do, and the application answers those with 502 and that text."""
import asyncio, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://x:y@127.0.0.1:1/z")

import pytest
oracledb = pytest.importorskip("oracledb")   # the Oracle driver is optional (experimental support)
from dbcompare import adapters as A


class Cur:
    def __init__(self, fail):
        self.fail, self.arraysize, self.description = fail, 0, [("N",)]

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    async def execute(self, sql, params=None):
        for needle, err in self.fail:
            if needle in sql:
                raise err
        self.sql = sql
        self.description = [("USERNAME",)] if "all_users" in sql else [("N",)]

    async def fetchall(self):
        return [("SHOP",)] if "all_users" in self.sql else [(1,)]


class Conn:
    version = "19.0.0"

    def __init__(self, fail):
        self.fail = fail

    def cursor(self):
        return Cur(self.fail)

    async def rollback(self):
        pass

    async def close(self):
        pass


def oracle(fail):
    ad = A.OracleAdapter({"host": "db", "port": 1521, "service_name": "X", "username": "u"}, "p")

    async def connect():
        ad.conn = Conn(fail)
        return ad.conn
    ad._connect = connect
    return ad


@pytest.mark.parametrize("ora,code", [("ORA-01031: insufficient privileges", "permission"), ("ORA-00942: table or view does not exist", "permission"),
                                      ("ORA-03113: end-of-file on communication channel", "network"), ("ORA-01013: user requested cancel", "timeout"),
                                      ("ORA-00600: internal error code", "sql")])
def test_oracle_discovery_errors_become_clear_adapter_errors(ora, code):
    ad = oracle([("FROM all_tables", oracledb.DatabaseError(ora))])
    with pytest.raises(A.AdapterError) as e:
        asyncio.run(ad.discover(["SHOP"]))
    assert e.value.code == code and e.value.message


def test_oracle_key_analysis_and_snapshot_errors_are_translated():
    ad = oracle([("COUNT(*) AS total", oracledb.DatabaseError("ORA-01031: insufficient privileges"))])
    with pytest.raises(A.AdapterError):
        asyncio.run(ad.analyze_key('"SHOP"."T" s', ['s."ID"'], "", [], None))
    ad = oracle([("SET TRANSACTION READ ONLY", oracledb.DatabaseError("ORA-01031: insufficient privileges"))])
    with pytest.raises(A.AdapterError):
        asyncio.run(ad.begin_snapshot(True))


def test_postgres_errors_are_described_by_sqlstate():
    class PgErr(Exception):
        def __init__(self, st, m):
            super().__init__(m); self.sqlstate = st
    assert A._pg_error(PgErr("42501", "permission denied for table x")).code == "permission"
    assert A._pg_error(PgErr("42P01", "relation x does not exist")).code == "permission"
    assert A._pg_error(PgErr("57014", "canceling statement")).code == "timeout"
    assert A._pg_error(PgErr("08006", "connection failure")).code == "network"
    assert A._pg_error(PgErr("XX000", "internal")).code == "sql"


def test_the_application_answers_an_adapter_error_with_502_and_words(monkeypatch):
    from fastapi import FastAPI, Request
    from fastapi.responses import JSONResponse
    from fastapi.testclient import TestClient
    import main
    handler = main.app.exception_handlers[A.AdapterError]
    app = FastAPI()
    app.add_exception_handler(A.AdapterError, handler)

    @app.get("/boom")
    async def boom():
        raise A.AdapterError("permission", "Missing privilege or object (ORA-01031).", "Grant SELECT on the tables of this dataset.")
    r = TestClient(app).get("/boom")
    assert r.status_code == 502 and r.headers["X-Error-Code"] == "permission"
    assert r.json()["detail"] == "Missing privilege or object (ORA-01031). Grant SELECT on the tables of this dataset."
