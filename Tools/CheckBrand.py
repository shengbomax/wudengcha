"""Inspect names in the client tree or packaged Mac without accessing user data."""
from pathlib import Path
import html, json, plistlib, re, sys, unicodedata
PRODUCT = '普尔查'
FORMER = re.compile(r'雾灯[查査]?|霧燈[查査]?|归一查|歸一查|普洱查|普而查|wu[ _-]?deng[ _-]?cha|gui[ _-]?yi[ _-]?cha|早期工程仅供查阅|公开仓库中保留的早期|源码不随安装包',re.I)
TEXT = {'.cjs','.js','.ts','.mjs','.yml','.yaml','.html','.css','.swift','.ps1','.py','.txt','.md','.sh','.pairs','.json','.plist','.pbxproj','.nsh','.strings','.xml','.desktop'}
PUBLIC = {'Sources','Tests','Accounts','Service','Localization','Linux','Windows','Tools','Docs','Resources','普尔查.xcodeproj','.github'}
SKIP={'node_modules','.build','.git','xcuserdata','dist','__pycache__','assets','local-ui'}
def normalize(body):
    v=unicodedata.normalize('NFKC',html.unescape(body))
    return re.sub(r'\\u([0-9a-fA-F]{4})',lambda m:chr(int(m[1],16)),v).replace(chr(0x200B),'').replace(chr(0xFEFF),'')
def legacy_ok(path,line):
    # Only erase the technical literals in their specific contexts, never a whole line.
    value=line
    if path in {'Info.plist','普尔查.xcodeproj/project.pbxproj','build.sh','Sources/AccountPreview.swift','Sources/Language.swift','Sources/ResearchController.swift','Sources/Support.swift','Tests/PuerChecks.swift','Tests/Integration/Live.swift','Tests/Integration/Welcome.swift','Tests/Integration/check_services.py'}:
        value=value.replace('app.wudengcha.mac','')
    if path=='Windows/package.json':
        value=value.replace('"top.shengbomax.wudengcha"','')
    if path in {'Resources/ResearchCore.js','Tests/Fixtures/Upgrade04.json','Tests/Fixtures/MacProjects.json','Windows/tests/research.test.cjs'}:
        value=value.replace('wudengcha.research','')
    if path=='Sources/AIConnector.swift':
        value=value.replace('"wudengcha.cloud.connection.v1"','')
    if path in {'Tests/Integration/Welcome.swift','Sources/SearchBrowser.swift'}:
        value=value.replace('"wudengcha.welcome.01"','')
    if path=='Sources/ResearchStore.swift':
        value=value.replace('appendingPathComponent("雾灯查",isDirectory:true)','')
    if path=='Windows/main.cjs':
        value=value.replace("path.join(app.getPath('appData'),'雾灯查')",'')
    if path=='.github/workflows/win-repack-check.yml':
        for suffix in ('macOS-arm64.dmg','Windows-x64.exe'):
            value=value.replace("'Wudengcha-'+tag+'-"+suffix+"'","")
    if path=='Sources/OnlineUpdate.swift':
        value=value.replace('volume.appendingPathComponent("雾灯查.app")','').replace('"Wudengcha-\\(tag)-macOS-arm64.dmg"','')
    if path=='Sources/Support.swift':
        value=value.replace('static let legacyExecutable = "雾灯查"','')
    if path in {'Tests/UpgradeChecks.swift','Windows/tests/installed.ps1','Windows/tests/update.test.cjs','Tools/FetchDesktop.py'}:
        value=re.sub(r"Wudengcha-(?=([0-9]+[.][0-9]+([.][0-9]+)?|['\"]\+version\+['\"])-(Windows-x64[.]exe|macOS-arm64[.]dmg))",'',value)
    if path in {'Tools/VerifyDesktop.py','Windows/tests/download.cjs'}:
        if re.search(r'not re[.]search\(|!/.+?/[gi]*[.]test\(|compat_(mac|win)=',line):return ''
    return value
def files(root):
    for f in root.iterdir():
        if f.is_symlink():continue
        if f.is_file() and f.suffix in TEXT:yield f
        if not f.is_dir() or f.name not in PUBLIC:continue
        for p in f.rglob('*'):
            if SKIP.intersection(p.relative_to(root).parts) or p.is_symlink() or not p.is_file():continue
            if any(x.endswith('.xcworkspace')for x in p.parts):continue
            if p.relative_to(root).as_posix().startswith(('Windows/service/','Windows/account/')):continue
            if p.name=='public.json' or p.suffix not in TEXT:continue
            yield p
