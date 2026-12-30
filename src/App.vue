<template>
  <div class="app" :class="{ 'has-titlebar': hasTitlebar, 'is-max': isMaximized }" :data-skin="skin" :style="customSkinVars || undefined">
    <!-- ===== 自定义标题栏（仅桌面版 Electron，替代系统默认浅色标题栏） ===== -->
    <header v-if="hasTitlebar" class="titlebar" @dblclick="onTitlebarDblClick">
      <div class="tb-brand">
        <span class="tb-logo"><Icon name="waveform" :size="11" fill /></span>
        <span class="tb-name">Aurora Music</span>
      </div>
      <div class="tb-controls" @dblclick.stop>
        <!-- 小窗模式：打开固定在屏幕最上层的迷你窗口（歌词 + 播放控制 + 播放列表 + 音效） -->
        <button class="tb-btn tb-mini" @click="openMiniMode" title="小窗模式：置顶显示歌词与播放控制" aria-label="小窗模式">
          <Icon name="mini" :size="14" sw="1.9" />
        </button>
        <span class="tb-sep" aria-hidden="true"></span>
        <button class="tb-btn" @click="windowMinimize" title="最小化" aria-label="最小化">
          <Icon name="winMin" :size="15" sw="1.7" />
        </button>
        <button
          class="tb-btn"
          @click="windowToggleMax"
          :title="isMaximized ? '向下还原' : '最大化'"
          :aria-label="isMaximized ? '向下还原' : '最大化'"
        >
          <Icon :name="isMaximized ? 'winRestore' : 'winMax'" :size="15" sw="1.7" />
        </button>
        <button class="tb-btn close" @click="windowClose" title="关闭" aria-label="关闭">
          <Icon name="winClose" :size="15" sw="1.7" />
        </button>
      </div>
    </header>

    <!-- ===== 背景氛围层：流动光斑 + 当前封面模糊底色 ===== -->
    <div class="bg" aria-hidden="true">
      <div class="bg-cover" :style="{ backgroundImage: bgCover }"></div>
      <span class="blob blob-a"></span>
      <span class="blob blob-b"></span>
      <span class="blob blob-c"></span>
      <div class="bg-vignette"></div>
    </div>

    <!-- ===== 左侧边栏（液态玻璃） ===== -->
    <aside class="sidebar glass">
      <div class="brand">
        <div class="brand-logo"><Icon name="waveform" :size="17" fill /></div>
        <div class="brand-text">
          <b>Aurora</b>
          <span>个人音乐库</span>
        </div>
      </div>

      <nav class="nav">
        <button
          v-for="n in navItems"
          :key="n.key"
          class="nav-item"
          :class="{ active: activeNav === n.key && !keyword.trim() }"
          @click="setNav(n.key)"
        >
          <Icon :name="n.icon" :size="18" />
          <span>{{ n.label }}</span>
          <em class="nav-badge" v-if="n.count !== null">{{ n.count }}</em>
        </button>
      </nav>

      <div class="side-foot">
        <div class="side-card" @click="openDetail" title="打开歌词详情页">
          <div class="side-card-label"><span class="pulse" :class="{ on: isPlaying }"></span>正在播放</div>
          <div class="side-card-title">{{ displayTitle }}</div>
          <div class="side-card-artist">{{ displayArtist }}</div>
        </div>
        <div class="side-tools">
          <button
            class="nav-item side-set"
            :class="{ active: activeNav === 'settings' && !keyword.trim(), 'has-upd': updateBadge }"
            @click="setNav('settings')"
            :title="updateBadge ? '发现新版本 v' + update.latest + '，点击前往设置更新' : '设置'"
          >
            <Icon name="gear" :size="18" />
            <span>设置</span>
            <!-- 有新版本时只用「向上更新箭头」图标提示，不显示文字 -->
            <span class="upd-arrow" v-if="updateBadge" aria-hidden="true">
              <Icon name="upArrow" :size="11" sw="2.6" />
            </span>
          </button>
          <button
            class="side-skin-btn"
            :class="{ active: activeNav === 'skin' }"
            @click="openSkinPage"
            :title="'皮肤 · 当前：' + skinName"
          >
            <Icon name="palette" :size="18" />
            <span>皮肤</span>
          </button>
        </div>
      </div>
    </aside>

    <!-- ===== 右侧主区域 ===== -->
    <div class="main">
      <header class="topbar">
        <div class="search">
          <Icon name="search" :size="16" />
          <input v-model="keyword" placeholder="搜索歌曲、歌手、电台…" spellcheck="false" />
          <button v-if="keyword" class="search-clear" @click="keyword = ''" title="清空">
            <Icon name="close" :size="12" sw="2.2" />
          </button>
        </div>
        <div class="top-actions">
          <button class="icon-btn" :class="{ spin: loading }" @click="loadPublicSongs" title="刷新曲库">
            <Icon name="refresh" :size="17" sw="2" />
          </button>
          <div class="avatar" title="本地用户">A</div>
        </div>
      </header>

      <main class="content" ref="contentRef">
        <!-- ============ 搜索结果 ============ -->
        <template v-if="keyword.trim()">
          <div class="page-head">
            <div>
              <h1>搜索 “{{ keyword.trim() }}”</h1>
              <p class="page-sub">
                找到 {{ searchResults.length }} 首{{ searching ? '，正在继续搜索在线曲库…' : '' }}
              </p>
            </div>
          </div>

          <div class="grid" v-if="searchResults.length">
            <article
              v-for="(t, i) in searchResults"
              :key="t.audioUrl"
              class="card"
              :class="{ playing: isCurrentTrack(t) }"
              @click="onCardClick(searchResults, i, t)"
            >
              <div class="card-art">
                <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                <div v-else class="cover-fb"><Icon :name="t.isRadio ? 'radio' : 'music'" :size="30" /></div>
                <div class="card-veil"></div>
                <span class="card-src" v-if="t.source === 'audius'">Audius</span>
                <span class="card-src" v-else-if="t.source === 'jamendo'">Jamendo</span>
                <span class="card-src" v-else-if="t.source === 'netease'">网易云</span>
                <span class="card-src" v-else-if="t.source === 'qq'">QQ 音乐</span>
                <span class="card-src" v-else-if="t.source === 'radio'">电台</span>
                <span class="card-play">
                  <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                </span>
              </div>
              <div class="card-title">{{ splitName(t.name).title }}</div>
              <div class="card-artist">{{ splitName(t.name).artist }}</div>
            </article>
          </div>

          <div class="empty" v-else-if="searching">
            <div class="spinner"></div>
            <p class="empty-title">正在搜索在线曲库…</p>
          </div>
          <div class="empty" v-else>
            <div class="empty-ico"><Icon name="search" :size="30" /></div>
            <p class="empty-title">没有找到相关歌曲</p>
            <p class="empty-sub">换个关键词试试，比如 artist、love、remix</p>
          </div>
        </template>

        <!-- ============ 首页 ============ -->
        <template v-else-if="activeNav === 'home'">
          <section class="hero">
            <div class="hero-info">
              <span class="hero-tag"><span class="pulse on"></span>今日为你推荐</span>
              <h1>{{ heroInfo.title }}</h1>
              <p class="hero-artist">{{ heroInfo.artist }}</p>
              <div class="hero-actions">
                <button class="btn-primary" @click="playFromList(heroList, 0)">
                  <Icon name="play" :size="15" fill />立即播放
                </button>
                <button class="btn-ghost" @click="playRandom">随机播放</button>
              </div>
            </div>
            <div class="hero-art" @click="playFromList(heroList, 0)">
              <span class="hero-vinyl"></span>
              <div class="hero-cover">
                <img v-if="hero && hero.cover" :src="hero.cover" :alt="hero.name" />
                <div v-else class="cover-fb big"><Icon name="waveform" :size="52" fill /></div>
              </div>
            </div>
          </section>

          <section class="sec" v-if="localSongs.length">
            <div class="sec-head">
              <h2>本地音乐</h2>
              <span class="sec-sub" :title="songsDirPath">{{ localSongs.length }} 首 · {{ songsDirLabel }}</span>
              <button class="sec-play" @click="playFromList(localSongs, 0)" title="播放全部">
                <Icon name="play" :size="14" fill />
              </button>
            </div>
            <div class="grid">
              <article
                v-for="(t, i) in localSongs"
                :key="t.audioUrl"
                class="card"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(localSongs, i, t)"
              >
                <div class="card-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon :name="t.isRadio ? 'radio' : 'music'" :size="30" /></div>
                  <div class="card-veil"></div>
                  <span class="card-src">本地</span>
                  <span class="card-play">
                    <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                  </span>
                </div>
                <div class="card-title">{{ splitName(t.name).title }}</div>
                <div class="card-artist">{{ splitName(t.name).artist }}</div>
              </article>
            </div>
          </section>

          <section class="sec">
            <div class="sec-head">
              <h2>Audius 热门趋势</h2>
              <span class="sec-sub">免费开放曲库 · 无需登录</span>
              <button class="sec-play" v-if="audiusTrending.length" @click="playFromList(audiusTrending, 0)" title="播放全部">
                <Icon name="play" :size="14" fill />
              </button>
            </div>
            <div class="grid" v-if="audiusTrending.length">
              <article
                v-for="(t, i) in audiusTrending.slice(0, 15)"
                :key="t.audioUrl"
                class="card"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(audiusTrending, i, t)"
              >
                <div class="card-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon :name="t.isRadio ? 'radio' : 'music'" :size="30" /></div>
                  <div class="card-veil"></div>
                  <span class="card-src">Audius</span>
                  <span class="card-play">
                    <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                  </span>
                </div>
                <div class="card-title">{{ splitName(t.name).title }}</div>
                <div class="card-artist">{{ splitName(t.name).artist }}</div>
              </article>
            </div>
            <div class="loading-tip" v-else>
              <div class="spinner"></div>
              <span>{{ loading ? '正在加载 Audius 曲库…' : 'Audius 暂时没有返回歌曲，点右上角刷新重试' }}</span>
            </div>
          </section>

          <section class="sec" v-if="jamendoLoading || jamendoTrending.length">
            <div class="sec-head">
              <h2>Jamendo 热门推荐</h2>
              <span class="sec-sub">CC 授权曲库 · 免费开放</span>
              <button class="sec-play" v-if="jamendoTrending.length" @click="playFromList(jamendoTrending, 0)" title="播放全部">
                <Icon name="play" :size="14" fill />
              </button>
            </div>
            <div class="grid" v-if="jamendoTrending.length">
              <article
                v-for="(t, i) in jamendoTrending.slice(0, 15)"
                :key="t.audioUrl"
                class="card"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(jamendoTrending, i, t)"
              >
                <div class="card-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon :name="t.isRadio ? 'radio' : 'music'" :size="30" /></div>
                  <div class="card-veil"></div>
                  <span class="card-src">Jamendo</span>
                  <span class="card-play">
                    <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                  </span>
                </div>
                <div class="card-title">{{ splitName(t.name).title }}</div>
                <div class="card-artist">{{ splitName(t.name).artist }}</div>
              </article>
            </div>
            <div class="loading-tip" v-else>
              <div class="spinner"></div>
              <span>正在加载 Jamendo 曲库…</span>
            </div>
          </section>

          <section class="sec" v-if="neteaseLoading || neteaseTrending.length">
            <div class="sec-head">
              <h2>网易云热歌榜</h2>
              <span class="sec-sub">网易云音乐 · 官方榜单</span>
              <button class="sec-play" v-if="neteaseTrending.length" @click="playFromList(neteaseTrending, 0)" title="播放全部">
                <Icon name="play" :size="14" fill />
              </button>
            </div>
            <div class="grid" v-if="neteaseTrending.length">
              <article
                v-for="(t, i) in neteaseTrending.slice(0, 15)"
                :key="t.audioUrl"
                class="card"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(neteaseTrending, i, t)"
              >
                <div class="card-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon name="cloud" :size="30" /></div>
                  <div class="card-veil"></div>
                  <span class="card-src">网易云</span>
                  <span class="card-play">
                    <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                  </span>
                </div>
                <div class="card-title">{{ splitName(t.name).title }}</div>
                <div class="card-artist">{{ splitName(t.name).artist }}</div>
              </article>
            </div>
            <div class="loading-tip" v-else>
              <div class="spinner"></div>
              <span>正在加载网易云热歌榜…</span>
            </div>
          </section>

          <section class="sec" v-if="qqLoading || qqTrending.length">
            <div class="sec-head">
              <h2>QQ 音乐热歌榜</h2>
              <span class="sec-sub">QQ 音乐 · 官方榜单</span>
              <button class="sec-play" v-if="qqTrending.length" @click="playFromList(qqTrending, 0)" title="播放全部">
                <Icon name="play" :size="14" fill />
              </button>
            </div>
            <div class="grid" v-if="qqTrending.length">
              <article
                v-for="(t, i) in qqTrending.slice(0, 15)"
                :key="t.audioUrl"
                class="card"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(qqTrending, i, t)"
              >
                <div class="card-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon name="note" :size="30" /></div>
                  <div class="card-veil"></div>
                  <span class="card-src">QQ 音乐</span>
                  <span class="card-play">
                    <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                  </span>
                </div>
                <div class="card-title">{{ splitName(t.name).title }}</div>
                <div class="card-artist">{{ splitName(t.name).artist }}</div>
              </article>
            </div>
            <div class="loading-tip" v-else>
              <div class="spinner"></div>
              <span>正在加载 QQ 音乐热歌榜…</span>
            </div>
          </section>

          <section class="sec" v-if="radioLoading || radioStations.length">
            <div class="sec-head">
              <h2>网络电台</h2>
              <span class="sec-sub">Radio Browser · 全球直播电台</span>
              <button class="sec-play" v-if="radioStations.length" @click="playFromList(radioStations, 0)" title="播放全部">
                <Icon name="play" :size="14" fill />
              </button>
            </div>
            <div class="grid" v-if="radioStations.length">
              <article
                v-for="(t, i) in radioStations.slice(0, 10)"
                :key="t.audioUrl"
                class="card"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(radioStations, i, t)"
              >
                <div class="card-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon name="radio" :size="30" /></div>
                  <div class="card-veil"></div>
                  <span class="card-src">电台</span>
                  <span class="card-play">
                    <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                  </span>
                </div>
                <div class="card-title">{{ splitName(t.name).title }}</div>
                <div class="card-artist">{{ splitName(t.name).artist }}</div>
              </article>
            </div>
            <div class="loading-tip" v-else>
              <div class="spinner"></div>
              <span>正在加载网络电台…</span>
            </div>
          </section>

          <section class="sec" v-if="recentSongs.length">
            <div class="sec-head">
              <h2>继续收听</h2>
              <span class="sec-sub">最近播放</span>
            </div>
            <div class="grid">
              <article
                v-for="(t, i) in recentSongs.slice(0, 10)"
                :key="t.audioUrl"
                class="card"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(recentSongs, i, t)"
              >
                <div class="card-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon :name="t.isRadio ? 'radio' : 'music'" :size="30" /></div>
                  <div class="card-veil"></div>
                  <span class="card-play">
                    <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                  </span>
                </div>
                <div class="card-title">{{ splitName(t.name).title }}</div>
                <div class="card-artist">{{ splitName(t.name).artist }}</div>
              </article>
            </div>
          </section>
        </template>

        <!-- ============ 皮肤 ============ -->
        <template v-else-if="activeNav === 'skin'">
          <div class="page-head">
            <div>
              <h1>皮肤</h1>
              <p class="page-sub">选择内置主题，或自定义专属配色；自定义皮肤保存在本机，并会随配置文件一起导出迁移到新电脑</p>
            </div>
            <div class="page-actions">
              <span class="skin-cur-badge"><Icon name="palette" :size="13" />当前：{{ skinName }}</span>
            </div>
          </div>

          <div class="skin-page">
            <!-- 内置皮肤 -->
            <section class="skin-card glass">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="palette" :size="16" /> 内置皮肤</div>
                <div class="set-card-sub">7 款内置配色，点击卡片立即应用</div>
              </div>
              <div class="skin-page-grid">
                <button
                  v-for="s in skinOptions"
                  :key="s.id"
                  class="skin-card-tile"
                  :class="{ active: skin === s.id }"
                  @click="applySkin(s.id)"
                  :title="'应用皮肤「' + s.name + '」'"
                >
                  <span class="skin-prev big" :style="{ background: s.sw }"><i></i></span>
                  <span class="skin-page-tile-row">
                    <span class="skin-page-tile-name">{{ s.name }}</span>
                    <span v-if="skin === s.id" class="skin-use-tag"><Icon name="check" :size="10" sw="2.8" />使用中</span>
                  </span>
                </button>
              </div>
            </section>

            <!-- 自定义皮肤列表 -->
            <section class="skin-card glass">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="sparkles" :size="16" /> 我的自定义皮肤</div>
                <div class="set-card-sub">点击卡片应用；也可以编辑配色或删除，自定义皮肤保存在本机</div>
              </div>
              <div v-if="customSkins.length" class="skin-page-grid">
                <div
                  v-for="c in customSkins"
                  :key="c.id"
                  class="skin-card-tile custom"
                  :class="{ active: skin === c.id }"
                  role="button"
                  tabindex="0"
                  @click="applySkin(c.id)"
                  @keydown.enter="applySkin(c.id)"
                >
                  <span class="skin-prev big" :style="{ background: skinPreviewBg(c) }"><i></i></span>
                  <span class="skin-page-tile-row">
                    <span class="skin-page-tile-name">{{ c.name }}</span>
                    <span v-if="skin === c.id" class="skin-use-tag"><Icon name="check" :size="10" sw="2.8" />使用中</span>
                  </span>
                  <span class="skin-tile-ops">
                    <button class="skin-op-btn" @click.stop="editCustomSkin(c)" title="编辑此皮肤">编辑</button>
                    <button class="skin-op-btn danger" @click.stop="deleteCustomSkin(c.id)" :title="deletingSkinId === c.id ? '再点一次确认删除' : '删除此皮肤'">
                      {{ deletingSkinId === c.id ? '确认删除' : '删除' }}
                    </button>
                  </span>
                </div>
              </div>
              <div v-else class="skin-empty">还没有自定义皮肤，在下方编辑器选择喜欢的颜色创建一个吧</div>
            </section>

            <!-- 自定义皮肤编辑器 -->
            <section class="skin-card glass" id="skin-editor">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="plus" :size="16" /> {{ customDraft.id ? '编辑自定义皮肤' : '创建自定义皮肤' }}</div>
                <div class="set-card-sub">选择主色、辅色与底色即可生成整套配色（背景光斑、按钮、滑块与高亮同步变化）</div>
              </div>
              <div class="skin-editor">
                <div class="skin-editor-preview" :style="skinPreviewStyle">
                  <span class="sep-pv-orb"></span>
                  <div class="sep-pv-card">
                    <span class="sep-pv-logo"><Icon name="waveform" :size="14" fill /></span>
                    <div class="sep-pv-lines">
                      <b>{{ (customDraft.name || '我的皮肤').slice(0, 12) }}</b>
                      <i></i>
                      <i></i>
                    </div>
                    <span class="sep-pv-play"><Icon name="play" :size="13" fill /></span>
                  </div>
                </div>
                <div class="skin-editor-fields">
                  <label class="skin-field">
                    <span>皮肤名称</span>
                    <input class="skin-input" v-model="customDraft.name" maxlength="12" placeholder="例如：星夜紫" spellcheck="false" />
                  </label>
                  <div class="skin-color-row">
                    <label class="skin-color-field">
                      <span>主色</span>
                      <span class="skin-color-box">
                        <input type="color" :value="draftColor('accent', '#a78bfa')" @input="customDraft.accent = $event.target.value" aria-label="主色" />
                        <input class="skin-hex-input" v-model="customDraft.accent" maxlength="7" spellcheck="false" aria-label="主色十六进制值" />
                      </span>
                    </label>
                    <label class="skin-color-field">
                      <span>辅色</span>
                      <span class="skin-color-box">
                        <input type="color" :value="draftColor('accent2', '#22d3ee')" @input="customDraft.accent2 = $event.target.value" aria-label="辅色" />
                        <input class="skin-hex-input" v-model="customDraft.accent2" maxlength="7" spellcheck="false" aria-label="辅色十六进制值" />
                      </span>
                    </label>
                    <label class="skin-color-field">
                      <span>底色</span>
                      <span class="skin-color-box">
                        <input type="color" :value="draftColor('bg', '#0b0c18')" @input="customDraft.bg = $event.target.value" aria-label="底色" />
                        <input class="skin-hex-input" v-model="customDraft.bg" maxlength="7" spellcheck="false" aria-label="底色十六进制值" />
                      </span>
                    </label>
                  </div>
                  <div class="skin-editor-actions">
                    <button class="skin-btn primary" @click="saveCustomSkin">{{ customDraft.id ? '保存并应用' : '创建并应用' }}</button>
                    <button v-if="customDraft.id" class="skin-btn ghost" @click="cancelEditCustomSkin">取消编辑</button>
                    <button class="skin-btn ghost" @click="resetCustomDraft">重置配色</button>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </template>

        <!-- ============ 设置 ============ -->
        <template v-else-if="activeNav === 'settings'">
          <div class="page-head">
            <div>
              <h1>设置</h1>
              <p class="page-sub">账号登录、Jamendo 音乐源、本地音乐文件夹、配置迁移与软件更新都集中在这里（皮肤在侧栏「皮肤」页面，默认音质在播放栏的「音质」按钮）</p>
            </div>
          </div>

          <div class="set-wrap">
            <section class="set-card glass">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="cloud" :size="16" /> 账号与音乐源</div>
                <div class="set-card-sub">登录后按账号自身权益获取更高音质 / VIP 曲目，凭证只保存在本机 AuroraData\settings.json；QQ 音乐 / 网易云默认音质在底部播放栏的「音质」按钮里选择</div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name"><span class="set-dot netease"></span>网易云音乐</div>
                  <div class="set-row-desc">{{ neteaseAccount.loggedIn ? '已登录：' + (neteaseAccount.nick || '网易云用户') : '未登录 · 扫码登录后可使用账号权益' }}</div>
                </div>
                <div class="set-row-actions">
                  <button v-if="neteaseAccount.loggedIn" class="set-btn ghost" @click="logoutNetease">退出登录</button>
                  <button class="set-btn primary" @click="openNeteaseLoginDialog">{{ neteaseAccount.loggedIn ? '管理账号' : '扫码登录' }}</button>
                </div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name"><span class="set-dot qq"></span>QQ 音乐</div>
                  <div class="set-row-desc">{{ qqAccount.loggedIn ? '已登录：' + (qqAccount.nick || 'QQ 音乐用户') : '未登录 · 支持手机 QQ 扫码或微信扫码登录' }}</div>
                </div>
                <div class="set-row-actions">
                  <button v-if="qqAccount.loggedIn" class="set-btn ghost" @click="logoutQq">退出登录</button>
                  <button class="set-btn primary" @click="openQqLoginDialog">{{ qqAccount.loggedIn ? '管理账号' : '扫码登录' }}</button>
                </div>
              </div>
              </section>

            <section class="set-card glass">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="music" :size="16" /> Jamendo 音乐源</div>
                <div class="set-card-sub">Jamendo 是免费开放（CC 授权）的音乐曲库。到 Jamendo 开发者门户创建应用后，把应用详情里的 Client ID 填在下面即可使用；留空保存会恢复默认内置的 Client ID，非商业免费额度约每月 3.5 万次请求</div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name">Client ID</div>
                  <div class="set-row-desc">当前使用：<b class="set-strong">{{ jamendoClientId || '未设置' }}</b></div>
                </div>
                <div class="set-row-actions set-jm-form">
                  <input class="jm-input set-jm-input" v-model="jamendoKeyInput" placeholder="例如 48163958" spellcheck="false" @keyup.enter="saveJamendoKey" />
                  <button class="set-btn primary" @click="saveJamendoKey">保存并刷新</button>
                </div>
              </div>
            </section>

            <section class="set-card glass">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="folder" :size="16" /> 本地音乐</div>
                <div class="set-card-sub">选择本机的音乐文件夹，自动扫描其中的音频、同名 .lrc 歌词与封面（支持子文件夹）</div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name">音乐文件夹</div>
                  <div class="set-row-desc" :title="songsDirPath">
                    <template v-if="songsDirPath"><b class="set-strong">{{ songsDirPath }}</b>（{{ localSongs.length }} 首）</template>
                    <template v-else>尚未选择音乐文件夹</template>
                  </div>
                </div>
                <div class="set-row-actions">
                  <button class="set-btn primary" :disabled="!desktop || !desktop.pickSongsDir" @click="pickSongsFolder">选择音乐文件夹</button>
                </div>
              </div>
            </section>

            <section class="set-card glass">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="download" :size="16" /> 配置文件</div>
                <div class="set-card-sub">导出皮肤（含自定义皮肤）、均衡器与自定义音效、Jamendo Client ID、默认音质、更新通道、音乐文件夹等设置（不含登录凭证），换电脑时导入即可恢复</div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name">导出配置</div>
                  <div class="set-row-desc">把当前设置保存为一个 JSON 配置文件，用于备份或迁移到新电脑</div>
                </div>
                <div class="set-row-actions">
                  <button class="set-btn primary" :disabled="!desktop || !desktop.exportConfig" @click="exportUserConfig">导出配置</button>
                </div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name">导入配置</div>
                  <div class="set-row-desc">选择之前导出的配置文件，自动恢复设置并刷新界面</div>
                </div>
                <div class="set-row-actions">
                  <button class="set-btn primary" :disabled="!desktop || !desktop.importConfig" @click="importUserConfig">导入配置</button>
                </div>
              </div>
            </section>

            <section class="set-card glass">
              <div class="set-card-head">
                <div class="set-card-title"><Icon name="refresh" :size="16" /> 软件更新</div>
                <div class="set-card-sub">稳定版从源码仓库 Releases 获取正式更新，Beta 版从 aurora-music-updates 获取测试更新；新版本优先用热补丁，改动主程序时自动改为下载完整安装包</div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name">更新通道 <span class="set-ver" :class="{ custom: updateChannel !== 'stable' && updateChannel !== 'beta' }">{{ updateChannelLabel }}</span></div>
                  <div class="set-row-desc">稳定版：Abracadabra-sthd/aurora-music · Beta 版：Abracadabra-sthd/aurora-music-updates；切换后会自动重新检查更新</div>
                </div>
                <div class="set-row-actions">
                  <div class="upd-channel" role="group" aria-label="更新通道">
                    <button
                      class="upd-ch-btn"
                      :class="{ active: updateChannel === 'stable' }"
                      :disabled="!desktop || updateChannelBusy"
                      @click="setUpdateChannel('stable')"
                    >稳定版</button>
                    <button
                      class="upd-ch-btn beta"
                      :class="{ active: updateChannel === 'beta' }"
                      :disabled="!desktop || updateChannelBusy"
                      @click="setUpdateChannel('beta')"
                    >Beta 版</button>
                  </div>
                </div>
              </div>
              <div class="set-row">
                <div class="set-row-info">
                  <div class="set-row-name">当前版本 <span class="set-ver">v{{ appVersion || '—' }}</span><span v-if="appHot" class="set-hot-tag" title="当前界面由热补丁提供，未重新安装即完成升级">热补丁</span></div>
                  <div class="set-row-desc">
                    <template v-if="update.status === 'available'">发现新版本 <b>v{{ update.latest }}</b>，点击右侧按钮查看更新内容并更新</template>
                    <template v-else-if="update.status === 'checking' || update.status === 'idle'">正在检查更新…</template>
                    <template v-else-if="update.status === 'downloading'">正在下载{{ update.hot ? '热补丁' : '' }} v{{ update.latest }}… {{ Math.round((update.progress || 0) * 100) }}%</template>
                    <template v-else-if="update.status === 'applying'">热补丁已应用，正在切换到 v{{ update.latest }}…</template>
                    <template v-else-if="update.status === 'verifying'">正在校验安装包完整性…</template>
                    <template v-else-if="update.status === 'installing'">正在安装并重启…</template>
                    <template v-else-if="update.status === 'ready'">新版本 v{{ update.latest }} 已下载完成，点击右侧按钮立即安装</template>
                    <template v-else-if="update.status === 'latest'">已是最新版本</template>
                    <template v-else-if="update.status === 'error'">检查更新失败：{{ update.message || '网络异常' }}</template>
                    <template v-else-if="update.status === 'unconfigured'">尚未配置更新源</template>
                    <template v-else>尚未检查更新</template>
                  </div>
                </div>
                <div class="set-row-actions">
                  <button class="set-btn primary" :disabled="!desktop" @click="openUpdateDialog">{{ update.status === 'available' ? '查看更新' : '检查更新' }}</button>
                </div>
              </div>
            </section>
          </div>
        </template>

        <!-- ============ QQ 音乐（已登录：今日为你推荐；未登录时走下方通用列表显示热歌榜） ============ -->
        <template v-else-if="activeNav === 'qq' && !keyword.trim() && qqAccount.loggedIn">
          <div class="page-head">
            <div>
              <h1>{{ qqPlaylistView ? qqPlaylistView.title : 'QQ 音乐' }}</h1>
              <p class="page-sub">
                <template v-if="qqPlaylistView">{{ qqPlaylistLoading ? '正在加载歌单…' : (qqPlaylistView.desc || `QQ 音乐歌单 · ${qqPlaylistView.songs.length} 首歌曲，点歌名即可播放`) }}</template>
                <template v-else>Hi {{ qqAccount.nick || 'QQ 音乐用户' }}，今日为你推荐 · 内容来自你的 QQ 音乐账号</template>
              </p>
            </div>
            <div class="page-actions">
              <template v-if="qqPlaylistView">
                <button class="btn-ghost" @click="closeQqPlaylist"><Icon name="prev" :size="14" />返回推荐</button>
                <button class="btn-primary" v-if="qqPlaylistView.songs.length" @click="playFromList(qqPlaylistView.songs, 0)">
                  <Icon name="play" :size="14" fill />播放全部
                </button>
              </template>
              <template v-else>
                <button class="btn-ghost" :disabled="qqHomeLoading" @click="loadQqHome()">
                  <Icon name="refresh" :size="14" />{{ qqHomeLoading ? '加载中…' : '刷新推荐' }}
                </button>
                <button class="btn-primary" v-if="qqTrending.length" @click="playFromList(qqTrending, 0)">
                  <Icon name="play" :size="14" fill />播放今日好歌
                </button>
              </template>
            </div>
          </div>

          <!-- 歌单详情（点击推荐歌单 /「每日30首」后进入） -->
          <template v-if="qqPlaylistView">
            <div class="loading-tip" v-if="qqPlaylistLoading">
              <div class="spinner"></div>
              <span>正在加载歌单…</span>
            </div>
            <div class="empty" v-else-if="qqPlaylistView.error">
              <div class="empty-ico"><Icon name="note" :size="32" /></div>
              <p class="empty-title">{{ qqPlaylistView.kind === 'guess' ? '猜你喜欢暂时打不开' : qqPlaylistView.kind === 'album' ? '这个节目暂时打不开' : '这个歌单暂时打不开' }}</p>
              <p class="empty-sub">{{ qqPlaylistView.error }}</p>
              <div class="empty-actions">
                <button class="btn-primary" @click="retryQqView()">重试</button>
                <button class="btn-ghost" @click="closeQqPlaylist">返回推荐</button>
              </div>
            </div>
            <!-- 有声节目（分集）：沿用卡片列表 -->
            <div class="qq-songs" v-else-if="qqPlaylistView.kind === 'album'">
              <article
                v-for="(t, i) in qqPlaylistView.songs"
                :key="t.audioUrl"
                class="qq-song"
                :class="{ playing: isCurrentTrack(t) }"
                @click="onCardClick(qqPlaylistView.songs, i, t)"
              >
                <div class="qq-song-art">
                  <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                  <div v-else class="cover-fb"><Icon name="music" :size="18" /></div>
                  <span class="qq-song-play"><Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="13" fill /></span>
                </div>
                <div class="qq-song-info">
                  <div class="qq-song-name">{{ splitName(t.name).title }}</div>
                  <div class="qq-song-artist">{{ qqEpisodeArtist(t) }}<template v-if="t.duration"> · {{ formatTime(t.duration) }}</template></div>
                </div>
              </article>
            </div>
            <!-- 歌单详细列表（表格式：歌名/歌手 · 喜欢 · 专辑 · 时长） -->
            <div class="pld" v-else>
              <div class="pld-head">
                <div class="pld-h-main">歌名/歌手</div>
                <div class="pld-h-fav"></div>
                <div class="pld-h-album">专辑</div>
                <div class="pld-h-time">时长</div>
              </div>
              <div class="pld-body">
                <article
                  v-for="(t, i) in qqPlaylistView.songs"
                  :key="t.audioUrl"
                  class="pld-row"
                  :class="{ playing: isCurrentTrack(t) }"
                  @click="onCardClick(qqPlaylistView.songs, i, t)"
                >
                  <div class="pld-main">
                    <div class="pld-art">
                      <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                      <div v-else class="cover-fb"><Icon name="music" :size="18" /></div>
                      <span class="pld-play"><Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="14" fill /></span>
                    </div>
                    <div class="pld-info">
                      <div class="pld-title">
                        <span class="pld-name">{{ splitName(t.name).title }}</span>
                        <span class="pld-tag" v-for="tag in t.qqTags" :key="tag" :class="pldTagClass(tag)">{{ tag }}</span>
                      </div>
                      <div class="pld-artist" :title="splitName(t.name).artist">{{ splitName(t.name).artist || '未知歌手' }}</div>
                    </div>
                  </div>
                  <div class="pld-fav">
                    <button
                      class="pld-favbtn"
                      :class="{ liked: isLikedTrack(t) }"
                      :title="isLikedTrack(t) ? '取消喜欢' : '喜欢'"
                      @click.stop="toggleLikeTrack(t)"
                    >
                      <Icon name="heart" :size="17" :fill="isLikedTrack(t)" />
                    </button>
                  </div>
                  <div class="pld-album" :title="t.album">{{ t.album || '—' }}</div>
                  <div class="pld-time">{{ t.duration ? formatTime(t.duration) : '--:--' }}</div>
                </article>
              </div>
            </div>
          </template>

          <!-- 今日为你推荐首页 -->
          <template v-else>
            <div class="loading-tip" v-if="qqHomeLoading && !qqHome">
              <div class="spinner"></div>
              <span>正在获取你的 QQ 音乐推荐…</span>
            </div>
            <div class="empty" v-else-if="!qqHome">
              <div class="empty-ico"><Icon name="note" :size="32" /></div>
              <p class="empty-title">QQ 音乐推荐加载失败</p>
              <p class="empty-sub">{{ qqHomeError || '请检查网络后重试' }}</p>
              <div class="empty-actions">
                <button class="btn-primary" @click="loadQqHome()">重试</button>
                <button class="btn-ghost" @click="loadQqHot()">改看热歌榜</button>
              </div>
            </div>
            <div class="qq-home" v-else>
              <template v-for="sh in qqHome.shelves" :key="sh.kind + '-' + sh.id">
                <!-- 顶部主题卡：听听歌 / 每日30首 / 新歌推荐 / 音乐搭子 / 百万收藏 … -->
                <section class="qq-hero" v-if="sh.kind === 'hero'">
                  <div class="qq-hero-head" v-if="sh.title && sh.title.indexOf('为你推荐') === -1">{{ sh.title }}</div>
                  <div class="qq-hero-row">
                    <article
                      class="qq-hero-card"
                      v-for="c in sh.items.slice(0, 8)"
                      :key="c.type + '-' + c.id + '-' + c.title"
                      @click="onQqHeroClick(c)"
                    >
                      <div class="qq-hero-art">
                        <img v-if="c.cover" :src="c.cover" :alt="c.title" loading="lazy" @error="c.cover = ''" />
                        <div v-else class="cover-fb"><Icon name="music" :size="26" /></div>
                      </div>
                      <div class="qq-hero-name">{{ c.title }}</div>
                      <div class="qq-hero-sub" v-if="c.subtitle">{{ c.subtitle }}</div>
                    </article>
                  </div>
                </section>

                <!-- 歌曲推荐：这是你的今日好歌 … -->
                <section class="sec" v-else-if="sh.kind === 'songs' && sh.songs.length">
                  <div class="sec-head">
                    <h2>{{ sh.title }}</h2>
                    <span class="sec-sub">根据你的听歌口味推荐</span>
                    <button class="sec-play" @click="playFromList(sh.songs, 0)" title="播放全部">
                      <Icon name="play" :size="14" fill />
                    </button>
                  </div>
                  <div class="qq-songs">
                    <article
                      v-for="(t, i) in sh.songs"
                      :key="sh.id + '-' + t.audioUrl"
                      class="qq-song"
                      :class="{ playing: isCurrentTrack(t) }"
                      @click="onCardClick(sh.songs, i, t)"
                    >
                      <div class="qq-song-art">
                        <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                        <div v-else class="cover-fb"><Icon name="music" :size="18" /></div>
                        <span class="qq-song-play"><Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="13" fill /></span>
                      </div>
                      <div class="qq-song-info">
                        <div class="qq-song-name">
                          <span class="qq-song-title">{{ splitName(t.name).title }}</span>
                          <span class="qq-badge" v-if="t.qqTag">{{ t.qqTag }}</span>
                        </div>
                        <div class="qq-song-artist">{{ splitName(t.name).artist }}</div>
                      </div>
                    </article>
                  </div>
                </section>

                <!-- 推荐歌单：你的私荐歌单 / 你的歌单宝藏库 / 歌单遨游指南 … -->
                <section class="sec" v-else-if="sh.kind === 'playlists' && sh.items.length">
                  <div class="sec-head">
                    <h2>{{ sh.title }}</h2>
                    <span class="sec-sub">点开歌单即可播放</span>
                  </div>
                  <div class="qq-pl-grid">
                    <article class="qq-pl" v-for="p in sh.items" :key="'pl-' + sh.id + '-' + p.id" @click="openQqPlaylist(p)">
                      <div class="qq-pl-art">
                        <img v-if="p.cover" :src="p.cover" :alt="p.title" loading="lazy" @error="p.cover = ''" />
                        <div v-else class="cover-fb"><Icon name="note" :size="26" /></div>
                        <div class="card-veil"></div>
                        <span class="qq-pl-cnt" v-if="p.cntText"><Icon name="play" :size="10" fill />{{ p.cntText }}</span>
                      </div>
                      <div class="qq-pl-name">{{ p.title }}</div>
                      <div class="qq-pl-sub" v-if="p.rcmd">{{ p.rcmd }}</div>
                    </article>
                  </div>
                </section>

                <!-- 热门节目（有声书 / 播客 / 广播剧）：点开即可查看分集并播放 -->
                <section class="sec" v-else-if="sh.kind === 'podcasts' && sh.items.length">
                  <div class="sec-head">
                    <h2>{{ sh.title }}</h2>
                    <span class="sec-sub">有声节目 · 点开即可选集播放</span>
                  </div>
                  <div class="qq-pl-grid">
                    <article
                      class="qq-pl"
                      v-for="p in sh.items"
                      :key="'pod-' + sh.id + '-' + p.id"
                      @click="openQqAlbum(p)"
                    >
                      <div class="qq-pl-art">
                        <img v-if="p.cover" :src="p.cover" :alt="p.title" loading="lazy" @error="p.cover = ''" />
                        <div v-else class="cover-fb"><Icon name="radio" :size="26" /></div>
                        <div class="card-veil"></div>
                        <span class="qq-pl-cnt" v-if="p.cntText"><Icon name="radio" :size="10" />{{ p.cntText }}</span>
                      </div>
                      <div class="qq-pl-name">{{ p.title }}</div>
                    </article>
                  </div>
                </section>
              </template>
            </div>
          </template>
        </template>

        <!-- ============ 发现 / 本地 / 最近播放 ============ -->
        <template v-else>
          <div class="page-head">
            <div>
              <h1>{{ listTitle }}</h1>
              <p class="page-sub" :title="songsDirPath">{{ listSub }}</p>
            </div>
            <div class="page-actions">
              <template v-if="activeNav === 'radio'">
                <button class="btn-ghost" :class="{ 'is-active': radioScope === 'global' }" @click="setRadioScope('global')">全球热门</button>
                <button class="btn-ghost" :class="{ 'is-active': radioScope === 'cn' }" @click="setRadioScope('cn')">中国电台</button>
              </template>
              <button class="btn-primary" v-if="currentList.length" @click="playFromList(currentList, 0)">
                <Icon name="play" :size="14" fill />播放全部
              </button>
            </div>
          </div>

          <div class="grid" v-if="currentList.length">
            <article
              v-for="(t, i) in currentList"
              :key="t.audioUrl"
              class="card"
              :class="{ playing: isCurrentTrack(t) }"
              @click="onCardClick(currentList, i, t)"
            >
              <div class="card-art">
                <img v-if="t.cover" :src="t.cover" :alt="t.name" loading="lazy" @error="t.cover = ''" />
                <div v-else class="cover-fb"><Icon :name="t.isRadio ? 'radio' : 'music'" :size="30" /></div>
                <div class="card-veil"></div>
                <span class="card-src" v-if="t.source === 'audius'">Audius</span>
                <span class="card-src" v-else-if="t.source === 'jamendo'">Jamendo</span>
                <span class="card-src" v-else-if="t.source === 'netease'">网易云</span>
                <span class="card-src" v-else-if="t.source === 'qq'">QQ 音乐</span>
                <span class="card-src" v-else-if="t.source === 'radio'">电台</span>
                <span class="card-src" v-else-if="t.source === 'local'">本地</span>
                <span class="card-play">
                  <Icon :name="isCurrentTrack(t) && isPlaying ? 'pause' : 'play'" :size="17" fill />
                </span>
              </div>
              <div class="card-title">{{ splitName(t.name).title }}</div>
              <div class="card-artist">{{ splitName(t.name).artist }}</div>
            </article>
          </div>

          <div class="empty" v-else>
            <div class="empty-ico"><Icon name="music" :size="32" /></div>
            <p class="empty-title">{{ emptyTitle }}</p>
            <p class="empty-sub">{{ emptySub }}</p>
          </div>
        </template>
      </main>
    </div>

    <!-- ===== 底部播放器（悬浮玻璃条） ===== -->
    <footer class="player glass">
      <audio
        ref="audioRef"
        crossorigin="anonymous"
        @timeupdate="onTimeUpdate"
        @loadedmetadata="onLoadedMetadata"
        @ended="handleEnded"
        @error="onAudioError"
      ></audio>

      <div class="pl-left">
        <div class="pl-cover" @click="openDetail" title="打开歌词详情页">
          <img v-if="currentCover" :src="currentCover" alt="封面" />
          <div v-else class="cover-fb"><Icon name="music" :size="20" /></div>
        </div>
        <div class="pl-info">
          <div class="pl-title">{{ displayTitle }}</div>
          <div class="pl-artist">{{ displayArtist }}</div>
        </div>
        <button class="icon-btn heart" :class="{ liked: isLiked }" @click="toggleLike" title="喜欢">
          <Icon name="heart" :size="18" :fill="isLiked" />
        </button>
      </div>

      <div class="pl-center">
        <div class="pl-btns">
          <!-- 播放顺序按钮：合并到「上一首」左侧（原来这里只是一个随机开关，和右侧的播放顺序按钮重复）；点击循环切换 列表循环 → 单曲循环 → 随机播放 → 顺序播放 -->
          <button
            class="ctrl-btn order-btn"
            :class="{ on: playMode !== 'loop' }"
            @click="cyclePlayMode"
            :title="'播放顺序：' + playModeLabel + '（点击切换）'"
            :aria-label="'播放顺序：' + playModeLabel"
          >
            <Icon :name="playModeIcon" :size="17" sw="1.9" />
          </button>
          <button class="ctrl-btn big" @click="prevSong" title="上一首">
            <Icon name="prev" :size="20" fill />
          </button>
          <button class="ctrl-play" @click="togglePlay" :title="isPlaying ? '暂停' : '播放'">
            <Icon :name="isPlaying ? 'pause' : 'play'" :size="19" fill />
          </button>
          <button class="ctrl-btn big" @click="nextSong()" title="下一首">
            <Icon name="next" :size="20" fill />
          </button>
          <!-- 音量调节合并到静音按钮：点击=静音/取消静音，悬停弹出竖向音量条，滚轮也能直接调 -->
          <div class="vol-merge">
            <button
              class="ctrl-btn"
              :class="{ on: muted || volume === 0 }"
              @click="toggleMute"
              @wheel.prevent="onVolWheel"
              :title="(muted || volume === 0 ? '取消静音' : '静音') + '（悬停/滚轮调节音量）'"
            >
              <Icon :name="muted || volume === 0 ? 'mute' : 'volume'" :size="17" sw="1.9" />
            </button>
            <div class="vol-pop glass">
              <span class="vol-tip">{{ muted || volume === 0 ? '静音' : Math.round(volume * 100) + '%' }}</span>
              <input
                class="vol-range vert"
                type="range"
                min="0"
                max="1"
                step="0.01"
                :value="muted ? 0 : volume"
                :style="{ '--p': ((muted ? 0 : volume) * 100) + '%' }"
                aria-label="音量"
                @input="onVolInput"
              />
            </div>
          </div>
        </div>
        <div class="pl-prog">
          <span class="time">{{ formatTime(currentTime) }}</span>
          <input
            class="prog"
            type="range"
            min="0"
            :max="duration || 0"
            step="0.1"
            :value="currentTime"
            :style="{ '--p': progressPct + '%' }"
            :disabled="!currentSong || !duration"
            @input="seekAudio"
          />
          <span class="time">{{ currentSong && currentSong.isRadio ? '直播' : formatTime(duration) }}</span>
        </div>
      </div>

      <div class="pl-right">
        <!-- 音质：QQ 音乐 / 网易云播放时点开选择音质；其他音源只显示当前音源的音质 -->
        <button
          v-if="qualityEditable"
          class="pill-btn q-btn"
          :class="{ open: showQuality }"
          @click="toggleQualityPop"
          :title="qualityBtnTitle"
          aria-label="音质"
        >
          <Icon name="waveform" :size="15" sw="1.9" /><span class="q-pill-text">{{ qualityPillText }}</span><Icon name="down" :size="12" sw="2.2" class="q-caret" :class="{ up: showQuality }" />
        </button>
        <span v-else class="pill-btn q-static" :title="qualityStaticTitle" aria-label="当前音质">
          <Icon name="waveform" :size="15" sw="1.9" /><span class="q-pill-text">{{ qualityPillText }}</span>
        </span>
        <!-- 均衡器：挪到「播放列表」旁边，点击弹出 7 段 EQ 玻璃面板 -->
        <button
          class="pill-btn eq-btn"
          :class="{ on: eqEnabled, open: showEq }"
          @click="toggleEq"
          :title="'均衡器' + (eqEnabled ? '（已开启：' + eqPresetLabel + '）' : '（已关闭）')"
          aria-label="均衡器"
        >
          <Icon name="eq" :size="15" sw="1.9" /><span class="eq-label">均衡器</span>
        </button>
        <button
          class="pill-btn queue-toggle"
          :class="{ on: showQueue }"
          @click="toggleQueue"
          :title="'当前播放列表' + (queue.length ? '（' + queue.length + ' 首）' : '')"
          aria-label="播放列表"
        >
          <Icon name="list" :size="15" sw="1.9" /><em v-if="queue.length" class="pl-count">{{ queue.length }}</em>
        </button>
      </div>
    </footer>

    <!-- ===== 当前播放列表（底栏「播放列表」弹层） ===== -->
    <transition name="queue">
      <section class="queue glass" v-if="showQueue">
        <div class="queue-head">
          <div class="queue-title">
            <Icon name="list" :size="15" sw="2" />
            <span>当前播放列表</span>
            <em>{{ queue.length }} 首</em>
          </div>
          <div class="queue-actions">
            <button class="queue-link" @click="shuffleQueue" :disabled="queue.length < 2" title="打乱播放顺序">随机打乱</button>
            <button class="queue-link" @click="clearQueue" :disabled="!queue.length" title="清空播放列表">清空</button>
            <button class="queue-close" @click="showQueue = false" title="关闭（Esc）">
              <Icon name="close" :size="12" sw="2.2" />
            </button>
          </div>
        </div>
        <div class="queue-list" ref="queueListRef" v-if="queue.length">
          <div
            v-for="(t, i) in queue"
            :key="t.audioUrl + '|' + i"
            class="queue-item"
            :class="{ active: i === currentIndex }"
            @click="onQueueItemClick(i)"
          >
            <span class="queue-idx">
              <span v-if="i === currentIndex" class="queue-eq" :class="{ on: isPlaying }"><i></i><i></i><i></i></span>
              <template v-else>{{ i + 1 }}</template>
            </span>
            <img v-if="t.cover" class="queue-cover" :src="t.cover" alt="" @error="t.cover = ''" />
            <span v-else class="queue-cover queue-cover-fb"><Icon name="music" :size="13" /></span>
            <span class="queue-text">
              <b>{{ splitName(t.name).title }}</b>
              <em>{{ splitName(t.name).artist }}</em>
            </span>
            <span class="queue-dur">{{ i === currentIndex && duration ? formatTime(duration) : (t.duration ? formatTime(t.duration) : '') }}</span>
            <button class="queue-del" @click.stop="removeFromQueue(i)" title="从播放列表移除">
              <Icon name="close" :size="11" sw="2.2" />
            </button>
          </div>
        </div>
        <div class="queue-empty" v-else>播放列表还是空的，点任意一首歌开始播放</div>
      </section>
    </transition>

    <!-- ===== 音质面板（底栏「音质」按钮弹出的玻璃浮层） ===== -->
    <transition name="queue">
      <section class="q-pop glass" v-if="showQuality">
        <div class="q-head">
          <div class="q-title">
            <Icon name="waveform" :size="15" sw="2" />
            <span>{{ qualityPopTitle }}</span>
            <em v-if="qualityPopSub">{{ qualityPopSub }}</em>
          </div>
          <button class="queue-close" @click="showQuality = false" title="关闭（Esc）">
            <Icon name="close" :size="12" sw="2.2" />
          </button>
        </div>
        <div class="q-groups">
          <div class="q-group" v-for="g in qualityGroups" :key="g.key">
            <div class="q-group-label">{{ g.label }}</div>
            <div class="q-list">
              <button
                v-for="q in g.options"
                :key="q.value"
                class="q-item"
                :class="{ active: g.current === q.value }"
                :title="q.tip"
                @click="pickQuality(g.key, q.value)"
              >
                <span class="q-radio"><i></i></span>
                <span class="q-item-label">{{ q.label }}</span>
              </button>
            </div>
          </div>
        </div>
        <div class="q-foot">{{ qualityPopHint }}</div>
      </section>
    </transition>

    <!-- ===== 均衡器面板（底栏 EQ 按钮弹出的玻璃浮层） ===== -->
    <transition name="queue">
      <section class="eq-pop glass" v-if="showEq">
        <div class="eq-head">
          <div class="eq-title">
            <Icon name="eq" :size="15" sw="2" />
            <span>均衡器</span>
            <em>{{ eqEnabled ? eqPresetLabel : '已关闭' }}</em>
          </div>
          <div class="eq-head-actions">
            <button class="eq-switch" :class="{ on: eqEnabled }" @click="toggleEqEnabled" :title="eqEnabled ? '关闭均衡器' : '开启均衡器'">
              <i></i><span>{{ eqEnabled ? '开启' : '关闭' }}</span>
            </button>
            <button class="queue-close" @click="showEq = false" title="关闭（Esc）">
              <Icon name="close" :size="12" sw="2.2" />
            </button>
          </div>
        </div>
        <div class="eq-mode-row">
          <span class="eq-mode-label">频段</span>
          <div class="eq-mode-tabs">
            <button class="eq-mode-tab" :class="{ active: eqBandMode === 7 }" @click="switchEqBandMode(7)">7 段</button>
            <button class="eq-mode-tab" :class="{ active: eqBandMode === 10 }" @click="switchEqBandMode(10)">10 段</button>
          </div>
          <span class="eq-mode-hint">{{ eqBandMode === 7 ? '60Hz ~ 12kHz · 经典分段' : '31Hz ~ 16kHz · 倍频程更精细' }}</span>
        </div>
        <div class="eq-presets">
          <button
            v-for="p in eqAllPresets"
            :key="p.key"
            class="eq-chip"
            :class="{ active: eqPreset === p.key, mine: p.mine }"
            @click="applyEqPreset(p.key)"
          >
            {{ p.label }}<span
              v-if="p.mine"
              class="eq-chip-x"
              title="删除该自定义音效"
              @click.stop="deleteEqCustom(p.key)"
            ><Icon name="close" :size="9" sw="2.4" /></span>
          </button>
          <button class="eq-chip eq-chip-add" :class="{ active: showEqSave }" @click="openEqSave" title="把当前频段调节保存为自定义音效">
            <Icon name="plus" :size="12" sw="2.4" />保存音效
          </button>
        </div>
        <div class="eq-save-row" v-if="showEqSave">
          <input
            class="eq-name-input"
            type="text"
            maxlength="16"
            placeholder="输入音效名称（最多 16 字），如：夜间听歌"
            v-model="eqSaveName"
            @keydown.enter.prevent="saveEqPreset"
            @keydown.esc.stop.prevent="showEqSave = false"
          />
          <button class="eq-save-btn" @click="saveEqPreset">保存</button>
          <button class="queue-link" @click="showEqSave = false">取消</button>
        </div>
        <div class="eq-bands" :class="{ off: !eqEnabled, 'mode-10': eqBandMode === 10 }">
          <div class="eq-band" v-for="(b, i) in EQ_BANDS" :key="eqBandMode + '-' + b.freq">
            <span class="eq-val">{{ eqGains[i] > 0 ? '+' + eqGains[i] : eqGains[i] }} dB</span>
            <input
              class="eq-slider"
              type="range"
              min="-12"
              max="12"
              step="1"
              :value="eqGains[i]"
              :style="{ '--p': (((eqGains[i] + 12) / 24) * 100) + '%' }"
              :aria-label="b.label + ' Hz'"
              @input="onEqGainInput(i, $event)"
            />
            <span class="eq-freq">{{ b.label }}</span>
          </div>
        </div>
        <div class="eq-foot">
          <span class="eq-foot-hint">拖动滑块自动开启，调节自动保存；可点「保存音效」存为自定义</span>
          <button class="queue-link" @click="resetEq" title="所有频段归零">全部归零</button>
        </div>
      </section>
    </transition>

    <!-- ===== 歌曲歌词详情页（全屏） ===== -->
    <transition name="detail">
      <section class="detail" v-if="showDetail">
        <div class="detail-bg" :style="{ backgroundImage: bgCover }"></div>
        <div class="detail-mask"></div>

        <button class="detail-back" @click="showDetail = false" title="收起（Esc）">
          <Icon name="down" :size="20" sw="2" />
        </button>

        <div class="detail-left">
          <h1 class="detail-title">
            <span class="detail-title-text">{{ displayTitle }}</span>
            <em class="detail-vip" v-if="currentSong && currentSong.source !== 'audius' && currentSong.source !== 'jamendo' && currentSong.source !== 'radio'">VIP</em>
          </h1>
          <p class="detail-artist">{{ displayArtist }}</p>

          <div class="detail-lyrics" ref="detailBody">
            <div class="detail-wrap" :style="{ transform: `translateY(-${detailOffset}px)` }">
              <div class="detail-spacer"></div>
              <div
                v-for="(line, idx) in lyrics"
                :key="idx"
                class="detail-line"
                :class="{ active: currentLyricIndex === idx }"
                :style="lyricLineStyle(idx)"
              >
                {{ line.text }}
              </div>
              <div class="detail-spacer"></div>
            </div>
            <div class="detail-nolyric" v-if="!lyrics.length">
              <template v-if="lyricsLoading">
                <div class="spinner dark"></div>
                <p>正在匹配歌词…</p>
                <span>正在从 LRCLIB 歌词库查找同步歌词</span>
              </template>
              <template v-else>
                <p>{{ currentSong ? '这首歌暂无歌词' : '还没有在播放的歌曲' }}</p>
                <span>本地歌曲优先用同名 .lrc；没有的话会按文件名自动在线匹配同步歌词（LRCLIB / 网易云音乐）</span>
              </template>
            </div>
          </div>
        </div>

        <div class="detail-vinyl-wrap" :class="{ spin: isPlaying }" @click="togglePlay" title="播放 / 暂停">
          <div class="detail-vinyl">
            <div class="detail-disc">
              <img v-if="currentCover" :src="currentCover" alt="封面" />
              <div v-else class="cover-fb big"><Icon name="waveform" :size="46" fill /></div>
            </div>
            <span class="detail-hole"></span>
          </div>
        </div>

        <div class="detail-hint">按 Esc 或点击左上角收起 · 空格键播放/暂停 · ↑↓ 切歌 · 点击唱片切换播放</div>
      </section>
    </transition>

    <!-- 软件更新弹窗（仅桌面版） -->
    <div class="upd-mask" v-if="showUpdate" @click.self="showUpdate = false">
      <div class="upd upd-update">
        <div class="upd-head">
          <div class="upd-title"><Icon name="download" :size="16" /> 软件更新</div>
          <button class="upd-close" @click="showUpdate = false" title="关闭"><Icon name="close" :size="13" sw="2.2" /></button>
        </div>
        <div class="upd-body">
          <div class="upd-row">当前版本 <b>v{{ update.current || appVersion }}</b><span class="upd-ch-tag" :class="{ beta: updateChannelLabel === 'Beta 版' }">{{ updateChannelLabel }}通道</span></div>

          <template v-if="update.status === 'idle' || update.status === 'checking'">
            <p class="upd-dim">正在检查更新…</p>
          </template>

          <template v-else-if="update.status === 'latest'">
            <p class="upd-ok">已是最新版本 v{{ update.latest || update.current }}</p>
          </template>

          <template v-else-if="update.status === 'available'">
            <p class="upd-new">发现新版本 <b>v{{ update.latest }}</b></p>
            <p v-if="update.notesVersions && update.notesVersions.length > 1" class="upd-multi">
              <Icon name="sparkles" :size="13" /> 跨版本升级：将包含 v{{ update.notesVersions[update.notesVersions.length - 1] }} ~ v{{ update.notesVersions[0] }} 共 {{ update.notesVersions.length }} 个版本的更新内容
            </p>
            <p v-if="updateNotesText" class="upd-notes" :class="{ multi: update.notesVersions && update.notesVersions.length > 1 }">{{ updateNotesText }}</p>
            <template v-if="update.hot">
              <p class="upd-dim">此版本未改动主程序，支持<b>热补丁升级</b>：只下载约 {{ hotSizeText }} 的前端补丁，校验 SHA-256 后立即切换生效，无需下载完整安装包，也不会退出软件。</p>
              <p class="upd-dim small">如果更想保留完整安装包，可点「下载完整安装包」按原流程下载、校验并安装重启。</p>
            </template>
            <p v-else-if="update.direct" class="upd-dim">此版本改动了主程序，需下载完整安装包：点「下载新版本」在软件内直接下载，下载完成后自动校验安装包完整性，通过后自动安装并重启。</p>
            <p v-else class="upd-dim">请到下载页手动下载安装包，下载后点「选择已下载的安装包」完成安装。</p>
            <p v-if="update.verify === 'sha256'" class="upd-dim small">完整性校验：SHA-256 全量比对（与发布文件不一致会拒绝应用）</p>
            <template v-if="update.downloadUrl">
              <p class="upd-dim small">下载页（可手动下载）：</p>
              <p class="upd-code">{{ update.downloadUrl }}</p>
            </template>
          </template>

          <template v-else-if="update.status === 'applying'">
            <p class="upd-ok">热补丁 v{{ update.latest }} 已校验通过并应用，正在切换到新界面…</p>
          </template>

          <template v-else-if="update.status === 'verifying'">
            <p class="upd-wait">正在校验安装包完整性（SHA-256）… 请稍候</p>
          </template>

          <template v-else-if="update.status === 'installing'">
            <p class="upd-ok">安装包校验通过，正在自动安装并重启…</p>
          </template>

          <template v-else-if="update.status === 'downloading'">
            <p class="upd-dim">正在下载{{ update.hot ? '热补丁' : '新版本' }} v{{ update.latest }}… {{ Math.round((update.progress || 0) * 100) }}%</p>
            <div class="upd-bar"><i :style="{ width: ((update.progress || 0) * 100) + '%' }"></i></div>
            <p class="upd-dim small upd-speed" v-if="update.total">
              <span>{{ updateBytesText }}</span>
              <span class="upd-speed-item" v-if="update.speed > 0">
                <Icon name="download" :size="12" sw="2" /> {{ updateSpeedText }}
              </span>
              <span class="upd-speed-item" v-if="updateEtaText">剩余约 {{ updateEtaText }}</span>
            </p>
          </template>

          <template v-else-if="update.status === 'ready'">
            <p class="upd-ok">新版本 v{{ update.latest }} 安装包已就绪，点下方按钮会自动校验完整性后安装并重启。</p>
          </template>

          <template v-else-if="update.status === 'unconfigured'">
            <p class="upd-dim">还没有配置更新通道。可在设置中重新选择「稳定版 / Beta 版」，也可以在软件目录新建 <b>update-config.json</b> 指定更新源：</p>
            <p class="upd-code">{ "channel": "beta", "feed": "https://api.github.com/repos/用户名/仓库名/releases/latest" }</p>
            <p class="upd-dim small">软件目录：{{ update.configFile }}</p>
          </template>

          <template v-else-if="update.status === 'error'">
            <p class="upd-err">{{ update.message }}</p>
            <template v-if="update.downloadUrl">
              <p class="upd-dim">更新失败，可到下面的网址手动下载安装包，下载后点「选择已下载的安装包」完成安装：</p>
              <p class="upd-code">{{ update.downloadUrl }}</p>
              <p v-if="update.downloadDirectUrl" class="upd-dim small">安装包直链：{{ update.downloadDirectUrl }}</p>
            </template>
          </template>
        </div>
        <div class="upd-foot">
          <button v-if="update.status === 'unconfigured'" class="upd-btn ghost" @click="openInstallDir">打开软件目录</button>
          <button
            class="upd-btn ghost"
            @click="checkUpdate"
            :disabled="update.status === 'checking' || update.status === 'downloading' || update.status === 'applying'"
          >重新检查</button>
          <button v-if="update.status === 'available' && update.hot" class="upd-btn" @click="applyHotUpdate">应用热补丁（{{ hotSizeText }}）</button>
          <button v-if="update.status === 'available' && update.direct" class="upd-btn" :class="{ ghost: update.hot }" @click="downloadUpdate">{{ update.hot ? '下载完整安装包' : '下载新版本' }}</button>
          <button v-if="update.status === 'available' && !update.direct && update.downloadUrl" class="upd-btn" @click="openDownloadPage(update.downloadUrl)">打开下载页</button>
          <button v-if="update.status === 'available' || update.status === 'error'" class="upd-btn ghost" @click="pickInstaller">选择已下载的安装包</button>
          <button v-if="update.status === 'error' && update.direct" class="upd-btn" @click="downloadUpdate">下载完整安装包</button>
          <button v-if="update.status === 'error' && update.downloadUrl" class="upd-btn ghost" @click="openDownloadPage(update.downloadUrl)">打开下载页</button>
          <button v-if="update.status === 'ready'" class="upd-btn" @click="installUpdate">立即安装并重启</button>
        </div>
      </div>
    </div>

    <!-- 网易云音乐扫码登录 -->
    <div class="upd-mask" v-if="showNeteaseLogin" @click.self="closeNeteaseLoginDialog">
      <div class="upd">
        <div class="upd-head">
          <div class="upd-title"><Icon name="cloud" :size="16" /> 网易云音乐登录</div>
          <button class="upd-close" @click="closeNeteaseLoginDialog" title="关闭"><Icon name="close" :size="13" sw="2.2" /></button>
        </div>
        <div class="upd-body">
          <template v-if="neteaseAccount.loggedIn">
            <p class="upd-dim">已登录网易云账号：{{ neteaseAccount.nick || '网易云用户' }}。播放时按账号自身权益获取音质（VIP 曲目需会员账号）。</p>
          </template>
          <template v-else>
            <div class="nm-qr-box">
              <img v-if="neteaseQr" :src="neteaseQr" alt="网易云登录二维码" />
              <div v-else class="nm-qr-loading"><div class="spinner"></div></div>
            </div>
            <p class="upd-dim nm-qr-status">{{ neteaseQrStatus }}</p>
            <p class="upd-dim small">打开手机网易云音乐 App → 右上角「扫一扫」→ 扫码并在手机上确认登录。登录凭证只保存在本机 AuroraData\settings.json。</p>
          </template>
        </div>
        <div class="upd-foot">
          <template v-if="neteaseAccount.loggedIn">
            <button class="upd-btn ghost" @click="logoutNetease">退出登录</button>
            <button class="upd-btn ghost" @click="closeNeteaseLoginDialog">关闭</button>
          </template>
          <template v-else>
            <button class="upd-btn ghost" @click="closeNeteaseLoginDialog">关闭</button>
            <button class="upd-btn" @click="loadNeteaseQr">刷新二维码</button>
          </template>
        </div>
      </div>
    </div>

    <!-- QQ 音乐登录（手机 QQ / 微信扫码；备用 Cookie） -->
    <div class="upd-mask" v-if="showQqLogin" @click.self="closeQqLoginDialog">
      <div class="upd">
        <div class="upd-head">
          <div class="upd-title"><Icon name="note" :size="16" /> QQ 音乐登录</div>
          <button class="upd-close" @click="closeQqLoginDialog" title="关闭"><Icon name="close" :size="13" sw="2.2" /></button>
        </div>
        <div class="upd-body">
          <template v-if="qqAccount.loggedIn">
            <p class="upd-dim">已登录 QQ 音乐账号：{{ qqAccount.nick || 'QQ 音乐用户' }}。播放时按账号自身权益获取音质（VIP 曲目需会员账号）。</p>
            <p class="upd-dim small">如需更换账号，请先退出登录后重新扫码。</p>
          </template>
          <template v-else-if="!qqShowCookie">
            <div class="qq-login-tabs">
              <button class="qq-tab" :class="{ active: qqQrKind === 'qq' }" @click="loadQqQr('qq')">手机 QQ 扫码</button>
              <button class="qq-tab" :class="{ active: qqQrKind === 'wx' }" @click="loadQqQr('wx')">微信扫码</button>
            </div>
            <div class="nm-qr-box">
              <img v-if="qqQrImg" :src="qqQrImg" alt="QQ 音乐登录二维码" />
              <div v-else class="nm-qr-loading"><div class="spinner"></div></div>
            </div>
            <p class="upd-dim nm-qr-status">{{ qqQrStatus }}</p>
            <p class="upd-dim small">打开{{ qqQrKind === 'wx' ? '微信「扫一扫」' : '手机 QQ「扫一扫」' }}，扫码后在手机上确认登录。登录凭证只保存在本机 AuroraData\settings.json，不会上传任何服务器。</p>
            <p class="upd-dim small qq-cookie-link"><a href="#" @click.prevent="showQqCookieMode(true)">改用 Cookie 登录</a></p>
          </template>
          <template v-else>
            <p class="upd-dim">获取方法：浏览器打开 y.qq.com 并登录 → 按 F12 打开开发者工具 → Application（应用）→ Cookies → https://y.qq.com，找到 <b>uin</b> 和 <b>qm_keyst</b> 两行，或直接复制整段 Cookie 粘贴到下面：</p>
            <textarea class="jm-input qq-cookie-input" v-model="qqCookieInput" rows="4" placeholder="uin=123456789; qm_keyst=Q_H_L_xxxxxxxx..." spellcheck="false"></textarea>
            <p class="upd-dim small">凭证只保存在本机 AuroraData\settings.json，不会上传到任何服务器</p>
            <p class="upd-dim small qq-cookie-link"><a href="#" @click.prevent="showQqCookieMode(false)">返回扫码登录</a></p>
          </template>
        </div>
        <div class="upd-foot">
          <template v-if="qqAccount.loggedIn">
            <button class="upd-btn ghost" @click="logoutQq">退出登录</button>
            <button class="upd-btn ghost" @click="closeQqLoginDialog">关闭</button>
          </template>
          <template v-else-if="!qqShowCookie">
            <button class="upd-btn ghost" @click="closeQqLoginDialog">关闭</button>
            <button class="upd-btn" @click="loadQqQr(qqQrKind)">刷新二维码</button>
          </template>
          <template v-else>
            <button class="upd-btn ghost" @click="closeQqLoginDialog">取消</button>
            <button class="upd-btn" :disabled="qqLoginBusy" @click="saveQqCookie">{{ qqLoginBusy ? '校验中…' : '保存登录' }}</button>
          </template>
        </div>
      </div>
    </div>

    <!-- 轻提示 -->
    <transition name="toast">
      <div class="toast glass" v-if="toast">{{ toast }}</div>
    </transition>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted, watch, h } from 'vue'

