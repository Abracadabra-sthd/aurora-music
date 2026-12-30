<template>
  <div class="mini" :style="cssVars">
    <!-- 顶部拖拽条：按住可拖动小窗，右侧为置顶 / 回到主窗口 / 关闭 -->
    <header class="m-bar">
      <div class="m-brand">
        <span class="m-dot" :class="{ playing: st.playing }"></span>
        <span class="m-brand-text">Aurora 小窗</span>
        <span v-if="pinned" class="m-pin-hint" title="窗口已固定在最上层">置顶</span>
      </div>
      <div class="m-wins">
        <button
          class="m-win-btn"
          :class="{ active: pinned }"
          @click="togglePin"
          :title="pinned ? '已固定在最上层（点击取消置顶）' : '点击固定在屏幕最上层'"
          :aria-label="pinned ? '取消置顶' : '固定在屏幕最上层'"
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 4h6l-1 5 3 3H7l3-3z M12 12v8" />
          </svg>
        </button>
        <button class="m-win-btn" @click="toMain" title="回到主窗口" aria-label="回到主窗口">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5" />
          </svg>
        </button>
        <button class="m-win-btn close" @click="closeMini" title="关闭小窗（回到主窗口）" aria-label="关闭小窗">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M5 5l14 14 M19 5L5 19" />
          </svg>
        </button>
      </div>
    </header>

    <!-- 正在播放：封面 + 歌名歌手 + 三行同步歌词 -->
    <main class="m-body" v-show="!panel">
      <div class="m-cover" :style="coverStyle">
        <svg v-if="!st.cover" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10 18V5l9-2v12 M10 18a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0 M19 15a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0" />
        </svg>
      </div>
      <div class="m-info">
        <div class="m-title" :title="st.title">{{ st.title || '未在播放' }}</div>
        <div class="m-artist" :title="st.artist">{{ st.artist || '在主窗口挑一首歌开始吧' }}</div>
        <div class="m-lyrics" v-if="lyric.has">
          <div class="ly prev">{{ lyric.prev || '\u00a0' }}</div>
          <div class="ly cur">{{ lyric.cur || '\u00a0' }}</div>
          <div class="ly next">{{ lyric.next || '\u00a0' }}</div>
        </div>
        <div class="m-lyrics empty" v-else>
          <div class="ly-empty">{{ st.hasTrack ? '暂无歌词' : '播放歌曲后这里显示同步歌词' }}</div>
        </div>
      </div>
    </main>

    <!-- 进度 + 播放控制（左：播放列表　中：上一首/播放/下一首　右：音效） -->
    <footer class="m-foot" v-show="!panel">
      <div class="m-progress">
        <template v-if="!st.isRadio">
          <span class="m-time">{{ fmt(displayTime) }}</span>
          <input
            class="m-range prog"
            type="range"
            min="0"
            :max="Math.max(1, st.duration || 0)"
            step="0.1"
            :value="displayTime"
            :style="{ '--p': progressPct + '%' }"
            :disabled="!st.hasTrack || !st.duration"
            @input="onSeekInput"
            @change="onSeekCommit"
            aria-label="播放进度"
          />
          <span class="m-time">{{ fmt(st.duration) }}</span>
        </template>
        <span v-else class="m-live">
          <i class="m-live-dot"></i>直播中 · {{ st.title || '网络电台' }}
        </span>
      </div>
      <div class="m-controls">
        <div class="m-side left">
          <button
            class="m-btn"
            :title="'播放列表' + (st.queue.length ? '（' + st.queue.length + ' 首）' : '')"
            aria-label="播放列表"
            @click="openPanel('queue')"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
              <path d="M4 6h16 M4 12h10 M4 18h7" />
            </svg>
            <span>列表</span>
            <em v-if="st.queue.length" class="m-count">{{ st.queue.length }}</em>
          </button>
        </div>
        <div class="m-transport">
          <button class="m-tbtn" @click="send({ type: 'prev' })" title="上一首" aria-label="上一首">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">
              <path d="M6 5h2v14H6z M19 5v14L8.5 12z" />
            </svg>
          </button>
          <button class="m-tbtn play" :class="{ playing: st.playing }" @click="send({ type: 'toggle' })" :title="st.playing ? '暂停' : '播放'" :aria-label="st.playing ? '暂停' : '播放'">
            <svg v-if="st.playing" viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M7 5h4v14H7z M13 5h4v14h-4z" />
            </svg>
            <svg v-else viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="margin-left: 2px">
              <path d="M8 5v14l11-7z" />
            </svg>
          </button>
          <button class="m-tbtn" @click="send({ type: 'next' })" title="下一首" aria-label="下一首">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">
              <path d="M16 5h2v14h-2z M5 5l10.5 7L5 19z" />
            </svg>
          </button>
        </div>
        <div class="m-side right">
          <button class="m-btn" :class="{ on: eq.enabled }" title="音效设置（均衡器）" aria-label="音效设置" @click="openPanel('eq')">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
              <path d="M4 7h6 M14 7h6 M10 4.5v5 M4 12h10 M18 12h2 M16 9.5v5 M4 17h3 M11 17h9 M9 14.5v5" />
            </svg>
            <span>音效</span>
          </button>
        </div>
      </div>
    </footer>

    <!-- 播放列表面板 -->
    <section class="m-panel" v-if="panel === 'queue'">
      <header class="p-head">
        <div class="p-title">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M4 6h16 M4 12h10 M4 18h7" />
          </svg>
          <span>播放列表</span>
          <em>{{ st.queue.length }} 首</em>
        </div>
        <button class="p-back" @click="closePanel">收起</button>
      </header>
      <div class="p-body q-list">
        <div v-if="!st.queue.length" class="p-empty">播放列表是空的：回到主窗口选一首歌开始播放吧</div>
        <button
          v-for="(t, i) in st.queue"
          :key="i + '-' + t.title"
          class="q-row"
          :class="{ active: i === st.index }"
          :title="t.title + (t.artist ? ' - ' + t.artist : '')"
          @click="send({ type: 'playIndex', index: i })"
        >
          <span class="q-idx">
            <svg v-if="i === st.index && st.playing" viewBox="0 0 24 24" width="12" height="12" fill="currentColor" class="q-playing">
              <path d="M5 13h2.6v6H5z M10.7 8h2.6v11h-2.6z M16.4 11h2.6v8h-2.6z" />
            </svg>
            <template v-else>{{ i + 1 }}</template>
          </span>
          <span class="q-cover" :style="t.cover ? { backgroundImage: coverUrl(t.cover) } : null"></span>
          <span class="q-meta">
            <b>{{ t.title || '未知歌曲' }}</b>
            <i>{{ t.artist || '未知歌手' }}</i>
          </span>
          <span class="q-dur">{{ t.dur ? fmt(t.dur) : '' }}</span>
        </button>
      </div>
    </section>

    <!-- 音效（均衡器）面板：开关、7/10 段、预设、自定义保存、频段滑块、归零 -->
    <section class="m-panel" v-if="panel === 'eq'">
      <header class="p-head">
        <div class="p-title">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M4 7h6 M14 7h6 M10 4.5v5 M4 12h10 M18 12h2 M16 9.5v5 M4 17h3 M11 17h9 M9 14.5v5" />
          </svg>
          <span>音效 · 均衡器</span>
          <em>{{ eq.enabled ? eq.presetLabel : '已关闭' }}</em>
        </div>
        <button class="p-back" @click="closePanel">收起</button>
      </header>
      <div class="p-body eq-body">
        <div class="eq-top">
          <button class="eq-switch" :class="{ on: eq.enabled }" @click="send({ type: 'eq:toggle' })" :title="eq.enabled ? '点击关闭均衡器' : '点击开启均衡器'" :aria-pressed="eq.enabled" aria-label="均衡器开关"><i></i></button>
          <span class="eq-sw-label">{{ eq.enabled ? '均衡器已开启' : '均衡器已关闭' }}</span>
          <div class="eq-modes">
            <button v-for="m in [7, 10]" :key="m" class="eq-mode" :class="{ on: eq.mode === m }" @click="send({ type: 'eq:mode', mode: m })">{{ m }} 段</button>
          </div>
          <button class="eq-reset" @click="send({ type: 'eq:reset' })" title="全部频段增益归零">归零</button>
        </div>
        <div class="eq-presets">
          <button
            v-for="p in eq.presets"
            :key="p.key"
            class="eq-chip"
            :class="{ on: eq.preset === p.key, mine: p.mine }"
            :title="p.mine ? '自定义音效：' + p.label : p.label"
            @click="send({ type: 'eq:preset', key: p.key })"
          >{{ p.label }}</button>
        </div>
        <div class="eq-bands">
          <div v-for="(b, i) in eq.bands" :key="eq.mode + '-' + b.freq" class="eq-band">
            <span class="eb-label">{{ b.label }}</span>
            <input
              class="m-range eq"
              type="range"
              min="-12"
              max="12"
              step="1"
              :value="eq.gains[i] || 0"
              :aria-label="b.label + ' Hz 增益'"
              @input="onBandInput(i, $event)"
            />
            <span class="eb-val" :class="{ zero: !eq.gains[i] }">{{ fmtGain(eq.gains[i]) }}</span>
          </div>
        </div>
        <div class="eq-save">
          <input
            class="eq-name"
            v-model="saveName"
            maxlength="16"
            placeholder="给当前音效起个名字（如：我的低音）"
            @keydown.enter="saveCustom"
          />
          <button class="eq-save-btn" @click="saveCustom">保存音效</button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

