// 一键发布到 GitHub Releases（自动创建公开仓库 / Release，上传安装包和 latest.json）
//
// 用法（PowerShell）：
//   $env:GITHUB_TOKEN = "ghp_xxx"                 # 需要 repo 权限：classic PAT 勾 repo；fine-grained 勾 Contents 读写
//   $env:UPDATE_NOTES = "本次更新说明"             # 可选
//   node scripts/publish-github.mjs 你的用户名/仓库名
//   或：npm run publish:github -- 你的用户名/仓库名
//
// 更新通道（稳定版 / Beta 版）：
//   稳定版仓库：Abracadabra-sthd/aurora-music（源码仓库 Releases）
//   Beta 版仓库：Abracadabra-sthd/aurora-music-updates
//   脚本会按仓库名自动识别通道（…/aurora-music → stable，…/aurora-music-updates → beta），
//   也可以用 --stable / --beta 参数或 AURORA_RELEASE_CHANNEL=stable|beta 显式指定。
//   生成的 update-config.json 会同时写入 { "channel": "stable|beta", "feed": "..." }。
//   版本号强规则：源码仓库（stable）只接受正式版号 x.y.z，拒绝 -beta.N 等预发布版本号；
//                  Beta 仓库（beta）只接受 x.y.z-beta.N 版本号，拒绝正式版号。
//                  转正时把版本号去掉 -beta.N 后缀，重新打包后发布到源码仓库。
//
// 可选环境变量：
//   GITHUB_REPO=owner/repo      等价于命令行参数
//   GITHUB_TAG=v0.3.0           自定义 tag，默认 v<版本号>
//   AURORA_RELEASE_CHANNEL=beta 强制发布通道（stable / beta）
//   AURORA_APPLY_CONFIG=1       顺便把 update-config.json 写到本机已安装的软件目录（含 AuroraData）+ %APPDATA%\local-music-player\
//
// 流程：
//   1. 读取 package.json 版本号与 release/AuroraMusic-Setup-<版本号>.exe
//   2. 生成 release/latest.json（url 指向 GitHub Release 的安装包直链，带 size / sha256）
//   2.5 热补丁判定：只有主程序壳指纹与「上一个线上版本」一致（本次没改 electron/*.cjs）才生成并上传热补丁包
//       AuroraWeb-<版本号>.json、在 latest.json 写 web 字段；改过主程序则不上传热补丁，latest.json 也不写 web
//   3. 仓库不存在就自动创建（公开仓库）；Release 已存在就删掉同名旧资产再重新上传
//   4. 上传安装包和 latest.json
//   5. 输出固定的检查更新地址（以后所有版本都不变，走 api.github.com，国内比 github.com 稳定）：
//        https://api.github.com/repos/<owner>/<repo>/releases/latest
//
// 客户端配置（update-config.json）：
//   稳定版：{ "channel": "stable", "feed": "https://api.github.com/repos/Abracadabra-sthd/aurora-music/releases/latest" }
//   Beta 版：{ "channel": "beta", "feed": "https://api.github.com/repos/Abracadabra-sthd/aurora-music-updates/releases/latest" }
//   （feed 也支持简写 "github:<owner>/<repo>"；客户端内置了这两个通道，一般不需要手动配置）
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { buildWebPatch, computeShellHash } from './web-patch.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version
const releaseDir = path.join(root, 'release')
const exeName = `AuroraMusic-Setup-${version}.exe`
const exePath = path.join(releaseDir, exeName)
const tag = process.env.GITHUB_TAG || `v${version}`
// 更新说明如果已经以【vX.Y.Z】版本标题开头，去掉这行重复标题
// （客户端汇总说明时会统一加一次版本标题，避免更新弹窗里版本号显示两遍）
function stripLeadingVersionHeader(text, ver) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  while (lines.length && !lines[0].trim()) lines.shift()
  if (lines.length) {
    const m = lines[0].trim().match(/^[【\[]\s*v?(\d+(?:\.\d+)+(?:[-.+][0-9A-Za-z.-]+)?)\s*[】\]]$/)
    if (m && m[1] === ver) {
      lines.shift()
      while (lines.length && !lines[0].trim()) lines.shift()
    }
  }
  return lines.join('\n').trim()
}
const notes = stripLeadingVersionHeader(process.env.UPDATE_NOTES || '', version)