// ===== 图标 =====
const iconPaths = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M15.5 8.5l-2.1 4.9-4.9 2.1 2.1-4.9z',
  music: 'M9 18V5l11-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  heart: 'M12 20.5s-6.8-4.4-9.2-8.8A5.2 5.2 0 0 1 12 6.8a5.2 5.2 0 0 1 9.2 4.9C18.8 16.1 12 20.5 12 20.5z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 3',
  download: 'M12 3.5v11 M7.5 10.5l4.5 4.5 4.5-4.5 M4.5 20.5h15',
  list: 'M4 6h16 M4 12h10 M4 18h7',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-3.5-3.5',
  refresh: 'M20 11a8 8 0 0 0-14.9-3 M4 4v4h4 M4 13a8 8 0 0 0 14.9 3 M20 20v-4h-4',
  close: 'M6.5 6.5l11 11 M17.5 6.5l-11 11',
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h4v14H7z M13 5h4v14h-4z',
  prev: 'M6 5h2v14H6z M19 5v14L8.5 12z',
  next: 'M16 5h2v14h-2z M5 5l10.5 7L5 19z',
  shuffle: 'M4 7h3c5 0 5 10 10 10h3 M17 14l3 3-3 3 M4 17h3c2 0 3-2 4-4 M14 9c1-1 2-2 3-2h3 M17 4l3 3-3 3',
  volume: 'M4 9.5v5h3.5l4.5 4V5.5L7.5 9.5z M16 9.2a4.6 4.6 0 0 1 0 5.6 M18.8 6.6a8.2 8.2 0 0 1 0 10.8',
  mute: 'M4 9.5v5h3.5l4.5 4V5.5L7.5 9.5z M15.5 9.5l5 5 M20.5 9.5l-5 5',
  repeat: 'M4 11V9a3 3 0 0 1 3-3h13 M17 3l3 3-3 3 M20 13v2a3 3 0 0 1-3 3H4 M7 21l-3-3 3-3',
  repeatOne: 'M4 11V9a3 3 0 0 1 3-3h13 M17 3l3 3-3 3 M20 13v2a3 3 0 0 1-3 3H4 M7 21l-3-3 3-3 M11.2 10.1l1.4-.9v5.6',
  order: 'M4 6h10 M4 12h10 M4 18h6 M16 8l4 4-4 4 M20 12h-7',
  comment: 'M4 5h16v11H9l-5 4z M8 10.5h.01 M12 10.5h.01 M16 10.5h.01',
  waveform: 'M3 10.5h2v4H3z M6.8 7h2v11h-2z M10.6 4h2v16h-2z M14.4 8h2v9h-2z M18.2 10.5h2v4h-2z',
  down: 'M6 9l6 6 6-6',
  expand: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  winMin: 'M4 12h16',
  winMax: 'M4.5 4.5h15v15h-15z',
  winRestore: 'M8 8V4.5h11.5V16H16 M4.5 8h11.5v11.5H4.5z',
  winClose: 'M5 5l14 14 M19 5L5 19',
  eq: 'M4 7h6 M14 7h6 M10 4.5v5 M4 12h10 M18 12h2 M16 9.5v5 M4 17h3 M11 17h9 M9 14.5v5',
  radio: 'M5 9h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z M8 4l3 5 M14.5 14a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M17.5 12h.01 M17.5 16h.01',
  sparkles: 'M11 4l1.7 4.3L17 10l-4.3 1.7L11 16l-1.7-4.3L5 10l4.3-1.7z M18 14l.8 2.2 2.2.8-2.2.8L18 20l-.8-2.2-2.2-.8 2.2-.8z',
  plus: 'M12 5v14 M5 12h14',
  cloud: 'M7 18a4.5 4.5 0 0 1-.6-8.96A5.5 5.5 0 0 1 17.2 8.4 4 4 0 0 1 17 18z',
  note: 'M10 18V5l9-2v12 M10 18a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0 M19 15a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0',
  gear: 'M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z M19.4 12c0-.4 0-.8-.1-1.2l1.9-1.5-1.9-3.3-2.3.9a7.5 7.5 0 0 0-2-1.2L14.6 3h-3.8l-.4 2.7a7.5 7.5 0 0 0-2 1.2l-2.3-.9-1.9 3.3 1.9 1.5a7.6 7.6 0 0 0 0 2.4l-1.9 1.5 1.9 3.3 2.3-.9a7.5 7.5 0 0 0 2 1.2l.4 2.7h3.8l.4-2.7a7.5 7.5 0 0 0 2-1.2l2.3.9 1.9-3.3-1.9-1.5c.07-.4.1-.8.1-1.2z',
  palette: 'M12 3a9 9 0 1 0 0 18c1.2 0 1.9-.8 1.9-1.7 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-.9.8-1.7 1.8-1.7H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z M7.6 11.6h.01 M10.2 7.8h.01 M14.6 7.8h.01 M17.2 11.6h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  mini: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M12.5 11.2h6v4.6h-6z',
  upArrow: 'M12 19.5V5.2 M6.6 10.4 12 5l5.4 5.4',
  folder: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2h8.8A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z',
}
const Icon = (props) => {
  const filled = props.fill !== undefined && props.fill !== false
  return h('svg', {
    viewBox: '0 0 24 24',
    width: props.size || 18,
    height: props.size || 18,
    fill: filled ? 'currentColor' : 'none',
    stroke: filled ? 'none' : 'currentColor',
    'stroke-width': props.sw || 1.8,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    class: 'ico'
  }, [h('path', { d: iconPaths[props.name] || '' })])
}
Icon.props = ['name', 'size', 'fill', 'sw']

