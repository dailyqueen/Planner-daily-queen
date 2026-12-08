/* ==========================================================================
   DAILY QUEEN & Feel Planner — Admin Backend Controller
   - Protected by Passcode Login Gate (Default: 1234)
   - Overview Dashboard KPIs
   - Full CRUD + Publish Toggle + Image Compression for all content
   - Site Branding, Social Links, LINE OA Sync
   - Change Passcode, Export/Import JSON Backup, Reset Data
   ========================================================================== */

(function (window) {
  'use strict';

  const {
    MOOD_CATEGORIES,
    escapeHtml,
    sanitizeUrl,
    createSampleSvgDataUrl,
    compressImageFile,
    getAdminAuthRecord,
    isAdminAuthenticated,
    verifyAdminPasscodeAsync,
    changeAdminPasscodeAsync,
    fetchAdminCloudStatus,
    logoutAdmin,
    exportFullBackup,
    importFullBackup,
    resetAllToDefault
  } = window.DQStore;

  const adminState = {
    activeSubTab: 'overview',
    editingIds: {
      song: null,
      ebook: null,
      story: null,
      prompt: null,
      card: null
    },
    uploadedImages: {
      ebook: '',
      story: '',
      prompt: ''
    },
    moodInputsInitialized: false
  };

  function getSiteData() {
    return window.DQApp.state.siteData;
  }

  // ========================================================================
  // Admin Auth Gate (Login / Logout / Change Passcode)
  // ========================================================================
  function openAdminView() {
    const loginGate = document.getElementById('admin-login-gate');
    const dashboard = document.getElementById('admin-dashboard-shell');
    if (!loginGate || !dashboard) return;

    if (isAdminAuthenticated()) {
      loginGate.classList.add('hidden');
      dashboard.classList.remove('hidden');
      if (!adminState.moodInputsInitialized) {
        initDashboardMoodInputs();
        adminState.moodInputsInitialized = true;
      }
      renderDefaultPasscodeWarning();
      refreshAdminUI();
    } else {
      loginGate.classList.remove('hidden');
      dashboard.classList.add('hidden');
      const input = document.getElementById('admin-passcode-input');
      const errBox = document.getElementById('admin-login-error');
      if (errBox) errBox.classList.add('hidden');
      if (input) {
        input.value = '';
        setTimeout(() => input.focus(), 80);
      }
    }
    window.DQApp.updateAdminNavBadge();
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    const input = document.getElementById('admin-passcode-input');
    const errBox = document.getElementById('admin-login-error');
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'กำลังตรวจสอบรหัสผ่าน...';
    }

    const result = await verifyAdminPasscodeAsync(input ? input.value : '');

    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'ปลดล็อกเข้าสู่ระบบหลังบ้าน';
    }

    if (result.ok) {
      if (errBox) errBox.classList.add('hidden');
      window.DQApp.showToast(
        result.cloud
          ? 'เข้าสู่ระบบหลังบ้านออนไลน์เรียบร้อยแล้ว 🔓 (ซิงก์อัตโนมัติ)'
          : 'เข้าสู่ระบบหลังบ้านแอดมินเรียบร้อยแล้ว 🔓'
      );
      openAdminView();
    } else {
      if (errBox) {
        errBox.textContent = result.error;
        errBox.classList.remove('hidden');
      }
      if (input) {
        input.value = '';
        input.focus();
      }
    }
  }

  function toggleLoginPasscodeVisibility() {
    const input = document.getElementById('admin-passcode-input');
    const btn = document.getElementById('toggle-passcode-btn');
    if (!input || !btn) return;
    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';
    btn.textContent = isPassword ? 'ซ่อน' : 'แสดง';
  }

  function handleAdminLogout() {
    logoutAdmin();
    window.DQApp.showToast('ออกจากระบบแอดมินแล้ว');
    openAdminView();
  }

  function renderDefaultPasscodeWarning() {
    const banner = document.getElementById('admin-default-pass-warning');
    if (!banner) return;
    const rec = getAdminAuthRecord();
    banner.classList.toggle('hidden', !rec.isDefaultPasscode);
    fetchAdminCloudStatus().then(status => {
      banner.classList.toggle('hidden', !status.isDefaultPasscode);
    });
  }

  async function handleChangePasscode(e) {
    e.preventDefault();
    const cur = document.getElementById('sec-current-pass').value;
    const next = document.getElementById('sec-new-pass').value;
    const confirm = document.getElementById('sec-confirm-pass').value;

    if (next !== confirm) {
      window.DQApp.showToast('รหัสผ่านใหม่และการยืนยันรหัสผ่านไม่ตรงกัน', true);
      return;
    }
    const res = await changeAdminPasscodeAsync(cur, next);
    if (!res.ok) {
      window.DQApp.showToast(res.error, true);
      return;
    }
    document.getElementById('sec-current-pass').value = '';
    document.getElementById('sec-new-pass').value = '';
    document.getElementById('sec-confirm-pass').value = '';
    renderDefaultPasscodeWarning();
    window.DQApp.showToast(
      res.cloud
        ? 'เปลี่ยนรหัสผ่านแอดมินบนคลาวด์เรียบร้อยแล้ว 🔐'
        : 'เปลี่ยนรหัสผ่านแอดมินใหม่เรียบร้อยแล้ว 🔐'
    );
  }

  // ========================================================================
  // Admin Sub-Tab Navigation
  // ========================================================================
  function switchAdminSubTab(sub) {
    adminState.activeSubTab = sub;
    const tabs = ['overview', 'song', 'ebook', 'story', 'prompt', 'card', 'contact', 'security'];
    tabs.forEach(s => {
      const panel = document.getElementById(`admin-panel-${s}`);
      if (panel) panel.classList.toggle('hidden', s !== sub);
      const btn = document.getElementById(`admin-sub-${s}`);
      if (!btn) return;
      if (s === sub) {
        btn.className = 'py-2 px-2.5 rounded-xl bg-white text-[#2E2B29] font-bold shadow-xs transition';
      } else {
        btn.className = 'py-2 px-2.5 rounded-xl text-[#6E665F] hover:text-[#2E2B29] transition';
      }
    });

    if (sub === 'contact') populateContactForm();
    if (sub === 'overview') renderAdminOverview();
    renderAllAdminLists();
  }

  function refreshAdminUI() {
    renderAdminOverview();
    populateContactForm();
    renderAllAdminLists();
  }

  function renderAdminOverview() {
    const data = getSiteData();
    const setStat = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    const pubSongs = data.songs.filter(x => x.published).length;
    const pubEbooks = data.ebooks.filter(x => x.published).length;
    const pubStories = data.stories.filter(x => x.published).length;
    const pubPrompts = data.prompts.filter(x => x.published).length;
    const activeCards = data.healingCards.filter(x => x.active).length;

    setStat('stat-songs', `${pubSongs} / ${data.songs.length}`);
    setStat('stat-ebooks', `${pubEbooks} / ${data.ebooks.length}`);
    setStat('stat-stories', `${pubStories} / ${data.stories.length}`);
    setStat('stat-prompts', `${pubPrompts} / ${data.prompts.length}`);
    setStat('stat-cards', `${activeCards} / ${data.healingCards.length}`);
  }

  // ========================================================================
  // Mood Checkboxes & Price / Image Helpers
  // ========================================================================
  function initDashboardMoodInputs() {
    ['song', 'ebook', 'story', 'prompt'].forEach(prefix => {
      const container = document.getElementById(`${prefix}-mood-checkboxes`);
      if (!container) return;
      container.innerHTML = MOOD_CATEGORIES.map(m => `
        <label class="flex items-center gap-2 p-2 rounded-xl bg-[#FAF8F5] border border-[#E2D9CE] text-xs cursor-pointer hover:bg-[#F3ECFF]/50">
          <input type="checkbox" name="${prefix}-mood" value="${m.id}" class="rounded text-[#7D5BA6]" />
          <span>${m.emoji} ${escapeHtml(m.label)}</span>
        </label>
      `).join('');
    });

    const cardMoodSel = document.getElementById('card-mood-select');
    if (cardMoodSel) {
      cardMoodSel.innerHTML = MOOD_CATEGORIES.map(m => `
        <option value="${m.id}">${m.emoji} ${escapeHtml(m.label)}</option>
      `).join('');
    }
  }

  function getCheckedMoods(prefix) {
    const checked = Array.from(document.querySelectorAll(`input[name="${prefix}-mood"]:checked`)).map(el => el.value);
    return checked.length > 0 ? checked : ['calm'];
  }

  function setCheckedMoods(prefix, moodIds) {
    const set = new Set(moodIds || []);
    document.querySelectorAll(`input[name="${prefix}-mood"]`).forEach(el => {
      el.checked = set.has(el.value);
    });
  }

  function togglePriceInput(prefix) {
    const selectEl = document.getElementById(`${prefix}-access-type`);
    const priceEl = document.getElementById(`${prefix}-price`);
    if (!selectEl || !priceEl) return;
    const isPaid = selectEl.value === 'paid';
    priceEl.disabled = !isPaid;
    if (!isPaid) {
      priceEl.value = '';
      priceEl.className = 'w-full rounded-2xl border border-[#E2D9CE] bg-[#F2EFEA] px-3.5 py-2 text-xs';
    } else {
      priceEl.className = 'w-full rounded-2xl border border-[#7D5BA6] bg-white px-3.5 py-2 text-xs';
    }
  }

  function handleImageFileUpload(event, key) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    compressImageFile(file, 800, 0.8)
      .then(compressedDataUrl => {
        adminState.uploadedImages[key] = compressedDataUrl;
        showImagePreview(key, compressedDataUrl);
        window.DQApp.showToast('อัปโหลดและปรับขนาดรูปภาพเรียบร้อยแล้ว');
      })
      .catch(err => {
        window.DQApp.showToast(err.message || 'ไม่สามารถอ่านไฟล์รูปภาพได้', true);
      });
  }

  function applyQuickSampleImage(key) {
    const palettes = {
      ebook: ['#F3ECFF', '#FFEAD9', 'ตัวอย่างหน้าอีบุ๊ก', 'ข้อความ & ภาพประกอบหน้าตัวอย่าง'],
      story: ['#E7F5EE', '#FFF0E5', 'ตัวอย่างปกผลงาน', 'หนังสั้น • นิทาน • การ์ตูน • อนิเมะ'],
      prompt: ['#F2ECFF', '#E6F7F1', 'ตัวอย่างผลงาน AI Prompt', 'ภาพตัวอย่างประกอบคำสั่งพร้อมท์']
    };
    const p = palettes[key] || palettes.prompt;
    const dataUrl = createSampleSvgDataUrl(p[2], p[3], p[0], p[1]);
    adminState.uploadedImages[key] = dataUrl;
    showImagePreview(key, dataUrl);
    window.DQApp.showToast('เลือกรูปตัวอย่างด่วนเรียบร้อยแล้ว');
  }

  function showImagePreview(key, src) {
    const wrap = document.getElementById(`${key}-img-preview-wrap`);
    const img = document.getElementById(`${key}-img-preview`);
    if (!wrap || !img) return;
    if (src) {
      img.src = src;
      wrap.classList.remove('hidden');
    } else {
      img.src = '';
      wrap.classList.add('hidden');
    }
  }

  // ========================================================================
  // Generic Delete & Publish Toggle
  // ========================================================================
  function deleteItemById(collectionKey, id, label) {
    if (!window.confirm(`ยืนยันการลบ${label}รายการนี้ใช่หรือไม่?`)) return;
    const data = getSiteData();
    data[collectionKey] = data[collectionKey].filter(x => x.id !== id);
    window.DQApp.persistSiteData();
    renderAdminOverview();
    renderAllAdminLists();
    window.DQApp.renderWebView();
    if (collectionKey === 'healingCards') window.DQApp.drawHealingCardForActiveMood(false);
    window.DQApp.showToast(`ลบ${label}เรียบร้อยแล้ว`);
  }

  function togglePublishById(collectionKey, id) {
    const data = getSiteData();
    data[collectionKey] = data[collectionKey].map(x => {
      if (x.id !== id) return x;
      if (collectionKey === 'healingCards') return { ...x, active: !x.active };
      return { ...x, published: !x.published };
    });
    window.DQApp.persistSiteData();
    renderAdminOverview();
    renderAllAdminLists();
    window.DQApp.renderWebView();
    if (collectionKey === 'healingCards') window.DQApp.drawHealingCardForActiveMood(false);
    window.DQApp.showToast('อัปเดตสถานะเรียบร้อยแล้ว');
  }

  // ========================================================================
  // 1. Songs CRUD
  // ========================================================================
  function handleSaveSong(e) {
    e.preventDefault();
    const data = getSiteData();
    const title = document.getElementById('song-title').value.trim();
    const artist = document.getElementById('song-artist').value.trim() || 'DAILY QUEEN';
    const spotify = document.getElementById('song-spotify').value.trim();
    const ytmusic = document.getElementById('song-ytmusic').value.trim();
    const youtube = document.getElementById('song-youtube').value.trim();
    const moods = getCheckedMoods('song');
    const published = document.getElementById('song-published').checked;

    if (adminState.editingIds.song) {
      data.songs = data.songs.map(s =>
        s.id === adminState.editingIds.song ? { ...s, title, artist, spotify, ytmusic, youtube, moods, published } : s
      );
      window.DQApp.showToast('อัปเดตข้อมูลเพลงเรียบร้อยแล้ว');
    } else {
      data.songs.unshift({ id: `s-${Date.now()}`, title, artist, spotify, ytmusic, youtube, moods, published });
      window.DQApp.showToast('เพิ่มเพลงใหม่และเผยแพร่บนเว็บไซต์แล้ว');
    }

    window.DQApp.persistSiteData();
    cancelEditSong();
    renderAdminOverview();
    renderAllAdminLists();
    window.DQApp.renderWebView();
  }

  function editSongItem(id) {
    const s = getSiteData().songs.find(x => x.id === id);
    if (!s) return;
    adminState.editingIds.song = id;
    document.getElementById('song-form-title').textContent = '✏️ แก้ไขข้อมูลเพลง';
    document.getElementById('song-cancel-edit-btn').classList.remove('hidden');
    document.getElementById('song-title').value = s.title;
    document.getElementById('song-artist').value = s.artist || '';
    document.getElementById('song-spotify').value = s.spotify || '';
    document.getElementById('song-ytmusic').value = s.ytmusic || '';
    document.getElementById('song-youtube').value = s.youtube || '';
    document.getElementById('song-published').checked = Boolean(s.published);
    setCheckedMoods('song', s.moods);
    document.getElementById('song-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function cancelEditSong() {
    adminState.editingIds.song = null;
    document.getElementById('song-form-title').textContent = '+ เพิ่มเพลงใหม่';
    document.getElementById('song-cancel-edit-btn').classList.add('hidden');
    ['song-title', 'song-artist', 'song-spotify', 'song-ytmusic', 'song-youtube'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('song-published').checked = true;
    setCheckedMoods('song', []);
  }

  // ========================================================================
  // 2. E-books CRUD
  // ========================================================================
  function handleSaveEbook(e) {
    e.preventDefault();
    const data = getSiteData();
    const title = document.getElementById('ebook-title').value.trim();
    const accessType = document.getElementById('ebook-access-type').value;
    const price = accessType === 'paid' ? Math.max(0, Number(document.getElementById('ebook-price').value || 0)) : 0;
    const mebUrl = document.getElementById('ebook-meb-url').value.trim();
    const samplePages = [
      document.getElementById('ebook-sample-1').value.trim(),
      document.getElementById('ebook-sample-2').value.trim(),
      document.getElementById('ebook-sample-3').value.trim()
    ].filter(Boolean);
    const previewImage = adminState.uploadedImages.ebook || createSampleSvgDataUrl(title, 'ตัวอย่างหน้าอีบุ๊ก', '#F3ECFF', '#FFEAD9');
    const moods = getCheckedMoods('ebook');
    const published = document.getElementById('ebook-published').checked;

    if (adminState.editingIds.ebook) {
      data.ebooks = data.ebooks.map(eb =>
        eb.id === adminState.editingIds.ebook
          ? { ...eb, title, accessType, price, mebUrl, samplePages, previewImage, moods, published }
          : eb
      );
      window.DQApp.showToast('อัปเดตข้อมูลอีบุ๊กเรียบร้อยแล้ว');
    } else {
      data.ebooks.unshift({ id: `eb-${Date.now()}`, title, accessType, price, mebUrl, samplePages, previewImage, moods, published });
      window.DQApp.showToast('เพิ่มอีบุ๊กใหม่เรียบร้อยแล้ว');
    }

    window.DQApp.persistSiteData();
    cancelEditEbook();
    renderAdminOverview();
    renderAllAdminLists();
    window.DQApp.renderWebView();
  }

  function editEbookItem(id) {
    const eb = getSiteData().ebooks.find(x => x.id === id);
    if (!eb) return;
    adminState.editingIds.ebook = id;
    document.getElementById('ebook-form-title').textContent = '✏️ แก้ไขข้อมูลอีบุ๊ก';
    document.getElementById('ebook-cancel-edit-btn').classList.remove('hidden');
    document.getElementById('ebook-title').value = eb.title;
    document.getElementById('ebook-access-type').value = eb.accessType || 'free';
    togglePriceInput('ebook');
    document.getElementById('ebook-price').value = eb.price || '';
    document.getElementById('ebook-meb-url').value = eb.mebUrl || '';
    document.getElementById('ebook-sample-1').value = (eb.samplePages && eb.samplePages[0]) || '';
    document.getElementById('ebook-sample-2').value = (eb.samplePages && eb.samplePages[1]) || '';
    document.getElementById('ebook-sample-3').value = (eb.samplePages && eb.samplePages[2]) || '';
    adminState.uploadedImages.ebook = eb.previewImage || '';
    showImagePreview('ebook', eb.previewImage || '');
    document.getElementById('ebook-published').checked = Boolean(eb.published);
    setCheckedMoods('ebook', eb.moods);
    document.getElementById('ebook-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function cancelEditEbook() {
    adminState.editingIds.ebook = null;
    document.getElementById('ebook-form-title').textContent = '+ เพิ่มอีบุ๊กใหม่';
    document.getElementById('ebook-cancel-edit-btn').classList.add('hidden');
    ['ebook-title', 'ebook-price', 'ebook-meb-url', 'ebook-sample-1', 'ebook-sample-2', 'ebook-sample-3', 'ebook-img-file'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('ebook-access-type').value = 'free';
    togglePriceInput('ebook');
    adminState.uploadedImages.ebook = '';
    showImagePreview('ebook', '');
    document.getElementById('ebook-published').checked = true;
    setCheckedMoods('ebook', []);
  }

  // ========================================================================
  // 3. Stories (Short films / Tales / Cartoons / Anime) CRUD
  // ========================================================================
  function handleSaveStory(e) {
    e.preventDefault();
    const data = getSiteData();
    const title = document.getElementById('story-title').value.trim();
    const format = document.getElementById('story-format').value;
    const platform = document.getElementById('story-platform').value;
    const url = document.getElementById('story-url').value.trim();
    const accessType = document.getElementById('story-access-type').value;
    const price = accessType === 'paid' ? Math.max(0, Number(document.getElementById('story-price').value || 0)) : 0;
    const synopsis = document.getElementById('story-synopsis').value.trim();
    const previewImage = adminState.uploadedImages.story || createSampleSvgDataUrl(title, `${format} • ${platform}`, '#E7F5EE', '#FFF0E5');
    const moods = getCheckedMoods('story');
    const published = document.getElementById('story-published').checked;

    if (adminState.editingIds.story) {
      data.stories = data.stories.map(st =>
        st.id === adminState.editingIds.story
          ? { ...st, title, format, platform, url, accessType, price, synopsis, previewImage, moods, published }
          : st
      );
      window.DQApp.showToast('อัปเดตข้อมูลผลงานเรียบร้อยแล้ว');
    } else {
      data.stories.unshift({ id: `st-${Date.now()}`, title, format, platform, url, accessType, price, synopsis, previewImage, moods, published });
      window.DQApp.showToast(`เพิ่ม${format}ใหม่เรียบร้อยแล้ว`);
    }

    window.DQApp.persistSiteData();
    cancelEditStory();
    renderAdminOverview();
    renderAllAdminLists();
    window.DQApp.renderWebView();
  }

  function editStoryItem(id) {
    const st = getSiteData().stories.find(x => x.id === id);
    if (!st) return;
    adminState.editingIds.story = id;
    document.getElementById('story-form-title').textContent = '✏️ แก้ไข หนังสั้น / นิทาน / การ์ตูน / อนิเมะ';
    document.getElementById('story-cancel-edit-btn').classList.remove('hidden');
    document.getElementById('story-title').value = st.title;
    document.getElementById('story-format').value = st.format;
    document.getElementById('story-platform').value = st.platform;
    document.getElementById('story-url').value = st.url;
    document.getElementById('story-access-type').value = st.accessType || 'free';
    togglePriceInput('story');
    document.getElementById('story-price').value = st.price || '';
    document.getElementById('story-synopsis').value = st.synopsis || '';
    adminState.uploadedImages.story = st.previewImage || '';
    showImagePreview('story', st.previewImage || '');
    document.getElementById('story-published').checked = Boolean(st.published);
    setCheckedMoods('story', st.moods);
    document.getElementById('story-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function cancelEditStory() {
    adminState.editingIds.story = null;
    document.getElementById('story-form-title').textContent = '+ เพิ่ม หนังสั้น / นิทาน / การ์ตูน / อนิเมะ';
    document.getElementById('story-cancel-edit-btn').classList.add('hidden');
    ['story-title', 'story-url', 'story-price', 'story-synopsis', 'story-img-file'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('story-access-type').value = 'free';
    togglePriceInput('story');
    adminState.uploadedImages.story = '';
    showImagePreview('story', '');
    document.getElementById('story-published').checked = true;
    setCheckedMoods('story', []);
  }

  // ========================================================================
  // 4. AI Prompts CRUD
  // ========================================================================
  function handleSavePrompt(e) {
    e.preventDefault();
    const data = getSiteData();
    const title = document.getElementById('prompt-title').value.trim();
    const accessType = document.getElementById('prompt-access-type').value;
    const price = accessType === 'paid' ? Math.max(0, Number(document.getElementById('prompt-price').value || 0)) : 0;
    const description = document.getElementById('prompt-desc').value.trim();
    const promptText = document.getElementById('prompt-text').value.trim();
    const previewImage = adminState.uploadedImages.prompt || createSampleSvgDataUrl(title, 'ตัวอย่างผลงาน AI Prompt', '#F2ECFF', '#E6F7F1');
    const moods = getCheckedMoods('prompt');
    const published = document.getElementById('prompt-published').checked;

    if (adminState.editingIds.prompt) {
      data.prompts = data.prompts.map(pr =>
        pr.id === adminState.editingIds.prompt
          ? { ...pr, title, accessType, price, description, promptText, previewImage, moods, published }
          : pr
      );
      window.DQApp.showToast('อัปเดตข้อมูล AI Prompt เรียบร้อยแล้ว');
    } else {
      data.prompts.unshift({ id: `pr-${Date.now()}`, title, accessType, price, description, promptText, previewImage, moods, published });
      window.DQApp.showToast('เพิ่ม AI Prompt ใหม่เรียบร้อยแล้ว');
    }

    window.DQApp.persistSiteData();
    cancelEditPrompt();
    renderAdminOverview();
    renderAllAdminLists();
    window.DQApp.renderWebView();
  }

  function editPromptItem(id) {
    const pr = getSiteData().prompts.find(x => x.id === id);
    if (!pr) return;
    adminState.editingIds.prompt = id;
    document.getElementById('prompt-form-title').textContent = '✏️ แก้ไขข้อมูล AI Prompt';
    document.getElementById('prompt-cancel-edit-btn').classList.remove('hidden');
    document.getElementById('prompt-title').value = pr.title;
    document.getElementById('prompt-access-type').value = pr.accessType || 'free';
    togglePriceInput('prompt');
    document.getElementById('prompt-price').value = pr.price || '';
    document.getElementById('prompt-desc').value = pr.description || '';
    document.getElementById('prompt-text').value = pr.promptText || '';
    adminState.uploadedImages.prompt = pr.previewImage || '';
    showImagePreview('prompt', pr.previewImage || '');
    document.getElementById('prompt-published').checked = Boolean(pr.published);
    setCheckedMoods('prompt', pr.moods);
    document.getElementById('prompt-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function cancelEditPrompt() {
    adminState.editingIds.prompt = null;
    document.getElementById('prompt-form-title').textContent = '+ เพิ่ม AI Prompt ใหม่';
    document.getElementById('prompt-cancel-edit-btn').classList.add('hidden');
    ['prompt-title', 'prompt-price', 'prompt-desc', 'prompt-text', 'prompt-img-file'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('prompt-access-type').value = 'free';
    togglePriceInput('prompt');
    adminState.uploadedImages.prompt = '';
    showImagePreview('prompt', '');
    document.getElementById('prompt-published').checked = true;
    setCheckedMoods('prompt', []);
  }

  // ========================================================================
  // 5. Healing Cards CRUD
  // ========================================================================
  function handleSaveHealingCard(e) {
    e.preventDefault();
    const data = getSiteData();
    const moodId = document.getElementById('card-mood-select').value;
    const greeting = document.getElementById('card-greeting-input').value.trim();
    const body = document.getElementById('card-body-input').value.trim();
    const nudge = document.getElementById('card-nudge-input').value.trim();
    const active = document.getElementById('card-active').checked;

    if (adminState.editingIds.card) {
      data.healingCards = data.healingCards.map(c =>
        c.id === adminState.editingIds.card ? { ...c, moodId, greeting, body, nudge, active } : c
      );
      window.DQApp.showToast('อัปเดตการ์ดข้อความฮีลใจเรียบร้อยแล้ว');
    } else {
      data.healingCards.unshift({ id: `hc-${Date.now()}`, moodId, greeting, body, nudge, active });
      window.DQApp.showToast('เพิ่มการ์ดข้อความฮีลใจใหม่เรียบร้อยแล้ว');
    }

    window.DQApp.persistSiteData();
    cancelEditHealingCard();
    renderAdminOverview();
    renderAllAdminLists();
    window.DQApp.drawHealingCardForActiveMood(false);
  }

  function editHealingCardItem(id) {
    const c = getSiteData().healingCards.find(x => x.id === id);
    if (!c) return;
    adminState.editingIds.card = id;
    document.getElementById('card-form-title').textContent = '✏️ แก้ไขการ์ดข้อความฮีลใจ';
    document.getElementById('card-cancel-edit-btn').classList.remove('hidden');
    document.getElementById('card-mood-select').value = c.moodId;
    document.getElementById('card-greeting-input').value = c.greeting;
    document.getElementById('card-body-input').value = c.body;
    document.getElementById('card-nudge-input').value = c.nudge || '';
    document.getElementById('card-active').checked = Boolean(c.active);
    document.getElementById('card-greeting-input').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function cancelEditHealingCard() {
    adminState.editingIds.card = null;
    document.getElementById('card-form-title').textContent = '+ เพิ่มการ์ดข้อความฮีลใจ (เตรียมล่วงหน้า)';
    document.getElementById('card-cancel-edit-btn').classList.add('hidden');
    ['card-greeting-input', 'card-body-input', 'card-nudge-input'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    document.getElementById('card-active').checked = true;
  }

  // ========================================================================
  // 6. Site Branding & Social Links Settings
  // ========================================================================
  function populateContactForm() {
    const data = getSiteData();
    const cfg = data.siteConfig;
    const c = data.contactSettings;
    if (!document.getElementById('site-brand-name-input')) return;

    document.getElementById('site-brand-name-input').value = cfg.brandName || '';
    document.getElementById('site-tagline-input').value = cfg.tagline || '';
    document.getElementById('site-hero-desc-input').value = cfg.heroDescription || '';
    document.getElementById('site-footer-input').value = cfg.footerText || '';

    document.getElementById('contact-social-yt').value = c.youtube || '';
    document.getElementById('contact-social-tt').value = c.tiktok || '';
    document.getElementById('contact-social-fb').value = c.facebook || '';
    document.getElementById('contact-social-ig').value = c.instagram || '';
  }

  function handleSaveContactSettings(e) {
    e.preventDefault();
    const data = getSiteData();
    data.siteConfig = {
      brandName: document.getElementById('site-brand-name-input').value.trim() || 'DAILY QUEEN',
      tagline: document.getElementById('site-tagline-input').value.trim(),
      heroDescription: document.getElementById('site-hero-desc-input').value.trim(),
      footerText: document.getElementById('site-footer-input').value.trim()
    };
    data.contactSettings = {
      youtube: document.getElementById('contact-social-yt').value.trim(),
      tiktok: document.getElementById('contact-social-tt').value.trim(),
      facebook: document.getElementById('contact-social-fb').value.trim(),
      instagram: document.getElementById('contact-social-ig').value.trim()
    };
    window.DQApp.persistSiteData();
    window.DQApp.renderWebView();
    window.DQApp.showToast('บันทึกข้อมูลเว็บไซต์ & โซเชียลเรียบร้อยแล้ว');
  }

  // ========================================================================
  // 7. Backup, Restore & Reset
  // ========================================================================
  function handleExportBackup() {
    const json = exportFullBackup();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `daily-queen-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    window.DQApp.showToast('ดาวน์โหลดไฟล์สำรองข้อมูลเรียบร้อยแล้ว');
  }

  function handleImportBackup(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importFullBackup(reader.result);
        window.DQApp.reloadFromStorage();
        window.DQApp.persistSiteData();
        refreshAdminUI();
        window.DQApp.showToast('กู้คืนข้อมูลจากไฟล์สำรองและซิงก์ขึ้นคลาวด์แล้ว ✅');
      } catch (err) {
        window.DQApp.showToast(err.message || 'ไฟล์สำรองข้อมูลไม่ถูกต้อง', true);
      }
      event.target.value = '';
    };
    reader.readAsText(file);
  }

  function handleResetAllData() {
    if (!window.confirm('ยืนยันการรีเซ็ตข้อมูลเว็บไซต์และแพลนเนอร์กลับเป็นค่าเริ่มต้นใช่หรือไม่? (รหัสผ่านแอดมินจะไม่ถูกรีเซ็ต)')) {
      return;
    }
    resetAllToDefault();
    window.DQApp.reloadFromStorage();
    window.DQApp.persistSiteData();
    refreshAdminUI();
    window.DQApp.showToast('รีเซ็ตข้อมูลกลับเป็นค่าเริ่มต้นและซิงก์แล้ว');
  }

  // ========================================================================
  // Render Admin Lists
  // ========================================================================
  function renderAllAdminLists() {
    const data = getSiteData();

    const songList = document.getElementById('admin-song-list');
    if (songList) {
      songList.innerHTML = data.songs.length
        ? data.songs.map(s => `
            <div class="p-3 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <span class="font-bold text-[#2E2B29]">${escapeHtml(s.title)}</span>
                <span class="text-[#6E665F] ml-1">(${escapeHtml(s.artist || 'DAILY QUEEN')})</span>
                <span class="ml-2 text-[11px] font-semibold ${s.published ? 'text-[#1E6B46]' : 'text-[#B55D2B]'}">${s.published ? '• เผยแพร่' : '• ซ่อนอยู่'}</span>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button type="button" onclick="DQAdmin.togglePublishById('songs', '${escapeHtml(s.id)}')" class="px-2.5 py-1 rounded-lg bg-white border border-[#E2D9CE] font-semibold">${s.published ? 'ซ่อน' : 'เผยแพร่'}</button>
                <button type="button" onclick="DQAdmin.editSongItem('${escapeHtml(s.id)}')" class="px-2.5 py-1 rounded-lg bg-[#F3ECFF] text-[#6A43A8] font-bold">แก้ไข</button>
                <button type="button" onclick="DQAdmin.deleteItemById('songs', '${escapeHtml(s.id)}', 'เพลง')" class="px-2.5 py-1 rounded-lg bg-[#FFF0EC] text-[#B3261E] font-bold">ลบ</button>
              </div>
            </div>
          `).join('')
        : '<p class="text-xs text-[#6E665F]">ยังไม่มีรายการเพลง</p>';
    }

    const ebookList = document.getElementById('admin-ebook-list');
    if (ebookList) {
      ebookList.innerHTML = data.ebooks.length
        ? data.ebooks.map(eb => {
            const imgSrc = sanitizeUrl(eb.previewImage);
            return `
              <div class="p-3 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div class="flex items-center gap-2.5">
                  ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(eb.title)}" class="w-12 h-12 rounded-xl object-cover border border-[#E2D9CE]" />` : ''}
                  <div>
                    <span class="font-bold text-[#2E2B29]">${escapeHtml(eb.title)}</span>
                    <span class="ml-1.5 text-[11px] font-bold text-[#B55D2B]">${eb.accessType === 'paid' ? `${Number(eb.price || 0)} บาท` : 'ฟรี'}</span>
                    <span class="ml-1.5 text-[11px] ${eb.published ? 'text-[#1E6B46]' : 'text-[#6E665F]'}">${eb.published ? '• เผยแพร่' : '• ซ่อนอยู่'}</span>
                  </div>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button type="button" onclick="DQAdmin.togglePublishById('ebooks', '${escapeHtml(eb.id)}')" class="px-2.5 py-1 rounded-lg bg-white border border-[#E2D9CE] font-semibold">${eb.published ? 'ซ่อน' : 'เผยแพร่'}</button>
                  <button type="button" onclick="DQAdmin.editEbookItem('${escapeHtml(eb.id)}')" class="px-2.5 py-1 rounded-lg bg-[#F3ECFF] text-[#6A43A8] font-bold">แก้ไข</button>
                  <button type="button" onclick="DQAdmin.deleteItemById('ebooks', '${escapeHtml(eb.id)}', 'อีบุ๊ก')" class="px-2.5 py-1 rounded-lg bg-[#FFF0EC] text-[#B3261E] font-bold">ลบ</button>
                </div>
              </div>
            `;
          }).join('')
        : '<p class="text-xs text-[#6E665F]">ยังไม่มีรายการอีบุ๊ก</p>';
    }

    const storyList = document.getElementById('admin-story-list');
    if (storyList) {
      storyList.innerHTML = data.stories.length
        ? data.stories.map(st => {
            const imgSrc = sanitizeUrl(st.previewImage);
            return `
              <div class="p-3 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div class="flex items-center gap-2.5">
                  ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(st.title)}" class="w-12 h-12 rounded-xl object-cover border border-[#E2D9CE]" />` : ''}
                  <div>
                    <span class="font-bold text-[#2E2B29]">${escapeHtml(st.title)}</span>
                    <span class="ml-1.5 text-[11px] font-semibold text-[#1E6B46]">[${escapeHtml(st.format)} • ${escapeHtml(st.platform)}]</span>
                    <span class="ml-1 text-[11px] font-bold text-[#B55D2B]">${st.accessType === 'paid' ? `${Number(st.price || 0)} บาท` : 'ฟรี'}</span>
                    <span class="ml-1 text-[11px] ${st.published ? 'text-[#1E6B46]' : 'text-[#6E665F]'}">${st.published ? '• เผยแพร่' : '• ซ่อนอยู่'}</span>
                  </div>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button type="button" onclick="DQAdmin.togglePublishById('stories', '${escapeHtml(st.id)}')" class="px-2.5 py-1 rounded-lg bg-white border border-[#E2D9CE] font-semibold">${st.published ? 'ซ่อน' : 'เผยแพร่'}</button>
                  <button type="button" onclick="DQAdmin.editStoryItem('${escapeHtml(st.id)}')" class="px-2.5 py-1 rounded-lg bg-[#F3ECFF] text-[#6A43A8] font-bold">แก้ไข</button>
                  <button type="button" onclick="DQAdmin.deleteItemById('stories', '${escapeHtml(st.id)}', 'ผลงาน')" class="px-2.5 py-1 rounded-lg bg-[#FFF0EC] text-[#B3261E] font-bold">ลบ</button>
                </div>
              </div>
            `;
          }).join('')
        : '<p class="text-xs text-[#6E665F]">ยังไม่มีรายการผลงาน</p>';
    }

    const promptList = document.getElementById('admin-prompt-list');
    if (promptList) {
      promptList.innerHTML = data.prompts.length
        ? data.prompts.map(pr => {
            const imgSrc = sanitizeUrl(pr.previewImage);
            return `
              <div class="p-3 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div class="flex items-center gap-2.5">
                  ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(pr.title)}" class="w-12 h-12 rounded-xl object-cover border border-[#E2D9CE]" />` : ''}
                  <div>
                    <span class="font-bold text-[#2E2B29]">${escapeHtml(pr.title)}</span>
                    <span class="ml-1.5 text-[11px] font-bold text-[#6A43A8]">${pr.accessType === 'paid' ? `${Number(pr.price || 0)} บาท` : 'ฟรี'}</span>
                    <span class="ml-1.5 text-[11px] ${pr.published ? 'text-[#1E6B46]' : 'text-[#6E665F]'}">${pr.published ? '• เผยแพร่' : '• ซ่อนอยู่'}</span>
                  </div>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button type="button" onclick="DQAdmin.togglePublishById('prompts', '${escapeHtml(pr.id)}')" class="px-2.5 py-1 rounded-lg bg-white border border-[#E2D9CE] font-semibold">${pr.published ? 'ซ่อน' : 'เผยแพร่'}</button>
                  <button type="button" onclick="DQAdmin.editPromptItem('${escapeHtml(pr.id)}')" class="px-2.5 py-1 rounded-lg bg-[#F3ECFF] text-[#6A43A8] font-bold">แก้ไข</button>
                  <button type="button" onclick="DQAdmin.deleteItemById('prompts', '${escapeHtml(pr.id)}', 'AI Prompt')" class="px-2.5 py-1 rounded-lg bg-[#FFF0EC] text-[#B3261E] font-bold">ลบ</button>
                </div>
              </div>
            `;
          }).join('')
        : '<p class="text-xs text-[#6E665F]">ยังไม่มีรายการ AI Prompt</p>';
    }

    const cardList = document.getElementById('admin-healing-card-list');
    if (cardList) {
      cardList.innerHTML = data.healingCards.length
        ? data.healingCards.map(c => {
            const m = window.DQApp.getMoodById(c.moodId);
            return `
              <div class="p-3 rounded-2xl bg-[#FAF8F5] border border-[#EAE3D9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div class="space-y-0.5">
                  <span class="font-bold text-[#6A43A8]">${m.emoji} ${escapeHtml(m.label)}</span>
                  <span class="ml-1.5 font-semibold text-[#2E2B29]">${escapeHtml(c.greeting)}</span>
                  <span class="ml-1.5 text-[11px] ${c.active ? 'text-[#1E6B46]' : 'text-[#B55D2B]'}">${c.active ? '• เปิดใช้' : '• ปิดอยู่'}</span>
                  <p class="text-[11px] text-[#5C554F] line-clamp-1">${escapeHtml(c.body)}</p>
                </div>
                <div class="flex flex-wrap gap-1.5 shrink-0">
                  <button type="button" onclick="DQAdmin.togglePublishById('healingCards', '${escapeHtml(c.id)}')" class="px-2.5 py-1 rounded-lg bg-white border border-[#E2D9CE] font-semibold">${c.active ? 'ปิดใช้' : 'เปิดใช้'}</button>
                  <button type="button" onclick="DQAdmin.editHealingCardItem('${escapeHtml(c.id)}')" class="px-2.5 py-1 rounded-lg bg-[#F3ECFF] text-[#6A43A8] font-bold">แก้ไข</button>
                  <button type="button" onclick="DQAdmin.deleteItemById('healingCards', '${escapeHtml(c.id)}', 'การ์ดฮีลใจ')" class="px-2.5 py-1 rounded-lg bg-[#FFF0EC] text-[#B3261E] font-bold">ลบ</button>
                </div>
              </div>
            `;
          }).join('')
        : '<p class="text-xs text-[#6E665F]">ยังไม่มีการ์ดข้อความฮีลใจ</p>';
    }
  }

  window.DQAdmin = {
    openAdminView,
    refreshAdminUI,
    handleAdminLogin,
    toggleLoginPasscodeVisibility,
    handleAdminLogout,
    handleChangePasscode,
    switchAdminSubTab,
    togglePriceInput,
    handleImageFileUpload,
    applyQuickSampleImage,
    deleteItemById,
    togglePublishById,
    handleSaveSong,
    editSongItem,
    cancelEditSong,
    handleSaveEbook,
    editEbookItem,
    cancelEditEbook,
    handleSaveStory,
    editStoryItem,
    cancelEditStory,
    handleSavePrompt,
    editPromptItem,
    cancelEditPrompt,
    handleSaveHealingCard,
    editHealingCardItem,
    cancelEditHealingCard,
    handleSaveContactSettings,
    handleExportBackup,
    handleImportBackup,
    handleResetAllData
  };
})(window);