// 桌面版预加载脚本暴露的接口（window.auroraMusic），小窗与主窗口共用同一个 preload
const api = typeof window !== 'undefined' && window.auroraMusic ? window.auroraMusic : null
const miniApi = api && api.mini ? api.mini : null

// 主窗口（播放与状态的唯一来源）通过 IPC 定时推来的状态快照
const st = ref({
  playing: false,
  hasTrack: false,
  title: '',
  artist: '',
  cover: '',
  current: 0,
  duration: 0,
  isRadio: false,
  lyric: { has: false, prev: '', cur: '', next: '' },
  queue: [],
  index: -1,
  eq: { enabled: false, mode: 7, preset: 'flat', presetLabel: '原声', gains: [], bands: [], presets: [] },
  scheme: {},
})

const pinned = ref(true)
const panel = ref('') // '' | 'queue' | 'eq'
const saveName = ref('')
// 拖动进度条时用本地值预览，松手才把 seek 指令发给主窗口
const seeking = ref(false)
const dragTime = ref(0)

const eq = computed(() => st.value.eq || { enabled: false, mode: 7, preset: 'flat', presetLabel: '原声', gains: [], bands: [], presets: [] })
const lyric = computed(() => st.value.lyric || { has: false, prev: '', cur: '', next: '' })