// ===== 状态 =====
const audioRef = ref(null)
const contentRef = ref(null)
const detailBody = ref(null)
const queueListRef = ref(null)

const localSongs = ref([])       // public/songs（浏览器）或本机音乐文件夹（桌面版，默认 songs，可手动选择）下的本地音频
const songsDirLabel = ref('public/songs') // 歌曲目录显示名
const songsDirPath = ref('')     // 当前音乐文件夹完整路径（桌面版）
const isCustomSongsDir = ref(false) // 是否手动选择了音乐文件夹
const audiusTrending = ref([])   // Audius 热门
const audiusSearch = ref([])     // Audius 搜索结果
const jamendoTrending = ref([])  // Jamendo 热门
const jamendoSearch = ref([])    // Jamendo 搜索结果
const jamendoLoading = ref(false) // Jamendo 是否正在加载
const jamendoKeyInput = ref('')  // 设置页里的 Jamendo Client ID 输入框
const radioStations = ref([])    // Radio Browser 电台列表
const radioSearch = ref([])      // Radio Browser 搜索结果
const radioLoading = ref(false)  // 电台是否正在加载
const radioScope = ref('global') // global 全球热门 / cn 中国电台
const radioError = ref('')
// ===== 网易云音乐 / QQ 音乐（主进程直连官方接口；播放按用户自身账号权益取流） =====
const neteaseTrending = ref([])
const neteaseSearch = ref([])
const neteaseLoading = ref(false)
const neteaseError = ref('')
const neteaseAccount = ref({ loggedIn: false, nick: '' })
const showNeteaseLogin = ref(false)
const neteaseQr = ref('')
const neteaseQrStatus = ref('')
const neteaseQrUnikey = ref('')
let neteaseQrTimer = null
const qqTrending = ref([])
const qqSearch = ref([])
const qqLoading = ref(false)
const qqError = ref('')
const qqAccount = ref({ loggedIn: false, nick: '' })
const showQqLogin = ref(false)
const qqCookieInput = ref('')
const qqLoginBusy = ref(false)
const qqQrKind = ref('qq')       // 'qq' 手机 QQ 扫码 / 'wx' 微信扫码
const qqQrToken = ref('')
const qqQrImg = ref('')
const qqQrStatus = ref('')
const qqShowCookie = ref(false)  // 备用：改用 Cookie 登录
let qqQrTimer = null
let qqQrSeq = 0
// QQ 音乐「今日为你推荐」首页（登录后展示个性化推荐；未登录展示热歌榜）
const qqHome = ref(null)           // { shelves: [...] }
const qqHomeLoading = ref(false)
const qqHomeError = ref('')
const qqPlaylistView = ref(null)   // 打开的歌单：{ id, title, cover, songs, error }
const qqPlaylistLoading = ref(false)
const recentSongs = ref([])      // 最近播放
const likedKeys = ref([])        // 喜欢的歌（audioUrl）
const queue = ref([])            // 当前播放队列
const currentIndex = ref(-1)
const currentSong = ref(null)
const isPlaying = ref(false)
const currentTime = ref(0)
const duration = ref(0)
const volume = ref(0.7)
const lastVolume = ref(0.7)        // 静音前的音量，取消静音时恢复
const muted = ref(false)
const keyword = ref('')
// 播放顺序：loop 列表循环 / single 单曲循环 / shuffle 随机播放 / order 顺序播放（播完最后一首自动停止）
const playMode = ref('loop')
const PLAY_MODES = [
  { key: 'loop', label: '列表循环', icon: 'repeat' },
  { key: 'single', label: '单曲循环', icon: 'repeatOne' },
  { key: 'shuffle', label: '随机播放', icon: 'shuffle' },
  { key: 'order', label: '顺序播放（播完停止）', icon: 'order' },
]
const playModeIndex = computed(() => Math.max(0, PLAY_MODES.findIndex(m => m.key === playMode.value)))
const playModeLabel = computed(() => PLAY_MODES[playModeIndex.value].label)
const playModeIcon = computed(() => PLAY_MODES[playModeIndex.value].icon)

// 播放顺序按钮：每次点击切到下一个模式
function cyclePlayMode() {
  playMode.value = PLAY_MODES[(playModeIndex.value + 1) % PLAY_MODES.length].key
  showToast(`播放顺序：${playModeLabel.value}`)
}
const activeNav = ref('home')
const showDetail = ref(false)      // 全屏歌词详情页
const showQueue = ref(false)       // 当前播放列表弹层（底栏「播放列表」按钮）
const loading = ref(false)
const searching = ref(false)
const toast = ref('')

// 歌词
const lyrics = ref([])
const currentLyricIndex = ref(-1)
const lyricsLoading = ref(false)   // 是否正在从在线歌词库匹配
const detailOffset = ref(0)

// 在线音乐链接（直接填 audioUrl 即可播放，lrcUrl 可填在线歌词地址或 null）
const onlineList = [
  { name: 'SoundHelix Song 1 - SoundHelix', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', lrcUrl: null, cover: '', source: 'online' },
  { name: 'SoundHelix Song 2 - SoundHelix', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3', lrcUrl: null, cover: '', source: 'online' },
]

function splitName(name) {
  const i = name.indexOf(' - ')
  if (i === -1) return { title: name, artist: '未知歌手' }
  return { title: name.slice(0, i), artist: name.slice(i + 3) }
}

// ===== 导航 =====
const navItems = computed(() => [
  { key: 'home', label: '首页', icon: 'home', count: null },
  { key: 'discover', label: '发现音乐', icon: 'compass', count: audiusTrending.value.length || null },
  { key: 'jamendo', label: 'Jamendo', icon: 'music', count: jamendoTrending.value.length || null },
  { key: 'netease', label: '网易云音乐', icon: 'cloud', count: neteaseTrending.value.length || null },
  { key: 'qq', label: 'QQ 音乐', icon: 'note', count: qqTrending.value.length || null },
  { key: 'radio', label: '网络电台', icon: 'radio', count: radioStations.value.length || null },
  { key: 'local', label: '本地音乐', icon: 'download', count: localSongs.value.length || null },
  { key: 'recent', label: '最近播放', icon: 'clock', count: recentSongs.value.length || null },
])

const listTitles = {
  discover: '发现音乐',
  jamendo: 'Jamendo 音乐',
  netease: '网易云音乐',
  qq: 'QQ 音乐',
  radio: '网络电台',
  local: '本地音乐',
  recent: '最近播放',
}

const listTitle = computed(() => {
  const kw = keyword.value.trim()
  if (kw) return `搜索 “${kw}”`
  return listTitles[activeNav.value] || '全部歌曲'
})

const listSub = computed(() => {
  const n = currentList.value.length
  const isDesktop = typeof window !== 'undefined' && !!window.auroraMusic
  switch (activeNav.value) {
    case 'discover': return `来自 Audius 的 ${n} 首热门趋势，免费开放曲库`
    case 'jamendo': return `来自 Jamendo 的 ${n} 首 CC 授权热门音乐，免费开放曲库`
    case 'netease': return `来自网易云音乐「热歌榜」的 ${n} 首歌曲（${neteaseAccount.value.loggedIn ? '已登录：' + (neteaseAccount.value.nick || '网易云用户') : '未登录，仅可播放免费标准音质'}）`
    case 'qq': return qqAccount.value.loggedIn
      ? `Hi ${qqAccount.value.nick || 'QQ 音乐用户'}，今日为你推荐 · 内容来自你的 QQ 音乐账号`
      : `来自 QQ 音乐「热歌榜」的 ${n} 首歌曲 · 未登录，播放需先到「设置」登录 QQ 音乐`
    case 'radio': return `来自 Radio Browser 的 ${n} 个在线电台（${radioScope.value === 'cn' ? '中国电台' : '全球热门'}），点开即可收听直播`
    case 'local': return isDesktop
      ? (n === 0 && !isCustomSongsDir.value
        ? '尚未选择音乐文件夹 · 到「设置 → 本地音乐」选择音乐文件夹导入本地音乐'
        : `${n} 首本地音频 · ${songsDirLabel.value} · 自动配对同名 .lrc 歌词与封面`)
      : `${n} 首本地音频 · 自动配对同名 .lrc 歌词`
    case 'recent': return `最近播放过的 ${n} 首歌`
    default: return `共 ${n} 首歌`
  }
})

const emptyTitle = computed(() => {
  const isDesktop = typeof window !== 'undefined' && !!window.auroraMusic
  switch (activeNav.value) {
    case 'local': return isDesktop
      ? (isCustomSongsDir.value
        ? '这个文件夹里还没有找到音频'
        : '还没有选择音乐文件夹')
      : 'public/songs 里还没有找到音频'
    case 'recent': return '还没有播放记录'
    case 'discover': return loading.value ? '正在加载 Audius 曲库…' : 'Audius 暂时没有返回歌曲'
    case 'jamendo': return jamendoLoading.value ? '正在加载 Jamendo 曲库…' : 'Jamendo 暂时没有返回歌曲'
    case 'netease': return neteaseLoading.value ? '正在加载网易云热歌榜…' : '网易云音乐暂时没有返回歌曲'
    case 'qq': return qqLoading.value ? '正在加载 QQ 音乐热歌榜…' : 'QQ 音乐暂时没有返回歌曲'
    case 'radio': return radioLoading.value ? '正在加载网络电台…' : '网络电台暂时没有返回结果'
    default: return '暂无歌曲'
  }
})

const emptySub = computed(() => {
  const isDesktop = typeof window !== 'undefined' && !!window.auroraMusic
  switch (activeNav.value) {
    case 'local': return isDesktop
      ? (isCustomSongsDir.value
        ? '这个文件夹里没有找到音频文件，到「设置 → 本地音乐」重新选择音乐文件夹（支持任意格式音频、同名 .lrc 歌词和封面，支持子文件夹）'
        : '软件不再内置音乐，到「设置 → 本地音乐」选择本机的音乐文件夹（里面可放任意格式音频、同名 .lrc 歌词和封面，支持子文件夹）')
      : '把 .mp3 / .flac / .wav 等音频和同名 .lrc 歌词放进 public/songs，再点右上角刷新'
    case 'recent': return '随便点一首歌播放，它就会出现在这里'
    case 'discover': return '检查一下网络，或点右上角刷新重试'
    case 'jamendo': return 'Jamendo 通过免费 Client ID 访问；可在「设置 → Jamendo 音乐源」更换 Client ID，或检查网络后刷新重试'
    case 'netease': return (neteaseError.value ? '加载失败：' + neteaseError.value + '；' : '') + '检查一下网络后重试；VIP 曲目需到「设置」扫码登录网易云账号'
    case 'qq': return (qqError.value ? '加载失败：' + qqError.value + '；' : '') + '检查一下网络后重试；播放需到「设置」扫码登录 QQ 音乐（手机 QQ 或微信）'
    case 'radio': return '检查一下网络后点右上角刷新重试；个别电台可能因直播源失效暂时无法播放'
    default: return ''
  }
})

function setNav(key) {
  activeNav.value = key
  // 点击侧栏导航时退出搜索结果，并收起底栏弹层，避免页面与弹层/搜索状态叠加
  keyword.value = ''
  showQueue.value = false
  showEq.value = false
  showQuality.value = false
  if (contentRef.value) contentRef.value.scrollTop = 0
}

// 搜索 / 列表展示的歌曲
const searchResults = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return []
  const base = [...localSongs.value, ...onlineList, ...audiusTrending.value, ...jamendoTrending.value, ...radioStations.value]
    .filter(t => t.name.toLowerCase().includes(kw))
  const seen = new Set(base.map(t => t.audioUrl))
  return [
    ...base,
    ...audiusSearch.value.filter(t => !seen.has(t.audioUrl)),
    ...jamendoSearch.value.filter(t => !seen.has(t.audioUrl)),
    ...radioSearch.value.filter(t => !seen.has(t.audioUrl)),
    ...neteaseSearch.value.filter(t => !seen.has(t.audioUrl)),
    ...qqSearch.value.filter(t => !seen.has(t.audioUrl)),
  ]
})

const currentList = computed(() => {
  if (keyword.value.trim()) return searchResults.value
  switch (activeNav.value) {
    case 'discover': return audiusTrending.value
    case 'jamendo': return jamendoTrending.value
    case 'netease': return neteaseTrending.value
    case 'qq': return qqTrending.value
    case 'radio': return radioStations.value
    case 'local': return localSongs.value
    case 'recent': return recentSongs.value
    default: return [...localSongs.value, ...audiusTrending.value]
  }
})

const heroList = computed(() => {
  if (audiusTrending.value.length) return audiusTrending.value
  if (localSongs.value.length) return localSongs.value
  return onlineList
})
const hero = computed(() => heroList.value[0] || null)
const heroInfo = computed(() => hero.value
  ? splitName(hero.value.name)
  : { title: 'Aurora Music', artist: '把音乐放进 public/songs，或从 Audius 发现新歌' })

// ===== 读取 public/songs（由 vite.config.js 的 local-songs-virtual 插件扫描目录生成） =====
// 直接把任意格式的音频 + 同名 .lrc 放进 public/songs 即可自动出现在列表里
import localTracks from 'virtual:songs'

// ===== Audius 免费开放曲库（无需 key，CORS 放行，可直接在前端 fetch） =====
const AUDIUS_BASE = 'https://api.audius.co/v1'
const AUDIUS_APP = 'LocalMusicPlayer'

function mapAudius(t) {
  const art = t.artwork || {}
  return {
    name: `${t.title} - ${t.user ? t.user.name : 'Unknown'}`,
    title: t.title,
    artist: t.user ? t.user.name : '',
    duration: t.duration || 0,
    audioUrl: `${AUDIUS_BASE}/tracks/${t.id}/stream?app_name=${AUDIUS_APP}`,
    lrcUrl: null,
    cover: art['480x480'] || art['1000x1000'] || art['150x150'] || '',
    source: 'audius',
  }
}

