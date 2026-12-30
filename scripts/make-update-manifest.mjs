// 生成软件更新清单 release/latest.json（包含安装包大小与 sha256，供客户端校验完整性）
// 用法：
//   node scripts/make-update-manifest.mjs
//   node scripts/make-update-manifest.mjs https://example.com/aurora        （生成带绝对地址的 url）
//   set UPDATE_NOTES=修复了xxx 后再运行（写入更新说明）
//
// 命名规则（重要）：
//   electron-builder 产出 AuroraMusic-Setup-<版本号>.exe，本脚本【不改名】，保持统一命名：
//     AuroraMusic-Setup-0.1.0.exe
//   完整性校验依赖：
//     - 更新清单 latest.json 里的 size + sha256 全量比对
//     - 没有 sha256 时，退化用安装包 exe 版本资源（ProductVersion）与目标版本比对
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { buildWebPatch } from './web-patch.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version
const releaseDir = path.join(root, 'release')
const plainName = `AuroraMusic-Setup-${version}.exe`
const plainPath = path.join(releaseDir, plainName)

// 兼容旧产物：如果该版本只剩带指纹的文件（AuroraMusic-Setup-<版本号>-<指纹>.exe），自动改回统一的纯版本号命名
if (!fs.existsSync(plainPath)) {
  let candidates = []
  try {
    candidates = fs
      .readdirSync(releaseDir)
      .filter((n) => new RegExp(`^AuroraMusic-Setup-${version.replace(/\./g, '\\.')}-[0-9a-fA-F]{8,64}\\.exe$`, 'i').test(n))
  } catch {}
  if (candidates.length) {
    const from = path.join(releaseDir, candidates[0])
    fs.renameSync(from, plainPath)
    const fromMap = from + '.blockmap'
    const toMap = plainPath + '.blockmap'
    if (fs.existsSync(fromMap)) {
      fs.rmSync(toMap, { force: true })
      fs.renameSync(fromMap, toMap)
    }
    console.log(`已把旧命名文件改回统一命名：${candidates[0]} -> ${plainName}`)
  }
}

if (!fs.existsSync(plainPath)) {
  console.error(`找不到安装包：${plainPath}\n请先运行 npm run dist:update 或 npm run dist:setup`)
  process.exit(1)
}

const buf = fs.readFileSync(plainPath)
const sha256 = crypto.createHash('sha256').update(buf).digest('hex')
const fingerprint = sha256.slice(0, 12)

const base = String(process.argv[2] || process.env.UPDATE_BASE_URL || '').replace(/\/+$/, '')
const notes = process.env.UPDATE_NOTES || ''

// 热补丁：dist 打成 AuroraWeb-<版本号>.json（只含前端资源），同时算出主程序壳指纹 shell
const web = buildWebPatch(root, version)

const manifest = {
  version,
  notes,
  // 不带前缀时写成相对文件名：latest.json 和安装包放在同一个目录即可（网盘目录、共享文件夹、网站目录都行）
  url: base ? `${base}/${plainName}` : plainName,
  size: buf.length,
  sha256,
  fingerprint,
  // 热补丁信息：shell 与客户端自己的壳指纹一致时，客户端可直接下载 web.url 热更新（不用装完整安装包）
  shell: web.shell,
  web: {
    url: base ? `${base}/${web.fileName}` : web.fileName,
    name: web.fileName,
    size: web.size,
    sha256: web.sha256,
  },
  publishedAt: new Date().toISOString(),
}

const outFile = path.join(releaseDir, 'latest.json')
fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log('已生成更新清单：' + outFile)
console.log(`已生成热补丁包：${web.filePath}（${web.size} 字节，${web.files} 个文件，壳指纹 ${web.shell.slice(0, 12)}）`)
console.log(JSON.stringify(manifest, null, 2))