// 皮肤配色变量：直接从主窗口当前皮肤的计算样式里带过来，小窗与主界面保持一致
const cssVars = computed(() => {
  const s = st.value.scheme || {}
  return {
    '--accent': s.accent || '#a78bfa',
    '--accent-rgb': s.accentRgb || '167, 139, 250',
    '--accent-deep': s.accentDeep || '#6366f1',
    '--accent-deep-rgb': s.accentDeepRgb || '99, 102, 241',
    '--accent2': s.accent2 || '#22d3ee',
    '--accent2-rgb': s.accent2Rgb || '34, 211, 238',
    '--bg-0': s.bg0 || '#0b0c18',
    '--bg-1': s.bg1 || '#070812',
  }
})

function coverUrl(u) {
  return 'url("' + String(u || '').replace(/"/g, '%22') + '")'
}
const coverStyle = computed(() => (st.value.cover ? { backgroundImage: coverUrl(st.value.cover) } : null))

const displayTime = computed(() => (seeking.value ? dragTime.value : st.value.current || 0))
const progressPct = computed(() => {
  const d = st.value.duration || 0
  if (!d || d <= 0) return 0
  return Math.max(0, Math.min(100, (displayTime.value / d) * 100))
})

function fmt(s) {
  const n = Number(s)
  if (!isFinite(n) || n < 0) return '0:00'
  const sec = Math.floor(n)
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')
}
function fmtGain(v) {
  const n = Number(v) || 0
  return n > 0 ? '+' + n : String(n)
}

