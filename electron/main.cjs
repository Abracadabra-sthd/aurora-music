// Aurora Music — Electron 主进程
// 作用：把 Vite 构建出来的 dist/index.html 装进独立桌面窗口，
// 并在运行时扫描 songs 文件夹（音频 + 同名 .lrc + 同名封面），通过 song:// 协议提供给页面播放。
const { app, BrowserWindow, protocol, ipcMain, shell, Menu, net, dialog, screen } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const { Readable } = require('node:stream')
const { fileURLToPath } = require('node:url')
const netease = require('./netease.cjs')
const qq = require('./qq.cjs')
const QRCode = require('qrcode')

const APP_NAME = 'Aurora Music'
const SCHEME = 'song'

// ===== 更新接口配置 =====
// 更新通道（稳定版 / Beta 版）：两个通道分别对应独立的 GitHub Releases 更新源。
// 稳定版走源码仓库 Abracadabra-sthd/aurora-music 的 Releases；Beta 版走更新仓库 Abracadabra-sthd/aurora-music-updates。
// 可在设置页切换；配置文件 update-config.json 里保存 { "channel": "stable" | "beta", "feed": "..." }。
// 兼容旧配置：只写了 feed 且指向某个通道仓库时会自动识别为对应通道；也可用 AURORA_UPDATE_FEED 临时覆盖。
// feed 支持：
//   - GitHub 仓库地址：https://github.com/<owner>/<repo>（也支持带 /releases/latest）
//   - GitHub Releases API 地址：https://api.github.com/repos/<owner>/<repo>/releases/latest
//     或简写 github:<owner>/<repo>
//   - GitHub 网页清单地址：https://github.com/<owner>/<repo>/releases/latest/download/latest.json
//   - 普通更新清单 latest.json：https://...、本地磁盘路径 D:\updates\latest.json、目录、或 \\NAS\share 共享目录
const UPDATE_CHANNELS = {
  stable: {
    label: '稳定版',
    feed: 'https://api.github.com/repos/Abracadabra-sthd/aurora-music/releases/latest',
    web: 'https://github.com/Abracadabra-sthd/aurora-music/releases/latest/download/latest.json',
  },
  beta: {
    label: 'Beta 版',
    feed: 'https://api.github.com/repos/Abracadabra-sthd/aurora-music-updates/releases/latest',
    web: 'https://github.com/Abracadabra-sthd/aurora-music-updates/releases/latest/download/latest.json',
  },
}
const DEFAULT_UPDATE_CHANNEL = 'stable'
const DEFAULT_UPDATE_FEED = UPDATE_CHANNELS[DEFAULT_UPDATE_CHANNEL].feed

// ===== 本地数据目录（统一收纳缓存与配置）=====
// 打包版：全部存到「安装目录\AuroraData」这一个文件夹里（Chromium 缓存、Local Storage、settings.json、
// update-config.json、updates 更新包缓存都在这里）；首次运行会把旧位置 %APPDATA%\local-music-player 里的
// 配置（settings.json / update-config.json / Local Storage）迁移过来。
// 开发时保持默认 %APPDATA%\local-music-player，不污染项目目录；可用环境变量 AURORA_DATA_DIR 覆盖（测试用）。
// 升级安装包时 NSIS 卸载程序本来会清空安装目录，build/installer.nsh 里做了备份/恢复，保证 AuroraData 不丢。
const DATA_DIR_NAME = 'AuroraData'

function legacyUserDataDir() {
  return path.join(process.env.APPDATA || app.getPath('appData'), 'local-music-player')
}

function resolveDataDir() {
  if (process.env.AURORA_DATA_DIR && process.env.AURORA_DATA_DIR.trim()) return path.resolve(process.env.AURORA_DATA_DIR.trim())
  if (!app.isPackaged) return ''
  const dir = path.join(installDir(), DATA_DIR_NAME)
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.accessSync(dir, fs.constants.W_OK)
    return dir
  } catch {
    return ''
  }
}

// 首次启用新数据目录时，把旧 %APPDATA% 目录里的用户数据复制过来（只复制关键项，不复制几十 MB 的旧缓存/旧安装包）
function migrateLegacyUserData(targetDir) {
  try {
    const legacy = legacyUserDataDir()
    if (!legacy || path.resolve(legacy).toLowerCase() === path.resolve(targetDir).toLowerCase()) return
    if (!fs.existsSync(legacy)) return
    const marker = path.join(targetDir, '.migrated-from-appdata')
    if (fs.existsSync(marker)) return
    for (const name of ['settings.json', 'update-config.json', 'Local Storage']) {
      const src = path.join(legacy, name)
      const dst = path.join(targetDir, name)
      try {
        if (!fs.existsSync(src) || fs.existsSync(dst)) continue
        fs.cpSync(src, dst, { recursive: true })
      } catch {}
    }
    try {
      fs.writeFileSync(marker, new Date().toISOString() + '\n', 'utf8')
    } catch {}
  } catch {}
}

let appDataDir = ''
try {
  const dir = resolveDataDir()
  if (dir) {
    migrateLegacyUserData(dir)
    app.setPath('userData', dir)
    try {
      app.setPath('sessionData', dir)
    } catch {}
    appDataDir = dir
  }
} catch {}

const AUDIO_EXTS = ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.ape', '.wv', '.opus', '.aif', '.aiff', '.wma']
const COVER_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.avif']

const MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.aac': 'audio/aac',
  '.ape': 'audio/x-ape',
  '.wv': 'audio/wavpack',
  '.opus': 'audio/ogg',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.wma': 'audio/x-ms-wma',
  '.lrc': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
}

// 歌曲目录查找顺序（v0.1.5 起安装包不再内置任何歌曲）：
// 1) 用户在软件内手动选择的音乐文件夹（保存在 settings.json 的 songsDir，优先）
// 2) 打包后：exe 同级的 songs 文件夹（用户自己放歌的备用目录）
// 3) 开发时：项目里的 public/songs
function songsDirCandidates() {
  if (app.isPackaged) {
    const list = []
    // 便携单文件版（portable）：以单文件 exe 所在目录为基准找 songs
    if (process.env.PORTABLE_EXECUTABLE_DIR) {
      list.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'songs'))
    }
    return list.concat([path.join(path.dirname(app.getPath('exe')), 'songs')])
  }
  return [path.join(__dirname, '..', 'public', 'songs')]
}

function getDefaultSongsDir() {
  const candidates = songsDirCandidates()
  for (const dir of candidates) {
    try {
      if (fs.statSync(dir).isDirectory()) return dir
    } catch {}
  }
  return candidates[0]
}

// 用户设置文件（userData/settings.json），目前保存手动选择的音乐文件夹 songsDir
function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json')
}
function readSettings() {
  try {
    const j = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
    return j && typeof j === 'object' ? j : {}
  } catch {
    return {}
  }
}
function writeSettings(patch) {
  const next = { ...readSettings(), ...patch }
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
    fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2), 'utf8')
  } catch {}
  return next
}
function getCustomSongsDir() {
  const dir = readSettings().songsDir
  if (!dir || typeof dir !== 'string') return ''
  try {
    if (fs.statSync(dir).isDirectory()) return dir
  } catch {}
  return ''
}

function getSongsDir() {
  return getCustomSongsDir() || getDefaultSongsDir()
}

// 和 vite.config.js 里开发用的 localSongsPlugin 保持同一套命名配对规则：
// 音频文件名去掉扩展名 = 基准名，同目录下同名 .lrc 为歌词，同名图片为封面
// 支持子文件夹（最多向下 5 层），file/lrc/cover 都是相对音乐根目录的路径（用 / 分隔）
function scanSongs(rootDir, relPrefix = '', depth = 0) {
  let entries = []
  const absDir = relPrefix ? path.join(rootDir, relPrefix) : rootDir
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true })
  } catch {
    return []
  }
  const files = entries.filter((d) => d.isFile()).map((d) => d.name)
  const lowerMap = new Map(files.map((f) => [f.toLowerCase(), f]))
  const rel = (p) => (relPrefix ? relPrefix + '/' + p : p)
  const list = []
  for (const file of files) {
    const ext = path.extname(file).toLowerCase()
    if (!AUDIO_EXTS.includes(ext)) continue
    const base = file.slice(0, file.length - path.extname(file).length)
    const lrc = lowerMap.get((base + '.lrc').toLowerCase()) || null
    let cover = null
    for (const cext of COVER_EXTS) {
      cover = lowerMap.get((base + cext).toLowerCase()) || null
      if (cover) break
    }
    list.push({ name: base, file: rel(file), lrc: lrc ? rel(lrc) : null, cover: cover ? rel(cover) : null })
  }
  if (depth < 5) {
    for (const d of entries) {
      if (!d.isDirectory() || d.name.startsWith('.')) continue
      list.push(...scanSongs(rootDir, relPrefix ? relPrefix + '/' + d.name : d.name, depth + 1))
    }
  }
  return list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

// song://songs/<文件名或子目录/文件名>  →  读取音乐目录下的文件，支持 Range（拖动进度条必须）
function serveSong(request) {
  try {
    const url = new URL(request.url)
    const rel = decodeURIComponent(url.pathname.replace(/^\/+/, '')).replace(/\\/g, '/')
    const dir = path.resolve(getSongsDir())
    const filePath = path.resolve(dir, rel)
    // 防目录穿越：只允许音乐目录及其子目录下的文件
    if (filePath !== dir && !filePath.startsWith(dir + path.sep)) {
      return new Response('Forbidden', { status: 403 })
    }
    let stat
    try {
      stat = fs.statSync(filePath)
    } catch {
      return new Response('Not Found', { status: 404 })
    }
    if (!stat.isFile()) return new Response('Not Found', { status: 404 })

    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
    const baseHeaders = {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    }

    const range = request.headers.get('range')
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range)
      let start = m && m[1] !== '' ? parseInt(m[1], 10) : 0
      let end = m && m[2] !== '' ? parseInt(m[2], 10) : stat.size - 1
      if (Number.isNaN(start) || start < 0) start = 0
      if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1
      if (start > end) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } })
      }
      const stream = fs.createReadStream(filePath, { start, end })
      return new Response(Readable.toWeb(stream), {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        },
      })
    }

    const stream = fs.createReadStream(filePath)
    return new Response(Readable.toWeb(stream), {
      status: 200,
      headers: { ...baseHeaders, 'Content-Length': String(stat.size) },
    })
  } catch (e) {
    return new Response('Error: ' + (e && e.message ? e.message : String(e)), { status: 500 })
  }
}

// song://remote/?url=<encodeURIComponent(https://...)>  →  代理远程音频（如 Jamendo 存储节点不带 CORS 头）
// 由主进程转发并补上 Access-Control-Allow-Origin: *，这样 <audio crossorigin="anonymous"> 可正常播放，也能接入 Web Audio 均衡器
async function serveRemoteAudio(request) {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    'Cache-Control': 'no-store',
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  try {
    const u = new URL(request.url)
    const target = u.searchParams.get('url') || ''
    if (!/^https?:\/\//i.test(target)) {
      return new Response('Bad Request', { status: 400, headers: corsHeaders })
    }
    const headers = {}
    const range = request.headers.get('range')
    if (range) headers.Range = range
    if (/qqmusic\.qq\.com/i.test(target)) headers.Referer = 'https://y.qq.com/'
    const res = await fetch(target, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      redirect: 'follow',
    })
    const out = new Headers(corsHeaders)
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      const v = res.headers.get(k)
      if (v) out.set(k, v)
    }
    if (!out.has('content-type')) out.set('content-type', 'audio/mpeg')
    const body = request.method === 'HEAD' ? null : res.body
    return new Response(body, { status: res.status, headers: out })
  } catch (e) {
    return new Response('Proxy error: ' + (e && e.message ? e.message : String(e)), {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
}

function handleSongProtocol(request) {
  try {
    const u = new URL(request.url)
    if (u.host === 'remote') return serveRemoteAudio(request)
  } catch {}
  return serveSong(request)
}

// 必须在 app ready 之前注册协议特权（standard + secure + 支持 fetch/stream）
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
])

