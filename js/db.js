/* ==========================================================================
   js/db.js
   IndexedDB Storage Layer (PatrolCleaningDB) + JSON Backup/Restore + Demo Data
   ========================================================================== */
(function (global) {
  'use strict';
  const App = (global.PatrolApp = global.PatrolApp || {});

  const DB_NAME = 'PatrolCleaningDB';
  const DB_VERSION = 1;
  let dbInstance = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise(function (resolve, reject) {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = function (event) {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('records')) {
          const recStore = db.createObjectStore('records', { keyPath: 'id' });
          recStore.createIndex('date', 'date', { unique: false });
          recStore.createIndex('zoneId', 'zoneId', { unique: false });
        }
        if (!db.objectStoreNames.contains('zones')) {
          db.createObjectStore('zones', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('staff')) {
          db.createObjectStore('staff', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      request.onsuccess = function (event) {
        dbInstance = event.target.result;
        resolve(dbInstance);
      };

      request.onerror = function (event) {
        reject(event.target.error || new Error('ไม่สามารถเปิดฐานข้อมูล IndexedDB ได้'));
      };
    });
  }

  function runTx(storeName, mode, callback) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try {
          result = callback(store, tx);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = function () {
          resolve(result && result.result !== undefined ? result.result : result);
        };
        tx.onerror = function () {
          reject(tx.error || new Error('IndexedDB transaction failed'));
        };
      });
    });
  }

  function getAll(storeName) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function putItem(storeName, item) {
    return runTx(storeName, 'readwrite', function (store) {
      return store.put(item);
    });
  }

  function deleteItem(storeName, id) {
    return runTx(storeName, 'readwrite', function (store) {
      return store.delete(id);
    });
  }

  function clearStore(storeName) {
    return runTx(storeName, 'readwrite', function (store) {
      return store.clear();
    });
  }

  async function initAndSeed() {
    await openDB();
    const zones = await getAll('zones');
    const isOldGenericSeed =
      zones.length === 8 &&
      zones.some(function (z) { return z.id === 'zone-z01' && z.name.indexOf('Receiving Area') >= 0; });

    if (zones.length === 0 || isOldGenericSeed) {
      await clearStore('zones');
      for (const z of App.DEFAULT_ZONES) {
        await putItem('zones', z);
      }
    }

    const staff = await getAll('staff');
    const isOldGenericStaff =
      staff.some(function (s) { return (s.id === 'st-01' && s.name.indexOf('ใจดี') >= 0) || (s.id === 'st-05' && s.name.indexOf('ปิยะนุช') >= 0); }) &&
      !staff.some(function (s) { return s.id === 'op-01'; });

    if (staff.length === 0 || isOldGenericStaff) {
      await clearStore('staff');
      for (const s of App.DEFAULT_STAFF) {
        await putItem('staff', s);
      }
    }

    const settingsList = await getAll('settings');
    const settingsMap = {};
    settingsList.forEach(function (item) { settingsMap[item.key] = item.value; });
    if (!settingsMap.plant) {
      await putItem('settings', { key: 'plant', value: App.DEFAULT_SETTINGS });
    } else if (!settingsMap.plant.gasWebAppUrl && !settingsMap.plant.gasDisconnected && App.DEFAULT_SETTINGS.gasWebAppUrl) {
      const upgraded = Object.assign({}, App.DEFAULT_SETTINGS, settingsMap.plant, {
        gasWebAppUrl: App.DEFAULT_SETTINGS.gasWebAppUrl
      });
      await putItem('settings', { key: 'plant', value: upgraded });
    }
  }

  async function resetDefaultZones() {
    await clearStore('zones');
    for (const z of App.DEFAULT_ZONES) {
      await putItem('zones', z);
    }
  }

  async function getSettings() {
    const list = await getAll('settings');
    const found = list.find(function (x) { return x.key === 'plant'; });
    return Object.assign({}, App.DEFAULT_SETTINGS, found ? found.value : {});
  }

  async function saveSettings(val) {
    return putItem('settings', { key: 'plant', value: val });
  }

  /**
   * Generate crisp illustrative Before / After photos on Canvas for Demo Data
   */
  function makeSamplePhoto(type, zoneCode, zoneName, dateStr, timeStr) {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');

    const isBefore = type === 'before';
    // Background room gradient
    const grad = ctx.createLinearGradient(0, 0, 0, 420);
    if (isBefore) {
      grad.addColorStop(0, '#e2e8f0');
      grad.addColorStop(0.55, '#cbd5e1');
      grad.addColorStop(1, '#94a3b8');
    } else {
      grad.addColorStop(0, '#f0fdfa');
      grad.addColorStop(0.55, '#ccfbf1');
      grad.addColorStop(1, '#99f6e4');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 640, 420);

    // Subtle tile grid to look like food production floor/table
    ctx.strokeStyle = isBefore ? 'rgba(71,85,105,0.18)' : 'rgba(15,118,110,0.15)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 640; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 420); ctx.stroke();
    }
    for (let y = 0; y < 420; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(640, y); ctx.stroke();
    }

    // Stainless steel table silhouette
    ctx.fillStyle = isBefore ? '#94a3b8' : '#e2e8f0';
    ctx.fillRect(70, 145, 500, 140);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3;
    ctx.strokeRect(70, 145, 500, 140);

    if (isBefore) {
      // Simulated spots/residue before cleaning
      const spots = [
        [160, 195, 22], [240, 230, 16], [350, 185, 28],
        [450, 240, 18], [290, 255, 14], [490, 190, 20]
      ];
      spots.forEach(function (sp) {
        ctx.fillStyle = 'rgba(146, 64, 14, 0.42)';
        ctx.beginPath();
        ctx.ellipse(sp[0], sp[1], sp[2], sp[2] * 0.6, 0.3, 0, Math.PI * 2);
        ctx.fill();
      });
    } else {
      // Clean sparkle icons after cleaning
      const sparkles = [[180, 195], [320, 215], [470, 190], [250, 250]];
      ctx.strokeStyle = '#0f766e';
      ctx.lineWidth = 3;
      sparkles.forEach(function (pt) {
        ctx.beginPath();
        ctx.moveTo(pt[0] - 12, pt[1]); ctx.lineTo(pt[0] + 12, pt[1]);
        ctx.moveTo(pt[0], pt[1] - 12); ctx.lineTo(pt[0], pt[1] + 12);
        ctx.stroke();
      });
    }

    // Center badge
    ctx.fillStyle = isBefore ? 'rgba(190, 18, 60, 0.88)' : 'rgba(21, 128, 61, 0.88)';
    ctx.fillRect(16, 16, 215, 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(isBefore ? 'BEFORE — ก่อนทำความสะอาด' : 'AFTER — หลังทำความสะอาด', 26, 40);

    // Watermark footer bar
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, 366, 640, 54);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(zoneCode + ' ' + zoneName.slice(0, 38), 16, 390);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '13px sans-serif';
    ctx.fillText('DEMO SAMPLE • ' + dateStr + ' ' + timeStr + ' • GHP / FSSC 22000', 16, 410);

    return canvas.toDataURL('image/jpeg', 0.75);
  }

  function formatYMD(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  async function seedDemoRecords(zones, staff) {
    const activeZones = zones.filter(function (z) { return z.active !== false; });
    if (activeZones.length === 0) return 0;

    const operators = staff.filter(function (s) { return s.role !== 'qa'; });
    const qaList = staff.filter(function (s) { return s.role === 'qa' || s.role === 'both'; });
    const today = new Date();

    const scenarios = [
      { daysAgo: 0, zoneIdx: 0, shift: 'กะเช้า (06:00-14:00)', start: '07:00', end: '07:45', fails: [], qa: 'approved', note: 'ล้างบ่อซัม LE ตักเศษตะกอนร่องระบายน้ำ และตรวจไม่พบแมลง/กลิ่นเหม็น' },
      { daysAgo: 0, zoneIdx: 4, shift: 'กะเช้า (06:00-14:00)', start: '08:15', end: '09:00', fails: [], qa: 'pending', note: 'ทำความสะอาดหม้อกรอง MS filter ชั้น 3 และปัดหยากไย่โครงสร้างด้านบนแล้ว' },
      { daysAgo: 1, zoneIdx: 1, shift: 'กะบ่าย (14:00-22:00)', start: '17:30', end: '18:10', fails: ['A2', 'B1'], qa: 'approved', note: 'ล้างคราบน้ำเชื่อมใต้ฐานปั๊มและกำจัดแหล่งดึงดูดมดเรียบร้อย', car: { issue: 'พบคราบน้ำเชื่อมเหนียวสะสมใต้ฐานปั๊มถังน้ำเชื่อม ชั้น 1 และพบมดเดินใกล้ขอบบัว', action: 'ฉีดล้างน้ำร้อนขัดคราบเหนียวออกจนหมด เช็ดพื้นแห้ง และแจ้งเจ้าหน้าที่ Pest Control ตรวจซ้ำ', owner: 'นายสมคิด โคชารี', status: 'ปิดการแก้ไขเรียบร้อย' } },
      { daysAgo: 1, zoneIdx: 5, shift: 'กะบ่าย (14:00-22:00)', start: '20:30', end: '21:15', fails: [], qa: 'approved', note: 'ล้างฟิลเตอร์เพลสและบริเวณหม้อปั่นเอฟฟิเนต ชั้น 3 ไม่มีน้ำขัง' },
      { daysAgo: 2, zoneIdx: 8, shift: 'กะเช้า (06:00-14:00)', start: '11:30', end: '12:15', fails: [], qa: 'approved', note: 'กวาดดูดฝุ่นน้ำตาลใต้ยุ้งและสายพานเครื่องชั่ง ชั้น 4 เรียบร้อย' },
      { daysAgo: 2, zoneIdx: 9, shift: 'กะเช้า (06:00-14:00)', start: '13:00', end: '13:50', fails: ['C2'], qa: 'pending', note: 'พบหยดน้ำควบแน่นจากท่อเหนือฮีตเตอร์ ชั้น 4', car: { issue: 'พบหยดน้ำควบแน่นบริเวณท่อเหนือจุดเก็บตัวอย่างคาร์โบเนตและฮีตเตอร์ ชั้น 4', action: 'เช็ดแห้งพื้นที่ทันทีและออกใบแจ้งซ่อมให้ฝ่ายวิศวกรรมหุ้มฉนวนท่อ', owner: 'นายวีระพงษ์ พูลน้อย', status: 'แก้ไขแล้ว รอตรวจซ้ำ' } },
      { daysAgo: 3, zoneIdx: 13, shift: 'กะบ่าย (14:00-22:00)', start: '19:00', end: '19:40', fails: ['A1'], qa: 'approved', note: 'ปัดหยากไย่โครงเหล็กเหนือแนวสายพานน้ำตาล ไซโล 1 -> รีไฟน์ เรียบร้อย', car: { issue: 'พบหยากไย่และฝุ่นน้ำตาลเกาะตามคานโครงเหล็กและโคมไฟเหนือสายพาน ไซโล 1 -> รีไฟน์', action: 'ใช้ไม้ปัดหยากไย่และเครื่องดูดฝุ่นทำความสะอาดแบบแห้ง (Dry Clean) จนสะอาดทั้งหมด', owner: 'นายศุภมิตร โคชารี', status: 'ปิดการแก้ไขเรียบร้อย' } },
      { daysAgo: 4, zoneIdx: 6, shift: 'กะเช้า (06:00-14:00)', start: '06:30', end: '07:05', fails: ['D1', 'D2'], qa: 'approved', note: 'กวาดเก็บผงพรีโค้ดและเปลี่ยนแปรงใหม่แล้ว', car: { issue: 'พบผงสารพรีโค้ดหกเลอะข้างพาเลท และแปรงกวาดขนหลุดรุ่ยไม่ได้แขวนเก็บ', action: 'ดูดฝุ่นผงพรีโค้ด ปิดปากถุงให้สนิท และเบิกแปรงสีเทาชุดใหม่มาแขวนเก็บประจำจุด', owner: 'นายบุญหลาย สาโรจน์', status: 'ปิดการแก้ไขเรียบร้อย' } },
      { daysAgo: 5, zoneIdx: 17, shift: 'กะดึก (22:00-06:00)', start: '04:30', end: '05:15', fails: [], qa: 'approved', note: 'Dry Clean และตรวจตะแกรงกรอง Hopper sugar ไซโล 1 ฝาปิดสนิท' },
      { daysAgo: 6, zoneIdx: 12, shift: 'กะเช้า (06:00-14:00)', start: '10:00', end: '10:40', fails: [], qa: 'approved', note: 'ทำความสะอาดแบบแห้งสายพานสั้นและเครื่องชั่งน้ำตาล ชั้น 6 ไม่มีฝุ่นสะสม' },
      { daysAgo: 9, zoneIdx: 10, shift: 'กะเช้า (06:00-14:00)', start: '09:00', end: '09:45', fails: ['B2'], qa: 'approved', note: 'แจ้งซ่อมม่านพลาสติกทางเข้า ชั้น 5 เรียบร้อย', car: { issue: 'ม่านพลาสติกบริเวณประตูทางเข้าใกล้ทางเดินลูกค้า ชั้น 5 เผยอเป็นช่องว่างเสี่ยงแมลงเข้า', action: 'จัดแนวม่านพลาสติกให้ชิดสนิทและแจ้งซ่อมบำรุงเปลี่ยนแผ่นม่านที่ชำรุด', owner: 'นายนพพล กระสิบุตร', status: 'ปิดการแก้ไขเรียบร้อย' } },
      { daysAgo: 12, zoneIdx: 18, shift: 'กะเช้า (06:00-14:00)', start: '12:00', end: '12:50', fails: ['C1', 'C3'], qa: 'rejected', note: 'พบคราบก้อนน้ำตาลแข็งรอบขอบปาก Hopper sugar ไซโล 2', car: { issue: 'พบก้อนน้ำตาลจับตัวแข็งรอบขอบปาก Hopper sugar ไซโล 2 และน็อตฝาครอบหลวม 1 ตัว', action: 'ขูดทำความสะอาดคราบน้ำตาลและแจ้งช่างขันยึดน็อตพร้อมตรวจเช็กสิ่งแปลกปลอมซ้ำ', owner: 'นางเจษฎางค์ สนิทชัย', status: 'แก้ไขแล้ว รอตรวจซ้ำ' } }
    ];

    let count = 0;
    for (let i = 0; i < scenarios.length; i++) {
      const sc = scenarios[i];
      const d = new Date(today);
      d.setDate(today.getDate() - sc.daysAgo);
      const dateStr = formatYMD(d);
      const zone = activeZones[sc.zoneIdx % activeZones.length];
      const op = operators[i % Math.max(1, operators.length)] || { id: 'op-01', name: 'นายสมคิด โคชารี' };
      const qa = qaList[i % Math.max(1, qaList.length)] || { id: 'sup-01', name: 'เอรวรรณ' };

      const checklist = {};
      App.ALL_CHECKLIST_ITEMS.forEach(function (item) {
        checklist[item.id] = sc.fails.indexOf(item.id) >= 0 ? 'fail' : 'pass';
      });

      const totalEval = App.ALL_CHECKLIST_ITEMS.length;
      const failCount = sc.fails.length;
      const passCount = totalEval - failCount;
      const compliance = Math.round((passCount / totalEval) * 100);

      const rec = {
        id: 'demo-' + Date.now() + '-' + i,
        date: dateStr,
        startTime: sc.start,
        endTime: sc.end,
        shift: sc.shift,
        recorderId: op.id,
        recorderName: op.name,
        zoneId: zone.id,
        zoneCode: zone.code,
        zoneName: zone.name,
        zoneRisk: zone.risk,
        subAreas: (zone.subAreas || []).slice(0, 3),
        cleaningType: i % 3 === 0 ? 'ทำความสะอาดใหญ่ประจำสัปดาห์ (Deep Cleaning / Weekly)' : 'ทำความสะอาดประจำวัน (Daily Cleaning)',
        beforePhotos: [makeSamplePhoto('before', zone.code, zone.name, dateStr, sc.start)],
        afterPhotos: [makeSamplePhoto('after', zone.code, zone.name, dateStr, sc.end)],
        checklist: checklist,
        passCount: passCount,
        failCount: failCount,
        naCount: 0,
        compliance: compliance,
        car: sc.car || null,
        notes: sc.note,
        recorderSignature: '',
        qaStatus: sc.qa,
        qaInspectorId: sc.qa === 'pending' ? '' : qa.id,
        qaInspectorName: sc.qa === 'pending' ? '' : qa.name,
        qaSignature: '',
        qaVerifiedAt: sc.qa === 'pending' ? '' : new Date(d.getTime() + 3600000).toISOString(),
        qaRemark: sc.qa === 'approved' ? 'ตรวจสอบหน้างานและรูปถ่ายเรียบร้อย ผ่านเกณฑ์ GHP / FSSC 22000' : (sc.qa === 'rejected' ? 'กรุณาล้างซ้ำบริเวณจุดที่แจ้งและส่งรูปยืนยันใหม่' : ''),
        createdAt: d.toISOString(),
        updatedAt: d.toISOString(),
        isDemo: true
      };

      await putItem('records', rec);
      count++;
    }
    return count;
  }

  async function exportBackupJson() {
    const [records, zones, staff, settings] = await Promise.all([
      getAll('records'),
      getAll('zones'),
      getAll('staff'),
      getSettings()
    ]);
    return {
      app: 'PatrolCleaningProgram',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: settings,
      zones: zones,
      staff: staff,
      records: records
    };
  }

  async function importBackupJson(payload) {
    if (!payload || payload.app !== 'PatrolCleaningProgram') {
      throw new Error('ไฟล์สำรองข้อมูลไม่ถูกต้องหรือไม่ตรงรูปแบบของระบบ');
    }
    if (Array.isArray(payload.zones)) {
      await clearStore('zones');
      for (const z of payload.zones) await putItem('zones', z);
    }
    if (Array.isArray(payload.staff)) {
      await clearStore('staff');
      for (const s of payload.staff) await putItem('staff', s);
    }
    if (Array.isArray(payload.records)) {
      await clearStore('records');
      for (const r of payload.records) await putItem('records', r);
    }
    if (payload.settings) {
      await saveSettings(payload.settings);
    }
  }

  /* ==================== GOOGLE SHEETS CLOUD SYNC ENGINE ==================== */

  function normalizeGasUrl(url) {
    return String(url || '').trim();
  }

  async function gasPost(url, payload) {
    const cleanUrl = normalizeGasUrl(url);
    if (!cleanUrl) throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script Web App URL');

    // ใช้ text/plain เพื่อหลีกเลี่ยง CORS Preflight (OPTIONS) ที่ Google Apps Script ไม่รองรับ
    const res = await fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow'
    });
    if (!res.ok) {
      throw new Error('Google Sheets ตอบกลับสถานะ HTTP ' + res.status);
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error('ไม่สามารถอ่านผลลัพธ์จาก Apps Script ได้ (ตรวจสอบว่า Deploy เป็น "ทุกคน / Anyone")');
    }
    if (!json.ok) {
      throw new Error(json.error || 'เกิดข้อผิดพลาดจากฝั่ง Google Sheets');
    }
    return json;
  }

  async function gasGet(url, action) {
    const cleanUrl = normalizeGasUrl(url);
    if (!cleanUrl) throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script Web App URL');
    const sep = cleanUrl.indexOf('?') >= 0 ? '&' : '?';
    const res = await fetch(cleanUrl + sep + 'action=' + encodeURIComponent(action || 'getAll'), {
      method: 'GET',
      redirect: 'follow'
    });
    if (!res.ok) {
      throw new Error('Google Sheets ตอบกลับสถานะ HTTP ' + res.status);
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error('ไม่สามารถอ่านข้อมูลจาก Apps Script ได้ (ตรวจสอบสิทธิ์การเข้าถึงเป็น "ทุกคน / Anyone")');
    }
    if (!json.ok) {
      throw new Error(json.error || 'ไม่สามารถดึงข้อมูลจาก Google Sheets ได้');
    }
    return json;
  }

  async function applyCloudPayloadToLocal(data, gasUrl) {
    // 1. Zones
    if (Array.isArray(data.zones) && data.zones.length > 0) {
      await clearStore('zones');
      for (const z of data.zones) await putItem('zones', z);
    }
    // 2. Staff
    if (Array.isArray(data.staff) && data.staff.length > 0) {
      await clearStore('staff');
      for (const s of data.staff) await putItem('staff', s);
    }
    // 3. Records (เก็บรายการที่ยัง pendingSync ในเครื่องไว้ไม่ให้หาย)
    const localRecs = await getAll('records');
    const pendingLocal = localRecs.filter(function (r) { return r.pendingSync; });
    const cloudRecs = Array.isArray(data.records) ? data.records : [];
    const cloudMap = {};
    cloudRecs.forEach(function (r) { cloudMap[r.id] = r; });

    await clearStore('records');
    for (const r of cloudRecs) {
      await putItem('records', Object.assign({}, r, { pendingSync: false }));
    }
    for (const p of pendingLocal) {
      if (!cloudMap[p.id]) {
        await putItem('records', p);
      }
    }
    // 4. Settings
    const curSettings = await getSettings();
    const mergedSettings = Object.assign({}, curSettings, data.settings || {}, {
      gasWebAppUrl: gasUrl,
      gasDisconnected: false,
      sheetName: data.sheetName || curSettings.sheetName || '',
      sheetUrl: data.sheetUrl || curSettings.sheetUrl || ''
    });
    await saveSettings(mergedSettings);
    return mergedSettings;
  }

  async function connectAndSync(url) {
    const cleanUrl = normalizeGasUrl(url);
    const [zones, staff, settings] = await Promise.all([
      getAll('zones'),
      getAll('staff'),
      getSettings()
    ]);

    const res = await gasPost(cleanUrl, {
      action: 'syncInitialMaster',
      zones: zones,
      staff: staff,
      settings: {
        plantName: settings.plantName,
        docCode: settings.docCode,
        docRev: settings.docRev
      }
    });

    const updatedSettings = await applyCloudPayloadToLocal(res, cleanUrl);
    return {
      settings: updatedSettings,
      recordCount: (res.records || []).length,
      sheetName: res.sheetName || '',
      sheetUrl: res.sheetUrl || ''
    };
  }

  async function pullAllFromCloud() {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) return null;
    const res = await gasGet(url, 'getAll');
    await applyCloudPayloadToLocal(res, url);
    return res;
  }

  const FALLBACK_SITE_PASSCODE = '22000';
  const FALLBACK_ADMIN_PIN = '9999';
  const FALLBACK_SUPERVISOR_PINS = {
    'sup-01': '1001',
    'sup-02': '1002',
    'sup-03': '1003',
    'sup-04': '1004',
    'sup-05': '1005',
    'sup-06': '1006',
    'sup-07': '1007'
  };

  async function verifySitePasscode(passcode) {
    const clean = String(passcode || '').trim();
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) {
      if (clean === FALLBACK_SITE_PASSCODE) return { ok: true, offline: true };
      throw new Error('รหัสผ่านเข้าใช้งานไม่ถูกต้อง');
    }
    try {
      return await gasPost(url, { action: 'verifySitePasscode', passcode: clean });
    } catch (err) {
      // กรณีไม่มีเน็ต หรือยังไม่ได้อัปเดต Code.gs v2 ให้รองรับรหัสเริ่มต้นอย่างปลอดภัย
      if (err.message && err.message.indexOf('Unknown POST action') >= 0) {
        if (clean === FALLBACK_SITE_PASSCODE) return { ok: true, legacyScript: true };
        throw new Error('รหัสผ่านไม่ถูกต้อง (กรุณาอัปเดต Code.gs v2 ใน Apps Script ด้วย)');
      }
      if (err.message && err.message.indexOf('Failed to fetch') >= 0) {
        if (clean === FALLBACK_SITE_PASSCODE) return { ok: true, offline: true };
      }
      throw err;
    }
  }

  async function verifyRolePin(mode, staffId, pin) {
    const cleanPin = String(pin || '').trim();
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) {
      return verifyRolePinLocal_(mode, staffId, cleanPin);
    }
    try {
      return await gasPost(url, { action: 'verifyRolePin', mode: mode, staffId: staffId || '', pin: cleanPin });
    } catch (err) {
      if (err.message && (err.message.indexOf('Unknown POST action') >= 0 || err.message.indexOf('Failed to fetch') >= 0)) {
        return verifyRolePinLocal_(mode, staffId, cleanPin);
      }
      throw err;
    }
  }

  async function verifyRolePinLocal_(mode, staffId, pin) {
    if (mode === 'admin') {
      if (pin === FALLBACK_ADMIN_PIN) {
        return { ok: true, role: 'admin', staffId: 'admin', name: 'ผู้ดูแลระบบ (Admin)', offline: true };
      }
      throw new Error('รหัส PIN ผู้ดูแลระบบ (Admin) ไม่ถูกต้อง');
    }
    const staffList = await getAll('staff');
    const found = staffList.find(function (s) { return s.id === staffId; });
    const expected = FALLBACK_SUPERVISOR_PINS[staffId] || '';
    if (found && (pin === expected || pin === FALLBACK_ADMIN_PIN)) {
      return { ok: true, role: pin === FALLBACK_ADMIN_PIN ? 'admin' : 'qa', staffId: found.id, name: found.name, offline: true };
    }
    throw new Error('รหัส PIN หัวหน้างานไม่ถูกต้อง');
  }

  async function updateSecurityCodes(sitePasscode, adminPin, auth) {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) throw new Error('กรุณาเชื่อมต่อ Google Sheets ก่อนเปลี่ยนรหัสผ่านกลาง');
    return gasPost(url, {
      action: 'updateSecurityCodes',
      sitePasscode: sitePasscode,
      adminPin: adminPin,
      auth: auth || null
    });
  }

  async function pushRecordToCloud(record, auth) {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) return { synced: false, offline: true, record: record };

    try {
      const res = await gasPost(url, { action: 'saveRecord', record: record, auth: auth || null });
      const syncedRec = Object.assign({}, res.record || record, { pendingSync: false });
      await putItem('records', syncedRec);
      return { synced: true, record: syncedRec };
    } catch (err) {
      const queuedRec = Object.assign({}, record, { pendingSync: true });
      await putItem('records', queuedRec);
      return { synced: false, error: err.message, record: queuedRec };
    }
  }

  async function deleteRecordFromCloud(id, auth) {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) return false;
    await gasPost(url, { action: 'deleteRecord', id: id, auth: auth || null });
    return true;
  }

  async function clearRecordsFromCloud(auth) {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) return false;
    await gasPost(url, { action: 'clearRecords', auth: auth || null });
    return true;
  }

  async function pushZonesToCloud(auth) {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) return false;
    const zones = await getAll('zones');
    await gasPost(url, { action: 'saveZones', zones: zones, auth: auth || null });
    return true;
  }

  async function pushStaffToCloud(auth) {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) return false;
    const staff = await getAll('staff');
    await gasPost(url, { action: 'saveStaff', staff: staff, auth: auth || null });
    return true;
  }

  async function pushSettingsToCloud(val, auth) {
    const url = normalizeGasUrl(val.gasWebAppUrl);
    if (!url) return false;
    await gasPost(url, {
      action: 'saveSettings',
      settings: {
        plantName: val.plantName,
        docCode: val.docCode,
        docRev: val.docRev
      },
      auth: auth || null
    });
    return true;
  }

  async function syncPendingRecords(auth) {
    const settings = await getSettings();
    const url = normalizeGasUrl(settings.gasWebAppUrl);
    if (!url) return { pushed: 0, failed: 0 };

    const all = await getAll('records');
    const pending = all.filter(function (r) { return r.pendingSync; });
    let pushed = 0;
    let failed = 0;
    for (const rec of pending) {
      const res = await pushRecordToCloud(rec, auth);
      if (res.synced) pushed++;
      else failed++;
    }
    return { pushed: pushed, failed: failed };
  }

  App.Cloud = {
    connectAndSync: connectAndSync,
    pullAllFromCloud: pullAllFromCloud,
    verifySitePasscode: verifySitePasscode,
    verifyRolePin: verifyRolePin,
    updateSecurityCodes: updateSecurityCodes,
    pushRecordToCloud: pushRecordToCloud,
    deleteRecordFromCloud: deleteRecordFromCloud,
    clearRecordsFromCloud: clearRecordsFromCloud,
    pushZonesToCloud: pushZonesToCloud,
    pushStaffToCloud: pushStaffToCloud,
    pushSettingsToCloud: pushSettingsToCloud,
    syncPendingRecords: syncPendingRecords
  };

  App.DB = {
    initAndSeed: initAndSeed,
    getRecords: function () { return getAll('records'); },
    saveRecord: function (r) { return putItem('records', r); },
    deleteRecord: function (id) { return deleteItem('records', id); },
    clearRecords: function () { return clearStore('records'); },

    getZones: function () { return getAll('zones'); },
    saveZone: function (z) { return putItem('zones', z); },
    deleteZone: function (id) { return deleteItem('zones', id); },
    resetDefaultZones: resetDefaultZones,

    getStaff: function () { return getAll('staff'); },
    saveStaff: function (s) { return putItem('staff', s); },
    deleteStaff: function (id) { return deleteItem('staff', id); },

    getSettings: getSettings,
    saveSettings: saveSettings,

    seedDemoRecords: seedDemoRecords,
    exportBackupJson: exportBackupJson,
    importBackupJson: importBackupJson
  };
})(window);
