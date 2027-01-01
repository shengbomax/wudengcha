"""Verify local release inputs offline. --published and --website check the live release."""
from pathlib import Path
import argparse, hashlib, json, os, plistlib, re, subprocess

root = Path(__file__).resolve().parents[1]
def read(path):
    return (root / path).read_text(encoding='utf-8')
def require(condition, label):
    if not condition:
        raise SystemExit('FAIL ' + label)

record = json.loads(read('Docs/desktop.json'))
version, files = record['version'], record['packages']
require(re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version), 'invalid release version')
info = plistlib.loads((root / 'Info.plist').read_bytes())
require(info['CFBundleDisplayName'] == info['CFBundleName'] == '普尔查', 'app display name')
require(info['CFBundleShortVersionString'] == version and int(info['CFBundleVersion']) == record['macBuild'], 'Mac build')
for f in ['Windows/package.json','Windows/package-lock.json','Windows/compat/package-lock.json']:
    package = json.loads(read(f))
    require(package['version'] == version, f)
    if 'packages' in package:
        require(package['packages']['']['version'] == version, f + ' root version')
        require(package['packages']['node_modules/electron']['version'].split('.')[0] == ('43' if 'compat/' in f else '45'), f + ' runtime')
require('class="ver">'+version+'<' in read('Resources/Research.html'), 'workspace version')
require("const version='"+version+"'" in read('Accounts/Cloud/Account.js'), 'account window version')
for path in ('Service/watch.cjs','Windows/network.cjs','Windows/research.cjs','Windows/updater.cjs'):
    agents = [line for line in read(path).splitlines() if "'User-Agent':" in line and 'Puer-' in line]
    require(agents and all('/'+version+"'" in line for line in agents), 'request version '+path)
localized = [line for line in read('Localization/Account.pairs').splitlines() if line.startswith('云端账号　')]
require(len(localized)==1 and all(part.endswith(version) for part in localized[0].split('|')) and
        len(localized[0].split('|'))==2, 'account language versions')
require('applicationNameForUserAgent = AppRelease.current.webAgent' in read('Sources/Preview.swift'), 'web preview identity')
require(not re.search(r'(?:Puer|Wudengcha)(?:-Mac)?/\d', ''.join(f.read_text() for f in (root/'Sources').glob('*.swift'))), 'hardcoded Swift user agent')
project = root / '普尔查.xcodeproj/project.pbxproj'
require(project.is_file() and len(list(root.glob('*.xcodeproj/project.pbxproj')))==1, 'project name')
objects = plistlib.loads(project.read_bytes())['objects']
phase, = [o for o in objects.values() if o['isa']=='PBXSourcesBuildPhase']
compiled = [objects[objects[key]['fileRef']]['path'] for key in phase['files']]
sources = [p.name for folder in ('Sources','Tests') for p in (root/folder).glob('*.swift')]
import runpy
compiler=runpy.run_path(str(root/'Tools/BuildScripts.py'))
build, = [o for o in objects.values() if o['isa']=='PBXShellScriptBuildPhase']
require(build['inputPaths']==['$(SRCROOT)/'+f for f in ['Tools/BuildScripts.py']+compiler['INPUTS']], 'compiled script inputs')
require(build['outputPaths']==['$(DERIVED_FILE_DIR)/PuerScripts.swift'] and 'enum PuerScripts' in compiler['generate'](), 'compiled script output')
require(sorted(compiled) == sorted(sources+['PuerScripts.swift']), 'Xcode source membership')
for f in ('README.md','Docs/Account.md','Docs/Build.md','Docs/Validation.md','Linux/README.md'):
    require(version in read(f).splitlines()[0], 'document headline ' + f)
for f in [root/'README.md',*(root/'Docs').glob('*.md'),root/'Linux/README.md']:
    body = f.read_text()
    for link in re.findall(r'\]\(([^\s)]+)\)',body):
        if link.startswith(('https://','http://','#','mailto:')):
            continue
        target = (f.parent / link.split('#')[0]).resolve()
        require(root in target.parents and target.exists(), f.name+' broken link '+link)
    require(not re.search(r'Puer-(?!'+re.escape(version)+r'-)\d+\.\d+',body), f.name+' references another installer version')
