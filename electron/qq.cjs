// QQ 音乐客户端（musicu 协议直连 u.y.qq.com / c.y.qq.com）
// 说明：搜索、榜单、歌词匿名可用；播放链接需要用户自己的 QQ 音乐登录凭证（uin + qm_keyst），
// 按账号自身权益取流，不包含任何绕过付费 / 版权限制的功能。凭证只保存在本机 AuroraData/settings.json。
const crypto = require('node:crypto')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const TIMEOUT = 12000
const P1 = [23, 14, 6, 36, 16, 40, 7, 19]
const P2 = [16, 1, 32, 12, 19, 27, 8, 5]
const SV = [89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179]

// musicu.fcg 的 zzc 签名（SHA1 + 固定下标挑选 + 异或 + base64）
function zzcSign(text) {
  const hash = crypto.createHash('sha1').update(text).digest('hex').toUpperCase()
  const pick = (idx) => idx.map((i) => hash[i] || '').join('')
  const part3 = []
  for (let i = 0; i < 20; i++) {
    part3.push(SV[i] ^ parseInt(hash.slice(i * 2, i * 2 + 2), 16))
  }
  const b64 = Buffer.from(part3)
    .toString('base64')
    .replace(/[/\\+=]/g, '')
  return (`zzc${pick(P1)}${b64}${pick(P2)}`).toLowerCase()
}

// 稳定的客户端 guid（10 位数字），跨重启复用，避免会话设备频繁变化触发风控
let cachedGuid = ''
function guid() {
  if (!cachedGuid) {
    cachedGuid = '1' + Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('')
  }
  return cachedGuid
}

async function musicu(payload, cookie = '') {
  const body = JSON.stringify(payload)
  const sign = zzcSign(body)
  const headers = { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/', 'User-Agent': UA }
  if (cookie) headers.Cookie = cookie
  const res = await fetch(`https://u.y.qq.com/cgi-bin/musics.fcg?_=${Date.now()}&sign=${sign}`, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`QQ 音乐接口返回异常（HTTP ${res.status}）`)
  }
}

function coverOf(albumMid) {
  return albumMid ? `https://y.qq.com/music/photo_new/T002R300x300M000${albumMid}.jpg` : ''
}

// 歌曲角标（与 QQ 音乐桌面端歌单列表一致）：
//   VIP      = 需要会员/付费才能完整播放（pay.pay_play === 1）
//   臻品母带 = 该曲目存在 AI00 母带音源（file.size_new[0] > 0）
function songTags(s) {
  const pay = (s && s.pay) || {}
  const f = (s && s.file) || {}
  const sn = Array.isArray(f.size_new) ? f.size_new : []
  const out = []
  if (Number(pay.pay_play) === 1) out.push('VIP')
  if (Number(sn[0]) > 0) out.push('臻品母带')
  return out
}

function mapSong(s) {
  if (!s) return null
  const mid = s.mid || s.songmid || ''
  if (!mid) return null
  const f = s.file || {}
  const album = s.album || {}
  const albumMid = album.mid || s.albummid || ''
  return {
    mid,
    name: s.name || s.songname || '',
    artist: (s.singer || [])
      .map((a) => (a && a.name) || '')
      .filter(Boolean)
      .join(' / '),
    album: album.name || s.albumname || '',
    albumMid,
    mediaMid: f.media_mid || s.media_mid || s.strMediaMid || '',
    duration: Number(s.interval) || 0,
    cover: coverOf(albumMid),
    tags: songTags(s),
  }
}

// 搜索（匿名可用）：music.search.SearchCgiService / DoSearchForQQMusicDesktop
async function search(keyword, limit = 30, page = 1) {
  const kw = String(keyword || '').trim()
  if (!kw) return []
  const resp = await musicu({
    comm: { ct: 19, cv: 1859, uin: '0' },
    req_1: {
      module: 'music.search.SearchCgiService',
      method: 'DoSearchForQQMusicDesktop',
      param: {
        search_type: 0,
        query: kw,
        page_num: Math.max(1, Number(page) || 1),
        num_per_page: Math.max(1, Math.min(50, Number(limit) || 30)),
      },
    },
  })
  const code = resp && resp.req_1 && resp.req_1.code
  if (code !== 0) throw new Error(`QQ 音乐搜索失败（code ${code == null ? '无' : code}）`)
  const list = (resp.req_1.data && resp.req_1.data.body && resp.req_1.data.body.song && resp.req_1.data.body.song.list) || []
  return list.map(mapSong).filter(Boolean)
}