let mainWindow = null
let activeHotEntry = '' // 当前窗口是否加载了热补丁前端（值为热补丁版本号）；空字符串 = 内置前端

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    // 无边框窗口：用页面里自定义的深色玻璃标题栏替代系统默认浅色标题栏（最小化/最大化/关闭按钮由页面调用 win:* IPC）
    frame: false,
    backgroundColor: '#070812',
    title: APP_NAME,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('closed', () => {
    mainWindow = null
    // 主窗口关闭时一并关掉小窗（小窗只是附属窗口，不能单独残留）
    try {
      if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
    } catch {}
  })

  // 最大化 / 还原状态变化时通知页面切换标题栏图标
  const sendMaxState = () => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('win:maximized', mainWindow.isMaximized())
    } catch {}
  }
  mainWindow.on('maximize', sendMaxState)
  mainWindow.on('unmaximize', sendMaxState)
  mainWindow.on('enter-full-screen', sendMaxState)
  mainWindow.on('leave-full-screen', sendMaxState)

  // 页面里如果有外链，一律用系统浏览器打开，不在应用窗口里跳走
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL()
    if (url !== current && /^https?:/i.test(url)) {
      event.preventDefault()
      shell.openExternal(url)
    }
  })

  // 优先加载已套用的热补丁前端（AuroraData\web\<版本>\index.html）；没有热补丁就加载安装包内置的 dist
  const webEntry = resolveWebEntry()
  activeHotEntry = webEntry.hot ? webEntry.version : ''
  cleanupHot(webEntry.hot ? webEntry.version : '')
  // 热补丁前端加载失败（文件损坏/被删等）→ 自动回退到内置前端，保证软件一定能打开
  mainWindow.webContents.on('did-fail-load', (_ev, _code, _desc, _url, isMainFrame) => {
    if (!isMainFrame || !activeHotEntry) return
    activeHotEntry = ''
    discardHot()
    try {
      mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
    } catch {}
  })
  mainWindow.loadFile(webEntry.entry)
}

// =====================================================================
// 小窗模式：独立的置顶迷你窗口（歌词 + 播放控制 + 播放列表 + 音效）
// 主窗口是播放与状态的唯一来源：主窗口每 300ms 把状态快照经 mini:state 发给主进程 → 转发给小窗；
// 小窗的操作经 mini:cmd 发给主进程 → 转发给主窗口执行（播放/切歌/进度/选歌/均衡器都在主窗口里完成，声音不中断）
// =====================================================================
let miniWindow = null
let miniPinned = true // 是否固定在最上层（默认开启，可在小窗里用图钉按钮切换）
const MINI_SIZE = { width: 430, height: 210 } // 默认尺寸；打开「播放列表 / 音效」面板时由小窗请求放大
const MINI_LIMITS = { minWidth: 360, minHeight: 168, maxWidth: 760, maxHeight: 640 }

// 小窗加载哪份前端：优先当前生效的热补丁目录（与主窗口同一份前端版本），否则用安装包内置的 dist/mini.html
function miniEntryFile() {
  try {
    const hot = activeHot()
    if (hot) {
      const f = path.join(hotWebRoot(), hot.version, 'mini.html')
      if (fs.existsSync(f)) return f
    }
  } catch {}
  return path.join(__dirname, '..', 'dist', 'mini.html')
}

function miniApplyPin() {
  try {
    if (miniWindow && !miniWindow.isDestroyed()) {
      // 'floating' 层级：浮在普通应用窗口之上，但不会盖住系统全屏应用/任务栏
      miniWindow.setAlwaysOnTop(miniPinned, miniPinned ? 'floating' : 'normal')
    }
  } catch {}
}

function createMiniWindow() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    if (miniWindow.isMinimized()) miniWindow.restore()
    miniWindow.show()
    miniWindow.focus()
    return miniWindow
  }
  let x, y
  try {
    // 默认放在主显示器工作区右下角（任务栏上方），留 24px 边距
    const wa = screen.getPrimaryDisplay().workArea
    x = Math.max(wa.x, wa.x + wa.width - MINI_SIZE.width - 24)
    y = Math.max(wa.y, wa.y + wa.height - MINI_SIZE.height - 24)
  } catch {}
  miniWindow = new BrowserWindow({
    width: MINI_SIZE.width,
    height: MINI_SIZE.height,
    ...MINI_LIMITS,
    x,
    y,
    frame: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: miniPinned,
    backgroundColor: '#0b0c18',
    title: 'Aurora Music 小窗',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  miniApplyPin()
  miniWindow.setMenuBarVisibility(false)
  miniWindow.once('ready-to-show', () => {
    try {
      if (miniWindow && !miniWindow.isDestroyed()) miniWindow.show()
    } catch {}
  })
  miniWindow.on('closed', () => {
    miniWindow = null
    // 小窗关掉后把主界面重新显示出来（进入小窗模式时主窗口被隐藏了），避免找不到主界面
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore()
        if (!mainWindow.isVisible()) mainWindow.show()
      }
    } catch {}
  })
  miniWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  miniWindow.webContents.on('will-navigate', (e, url) => {
    if (miniWindow && url !== miniWindow.webContents.getURL()) e.preventDefault()
  })
  // 小窗前端加载失败 → 回退到内置 dist/mini.html（热补丁里没有 mini.html 或文件损坏时也能打开）
  miniWindow.webContents.on('did-fail-load', (_ev, _code, _desc, _url, isMainFrame) => {
    if (!isMainFrame || !miniWindow || miniWindow.isDestroyed()) return
    const fallback = path.join(__dirname, '..', 'dist', 'mini.html')
    try {
      if (miniWindow.webContents.getURL() !== 'file://' + fallback.replace(/\\/g, '/')) miniWindow.loadFile(fallback)
    } catch {}
  })
  miniWindow.loadFile(miniEntryFile())
  return miniWindow
}

// 主窗口 → 主进程 → 小窗：转发状态快照
ipcMain.on('mini:state', (_e, state) => {
  try {
    if (miniWindow && !miniWindow.isDestroyed()) miniWindow.webContents.send('mini:state', state)
  } catch {}
})
// 小窗 → 主进程 → 主窗口：转发操作指令
ipcMain.on('mini:cmd', (_e, msg) => {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('mini:cmd', msg)
  } catch {}
})

// =====================================================================
// 软件更新（轻量实现，不依赖任何服务器或第三方服务）
// 流程：读 latest.json → 比较版本号 → 下载 / 复制新安装包到本地 → 校验 sha256 → 运行安装包 → 退出
// =====================================================================

// 软件安装目录（打包后 = exe 所在目录；开发时 = 项目根目录）
function installDir() {
  if (app.isPackaged) {
    return process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'))
  }
  return path.join(__dirname, '..')
}

// 更新配置文件名：软件安装目录下的 update-config.json
function updateConfigFile() {
  return path.join(installDir(), 'update-config.json')
}

// 用户目录里的更新配置副本：覆盖安装新版本时安装目录会被整体清空，这份不会被删，保证升级后还能继续检查更新
function userUpdateConfigFile() {
  return path.join(app.getPath('userData'), 'update-config.json')
}

// ===== 更新通道（稳定版 / Beta 版）=====
function normalizeUpdateChannel(v) {
  const s = String(v || '').trim().toLowerCase()
  return s === 'stable' || s === 'beta' ? s : ''
}
function updateFeedForChannel(channel) {
  const c = normalizeUpdateChannel(channel) || DEFAULT_UPDATE_CHANNEL
  return UPDATE_CHANNELS[c].feed
}
// 从 feed 反推通道：把仓库根地址 / API 地址 / 网页 latest.json 地址统一换算成 API 地址再比对
function updateChannelFromFeed(feed) {
  const f = String(feed || '').trim()
  if (!f) return ''
  const api = (githubApiFeed(f) || githubApiFromWebFeed(f) || '').toLowerCase()
  if (!api) return ''
  for (const ch of Object.keys(UPDATE_CHANNELS)) {
    const chApi = (githubApiFeed(UPDATE_CHANNELS[ch].feed) || '').toLowerCase()
    if (chApi && api === chApi) return ch
  }
  return ''
}

// 写 update-config.json：用户目录（AuroraData）必须写；安装目录根下如果已有旧配置也同步更新，避免旧文件覆盖新通道
function writeUpdateConfigEverywhere(obj) {
  const files = [userUpdateConfigFile()]
  try {
    const inst = updateConfigFile()
    if (path.resolve(inst).toLowerCase() !== path.resolve(userUpdateConfigFile()).toLowerCase() && fs.existsSync(inst)) files.push(inst)
  } catch {}
  for (const file of files) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8')
  }
}
function persistUpdateChannel(channel) {
  const c = normalizeUpdateChannel(channel)
  if (!c) throw new Error('未知的更新通道')
  const config = { channel: c, feed: updateFeedForChannel(c) }
  writeUpdateConfigEverywhere(config)
  return config
}

// 读取更新配置：feed（更新源地址）与 channel（stable / beta / custom）
// 来源优先级：环境变量 > 软件目录下的 update-config.json > 用户目录副本 > 内置默认（稳定版）
// 同时：软件目录里有配置时，会自动往用户目录回写一份副本
function readUpdateConfig() {
  const cfg = { feed: '', channel: '', autoInstall: true }
  const applyFile = (file, isInstallDir) => {
    let j
    try {
      j = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return
    }
    if (!j || typeof j !== 'object') return
    const feedRaw = typeof j.feed === 'string' ? j.feed.trim() : ''
    const channelRaw = normalizeUpdateChannel(j.channel)
    if (feedRaw) {
      cfg.feed = feedRaw
      // 旧配置只写了 feed 时按仓库地址识别通道；识别不了则视为自定义源
      cfg.channel = updateChannelFromFeed(feedRaw) || channelRaw || 'custom'
    } else if (channelRaw) {
      cfg.channel = channelRaw
      cfg.feed = updateFeedForChannel(channelRaw)
    }
    if (j.autoInstall === false) cfg.autoInstall = false
    else if (j.autoInstall === true) cfg.autoInstall = true
    if (isInstallDir) {
      // 安装目录里的配置回写一份到用户目录，避免下次覆盖安装后丢失
      try {
        fs.mkdirSync(path.dirname(userUpdateConfigFile()), { recursive: true })
        fs.writeFileSync(userUpdateConfigFile(), JSON.stringify(j, null, 2) + '\n', 'utf8')
      } catch {}
    }
  }
  applyFile(userUpdateConfigFile(), false)
  applyFile(updateConfigFile(), true)
  if (process.env.AURORA_UPDATE_FEED && process.env.AURORA_UPDATE_FEED.trim()) {
    cfg.feed = process.env.AURORA_UPDATE_FEED.trim()
    cfg.channel = updateChannelFromFeed(cfg.feed) || 'custom'
  }
  if (!cfg.feed) {
    const fallback = normalizeUpdateChannel(cfg.channel) || DEFAULT_UPDATE_CHANNEL
    cfg.channel = fallback
    cfg.feed = updateFeedForChannel(fallback)
  }
  if (!cfg.channel) cfg.channel = updateChannelFromFeed(cfg.feed) || 'custom'
  return cfg
}

function getUpdateFeed() {
  return readUpdateConfig().feed
}

function parseVersion(v) {
  return String(v || '0')
    .replace(/^v/i, '')
    .split(/[.\-+_]/)
    .map((n) => parseInt(n, 10) || 0)
}

// SemVer 解析：主.次.修订 + 可选预发布标识（如 0.13.1-beta.1）
function parseSemver(v) {
  const m = String(v || '')
    .trim()
    .replace(/^v/i, '')
    .match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/)
  if (!m) return null
  return {
    nums: [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0],
    pre: m[4] ? m[4].split('.') : [],
  }
}