// 带超时的 fetch：避免某个在线曲库接口长时间无响应时卡住启动流程（本地歌曲、QQ 音乐、网易云等不依赖它）
async function fetchWithTimeout(url, options = {}, ms = 9000) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try {
    return await fetch(url, { ...options, signal: ctl.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function fetchAudius(path) {
  try {
    const sep = path.includes('?') ? '&' : '?'
    const res = await fetchWithTimeout(`${AUDIUS_BASE}${path}${sep}app_name=${AUDIUS_APP}`)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const json = await res.json()
    return (json.data || [])
      .filter(t => t.is_streamable !== false && !t.is_stream_gated && t.is_delete !== true)
      .map(mapAudius)
  } catch (e) {
    console.warn('Audius 加载失败（不影响本地歌曲）', e)
    return []
  }
}

// ===== 皮肤（界面主题）：内置 7 款配色 + 可自定义配色 =====
// 选择结果与自定义皮肤都保存在本机 localStorage，导出配置时一并带走
const SKIN_STORAGE = 'aurora_skin'
const CUSTOM_SKINS_STORAGE = 'aurora_custom_skins'
const skinOptions = [
  { id: 'aurora', name: '极光', sw: 'linear-gradient(135deg, #a78bfa 0%, #6366f1 55%, #22d3ee 130%)' },
  { id: 'ocean', name: '深海', sw: 'linear-gradient(135deg, #60a5fa 0%, #2563eb 55%, #38bdf8 130%)' },
  { id: 'sunset', name: '落日', sw: 'linear-gradient(135deg, #fbbf24 0%, #fb923c 45%, #f43f5e 100%)' },
  { id: 'forest', name: '森野', sw: 'linear-gradient(135deg, #a3e635 0%, #34d399 50%, #0d9488 100%)' },
  { id: 'sakura', name: '樱粉', sw: 'linear-gradient(135deg, #f9a8d4 0%, #f472b6 50%, #a855f7 100%)' },
  { id: 'gold', name: '黑金', sw: 'linear-gradient(135deg, #fde68a 0%, #f5c451 50%, #b45309 100%)' },
  { id: 'graphite', name: '石墨', sw: 'linear-gradient(135deg, #f1f5f9 0%, #94a3b8 55%, #475569 100%)' },
]

function normalizeHex(v, fallback = '') {
  let s = String(v == null ? '' : v).trim()
  if (/^#[0-9a-fA-F]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase()
  return fallback
}
function hexToRgb(hex) {
  const h = normalizeHex(hex, '#000000').slice(1)
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) }
}
function rgbToHex(r, g, b) {
  const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
  return '#' + c(r) + c(g) + c(b)
}
function rgbTriplet(hex) {
  const { r, g, b } = hexToRgb(hex)
  return `${r}, ${g}, ${b}`
}
function mixHex(a, b, t) {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const k = Math.max(0, Math.min(1, t))
  return rgbToHex(ca.r + (cb.r - ca.r) * k, ca.g + (cb.g - ca.g) * k, ca.b + (cb.b - ca.b) * k)
}
function hexRgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
function hexLum(hex) {
  const { r, g, b } = hexToRgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}
// 保证自定义底色足够暗，避免界面里的浅色文字在浅底上看不清
function ensureDarkHex(hex, maxLum = 0.13) {
  let out = normalizeHex(hex, '#0b0c18')
  for (let i = 0; i < 24 && hexLum(out) > maxLum; i++) out = mixHex(out, '#000000', 0.12)
  return out
}
// 由「主色 / 辅色 / 底色」推导整套主题 CSS 变量
function buildCustomPalette(skinDef) {
  const a = normalizeHex(skinDef && skinDef.accent, '#a78bfa')
  const b = normalizeHex(skinDef && skinDef.accent2, '#22d3ee')
  const bg = ensureDarkHex(skinDef && skinDef.bg, 0.13)
  const deep = mixHex(a, '#000000', 0.3)
  const bg1 = mixHex(bg, '#000000', 0.35)
  const bg0 = mixHex(bg, '#000000', 0.1)
  const bgA = mixHex(bg, a, 0.2)
  const bgB = mixHex(bg, b, 0.17)
  const blobA = mixHex(a, '#000000', 0.25)
  const blobB = mixHex(b, '#000000', 0.3)
  const blobC = mixHex(mixHex(a, b, 0.5), '#000000', 0.15)
  return {
    a, b, bg, bg0, bg1, bgA, bgB,
    deep,
    soft: mixHex(a, '#ffffff', 0.36),
    ink: mixHex(a, '#ffffff', 0.7),
    soft2: mixHex(b, '#ffffff', 0.36),
    shadow: mixHex(a, '#000000', 0.5),
    blobA, blobB, blobC,
    onAccent: (hexLum(a) + hexLum(b)) / 2 > 0.56 ? '#0b0e13' : '#ffffff',
  }
}
function customSkinCssVars(palette) {
  const p = palette
  return {
    '--accent': p.a,
    '--accent-rgb': rgbTriplet(p.a),
    '--accent-deep': p.deep,
    '--accent-deep-rgb': rgbTriplet(p.deep),
    '--accent-mid': p.a,
    '--accent-mid-rgb': rgbTriplet(p.a),
    '--accent2': p.b,
    '--accent2-rgb': rgbTriplet(p.b),
    '--accent-soft': p.soft,
    '--accent-ink': p.ink,
    '--accent2-soft': p.soft2,
    '--accent-shadow-rgb': rgbTriplet(p.shadow),
    '--on-accent': p.onAccent,
    '--bg-a': p.bgA,
    '--bg-b': p.bgB,
    '--bg-0': p.bg0,
    '--bg-1': p.bg1,
    '--blob-a': p.blobA,
    '--blob-b': p.blobB,
    '--blob-c': p.blobC,
  }
}
function sanitizeCustomSkin(raw) {
  if (!raw || typeof raw !== 'object') return null
  const accent = normalizeHex(raw.accent, '')
  const accent2 = normalizeHex(raw.accent2, '')
  const bg = normalizeHex(raw.bg, '')
  if (!accent || !accent2 || !bg) return null
  const name = String(raw.name || '').trim().slice(0, 12) || '我的皮肤'
  const rawId = String(raw.id || '').trim()
  const id = /^custom-[a-z0-9_-]{1,40}$/i.test(rawId)
    ? rawId
    : `custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  return { id, name, accent, accent2, bg }
}
function loadCustomSkins() {
  try {
    const arr = JSON.parse(localStorage.getItem(CUSTOM_SKINS_STORAGE) || '[]')
    if (!Array.isArray(arr)) return []
    const seen = new Set()
    const out = []
    for (const item of arr) {
      const s = sanitizeCustomSkin(item)
      if (!s || seen.has(s.id)) continue
      seen.add(s.id)
      out.push(s)
      if (out.length >= 30) break
    }
    return out
  } catch {
    return []
  }
}
function persistCustomSkins() {
  try { localStorage.setItem(CUSTOM_SKINS_STORAGE, JSON.stringify(customSkins.value)) } catch {}
}

const customSkins = ref(loadCustomSkins())
const allSkins = computed(() => [
  ...skinOptions,
  ...customSkins.value.map((c) => ({
    id: c.id,
    name: c.name,
    sw: `linear-gradient(135deg, ${mixHex(c.accent, '#000000', 0.1)} 0%, ${c.accent} 45%, ${c.accent2} 100%)`,
    custom: true,
  })),
])
const skin = ref('aurora')
const skinName = computed(() => (allSkins.value.find((s) => s.id === skin.value) || allSkins.value[0]).name)
function restoreSkin() {
  try {
    const v = localStorage.getItem(SKIN_STORAGE)
    if (v && allSkins.value.some((s) => s.id === v)) skin.value = v
  } catch {}
}
restoreSkin()

// 当前生效的自定义皮肤 → 注入到 .app 上的 CSS 变量（内置皮肤由 data-skin 的样式表提供变量）
const customSkinVars = computed(() => {
  const hit = customSkins.value.find((c) => c.id === skin.value)
  return hit ? customSkinCssVars(buildCustomPalette(hit)) : null
})

function applySkin(id, opts = {}) {
  const hit = allSkins.value.find((s) => s.id === id)
  if (!hit) return
  skin.value = id
  try { localStorage.setItem(SKIN_STORAGE, id) } catch {}
  miniSchemeSkin = '' // 皮肤配色变了：让小窗下次重新读取 CSS 变量
  if (!opts.silent) showToast(`已切换皮肤「${hit.name}」`)
}
function openSkinPage() {
  showQueue.value = false
  showEq.value = false
  showQuality.value = false
  setNav('skin')
}

// ===== 自定义皮肤编辑器 =====
const DEFAULT_SKIN_DRAFT = { id: '', name: '', accent: '#a78bfa', accent2: '#22d3ee', bg: '#0b0c18' }
const customDraft = ref({ ...DEFAULT_SKIN_DRAFT })
const deletingSkinId = ref('')
function draftColor(key, fallback) {
  return normalizeHex(customDraft.value[key], fallback)
}
const draftPalette = computed(() => buildCustomPalette(customDraft.value))
const skinPreviewStyle = computed(() => {
  const p = draftPalette.value
  return {
    '--pv-a': p.a,
    '--pv-b': p.b,
    '--pv-bg': p.bg1,
    '--pv-on': p.onAccent,
    background: `radial-gradient(circle at 82% 88%, ${hexRgba(p.b, 0.55)} 0%, transparent 58%), linear-gradient(135deg, ${p.bgA} 0%, ${p.bg1} 72%)`,
  }
})
function skinPreviewBg(c) {
  const a = normalizeHex(c.accent, '#a78bfa')
  const b = normalizeHex(c.accent2, '#22d3ee')
  return `linear-gradient(135deg, ${mixHex(a, '#000000', 0.15)} 0%, ${mixHex(a, b, 0.45)} 55%, ${mixHex(b, '#000000', 0.25)} 100%)`
}
function editCustomSkin(c) {
  if (!c) return
  customDraft.value = { id: c.id, name: c.name, accent: c.accent, accent2: c.accent2, bg: c.bg }
  deletingSkinId.value = ''
  nextTick(() => {
    const el = document.getElementById('skin-editor')
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}
function cancelEditCustomSkin() {
  customDraft.value = { ...DEFAULT_SKIN_DRAFT }
}
function resetCustomDraft() {
  const keepId = customDraft.value.id
  const keepName = customDraft.value.name
  customDraft.value = { ...DEFAULT_SKIN_DRAFT, id: keepId, name: keepName }
}
function saveCustomSkin() {
  const name = String(customDraft.value.name || '').trim().slice(0, 12) || '我的皮肤'
  const accent = normalizeHex(customDraft.value.accent, '#a78bfa')
  const accent2 = normalizeHex(customDraft.value.accent2, '#22d3ee')
  const bg = normalizeHex(customDraft.value.bg, '#0b0c18')
  let id = customDraft.value.id
  if (id) {
    const idx = customSkins.value.findIndex((s) => s.id === id)
    if (idx >= 0) customSkins.value[idx] = { ...customSkins.value[idx], name, accent, accent2, bg }
    else customSkins.value.push({ id, name, accent, accent2, bg })
  } else {
    if (customSkins.value.length >= 30) {
      showToast('自定义皮肤最多保存 30 个，请先删除不用的皮肤')
      return
    }
    id = `custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    customSkins.value.push({ id, name, accent, accent2, bg })
  }
  persistCustomSkins()
  customDraft.value = { ...DEFAULT_SKIN_DRAFT }
  deletingSkinId.value = ''
  applySkin(id, { silent: true })
  showToast(`已应用自定义皮肤「${name}」`)
}
function deleteCustomSkin(id) {
  const hit = customSkins.value.find((s) => s.id === id)
  if (!hit) return
  if (deletingSkinId.value !== id) {
    deletingSkinId.value = id
    return
  }
  deletingSkinId.value = ''
  customSkins.value = customSkins.value.filter((s) => s.id !== id)
  persistCustomSkins()
  if (customDraft.value.id === id) customDraft.value = { ...DEFAULT_SKIN_DRAFT }
  if (skin.value === id) {
    applySkin('aurora', { silent: true })
    showToast(`已删除自定义皮肤「${hit.name}」，已切回「极光」`)
  } else {
    showToast(`已删除自定义皮肤「${hit.name}」`)
  }
}

// ===== Jamendo 免费开放曲库（CC 授权，需要免费申请的 Client ID；音频经主进程 song://remote 代理以支持 CORS 与均衡器） =====
const JAMENDO_BASE = 'https://api.jamendo.com/v3.0'
const JAMENDO_DEFAULT_CLIENT_ID = '48163958'
const JAMENDO_KEY_STORAGE = 'aurora_jamendo_client_id'
const jamendoClientId = ref(JAMENDO_DEFAULT_CLIENT_ID)
const jamendoError = ref('')

function restoreJamendoKey() {
  try {
    const v = localStorage.getItem(JAMENDO_KEY_STORAGE)
    if (v && v.trim()) jamendoClientId.value = v.trim()
  } catch {}
}
restoreJamendoKey()
jamendoKeyInput.value = jamendoClientId.value

// ===== QQ 音乐 / 网易云音乐默认音质（在底部播放栏的「音质」按钮里选择，保存在本机 localStorage；导出配置时一并带走） =====
const QQ_QUALITY_STORAGE = 'aurora_qq_quality'
const NETEASE_QUALITY_STORAGE = 'aurora_netease_quality'
// 档位名称与 QQ 音乐 / 网易云音乐客户端一致（从高到低），由服务端按账号权益逐档降级
const qqQualityOptions = [
  { value: 'master', label: '臻品母带 · 24bit/192kHz（超级会员）', tip: '臻品母带（AI00）：AI 修复母带，24bit/192kHz FLAC，超级会员专享' },
  { value: 'atmos', label: '臻品全景声 · 空间音频（超级会员）', tip: '臻品全景声（Q001）：5.1 空间音频 FLAC，超级会员专享' },
  { value: 'atmos2', label: '臻品音质 2.0 · 空间音频（超级会员）', tip: '臻品音质 2.0（Q000）：空间音频 FLAC，超级会员专享' },
  { value: 'hires', label: 'Hi-Res 无损（会员）', tip: 'Hi-Res 无损（RS01）：24bit 高解析度 FLAC，需要会员权益' },
  { value: 'lossless', label: 'SQ 无损（会员）', tip: 'SQ 无损品质（F000）：FLAC 16bit，需要会员权益' },
  { value: 'hq', label: 'HQ 高品质 · 320k MP3', tip: 'HQ 高品质（M800）：320kbps MP3' },
  { value: 'standard', label: '标准 · 128k MP3', tip: '标准品质（M500）：128kbps MP3，最省流量' },
]
const neteaseQualityOptions = [
  { value: 'jymaster', label: '超清母带 · 24bit/192kHz（SVIP）', tip: '超清母带：24bit/192kHz，黑胶 SVIP 专享' },
  { value: 'sky', label: '沉浸环绕声（SVIP）', tip: '沉浸环绕声：黑胶 SVIP 专享' },
  { value: 'jyeffect', label: '高清臻音 · 24bit/96kHz（VIP）', tip: '高清臻音（高清环绕声）：24bit/96kHz，黑胶 VIP' },
  { value: 'hires', label: 'Hi-Res 无损（VIP）', tip: 'Hi-Res 无损：高解析度音频，黑胶 VIP' },
  { value: 'lossless', label: '无损 · FLAC（VIP）', tip: '无损：FLAC 16bit/48kHz，黑胶 VIP' },
  { value: 'exhigh', label: '极高 · 320k MP3', tip: '极高：320kbps MP3' },
  { value: 'higher', label: '较高 · 192k MP3', tip: '较高：192kbps MP3' },
  { value: 'standard', label: '标准 · 128k MP3', tip: '标准：128kbps MP3，最省流量' },
]
// 播放栏上的短标签
const QQ_OPTION_SHORT = { master: '臻品母带', atmos: '臻品全景声', atmos2: '臻品音质 2.0', hires: 'Hi-Res 无损', lossless: 'SQ 无损', hq: 'HQ 高品质', standard: '标准' }
const NETEASE_OPTION_SHORT = { jymaster: '超清母带', sky: '沉浸环绕声', jyeffect: '高清臻音', hires: 'Hi-Res 无损', lossless: '无损', exhigh: '极高', higher: '较高', standard: '标准' }
// 实际取到的音质（主进程返回的档位：QQ 为中文标签，网易云为 level 字符串）
const QQ_RESOLVED_LABEL = { '臻品母带': '臻品母带', '臻品全景声': '臻品全景声', '臻品音质2.0': '臻品音质 2.0', 'Hi-Res': 'Hi-Res 无损', '无损': 'SQ 无损', 'HQ': 'HQ 高品质', '标准': '标准' }
const NETEASE_RESOLVED_LABEL = { standard: '标准', higher: '较高', exhigh: '极高', lossless: '无损', hires: 'Hi-Res 无损', jyeffect: '高清臻音', sky: '沉浸环绕声', jymaster: '超清母带' }

const qqQuality = ref('lossless')
const neteaseQuality = ref('lossless')
const showQuality = ref(false)
const currentAudioQuality = ref('') // 当前歌曲实际取到的音质（QQ / 网易云）
function restoreQualityPrefs() {
  try {
    const q = localStorage.getItem(QQ_QUALITY_STORAGE)
    if (q && qqQualityOptions.some((o) => o.value === q)) qqQuality.value = q
    const n = localStorage.getItem(NETEASE_QUALITY_STORAGE)
    if (n && neteaseQualityOptions.some((o) => o.value === n)) neteaseQuality.value = n
  } catch {}
}
restoreQualityPrefs()
function setQqQuality(v, opts = {}) {
  const hit = qqQualityOptions.find((o) => o.value === v)
  if (!hit) return
  qqQuality.value = v
  try { localStorage.setItem(QQ_QUALITY_STORAGE, v) } catch {}
  if (!opts.silent) showToast(`QQ 音乐默认音质已设为「${hit.label}」`)
}
function setNeteaseQuality(v, opts = {}) {
  const hit = neteaseQualityOptions.find((o) => o.value === v)
  if (!hit) return
  neteaseQuality.value = v
  try { localStorage.setItem(NETEASE_QUALITY_STORAGE, v) } catch {}
  if (!opts.silent) showToast(`网易云默认音质已设为「${hit.label}」`)
}

// 本地文件按扩展名判断音质（FLAC/APE/WAV 等无损，MP3/M4A 等有损）
function localQualityLabel(track) {
  let path = String((track && track.audioUrl) || '')
  try { path = decodeURIComponent(path) } catch {}
  path = path.split('?')[0].split('#')[0]
  const m = /\.([a-z0-9]+)$/i.exec(path)
  const ext = (m ? m[1] : '').toLowerCase()
  const map = {
    flac: 'FLAC 无损', wav: 'WAV 无损', ape: 'APE 无损', aiff: 'AIFF 无损', aif: 'AIFF 无损', alac: 'ALAC 无损',
    mp3: 'MP3', m4a: 'AAC / M4A', aac: 'AAC', ogg: 'OGG', opus: 'OPUS', wma: 'WMA',
  }
  return map[ext] || (ext ? ext.toUpperCase() : '本地音频')
}

// 音质按钮文字：一律只显示音质本身，不显示平台 / 音源名
// QQ 音乐 / 网易云显示当前实际档位（未取流时显示已选默认档位）；本地、Jamendo、电台、Audius 显示各自音频规格
const qualityPillText = computed(() => {
  const t = currentSong.value
  if (!t) return '音质'
  if (t.source === 'qq') return currentAudioQuality.value || QQ_OPTION_SHORT[qqQuality.value] || '音质'
  if (t.source === 'netease') return currentAudioQuality.value || NETEASE_OPTION_SHORT[neteaseQuality.value] || '音质'
  if (t.source === 'local') return localQualityLabel(t)
  if (t.source === 'jamendo') return 'MP3 320k'
  if (t.source === 'radio') {
    const parts = [t.radioCodec || '', t.radioBitrate ? t.radioBitrate + 'k' : ''].filter(Boolean).join(' ')
    return parts || '直播流'
  }
  if (t.source === 'audius') return 'MP3'
  return ''
})
// 只有未播放、或正在播放 QQ 音乐 / 网易云歌曲时才能点开选择音质
const qualityEditable = computed(() => {
  const t = currentSong.value
  return !t || t.source === 'qq' || t.source === 'netease'
})
const qualityBtnTitle = computed(() => {
  const t = currentSong.value
  if (!t) return '设置 QQ 音乐 / 网易云默认音质'
  return '当前音质：' + qualityPillText.value + '（点击切换，按账号权益自动降档）'
})
const qualityStaticTitle = computed(() => '当前播放源音质：' + qualityPillText.value)
const qualityPopTitle = computed(() => {
  const s = currentSong.value && currentSong.value.source
  if (s === 'qq') return 'QQ 音乐音质'
  if (s === 'netease') return '网易云音乐音质'
  return '默认音质'
})
const qualityPopSub = computed(() => {
  const s = currentSong.value && currentSong.value.source
  if ((s === 'qq' || s === 'netease') && currentAudioQuality.value) return '当前输出 ' + currentAudioQuality.value
  return ''
})
const qualityGroups = computed(() => {
  const s = currentSong.value && currentSong.value.source
  if (s === 'qq') return [{ key: 'qq', label: 'QQ 音乐', current: qqQuality.value, options: qqQualityOptions }]
  if (s === 'netease') return [{ key: 'netease', label: '网易云音乐', current: neteaseQuality.value, options: neteaseQualityOptions }]
  return [
    { key: 'netease', label: '网易云音乐默认音质', current: neteaseQuality.value, options: neteaseQualityOptions },
    { key: 'qq', label: 'QQ 音乐默认音质', current: qqQuality.value, options: qqQualityOptions },
  ]
})
const qualityPopHint = computed(() => {
  const s = currentSong.value && currentSong.value.source
  if (s === 'qq' || s === 'netease') return '所选档位需要账号有对应权益，没有时自动降到下一档；切换后当前歌曲会立即按新音质重新取流'
  return '这里设置的是 QQ 音乐 / 网易云的默认音质；其他音源（本地、Jamendo、电台等）的音质会直接显示在播放栏上'
})
function toggleQualityPop() {
  showQuality.value = !showQuality.value
}
function resolvedQualityLabel(track) {
  if (!track) return ''
  return track.source === 'qq'
    ? (QQ_RESOLVED_LABEL[track._resolvedLevel] || track._resolvedLevel || '')
    : (NETEASE_RESOLVED_LABEL[track._resolvedLevel] || track._resolvedLevel || '')
}
// 在音质面板里点选档位：非当前平台只保存默认音质；当前正在播放的平台立刻重新取流（保持进度与播放状态，失败则还原）
async function pickQuality(key, value) {
  const prev = key === 'qq' ? qqQuality.value : neteaseQuality.value
  if (prev === value) {
    showQuality.value = false
    return
  }
  const hit = key === 'qq' ? qqQualityOptions.find((o) => o.value === value) : neteaseQualityOptions.find((o) => o.value === value)
  if (!hit) return
  if (key === 'qq') setQqQuality(value, { silent: true })
  else setNeteaseQuality(value, { silent: true })
  showQuality.value = false
  const t = currentSong.value
  const samePlatform = !!t && ((key === 'qq' && t.source === 'qq') || (key === 'netease' && t.source === 'netease'))
  const platformName = key === 'qq' ? 'QQ 音乐' : '网易云'
  if (!samePlatform) {
    showToast(`${platformName}默认音质已设为「${hit.label}」`)
    return
  }
  showToast(`${platformName}音质已切换为「${hit.label}」，正在重新取流…`)
  await reloadTrackAtQuality(t, key, prev)
}
async function reloadTrackAtQuality(track, key, prevPref) {
  if (!audioRef.value || !track) return
  const seq = ++playSeq
  const wasPlaying = isPlaying.value
  const pos = currentTime.value || 0
  const prevResolvedQuality = track._resolvedQuality
  const prevResolvedLevel = track._resolvedLevel
  const prevActiveUrl = track._resolvedAudioUrl
  track._resolvedQuality = ''
  let src = ''
  try {
    src = await resolveOnlineAudioUrl(track)
    if (!src) throw new Error('未取到播放链接')
  } catch (e) {
    // 取流失败：还原到切换前的音质选择与缓存，原歌曲继续播放
    track._resolvedQuality = prevResolvedQuality
    track._resolvedLevel = prevResolvedLevel
    track._resolvedAudioUrl = prevActiveUrl
    if (key === 'qq') setQqQuality(prevPref, { silent: true })
    else setNeteaseQuality(prevPref, { silent: true })
    if (seq === playSeq) showToast('切换音质失败：' + (e && e.message ? e.message : '该音质暂时无法取流') + '，已恢复为切换前的音质')
    return
  }
  if (seq !== playSeq || !audioRef.value || currentSong.value !== track) return
  const newLabel = resolvedQualityLabel(track)
  currentAudioQuality.value = newLabel
  const a = audioRef.value
  const resume = () => {
    try {
      if (pos > 0.2 && isFinite(a.duration)) a.currentTime = Math.min(pos, Math.max(0, a.duration - 0.2))
    } catch {}
    if (wasPlaying) a.play().catch(() => {})
  }
  a.addEventListener('loadedmetadata', resume, { once: true })
  a.src = src
  a.load()
  showToast('已按「' + (newLabel || '所选音质') + '」重新加载')
}

function mapJamendo(t) {
  const realAudio = t.audio || t.audiodownload || ''
  const bridge = typeof window !== 'undefined' ? window.auroraMusic : null
  // 桌面版走主进程代理（补 CORS 头，兼容 <audio crossorigin> 和 Web Audio 均衡器）；浏览器环境直接用原始地址
  const audioUrl = (bridge && typeof bridge.scanSongs === 'function' && realAudio)
    ? `song://remote/?url=${encodeURIComponent(realAudio)}`
    : realAudio
  return {
    name: `${t.name || 'Unknown'} - ${t.artist_name || 'Unknown'}`,
    title: t.name || '',
    artist: t.artist_name || '',
    duration: Number(t.duration) || 0,
    audioUrl,
    lrcUrl: null,
    cover: (t.album_image || t.image || '').replace(/width=\d+/, 'width=500'),
    source: 'jamendo',
    jamendoId: t.id,
    license: t.license_ccurl || '',
  }
}

async function fetchJamendo(params = {}) {
  const cid = String(jamendoClientId.value || JAMENDO_DEFAULT_CLIENT_ID).trim()
  if (!cid) return []
  jamendoError.value = ''
  try {
    const qs = new URLSearchParams({
      client_id: cid,
      format: 'json',
      limit: '30',
      audioformat: 'mp32',
      include: 'musicinfo licenses',
      ...params,
    })
    const res = await fetchWithTimeout(`${JAMENDO_BASE}/tracks/?${qs.toString()}`)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const json = await res.json()
    const h = (json && json.headers) || {}
    if (h.status !== 'success') throw new Error(h.error_message || 'Jamendo 返回异常')
    return (Array.isArray(json.results) ? json.results : [])
      .filter((t) => t && t.audio)
      .map(mapJamendo)
  } catch (e) {
    console.warn('Jamendo 加载失败（不影响本地歌曲与 Audius）', e)
    jamendoError.value = e && e.message ? e.message : String(e)
    return []
  }
}

async function saveJamendoKey() {
  const v = String(jamendoKeyInput.value || '').trim()
  jamendoClientId.value = v || JAMENDO_DEFAULT_CLIENT_ID
  try {
    if (v) localStorage.setItem(JAMENDO_KEY_STORAGE, v)
    else localStorage.removeItem(JAMENDO_KEY_STORAGE)
  } catch {}
  jamendoKeyInput.value = jamendoClientId.value
  showToast('已保存 Client ID，正在刷新 Jamendo 曲库…')
  jamendoLoading.value = true
  jamendoTrending.value = []
  jamendoSearch.value = []
  const res = await fetchJamendo({ order: 'popularity_total' })
  jamendoTrending.value = res
  jamendoLoading.value = false
  showToast(res.length ? `Jamendo 已加载 ${res.length} 首歌曲` : `Jamendo 加载失败${jamendoError.value ? '：' + jamendoError.value : ''}`)
  const kw = keyword.value.trim()
  if (kw) {
    const jRes = await fetchJamendo({ namesearch: kw, order: 'relevance' })
    if (keyword.value.trim() === kw) jamendoSearch.value = jRes
  }
}

// ===== 网易云音乐 / QQ 音乐（主进程 weapi / musicu 直连官方接口，按用户自身账号权益取流） =====
function sourceBridge() {
  const b = typeof window !== 'undefined' ? window.auroraMusic : null
  return b && b.netease && b.qq ? b : null
}

function mapNeteaseTrack(s) {
  return {
    name: `${s.name || '未知歌曲'} - ${s.artist || '未知歌手'}`,
    title: s.name || '',
    artist: s.artist || '',
    album: s.album || '',
    duration: Number(s.duration) || 0,
    audioUrl: `netease://song/${s.id}`,
    lrcUrl: null,
    cover: s.cover || '',
    source: 'netease',
    neteaseId: s.id,
  }
}

function mapQqTrack(s) {
  return {
    name: `${s.name || '未知歌曲'} - ${s.artist || '未知歌手'}`,
    title: s.name || '',
    artist: s.artist || '',
    album: s.album || '',
    duration: Number(s.duration) || 0,
    audioUrl: `qq://song/${s.mid}`,
    lrcUrl: null,
    cover: s.cover || '',
    source: 'qq',
    qqMid: s.mid,
    qqMediaMid: s.mediaMid || '',
    qqTag: s.tag || '',
    // 角标列表：歌单/推荐接口直接给数组；首页推荐单曲卡是单个 tag 字符串
    qqTags: Array.isArray(s.tags) && s.tags.length ? s.tags : (s.tag ? [s.tag] : []),
  }
}

async function loadNeteaseHot() {
  const b = sourceBridge()
  if (!b) return
  neteaseLoading.value = true
  neteaseError.value = ''
  try {
    const r = await b.netease.hot()
    if (r && r.ok && Array.isArray(r.data)) {
      neteaseTrending.value = r.data.map(mapNeteaseTrack)
    } else {
      neteaseTrending.value = []
      neteaseError.value = (r && r.message) || ''
    }
  } catch (e) {
    neteaseTrending.value = []
    neteaseError.value = String(e && e.message ? e.message : e)
  }
  neteaseLoading.value = false
}

async function loadQqHot() {
  const b = sourceBridge()
  if (!b) return
  qqLoading.value = true
  qqError.value = ''
  try {
    const r = await b.qq.hot()
    if (r && r.ok && Array.isArray(r.data)) {
      qqTrending.value = r.data.map(mapQqTrack)
    } else {
      qqTrending.value = []
      qqError.value = (r && r.message) || ''
    }
  } catch (e) {
    qqTrending.value = []
    qqError.value = String(e && e.message ? e.message : e)
  }
  qqLoading.value = false
}

// QQ 音乐页面数据：已登录 → 个性化推荐首页；未登录 → 热歌榜
async function loadQqMusic() {
  if (qqAccount.value.loggedIn) {
    await loadQqHome()
  } else {
    qqHome.value = null
    qqHomeError.value = ''
    qqPlaylistView.value = null
    qqPlaylistLoading.value = false
    await loadQqHot()
  }
}

async function loadQqHome() {
  const b = sourceBridge()
  if (!b || !b.qq.homeFeed) return
  qqHomeLoading.value = true
  qqHomeError.value = ''
  qqPlaylistView.value = null
  qqPlaylistLoading.value = false
  try {
    const r = await b.qq.homeFeed()
    if (r && r.ok && Array.isArray(r.shelves) && r.shelves.length) {
      qqHome.value = {
        shelves: r.shelves.map((sh) => ({
          ...sh,
          items: (sh.items || []).map((c) => ({ ...c })),
          songs: (sh.songs || []).map(mapQqTrack),
        })),
      }
      // 侧栏数量 & 搜索/通用列表沿用：汇总所有推荐歌曲
      qqTrending.value = r.shelves.filter((s) => s.kind === 'songs').flatMap((s) => (s.songs || []).map(mapQqTrack))
      qqError.value = ''
    } else {
      qqHome.value = null
      qqHomeError.value = (r && r.message) || '获取 QQ 音乐推荐失败'
      // 推荐失败时兜底展示热歌榜，页面不至于空白
      if (!qqTrending.value.length) await loadQqHot()
    }
  } catch (e) {
    qqHome.value = null
    qqHomeError.value = String(e && e.message ? e.message : e)
    if (!qqTrending.value.length) await loadQqHot()
  }
  qqHomeLoading.value = false
}

// 歌单标题清洗：「每日30首」这类特殊歌单接口返回的标题会带多余的「的」
function cleanQqPlaylistTitle(t, fallback) {
  const s = String(t || '').trim()
  if (!s) return fallback || 'QQ 音乐歌单'
  if (/^的?\s*每日\s*30\s*首$/.test(s)) return '每日30首'
  return s
}

// 打开推荐流里的歌单 /「每日30首」「百万收藏」「新歌推荐」等，读取歌单歌曲
async function openQqPlaylist(p) {
  const b = sourceBridge()
  if (!b || !b.qq.playlist || !p) return
  const id = String(p.id || '')
  if (!/^\d+$/.test(id)) {
    showToast('该卡片暂不支持在 Aurora Music 内打开')
    return
  }
  qqPlaylistView.value = { kind: 'playlist', id, title: p.title || 'QQ 音乐歌单', cover: p.cover || '', desc: '', songs: [], error: '' }
  qqPlaylistLoading.value = true
  if (contentRef.value) contentRef.value.scrollTop = 0
  try {
    const r = await b.qq.playlist(id, 60)
    const cur = qqPlaylistView.value
    if (!cur || cur.kind !== 'playlist' || cur.id !== id) return
    if (r && r.ok) {
      qqPlaylistView.value = {
        kind: 'playlist',
        id,
        title: cleanQqPlaylistTitle(r.title, p.title),
        cover: r.cover || p.cover || '',
        desc: r.desc || '',
        songs: (r.songs || []).map(mapQqTrack),
        error: '',
      }
      if (!(r.songs || []).length) qqPlaylistView.value.error = '这个歌单里暂时没有可播放的歌曲'
    } else {
      qqPlaylistView.value = { ...cur, error: (r && r.message) || '获取歌单失败' }
    }
  } catch (e) {
    const cur = qqPlaylistView.value
    if (cur && cur.id === id) qqPlaylistView.value = { ...cur, error: String(e && e.message ? e.message : e) }
  }
  qqPlaylistLoading.value = false
}

// 打开「热门节目」卡片（有声书 / 播客 / 广播剧）：id 即 QQ 音乐专辑（albumId），读取分集列表
async function openQqAlbum(p) {
  const b = sourceBridge()
  if (!b || !b.qq.album || !p) return
  const id = String(p.id || '')
  if (!/^\d+$/.test(id)) {
    showToast('该节目暂不支持在 Aurora Music 内打开')
    return
  }
  qqPlaylistView.value = { kind: 'album', id, title: p.title || '有声节目', cover: p.cover || '', desc: '', songs: [], error: '' }
  qqPlaylistLoading.value = true
  if (contentRef.value) contentRef.value.scrollTop = 0
  try {
    const r = await b.qq.album(id, 60)
    const cur = qqPlaylistView.value
    if (!cur || cur.kind !== 'album' || cur.id !== id) return
    if (r && r.ok) {
      const songs = (r.songs || []).map((s) => ({ ...mapQqTrack(s), qqEpisode: true }))
      const total = Number(r.total) || songs.length
      qqPlaylistView.value = {
        kind: 'album',
        id,
        title: r.title || p.title || '有声节目',
        cover: r.cover || p.cover || '',
        desc: songs.length
          ? `有声节目 · 共 ${total} 集${total > songs.length ? `，已加载前 ${songs.length} 集` : ''}，点分集即可播放`
          : '',
        songs,
        error: songs.length ? '' : '这个节目里暂时没有可播放的分集',
      }
    } else {
      qqPlaylistView.value = { ...cur, error: (r && r.message) || '获取节目列表失败' }
    }
  } catch (e) {
    const cur = qqPlaylistView.value
    if (cur && cur.id === id) qqPlaylistView.value = { ...cur, error: String(e && e.message ? e.message : e) }
  }
  qqPlaylistLoading.value = false
}

// 打开「猜你喜欢-沉浸刷歌」：调用猜你喜欢电台接口，按当前口味返回一批歌曲
async function openQqGuess(c) {
  const b = sourceBridge()
  if (!b || !b.qq.guessRadio) return
  qqPlaylistView.value = { kind: 'guess', id: 'guess', title: '猜你喜欢', cover: (c && c.cover) || '', desc: '', songs: [], error: '' }
  qqPlaylistLoading.value = true
  if (contentRef.value) contentRef.value.scrollTop = 0
  try {
    const r = await b.qq.guessRadio(50)
    const cur = qqPlaylistView.value
    if (!cur || cur.kind !== 'guess') return
    if (r && r.ok) {
      qqPlaylistView.value = {
        kind: 'guess',
        id: 'guess',
        title: '猜你喜欢',
        cover: cur.cover || '',
        desc: r.desc || '根据你的听歌口味实时推荐，多听几首会越来越准',
        songs: (r.songs || []).map(mapQqTrack),
        error: (r.songs || []).length ? '' : '暂时没有取到猜你喜欢歌曲',
      }
    } else {
      qqPlaylistView.value = { ...cur, error: (r && r.message) || '获取猜你喜欢失败' }
    }
  } catch (e) {
    const cur = qqPlaylistView.value
    if (cur && cur.kind === 'guess') qqPlaylistView.value = { ...cur, error: String(e && e.message ? e.message : e) }
  }
  qqPlaylistLoading.value = false
}

// 有声节目分集：歌手一栏只保留第一位（如「喜马拉雅」/ 主播名），避免整串主播名撑满一行
function qqEpisodeArtist(t) {
  const parts = splitName(t && t.name ? t.name : '')
  return String(parts.artist || '').split(' / ')[0]
}

// 歌单 / 猜你喜欢 / 有声节目加载失败后的重试
function retryQqView() {
  const v = qqPlaylistView.value
  if (!v) return
  if (v.kind === 'guess') return openQqGuess({ cover: v.cover })
  if (v.kind === 'album') return openQqAlbum({ id: v.id, title: v.title, cover: v.cover })
  return openQqPlaylist({ id: v.id, title: v.title, cover: v.cover })
}

function closeQqPlaylist() {
  qqPlaylistView.value = null
  qqPlaylistLoading.value = false
}

// 顶部主题卡点击：
//   - 「猜你喜欢-沉浸刷歌」：type 700 / jumptype 20001
//   - 歌单类：每日30首（jumptype 10014，id=0 时用 dirid=202）、百万收藏 / 新歌推荐（type 500 + jumptype 3003，id 本身即歌单 id）
//   - 其余（音乐搭子、杜比专区等客户端专属功能）：给出明确提示
function onQqHeroClick(c) {
  if (!c) return
  const type = Number(c.type) || 0
  const jt = Number(c.jumptype) || 0
  const cid = String(c.id || '')
  const dirid = String(c.dirid || '')
  if (type === 700 || jt === 20001) {
    openQqGuess(c)
    return
  }
  let pid = ''
  if (jt === 10014) pid = cid && cid !== '0' ? cid : dirid
  else if (jt === 3003 && type === 500) pid = cid || dirid
  else if (dirid && dirid !== '0') pid = dirid
  if (pid && pid !== '0' && /^\d+$/.test(pid)) {
    openQqPlaylist({ id: pid, title: c.title, cover: c.cover })
    return
  }
  if (type === 900) {
    showToast(`「${c.title || '该卡片'}」是 QQ 音乐客户端内的专属功能，暂不支持在 Aurora Music 内打开`)
    return
  }
  showToast('该卡片暂不支持在 Aurora Music 内打开')
}

async function refreshMusicAccounts() {
  const b = sourceBridge()
  if (!b) return
  try {
    const [nm, q] = await Promise.all([b.netease.account(), b.qq.account()])
    neteaseAccount.value = { loggedIn: !!(nm && nm.loggedIn), nick: (nm && nm.nick) || '' }
    qqAccount.value = { loggedIn: !!(q && q.loggedIn), nick: (q && q.nick) || '' }
  } catch {}
}

// 同时搜索网易云与 QQ 音乐（由搜索框防抖触发）
async function searchMusicSources(kw) {
  const b = sourceBridge()
  if (!b) return
  if (!kw) {
    neteaseSearch.value = []
    qqSearch.value = []
    return
  }
  const [nmRes, qRes] = await Promise.all([
    b.netease.search(kw).catch(() => null),
    b.qq.search(kw).catch(() => null),
  ])
  if (keyword.value.trim() !== kw) return
  neteaseSearch.value = nmRes && nmRes.ok && Array.isArray(nmRes.data) ? nmRes.data.map(mapNeteaseTrack) : []
  qqSearch.value = qRes && qRes.ok && Array.isArray(qRes.data) ? qRes.data.map(mapQqTrack) : []
}

// 播放前向主进程换取真实直链，再经 song://remote 代理（支持 CORS 与 Web Audio 均衡器）；10 分钟内复用（切换默认音质后重新取流）
async function resolveOnlineAudioUrl(track) {
  const b = sourceBridge()
  if (!b || !track) return ''
  const prefQuality = track.source === 'qq' ? qqQuality.value : track.source === 'netease' ? neteaseQuality.value : ''
  const fresh =
    track._resolvedAudioUrl &&
    Date.now() - (track._resolvedAt || 0) < 10 * 60 * 1000 &&
    track._resolvedQuality === prefQuality
  if (fresh) return track._resolvedAudioUrl
  if (track.source === 'netease' && track.neteaseId != null) {
    const r = await b.netease.songUrl(track.neteaseId, prefQuality)
    if (!r || !r.ok || !r.url) throw new Error((r && r.message) || '网易云未返回播放链接')
    track._resolvedAudioUrl = `song://remote/?url=${encodeURIComponent(r.url)}`
    track._resolvedAt = Date.now()
    track._resolvedQuality = prefQuality
    track._resolvedLevel = r.level || ''
    track._resolvedBr = r.br || 0
    return track._resolvedAudioUrl
  }
  if (track.source === 'qq' && track.qqMid) {
    const r = await b.qq.songUrl(track.qqMid, track.qqMediaMid || '', prefQuality)
    if (!r || !r.ok || !r.url) throw new Error((r && r.message) || 'QQ 音乐未返回播放链接')
    track._resolvedAudioUrl = `song://remote/?url=${encodeURIComponent(r.url)}`
    track._resolvedAt = Date.now()
    track._resolvedQuality = prefQuality
    track._resolvedLevel = r.level || ''
    return track._resolvedAudioUrl
  }
  return ''
}

// --- 网易云扫码登录 ---
function stopNeteaseQrPoll() {
  if (neteaseQrTimer) {
    clearInterval(neteaseQrTimer)
    neteaseQrTimer = null
  }
}

async function loadNeteaseQr() {
  const b = sourceBridge()
  if (!b) return
  stopNeteaseQrPoll()
  neteaseQr.value = ''
  neteaseQrStatus.value = '正在生成二维码…'
  try {
    const r = await b.netease.qrCreate()
    if (!showNeteaseLogin.value) return
    if (!r || !r.ok || !r.qrDataUrl) {
      neteaseQrStatus.value = (r && r.message) || '生成二维码失败，请点「刷新二维码」重试'
      return
    }
    neteaseQrUnikey.value = r.unikey
    neteaseQr.value = r.qrDataUrl
    neteaseQrStatus.value = '请用网易云音乐 App 扫码登录'
    neteaseQrTimer = setInterval(pollNeteaseQr, 2000)
  } catch (e) {
    neteaseQrStatus.value = '生成二维码失败：' + (e && e.message ? e.message : e)
  }
}

async function pollNeteaseQr() {
  const b = sourceBridge()
  const key = neteaseQrUnikey.value
  if (!b || !key || !showNeteaseLogin.value) return
  try {
    const r = await b.netease.qrCheck(key)
    if (!r) return
    if (r.code === 800) {
      stopNeteaseQrPoll()
      neteaseQrStatus.value = '二维码已过期，正在刷新…'
      loadNeteaseQr()
    } else if (r.code === 801) {
      neteaseQrStatus.value = '请用网易云音乐 App 扫码登录'
    } else if (r.code === 802) {
      neteaseQrStatus.value = '已扫码，请在手机上点「确认登录」'
    } else if (r.code === 803) {
      stopNeteaseQrPoll()
      neteaseAccount.value = { loggedIn: true, nick: r.nick || '网易云用户' }
      showNeteaseLogin.value = false
      showToast('网易云已登录：' + neteaseAccount.value.nick)
      loadNeteaseHot()
      const kw = keyword.value.trim()
      if (kw) searchMusicSources(kw)
    } else if (!r.ok && r.message) {
      neteaseQrStatus.value = r.message
    }
  } catch {}
}

function openNeteaseLoginDialog() {
  if (!sourceBridge()) {
    showToast('网易云登录仅桌面版可用')
    return
  }
  showNeteaseLogin.value = true
  loadNeteaseQr()
}

function closeNeteaseLoginDialog() {
  showNeteaseLogin.value = false
  stopNeteaseQrPoll()
}

async function logoutNetease() {
  const b = sourceBridge()
  if (!b) return
  try {
    await b.netease.logout()
  } catch {}
  neteaseAccount.value = { loggedIn: false, nick: '' }
  closeNeteaseLoginDialog()
  showToast('已退出网易云账号')
}

// --- QQ 音乐登录（扫码为主，支持手机 QQ / 微信；备用 Cookie） ---
function stopQqQrPoll() {
  if (qqQrTimer) {
    clearTimeout(qqQrTimer)
    qqQrTimer = null
  }
  qqQrSeq += 1
}

async function loadQqQr(kind) {
  const b = sourceBridge()
  if (!b) return
  stopQqQrPoll()
  const seq = qqQrSeq
  qqQrKind.value = kind === 'wx' ? 'wx' : 'qq'
  qqQrToken.value = ''
  qqQrImg.value = ''
  const label = qqQrKind.value === 'wx' ? '微信' : 'QQ'
  qqQrStatus.value = `正在生成${label}登录二维码…`
  try {
    const r = await b.qq.qrCreate(qqQrKind.value)
    if (seq !== qqQrSeq || !showQqLogin.value) return
    if (!r || !r.ok || !r.qrDataUrl) {
      qqQrStatus.value = (r && r.message) || '生成二维码失败，请点「刷新二维码」重试'
      return
    }
    qqQrToken.value = r.token
    qqQrImg.value = r.qrDataUrl
    qqQrStatus.value = qqQrKind.value === 'wx' ? '请用微信「扫一扫」登录' : '请用手机 QQ「扫一扫」登录'
    qqQrTimer = setTimeout(() => pollQqQr(seq), qqQrKind.value === 'wx' ? 600 : 2000)
  } catch (e) {
    qqQrStatus.value = '生成二维码失败：' + (e && e.message ? e.message : e)
  }
}

async function pollQqQr(seq) {
  const b = sourceBridge()
  if (!b || seq !== qqQrSeq || !showQqLogin.value) return
  if (qqShowCookie.value) return
  const kind = qqQrKind.value
  const token = qqQrToken.value
  if (!token) return
  try {
    const r = await b.qq.qrCheck(kind, token)
    if (seq !== qqQrSeq || !showQqLogin.value) return
    if (!r) {
      // 忽略一次空结果，继续轮询
    } else if (!r.ok) {
      qqQrStatus.value = r.message || '扫码状态查询失败'
    } else if (r.status === 'success') {
      stopQqQrPoll()
      qqAccount.value = { loggedIn: true, nick: r.nickname || 'QQ 音乐用户' }
      showQqLogin.value = false
      showToast('QQ 音乐已登录：' + qqAccount.value.nick)
      loadQqMusic()
      return
    } else if (r.status === 'scanned') {
      qqQrStatus.value = kind === 'wx' ? '已扫码，请在微信上点「确认登录」' : '已扫码，请在手机 QQ 上点「确认登录」'
    } else if (r.status === 'expired') {
      qqQrStatus.value = '二维码已过期，正在刷新…'
      loadQqQr(kind)
      return
    } else {
      qqQrStatus.value = kind === 'wx' ? '请用微信「扫一扫」登录' : '请用手机 QQ「扫一扫」登录'
    }
  } catch (e) {
    if (seq !== qqQrSeq) return
    qqQrStatus.value = '扫码状态查询失败，正在重试…'
  }
  if (seq === qqQrSeq && showQqLogin.value && !qqShowCookie.value) {
    qqQrTimer = setTimeout(() => pollQqQr(seq), kind === 'wx' ? 300 : 2000)
  }
}

function openQqLoginDialog() {
  if (!sourceBridge()) {
    showToast('QQ 音乐登录仅桌面版可用')
    return
  }
  qqCookieInput.value = ''
  qqShowCookie.value = false
  showQqLogin.value = true
  if (qqAccount.value.loggedIn) return
  loadQqQr(qqQrKind.value)
}

function closeQqLoginDialog() {
  stopQqQrPoll()
  showQqLogin.value = false
}

function showQqCookieMode(v) {
  if (v) {
    stopQqQrPoll()
    qqShowCookie.value = true
  } else {
    qqShowCookie.value = false
    loadQqQr(qqQrKind.value)
  }
}

async function saveQqCookie() {
  const b = sourceBridge()
  if (!b || qqLoginBusy.value) return
  const raw = String(qqCookieInput.value || '').trim()
  if (!raw) {
    showToast('请先粘贴 QQ 音乐 Cookie')
    return
  }
  qqLoginBusy.value = true
  try {
    const r = await b.qq.setCookie(raw)
    if (r && r.ok) {
      qqAccount.value = { loggedIn: true, nick: r.nick || 'QQ 音乐用户' }
      showQqLogin.value = false
      showToast('QQ 音乐已登录：' + qqAccount.value.nick)
      loadQqMusic()
    } else {
      showToast((r && r.message) || 'Cookie 无效')
    }
  } catch (e) {
    showToast('保存失败：' + (e && e.message ? e.message : e))
  }
  qqLoginBusy.value = false
}

async function logoutQq() {
  const b = sourceBridge()
  if (!b) return
  try {
    await b.qq.logout()
  } catch {}
  qqAccount.value = { loggedIn: false, nick: '' }
  stopQqQrPoll()
  showQqLogin.value = false
  showToast('已退出 QQ 音乐账号')
  loadQqMusic()
}

// ===== Radio Browser 免费网络电台（免 key，全球直播电台；音频同样经主进程代理播放） =====
const RADIO_BASE = 'https://de1.api.radio-browser.info'
const RADIO_CODECS = ['MP3', 'AAC', 'AAC+', 'OGG', 'OPUS', 'FLAC', 'MP3 ']

function mapRadioStation(s) {
  const realUrl = s.url_resolved || s.url || ''
  const bridge = typeof window !== 'undefined' ? window.auroraMusic : null
  const audioUrl = (bridge && typeof bridge.scanSongs === 'function' && realUrl)
    ? `song://remote/?url=${encodeURIComponent(realUrl)}`
    : realUrl
  const name = String(s.name || '未命名电台').replace(/\s+-\s+/g, ' – ').trim()
  const meta = [
    s.country || '网络电台',
    s.codec && String(s.codec).toUpperCase() !== 'UNKNOWN' ? s.codec : '',
    s.bitrate ? s.bitrate + 'k' : '',
  ].filter(Boolean).join(' · ')
  return {
    name: `${name} - ${meta}`,
    title: name,
    artist: meta,
    duration: 0,
    audioUrl,
    lrcUrl: null,
    cover: s.favicon || '',
    source: 'radio',
    isRadio: true,
    stationuuid: s.stationuuid,
    tags: s.tags || '',
    radioCodec: String(s.codec || '').trim().toUpperCase(),
    radioBitrate: Number(s.bitrate) || 0,
  }
}

async function fetchRadioStations(params = {}) {
  radioError.value = ''
  try {
    const qs = new URLSearchParams({
      hidebroken: 'true',
      limit: '60',
      order: 'votes',
      reverse: 'true',
      ...params,
    })
    const res = await fetchWithTimeout(`${RADIO_BASE}/json/stations/search?${qs.toString()}`)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const list = await res.json()
    return (Array.isArray(list) ? list : [])
      .filter((s) => {
        if (!s || !(s.url_resolved || s.url)) return false
        const u = s.url_resolved || s.url || ''
        // 排除浏览器 <audio> 无法直接播放的 HLS 流和编码未知的电台
        if (/\.m3u8(\?|$)/i.test(u)) return false
        const codec = String(s.codec || '').trim().toUpperCase()
        return !codec || codec === 'UNKNOWN' ? false : true
      })
      .map(mapRadioStation)
  } catch (e) {
    console.warn('Radio Browser 加载失败（不影响其他音乐源）', e)
    radioError.value = e && e.message ? e.message : String(e)
    return []
  }
}

async function loadRadioStations() {
  radioLoading.value = true
  const params = radioScope.value === 'cn' ? { countrycode: 'CN' } : {}
  const list = await fetchRadioStations(params)
  radioStations.value = list
  radioLoading.value = false
}

async function setRadioScope(scope) {
  if (radioScope.value === scope && radioStations.value.length) return
  radioScope.value = scope
  radioStations.value = []
  await loadRadioStations()
}

function mapLocalTracks(rawTracks, mediaBase) {
  return rawTracks.map((t) => ({
    name: t.name,
    audioUrl: mediaBase + encodeURIComponent(t.file),
    lrcUrl: t.lrc ? mediaBase + encodeURIComponent(t.lrc) : null,
    duration: 0,
    cover: t.cover ? mediaBase + encodeURIComponent(t.cover) : '',
    source: 'local',
  }))
}

// 处理桌面版扫描结果：{ dir, isCustom, defaultDir, tracks }
function applyDesktopScan(res) {
  const rawTracks = Array.isArray(res) ? res : (res && res.tracks) || []
  if (res && !Array.isArray(res) && res.dir) {
    songsDirPath.value = res.dir
    isCustomSongsDir.value = !!res.isCustom
    const parts = String(res.dir).split(/[\\/]/).filter(Boolean)
    songsDirLabel.value = res.isCustom
      ? '音乐文件夹：' + (parts[parts.length - 1] || res.dir)
      : rawTracks.length
        ? 'songs 文件夹'
        : '未选择音乐文件夹'
  }
  const list = mapLocalTracks(rawTracks, 'song://songs/')
  localSongs.value = list
  return list
}

async function loadPublicSongs(force) {
  if (loading.value && !force) return
  loading.value = true
  // 浏览器里用构建时扫描的 virtual:songs；打包成桌面软件（Electron）后改为实时扫描本机音乐文件夹
  let rawTracks = Array.isArray(localTracks) ? localTracks : []
  let mediaBase = '/songs/'
  const bridge = typeof window !== 'undefined' ? window.auroraMusic : null
  const isDesktop = !!(bridge && typeof bridge.scanSongs === 'function')
  if (isDesktop) {
    try {
      const res = await bridge.scanSongs()
      applyDesktopScan(res)
    } catch (e) {
      console.warn('Electron 扫描音乐文件夹失败，回退到构建时清单', e)
      localSongs.value = mapLocalTracks(rawTracks, mediaBase)
    }
  } else {
    localSongs.value = mapLocalTracks(rawTracks, mediaBase)
  }
  const list = localSongs.value
  jamendoLoading.value = true
  const [trending, jTrending] = await Promise.all([
    fetchAudius('/tracks/trending?limit=30'),
    fetchJamendo({ order: 'popularity_total' }),
    loadRadioStations(),
  ])
  audiusTrending.value = trending
  jamendoTrending.value = jTrending
  jamendoLoading.value = false
  loading.value = false
  // 网易云 / QQ 音乐榜单与账号状态（仅桌面版，异步不阻塞）
  if (sourceBridge()) {
    loadNeteaseHot()
    // 先拿到登录状态，再决定 QQ 音乐页展示个性化推荐（已登录）还是热歌榜（未登录）
    refreshMusicAccounts().then(() => loadQqMusic())
  }
  console.log('加载歌单完成，本地：', list.length, ' Audius：', trending.length, ' Jamendo：', jTrending.length, ' 电台：', radioStations.value.length, ' 目录：', songsDirPath.value || mediaBase)
  if (list.length) console.log('本地歌曲：', list.map((s) => `${s.name}${s.lrcUrl ? '（有歌词）' : '（无歌词）'}`).join('、'))
}

// 手动选择本机音乐文件夹（桌面版）
async function pickSongsFolder() {
  if (!desktop || typeof desktop.pickSongsDir !== 'function') return
  try {
    const res = await desktop.pickSongsDir()
    if (!res || res.canceled) return
    if (res.ok) afterSongsDirChanged(res)
  } catch (e) {
    showToast('选择音乐文件夹失败：' + (e && e.message ? e.message : e))
  }
}


function afterSongsDirChanged(res) {
  const list = applyDesktopScan(res)
  // 当前播放的本地歌曲不在新目录里 → 停止播放，避免 song:// 找不到文件
  if (
    currentSong.value &&
    currentSong.value.source === 'local' &&
    !list.some((t) => t.audioUrl === currentSong.value.audioUrl)
  ) {
    try {
      if (audioRef.value) audioRef.value.pause()
    } catch {}
    isPlaying.value = false
    currentSong.value = null
    lyrics.value = []
  }
  showToast(`已切换到音乐文件夹：${songsDirLabel.value}（${list.length} 首）`)
}

// ===== 播放控制 =====
function isCurrentTrack(t) {
  return !!(currentSong.value && t && currentSong.value.audioUrl === t.audioUrl)
}

function onCardClick(list, i, t) {
  if (isCurrentTrack(t)) {
    togglePlay()
  } else {
    playFromList(list, i)
  }
}

function playFromList(list, i) {
  if (!list || !list.length) return
  queue.value = list.slice()
  currentIndex.value = i
  playTrack(queue.value[i])
}

function playRandom() {
  const list = [...localSongs.value, ...audiusTrending.value]
  if (!list.length) return
  playFromList(list, Math.floor(Math.random() * list.length))
}

function playDefault() {
  const list = localSongs.value.length ? localSongs.value : (audiusTrending.value.length ? audiusTrending.value : onlineList)
  playFromList(list, 0)
}

function playQueueAt(i) {
  if (!queue.value.length) { playDefault(); return }
  if (i < 0) i = queue.value.length - 1
  if (i >= queue.value.length) i = 0
  currentIndex.value = i
  playTrack(queue.value[i])
}

// ===== 当前播放列表（底栏弹层） =====
function toggleQueue() {
  showQueue.value = !showQueue.value
  if (showQueue.value) {
    showEq.value = false
    scrollQueueToActive()
  }
}

// 把当前播放的那一行滚到列表中间
function scrollQueueToActive() {
  nextTick(() => {
    const box = queueListRef.value
    if (!box) return
    const el = box.querySelector('.queue-item.active')
    if (!el) return
    const top = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  })
}

function onQueueItemClick(i) {
  if (i === currentIndex.value) { togglePlay(); return }
  playQueueAt(i)
}

function onDocPointerDown(e) {
  const t = e && e.target
  if (showQueue.value && !(t && t.closest && t.closest('.queue, .pill-btn.queue-toggle'))) {
    showQueue.value = false
  }
  if (showEq.value && !(t && t.closest && t.closest('.eq-pop, .eq-btn'))) {
    showEq.value = false
  }
  if (showQuality.value && !(t && t.closest && t.closest('.q-pop, .q-btn'))) {
    showQuality.value = false
  }
}

function removeFromQueue(i) {
  if (i < 0 || i >= queue.value.length) return
  const wasCurrent = i === currentIndex.value
  const next = queue.value.slice()
  next.splice(i, 1)
  queue.value = next
  if (!next.length) {
    currentIndex.value = -1
    stopPlayback()
    return
  }
  if (wasCurrent) {
    // 删掉的是正在播放的歌 → 自动播放列表里的下一首（末尾则回到最后一首）
    const idx = Math.min(i, next.length - 1)
    currentIndex.value = idx
    playTrack(next[idx])
  } else if (i < currentIndex.value) {
    currentIndex.value -= 1
  } else {
    scrollQueueToActive()
  }
}

// 清空播放列表并停止播放
function clearQueue() {
  if (!queue.value.length) return
  queue.value = []
  currentIndex.value = -1
  stopPlayback()
  showToast('已清空播放列表')
}

function stopPlayback() {
  try {
    if (audioRef.value) {
      audioRef.value.pause()
      audioRef.value.removeAttribute('src')
      audioRef.value.load()
    }
  } catch {}
  isPlaying.value = false
  currentSong.value = null
  currentAudioQuality.value = ''
  currentTime.value = 0
  duration.value = 0
  lyrics.value = []
  lyricsLoading.value = false
  currentLyricIndex.value = -1
}

// 打乱播放列表顺序：正在播放的歌保持第一位，其余随机排列
function shuffleQueue() {
  if (queue.value.length < 2) return
  const cur = currentIndex.value >= 0 ? queue.value[currentIndex.value] : null
  const rest = queue.value.filter((_, i) => i !== currentIndex.value)
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  queue.value = cur ? [cur, ...rest] : rest
  if (cur) currentIndex.value = 0
  showToast('已打乱播放列表顺序')
  scrollQueueToActive()
}

let playSeq = 0
async function playTrack(track) {
  if (!audioRef.value || !track) return
  const seq = ++playSeq
  // 网易云 / QQ 音乐：先向主进程换取真实播放直链（失败时保持当前歌曲不变，只提示原因）
  let playSrc = track.audioUrl
  if (track.source === 'netease' || track.source === 'qq') {
    try {
      playSrc = await resolveOnlineAudioUrl(track)
    } catch (e) {
      let msg = e && e.message ? e.message : '获取播放链接失败'
      if (track.qqEpisode && /VIP|版权|无法播放|登录/.test(msg)) {
        msg = '这一集暂时播不了：可能是会员 / 付费专享分集，或已下架，换一集试试'
      }
      if (seq === playSeq) showToast(msg)
      return
    }
    if (seq !== playSeq) return
  }

  currentSong.value = track
  // 播放栏音质：QQ 音乐 / 网易云显示实际取到的档位；其他音源由模板按来源计算
  currentAudioQuality.value = resolvedQualityLabel(track)
  currentTime.value = 0
  duration.value = 0
  lyrics.value = []
  currentLyricIndex.value = -1
  lyricsLoading.value = false
  detailOffset.value = 0

  // 记入最近播放
  recentSongs.value = [track, ...recentSongs.value.filter(t => t.audioUrl !== track.audioUrl)].slice(0, 40)
  if (showQueue.value) scrollQueueToActive()

  // 均衡器已开启：确保音频接入 Web Audio 处理图并恢复上下文
  if (eqEnabled.value) { ensureEqGraph(); resumeAudioCtx() }
  audioRef.value.src = playSrc
  isPlaying.value = true

  // 歌词异步加载（不阻塞播放开始）：本地同名 .lrc → 在线按文件名搜（LRCLIB / 网易云音乐）
  loadLyricsForTrack(track)

  try {
    await audioRef.value.play()
    isPlaying.value = true
  } catch (e) {
    console.warn('播放失败（可能该曲目节点不可用或浏览器不支持该格式）', e)
    if (e && e.name !== 'AbortError') {
      isPlaying.value = false
    }
  }
}

// 歌词缓存：同一首歌再次播放时不重复请求在线歌词
const lyricCache = new Map()
const lyricCacheKey = (track) => `${track.source || ''}|${track.audioUrl}`

// 等音频元数据加载出真实时长（最多等 ms 毫秒），用于歌词匹配打分
function waitForAudioDuration(ms = 1500) {
  return new Promise((resolve) => {
    const a = audioRef.value
    const read = () => (a && isFinite(a.duration) && a.duration > 0 ? a.duration : 0)
    if (!a) return resolve(0)
    if (read()) return resolve(read())
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      a.removeEventListener('loadedmetadata', finish)
      a.removeEventListener('durationchange', finish)
      resolve(read())
    }
    const timer = setTimeout(finish, ms)
    a.addEventListener('loadedmetadata', finish)
    a.addEventListener('durationchange', finish)
  })
}

