"""Exercise the native connectors with synthetic inputs on macOS loopback only."""
from pathlib import Path
import os
import runpy
import hashlib
import plistlib
import json
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import parse_qs,urlsplit
routes=[]
class Fixture(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def respond(self,obj,status=200):
        d=json.dumps(obj).encode()
        self.send_response(status);self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(d)));self.end_headers();self.wfile.write(d)
    def do_GET(self):
        u=urlsplit(self.path)
        params=parse_qs(u.query)
        routes.append(u.path)
        if u.path=='/api/search' and params=={'q':['Example A+B 测试'],'n':['5']}:
            self.respond([{'entry':'example-private-note','additional':{'heading':'fake'}}])
        elif u.path=='/api/v1/vaults/fictional/contacts' and params=={'query':['Example A+B 测试']} and self.headers.get('Authorization')=='Bearer synthetic':
            self.respond({'data':[{'attributes':{'name':'example-private-contact','phone':'hidden'}}]})
        else: self.respond({},400)
    def do_POST(self):
        data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        routes.append(self.path)
        if self.path=='/analyze' and data=={'language':'en','text':'Synthetic Example\x1fExample excerpt','score_threshold':0.4}:
            self.respond([{'entity_type':'OTHER','start':0,'end':9}])
        else:self.respond({},503)

def verified_probe(args):
    # Choose the probe from a closed set. Each file is an operand for this
    # locally built QA binary. Never forward arbitrary arguments or options.
    if not args:
        return None
    mode = args[0]
    for flag in ('--search-matrix', '--retest-public', '--scholar-public'):
        if mode == flag and len(args) == 1:
            return [flag], 1500

    # Inputs and results live one level below .build/verification, staged
    # by the test operator. CLI arguments select existing entries only.
    workspace = Path(__file__).resolve().parents[2] / '.build' / 'verification'
    def owned_directory(folder):
        if folder.resolve(strict=True) != folder:
            raise SystemExit('Use an ordinary verification directory')
        info = folder.stat()
        if not folder.is_dir() or info.st_uid != os.getuid() or info.st_mode & 0o022:
            raise SystemExit('Use an owned verification directory without shared writes')
    owned_directory(workspace)

    def select(value, extension=None):
        for entry in workspace.iterdir():
            if value not in (entry.name, str(entry)) or entry.name.startswith(('.', '-')):
                continue
            if entry.is_symlink() or entry.resolve(strict=True) != entry:
                raise SystemExit('Verification inputs cannot be links')
            if extension is None:
                if entry.suffix:
                    raise SystemExit('Use an empty-suffix output folder')
                owned_directory(entry)
            else:
                if entry.suffix != extension or entry.stat().st_uid != os.getuid():
                    raise SystemExit('Unexpected verification input')
                if extension == '.app':
                    owned_directory(entry)
                elif not entry.is_file() or entry.stat().st_mode & 0o022:
                    raise SystemExit('Expected a local fixture or disk image')
            return str(entry)
        raise SystemExit('Select a staged entry in .build/verification')

    for flag in ('--google-once', '--public-pages'):
        if mode == flag and len(args) == 2:
            return [flag, select(args[1])], 170
    if mode == '--research' and len(args) in (2, 3):
        values = ['--research', select(args[1])]
        if len(args) == 3:
            values.append(select(args[2], '.json'))
        return values, 100
    for flag, timeout in (('--package', 300), ('--published', 900)):
        if mode == flag and len(args) == 3:
            return [flag, select(args[1], '.app'), select(args[2], '.dmg')], timeout
    raise SystemExit('Unexpected verification mode or argument count')

def main():
    root = Path(__file__).resolve().parents[2]
    os.chdir(root)
    build = root / ".build"
    build.mkdir(exist_ok=True)
    if build.resolve()!=build or not build.is_dir() or build.stat().st_uid!=os.getuid():
        raise RuntimeError("Expected a local build directory")
    if any(len(a)>8192 or any(c in a for c in ("\r","\n","\0")) for a in sys.argv[1:]):
        raise SystemExit("Invalid verification argument")
    probe = verified_probe(sys.argv[1:])
    with tempfile.TemporaryDirectory(dir=build) as tmp:
        work = Path(tmp)
        # Reuse the same app sources, with just the GUI entry point replaced by the probe.
        generated = work / "PuerScripts.swift"
        generate = runpy.run_path(str(root / 'Tools/BuildScripts.py'))['generate']
        generated.write_text(generate(), encoding='utf-8')
        desk = work / "TestDesk.swift"
        desk.write_text(Path("Sources/Desk.swift").read_text().replace("\n@main\n", "\n"))
        sources = [str(p) for p in sorted(Path("Sources").glob("*.swift")) if p.name != "Desk.swift"]
        sources.extend(str(p) for p in sorted(Path("Tests").glob("*.swift")))
        sources.extend([str(generated), str(desk), "Tests/Integration/Services.swift", "Tests/Integration/Welcome.swift", "Tests/Integration/Upgrade.swift", "Tests/Integration/Research.swift", "Tests/Integration/Bench.swift", "Tests/Integration/Live.swift"])
        app = work / "QA.app"
        binary = app / "Contents/MacOS/QA"
        binary.parent.mkdir(parents=True)
        info = plistlib.loads(Path("Info.plist").read_bytes())
        info.update(CFBundleIdentifier="app.wudengcha.mac.qa", CFBundleExecutable="QA",
                    CFBundleName="QA", CFBundleDisplayName="QA")
        (app / "Contents/Info.plist").write_bytes(plistlib.dumps(info))
        subprocess.run(["/usr/bin/ditto","Resources",str(app / "Contents/Resources")],check=True)
        subprocess.run(["/usr/bin/ditto","Tools/Artwork/Detective.png",str(app / "Contents/Resources/Detective.png")],check=True)
        subprocess.run(["/usr/bin/swiftc","-swift-version","5","-module-cache-path",str(build / ("modules-"+hashlib.sha256(os.fsencode(root)).hexdigest()[:12])),
                        "-target",os.uname().machine+"-apple-macos14.0","-parse-as-library",*sources,"-o",str(binary)],check=True)
        subprocess.run(["/usr/bin/codesign","--force","--sign","-",str(app)],check=True)
        if probe is not None:
            operands, timeout = probe
            subprocess.run([str(binary), *operands], check=True, timeout=timeout)
            return
        subprocess.run([str(binary),"--welcome"],check=True,timeout=16)
        with ThreadingHTTPServer(("127.0.0.1",0),Fixture) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                env = dict(os.environ, PUER_TEST_PORT=str(server.server_port))
                status = subprocess.call([str(binary)],env=env,timeout=80)
            finally:
                server.shutdown()
                thread.join()
        print("Simulated calls",len(routes))
        if status or len(routes)!=6:
            sys.exit(2)


if __name__=="__main__":
    main()
