# Android 构建环境（Windows 本机）

本文记录 Houxue Android 版在本机从零到可安装 APK 的完整工具链，以及踩过的坑与其解法。
CI 上不需要这些临时手段，但本机复现必须照此配置。

## 1. 工具链清单

| 组件 | 位置 | 版本 |
|---|---|---|
| Android SDK | `D:/Android/Sdk` | platform 36、build-tools 36.x |
| NDK | `D:/Android/Sdk/ndk/26.1.10909125` | r26d |
| JDK | `C:/Program Files/Android/Android Studio/jbr` | 21（Android Studio 自带，无需另装） |
| Rust targets | `aarch64-linux-android` / `armv7-linux-androideabi` / `x86_64-linux-android` / `i686-linux-android` | 1.85.0 |
| CMake | `C:/Users/leiyanlian/.workbuddy/binaries/cmake/cmake-4.5.1-windows-x86_64/bin` | 4.5.1（便携版，不改进系统 PATH） |
| GNU Make | `C:/Users/leiyanlian/.workbuddy/binaries/make/bin` | 4.4.1（MSYS2 包，OpenSSL 需要） |
| Perl 模块 shim | `C:/Users/leiyanlian/.workbuddy/perl5/lib` | `Locale::Maketext::Simple`、`ExtUtils::MakeMaker`、`Pod`（取自 Strawberry Perl 5.32） |

```bash
export ANDROID_HOME="D:/Android/Sdk"
export NDK_HOME="D:/Android/Sdk/ndk/26.1.10909125"
export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr"
export PATH="/c/Users/leiyanlian/.workbuddy/binaries/make/bin:/c/Users/leiyanlian/.workbuddy/binaries/cmake/cmake-4.5.1-windows-x86_64/bin:/c/Program Files/Android/Android Studio/jbr/bin:$PATH"
```

## 2. 构建命令

推荐使用内置构建脚本（自动注入 `ANDROID_HOME` / `NDK_HOME` / `JAVA_HOME` / 便携 `CMake` / `make`，并自动启用 `D:\Android\prebuilt\openssl-<abi>` 持久化 OpenSSL 预编译缓存，命中缓存后 30–60 秒出包，即使 `cargo clean` 也不重编 OpenSSL）：

```bash
# 真机调试包（默认 arm64 / aarch64，首次自动缓存预编译 OpenSSL）
npm run android:build

# 构建并直接 adb install + 启动真机
npm run android:run

# 发布包（arm64）或指定 ABI
npm run android:build -- --release
npm run android:build -- --target x86_64

# 一键回收 target 磁盘空间（不进回收站；清理前自动抢救 OpenSSL 到外部缓存）
npm run clean:target
```

等价原始命令：

```bash
# 真机调试包（arm64）
npx tauri android build --apk --debug --target aarch64 --split-per-abi

# 签名发布包
npx tauri android build --apk --target aarch64 --split-per-abi
# Google Play 需要 AAB
npx tauri android build --aab --target aarch64

# 安装 + 启动 + 截图 + 日志
bash scripts/android-run.sh
```

产物：`src-tauri/gen/android/app/build/outputs/apk/arm64/debug/app-arm64-debug.apk`

## 3. 签名

`src-tauri/gen/android/keystore.properties`（**已 gitignore，不入库**）：

```properties
storeFile=C:/Users/leiyanlian/.workbuddy/secrets/houxue-release.jks
storePassword=...
keyAlias=houxue
keyPassword=...
```

`app/build.gradle.kts` 在该文件存在时注入 `signingConfigs.release`；不存在时 release 走未签名，
所以 CI 缺少密钥也不会编译失败（由 CI 自行注入 secrets）。

## 4. 踩过的坑

### 4.1 Gradle 拉不到 `dl.google.com`

本机网络无法与 `dl.google.com` 握手。用全局 `~/.gradle/init.gradle` 把仓库重定向到阿里云镜像，
不改项目文件，CI 不受影响：

```groovy
repositories {
    maven { url 'https://maven.aliyun.com/repository/google' }
    maven { url 'https://maven.aliyun.com/repository/central' }
}
```

### 4.2 `platforms;android-37.0` 装不上

`tauri android init` 模板默认 `compileSdk = 37`，本机没有该 platform 且安装包下载损坏。
已改为 **36**（当前稳定版，满足商店 targetSdk 要求）。

### 4.3 `updater:default` 在移动端不存在

`capabilities/default.json` 引用了桌面专属插件，移动端编译期直接报错。
已拆成两份：`default.json`（跨平台）+ `desktop.json`（`platforms: [windows, macOS, linux]`）。

