"""Run the installed Sherlock CLI against fixed synthetic responses. No network."""
import sys, os, json, csv, tempfile, io, contextlib, runpy
from pathlib import Path
from urllib.parse import urlparse
from unittest.mock import patch
def offline(event,args):
    if event in {'socket.connect','socket.getaddrinfo','socket.sendto','socket.gethostbyname'}: raise RuntimeError("offline")
sys.addaudithook(offline)
from requests import Response
from requests.adapters import HTTPAdapter
from sherlock_project import forge_api_latest_release, __version__
from sherlock_project.sites import SitesInformation
import sherlock_project
if sys.argv[1:] == ['--templates']:
    path=Path(sherlock_project.__file__).parent/'resources/data.json'
    sources=SitesInformation(str(path),honor_exclusions=False)
    sources.remove_nsfw_sites(do_not_remove=[])
    records=[]
    for site in sources:
        raw=site.information['url']
        if raw.count('{}')!=1 or '?' in raw or '#' in raw: continue
        url=urlparse(raw)
        if not url.hostname or '{}' in url.hostname: continue
        records.append([site.name,url.hostname.removeprefix('www.'),url.path.rstrip('/')])
    print(json.dumps(records))
    sys.exit()
user="demo_user"
fixtures={"Atlas":200,"Canvas":404,"Daylight":200,"Folio":200,"Meadow":404,"Orbit":200,"Paper":404,"Studio":200}
seen=set()
def send(self,request,**kwargs):
    r=Response()
    r.request=request
    r.url=request.url
    host=urlparse(request.url).hostname
    key=host.split('.')[0].title()
    if key in fixtures and request.url=='https://'+key.lower()+'.invalid/'+user:
        seen.add(key)
        r.status_code=fixtures[key]
        r._content=b'local fixture'
    elif request.url==forge_api_latest_release:
        r.status_code=200
        r._content=json.dumps({'tag_name':'v'+__version__}).encode()
    else:
        raise RuntimeError('unrecognized fixture')
    r._content_consumed=True
    return r
with tempfile.TemporaryDirectory() as folder, patch.object(HTTPAdapter,'send',send), contextlib.redirect_stdout(io.StringIO()):
    data=Path(folder)/'sites.json'
    sites={}
    for key in fixtures:
        base='https://'+key.lower()+'.invalid'
        sites[key]=dict(urlMain=base,url=base+'/{}',errorType='status_code',username_claimed=user)
    data.write_text(json.dumps(sites))
    sys.argv=['sherlock','--print-all','--ignore-exclusions','--no-color','--json',str(data),'--csv','--folderoutput',folder,user]
    try: runpy.run_path(str(Path(sys.executable).parent/'sherlock'),run_name='__main__')
    except SystemExit as exc:
        if exc.code: raise
    out=(Path(folder)/(user+'.csv')).read_text()
    rows=list(csv.DictReader(io.StringIO(out)))
    if seen!=set(fixtures) or len(rows)!=len(seen):
        raise RuntimeError('Offline fixture coverage mismatch')
    if not all((r['exists']=='Claimed')==(fixtures[r['name']]==200) for r in rows):
        raise RuntimeError('Offline fixture results mismatch')
print(out.strip())
