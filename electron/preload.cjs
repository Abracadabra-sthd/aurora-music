// 预加载脚本：把主进程的能力安全地暴露给页面（window.auroraMusic）
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('auroraMusic', {
  // 自定义标题栏（无边框窗口）
  hasCustomTitlebar: true,
  minimizeWindow: () => ipcRenderer.invoke('win:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('win:toggleMaximize'),
  closeWindow: () => ipcRenderer.invoke('win:close'),
  isWindowMaximized: () => ipcRenderer.invoke('win:isMaximized'),
  onMaximizedChange: (cb) => {
    const handler = (_e, v) => cb(v)
    ipcRenderer.on('win:maximized', handler)
    return () => ipcRenderer.removeListener('win:maximized', handler)
  },

  // 歌曲扫描
  scanSongs: () => ipcRenderer.invoke('music:scan'),
  openSongsDir: () => ipcRenderer.invoke('music:openSongsDir'),
  pickSongsDir: () => ipcRenderer.invoke('music:pickSongsDir'),
  resetSongsDir: () => ipcRenderer.invoke('music:resetSongsDir'),

  // 按文件名/歌名在线搜同步歌词（LRCLIB + 网易云音乐兜底）
  searchLyric: (input) => ipcRenderer.invoke('lyric:search', input),

  // 在线音源：网易云音乐（weapi 直连；支持扫码登录）
  netease: {
    search: (kw) => ipcRenderer.invoke('netease:search', kw),
    hot: () => ipcRenderer.invoke('netease:hot'),
    songUrl: (id, quality) => ipcRenderer.invoke('netease:songUrl', id, quality),
    lyric: (id) => ipcRenderer.invoke('netease:lyric', id),
    qrCreate: () => ipcRenderer.invoke('netease:qrCreate'),
    qrCheck: (unikey) => ipcRenderer.invoke('netease:qrCheck', unikey),
    account: () => ipcRenderer.invoke('netease:account'),
    logout: () => ipcRenderer.invoke('netease:logout'),
  },
  // 在线音源：QQ 音乐（musicu 直连；播放需填写 y.qq.com 登录 Cookie）
  qq: {
    search: (kw) => ipcRenderer.invoke('qq:search', kw),
    hot: () => ipcRenderer.invoke('qq:hot'),
    homeFeed: () => ipcRenderer.invoke('qq:homeFeed'),
    playlist: (id, limit) => ipcRenderer.invoke('qq:playlist', id, limit),
    guessRadio: (num) => ipcRenderer.invoke('qq:guessRadio', num),
    album: (id, limit) => ipcRenderer.invoke('qq:album', id, limit),
    songUrl: (mid, mediaMid, quality) => ipcRenderer.invoke('qq:songUrl', mid, mediaMid, quality),
    lyric: (mid) => ipcRenderer.invoke('qq:lyric', mid),
    // 扫码登录：kind = 'qq'（手机 QQ 扫码）或 'wx'（微信扫码）
    qrCreate: (kind) => ipcRenderer.invoke('qq:qrCreate', kind),
    qrCheck: (kind, token) => ipcRenderer.invoke('qq:qrCheck', kind, token),
    setCookie: (raw) => ipcRenderer.invoke('qq:setCookie', raw),
    account: () => ipcRenderer.invoke('qq:account'),
    logout: () => ipcRenderer.invoke('qq:logout'),
  },

  // 软件信息与更新
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  // 用户配置导出 / 导入（换电脑迁移：均衡器音效、Jamendo Client ID、更新源等）
  // filePath 省略时弹出系统文件对话框；传入路径时直接读写该文件（自动化调用用）
  exportConfig: (payload, filePath) => ipcRenderer.invoke('config:export', payload, filePath),
  importConfig: (filePath) => ipcRenderer.invoke('config:import', filePath),
  openInstallDir: () => ipcRenderer.invoke('app:openInstallDir'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  // 切换更新通道：'stable'（稳定版，源码仓库 Releases）/ 'beta'（Beta 版，aurora-music-updates）
  setUpdateChannel: (channel) => ipcRenderer.invoke('update:setChannel', channel),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  // 热更新：只下载约 300KB 的前端补丁并直接切换（不下载完整安装包、不重新安装）；失败时返回的 downloadUrl 可兜底
  applyHotUpdate: () => ipcRenderer.invoke('update:hot'),
  // 页面挂载完成后回报就绪（主进程据此确认热补丁前端能正常启动；内置前端调用时会被忽略）
  reportWebReady: () => ipcRenderer.send('web:ready'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  // 打开手动下载页面（更新失败时的备用）
  openDownloadPage: (url) => ipcRenderer.invoke('update:openDownloadPage', url),
  // 选择已下载的安装包 / 指定路径安装
  pickInstaller: () => ipcRenderer.invoke('update:pickInstaller'),
  installUpdateFile: (filePath) => ipcRenderer.invoke('update:installFile', filePath),
  onUpdateInstallFailed: (cb) => {
    const handler = (_e, payload) => cb(payload)
    ipcRenderer.on('update:installFailed', handler)
    return () => ipcRenderer.removeListener('update:installFailed', handler)
  },
  onUpdateVerifying: (cb) => {
    const handler = (_e, payload) => cb(payload)
    ipcRenderer.on('update:verifying', handler)
    return () => ipcRenderer.removeListener('update:verifying', handler)
  },
  onUpdateInstalling: (cb) => {
    const handler = (_e, payload) => cb(payload)
    ipcRenderer.on('update:installing', handler)
    return () => ipcRenderer.removeListener('update:installing', handler)
  },
  onUpdateProgress: (cb) => {
    const handler = (_e, payload) => cb(payload)
    ipcRenderer.on('update:progress', handler)
    return () => ipcRenderer.removeListener('update:progress', handler)
  },

  // 小窗模式（置顶迷你播放器）
  // 主窗口：mini.open() 打开小窗；mini.sendState(快照) / mini.onCmd(处理小窗指令)
  // 小窗页：mini.onState(接收状态快照) / mini.sendCmd(发送操作指令) / mini.action(置顶切换、调整大小、回到主窗口、关闭)
  mini: {
    open: () => ipcRenderer.invoke('mini:open'),
    action: (act) => ipcRenderer.invoke('mini:action', act),
    sendState: (state) => ipcRenderer.send('mini:state', state),
    sendCmd: (msg) => ipcRenderer.send('mini:cmd', msg),
    onState: (cb) => {
      const handler = (_e, s) => cb(s)
      ipcRenderer.on('mini:state', handler)
      return () => ipcRenderer.removeListener('mini:state', handler)
    },
    onCmd: (cb) => {
      const handler = (_e, m) => cb(m)
      ipcRenderer.on('mini:cmd', handler)
      return () => ipcRenderer.removeListener('mini:cmd', handler)
    },
  },
})