// 热歌榜（topid=26），取前 60 首（匿名可用）
async function hot() {
  const url =
    'https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=26&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&page=detail&type=top&song_begin=0&song_num=60'
  const res = await fetch(url, {
    headers: { Referer: 'https://y.qq.com/', 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`QQ 音乐榜单返回异常（HTTP ${res.status}）`)
  }
  const list = (json && json.songlist) || []
  return list
    .map((x) => mapSong(x && x.data ? x.data : x))
    .filter(Boolean)
    .slice(0, 60)
}

function credentialCookie(uin, keyst) {
  return `uin=${uin}; qqmusic_uin=${uin}; qm_keyst=${keyst}; qqmusic_key=${keyst}`
}

const EXPIRED_CODES = new Set([1000, 104009, 104400, 104401])

// ===== 首页个性化推荐（登录后）与歌单详情 =====
const HOME_COMM = { ct: 20, cv: 1859 }

function httpsUrl(u) {
  return String(u || '').trim().replace(/^http:\/\//i, 'https://')
}

function countText(n) {
  const v = Number(n) || 0
  if (v >= 100000000) return (v / 100000000).toFixed(1).replace(/\.0$/, '') + '亿'
  if (v >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, '') + '万'
  return v > 0 ? String(v) : ''
}

function authComm(uin, keyst) {
  return { ...HOME_COMM, uin, authst: keyst, qqmusic_key: keyst }
}

// 区块标题：优先 title_content，其次把 title_template 里的 {String} 占位替换掉
function homeShelfTitle(sh) {
  const content = typeof sh.title_content === 'string' ? sh.title_content.trim() : ''
  if (content) return content
  const tpl = typeof sh.title_template === 'string' ? sh.title_template.trim() : ''
  if (tpl) return tpl.replace(/\{[Ss]tring\}/g, content)
  return ''
}

function shortTag(tag) {
  const s = String(tag || '').trim()
  if (!s || s.length > 12) return ''
  // 引号开头的是「推荐理由」短语，不是榜单/音质角标，不显示成徽章
  if (/^["“”'‘「『]/.test(s)) return ''
  return s
}

function mapHomeCard(c) {
  const misc = c.miscellany || {}
  const tag = Array.isArray(c.tags) && c.tags[0] && c.tags[0].Tag ? shortTag(c.tags[0].Tag) : ''
  return {
    type: Number(c.type) || 0,
    id: String(c.id == null ? '' : c.id),
    jumptype: Number(c.jumptype) || 0,
    dirid: misc.dirid ? String(misc.dirid) : '',
    title: c.title || '',
    subtitle: c.subtitle || '',
    cover: httpsUrl(c.cover || ''),
    cnt: Number(c.cnt) || 0,
    cntText: misc.cnt_content || countText(c.cnt),
    rcmd: misc.rcmd_reason || misc.rcmdcontent || '',
    tag,
  }
}

// 批量取歌曲详情：推荐流里的歌曲卡只有数字 songid，需经 CgiGetTrackInfo 换成完整曲目（mid / 歌手 / 专辑 / media_mid）
async function fetchTrackChunk(chunk, comm, cookie) {
  const resp = await musicu(
    {
      comm,
      req_0: {
        module: 'music.trackInfo.UniformRuleCtrl',
        method: 'CgiGetTrackInfo',
        param: { ctx: 0, client: 1, types: chunk.map(() => 0), modify_stamp: chunk.map(() => 0), ids: chunk },
      },
    },
    cookie
  )
  const tracks = (resp && resp.req_0 && resp.req_0.data && resp.req_0.data.tracks) || []
  return tracks.map((t) => t || {}).filter((t) => t.id != null)
}

async function tracksByIds(ids, cred) {
  const uin = (cred && cred.uin) || ''
  const keyst = (cred && cred.keyst) || ''
  const cookie = uin && keyst ? credentialCookie(uin, keyst) : ''
  const comm = uin && keyst ? authComm(uin, keyst) : { ...HOME_COMM, uin: '0' }
  const out = new Map()
  const nums = ids.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)
  for (let i = 0; i < nums.length; i += 30) {
    const chunk = nums.slice(i, i + 30)
    let tracks = []
    try {
      tracks = await fetchTrackChunk(chunk, comm, cookie)
    } catch {}
    // 带登录态取回不完整时，用匿名通道补齐（曲目详情本身匿名可查）
    if (cookie && tracks.length < chunk.length) {
      try {
        const anon = await fetchTrackChunk(chunk, { ...HOME_COMM, uin: '0' }, '')
        if (anon.length > tracks.length) tracks = anon
      } catch {}
    }
    for (const t of tracks) out.set(String(t.id), t)
  }
  return out
}

// 首页推荐流（登录后为个性化内容，与 QQ 音乐桌面端「今日为你推荐」同一接口）：
// music.recommend.RecommendFeed / get_recommend_feed → v_shelf（区块）→ v_niche → v_card
//   卡片 type：200 = 单曲，500 = 歌单，400 = 节目/有声书（podcast），700/900 等 = 顶部主题卡
async function homeFeed(cred) {
  const uin = (cred && cred.uin) || ''
  const keyst = (cred && cred.keyst) || ''
  if (!uin || !keyst) return { ok: false, needLogin: true, message: '请先到「设置 → 账号与音乐源」扫码登录 QQ 音乐' }
  const cookie = credentialCookie(uin, keyst)
  const param = { direction: 0, page: 1, s_num: 0, v_cache: [] }
  const resp = await musicu(
    {
      comm: authComm(uin, keyst),
      req_0: { module: 'music.recommend.RecommendFeed', method: 'get_recommend_feed', param },
    },
    cookie
  )
  const outerCode = (resp && resp.code) || 0
  const code = resp && resp.req_0 && resp.req_0.code
  if (EXPIRED_CODES.has(outerCode) || EXPIRED_CODES.has(code)) {
    return { ok: false, needLogin: true, message: 'QQ 音乐登录已过期，请重新登录' }
  }
  const data = resp && resp.req_0 && resp.req_0.data
  if (!data || !Array.isArray(data.v_shelf)) {
    return { ok: false, message: `QQ 音乐推荐接口返回异常（code ${code == null ? outerCode : code}）` }
  }

  // 先收集所有单曲卡 id，批量换曲目详情
  const songIds = []
  for (const sh of data.v_shelf || []) {
    for (const n of sh.v_niche || []) {
      for (const c of n.v_card || []) {
        if (Number(c.type) === 200 && c.id) songIds.push(String(c.id))
      }
    }
  }
  const trackMap = await tracksByIds([...new Set(songIds)], cred)

  const shelves = []
  for (const sh of data.v_shelf || []) {
    const cards = []
    for (const n of sh.v_niche || []) for (const c of n.v_card || []) cards.push(c)
    if (!cards.length) continue
    const types = new Set(cards.map((c) => Number(c.type) || 0))
    const items = cards.map(mapHomeCard)
    const title = homeShelfTitle(sh)
    const base = { id: String(sh.id || ''), title }
    if (types.size === 1 && types.has(200)) {
      const songs = []
      for (const c of cards) {
        const s = mapSong(trackMap.get(String(c.id)))
        if (!s) continue
        s.tag = Array.isArray(c.tags) && c.tags[0] && c.tags[0].Tag ? shortTag(c.tags[0].Tag) : ''
        const reason = (c.miscellany && (c.miscellany.rcmd_reason || '')) || ''
        if (reason) s.rcmd = reason
        songs.push(s)
      }
      if (songs.length) shelves.push({ ...base, kind: 'songs', title: title || '为你推荐', songs })
    } else if (types.size === 1 && types.has(400)) {
      shelves.push({ ...base, kind: 'podcasts', title: title || '热门节目', items })
    } else if (types.size === 1 && types.has(500)) {
      shelves.push({ ...base, kind: 'playlists', title: title || '推荐歌单', items })
    } else {
      shelves.push({ ...base, kind: 'hero', items })
    }
  }
  return { ok: true, shelves }
}

// 有声节目 / 播客 / 有声书（首页「热门节目」卡片，scheme 指向 album，id 即 albumId）：
//   music.musichallAlbum.AlbumInfoServer / GetAlbumDetail   → 专辑信息
//   music.musichallAlbum.AlbumSongList / GetAlbumSongList   → 分集列表（songInfo 为标准歌曲对象，可直接走 songUrl 取播放地址）
async function album(albumId, limit = 60, cred) {
  const id = String(albumId == null ? '' : albumId).trim()
  if (!/^\d+$/.test(id)) return { ok: false, message: '节目 ID 无效' }
  const uin = (cred && cred.uin) || ''
  const keyst = (cred && cred.keyst) || ''
  const cookie = uin && keyst ? credentialCookie(uin, keyst) : ''
  const comm = uin && keyst ? authComm(uin, keyst) : { ...HOME_COMM, uin: '0' }
  const num = Math.max(1, Math.min(100, Number(limit) || 60))
  const albumIdNum = Number(id)

  let title = ''
  let desc = ''
  let cover = ''
  let total = 0
  let songs = []
  try {
    const det = await musicu(
      {
        comm,
        req_0: { module: 'music.musichallAlbum.AlbumInfoServer', method: 'GetAlbumDetail', param: { albumId: albumIdNum } },
      },
      cookie
    )
    const dd = (det && det.req_0 && det.req_0.data) || {}
    const basic = dd.basicInfo || {}
    title = basic.albumName || ''
    desc = basic.desc || ''
    if (basic.albumPic) cover = httpsUrl(basic.albumPic)
    total = Number(dd.total) || 0
  } catch {}

  const sl = await musicu(
    {
      comm,
      req_0: { module: 'music.musichallAlbum.AlbumSongList', method: 'GetAlbumSongList', param: { albumId: albumIdNum, begin: 0, num } },
    },
    cookie
  )
  const outerCode = (sl && sl.code) || 0
  const node = (sl && sl.req_0) || {}
  if (EXPIRED_CODES.has(outerCode) || EXPIRED_CODES.has(node.code)) {
    return { ok: false, needLogin: true, message: 'QQ 音乐登录已过期，请重新登录' }
  }
  const sd = node.data || {}
  if ((node.code || 0) !== 0) {
    return { ok: false, message: `获取节目列表失败（code ${node.code}）` }
  }
  const list = sd.songList || sd.song_list || []
  songs = list.map((it) => mapSong((it && (it.songInfo || it.song_info)) || it)).filter(Boolean)
  if (!total) total = Number(sd.totalNum) || songs.length
  return { ok: true, id, title, desc, cover, total, songs }
}

// 猜你喜欢（首页「猜你喜欢-沉浸刷歌」卡片）：music.radioProxy.MbTrackRadioSvr / get_radio_track，id=99 为猜你喜欢
async function guessRadio(num = 50, cred) {
  const uin = (cred && cred.uin) || ''
  const keyst = (cred && cred.keyst) || ''
  if (!uin || !keyst) return { ok: false, needLogin: true, message: '请先到「设置 → 账号与音乐源」扫码登录 QQ 音乐' }
  const n = Math.max(1, Math.min(50, Number(num) || 50))
  const cookie = credentialCookie(uin, keyst)
  const resp = await musicu(
    {
      comm: authComm(uin, keyst),
      req_0: {
        module: 'music.radioProxy.MbTrackRadioSvr',
        method: 'get_radio_track',
        param: { id: 99, num: n, from: 0, scene: 0, song_ids: [] },
      },
    },
    cookie
  )
  const outerCode = (resp && resp.code) || 0
  const code = resp && resp.req_0 && resp.req_0.code
  if (EXPIRED_CODES.has(outerCode) || EXPIRED_CODES.has(code)) {
    return { ok: false, needLogin: true, message: 'QQ 音乐登录已过期，请重新登录' }
  }
  const d = (resp && resp.req_0 && resp.req_0.data) || {}
  let tracks = Array.isArray(d.tracks) ? d.tracks : []
  // 标准歌曲对象里混有 mid 缺失的条目，过滤掉
  tracks = tracks.filter((t) => t && t.mid)
  if (!tracks.length) {
    const c = code == null ? outerCode : code
    return { ok: false, message: `获取猜你喜欢失败（code ${c == null ? '无' : c}）` }
  }
  const songs = tracks.map(mapSong).filter(Boolean)
  return { ok: true, songs, desc: d.slogan || '' }
}

// 歌单详情（含「每日30首」这类需要登录的特殊歌单）：music.srfDissInfo.DissInfo / CgiGetDiss
async function playlist(disstid, limit = 60, cred) {
  const id = String(disstid == null ? '' : disstid).trim()
  if (!/^\d+$/.test(id)) return { ok: false, message: '歌单 ID 无效' }
  const uin = (cred && cred.uin) || ''
  const keyst = (cred && cred.keyst) || ''
  const cookie = uin && keyst ? credentialCookie(uin, keyst) : ''
  const comm = uin && keyst ? authComm(uin, keyst) : { ...HOME_COMM, uin: '0' }
  const num = Math.max(1, Math.min(100, Number(limit) || 60))
  const resp = await musicu(
    {
      comm,
      req_0: {
        module: 'music.srfDissInfo.DissInfo',
        method: 'CgiGetDiss',
        param: { disstid: Number(id), dirid: 0, song_begin: 0, song_num: num, onlysonglist: 0, tag: 1, userinfo: 0 },
      },
    },
    cookie
  )
  const outerCode = (resp && resp.code) || 0
  if (EXPIRED_CODES.has(outerCode)) return { ok: false, needLogin: true, message: 'QQ 音乐登录已过期，请重新登录' }
  const node = (resp && resp.req_0) || {}
  const d = node.data || {}
  if ((node.code || 0) !== 0 || (d.code || 0) !== 0) {
    const c = d.code && d.code !== 0 ? d.code : node.code
    const hint =
      c === -100006 ? '需要登录 QQ 音乐后查看' : c === -100008 ? '该歌单不存在或已下架' : '暂无权限查看该歌单'
    return { ok: false, message: `获取歌单失败（code ${c == null ? '无' : c}，${hint}）` }
  }
  const info = d.dirinfo || {}
  const songs = (d.songlist || []).map(mapSong).filter(Boolean)
  return {
    ok: true,
    id,
    title: info.title || '',
    cover: httpsUrl(info.picurl || ''),
    desc: info.desc || '',
    total: Number(d.total_song_num) || songs.length,
    songs,
  }
}

// 取播放直链（需要登录凭证）：按 QQ 音乐官方档位从高到低逐级回退
// 臻品母带 → 臻品全景声 → 臻品音质 2.0 → Hi-Res 无损 → SQ 无损 → HQ 高品质 → 标准
// 杜比全景声 / DTS:X / NAC 是客户端专属编码（.mp4/.nac），Chromium 无法直接解码，不在可选档位内
async function songUrl(mid, mediaMid, cred, quality = 'lossless') {
  const uin = (cred && cred.uin) || ''
  const keyst = (cred && cred.keyst) || ''
  if (!uin || !keyst) {
    return { ok: false, needLogin: true, message: 'QQ 音乐播放需要登录：请到「设置 → 账号与音乐源」扫码登录 QQ 音乐' }
  }
  const cookie = credentialCookie(uin, keyst)

  // 1) 先查曲目真实文件元数据（media_mid 与各档位大小），避免签出不存在的档位
  let file = {}
  let interval = 0
  try {
    const ti = await musicu(
      {
        comm: { ct: '11', cv: '13020508', v: '13020508', tmeAppID: 'qqmusic', uin },
        req_1: {
          module: 'music.trackInfo.UniformRuleCtrl',
          method: 'CgiGetTrackInfo',
          param: { types: [1], ids: [0], mids: [mid] },
        },
      },
      cookie
    )
    const tr = ti && ti.req_1 && ti.req_1.data && ti.req_1.data.tracks && ti.req_1.data.tracks[0]
    if (tr) {
      file = tr.file || {}
      interval = Number(tr.interval) || 0
    }
  } catch {}
  const detailMm = file.media_mid || mediaMid || ''
  const base = detailMm ? `${detailMm}${mid}` : `${mid}${mid}`
  const size128 = Number(file.size_128mp3) || 0
  const size320 = Number(file.size_320mp3) || 0
  const sizeFlac = Number(file.size_flac) || 0
  const sizeHires = Number(file.size_hires) || 0
  const sizeNew = Array.isArray(file.size_new) ? file.size_new.map((x) => Number(x) || 0) : []
  // size_new 下标含义（与 QQMusicApi-rs / RustMusic 一致）：[0] 臻品母带 AI00，[1] 臻品音质 2.0 Q000，[2] 臻品全景声 5.1 Q001
  const sizeMaster = sizeNew[0] || 0
  const sizeAtmos2 = sizeNew[1] || 0
  const sizeAtmos51 = sizeNew[2] || 0
  const hasMeta = size128 > 0 || size320 > 0 || sizeFlac > 0 || sizeHires > 0 || sizeNew.some((x) => x > 0)

  const flacIsHires = sizeHires === 0 && sizeFlac > 35000000 && (interval === 0 || (sizeFlac * 8) / interval > 1250000)
  const flacLabel = flacIsHires ? 'Hi-Res' : '无损'
  const tail = [
    ['F000', 'flac', flacLabel, sizeFlac],
    ['M800', 'mp3', 'HQ', size320],
    ['M500', 'mp3', '标准', size128],
  ]
  const ladders = {
    master: [
      ['AI00', 'flac', '臻品母带', sizeMaster],
      ['Q001', 'flac', '臻品全景声', sizeAtmos51],
      ['Q000', 'flac', '臻品音质2.0', sizeAtmos2],
      ['RS01', 'flac', 'Hi-Res', sizeHires],
      ...tail,
    ],
    atmos: [
      ['Q001', 'flac', '臻品全景声', sizeAtmos51],
      ['Q000', 'flac', '臻品音质2.0', sizeAtmos2],
      ['RS01', 'flac', 'Hi-Res', sizeHires],
      ...tail,
    ],
    atmos2: [
      ['Q000', 'flac', '臻品音质2.0', sizeAtmos2],
      ['RS01', 'flac', 'Hi-Res', sizeHires],
      ...tail,
    ],
    hires: [
      ['RS01', 'flac', 'Hi-Res', sizeHires],
      ...tail,
    ],
    lossless: tail,
    hq: [
      ['M800', 'mp3', 'HQ', size320],
      ['M500', 'mp3', '标准', size128],
    ],
    standard: [
      ['M500', 'mp3', '标准', size128],
    ],
  }
  const raw = ladders[quality] || ladders.lossless
  const rungs = []
  // 母带 / 全景声 / 臻品音质 2.0 / Hi-Res 必须由元数据确认文件存在（size > 0），否则签出的链接在 CDN 上会 404
  const mustHaveSize = new Set(['AI00', 'Q000', 'Q001', 'RS01'])
  for (const [prefix, ext, label, sz] of raw) {
    if (mustHaveSize.has(prefix) && !sz) continue
    if (hasMeta && !sz && prefix !== 'M500') continue
    rungs.push({ file: `${prefix}${base}.${ext}`, ext, label })
    // Hi-Res：部分曲目 CDN 文件名只用 media_mid（不带 songmid），追加一条候选
    if (prefix === 'RS01' && detailMm && detailMm !== mid) {
      rungs.push({ file: `RS01${detailMm}.${ext}`, ext, label })
    }
  }
  if (!rungs.length) rungs.push({ file: `M500${base}.mp3`, ext: 'mp3', label: '标准' })

  // 2) 一次批量 UrlGetVkey
  const resp = await musicu(
    {
      comm: { ct: 19, cv: 1859, uin, authst: keyst, qqmusic_key: keyst },
      req_1: {
        module: 'music.vkey.GetVkey',
        method: 'UrlGetVkey',
        param: {
          uin,
          filename: rungs.map((r) => r.file),
          guid: guid(),
          songmid: rungs.map(() => mid),
          songtype: rungs.map(() => 0),
          ctx: 0,
        },
      },
    },
    cookie
  )
  const outerCode = (resp && resp.code) || 0
  const code = resp && resp.req_1 && resp.req_1.code
  if (EXPIRED_CODES.has(outerCode) || EXPIRED_CODES.has(code)) {
    return { ok: false, needLogin: true, message: 'QQ 音乐登录已过期，请重新登录' }
  }
  const sipList = ((resp && resp.req_1 && resp.req_1.data && resp.req_1.data.sip) || []).filter(Boolean)
  const sip = sipList.find((s) => String(s).startsWith('https')) || sipList[0] || 'https://ws.stream.qqmusic.qq.com/'
  const infos = (resp && resp.req_1 && resp.req_1.data && resp.req_1.data.midurlinfo) || []
  for (let i = 0; i < rungs.length; i++) {
    const mi = infos[i] || {}
    const purl = mi.purl || ''
    if (!purl) continue
    const url = purl.startsWith('http') ? purl : `${sip}${purl}`
    return { ok: true, url, ext: rungs[i].ext, level: rungs[i].label }
  }
  if (code === 0) {
    return { ok: false, message: '该歌曲无法播放：可能需要 QQ 音乐 VIP 权益、无版权，或登录已过期（请重新登录）' }
  }
  return { ok: false, message: `QQ 音乐取流失败（code ${code == null ? '无' : code}）` }
}

// 歌词（匿名可用）
async function lyric(mid) {
  const url = `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(mid)}&format=json&nobase64=1&g_tk=5381`
  const res = await fetch(url, {
    headers: { Referer: 'https://y.qq.com/', 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: true, lyric: '' }
  }
  return { ok: true, lyric: String((json && json.lyric) || '') }
}

// 解析并校验用户粘贴的 Cookie（需含 uin 与 qm_keyst / qqmusic_key）
function parseCookie(input) {
  const s = String(input || '').replace(/^\s*cookie\s*:\s*/i, '')
  const pick = (names) => {
    for (const n of names) {
      const m = new RegExp(`(?:^|[;\\s])${n}=([^;\\s]+)`).exec(s)
      if (m && m[1]) return m[1].trim()
    }
    return ''
  }
  const uin = pick(['uin', 'qqmusic_uin', 'loginUin', 'wxuin']).replace(/\D/g, '')
  const keyst = pick(['qm_keyst', 'qqmusic_key', 'musickey'])
  return { uin, keyst }
}

// 保存 Cookie 时顺便取一下昵称（取不到不影响保存）
async function probeNick(uin, keyst) {
  try {
    const cookie = credentialCookie(uin, keyst)
    const url = `https://c6.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg?g_tk=5381&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&cid=205360838&needNewCode=0&loginUin=${uin}&hostUin=0&userid=${uin}&reqfrom=1`
    const res = await fetch(url, {
      headers: { Referer: 'https://y.qq.com/', 'User-Agent': UA, Cookie: cookie },
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const j = await res.json()
    const nick =
      (j && j.data && j.data.creator && j.data.creator.nick) ||
      (j && j.data && j.data.nick) ||
      (j && j.data && j.data.creator && j.data.creator.name) ||
      ''
    return String(nick || '')
  } catch {
    return ''
  }
}

// ===== QQ 音乐扫码登录：QQ 扫码（ptlogin2 → OAuth → QQLogin）与微信扫码（qrconnect → lp → LoginServer） =====
const WX_APPID = 'wx48db31d50e334801'

// QQ 的 hash33：h = (h<<5) + h + c，取 31 位
function hash33(s, h0 = 0) {
  let h = h0
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff
  return h & 0x7fffffff
}

function setCookiesOf(res) {
  return typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
}

function cookieValue(cookies, name) {
  for (const c of cookies || []) {
    const kv = String(c).split(';')[0].trim()
    if (kv.startsWith(name + '=')) return kv.slice(name.length + 1)
  }
  return ''
}

function queryParam(url, key) {
  for (const seg of String(url || '').split(/[?&]/)) {
    if (seg.startsWith(key + '=')) return seg.slice(key.length + 1)
  }
  return ''
}

function findStrAnywhere(obj, keys, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return ''
  for (const k of keys) {
    if (typeof obj[k] === 'string' && obj[k].trim()) return obj[k].trim()
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const r = findStrAnywhere(v, keys, depth + 1)
      if (r) return r
    }
  }
  return ''
}

function findNumAnywhere(obj, key, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return 0
  const v = obj[key]
  if (v != null) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) return n
  }
  for (const vv of Object.values(obj)) {
    if (vv && typeof vv === 'object') {
      const r = findNumAnywhere(vv, key, depth + 1)
      if (r) return r
    }
  }
  return 0
}

function parseLoginSession(body, cookies) {
  const data =
    (body && ((body.req_1 && body.req_1.data) || (body.req && body.req.data) || (body.req_0 && body.req_0.data) || body.data)) ||
    body ||
    {}
  let musicid = String(data.str_musicid || '').trim()
  if (!musicid) {
    const n = Number(data.musicid)
    if (Number.isFinite(n) && n > 0) musicid = String(n)
  }
  if (!musicid) {
    const n = findNumAnywhere(body, 'musicid')
    if (n) musicid = String(n)
  }
  if (!musicid) {
    musicid = cookieValue(cookies, 'wxuin') || cookieValue(cookies, 'uin') || cookieValue(cookies, 'qqmusic_uin') || ''
  }
  let musickey = String(data.musickey || '').trim()
  if (!musickey) musickey = findStrAnywhere(body, ['musickey'])
  if (!musickey) musickey = cookieValue(cookies, 'qm_keyst') || cookieValue(cookies, 'qqmusic_key')
  if (!musicid || !musickey) return null
  let nickname = ''
  for (const k of ['nick', 'nickname', 'nickName']) {
    if (typeof data[k] === 'string' && data[k].trim()) {
      nickname = data[k].trim()
      break
    }
  }
  if (!nickname) nickname = findStrAnywhere(body, ['nick', 'nickname', 'nickName'])
  return { musicid, musickey, nickname }
}

// 登录 CGI：优先签名通道（musics.fcg），网关异常或 code≠0 时回退明文通道（musicu.fcg）
async function loginCgi(payload) {
  const body = JSON.stringify(payload)
  const tryPost = async (url) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/', Origin: 'https://y.qq.com', 'User-Agent': UA },
      body,
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const cookies = setCookiesOf(res)
    const text = await res.text()
    let json = null
    try {
      json = JSON.parse(text)
    } catch {}
    return { json, cookies, status: res.status }
  }
  try {
    const r1 = await tryPost(`https://u.y.qq.com/cgi-bin/musics.fcg?_=${Date.now()}&sign=${zzcSign(body)}`)
    if (r1.json && (r1.json.code || 0) === 0) return r1
  } catch {}
  return await tryPost('https://u.y.qq.com/cgi-bin/musicu.fcg')
}

// 解析 ptuiCB('code','0','url','0','msg','nick')
function parsePtuiArgs(text) {
  const s = String(text || '')
  const start = s.indexOf('ptuiCB(')
  if (start < 0) return []
  const inner = s.slice(start + 7)
  const end = inner.indexOf(')')
  const body = end >= 0 ? inner.slice(0, end) : inner
  const args = []
  let cur = ''
  let inQ = false
  let esc = false
  for (const ch of body) {
    if (inQ) {
      if (esc) {
        cur += ch
        esc = false
      } else if (ch === '\\') {
        esc = true
      } else if (ch === "'") {
        args.push(cur)
        cur = ''
        inQ = false
      } else cur += ch
    } else if (ch === "'") {
      inQ = true
    }
  }
  return args
}

async function qqQrCreate() {
  const url = `https://ssl.ptlogin2.qq.com/ptqrshow?appid=716027609&e=2&l=M&s=3&d=72&v=4&t=${Date.now()}&daid=383&pt_3rd_aid=100497308`
  const res = await fetch(url, {
    headers: { Referer: 'https://xui.ptlogin2.qq.com/', 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const qrsig = cookieValue(setCookiesOf(res), 'qrsig')
  const buf = Buffer.from(await res.arrayBuffer())
  if (!qrsig) throw new Error('未获取到 QQ 登录标识（qrsig）')
  if (!buf.length) throw new Error('QQ 二维码内容为空')
  return { token: qrsig, qrDataUrl: `data:image/png;base64,${buf.toString('base64')}` }
}

async function qqQrCheck(qrsig) {
  const sig = String(qrsig || '')
  if (!sig) throw new Error('QQ 登录标识为空，请刷新二维码')
  const ptqrtoken = hash33(sig, 0)
  const url =
    `https://ssl.ptlogin2.qq.com/ptqrlogin?u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump&ptqrtoken=${ptqrtoken}` +
    `&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-${Date.now()}&js_ver=20102616&js_type=1&pt_uistyle=40` +
    `&aid=716027609&daid=383&pt_3rd_aid=100497308&has_onekey=1`
  const res = await fetch(url, {
    headers: { Referer: 'https://xui.ptlogin2.qq.com/', 'User-Agent': UA, Cookie: `qrsig=${sig}` },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const text = await res.text()
  const args = parsePtuiArgs(text)
  const code = parseInt(args[0] || '-1', 10)
  if (code === 65) return { ok: true, status: 'expired' }
  if (code === 67) return { ok: true, status: 'scanned' }
  if (code !== 0) return { ok: true, status: 'waiting' }
  if (args.length < 3) throw new Error('QQ 登录响应缺少必要参数')
  const uin = queryParam(args[2], 'uin')
  const ptsigx = queryParam(args[2], 'ptsigx')
  if (!uin || !ptsigx) throw new Error('QQ 登录响应缺少 uin / ptsigx')

  // 1) check_sig：换取 qq.com 域 cookie（p_skey 等）
  const checkSigUrl =
    `https://ssl.ptlogin2.graph.qq.com/check_sig?uin=${uin}&pttype=1&service=ptqrlogin&nodirect=0&ptsigx=${ptsigx}` +
    `&s_url=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump&ptlang=2052&ptredirect=100&aid=716027609&daid=383` +
    `&j_later=0&low_login_hour=0&regmaster=0&pt_login_type=3&pt_aid=0&pt_aaid=16&pt_light=0&pt_3rd_aid=100497308`
  const r1 = await fetch(checkSigUrl, {
    redirect: 'manual',
    headers: { Referer: 'https://xui.ptlogin2.qq.com/', 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const setC = setCookiesOf(r1)
  const pskey = cookieValue(setC, 'p_skey')
  if (!pskey) throw new Error('未获取到 p_skey，无法完成 QQ 授权')
  const cookieHeader = setC
    .map((c) => String(c).split(';')[0].trim())
    .filter(Boolean)
    .join('; ')

  // 2) OAuth 授权：换取 code
  const gtk = hash33(pskey, 5381)
  const redirectUri = encodeURIComponent('https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/')
  const ui = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  const form =
    `response_type=code&client_id=100497308&redirect_uri=${redirectUri}&scope=get_user_info%2Cget_app_friends&state=state` +
    `&switch=&from_ptlogin=1&src=1&update_auth=1&openapi=1010_1030&g_tk=${gtk}&auth_time=${Date.now()}&ui=${ui}`
  const r2 = await fetch('https://graph.qq.com/oauth2.0/authorize', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: 'https://graph.qq.com/', 'User-Agent': UA, Cookie: cookieHeader },
    body: form,
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const location = r2.headers.get('location') || ''
  const oauthCode = queryParam(location, 'code')
  if (!oauthCode) throw new Error(`OAuth 授权未返回 code（HTTP ${r2.status}）`)

  // 3) QQLogin：用 code 换取 QQ 音乐播放凭证
  const { json, cookies } = await loginCgi({
    comm: { tmeLoginType: 2 },
    req_1: { module: 'QQConnectLogin.LoginServer', method: 'QQLogin', param: { code: oauthCode } },
  })
  const sess = parseLoginSession(json, cookies)
  if (!sess) throw new Error('QQ 登录响应缺少凭证：' + JSON.stringify(json).slice(0, 160))
  if (!sess.nickname && args[5]) sess.nickname = args[5]
  return { ok: true, status: 'success', musicid: sess.musicid, musickey: sess.musickey, nickname: sess.nickname || '' }
}

async function wxQrCreate() {
  const redirect = encodeURIComponent('https://y.qq.com/wkframe/client/login_success.html')
  const url = `https://open.weixin.qq.com/connect/qrconnect?appid=${WX_APPID}&scope=snsapi_login&redirect_uri=${redirect}&state=auroramusic`
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT) })
  const html = await res.text()
  let uuid = ''
  const i = html.indexOf('/connect/qrcode/')
  if (i >= 0) {
    const rest = html.slice(i + '/connect/qrcode/'.length)
    const e = rest.search(/["'&]/)
    uuid = e >= 0 ? rest.slice(0, e) : rest
  }
  if (!/^[A-Za-z0-9]{1,64}$/.test(uuid)) throw new Error('微信二维码标识解析失败')
  const img = await fetch(`https://open.weixin.qq.com/connect/qrcode/${uuid}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const buf = Buffer.from(await img.arrayBuffer())
  if (!buf.length) throw new Error('微信二维码内容为空')
  return { token: uuid, qrDataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` }
}

async function wxExchange(code) {
  const payload = {
    comm: { tmeAppID: 'qqmusic', tmeLoginType: '1', g_tk: 5381, platform: 'yqq', ct: 24, cv: 0 },
    req: { module: 'music.login.LoginServer', method: 'Login', param: { strAppid: WX_APPID, code } },
  }
  const res = await fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://y.qq.com/', Origin: 'https://y.qq.com', 'User-Agent': UA },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const cookies = setCookiesOf(res)
  let json = null
  try {
    json = await res.json()
  } catch {}
  const sess = parseLoginSession(json, cookies)
  if (!sess) throw new Error('微信登录响应缺少凭证：' + JSON.stringify(json).slice(0, 160))
  return { ok: true, status: 'success', musicid: sess.musicid, musickey: sess.musickey, nickname: sess.nickname || '' }
}

async function wxQrCheck(uuid) {
  if (!/^[A-Za-z0-9]{1,64}$/.test(String(uuid || ''))) throw new Error('微信登录标识无效')
  const res = await fetch(`https://lp.open.weixin.qq.com/connect/l/qrconnect?uuid=${uuid}`, {
    headers: { Referer: 'https://open.weixin.qq.com/', 'User-Agent': UA },
    signal: AbortSignal.timeout(35000),
  })
  const text = await res.text()
  const em = /wx_errcode=(\d+)/.exec(text)
  const errcode = em ? parseInt(em[1], 10) : -1
  const cm = /wx_code='([^']*)'/.exec(text)
  const code = cm ? cm[1] : ''
  if (errcode === 408) return { ok: true, status: 'waiting' }
  if (errcode === 404) return { ok: true, status: 'scanned' }
  if (errcode === 402) return { ok: true, status: 'expired' }
  if (errcode === 405) {
    if (!code) throw new Error('微信授权未返回 code')
    return await wxExchange(code)
  }
  return { ok: true, status: 'waiting' }
}

// 统一入口：kind = 'qq'（手机 QQ 扫码）| 'wx'（微信扫码）
async function qrCreate(kind) {
  const k = kind === 'wx' ? 'wx' : 'qq'
  const r = k === 'wx' ? await wxQrCreate() : await qqQrCreate()
  return { ok: true, kind: k, token: r.token, qrDataUrl: r.qrDataUrl }
}

async function qrCheck(kind, token) {
  return kind === 'wx' ? await wxQrCheck(token) : await qqQrCheck(token)
}

module.exports = { search, hot, homeFeed, playlist, album, guessRadio, songUrl, lyric, parseCookie, probeNick, qrCreate, qrCheck }