models = {'mac':'macOS-universal2.dmg','windows':'Windows-x64.exe','windows-arm64':'Windows-arm64.exe','windows-x86':'Windows-x86.exe'}
models.update({'linux-'+cpu+'-'+ext.split('.')[0]: 'Linux-'+cpu+'.'+ext for cpu in ('x64','arm64') for ext in ('deb','rpm','tar.xz')})
require(set(models) == set(files), 'missing or unexpected target')
require(len(set(item['sha256'][:12] for item in files.values()))==len(models), 'duplicate package identifier')
for key, suffix in models.items():
    item = files[key]
    require(item['name']=='Puer-'+version+'-'+suffix, key+' filename')
    require(10_000_000<item['size']<250_000_000 and re.fullmatch('[0-9a-f]{64}',item['sha256']), key+' digest or length')
    require('/releases/download/'+version+'/'+item['name']+')' in read('README.md'), key+' missing README download')
workflow_names = {}
for name, targets in [('win-repack-check',[]),('mac-desktop',['mac']),('windows',['mac','windows']),('verify-download',['mac','windows']),('linux',[]),('distribute',[])]:
    f = '.github/workflows/'+name+'.yml'
    body = read(f)
    title = body.splitlines()[0].removeprefix('name: ').strip()
    require(title.startswith('普尔查 '+version+' · ') and not re.search('雾灯查|归一查',body), f+' title')
    workflow_names[f] = title
    require(set(re.findall(r'普尔查 (\d+[.]\d+[.]\d+) ·', body))=={version}, f+' release identity')
    require(not re.search(r'(?m)^\s*contents:\s*write\b|PUER_DRAFT_|\bsecrets[.\[]', body), f+' must be read-only')
    require(not re.search('wudengcha-(?:driver|install)|wudengchainstall', body, re.I), f+' stale staging path')
    for key in targets:
        require(files[key]['sha256'] in body, f+' digest '+key)
    require(not re.search(r'Puer-(?!'+re.escape(version)+r'-)\d+\.\d+',body), f+' stale release')
require('CFBundleExecutable' in read('.github/workflows/mac-desktop.yml'), 'Mac executable metadata')
# Review only a checked-out client using a system installation of Git.
def git_tool():
    if os.name=='nt':
        for name in (r'C:\Program Files\Git\cmd\git.exe', r'C:\Program Files (x86)\Git\cmd\git.exe'):
            if Path(name).is_file(): return name
        raise SystemExit('Git for Windows required in Program Files')
    for name in ('/usr/bin/git','/opt/homebrew/bin/git','/usr/local/bin/git'):
        if Path(name).is_file(): return name
    raise SystemExit('Git is required')
if (root/'.git').exists():
    tracked = subprocess.check_output([git_tool(),'ls-files','-z'],cwd=root).decode().split('\0')
    for name in filter(None,tracked):
        require(not re.search(r'(^|/)(?:admin|cloud/migrations|\.env[^/]*|node_modules|public\.json|xcuserdata|dist)(/|$)|\.(?:sql|db|sqlite|pem|p12|key|exe|dmg|deb|rpm)$', name, re.I), 'private or generated file '+name)
print('PASS Puer',version,'·',len(files),'downloads ·',len(compiled),'Swift files · project, documentation and workflows')

readme=read('README.md')
repo='shengbomax/puer'
api_url='https://api.github.com/repos/'+repo+'/releases/latest'
release_url='https://github.com/'+repo+'/releases'
for f in ('Sources/OnlineUpdate.swift','Windows/updater.cjs'):
    require(read(f).count(api_url)==1 and read(f).count(release_url)==1, f+' canonical update channel')
for f in workflow_names:
    jobs=re.findall(r"github[.]repository_id == '([^']+)'",read(f))
    require(jobs and set(jobs)=={'1519529350'}, f+' repository guard')