async function loadLyricsForTrack(track) {
  // 网络电台是直播流，不搜索歌词
  if (track.isRadio) {
    lyrics.value = []
    lyricsLoading.value = false
    return
  }
  // 1) 本地同名 .lrc（扫描时已配对好）
  if (track.lrcUrl) {
    try {
      const res = await fetch(track.lrcUrl)
      const text = await res.text()
      if (currentSong.value === track) {
        lyrics.value = parseLRC(text)
        if (showDetail.value) nextTick(() => scrollDetail())
      }
    } catch (e) {
      console.warn('歌词加载失败', e)
      if (currentSong.value === track) lyrics.value = []
    }
    return
  }

  // 2) 之前搜到过，直接用缓存
  const key = lyricCacheKey(track)
  if (lyricCache.has(key)) {
    if (currentSong.value === track) {
      lyrics.value = lyricCache.get(key)
      if (showDetail.value) nextTick(() => scrollDetail())
    }
    return
  }

  // 2.5) 网易云 / QQ 音乐歌曲：优先用对应平台的官方歌词
  if (track.source === 'netease' || track.source === 'qq') {
    const b = sourceBridge()
    if (b) {
      lyricsLoading.value = true
      let lines = []
      try {
        const r = track.source === 'netease'
          ? await b.netease.lyric(track.neteaseId)
          : await b.qq.lyric(track.qqMid)
        const text = r && r.ok && r.data && r.data.lyric ? r.data.lyric : ''
        lines = text ? parseLRC(text) : []
      } catch {}
      if (lines.length) {
        lyricCache.set(key, lines)
        if (currentSong.value === track) {
          lyrics.value = lines
          lyricsLoading.value = false
          if (showDetail.value) nextTick(() => scrollDetail())
        }
        return
      }
    }
  }

  // 3) 按文件名/歌名在线搜同步歌词
  lyricsLoading.value = true
  let found = []
  try {
    const dur = track.duration || (await waitForAudioDuration(1500))
    found = await fetchLyricsOnline({ ...track, duration: dur })
  } catch (e) {
    console.warn('在线歌词查询失败', e)
  }
  if (found && found.length) lyricCache.set(key, found)
  if (currentSong.value === track) {
    lyrics.value = found || []
    lyricsLoading.value = false
    if (showDetail.value) nextTick(() => scrollDetail())
  }
}

function togglePlay() {
  if (!currentSong.value || !audioRef.value) {
    playDefault()
    return
  }
  if (isPlaying.value) {
    audioRef.value.pause()
    isPlaying.value = false
  } else {
    if (eqEnabled.value) { ensureEqGraph(); resumeAudioCtx() }
    audioRef.value.play().catch(() => { isPlaying.value = false })
    isPlaying.value = true
  }
}

function prevSong() {
  if (!queue.value.length) { playDefault(); return }
  playQueueAt(currentIndex.value - 1)
}

// 自动/手动 下一首的索引：-1 表示顺序播放已到末尾，应停止
function findNextIndex(auto = false) {
  const n = queue.value.length
  if (!n) return -1
  if (playMode.value === 'shuffle') {
    if (n === 1) return 0
    let idx
    do { idx = Math.floor(Math.random() * n) } while (idx === currentIndex.value)
    return idx
  }
  if (currentIndex.value < 0) return 0
  if (currentIndex.value + 1 < n) return currentIndex.value + 1
  // 已经是最后一首：顺序播放（自动切歌时）到此停止，其他模式回到第一首
  if (auto && playMode.value === 'order') return -1
  return 0
}

function nextSong(auto = false) {
  if (!queue.value.length) { playDefault(); return }
  const isAuto = auto === true
  if (isAuto && playMode.value === 'order' && currentIndex.value >= queue.value.length - 1) {
    // 顺序播放：最后一首播完自动停止
    isPlaying.value = false
    if (audioRef.value) audioRef.value.pause()
    return
  }
  const idx = findNextIndex(isAuto)
  if (idx < 0) return
  playQueueAt(idx)
}

function onTimeUpdate() {
  if (!audioRef.value) return
  currentTime.value = audioRef.value.currentTime
  updateLyricIndex(audioRef.value.currentTime)
}

function onLoadedMetadata() {
  if (!audioRef.value) return
  // 直播流时长是 Infinity，统一记为 0（进度条禁用，右侧显示「直播」）
  const d = audioRef.value.duration
  duration.value = isFinite(d) && d > 0 ? d : 0
}

function handleEnded() {
  // 单曲循环：当前这首从头再播
  if (playMode.value === 'single' && currentSong.value && audioRef.value) {
    audioRef.value.currentTime = 0
    audioRef.value.play().then(() => { isPlaying.value = true }).catch(() => { isPlaying.value = false })
    return
  }
  nextSong(true)
}

let toastTimer = null
function showToast(msg) {
  toast.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 2600)
}

function onAudioError() {
  if (!audioRef.value || !audioRef.value.src) return
  isPlaying.value = false
  showToast('这首歌暂时无法播放，换一首或稍后重试')
}

function seekAudio(e) {
  const v = Number(e.target.value)
  if (!currentSong.value || !audioRef.value) return
  if (isFinite(v)) {
    audioRef.value.currentTime = v
    currentTime.value = v
  }
}

function setVolume() {
  if (!audioRef.value) return
  muted.value = false
  audioRef.value.muted = false
  audioRef.value.volume = Number(volume.value)
  if (volume.value > 0) lastVolume.value = volume.value
}

// 静音按钮上方弹出的竖向音量条
function onVolInput(e) {
  const v = Number(e.target.value)
  volume.value = isFinite(v) ? Math.min(1, Math.max(0, v)) : 0
  setVolume()
}

// 鼠标滚轮在静音按钮上直接调音量（上滚 +5%，下滚 -5%）
function onVolWheel(e) {
  const step = (e.deltaY || 0) < 0 ? 0.05 : -0.05
  const cur = muted.value ? 0 : Number(volume.value)
  volume.value = Math.min(1, Math.max(0, Math.round((cur + step) * 100) / 100))
  setVolume()
}

function toggleMute() {
  if (!audioRef.value) return
  if (muted.value || volume.value === 0) {
    // 取消静音 / 从 0 恢复上次音量
    muted.value = false
    if (volume.value === 0) volume.value = lastVolume.value || 0.7
    audioRef.value.muted = false
    audioRef.value.volume = Number(volume.value)
  } else {
    lastVolume.value = volume.value
    muted.value = true
    audioRef.value.muted = true
  }
}

// ===== 均衡器（Web Audio API，支持 7 段 / 10 段两种模式，±12 dB） =====
// 7 段：60 / 150 / 400 / 1K / 2.4K / 6K / 12K Hz（两端搁架，中间峰值）
// 10 段：31 / 62 / 125 / 250 / 500 / 1K / 2K / 4K / 8K / 16K Hz（标准倍频程）
const EQ_BAND_SETS = {
  7: [
    { freq: 60, label: '60', type: 'lowshelf' },
    { freq: 150, label: '150', type: 'peaking', q: 1.0 },
    { freq: 400, label: '400', type: 'peaking', q: 1.0 },
    { freq: 1000, label: '1K', type: 'peaking', q: 1.0 },
    { freq: 2400, label: '2.4K', type: 'peaking', q: 1.0 },
    { freq: 6000, label: '6K', type: 'peaking', q: 1.0 },
    { freq: 12000, label: '12K', type: 'highshelf' },
  ],
  10: [
    { freq: 31, label: '31', type: 'lowshelf' },
    { freq: 62, label: '62', type: 'peaking', q: 1.4 },
    { freq: 125, label: '125', type: 'peaking', q: 1.4 },
    { freq: 250, label: '250', type: 'peaking', q: 1.4 },
    { freq: 500, label: '500', type: 'peaking', q: 1.4 },
    { freq: 1000, label: '1K', type: 'peaking', q: 1.4 },
    { freq: 2000, label: '2K', type: 'peaking', q: 1.4 },
    { freq: 4000, label: '4K', type: 'peaking', q: 1.4 },
    { freq: 8000, label: '8K', type: 'peaking', q: 1.4 },
    { freq: 16000, label: '16K', type: 'highshelf' },
  ],
}
// 内置预设按段数区分（增益数组长度必须与段数一致）
const EQ_PRESETS_BY_MODE = {
  7: [
    { key: 'flat', label: '默认', gains: [0, 0, 0, 0, 0, 0, 0] },
    { key: 'pop', label: '流行', gains: [-1, 2, 4, 3, 1, -1, -2] },
    { key: 'rock', label: '摇滚', gains: [4, 3, -1, -2, 1, 3, 4] },
    { key: 'jazz', label: '爵士', gains: [3, 2, 1, 2, -1, -1, 2] },
    { key: 'classical', label: '古典', gains: [3, 2, 0, 0, 0, 2, 3] },
    { key: 'bass', label: '低音增强', gains: [6, 5, 3, 1, 0, 0, 0] },
    { key: 'vocal', label: '人声', gains: [-2, -1, 0, 3, 4, 3, 0] },
    { key: 'treble', label: '高音增强', gains: [0, 0, 0, 0, 2, 5, 6] },
  ],
  10: [
    { key: 'flat', label: '默认', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { key: 'pop', label: '流行', gains: [-1, 1, 3, 3, 1, 0, -1, -1, 1, 2] },
    { key: 'rock', label: '摇滚', gains: [4, 3, 2, 0, -1, -1, 1, 3, 4, 4] },
    { key: 'jazz', label: '爵士', gains: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
    { key: 'classical', label: '古典', gains: [3, 3, 2, 0, 0, 0, 0, 2, 3, 3] },
    { key: 'bass', label: '低音增强', gains: [6, 5, 4, 3, 1, 0, 0, 0, 0, 0] },
    { key: 'vocal', label: '人声', gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1] },
    { key: 'treble', label: '高音增强', gains: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6] },
  ],
}
const EQ_STORAGE_KEY = 'aurora_eq_v1'
const EQ_CUSTOM_MAX = 12 // 最多保存的自定义音效数量
const showEq = ref(false)
const eqEnabled = ref(false)
const eqBandMode = ref(7) // 7 = 7 段，10 = 10 段
const EQ_BANDS = computed(() => EQ_BAND_SETS[eqBandMode.value])
const eqPreset = ref('flat')
const eqGains = ref(EQ_BAND_SETS[7].map(() => 0))
// 切换段数时记住另一种模式的增益与预设：{ 7: { gains, preset }, 10: { gains, preset } }
const eqModeMemory = { 7: null, 10: null }
// 自定义音效（用户保存的预设）：[{ key: 'my_xxx', label, gains: [7 个或 10 个增益] }]
const eqCustomPresets = ref([])
const showEqSave = ref(false) // 是否展开「保存音效」名称输入行
const eqSaveName = ref('')
// 当前段数下的内置预设 + 同段数的自定义音效
const eqAllPresets = computed(() => [
  ...EQ_PRESETS_BY_MODE[eqBandMode.value],
  ...eqCustomPresets.value
    .filter((p) => Array.isArray(p.gains) && p.gains.length === eqBandMode.value)
    .map((p) => ({ ...p, mine: true })),
])
const eqPresetLabel = computed(() => (eqAllPresets.value.find((p) => p.key === eqPreset.value) || {}).label || '自定义')
let audioCtx = null
let mediaSource = null
let eqNodes = []

function sanitizeGains(list, len) {
  const out = []
  for (let i = 0; i < len; i++) out.push(Math.max(-12, Math.min(12, Math.round(Number(list && list[i]) || 0))))
  return out
}

// 在当前段数下按增益找匹配的预设（内置或自定义）
function findEqPresetByGains(gains) {
  return eqAllPresets.value.find(
    (p) => Array.isArray(p.gains) && p.gains.length === gains.length && p.gains.every((g, idx) => g === gains[idx])
  )
}

function persistEq() {
  try {
    const modes = {}
    for (const m of [7, 10]) {
      if (m === eqBandMode.value) modes[m] = { gains: eqGains.value, preset: eqPreset.value }
      else if (eqModeMemory[m]) modes[m] = eqModeMemory[m]
    }
    localStorage.setItem(
      EQ_STORAGE_KEY,
      JSON.stringify({
        enabled: eqEnabled.value,
        bands: eqBandMode.value,
        preset: eqPreset.value,
        gains: eqGains.value,
        modes,
        custom: eqCustomPresets.value.map((p) => ({ key: p.key, label: p.label, gains: p.gains })),
      })
    )
  } catch {}
}

function restoreEq() {
  try {
    const raw = localStorage.getItem(EQ_STORAGE_KEY)
    if (!raw) return
    const j = JSON.parse(raw)
    // 自定义音效：7 段或 10 段的都保留
    if (j && Array.isArray(j.custom)) {
      const used = new Set([...EQ_PRESETS_BY_MODE[7], ...EQ_PRESETS_BY_MODE[10]].map((p) => p.key))
      const list = []
      for (const p of j.custom) {
        if (!p || typeof p.key !== 'string' || typeof p.label !== 'string' || !/^my_[\w-]+$/.test(p.key)) continue
        if (used.has(p.key) || !p.label.trim()) continue
        const len = Array.isArray(p.gains) ? p.gains.length : 0
        if (len !== 7 && len !== 10) continue
        used.add(p.key)
        list.push({ key: p.key, label: p.label.trim().slice(0, 16), gains: sanitizeGains(p.gains, len) })
        if (list.length >= EQ_CUSTOM_MAX) break
      }
      eqCustomPresets.value = list
    }
    // 新模式（带 bands / modes 字段）
    if (j && j.modes && typeof j.modes === 'object') {
      for (const m of [7, 10]) {
        const mem = j.modes[m]
        if (mem && Array.isArray(mem.gains) && mem.gains.length === m) {
          eqModeMemory[m] = {
            gains: sanitizeGains(mem.gains, m),
            preset: typeof mem.preset === 'string' ? mem.preset : 'flat',
          }
        }
      }
      const mode = j.bands === 10 ? 10 : 7
      eqBandMode.value = mode
      const cur = eqModeMemory[mode]
      if (cur) {
        eqGains.value = cur.gains.slice()
        eqPreset.value = cur.preset
      } else if (Array.isArray(j.gains) && j.gains.length === mode) {
        eqGains.value = sanitizeGains(j.gains, mode)
        if (typeof j.preset === 'string') eqPreset.value = j.preset
      }
    } else {
      // 旧版配置（只有 gains 字段，一定是 7 段）
      if (j && Array.isArray(j.gains) && j.gains.length === 7) {
        eqGains.value = sanitizeGains(j.gains, 7)
      }
      if (j && typeof j.preset === 'string') eqPreset.value = j.preset
    }
    eqEnabled.value = !!(j && j.enabled)
  } catch {}
}
restoreEq()

// 延迟到需要时才创建 AudioContext + MediaElementSource（首次开启均衡器 / 手动调滑块 / 预设）
function ensureEqGraph() {
  if (audioCtx && mediaSource) return true
  if (!audioRef.value) return false
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return false
    audioCtx = new Ctx()
    mediaSource = audioCtx.createMediaElementSource(audioRef.value)
    buildEqChain()
    return true
  } catch (e) {
    console.warn('均衡器初始化失败', e)
    audioCtx = null
    mediaSource = null
    eqNodes = []
    return false
  }
}

// 按当前段数重建滤波器链（切换 7 段 / 10 段时就地重连，音频元素不中断）
function buildEqChain() {
  if (!audioCtx || !mediaSource) return
  const bands = EQ_BAND_SETS[eqBandMode.value]
  try { mediaSource.disconnect() } catch {}
  for (const n of eqNodes) {
    try { n.disconnect() } catch {}
  }
  eqNodes = bands.map((b) => {
    const f = audioCtx.createBiquadFilter()
    f.type = b.type
    f.frequency.value = b.freq
    if (b.q) f.Q.value = b.q
    f.gain.value = 0
    return f
  })
  mediaSource.connect(eqNodes[0])
  for (let i = 0; i < eqNodes.length - 1; i++) eqNodes[i].connect(eqNodes[i + 1])
  eqNodes[eqNodes.length - 1].connect(audioCtx.destination)
  applyEqToNodes(true)
}

// 把当前增益应用到各频段滤波器；关闭均衡器时全部归零（平直响应）
function applyEqToNodes(instant = false) {
  if (!audioCtx || !eqNodes.length) return
  const bands = EQ_BAND_SETS[eqBandMode.value]
  const gains = eqEnabled.value ? eqGains.value : bands.map(() => 0)
  const t = audioCtx.currentTime
  eqNodes.forEach((node, i) => {
    const g = Number(gains[i]) || 0
    try {
      if (instant) node.gain.setValueAtTime(g, t)
      else node.gain.setTargetAtTime(g, t, 0.025)
    } catch {
      node.gain.value = g
    }
  })
}

function resumeAudioCtx() {
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
}

function syncEqGraph() {
  if (!eqEnabled.value) {
    applyEqToNodes()
    return
  }
  ensureEqGraph()
  resumeAudioCtx()
  applyEqToNodes()
}

// 切换均衡器段数：7 段 ↔ 10 段；记住各自调节过的增益，并重连滤波链
function switchEqBandMode(mode) {
  const next = mode === 10 ? 10 : 7
  if (next === eqBandMode.value) return
  eqModeMemory[eqBandMode.value] = { gains: eqGains.value.slice(), preset: eqPreset.value }
  eqBandMode.value = next
  const saved = eqModeMemory[next]
  const bands = EQ_BAND_SETS[next]
  eqGains.value = saved && Array.isArray(saved.gains) && saved.gains.length === bands.length
    ? saved.gains.slice()
    : bands.map(() => 0)
  const match = findEqPresetByGains(eqGains.value)
  eqPreset.value = match ? match.key : (eqGains.value.some((g) => g !== 0) ? 'custom' : 'flat')
  showEqSave.value = false
  if (audioCtx && mediaSource) buildEqChain()
  syncEqGraph()
  persistEq()
  showToast(`均衡器已切换为 ${next} 段`)
}

function toggleEqEnabled() {
  eqEnabled.value = !eqEnabled.value
  syncEqGraph()
  persistEq()
  showToast(eqEnabled.value ? `均衡器已开启：${eqPresetLabel.value}` : '均衡器已关闭')
}

function applyEqPreset(key) {
  const p = eqAllPresets.value.find((x) => x.key === key)
  if (!p) return
  eqPreset.value = key
  eqGains.value = p.gains.slice()
  if (!eqEnabled.value) eqEnabled.value = true
  syncEqGraph()
  persistEq()
  showToast(`均衡器：${p.label}`)
}

function onEqGainInput(i, e) {
  const v = Math.max(-12, Math.min(12, Math.round(Number(e.target.value) || 0)))
  const next = eqGains.value.slice()
  next[i] = v
  eqGains.value = next
  // 与某个预设（内置或自定义）完全一致时回填预设名，否则标记为自定义
  const match = findEqPresetByGains(next)
  eqPreset.value = match ? match.key : 'custom'
  if (!eqEnabled.value) eqEnabled.value = true
  syncEqGraph()
  persistEq()
}

// 展开 / 收起「保存音效」名称输入行
function openEqSave() {
  showEqSave.value = !showEqSave.value
  if (showEqSave.value) {
    eqSaveName.value = ''
    nextTick(() => {
      const el = document.querySelector('.eq-name-input')
      if (el) el.focus()
    })
  }
}

// 把当前各频段增益保存为自定义音效（同名则覆盖更新），并立即选中
function saveEqPreset() {
  const name = String(eqSaveName.value || '').trim().slice(0, 16)
  if (!name) {
    showToast('请输入音效名称')
    return
  }
  const gains = eqGains.value.map((v) => Math.max(-12, Math.min(12, Math.round(Number(v) || 0))))
  const exist = eqCustomPresets.value.find((p) => p.label === name)
  let key = ''
  if (exist) {
    key = exist.key
    eqCustomPresets.value = eqCustomPresets.value.map((p) => (p.key === key ? { ...p, label: name, gains } : p))
  } else {
    if (eqCustomPresets.value.length >= EQ_CUSTOM_MAX) {
      showToast(`最多保存 ${EQ_CUSTOM_MAX} 个自定义音效，请先删除不用的`)
      return
    }
    key = 'my_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
    eqCustomPresets.value = [...eqCustomPresets.value, { key, label: name, gains }]
  }
  eqPreset.value = key
  showEqSave.value = false
  eqSaveName.value = ''
  persistEq()
  showToast(exist ? `已更新音效：${name}` : `已保存音效：${name}`)
}

// 删除自定义音效：若正在使用它，只取消选中（保留当前增益），回退为「自定义」
function deleteEqCustom(key) {
  const p = eqCustomPresets.value.find((x) => x.key === key)
  if (!p) return
  eqCustomPresets.value = eqCustomPresets.value.filter((x) => x.key !== key)
  if (eqPreset.value === key) eqPreset.value = 'custom'
  persistEq()
  showToast(`已删除音效：${p.label}`)
}

function resetEq() {
  eqGains.value = EQ_BAND_SETS[eqBandMode.value].map(() => 0)
  eqPreset.value = 'flat'
  if (!eqEnabled.value) eqEnabled.value = true
  syncEqGraph()
  persistEq()
  showToast('均衡器：默认（全部归零）')
}

function toggleEq() {
  showEq.value = !showEq.value
  if (showEq.value) {
    showQueue.value = false
    if (eqEnabled.value) ensureEqGraph()
  }
}

