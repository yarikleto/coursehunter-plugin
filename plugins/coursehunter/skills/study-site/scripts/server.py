#!/usr/bin/env python3
"""Local server for a study site.

  python3 server.py --site study-plans/site/<slug> [--port 8765] [--grader] [--open]

Serves the app (this skill's app/ folder), the site's data/ folder, and a small JSON API that stores progress,
answers and feedback in the site's state/ folder. Binds to 127.0.0.1 only. Standard library only.

API
  GET  /api/state                 -> {"progress": {...}, "answers": {...}, "feedback": {...}, "grader": {...}}
  PUT  /api/progress   body=json  -> replaces state/progress.json (a daily backup is kept in state/backups/)
  POST /api/answer     body={"qid", "text", "self", "points", "at"?} -> appends or updates state/answers.json
  POST /api/grade      body={"qid"?, "text"?, "points"?, "all"?, "harness"?} -> auto-grades via hbridge rpc
  GET  /files/<path>              -> a read-only .md/.txt/.json file under site/materials (for in-app reading)
"""
import argparse
import json
import mimetypes
import os
import shutil
import sys
import threading
import webbrowser
from datetime import date, datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import grader  # noqa: E402

APP_DIR = Path(__file__).resolve().parent.parent / "app"
LOCK = threading.Lock()
MAX_BODY = 5 * 1024 * 1024
READABLE = {".md", ".txt", ".json"}


def read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def inside(base, target):
    try:
        target.resolve().relative_to(base.resolve())
        return True
    except ValueError:
        return False