def audit(root):
    errors=[]
    def check(test,name):
        if not test:errors.append(name)
    info=plistlib.loads((root/'Info.plist').read_bytes())
    for k in ('CFBundleExecutable','CFBundleDisplayName','CFBundleName'):
        check(info[k]==PRODUCT,'Info.plist '+k)
    check(info['CFBundleIdentifier']=='app.wudengcha.mac','existing Mac installation identity')
    objects=plistlib.loads((root/'普尔查.xcodeproj/project.pbxproj').read_bytes())['objects']
    build=[x['buildSettings'] for x in objects.values() if 'PRODUCT_BUNDLE_IDENTIFIER' in x.get('buildSettings',{})]
    check(len(build)==2,'Xcode build configurations')
    for b in build:
        check(b.get('PRODUCT_NAME')==PRODUCT and b.get('EXECUTABLE_NAME') in (PRODUCT,'$(PRODUCT_NAME)'),'Xcode executable')
        check(b.get('PRODUCT_BUNDLE_IDENTIFIER')==info['CFBundleIdentifier'],'Xcode compatibility')
    js=json.loads((root/'Windows/package.json').read_text())
    check(js['productName']==PRODUCT and js['name']=='puer','Windows and Linux application names')
    check(js['build']['appId']=='top.shengbomax.wudengcha','Windows upgrade identity')
    check(js['build']['linux']['executableName']=='puer','Linux command')
    for lock in ('package-lock.json','compat/package-lock.json'):
        data=json.loads((root/'Windows'/lock).read_text())
        for item in (data,data['packages']['']):
            check(item['name']==js['name']=='puer' and item['version']==js['version'],lock)
    desktop=(root/'Windows/build-linux.py').read_text()
    check('Name=普尔查' in desktop and 'Name[zh_CN]=普尔查' in desktop and 'StartupWMClass=普尔查' in desktop,'Linux desktop integration')
    check((root/'Tests/PuerChecks.swift').is_file(),'client verification source')
    check(js['version']==info['CFBundleShortVersionString'],'Mac and Windows version')
    prompt='PUER_OK'
    for f in ('Sources/Providers.swift','Sources/ReportSheet.swift','Windows/analysis.cjs','Localization/Client.pairs'):
        body=(root/f).read_text()
        check(body.count(prompt)>=(1 if f=='Sources/ReportSheet.swift'else 2),f+' test reply')
    for p in files(root):
        rel=p.relative_to(root).as_posix()
        if rel=='Tools/CheckBrand.py':continue
        check(not FORMER.search(normalize(rel)),rel+' filename')
        body=normalize(p.read_text())
        if (rel.startswith(('Accounts/','Localization/','.github/workflows/')) or rel=='README.md' or
                (rel.startswith(('Docs/','Linux/')) and rel.endswith('.md') and rel not in ('Docs/Validation.md','Docs/Credits.md')) or
                (rel.startswith('Windows/') and '/tests/' not in rel and p.suffix in {'.js','.cjs','.css','.html'}) or
                (rel.startswith('Resources/') and p.suffix in {'.js','.css','.html'})):
            for previous in re.findall(r'(?<![.0-9])0[.]([0-9]+)[.]([0-9]+)(?![.0-9])',body):
                prior='0.'+'.'.join(previous)
                check(prior==js['version'],rel+' stale version '+prior)
        for i,line in enumerate(body.splitlines(),1):
            for found in re.findall(r'(?:普尔查|Puer(?:-(?:Mac|Windows|Linux|Desktop))?)[ /-]+(?:v)?(\d+\.\d+(?:\.\d+)?)(?=$|[^.0-9]|\.(?![0-9]))',line):
                if rel.startswith(('Tests/','Windows/tests/','Tools/')) or rel=='Sources/OnlineUpdate.swift':continue
                check(found==js['version'],rel+' old branded version at '+str(i))
            check(not FORMER.search(legacy_ok(rel,line)),rel+' line '+str(i))
    return errors
if __name__=='__main__':
    root=Path(__file__).resolve().parents[1]
    if len(sys.argv)>2 or (len(sys.argv)==2 and sys.argv[1] not in (str(root), str(root)+'/') and not (sys.argv[1]=='.' and Path.cwd()==root)):
        raise SystemExit('Check only the source tree containing this script')
    errors=audit(root)
    if errors:
        for error in errors:print('CHECK',error)
        print('FAIL',len(errors),'name checks')
        sys.exit(1)
    print('PASS public product names, executables, prompts and legacy compatibility')
