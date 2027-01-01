"""Package the same electron-builder payload for DEB, RPM and portable Linux desktops."""
from pathlib import Path
import os,shutil,stat,subprocess as sp,platform,json,hashlib,sys
from tempfile import TemporaryDirectory
root=Path(__file__).resolve().parent
os.chdir(root)
# The package build runs only on disposable Linux runners with system tools.
os.environ['PATH']='/usr/bin:/bin'
def require(condition,message):
 if not condition:raise RuntimeError(message)
version=json.loads((root/'package.json').read_text())['version']
require(version=='0.6.6' and platform.system()=='Linux','Unexpected package version or operating system')
target={'x86_64':('x64','amd64','x86_64',62),'aarch64':('arm64','arm64','aarch64',183)}
arch,debarch,rpmarch,machine=target[platform.machine()]
require(os.environ['PUER_ARCH']==arch,'Incompatible target architecture')
dist=root/'dist'
base=dist/f'Puer-{version}-Linux-{arch}'
unpacked,=[f for f in dist.glob('linux*unpacked') if f.is_dir()]
exe=unpacked/'puer'
require(exe.is_file() and (unpacked/'resources/app.asar').is_file(),'Missing Electron payload')
with exe.open('rb') as f:header=f.read(20)
require(header[:6]==b'\x7fELF\x02\x01' and int.from_bytes(header[18:20],'little')==machine,'Unexpected ELF header')
require(not any(p.is_symlink() or p.name.startswith('.env') for p in unpacked.rglob('*')),'Unexpected link or local environment file')
def run(tool,*args,cwd=root):
 require(tool in ('/usr/bin/tar','/usr/bin/desktop-file-validate','/usr/bin/convert',
                  '/usr/bin/rpmbuild','/usr/bin/dpkg-deb'),'Unexpected packaging program')
 sp.run([tool,*(str(v) for v in args)],cwd=cwd,check=True)
def put(where,content,mode=0o644):
 where.parent.mkdir(parents=True,exist_ok=True)
 where.write_text(content);where.chmod(mode)