require('https://github.com/'+repo+')' in read('Sources/ResearchProbe.swift'), 'research client repository')
downloads='https://github.com/'+repo+'/releases/download/'+version+'/'
manifest_name='Puer-'+version+'-SHA256SUMS.txt'
require(set(re.findall(re.escape(downloads)+r'([^\s)]+)',readme))=={p['name'] for p in files.values()}|{manifest_name}, 'README release links')
require('/tag/'+version+')' in readme and '发布前检查' not in readme,'stable release link')
require('| 检查更新 | ⌘U |' not in readme and '不支持 Intel' not in readme,'instructions')
for platform in ('mac','windows','linux'):
    require('https://shengbomax.top/puer/'+platform+'/' in readme, 'missing guide '+platform)
mac_check=read('.github/workflows/mac-desktop.yml')
require("VERSION: '"+version+"'" in mac_check and 'IMAGE: '+files['mac']['name'] in mac_check, 'Mac release pin')
require('CFBundleVersion raw -o - "$app/Contents/Info.plist")" == '+str(record['macBuild'])+' ]]' in mac_check, 'Mac build pin')
require('cpu: arm64' in mac_check and 'cpu: x86_64' in mac_check, 'both Mac runners')
require('Puer-'+version+'-Windows-$cpu.exe' in read('Windows/tests/installed.ps1'),'Windows installer version')
require("proof['version']=='"+version+"'" in read('Windows/tests/linux-accept.py'),'Linux runtime version')
require("'/download/"+version+"/'" in read('Windows/tests/download.cjs'),'download verification version')
require("packageName('"+version+"',host)" in read('Windows/platform.cjs'),'update display version')
tracked_workflows = {p.relative_to(root).as_posix() for p in (root/'.github/workflows').iterdir()
                     if p.suffix.lower() in ('.yml','.yaml')}
require(tracked_workflows == set(workflow_names), 'review workflow coverage')
require('uses: $/.github/workflows/verify-download.yml' in read('.github/workflows/windows.yml'), 'same-commit workflow')
driver=json.loads(read('.github/browser/package.json'))
lock=json.loads(read('.github/browser/package-lock.json'))['packages']
require(driver.get('private') is True and set(lock)=={'','node_modules/playwright-core'}, 'isolated browser driver')
package=lock['node_modules/playwright-core']
pin=package['version']
require(re.fullmatch(r'[0-9]+[.][0-9]+[.][0-9]+',pin) and
        lock['']['dependencies']==driver['dependencies']=={'playwright-core':pin} and
        package['resolved']=='https://registry.npmjs.org/playwright-core/-/playwright-core-'+pin+'.tgz' and
        re.fullmatch(r'sha512-[A-Za-z0-9+/]{86}==',package['integrity']), 'pinned browser driver integrity')
require(read('.github/workflows/verify-download.yml').count('npm ci --prefix $driver --no-audit --no-fund --ignore-scripts')==2,
        'reproducible browser installation')
require('[[ "$executable" == "普尔查" ]]' in mac_check,'Mac executable name')
errors=runpy.run_path(str(root/'Tools/CheckBrand.py'))['audit'](root)
require(not errors, 'client naming or compatibility '+str(errors[:8]))
print('PASS Puer desktop names, version labels and compatibility identifiers')
print('PASS release links, read-only workflows, platform matrix, correct guide and build pins')

def verify_mirror_brand(tagged, current, legacy_name):
    # This mirror adds one exact exception for two historical filenames in
    # its read-only comparison workflow. No other checker drift is accepted.
    anchor = b"    if path=='Sources/OnlineUpdate.swift':"
    extra = ("""    if path=='.github/workflows/win-repack-check.yml':
        for suffix in ('macOS-arm64.dmg','Windows-x64.exe'):
            value=value.replace("'{name}-'+tag+'-"+suffix+"'","")
""").format(name=legacy_name).encode('utf-8')
    require(tagged.count(anchor)==1 and extra not in tagged and
            current==tagged.replace(anchor,extra+anchor),
            'unexpected changes to mirror name validation')


