# Aurora Music 更新说明（GitHub Releases）

软件内置「检查更新」入口（左侧栏底部 **检查更新 v0.1.0**），更新源 **只用 GitHub Releases**（不用夸克网盘）。

## 一、客户端怎么更新

1. 启动软件或点「检查更新」→ 主进程读取 GitHub Release（匿名 API，60 次/小时/IP）→ 比较版本号（逐段数字比较，0.10.0 > 0.9.0）。
2. 有新版本 → 弹窗显示版本号、更新说明 → 点「下载新版本」→ 软件内流式下载 `AuroraMusic-Setup-<版本号>.exe` 并显示进度。
3. 下载完成 → 按 Release 里的 `sha256` / 大小 校验安装包完整性 → 通过后运行新安装包（静默覆盖安装）并自动重启。
4. 校验不通过（大小不符 / SHA-256 不一致 / 版本资源不符）→ 拒绝安装，并提示手动下载网址。

### 更新失败怎么办

检查更新失败、下载失败、校验失败、安装失败时，弹窗里会显示 GitHub Release 页面网址
`https://github.com/<owner>/<repo>/releases/latest`，并提供两个按钮：

- **打开下载页**：用系统浏览器打开该页面，手动下载 `AuroraMusic-Setup-<版本号>.exe`；
- **选择已下载的安装包**：选刚才下载的 exe，软件同样会先校验完整性再安装。

### 更新通道与更新源配置（update-config.json）

软件内置两个更新通道，可在「设置 → 软件更新 → 更新通道」里切换（切换后会自动重新检查更新）：

| 通道 | 更新源 | 版本号规则 | 用途 |
| --- | --- | --- | --- |
| 稳定版（默认） | `https://api.github.com/repos/Abracadabra-sthd/aurora-music/releases/latest` | 正式版号 `x.y.z`（如 `1.0.0`） | 源码仓库 `Abracadabra-sthd/aurora-music` 的 Releases，**只发布正式版，不发布 Beta 版本** |
| Beta 版 | `https://api.github.com/repos/Abracadabra-sthd/aurora-music-updates/releases/latest` | 预发布版号 `x.y.z-beta.N`（如 `1.0.0-beta.1`） | 更新仓库 `Abracadabra-sthd/aurora-music-updates` 的 Releases，只发布测试版本 |

**Beta 转正流程**：先以 `x.y.z-beta.N` 版本号发布到 Beta 仓库测试；稳定后把 `package.json` 版本号改成正式版号 `x.y.z`（去掉 `-beta.N` 后缀），重新打包后发布到源码仓库 Releases。发布脚本会强制校验：源码仓库拒绝带 `-beta.N` 等预发布后缀的版本号，Beta 仓库只接受 `-beta.N` 版本号。

切换通道时主进程会把配置写入 `AuroraData\update-config.json`（`%APPDATA%\local-music-player\update-config.json`）：

```json
{ "channel": "beta", "feed": "https://api.github.com/repos/Abracadabra-sthd/aurora-music-updates/releases/latest" }
```

- 老版本只写了 `"feed"` 的配置会自动按仓库地址识别为 `stable` / `beta` 对应通道（指向 `aurora-music-updates` 即 Beta 通道）。
- 读取优先级：环境变量 `AURORA_UPDATE_FEED` > 安装目录 `update-config.json` > `AuroraData\update-config.json` > 内置默认（稳定版）。
- `feed` 支持 GitHub 仓库根地址 `https://github.com/<owner>/<repo>`、API 地址、网页清单地址 `.../releases/latest/download/latest.json`，以及简写 `github:<owner>/<repo>`。
- 双通道后备：API 失败（如共享代理出口 403）自动退回网页 `latest.json`，网页被重置则换 API；两路都失败时提示的错误信息会拼上两边原因。所以 **不需要** 再配置任何下载页。

## 二、发布一个新版本

1. 修改 `package.json` 的 `version`（例如 `0.1.0` → `0.2.0`）。
2. 修改 `package.json` 的 `version`，按通道使用不同版本号：
   - 正式版（发布到源码仓库）：`x.y.z`，例如 `1.0.0`、`1.0.1`、`1.1.0`；
   - Beta 版（发布到 Beta 仓库）：`x.y.z-beta.N`，例如 `1.0.0-beta.1`、`1.1.0-beta.1`。
3. 编译 + 生成清单（产物 `release/AuroraMusic-Setup-<版本号>.exe` 与 `release/latest.json`）：

```powershell
npm run dist:update
```

4. 发布到 GitHub Releases（需要 `GITHUB_TOKEN`，classic PAT 勾 `repo`，或 fine-grained 勾 Contents 读写）。
   脚本会按仓库名自动识别通道，也可以用 `--stable` / `--beta` 或 `$env:AURORA_RELEASE_CHANNEL` 显式指定：

```powershell
$env:GITHUB_TOKEN = "ghp_xxx"
$env:UPDATE_NOTES = "本次更新说明"

# 正式版 → 源码仓库 Releases（stable 通道，只允许正式版号 x.y.z，版本号不得带 -beta 后缀）
npm run publish:github -- Abracadabra-sthd/aurora-music

# Beta 版 → Beta 仓库 Releases（beta 通道，只允许 x.y.z-beta.N 版本号）
npm run publish:github -- Abracadabra-sthd/aurora-music-updates
```

脚本会自动：创建/复用 Release（tag `v<版本号>`）→ 删除同名旧资产 → 上传 exe（以及支持热补丁时的 `AuroraWeb-<版本号>.json`）与 `latest.json` → 生成带 `channel` 的 `release/update-config.json`。
加 `$env:AURORA_APPLY_CONFIG="1"` 可顺便把 `update-config.json` 写到本机已安装软件目录（含 `AuroraData`）和 `%APPDATA%\local-music-player\`。

## 三、完整性校验规则（`electron/main.cjs` 的 `verifyInstallerFile`）

1. Release 资产大小（`size`）必须与下载文件字节数一致；
2. Release 清单里的 `sha256` 全量比对；
3. 都没有时，读取 exe 的 `ProductVersion` 必须等于目标版本号。

任何一条不通过都会取消安装，并返回手动下载页网址。

## 四、相关文件

| 文件 | 作用 |
| --- | --- |
| `electron/main.cjs` | `update:check`（GitHub 双通道比对版本，返回 `downloadUrl`）、`update:setChannel`（切换稳定版 / Beta 通道并写入配置）、`update:download`、`update:install`、`update:pickInstaller`、`update:openDownloadPage`（浏览器打开手动下载页）、`verifyInstallerFile` |
| `electron/preload.cjs` | 暴露 `checkUpdate / setUpdateChannel / downloadUpdate / installUpdate / pickInstaller / openDownloadPage` 等接口 |
| `src/App.vue` | 更新弹窗与设置页更新通道切换：发现新版本 / 下载进度 / 校验 / 安装 / 失败时显示网址并可打开下载页或选择安装包 |
| `scripts/publish-github.mjs` | 一键发布到 GitHub Releases（按目标仓库自动识别 stable / beta 通道） |
| `scripts/make-update-manifest.mjs` | 生成 `release/latest.json`（`version / notes / url / size / sha256`） |