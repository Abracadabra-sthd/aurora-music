// 网易云音乐客户端（weapi 协议直连 music.163.com）
// 说明：仅按用户自身账号权益访问（匿名仅标准 128k 免费曲目；登录后按会员权益取高音质），
// 不包含任何绕过付费 / 版权限制的功能。凭证（MUSIC_U）只保存在本机 AuroraData/settings.json。
const crypto = require('node:crypto')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const PRESET_KEY = '0CoJUm6Qyw8W8jud'
const IV = Buffer.from('0102030405060708')
const RSA_E = 0x10001n
const RSA_N = BigInt(
  '0x' +
    'e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7'
)
const BASE62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const TIMEOUT = 12000

// AES-128-CBC（PKCS7 填充），返回 base64
function aesEncrypt(text, key) {
  const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(key, 'utf8'), IV)
  return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]).toString('base64')
}

// 裸 RSA（无填充）：把 16 位随机串倒序当大端整数，做 m^e mod n，输出 256 位十六进制
function rsaEncrypt(secret) {
  const buf = Buffer.from(secret.split('').reverse().join(''), 'utf8')
  let m = 0n
  for (const b of buf) m = (m << 8n) | BigInt(b)
  let c = 1n
  let e = RSA_E
  let base = m % RSA_N
  while (e > 0n) {
    if (e & 1n) c = (c * base) % RSA_N
    base = (base * base) % RSA_N
    e >>= 1n
  }
  return c.toString(16).padStart(256, '0').toUpperCase()
}

function weapiBody(payloadObj) {
  let secret = ''
  for (let i = 0; i < 16; i++) secret += BASE62[crypto.randomInt(BASE62.length)]
  const first = aesEncrypt(JSON.stringify(payloadObj), PRESET_KEY)
  const second = aesEncrypt(first, secret)
  return `params=${encodeURIComponent(second)}&encSecKey=${rsaEncrypt(secret)}`
}

// 发起 weapi POST：返回 { json, setCookies }
async function weapiPost(pathname, payloadObj, extraCookie = '') {
  const body = weapiBody(payloadObj)
  const cookie = ['os=pc; appver=2.10.13; NMTID=00O', extraCookie].filter(Boolean).join('; ')
  const res = await fetch('https://music.163.com' + pathname, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': UA,
      Cookie: cookie,
      Referer: 'https://music.163.com/',
      Origin: 'https://music.163.com',
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`网易云接口返回异常（HTTP ${res.status}）`)
  }
  return { json, setCookies }
}

function cookieOf(musicU) {
  return musicU ? `MUSIC_U=${musicU}` : ''
}

function upgradeCover(u) {
  if (!u) return ''
  let s = String(u).replace(/^http:/, 'https:')
  if (!s.includes('?param=')) s += (s.includes('?') ? '&' : '?') + 'param=300y300'
  return s
}

function mapSong(s) {
  if (!s || s.id == null) return null
  const artists = (s.ar || s.artists || [])
    .map((a) => (a && a.name) || '')
    .filter(Boolean)
    .join(' / ')
  const al = s.al || s.album || {}
  return {
    id: s.id,
    name: s.name || '',
    artist: artists,
    album: al.name || '',
    cover: upgradeCover(al.picUrl || al.pic_url || ''),
    duration: Math.round((Number(s.dt || s.duration) || 0) / 1000),
  }
}

// 搜索歌曲（匿名可用）
async function search(keyword, limit = 30, musicU = '') {
  const kw = String(keyword || '').trim()
  if (!kw) return []
  const { json } = await weapiPost(
    '/weapi/search/get',
    { s: kw, type: 1, offset: 0, limit: Math.max(1, Math.min(50, Number(limit) || 30)), total: true },
    cookieOf(musicU)
  )
  const code = json && json.code
  if (code !== 200) throw new Error(`网易云搜索失败（code ${code == null ? '无' : code}）`)
  const list = ((json.result && json.result.songs) || []).map(mapSong).filter(Boolean)
  // 搜索接口的专辑对象常常缺少封面，批量补一次歌曲详情
  const missing = list.filter((s) => !s.cover).map((s) => s.id)
  if (missing.length) {
    try {
      const { json: detail } = await weapiPost(
        '/weapi/v3/song/detail',
        { c: JSON.stringify(missing.map((id) => ({ id }))), ids: JSON.stringify(missing) },
        cookieOf(musicU)
      )
      const map = new Map()
      for (const d of (detail && detail.songs) || []) {
        const cover = upgradeCover(d && d.al && d.al.picUrl)
        if (d && d.id != null && cover) map.set(d.id, cover)
      }
      for (const s of list) if (!s.cover && map.has(s.id)) s.cover = map.get(s.id)
    } catch {}
  }
  return list
}