def verify_tag(legacy_name):
    def git(*args):
        return subprocess.check_output([git_tool(),*args],cwd=root,stderr=subprocess.DEVNULL)
    try:
        ref='refs/tags/'+version
        head=git('rev-parse','HEAD').decode().strip()
        git('merge-base','--is-ancestor',ref,'HEAD')
        changed=git('diff','--no-renames','--name-only','-z',ref,'HEAD').decode().split('\0')
        require(not git('status','--porcelain','--untracked-files=no'), 'tracked checkout has local edits')
    except (OSError,subprocess.CalledProcessError):
        raise SystemExit('FAIL audit requires a full checkout of main including the release tag') from None
    allowed=set(workflow_names)|{'Tools/VerifyDesktop.py','README.md','Docs/Build.md','Docs/Validation.md'}
    checker='Tools/CheckBrand.py'
    if checker in changed:
        verify_mirror_brand(git('show',ref+':'+checker),git('show','HEAD:'+checker),legacy_name)
        allowed.add(checker)
    require(not (set(filter(None,changed))-allowed), 'client source differs from Latest tag')
    print('PASS client source and package manifest match release tag')
    return head

def verify_compatibility_release(get, primary, assets, legacy_name, manifest, full):
    # Historical installers use a repository slug that matches the old package
    # prefix. Verify its stable numeric identity as well as the exact URLs.
    mirror=repo.split('/')[0]+'/'+legacy_name.lower()
    api='https://api.github.com/repos/'+mirror
    info=json.loads(get(api))
    require(info['id']==1519529350 and info['full_name']==mirror and info['default_branch']=='main'
            and not any(info[k] for k in ('private','archived','disabled')), 'old update repository')
    data=json.loads(get(api+'/releases/latest'))
    require(not data['draft'] and not data['prerelease'] and data['tag_name']==version
            and data['name']==primary['name'], 'old update release')
    mirror_assets={item['name']:item for item in data['assets']}
    require(len(mirror_assets)==len(data['assets']) and mirror_assets.keys()==assets.keys(),
            'old update asset inventory')
    base='https://github.com/'+mirror+'/releases/download/'+version+'/'
    for name,item in mirror_assets.items():
        expected=assets[name]
        require(item['state']=='uploaded' and item['browser_download_url']==base+name
                and (item['digest'],item['size'])==(expected['digest'],expected['size']),
                'old update digest, size or URL differs')
    require(get(base+manifest_name)==manifest and get(base+'SHA256SUMS.txt').splitlines()==full,
            'old update checksum files')
    print('PASS legacy update repository, latest release, asset records and both manifests')
    return api