def bundle(kind):return str(base)+'.'+kind
def digest(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.digest()
def snapshot(path):
 return {p.relative_to(path).as_posix():digest(p) for p in path.rglob('*') if p.is_file() and p.name!='puer-format'}
src=snapshot(unpacked)
def compare(where,kind):
 require(snapshot(where)==src and (where/'resources/puer-format').read_text().strip()==kind,'Repacked payload mismatch')
 require(os.access(where/'puer',os.X_OK),'Missing execute permission')
 print('PASS payload and format',kind,arch,len(src),flush=True)
with TemporaryDirectory(prefix='puer-linux-') as td:
 tmp=Path(td);stage=tmp/'tree';app=stage/'opt/puer'
 shutil.copytree(unpacked,app)
 for p in stage.rglob('*'):
  if p.is_dir():p.chmod(0o755)
  elif p.is_file():p.chmod(0o755 if p.stat().st_mode&0o111 else 0o644)
 for name in ['puer','chrome-sandbox','chrome_crashpad_handler']:
  if (app/name).exists():(app/name).chmod(0o755)
 marker=app/'resources/puer-format'
 put(marker,'tar.xz\n')
 run('/usr/bin/tar','--sort=name','--owner=0','--group=0','--numeric-owner','-cJf',bundle('tar.xz'),'-C',stage/'opt','puer')
 extract=tmp/'portable';extract.mkdir()
 run('/usr/bin/tar','-xJf',bundle('tar.xz'),'-C',extract)
 compare(extract/'puer','tar.xz')
 desktop=stage/'usr/share/applications/top.shengbomax.puer.desktop'
 put(desktop,"""[Desktop Entry]
Type=Application
Name=普尔查
Name[zh_CN]=普尔查
Name[en]=Puer
Comment=Search public sources and verify citations
Comment[zh_CN]=检索公开资料、核对原文并导出研究报告
Exec=/opt/puer/puer
TryExec=/opt/puer/puer
Icon=top.shengbomax.puer
Terminal=false
Categories=Office;Education;
StartupWMClass=普尔查
""")
 run('/usr/bin/desktop-file-validate',desktop)
 icon=stage/'usr/share/icons/hicolor/512x512/apps/top.shengbomax.puer.png'
 icon.parent.mkdir(parents=True,exist_ok=True)
 run('/usr/bin/convert',root/'assets/Detective.png','-resize','512x512',icon)
 # The sandbox helper is root-owned only when installed by the system package manager.
 # Never fall back to --no-sandbox. Portable packages require working user namespaces.
 (app/'chrome-sandbox').chmod(0o4755)
 put(marker,'rpm\n')
 rpmdir=tmp/'rpmbuild';rpmdir.mkdir()
 spec=tmp/'puer.spec'
 put(spec,f"""Name: puer-desktop
Version: {version}
Release: 1
Summary: Puer public research desktop
License: Proprietary
URL: https://puer.shengbomax.top/
AutoReqProv: no
Requires: libgtk-3.so.0()(64bit), libnss3.so()(64bit), libasound.so.2()(64bit), libXss.so.1()(64bit), libXtst.so.6()(64bit), libnotify.so.4()(64bit), libsecret-1.so.0()(64bit), libdrm.so.2()(64bit), libgbm.so.1()(64bit), libxkbcommon.so.0()(64bit), xdg-utils
%global _build_id_links none
%global __os_install_post %{{nil}}
%global _binary_payload w3.xzdio
%description
Puer for web and academic research, citation checks and local projects.
%install
mkdir -p "%{{buildroot}}"
cp -a "{stage}/." "%{{buildroot}}/"
%files
%defattr(-,root,root,-)
/opt/puer
/usr/share/applications/top.shengbomax.puer.desktop
/usr/share/icons/hicolor/512x512/apps/top.shengbomax.puer.png
""")
 run('/usr/bin/rpmbuild','-bb','--define','_topdir '+str(rpmdir),spec)
 rpm,=(rpmdir/'RPMS').rglob('*.rpm')
 require(sp.check_output(['/usr/bin/rpm','-qp','--queryformat','%{ARCH}',rpm]).decode()==rpmarch,'Incorrect RPM architecture')
 shutil.copyfile(rpm,bundle('rpm'))
 rpmunpack=tmp/'rpm';rpmunpack.mkdir()
 with sp.Popen(['/usr/bin/rpm2cpio',bundle('rpm')],stdout=sp.PIPE) as proc:
  sp.run(['/usr/bin/cpio','-idm','--quiet','--no-absolute-filenames'],cwd=rpmunpack,stdin=proc.stdout,check=True)
  require(proc.wait()==0,'RPM extraction failed')
 compare(rpmunpack/'opt/puer','rpm')
 perms=sp.check_output(['/usr/bin/rpm','-qplv',bundle('rpm')]).decode().splitlines()
 require(any(l.startswith('-rwsr-xr-x') and l.endswith('/opt/puer/chrome-sandbox') for l in perms),'Invalid sandbox owner or mode')
 put(marker,'deb\n')
 put(stage/'DEBIAN/control',f"""Package: puer-desktop
Version: {version}
Architecture: {debarch}
Section: utils
Priority: optional
Maintainer: shengbomax <323036725+shengbomax@users.noreply.github.com>
Homepage: https://puer.shengbomax.top/
Installed-Size: {sum(p.stat().st_size for p in stage.rglob('*') if p.is_file())//1024+1}
Depends: libc6 (>= 2.35), libgtk-3-0 | libgtk-3-0t64, libnss3, libasound2 | libasound2t64, libxss1, libxtst6, libnotify4, libsecret-1-0, libdrm2, libgbm1, libxkbcommon0, xdg-utils
Recommends: gnome-keyring | kwalletmanager
Description: Puer public research desktop
 Search public sources, verify citations and export local reports.
""")
 run('/usr/bin/dpkg-deb','--root-owner-group','-Zxz','-z3','--build',stage,bundle('deb'))
 run('/usr/bin/dpkg-deb','-x',bundle('deb'),tmp/'deb')
 compare(tmp/'deb/opt/puer','deb')
 require(sp.check_output(['/usr/bin/dpkg-deb','--field',bundle('deb'),'Architecture']).decode().strip()==debarch,'Incorrect DEB architecture')
 print('PASS Linux packages',arch,flush=True)
