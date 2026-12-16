"""What a Python API did for each request: its SQL, log and time. The IDE puts this folder on
PYTHONPATH when it starts the API and reads OPENIDEA_TRACE_FILE, one JSON object a line.

Nothing is imported for the API: each library is changed when the API itself imports it. Of a request
without a `traceparent` only its end is written, and a process that serves no HTTP is left alone."""

import os
import sys


def _own_sitecustomize():
    """Python loads one `sitecustomize`: the environment's own still runs after this one."""
    import importlib.util

    here = os.path.dirname(os.path.abspath(__file__))
    for folder in sys.path:
        if os.path.abspath(folder or ".") == here:
            continue
        path = os.path.join(folder, "sitecustomize.py")
        if os.path.isfile(path):
            spec = importlib.util.spec_from_file_location("sitecustomize", path)
            if spec and spec.loader:
                spec.loader.exec_module(importlib.util.module_from_spec(spec))
            return


def _install(file):
    import contextvars
    import functools
    import importlib.abc
    import json
    import re
    import threading
    import time

    root = os.environ.get("OPENIDEA_TRACE_ROOT") or os.getcwd()
    max_bytes = 64 * 1024 * 1024
    max_text = 16 * 1024
    parent = re.compile(r"^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-", re.I)
    current = contextvars.ContextVar("openidea_trace", default=None)
    # Inside a layer that reports for the ones below it.
    inside = contextvars.ContextVar("openidea_inside", default=False)
    # A list the framework's router leaves the matched route in.
    matched = contextvars.ContextVar("openidea_route", default=None)
    lock = threading.Lock()

    def short(text):
        text = str(text)
        return text if len(text) <= max_text else text[:max_text] + "…"

    def write(kind, trace, **fields):
        entry = {"kind": kind, "trace": trace, "at": time.time() * 1000}
        entry.update((k, v) for k, v in fields.items() if v is not None)
        try:
            line = (json.dumps(entry, default=str) + "\n").encode("utf-8", "replace")
            with lock, open(file, "ab") as out:
                if out.tell() > max_bytes:
                    out.truncate(0)
                out.write(line)
        except Exception:
            pass  # A full disk or a removed folder loses the trace, not the request.

    started = [False]

    def start():
        if not started[0]:
            started[0] = True
            write("start", "")

    def millis(since):
        return round((time.perf_counter() - since) * 1000, 2)

    def failure(trace, error):
        if not trace:
            return
        import traceback

        text = "".join(traceback.format_exception(type(error), error, error.__traceback__))
        write("log", trace, level="Error", category="unhandled", text=f"{type(error).__name__}: {error}", error=short(text))

    def source():
        """The line of the project that asked for it."""
        frame = sys._getframe(2)
        # SQLAlchemy's async engine runs the query on a greenlet: the project's lines are on its parent.
        greenlets = sys.modules.get("greenlet")
        above = greenlets.getcurrent().parent if greenlets else None
        while frame:
            path = frame.f_code.co_filename
            if path.startswith(root) and not re.search(r"[\\/](?:site-packages|dist-packages|\.?venv|env)[\\/]", path):
                return {"file": path, "line": frame.f_lineno}
            frame = frame.f_back
            if frame is None and above is not None:
                frame, above = above.gr_frame, above.parent
        return {}

    def bound(values, prefix="?"):
        """The values bound to a statement as [name, text]: by position, or by name."""
        try:
            if isinstance(values, list) and values and isinstance(values[0], (tuple, list, dict)):
                values = values[0]  # executemany: the first of them shows what it does.
            if hasattr(values, "items"):
                pairs = [(f":{name}", value) for name, value in values.items()]
            else:
                pairs = [(f"{prefix}{i}", value) for i, value in enumerate(values or (), 1)]

            def text(value):
                if value is None:
                    return None
                if isinstance(value, (bytes, bytearray, memoryview)):
                    return f"{len(value)} bytes"
                return value if isinstance(value, str) else value.isoformat() if hasattr(value, "isoformat") else str(value)

            shown = [(name, text(value)) for name, value in pairs[:100]]
            return [[n, v[:200] + "…" if v and len(v) > 200 else v] for n, v in shown] or None
        except Exception:
            return None  # A value that can't be printed.

    def sql(text, since, where, error=None, values=None):
        trace = current.get()
        if trace:
            problem = str(error) if error else None
            write("sql", trace, text=short(text), ms=millis(since), error=problem, values=values, **where)

    # --- requests

    def asked(method, path, agent):
        return {"method": method, "path": short(path or "/"), "agent": agent[:200] if agent else None}

    def asgi(owner, route=lambda scope: None):
        own = owner.__call__

        @functools.wraps(own)
        async def call(self, scope, receive, send):
            if scope.get("type") != "http" or current.get() is not None:
                return await own(self, scope, receive, send)
            headers = {name: value.decode("latin-1") for name, value in scope.get("headers") or ()}
            found = parent.match(headers.get(b"traceparent", ""))
            trace, status, since = found.group(1) if found else "", [None], time.perf_counter()
            sent = asked(scope.get("method"), scope.get("path"), headers.get(b"user-agent"))

            async def sending(message):
                if message.get("type") == "http.response.start":
                    status[0] = message.get("status")
                await send(message)

            token, routes = current.set(trace), []
            matched.set(routes)
            try:
                return await own(self, scope, receive, sending)
            except Exception as error:
                failure(trace, error)
                status[0] = status[0] or 500
                raise
            finally:
                write("request", trace, ms=millis(since), status=status[0], text=routes[-1] if routes else route(scope), **sent)
                current.reset(token)

        owner.__call__ = call
        start()

    def wsgi(owner, name):
        own = getattr(owner, name)

        @functools.wraps(own)
        def call(self, environ, start_response):
            if current.get() is not None:
                return own(self, environ, start_response)
            found = parent.match(environ.get("HTTP_TRACEPARENT", ""))
            trace, status, since = found.group(1) if found else "", [None], time.perf_counter()
            path = (environ.get("SCRIPT_NAME") or "") + (environ.get("PATH_INFO") or "")
            sent = asked(environ.get("REQUEST_METHOD"), path, environ.get("HTTP_USER_AGENT"))

            def starting(line, *rest, **options):
                status[0] = int(line.split(" ", 1)[0])
                return start_response(line, *rest, **options)

            token, routes = current.set(trace), []
            matched.set(routes)
            try:
                return own(self, environ, starting)
            except Exception as error:
                failure(trace, error)
                status[0] = status[0] or 500
                raise
            finally:
                write("request", trace, ms=millis(since), status=status[0], text=routes[-1] if routes else None, **sent)
                current.reset(token)

        setattr(owner, name, call)
        start()

    def starlette(module):
        asgi(module.Starlette, lambda scope: getattr(scope.get("route"), "path", None))

    def flask(module):
        own = module.Flask.full_dispatch_request

        @functools.wraps(own)
        def dispatch(self, *args, **options):
            from flask import request

            if matched.get() is not None and request.url_rule is not None:
                matched.get().append(request.url_rule.rule)
            return own(self, *args, **options)

        module.Flask.full_dispatch_request = dispatch
        wsgi(module.Flask, "wsgi_app")

    def django_routes(module):
        own = module.BaseHandler.resolve_request

        @functools.wraps(own)
        def resolve(self, request):
            found = own(self, request)
            if matched.get() is not None:
                matched.get().append("/" + found.route.lstrip("^/"))
            return found

        module.BaseHandler.resolve_request = resolve

    def django_wsgi(module):
        wsgi(module.WSGIHandler, "__call__")

    def django_asgi(module):
        asgi(module.ASGIHandler)

    # --- log

    def logs(module):
        own = module.Logger.handle
        levels = [(50, "Critical"), (40, "Error"), (30, "Warning"), (20, "Information"), (0, "Debug")]

        @functools.wraps(own)
        def handle(self, record):
            trace = current.get()
            # SQLAlchemy's `echo` and Django's query log say what the queries below already do.
            if trace and not record.name.startswith(("sqlalchemy.engine", "django.db.backends")):
                try:
                    error = module.Formatter().formatException(record.exc_info) if record.exc_info else None
                    level = next(name for least, name in levels if record.levelno >= least)
                    write("log", trace, level=level, category=record.name, text=short(record.getMessage()), error=error and short(error))
                except Exception:
                    pass  # A message whose arguments don't fit it: logging says so itself.
            return own(self, record)

        module.Logger.handle = handle

    # --- queries

    def sqlalchemy(module):
        from sqlalchemy import event

        pending = "_openidea"

        @event.listens_for(module.Engine, "before_cursor_execute")
        def before(conn, cursor, statement, parameters, context, executemany):
            if current.get() and context is not None:
                setattr(context, pending, (time.perf_counter(), source(), inside.set(True)))

        def finish(context, statement, parameters, error=None):
            state = context and getattr(context, pending, None)
            if not state:
                return
            delattr(context, pending)
            since, where, token = state
            sql(statement, since, where, error, bound(parameters))
            try:
                inside.reset(token)
            except ValueError:
                inside.set(False)  # An async driver ended it in another context.

        @event.listens_for(module.Engine, "after_cursor_execute")
        def after(conn, cursor, statement, parameters, context, executemany):
            finish(context, statement, parameters)

        @event.listens_for(module.Engine, "handle_error")
        def failed(found):
            finish(found.execution_context, found.statement, found.parameters, found.original_exception)

    def timed(owner, name, text, values=lambda args: bound(args[0] if args else None)):
        own = owner.__dict__.get(name)
        if own is None:
            return

        @functools.wraps(own)
        def call(self, query, *args, **options):
            if not current.get() or inside.get():
                return own(self, query, *args, **options)
            since, where, token = time.perf_counter(), source(), inside.set(True)
            try:
                result = own(self, query, *args, **options)
            except Exception as error:
                sql(text(self, query), since, where, error, values(args))
                raise
            finally:
                inside.reset(token)
            sql(text(self, query), since, where, None, values(args))
            return result

        setattr(owner, name, call)

    def timed_async(owner, name, text, values=lambda args: bound(args[0] if args else None)):
        own = owner.__dict__.get(name)
        if own is None:
            return

        @functools.wraps(own)
        async def call(self, query, *args, **options):
            if not current.get() or inside.get():
                return await own(self, query, *args, **options)
            since, where, token = time.perf_counter(), source(), inside.set(True)
            try:
                result = await own(self, query, *args, **options)
            except Exception as error:
                sql(text(self, query), since, where, error, values(args))
                raise
            finally:
                inside.reset(token)
            sql(text(self, query), since, where, None, values(args))
            return result

        setattr(owner, name, call)

    def plain(_, query):
        return query.decode("utf-8", "replace") if isinstance(query, bytes) else query

    def django_queries(module):
        for name in ("execute", "executemany"):
            timed(module.CursorWrapper, name, plain)

    def psycopg(module):
        def text(cursor, query):
            return plain(cursor, query) if isinstance(query, (str, bytes)) else query.as_string(cursor)

        for name in ("execute", "executemany"):
            timed(module.Cursor, name, text)
            timed_async(module.AsyncCursor, name, text)

    def asyncpg(module):
        for name in ("execute", "executemany", "fetch", "fetchrow", "fetchval", "fetchmany"):
            many = name == "executemany"
            timed_async(module.Connection, name, plain, lambda args, many=many: bound(list(args[0]) if many and args else args, "$"))

    # --- each library as the API imports it

    patches = {
        "starlette.applications": starlette,
        "flask.app": flask,
        "django.core.handlers.base": django_routes,
        "django.core.handlers.wsgi": django_wsgi,
        "django.core.handlers.asgi": django_asgi,
        "logging": logs,
        "sqlalchemy.engine": sqlalchemy,
        "django.db.backends.utils": django_queries,
        "psycopg": psycopg,
        "asyncpg.connection": asyncpg,
    }

    def patch(name, module):
        try:
            patches.pop(name)(module)
        except Exception:
            pass  # A version that looks different: that part isn't seen.

    class Finder(importlib.abc.MetaPathFinder):
        def find_spec(self, name, path=None, target=None):
            if name not in patches:
                return None
            for finder in sys.meta_path:
                if finder is self or not hasattr(finder, "find_spec"):
                    continue
                spec = finder.find_spec(name, path, target)
                if spec is None:
                    continue
                if spec.loader and hasattr(spec.loader, "exec_module"):
                    own = spec.loader.exec_module

                    def exec_module(module):
                        own(module)
                        patch(name, module)

                    try:
                        spec.loader.exec_module = exec_module
                    except AttributeError:
                        return None
                return spec
            return None

    sys.meta_path.insert(0, Finder())
    for name in list(patches):
        if name in sys.modules:
            patch(name, sys.modules[name])


_file = os.environ.get("OPENIDEA_TRACE_FILE")
if _file:
    try:
        _install(_file)
    except Exception:
        pass  # The API starts as it would without the IDE.
_own_sitecustomize()