const cliArgs = process.argv.slice(2)
const repoArg = (cliArgs.find((a) => a && !a.startsWith('--')) || process.env.GITHUB_REPO || '').trim()
const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim()

if (!repoArg || !/^[\w.-]+\/[\w.-]+$/.test(repoArg)) {
  console.error('用法：node scripts/publish-github.mjs <owner>/<repo>（或设置环境变量 GITHUB_REPO）')
  process.exit(1)
}
if (!token) {
  console.error('缺少 GITHUB_TOKEN 环境变量。请在 GitHub → Settings → Developer settings → Personal access tokens 生成（需要 repo / Contents 读写权限）')
  process.exit(1)
}
if (!fs.existsSync(exePath)) {
  console.error(`找不到安装包：${exePath}\n请先运行 npm run dist:update`)
  process.exit(1)
}

const [owner, repoName] = repoArg.split('/')
const API = 'https://api.github.com'

// 更新通道：显式参数 / 环境变量优先；否则按仓库名识别（稳定版源码仓库 aurora-music / Beta 仓库 aurora-music-updates）
const channelArg = String(process.env.AURORA_RELEASE_CHANNEL || '').trim().toLowerCase()
const channel = channelArg === 'beta' || channelArg === 'stable'
  ? channelArg
  : cliArgs.includes('--beta')
    ? 'beta'
    : cliArgs.includes('--stable')
      ? 'stable'
      : /^aurora-music-updates$/i.test(repoName)
        ? 'beta'
        : /^aurora-music$/i.test(repoName)
          ? 'stable'
          : ''
console.log(`发布通道：${channel === 'beta' ? 'Beta 版' : channel === 'stable' ? '稳定版' : '未指定'}（${owner}/${repoName}）`)