// 返回 1 表示 a > b，-1 表示 a < b，0 表示相等
// 按 SemVer 规则：先比主.次.修订；三段相同时，正式版 > 预发布版（0.13.1 > 0.13.1-beta.2 > 0.13.1-beta.1）
function compareVersions(a, b) {
  const sa = parseSemver(a)
  const sb = parseSemver(b)
  if (sa && sb) {
    for (let i = 0; i < 3; i++) {
      if (sa.nums[i] !== sb.nums[i]) return sa.nums[i] > sb.nums[i] ? 1 : -1
    }
    if (!sa.pre.length && !sb.pre.length) return 0
    if (!sa.pre.length) return 1
    if (!sb.pre.length) return -1
    const len = Math.max(sa.pre.length, sb.pre.length)
    for (let i = 0; i < len; i++) {
      const x = sa.pre[i]
      const y = sb.pre[i]
      if (x === undefined) return -1
      if (y === undefined) return 1
      const xn = /^\d+$/.test(x)
      const yn = /^\d+$/.test(y)
      if (xn && yn) {
        const d = Number(x) - Number(y)
        if (d !== 0) return d > 0 ? 1 : -1
      } else if (xn !== yn) {
        return xn ? -1 : 1
      } else if (x !== y) {
        return x > y ? 1 : -1
      }
    }
    return 0
  }
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

// ===== 热补丁（渲染层小补丁）：不下载 124MB 安装包，只下载约 300KB 的新前端并直接切换 =====
// 适用条件：新版本没有改动 electron/*.cjs（主进程 / 预加载脚本）→ 旧壳可以直接运行新前端。
// 判断方式：主程序壳指纹 shellHash() = electron/*.cjs（按文件名排序）内容 sha256，
// 与发布清单 latest.json 的 shell 字段一致时才提供热补丁；不一致（改过主程序）就只走完整安装包。
// 补丁包（AuroraWeb-<版本>.json）解到「AuroraData\web\<版本号>\」，启动时优先加载这份前端；
// 每次套用先记 ready:false，新前端成功挂载后经 web:ready 置为 true，否则下次启动自动回退到内置版本。
let _shellHash = null
function myShellHash() {
  if (_shellHash !== null) return _shellHash
  try {
    const dir = __dirname
    const names = fs.readdirSync(dir).filter((n) => /\.cjs$/i.test(n)).sort()
    const h = crypto.createHash('sha256')
    for (const n of names) {
      h.update(n + '\n')
      h.update(fs.readFileSync(path.join(dir, n)))
      h.update('\n')
    }
    _shellHash = h.digest('hex')
  } catch {
    _shellHash = ''
  }
  return _shellHash
}
function hotWebRoot() {
  return path.join(app.getPath('userData'), 'web')
}
function hotCurrentFile() {
  return path.join(hotWebRoot(), 'current.json')
}
function readHotCurrent() {
  try {
    const j = JSON.parse(fs.readFileSync(hotCurrentFile(), 'utf8'))
    if (!j || typeof j !== 'object' || !j.version) return null
    const entry = path.join(hotWebRoot(), String(j.version), 'index.html')
    if (!fs.existsSync(entry)) return null
    return {
      version: String(j.version),
      shell: String(j.shell || ''),
      ready: j.ready !== false,
      appliedAt: String(j.appliedAt || ''),
    }
  } catch {
    return null
  }
}
function writeHotCurrent(obj) {
  fs.mkdirSync(hotWebRoot(), { recursive: true })
  const tmp = hotCurrentFile() + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, hotCurrentFile())
}
// 清理热补丁目录：keepVersion 为空表示全部清掉
function cleanupHot(keepVersion) {
  try {
    const root = hotWebRoot()
    if (!fs.existsSync(root)) return
    for (const n of fs.readdirSync(root)) {
      if (n === 'current.json' || n.startsWith('current.json.')) continue
      if (keepVersion && n === keepVersion) continue
      try {
        const p = path.join(root, n)
        if (fs.statSync(p).isDirectory()) fs.rmSync(p, { recursive: true, force: true })
      } catch {}
    }
  } catch {}
}
// 放弃当前热补丁（回退到内置前端）
function discardHot() {
  try {
    fs.rmSync(hotCurrentFile(), { force: true })
  } catch {}
  cleanupHot('')
}
// 已生效（且启动正常）的热补丁：壳指纹一致、比安装包版本新、目录里有 index.html
function activeHot() {
  const hot = readHotCurrent()
  if (!hot || !hot.ready) return null
  if (hot.shell !== myShellHash()) return null
  if (compareVersions(hot.version, app.getVersion()) <= 0) return null
  if (!fs.existsSync(path.join(hotWebRoot(), hot.version, 'index.html'))) return null
  return hot
}
// 当前实际生效的版本号：热补丁比安装包版本新时取热补丁版本
function effectiveVersion() {
  const hot = activeHot()
  return hot ? hot.version : app.getVersion()
}
// 决定窗口加载哪份前端；发现上次套用的热补丁没成功启动（ready:false）或已失效时自动回退
function resolveWebEntry() {
  const hot = readHotCurrent()
  if (hot && !hot.ready) {
    discardHot()
  } else if (hot && !activeHot()) {
    discardHot()
  }
  const ok = activeHot()
  if (ok) return { entry: path.join(hotWebRoot(), ok.version, 'index.html'), hot: true, version: ok.version }
  return { entry: path.join(__dirname, '..', 'dist', 'index.html'), hot: false, version: app.getVersion() }
}

// 读取更新清单：支持 http(s) 地址，也支持本地磁盘 / 共享目录（文件或目录）
async function readUpdateManifest(feed) {
  if (/^https?:\/\//i.test(feed)) {
    const res = await net.fetch(feed, { cache: 'no-store' })
    if (!res.ok) throw new Error(`读取更新清单失败（HTTP ${res.status}）`)
    const manifest = await res.json()
    return { manifest, base: feed, isHttp: true }
  }
  let p = feed
  if (/^file:/i.test(feed)) p = fileURLToPath(feed)
  let st
  try {
    st = fs.statSync(p)
  } catch {
    throw new Error('找不到更新清单：' + p)
  }
  if (st.isDirectory()) p = path.join(p, 'latest.json')
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch (e) {
    throw new Error('更新清单无法解析：' + p)
  }
  return { manifest, base: p, isHttp: false }
}

// 清单里的 url 可以是 http 地址、绝对路径，也可以是相对清单所在位置的文件名
function resolveUpdateUrl(manifest, base, isHttp) {
  const url = String((manifest && manifest.url) || '').trim()
  if (!url) throw new Error('更新清单缺少 url 字段')
  if (/^https?:\/\//i.test(url)) return url
  if (isHttp) return new URL(url, base).toString()
  let p = url
  if (/^file:/i.test(url)) p = fileURLToPath(url)
  return path.isAbsolute(p) ? p : path.resolve(path.dirname(base), p)
}

// ---------- GitHub Releases 直链更新源（api.github.com，国内比 github.com 稳定） ----------
// feed 支持：
//   https://api.github.com/repos/<owner>/<repo>/releases/latest
//   https://github.com/<owner>/<repo>（仓库根地址，等价于 releases/latest）
//   https://github.com/<owner>/<repo>/releases/latest
//   github:<owner>/<repo>   （简写，等价于上面的 API 地址）
// 读取 Release JSON：tag_name → 版本号，assets 里找 AuroraMusic-Setup-<版本号>.exe 与 latest.json
function githubApiFeed(feed) {
  let f = String(feed || '').trim()
  if (/^github:/i.test(f)) {
    const m = f.match(/^github:([\w.-]+)\/([\w.-]+)\/?$/i)
    if (!m) return null
    f = `https://api.github.com/repos/${m[1]}/${m[2]}/releases/latest`
  }
  // 用户直接填 GitHub 仓库网页地址（如 Beta 源 https://github.com/Abracadabra-sthd/aurora-music-updates）
  const repoMatch = f.match(/^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/releases(?:\/latest)?)?\/?$/i)
  if (repoMatch) {
    return `https://api.github.com/repos/${repoMatch[1]}/${repoMatch[2]}/releases/latest`
  }
  try {
    const u = new URL(f)
    if (!/^api\.github\.com$/i.test(u.hostname)) return null
    if (!/^\/repos\/[^/]+\/[^/]+\/releases\/(?:latest|tags\/[^/]+)\/?$/i.test(u.pathname)) return null
    return u.toString()
  } catch {
    return null
  }
}

const GH_HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'Aurora-Music-Updater',
}