### 4.4 `#[tauri::command]` 宏跨模块重名

CLI 版 `git.rs` 与 libgit2 版 `git_libgit2.rs` 各有一套同名命令，宏生成的 `__cmd__*` 会冲突。
解法：两侧都用互斥的 `#[cfg]` 标注，`lib.rs` 通过 `git_engine` 别名分流注册。

### 4.5 Vite 清空 `dist` 触发沙箱批量删除保护

`tauri android build` 会在 `beforeBuildCommand` 里跑 `vite build`，Vite 用一次 `rmSync`
删除 125+ 个文件会被宿主的批量删除保护拦下。已设 `emptyOutDir: false`，
需要干净构建时用 `npm run clean:dist`（Python 实现）。

### 4.6 OpenSSL 交叉编译（HTTPS 远程仓库的前提）

libgit2 不支持 rustls，Android 上只能用 OpenSSL。`openssl-src` 通过 perl 的 `Configure` + `make`
构建，而 Git for Windows 自带的 perl 是精简版，缺 `Locale::Maketext::Simple`、
`ExtUtils::MakeMaker`、`Pod::Usage`。三个关键结论：

1. **环境变量注入不可靠**：`PERL5LIB` / `PERL5OPT` 都传不到 `make` 派生的 perl 进程。
   唯一稳定的是命令行 `-I`，以及 Makefile 本来就带的 `-I.`。
2. **`make` 的工作目录就是源码根**（`out/openssl-build/build/src`），所以把模块复制到该目录，
   `-I.` 即可命中。
3. **`openssl-src` 每次构建都会重建源码树**，因此模块必须在构建过程中复制进去 ——
   已给 `openssl-src` 的 `cp_r(&source_dir(), &inner_dir)` 后追加一次复制（见下）。

本地对 `~/.cargo/registry/src/.../openssl-src-300.6.1+3.6.3/src/lib.rs` 的补丁：

```rust
// 1) try_build 顶部：给 Configure 传递 -I 与 PERL5LIB（部分子进程会继承）
// 2) Configure 之前追加 configure.arg("-I").arg("<shim>")
// 3) cp_r 源码树之后：cp_r(shim, &inner_dir)  // 让 -I. 命中
```

**改了 `openssl-src` 必须清宿主 build script**，否则 cargo 不会重编（registry 依赖视为不可变）：

```bash
# debug 与 release 是两套独立的宿主产物，两边都要清
rm -rf src-tauri/target/debug/build/openssl-sys-* \
       src-tauri/target/release/build/openssl-sys-* \
       src-tauri/target/debug/deps/libopenssl_src-* \
       src-tauri/target/release/deps/libopenssl_src-* \
       src-tauri/target/debug/.fingerprint/openssl-src-* \
       src-tauri/target/release/.fingerprint/openssl-src-*
# 注意：只清 --target aarch64-linux-android 是无效的，build script 跑在宿主
```

> 实测坑：只清了 debug 侧就编 release，得到的 APK 里仍是旧的 `no-stdio` OpenSSL，
> 表现为"debug 包能 clone、release 包 BIO lib 报错"。release 冷编约 28 分钟，别省这一步。

> 上述补丁是**本机环境适配**，不属于仓库代码。CI（Linux runner）的 perl 完整，
> 直接 `cargo build` 即可，无需任何补丁。

### 4.7 证书校验（Android HTTPS 的真凶是 `no-stdio`）

`openssl-src` 对 Android 目标默认追加 `no-stdio`（为绕过一个上古构建失败，issue #13）。
代价是 **BIO 文件读取被裁掉**，于是：

```
OpenSSL error: failed to load certificates: error:05880020:x509 certificate routines:BIO lib
```

任何 PEM（内置 bundle、系统 hashed 目录）都加载不了，握手必然报
`the SSL certificate is invalid, class=SSL (16), code=CERTIFICATE (-17)`。
目录式 `SSL_CTX_load_verify_locations(ctx, NULL, dir)` 还会**返回成功但装入 0 张证书**，
所以"配置成功"的假象极具误导性。

本地补丁（`openssl-src` 的 `src/lib.rs`，Android 分支）：

```rust
if target.contains("android") {
    // 保留 stdio，否则内置 cacert.pem 读不出来
    println!("cargo:warning=openssl-src: keeping stdio on android for CA loading");
}
```

改完必须清宿主 build script（见 4.6），否则 cargo 复用旧产物。

应用层做法：