// 版本号通道规则（语义化版本 SemVer）：
//   源码仓库（稳定版 / stable）只发布正式版号 x.y.z，例如 0.13.1、0.14.0；禁止把 -beta.1 这类预发布版本号发到源码仓库
//   Beta 仓库（beta）只发布 Beta 预发布版本号 x.y.z-beta.N，例如 0.14.0-beta.1；转正时去掉 -beta.N 后缀，重新打包发布到源码仓库
const versionMatch = String(version || '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/)
if (!versionMatch) {
  console.error(`package.json 版本号不符合语义化版本格式（应为 x.y.z 或 x.y.z-beta.N）：${version}`)
  process.exit(1)
}
const prereleaseTag = versionMatch[4] || ''
if (channel === 'stable') {
  if (prereleaseTag) {
    console.error(`源码仓库（${repoArg}）只发布正式版，当前版本号 ${version} 带有预发布后缀 -${prereleaseTag}，已拒绝发布。请把版本号改为正式版号 ${versionMatch[1]}.${versionMatch[2]}.${versionMatch[3]} 后重新打包发布。`)
    process.exit(1)
  }
} else if (channel === 'beta') {
  if (!prereleaseTag) {
    console.error(`Beta 仓库（${repoArg}）只发布 Beta 预发布版本号，当前版本号 ${version} 是正式版号，已拒绝发布。请使用 x.y.z-beta.N 版本号（例如 ${versionMatch[1]}.${versionMatch[2]}.${versionMatch[3]}-beta.1）或提升版本号后再发布。`)
    process.exit(1)
  }
  if (!/^beta\.\d+$/i.test(prereleaseTag)) {
    console.error(`Beta 仓库（${repoArg}）的预发布后缀必须为 -beta.N（例如 0.14.0-beta.1），当前版本号为 ${version}，已拒绝发布。`)
    process.exit(1)
  }
}

// ---------- 1. 生成本地 latest.json ----------
const buf = fs.readFileSync(exePath)
const sha256 = crypto.createHash('sha256').update(buf).digest('hex')
const fingerprint = sha256.slice(0, 12)
const assetUrl = `https://github.com/${owner}/${repoName}/releases/download/${tag}/${exeName}`

// 热补丁可用性判定（只对「支持热补丁」的版本生成并上传 AuroraWeb-<版本号>.json）：
// 只有新版本主程序壳指纹（electron/*.cjs 的 sha256）与「上一个线上版本」的壳指纹完全一致时，旧壳才能直接运行新前端，
// 才支持热补丁；改过主进程 / 预加载脚本的版本无法靠换前端升级 → 不上传热补丁，latest.json 也不写 web 字段。
const newShell = computeShellHash(root)
let hotSupported = false
let hotReason = ''
try {
  // 找到「上一个线上版本」：优先 releases/latest；如果本次要发布的 tag 就是 latest（重复发布同一版本），取它之前发布的那一个
  const latestRel = await api('GET', `/repos/${owner}/${repoName}/releases/latest`).catch(() => null)
  let prevRel = null
  if (latestRel && String(latestRel.tag_name || '') !== tag) {
    prevRel = latestRel
  } else {
    const list = await api('GET', `/repos/${owner}/${repoName}/releases?per_page=100`)
    if (Array.isArray(list)) {
      const sorted = list
        .filter((r) => r && !r.draft && !r.prerelease && String(r.tag_name || '') !== tag)
        .sort((a, b) => String(b.published_at || b.created_at || '').localeCompare(String(a.published_at || a.created_at || '')))
      prevRel = sorted[0] || null
    }
  }
  if (!prevRel) {
    hotReason = '没有上一个线上版本可比对（首次发布，无需热补丁）'
  } else {
    let prevShell = ''
    const a = (prevRel.assets || []).find((x) => x && x.name === 'latest.json')
    if (a) {
      // github.com 直链偶尔超时/被重置：先走 browser_download_url，失败再走 api.github.com 资产接口（Accept: application/octet-stream），各重试两轮
      const sources = []
      if (a.browser_download_url) sources.push({ url: a.browser_download_url, headers: {} })
      if (a.url) sources.push({ url: a.url, headers: { Authorization: `Bearer ${token}`, Accept: 'application/octet-stream' } })
      for (let round = 0; round < 2 && !prevShell; round++) {
        for (const s of sources) {
          try {
            const res = await fetch(s.url, { cache: 'no-store', headers: { 'User-Agent': 'aurora-music-release-script', ...s.headers } })
            if (res.ok) {
              const j = await res.json()
              if (j && typeof j === 'object' && j.shell) {
                prevShell = String(j.shell)
                break
              }
            }
          } catch {}
        }
        if (!prevShell && round === 0) await new Promise((r) => setTimeout(r, 800))
      }
    }
    if (!prevShell) {
      hotReason = `读取上一个线上版本（${prevRel.tag_name}）的壳指纹失败，按不支持热补丁处理`
    } else if (prevShell === newShell) {
      hotSupported = true
      hotReason = `主程序壳指纹未变（与 ${prevRel.tag_name} 一致），支持热补丁`
    } else {
      hotReason = `主程序壳指纹已变化（${prevRel.tag_name} ${prevShell.slice(0, 12)} → 本版 ${newShell.slice(0, 12)}），不支持热补丁`
    }
  }
} catch (e) {
  hotReason = '检查上一个线上版本失败（' + (e && e.message ? e.message : e) + '），按不支持热补丁处理'
}
console.log('热补丁判定：' + hotReason)
let web = null
if (hotSupported) {
  web = buildWebPatch(root, version)
  console.log(`热补丁包：${web.fileName}（${web.size} 字节，${web.files} 个文件，壳指纹 ${web.shell.slice(0, 12)}）`)
} else {
  // 不支持热补丁：不上传；本地如果残留同版本热补丁文件也删掉，避免之后误传
  try {
    fs.rmSync(path.join(releaseDir, `AuroraWeb-${version}.json`), { force: true })
  } catch {}
  console.log('本次不支持热补丁：不上传热补丁包（只上传安装包和 latest.json）')
}
const webUrl = web ? `https://github.com/${owner}/${repoName}/releases/download/${tag}/${web.fileName}` : ''

// 按 SemVer 比较版本：主.次.修订逐段比较；同主版本下 正式版 > 预发布版（如 0.14.0 > 0.14.0-beta.2 > 0.14.0-beta.1 > 0.13.9）
function parseSemver(v) {
  const m = String(v || '0').trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/)
  if (!m) return null
  return { nums: [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0], pre: m[4] ? m[4].split('.') : [] }
}
function cmpVer(a, b) {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (pa && pb) {
    for (let i = 0; i < 3; i++) {
      if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1
    }
    if (!pa.pre.length && !pb.pre.length) return 0
    if (!pa.pre.length) return 1
    if (!pb.pre.length) return -1
    const n = Math.max(pa.pre.length, pb.pre.length)
    for (let i = 0; i < n; i++) {
      const x = pa.pre[i]
      const y = pb.pre[i]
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
  const va = String(a || '0').replace(/^v/i, '').split(/[.\-+_]/).map((x) => parseInt(x, 10) || 0)
  const vb = String(b || '0').replace(/^v/i, '').split(/[.\-+_]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const x = va[i] || 0
    const y = vb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}
let history = [{ version, notes }]
try {
  const existing = await api('GET', `/repos/${owner}/${repoName}/releases?per_page=100`)
  if (Array.isArray(existing)) {
    const map = new Map()
    for (const r of existing) {
      if (!r || r.draft) continue
      const v = String(r.tag_name || '').replace(/^v/i, '').trim()
      if (v) map.set(v, { version: v, notes: String(r.body || '').trim() })
    }
    const prev = map.get(version)
    map.set(version, { version, notes: notes || (prev && prev.notes) || '' })
    history = [...map.values()].sort((a, b) => cmpVer(b.version, a.version)).slice(0, 60)
  }
} catch (e) {
  console.warn('读取历史 Release 说明失败（latest.json 仅包含当前版本说明）：' + (e && e.message ? e.message : e))
}

const manifest = {
  version,
  notes,
  history,
  url: assetUrl,
  size: buf.length,
  sha256,
  fingerprint,
  // 主程序壳指纹（electron/*.cjs 的 sha256），供下一次发布判断是否与上一版一致、能否提供热补丁
  shell: newShell,
  ...(channel ? { channel } : {}),
  // 热补丁：仅「支持热补丁」的版本才有 web 字段（壳指纹与上一版一致时才会生成并上传补丁包）
  ...(web
    ? {
        web: {
          url: webUrl,
          name: web.fileName,
          size: web.size,
          sha256: web.sha256,
        },
      }
    : {}),
  publishedAt: new Date().toISOString(),
}
const manifestPath = path.join(releaseDir, 'latest.json')
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log('已生成更新清单：' + manifestPath)
console.log(JSON.stringify(manifest, null, 2))

// ---------- 2. GitHub API 封装 ----------
async function api(method, p, body) {
  const res = await fetch(API + p, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'aurora-music-release-script',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return null
  const text = await res.text()
  let j = null
  try {
    j = text ? JSON.parse(text) : null
  } catch {}
  if (!res.ok) {
    const msg = (j && j.message) || text || `HTTP ${res.status}`
    const err = new Error(`${method} ${p} 失败（HTTP ${res.status}）：${msg}`)
    err.status = res.status
    throw err
  }
  return j
}

// ---------- 3. 确认仓库（不存在则创建公开仓库） ----------
let repo = null
try {
  repo = await api('GET', `/repos/${owner}/${repoName}`)
} catch (e) {
  if (e.status !== 404) throw e
  const me = await api('GET', '/user')
  if (String(me.login).toLowerCase() !== owner.toLowerCase()) {
    throw new Error(`仓库 ${repoArg} 不存在。请先在 GitHub 上新建一个公开仓库（Public），再运行本脚本`)
  }
  repo = await api('POST', '/user/repos', {
    name: repoName,
    private: false,
    description: 'Aurora Music 更新源（安装包 + latest.json）',
    has_issues: false,
    has_wiki: false,
    auto_init: false,
  })
  console.log(`已创建公开仓库：${repo.html_url}`)
}
if (repo.private) {
  throw new Error(`仓库 ${repoArg} 是私有的，客户端匿名下载不了。请到 GitHub 仓库 Settings 改成 Public，再重新运行`)
}
console.log(`仓库：${repo.html_url}`)

// ---------- 3.5 空仓库没有提交时 GitHub 不允许创建 Release（422），先放一个 README.md 完成初始提交 ----------
let branches = []
try {
  branches = await api('GET', `/repos/${owner}/${repoName}/branches`)
} catch {}
if (!branches || branches.length === 0) {
  console.log('仓库还是空的（没有提交），先创建初始提交 README.md ...')
  await api('PUT', `/repos/${owner}/${repoName}/contents/README.md`, {
    message: '初始化更新源仓库',
    content: Buffer.from(
      '# Aurora Music 更新源\n\n此仓库只用来存放 Aurora Music 桌面版的安装包和 latest.json（GitHub Releases 自动更新源）。\n\n检查更新地址：`https://api.github.com/repos/' +
        owner +
        '/' +
        repoName +
        '/releases/latest`\n'
    ).toString('base64'),
  })
  console.log('已创建初始提交，默认分支：' + (repo.default_branch || 'main'))
}

// ---------- 4. 创建 / 更新 Release ----------
let rel = null
try {
  rel = await api('GET', `/repos/${owner}/${repoName}/releases/tags/${encodeURIComponent(tag)}`)
} catch (e) {
  if (e.status !== 404) throw e
}
if (!rel) {
  rel = await api('POST', `/repos/${owner}/${repoName}/releases`, {
    tag_name: tag,
    name: `Aurora Music ${tag}`,
    body: notes || `Aurora Music ${version}`,
    draft: false,
    prerelease: false,
    make_latest: 'true',
  })
  console.log(`已创建 Release：${rel.html_url}`)
} else {
  console.log(`Release 已存在：${rel.html_url}`)
  for (const a of rel.assets || []) {
    // 同版本重发时：清掉旧安装包、旧 latest.json、以及旧的热补丁资产（不管这次是否支持热补丁）
    if (a.name === exeName || a.name === 'latest.json' || /^AuroraWeb-.*\.json$/i.test(a.name || '')) {
      await api('DELETE', `/repos/${owner}/${repoName}/releases/assets/${a.id}`)
      console.log('已删除旧资产：' + a.name)
    }
  }
  try {
    await api('PATCH', `/repos/${owner}/${repoName}/releases/${rel.id}`, {
      body: notes || rel.body || '',
      make_latest: 'true',
    })
  } catch (e) {
    console.warn('更新 Release 说明失败（不影响上传）：' + e.message)
  }
}

// ---------- 5. 上传资产（curl 流式上传，避免 600MB 读进内存） ----------
const uploadUrl = `https://uploads.github.com/repos/${owner}/${repoName}/releases/${rel.id}/assets`

function uploadWithCurl(file, name) {
  const curlCmd = process.platform === 'win32' ? 'curl.exe' : 'curl'
  const args = [
    '-sS',
    '--http1.1',
    '--fail-with-body',
    '--retry',
    '3',
    '--retry-delay',
    '5',
    '--retry-all-errors',
    '-X',
    'POST',
    '-T',
    file,
    '-H',
    `Authorization: Bearer ${token}`,
    '-H',
    'Accept: application/vnd.github+json',
    '-H',
    'X-GitHub-Api-Version: 2022-11-28',
    '-H',
    'Content-Type: application/octet-stream',
    `${uploadUrl}?name=${encodeURIComponent(name)}`,
  ]
  const r = spawnSync(curlCmd, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (r.error) return { error: r.error }
  if (r.status !== 0) return { error: new Error(`${curlCmd} 退出码 ${r.status}：${String(r.stderr || r.stdout || '').slice(0, 500)}`) }
  let j = null
  try {
    j = JSON.parse(String(r.stdout || '').trim())
  } catch {}
  if (!j || !j.id) return { error: new Error('上传返回异常：' + String(r.stdout || '').slice(0, 300)) }
  return { asset: j }
}

// 兜底：用 Node 的 https 模块流式上传（带准确的 Content-Length，GitHub 要求）
async function uploadWithFetch(file, name) {
  const https = (await import('node:https')).default
  const size = fs.statSync(file).size
  return new Promise((resolve, reject) => {
    const url = `${uploadUrl}?name=${encodeURIComponent(name)}`
    const req = https.request(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/octet-stream',
          'Content-Length': size,
          'User-Agent': 'aurora-music-release-script',
        },
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body))
            } catch {
              reject(new Error('上传返回异常：' + body.slice(0, 300)))
            }
          } else {
            reject(new Error(`上传 ${name} 失败（HTTP ${res.statusCode}）：${body.slice(0, 300)}`))
          }
        })
      }
    )
    req.on('error', reject)
    const rs = fs.createReadStream(file)
    rs.on('error', (e) => {
      req.destroy()
      reject(e)
    })
    rs.pipe(req)
  })
}

