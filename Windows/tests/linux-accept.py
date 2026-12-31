"""Run in a disposable desktop session with a new session keyring."""
import os,platform,subprocess as sp,tempfile,json,sys
from pathlib import Path
arch={'x86_64':'x64','aarch64':'arm64'}[platform.machine()]
root=Path(__file__).resolve().parents[1]
temp=Path(os.environ['TMPDIR'])
assert os.getuid()!=0 and arch==os.environ['PUER_ARCH']
assert (Path('/opt/puer/chrome-sandbox').stat().st_mode&0o4777)==0o4755
assert Path('/opt/puer/chrome-sandbox').stat().st_uid==0
def desktop_check(file):
 lines=file.read_text().splitlines()
 for entry in ('Name=普尔查','Name[zh_CN]=普尔查','Name[en]=Puer','StartupWMClass=普尔查','Exec=/opt/puer/puer','Icon=top.shengbomax.puer'):
  assert lines.count(entry)==1,entry
 sp.run(['desktop-file-validate',str(file)],check=True)
 print('PASS Linux menu, icon, executable and display names',flush=True)
desktop_check(Path('/usr/share/applications/top.shengbomax.puer.desktop'))
checks=set('public-markup first-run skip keyword-only multi-term preview-intent save-to-list simulated-deepseek report update-intent renderer-isolation packaged-resources five-default-sources masked-preview studio-isolation project-save selection-capture report-anchors project-reopen provider-icons antigravity-login-guide gemini-api-option antigravity-recheck simulated-antigravity simulated-antigravity-report two-query-modes phone-consent ip-chain private-report private-revoke privacy-local privacy-mixed-row privacy-dedup privacy-file privacy-revoke privacy-project-isolation scholar-offline privacy-comparison owner-report progressive-results retry-source connection-timeline no-legacy-ip-request process-counters'.split())
accounts=set('cloud-start isolated-account no-local-code register bilingual-account guest-capabilities guest-ipc bilingual-home no-guest-project keyring-roundtrip'.split())
def verify(exe,form,flag,marker,expected):
 with sp.Popen([str(exe),flag,'--password-store=gnome-libsecret'],cwd=temp) as p:
  code=p.wait(timeout=115)
  assert code==0,(form,flag,code)
  proof=json.loads((temp/f'{marker}-{p.pid}.json').read_text())
  assert proof['arch']==arch and proof['platform']=='linux' and proof['format']==form and proof['version']=='0.6.5'
  assert expected.issubset(proof['checks']),expected.difference(proof['checks'])
  print('PASS Linux',arch,form,flag,len(proof['checks']),flush=True)
def check(exe,form):
 verify(exe,form,'--verify-ui','Puer-verification',checks)
 verify(exe,form,'--verify-cloud-ui','Puer-account',accounts)
check('/opt/puer/puer','deb')
assert sp.run(['unshare','-Ur','true']).returncode==0,'This runner lacks unprivileged namespaces'
with tempfile.TemporaryDirectory(dir=temp) as scratch:
 folder=Path(scratch)
 sp.run(['tar','-xJf',root/f'dist/Puer-0.6.5-Linux-{arch}.tar.xz','-C',folder],check=True)
 check(folder/'puer/puer','tar.xz')
 with sp.Popen(['rpm2cpio',root/f'dist/Puer-0.6.5-Linux-{arch}.rpm'],stdout=sp.PIPE) as proc:
  sp.run(['cpio','-idm','--quiet','--no-absolute-filenames'],cwd=folder,stdin=proc.stdout,check=True)
  assert proc.wait()==0
 desktop_check(folder/'usr/share/applications/top.shengbomax.puer.desktop')
 check(folder/'opt/puer/puer','rpm')