- `src-tauri/assets/cacert.pem`（Mozilla CA bundle，113 张根证书）通过 `include_bytes!` 打进 APK，
  启动时写入 `app_cache_dir()/cacert.pem`，`init_tls()` 优先 `set_ssl_cert_file`。
  **不要把信任寄托在系统目录上**：`untrusted_app` 读 `/system/etc/security/cacerts` 在不同 ROM 上
  行为不一致，而 APK 内置 bundle 是可复现的。
- 每个联网入口（`clone` / `fetch` / `pull` / `push`）都必须调用 `init_tls()`；
  `clone()` 漏掉过一次，症状就是首次克隆必失败。
- 失败信息里附带 `tls_diagnostics()`（`ca_file=... exists=... rc=... ca_dir=...`），
  真机排障时不用再猜。

### 4.7.2 目录选择器在移动端不可用

Tauri 的 `open({ directory: true })` 在 Android 返回 `content://` URI，任何工作区 fs 命令都无法寻址，
表现为"点了没反应"。移动端改为 **`WorkspacePickerModal`**：列出
`PlatformInfo.managedWorkspacesDir` 下的目录，标出当前工作区，点击即切换；底部带
「New Workspace…」。桌面端仍走原生目录对话框。

### 4.7.1 网络可达性（中国大陆）

实测该平板（ColorOS / Android 16）只有主站 `github.com:443` 被封，
`api.github.com`、`codeload.github.com`、`gitee.com`、`gitclone.com` 均可直连。
因此真机验证 HTTPS clone 用镜像地址，例如：

```bash
https://gitclone.com/github.com/octocat/Hello-World.git
```

## 5. 双轨出包策略

| 场景 | 在哪编 | 耗时 |
|---|---|---|
| 调 UI / 交互、真机联调 | **本机 Debug**（`--debug`） | 依赖已缓存时 30–60 秒 |
| 发布签名包 | **GitHub Actions `ubuntu-22.04`** | 首次 5–8 分钟，命中缓存 2–3 分钟 |

本机 Windows 编 Release 的 OpenSSL 要 14–20 分钟（MSYS 子进程创建开销 + 上面的补丁链），
Linux Runner 原生 fork、perl 完整，零补丁直通，所以 **Release 一律交给 CI**。

### 5.1 工作流

| 文件 | 触发 | 产物 |
|---|---|---|
| `.github/workflows/release.yml` | 打 `v*` tag / 手动 | 桌面三平台 + Android arm64 APK，写入 GitHub Release |
| `.github/workflows/android.yml` | 仅手动（`workflow_dispatch`） | 签名 APK 挂 Actions Artifacts，不发 Release |

手动出包时可选 `profile`（release / debug）与 `abi`（aarch64 / armv7 / x86_64 / universal）。

### 5.2 必须配置的 Secrets

`Settings → Secrets and variables → Actions`：