def online(website, audit):
    from urllib.request import Request, build_opener, HTTPRedirectHandler
    from urllib.parse import urlsplit
    from urllib.error import HTTPError
    from html.parser import HTMLParser
    from time import sleep
    class Redirect(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            u=urlsplit(newurl)
            if u.scheme!='https' or u.netloc not in ('release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'):
                raise ValueError('Unexpected origin')
            return super().redirect_request(req,fp,code,msg,headers,newurl)
    opener=build_opener(Redirect)
    api='https://api.github.com/repos/'+repo
    def get(url, pdf=False):
        target=urlsplit(url)
        require(target.scheme=='https' and target.netloc in {
            'api.github.com','github.com','shengbomax.top','puer.shengbomax.top'
        } and not target.fragment and not any(c in url for c in ('\\','\r','\n','\t')), 'untrusted verification URL')
        limit=6_000_000 if pdf else 2_000_000
        for attempt in range(4):
            try:
                request=Request(url,headers={'User-Agent':'Puer-Release-Validation/'+version,'Accept-Encoding':'identity','Cache-Control':'no-cache'})
                # Only the repository API may receive the runner's read-only credential.
                # Unredirected headers do not follow redirects to release storage.
                if (target.scheme=='https' and target.netloc=='api.github.com' and
                        (url==api or url.startswith(api+'/')) and os.getenv('GITHUB_ACTIONS')=='true'
                        and os.getenv('GITHUB_REPOSITORY')==repo and os.getenv('PUER_REPO_READ')):
                    request.add_unredirected_header('Authorization','Bearer '+os.environ['PUER_REPO_READ'])
                with opener.open(request,timeout=35) as response:
                    # HTTPResponse.read(n) can return fewer bytes than Content-Length
                    # after an interrupted connection. Retry incomplete transfers only.
                    declared=response.headers.get('Content-Length')
                    if declared is not None and (not declared.isdecimal() or int(declared)>limit):
                        raise ValueError('Unexpected response length')
                    body=response.read(limit+1)
                    if response.status!=200 or len(body)>limit:
                        raise ValueError('Unexpected response length')
                    if declared is not None and len(body)!=int(declared):
                        raise EOFError('Incomplete transfer')
                    return body if pdf else body.decode('utf8')
            except Exception as exc:
                # Never log request headers, redirect targets or query strings.
                reason='HTTP '+str(exc.code) if isinstance(exc, HTTPError) else type(exc).__name__
                if attempt==3:
                    raise SystemExit('FAIL request '+target.hostname+target.path+' ('+reason+')') from None
                sleep(2**attempt)
    about=json.loads(get(api))
    require(about['full_name']==repo and not about['private'], 'repository visibility')
    require(about['default_branch']=='main' and about['homepage']=='https://puer.shengbomax.top/' and not about['archived'] and not about['disabled'],'repository settings')
    require(all(s in about['description'] for s in ['普尔查','macOS','Intel','Windows','Linux','ARM64','x86']), 'repository description')
    release=json.loads(get(api+'/releases/latest'))
    require(release['name']=='普尔查 '+version, 'release title')
    require(not release['draft'] and not release['prerelease'] and release['tag_name']==version and version in release['name'], 'latest public release')
    assets={a['name']:a for a in release['assets']}
    regular={p['name']:p for p in files.values()}
    compat_win='Wudengcha-'+version+'-Windows-x64.exe'
    compat_mac='Wudengcha-'+version+'-macOS-arm64.dmg'
    compat_universal='Puer-'+version+'-macOS-universal.dmg'
    require(len(assets)==len(release['assets']) and set(assets)==set(regular)|{compat_win,compat_mac,compat_universal,manifest_name,'SHA256SUMS.txt'},'release attachments')
    for name,item in assets.items():
        require(item['state']=='uploaded' and item['browser_download_url']==downloads+name and re.fullmatch('sha256:[0-9a-f]{64}',item['digest']),name)
        if name in regular:
            require(item['digest']=='sha256:'+regular[name]['sha256'] and item['size']==regular[name]['size'],name+' metadata')
    require(len({assets[n]['digest'] for n in (files['mac']['name'],compat_universal,compat_mac)})==3, 'Mac installer variants')
    require(assets[compat_win]['digest']==assets[files['windows']['name']]['digest'],'Windows compatibility installer')
    manifest=''.join(item['sha256']+'  '+item['name']+'\n' for item in files.values())
    require(get(downloads+manifest_name)==manifest, 'release checksum file')
    full=get(downloads+'SHA256SUMS.txt').splitlines()
    require(len(full)==len(regular)+3 and set(full)=={assets[n]['digest'][7:]+'  '+n for n in list(regular)+[compat_win,compat_mac,compat_universal]}, 'compatibility checksum file')
    print('PASS public repository, current release, all assets and compatibility files')
    legacy_name=compat_win.partition('-')[0]
    mirror_api=verify_compatibility_release(get,release,assets,legacy_name,manifest,full)
    if audit:
        # The main and compatibility checkouts have different main commits and workflow menus.
        require(json.loads(get(mirror_api+'/commits/main'))['sha']==verify_tag(legacy_name),
                'audit must use the published compatibility commit')
        menu=json.loads(get(mirror_api+'/actions/workflows?per_page=100'))
        active=[w for w in menu['workflows'] if w['state']=='active' and w['path'].startswith('.github/workflows/')]
        require(menu['total_count']==len(menu['workflows']) and len(active)==len(workflow_names) and
                {w['path']:w['name'] for w in active}==workflow_names,'GitHub Actions has stale or missing entries')
        require(all('/'+a['name']+')' in release['body'] for a in regular.values()),'release description downloads')
        print('PASS main, tag, release downloads and GitHub Actions menu')
    if not website:return
    home='https://shengbomax.top/puer/'
    landing=get('https://puer.shengbomax.top/')
    require(not re.search(r'(?<![0-9.])0[.]\d+[.]\d+\b',landing.replace(version,'')), 'stale product version')
    require(version in landing and all(home+s in landing for s in ('mac/','windows/','linux/')), 'product site')
    class Page(HTMLParser):
        def __init__(self):
            super().__init__()
            self.links=[]
            self.scripts=[]
        def handle_starttag(self,tag,attrs):
            data=dict(attrs)
            if tag=='a':self.links.append(data)
            if tag=='script' and data.get('src'):self.scripts.append(data['src'])
    require(get(home+'files/SHA256SUMS.txt')==manifest,'website checksum file')
    for target in ('','mac','windows','linux'):
        raw=get(home+(target+'/' if target else ''))
        require('普尔查' in raw and version in raw and not re.search('不支持 Intel|雾灯查|归一查',raw), 'website version '+target)
        require(not re.search(r'(?<![0-9.])0[.]\d+[.]\d+\b',raw.replace(version,'')), 'stale page version '+target)
        page=Page()
        page.feed(raw)
        expected={k for k in files if k.startswith(target)}
        for kind in ('data-package','data-backup'):
            controls=[a[kind] for a in page.links if kind in a]
            require(len(controls)==len(expected) and set(controls)==expected,'website '+kind+' '+target)
        for a in page.links:
            if 'data-backup' in a:
                key=a['data-backup']
                route=key if key in ('mac','windows') else 'desktop'
                require(a.get('href')=='/puer/backup/'+route+'?v='+files[key]['sha256'][:12],key+' backup URL')
            k=a.get('data-package')
            if not k:continue
            v=files[k]
            route=k if k in ('mac','windows') else 'desktop'
            url='/puer/files/'+route+'?v='+v['sha256'][:12]
            require(a.get('download')==v['name'] and a['href']==url,k+' URL')
            if target:require(v['sha256'] in raw.lower(),k+' displayed checksum')
        if target:
            prefix='/puer/'+target+'/Puer-'+version+'-'+('Mac' if target=='mac' else target.title())+'-Guide.pdf?v='
            guides=[a['href'] for a in page.links if a.get('href','').startswith(prefix)]
            require(len(guides)==1 and re.fullmatch('[a-f0-9]{12}',guides[0][len(prefix):]),target+' PDF link')
            if audit:
                pdf=get('https://shengbomax.top'+guides[0],pdf=True)
                require(pdf.startswith(b'%PDF-') and guides[0]==prefix+hashlib.sha256(pdf).hexdigest()[:12],target+' PDF content')
        else:
            for path in ('transfer.js','platform.js'):
                scripts=[v for v in page.scripts if v.startswith('/puer/'+path+'?v=')]
                require(len(scripts)==1,'missing script '+path)
                content=get('https://shengbomax.top'+scripts[0])
                require(scripts[0].endswith(hashlib.sha256(content.encode()).hexdigest()[:12]),'cached script '+path)
    for key,item in files.items():
        page_info=json.loads(get(home+'files/'+key+'.json?v='+item['sha256'][:12]))
        if audit:
            pinned=json.loads(get(home+'files/pins/'+item['sha256'][:12]+'.json'))
            require(pinned==page_info,key+' pinned website manifest')
        require(all(page_info[k]==item[k] for k in ('name','sha256','size')),key+' website JSON')
        offset = 0
        unit = (20 if key=='mac' else 8)*1024*1024
        for i,part in enumerate(page_info['parts']):
            location = part.get('file')=='part-%02d.bin'%i if key=='mac' else part.get('start')==offset
            require(location and part['size']==min(unit,item['size']-offset) and part['size']>0 and
                    re.fullmatch('[0-9a-f]{64}',part['sha256']), key+' invalid website block')
            offset += part['size']
        require(offset==item['size'],key+' website length')
    print('PASS both sites, installation guides, ten checked controls, backups, displayed digests and scripts')

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--published',action='store_true',help='check the main and legacy release channels')
parser.add_argument('--website',action='store_true',help='also check both official sites and all three guides')
parser.add_argument('--audit',action='store_true',help='check both sites, PDF guides, live Actions menu and tagged client code')
args=parser.parse_args()
if args.published or args.website or args.audit:online(args.website or args.audit,args.audit)