// 热歌榜（歌单 3778678），取前 60 首
async function hot(musicU = '') {
  const { json } = await weapiPost('/weapi/v3/playlist/detail', { id: 3778678, n: 1000, s: 8 }, cookieOf(musicU))
  const tracks = (json && json.playlist && json.playlist.tracks) || []
  return tracks.map(mapSong).filter(Boolean).slice(0, 60)
}

// 取播放直链：未登录只请求 standard；已登录按官方档位从高到低排列（jymaster 超清母带 / sky 沉浸环绕声 / jyeffect 高清臻音 /
// hires Hi-Res / lossless 无损 / exhigh 极高 / higher 较高 / standard 标准），从所选档位开始逐档降级，由服务端按账号权益下发或降级
const NETEASE_LEVELS = ['jymaster', 'sky', 'jyeffect', 'hires', 'lossless', 'exhigh', 'higher', 'standard']
async function songUrl(id, musicU = '', quality = 'lossless') {
  const loggedIn = !!musicU
  const order = NETEASE_LEVELS
  const start = Math.max(0, order.indexOf(String(quality || '')))
  const levels = loggedIn ? order.slice(start) : ['standard']
  let lastMsg = ''
  for (const level of levels) {
    const { json } = await weapiPost(
      '/weapi/song/enhance/player/url/v1',
      { ids: `[${id}]`, level, encodeType: 'flac', csrf_token: '' },
      cookieOf(musicU)
    )
    const code = json && json.code
    if (code === 301 || code === 302) {
      return { ok: false, needLogin: true, message: '网易云登录已过期，请重新登录' }
    }
    if (code !== 200) {
      lastMsg = `网易云取流失败（code ${code == null ? '无' : code}）`
      continue
    }
    const first = (json.data || [])[0]
    if (!first) continue
    if (first.url) {
      return {
        ok: true,
        url: first.url,
        br: Math.round((Number(first.br) || 0) / 1000),
        level: first.level || level,
        type: first.type || 'mp3',
      }
    }
    if (first.code === 404) return { ok: false, message: '该歌曲暂无版权音频（可能需要 VIP 或已下架）' }
    if (first.code === 402) return { ok: false, message: '该内容需要付费' }
    if (first.code === 600) return { ok: false, message: '该歌曲需要 VIP 权益，请登录网易云会员账号' }
  }
  return {
    ok: false,
    message:
      lastMsg ||
      (loggedIn
        ? '该歌曲没有可播放的音频（可能需要 VIP 权益）'
        : '该歌曲无法匿名播放（可能需要 VIP 权益），请先登录网易云账号'),
  }
}

// 歌词：优先取带时间轴的 LRC
async function lyric(id, musicU = '') {
  const { json } = await weapiPost('/weapi/song/lyric', { id: Number(id), lv: -1, kv: -1, tv: -1 }, cookieOf(musicU))
  const lrc = (json && json.lrc && json.lrc.lyric) || ''
  return { ok: true, lyric: String(lrc) }
}

// 生成扫码登录二维码 unikey
async function qrCreate() {
  const { json } = await weapiPost('/weapi/login/qrcode/unikey', { type: 1, csrf_token: '' })
  if (!json || json.code !== 200 || !json.unikey) {
    throw new Error(`生成网易云二维码失败（code ${json && json.code}）`)
  }
  return { unikey: json.unikey, url: `https://music.163.com/login?codekey=${json.unikey}` }
}

// 轮询扫码状态：800 过期 / 801 等待扫码 / 802 已扫码待确认 / 803 登录成功
async function qrCheck(unikey) {
  const { json, setCookies } = await weapiPost('/weapi/login/qrcode/client/login', {
    key: unikey,
    type: 1,
    csrf_token: '',
  })
  const code = json && json.code
  const out = { ok: true, code, message: (json && json.message) || '' }
  if (code === 803) {
    let token = ''
    for (const c of setCookies || []) {
      const m = /(?:^|[;\s])MUSIC_U=([^;]+)/.exec(c)
      if (m) token = m[1]
    }
    if (!token) token = (json && (json.cookie || json.token)) || ''
    if (!token) return { ok: false, code, message: '登录成功但未拿到登录凭证，请重试' }
    let nick = ''
    try {
      const { json: me } = await weapiPost('/weapi/w/nuser/account/get', { csrf_token: '' }, cookieOf(token))
      nick = (me && me.profile && me.profile.nickname) || ''
    } catch {}
    out.cookie = token
    out.nick = nick || '网易云用户'
  }
  return out
}

module.exports = { search, hot, songUrl, lyric, qrCreate, qrCheck }