function send(msg) {
  try {
    if (miniApi && miniApi.sendCmd) miniApi.sendCmd(msg)
  } catch {}
}

function onSeekInput(e) {
  seeking.value = true
  dragTime.value = Number(e.target.value) || 0
}
function onSeekCommit(e) {
  const t = Number(e.target.value) || 0
  seeking.value = false
  send({ type: 'seek', time: t })
}
function onBandInput(i, e) {
  send({ type: 'eq:band', index: i, value: Number(e.target.value) || 0 })
}
function saveCustom() {
  const name = String(saveName.value || '').trim()
  if (!name) return
  send({ type: 'eq:save', name })
  saveName.value = ''
}

async function togglePin() {
  try {
    if (!miniApi || !miniApi.action) return
    const r = await miniApi.action('togglePin')
    if (r && typeof r.pinned === 'boolean') pinned.value = r.pinned
  } catch {}
}
function toMain() {
  try {
    if (miniApi && miniApi.action) miniApi.action('toMain')
  } catch {}
}
function closeMini() {
  try {
    if (miniApi && miniApi.action) miniApi.action('close')
  } catch {}
}

// 打开「播放列表 / 音效」面板时把小窗自动放大，收起后恢复紧凑高度，保证内容都能看到
function panelSize(p) {
  const w = Math.max(430, window.innerWidth || 430)
  if (p === 'eq') return { width: w, height: 540 }
  if (p === 'queue') return { width: w, height: 440 }
  return { width: w, height: 210 }
}
function openPanel(p) {
  panel.value = panel.value === p ? '' : p
}
function closePanel() {
  panel.value = ''
}
watch(panel, (p) => {
  try {
    if (miniApi && miniApi.action) {
      const s = panelSize(p)
      miniApi.action({ action: 'resize', width: s.width, height: s.height })
    }
  } catch {}
})

let offState = null
onMounted(() => {
  if (miniApi) {
    if (miniApi.onState) offState = miniApi.onState((s) => { if (s && typeof s === 'object') st.value = s })
    // 主动拉一次当前状态 + 置顶状态（小窗可能比主窗口状态推送更早加载完成）
    send({ type: 'sync' })
    Promise.resolve(miniApi.action && miniApi.action('getState'))
      .then((r) => { if (r && typeof r.pinned === 'boolean') pinned.value = r.pinned })
      .catch(() => {})
  }
})
onBeforeUnmount(() => {
  if (offState) offState()
})
</script>

<style>
/* 全局：小窗页面铺满整个窗口，不要浏览器默认边距和滚动条 */
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #070812; }
#mini-app { width: 100%; height: 100%; }
</style>

<style scoped>
* { box-sizing: border-box; }

.mini {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  color: #f3f4fa;
  user-select: none;
  font-family: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", -apple-system, "Segoe UI", sans-serif;
  font-size: 13px;
  -webkit-font-smoothing: antialiased;
  background:
    radial-gradient(120% 130% at 0% 0%, rgba(var(--accent-rgb), 0.26), transparent 56%),
    radial-gradient(110% 120% at 100% 100%, rgba(var(--accent2-rgb), 0.13), transparent 60%),
    linear-gradient(160deg, var(--bg-0), var(--bg-1));
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1);
}
button { font-family: inherit; cursor: pointer; }

