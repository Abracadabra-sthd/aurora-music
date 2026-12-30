# Aurora Music

> 一款基于 **Vue 3 + Vite + Electron** 的 Windows 桌面音乐播放器：本地曲库、多音乐源、逐字歌词、7/10 段均衡器、自定义皮肤与小窗模式。

![Vue 3](https://img.shields.io/badge/Vue-3.5-42b883?logo=vuedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-47848f?logo=electron&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows-0078d4?logo=windows&logoColor=white)
![Version](https://img.shields.io/badge/version-0.12.2-8b5cf6)

## 项目简介

Aurora Music 是一个完全运行在本机的桌面音乐播放器：前端使用 Vue 3 单页应用，桌面壳由 Electron 提供，通过 NSIS 打包为 Windows 安装程序。它既支持扫描本地音乐文件夹（自动匹配同名歌词与封面），也内置了 Audius、Jamendo、Radio Browser 等免费开放音源，并支持通过扫码登录使用网易云音乐、QQ 音乐的账号曲库与更高音质。

界面采用深色玻璃拟态设计，内置多套主题并支持自选颜色创建自定义皮肤；提供固定置顶的小窗模式、可真实作用于播放音频的均衡器，以及基于 GitHub Releases 的自动更新与前端热补丁机制。

## 主要功能

### 本地音乐与播放体验
- 在「设置 → 本地音乐」中选择音乐文件夹，自动扫描子文件夹中的音频文件
- 自动配对同名 `.lrc` 歌词与封面图片，支持滚动歌词与歌词详情页
- 播放列表队列、随机打乱、清空队列，支持列表循环 / 单曲循环 / 随机播放 / 顺序播放
- 进度拖动、音量悬停滑块与滚轮调节、喜欢收藏、最近播放
- 底部播放栏固定居中，显示音质、均衡器与播放列表入口

### 多音乐源
- **Audius**：免 Key 访问热门趋势曲库
- **Jamendo**：免费开放 CC 授权曲库，支持在设置中填写自己的 Client ID
- **Radio Browser**：全球在线电台直播，支持搜索与播放
- **网易云音乐 / QQ 音乐**：支持扫码登录，未登录时展示热歌榜/推荐内容；登录后按账号权益获取更高音质与歌单内容

### 音质与均衡器
- 底栏「音质」按钮实时显示当前播放源音质；QQ 音乐 / 网易云音乐可在其中选择默认音质档位
- 内置 **7 段 / 10 段** 均衡器，两种分段独立记忆
- 提供默认、流行、摇滚、爵士、古典、低音增强、人声、高音增强等预设
- 支持保存自定义音效，均衡器真实接入音频播放链路

### 皮肤系统
- 独立「皮肤」页面，内置极光、深海、落日、森野、樱粉、黑金、石墨 7 款配色
- 支持自定义皮肤：自由选择主色、辅色、底色并实时预览
- 支持保存最多 30 套自定义皮肤，可随时应用、编辑或删除
- 切换皮肤时主界面与小窗模式配色同步更新

### 小窗模式与桌面集成
- 标题栏可一键切换小窗模式，小窗支持固定置顶
- 小窗内提供歌词显示、播放控制、播放列表与音效设置
- 自定义无边框标题栏、窗口控制按钮与统一细滚动条

### 配置迁移与自动更新
- 安装版所有配置与缓存统一保存在安装目录的 `AuroraData` 文件夹中
- 支持导出 / 导入 JSON 配置文件（包含皮肤与自定义皮肤、均衡器与自定义音效、Jamendo Client ID、默认音质、更新通道、音乐文件夹等，不包含登录凭证）
- 基于 GitHub Releases 检查更新：设置页可在 **稳定版 / Beta 版** 更新通道间切换；支持下载完整安装包，也支持只更新前端资源的热补丁
- 下载后校验文件大小与 SHA-256，校验失败时提供手动下载入口

## 界面预览

> 皮肤页面：内置皮肤与自定义配色编辑

![皮肤页面](docs/screenshots/skin-page.png)

## 技术栈

| 模块 | 技术 |
| --- | --- |
| 前端框架 | Vue 3 `<script setup>` |
| 构建工具 | Vite 8 |
| 桌面端 | Electron 45 |
| 打包发布 | electron-builder（NSIS 安装包） |
| 二维码登录 | qrcode |
| 自动更新 | GitHub Releases + 自定义热补丁机制 |

## 目录结构

```text
aurora-music/
├─ electron/              # Electron 主进程与预加载脚本
│  ├─ main.cjs            # 窗口、本地曲库扫描、更新、热补丁、配置文件导出导入
│  ├─ preload.cjs         # 渲染进程安全桥接 API
│  ├─ netease.cjs         # 网易云音乐接口
│  └─ qq.cjs              # QQ 音乐接口
├─ src/
│  ├─ App.vue             # 主界面：播放器、曲库、均衡器、皮肤页面、设置页
│  ├─ MiniPlayer.vue      # 小窗模式界面
│  ├─ main.js / mini.js   # 主窗口与小窗入口
│  └─ style.css
├─ scripts/
│  ├─ make-update-manifest.mjs  # 生成 latest.json 更新清单
│  ├─ web-patch.mjs             # 生成前端热补丁包
│  └─ publish-github.mjs        # 发布到 GitHub Releases
├─ build/                 # 图标与 NSIS 安装脚本
├─ public/                # 图标等静态资源
├─ docs/screenshots/      # README 截图
├─ index.html / mini.html
├─ vite.config.js
└─ package.json
```

> `public/songs` 与 `public/covers` 是开发时使用的本地演示音频与封面，已在 `.gitignore` 中排除，不会包含在源码仓库中。

## 快速开始

环境要求：Node.js（建议 20 及以上）与 npm，Windows 10/11。

```bash
# 安装依赖
npm install

# 浏览器预览前端（Vite 开发服务器）
npm run dev

# 构建前端并启动 Electron 桌面端
npm run app

# 仅启动 Electron（需先执行 npm run build）
npm run electron
```

## 构建与发布

```bash
# 打包 Windows 安装包并生成更新清单（release/AuroraMusic-Setup-<版本>.exe、latest.json、AuroraWeb-<版本>.json）
npm run dist:update

# 发布正式版到源码仓库 Releases（自动识别 stable 通道；只允许正式版号 x.y.z，会拒绝 -beta.N）
npm run publish:github -- Abracadabra-sthd/aurora-music

# 发布 Beta 版到 Beta 仓库 Releases（自动识别 beta 通道；只允许 x.y.z-beta.N 版本号）
npm run publish:github -- Abracadabra-sthd/aurora-music-updates
```

版本号遵循语义化版本（SemVer），安装包命名为 `AuroraMusic-Setup-<版本号>.exe`。更新与发布流程详见 [UPDATE.md](UPDATE.md)。

## 下载与更新

- 正式版更新仓库：[Abracadabra-sthd/aurora-music](https://github.com/Abracadabra-sthd/aurora-music)（Releases 只发布正式版，版本号 `x.y.z`）
- Beta 版更新仓库：[Abracadabra-sthd/aurora-music-updates](https://github.com/Abracadabra-sthd/aurora-music-updates)（发布 Beta 版本，版本号 `x.y.z-beta.N`）
- 当前最新正式版为 **v1.0.0**（由最新 Beta 版本转正）已发布于源码仓库；Beta 版本线同样从 `v1.0.0-beta.1` 起步，后续 Beta 版本稳定后去掉 `-beta.N` 后缀，按正式版号发布到源码仓库

安装版默认从稳定版通道检查更新，可在「设置 → 软件更新 → 更新通道」切换到 Beta 版；安装版可直接在软件内点击侧栏更新箭头或「设置 → 检查更新」完成升级。当仅修改前端代码时优先使用热补丁，无需重新下载完整安装包；改动了主程序的版本会自动改为下载完整安装包，并且不会上传热补丁。

## 说明与免责声明

- 本项目仅供学习与个人使用，不得用于商业用途。
- 软件不内置任何商业音乐内容；通过第三方音源播放的歌曲、电台与封面版权归原平台及版权方所有。
- 网易云音乐、QQ 音乐等在线接口为非官方接口，可能随平台调整而失效；请遵守相关平台的服务条款。
- 本项目与网易云音乐、QQ 音乐、Audius、Jamendo、Radio Browser 等第三方平台无隶属或合作关系。