/* ==========================================================================
   js/utils.js
   Thai Date Helpers, Week/Month Periods, Image Compression + Watermark,
   Signature Pad, CSV (UTF-8 BOM) Export, Toast & Escaping
   ========================================================================== */
(function (global) {
  'use strict';
  const App = (global.PatrolApp = global.PatrolApp || {});

  const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const THAI_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const THAI_DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const THAI_DAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toYMD(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function parseYMD(ymd) {
    if (!ymd) return new Date();
    const parts = ymd.split('-').map(Number);
    return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  }

  function formatThaiDate(ymd, includeDayName) {
    if (!ymd) return '-';
    const d = parseYMD(ymd);
    if (isNaN(d.getTime())) return ymd;
    const beYear = d.getFullYear() + 543;
    const base = d.getDate() + ' ' + THAI_MONTHS_SHORT[d.getMonth()] + ' ' + beYear;
    if (includeDayName) {
      return 'วัน' + THAI_DAYS_FULL[d.getDay()] + 'ที่ ' + d.getDate() + ' ' + THAI_MONTHS_FULL[d.getMonth()] + ' ' + beYear;
    }
    return base;
  }

  function formatThaiMonth(year, monthIndex) {
    return THAI_MONTHS_FULL[monthIndex] + ' ' + (year + 543);
  }

  function getNowTimeHM() {
    const now = new Date();
    return String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  }

  function getWeekRange(anchorDate) {
    const d = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate());
    const day = d.getDay(); // 0=Sun, 1=Mon...
    const diffToMon = (day === 0 ? -6 : 1 - day);
    const start = new Date(d);
    start.setDate(d.getDate() + diffToMon);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return {
      start: start,
      end: end,
      startStr: toYMD(start),
      endStr: toYMD(end),
      label: formatThaiDate(toYMD(start)) + ' – ' + formatThaiDate(toYMD(end))
    };
  }

  function getMonthRange(anchorDate) {
    const y = anchorDate.getFullYear();
    const m = anchorDate.getMonth();
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    return {
      start: start,
      end: end,
      startStr: toYMD(start),
      endStr: toYMD(end),
      label: formatThaiMonth(y, m)
    };
  }

  function listDatesBetween(startStr, endStr) {
    const dates = [];
    const cur = parseYMD(startStr);
    const end = parseYMD(endStr);
    let safety = 0;
    while (cur <= end && safety < 400) {
      dates.push({
        ymd: toYMD(cur),
        dayNum: cur.getDate(),
        dayShort: THAI_DAYS_SHORT[cur.getDay()],
        monthShort: THAI_MONTHS_SHORT[cur.getMonth()]
      });
      cur.setDate(cur.getDate() + 1);
      safety++;
    }
    return dates;
  }

  /**
   * Compress image and optionally stamp timestamp + zone + BEFORE/AFTER watermark
   */
  function processPhotoFile(file, options) {
    const opts = Object.assign({
      maxDim: 1200,
      quality: 0.78,
      watermark: true,
      type: 'before',
      zoneLabel: '',
      dateStr: ''
    }, options || {});

    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้')); };
      reader.onload = function (ev) {
        const img = new Image();
        img.onerror = function () { reject(new Error('ไฟล์ที่เลือกไม่ใช่รูปภาพที่รองรับ')); };
        img.onload = function () {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > opts.maxDim || h > opts.maxDim) {
            if (w >= h) {
              h = Math.round(h * (opts.maxDim / w));
              w = opts.maxDim;
            } else {
              w = Math.round(w * (opts.maxDim / h));
              h = opts.maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);

          if (opts.watermark) {
            const isBefore = opts.type === 'before';
            const fontSize = Math.max(13, Math.round(w * 0.022));
            const pad = Math.max(10, Math.round(w * 0.018));

            // Top-left tag
            const badgeText = isBefore ? 'BEFORE (ก่อนทำความสะอาด)' : 'AFTER (หลังทำความสะอาด)';
            ctx.font = 'bold ' + fontSize + 'px sans-serif';
            const textWidth = ctx.measureText(badgeText).width;
            ctx.fillStyle = isBefore ? 'rgba(190, 18, 60, 0.88)' : 'rgba(21, 128, 61, 0.88)';
            ctx.fillRect(pad, pad, textWidth + pad * 1.4, fontSize * 1.8);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(badgeText, pad * 1.7, pad + fontSize * 1.25);

            // Bottom timestamp & zone strip
            const barH = Math.round(fontSize * 3.1);
            ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
            ctx.fillRect(0, h - barH, w, barH);

            const now = new Date();
            const stampDate = opts.dateStr ? formatThaiDate(opts.dateStr) : formatThaiDate(toYMD(now));
            const stampTime = getNowTimeHM() + ' น.';
            const line1 = (opts.zoneLabel || 'Patrol Cleaning Program').slice(0, 52);
            const line2 = 'บันทึกเมื่อ: ' + stampDate + ' เวลา ' + stampTime + '  |  GHP & FSSC 22000';

            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold ' + fontSize + 'px sans-serif';
            ctx.fillText(line1, pad, h - barH + fontSize * 1.3);

            ctx.fillStyle = '#e2e8f0';
            ctx.font = Math.max(11, Math.round(fontSize * 0.85)) + 'px sans-serif';
            ctx.fillText(line2, pad, h - barH + fontSize * 2.55);
          }

          resolve(canvas.toDataURL('image/jpeg', opts.quality));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * Touch & Mouse Signature Pad Controller
   */
  function createSignaturePad(canvas) {
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    let drawing = false;
    let hasStroke = false;

    function setupCtx() {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
    setupCtx();

    function getPos(e) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY
      };
    }

    function startDraw(e) {
      e.preventDefault();
      drawing = true;
      setupCtx();
      const pos = getPos(e);
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
    }

    function moveDraw(e) {
      if (!drawing) return;
      e.preventDefault();
      const pos = getPos(e);
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
      hasStroke = true;
    }

    function endDraw() {
      drawing = false;
    }

    canvas.addEventListener('mousedown', startDraw);
    canvas.addEventListener('mousemove', moveDraw);
    window.addEventListener('mouseup', endDraw);

    canvas.addEventListener('touchstart', startDraw, { passive: false });
    canvas.addEventListener('touchmove', moveDraw, { passive: false });
    canvas.addEventListener('touchend', endDraw);

    return {
      clear: function () {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        hasStroke = false;
      },
      isEmpty: function () {
        return !hasStroke;
      },
      toDataURL: function () {
        return hasStroke ? canvas.toDataURL('image/png') : '';
      },
      fromDataURL: function (dataUrl) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        hasStroke = false;
        if (!dataUrl) return;
        const img = new Image();
        img.onload = function () {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          hasStroke = true;
        };
        img.src = dataUrl;
      }
    };
  }

  /**
   * Download Blob / CSV (UTF-8 BOM for Thai Excel compatibility)
   */
  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 150);
  }

  function csvCell(val) {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function exportRecordsToCsv(records, filename) {
    const headers = [
      'วันที่',
      'เวลาเริ่ม',
      'เวลาเสร็จ',
      'กะการทำงาน',
      'รหัสโซน',
      'ชื่อโซนทำความสะอาด',
      'ระดับความเสี่ยง',
      'จุดทำความสะอาดย่อย',
      'ประเภทการทำความสะอาด',
      'ผู้บันทึก',
      'จำนวนรูปก่อน',
      'จำนวนรูปหลัง',
      'Checklist ผ่าน',
      'Checklist ไม่ผ่าน',
      'Checklist N/A',
      'ความสอดคล้อง (%)',
      'หัวข้อที่ไม่ผ่าน',
      'รายละเอียด CAR',
      'การแก้ไขเบื้องต้น',
      'สถานะ CAR',
      'สถานะ QA',
      'ผู้ตรวจรับรอง QA',
      'หมายเหตุ'
    ];

    const qaTextMap = {
      pending: 'รอตรวจรับรอง',
      approved: 'ผ่านการตรวจรับรอง',
      rejected: 'ไม่ผ่าน ต้องแก้ไข'
    };

    const rows = [headers.map(csvCell).join(',')];
    records.forEach(function (r) {
      const failedIds = [];
      if (r.checklist) {
        Object.keys(r.checklist).forEach(function (k) {
          if (r.checklist[k] === 'fail') failedIds.push(k);
        });
      }
      const row = [
        r.date,
        r.startTime || '',
        r.endTime || '',
        r.shift || '',
        r.zoneCode || '',
        r.zoneName || '',
        r.zoneRisk || '',
        (r.subAreas || []).join('; '),
        r.cleaningType || '',
        r.recorderName || '',
        (r.beforePhotos || []).length,
        (r.afterPhotos || []).length,
        r.passCount || 0,
        r.failCount || 0,
        r.naCount || 0,
        r.compliance !== undefined ? r.compliance : '',
        failedIds.join(', '),
        r.car ? r.car.issue : '',
        r.car ? r.car.action : '',
        r.car ? r.car.status : '',
        qaTextMap[r.qaStatus] || r.qaStatus || '',
        r.qaInspectorName || '',
        r.notes || ''
      ];
      rows.push(row.map(csvCell).join(','));
    });

    const csvContent = '\uFEFF' + rows.join('\r\n');
    downloadFile(csvContent, filename || ('patrol-cleaning-' + toYMD(new Date()) + '.csv'), 'text/csv;charset=utf-8;');
  }

  function showToast(message, type) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' toast-' + type : '');
    el.textContent = message;
    container.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 260);
    }, 3200);
  }

  App.Utils = {
    escapeHtml: escapeHtml,
    toYMD: toYMD,
    parseYMD: parseYMD,
    formatThaiDate: formatThaiDate,
    formatThaiMonth: formatThaiMonth,
    getNowTimeHM: getNowTimeHM,
    getWeekRange: getWeekRange,
    getMonthRange: getMonthRange,
    listDatesBetween: listDatesBetween,
    processPhotoFile: processPhotoFile,
    createSignaturePad: createSignaturePad,
    downloadFile: downloadFile,
    exportRecordsToCsv: exportRecordsToCsv,
    showToast: showToast,
    THAI_DAYS_SHORT: THAI_DAYS_SHORT,
    THAI_MONTHS_SHORT: THAI_MONTHS_SHORT
  };
})(window);