/* ===== 顶部拖拽条 ===== */
.m-bar {
  flex: 0 0 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 6px 0 12px;
  -webkit-app-region: drag;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.01));
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.m-brand { display: flex; align-items: center; gap: 7px; min-width: 0; }
.m-dot {
  width: 7px; height: 7px; border-radius: 50%;
  background: rgba(255, 255, 255, 0.35);
  flex: 0 0 auto;
}
.m-dot.playing {
  background: var(--accent);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.28);
  animation: mdPulse 1.6s ease-in-out infinite;
}
@keyframes mdPulse { 50% { box-shadow: 0 0 0 5px rgba(var(--accent-rgb), 0.08); } }
.m-brand-text { font-size: 11.5px; font-weight: 600; letter-spacing: 0.3px; color: rgba(255, 255, 255, 0.72); white-space: nowrap; }
.m-pin-hint {
  font-size: 10px; font-weight: 700; line-height: 1;
  padding: 3px 6px; border-radius: 999px;
  color: var(--accent-ink, #ede9ff);
  background: rgba(var(--accent-rgb), 0.22);
  border: 1px solid rgba(var(--accent-rgb), 0.4);
  white-space: nowrap;
}
.m-wins { display: flex; align-items: center; gap: 2px; -webkit-app-region: no-drag; }
.m-win-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 24px; border: none; border-radius: 8px;
  background: transparent; color: rgba(255, 255, 255, 0.62);
  transition: background 0.16s ease, color 0.16s ease;
}
.m-win-btn:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
.m-win-btn.active { color: var(--accent); background: rgba(var(--accent-rgb), 0.18); }
.m-win-btn.close:hover { background: #e11d48; color: #fff; }

/* ===== 正在播放区域 ===== */
.m-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px 4px;
}
.m-cover {
  flex: 0 0 76px;
  width: 76px;
  height: 76px;
  border-radius: 14px;
  background-color: rgba(255, 255, 255, 0.07);
  background-size: cover;
  background-position: center;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, 0.3);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(255, 255, 255, 0.09);
  overflow: hidden;
}
.m-info { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.m-title {
  font-size: 15px; font-weight: 700; line-height: 1.3; color: #fff;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.m-artist {
  font-size: 12px; line-height: 1.3; color: rgba(232, 236, 250, 0.62);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.m-lyrics {
  margin-top: 5px;
  height: 62px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  overflow: hidden;
}
.m-lyrics .ly {
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  transition: color 0.2s ease;
}
.m-lyrics .ly.prev,
.m-lyrics .ly.next { font-size: 11.5px; line-height: 17px; color: rgba(232, 236, 250, 0.36); }
.m-lyrics .ly.cur {
  font-size: 15px; line-height: 22px; font-weight: 700;
  background: linear-gradient(90deg, var(--accent), var(--accent2));
  -webkit-background-clip: text; background-clip: text;
  -webkit-text-fill-color: transparent; color: transparent;
}
.m-lyrics.empty { justify-content: center; }
.ly-empty { font-size: 12.5px; color: rgba(232, 236, 250, 0.42); }

/* ===== 进度 + 控制 ===== */
.m-foot { flex: 0 0 auto; padding: 0 12px 9px; }
.m-progress { display: flex; align-items: center; gap: 8px; height: 22px; }
.m-time { flex: 0 0 auto; font-size: 11px; font-variant-numeric: tabular-nums; color: rgba(232, 236, 250, 0.62); min-width: 30px; }
.m-time:last-child { text-align: right; }
.m-live { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: rgba(232, 236, 250, 0.66); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.m-live-dot { width: 6px; height: 6px; border-radius: 50%; background: #f43f5e; box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.25); flex: 0 0 auto; }

.m-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 4px;
  margin: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  outline: none;
  cursor: pointer;
  transition: height 0.16s ease;
}
.m-range:hover { height: 6px; }
.m-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 11px; height: 11px; border-radius: 50%;
  background: #fff;
  border: none;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5), 0 0 0 4px rgba(var(--accent-rgb), 0.24);
  transition: transform 0.16s ease;
}
.m-range:hover::-webkit-slider-thumb { transform: scale(1.15); }
.m-range:disabled { opacity: 0.5; cursor: default; }
.m-range.prog {
  background: linear-gradient(to right, var(--accent) 0%, var(--accent2) var(--p, 0%), rgba(255, 255, 255, 0.16) var(--p, 0%), rgba(255, 255, 255, 0.16) 100%);
}

.m-controls {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 8px;
  margin-top: 1px;
}
.m-side { display: flex; align-items: center; min-width: 0; }
.m-side.left { justify-content: flex-start; }
.m-side.right { justify-content: flex-end; }
.m-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 30px; padding: 0 10px; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.06);
  color: rgba(232, 236, 250, 0.78);
  font-size: 12px; font-weight: 600;
  white-space: nowrap;
  transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}