function formatTime(sec) {
  if (!sec || isNaN(sec) || !isFinite(sec)) return '00:00'
  const m = Math.floor(sec / 60).toString().padStart(2, '0')
  const s = Math.floor(sec % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

// ===== 底栏显示 =====
const displayTitle = computed(() => currentSong.value ? splitName(currentSong.value.name).title : '未在播放')
const displayArtist = computed(() => currentSong.value ? splitName(currentSong.value.name).artist : '挑一首歌开始吧')
const currentCover = computed(() => (currentSong.value && currentSong.value.cover) ? currentSong.value.cover : '')
const bgCover = computed(() => currentCover.value ? `url("${currentCover.value}")` : 'none')
const progressPct = computed(() => {
  if (!currentSong.value || !duration.value) return 0
  return Math.min(100, Math.max(0, currentTime.value / duration.value * 100))
})
const isLiked = computed(() => !!(currentSong.value && likedKeys.value.includes(currentSong.value.audioUrl)))

function toggleLike() {
  if (!currentSong.value) return
  toggleLikeTrack(currentSong.value)
}

// 歌单详细列表里逐首喜欢 / 取消喜欢（与底栏「喜欢」共用同一份 likedKeys）
function isLikedTrack(t) {
  return !!(t && t.audioUrl && likedKeys.value.includes(t.audioUrl))
}
function toggleLikeTrack(t) {
  if (!t || !t.audioUrl) return
  const key = t.audioUrl
  if (likedKeys.value.includes(key)) {
    likedKeys.value = likedKeys.value.filter(k => k !== key)
  } else {
    likedKeys.value = [...likedKeys.value, key]
    showToast('已加入喜欢')
  }
}
// 歌单列表角标配色：VIP 绿色描边、臻品母带金色描边（与 QQ 音乐桌面端一致），其余走中性色
function pldTagClass(tag) {
  const s = String(tag || '')
  if (/^VIP$/i.test(s)) return 'vip'
  if (/母带/.test(s)) return 'master'
  return 'other'
}

// ===== 歌词 =====
function parseLRC(text) {
  const lines = text.split(/\r?\n/)
  const result = []
  const timeReg = /\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/g

  for (const line of lines) {
    const matches = [...line.matchAll(timeReg)]
    if (!matches.length) continue
    const content = line.replace(timeReg, '').trim()
    if (!content) continue
    for (const match of matches) {
      const m = parseInt(match[1], 10)
      const s = parseInt(match[2], 10)
      const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0
      const time = m * 60 + s + ms / 1000
      result.push({ time, text: content })
    }
  }
  return result.sort((a, b) => a.time - b.time)
}

function updateLyricIndex(time) {
  if (!lyrics.value.length) return
  let index = -1
  for (let i = 0; i < lyrics.value.length; i++) {
    if (time >= lyrics.value[i].time) {
      index = i
    } else {
      break
    }
  }
  if (index !== currentLyricIndex.value) {
    currentLyricIndex.value = index
    if (showDetail.value) scrollDetail()
  }
}

// ===== 在线歌词：LRCLIB（免费开放歌词库，无需 key，CORS 放行） =====
const LRCLIB_BASE = 'https://lrclib.net/api'

function normText(s) {
  return String(s || '')
    .replace(/[（(\[【].*?[)）\]】]/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

async function fetchLyricsOnline(track) {
  // 桌面版：交给主进程按文件名搜索（LRCLIB 同步歌词 + 网易云音乐兜底，不受 CORS 限制）
  if (desktop && typeof desktop.searchLyric === 'function') {
    try {
      const r = await desktop.searchLyric({
        name: track.name,
        title: track.title || '',
        artist: track.artist || '',
        duration: track.duration || 0,
      })
      if (r && r.ok && r.lyric) {
        const lines = parseLRC(r.lyric)
        if (lines.length) {
          console.log(`歌词来源：${r.source}（${r.trackName}${r.artistName ? ' - ' + r.artistName : ''}）`)
          return lines
        }
      }
      return []
    } catch (e) {
      console.warn('主进程歌词搜索失败，改用页面内 LRCLIB 查询', e)
    }
  }

  // 纯浏览器（npm run dev 直接开网页）时走 LRCLIB（CORS 放行）
  const info = (track.title && track.artist) ? { title: track.title, artist: track.artist } : splitName(track.name)
  const wantTitle = normText(info.title)
  const wantArtist = normText(info.artist === '未知歌手' ? '' : info.artist)
  if (!wantTitle) return []

  const queries = [`${info.title} ${info.artist}`, info.title]
  const tried = new Set()

  for (const q of queries) {
    try {
      const res = await fetch(`${LRCLIB_BASE}/search?q=${encodeURIComponent(q)}&limit=12`)
      if (!res.ok) continue
      const list = await res.json()
      if (!Array.isArray(list)) continue

      // 只接受同步歌词（syncedLyrics）候选，按 歌名/歌手/时长 打分
      let best = null
      let bestScore = 0
      for (const c of list) {
        if (!c || !c.syncedLyrics || c.id == null || tried.has(c.id)) continue
        const cTitle = normText(c.trackName)
        if (!cTitle) continue
        let score = 0
        if (cTitle === wantTitle) score += 5
        else if (cTitle.includes(wantTitle) || wantTitle.includes(cTitle)) score += 2
        else continue
        const cArtist = normText(c.artistName)
        if (wantArtist && cArtist) {
          if (cArtist.includes(wantArtist) || wantArtist.includes(cArtist)) score += 3
          else if (wantArtist.split(' ').some(w => w.length > 1 && cArtist.split(' ').includes(w))) score += 1
        }
        if (track.duration && c.duration) {
          const diff = Math.abs(c.duration - track.duration)
          if (diff <= 2) score += 4
          else if (diff <= 5) score += 2
          else if (diff <= 12) score += 1
        }
        if (score > bestScore) { bestScore = score; best = c }
      }
      for (const c of list) if (c && c.id != null) tried.add(c.id)
      // 歌名完全一致（5 分）即采用；仅“歌名包含”时还需要歌手对上（2+3）
      if (best && bestScore >= 5) return parseLRC(best.syncedLyrics)
    } catch (e) {
      console.warn('LRCLIB 歌词查询失败', e)
      break
    }
  }
  return []
}

// ===== 全屏歌词详情页 =====
function openDetail() {
  showQueue.value = false
  showDetail.value = true
  nextTick(() => scrollDetail())
}

function scrollDetail() {
  nextTick(() => {
    const body = detailBody.value
    if (!body) return
    const active = body.querySelector('.detail-line.active')
    if (!active) { detailOffset.value = 0; return }
    const offset = active.offsetTop - body.clientHeight / 2 + active.clientHeight / 2
    detailOffset.value = Math.max(0, offset)
  })
}

// 越靠近当前行的歌词越清晰，远处逐渐变淡
function lyricLineStyle(idx) {
  const cur = currentLyricIndex.value
  if (cur < 0) return { opacity: Math.max(0.2, 0.9 - idx * 0.1) }
  const d = Math.abs(idx - cur)
  if (d === 0) return { opacity: 1 }
  return { opacity: Math.max(0.16, 0.86 - (d - 1) * 0.17) }
}

// 桌面版（Electron）预加载脚本暴露的接口；纯浏览器里为 null
const desktop = typeof window !== 'undefined' && window.auroraMusic ? window.auroraMusic : null

// ===== 自定义标题栏（无边框窗口）=====
const hasTitlebar = !!(desktop && desktop.hasCustomTitlebar === true)
const isMaximized = ref(false)
let offWinMaximized = null
function windowMinimize() {
  if (desktop && desktop.minimizeWindow) desktop.minimizeWindow()
}
function windowToggleMax() {
  if (desktop && desktop.toggleMaximize) {
    Promise.resolve(desktop.toggleMaximize()).then((v) => { isMaximized.value = !!v }).catch(() => {})
  }
}
function windowClose() {
  if (desktop && desktop.closeWindow) desktop.closeWindow()
}
function onTitlebarDblClick(e) {
  if (e && e.target && e.target.closest && e.target.closest('.tb-controls')) return
  windowToggleMax()
}

// ===== 软件更新（桌面版，接口见 electron/main.cjs 的 registerUpdateIpc）=====
// 更新通道走 GitHub Releases；更新失败时由主进程返回“手动下载页”网址（downloadUrl），界面提示并可用浏览器打开
const appVersion = ref('')
const appHot = ref(false) // 当前界面是否来自热补丁（只换前端、未重新安装安装包）
const updateChannel = ref('stable')
const updateChannelBusy = computed(() =>
  ['downloading', 'applying', 'verifying', 'installing'].includes(update.value.status)
)
const updateChannelLabel = computed(() => {
  if (updateChannel.value === 'stable') return '稳定版'
  if (updateChannel.value === 'beta') return 'Beta 版'
  return '自定义'
})
const showUpdate = ref(false)
const update = ref({ status: 'idle', current: '', latest: '', notes: '', notesVersions: [], message: '', configFile: '', direct: false, verify: '', progress: 0, received: 0, total: 0, speed: 0, downloadUrl: '', downloadDirectUrl: '', hot: false, hotSize: 0 })
let offUpdateProgress = null
let offUpdateInstallFailed = null
let offUpdateVerifying = null
let offUpdateInstalling = null

// 下载速度计：根据主进程每 ~150ms 推送的 received 计算瞬时速度并做平滑
let speedLastTime = 0
let speedLastBytes = 0
let speedSmooth = 0
function resetDownloadSpeed() {
  speedLastTime = 0
  speedLastBytes = 0
  speedSmooth = 0
}

function formatSpeed(bytesPerSec) {
  const n = Number(bytesPerSec) || 0
  if (n <= 0) return ''
  if (n < 1024) return `${Math.round(n)} B/s`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB/s`
  return `${(n / 1048576).toFixed(2)} MB/s`
}

function formatEta(seconds) {
  const s = Math.round(seconds)
  if (!isFinite(s) || s <= 0) return ''
  if (s < 60) return `${s} 秒`
  const m = Math.floor(s / 60)
  const r = s % 60
  if (m < 60) return r ? `${m} 分 ${r} 秒` : `${m} 分钟`
  const h = Math.floor(m / 60)
  return `${h} 小时 ${m % 60} 分`
}

const updateSpeedText = computed(() => formatSpeed(update.value.speed || 0))
// 下载进度里的已下载/总大小：热补丁用 KB，完整安装包用 MB
const updateBytesText = computed(() => {
  const { received = 0, total = 0, hot = false } = update.value || {}
  if (hot) return `${Math.round(received / 1024)} KB / ${Math.round(total / 1024)} KB`
  return `${(received / 1048576).toFixed(1)} MB / ${(total / 1048576).toFixed(1)} MB`
})
// 热补丁包大小文案（约 300 KB）
const hotSizeText = computed(() => {
  const n = Number(update.value.hotSize) || 0
  if (!n) return '约 300 KB'
  return n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`
})
// 更新说明去重：汇总跨版本说明时每个版本前已加「【vX】」标题，
// 而历史 Release 正文里可能也自带同样的版本号标题行，这里去掉紧挨着的重复版本标题
const updateNotesText = computed(() => {
  const raw = String(update.value.notes || '').trim()
  if (!raw) return ''
  const verRe = /^[【\[]\s*v?(\d+(?:\.\d+)+(?:[-.+][0-9A-Za-z.-]+)?)\s*[】\]]$/
  const out = []
  let lastVer = ''
  for (const line of raw.split(/\r?\n/)) {
    const m = line.trim().match(verRe)
    if (m) {
      if (m[1] === lastVer) continue
      lastVer = m[1]
    }
    out.push(line)
  }
  return out.join('\n').replace(/^\n+|\n{2,}$/g, '')
})
const updateEtaText = computed(() => {
  const { received = 0, total = 0, speed = 0, status } = update.value || {}
  if (status !== 'downloading' || !speed || !total || received >= total) return ''
  return formatEta((total - received) / speed)
})
// 有新版本可更新（发现新版本 / 下载中 / 校验中 / 安装中 / 已就绪）时，侧栏「设置」按钮上显示「新版本」徽标
const updateBadge = computed(() =>
  ['available', 'downloading', 'applying', 'verifying', 'installing', 'ready'].includes(update.value.status)
)

async function openUpdateDialog() {
  if (!desktop) return
  showUpdate.value = true
  await checkUpdate()
}

// 切换更新通道：stable = 源码仓库 Releases，beta = aurora-music-updates Releases
async function setUpdateChannel(channel) {
  if (!desktop || !desktop.setUpdateChannel || updateChannelBusy.value) return
  if (channel === updateChannel.value) return
  try {
    const res = await desktop.setUpdateChannel(channel)
    if (!res || !res.ok) {
      showToast((res && res.message) || '切换更新通道失败')
      return
    }
    updateChannel.value = res.channel || channel
    showToast(`已切换到${updateChannelLabel.value}更新通道`)
    await checkUpdate()
    if (update.value.status === 'available') showUpdate.value = true
  } catch (e) {
    showToast('切换更新通道失败：' + String(e && e.message ? e.message : e))
  }
}

// ===== 用户配置导出 / 导入（换电脑迁移）=====
// 导出：把 localStorage 里的均衡器配置（含自定义音效）与 Jamendo Client ID 交给主进程，
// 主进程再合并更新源、音乐文件夹设置，一起写成一个 JSON 配置文件。
async function exportUserConfig() {
  if (!desktop || !desktop.exportConfig) return
  try {
    let eq = null
    try {
      eq = JSON.parse(localStorage.getItem(EQ_STORAGE_KEY) || 'null')
    } catch {}
    let jamendoClientId = ''
    try {
      jamendoClientId = localStorage.getItem(JAMENDO_KEY_STORAGE) || ''
    } catch {}
    // 主进程配置格式里的 skin 是字符串：有自定义皮肤时把自定义皮肤列表编码在 skin 字段里（用 || 分隔），
    // 这样不需要改动主进程的 config:export / config:import 白名单，也能把自定义皮肤一起迁移到新电脑
    let skinExport = skin.value
    if (customSkins.value.length) {
      try { skinExport = `${skin.value}||${encodeURIComponent(JSON.stringify(customSkins.value))}` } catch {}
    }
    const res = await desktop.exportConfig({ eq, jamendoClientId, qqQuality: qqQuality.value, neteaseQuality: neteaseQuality.value, skin: skinExport })
    if (res && res.ok) showToast('配置已导出：' + res.path)
    else if (res && !res.canceled) showToast('导出失败：' + (res.message || '未知错误'))
  } catch (e) {
    showToast('导出失败：' + String(e && e.message ? e.message : e))
  }
}

async function importUserConfig() {
  if (!desktop || !desktop.importConfig) return
  try {
    const res = await desktop.importConfig()
    if (!res || res.canceled) return
    if (!res.ok) {
      showToast('导入失败：' + (res.message || '未知错误'))
      return
    }
    const d = res.data || {}
    try {
      if (d.eq && typeof d.eq === 'object') localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(d.eq))
      if (typeof d.jamendoClientId === 'string' && d.jamendoClientId.trim()) {
        localStorage.setItem(JAMENDO_KEY_STORAGE, d.jamendoClientId.trim())
      }
      if (typeof d.qqQuality === 'string' && qqQualityOptions.some((o) => o.value === d.qqQuality)) {
        localStorage.setItem(QQ_QUALITY_STORAGE, d.qqQuality)
      }
      if (typeof d.neteaseQuality === 'string' && neteaseQualityOptions.some((o) => o.value === d.neteaseQuality)) {
        localStorage.setItem(NETEASE_QUALITY_STORAGE, d.neteaseQuality)
      }
      if (typeof d.skin === 'string') {
        const raw = d.skin
        const sep = raw.indexOf('||')
        const skinId = (sep >= 0 ? raw.slice(0, sep) : raw).trim()
        let importedSkins = []
        if (sep >= 0) {
          try {
            const arr = JSON.parse(decodeURIComponent(raw.slice(sep + 2)))
            if (Array.isArray(arr)) importedSkins = arr.map(sanitizeCustomSkin).filter(Boolean)
          } catch {}
        }
        if (importedSkins.length) {
          const map = new Map(customSkins.value.map((s) => [s.id, s]))
          for (const s of importedSkins) map.set(s.id, s)
          customSkins.value = [...map.values()].slice(0, 30)
          localStorage.setItem(CUSTOM_SKINS_STORAGE, JSON.stringify(customSkins.value))
        }
        if (skinId && (skinOptions.some((s) => s.id === skinId) || customSkins.value.some((s) => s.id === skinId))) {
          localStorage.setItem(SKIN_STORAGE, skinId)
        }
      }
    } catch {}
    try {
      sessionStorage.setItem('aurora_config_imported', '1')
    } catch {}
    // 刷新页面让均衡器、自定义音效、Jamendo Client ID 等按导入后的配置重新初始化
    location.reload()
  } catch (e) {
    showToast('导入失败：' + String(e && e.message ? e.message : e))
  }
}

async function checkUpdate() {
  if (!desktop) return
  update.value = { ...update.value, status: 'checking', message: '', notes: '', notesVersions: [], direct: false, verify: '', progress: 0, received: 0, total: 0, speed: 0, downloadUrl: '', downloadDirectUrl: '', hot: false, hotSize: 0 }
  resetDownloadSpeed()
  try {
    const res = await desktop.checkUpdate()
    if (!res) { update.value = { ...update.value, status: 'error', message: '没有返回结果' }; return }
    if (res.channel) updateChannel.value = res.channel
    const downloadUrl = res.downloadUrl || ''
    const downloadDirectUrl = res.downloadDirectUrl || ''
    if (res.status === 'available') {
      update.value = {
        ...update.value,
        status: 'available',
        current: res.current,
        latest: res.latest,
        notes: res.notes || '',
        notesVersions: Array.isArray(res.notesVersions) ? res.notesVersions : [],
        direct: !!res.direct,
        verify: res.verify || '',
        downloadUrl,
        downloadDirectUrl,
        hot: !!res.hot,
        hotSize: Number(res.hotSize) || 0,
      }
    } else if (res.status === 'latest') {
      update.value = { ...update.value, status: 'latest', current: res.current, latest: res.latest, downloadUrl }
    } else if (res.status === 'unconfigured') {
      update.value = { ...update.value, status: 'unconfigured', current: res.current, configFile: res.configFile || '', downloadUrl }
    } else {
      update.value = { ...update.value, status: 'error', message: res.message || '检查更新失败', downloadUrl, downloadDirectUrl }
    }
  } catch (e) {
    update.value = { ...update.value, status: 'error', message: String(e && e.message ? e.message : e) }
  }
}

// 用系统默认浏览器打开发布页（手动下载备用）
async function openDownloadPage(url) {
  if (!desktop || !desktop.openDownloadPage) return
  const target = (typeof url === 'string' && url) || update.value.downloadUrl || ''
  if (!target) return
  try {
    const res = await desktop.openDownloadPage(target)
    if (res && res.ok === false) {
      update.value = { ...update.value, message: res.message || '打开下载页面失败' }
    }
  } catch (e) {
    update.value = { ...update.value, message: String(e && e.message ? e.message : e) }
  }
}

// 已手动下载好安装包：弹出文件选择框 → 校验（sha256/大小/版本）→ 运行安装包并退出
async function pickInstaller() {
  if (!desktop) return
  try {
    const res = await desktop.pickInstaller()
    if (!res || res.canceled || res.ok) return
    update.value = {
      ...update.value,
      status: 'error',
      message: res.message || '安装失败',
      downloadUrl: res.downloadUrl || update.value.downloadUrl || '',
      downloadDirectUrl: res.downloadDirectUrl || update.value.downloadDirectUrl || '',
    }
  } catch (e) {
    update.value = { ...update.value, status: 'error', message: String(e && e.message ? e.message : e) }
  }
}

// 应用热补丁：主进程下载约 300KB 前端补丁 → 校验 SHA-256 → 解到 AuroraData\web\<版本号> → 直接切换新前端
async function applyHotUpdate() {
  if (!desktop || !desktop.applyHotUpdate) return
  update.value = { ...update.value, status: 'downloading', hot: true, progress: 0, received: 0, total: update.value.hotSize || 0, speed: 0, message: '' }
  resetDownloadSpeed()
  try {
    const res = await desktop.applyHotUpdate()
    if (res && res.ok) {
      update.value = { ...update.value, status: 'applying', progress: 1, total: update.value.total || update.value.hotSize || 0, received: update.value.total || update.value.hotSize || 0 }
      // 新前端挂载后用它提示「已通过热补丁升级到 vX」
      try { localStorage.setItem('aurora_hot_applied', String(res.version || update.value.latest || '')) } catch {}
    } else {
      update.value = {
        ...update.value,
        status: 'error',
        message: (res && res.message) || '热补丁应用失败',
        downloadUrl: (res && res.downloadUrl) || update.value.downloadUrl || '',
        downloadDirectUrl: (res && res.downloadDirectUrl) || update.value.downloadDirectUrl || '',
      }
    }
  } catch (e) {
    update.value = { ...update.value, status: 'error', message: String(e && e.message ? e.message : e) }
  }
}

async function downloadUpdate() {
  if (!desktop) return
  update.value = { ...update.value, status: 'downloading', hot: false, progress: 0, received: 0, total: 0, speed: 0, message: '' }
  resetDownloadSpeed()
  const res = await desktop.downloadUpdate()
  if (res && res.ok) {
    update.value = { ...update.value, status: 'ready', progress: 1 }
  } else {
    update.value = {
      ...update.value,
      status: 'error',
      message: (res && res.message) || '下载失败',
      downloadUrl: (res && res.downloadUrl) || update.value.downloadUrl || '',
      downloadDirectUrl: (res && res.downloadDirectUrl) || update.value.downloadDirectUrl || '',
    }
  }
}

async function installUpdate() {
  if (!desktop) return
  const res = await desktop.installUpdate()
  if (!res || !res.ok) {
    update.value = {
      ...update.value,
      status: 'error',
      message: (res && res.message) || '安装失败',
      downloadUrl: (res && res.downloadUrl) || update.value.downloadUrl || '',
      downloadDirectUrl: (res && res.downloadDirectUrl) || update.value.downloadDirectUrl || '',
    }
  }
}

async function openInstallDir() {
  if (desktop) desktop.openInstallDir()
}

function onKeydown(e) {
  if (showNeteaseLogin.value && e.key === 'Escape') {
    closeNeteaseLoginDialog()
    return
  }
  if (showQqLogin.value && e.key === 'Escape') {
    closeQqLoginDialog()
    return
  }
  if (showUpdate.value) {
    if (e.key === 'Escape') showUpdate.value = false
    return
  }
  if (showQueue.value && e.key === 'Escape') {
    showQueue.value = false
    return
  }
  if (showEq.value && e.key === 'Escape') {
    showEq.value = false
    return
  }
  if (showQuality.value && e.key === 'Escape') {
    showQuality.value = false
    return
  }
  if (!showDetail.value) return
  if (e.key === 'Escape') {
    showDetail.value = false
  } else if (e.code === 'Space') {
    e.preventDefault()
    togglePlay()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    prevSong()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    nextSong()
  }
}

watch(showDetail, (v) => {
  if (v) nextTick(() => scrollDetail())
})

watch(lyrics, () => {
  if (showDetail.value) nextTick(() => scrollDetail())
})

// 搜索框输入时，同时到 Audius 曲库搜索（防抖 350ms）
let audiusSearchTimer = null
watch(keyword, (v) => {
  clearTimeout(audiusSearchTimer)
  const kw = v.trim()
  if (!kw) {
    audiusSearch.value = []
    jamendoSearch.value = []
    radioSearch.value = []
    neteaseSearch.value = []
    qqSearch.value = []
    searching.value = false
    return
  }
  searching.value = true
  audiusSearchTimer = setTimeout(async () => {
    const [res, jRes, rRes] = await Promise.all([
      fetchAudius('/tracks/search?query=' + encodeURIComponent(kw) + '&limit=30'),
      fetchJamendo({ namesearch: kw, order: 'relevance' }),
      fetchRadioStations({ name: kw, limit: '30' }),
      searchMusicSources(kw),
    ])
    if (keyword.value.trim() === kw) {
      audiusSearch.value = res
      jamendoSearch.value = jRes
      radioSearch.value = rRes
      searching.value = false
    }
  }, 350)
})

// ===== 小窗模式（置顶迷你播放器）=====
// 主窗口是播放与状态的唯一来源：这里定时把小窗需要的状态快照（歌名/歌手/封面/进度/三行歌词/播放列表/均衡器/皮肤配色）
// 通过 desktop.mini.sendState 发给主进程再转给小窗；小窗发回的指令经 onMiniCommand 调用已有的播放/均衡器函数执行，
// 声音始终由主窗口的 audio 播放，小窗只是「显示 + 遥控」，所以切到小窗不会断歌。
let offMiniCmd = null
let miniStateTimer = null
let miniLastStateJson = ''
let miniSchemeSkin = ''
let miniSchemeVal = null

// 主窗口当前皮肤的计算样式（--accent 等 CSS 变量），小窗拿来保持同一套配色（只在换皮肤时重新读取）
function miniScheme() {
  if (miniSchemeSkin === skin.value && miniSchemeVal) return miniSchemeVal
  const root = document.querySelector('.app')
  const cs = root ? getComputedStyle(root) : null
  const v = (n) => (cs ? cs.getPropertyValue(n).trim() : '')
  miniSchemeVal = {
    accent: v('--accent'), accentRgb: v('--accent-rgb'),
    accentDeep: v('--accent-deep'), accentDeepRgb: v('--accent-deep-rgb'),
    accent2: v('--accent2'), accent2Rgb: v('--accent2-rgb'),
    bg0: v('--bg-0'), bg1: v('--bg-1'),
  }
  miniSchemeSkin = skin.value
  return miniSchemeVal
}

// 三行歌词窗口：上一句 / 当前句 / 下一句（由歌词数组和当前高亮行得到）
function miniLyricView() {
  const list = lyrics.value || []
  if (!list.length) return { has: false, prev: '', cur: '', next: '' }
  const idx = currentLyricIndex.value
  const pick = (i) => (i >= 0 && i < list.length ? String(list[i].text || '').trim().slice(0, 80) : '')
  const cur = idx < 0 ? 0 : idx
  return { has: true, prev: idx < 0 ? '' : pick(idx - 1), cur: pick(cur), next: pick(cur + 1) }
}

function miniEqState() {
  return {
    enabled: !!eqEnabled.value,
    mode: eqBandMode.value === 10 ? 10 : 7,
    preset: eqPreset.value,
    presetLabel: eqPresetLabel.value,
    gains: eqGains.value.slice(),
    bands: EQ_BANDS.value.map((b) => ({ label: b.label, freq: b.freq })),
    presets: eqAllPresets.value.map((p) => ({ key: p.key, label: p.label, mine: !!p.mine })),
  }
}

function buildMiniState() {
  return {
    playing: !!isPlaying.value,
    hasTrack: !!currentSong.value,
    title: displayTitle.value,
    artist: displayArtist.value,
    cover: currentCover.value,
    current: Math.round((Number(currentTime.value) || 0) * 10) / 10,
    duration: Number(duration.value) > 0 ? duration.value : 0,
    isRadio: !!(currentSong.value && currentSong.value.isRadio),
    lyric: miniLyricView(),
    queue: (queue.value || []).map((t) => {
      const p = splitName(t.name || '')
      return { title: p.title, artist: p.artist, cover: t.cover || '', dur: Number(t.duration) > 0 ? t.duration : 0 }
    }),
    index: currentIndex.value,
    eq: miniEqState(),
    scheme: miniScheme(),
  }
}

// 推送状态快照给小窗（内容没变就不发，避免无意义的 IPC）
function pushMiniState(force = false) {
  if (!desktop || !desktop.mini || !desktop.mini.sendState) return
  try {
    const s = buildMiniState()
    const json = JSON.stringify(s)
    if (!force && json === miniLastStateJson) return
    miniLastStateJson = json
    desktop.mini.sendState(s)
  } catch {}
}

// 小窗发来的指令（播放/暂停、上下首、进度、点歌、均衡器开关/段数/预设/频段/保存/归零）
function onMiniCommand(msg) {
  if (!msg || !msg.type) return
  const t = String(msg.type)
  try {
    if (t === 'toggle') togglePlay()
    else if (t === 'prev') prevSong()
    else if (t === 'next') nextSong()
    else if (t === 'seek') {
      const time = Number(msg.time)
      if (currentSong.value && audioRef.value && isFinite(time)) {
        const maxDur = Number(duration.value) > 0 ? Number(duration.value) : (isFinite(audioRef.value.duration) ? audioRef.value.duration : 0)
        const v = Math.max(0, Math.min(maxDur > 0 ? maxDur : time, time))
        audioRef.value.currentTime = v
        currentTime.value = v
        updateLyricIndex(v)
      }
    } else if (t === 'playIndex') {
      const i = Math.max(0, Math.min(queue.value.length - 1, Math.round(Number(msg.index) || 0)))
      if (queue.value.length && i >= 0) playQueueAt(i)
    } else if (t === 'eq:toggle') toggleEqEnabled()
    else if (t === 'eq:mode') switchEqBandMode(Number(msg.mode) === 10 ? 10 : 7)
    else if (t === 'eq:preset') applyEqPreset(String(msg.key || ''))
    else if (t === 'eq:band') {
      const i = Number(msg.index)
      if (i >= 0 && i < eqGains.value.length) onEqGainInput(i, { target: { value: msg.value } })
    } else if (t === 'eq:reset') resetEq()
    else if (t === 'eq:save') {
      const name = String(msg.name || '').trim().slice(0, 16)
      if (name) {
        eqSaveName.value = name
        saveEqPreset()
      }
    }
  } catch (e) {
    console.warn('小窗指令执行失败：', e)
  }
  pushMiniState(true)
}

// 底栏「小窗」按钮：打开固定在屏幕最上层的迷你窗口（主界面同时隐藏）
async function openMiniMode() {
  if (!desktop || !desktop.mini || !desktop.mini.open) {
    showToast('小窗模式仅在桌面版可用')
    return
  }
  pushMiniState(true)
  try {
    const r = await desktop.mini.open()
    if (r && r.ok === false) {
      showToast('小窗打开失败：' + (r.message || '未知错误'))
      return
    }
    showToast('已进入小窗模式：主界面已收起，点小窗右上角 ↩ 可返回')
  } catch {
    showToast('小窗打开失败')
  }
}

onMounted(async () => {
  if (audioRef.value) audioRef.value.volume = volume.value
  // 导入配置后页面会自动刷新一次，刷新完成后提示导入成功
  try {
    if (sessionStorage.getItem('aurora_config_imported')) {
      sessionStorage.removeItem('aurora_config_imported')
      showToast('配置已导入：皮肤、均衡器、自定义音效与默认音质已恢复')
    }
  } catch {}
  window.addEventListener('keydown', onKeydown)
  // 点击播放列表弹层和「播放列表」按钮以外的区域 → 自动收起弹层
  document.addEventListener('pointerdown', onDocPointerDown)
  loadPublicSongs()
  if (desktop) {
    // 告诉主进程：前端已经成功挂载（热补丁前端首次加载成功后由此确认，避免下次启动被回退）
    try { if (desktop.reportWebReady) desktop.reportWebReady() } catch {}
    try {
      const info = await desktop.getAppInfo()
      if (info) {
        appVersion.value = info.version || ''
        appHot.value = !!info.hot
        if (info.channel) updateChannel.value = info.channel
      }
    } catch {}
    // 刚通过热补丁升级上来：给一次提示
    try {
      const hv = localStorage.getItem('aurora_hot_applied')
      if (hv) {
        localStorage.removeItem('aurora_hot_applied')
        setTimeout(() => showToast('已通过热补丁升级到 v' + hv + '，无需重新安装'), 700)
      }
    } catch {}
    // 自定义标题栏：初始化最大化状态并监听窗口最大化 / 还原
    if (hasTitlebar) {
      try {
        if (desktop.isWindowMaximized) isMaximized.value = !!(await desktop.isWindowMaximized())
      } catch {}
      if (desktop.onMaximizedChange) {
        offWinMaximized = desktop.onMaximizedChange((v) => { isMaximized.value = !!v })
      }
    }
    if (desktop.onUpdateProgress) {
      offUpdateProgress = desktop.onUpdateProgress((p) => {
        if (!p) return
        const total = p.total || 0
        const received = p.received || 0
        // 用相邻两次进度推送的字节差 / 时间差估算下载速度，再做指数平滑避免数字乱跳
        const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
        if (!speedLastTime) {
          speedLastTime = now
          speedLastBytes = received
        } else if (received > speedLastBytes && now > speedLastTime) {
          const inst = (received - speedLastBytes) / ((now - speedLastTime) / 1000)
          speedSmooth = speedSmooth > 0 ? speedSmooth * 0.65 + inst * 0.35 : inst
          speedLastTime = now
          speedLastBytes = received
        }
        update.value = { ...update.value, received, total, progress: total ? Math.min(1, received / total) : 0, speed: speedSmooth }
      })
    }
    // 主进程校验/自动安装前先更新界面提示
    if (desktop.onUpdateVerifying) {
      offUpdateVerifying = desktop.onUpdateVerifying(() => {
        update.value = { ...update.value, status: 'verifying' }
      })
    }
    if (desktop.onUpdateInstalling) {
      offUpdateInstalling = desktop.onUpdateInstalling(() => {
        update.value = { ...update.value, status: 'installing' }
      })
    }
    if (desktop.onUpdateInstallFailed) {
      offUpdateInstallFailed = desktop.onUpdateInstallFailed((p) => {
        update.value = {
          ...update.value,
          status: 'error',
          message: (p && p.message) || '自动安装失败，请手动选择安装包',
          downloadUrl: (p && p.downloadUrl) || update.value.downloadUrl || '',
        }
      })
    }
    // 小窗模式：监听小窗指令，并定时（300ms）对比推送状态快照（内容有变化才发）
    if (desktop.mini) {
      if (desktop.mini.onCmd) offMiniCmd = desktop.mini.onCmd(onMiniCommand)
      miniStateTimer = setInterval(pushMiniState, 300)
      pushMiniState(true)
    }
    // 启动时自动检查一次更新，有新版本就直接弹窗提示（自动比对版本号）
    try {
      await checkUpdate()
      if (update.value.status === 'available') showUpdate.value = true
    } catch {}
  }
})

onUnmounted(() => {
  stopNeteaseQrPoll()
  stopQqQrPoll()
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('pointerdown', onDocPointerDown)
  if (offUpdateProgress) offUpdateProgress()
  if (offUpdateInstallFailed) offUpdateInstallFailed()
  if (offUpdateVerifying) offUpdateVerifying()
  if (offUpdateInstalling) offUpdateInstalling()
  if (offWinMaximized) offWinMaximized()
  // 小窗模式：停止状态推送并解绑指令监听
  if (miniStateTimer) { clearInterval(miniStateTimer); miniStateTimer = null }
  if (offMiniCmd) { offMiniCmd(); offMiniCmd = null }
})
</script>

<style scoped>
* { box-sizing: border-box; }

.app {
  --text: #f3f4fa;
  --text-dim: rgba(232, 236, 250, 0.74);
  --text-faint: rgba(232, 236, 250, 0.5);
  /* ===== 皮肤（主题）变量：默认「极光」皮肤 ===== */
  --accent: #a78bfa;
  --accent-rgb: 167, 139, 250;
  --accent-deep: #6366f1;
  --accent-deep-rgb: 99, 102, 241;
  --accent-mid: #8b5cf6;
  --accent-mid-rgb: 139, 92, 246;
  --accent2: #22d3ee;
  --accent2-rgb: 34, 211, 238;
  --accent-soft: #c4b5fd;
  --accent-ink: #ede9ff;
  --accent2-soft: #a5f3fc;
  --accent-shadow-rgb: 88, 60, 200;
  --on-accent: #ffffff;
  --bg-a: #1d1640;
  --bg-b: #0b2b36;
  --bg-0: #0b0c18;
  --bg-1: #070812;
  --blob-a: #5b2be0;
  --blob-b: #0e7490;
  --blob-c: #be185d;
  --line: rgba(255, 255, 255, 0.1);
  position: relative;
  display: flex;
  height: 100vh;
  overflow: hidden;
  color: var(--text);
  font-family: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", -apple-system, "Segoe UI", sans-serif;
  font-size: 14px;
  background: var(--bg-1);
  -webkit-font-smoothing: antialiased;
}

/* ===== 内置皮肤：只覆盖主题变量，整套界面（背景光斑、按钮、滑块、高亮）随皮肤一起变 ===== */
/* 深海：冷蓝 + 青，静谧 */
.app[data-skin="ocean"] {
  --accent: #60a5fa;
  --accent-rgb: 96, 165, 250;
  --accent-deep: #2563eb;
  --accent-deep-rgb: 37, 99, 235;
  --accent-mid: #3b82f6;
  --accent-mid-rgb: 59, 130, 246;
  --accent2: #38bdf8;
  --accent2-rgb: 56, 189, 248;
  --accent-soft: #93c5fd;
  --accent-ink: #dbeafe;
  --accent2-soft: #bae6fd;
  --accent-shadow-rgb: 30, 64, 175;
  --on-accent: #ffffff;
  --bg-a: #0b2447;
  --bg-b: #06364a;
  --bg-0: #071426;
  --bg-1: #040a16;
  --blob-a: #1d4ed8;
  --blob-b: #0891b2;
  --blob-c: #0f766e;
}
/* 落日：橙红 + 琥珀，温暖 */
.app[data-skin="sunset"] {
  --accent: #fb923c;
  --accent-rgb: 251, 146, 60;
  --accent-deep: #f43f5e;
  --accent-deep-rgb: 244, 63, 94;
  --accent-mid: #fb7185;
  --accent-mid-rgb: 251, 113, 133;
  --accent2: #fbbf24;
  --accent2-rgb: 251, 191, 36;
  --accent-soft: #fdba74;
  --accent-ink: #ffedd5;
  --accent2-soft: #fde68a;
  --accent-shadow-rgb: 154, 52, 18;
  --on-accent: #ffffff;
  --bg-a: #3b1322;
  --bg-b: #3a1f0b;
  --bg-0: #190d12;
  --bg-1: #0b0508;
  --blob-a: #e11d48;
  --blob-b: #ea580c;
  --blob-c: #be185d;
}
/* 森野：翠绿 + 青柠，清爽 */
.app[data-skin="forest"] {
  --accent: #34d399;
  --accent-rgb: 52, 211, 153;
  --accent-deep: #0d9488;
  --accent-deep-rgb: 13, 148, 136;
  --accent-mid: #10b981;
  --accent-mid-rgb: 16, 185, 129;
  --accent2: #a3e635;
  --accent2-rgb: 163, 230, 53;
  --accent-soft: #6ee7b7;
  --accent-ink: #d1fae5;
  --accent2-soft: #d9f99d;
  --accent-shadow-rgb: 6, 95, 70;
  --on-accent: #052e22;
  --bg-a: #0b2b24;
  --bg-b: #13290f;
  --bg-0: #071310;
  --bg-1: #040a08;
  --blob-a: #047857;
  --blob-b: #4d7c0f;
  --blob-c: #0f766e;
}
/* 樱粉：粉紫，柔和 */
.app[data-skin="sakura"] {
  --accent: #f472b6;
  --accent-rgb: 244, 114, 182;
  --accent-deep: #a855f7;
  --accent-deep-rgb: 168, 85, 247;
  --accent-mid: #d946ef;
  --accent-mid-rgb: 217, 70, 239;
  --accent2: #a78bfa;
  --accent2-rgb: 167, 139, 250;
  --accent-soft: #f9a8d4;
  --accent-ink: #fce7f3;
  --accent2-soft: #ddd6fe;
  --accent-shadow-rgb: 134, 25, 143;
  --on-accent: #ffffff;
  --bg-a: #33123a;
  --bg-b: #3d1230;
  --bg-0: #180a1a;
  --bg-1: #0a050c;
  --blob-a: #be185d;
  --blob-b: #7e22ce;
  --blob-c: #db2777;
}
/* 黑金：金 + 古铜，沉稳 */
.app[data-skin="gold"] {
  --accent: #f5c451;
  --accent-rgb: 245, 196, 81;
  --accent-deep: #b45309;
  --accent-deep-rgb: 180, 83, 9;
  --accent-mid: #d97706;
  --accent-mid-rgb: 217, 119, 6;
  --accent2: #eab308;
  --accent2-rgb: 234, 179, 8;
  --accent-soft: #fde68a;
  --accent-ink: #fef3c7;
  --accent2-soft: #fef08a;
  --accent-shadow-rgb: 120, 72, 10;
  --on-accent: #1a1203;
  --bg-a: #2a2110;
  --bg-b: #1c170c;
  --bg-0: #100d08;
  --bg-1: #070604;
  --blob-a: #a16207;
  --blob-b: #78350f;
  --blob-c: #854d0e;
}
/* 石墨：银灰极简 */
.app[data-skin="graphite"] {
  --accent: #cbd5e1;
  --accent-rgb: 203, 213, 225;
  --accent-deep: #64748b;
  --accent-deep-rgb: 100, 116, 139;
  --accent-mid: #94a3b8;
  --accent-mid-rgb: 148, 163, 184;
  --accent2: #e2e8f0;
  --accent2-rgb: 226, 232, 240;
  --accent-soft: #e2e8f0;
  --accent-ink: #f1f5f9;
  --accent2-soft: #f1f5f9;
  --accent-shadow-rgb: 51, 65, 85;
  --on-accent: #0b0e13;
  --bg-a: #1c2027;
  --bg-b: #12151a;
  --bg-0: #0f1115;
  --bg-1: #07080a;
  --blob-a: #3f4756;
  --blob-b: #2b323d;
  --blob-c: #4b5563;
}

/* ===== 自定义标题栏（无边框窗口）===== */
.app.has-titlebar { padding-top: 36px; }
.app.has-titlebar .sidebar { height: calc(100vh - 36px - 14px - 102px); }
.app.has-titlebar .main { height: calc(100vh - 36px - 102px); }
.titlebar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 36px;
  z-index: 75;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-left: 14px;
  background: linear-gradient(180deg, rgba(18, 20, 38, 0.88) 0%, rgba(10, 11, 24, 0.72) 100%);
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  backdrop-filter: blur(28px) saturate(160%);
  -webkit-backdrop-filter: blur(28px) saturate(160%);
  -webkit-app-region: drag;
  user-select: none;
}
.tb-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  pointer-events: none;
}
.tb-logo {
  width: 20px;
  height: 20px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--on-accent);
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 55%, var(--accent2) 130%);
  box-shadow: 0 4px 12px rgba(var(--accent-deep-rgb), 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.4);
  flex-shrink: 0;
}
.tb-name {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.3px;
  color: rgba(243, 244, 250, 0.82);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tb-controls {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 30px;
  margin-right: 10px;
  padding: 2px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.055);
  border: 1px solid rgba(255, 255, 255, 0.09);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 4px 14px rgba(0, 0, 0, 0.2);
  box-sizing: border-box;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
}
.tb-sep { width: 1px; height: 12px; margin: 0 2px; border-radius: 1px; background: rgba(255, 255, 255, 0.14); flex-shrink: 0; }
.tb-btn {
  width: 38px;
  height: 24px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: rgba(243, 244, 250, 0.66);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: background 0.16s ease, color 0.16s ease, transform 0.12s ease, box-shadow 0.16s ease;
  -webkit-app-region: no-drag;
}
.tb-btn:hover { background: rgba(255, 255, 255, 0.13); color: #fff; }
.tb-btn:active { background: rgba(255, 255, 255, 0.2); transform: scale(0.93); }
.tb-btn.close:hover { background: #e5484d; color: #fff; box-shadow: 0 3px 10px rgba(229, 72, 77, 0.45); }
.tb-btn.close:active { background: #cf353a; color: #fff; box-shadow: none; }
.tb-btn.tb-mini { color: var(--accent-soft); background: rgba(var(--accent-mid-rgb), 0.18); box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.22); }
.tb-btn.tb-mini:hover { background: rgba(var(--accent-mid-rgb), 0.34); color: #fff; }
.tb-btn.tb-mini:active { background: rgba(var(--accent-mid-rgb), 0.42); color: #fff; }
.tb-btn .ico { pointer-events: none; }
/* 最大化时去掉窗口圆角阴影观感 */
.app.has-titlebar.is-max .titlebar { backdrop-filter: none; -webkit-backdrop-filter: none; background: rgba(12, 13, 26, 0.96); }

/* ===== 背景氛围 ===== */
.bg {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  background:
    radial-gradient(1200px 700px at 12% -10%, var(--bg-a) 0%, transparent 60%),
    radial-gradient(1000px 700px at 110% 20%, var(--bg-b) 0%, transparent 55%),
    linear-gradient(180deg, var(--bg-0) 0%, var(--bg-1) 100%);
}
.bg-cover {
  position: absolute;
  inset: -12%;
  background-position: center;
  background-size: cover;
  filter: blur(90px) saturate(1.5) brightness(0.85);
  opacity: 0.55;
  transform: scale(1.1);
  transition: background-image 0.8s ease, opacity 0.8s ease;
}
.blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(100px);
  will-change: transform;
}
.blob-a { width: 560px; height: 560px; left: -160px; top: -180px; background: var(--blob-a); opacity: 0.5; animation: drift1 22s ease-in-out infinite alternate; }
.blob-b { width: 480px; height: 480px; right: -140px; top: 8%; background: var(--blob-b); opacity: 0.45; animation: drift2 26s ease-in-out infinite alternate; }
.blob-c { width: 460px; height: 460px; left: 32%; bottom: -220px; background: var(--blob-c); opacity: 0.32; animation: drift3 30s ease-in-out infinite alternate; }
.bg-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(120% 90% at 50% 40%, transparent 40%, rgba(4, 5, 12, 0.72) 100%);
}
@keyframes drift1 { to { transform: translate(90px, 70px) scale(1.12); } }
@keyframes drift2 { to { transform: translate(-80px, 110px) scale(0.92); } }
@keyframes drift3 { to { transform: translate(-110px, -80px) scale(1.1); } }

/* ===== 液态玻璃 ===== */
.glass {
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.1) 0%, rgba(255, 255, 255, 0.035) 42%, rgba(255, 255, 255, 0.05) 100%);
  backdrop-filter: blur(40px) saturate(180%);
  -webkit-backdrop-filter: blur(40px) saturate(180%);
  border: 1px solid rgba(255, 255, 255, 0.11);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 -1px 0 rgba(255, 255, 255, 0.04);
}

