import errno, functools, http.server, os, sys, webbrowser

here = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    # Windows sometimes calls .js plain text, and then the hand tracking does not start
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.wasm': 'application/wasm', '.woff2': 'font/woff2'}

    def log_message(self, *a):
        pass


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    port = int(args[0]) if args else 8000
    handler = functools.partial(Handler, directory=here)
    try:
        server = http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)
    except OSError as err:
        detail = f'port {port} is already in use' if err.errno == errno.EADDRINUSE else str(err)
        print(f'Could not bind 127.0.0.1:{port}: {detail}', file=sys.stderr)
        return 1
    url = f'http://localhost:{port}'
    print(f'{url}   (Ctrl+C stops it)')
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
