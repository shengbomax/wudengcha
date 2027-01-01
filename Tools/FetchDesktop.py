"""On hosted runners, validate the public release and retrieve only the selected target."""
from pathlib import Path
from contextlib import nullcontext
import re, tempfile
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.parse import urlparse
import hashlib, json, os, platform, sys, time
root = Path(__file__).resolve().parents[1]
meta = json.loads((root/'Docs/desktop.json').read_text())
version = meta['version']
if not re.fullmatch(r'[0-9]+[.][0-9]+[.][0-9]+', version):
    raise SystemExit('Invalid version')
assets = meta['packages']
base = 'https://github.com/shengbomax/puer/releases/download/'+version+'/'
class CheckedRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url = urlparse(newurl)
        if url.scheme != 'https' or url.netloc not in ('release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'):
            raise ValueError('Unexpected release host')
        return super().redirect_request(req,fp,code,msg,headers,newurl)
opener = build_opener(CheckedRedirect)
def fetch(file, target=None, info=None):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*',file):
        raise ValueError('Invalid release filename')
    for attempt in range(4):
        try:
            if target is not None and attempt:
                target=target.with_name('retry-'+str(attempt))
            with opener.open(Request(base+file, headers={'User-Agent':'Puer-Desktop-Check/'+version,'Accept-Encoding':'identity'}),timeout=90) as reply:
                if reply.status != 200: raise ValueError('Unexpected response')
                if info is None: return reply.read(65536).decode('utf8')
                digest = hashlib.sha256()
                count = 0
                with (target.open('xb') if target is not None else nullcontext(None)) as f:
                    while True:
                        block = reply.read(1024*1024)
                        if not block: break
                        count += len(block)
                        if count > info['size']: raise ValueError('Size exceeded')
                        if f is not None: f.write(block)
                        digest.update(block)
                if count != info['size'] or digest.hexdigest() != info['sha256']: raise ValueError('Wrong file')
                print('PASS', file, count, digest.hexdigest(), flush=True)
                return target
        except Exception:
            if attempt == 3: raise SystemExit('Failed to verify '+file) from None
            time.sleep(2**attempt)
def main():
    if os.environ.get('GITHUB_ACTIONS')!='true' or os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted':
        raise SystemExit('Run on a disposable GitHub hosted runner')
    index = fetch('Puer-'+version+'-SHA256SUMS.txt')
    if index != ''.join(a['sha256']+'  '+a['name']+'\n' for a in assets.values()):
        raise SystemExit('Public manifest differs from checked client')
    os_name = platform.system()
    cpu = os.environ['PUER_ARCH']
    if os_name == 'Windows' and cpu in ('arm64','ia32','x64'):
        names=[{'x64':'windows','arm64':'windows-arm64','ia32':'windows-x86'}[cpu]]
    elif os_name == 'Linux' and cpu in ('x64','arm64'):
        names=['linux-'+cpu+'-'+kind for kind in ('deb','rpm','tar')]
    else: raise SystemExit('Unexpected platform')
    dest=root/'Windows/dist'
    dest.mkdir(exist_ok=True)
    if dest.is_symlink() or dest.resolve()!=dest or not dest.is_dir():
        raise SystemExit('Expected the local build directory')
    for name in names:
        file=assets[name]
        output=dest/file['name']
        if output.is_symlink() or output.exists() or output.parent.resolve()!=dest: raise SystemExit('Expected an empty destination')
        # A failed transfer cannot expose a partial installer or replace another file.
        with tempfile.TemporaryDirectory(prefix='verify-',dir=dest) as folder:
            staged=Path(folder)/'installer'
            complete=fetch(file['name'],staged,file)
            os.link(complete,output)
        if name=='windows':
            older='Wudengcha-'+version+'-Windows-x64.exe'
            # Compare compatibility bytes in the stream without creating a second executable.
            fetch(older,info=file)
if __name__=='__main__': main()