async function uploadAsset(file, name, size) {
  const sizeText = size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${(size / 1024).toFixed(0)} KB`
  console.log(`正在上传 ${name}（${sizeText}）...`)
  const t0 = Date.now()
  let asset = null
  const r = uploadWithCurl(file, name)
  if (r.asset) {
    asset = r.asset
  } else {
    console.warn('curl 上传失败，改用 Node https 流式上传：' + (r.error && r.error.message ? r.error.message : r.error))
    asset = await uploadWithFetch(file, name)
  }
  console.log(`✓ 已上传 ${asset.name}（${asset.size} 字节，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s）`)
  return asset
}

await uploadAsset(exePath, exeName, buf.length)
if (web) await uploadAsset(web.filePath, web.fileName, web.size)
await uploadAsset(manifestPath, 'latest.json', fs.statSync(manifestPath).size)

// ---------- 6. 核对上传结果并输出客户端配置 ----------
const finalRel = await api('GET', `/repos/${owner}/${repoName}/releases/${rel.id}`)
const expectAssets = [exeName, 'latest.json', ...(web ? [web.fileName] : [])]
for (const n of expectAssets) {
  const a = (finalRel.assets || []).find((x) => x.name === n)
  if (!a) throw new Error('上传完成后在 Release 里找不到资产：' + n)
  console.log(`  ${a.name}  ${a.size} 字节  ${a.browser_download_url}`)
}

const feedUrl = `https://api.github.com/repos/${owner}/${repoName}/releases/latest`
const config = channel ? { channel, feed: feedUrl } : { feed: feedUrl }
const cfgFile = path.join(releaseDir, 'update-config.json')
fs.writeFileSync(cfgFile, JSON.stringify(config, null, 2) + '\n', 'utf8')

console.log('\n===== 发布完成 =====')
console.log('Release 页面：' + finalRel.html_url)
console.log(`更新通道：${channel === 'beta' ? 'Beta 版' : channel === 'stable' ? '稳定版' : '未指定'}`)
console.log('检查更新地址（feed，以后所有版本固定不变，走 api.github.com 国内更稳）：')
console.log('  ' + feedUrl)
console.log('（浏览器能打开 github.com 的网络环境下，也可用：https://github.com/' + owner + '/' + repoName + '/releases/latest/download/latest.json）')
console.log('已生成 update-config.json：' + cfgFile)
console.log(JSON.stringify(config, null, 2))

// 可选：直接写到本机已安装软件的两个配置位置
if (process.env.AURORA_APPLY_CONFIG === '1') {
  const targets = [
    path.join(process.env.APPDATA || '', 'local-music-player', 'update-config.json'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'local-music-player', 'update-config.json'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'local-music-player', 'AuroraData', 'update-config.json'),
  ]
  for (const t of targets) {
    try {
      const dir = path.dirname(t)
      if (dir && fs.existsSync(dir)) {
        fs.writeFileSync(t, JSON.stringify(config, null, 2) + '\n', 'utf8')
        console.log('已写入本机配置：' + t)
      }
    } catch (e) {
      console.warn('写入本机配置失败：' + t + '：' + (e && e.message ? e.message : e))
    }
  }
}
console.log('\n下一步：把上面的 update-config.json 复制到软件安装目录（或直接设置 AURORA_APPLY_CONFIG=1 重新运行本脚本），重启软件后就会自动检查 GitHub 上的新版本。')