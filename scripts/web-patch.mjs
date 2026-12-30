// 热补丁（渲染层小补丁）生成与「主程序壳指纹」计算
//
// 背景：Aurora Music 安装包里 99% 是 Electron 运行时（约 124MB），每次改界面/功能都让用户重新下载安装包太重。
// 热补丁只包含 dist/ 下真正会变的前端资源（index.html + assets/*.js|css），压缩前约 300KB，
// 客户端下载后校验 SHA-256 → 解到 AuroraData\web\<版本号>\ → 直接换成这份前端并刷新界面，无需重新安装。
//
// 什么时候能热更新：新版本没有改动 electron/*.cjs（主进程 / 预加载脚本）时，旧壳可以搭配新前端运行。
// 用 shell 指纹判断：electron/*.cjs 按文件名排序后的内容 sha256。
// 客户端（main.cjs 的 shellHash()）用完全相同的算法算自己的壳指纹，与 latest.json 里的 shell 一致才提供热补丁，
// 不一致（改过主进程代码）就只走完整安装包。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const WEB_PATCH_PREFIX = 'AuroraWeb-'

export function webPatchName(version) {
  return `${WEB_PATCH_PREFIX}${version}.json`
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

// 主程序壳指纹：electron/*.cjs 按文件名排序，依次喂入 「文件名+\n」+文件内容+「\n」
export function computeShellHash(root) {
  const dir = path.join(root, 'electron')
  const names = fs.readdirSync(dir).filter((n) => /\.cjs$/i.test(n)).sort()
  const h = crypto.createHash('sha256')
  for (const n of names) {
    h.update(n + '\n')
    h.update(fs.readFileSync(path.join(dir, n)))
    h.update('\n')
  }
  return h.digest('hex')
}

// 把 dist/ 打成一个 JSON 热补丁包释放到 release/AuroraWeb-<版本号>.json
// 结构：{ app: 'AuroraMusicWeb', format: 1, version, shell, builtAt, files: [{ path, size, sha256, enc, data }] }
export function buildWebPatch(root, version) {
  const dist = path.join(root, 'dist')
  const outDir = path.join(root, 'release')
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    throw new Error('找不到 dist/index.html，请先运行 npm run build')
  }
  fs.mkdirSync(outDir, { recursive: true })
  const files = []
  const walk = (dir, rel) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name)
      const r = rel ? `${rel}/${ent.name}` : ent.name
      if (r === 'songs' || r.startsWith('songs/')) continue // 安装包不内置歌曲
      if (ent.isDirectory()) walk(abs, r)
      else if (ent.isFile()) files.push({ abs, rel: r })
    }
  }
  walk(dist, '')
  files.sort((a, b) => a.rel.localeCompare(b.rel))
  const list = files.map(({ abs, rel }) => {
    const buf = fs.readFileSync(abs)
    const isText = /\.(html|js|css|json|txt|svg|map)$/i.test(rel)
    return isText
      ? { path: rel, size: buf.length, sha256: sha256(buf), enc: 'utf8', data: buf.toString('utf8') }
      : { path: rel, size: buf.length, sha256: sha256(buf), enc: 'base64', data: buf.toString('base64') }
  })
  const pack = {
    app: 'AuroraMusicWeb',
    format: 1,
    version,
    shell: computeShellHash(root),
    builtAt: new Date().toISOString(),
    files: list,
  }
  const buf = Buffer.from(JSON.stringify(pack), 'utf8')
  const fileName = webPatchName(version)
  const filePath = path.join(outDir, fileName)
  fs.writeFileSync(filePath, buf)
  return { fileName, filePath, buf, size: buf.length, sha256: sha256(buf), shell: pack.shell, files: list.length }
}