class Handler(BaseHTTPRequestHandler):
    site: Path = None
    grading: bool = False
    harness: str = "claude"
    effort: str = "low"
    use_docker: bool = False

    def parse_request(self):
        if not super().parse_request():
            return False
        host = self.headers.get("Host")
        port = self.server.server_port
        if host not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            self.send_error(HTTPStatus.FORBIDDEN)
            return False
        return True

    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ---- helpers
    def send_json(self, obj, status=HTTPStatus.OK):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path):
        if not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/json", "application/javascript"):
            ctype += "; charset=utf-8"
        if path.suffix == ".md":
            ctype = "text/markdown; charset=utf-8"
        data = path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BODY:
            raise ValueError("empty or too large body")
        return json.loads(self.rfile.read(n).decode("utf-8"))

    def same_origin(self):
        origin = self.headers.get("Origin")
        host = self.headers.get("Host", "")
        return origin is None or origin == "http://" + host

    # ---- routes
    def do_GET(self):
        url = urlparse(self.path)
        path = unquote(url.path)
        state = self.site / "state"
        if path == "/api/state":
            with LOCK:
                self.send_json({
                    "progress": read_json(state / "progress.json", {}),
                    "answers": read_json(state / "answers.json", {}),
                    "feedback": read_json(state / "feedback.json", {}),
                    "grader": grader.status(self.harness, self.use_docker) if self.grading else {"available": False},
                })
            return
        if path.startswith("/data/"):
            target = self.site / path.lstrip("/")
            if inside(self.site / "data", target):
                self.send_file(target)
            else:
                self.send_error(HTTPStatus.FORBIDDEN)
            return
        if path.startswith("/files/"):
            root = self.site / "materials"
            target = root / path[len("/files/"):]
            if inside(root, target) and target.suffix in READABLE:
                self.send_file(target)
            else:
                self.send_error(HTTPStatus.FORBIDDEN)
            return
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        target = APP_DIR / rel
        if inside(APP_DIR, target) and target.is_file():
            self.send_file(target)
        else:
            self.send_file(APP_DIR / "index.html")  # SPA fallback

    def do_PUT(self):
        if urlparse(self.path).path != "/api/progress":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not self.same_origin():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        try:
            obj = self.body_json()
            if not isinstance(obj, dict):
                raise ValueError("progress must be an object")
        except ValueError as e:
            self.send_json({"error": str(e)}, HTTPStatus.BAD_REQUEST)
            return
        state = self.site / "state"
        with LOCK:
            cur = state / "progress.json"
            backup = state / "backups" / f"progress-{date.today().isoformat()}.json"
            if cur.exists() and not backup.exists():
                backup.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(cur, backup)
            obj["savedAt"] = datetime.now(timezone.utc).isoformat(timespec="microseconds")
            write_json(cur, obj)
        self.send_json({"ok": True, "savedAt": obj["savedAt"]})

    def do_POST(self):
        route = urlparse(self.path).path
        if route not in ("/api/answer", "/api/grade"):
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not self.same_origin():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        try:
            a = self.body_json()
            if not isinstance(a, dict):
                raise ValueError("body must be a JSON object")
        except ValueError as e:
            self.send_json({"error": str(e)}, HTTPStatus.BAD_REQUEST)
            return

        if route == "/api/answer":
            qid, text = a.get("qid"), (a.get("text") or "").strip()
            if not isinstance(qid, str) or not qid or not text:
                self.send_json({"error": "qid and text are required"}, HTTPStatus.BAD_REQUEST)
                return
            existing_at = a.get("at")
            with LOCK:
                path = self.site / "state" / "answers.json"
                answers = read_json(path, {})
                arr = answers.setdefault(qid, [])
                updated = None
                if isinstance(existing_at, str) and existing_at:
                    for item in reversed(arr):
                        if item.get("at") == existing_at:
                            item["text"] = text
                            item["self"] = a.get("self")
                            item["points"] = a.get("points") or []
                            updated = item
                            break
                if updated is None:
                    updated = {
                        "at": datetime.now(timezone.utc).isoformat(timespec="microseconds"),
                        "text": text,
                        "self": a.get("self"),
                        "points": a.get("points") or [],
                    }
                    arr.append(updated)
                write_json(path, answers)
            self.send_json({"ok": True, "at": updated["at"]})
            return

        if not self.grading:
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        # POST /api/grade
        harness = a.get("harness") or self.harness
        if harness not in ("claude", "codex"):
            self.send_json({"error": "harness must be 'claude' or 'codex'"}, HTTPStatus.BAD_REQUEST)
            return
        if not grader.find_hbridge():
            self.send_json({"error": "hbridge binary not found on host"}, HTTPStatus.SERVICE_UNAVAILABLE)
            return

        targets = []
        ans_path = self.site / "state" / "answers.json"
        fb_path = self.site / "state" / "feedback.json"

        if a.get("all"):
            with LOCK:
                answers = read_json(ans_path, {})
                feedback = read_json(fb_path, {})
            for qid, arr in answers.items():
                if not arr:
                    continue
                last = arr[-1]
                if feedback.get(qid, {}).get("forAt") == last.get("at"):
                    continue
                targets.append((qid, last["text"], last["at"]))
        else:
            qid = a.get("qid")
            if not isinstance(qid, str) or not qid:
                self.send_json({"error": "qid or all=true is required"}, HTTPStatus.BAD_REQUEST)
                return
            raw_text = (a.get("text") or "").strip()
            with LOCK:
                answers = read_json(ans_path, {})
                arr = answers.setdefault(qid, [])
                if raw_text:
                    # Save or reuse latest matching text so feedback.forAt always points to a stored answer
                    if arr and arr[-1].get("text") == raw_text:
                        entry = arr[-1]
                    else:
                        entry = {
                            "at": datetime.now(timezone.utc).isoformat(timespec="microseconds"),
                            "text": raw_text,
                            "self": a.get("self"),
                            "points": a.get("points") or [],
                        }
                        arr.append(entry)
                        write_json(ans_path, answers)
                    targets.append((qid, entry["text"], entry["at"]))
                elif arr:
                    last = arr[-1]
                    targets.append((qid, last["text"], last["at"]))
                else:
                    self.send_json({"error": "no answer text to grade"}, HTTPStatus.BAD_REQUEST)
                    return

        graded, errors = {}, {}
        for qid, text, for_at in targets:
            try:
                fb = grader.grade_one(
                    self.site, qid, text, for_at,
                    harness=harness, effort=self.effort, use_docker=self.use_docker,
                )
                with LOCK:
                    cur = read_json(fb_path, {})
                    cur[qid] = fb
                    write_json(fb_path, cur)
                graded[qid] = fb
            except Exception as e:
                errors[qid] = str(e)

        status = HTTPStatus.OK if (graded or not errors) else HTTPStatus.BAD_GATEWAY
        resp = {"ok": bool(graded) or not errors, "graded": graded, "errors": errors}
        if not a.get("all") and len(targets) == 1:
            q0, _, at0 = targets[0]
            resp["at"] = at0
            if q0 in graded:
                resp["feedback"] = graded[q0]
            elif q0 in errors:
                resp["error"] = errors[q0]
        self.send_json(resp, status)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", required=True, help="site folder (contains data/plan.json)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--grader", action="store_true", help="enable optional hbridge grading")
    ap.add_argument("--open", action="store_true", help="open the browser")
    ap.add_argument("--harness", choices=["claude", "codex"], default=os.environ.get("STUDY_GRADER_HARNESS", "claude"))
    ap.add_argument("--effort", choices=["minimal", "low", "medium", "high"], default=os.environ.get("STUDY_GRADER_EFFORT", "low"))
    ap.add_argument("--docker", action="store_true", default=os.environ.get("STUDY_GRADER_DOCKER") == "1")
    a = ap.parse_args()
    site = Path(a.site).expanduser().resolve()
    if not (site / "data" / "plan.json").is_file():
        sys.exit(f"no data/plan.json in {site}")
    (site / "state").mkdir(exist_ok=True)
    Handler.site = site
    Handler.grading = a.grader
    Handler.harness = a.harness
    Handler.effort = a.effort
    Handler.use_docker = a.docker
    httpd = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    url = f"http://127.0.0.1:{httpd.server_port}/"
    g = grader.status(a.harness, a.docker)
    g_info = f"grader: hbridge:{g['harness']} ({'docker' if g['docker'] else 'local'})" if a.grader and g["available"] else "grader: off"
    print(f"study-site: {url}  (site: {site}; {g_info})", flush=True)
    if a.open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
