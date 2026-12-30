import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// 扫描 public/songs 目录，自动生成 "音频 + 同名 .lrc" 清单，
// 让页面不需要手写歌名：把音频和同名歌词丢进 public/songs 即可自动出现
const VIRTUAL_ID = 'virtual:songs'
const RESOLVED_ID = '\0' + VIRTUAL_ID
const AUDIO_EXTS = ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.ape', '.wv', '.opus', '.aif', '.aiff', '.wma']
const COVER_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.avif']

function scanSongs() {
  const dir = path.join(__dirname, 'public', 'songs')
  let files = []
  try {
    files = fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => d.name)
  } catch {
    return []
  }
  const lowerMap = new Map(files.map((f) => [f.toLowerCase(), f]))
  const list = []
  for (const file of files) {
    const ext = path.extname(file).toLowerCase()
    if (!AUDIO_EXTS.includes(ext)) continue
    const base = file.slice(0, file.length - path.extname(file).length)
    // 同名 .lrc（大小写不敏感）
    const lrc = lowerMap.get((base + '.lrc').toLowerCase()) || null
    // 同名封面图（.jpg/.jpeg/.png/.webp/.avif，大小写不敏感，多个时取第一个）
    let cover = null
    for (const cext of COVER_EXTS) {
      cover = lowerMap.get((base + cext).toLowerCase()) || null
      if (cover) break
    }
    list.push({ name: base, file, lrc, cover })
  }
  // 按文件名排序，名称里带 " - " 的形如「歌名 - 歌手」
  return list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

function localSongsPlugin() {
  return {
    name: 'local-songs-virtual',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID
    },
    load(id) {
      if (id !== RESOLVED_ID) return
      return `export default ${JSON.stringify(scanSongs())}`
    },
    configureServer(server) {
      const dir = path.join(__dirname, 'public', 'songs')
      const onChange = (file) => {
        if (!path.resolve(file).startsWith(dir)) return
        // 让虚拟模块失效并整页刷新，新放入的歌马上出现
        for (const mod of server.moduleGraph.idToModuleMap.values()) {
          if (mod.id && mod.id.includes(VIRTUAL_ID)) server.moduleGraph.invalidateModule(mod)
        }
        server.ws.send({ type: 'full-reload' })
      }
      server.watcher.add(dir)
      server.watcher.on('add', onChange)
      server.watcher.on('change', onChange)
      server.watcher.on('unlink', onChange)
      server.watcher.on('addDir', onChange)
      server.watcher.on('unlinkDir', onChange)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // 相对路径：浏览器开发（/）和打包成桌面软件（file://）都能正确加载资源
  base: './',
  plugins: [vue(), localSongsPlugin()],
  // 打包时不再把 public/songs（本地示例歌曲）复制进 dist：软件安装包不内置任何音乐，
  // 本地音乐由用户在软件内手动选择音乐文件夹。开发服务器仍照常从 public/songs 提供。
  // 多入口：index.html = 主窗口前端，mini.html = 小窗模式（置顶迷你播放器）前端
  build: {
    copyPublicDir: false,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        mini: path.resolve(__dirname, 'mini.html'),
      },
    },
  },
})