// https://api.github.com/repos/<owner>/<repo>/releases/latest → https://github.com/<owner>/<repo>/releases/latest/download/latest.json
function githubWebFromApiUrl(apiUrl) {
  const m = String(apiUrl || '').match(/^https?:\/\/api\.github\.com\/repos\/([\w.-]+)\/([\w.-]+)\/releases\/(latest|tags\/([^/?#]+))\/?$/i)
  if (!m) return null
  return String(m[3]).toLowerCase() === 'latest'
    ? `https://github.com/${m[1]}/${m[2]}/releases/latest/download/latest.json`
    : `https://github.com/${m[1]}/${m[2]}/releases/download/${m[4]}/latest.json`
}

// https://github.com/<owner>/<repo>/releases/latest/download/latest.json → 对应的 api.github.com 地址
function githubApiFromWebFeed(feed) {
  const m = String(feed || '').match(/^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/releases\/latest\/download\/latest\.json\/?$/i)
  return m ? `https://api.github.com/repos/${m[1]}/${m[2]}/releases/latest` : null
}

// 从 feed 推出「手动下载页」地址（GitHub Release 页面），更新失败时提示用户去这里手动下载安装包
function manualDownloadPage(feed) {
  const ghApi = githubApiFeed(feed) || githubApiFromWebFeed(feed)
  if (ghApi) {
    const m = ghApi.match(/^https?:\/\/api\.github\.com\/repos\/([\w.-]+)\/([\w.-]+)\/releases\//i)
    if (m) return `https://github.com/${m[1]}/${m[2]}/releases/latest`
  }
  if (/^https?:\/\//i.test(String(feed || ''))) return String(feed).trim()
  return ''
}

async function readGithubReleaseFeed(apiUrl) {
  const res = await net.fetch(apiUrl, { cache: 'no-store', headers: GH_HEADERS })
  if (res.status === 404) throw new Error('GitHub 仓库或 Release 不存在（404），请检查 feed 地址')
  if (!res.ok) throw new Error(`读取 GitHub 更新信息失败（HTTP ${res.status}）`)
  const rel = await res.json()
  const version = String((rel && rel.tag_name) || '').replace(/^v/i, '').trim()
  if (!version) throw new Error('GitHub Release 缺少 tag_name')
  const assets = Array.isArray(rel.assets) ? rel.assets : []
  const exeRe = new RegExp(`^AuroraMusic-Setup-${version.replace(/\./g, '\\.')}(?:-[0-9a-fA-F]{8,64})?(?:\\s*\\(\\d+\\))?\\.exe$`, 'i')
  const exe =
    assets.find((a) => exeRe.test(String(a.name || ''))) ||
    assets.find((a) => /^AuroraMusic-Setup-.*\.exe$/i.test(String(a.name || '')))
  if (!exe) throw new Error(`GitHub Release ${rel.tag_name} 里没有安装包（AuroraMusic-Setup-版本号.exe）`)

  const manifest = {
    version,
    notes: String(rel.body || '').trim(),
    size: Number(exe.size) || 0,
    sha256: '',
    shell: '',
    web: null,
  }
  // Release 里同时上传了 latest.json：读取其中的 sha256（安装前做完整 SHA-256 校验）、notes 与热补丁信息
  const lj = assets.find((a) => String(a.name || '').toLowerCase() === 'latest.json')
  if (lj && lj.url) {
    try {
      const r2 = await net.fetch(lj.url, {
        cache: 'no-store',
        headers: { ...GH_HEADERS, Accept: 'application/octet-stream' },
      })
      if (r2.ok) {
        const m = await r2.json()
        if (m && typeof m === 'object') {
          if (m.sha256) manifest.sha256 = String(m.sha256).toLowerCase()
          if (m.notes) manifest.notes = String(m.notes)
          if (Number(m.size) > 0) manifest.size = Number(m.size)
          if (m.shell) manifest.shell = String(m.shell)
          if (m.web && typeof m.web === 'object' && /^https?:\/\//i.test(String(m.web.url || ''))) {
            manifest.web = {
              url: String(m.web.url),
              size: Number(m.web.size) || 0,
              sha256: String(m.web.sha256 || '').toLowerCase(),
            }
          }
        }
      }
    } catch {}
  }
  return {
    manifest,
    // 资产的 API 地址：带 Accept: application/octet-stream 会 302 到 release-assets.githubusercontent.com 下载
    assetUrl: exe.url,
    assetName: String(exe.name || ''),
    // 手动下载用：Release 页面 与 安装包的浏览器直链
    releasePage: String(rel.html_url || ''),
    assetWebUrl: String(exe.browser_download_url || ''),
  }
}

// 跨版本升级：把「当前版本之后、最新版本（含）」之间所有版本的更新说明汇总到一起，
// 这样跨版本升级（例如 v0.1.5 → v0.1.13）时不会丢失中间版本已新增/已修复的内容。
// releases: [{ version, notes }]；返回 { notes, versions }（versions 从新到旧）
function composeUpdateNotes(releases, current, latest, fallbackNotes) {
  const cur = String(current || '').trim()
  const top = String(latest || '').trim()
  const latestKey = top.replace(/^v/i, '')
  const seen = new Set()
  const items = []
  for (const r of Array.isArray(releases) ? releases : []) {
    const version = String((r && r.version) || '').replace(/^v/i, '').trim()
    if (!version || seen.has(version)) continue
    if (compareVersions(version, cur) <= 0 || compareVersions(version, top) > 0) continue
    seen.add(version)
    items.push({ version, notes: String((r && r.notes) || '').trim() })
  }
  items.sort((a, b) => compareVersions(b.version, a.version))
  const fb = String(fallbackNotes || '').trim()
  const latestItem = items.find((r) => r.version === latestKey)
  if (latestItem) {
    if (!latestItem.notes && fb) latestItem.notes = fb
  } else if (fb && latestKey) {
    items.unshift({ version: latestKey, notes: fb })
  }
  const parts = items.filter((r) => r.notes).map((r) => `【v${r.version}】\n${r.notes}`)
  return {
    notes: parts.length ? parts.join('\n\n') : fb,
    versions: items.map((r) => r.version),
  }
}

// 仓库全部 Release 的列表地址（含历史版本说明），从 .../releases/latest 推导
function githubReleasesListUrl(ghApi) {
  const m = String(ghApi || '').match(/^https?:\/\/api\.github\.com\/repos\/([\w.-]+)\/([\w.-]+)\/releases\//i)
  return m ? `https://api.github.com/repos/${m[1]}/${m[2]}/releases?per_page=100` : null
}

// 读取 GitHub 仓库的全部 Release（tag_name + body），失败时返回空数组（不影响正常检查更新）
async function fetchGithubReleaseHistory(ghApi) {
  const listUrl = githubReleasesListUrl(ghApi)
  if (!listUrl) return []
  try {
    const res = await net.fetch(listUrl, { cache: 'no-store', headers: GH_HEADERS })
    if (!res.ok) return []
    const arr = await res.json()
    if (!Array.isArray(arr)) return []
    return arr
      .filter((r) => r && !r.draft)
      .map((r) => ({ version: String(r.tag_name || '').replace(/^v/i, '').trim(), notes: String(r.body || '').trim() }))
      .filter((r) => r.version)
  } catch {
    return []
  }
}

// 下载好的更新包暂存目录
function updateCacheDir() {
  const dir = path.join(app.getPath('userData'), 'updates')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

let pendingUpdate = null // { version, notes, url, direct, sha256, size, githubAsset, hot: { url, size, sha256 } | null }

// 从更新清单里挑出可套用的热补丁：壳指纹（electron/*.cjs 的 sha256）必须与当前主程序一致，且下载地址为 http(s)
function pickHotPatch(manifestLike, base, isHttp) {
  const shell = String((manifestLike && manifestLike.shell) || '')
  const w = manifestLike && manifestLike.web
  const my = myShellHash()
  if (!shell || !my || shell !== my) return null
  if (!w || typeof w !== 'object' || !w.url) return null
  let url = String(w.url)
  if (!/^https?:\/\//i.test(url)) {
    if (isHttp && base) {
      try {
        url = new URL(url, base).toString()
      } catch {
        return null
      }
    } else {
      return null
    }
  }
  const size = Number(w.size) || 0
  const sha256 = String(w.sha256 || '').toLowerCase()
  if (!size || !sha256) return null
  return { url, size, sha256 }
}

// 计算文件 sha256
function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256')
    fs.createReadStream(p)
      .on('data', (c) => h.update(c))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject)
  })
}

// 读取 exe 的版本资源（ProductName / FileVersion / ProductVersion），用于无哈希指纹时校验安装包
function readExeVersionInfo(file) {
  try {
    const { execFileSync } = require('node:child_process')
    const script =
      '$ErrorActionPreference="SilentlyContinue";' +
      '$v=(Get-Item -LiteralPath $env:AURORA_VERIFY_EXE).VersionInfo;' +
      'ConvertTo-Json -Compress @{ product=$v.ProductName; fileVersion=$v.FileVersion; productVersion=$v.ProductVersion }'
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      timeout: 15000,
      windowsHide: true,
      env: { ...process.env, AURORA_VERIFY_EXE: file },
      encoding: 'utf8',
    })
    const j = JSON.parse(String(out || '{}').trim())
    return {
      product: String(j.product || '').trim(),
      version: String(j.productVersion || j.fileVersion || '').trim(),
    }
  } catch {
    return null
  }
}

function registerUpdateIpc() {
  ipcMain.handle('app:info', () => {
    const cfg = readUpdateConfig()
    const hot = activeHot()
    return {
      version: effectiveVersion(),
      installedVersion: app.getVersion(),
      // 当前界面是否由热补丁提供（true 时 version 为热补丁版本号，比安装包内置版本新）
      hot: !!hot,
      packaged: app.isPackaged,
      installDir: installDir(),
      configFile: updateConfigFile(),
      dataDir: appDataDir || app.getPath('userData'),
      feed: cfg.feed || null,
      channel: cfg.channel || DEFAULT_UPDATE_CHANNEL,
    }
  })

  // 切换更新通道：stable（源码仓库 Releases）/ beta（aurora-music-updates Releases）
  ipcMain.handle('update:setChannel', (_e, channel) => {
    try {
      const c = normalizeUpdateChannel(channel)
      if (!c) return { ok: false, message: '未知的更新通道' }
      const cfg = persistUpdateChannel(c)
      pendingUpdate = null
      return { ok: true, channel: cfg.channel, feed: cfg.feed }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })

  ipcMain.handle('app:openInstallDir', () => shell.openPath(installDir()))

  // 校验安装包完整性，防止安装包下载不完整或被修改：
  // 1) 已知 sha256（更新清单 / release latest.json 提供）→ 完整 SHA-256 比对
  // 2) 已知大小（更新清单 / GitHub Release 资产大小）→ 大小必须一致
  // 3) 都没有 sha256 时 → 校验 exe 版本资源里的版本号与目标版本一致
  // 返回 { ok, message }
  async function verifyInstallerFile(p) {
    const pu = pendingUpdate
    const st = fs.statSync(p)
    const expectedSize = pu && Number(pu.size || 0)
    const expectedHash = pu && String(pu.sha256 || '').toLowerCase()
    const prefix = pu && String(pu.sha256Prefix || '').toLowerCase()
    const expectedVersion = pu && String(pu.version || '')
    if (expectedSize && st.size !== expectedSize) {
      return {
        ok: false,
        message: `安装包不完整或已被修改：文件大小与发布信息不一致（应为 ${expectedSize} 字节，实际 ${st.size} 字节），已取消安装`,
      }
    }
    if (expectedHash || prefix) {
      const hash = await sha256File(p)
      if (expectedHash && hash !== expectedHash) {
        return { ok: false, message: '安装包校验失败：SHA-256 与更新清单不一致，安装包可能被修改或损坏，已取消安装' }
      }
      if (prefix && !hash.startsWith(prefix)) {
        return { ok: false, message: '安装包校验失败：SHA-256 与发布指纹不一致，安装包可能被修改或损坏，已取消安装' }
      }
      return { ok: true }
    }
    if (expectedVersion && process.platform === 'win32') {
      const info = readExeVersionInfo(p)
      if (info && info.version && compareVersions(info.version, expectedVersion) !== 0) {
        return {
          ok: false,
          message: `安装包版本不一致（文件显示 v${info.version}，期望 v${expectedVersion}），可能不是本次发布的安装包，已取消安装`,
        }
      }
    }
    return { ok: true }
  }

  // 更新失败时一起返回“手动下载页”地址，界面里提示用户可去该网址自行下载安装包
  const manualUrlNow = () => (pendingUpdate && pendingUpdate.downloadUrl) || manualDownloadPage(readUpdateConfig().feed)

  // 运行指定路径的安装包（“选择已下载的安装包”与自动下载完成后共用）
  async function installLocalInstaller(filePath) {
    try {
      if (!filePath || typeof filePath !== 'string') return { ok: false, message: '没有选择安装包', downloadUrl: manualUrlNow() }
      const p = path.resolve(filePath)
      if (!/\.exe$/i.test(p)) return { ok: false, message: '请选择 AuroraMusic-Setup-x.x.x.exe 安装包', downloadUrl: manualUrlNow() }
      if (!fs.existsSync(p)) return { ok: false, message: '找不到安装包：' + p, downloadUrl: manualUrlNow() }
      // 安装前自动校验安装包是否完整、是否与发布信息一致
      const check = await verifyInstallerFile(p)
      if (!check.ok) return { ok: false, message: check.message, downloadUrl: manualUrlNow() }
      // 下载缓存位于「安装目录\AuroraData\updates」，不能留在安装目录里运行：
      // NSIS 升级时会检查安装目录下的进程，正在运行的安装包自身也会被当成“未关闭的旧程序”，
      // 导致弹出「Aurora Music 无法关闭」；先把安装包复制到系统临时目录再运行
      let launchPath = p
      try {
        const instRoot = path.resolve(installDir()).toLowerCase()
        if (p.toLowerCase().startsWith(instRoot + path.sep)) {
          const tmpDir = path.join(os.tmpdir(), 'AuroraMusicUpdate')
          fs.mkdirSync(tmpDir, { recursive: true })
          const tmpExe = path.join(tmpDir, path.basename(p))
          try { fs.rmSync(tmpExe, { force: true }) } catch {}
          fs.copyFileSync(p, tmpExe)
          launchPath = tmpExe
        }
      } catch {}
      try {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:installing', { version: pendingUpdate && pendingUpdate.version })
      } catch {}
      const failLaunch = (e) => {
        const msg = '无法启动安装包：' + (e && e.code ? e.code + ' ' : '') + (e && e.message ? e.message : e)
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('update:installFailed', { message: msg, downloadUrl: manualUrlNow() })
          }
        } catch {}
      }
      let exiting = false
      const exitSoon = (delay) => {
        if (exiting) return
        exiting = true
        setTimeout(() => {
          try { app.exit(0) } catch { app.quit() }
        }, delay)
      }
      // 退回方案：直接启动安装包并退出（助手脚本不可用时）
      const launchDirect = () => {
        try {
          const c2 = spawn(launchPath, ['--updated', '--force-run'], { detached: true, stdio: 'ignore' })
          c2.on('error', failLaunch)
          c2.unref()
          exitSoon(400)
        } catch (e) {
          failLaunch(e)
        }
      }
      // 正常方案：由独立的 cmd 助手先等约 1 秒（ping 延时），让本进程完全退出后再启动安装包，
      // 保证安装程序检查时旧版软件已经不在运行，不会再提示「Aurora Music 无法关闭」
      // （不用 PowerShell 助手：Windows 下 PowerShell 以 detached 方式启动会直接静默退出、不执行命令）
      try {
        const cmdLine = `ping -n 2 127.0.0.1 >nul & start "" "${launchPath}" --updated --force-run`
        const helperProc = spawn('cmd.exe', ['/d', '/s', '/c', '"' + cmdLine + '"'], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          windowsVerbatimArguments: true,
        })
        helperProc.once('error', () => launchDirect())
        helperProc.once('spawn', () => {
          helperProc.unref()
          exitSoon(150)
        })
      } catch {
        launchDirect()
      }
      return { ok: true }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e), downloadUrl: manualUrlNow() }
    }
  }

  // 检查更新：只读取清单并比较版本，不下载
  ipcMain.handle('update:check', async () => {
    // 当前版本 = 安装包版本 与 已套用热补丁版本 里较新的那个（否则热更新后会一直提示同一个版本）
    const current = effectiveVersion()
    const cfg = readUpdateConfig()
    if (!cfg.feed) {
      return { status: 'unconfigured', current, channel: cfg.channel, configFile: updateConfigFile(), installDir: installDir(), downloadUrl: '' }
    }
    const manualUrl = manualDownloadPage(cfg.feed)
    try {
      // GitHub Releases 更新源（两种地址互为后备）：
      //   API 形式  https://api.github.com/repos/<owner>/<repo>/releases/latest（或简写 github:<owner>/<repo>）
      //   网页形式  https://github.com/<owner>/<repo>/releases/latest/download/latest.json
      // 实测：API 匿名调用有 60 次/小时额度，共享代理出口可能耗尽（403）；
      //      而直连网络下 github.com 又可能被重置 → 所以 API 失败就退回网页清单，网页失败就换 API。
      const ghApi = githubApiFeed(cfg.feed) || githubApiFromWebFeed(cfg.feed)
      const ghWeb = githubWebFromApiUrl(ghApi) || (githubApiFromWebFeed(cfg.feed) ? String(cfg.feed).trim() : '')
      const errors = []

      if (ghApi) {
        try {
          const info = await readGithubReleaseFeed(ghApi)
          const m = info.manifest
          const latest = m.version
          const downloadUrl = info.releasePage || manualUrl
          if (compareVersions(latest, current) <= 0) {
            return { status: 'latest', current, latest, channel: cfg.channel, source: 'github', downloadUrl }
          }
          // 跨版本升级：拉取历史 Release，把跳过的中间版本更新说明一起写进去
          let notes = m.notes || ''
          let notesVersions = [latest]
          try {
            const history = await fetchGithubReleaseHistory(ghApi)
            const merged = composeUpdateNotes(history, current, latest, notes)
            if (merged.versions.length) {
              notes = merged.notes
              notesVersions = merged.versions
            }
          } catch {}
          pendingUpdate = {
            version: latest,
            notes,
            url: info.assetUrl,
            direct: true,
            sha256: m.sha256 || '',
            sha256Prefix: '',
            size: m.size || 0,
            githubAsset: true,
            downloadUrl,
            downloadDirectUrl: info.assetWebUrl || '',
            // 壳指纹一致 → 可用热补丁（只下载新前端，约 300KB）；否则为 null，只能下载完整安装包
            hot: pickHotPatch(m, '', false),
          }
          return {
            status: 'available',
            current,
            latest,
            channel: cfg.channel,
            notes: pendingUpdate.notes,
            notesVersions,
            direct: true,
            source: 'github',
            verify: pendingUpdate.sha256 ? 'sha256' : '',
            downloadUrl,
            downloadDirectUrl: pendingUpdate.downloadDirectUrl,
            hot: !!pendingUpdate.hot,
            hotSize: pendingUpdate.hot ? pendingUpdate.hot.size : 0,
          }
        } catch (e) {
          errors.push('api.github.com：' + (e && e.message ? e.message : String(e)))
        }
      }

      let manifest = null
      let base = ''
      let isHttp = false
      if (ghWeb) {
        try {
          const r = await readUpdateManifest(ghWeb)
          manifest = r.manifest
          base = r.base
          isHttp = r.isHttp
        } catch (e) {
          errors.push('github.com：' + (e && e.message ? e.message : String(e)))
        }
      } else {
        const r = await readUpdateManifest(cfg.feed)
        manifest = r.manifest
        base = r.base
        isHttp = r.isHttp
      }
      if (!manifest) throw new Error(errors.join('；') || '读取更新清单失败')
      const latest = String((manifest && manifest.version) || '').trim()
      if (!latest) return { status: 'error', channel: cfg.channel, message: '更新清单缺少 version 字段', downloadUrl: manualUrl }
      if (compareVersions(latest, current) <= 0) {
        return { status: 'latest', current, latest, channel: cfg.channel, source: ghWeb ? 'github' : undefined, downloadUrl: manualUrl }
      }

      const rawUrl = String((manifest && manifest.url) || '').trim()
      let url = ''
      let direct = false
      if (/^https?:\/\//i.test(rawUrl)) {
        url = rawUrl
        direct = true
      } else if (rawUrl) {
        url = resolveUpdateUrl(manifest, base, isHttp)
        direct = isHttp || fs.existsSync(url)
      }

      // 跨版本升级：清单里带了 history（历史版本说明）就用它；没有就再试一次 GitHub 历史 Release
      let notes = String((manifest && manifest.notes) || '')
      let notesVersions = [latest]
      try {
        let history = Array.isArray(manifest && manifest.history) ? manifest.history : []
        if (!history.length && ghApi) {
          try {
            history = await fetchGithubReleaseHistory(ghApi)
          } catch {}
        }
        if (history.length) {
          const merged = composeUpdateNotes(history, current, latest, notes)
          if (merged.versions.length) {
            notes = merged.notes
            notesVersions = merged.versions
          }
        }
      } catch {}
      pendingUpdate = {
        version: latest,
        notes,
        url,
        direct,
        sha256: String((manifest && manifest.sha256) || '').toLowerCase(),
        sha256Prefix: String((manifest && manifest.sha256Prefix) || '').toLowerCase(),
        size: Number((manifest && manifest.size) || 0) || 0,
        downloadUrl: manualUrl,
        downloadDirectUrl: /^https?:\/\//i.test(url) ? url : '',
        hot: pickHotPatch(manifest, base, isHttp),
      }
      return {
        status: 'available',
        current,
        latest,
        channel: cfg.channel,
        notes: pendingUpdate.notes,
        notesVersions,
        direct,
        source: ghWeb ? 'github' : undefined,
        verify: pendingUpdate.sha256 ? 'sha256' : pendingUpdate.sha256Prefix ? 'sha256' : '',
        downloadUrl: manualUrl,
        downloadDirectUrl: pendingUpdate.downloadDirectUrl,
        hot: !!pendingUpdate.hot,
        hotSize: pendingUpdate.hot ? pendingUpdate.hot.size : 0,
      }
    } catch (e) {
      return { status: 'error', channel: cfg.channel, message: e && e.message ? e.message : String(e), downloadUrl: manualUrl }
    }
  })

  // 下载更新包：http 地址用流式下载并推送进度；本地/共享目录直接复制；最后按 sha256 校验
  let updateDownloading = false
  ipcMain.handle('update:download', async (event) => {
    if (!pendingUpdate) return { ok: false, message: '请先检查更新', downloadUrl: manualUrlNow() }
    if (!pendingUpdate.direct || !pendingUpdate.url) {
      return { ok: false, message: '当前更新源不支持软件内直接下载，请手动下载安装包后点「选择已下载的安装包」', downloadUrl: manualUrlNow() }
    }
    // 防止重复点击同时开两个下载（同名文件互相占用会 EPERM）
    if (updateDownloading) return { ok: false, message: '更新正在下载中，请稍候', downloadUrl: manualUrlNow() }
    updateDownloading = true
    const sender = event.sender
    const send = (p) => {
      try {
        if (!sender.isDestroyed()) sender.send('update:progress', p)
      } catch {}
    }
    try {
      const srcUrl = pendingUpdate.url
      let fileName = `AuroraMusic-Setup-${pendingUpdate.version}.exe`
      if (pendingUpdate.githubAsset) {
        // 资产地址是 api.github.com/.../releases/assets/<数字>，文件名用版本号拼
      } else if (/^https?:\/\//i.test(srcUrl)) {
        try {
          fileName = decodeURIComponent(path.posix.basename(new URL(srcUrl).pathname)) || fileName
        } catch {}
      } else {
        fileName = path.basename(srcUrl) || fileName
      }
      fileName = fileName.replace(/[\\/:*?"<>|]/g, '_')
      const dest = path.join(updateCacheDir(), fileName)
      // 清理上次残留的临时下载文件（超过 1 小时的）
      try {
        const cut = Date.now() - 3600 * 1000
        for (const f of fs.readdirSync(updateCacheDir())) {
          if (/\.download-.*\.exe$/i.test(f)) {
            const fp = path.join(updateCacheDir(), f)
            try {
              if (fs.statSync(fp).mtimeMs < cut) fs.rmSync(fp, { force: true })
            } catch {}
          }
        }
      } catch {}

      let finalPath = dest
      if (/^https?:\/\//i.test(srcUrl)) {
        const fetchOpts = { cache: 'no-store' }
        if (pendingUpdate.githubAsset) {
          // GitHub 资产的 API 地址需要 Accept: application/octet-stream 才会 302 到下载地址
          fetchOpts.headers = { ...GH_HEADERS, Accept: 'application/octet-stream' }
        }
        const res = await net.fetch(srcUrl, fetchOpts)
        if (!res.ok || !res.body) throw new Error(`下载失败（HTTP ${res.status}）`)
        const total = Number(res.headers.get('content-length')) || 0
        // 每次下载写入唯一的临时文件名，避免与上次残留/仍被占用的同名文件冲突（否则会 EPERM 崩溃）
        const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        const partPath = dest.replace(/\.exe$/i, `.download-${stamp}.exe`)
        let out = null
        let outErr = null
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const s = fs.createWriteStream(partPath, { flags: 'w' })
            await new Promise((resolve, reject) => {
              const onErr = (e) => { s.off('open', onOpen); reject(e) }
              const onOpen = () => { s.off('error', onErr); resolve() }
              s.once('error', onErr)
              s.once('open', onOpen)
            })
            out = s
            break
          } catch (e) {
            if (attempt === 3) {
              throw new Error(`无法写入更新文件（${e && e.code ? e.code + ' ' : ''}${e && e.message ? e.message : e}），可能被杀毒软件拦截或无写入权限，请手动下载安装包`)
            }
            await new Promise((r) => setTimeout(r, 500))
          }
        }
        out.on('error', (e) => { outErr = e })
        const reader = res.body.getReader()
        let received = 0
        let last = 0
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (outErr) throw outErr
            if (done) break
            received += value.length
            const canContinue = out.write(Buffer.from(value))
            if (outErr) throw outErr
            if (!canContinue) {
              await new Promise((resolve, reject) => {
                out.once('drain', resolve)
                out.once('error', reject)
              })
            }
            const now = Date.now()
            if (now - last > 150) {
              last = now
              send({ received, total })
            }
          }
          await new Promise((resolve, reject) => {
            if (outErr) return reject(outErr)
            out.once('error', reject)
            out.end(() => resolve())
          })
          if (outErr) throw outErr
        } catch (err) {
          try { out.destroy() } catch {}
          try { reader.cancel() } catch {}
          try { fs.rmSync(partPath, { force: true }) } catch {}
          throw err
        }
        // 下载完成后改名为正式文件名；旧文件被占用时重试几次，仍失败就直接用临时文件（不影响校验与安装）
        finalPath = partPath
        for (let attempt = 0; attempt < 6; attempt++) {
          try {
            try { fs.rmSync(dest, { force: true }) } catch {}
            fs.renameSync(partPath, dest)
            finalPath = dest
            break
          } catch {
            await new Promise((r) => setTimeout(r, 400))
          }
        }
        send({ received, total: total || received })
      } else {
        try {
          fs.rmSync(dest, { force: true })
        } catch {}
        const stat = fs.statSync(srcUrl)
        const total = stat.size
        await new Promise((resolve, reject) => {
          const rs = fs.createReadStream(srcUrl)
          const ws = fs.createWriteStream(dest)
          let received = 0
          let last = 0
          rs.on('data', (c) => {
            received += c.length
            const now = Date.now()
            if (now - last > 150) {
              last = now
              send({ received, total })
            }
          })
          rs.on('error', reject)
          ws.on('error', reject)
          ws.on('finish', resolve)
          rs.pipe(ws)
        })
        send({ received: total, total })
      }

      // 清单里写了 sha256 才校验
      if (pendingUpdate.sha256) {
        const hash = await sha256File(finalPath)
        if (hash !== pendingUpdate.sha256) {
          try {
            fs.rmSync(finalPath, { force: true })
          } catch {}
          throw new Error('安装包校验失败（sha256 不一致），请检查更新清单')
        }
      }

      pendingUpdate.dest = finalPath
      return { ok: true, path: finalPath }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e), downloadUrl: manualUrlNow(), downloadDirectUrl: (pendingUpdate && pendingUpdate.downloadDirectUrl) || '' }
    } finally {
      updateDownloading = false
    }
  })

  // 热更新：下载热补丁包（只含前端资源）→ 校验大小与 SHA-256 → 解开到 AuroraData\web\<版本号>\ →
  // 记录生效并重新加载新前端（不退出、不安装、不下载完整安装包）。任何一步失败都不会破坏当前可用版本。
  let hotApplying = false
  ipcMain.handle('update:hot', async (event) => {
    const pu = pendingUpdate
    const fail = (message) => ({
      ok: false,
      message,
      downloadUrl: (pu && pu.downloadUrl) || manualUrlNow(),
      downloadDirectUrl: (pu && pu.downloadDirectUrl) || '',
    })
    if (!pu || !pu.hot || !pu.hot.url) return fail('当前没有可用的热补丁，请使用完整安装包更新')
    if (hotApplying) return fail('热补丁正在应用中，请稍候')
    hotApplying = true
    const sender = event.sender
    const send = (p) => {
      try {
        if (!sender.isDestroyed()) sender.send('update:progress', p)
      } catch {}
    }
    let partPath = ''
    try {
      const srcUrl = pu.hot.url
      const ver = String(pu.version)
      const destDir = path.join(updateCacheDir(), 'hot')
      fs.mkdirSync(destDir, { recursive: true })
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      partPath = path.join(destDir, `AuroraWeb-${ver}.${stamp}.download`)
      const fetchOpts = { cache: 'no-store' }
      if (pu.githubAsset) fetchOpts.headers = { ...GH_HEADERS, Accept: 'application/octet-stream' }
      const res = await net.fetch(srcUrl, fetchOpts)
      if (!res.ok || !res.body) throw new Error(`下载热补丁失败（HTTP ${res.status}）`)
      const total = Number(res.headers.get('content-length')) || pu.hot.size || 0
      // 与完整安装包下载相同的流式写入 + 进度推送（界面复用下载进度/速度显示）
      let out = null
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const s = fs.createWriteStream(partPath, { flags: 'w' })
          await new Promise((resolve, reject) => {
            const onErr = (e) => { s.off('open', onOpen); reject(e) }
            const onOpen = () => { s.off('error', onErr); resolve() }
            s.once('error', onErr)
            s.once('open', onOpen)
          })
          out = s
          break
        } catch (e) {
          if (attempt === 3) throw new Error(`无法写入热补丁文件（${e && e.message ? e.message : e}），请使用完整安装包更新`)
          await new Promise((r) => setTimeout(r, 500))
        }
      }
      let outErr = null
      out.on('error', (e) => { outErr = e })
      const reader = res.body.getReader()
      let received = 0
      let last = 0
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (outErr) throw outErr
          if (done) break
          received += value.length
          if (!out.write(Buffer.from(value))) {
            await new Promise((resolve, reject) => {
              out.once('drain', resolve)
              out.once('error', reject)
            })
          }
          const now = Date.now()
          if (now - last > 120) {
            last = now
            send({ received, total })
          }
        }
        await new Promise((resolve, reject) => {
          if (outErr) return reject(outErr)
          out.once('error', reject)
          out.end(() => resolve())
        })
        if (outErr) throw outErr
      } catch (err) {
        try { out.destroy() } catch {}
        try { reader.cancel() } catch {}
        throw err
      }
      send({ received, total: total || received })
      // 校验：大小 + SHA-256（与完整安装包同等级别的完整性校验，被篡改/下载不完整会拒绝应用）
      const buf = fs.readFileSync(partPath)
      if (pu.hot.size && buf.length !== pu.hot.size) {
        throw new Error(`热补丁不完整：大小与发布信息不一致（应为 ${pu.hot.size} 字节，实际 ${buf.length} 字节）`)
      }
      if (pu.hot.sha256) {
        const h = crypto.createHash('sha256').update(buf).digest('hex')
        if (h !== pu.hot.sha256) throw new Error('热补丁校验失败（SHA-256 与更新清单不一致），已放弃应用')
      }
      let pack = null
      try {
        pack = JSON.parse(buf.toString('utf8'))
      } catch {
        throw new Error('热补丁内容损坏（不是有效的补丁包）')
      }
      if (!pack || pack.app !== 'AuroraMusicWeb' || !Array.isArray(pack.files) || !pack.files.length) {
        throw new Error('热补丁格式不正确')
      }
      if (String(pack.version) !== ver) throw new Error(`热补丁版本不匹配（补丁为 v${pack.version}，期望 v${ver}）`)
      if (String(pack.shell || '') !== myShellHash()) throw new Error('热补丁与当前主程序版本不匹配，请使用完整安装包更新')
      // 解到 AuroraData\web\<版本号>\：先清空旧目录，逐文件校验路径与哈希
      const webRoot = hotWebRoot()
      const targetDir = path.join(webRoot, ver)
      fs.mkdirSync(webRoot, { recursive: true })
      try { fs.rmSync(targetDir, { recursive: true, force: true }) } catch {}
      fs.mkdirSync(targetDir, { recursive: true })
      for (const f of pack.files) {
        const rel = String((f && f.path) || '').replace(/\\/g, '/')
        // 只允许 dist 里的普通相对路径（字母数字 . _ - /），禁止 .. 与绝对路径，防止写到热补丁目录之外
        if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(rel) || rel.split('/').some((s) => s === '..' || s === '.')) {
          throw new Error('热补丁包含非法文件路径：' + rel)
        }
        const abs = path.resolve(targetDir, rel)
        const baseDir = path.resolve(targetDir)
        if (abs !== baseDir && !abs.startsWith(baseDir + path.sep)) throw new Error('热补丁包含非法文件路径：' + rel)
        const data = f.enc === 'base64' ? Buffer.from(String(f.data || ''), 'base64') : Buffer.from(String(f.data || ''), 'utf8')
        if (f.size !== undefined && data.length !== Number(f.size)) throw new Error('热补丁文件大小不符：' + rel)
        if (!f.sha256 || crypto.createHash('sha256').update(data).digest('hex') !== String(f.sha256).toLowerCase()) {
          throw new Error('热补丁文件校验失败：' + rel)
        }
        fs.mkdirSync(path.dirname(abs), { recursive: true })
        fs.writeFileSync(abs, data)
      }
      const entry = path.join(targetDir, 'index.html')
      if (!fs.existsSync(entry)) throw new Error('热补丁缺少 index.html')
      // 记录为待确认（ready:false）：新前端成功挂载后由页面回调 web:ready 置为 true；否则下次启动自动回退
      writeHotCurrent({ version: ver, shell: myShellHash(), appliedAt: new Date().toISOString(), ready: false })
      try { fs.rmSync(partPath, { force: true }) } catch {}
      // 本地已下载的旧完整安装包缓存（如果之前下过）顺手清掉，避免占空间
      try {
        const oldExe = path.join(updateCacheDir(), `AuroraMusic-Setup-${ver}.exe`)
        if (fs.existsSync(oldExe)) fs.rmSync(oldExe, { force: true })
      } catch {}
      // 稍等界面把提示文字切到「正在应用」，再换成新前端
      setTimeout(() => {
        try {
          if (!mainWindow || mainWindow.isDestroyed()) return
          activeHotEntry = ver
          mainWindow.loadFile(entry)
        } catch {}
      }, 450)
      return { ok: true, version: ver }
    } catch (e) {
      try { if (partPath) fs.rmSync(partPath, { force: true }) } catch {}
      return fail(e && e.message ? e.message : String(e))
    } finally {
      hotApplying = false
    }
  })

  // 运行已下载好的新安装包（一键安装会覆盖旧版本并自动重新打开），随后退出当前进程
  ipcMain.handle('update:install', () => {
    if (!pendingUpdate || !pendingUpdate.dest || !fs.existsSync(pendingUpdate.dest)) {
      return { ok: false, message: '还没有下载好的安装包', downloadUrl: manualUrlNow() }
    }
    return installLocalInstaller(pendingUpdate.dest)
  })

  // 打开手动下载页面（更新失败时的备用：浏览器打开 GitHub Release 页面手动下载安装包）
  ipcMain.handle('update:openDownloadPage', async (_e, urlArg) => {
    const u = String(urlArg || manualUrlNow() || '').trim()
    if (!/^https?:\/\//i.test(u)) return { ok: false, message: '没有可打开的手动下载地址' }
    try {
      await shell.openExternal(u)
      return { ok: true, url: u }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })

  // “我已下载，选择安装包”：弹出文件选择框，选中后用 installLocalInstaller 校验并安装
  ipcMain.handle('update:pickInstaller', async () => {
    const opts = {
      title: '选择已下载的 Aurora Music 安装包',
      buttonLabel: '安装此版本',
      filters: [{ name: 'Aurora Music 安装包', extensions: ['exe'] }],
      properties: ['openFile'],
      defaultPath: app.getPath('downloads'),
    }
    const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true }
    return installLocalInstaller(res.filePaths[0])
  })

  // 直接指定安装包路径安装（供测试或高级用法）
  ipcMain.handle('update:installFile', (_e, filePath) => installLocalInstaller(filePath))
}

