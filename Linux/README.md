# 普尔查 0.6.6 · Linux

和 Windows 共用 [Electron 桌面客户端](../Windows/)。原生架构由构建机决定。x86_64 对应 x64，aarch64 对应 ARM64。

## 构建

在安装 Node.js 24、npm、Python 3 的 Ubuntu 22.04 构建机上准备 `desktop-file-utils`、`imagemagick`、`rpm`、`rpm2cpio`、`cpio`、`xz-utils`、`dpkg-dev` 和常规桌面运行库。在仓库根目录执行 `bash Linux/build.sh`。开发包使用离线账号示例。三个安装包位于 `Windows/dist`，脚本会检查架构、程序文件、桌面入口和每个包的摘要。

- [Linux 打包程序](../Windows/build-linux.py) 配置桌面入口、图标、依赖和沙箱。
- [平台选择](../Windows/platform.cjs) 根据系统、架构和原安装格式检查更新。
- [桌面验收](../Windows/tests/linux-accept.py) 在独立的图形会话验证工作台、访客权限和系统密钥环。

## 安装

在下载目录核对摘要，再选一种方式。以下示例为 x64，ARM64 请把文件名中的 x64 改为 arm64。

- Ubuntu 22.04 及以上、Debian 12 及以上使用 `sudo apt install ./Puer-0.6.6-Linux-x64.deb`。
- Fedora 使用 `sudo dnf install ./Puer-0.6.6-Linux-x64.rpm`。
- 便携版在空目录解压 `tar -xJf Puer-0.6.6-Linux-x64.tar.xz`，以普通用户运行 `./puer/puer`。

DEB 需要 glibc 2.35 及以上版本。需要图形桌面、GTK 3、NSS 和可用的 Chromium 沙箱。便携版需要系统允许非特权用户命名空间。若系统限制便携程序，使用对应系统包并保持沙箱开启。持久登录需要可用的 GNOME Keyring 或兼容密钥环。