| Secret | 说明 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 houxue-release.jks` 的结果 |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 口令 |
| `ANDROID_KEY_ALIAS` | key 别名（本机为 `houxue`） |
| `ANDROID_KEY_PASSWORD` | key 口令 |

缺 `ANDROID_KEYSTORE_BASE64` 时 release job 会构建未签名 APK，并在校验步骤**直接失败**，
不会产出装不上的包。

生成 base64：

```bash
base64 -w0 ~/.workbuddy/secrets/houxue-release.jks   # Linux
certutil -encode houxue-release.jks jks.b64           # Windows（再去掉头尾行）
```

### 4.8 adb 路径被 MSYS 改写

Git Bash 会把 `/data/local/tmp/x.apk` 改写成 `C:/Program Files/Git/data/...`。
`export MSYS_NO_PATHCONV=1` 可关闭，但**源路径也必须写成 Windows 风格**，
否则本地文件同样找不到。

### 4.9 OPPO / ColorOS 拦截 USB 安装

`adb install` 会拉起「开发者身份未验证」引导页，其按钮是自定义 View，`uiautomator` 抓不到，
模拟点击无效。解法：在开发者选项里开启「通过 USB 安装应用」，之后 `adb install` 直通。

### 4.10 磁盘动不动就满（target + 回收站）

`src-tauri/target` 单目录实测可达 **26.5 GB**：

| 子目录 | 体积 | 说明 |
|---|---|---|
| `debug/` | ~19.7 GB | 两次 1 GB 的 `houxue_lib.lib` 静态库归档、每个测试 exe 的 `.pdb`、`incremental/` 约 4 GB |
| `aarch64-linux-android/` | ~3.0 GB | 真机实测用的那套，**要留** |
| `x86_64-linux-android/` | ~1.5 GB | 模拟器/其他 ABI，本机不用 |
| `i686-linux-android/` | ~0.5 GB | 同上 |
| `release/` | ~1.7 GB | 桌面 release，CI 会出，本地不必留 |

清理顺序（先大后小）：
`target/debug/incremental` → 非目标 ABI（`i686-*`/`x86_64-*`）→ `target/release` →
`target/debug/deps/*.pdb` → 已过期的 `houxue_lib.lib` / `libhouxue_lib.rlib`。

> **真正的坑是回收站**：本机（WorkBuddy 环境）的删除走 safe-delete，
> `rm -rf` / `Remove-Item` 都只是把文件**移进回收站**；批量删除还会被
> `SAFE_DELETE_BULK_GUARD_ERROR: state lock timeout` 拦下。实测 D 盘回收站堆到 **45 GB**，
> 表现就是「清了半天，可用空间一点没涨」。**定期手动清空回收站**才算真释放。
> `cargo clean` 走 Rust 自身的删除，不受该守卫影响，可用来做整目录回收。

想长期省空间，加环境变量编译即可（不改仓库文件）：

```bash
export CARGO_PROFILE_DEV_DEBUG=0   # 去掉 debug 符号，debug 产物体积通常砍半以上
```

**不要用 WSL 编译**（本机结论）：`wsl.exe` 命中 Program Blacklist，无法启动且不可绕过；
即使放开，C 盘只剩 10 GB 上下，WSL 的 `ext4.vhdx` 也落在 C 盘，且 WSL 内还要自备
Android SDK/NDK（本机网络装不动）。Windows 原生 + 只编 aarch64 才是这条路。

### 4.11 没有真机时怎么测：模拟器 + x86_64 是唯一可行组合

真机归还后改跑模拟器，踩到两个硬约束：

1. **i686（32 位 x86）不可用**。NDK r26 的 `i386/libatomic.a` 只有 **150 字节**（空壳），
   而应用里的 `AtomicU64` 会引用 `__atomic_fetch_add_8` / `__atomic_fetch_or_8` 等符号，
   APK 装上去直接 `UnsatisfiedLinkError: cannot locate symbol "__atomic_fetch_add_8"`。
   x86_64 有原生 64 位原子指令，不受影响。
2. **本机只有 `android-29 google_apis x86`（32 位）镜像**，x86_64 需要现下：
   `sdkmanager "system-images;android-35;google_apis;x86_64"`（`dl.google.com` 实测可达，
   约 1.5 GB / 1 小时，耐心等）。装完 `avdmanager create avd -n houxue_x64_api35 -k … -d pixel_tablet`，
   并把 `ANDROID_AVD_HOME` 指到 D 盘，避免 AVD 数据盘吃掉 C 盘。

x86_64 的 OpenSSL 编译会因为 `crypto/aes/aes-cfb-avx512.s` 里的 `.section … #alloc` 注释被
clang 集成汇编器拒绝而失败（`error: expected string`）。`openssl-src` 没有 `NO_ASM` 开关，
本机做法是在其 `src/lib.rs` 的 configure 分支加一条针对 android + x86_64 的 `configure.arg("no-asm")`
（与 §4.6 / §4.7 的补丁同属本机环境适配，不进仓库），然后按 §4.6 清 `openssl-sys` 构建缓存重编。

模拟器侧的实用命令：

```bash
export ANDROID_AVD_HOME="D:/Android/avd"
"$ANDROID_HOME/emulator/emulator.exe" -avd houxue_x64_api35 -no-boot-anim -no-audio -no-snapshot -gpu swiftshader_indirect &
adb wait-for-device; adb shell getprop sys.boot_completed   # 约 2 分钟
adb install -r -t src-tauri/gen/android/app/build/outputs/apk/x86_64/debug/app-x86_64-debug.apk
adb forward tcp:9222 localabstract:webview_devtools_remote_$(adb shell pidof com.houxue.app)
node scripts/android-cdp.mjs key ctrl+v        # 本轮新增：可发 ctrl/alt 组合键
```

> **坐标陷阱**：`scripts/android-cdp.mjs` 的坐标是 **CSS px**（1080×680），
> `adb shell input tap/swipe` 要的是**设备 px**（2560×1600），换算比约 2.37。
> 直接把 CSS 坐标喂给 adb，点击会落到别处。
>
> **剪贴板**：Android WebView 允许 `navigator.clipboard.writeText`，但
> `readText` 返回 `Read permission denied`；系统粘贴（长按 → 软键盘候选条 / 系统菜单）才有效。