// ===== 在线歌词：按文件名/歌名搜索同步歌词（LRCLIB 免费歌词库 + 网易云音乐公开接口兜底）=====
// 放在主进程里请求：不受页面 CORS 限制，走 Electron 网络栈（自动跟随系统代理）
const LYRIC_TIMEOUT = 9000
const LYRIC_UA = 'AuroraMusic/0.1 (local music player; https://github.com/Abracadabra-sthd/aurora-music-updates)'
const LRCLIB_API = 'https://lrclib.net/api'

function normLyricText(s) {
  return String(s || '')
    .replace(/[（(\[【].*?[)）\]】]/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// 文件名 → 歌词搜索候选：支持 "歌名 - 歌手"、"歌手 - 歌名"、"01. 歌名"、"歌名(伴奏版)" 等写法
function lyricNameCandidates(input) {
  const rawTitle = String((input && input.title) || '').trim()
  const rawArtist = String((input && input.artist) || '').trim()
  let s = String((input && input.name) || '').trim()
  s = s.replace(/\.[a-z0-9]{2,5}$/i, '')
  s = s.replace(/^\s*(?:\[[^\]]*\]|【[^】]*】)\s*/, '')
  s = s.replace(/^\s*\d{1,3}\s*[.、_\-]\s*/, '')
  const out = []
  const push = (title, artist) => {
    const t = String(title || '').trim()
    if (!t) return
    let a = String(artist || '').trim()
    if (a === '未知歌手') a = ''
    if (!out.some((x) => x.title === t && x.artist === a)) out.push({ title: t, artist: a })
  }
  if (rawTitle) push(rawTitle, rawArtist)
  if (rawTitle && rawArtist && rawArtist !== '未知歌手' && rawArtist !== rawTitle) push(rawArtist, rawTitle)
  if (s) {
    push(s, '')
    const parts = s.split(/\s+-\s+|\s+–\s+|\s+—\s+/).map((x) => x.trim()).filter(Boolean)
    if (parts.length >= 2) {
      push(parts[0], parts.slice(1).join(' '))
      push(parts[parts.length - 1], parts.slice(0, -1).join(' '))
    }
  }
  return out
}

// 给候选打分：歌名对上才算数（完全一致 5 分，包含 2 分），歌手/时长越吻合分越高
function scoreLyricCandidate(wantTitle, wantArtist, duration, cand) {
  const cTitle = normLyricText(cand.trackName)
  if (!cTitle || !wantTitle) return 0
  let score = 0
  if (cTitle === wantTitle) score += 5
  else if (cTitle.includes(wantTitle) || wantTitle.includes(cTitle)) score += 2
  else return 0
  const cArtist = normLyricText(cand.artistName)
  if (wantArtist && cArtist) {
    if (cArtist.includes(wantArtist) || wantArtist.includes(cArtist)) score += 3
    else if (wantArtist.split(' ').some((w) => w.length > 1 && cArtist.split(' ').includes(w))) score += 1
  }
  if (duration && cand.duration) {
    const diff = Math.abs(cand.duration - duration)
    if (diff <= 2) score += 4
    else if (diff <= 5) score += 2
    else if (diff <= 12) score += 1
  }
  return score
}

function fetchWithTimeout(url, opts = {}, ms = LYRIC_TIMEOUT) {
  return net.fetch(url, { ...opts, signal: AbortSignal.timeout(ms) })
}

// 1) LRCLIB：/search?q=...，只取带 syncedLyrics（带时间戳的同步歌词）的候选
async function searchLyricOnLrclib(cands, duration) {
  const queries = []
  for (const c of cands) queries.push(c.artist ? `${c.title} ${c.artist}` : c.title)
  queries.push(cands[0].title)
  const seenQ = new Set()
  let best = null
  let bestScore = 0
  for (const q of queries) {
    const key = String(q || '').trim().toLowerCase()
    if (!key || seenQ.has(key)) continue
    seenQ.add(key)
    try {
      const res = await fetchWithTimeout(`${LRCLIB_API}/search?q=${encodeURIComponent(q)}&limit=20`, {
        headers: { 'User-Agent': LYRIC_UA, Accept: 'application/json' },
      })
      if (!res.ok) continue
      const list = await res.json()
      if (!Array.isArray(list)) continue
      for (const item of list) {
        if (!item || !item.syncedLyrics) continue
        const cand = {
          trackName: item.trackName || item.name || '',
          artistName: item.artistName || item.artistNames || '',
          duration: Number(item.duration) || 0,
        }
        for (const want of cands) {
          const sc = scoreLyricCandidate(normLyricText(want.title), normLyricText(want.artist), Number(duration) || 0, cand)
          if (sc > bestScore) {
            bestScore = sc
            best = { lyric: String(item.syncedLyrics), trackName: cand.trackName, artistName: cand.artistName }
          }
        }
      }
      if (bestScore >= 8) break // 歌名+歌手/时长都对上了，不用再查
    } catch {}
  }
  return bestScore >= 5 ? best : null
}

// 2) 网易云音乐公开搜索接口（不需要登录）：搜索候选 → 取最佳 → 拉取 LRC 歌词
const NETEASE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  Referer: 'https://music.163.com/',
  Accept: 'application/json, text/plain, */*',
}