/* ===== 侧边栏 ===== */
.sidebar {
  position: relative;
  z-index: 2;
  flex-shrink: 0;
  width: 236px;
  height: calc(100vh - 14px - 102px);
  margin: 14px 0 0 14px;
  padding: 22px 14px 16px;
  border-radius: 28px;
  display: flex;
  flex-direction: column;
}
.brand {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 2px 8px 0;
}
.brand-logo {
  width: 38px;
  height: 38px;
  border-radius: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--on-accent);
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 55%, var(--accent2) 130%);
  box-shadow: 0 10px 24px rgba(var(--accent-deep-rgb), 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.4);
  flex-shrink: 0;
}
.brand-text { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
.brand-text b { font-size: 18px; font-weight: 760; letter-spacing: 0.4px; }
.brand-text span { font-size: 11.5px; color: var(--text-faint); margin-top: 2px; }

.nav {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 28px;
}
.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 46px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: 15px;
  background: transparent;
  color: var(--text-dim);
  font-size: 14.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.25s ease, color 0.25s ease, border-color 0.25s ease, transform 0.2s ease;
}
.nav-item:hover { background: rgba(255, 255, 255, 0.06); color: var(--text); }
.nav-item:active { transform: scale(0.985); }
.nav-item.active {
  color: #fff;
  background: linear-gradient(100deg, rgba(var(--accent-mid-rgb), 0.36) 0%, rgba(var(--accent-deep-rgb), 0.2) 55%, rgba(var(--accent2-rgb), 0.08) 100%);
  border-color: rgba(var(--accent-rgb), 0.35);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 8px 22px rgba(var(--accent-shadow-rgb), 0.28);
}
.nav-badge {
  margin-left: auto;
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-dim);
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
}
.nav-item.active .nav-badge { color: #e9e4ff; background: rgba(255, 255, 255, 0.16); }
/* 发现新版本时，侧栏「设置」按钮右侧只显示「向上更新箭头」图标（不显示文字） */
.nav-item .upd-arrow {
  margin-left: auto;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  color: #2a1600;
  background: linear-gradient(120deg, #fde68a 0%, #f59e0b 100%);
  box-shadow: 0 0 10px rgba(245, 158, 11, 0.55);
  animation: updGlow 1.8s ease-in-out infinite;
}
@keyframes updGlow {
  0%, 100% { box-shadow: 0 0 6px rgba(245, 158, 11, 0.4); }
  50% { box-shadow: 0 0 16px rgba(245, 158, 11, 0.9); }
}

.side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 10px; position: relative; }
.side-set { margin-top: 0; }
/* ===== 皮肤入口（「设置」按钮旁边） ===== */
/* 「设置」与「皮肤」两个按钮等高、等宽各占一半，内容（图标+文字）在按钮内居中 */
.side-tools { display: flex; align-items: stretch; gap: 8px; }
.side-tools > * { flex: 1 1 50%; min-width: 0; }
.side-tools > button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 46px;
  padding: 0 10px;
  font-size: 14.5px;
  font-weight: 500;
}
.side-tools > button span { white-space: nowrap; }
/* 有更新提示时：更新箭头与图标、文字同一行水平居中（三者垂直中心对齐）；
   通过给「设置」按钮加 has-upd 类稍微收紧内边距和间距，让 设置 文字自然左移，箭头跟在文字右侧同一水平线上 */
.side-tools .side-set.has-upd { padding: 0 8px; gap: 6px; }
.side-tools .side-set .upd-arrow {
  margin-left: 0;
  width: 16px;
  height: 16px;
}
/* 皮肤按钮的默认、悬停、选中态与「设置」按钮（.nav-item）完全一致 */
.side-skin-btn {
  border-radius: 15px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-dim);
  cursor: pointer;
  transition: background 0.25s ease, color 0.25s ease, border-color 0.25s ease, transform 0.2s ease;
}
.side-skin-btn:hover { background: rgba(255, 255, 255, 0.06); color: var(--text); }
.side-skin-btn:active { transform: scale(0.985); }
.side-skin-btn.active {
  color: #fff;
  background: linear-gradient(100deg, rgba(var(--accent-mid-rgb), 0.36) 0%, rgba(var(--accent-deep-rgb), 0.2) 55%, rgba(var(--accent2-rgb), 0.08) 100%);
  border-color: rgba(var(--accent-rgb), 0.35);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 8px 22px rgba(var(--accent-shadow-rgb), 0.28);
}
.side-skin-btn.active:hover { color: #fff; }

/* ===== 皮肤页面 ===== */
.skin-cur-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(var(--accent-rgb), 0.3);
  background: rgba(var(--accent-mid-rgb), 0.16);
  color: var(--accent-soft);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.skin-page { display: flex; flex-direction: column; gap: 16px; width: 100%; padding-bottom: 28px; }
.skin-card {
  border-radius: 20px;
  padding: 20px 22px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.skin-page-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 12px;
  margin-top: 12px;
}
.skin-card-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-dim);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
.skin-card-tile:hover { background: rgba(255, 255, 255, 0.09); color: #fff; transform: translateY(-2px); border-color: rgba(255, 255, 255, 0.16); }
.skin-card-tile:focus-visible { outline: 2px solid rgba(var(--accent-rgb), 0.7); outline-offset: 2px; }
.skin-card-tile.active {
  color: #fff;
  border-color: rgba(var(--accent-rgb), 0.65);
  background: rgba(var(--accent-rgb), 0.14);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.12);
}
.skin-prev { position: relative; display: block; width: 100%; height: 34px; border-radius: 10px; overflow: hidden; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35); }
.skin-prev.big { height: 82px; border-radius: 12px; }
.skin-prev i { position: absolute; right: -10px; bottom: -18px; width: 64px; height: 64px; border-radius: 50%; background: rgba(255, 255, 255, 0.24); filter: blur(10px); }
.skin-prev.big::after {
  content: '';
  position: absolute;
  left: 12px;
  top: 12px;
  width: 34px;
  height: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.35);
  box-shadow: 0 16px 0 -2px rgba(255, 255, 255, 0.22), 0 28px 0 -2px rgba(255, 255, 255, 0.14);
}
.skin-page-tile-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; min-height: 20px; }
.skin-page-tile-name { flex: 1; min-width: 0; font-size: 13px; font-weight: 650; letter-spacing: 0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.skin-use-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  font-style: normal;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--accent-soft);
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(var(--accent-mid-rgb), 0.2);
  border: 1px solid rgba(var(--accent-rgb), 0.32);
  white-space: nowrap;
}
.skin-tile-ops { display: flex; gap: 5px; }
.skin-op-btn {
  flex: 1;
  height: 26px;
  padding: 0 8px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-dim);
  font-size: 11px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}
.skin-op-btn:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
.skin-op-btn.danger:hover { background: rgba(239, 68, 68, 0.24); border-color: rgba(239, 68, 68, 0.45); color: #fecaca; }
.skin-empty {
  margin-top: 12px;
  padding: 24px 12px;
  border-radius: 14px;
  border: 1px dashed rgba(255, 255, 255, 0.14);
  color: var(--text-faint);
  font-size: 12.5px;
  text-align: center;
}

/* 自定义皮肤编辑器 */
.skin-editor { display: flex; gap: 20px; align-items: stretch; margin-top: 12px; }
.skin-editor-preview {
  position: relative;
  flex: 0 0 250px;
  min-height: 154px;
  border-radius: 18px;
  padding: 20px;
  overflow: hidden;
  display: flex;
  align-items: center;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.sep-pv-orb { position: absolute; right: -28px; bottom: -36px; width: 128px; height: 128px; border-radius: 50%; background: var(--pv-b); filter: blur(38px); opacity: 0.75; }
.skin-editor-preview::before { content: ''; position: absolute; left: -24px; top: -32px; width: 104px; height: 104px; border-radius: 50%; background: var(--pv-a); filter: blur(42px); opacity: 0.55; }
.sep-pv-card {
  position: relative;
  z-index: 1;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.22);
  box-sizing: border-box;
}
.sep-pv-logo { width: 32px; height: 32px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; color: var(--pv-on); background: linear-gradient(135deg, var(--pv-a), var(--pv-b)); flex-shrink: 0; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4); }
.sep-pv-lines { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.sep-pv-lines b { font-size: 12.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sep-pv-lines i { display: block; height: 5px; border-radius: 999px; background: rgba(255, 255, 255, 0.28); width: 82%; }
.sep-pv-lines i + i { width: 54%; background: rgba(255, 255, 255, 0.16); }
.sep-pv-play { width: 30px; height: 30px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: var(--pv-on); background: linear-gradient(120deg, var(--pv-a), var(--pv-b)); flex-shrink: 0; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.24); }
.skin-editor-fields { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.skin-field, .skin-color-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--text-faint); min-width: 0; }
.skin-input {
  width: 100%;
  height: 34px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
  font-size: 13px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.skin-input:focus { border-color: rgba(var(--accent-rgb), 0.6); box-shadow: 0 0 0 3px rgba(var(--accent-mid-rgb), 0.18); }
.skin-color-row { display: flex; gap: 10px; flex-wrap: wrap; }
.skin-color-field { flex: 1 1 130px; }
.skin-color-box {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 8px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  box-sizing: border-box;
  transition: border-color 0.2s ease;
}
.skin-color-box:focus-within { border-color: rgba(var(--accent-rgb), 0.6); }
.skin-color-box input[type="color"] { -webkit-appearance: none; appearance: none; width: 24px; height: 24px; padding: 0; border: none; border-radius: 7px; background: transparent; cursor: pointer; flex-shrink: 0; }
.skin-color-box input[type="color"]::-webkit-color-swatch-wrapper { padding: 0; }
.skin-color-box input[type="color"]::-webkit-color-swatch { border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 7px; }
.skin-hex-input { flex: 1; min-width: 0; width: 100%; border: none; background: transparent; color: var(--text); font-family: Consolas, Menlo, monospace; font-size: 12px; outline: none; text-transform: lowercase; padding: 0; }
.skin-editor-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: auto; }
.skin-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid transparent;
  cursor: pointer;
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  color: #fff;
  white-space: nowrap;
  background: linear-gradient(120deg, var(--accent-mid), var(--accent2));
  transition: filter 0.16s ease, background 0.16s ease, transform 0.12s ease;
}
.skin-btn:hover { filter: brightness(1.08); }
.skin-btn:active { transform: scale(0.97); }
.skin-btn.ghost { background: rgba(255, 255, 255, 0.08); color: var(--text-dim); border-color: rgba(255, 255, 255, 0.1); }
.skin-btn.ghost:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
@media (max-width: 900px) {
  .skin-editor { flex-direction: column; }
  .skin-editor-preview { flex: none; width: 100%; min-height: 140px; }
}
.side-card {
  border-radius: 18px;
  padding: 14px 14px 13px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.08);
  min-width: 0;
}
.side-card-label {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  letter-spacing: 0.6px;
  color: var(--text-faint);
}
.pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.3);
  flex-shrink: 0;
}
.pulse.on { background: #34d399; box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.55); animation: pulse 1.8s ease-out infinite; }
@keyframes pulse {
  0% { box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.55); }
  100% { box-shadow: 0 0 0 9px rgba(52, 211, 153, 0); }
}
.side-card-title {
  margin-top: 9px;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.side-card-artist {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ===== 主区域 ===== */
.main {
  position: relative;
  z-index: 2;
  flex: 1;
  min-width: 0;
  height: calc(100vh - 102px);
  display: flex;
  flex-direction: column;
}
.topbar {
  flex-shrink: 0;
  height: 72px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 30px 0 26px;
}
.search {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 340px;
  max-width: 46vw;
  height: 42px;
  padding: 0 8px 0 16px;
  border-radius: 999px;
  color: var(--text-dim);
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
  transition: border-color 0.25s ease, background 0.25s ease, box-shadow 0.25s ease;
}
.search:focus-within {
  border-color: rgba(var(--accent-rgb), 0.65);
  background: rgba(255, 255, 255, 0.1);
  box-shadow: 0 0 0 4px rgba(var(--accent-mid-rgb), 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.16);
  color: #fff;
}
.search input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: #fff;
  font-size: 14px;
  font-family: inherit;
}
.search input::placeholder { color: var(--text-faint); }
.search-clear {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.12);
  color: var(--text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}
.search-clear:hover { background: rgba(255, 255, 255, 0.2); }

.top-actions { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.icon-btn {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.055);
  color: var(--text-dim);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
}
.icon-btn:hover { background: rgba(255, 255, 255, 0.12); color: #fff; border-color: rgba(255, 255, 255, 0.18); }
.icon-btn:active { transform: scale(0.94); }
.icon-btn.spin { animation: spin 0.9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.avatar {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 14px;
  color: var(--on-accent);
  background: linear-gradient(135deg, #f472b6 0%, var(--accent) 55%, var(--accent-deep) 100%);
  box-shadow: 0 8px 20px rgba(var(--accent-rgb), 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.4);
}

.content {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 4px 30px 44px 26px;
}

/* ===== 页面头部 ===== */
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  padding: 16px 4px 22px;
}
.page-head h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 760;
  letter-spacing: 0.3px;
  line-height: 1.25;
}
.page-sub { margin-top: 8px; font-size: 13px; color: var(--text-faint); }

.btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 42px;
  padding: 0 22px;
  border-radius: 999px;
  border: none;
  cursor: pointer;
  color: var(--on-accent);
  font-size: 14px;
  font-weight: 650;
  font-family: inherit;
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 60%, var(--accent2) 140%);
  box-shadow: 0 12px 28px rgba(var(--accent-deep-rgb), 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.38);
  transition: transform 0.2s ease, box-shadow 0.25s ease, filter 0.2s ease;
  white-space: nowrap;
  flex-shrink: 0;
}
.btn-primary:hover { transform: translateY(-1px); filter: brightness(1.08); box-shadow: 0 16px 34px rgba(var(--accent-deep-rgb), 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.4); }
.btn-primary:active { transform: scale(0.97); }
.btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 42px;
  padding: 0 22px;
  border-radius: 999px;
  cursor: pointer;
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
  font-family: inherit;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(20px);
  transition: background 0.2s ease, transform 0.2s ease;
  white-space: nowrap;
}
.btn-ghost:hover { background: rgba(255, 255, 255, 0.14); }
.btn-ghost:active { transform: scale(0.97); }
.btn-ghost.is-active {
  color: #fff;
  background: linear-gradient(100deg, rgba(var(--accent-mid-rgb), 0.42), rgba(var(--accent2-rgb), 0.2));
  border-color: rgba(var(--accent-rgb), 0.55);
}

/* ===== Hero ===== */
.hero {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 32px;
  min-height: 296px;
  padding: 36px 44px;
  border-radius: 32px;
  overflow: hidden;
  background:
    radial-gradient(600px 300px at 85% 20%, rgba(var(--accent2-rgb), 0.22) 0%, transparent 70%),
    linear-gradient(120deg, rgba(var(--accent-mid-rgb), 0.34) 0%, rgba(var(--accent-deep-rgb), 0.16) 48%, rgba(255, 255, 255, 0.04) 100%);
  border: 1px solid rgba(255, 255, 255, 0.13);
  box-shadow: 0 32px 80px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.24);
}
.hero::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, transparent 30%);
  pointer-events: none;
}
.hero-info { position: relative; z-index: 1; min-width: 0; flex: 1; }
.hero-tag {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 28px;
  padding: 0 13px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.4px;
  color: var(--accent-ink);
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(16px);
}
.hero-info h1 {
  margin: 18px 0 0;
  font-size: 40px;
  line-height: 1.18;
  font-weight: 800;
  letter-spacing: 0.2px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  text-shadow: 0 6px 30px rgba(0, 0, 0, 0.35);
}
.hero-artist { margin-top: 10px; font-size: 15px; color: rgba(240, 242, 255, 0.78); }
.hero-actions { display: flex; align-items: center; gap: 12px; margin-top: 26px; }

.hero-art {
  position: relative;
  z-index: 1;
  width: 214px;
  height: 214px;
  flex-shrink: 0;
  cursor: pointer;
}
.hero-vinyl {
  position: absolute;
  right: -26px;
  top: 50%;
  width: 186px;
  height: 186px;
  margin-top: -93px;
  border-radius: 50%;
  background:
    radial-gradient(circle at 50% 50%, #2a2a3a 0 14%, #101018 15% 22%, #1d1d2b 23% 24%, #0d0d14 25% 100%);
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55), inset 0 0 0 1px rgba(255, 255, 255, 0.06);
}
.hero-cover {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 28px;
  overflow: hidden;
  box-shadow: 0 28px 60px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.14);
  transition: transform 0.45s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.hero-art:hover .hero-cover { transform: translateY(-5px) scale(1.02); }
.hero-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }

/* ===== 区块 ===== */
.sec { margin-top: 38px; }
.sec-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 18px;
  padding: 0 4px;
}
.sec-head h2 { margin: 0; font-size: 20px; font-weight: 740; letter-spacing: 0.2px; }
.sec-sub { font-size: 12.5px; color: var(--text-faint); padding-top: 3px; }
.sec-play {
  margin-left: auto;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.07);
  color: var(--text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s ease;
}
.sec-play:hover {
  background: linear-gradient(135deg, var(--accent), var(--accent-deep));
  border-color: transparent;
  transform: scale(1.06);
  box-shadow: 0 8px 20px rgba(var(--accent-deep-rgb), 0.45);
}
.page-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.empty-actions { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; justify-content: center; }

/* ===== 卡片网格 ===== */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  gap: 26px 22px;
}
.card { min-width: 0; cursor: pointer; }
.card-art {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 20px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.38), 0 0 0 1px rgba(255, 255, 255, 0.06);
  transition: transform 0.4s cubic-bezier(0.22, 0.61, 0.36, 1), box-shadow 0.4s ease;
}
.card:hover .card-art { transform: translateY(-6px); box-shadow: 0 26px 48px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.14); }
.card-art > img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.7s cubic-bezier(0.22, 0.61, 0.36, 1); }
.card:hover .card-art > img { transform: scale(1.06); }
.cover-fb {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, 0.72);
  background:
    radial-gradient(120% 100% at 20% 10%, rgba(var(--accent-rgb), 0.85) 0%, transparent 60%),
    radial-gradient(100% 100% at 90% 90%, rgba(var(--accent2-rgb), 0.6) 0%, transparent 60%),
    linear-gradient(140deg, #2a2060, #17142e 60%, #0c2a33);
}
.cover-fb.big { background:
    radial-gradient(120% 100% at 20% 10%, rgba(var(--accent-rgb), 0.9) 0%, transparent 60%),
    radial-gradient(100% 100% at 90% 90%, rgba(var(--accent2-rgb), 0.65) 0%, transparent 60%),
    linear-gradient(140deg, #3a2a8a, #181433 60%, #0c2a33);
}
.card-veil {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 42%, rgba(0, 0, 0, 0.6) 100%);
  opacity: 0;
  transition: opacity 0.3s ease;
}
.card:hover .card-veil, .card.playing .card-veil { opacity: 1; }
.card-src {
  position: absolute;
  left: 10px;
  top: 10px;
  padding: 3px 8px;
  border-radius: 9px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(10, 12, 24, 0.5);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}
.card-play {
  position: absolute;
  right: 10px;
  bottom: 10px;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #14151f;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 10px 22px rgba(0, 0, 0, 0.45);
  opacity: 0;
  transform: translateY(8px) scale(0.9);
  transition: opacity 0.3s ease, transform 0.35s cubic-bezier(0.22, 0.61, 0.36, 1), background 0.3s ease, color 0.3s ease;
}
.card:hover .card-play { opacity: 1; transform: none; }
.card.playing .card-play {
  opacity: 1;
  transform: none;
  color: #fff;
  background: linear-gradient(135deg, var(--accent), var(--accent-deep) 60%, var(--accent2) 140%);
  box-shadow: 0 10px 24px rgba(var(--accent-deep-rgb), 0.55);
}
.card-title {
  margin-top: 11px;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card.playing .card-title { color: #c9bcff; }
.card-artist {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ===== QQ 音乐 · 今日为你推荐（登录后） ===== */
.qq-home { padding-bottom: 10px; }
.qq-hero { margin-top: 4px; }
.qq-hero-head { font-size: 19px; font-weight: 740; letter-spacing: 0.2px; margin: 0 4px 14px; }
.qq-hero-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 18px 16px; }
.qq-hero-card { min-width: 0; cursor: pointer; }
.qq-hero-art {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 16px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(255, 255, 255, 0.06);
  transition: transform 0.35s cubic-bezier(0.22, 0.61, 0.36, 1), box-shadow 0.35s ease;
}
.qq-hero-card:hover .qq-hero-art { transform: translateY(-5px); box-shadow: 0 20px 40px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.14); }
.qq-hero-art img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.6s ease; }
.qq-hero-card:hover .qq-hero-art img { transform: scale(1.05); }
.qq-hero-name { margin-top: 10px; font-size: 13.5px; font-weight: 650; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qq-hero-sub { margin-top: 3px; font-size: 12px; color: var(--text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qq-songs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 16px; }
.qq-song { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 14px; cursor: pointer; min-width: 0; transition: background 0.2s ease; }
.qq-song:hover { background: rgba(255, 255, 255, 0.07); }
.qq-song-art { position: relative; width: 56px; height: 56px; flex: none; border-radius: 10px; overflow: hidden; background: rgba(255, 255, 255, 0.06); box-shadow: 0 6px 14px rgba(0, 0, 0, 0.3); }
.qq-song-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.qq-song-play { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; background: rgba(8, 10, 18, 0.52); opacity: 0; transition: opacity 0.2s ease; }
.qq-song:hover .qq-song-play, .qq-song.playing .qq-song-play { opacity: 1; }
.qq-song-info { min-width: 0; flex: 1; }
.qq-song-name { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 620; color: var(--text); }
.qq-song.playing .qq-song-name { color: #c9bcff; }
.qq-song-title { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qq-badge { flex: none; max-width: 142px; padding: 1px 7px; border-radius: 5px; font-size: 10.5px; font-weight: 600; line-height: 1.5; color: #f0d9a8; border: 1px solid rgba(226, 188, 112, 0.42); background: rgba(226, 188, 112, 0.1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qq-song-artist { margin-top: 4px; font-size: 12.5px; color: var(--text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ===== QQ 音乐 · 歌单详细列表（表格式：歌名/歌手 · 喜欢 · 专辑 · 时长，布局对齐 QQ 音乐桌面端） ===== */
.pld {
  margin-top: 2px;
  border-radius: 16px;
  background: rgba(12, 14, 22, 0.34);
  border: 1px solid rgba(255, 255, 255, 0.06);
  overflow: hidden;
}
.pld-head,
.pld-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 16% minmax(140px, 24%) 76px;
  align-items: center;
  column-gap: 8px;
  padding: 0 18px;
}
.pld-head {
  height: 40px;
  font-size: 12.5px;
  color: var(--text-faint);
  background: rgba(255, 255, 255, 0.035);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.pld-h-main { padding-left: 2px; }
.pld-h-album { text-align: left; }
.pld-h-time { text-align: right; }
.pld-body { display: flex; flex-direction: column; }
.pld-row {
  min-height: 64px;
  padding-top: 9px;
  padding-bottom: 9px;
  cursor: pointer;
  position: relative;
  transition: background 0.18s ease;
  border-bottom: 1px solid rgba(255, 255, 255, 0.045);
}
.pld-row:last-child { border-bottom: none; }
.pld-row:hover { background: rgba(255, 255, 255, 0.06); }
.pld-row.playing { background: rgba(var(--accent-deep-rgb), 0.13); }
.pld-main { display: flex; align-items: center; gap: 12px; min-width: 0; }
.pld-art {
  position: relative;
  width: 42px;
  height: 42px;
  flex: none;
  border-radius: 6px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.28);
}
.pld-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pld-play {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: rgba(8, 10, 18, 0.55);
  opacity: 0;
  transition: opacity 0.18s ease;
}
.pld-row:hover .pld-play,
.pld-row.playing .pld-play { opacity: 1; }
.pld-info { min-width: 0; flex: 1; }
.pld-title { display: flex; align-items: center; gap: 6px; min-width: 0; }
.pld-name {
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pld-row.playing .pld-name { color: #c9bcff; }
.pld-tag {
  flex: none;
  padding: 0 5px;
  height: 16px;
  line-height: 14px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.2px;
  white-space: nowrap;
  border: 1px solid transparent;
  background: transparent;
}
.pld-tag.vip { color: #34d399; border-color: rgba(52, 211, 153, 0.7); background: rgba(52, 211, 153, 0.08); }
.pld-tag.master { color: #e2b96c; border-color: rgba(226, 185, 108, 0.65); background: rgba(226, 185, 108, 0.08); }
.pld-tag.other { color: #a5b4fc; border-color: rgba(165, 180, 252, 0.55); background: rgba(165, 180, 252, 0.08); }
.pld-artist {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pld-fav { display: flex; align-items: center; justify-content: center; }
.pld-favbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: rgba(232, 236, 250, 0.55);
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, transform 0.15s ease;
}
.pld-favbtn:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
.pld-favbtn.liked { color: #fb7185; }
.pld-favbtn:active { transform: scale(0.9); }
.pld-album {
  min-width: 0;
  font-size: 13px;
  color: var(--text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pld-time {
  font-size: 13px;
  color: var(--text-dim);
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.qq-pl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(164px, 1fr)); gap: 22px 18px; }
.qq-pl { min-width: 0; cursor: pointer; }
.qq-pl-art {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 16px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(255, 255, 255, 0.06);
  transition: transform 0.35s cubic-bezier(0.22, 0.61, 0.36, 1), box-shadow 0.35s ease;
}
.qq-pl:hover .qq-pl-art { transform: translateY(-5px); box-shadow: 0 20px 40px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.14); }
.qq-pl-art img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.6s ease; }
.qq-pl:hover .qq-pl-art img { transform: scale(1.05); }
.qq-pl:hover .card-veil { opacity: 1; }
.qq-pl-cnt { position: absolute; right: 9px; bottom: 8px; display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600; color: #fff; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.65); }
.qq-pl-name { margin-top: 10px; font-size: 13.5px; font-weight: 600; color: var(--text); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.qq-pl-sub { margin-top: 3px; font-size: 12px; color: var(--text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ===== 空状态 / 加载 ===== */
.empty, .loading-tip {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 70px 20px;
  color: var(--text-dim);
  text-align: center;
}
.loading-tip { flex-direction: row; padding: 46px 20px; font-size: 13px; color: var(--text-faint); }
.empty-ico {
  width: 78px;
  height: 78px;
  border-radius: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-dim);
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  margin-bottom: 6px;
}
.empty-title { font-size: 16px; font-weight: 650; color: var(--text); }
.empty-sub { font-size: 13px; color: var(--text-faint); max-width: 420px; line-height: 1.6; }
.spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.16);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
  flex-shrink: 0;
}
.spinner.dark {
  width: 26px;
  height: 26px;
  border-color: rgba(30, 34, 46, 0.16);
  border-top-color: #d99a2b;
}

/* ===== 底部播放器 ===== */
.player {
  position: fixed;
  left: 14px;
  right: 14px;
  bottom: 14px;
  height: 84px;
  z-index: 40;
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 0 24px;
  border-radius: 30px;
  background: linear-gradient(180deg, rgba(32, 34, 56, 0.66) 0%, rgba(14, 16, 30, 0.78) 100%);
}
.pl-left {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 292px;
  flex-shrink: 0;
  min-width: 0;
}
.pl-cover {
  width: 54px;
  height: 54px;
  border-radius: 15px;
  overflow: hidden;
  flex-shrink: 0;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.1);
}
.pl-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pl-info { min-width: 0; flex: 1; line-height: 1.35; }
.pl-title {
  font-size: 14px;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pl-artist {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.icon-btn.heart { width: 34px; height: 34px; border: none; background: transparent; }
.icon-btn.heart:hover { background: rgba(255, 255, 255, 0.1); }
.icon-btn.heart.liked { color: #fb7185; }

/* 播放区（播放顺序 / 上一首 / 播放 / 下一首 / 音量 + 进度条）绝对定位在播放栏正中心，
   不受左右两侧宽度变化影响；宽度随窗口自适应（左右各预留约 400px 给歌曲信息与右侧按钮） */
.pl-center {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: clamp(260px, calc(100vw - 800px), 620px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.pl-btns { display: flex; align-items: center; gap: 18px; }
.ctrl-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--text-dim);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: color 0.2s ease, background 0.2s ease, transform 0.2s ease;
}
.ctrl-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.09); }
.ctrl-btn:active { transform: scale(0.92); }
.ctrl-btn.big { color: var(--text); }
.ctrl-btn.on { color: var(--accent-soft); }
.ctrl-play {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  color: var(--on-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 55%, var(--accent2) 140%);
  box-shadow: 0 10px 26px rgba(var(--accent-deep-rgb), 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.42);
  transition: transform 0.2s ease, box-shadow 0.25s ease, filter 0.2s ease;
  margin: 0 2px;
}
.ctrl-play:hover { transform: scale(1.07); filter: brightness(1.08); box-shadow: 0 14px 32px rgba(var(--accent-deep-rgb), 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.45); }
.ctrl-play:active { transform: scale(0.95); }

.pl-prog {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
}
.pl-prog .time {
  width: 38px;
  flex-shrink: 0;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-faint);
  text-align: center;
}

input[type="range"].prog,
input[type="range"].vol-range {
  -webkit-appearance: none;
  appearance: none;
  height: 5px;
  border-radius: 999px;
  outline: none;
  cursor: pointer;
  background:
    linear-gradient(90deg, var(--accent) 0%, var(--accent2) var(--p, 0%), rgba(255, 255, 255, 0.14) var(--p, 0%));
  transition: filter 0.2s ease;
}
input[type="range"].prog { flex: 1; min-width: 0; }
input[type="range"].vol-range { width: 84px; }
input[type="range"].prog:hover,
input[type="range"].vol-range:hover { filter: brightness(1.15); }
input[type="range"].prog::-webkit-slider-thumb,
input[type="range"].vol-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #ffffff;
  border: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5), 0 0 0 4px rgba(var(--accent-rgb), 0.25);
  transition: transform 0.15s ease, box-shadow 0.2s ease;
}
input[type="range"].prog:hover::-webkit-slider-thumb,
input[type="range"].vol-range:hover::-webkit-slider-thumb {
  transform: scale(1.18);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55), 0 0 0 6px rgba(var(--accent-rgb), 0.32);
}
input[type="range"].prog::-moz-range-thumb,
input[type="range"].vol-range::-moz-range-thumb {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #ffffff;
  border: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
}
input[type="range"].prog:disabled { opacity: 0.55; cursor: default; }

.pl-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  width: 250px;
  margin-left: auto;
  flex-shrink: 0;
}
.ctrl-btn.order-btn.on {
  color: var(--accent-soft);
  background: rgba(var(--accent-mid-rgb), 0.22);
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.45);
}

/* ===== 音量调节（合并到静音按钮：悬停弹出竖向滑块，滚轮直接调） ===== */
.vol-merge {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.vol-pop {
  position: absolute;
  left: 50%;
  bottom: 100%;
  transform: translate(-50%, 6px);
  z-index: 50;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 11px 7px 12px;
  border-radius: 18px;
  background: rgba(26, 28, 48, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.5);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 0.18s ease, transform 0.2s ease, visibility 0.18s;
}
.vol-merge:hover .vol-pop,
.vol-merge:focus-within .vol-pop {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translate(-50%, 0);
}
.vol-tip {
  min-width: 36px;
  text-align: center;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-dim);
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
input[type="range"].vol-range.vert {
  -webkit-appearance: none;
  appearance: none;
  width: 5px;
  height: 92px;
  padding: 0;
  margin: 6px 0;
  border-radius: 999px;
  cursor: pointer;
  writing-mode: vertical-lr;
  direction: rtl;
  background: linear-gradient(to top, var(--accent) 0%, var(--accent2) var(--p, 0%), rgba(255, 255, 255, 0.15) var(--p, 0%));
}
input[type="range"].vol-range.vert::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  border: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5), 0 0 0 4px rgba(var(--accent-rgb), 0.25);
}
input[type="range"].vol-range.vert:hover::-webkit-slider-thumb {
  transform: scale(1.18);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55), 0 0 0 6px rgba(var(--accent-rgb), 0.32);
}
/* ===== 均衡器按钮与面板 ===== */
/* 均衡器按钮挪到右下角「播放列表」旁边，样式与其他胶囊按钮一致；开启时青色高亮 */
.pill-btn.eq-btn.on {
  color: var(--accent2-soft);
  background: rgba(var(--accent2-rgb), 0.16);
  border-color: rgba(var(--accent2-rgb), 0.45);
  box-shadow: 0 0 0 4px rgba(var(--accent2-rgb), 0.12);
}
.pill-btn.eq-btn.open:not(.on) {
  color: #fff;
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.22);
}
.eq-pop {
  position: fixed;
  right: 14px;
  bottom: 108px;
  z-index: 46;
  width: 520px;
  max-width: calc(100vw - 28px);
  padding: 16px 18px 14px;
  border-radius: 24px;
  background: linear-gradient(180deg, rgba(32, 34, 56, 0.88) 0%, rgba(14, 16, 30, 0.94) 100%);
}
.eq-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.eq-title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; color: var(--text); }
.eq-title em {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-soft);
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(var(--accent-mid-rgb), 0.2);
  border: 1px solid rgba(var(--accent-rgb), 0.35);
}
.eq-head-actions { display: flex; align-items: center; gap: 8px; }
/* 7 段 / 10 段切换 */
.eq-mode-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: -2px 0 12px;
}
.eq-mode-label { font-size: 12px; color: var(--text-faint); font-weight: 600; }
.eq-mode-tabs {
  display: inline-flex;
  padding: 2px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.eq-mode-tab {
  height: 24px;
  padding: 0 12px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease;
}
.eq-mode-tab:hover { color: #fff; }
.eq-mode-tab.active {
  color: #fff;
  background: linear-gradient(100deg, rgba(var(--accent-mid-rgb), 0.72), rgba(var(--accent2-rgb), 0.5));
  box-shadow: 0 2px 10px rgba(var(--accent-deep-rgb), 0.35);
}
.eq-mode-hint { font-size: 11.5px; color: var(--text-faint); margin-left: auto; white-space: nowrap; }
.eq-switch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 10px 0 6px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
.eq-switch i {
  position: relative;
  width: 26px;
  height: 15px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  transition: background 0.2s ease;
}
.eq-switch i::after {
  content: '';
  position: absolute;
  left: 2px;
  top: 2px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.2s ease;
}
.eq-switch.on { color: var(--accent-ink); border-color: rgba(var(--accent-rgb), 0.55); background: rgba(var(--accent-mid-rgb), 0.24); }
.eq-switch.on i { background: linear-gradient(90deg, var(--accent), var(--accent2)); }
.eq-switch.on i::after { transform: translateX(11px); }
.eq-presets { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 14px; max-height: 100px; overflow-y: auto; padding-right: 2px; }
.eq-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}
.eq-chip:hover { background: rgba(255, 255, 255, 0.11); color: #fff; }
.eq-chip.active {
  color: #fff;
  background: linear-gradient(100deg, rgba(var(--accent-mid-rgb), 0.42), rgba(var(--accent2-rgb), 0.2));
  border-color: rgba(var(--accent-rgb), 0.55);
}
/* 自定义音效：青色描边区分；右侧带小型删除圆点 */
.eq-chip.mine { border-color: rgba(var(--accent2-rgb), 0.38); color: var(--accent2-soft); }
.eq-chip.mine.active { color: #fff; border-color: rgba(var(--accent2-rgb), 0.65); }
.eq-chip-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-right: -5px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  color: inherit;
  transition: background 0.15s ease, color 0.15s ease;
}
.eq-chip-x:hover { background: rgba(244, 114, 182, 0.6); color: #fff; }
.eq-chip-add { border-style: dashed; color: var(--accent-soft); border-color: rgba(var(--accent-rgb), 0.45); }
.eq-chip-add:hover { background: rgba(var(--accent-mid-rgb), 0.2); }
.eq-chip-add.active { color: #fff; }
.eq-save-row { display: flex; align-items: center; gap: 8px; margin: -4px 0 12px; }
.eq-name-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.eq-name-input::placeholder { color: var(--text-faint); }
.eq-name-input:focus { border-color: rgba(var(--accent-rgb), 0.6); box-shadow: 0 0 0 3px rgba(var(--accent-mid-rgb), 0.18); }
.eq-save-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 10px;
  border: none;
  cursor: pointer;
  font-size: 12.5px;
  font-weight: 600;
  color: #fff;
  font-family: inherit;
  background: linear-gradient(120deg, var(--accent-mid), var(--accent2));
  transition: filter 0.2s ease;
}
.eq-save-btn:hover { filter: brightness(1.08); }
.eq-bands {
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 4px;
  padding: 12px 6px 10px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.06);
  transition: opacity 0.2s ease;
}
.eq-bands.off { opacity: 0.55; }
.eq-band { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; }
.eq-val { font-size: 11px; font-weight: 600; color: var(--text-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.eq-freq { font-size: 11.5px; font-weight: 600; color: var(--text-faint); white-space: nowrap; }
.eq-bands.mode-10 .eq-band { gap: 6px; }
.eq-bands.mode-10 .eq-val { font-size: 10px; letter-spacing: -0.2px; }
.eq-bands.mode-10 .eq-freq { font-size: 10.5px; }
input[type="range"].eq-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 6px;
  height: 128px;
  padding: 0;
  margin: 0;
  border-radius: 999px;
  outline: none;
  cursor: pointer;
  writing-mode: vertical-lr;
  direction: rtl;
  background: linear-gradient(to top, rgba(var(--accent-rgb), 0.9) 0%, rgba(var(--accent2-rgb), 0.9) var(--p, 50%), rgba(255, 255, 255, 0.13) var(--p, 50%));
}
input[type="range"].eq-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  border: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5), 0 0 0 4px rgba(var(--accent-rgb), 0.25);
  transition: transform 0.15s ease, box-shadow 0.2s ease;
}
input[type="range"].eq-slider:hover::-webkit-slider-thumb {
  transform: scale(1.15);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55), 0 0 0 6px rgba(var(--accent-rgb), 0.32);
}
.eq-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; }
.eq-foot-hint { font-size: 11.5px; color: var(--text-faint); }

.pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 15px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-dim);
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}
.pill-btn:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
.pill-btn.on {
  color: var(--accent-ink);
  background: rgba(var(--accent-mid-rgb), 0.3);
  border-color: rgba(var(--accent-rgb), 0.6);
  box-shadow: 0 0 0 4px rgba(var(--accent-mid-rgb), 0.14);
}
.pl-count {
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  color: var(--accent-ink);
  font-variant-numeric: tabular-nums;
}

/* ===== 当前播放列表（底栏弹层） ===== */
.queue {
  position: fixed;
  right: 14px;
  bottom: 108px;
  z-index: 45;
  width: 390px;
  max-width: calc(100vw - 28px);
  max-height: min(58vh, 520px);
  display: flex;
  flex-direction: column;
  border-radius: 24px;
  background: linear-gradient(180deg, rgba(32, 34, 56, 0.86) 0%, rgba(14, 16, 30, 0.92) 100%);
  overflow: hidden;
}
.queue-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 14px 10px 18px;
  flex-shrink: 0;
}
.queue-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
  white-space: nowrap;
}
.queue-title em { font-style: normal; font-size: 11.5px; font-weight: 500; color: var(--text-faint); }
.queue-actions { display: flex; align-items: center; gap: 4px; }
.queue-link {
  border: none;
  background: transparent;
  color: var(--text-dim);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  padding: 5px 8px;
  border-radius: 9px;
  white-space: nowrap;
  transition: background 0.2s ease, color 0.2s ease;
}
.queue-link:hover:not(:disabled) { background: rgba(255, 255, 255, 0.1); color: #fff; }
.queue-link:disabled { opacity: 0.35; cursor: default; }
.queue-close {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-dim);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  margin-left: 2px;
  transition: background 0.2s ease, color 0.2s ease;
}
.queue-close:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
.queue-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 8px 10px;
}
.queue-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 8px 8px 4px;
  border-radius: 14px;
  cursor: pointer;
  transition: background 0.18s ease;
}
.queue-item:hover { background: rgba(255, 255, 255, 0.07); }
.queue-item.active {
  background: rgba(var(--accent-mid-rgb), 0.2);
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.35);
}
.queue-idx {
  width: 26px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-faint);
}
.queue-eq { display: inline-flex; align-items: flex-end; gap: 2px; height: 13px; }
.queue-eq i {
  width: 3px;
  border-radius: 2px;
  height: 5px;
  transform-origin: bottom;
  background: linear-gradient(180deg, var(--accent-soft), var(--accent2));
}
.queue-eq i:nth-child(2) { height: 11px; }
.queue-eq i:nth-child(3) { height: 8px; }
.queue-eq.on i { animation: eq 0.85s ease-in-out infinite alternate; }
.queue-eq.on i:nth-child(2) { animation-delay: 0.22s; }
.queue-eq.on i:nth-child(3) { animation-delay: 0.44s; }
@keyframes eq { from { transform: scaleY(0.35); } to { transform: scaleY(1); } }
.queue-cover {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
}
.queue-cover-fb {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-faint);
  background: rgba(255, 255, 255, 0.07);
}
.queue-text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.35; }
.queue-text b {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.queue-text em {
  font-style: normal;
  font-size: 11.5px;
  color: var(--text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.queue-item.active .queue-text b { color: #f1ecff; }
.queue-dur { font-size: 11.5px; font-variant-numeric: tabular-nums; color: var(--text-faint); flex-shrink: 0; }
.queue-del {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--text-faint);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.18s ease, background 0.2s ease, color 0.2s ease;
}
.queue-item:hover .queue-del, .queue-del:focus-visible { opacity: 1; }
.queue-del:hover { background: rgba(248, 113, 113, 0.22); color: #fecaca; }
.queue-empty { padding: 30px 16px 34px; text-align: center; font-size: 13px; color: var(--text-faint); }
.queue-enter-active, .queue-leave-active { transition: opacity 0.22s ease, transform 0.26s cubic-bezier(0.22, 0.61, 0.36, 1); }
.queue-enter-from, .queue-leave-to { opacity: 0; transform: translateY(12px) scale(0.985); }

/* ===== 歌词详情页（全屏） ===== */
.detail {
  position: fixed;
  inset: 0;
  z-index: 55;
  overflow: hidden;
  color: #1d1f26;
  background: linear-gradient(120deg, #f2f3f6 0%, #e9ebef 55%, #f5f1e8 100%);
}
/* 有自定义标题栏时，详情页从标题栏下方开始，避免左上角收起按钮被标题栏遮住 */
.app.has-titlebar .detail { top: 36px; }
.detail-bg {
  position: absolute;
  inset: -18%;
  background-position: center;
  background-size: cover;
  filter: blur(110px) saturate(1.25);
  opacity: 0.6;
  transform: scale(1.15);
}
.detail-mask {
  position: absolute;
  inset: 0;
  background: linear-gradient(95deg, rgba(244, 245, 248, 0.95) 0%, rgba(244, 245, 248, 0.82) 36%, rgba(244, 245, 248, 0.42) 66%, rgba(244, 245, 248, 0.12) 100%);
}
.detail-back {
  position: absolute;
  left: 26px;
  top: 22px;
  z-index: 3;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  border: 1px solid rgba(20, 22, 30, 0.08);
  background: rgba(255, 255, 255, 0.55);
  color: #3a3d47;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: 0 8px 22px rgba(30, 32, 50, 0.1);
  transition: background 0.2s ease, transform 0.2s ease;
}
.detail-back:hover { background: rgba(255, 255, 255, 0.88); transform: translateY(-2px); }

.detail-left {
  position: absolute;
  left: 9%;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
  width: 40%;
  max-width: 520px;
  min-width: 300px;
  height: 76vh;
  max-height: 700px;
  display: flex;
  flex-direction: column;
}
.detail-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 24px;
  font-weight: 760;
  line-height: 1.3;
  color: #1b1d24;
  min-width: 0;
}
.detail-title-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.detail-vip {
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  color: #c9922e;
  border: 1px solid #dcb15e;
  border-radius: 5px;
  padding: 1px 6px;
  flex-shrink: 0;
}
.detail-artist {
  margin: 8px 0 0;
  font-size: 15px;
  color: #6a6e79;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.detail-lyrics {
  position: relative;
  flex: 1;
  min-height: 0;
  margin-top: 20px;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 16%, #000 82%, transparent 100%);
  mask-image: linear-gradient(180deg, transparent 0%, #000 16%, #000 82%, transparent 100%);
}
.detail-wrap { transition: transform 0.6s cubic-bezier(0.22, 0.61, 0.36, 1); }
.detail-spacer { height: 200px; }
.detail-line {
  padding: 9px 0;
  font-size: 19px;
  line-height: 1.5;
  font-weight: 500;
  color: #4a4e59;
  transition: color 0.35s ease, opacity 0.45s ease, font-size 0.35s ease, text-shadow 0.35s ease;
}
.detail-line.active {
  color: #e2a437;
  font-size: 22px;
  font-weight: 750;
  text-shadow: 0 0 24px rgba(226, 164, 55, 0.28);
}
.detail-nolyric {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  color: #7a7e88;
  padding: 0 20px;
}
.detail-nolyric p { margin: 0; font-size: 18px; font-weight: 600; color: #3d414b; }
.detail-nolyric span { font-size: 13px; }

.detail-vinyl-wrap {
  position: absolute;
  right: -150px;
  top: 50%;
  z-index: 1;
  width: 820px;
  height: 820px;
  transform: translateY(-50%);
  cursor: pointer;
}
.detail-vinyl {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background:
    radial-gradient(circle at 30% 24%, rgba(255, 255, 255, 0.5) 0%, transparent 42%),
    repeating-radial-gradient(circle at 50% 50%, #e6bb55 0 2px, #f0cf7a 2px 5px, #e9c262 5px 8px);
  box-shadow: 0 40px 90px rgba(120, 90, 20, 0.28), inset 0 0 0 2px rgba(255, 255, 255, 0.35), inset 0 0 80px rgba(160, 110, 10, 0.22);
}
.detail-vinyl-wrap.spin .detail-vinyl { animation: vinylspin 26s linear infinite; }
@keyframes vinylspin { to { transform: rotate(360deg); } }
.detail-disc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 61%;
  height: 61%;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  overflow: hidden;
  box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.35), 0 14px 40px rgba(0, 0, 0, 0.28);
}
.detail-disc img { width: 100%; height: 100%; object-fit: cover; display: block; }
.detail-hole {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 26px;
  height: 26px;
  margin: -13px 0 0 -13px;
  border-radius: 50%;
  background: radial-gradient(circle, #f4f5f8 0 40%, #cdb063 42% 70%, #22242c 72% 100%);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.35);
}
.detail-hint {
  position: absolute;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  z-index: 3;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 12px;
  color: rgba(50, 54, 66, 0.5);
  background: rgba(255, 255, 255, 0.4);
  border: 1px solid rgba(20, 22, 30, 0.06);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  white-space: nowrap;
}
.detail-enter-active, .detail-leave-active { transition: opacity 0.35s ease, transform 0.45s cubic-bezier(0.22, 0.61, 0.36, 1); }
.detail-enter-from, .detail-leave-to { opacity: 0; transform: scale(1.03); }

.side-card { cursor: pointer; transition: background 0.2s ease; }
.side-card:hover { background: rgba(255, 255, 255, 0.09); }
.pl-cover { cursor: pointer; }

/* ===== 软件更新入口与弹窗（桌面版） ===== */
.side-update {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding: 9px 13px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-dim);
  font-size: 12.5px;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease;
}
.side-update:hover { background: rgba(255, 255, 255, 0.09); color: var(--text); }
.side-update em { margin-left: auto; font-style: normal; font-size: 11px; opacity: 0.7; }
.side-update em.upd-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent), var(--accent2));
  color: #fff;
  opacity: 1;
  font-weight: 600;
}
/* 侧栏底部「导出配置 / 导入配置」小按钮行 */
.side-config-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: -2px 0 10px;
}
.side-mini {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 6px;
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
.side-mini:hover { background: rgba(255, 255, 255, 0.1); color: #fff; border-color: rgba(255, 255, 255, 0.16); }

/* ===== 设置页 ===== */
.set-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  padding-bottom: 28px;
}
.set-card {
  border-radius: 20px;
  padding: 20px 22px 6px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.set-card-head { margin-bottom: 6px; }
.set-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 680;
  color: var(--text);
}
.set-card-sub {
  margin-top: 6px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-faint);
}
.set-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 15px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.set-card-head + .set-row { border-top: none; }
.set-row-info { min-width: 0; }
.set-row-name {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
.set-row-desc {
  margin-top: 5px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-faint);
  word-break: break-word;
}
.set-row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.set-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.set-dot.netease { background: #ff4d4f; box-shadow: 0 0 8px rgba(255, 77, 79, 0.55); }
.set-dot.qq { background: var(--accent2); box-shadow: 0 0 8px rgba(var(--accent2-rgb), 0.55); }
.set-ver {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: #d9d2ff;
  background: rgba(var(--accent-deep-rgb), 0.24);
}
.set-ver.custom {
  color: #ffe3b0;
  background: rgba(245, 158, 11, 0.18);
}
/* 更新通道分段切换（设置页） */
.upd-channel {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.upd-ch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 14px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-dim);
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
}
.upd-ch-btn:hover:not(:disabled):not(.active) {
  color: var(--text);
  background: rgba(255, 255, 255, 0.07);
}
.upd-ch-btn.active {
  color: #fff;
  background: linear-gradient(135deg, var(--accent), var(--accent-deep));
  box-shadow: 0 4px 12px rgba(var(--accent-rgb), 0.32);
}
.upd-ch-btn.beta.active {
  background: linear-gradient(135deg, #22d3ee, #3b82f6);
  box-shadow: 0 4px 12px rgba(34, 211, 238, 0.28);
}
.upd-ch-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
/* 当前版本来自热补丁（只换前端未重装）时的小标签 */
.set-hot-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  color: #b8f7e0;
  background: rgba(34, 211, 238, 0.16);
  border: 1px solid rgba(34, 211, 238, 0.35);
}
.set-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid transparent;
  cursor: pointer;
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  white-space: nowrap;
  transition: transform 0.15s ease, filter 0.2s ease, background 0.2s ease, opacity 0.2s ease;
}
.set-btn.primary {
  color: #fff;
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 60%, var(--accent2) 140%);
  box-shadow: 0 8px 20px rgba(var(--accent-deep-rgb), 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.3);
}
.set-btn.primary:hover { filter: brightness(1.08); }
.set-btn.ghost {
  color: var(--text-dim);
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.12);
}
.set-btn.ghost:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
.set-btn:active { transform: scale(0.97); }
.set-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.set-strong { color: var(--text); font-weight: 600; }
/* 音质分段选择 */
.seg {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.055);
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.seg-btn {
  height: 28px;
  padding: 0 13px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-dim);
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
}
.seg-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.09); }
.seg-btn.active {
  color: #fff;
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-deep) 65%, var(--accent2) 150%);
  box-shadow: 0 4px 12px rgba(var(--accent-deep-rgb), 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.3);
}
/* ===== 播放栏音质按钮与面板 ===== */
.pl-right { width: auto; min-width: 250px; }
/* 播放列表按钮：只留图标和数量，不再显示「播放列表」文字 */
.pill-btn.queue-toggle { padding: 0 12px; gap: 6px; }
/* 小窗按钮已移到标题栏（最小化旁） */
.q-pill-text { max-width: 178px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pill-btn.q-btn { padding: 0 9px 0 12px; gap: 6px; }
.q-caret { opacity: 0.85; margin-left: 2px; transition: transform 0.2s ease; }
.q-caret.up { transform: rotate(180deg); }
.pill-btn.q-btn.open:not(.on) {
  color: #fff;
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.22);
}
.pill-btn.q-static,
.pill-btn.q-static:hover {
  cursor: default;
  color: var(--text-dim);
  background: rgba(255, 255, 255, 0.045);
  border-color: rgba(255, 255, 255, 0.09);
}
.q-pop {
  position: fixed;
  right: 14px;
  bottom: 108px;
  z-index: 47;
  width: 372px;
  max-width: calc(100vw - 28px);
  max-height: min(64vh, 560px);
  display: flex;
  flex-direction: column;
  border-radius: 24px;
  background: linear-gradient(180deg, rgba(32, 34, 56, 0.88) 0%, rgba(14, 16, 30, 0.94) 100%);
  overflow: hidden;
}
.q-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 14px 10px 18px; flex-shrink: 0; }
.q-title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; color: var(--text); white-space: nowrap; }
.q-title em {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-soft);
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(var(--accent-mid-rgb), 0.2);
  border: 1px solid rgba(var(--accent-rgb), 0.35);
}
.q-groups { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 10px 10px; display: flex; flex-direction: column; gap: 6px; }
.q-group-label { font-size: 11.5px; color: var(--text-faint); padding: 4px 8px 2px; font-weight: 600; }
.q-list { display: flex; flex-direction: column; gap: 2px; }
.q-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 10px;
  border: none;
  border-radius: 12px;
  background: transparent;
  color: var(--text-dim);
  font-size: 12.5px;
  font-weight: 600;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.16s ease, color 0.16s ease;
}
.q-item:hover { background: rgba(255, 255, 255, 0.07); color: #fff; }
.q-item.active { color: #fff; background: rgba(var(--accent-mid-rgb), 0.24); }
.q-radio {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.35);
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.q-item.active .q-radio { border-color: var(--accent); }
.q-radio i { width: 7px; height: 7px; border-radius: 50%; background: transparent; transition: background 0.16s ease; }
.q-item.active .q-radio i { background: var(--accent); }
.q-item-label { flex: 1; min-width: 0; }
.q-foot {
  flex-shrink: 0;
  padding: 9px 18px 13px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-faint);
}

/* Jamendo Client ID 输入行 */
.set-jm-form { flex: 1 1 auto; max-width: 360px; justify-content: flex-end; min-width: 0; }
/* 提高优先级，覆盖后面 .jm-input 的 height:40px / margin-bottom:10px，让输入框与「保存并刷新」按钮同为 34px 高并垂直居中对齐 */
.set-jm-form .set-jm-input { flex: 1 1 auto; min-width: 0; width: auto; height: 34px; margin: 0; padding: 0 12px; border-radius: 12px; }
@media (max-width: 720px) {
  .set-row { flex-direction: column; align-items: flex-start; }
  .set-jm-form { width: 100%; max-width: 420px; justify-content: flex-start; }
}

.upd-mask {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(4, 5, 14, 0.55);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.upd {
  width: min(430px, calc(100vw - 48px));
  border-radius: 22px;
  padding: 18px 20px 16px;
  background: rgba(26, 26, 48, 0.86);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5);
  color: var(--text);
  backdrop-filter: blur(28px);
  -webkit-backdrop-filter: blur(28px);
}
/* 软件更新弹窗比登录弹窗更宽，底部操作按钮尽量保持在同一排 */
.upd.upd-update { width: min(600px, calc(100vw - 48px)); }
.upd-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.upd-title { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; }
.upd-close {
  width: 28px; height: 28px; border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-dim);
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer;
}
.upd-row { font-size: 12.5px; color: var(--text-dim); margin-bottom: 10px; }
.upd-row b { color: var(--text); }
.upd-ch-tag {
  display: inline-block;
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: #d9d2ff;
  background: rgba(var(--accent-deep-rgb), 0.24);
  vertical-align: 1px;
}
.upd-ch-tag.beta {
  color: #b9f3ff;
  background: rgba(34, 211, 238, 0.16);
}
.upd-body { font-size: 13.5px; line-height: 1.6; }
.upd-dim { color: var(--text-dim); margin: 0 0 8px; word-break: break-all; }
.upd-wait { color: var(--accent2-soft); margin: 0 0 8px; font-size: 12.5px; }
.upd-dim.small { font-size: 12px; opacity: 0.8; }
.upd-speed { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.upd-speed-item { display: inline-flex; align-items: center; gap: 4px; color: var(--accent-soft); font-variant-numeric: tabular-nums; }
.upd-ok { color: #86efac; margin: 0 0 8px; }
.upd-new { margin: 0 0 8px; }
.upd-err { color: #fca5a5; margin: 0 0 8px; word-break: break-all; }
.upd-notes { color: var(--text-dim); font-size: 12.5px; white-space: pre-wrap; margin: 0 0 8px; max-height: 140px; overflow: auto; padding-right: 6px; }
/* 更新说明滚动条：细圆角、透明轨道、悬停变亮（深色玻璃风格，不再用系统白色滚动条） */
.upd-notes::-webkit-scrollbar { width: 6px; height: 6px; }
.upd-notes::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
.upd-notes::-webkit-scrollbar-track { background: transparent; border-radius: 999px; }
.upd-notes::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  border: 1px solid transparent;
  background-clip: padding-box;
  transition: background 0.18s ease;
}
.upd-notes:hover::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.3); background-clip: padding-box; }
.upd-notes::-webkit-scrollbar-thumb:hover { background: rgba(var(--accent-rgb), 0.65); background-clip: padding-box; }
.upd-notes::-webkit-scrollbar-corner { background: transparent; }

/* ===== 统一深色玻璃细滚动条（音质面板、皮肤面板、播放列表、均衡器预设、主内容区） =====
   注意：不要在这些容器上写 scrollbar-width / scrollbar-color 标准属性，
   Chromium 一旦检测到标准属性会忽略 ::-webkit-scrollbar，退回系统白色滚动条 */
.q-groups::-webkit-scrollbar,
.skin-pop::-webkit-scrollbar,
.queue-list::-webkit-scrollbar,
.eq-presets::-webkit-scrollbar,
.content::-webkit-scrollbar { width: 6px; height: 6px; }
.content::-webkit-scrollbar { width: 8px; }
.q-groups::-webkit-scrollbar-button,
.skin-pop::-webkit-scrollbar-button,
.queue-list::-webkit-scrollbar-button,
.eq-presets::-webkit-scrollbar-button,
.content::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
.q-groups::-webkit-scrollbar-track,
.skin-pop::-webkit-scrollbar-track,
.queue-list::-webkit-scrollbar-track,
.eq-presets::-webkit-scrollbar-track,
.content::-webkit-scrollbar-track { background: transparent; border-radius: 999px; }
.q-groups::-webkit-scrollbar-thumb,
.skin-pop::-webkit-scrollbar-thumb,
.queue-list::-webkit-scrollbar-thumb,
.eq-presets::-webkit-scrollbar-thumb,
.content::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  border: 1px solid transparent;
  background-clip: padding-box;
  transition: background 0.18s ease;
}
.q-groups:hover::-webkit-scrollbar-thumb,
.skin-pop:hover::-webkit-scrollbar-thumb,
.queue-list:hover::-webkit-scrollbar-thumb,
.eq-presets:hover::-webkit-scrollbar-thumb,
.content:hover::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.3); background-clip: padding-box; }
.q-groups::-webkit-scrollbar-thumb:hover,
.skin-pop::-webkit-scrollbar-thumb:hover,
.queue-list::-webkit-scrollbar-thumb:hover,
.eq-presets::-webkit-scrollbar-thumb:hover,
.content::-webkit-scrollbar-thumb:hover { background: rgba(var(--accent-rgb), 0.65); background-clip: padding-box; }
.q-groups::-webkit-scrollbar-corner,
.skin-pop::-webkit-scrollbar-corner,
.queue-list::-webkit-scrollbar-corner,
.eq-presets::-webkit-scrollbar-corner,
.content::-webkit-scrollbar-corner { background: transparent; }
.upd-notes.multi {
  max-height: 300px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.08);
  line-height: 1.65;
}
.upd-multi {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 8px;
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--accent-soft);
  background: rgba(var(--accent-mid-rgb), 0.16);
  border: 1px solid rgba(var(--accent-mid-rgb), 0.32);
}
.upd-code {
  font-family: Consolas, Menlo, monospace;
  font-size: 12px;
  color: #d9d2ff;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  padding: 8px 10px;
  margin: 0 0 8px;
  word-break: break-all;
}
.upd-bar { height: 8px; border-radius: 999px; background: rgba(255, 255, 255, 0.1); overflow: hidden; margin: 4px 0 8px; }
.upd-bar i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--accent), var(--accent2)); transition: width 0.2s linear; }
.upd-foot { display: flex; justify-content: flex-end; align-items: center; gap: 7px; margin-top: 14px; flex-wrap: nowrap; }
.upd-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid transparent;
  cursor: pointer;
  font-size: 12.5px;
  font-family: inherit;
  color: #fff;
  white-space: nowrap;
  flex: 0 1 auto;
  min-width: 0;
  background: linear-gradient(120deg, var(--accent-mid), var(--accent2));
  transition: filter 0.16s ease, background 0.16s ease, transform 0.12s ease;
}
.upd-btn:hover:not(:disabled) { filter: brightness(1.08); }
.upd-btn:active:not(:disabled) { transform: scale(0.97); }
.upd-btn:disabled { opacity: 0.5; cursor: default; }
.upd-btn.ghost { background: rgba(255, 255, 255, 0.08); color: var(--text-dim); border-color: rgba(255, 255, 255, 0.1); }
.upd-btn.ghost:hover:not(:disabled) { background: rgba(255, 255, 255, 0.14); color: #fff; }
@media (max-width: 560px) {
  .upd-foot { flex-wrap: wrap; }
}
.jm-input {
  width: 100%;
  height: 40px;
  padding: 0 12px;
  margin: 0 0 10px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  font-size: 13.5px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.jm-input:focus { border-color: rgba(var(--accent-rgb), 0.6); box-shadow: 0 0 0 3px rgba(var(--accent-mid-rgb), 0.18); }

/* 网易云扫码登录 / QQ 音乐 Cookie 登录 */
.nm-qr-box {
  width: 220px;
  height: 220px;
  margin: 6px auto 12px;
  padding: 10px;
  border-radius: 16px;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}
.nm-qr-box img { width: 100%; height: 100%; display: block; object-fit: contain; }
.nm-qr-loading { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
.nm-qr-status { text-align: center; font-size: 13.5px; color: #e9e7ff; margin: 0 0 8px; }
.qq-cookie-input {
  height: auto;
  min-height: 92px;
  padding: 10px 12px;
  resize: vertical;
  line-height: 1.5;
  font-size: 12.5px;
  font-family: Consolas, 'Cascadia Mono', monospace;
  word-break: break-all;
}
.qq-login-tabs {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin: 0 0 12px;
}
.qq-tab {
  height: 30px;
  padding: 0 16px;
  border-radius: 15px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  color: rgba(255, 255, 255, 0.68);
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.qq-tab:hover { color: #fff; background: rgba(255, 255, 255, 0.1); }
.qq-tab.active {
  color: #fff;
  border-color: rgba(140, 120, 255, 0.75);
  background: rgba(120, 100, 255, 0.28);
}
.qq-cookie-link { text-align: center; margin: 6px 0 0; }
.qq-cookie-link a {
  color: #9d8fff;
  text-decoration: none;
  cursor: pointer;
}
.qq-cookie-link a:hover { text-decoration: underline; }

/* ===== 轻提示 ===== */
.toast {
  position: fixed;
  left: 50%;
  bottom: 116px;
  transform: translateX(-50%);
  z-index: 60;
  padding: 10px 18px;
  border-radius: 999px;
  font-size: 13px;
  color: #fff;
  white-space: nowrap;
  background: linear-gradient(160deg, rgba(48, 44, 86, 0.85), rgba(20, 20, 40, 0.9));
}
.toast-enter-active, .toast-leave-active { transition: opacity 0.28s ease, transform 0.32s ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translate(-50%, 10px); }

/* ===== 响应式 ===== */
@media (max-height: 780px) {
  .nav { margin-top: 14px; gap: 2px; }
  .nav-item { height: 40px; }
}
@media (max-width: 1100px) {
  /* 窄窗口下压缩播放控制区与右侧按钮，保证正中心对齐时不与两侧重叠 */
  .pl-btns { gap: 12px; }
  .pill-btn.eq-btn { padding: 0 12px; }
  .pill-btn.eq-btn .eq-label { display: none; }
  .q-pill-text { max-width: 110px; }
}
@media (max-width: 1180px) {
  .pl-right { width: auto; }
  .pl-left { width: 240px; }
}
@media (max-width: 1020px) {
  .sidebar { width: 208px; }
  .hero { padding: 28px 30px; min-height: 250px; }
  .hero-info h1 { font-size: 30px; }
  .hero-art { width: 168px; height: 168px; }
  .hero-vinyl { width: 150px; height: 150px; margin-top: -75px; right: -20px; }
  .grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 22px 18px; }
  .qq-songs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .qq-hero-row { grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 16px 14px; }
  .qq-pl-grid { grid-template-columns: repeat(auto-fill, minmax(146px, 1fr)); }
}
@media (max-width: 900px) {
  .sidebar { width: 76px; padding: 20px 10px 14px; align-items: center; }
  .brand { padding: 0; }
  .brand-text, .nav-item span, .nav-badge, .side-foot { display: none; }
  .nav { margin-top: 24px; width: 100%; align-items: center; }
  .nav-item { padding: 0; justify-content: center; width: 48px; height: 48px; }
  .pl-left { width: 200px; }
  .detail-vinyl-wrap { right: -340px; width: 680px; height: 680px; }
  .detail-left { left: 7%; width: 56%; }
  .detail-hint { display: none; }
}
</style>