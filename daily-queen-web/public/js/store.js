/* ==========================================================================
   DAILY QUEEN & Feel Planner — Persistent Data Store & Admin Auth Layer
   - Persists site content & user planner data in localStorage
   - Pure-JS SHA-256 passcode hashing (works on file://, http://, https://)
   - Default Admin Passcode: 1234 (changeable from Admin Settings)
   - Auto image compression for uploaded previews
   ========================================================================== */

(function (window) {
  'use strict';

  const STORAGE_KEYS = {
    SITE_DATA: 'dq_site_data_v2',
    PLANNER_DATA: 'dq_planner_data_v2',
    ADMIN_AUTH: 'dq_admin_auth_v2',
    ADMIN_SESSION: 'dq_admin_session_v2'
  };

  const DEFAULT_PASSCODE = '1234';

  const MOOD_CATEGORIES = [
    { id: 'sad', label: 'เศร้า / ดาวน์', emoji: '🌧️', badgeClass: 'bg-[#EEF2FF] text-[#3B52A6]' },
    { id: 'drained', label: 'เหนื่อยหัวใจ / หมดแรง', emoji: '🪫', badgeClass: 'bg-[#FFF1EB] text-[#B05226]' },
    { id: 'homesick', label: 'คิดถึงบ้าน / ต้องการอ้อมกอด', emoji: '🏡', badgeClass: 'bg-[#FDF4E7] text-[#9E6418]' },
    { id: 'confused', label: 'สับสน / คิดไม่ออก', emoji: '🌀', badgeClass: 'bg-[#F3EEFF] text-[#613E9E]' },
    { id: 'fresh_start', label: 'อยากเริ่มต้นใหม่', emoji: '🌱', badgeClass: 'bg-[#EAF7EE] text-[#1F6E43]' },
    { id: 'calm', label: 'สบายใจ / พักผ่อน', emoji: '🍃', badgeClass: 'bg-[#E9F6F4] text-[#1D6A63]' },
    { id: 'happy_life', label: 'มีความสุข / ชีวิตดี', emoji: '☀️', badgeClass: 'bg-[#FFF8E1] text-[#9A6B00]' }
  ];

  // Safe HTML escaping to prevent XSS from user/admin inputs
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Safe URL sanitizer (allows http, https, data:image)
  function sanitizeUrl(url) {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);/i.test(trimmed)) return trimmed;
    return '';
  }

  // Pure-JS SHA-256 so passcode hashing works even on file:// without crypto.subtle
  function sha256(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;

    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};

    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) {
          isComposite[i] = candidate;
        }
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }

    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) {
        hash[i] = (hash[i] + oldHash[i]) | 0;
      }
    }

    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function hashPasscode(passcode) {
    // Encode UTF-8 safely before hashing
    const utf8 = unescape(encodeURIComponent('DQ_SALT_V2::' + String(passcode)));
    return sha256(utf8);
  }

  // Generate lightweight inline SVG preview image
  function createSampleSvgDataUrl(titleText, subText, bgHex1, bgHex2) {
    const safeTitle = String(titleText || 'DAILY QUEEN').slice(0, 28);
    const safeSub = String(subText || 'Preview Sample').slice(0, 36);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${bgHex1}"/>
          <stop offset="100%" stop-color="${bgHex2}"/>
        </linearGradient>
      </defs>
      <rect width="640" height="360" rx="24" fill="url(#g)"/>
      <circle cx="530" cy="80" r="68" fill="#ffffff" fill-opacity="0.22"/>
      <circle cx="110" cy="290" r="90" fill="#ffffff" fill-opacity="0.18"/>
      <rect x="44" y="48" width="552" height="264" rx="18" fill="#ffffff" fill-opacity="0.76"/>
      <text x="72" y="112" font-family="sans-serif" font-size="16" font-weight="bold" fill="#5E437A">DAILY QUEEN • VISUAL PREVIEW</text>
      <text x="72" y="168" font-family="sans-serif" font-size="28" font-weight="bold" fill="#2E2B29">${escapeHtml(safeTitle)}</text>
      <text x="72" y="212" font-family="sans-serif" font-size="18" fill="#5C554F">${escapeHtml(safeSub)}</text>
      <text x="72" y="276" font-family="sans-serif" font-size="14" fill="#7D5BA6">DAILY QUEEN &amp; Feel Planner</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  // Compress uploaded image file to keep localStorage fast and safe
  function compressImageFile(file, maxWidth, quality) {
    maxWidth = maxWidth || 800;
    quality = quality || 0.8;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('ไฟล์รูปภาพไม่ถูกต้อง'));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function getDefaultSiteData() {
    return {
      siteConfig: {
        brandName: 'DAILY QUEEN',
        tagline: 'พื้นที่เล่าเรื่อง ตัวตน บทเพลง อีบุ๊ก หนังสั้น/นิทาน/การ์ตูน/อนิเมะ และ AI Prompt',
        heroDescription: 'ทุกชิ้นงานบนเว็บไซต์ DAILY QUEEN เชื่อมตรงกับ 7 หมวดหมู่อารมณ์ของ Feel Planner เพื่อให้คุณเลือกฟัง อ่าน หรือชมผลงานที่ตรงกับความรู้สึกในแต่ละวันได้ง่าย ๆ',
        footerText: '© DAILY QUEEN & Feel Planner — พื้นที่พักใจและสร้างสรรค์ผลงาน'
      },
      healingCards: [
        {
          id: 'hc-1',
          moodId: 'sad',
          greeting: 'อยู่ตรงนี้นะ ไม่ต้องฝืนยิ้มถ้ายังไม่ไหว',
          body: 'วันที่ฟ้าหม่นหรือใจดาวน์ ไม่ใช่ความผิดของเราเลย ลองปล่อยให้น้ำตาหรือความรู้สึกได้ทำหน้าที่ของมันช้า ๆ นะ',
          nudge: 'ลองเลือกฟังเพลงในหมวดเศร้า/ดาวน์ หรือพักสายตาอีกสักครู่ก่อนนะ',
          active: true
        },
        {
          id: 'hc-2',
          moodId: 'drained',
          greeting: 'วางเรื่องหนัก ๆ ลงตรงนี้ก่อนนะ',
          body: 'วันนี้ใช้พลังไปเยอะมากแล้ว ลองหายใจเข้าออกช้า ๆ ไม่ต้องแก้ทุกอย่างให้จบคืนนี้ก็ได้ แค่ประคองตัวมาถึงตรงนี้ก็เก่งมากแล้ว',
          nudge: 'คืนนี้ขอให้ได้พักผ่อนอย่างเต็มที่นะ',
          active: true
        },
        {
          id: 'hc-3',
          moodId: 'homesick',
          greeting: 'ส่งอ้อมกอดอุ่น ๆ กลับไปหาความรู้สึกคุ้นเคย',
          body: 'บางทีความโหยหาบ้านไม่ได้แปลว่าอยากย้ายที่ แต่แปลว่าอยากอยู่ในที่ที่ปลอดภัยและไม่ต้องเก่งตลอดเวลา',
          nudge: 'ลองหาอะไรอุ่น ๆ ดื่มหรือเปิดนิทานอบอุ่นอ่านสักเรื่องนะ',
          active: true
        },
        {
          id: 'hc-4',
          moodId: 'confused',
          greeting: 'ยังไม่เห็นคำตอบตอนนี้ก็ไม่เป็นไรเลยนะ',
          body: 'เวลาคิดไม่ออกหรือสับสน ลองหยุดบังคับตัวเองให้รู้คำตอบเดี๋ยวนี้ แล้วให้เวลาใจได้จัดระเบียบความคิดอีกนิด',
          nudge: 'เขียนแยกข้อที่ควบคุมได้กับควบคุมไม่ได้ลงสมุดดูนะ',
          active: true
        },
        {
          id: 'hc-5',
          moodId: 'fresh_start',
          greeting: 'ยินดีต้อนรับการเริ่มต้นใหม่ในแบบของตัวเองนะ',
          body: 'ทุกครั้งที่ตั้งใจเริ่มใหม่อีกครั้ง คือการให้โอกาสตัวเองได้เติบโตในเวอร์ชันที่เข้าใจตัวเองมากขึ้นกว่าเดิม',
          nudge: 'เลือกทำแค่ 1 สิ่งเล็ก ๆ ที่สบายใจที่สุดวันนี้พอ',
          active: true
        },
        {
          id: 'hc-6',
          moodId: 'calm',
          greeting: 'ดีใจนะที่วันนี้ใจได้พักอย่างแท้จริง',
          body: 'ความสบายใจเรียบง่ายแบบนี้มีค่ามากเลย ลองรับรู้ความสงบในใจตอนนี้ไว้ให้เต็มที่นะ',
          nudge: 'จดความรู้สึกสบายใจนี้เก็บไว้เปิดอ่านในวันที่เหนื่อยดูนะ',
          active: true
        },
        {
          id: 'hc-7',
          moodId: 'happy_life',
          greeting: 'วันดี ๆ ของชีวิตมาถึงแล้ว ยิ้มให้กว้างเลยนะ!',
          body: 'ช่วงเวลาที่รู้สึกชีวิตดีและมีความสุขสมควรได้รับการฉลองเล็ก ๆ เสมอ เก็บความทรงจำดี ๆ วันนี้ไว้ในสมุดให้ชัดเลย',
          nudge: 'ลองแชร์ความสุขเล็ก ๆ นี้ให้ตัวเองหรือคนที่รักฟังดูนะ',
          active: true
        }
      ],
      songs: [
        {
          id: 's-1',
          title: 'แสงแดดอุ่นตอนเช้า',
          artist: 'DAILY QUEEN',
          moods: ['calm', 'happy_life'],
          spotify: 'https://open.spotify.com',
          ytmusic: 'https://music.youtube.com',
          youtube: 'https://www.youtube.com',
          published: true
        },
        {
          id: 's-2',
          title: 'วันที่ฝนพรำกับใจที่เบาลง',
          artist: 'DAILY QUEEN',
          moods: ['sad', 'drained', 'homesick'],
          spotify: 'https://open.spotify.com',
          ytmusic: 'https://music.youtube.com',
          youtube: 'https://www.youtube.com',
          published: true
        },
        {
          id: 's-3',
          title: 'ก้าวแรกของเช้าวันใหม่',
          artist: 'DAILY QUEEN',
          moods: ['fresh_start', 'confused'],
          spotify: 'https://open.spotify.com',
          ytmusic: 'https://music.youtube.com',
          youtube: 'https://www.youtube.com',
          published: true
        }
      ],
      ebooks: [
        {
          id: 'eb-1',
          title: 'สมุดพักใจในวันที่ฝนตก',
          accessType: 'free',
          price: 0,
          mebUrl: 'https://www.mebmarket.com',
          samplePages: [
            'หน้า 1: เมื่อโลกหมุนเร็วเกินไป การหยุดเดินสัก 5 นาทีไม่ได้แปลว่าเราแพ้ แต่มันคือการให้ลมหายใจตามทันหัวใจ',
            'หน้า 2: ลองถามตัวเองเบา ๆ ว่าวันนี้เราแบกคำว่า "ต้องทำให้ได้" ไว้กี่ข้อ และข้อไหนที่วางลงได้บ้าง',
            'หน้า 3: คืนนี้ขอให้คุณนอนหลับอย่างอ่อนโยน พร้อมกับรู้ว่าพรุ่งนี้ยังมีแสงอ่อน ๆ รออยู่เสมอ'
          ],
          previewImage: createSampleSvgDataUrl('สมุดพักใจในวันที่ฝนตก', 'ตัวอย่างหน้า 1–3 • ข้อความ & ภาพประกอบ', '#F3ECFF', '#FFEAD9'),
          moods: ['sad', 'drained', 'calm'],
          published: true
        },
        {
          id: 'eb-2',
          title: 'คู่มือจัดระเบียบใจ & เริ่มต้นใหม่',
          accessType: 'paid',
          price: 129,
          mebUrl: 'https://www.mebmarket.com',
          samplePages: [
            'หน้า 1: การเริ่มต้นใหม่ไม่จำเป็นต้องเริ่มวันจันทร์เสมอไป แค่วันที่ใจพร้อมจะลองอีกครั้งก็เพียงพอแล้ว',
            'หน้า 2: แยกเรื่องที่ทำได้ใน 24 ชั่วโมง ออกจากเรื่องที่ต้องรอเวลา ให้สมองและหัวใจทำงานเบาลง'
          ],
          previewImage: createSampleSvgDataUrl('คู่มือจัดระเบียบใจ & เริ่มต้นใหม่', 'เล่มแนะนำราคา 129 บาท • ดูตัวอย่างก่อนบนเว็บ', '#E8F6EE', '#EFE8FF'),
          moods: ['confused', 'fresh_start', 'happy_life'],
          published: true
        }
      ],
      stories: [
        {
          id: 'st-1',
          title: 'นิทานดวงดาวที่หลงทางกลับบ้าน',
          format: 'นิทาน',
          platform: 'YouTube',
          url: 'https://www.youtube.com',
          accessType: 'free',
          price: 0,
          synopsis: 'เรื่องเล่าอบอุ่นเกี่ยวกับดวงดาวดวงเล็กที่หลงแสงไฟในเมืองใหญ่ จนได้พบว่าแสงในใจตัวเองสว่างพอที่จะนำทางกลับบ้าน',
          previewImage: createSampleSvgDataUrl('นิทานดวงดาวที่หลงทางกลับบ้าน', 'หมวดนิทาน • แหล่งที่มา YouTube', '#FFF3E6', '#EAE2FF'),
          moods: ['homesick', 'calm'],
          published: true
        },
        {
          id: 'st-2',
          title: 'อนิเมะสั้น: เช้าวันใหม่ของเจ้าเหมียว',
          format: 'อนิเมะ',
          platform: 'TikTok',
          url: 'https://www.tiktok.com',
          accessType: 'paid',
          price: 59,
          synopsis: 'อนิเมะสั้นภาพละมุนเล่าเรื่องการเริ่มต้นวันใหม่ด้วยความสุขเล็ก ๆ รอบตัว',
          previewImage: createSampleSvgDataUrl('อนิเมะสั้น: เช้าวันใหม่ของเจ้าเหมียว', 'หมวดอนิเมะ • แหล่งที่มา TikTok', '#E7F5EE', '#FFF0E5'),
          moods: ['happy_life', 'fresh_start'],
          published: true
        }
      ],
      prompts: [
        {
          id: 'pr-1',
          title: 'Prompt ภาพการ์ตูนอบอุ่นโทนพาสเทล',
          accessType: 'free',
          price: 0,
          description: 'ใช้สร้างภาพประกอบสไตล์การ์ตูนอบอุ่น อ่อนโยน เหมาะกับทำหน้าปกโน้ตหรือการ์ดกำลังใจ',
          promptText: 'Warm pastel storybook illustration, cozy morning light, gentle characters, soft watercolor and gouache texture, calm peaceful mood, high detail, clean composition',
          previewImage: createSampleSvgDataUrl('Prompt ภาพการ์ตูนอบอุ่น', 'ตัวอย่างผลงานจาก AI Prompt โทนพาสเทล', '#F2ECFF', '#E6F7F1'),
          moods: ['calm', 'fresh_start', 'happy_life'],
          published: true
        },
        {
          id: 'pr-2',
          title: 'Prompt ชุดภาพเล่าเรื่องนิทานแฟนตาซี',
          accessType: 'paid',
          price: 79,
          description: 'ชุดพร้อมท์สำหรับสร้างฉากเล่าเรื่องนิทานและงานภาพต่อเนื่องให้คุมโทนเดียวกันทั้งเซ็ต',
          promptText: 'Whimsical fairy tale scene, glowing lantern in twilight forest, soft dreamy atmosphere, expressive storytelling lighting, rich hand-crafted illustration style',
          previewImage: createSampleSvgDataUrl('Prompt ชุดภาพเล่าเรื่องนิทาน', 'ตัวอย่างผลงานชุด 79 บาท • คัดลอกพร้อมท์ได้ทันที', '#FFF1E8', '#EEE6FF'),
          moods: ['homesick', 'confused', 'drained'],
          published: true
        }
      ],
      contactSettings: {
        youtube: 'https://www.youtube.com',
        tiktok: 'https://www.tiktok.com',
        facebook: 'https://www.facebook.com',
        instagram: ''
      }
    };
  }

  function getDefaultPlannerData() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const todayStr = `${y}-${m}-${String(now.getDate()).padStart(2, '0')}`;
    const day2Str = `${y}-${m}-03`;
    const day5Str = `${y}-${m}-08`;

    return {
      selectedPlan: 'Free',
      horoscopeBirthDate: '',
      horoscopeBirthTime: '',
      unlockedPromptIds: ['pr-1'],
      sketchesByDate: {},
      entriesByDate: {
        [day2Str]: {
          moodId: 'calm',
          tags: ['พักผ่อน', 'กาแฟอุ่น'],
          note: 'ตื่นมาจิบกาแฟอุ่น ๆ ฟังเพลงเบา ๆ รู้สึกใจนิ่งและสบายขึ้นมาก',
          attachedCardText: 'สบายใจนะวันนี้ ลองเก็บความนิ่งแบบนี้ไว้เป็นแรงใจเล็ก ๆ ในวันยุ่ง ๆ ดูนะ'
        },
        [day5Str]: {
          moodId: 'happy_life',
          tags: ['ชีวิตดี', 'งานสร้างสรรค์'],
          note: 'ได้จัดระบบไอเดียใหม่ของตัวเองจนเห็นภาพชัดขึ้น ยิ้มออกได้ทั้งวันเลย',
          attachedCardText: 'อ่านแล้วใจฟูตามไปด้วยเลยนะ ช่วงเวลาดี ๆ แบบนี้สมควรเก็บไว้ให้ชัด ๆ เลย'
        },
        [todayStr]: {
          moodId: 'fresh_start',
          tags: ['ก้าวแรก', 'วางแผน'],
          note: 'เริ่มต้นจัดลำดับสิ่งที่ทำได้จริงแบบไม่กดดันตัวเอง ค่อย ๆ ทำไปทีละขั้น',
          attachedCardText: 'ไม่จำเป็นต้องก้าวใหญ่ในวันเดียว แค่เริ่มก้าวเล็ก ๆ ที่ทำได้จริงวันนี้ก็ยอดเยี่ยมแล้ว'
        }
      }
    };
  }

  // Load / Save helpers
  function loadSiteData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SITE_DATA);
      if (!raw) {
        const def = getDefaultSiteData();
        saveSiteData(def);
        return def;
      }
      const parsed = JSON.parse(raw);
      const def = getDefaultSiteData();
      return {
        siteConfig: { ...def.siteConfig, ...(parsed.siteConfig || {}) },
        healingCards: Array.isArray(parsed.healingCards) ? parsed.healingCards : def.healingCards,
        songs: Array.isArray(parsed.songs) ? parsed.songs : def.songs,
        ebooks: Array.isArray(parsed.ebooks) ? parsed.ebooks : def.ebooks,
        stories: Array.isArray(parsed.stories) ? parsed.stories : def.stories,
        prompts: Array.isArray(parsed.prompts) ? parsed.prompts : def.prompts,
        contactSettings: { ...def.contactSettings, ...(parsed.contactSettings || {}) }
      };
    } catch (e) {
      return getDefaultSiteData();
    }
  }

  function saveSiteData(data) {
    try {
      localStorage.setItem(STORAGE_KEYS.SITE_DATA, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  function loadPlannerData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PLANNER_DATA);
      if (!raw) {
        const def = getDefaultPlannerData();
        savePlannerData(def);
        return def;
      }
      const parsed = JSON.parse(raw);
      const def = getDefaultPlannerData();
      return {
        ...def,
        ...parsed,
        entriesByDate: parsed.entriesByDate || def.entriesByDate,
        sketchesByDate: parsed.sketchesByDate || {},
        unlockedPromptIds: Array.isArray(parsed.unlockedPromptIds) ? parsed.unlockedPromptIds : ['pr-1']
      };
    } catch (e) {
      return getDefaultPlannerData();
    }
  }

  function savePlannerData(data) {
    try {
      localStorage.setItem(STORAGE_KEYS.PLANNER_DATA, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  // ========================================================================
  // Admin Auth System (Default Passcode: 1234)
  // ========================================================================
  function getAdminAuthRecord() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_AUTH);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.passcodeHash) return parsed;
      }
    } catch (e) {
      // ignore
    }
    const initial = {
      passcodeHash: hashPasscode(DEFAULT_PASSCODE),
      isDefaultPasscode: true,
      failedAttempts: 0,
      lockedUntil: 0,
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEYS.ADMIN_AUTH, JSON.stringify(initial));
    return initial;
  }

  function saveAdminAuthRecord(rec) {
    localStorage.setItem(STORAGE_KEYS.ADMIN_AUTH, JSON.stringify(rec));
  }

  function isAdminAuthenticated() {
    try {
      const session = sessionStorage.getItem(STORAGE_KEYS.ADMIN_SESSION);
      if (!session) return false;
      // When cloud mode is active, session holds the server-verified 64-char SHA-256 hash
      if (isCloudSupported()) {
        return session.length === 64;
      }
      const authRec = getAdminAuthRecord();
      return session === authRec.passcodeHash;
    } catch (e) {
      return false;
    }
  }

  function getSessionPasscodeHash() {
    try {
      return sessionStorage.getItem(STORAGE_KEYS.ADMIN_SESSION) || '';
    } catch (e) {
      return '';
    }
  }

  // ========================================================================
  // Cloud Sync (Netlify Functions + Netlify Blobs) with Local Fallback
  // ========================================================================
  function isCloudSupported() {
    return typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol);
  }

  async function fetchCloudSiteData() {
    if (!isCloudSupported()) {
      return { cloudEnabled: false, siteData: null, version: 0 };
    }
    try {
      const res = await fetch('/api/site-data', {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) {
        return { cloudEnabled: false, siteData: null, version: 0 };
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return { cloudEnabled: false, siteData: null, version: 0 };
      }
      const json = await res.json();
      return {
        cloudEnabled: Boolean(json.cloudEnabled),
        siteData: json.siteData || null,
        version: Number(json.version || 0),
        updatedAt: json.updatedAt || null
      };
    } catch (e) {
      return { cloudEnabled: false, siteData: null, version: 0 };
    }
  }

  async function pushCloudSiteData(siteData) {
    if (!isCloudSupported()) {
      return { ok: false, offline: true };
    }
    const passcodeHash = getSessionPasscodeHash();
    if (!passcodeHash) {
      return { ok: false, error: 'กรุณาเข้าสู่ระบบแอดมินก่อนบันทึกขึ้นคลาวด์' };
    }
    try {
      const res = await fetch('/api/site-data', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Passcode-Hash': passcodeHash
        },
        body: JSON.stringify({ siteData })
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return { ok: false, offline: true };
      }
      const json = await res.json();
      if (!res.ok || !json.ok) {
        return { ok: false, status: res.status, error: json.error || 'บันทึกขึ้นคลาวด์ไม่สำเร็จ' };
      }
      return { ok: true, version: Number(json.version || 1), updatedAt: json.updatedAt };
    } catch (e) {
      return { ok: false, offline: true };
    }
  }

  async function verifyAdminPasscodeAsync(inputPasscode) {
    const clean = String(inputPasscode || '').trim();
    const inputHash = hashPasscode(clean);

    if (isCloudSupported()) {
      try {
        const res = await fetch('/api/admin-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'login', passcodeHash: inputHash })
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const json = await res.json();
          if (res.ok && json.ok) {
            sessionStorage.setItem(STORAGE_KEYS.ADMIN_SESSION, inputHash);
            // Mirror locally so offline warning state stays consistent
            const rec = getAdminAuthRecord();
            rec.passcodeHash = inputHash;
            rec.isDefaultPasscode = Boolean(json.isDefaultPasscode);
            saveAdminAuthRecord(rec);
            return { ok: true, cloud: true, isDefaultPasscode: Boolean(json.isDefaultPasscode) };
          }
          return { ok: false, cloud: true, error: json.error || 'รหัสผ่านไม่ถูกต้อง' };
        }
      } catch (e) {
        // Fall through to local auth if /api is unreachable
      }
    }
    return verifyAdminPasscode(clean);
  }

  async function changeAdminPasscodeAsync(currentPasscode, newPasscode) {
    const cleanCur = String(currentPasscode || '').trim();
    const cleanNew = String(newPasscode || '').trim();
    if (cleanNew.length < 4) {
      return { ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร' };
    }
    const curHash = hashPasscode(cleanCur);
    const newHash = hashPasscode(cleanNew);

    if (isCloudSupported()) {
      try {
        const res = await fetch('/api/admin-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'change-passcode',
            currentPasscodeHash: curHash,
            newPasscodeHash: newHash
          })
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const json = await res.json();
          if (res.ok && json.ok) {
            sessionStorage.setItem(STORAGE_KEYS.ADMIN_SESSION, newHash);
            const rec = getAdminAuthRecord();
            rec.passcodeHash = newHash;
            rec.isDefaultPasscode = Boolean(json.isDefaultPasscode);
            rec.updatedAt = new Date().toISOString();
            saveAdminAuthRecord(rec);
            return { ok: true, cloud: true };
          }
          return { ok: false, cloud: true, error: json.error || 'เปลี่ยนรหัสผ่านไม่สำเร็จ' };
        }
      } catch (e) {
        // Fall through to local
      }
    }
    return changeAdminPasscode(cleanCur, cleanNew);
  }

  async function fetchAdminCloudStatus() {
    if (!isCloudSupported()) return { cloudEnabled: false, isDefaultPasscode: getAdminAuthRecord().isDefaultPasscode };
    try {
      const res = await fetch('/api/admin-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status' })
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const json = await res.json();
        return { cloudEnabled: true, isDefaultPasscode: Boolean(json.isDefaultPasscode) };
      }
    } catch (e) {
      // ignore
    }
    return { cloudEnabled: false, isDefaultPasscode: getAdminAuthRecord().isDefaultPasscode };
  }

  function verifyAdminPasscode(inputPasscode) {
    const rec = getAdminAuthRecord();
    const now = Date.now();
    if (rec.lockedUntil && now < rec.lockedUntil) {
      const waitSec = Math.ceil((rec.lockedUntil - now) / 1000);
      return { ok: false, error: `กรอกรหัสผิดเกินกำหนด กรุณารออีก ${waitSec} วินาที` };
    }

    const inputHash = hashPasscode(String(inputPasscode || '').trim());
    if (inputHash === rec.passcodeHash) {
      rec.failedAttempts = 0;
      rec.lockedUntil = 0;
      saveAdminAuthRecord(rec);
      sessionStorage.setItem(STORAGE_KEYS.ADMIN_SESSION, rec.passcodeHash);
      return { ok: true, isDefaultPasscode: Boolean(rec.isDefaultPasscode) };
    } else {
      rec.failedAttempts = (rec.failedAttempts || 0) + 1;
      if (rec.failedAttempts >= 5) {
        rec.lockedUntil = now + 30 * 1000;
        rec.failedAttempts = 0;
        saveAdminAuthRecord(rec);
        return { ok: false, error: 'กรอกรหัสผิดครบ 5 ครั้ง ระบบล็อกชั่วคราว 30 วินาที' };
      }
      saveAdminAuthRecord(rec);
      return { ok: false, error: `รหัสผ่านไม่ถูกต้อง (เหลือโอกาสอีก ${5 - rec.failedAttempts} ครั้ง)` };
    }
  }

  function changeAdminPasscode(currentPasscode, newPasscode) {
    const rec = getAdminAuthRecord();
    const curHash = hashPasscode(String(currentPasscode || '').trim());
    if (curHash !== rec.passcodeHash) {
      return { ok: false, error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' };
    }
    const cleanNew = String(newPasscode || '').trim();
    if (cleanNew.length < 4) {
      return { ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร' };
    }
    rec.passcodeHash = hashPasscode(cleanNew);
    rec.isDefaultPasscode = cleanNew === DEFAULT_PASSCODE;
    rec.updatedAt = new Date().toISOString();
    saveAdminAuthRecord(rec);
    sessionStorage.setItem(STORAGE_KEYS.ADMIN_SESSION, rec.passcodeHash);
    return { ok: true };
  }

  function logoutAdmin() {
    sessionStorage.removeItem(STORAGE_KEYS.ADMIN_SESSION);
  }

  function exportFullBackup() {
    return JSON.stringify(
      {
        version: '2.0',
        exportedAt: new Date().toISOString(),
        siteData: loadSiteData(),
        plannerData: loadPlannerData()
      },
      null,
      2
    );
  }

  function importFullBackup(jsonString) {
    const parsed = JSON.parse(jsonString);
    if (!parsed || !parsed.siteData) {
      throw new Error('ไฟล์สำรองข้อมูลไม่ถูกต้อง');
    }
    saveSiteData(parsed.siteData);
    if (parsed.plannerData) {
      savePlannerData(parsed.plannerData);
    }
    return true;
  }

  function resetAllToDefault() {
    const defSite = getDefaultSiteData();
    const defPlanner = getDefaultPlannerData();
    saveSiteData(defSite);
    savePlannerData(defPlanner);
    return { siteData: defSite, plannerData: defPlanner };
  }

  window.DQStore = {
    MOOD_CATEGORIES,
    escapeHtml,
    sanitizeUrl,
    createSampleSvgDataUrl,
    compressImageFile,
    loadSiteData,
    saveSiteData,
    loadPlannerData,
    savePlannerData,
    getAdminAuthRecord,
    isAdminAuthenticated,
    getSessionPasscodeHash,
    isCloudSupported,
    fetchCloudSiteData,
    pushCloudSiteData,
    verifyAdminPasscode,
    verifyAdminPasscodeAsync,
    changeAdminPasscode,
    changeAdminPasscodeAsync,
    fetchAdminCloudStatus,
    logoutAdmin,
    exportFullBackup,
    importFullBackup,
    resetAllToDefault
  };
})(window);
