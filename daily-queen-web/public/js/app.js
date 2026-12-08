/* ==========================================================================
   DAILY QUEEN & Feel Planner — Public Website & Planner Controller
   ========================================================================== */

(function (window) {
  'use strict';

  const {
    MOOD_CATEGORIES,
    escapeHtml,
    sanitizeUrl,
    loadSiteData,
    saveSiteData,
    loadPlannerData,
    savePlannerData,
    isAdminAuthenticated,
    fetchCloudSiteData,
    pushCloudSiteData
  } = window.DQStore;

  const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  // Live in-memory state backed by localStorage
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const appState = {
    activeView: 'home', // 'home' | 'planner' | 'admin'
    siteData: loadSiteData(),
    plannerData: loadPlannerData(),
    cloudEnabled: false,
    cloudVersion: 0,
    isSyncing: false,

    // Filters on DAILY QUEEN website
    webSearchQuery: '',
    selectedSongMood: 'all',
    selectedStoryFormat: 'all',
    selectedGlobalMood: 'all',

    // Calendar & Planner UI state
    calendarYear: now.getFullYear(),
    calendarMonth: now.getMonth(),
    selectedDate: todayStr,
    currentPlannerMoodId: 'fresh_start',
    lastCardIdByMood: {},

    // Sketch canvas controls
    penColor: '#2E2B29',
    penWidth: 2.5,
    isEraser: false,
    sketchHistory: []
  };

  function getMoodById(moodId) {
    return MOOD_CATEGORIES.find(m => m.id === moodId) || MOOD_CATEGORIES[6];
  }

  function showToast(msg, isError) {
    const banner = document.getElementById('toast-banner');
    const textEl = document.getElementById('toast-message');
    if (!banner || !textEl) return;
    textEl.textContent = msg;
    banner.classList.remove('hidden', 'bg-[#2E2B29]', 'bg-[#B3261E]');
    banner.classList.add(isError ? 'bg-[#B3261E]' : 'bg-[#2E2B29]');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => {
      banner.classList.add('hidden');
    }, 3000);
  }

  function updateSyncStatusBadge(statusText, isOnline) {
    const badge = document.getElementById('cloud-sync-badge');
    if (!badge) return;
    if (isOnline) {
      badge.className = 'hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#E5F4EC] text-[#1E6B46]';
      badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-[#06C755] inline-block"></span><span>${escapeHtml(statusText || 'ซิงก์ออนไลน์อัตโนมัติ')}</span>`;
    } else {
      badge.className = 'hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#F1ECE4] text-[#6E665F]';
      badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-[#A89E94] inline-block"></span><span>${escapeHtml(statusText || 'โหมดในเครื่อง')}</span>`;
    }
  }

  function persistSiteData() {
    const ok = saveSiteData(appState.siteData);
    if (!ok) {
      showToast('พื้นที่จัดเก็บในเบราว์เซอร์เต็ม กรุณาลดขนาดรูปภาพหรือสำรองข้อมูล', true);
    }
    // Automatically push Admin edits to Netlify Blobs when online
    if (isAdminAuthenticated()) {
      pushCloudSiteData(appState.siteData).then(res => {
        if (res.ok) {
          appState.cloudEnabled = true;
          appState.cloudVersion = res.version;
          updateSyncStatusBadge('ซิงก์ออนไลน์แล้ว', true);
        } else if (res.status === 401) {
          showToast('เซสชันแอดมินหมดอายุ กรุณาเข้าสู่ระบบใหม่', true);
        } else if (res.error && !res.offline) {
          showToast(res.error, true);
        }
      });
    }
    return ok;
  }

  async function syncFromCloud(silent) {
    if (appState.isSyncing) return;
    appState.isSyncing = true;
    try {
      const res = await fetchCloudSiteData();
      if (!res.cloudEnabled) {
        appState.cloudEnabled = false;
        updateSyncStatusBadge('โหมดในเครื่อง', false);
        return;
      }

      appState.cloudEnabled = true;
      updateSyncStatusBadge('ซิงก์ออนไลน์อัตโนมัติ', true);

      if (res.siteData && res.version > appState.cloudVersion) {
        const hadPreviousVersion = appState.cloudVersion > 0;
        appState.cloudVersion = res.version;
        appState.siteData = {
          ...appState.siteData,
          ...res.siteData,
          siteConfig: { ...appState.siteData.siteConfig, ...(res.siteData.siteData?.siteConfig || res.siteData.siteConfig || {}) },
          contactSettings: { ...appState.siteData.contactSettings, ...(res.siteData.contactSettings || {}) }
        };
        saveSiteData(appState.siteData);
        renderAllPublic();
        if (appState.activeView === 'admin' && window.DQAdmin) {
          window.DQAdmin.refreshAdminUI();
        }
        if (hadPreviousVersion && !silent) {
          showToast('✨ อัปเดตเนื้อหาใหม่จากระบบหลังบ้านแล้ว');
        }
      }
    } finally {
      appState.isSyncing = false;
    }
  }

  function persistPlannerData() {
    const ok = savePlannerData(appState.plannerData);
    if (!ok) {
      showToast('พื้นที่จัดเก็บในเบราว์เซอร์เต็ม ไม่สามารถบันทึกเพิ่มได้', true);
    }
    return ok;
  }

  function normalizeLineOaUrl(rawValue) {
    const cleaned = (rawValue || '').trim();
    if (!cleaned) return 'https://line.me/R/ti/p/@dailyqueen';
    if (/^https?:\/\//i.test(cleaned)) return cleaned;
    const handle = cleaned.startsWith('@') ? cleaned : `@${cleaned}`;
    return `https://line.me/R/ti/p/${encodeURIComponent(handle)}`;
  }

  // ========================================================================
  // Navigation & Hash Routing (#home, #planner, #admin)
  // ========================================================================
  function switchMainView(viewName, skipHashUpdate) {
    if (!['home', 'planner', 'admin'].includes(viewName)) {
      viewName = 'home';
    }
    appState.activeView = viewName;

    if (!skipHashUpdate && window.location.hash !== `#${viewName}`) {
      try {
        history.replaceState(null, '', `#${viewName}`);
      } catch (e) {
        window.location.hash = `#${viewName}`;
      }
    }

    ['home', 'planner', 'admin'].forEach(v => {
      const el = document.getElementById(`view-${v}`);
      if (el) el.classList.toggle('hidden', v !== viewName);
    });

    // Update desktop nav buttons
    ['home', 'planner'].forEach(v => {
      const btn = document.getElementById(`nav-btn-${v}`);
      if (!btn) return;
      if (v === viewName) {
        btn.className = 'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-[#2E2B29] text-white shadow-xs transition';
      } else {
        btn.className = 'px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-[#5C554F] hover:bg-[#EFE9E0] transition';
      }
    });

    // Update mobile bottom nav
    ['home', 'planner', 'admin'].forEach(v => {
      const mBtn = document.getElementById(`mobile-nav-${v}`);
      if (!mBtn) return;
      if (v === viewName) {
        mBtn.className = 'flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-bold text-[#7D5BA6]';
      } else {
        mBtn.className = 'flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium text-[#7A726A]';
      }
    });

    // Update top admin lock button state
    updateAdminNavBadge();

    if (viewName === 'home') {
      renderWebView();
    } else if (viewName === 'planner') {
      renderCalendarAndSummary();
      initSketchCanvas();
    } else if (viewName === 'admin' && window.DQAdmin) {
      window.DQAdmin.openAdminView();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateAdminNavBadge() {
    const btn = document.getElementById('nav-btn-admin');
    if (!btn) return;
    const loggedIn = isAdminAuthenticated();
    if (appState.activeView === 'admin') {
      btn.className = 'px-3 py-2 rounded-xl text-xs font-bold bg-[#7D5BA6] text-white shadow-xs transition flex items-center gap-1.5';
      btn.innerHTML = loggedIn ? '<span>🔓 แอดมิน</span>' : '<span>🔐 เข้าสู่ระบบแอดมิน</span>';
    } else if (loggedIn) {
      btn.className = 'px-3 py-2 rounded-xl text-xs font-bold bg-[#F3ECFF] text-[#6A43A8] hover:bg-[#E7D8FF] transition flex items-center gap-1.5';
      btn.innerHTML = '<span>🔓 หลังบ้าน</span>';
    } else {
      btn.className = 'px-3 py-2 rounded-xl text-xs font-semibold bg-white border border-[#E2D9CE] text-[#5C554F] hover:bg-[#F3EFE8] transition flex items-center gap-1.5';
      btn.innerHTML = '<span>🔐 แอดมิน</span>';
    }
  }

  // ========================================================================
  // Web Audio Gentle Chime
  // ========================================================================
  function playGentleChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        showToast('🔔 ติ๊งติ๊ง! ถึงเวลาพักใจเบา ๆ แล้วนะ');
        return;
      }
      const ctx = new AudioCtx();
      const notes = [659.25, 880];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.14 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.14);
        osc.stop(ctx.currentTime + idx * 0.14 + 0.48);
      });
      showToast('🔔 ติ๊งติ๊ง! เสียงแจ้งเตือนโทนละมุนของ Feel Planner');
    } catch (err) {
      showToast('🔔 ติ๊งติ๊ง! แจ้งเตือนเบา ๆ เรียบร้อย');
    }
  }

  // ========================================================================
  // Sync Brand, Contact, Socials & LINE OA everywhere
  // ========================================================================
  function syncSiteBrandingAndContact() {
    const cfg = appState.siteData.siteConfig;

    const brandTitle = document.getElementById('header-brand-title');
    if (brandTitle) brandTitle.textContent = `${cfg.brandName || 'DAILY QUEEN'} & Feel Planner`;

    const heroTitle = document.getElementById('web-hero-tagline');
    if (heroTitle) heroTitle.textContent = cfg.tagline || '';

    const heroDesc = document.getElementById('web-hero-desc');
    if (heroDesc) heroDesc.textContent = cfg.heroDescription || '';

    const footerText = document.getElementById('site-footer-text');
    if (footerText) footerText.textContent = cfg.footerText || '';
  }

  // ========================================================================
  // PUBLIC WEBSITE: DAILY QUEEN (#home)
  // ========================================================================
  function renderWebView() {
    syncSiteBrandingAndContact();
    renderWebSocialLinks();
    renderWebGlobalMoodBar();
    renderWebSongFiltersAndList();
    renderWebEbooksList();
    renderWebStoryFiltersAndList();
    renderWebPromptsList();
  }

  function handleWebSearch(value) {
    appState.webSearchQuery = (value || '').trim().toLowerCase();
    renderWebSongFiltersAndList();
    renderWebEbooksList();
    renderWebStoryFiltersAndList();
    renderWebPromptsList();
  }

  function setGlobalWebMood(moodId) {
    appState.selectedGlobalMood = moodId;
    appState.selectedSongMood = moodId;
    renderWebView();
  }

  function renderWebGlobalMoodBar() {
    const wrap = document.getElementById('web-global-mood-bar');
    if (!wrap) return;
    wrap.innerHTML = `
      <button type="button" onclick="DQApp.setGlobalWebMood('all')"
        class="px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
          appState.selectedGlobalMood === 'all'
            ? 'bg-[#2E2B29] text-white border-[#2E2B29]'
            : 'bg-white hover:bg-[#EFE9E0] text-[#2E2B29] border-[#E2D9CE]'
        }">
        ✨ ทุกอารมณ์
      </button>
      ${MOOD_CATEGORIES.map(m => {
        const active = appState.selectedGlobalMood === m.id;
        return `
          <button type="button" onclick="DQApp.setGlobalWebMood('${m.id}')"
            class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
              active
                ? 'bg-[#7D5BA6] text-white border-[#7D5BA6]'
                : 'bg-white hover:bg-[#EFE9E0] text-[#2E2B29] border-[#E2D9CE]'
            }">
            ${m.emoji} ${escapeHtml(m.label)}
          </button>
        `;
      }).join('')}
    `;
  }

  function matchesSearchAndMood(item, fields) {
    const q = appState.webSearchQuery;
    if (q) {
      const haystack = fields.map(f => String(f || '').toLowerCase()).join(' ');
      if (!haystack.includes(q)) return false;
    }
    if (appState.selectedGlobalMood !== 'all') {
      if (!Array.isArray(item.moods) || !item.moods.includes(appState.selectedGlobalMood)) {
        return false;
      }
    }
    return true;
  }

  function renderWebSocialLinks() {
    const wrap = document.getElementById('web-social-links');
    if (!wrap) return;
    const c = appState.siteData.contactSettings;
    const links = [
      { label: 'YouTube', url: sanitizeUrl(c.youtube) },
      { label: 'TikTok', url: sanitizeUrl(c.tiktok) },
      { label: 'Facebook', url: sanitizeUrl(c.facebook) },
      { label: 'Instagram', url: sanitizeUrl(c.instagram) }
    ].filter(item => item.url);

    wrap.innerHTML = links.map(item => `
      <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer"
        class="px-3.5 py-1.5 rounded-xl bg-[#FAF8F5] hover:bg-[#EFE9E0] border border-[#E2D9CE] text-xs font-semibold text-[#2E2B29] transition">
        ${escapeHtml(item.label)} ↗
      </a>
    `).join('');
  }

  function renderWebSongFiltersAndList() {
    const filterWrap = document.getElementById('web-song-mood-filters');
    const listWrap = document.getElementById('web-songs-list');
    if (!filterWrap || !listWrap) return;

    const publishedSongs = appState.siteData.songs.filter(s => s.published);
    const totalPublishedCount = publishedSongs.length;

    filterWrap.innerHTML = `
      <button type="button" onclick="DQApp.setWebSongMood('all')"
        class="px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
          appState.selectedSongMood === 'all'
            ? 'bg-[#2E2B29] text-white border-[#2E2B29]'
            : 'bg-[#FAF8F5] hover:bg-[#EFE9E0] text-[#2E2B29] border-[#E2D9CE]'
        }">
        ทั้งหมด (${totalPublishedCount})
      </button>
      ${MOOD_CATEGORIES.map(m => {
        const active = appState.selectedSongMood === m.id;
        return `
          <button type="button" onclick="DQApp.setWebSongMood('${m.id}')"
            class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
              active
                ? 'bg-[#7D5BA6] text-white border-[#7D5BA6]'
                : 'bg-[#FAF8F5] hover:bg-[#EFE9E0] text-[#2E2B29] border-[#E2D9CE]'
            }">
            ${m.emoji} ${escapeHtml(m.label)}
          </button>
        `;
      }).join('')}
    `;

    const q = appState.webSearchQuery;
    const filteredSongs = publishedSongs.filter(s => {
      if (appState.selectedSongMood !== 'all') {
        if (!Array.isArray(s.moods) || !s.moods.includes(appState.selectedSongMood)) return false;
      }
      if (q) {
        const text = `${s.title} ${s.artist}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    if (!filteredSongs.length) {
      listWrap.innerHTML = `<p class="text-xs text-[#6E665F] col-span-full py-4 text-center bg-[#FAF8F5] rounded-2xl border border-dashed border-[#E2D9CE]">ไม่พบบทเพลงที่ตรงกับเงื่อนไขที่เลือก</p>`;
      return;
    }

    listWrap.innerHTML = filteredSongs.map(song => {
      const moodBadges = (song.moods || []).map(mId => {
        const m = getMoodById(mId);
        return `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${m.badgeClass}">${m.emoji} ${escapeHtml(m.label)}</span>`;
      }).join('');

      const sp = sanitizeUrl(song.spotify);
      const ytm = sanitizeUrl(song.ytmusic);
      const yt = sanitizeUrl(song.youtube);

      return `
        <div class="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] card-hover flex flex-col justify-between gap-3">
          <div class="space-y-2">
            <div class="text-xs font-bold text-[#7D5BA6]">${escapeHtml(song.artist || 'DAILY QUEEN')}</div>
            <h4 class="text-sm sm:text-base font-bold text-[#2E2B29]">${escapeHtml(song.title)}</h4>
            <div class="flex flex-wrap gap-1">${moodBadges}</div>
          </div>
          <div class="flex flex-wrap gap-2 pt-1">
            ${sp ? `<a href="${escapeHtml(sp)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-[#E8F8EE] hover:bg-[#D5F2E0] text-[#176B3A] text-xs font-bold transition">Spotify ↗</a>` : ''}
            ${ytm ? `<a href="${escapeHtml(ytm)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-[#FFF0EC] hover:bg-[#FFE0D7] text-[#A8381B] text-xs font-bold transition">YT Music ↗</a>` : ''}
            ${yt ? `<a href="${escapeHtml(yt)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-[#FFECEC] hover:bg-[#FFD9D9] text-[#B31B1B] text-xs font-bold transition">YouTube ↗</a>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function setWebSongMood(moodId) {
    appState.selectedSongMood = moodId;
    renderWebSongFiltersAndList();
  }

  function renderWebEbooksList() {
    const wrap = document.getElementById('web-ebooks-list');
    if (!wrap) return;
    const items = appState.siteData.ebooks
      .filter(e => e.published)
      .filter(e => matchesSearchAndMood(e, [e.title, ...(e.samplePages || [])]));

    if (!items.length) {
      wrap.innerHTML = `<p class="text-xs text-[#6E665F] col-span-full py-4 text-center bg-[#FAF8F5] rounded-2xl border border-dashed border-[#E2D9CE]">ไม่พบอีบุ๊กที่ตรงกับเงื่อนไขที่เลือก</p>`;
      return;
    }

    wrap.innerHTML = items.map(eb => {
      const priceBadge = eb.accessType === 'paid'
        ? `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#FFF0E6] text-[#B55D2B] shrink-0">${Number(eb.price || 0)} บาท</span>`
        : `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#E5F4EC] text-[#1E6B46] shrink-0">แจกฟรี</span>`;

      const moodBadges = (eb.moods || []).map(mId => {
        const m = getMoodById(mId);
        return `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${m.badgeClass}">${m.emoji} ${escapeHtml(m.label)}</span>`;
      }).join('');

      const imgSrc = sanitizeUrl(eb.previewImage);
      const meb = sanitizeUrl(eb.mebUrl);

      return `
        <div class="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] card-hover flex flex-col justify-between gap-3">
          <div class="space-y-2.5">
            ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(eb.title)}" class="w-full h-40 object-cover rounded-xl border border-[#E5DDD2]" />` : ''}
            <div class="flex items-start justify-between gap-2">
              <h4 class="text-sm sm:text-base font-bold text-[#2E2B29]">${escapeHtml(eb.title)}</h4>
              ${priceBadge}
            </div>
            <div class="flex flex-wrap gap-1">${moodBadges}</div>
          </div>
          <div class="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" onclick="DQApp.openEbookPreviewModal('${escapeHtml(eb.id)}')"
              class="px-3.5 py-1.5 rounded-xl bg-[#7D5BA6] hover:bg-[#6A4A91] text-white text-xs font-bold transition">
              📖 อ่านตัวอย่าง (ข้อความ + รูปภาพ)
            </button>
            ${meb ? `<a href="${escapeHtml(meb)}" target="_blank" rel="noopener noreferrer" class="px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#F3EFE8] border border-[#E2D9CE] text-[#2E2B29] text-xs font-bold transition">ไปที่ meb ↗</a>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function openEbookPreviewModal(ebookId) {
    const eb = appState.siteData.ebooks.find(x => x.id === ebookId);
    if (!eb) return;
    document.getElementById('modal-kicker').textContent = 'E-BOOK PREVIEW • TEXT & IMAGE';
    document.getElementById('modal-title').textContent = eb.title;

    const pagesHtml = (eb.samplePages || []).filter(Boolean).map((pText, idx) => `
      <div class="p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9]">
        <div class="text-[11px] font-bold text-[#7D5BA6] mb-1">ตัวอย่างหน้าที่ ${idx + 1}</div>
        <p class="text-xs sm:text-sm text-[#2E2B29] whitespace-pre-line">${escapeHtml(pText)}</p>
      </div>
    `).join('');

    const imgSrc = sanitizeUrl(eb.previewImage);
    const meb = sanitizeUrl(eb.mebUrl);

    document.getElementById('modal-body').innerHTML = `
      ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(eb.title)}" class="w-full max-h-64 object-cover rounded-2xl border border-[#E5DDD2]" />` : ''}
      <div class="space-y-2">${pagesHtml}</div>
      ${meb ? `<div class="pt-2"><a href="${escapeHtml(meb)}" target="_blank" rel="noopener noreferrer" class="inline-block px-4 py-2 rounded-2xl bg-[#2E2B29] hover:bg-[#443F3C] text-white text-xs font-bold">เปิดหน้าบน meb ↗</a></div>` : ''}
    `;
    document.getElementById('detail-modal').classList.remove('hidden');
  }

  function renderWebStoryFiltersAndList() {
    const filterWrap = document.getElementById('web-story-format-filters');
    const listWrap = document.getElementById('web-stories-list');
    if (!filterWrap || !listWrap) return;

    const formats = ['all', 'หนังสั้น', 'นิทาน', 'การ์ตูน', 'อนิเมะ'];
    filterWrap.innerHTML = formats.map(fmt => {
      const active = appState.selectedStoryFormat === fmt;
      const label = fmt === 'all' ? 'ทุกรูปแบบ' : fmt;
      return `
        <button type="button" onclick="DQApp.setWebStoryFormat('${fmt}')"
          class="px-2.5 py-1 rounded-xl text-xs font-bold border transition ${
            active
              ? 'bg-[#1E6B46] text-white border-[#1E6B46]'
              : 'bg-[#FAF8F5] hover:bg-[#EFE9E0] text-[#2E2B29] border-[#E2D9CE]'
          }">
          ${escapeHtml(label)}
        </button>
      `;
    }).join('');

    const filtered = appState.siteData.stories
      .filter(s => s.published)
      .filter(s => appState.selectedStoryFormat === 'all' || s.format === appState.selectedStoryFormat)
      .filter(s => matchesSearchAndMood(s, [s.title, s.format, s.platform, s.synopsis]));

    if (!filtered.length) {
      listWrap.innerHTML = `<p class="text-xs text-[#6E665F] col-span-full py-4 text-center bg-[#FAF8F5] rounded-2xl border border-dashed border-[#E2D9CE]">ไม่พบผลงานในรูปแบบหรืออารมณ์ที่เลือก</p>`;
      return;
    }

    listWrap.innerHTML = filtered.map(st => {
      const priceBadge = st.accessType === 'paid'
        ? `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#FFF0E6] text-[#B55D2B]">${Number(st.price || 0)} บาท</span>`
        : `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#E5F4EC] text-[#1E6B46]">ฟรี</span>`;

      const moodBadges = (st.moods || []).map(mId => {
        const m = getMoodById(mId);
        return `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${m.badgeClass}">${m.emoji} ${escapeHtml(m.label)}</span>`;
      }).join('');

      const imgSrc = sanitizeUrl(st.previewImage);
      const url = sanitizeUrl(st.url);

      return `
        <div class="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] card-hover flex flex-col justify-between gap-3">
          <div class="space-y-2.5">
            ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(st.title)}" class="w-full h-40 object-cover rounded-xl border border-[#E5DDD2]" />` : ''}
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#E8F2FF] text-[#265A9E]">${escapeHtml(st.format)} • ${escapeHtml(st.platform)}</span>
              ${priceBadge}
            </div>
            <h4 class="text-sm sm:text-base font-bold text-[#2E2B29]">${escapeHtml(st.title)}</h4>
            <p class="text-xs text-[#5C554F] leading-relaxed">${escapeHtml(st.synopsis)}</p>
            <div class="flex flex-wrap gap-1">${moodBadges}</div>
          </div>
          <div class="pt-1">
            ${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="inline-block px-3.5 py-1.5 rounded-xl bg-[#2E2B29] hover:bg-[#443F3C] text-white text-xs font-bold transition">รับชมบน ${escapeHtml(st.platform)} ↗</a>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function setWebStoryFormat(fmt) {
    appState.selectedStoryFormat = fmt;
    renderWebStoryFiltersAndList();
  }

  function renderWebPromptsList() {
    const wrap = document.getElementById('web-prompts-list');
    if (!wrap) return;
    const items = appState.siteData.prompts
      .filter(p => p.published)
      .filter(p => matchesSearchAndMood(p, [p.title, p.description]));

    if (!items.length) {
      wrap.innerHTML = `<p class="text-xs text-[#6E665F] col-span-full py-4 text-center bg-[#FAF8F5] rounded-2xl border border-dashed border-[#E2D9CE]">ไม่พบ AI Prompt ที่ตรงกับเงื่อนไขที่เลือก</p>`;
      return;
    }

    wrap.innerHTML = items.map(pr => {
      const isUnlocked = pr.accessType === 'free' || appState.plannerData.unlockedPromptIds.includes(pr.id);
      const priceBadge = pr.accessType === 'paid'
        ? `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#FFF0E6] text-[#B55D2B] shrink-0">${Number(pr.price || 0)} บาท</span>`
        : `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#E5F4EC] text-[#1E6B46] shrink-0">แจกฟรี</span>`;

      const moodBadges = (pr.moods || []).map(mId => {
        const m = getMoodById(mId);
        return `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${m.badgeClass}">${m.emoji} ${escapeHtml(m.label)}</span>`;
      }).join('');

      const imgSrc = sanitizeUrl(pr.previewImage);

      return `
        <div class="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] card-hover flex flex-col justify-between gap-3">
          <div class="space-y-2.5">
            ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(pr.title)}" class="w-full h-40 object-cover rounded-xl border border-[#E5DDD2]" />` : ''}
            <div class="flex items-start justify-between gap-2">
              <h4 class="text-sm sm:text-base font-bold text-[#2E2B29]">${escapeHtml(pr.title)}</h4>
              ${priceBadge}
            </div>
            <p class="text-xs text-[#5C554F]">${escapeHtml(pr.description)}</p>
            <div class="flex flex-wrap gap-1">${moodBadges}</div>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" onclick="DQApp.openPromptDetailModal('${escapeHtml(pr.id)}')"
              class="px-3.5 py-1.5 rounded-xl bg-[#6A43A8] hover:bg-[#57348F] text-white text-xs font-bold transition">
              ดูรายละเอียด &amp; รูปตัวอย่าง
            </button>
            ${
              isUnlocked
                ? `<button type="button" onclick="DQApp.copyPromptById('${escapeHtml(pr.id)}')" class="px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#F3EFE8] border border-[#E2D9CE] text-[#2E2B29] text-xs font-bold transition">คัดลอก Prompt</button>`
                : `<button type="button" onclick="DQApp.unlockPromptDemo('${escapeHtml(pr.id)}')" class="px-3.5 py-1.5 rounded-xl bg-[#FFF0E6] hover:bg-[#FFE2D1] text-[#B55D2B] text-xs font-bold transition">ปลดล็อก (${Number(pr.price || 0)} บ.)</button>`
            }
          </div>
        </div>
      `;
    }).join('');
  }

  function openPromptDetailModal(promptId) {
    const pr = appState.siteData.prompts.find(x => x.id === promptId);
    if (!pr) return;
    const isUnlocked = pr.accessType === 'free' || appState.plannerData.unlockedPromptIds.includes(pr.id);
    const imgSrc = sanitizeUrl(pr.previewImage);

    document.getElementById('modal-kicker').textContent = 'AI PROMPT DETAIL & SAMPLE IMAGE';
    document.getElementById('modal-title').textContent = pr.title;
    document.getElementById('modal-body').innerHTML = `
      ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(pr.title)}" class="w-full max-h-64 object-cover rounded-2xl border border-[#E5DDD2]" />` : ''}
      <p class="text-xs sm:text-sm text-[#2E2B29]">${escapeHtml(pr.description)}</p>
      <div class="p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CE] font-mono text-xs break-words whitespace-pre-wrap">
        ${
          isUnlocked
            ? escapeHtml(pr.promptText)
            : `🔒 พร้อมท์นี้ตั้งราคาไว้ ${Number(pr.price || 0)} บาท — กดปุ่มด้านล่างเพื่อปลดล็อกตัวอย่าง`
        }
      </div>
      <div class="flex flex-wrap gap-2 pt-1">
        ${
          isUnlocked
            ? `<button type="button" onclick="DQApp.copyPromptById('${escapeHtml(pr.id)}')" class="px-4 py-2 rounded-xl bg-[#6A43A8] hover:bg-[#57348F] text-white text-xs font-bold">คัดลอกข้อความ Prompt</button>`
            : `<button type="button" onclick="DQApp.unlockPromptDemo('${escapeHtml(pr.id)}'); DQApp.openPromptDetailModal('${escapeHtml(pr.id)}');" class="px-4 py-2 rounded-xl bg-[#B55D2B] hover:bg-[#9C4E22] text-white text-xs font-bold">ปลดล็อก (${Number(pr.price || 0)} บาท)</button>`
        }
      </div>
    `;
    document.getElementById('detail-modal').classList.remove('hidden');
  }

  function copyPromptById(promptId) {
    const pr = appState.siteData.prompts.find(x => x.id === promptId);
    if (!pr) return;
    copyTextToClipboard(pr.promptText, 'คัดลอกข้อความ AI Prompt เรียบร้อยแล้ว');
  }

  function unlockPromptDemo(promptId) {
    if (!appState.plannerData.unlockedPromptIds.includes(promptId)) {
      appState.plannerData.unlockedPromptIds.push(promptId);
      persistPlannerData();
    }
    renderWebPromptsList();
    showToast('ปลดล็อกข้อความ AI Prompt เรียบร้อยแล้ว');
  }

  function copyTextToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(successMsg || 'คัดลอกเรียบร้อยแล้ว'),
        () => fallbackCopy(text, successMsg)
      );
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', '');
    temp.style.position = 'absolute';
    temp.style.left = '-9999px';
    document.body.appendChild(temp);
    temp.select();
    try {
      document.execCommand('copy');
      showToast(successMsg || 'คัดลอกเรียบร้อยแล้ว');
    } catch (err) {
      showToast('ไม่สามารถคัดลอกอัตโนมัติได้', true);
    }
    document.body.removeChild(temp);
  }

  function closeDetailModal() {
    document.getElementById('detail-modal').classList.add('hidden');
  }

  // ========================================================================
  // FEEL PLANNER APP (#planner)
  // ========================================================================
  function changeCalendarMonth(delta) {
    let m = appState.calendarMonth + delta;
    let y = appState.calendarYear;
    while (m < 0) { m += 12; y -= 1; }
    while (m > 11) { m -= 12; y += 1; }
    appState.calendarYear = y;
    appState.calendarMonth = m;
    renderCalendarAndSummary();
  }

  function jumpToToday() {
    const d = new Date();
    appState.calendarYear = d.getFullYear();
    appState.calendarMonth = d.getMonth();
    appState.selectedDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    loadEntryIntoPlanner(appState.selectedDate);
    renderCalendarAndSummary();
  }

  function selectCalendarDate(dateStr) {
    appState.selectedDate = dateStr;
    loadEntryIntoPlanner(dateStr);
    renderCalendarAndSummary();
  }

  function renderCalendarAndSummary() {
    const year = appState.calendarYear;
    const month = appState.calendarMonth;
    const titleEl = document.getElementById('calendar-month-title');
    const gridEl = document.getElementById('calendar-days-grid');
    if (!titleEl || !gridEl) return;

    titleEl.textContent = `${THAI_MONTHS[month]} ${year + 543}`;

    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    let html = '';
    for (let i = 0; i < firstDayOfWeek; i++) {
      html += `<div class="h-11 rounded-xl bg-transparent"></div>`;
    }

    const entries = appState.plannerData.entriesByDate;
    const sketches = appState.plannerData.sketchesByDate;

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isSelected = dateStr === appState.selectedDate;
      const isToday = dateStr === todayStr;
      const entry = entries[dateStr];
      const hasEntry = Boolean((entry && entry.note) || sketches[dateStr]);
      const mood = entry ? getMoodById(entry.moodId) : null;

      let btnClass = 'bg-[#FAF8F5] hover:bg-[#EFE9E0] text-[#2E2B29] border border-[#EFE9E0]';
      if (isSelected) {
        btnClass = 'bg-[#7D5BA6] text-white font-bold shadow-xs border border-[#7D5BA6]';
      } else if (isToday) {
        btnClass = 'bg-[#F3ECFF] hover:bg-[#E7D8FF] text-[#5E389B] font-bold border border-[#D4C0F5]';
      }

      html += `
        <button type="button" onclick="DQApp.selectCalendarDate('${dateStr}')"
          class="h-11 rounded-xl flex flex-col items-center justify-center relative text-xs transition ${btnClass}">
          <span>${day}</span>
          <span class="flex items-center gap-0.5 mt-0.5">
            ${hasEntry ? `<span class="w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-[#E89B6C]'}"></span>` : ''}
            ${mood ? `<span class="text-[9px] leading-none">${mood.emoji}</span>` : ''}
          </span>
        </button>
      `;
    }
    gridEl.innerHTML = html;

    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    const monthEntries = Object.entries(entries).filter(([k, v]) => k.startsWith(prefix) && (v.note || sketches[k]));

    const recordedDaysEl = document.getElementById('summary-recorded-days');
    const topMoodEl = document.getElementById('summary-top-mood');
    const breakdownEl = document.getElementById('summary-mood-breakdown');
    const highlightEl = document.getElementById('summary-month-highlight');

    if (recordedDaysEl) recordedDaysEl.textContent = `${monthEntries.length} วัน`;

    const counts = {};
    MOOD_CATEGORIES.forEach(m => { counts[m.id] = 0; });
    monthEntries.forEach(([, item]) => {
      if (item.moodId && counts[item.moodId] !== undefined) counts[item.moodId] += 1;
    });

    let topMoodId = null;
    let topCount = 0;
    Object.entries(counts).forEach(([mId, cnt]) => {
      if (cnt > topCount) {
        topCount = cnt;
        topMoodId = mId;
      }
    });

    if (topMoodEl) {
      if (topMoodId && topCount > 0) {
        const tm = getMoodById(topMoodId);
        topMoodEl.textContent = `${tm.emoji} ${tm.label} (${topCount} วัน)`;
      } else {
        topMoodEl.textContent = 'ยังไม่มีบันทึก';
      }
    }

    if (breakdownEl) {
      const total = Math.max(monthEntries.length, 1);
      breakdownEl.innerHTML = MOOD_CATEGORIES.map(m => {
        const c = counts[m.id] || 0;
        const pct = monthEntries.length > 0 ? Math.round((c / total) * 100) : 0;
        return `
          <div class="space-y-0.5">
            <div class="flex justify-between text-[11px] text-[#5C554F]">
              <span>${m.emoji} ${escapeHtml(m.label)}</span>
              <span>${c} ครั้ง (${pct}%)</span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-[#EFEAE2] overflow-hidden">
              <div class="h-full rounded-full bg-[#7D5BA6] transition-all duration-300" style="width: ${pct}%"></div>
            </div>
          </div>
        `;
      }).join('');
    }

    if (highlightEl) {
      if (monthEntries.length > 0) {
        const latest = monthEntries[monthEntries.length - 1][1];
        highlightEl.textContent = latest.note
          ? `“${latest.note}”`
          : 'คุณได้แวะกลับมาจดบันทึกและดูแลใจตัวเองในเดือนนี้แล้วนะ';
      } else {
        highlightEl.textContent = 'เดือนนี้ยังไม่มีบันทึก ลองเลือกวันที่บนปฏิทินแล้วเขียนสักบรรทัดเบา ๆ ดูนะครับ';
      }
    }
  }

  function openMonthlySummaryModal() {
    const year = appState.calendarYear;
    const month = appState.calendarMonth;
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    const items = Object.entries(appState.plannerData.entriesByDate)
      .filter(([k]) => k.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b));

    document.getElementById('modal-kicker').textContent = 'MONTHLY SUMMARY FULL VIEW';
    document.getElementById('modal-title').textContent = `สรุปรายเดือน: ${THAI_MONTHS[month]} ${year + 543}`;
    document.getElementById('modal-body').innerHTML = items.length
      ? items.map(([d, entry]) => {
          const m = getMoodById(entry.moodId);
          return `
            <div class="p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] space-y-1.5">
              <div class="flex items-center justify-between text-xs font-bold">
                <span>📅 ${escapeHtml(d)}</span>
                <span class="px-2 py-0.5 rounded-full ${m.badgeClass}">${m.emoji} ${escapeHtml(m.label)}</span>
              </div>
              <p class="text-xs text-[#2E2B29] whitespace-pre-line">${escapeHtml(entry.note || '-')}</p>
              ${entry.tags && entry.tags.length ? `<div class="flex flex-wrap gap-1 pt-1">${entry.tags.map(t => `<span class="text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#E2D9CE] text-[#6E665F]">#${escapeHtml(t)}</span>`).join('')}</div>` : ''}
            </div>
          `;
        }).join('')
      : '<p class="text-[#6E665F]">ยังไม่มีรายการบันทึกในเดือนนี้</p>';
    document.getElementById('detail-modal').classList.remove('hidden');
  }

  function renderPlannerMoodSelector() {
    const container = document.getElementById('planner-mood-selector');
    if (!container) return;
    container.innerHTML = MOOD_CATEGORIES.map(m => {
      const active = m.id === appState.currentPlannerMoodId;
      return `
        <button type="button" onclick="DQApp.selectPlannerMood('${m.id}')"
          class="px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
            active
              ? 'bg-[#7D5BA6] text-white border-[#7D5BA6] shadow-xs'
              : 'bg-[#FAF8F5] hover:bg-[#EFE9E0] text-[#2E2B29] border-[#E2D9CE]'
          }">
          ${m.emoji} ${escapeHtml(m.label)}
        </button>
      `;
    }).join('');
  }

  function selectPlannerMood(moodId) {
    appState.currentPlannerMoodId = moodId;
    renderPlannerMoodSelector();
    updateActiveDateBadge();
    drawHealingCardForActiveMood(false);
  }

  function updateActiveDateBadge() {
    const labelEl = document.getElementById('planner-active-date-label');
    const badgeEl = document.getElementById('planner-active-mood-badge');
    const m = getMoodById(appState.currentPlannerMoodId);
    if (labelEl) labelEl.textContent = `วันที่ ${appState.selectedDate}`;
    if (badgeEl) {
      badgeEl.className = `text-xs font-bold px-3 py-1 rounded-full ${m.badgeClass}`;
      badgeEl.textContent = `${m.emoji} ${m.label}`;
    }
  }

  function loadEntryIntoPlanner(dateStr) {
    const entry = appState.plannerData.entriesByDate[dateStr];
    appState.currentPlannerMoodId = entry ? entry.moodId : 'fresh_start';

    const tagsInput = document.getElementById('planner-tags-input');
    const noteInput = document.getElementById('planner-note-textarea');
    if (tagsInput) tagsInput.value = entry && entry.tags ? entry.tags.join(', ') : '';
    if (noteInput) noteInput.value = entry ? entry.note : '';

    const attachedBox = document.getElementById('planner-attached-card-box');
    const attachedText = document.getElementById('planner-attached-card-text');
    if (attachedBox && attachedText) {
      if (entry && entry.attachedCardText) {
        attachedBox.classList.remove('hidden');
        attachedText.textContent = entry.attachedCardText;
      } else {
        attachedBox.classList.add('hidden');
        attachedText.textContent = '';
      }
    }

    appState.sketchHistory = [];
    renderPlannerMoodSelector();
    updateActiveDateBadge();
    drawHealingCardForActiveMood(false);
    restoreSketchForDate(dateStr);
  }

  function saveDailyEntryAndDrawCard() {
    const tagsRaw = document.getElementById('planner-tags-input').value || '';
    const tags = tagsRaw.split(',').map(t => t.trim()).filter(Boolean);
    const note = document.getElementById('planner-note-textarea').value.trim();

    const prevEntry = appState.plannerData.entriesByDate[appState.selectedDate] || {};
    appState.plannerData.entriesByDate[appState.selectedDate] = {
      moodId: appState.currentPlannerMoodId,
      tags,
      note,
      attachedCardText: prevEntry.attachedCardText || ''
    };

    saveCurrentSketchToDate(appState.selectedDate);
    persistPlannerData();
    drawHealingCardForActiveMood(true);
    renderCalendarAndSummary();
    showToast(`บันทึกหน้าวันที่ ${appState.selectedDate} เรียบร้อยแล้ว`);
  }

  function exportPlannerToPdf() {
    const includeCard = document.getElementById('opt-include-card-pdf').checked;
    const includeTags = document.getElementById('opt-include-tags-pdf').checked;
    const attachedBox = document.getElementById('planner-attached-card-box');
    const bodyText = document.getElementById('healing-card-body')?.textContent || '';

    if (includeCard && bodyText) {
      attachedBox.classList.remove('hidden');
      document.getElementById('planner-attached-card-text').textContent = bodyText;
    } else if (!includeCard) {
      attachedBox.classList.add('hidden');
    }

    const printTagsEl = document.getElementById('pdf-print-tags');
    if (printTagsEl) {
      const tagsRaw = document.getElementById('planner-tags-input').value || '';
      const tags = tagsRaw.split(',').map(t => t.trim()).filter(Boolean);
      if (includeTags && tags.length) {
        printTagsEl.innerHTML = tags.map(t => `<span class="text-xs px-2.5 py-0.5 rounded-full bg-[#FAF8F5] border border-[#E2D9CE] text-[#5C554F]">#${escapeHtml(t)}</span>`).join('');
      } else {
        printTagsEl.innerHTML = '';
      }
    }

    showToast('กำลังเปิดหน้าพิมพ์ / บันทึกเป็นไฟล์ PDF...');
    setTimeout(() => window.print(), 250);
  }

  function drawHealingCardForActiveMood(forceRandom) {
    const cards = appState.siteData.healingCards;
    const pool = cards.filter(c => c.active && c.moodId === appState.currentPlannerMoodId);
    const fallbackPool = cards.filter(c => c.active);
    const candidates = pool.length > 0 ? pool : fallbackPool;

    const moodObj = getMoodById(appState.currentPlannerMoodId);
    const badgeEl = document.getElementById('healing-card-mood-badge');
    if (badgeEl) badgeEl.textContent = `${moodObj.emoji} ${moodObj.label}`;

    if (!candidates.length) {
      document.getElementById('healing-card-greeting').textContent = 'ยังไม่ได้เปิดใช้งานการ์ดในหมวดนี้';
      document.getElementById('healing-card-body').textContent = 'แอดมินสามารถเพิ่มการ์ดข้อความฮีลใจได้ในระบบหลังบ้าน';
      document.getElementById('healing-card-nudge').textContent = '';
      return;
    }

    const lastId = appState.lastCardIdByMood[appState.currentPlannerMoodId];
    let filtered = candidates;
    if (forceRandom && candidates.length > 1 && lastId) {
      filtered = candidates.filter(c => c.id !== lastId);
    }
    const picked = filtered[Math.floor(Math.random() * filtered.length)];
    appState.lastCardIdByMood[appState.currentPlannerMoodId] = picked.id;

    document.getElementById('healing-card-greeting').textContent = picked.greeting;
    document.getElementById('healing-card-body').textContent = picked.body;
    document.getElementById('healing-card-nudge').textContent = picked.nudge ? `💡 ${picked.nudge}` : '';
  }

  function attachCurrentCardToEntry() {
    const greeting = document.getElementById('healing-card-greeting').textContent;
    const body = document.getElementById('healing-card-body').textContent;
    const fullCardText = `${greeting} — ${body}`;

    const prev = appState.plannerData.entriesByDate[appState.selectedDate] || {
      moodId: appState.currentPlannerMoodId,
      tags: [],
      note: ''
    };
    prev.moodId = appState.currentPlannerMoodId;
    prev.attachedCardText = fullCardText;
    appState.plannerData.entriesByDate[appState.selectedDate] = prev;
    persistPlannerData();

    document.getElementById('planner-attached-card-box').classList.remove('hidden');
    document.getElementById('planner-attached-card-text').textContent = fullCardText;
    renderCalendarAndSummary();
    showToast('แนบการ์ดข้อความฮีลใจลงในหน้าบันทึกเรียบร้อยแล้ว');
  }

  function openMatchingWebContentFromCard() {
    appState.selectedGlobalMood = appState.currentPlannerMoodId;
    appState.selectedSongMood = appState.currentPlannerMoodId;
    switchMainView('home');
  }

  // ========================================================================
  // Sketch Canvas (Colors, Pen Size, Eraser, Undo)
  // ========================================================================
  let isDrawing = false;

  function initSketchCanvas() {
    const canvas = document.getElementById('sketch-canvas');
    if (!canvas) return;
    const parentWidth = canvas.parentElement ? canvas.parentElement.clientWidth : 520;
    const targetW = Math.max(parentWidth, 260);
    const targetH = 160;

    const existingDataUrl = appState.plannerData.sketchesByDate[appState.selectedDate] || '';
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (existingDataUrl) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = existingDataUrl;
    }

    function getPos(evt) {
      const rect = canvas.getBoundingClientRect();
      const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
      const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
      return {
        x: ((clientX - rect.left) / rect.width) * canvas.width,
        y: ((clientY - rect.top) / rect.height) * canvas.height
      };
    }

    canvas.onpointerdown = (e) => {
      appState.sketchHistory.push(canvas.toDataURL('image/png'));
      if (appState.sketchHistory.length > 15) appState.sketchHistory.shift();
      isDrawing = true;
      const pos = getPos(e);
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
    };

    canvas.onpointermove = (e) => {
      if (!isDrawing) return;
      const pos = getPos(e);
      ctx.strokeStyle = appState.isEraser ? '#FFFDF9' : appState.penColor;
      ctx.lineWidth = appState.isEraser ? 14 : appState.penWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
    };

    const stopDraw = () => {
      if (!isDrawing) return;
      isDrawing = false;
      ctx.closePath();
      saveCurrentSketchToDate(appState.selectedDate);
      persistPlannerData();
    };

    canvas.onpointerup = stopDraw;
    canvas.onpointerleave = stopDraw;
  }

  function setPenColor(hex, btnEl) {
    appState.penColor = hex;
    appState.isEraser = false;
    document.querySelectorAll('.pen-swatch').forEach(el => el.classList.remove('active-pen'));
    if (btnEl) btnEl.classList.add('active-pen');
    const eraserBtn = document.getElementById('sketch-eraser-btn');
    if (eraserBtn) eraserBtn.classList.remove('bg-[#7D5BA6]', 'text-white');
  }

  function setPenWidth(size) {
    appState.penWidth = Number(size) || 2.5;
  }

  function toggleEraser() {
    appState.isEraser = !appState.isEraser;
    const eraserBtn = document.getElementById('sketch-eraser-btn');
    if (eraserBtn) {
      eraserBtn.classList.toggle('bg-[#7D5BA6]', appState.isEraser);
      eraserBtn.classList.toggle('text-white', appState.isEraser);
    }
  }

  function undoSketch() {
    const canvas = document.getElementById('sketch-canvas');
    if (!canvas || !appState.sketchHistory.length) {
      showToast('ไม่มีขั้นตอนก่อนหน้าให้ย้อนกลับ');
      return;
    }
    const prevUrl = appState.sketchHistory.pop();
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#FFFDF9';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      saveCurrentSketchToDate(appState.selectedDate);
      persistPlannerData();
    };
    img.src = prevUrl;
  }

  function clearSketchCanvas() {
    const canvas = document.getElementById('sketch-canvas');
    if (!canvas) return;
    appState.sketchHistory.push(canvas.toDataURL('image/png'));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    delete appState.plannerData.sketchesByDate[appState.selectedDate];
    persistPlannerData();
    renderCalendarAndSummary();
    showToast('ล้างลายมือบนหน้ากระดาษแล้ว');
  }

  function saveCurrentSketchToDate(dateStr) {
    const canvas = document.getElementById('sketch-canvas');
    if (!canvas) return;
    appState.plannerData.sketchesByDate[dateStr] = canvas.toDataURL('image/png');
  }

  function restoreSketchForDate(dateStr) {
    const canvas = document.getElementById('sketch-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const dataUrl = appState.plannerData.sketchesByDate[dateStr];
    if (dataUrl) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = dataUrl;
    }
  }

  // ========================================================================
  // Horoscope, 7-Mood Check-in & Membership Plans
  // ========================================================================
  function renderDailyHoroscope() {
    const box = document.getElementById('horoscope-result-box');
    const bDateEl = document.getElementById('horoscope-birthdate');
    const bTimeEl = document.getElementById('horoscope-birthtime');
    if (!box || !bDateEl || !bTimeEl) return;

    const bDate = bDateEl.value;
    const bTime = bTimeEl.value;

    appState.plannerData.horoscopeBirthDate = bDate;
    appState.plannerData.horoscopeBirthTime = bTime;
    persistPlannerData();

    let seed = appState.selectedDate.split('-').reduce((acc, n) => acc + Number(n), 0);
    if (bDate) seed += bDate.split('-').reduce((acc, n) => acc + Number(n), 0);
    if (bTime) {
      const parts = bTime.split(':');
      seed += Number(parts[0] || 0) * 3 + Number(parts[1] || 0);
    }

    const advices = [
      'วันนี้จังหวะเหมาะกับการทำสิ่งที่ค้างไว้ทีละน้อย ไม่ต้องเร่งจนลืมหายใจ',
      'คำพูดอ่อนโยนกับตัวเองในวันนี้จะช่วยเปิดทางให้เรื่องดี ๆ ไหลเข้ามาได้ง่ายขึ้น',
      'หากมีเรื่องให้ตัดสินใจ ลองให้เวลาตัวเองทบทวนก่อนรับปากอะไรเพิ่ม',
      'พลังงานวันนี้เน้นความเรียบง่ายและเป็นธรรมชาติ ทำเท่าที่พอดีกับแรงใจ',
      'มีโอกาสได้รับข่าวดีหรือแรงบันดาลใจเล็ก ๆ จากสิ่งที่คุณตั้งใจทำมานาน'
    ];
    const text = advices[seed % advices.length];
    const timeNote = bTime
      ? `คำแนะนำเพิ่มเติมช่วงเวลาเกิด (${escapeHtml(bTime)} น.): เหมาะกับการทบทวนเป้าหมายระยะสั้นในช่วงบ่ายถึงเย็น`
      : 'ไม่ได้ระบุเวลาเกิด: ใช้ภาพรวมรายวันแบบอ่อนโยนแนะแนวได้ตามปกติ (กรอกเวลาเกิดเพิ่มได้ถ้าต้องการ)';

    box.innerHTML = `
      <p class="font-bold text-[#7A4E0B]">${escapeHtml(text)}</p>
      <p class="text-[11px] text-[#6E665F]">${timeNote}</p>
    `;
  }

  function renderCheckInSection() {
    const btnWrap = document.getElementById('checkin-mood-buttons');
    const resBox = document.getElementById('checkin-result-box');
    if (!btnWrap || !resBox) return;

    btnWrap.innerHTML = MOOD_CATEGORIES.map(m => `
      <button type="button" onclick="DQApp.applyCheckInMood('${m.id}')"
        class="text-left px-3 py-2 rounded-xl bg-[#FAF8F5] hover:bg-[#F3ECFF] border border-[#E2D9CE] text-xs font-semibold text-[#2E2B29] transition">
        ${m.emoji} ${escapeHtml(m.label)}
      </button>
    `).join('');

    resBox.innerHTML = `<span class="text-[#6E665F]">ยังไม่ได้เลือกอารมณ์เช็กใจในตอนนี้ — แตะเลือกด้านบนได้เลยครับ</span>`;
  }

  function applyCheckInMood(moodId) {
    const m = getMoodById(moodId);
    appState.currentPlannerMoodId = moodId;
    renderPlannerMoodSelector();
    updateActiveDateBadge();
    drawHealingCardForActiveMood(true);

    document.getElementById('checkin-result-box').innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span class="font-bold text-[#6A43A8]">เช็กใจแล้ว: ${m.emoji} ${escapeHtml(m.label)}</span>
          <p class="text-[11px] text-[#5C554F] mt-0.5">อัปเดตหมวดของสมุดบันทึกและการ์ดฮีลใจให้ตรงกับอารมณ์นี้แล้ว</p>
        </div>
        <button type="button" onclick="DQApp.setGlobalWebMood('${m.id}'); DQApp.switchMainView('home');"
          class="px-3 py-1.5 rounded-xl bg-[#2E2B29] text-white text-[11px] font-bold shrink-0">
          ดูเพลง/ผลงานหมวดนี้ →
        </button>
      </div>
    `;
  }

  function selectPlan(planName) {
    appState.plannerData.selectedPlan = planName;
    persistPlannerData();
    renderSelectedPlanLabel();
    showToast(`เลือกแพ็กเกจ ${planName} แล้วครับ`);
  }

  function renderSelectedPlanLabel() {
    const el = document.getElementById('current-plan-label');
    if (!el) return;
    const labels = {
      Free: 'Free (ฟรี)',
      Plus: 'Plus (89 บาท/เดือน • ทดลองฟรี 1 เดือน)',
      Pro: 'Pro (149 บาท/เดือน • ทดลองฟรี 1 เดือน)',
      Annual: 'รายปี (499 บาท/ปี • ทดลองฟรี 1 เดือน)'
    };
    el.textContent = labels[appState.plannerData.selectedPlan] || appState.plannerData.selectedPlan;
  }

  // ========================================================================
  // Initialization
  // ========================================================================
  function renderAllPublic() {
    syncSiteBrandingAndContact();
    renderSelectedPlanLabel();

    const bDateEl = document.getElementById('horoscope-birthdate');
    const bTimeEl = document.getElementById('horoscope-birthtime');
    if (bDateEl) bDateEl.value = appState.plannerData.horoscopeBirthDate || '';
    if (bTimeEl) bTimeEl.value = appState.plannerData.horoscopeBirthTime || '';

    renderCalendarAndSummary();
    loadEntryIntoPlanner(appState.selectedDate);
    renderDailyHoroscope();
    renderCheckInSection();
    renderWebView();
    updateAdminNavBadge();
  }

  function reloadFromStorage() {
    appState.siteData = loadSiteData();
    appState.plannerData = loadPlannerData();
    renderAllPublic();
  }

  function handleHashChange() {
    const hash = (window.location.hash || '#home').replace('#', '');
    if (['home', 'planner', 'admin'].includes(hash)) {
      switchMainView(hash, true);
    } else {
      switchMainView('home', true);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    renderAllPublic();
    handleHashChange();
    // Initial cloud sync + automatic live refresh every 15s while tab is visible
    syncFromCloud(true);
    setInterval(() => {
      if (!document.hidden) {
        syncFromCloud(false);
      }
    }, 15000);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      syncFromCloud(false);
    }
  });

  window.addEventListener('hashchange', handleHashChange);

  window.addEventListener('resize', () => {
    if (appState.activeView === 'planner') {
      initSketchCanvas();
    }
  });

  // Sync changes if user has multiple tabs open
  window.addEventListener('storage', () => {
    reloadFromStorage();
    if (appState.activeView === 'admin' && window.DQAdmin) {
      window.DQAdmin.refreshAdminUI();
    }
  });

  // Close modal on Escape key or backdrop click
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDetailModal();
  });

  window.DQApp = {
    state: appState,
    getMoodById,
    showToast,
    persistSiteData,
    persistPlannerData,
    normalizeLineOaUrl,
    switchMainView,
    updateAdminNavBadge,
    playGentleChime,
    handleWebSearch,
    setGlobalWebMood,
    setWebSongMood,
    setWebStoryFormat,
    openEbookPreviewModal,
    openPromptDetailModal,
    copyPromptById,
    unlockPromptDemo,
    closeDetailModal,
    changeCalendarMonth,
    jumpToToday,
    selectCalendarDate,
    openMonthlySummaryModal,
    selectPlannerMood,
    saveDailyEntryAndDrawCard,
    exportPlannerToPdf,
    drawHealingCardForActiveMood,
    attachCurrentCardToEntry,
    openMatchingWebContentFromCard,
    setPenColor,
    setPenWidth,
    toggleEraser,
    undoSketch,
    clearSketchCanvas,
    renderDailyHoroscope,
    applyCheckInMood,
    selectPlan,
    renderWebView,
    renderAllPublic,
    reloadFromStorage
  };
})(window);
