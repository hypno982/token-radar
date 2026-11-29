#!/usr/bin/env python3
"""Extract one Hermes session out of a big state.db into a small store `makefun bundle` can read.

The live store carries FTS5 virtual tables (messages_fts and its trigram sibling) whose shadow tables
break a naive copy: the schema insert fails partway and the messages insert then dies with
`no such table: main.messages_fts_trigram`. So every table whose name starts with messages_fts is
skipped up front, triggers included.

    extract_session.py <session id> <out.db> [--wait SECS] [--need MARKER]

--wait polls until the session's messages carry `tool_calls` and one of them mentions MARKER, which is
what proves the turn's writes have been flushed (Hermes persists at end of turn, not per tool call).
Exit 2 = the writes never landed, 3 = the extracted store holds no messages.
"""
import argparse
import os
import sqlite3
import sys
import time

LIVE = os.environ.get("HERMES_STATE_DB", "/root/.hermes/state.db")


def ready(session_id: str, marker: str | None) -> tuple[bool, int]:
    src = sqlite3.connect(f"file:{LIVE}?mode=ro", uri=True)
    try:
        total = src.execute("select count(*) from messages where session_id=?", (session_id,)).fetchone()[0]
        calls = src.execute(
            "select count(*) from messages where session_id=? and length(coalesce(tool_calls,''))>2",
            (session_id,),
        ).fetchone()[0]
        hit = 0
        if marker:
            hit = src.execute(
                "select count(*) from messages where session_id=? and tool_calls like ?",
                (session_id, f"%{marker}%"),
            ).fetchone()[0]
        return (calls > 0 and (marker is None or hit > 0)), total
    finally:
        src.close()


def extract(session_id: str, out: str) -> bool:
    if os.path.exists(out):
        os.remove(out)
    src = sqlite3.connect(f"file:{LIVE}?mode=ro", uri=True)
    dst = sqlite3.connect(out)
    try:
        for typ, name, sql in src.execute("select type,name,sql from sqlite_master where sql is not null"):
            if name.startswith("messages_fts"):
                continue
            if typ == "trigger":
                continue
            try:
                dst.execute(sql)
            except sqlite3.OperationalError:
                pass
        for table in ("sessions", "messages"):
            cols = [r[1] for r in dst.execute(f"pragma table_info({table})")]
            src_cols = {r[1] for r in src.execute(f"pragma table_info({table})")}
            use = [c for c in cols if c in src_cols]
            names = ",".join(use)
            holders = ",".join("?" * len(use))
            rows = src.execute(f"select {names} from {table} where {'id' if table == 'sessions' else 'session_id'}=?",
                               (session_id,)).fetchall()
            dst.executemany(f"insert into {table} ({names}) values ({holders})", rows)
        dst.commit()
        ok = dst.execute("pragma integrity_check").fetchone()[0] == "ok"
        n = dst.execute("select count(*) from messages").fetchone()[0]
        calls = dst.execute("select count(*) from messages where length(coalesce(tool_calls,''))>2").fetchone()[0]
        print(f"extract: messages={n} tool_calls={calls} integrity={ok} bytes={os.path.getsize(out)}")
        return ok and n > 0
    finally:
        dst.close()
        src.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("session_id")
    ap.add_argument("out")
    ap.add_argument("--wait", type=int, default=0)
    ap.add_argument("--need", default=None)
    a = ap.parse_args()

    if a.wait:
        deadline = time.time() + a.wait
        last = 0
        while time.time() < deadline:
            ok, total = ready(a.session_id, a.need)
            if total != last:
                print(f"wait: messages={total} flushed={ok}", flush=True)
                last = total
            if ok:
                break
            time.sleep(20)
        else:
            print("TIMEOUT waiting for the turn to flush", flush=True)
            return 2

    if not extract(a.session_id, a.out):
        print("EMPTY: the extracted store holds no messages", flush=True)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