.m-btn:hover { background: rgba(255, 255, 255, 0.13); color: #fff; }
.m-btn.on {
  color: var(--accent-ink, #ede9ff);
  background: rgba(var(--accent-rgb), 0.26);
  border-color: rgba(var(--accent-rgb), 0.55);
}
.m-count {
  font-style: normal; font-size: 10.5px; font-weight: 700; line-height: 1;
  padding: 2.5px 5px; border-radius: 999px;
  background: rgba(var(--accent-rgb), 0.28); color: var(--accent-ink, #ede9ff);
  font-variant-numeric: tabular-nums;
}
.m-transport { display: flex; align-items: center; gap: 6px; }
.m-tbtn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; border: none; border-radius: 50%;
  background: transparent; color: rgba(255, 255, 255, 0.82);
  transition: background 0.16s ease, color 0.16s ease, transform 0.12s ease;
}
.m-tbtn:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
.m-tbtn:active { transform: scale(0.93); }
.m-tbtn.play {
  width: 38px; height: 38px;
  color: #fff;
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 70%, var(--accent2) 150%);
  box-shadow: 0 4px 12px rgba(var(--accent-deep-rgb), 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.28);
}
.m-tbtn.play:hover { filter: brightness(1.08); }

/* ===== 面板（播放列表 / 音效） ===== */
.m-panel {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.p-head {
  flex: 0 0 36px;
  display: flex; align-items: center; justify-content: space-between;
  padding: 0 10px 0 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  -webkit-app-region: drag;
}
.p-title { display: flex; align-items: center; gap: 7px; color: rgba(255, 255, 255, 0.88); font-size: 12.5px; font-weight: 700; min-width: 0; }
.p-title em {
  font-style: normal; font-size: 11px; font-weight: 600;
  color: rgba(232, 236, 250, 0.55);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.p-back {
  -webkit-app-region: no-drag;
  height: 24px; padding: 0 10px; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.07); color: rgba(255, 255, 255, 0.82);
  font-size: 11.5px; font-weight: 600;
}
.p-back:hover { background: rgba(255, 255, 255, 0.15); color: #fff; }
.p-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 8px 10px 10px; }
.p-body::-webkit-scrollbar { width: 6px; }
.p-body::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.16); border-radius: 6px; }
.p-empty { padding: 24px 8px; text-align: center; font-size: 12px; color: rgba(232, 236, 250, 0.45); }

/* 播放列表 */
.q-list { display: flex; flex-direction: column; gap: 2px; }
.q-row {
  display: flex; align-items: center; gap: 8px;
  width: 100%; padding: 5px 7px; border: none; border-radius: 10px;
  background: transparent; color: inherit; text-align: left;
  transition: background 0.14s ease;
}
.q-row:hover { background: rgba(255, 255, 255, 0.08); }
.q-row.active { background: rgba(var(--accent-rgb), 0.18); }
.q-idx { flex: 0 0 18px; text-align: center; font-size: 11px; color: rgba(232, 236, 250, 0.45); font-variant-numeric: tabular-nums; }
.q-row.active .q-idx { color: var(--accent); }
.q-playing { color: var(--accent); }
.q-cover {
  flex: 0 0 30px; width: 30px; height: 30px; border-radius: 7px;
  background-color: rgba(255, 255, 255, 0.08);
  background-size: cover; background-position: center;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}