async function searchLyricOnNetease(cands, duration) {
  const queries = []
  for (const c of cands) queries.push(c.artist ? `${c.title} ${c.artist}` : c.title)
  queries.push(cands[0].title)
  const seenQ = new Set()
  let best = null
  let bestScore = 0
  for (const q of queries) {
    const key = String(q || '').trim().toLowerCase()
    if (!key || seenQ.has(key)) continue
    seenQ.add(key)
    try {
      const url = `https://music.163.com/api/search/get/web?csrf_token=&s=${encodeURIComponent(q)}&type=1&offset=0&total=true&limit=15`
      const res = await fetchWithTimeout(url, { headers: NETEASE_HEADERS })
      if (!res.ok) continue
      const j = await res.json()
      const songs = (j && j.result && j.result.songs) || []
      for (const s of songs) {
        if (!s || s.id == null) continue
        const artists = (s.artists || s.ar || []).map((a) => (a && a.name) || '').filter(Boolean).join(' ')
        const cand = {
          trackName: s.name || '',
          artistName: artists,
          duration: Math.round((Number(s.duration) || Number(s.dt) || 0) / 1000),
        }
        for (const want of cands) {
          const sc = scoreLyricCandidate(normLyricText(want.title), normLyricText(want.artist), Number(duration) || 0, cand)
          if (sc > bestScore) {
            bestScore = sc
            best = { id: s.id, trackName: cand.trackName, artistName: artists }
          }
        }
      }
      if (bestScore >= 8) break
    } catch {}
  }
  if (!best || bestScore < 5) return null
  try {
    const res = await fetchWithTimeout(`https://music.163.com/api/song/lyric?id=${best.id}&lv=1&kv=1&tv=-1`, { headers: NETEASE_HEADERS })
    if (!res.ok) return null
    const j = await res.json()
    const lrc = j && j.lrc && j.lrc.lyric ? String(j.lrc.lyric) : ''
    if (!/\[\d{1,3}:\d{1,2}/.test(lrc)) return null
    return { lyric: lrc, trackName: best.trackName, artistName: best.artistName }
  } catch {
    return null
  }
}

// IPC：按文件名/歌名找同步歌词。input: { name, title, artist, duration }
ipcMain.handle('lyric:search', async (_e, input) => {
  const cands = lyricNameCandidates(input || {})
  if (!cands.length) return { ok: false, message: '没有可用的歌名' }
  const duration = Number(input && input.duration) || 0
  const errors = []
  try {
    const r = await searchLyricOnLrclib(cands, duration)
    if (r) return { ok: true, source: 'lrclib', ...r }
  } catch (e) {
    errors.push('LRCLIB：' + (e && e.message ? e.message : String(e)))
  }
  try {
    const r = await searchLyricOnNetease(cands, duration)
    if (r) return { ok: true, source: 'netease', ...r }
  } catch (e) {
    errors.push('网易云音乐：' + (e && e.message ? e.message : String(e)))
  }
  return { ok: false, message: errors.join('；') || '没有找到匹配的同步歌词' }
})

// ===== 用户配置导出 / 导入（换电脑迁移用）=====
// 配置文件是一个 JSON：包含均衡器设置与自定义音效、Jamendo Client ID、更新源地址、音乐文件夹路径。
// 渲染进程负责 localStorage 里的均衡器与 Jamendo Client ID；主进程负责 update-config.json 与 settings.json。
function registerConfigIpc() {
  ipcMain.handle('config:export', async (_e, rendererPayload, directPath) => {
    try {
      const payload = rendererPayload && typeof rendererPayload === 'object' ? rendererPayload : {}
      const cfg = readUpdateConfig()
      const settings = readSettings()
      const data = {
        app: 'AuroraMusic',
        format: 1,
        exportedAt: new Date().toISOString(),
        appVersion: app.getVersion(),
        eq: payload.eq && typeof payload.eq === 'object' ? payload.eq : null,
        jamendoClientId: typeof payload.jamendoClientId === 'string' ? payload.jamendoClientId : '',
        qqQuality: typeof payload.qqQuality === 'string' ? payload.qqQuality : '',
        neteaseQuality: typeof payload.neteaseQuality === 'string' ? payload.neteaseQuality : '',
        skin: typeof payload.skin === 'string' ? payload.skin : '',
        updateChannel: cfg.channel || '',
        updateFeed: cfg.feed || '',
        songsDir: typeof settings.songsDir === 'string' ? settings.songsDir : '',
      }
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
      // directPath：界面按钮不传（走保存对话框）；传入路径时直接写到该文件（自动化测试 / 脚本调用用）
      let filePath = typeof directPath === 'string' && directPath.trim() ? path.resolve(directPath.trim()) : ''
      if (!filePath) {
        const opts = {
          title: '导出 Aurora Music 用户配置',
          defaultPath: path.join(app.getPath('documents'), `AuroraMusic-配置-${stamp}.json`),
          filters: [{ name: 'Aurora Music 配置文件', extensions: ['json'] }],
        }
        const res = mainWindow ? await dialog.showSaveDialog(mainWindow, opts) : await dialog.showSaveDialog(opts)
        if (res.canceled || !res.filePath) return { ok: false, canceled: true }
        filePath = res.filePath
      }
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
      return { ok: true, path: filePath }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })

  ipcMain.handle('config:import', async (_e, directPath) => {
    try {
      let file = typeof directPath === 'string' && directPath.trim() ? path.resolve(directPath.trim()) : ''
      if (!file) {
        const opts = {
          title: '导入 Aurora Music 用户配置',
          properties: ['openFile'],
          filters: [{ name: 'Aurora Music 配置文件', extensions: ['json'] }],
        }
        const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
        if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true }
        file = res.filePaths[0]
      }
      let j = null
      try {
        j = JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch {
        return { ok: false, message: '配置文件不是有效的 JSON，无法导入' }
      }
      if (!j || typeof j !== 'object' || j.app !== 'AuroraMusic') {
        return { ok: false, message: '这不是 Aurora Music 导出的配置文件' }
      }
      const applied = []
      // 更新通道 / 更新源：写到用户数据目录里的 update-config.json（旧导出只有 updateFeed 时按仓库地址识别通道）
      if (normalizeUpdateChannel(j.updateChannel)) {
        try {
          persistUpdateChannel(j.updateChannel)
          applied.push('更新通道')
        } catch {}
      } else if (typeof j.updateFeed === 'string' && j.updateFeed.trim()) {
        try {
          const feed = j.updateFeed.trim()
          const ch = updateChannelFromFeed(feed)
          const obj = ch ? { channel: ch, feed } : { feed }
          writeUpdateConfigEverywhere(obj)
          applied.push(ch ? '更新通道' : '更新源')
        } catch {}
      }
      // 音乐文件夹：仅当本机也存在这个目录时才应用（换电脑后路径通常不同）
      if (typeof j.songsDir === 'string' && j.songsDir.trim()) {
        try {
          if (fs.statSync(j.songsDir.trim()).isDirectory()) {
            writeSettings({ songsDir: j.songsDir.trim() })
            applied.push('音乐文件夹')
          }
        } catch {}
      }
      return {
        ok: true,
        path: file,
        applied,
        data: {
          eq: j.eq && typeof j.eq === 'object' ? j.eq : null,
          jamendoClientId: typeof j.jamendoClientId === 'string' ? j.jamendoClientId : '',
          qqQuality: typeof j.qqQuality === 'string' ? j.qqQuality : '',
          neteaseQuality: typeof j.neteaseQuality === 'string' ? j.neteaseQuality : '',
          skin: typeof j.skin === 'string' ? j.skin : '',
        },
      }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
}

// ===== 在线音源：网易云音乐 / QQ 音乐（直连官方接口，按用户自身账号权益取流）=====
function registerMusicSourcesIpc() {
  const wrap = (fn) => async (...args) => {
    try {
      return { ok: true, data: await fn(...args) }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  }

  // --- 网易云音乐 ---
  ipcMain.handle('netease:search', wrap((_e, kw) => netease.search(kw, 30, readSettings().neteaseCookie || '')))
  ipcMain.handle('netease:hot', wrap(() => netease.hot(readSettings().neteaseCookie || '')))
  ipcMain.handle('netease:songUrl', async (_e, id, quality) => {
    try {
      // 默认音质由设置页选择（从高到低：jymaster 超清母带 / sky 沉浸环绕声 / jyeffect 高清臻音 / hires Hi-Res / lossless 无损 / exhigh 极高 / higher 较高 / standard 标准）
      const q = ['jymaster', 'sky', 'jyeffect', 'hires', 'lossless', 'exhigh', 'higher', 'standard'].includes(quality)
        ? quality
        : 'lossless'
      return await netease.songUrl(Number(id), readSettings().neteaseCookie || '', q)
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('netease:lyric', wrap((_e, id) => netease.lyric(id, readSettings().neteaseCookie || '')))
  ipcMain.handle('netease:qrCreate', async () => {
    try {
      const { unikey, url } = await netease.qrCreate()
      const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' })
      return { ok: true, unikey, qrDataUrl }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('netease:qrCheck', async (_e, unikey) => {
    try {
      const r = await netease.qrCheck(String(unikey || ''))
      if (r && r.ok && r.code === 803 && r.cookie) {
        writeSettings({ neteaseCookie: r.cookie, neteaseNick: r.nick || '网易云用户' })
        return { ok: true, code: 803, message: r.message || '登录成功', nick: r.nick || '网易云用户' }
      }
      return r
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('netease:account', () => {
    const s = readSettings()
    return { ok: true, loggedIn: !!s.neteaseCookie, nick: s.neteaseNick || '' }
  })
  ipcMain.handle('netease:logout', () => {
    writeSettings({ neteaseCookie: '', neteaseNick: '' })
    return { ok: true }
  })

  // --- QQ 音乐 ---
  ipcMain.handle('qq:search', wrap((_e, kw) => qq.search(kw, 30, 1)))
  ipcMain.handle('qq:hot', wrap(() => qq.hot()))
  // 登录后的个性化首页推荐（与 QQ 音乐桌面端「今日为你推荐」同源）
  ipcMain.handle('qq:homeFeed', async () => {
    try {
      const s = readSettings()
      return await qq.homeFeed({ uin: s.qqUin || '', keyst: s.qqKeyst || '' })
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  // 有声节目 / 播客 / 有声书（首页「热门节目」卡片，id 为 albumId）
  ipcMain.handle('qq:album', async (_e, id, limit) => {
    try {
      const s = readSettings()
      return await qq.album(String(id || ''), Number(limit) || 60, { uin: s.qqUin || '', keyst: s.qqKeyst || '' })
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  // 猜你喜欢（首页「猜你喜欢-沉浸刷歌」卡片）
  ipcMain.handle('qq:guessRadio', async (_e, num) => {
    try {
      const s = readSettings()
      return await qq.guessRadio(Number(num) || 50, { uin: s.qqUin || '', keyst: s.qqKeyst || '' })
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  // 歌单详情（推荐流里的歌单卡 /「每日30首」等）
  ipcMain.handle('qq:playlist', async (_e, id, limit) => {
    try {
      const s = readSettings()
      return await qq.playlist(String(id || ''), Number(limit) || 60, { uin: s.qqUin || '', keyst: s.qqKeyst || '' })
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('qq:songUrl', async (_e, mid, mediaMid, quality) => {
    try {
      const s = readSettings()
      // 默认音质由设置页选择（从高到低：master 臻品母带 / atmos 臻品全景声 / atmos2 臻品音质2.0 / hires Hi-Res / lossless SQ无损 / hq HQ高品质 / standard 标准）
      const q = ['master', 'atmos', 'atmos2', 'hires', 'lossless', 'hq', 'standard'].includes(quality) ? quality : 'lossless'
      return await qq.songUrl(String(mid || ''), String(mediaMid || ''), { uin: s.qqUin || '', keyst: s.qqKeyst || '' }, q)
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('qq:lyric', wrap((_e, mid) => qq.lyric(String(mid || ''))))
  ipcMain.handle('qq:qrCreate', async (_e, kind) => {
    try {
      return await qq.qrCreate(kind === 'wx' ? 'wx' : 'qq')
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('qq:qrCheck', async (_e, kind, token) => {
    try {
      const r = await qq.qrCheck(kind === 'wx' ? 'wx' : 'qq', String(token || ''))
      if (r && r.ok && r.status === 'success' && r.musicid && r.musickey) {
        writeSettings({ qqUin: r.musicid, qqKeyst: r.musickey, qqNick: r.nickname || 'QQ 音乐用户' })
        return { ok: true, status: 'success', nickname: r.nickname || 'QQ 音乐用户' }
      }
      return r
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('qq:setCookie', async (_e, raw) => {
    try {
      const { uin, keyst } = qq.parseCookie(raw)
      if (!uin || !keyst) {
        return { ok: false, message: 'Cookie 里没找到 uin 或 qm_keyst，请确认复制的是 y.qq.com 登录后的 Cookie' }
      }
      const nick = await qq.probeNick(uin, keyst)
      writeSettings({ qqUin: uin, qqKeyst: keyst, qqNick: nick || 'QQ 音乐用户' })
      return { ok: true, nick: nick || 'QQ 音乐用户' }
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) }
    }
  })
  ipcMain.handle('qq:account', () => {
    const s = readSettings()
    return { ok: true, loggedIn: !!(s.qqUin && s.qqKeyst), nick: s.qqNick || '' }
  })
  ipcMain.handle('qq:logout', () => {
    writeSettings({ qqUin: '', qqKeyst: '', qqNick: '' })
    return { ok: true }
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      // 主界面可能被小窗模式隐藏了：再次打开软件时把主界面显示出来
      if (!mainWindow.isVisible()) mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)

    protocol.handle(SCHEME, handleSongProtocol)

    // 自定义标题栏（无边框窗口）的窗口控制 IPC
    ipcMain.handle('win:minimize', () => {
      if (mainWindow) mainWindow.minimize()
    })
    ipcMain.handle('win:toggleMaximize', () => {
      if (!mainWindow) return false
      if (mainWindow.isMaximized()) mainWindow.unmaximize()
      else mainWindow.maximize()
      return mainWindow.isMaximized()
    })
    ipcMain.handle('win:close', () => {
      if (mainWindow) mainWindow.close()
    })
    ipcMain.handle('win:isMaximized', () => (mainWindow ? mainWindow.isMaximized() : false))

    // 小窗模式：打开小窗并收起（隐藏）主界面，桌面上只留小窗；关闭小窗或点「回到主窗口」会把主界面重新显示出来
    ipcMain.handle('mini:open', () => {
      try {
        createMiniWindow()
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
          if (mainWindow.isMinimized()) mainWindow.restore()
          mainWindow.hide()
        }
        return { ok: true, pinned: miniPinned }
      } catch (e) {
        return { ok: false, message: e && e.message ? e.message : String(e) }
      }
    })
    ipcMain.handle('mini:action', (_e, payload) => {
      try {
        // 兼容字符串动作和 { action, ...参数 } 两种调用
        const act = payload && typeof payload === 'object' ? String(payload.action || '') : String(payload || '')
        if (act === 'getState') return { ok: true, pinned: miniPinned }
        if (act === 'togglePin') {
          miniPinned = !miniPinned
          miniApplyPin()
          return { ok: true, pinned: miniPinned }
        }
        if (act === 'resize') {
          if (miniWindow && !miniWindow.isDestroyed() && payload && typeof payload === 'object') {
            const w = Math.max(MINI_LIMITS.minWidth, Math.min(MINI_LIMITS.maxWidth, Math.round(Number(payload.width) || MINI_SIZE.width)))
            const h = Math.max(MINI_LIMITS.minHeight, Math.min(MINI_LIMITS.maxHeight, Math.round(Number(payload.height) || MINI_SIZE.height)))
            const b = miniWindow.getBounds()
            // 保持小窗右下角位置不变地调整大小（右下角贴屏时不会缩出去）
            const wa = (() => { try { return screen.getDisplayMatching(b).workArea } catch { return null } })()
            let nx = b.x, ny = b.y
            if (wa) {
              nx = Math.min(Math.max(wa.x, b.x + b.width - w), wa.x + wa.width - w)
              ny = Math.min(Math.max(wa.y, b.y + b.height - h), wa.y + wa.height - h)
            }
            miniWindow.setBounds({ x: nx, y: ny, width: w, height: h })
          }
          return { ok: true }
        }
        if (act === 'toMain') {
          // 回到主窗口：还原并聚焦主窗口，关闭小窗
          try {
            if (mainWindow && !mainWindow.isDestroyed()) {
              if (mainWindow.isMinimized()) mainWindow.restore()
              mainWindow.show()
              mainWindow.focus()
            }
          } catch {}
          try {
            if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
          } catch {}
          return { ok: true }
        }
        if (act === 'close') {
          try {
            if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
          } catch {}
          return { ok: true }
        }
        if (act === 'minimize') {
          try {
            if (miniWindow && !miniWindow.isDestroyed()) miniWindow.minimize()
          } catch {}
          return { ok: true }
        }
        return { ok: false, message: '未知动作：' + act }
      } catch (e) {
        return { ok: false, message: e && e.message ? e.message : String(e) }
      }
    })

    ipcMain.handle('music:scan', () => {
      const dir = getSongsDir()
      return { dir, isCustom: !!getCustomSongsDir(), defaultDir: getDefaultSongsDir(), tracks: scanSongs(dir) }
    })
    ipcMain.handle('music:openSongsDir', async () => {
      const dir = getSongsDir()
      try {
        await fs.promises.mkdir(dir, { recursive: true })
      } catch {}
      return shell.openPath(dir)
    })
    // 手动选择音乐文件夹：弹窗选目录 → 保存到 userData/settings.json → 立即扫描并返回歌曲列表
    ipcMain.handle('music:pickSongsDir', async () => {
      const opts = {
        title: '选择音乐文件夹（自动配对同名 .lrc 歌词和封面）',
        buttonLabel: '使用此文件夹',
        properties: ['openDirectory'],
        defaultPath: getSongsDir(),
      }
      const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true }
      const dir = res.filePaths[0]
      writeSettings({ songsDir: dir })
      return { ok: true, dir, isCustom: true, defaultDir: getDefaultSongsDir(), tracks: scanSongs(dir) }
    })
    // 恢复默认的 songs 文件夹
    ipcMain.handle('music:resetSongsDir', () => {
      writeSettings({ songsDir: '' })
      const dir = getDefaultSongsDir()
      return { ok: true, dir, isCustom: false, defaultDir: dir, tracks: scanSongs(dir) }
    })

    // 渲染层挂载成功后回报就绪：如果当前加载的是刚套用的热补丁前端，把它标记为「启动正常」
    // （下次启动看到 ready:false 说明上次热补丁没能正常打开，自动回退到内置版本）
    ipcMain.on('web:ready', () => {
      if (!activeHotEntry) return
      try {
        const cur = readHotCurrent()
        if (cur && cur.version === activeHotEntry && !cur.ready) {
          writeHotCurrent({ version: cur.version, shell: cur.shell, appliedAt: cur.appliedAt, ready: true, readyAt: new Date().toISOString() })
        }
      } catch {}
    })

    registerUpdateIpc()
    registerConfigIpc()
    registerMusicSourcesIpc()

    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}