.q-meta { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.q-meta b {
  font-size: 12.5px; font-weight: 600; color: #fff; line-height: 1.25;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.q-row.active .q-meta b { color: var(--accent-ink, #ede9ff); }
.q-meta i {
  font-style: normal; font-size: 11px; color: rgba(232, 236, 250, 0.52); line-height: 1.25;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.q-dur { flex: 0 0 auto; font-size: 11px; color: rgba(232, 236, 250, 0.48); font-variant-numeric: tabular-nums; }

/* 音效 */
.eq-body { display: flex; flex-direction: column; gap: 8px; }
.eq-top { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.eq-switch {
  position: relative;
  width: 34px; height: 19px; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.1);
  padding: 0;
  flex: 0 0 auto;
  transition: background 0.18s ease, border-color 0.18s ease;
}
.eq-switch i {
  position: absolute; top: 2px; left: 2px;
  width: 13px; height: 13px; border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  transition: transform 0.18s ease;
}
.eq-switch.on { background: linear-gradient(135deg, var(--accent), var(--accent-deep)); border-color: rgba(var(--accent-rgb), 0.7); }
.eq-switch.on i { transform: translateX(15px); }
.eq-sw-label { font-size: 12px; color: rgba(232, 236, 250, 0.78); flex: 1 1 auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.eq-modes { display: inline-flex; padding: 2px; border-radius: 999px; background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.1); flex: 0 0 auto; }
.eq-mode {
  height: 22px; padding: 0 9px; border: none; border-radius: 999px;
  background: transparent; color: rgba(232, 236, 250, 0.6);
  font-size: 11px; font-weight: 600; white-space: nowrap;
}
.eq-mode.on { background: rgba(var(--accent-rgb), 0.35); color: #fff; box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.5); }
.eq-reset {
  height: 24px; padding: 0 9px; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06); color: rgba(232, 236, 250, 0.75);
  font-size: 11px; font-weight: 600; flex: 0 0 auto;
}
.eq-reset:hover { background: rgba(255, 255, 255, 0.13); color: #fff; }
.eq-presets { display: flex; flex-wrap: wrap; gap: 5px; flex: 0 0 auto; }
.eq-chip {
  height: 23px; padding: 0 9px; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.11);
  background: rgba(255, 255, 255, 0.05);
  color: rgba(232, 236, 250, 0.72);
  font-size: 11.5px; font-weight: 600; white-space: nowrap;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.eq-chip:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
.eq-chip.on {
  color: #fff;
  background: linear-gradient(135deg, rgba(var(--accent-rgb), 0.5), rgba(var(--accent-deep-rgb), 0.45));
  border-color: rgba(var(--accent-rgb), 0.75);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.14);
}
.eq-chip.mine::before { content: '★ '; font-size: 10px; opacity: 0.9; }
.eq-bands { display: flex; flex-direction: column; gap: 3px; flex: 0 0 auto; }
.eq-band { display: flex; align-items: center; gap: 8px; height: 22px; }
.eb-label { flex: 0 0 34px; font-size: 11px; color: rgba(232, 236, 250, 0.62); text-align: right; font-variant-numeric: tabular-nums; }
.m-range.eq {
  flex: 1 1 auto; width: auto;
  height: 4px;
  background: linear-gradient(to right, rgba(var(--accent-rgb), 0.55) 0%, rgba(var(--accent2-rgb), 0.55) 50%, rgba(255, 255, 255, 0.16) 50%, rgba(255, 255, 255, 0.16) 100%);
}
.m-range.eq::-webkit-slider-thumb { width: 10px; height: 10px; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5), 0 0 0 3px rgba(var(--accent-rgb), 0.22); }
.eb-val { flex: 0 0 34px; font-size: 11px; font-weight: 600; color: rgba(232, 236, 250, 0.82); font-variant-numeric: tabular-nums; }
.eb-val.zero { color: rgba(232, 236, 250, 0.38); }
.eq-save { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; margin-top: 2px; }
.eq-name {
  flex: 1 1 auto; min-width: 0;
  height: 30px; padding: 0 10px; border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  background: rgba(255, 255, 255, 0.06);
  color: #fff; font-size: 12px; font-family: inherit; outline: none;
  user-select: text;
}
.eq-name::placeholder { color: rgba(232, 236, 250, 0.38); }
.eq-name:focus { border-color: rgba(var(--accent-rgb), 0.65); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.16); }
.eq-save-btn {
  flex: 0 0 auto; height: 30px; padding: 0 12px; border-radius: 10px; border: none;
  color: #fff; font-size: 12px; font-weight: 700; white-space: nowrap;
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 70%, var(--accent2) 150%);
  box-shadow: 0 3px 10px rgba(var(--accent-deep-rgb), 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.26);
}
.eq-save-btn:hover { filter: brightness(1.08); }
</style>