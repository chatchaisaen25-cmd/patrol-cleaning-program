/* ==========================================================================
   js/app.js
   Main Application Controller — Patrol Cleaning Program (GHP & FSSC 22000)
   ========================================================================== */
(function (global) {
  'use strict';
  const App = (global.PatrolApp = global.PatrolApp || {});
  const U = App.Utils;
  const DB = App.DB;
  const Cloud = App.Cloud;

  const state = {
    activeTab: 'form',
    zones: [],
    staff: [],
    records: [],
    settings: Object.assign({}, App.DEFAULT_SETTINGS),

    // Form state
    editingId: null,
    selectedZoneId: '',
    beforePhotos: [],
    afterPhotos: [],
    checklistState: {},
    recorderPad: null,
    qaPad: null,
    modalQaPad: null,

    // Dashboard filter state
    reportMode: 'weekly', // 'weekly' | 'monthly' | 'custom' | 'all'
    periodAnchor: new Date(),
    customStart: '',
    customEnd: '',

    // Access control state (Operator / QA Supervisor / Admin)
    auth: {
      siteUnlocked: false,
      role: 'operator', // 'operator' | 'qa' | 'admin'
      staffId: '',
      name: '',
      pin: ''
    },
    pinModalMode: 'qa',
    pendingAuthCallback: null
  };

  function isAdmin() {
    return state.auth.role === 'admin';
  }

  function isQaOrAdmin() {
    return state.auth.role === 'qa' || state.auth.role === 'admin';
  }

  function getAuthPayload() {
    if (!state.auth.pin) return null;
    return {
      role: state.auth.role,
      staffId: state.auth.staffId,
      name: state.auth.name,
      pin: state.auth.pin
    };
  }

  function checkSiteGate() {
    let unlocked = false;
    try {
      unlocked = localStorage.getItem('patrol_site_unlocked') === '1' ||
        sessionStorage.getItem('patrol_site_unlocked') === '1';
    } catch (_) {}
    state.auth.siteUnlocked = unlocked;
    const gate = $('siteAuthGate');
    if (gate) {
      gate.hidden = unlocked;
      if (!unlocked) {
        setTimeout(function () {
          if ($('sitePasscodeInput')) $('sitePasscodeInput').focus();
        }, 120);
      }
    }
  }

  function lockSiteGate() {
    try {
      localStorage.removeItem('patrol_site_unlocked');
      sessionStorage.removeItem('patrol_site_unlocked');
    } catch (_) {}
    state.auth = { siteUnlocked: false, role: 'operator', staffId: '', name: '', pin: '' };
    closeModal('rolePinModal');
    renderRoleAccessUI();
    if (state.activeTab === 'settings') switchTab('form', true);
    if ($('sitePasscodeInput')) $('sitePasscodeInput').value = '';
    if ($('sitePasscodeError')) $('sitePasscodeError').hidden = true;
    if ($('siteAuthGate')) $('siteAuthGate').hidden = false;
    U.showToast('ล็อกหน้าจอเรียบร้อยแล้ว', 'success');
  }

  function openRolePinModal(defaultMode, onSuccessCallback) {
    state.pinModalMode = defaultMode === 'admin' ? 'admin' : 'qa';
    state.pendingAuthCallback = typeof onSuccessCallback === 'function' ? onSuccessCallback : null;

    // Populate supervisor dropdown
    const supSel = $('pinSupervisorSelect');
    const qaList = state.staff.filter(function (s) { return s.role === 'qa' || s.role === 'both' || s.role === 'admin'; });
    supSel.innerHTML = '<option value="">-- เลือกชื่อหัวหน้างาน --</option>' + qaList.map(function (s) {
      return '<option value="' + U.escapeHtml(s.id) + '">' + U.escapeHtml(s.name) + '</option>';
    }).join('');
    if (state.auth.role === 'qa' && state.auth.staffId) {
      supSel.value = state.auth.staffId;
    }

    syncPinModalModeUI();
    $('rolePinInput').value = '';
    $('rolePinError').hidden = true;
    $('btnRevertToOperator').hidden = (state.auth.role === 'operator');
    openModal('rolePinModal');
    setTimeout(function () { $('rolePinInput').focus(); }, 100);
  }

  function syncPinModalModeUI() {
    const isAdm = state.pinModalMode === 'admin';
    document.querySelectorAll('#pinModeTabs .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.pinMode === state.pinModalMode);
    });
    $('pinSupervisorField').hidden = isAdm;
    $('rolePinLabel').textContent = isAdm ? 'รหัส PIN ผู้ดูแลระบบ (Admin)' : 'รหัส PIN ประจำตัวหัวหน้างาน';
  }

  function renderRoleAccessUI() {
    const pill = $('btnRoleSwitch');
    const txt = $('roleStatusText');
    const lockIcon = $('settingsLockIcon');

    if (pill && txt) {
      pill.classList.remove('role-operator', 'role-qa', 'role-admin');
      if (state.auth.role === 'admin') {
        pill.classList.add('role-admin');
        txt.textContent = 'สิทธิ์: ผู้ดูแลระบบ (Admin)';
      } else if (state.auth.role === 'qa') {
        pill.classList.add('role-qa');
        txt.textContent = 'หัวหน้างาน: ' + (state.auth.name || 'QA');
      } else {
        pill.classList.add('role-operator');
        txt.textContent = 'สิทธิ์: พนักงาน';
      }
    }
    if (lockIcon) lockIcon.hidden = isAdmin();

    // Form Step 5 Supervisor section lock/unlock
    const lockedBox = $('formQaLockedBox');
    const unlockedBox = $('formQaUnlockedBox');
    const clearQaBtn = $('btnClearQaSig');
    if (lockedBox && unlockedBox) {
      const canQa = isQaOrAdmin();
      lockedBox.hidden = canQa;
      unlockedBox.hidden = !canQa;
      if (clearQaBtn) clearQaBtn.hidden = !canQa;

      const qaSel = $('qaInspectorSelect');
      if (qaSel) {
        if (state.auth.role === 'qa' && state.auth.staffId) {
          qaSel.value = state.auth.staffId;
          qaSel.disabled = true;
        } else {
          qaSel.disabled = false;
        }
      }
    }

    // Hide quick add staff & manage zone buttons from non-admins (or let them prompt)
    if ($('btnQuickAddStaff')) $('btnQuickAddStaff').hidden = !isAdmin();
    if ($('btnGoManageZones')) $('btnGoManageZones').hidden = !isAdmin();
  }

  function $(id) {
    return document.getElementById(id);
  }

  /* ==================== INITIALIZATION ==================== */
  async function init() {
    try {
      await DB.initAndSeed();
      await reloadAllData();

      // รองรับการส่งลิงก์พร้อม ?api=https://script.google.com/... เพื่อเชื่อมต่ออัตโนมัติบนมือถือพนักงาน
      try {
        const params = new URLSearchParams(window.location.search);
        const apiParam = params.get('api');
        if (apiParam && apiParam.indexOf('https://script.google.com/') === 0 && apiParam !== state.settings.gasWebAppUrl) {
          const updatedSet = Object.assign({}, state.settings, { gasWebAppUrl: apiParam.trim() });
          await DB.saveSettings(updatedSet);
          state.settings = updatedSet;
        }
      } catch (_) {}

      initSignaturePads();
      bindEvents();
      checkSiteGate();
      resetFormToDefault();
      initDashboardDefaults();
      renderAll();

      // หากเชื่อมต่อ Google Sheets ไว้แล้ว ให้เชื่อมต่อ/ซิงค์ข้อมูลตั้งต้นและดึงข้อมูลล่าสุดอัตโนมัติในพื้นหลัง
      if (state.settings.gasWebAppUrl) {
        Cloud.connectAndSync(state.settings.gasWebAppUrl)
          .then(async function () {
            await Cloud.syncPendingRecords();
            await reloadAllData();
            renderAll();
          })
          .catch(function (err) {
            console.warn('Auto cloud sync skipped (offline):', err.message);
          });
      }
    } catch (err) {
      console.error(err);
      U.showToast('เกิดข้อผิดพลาดในการเริ่มต้นระบบ: ' + err.message, 'error');
    }
  }

  async function reloadAllData() {
    const results = await Promise.all([
      DB.getZones(),
      DB.getStaff(),
      DB.getRecords(),
      DB.getSettings()
    ]);
    state.zones = results[0].sort(function (a, b) {
      return String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });
    });
    state.staff = results[1];
    state.records = results[2].sort(function (a, b) {
      const cmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (cmp !== 0) return cmp;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    state.settings = results[3];
  }

  function initSignaturePads() {
    state.recorderPad = U.createSignaturePad($('recorderSigCanvas'));
    state.qaPad = U.createSignaturePad($('qaSigCanvas'));
  }

  function initDashboardDefaults() {
    const now = new Date();
    const week = U.getWeekRange(now);
    state.periodAnchor = now;
    state.customStart = week.startStr;
    state.customEnd = week.endStr;
    $('customStartDate').value = state.customStart;
    $('customEndDate').value = state.customEnd;
  }

  function renderAll() {
    renderHeaderSettings();
    renderCloudStatusUI();
    renderStaffDropdowns();
    renderRoleAccessUI();
    renderZoneCards();
    renderChecklistUI();
    renderFilterDropdowns();
    updatePendingBadge();
    renderDashboard();
    renderRecordsList();
    renderZoneManagement();
    renderStaffManagement();
    populatePlantSettingsForm();
  }

  function renderCloudStatusUI() {
    const isConnected = Boolean(state.settings && state.settings.gasWebAppUrl);
    const pendingSyncs = state.records.filter(function (r) { return r.pendingSync; }).length;

    const pill = $('btnCloudStatus');
    const txt = $('cloudStatusText');
    const quickSyncBtn = $('btnQuickSync');

    if (pill && txt) {
      pill.classList.remove('cloud-offline', 'cloud-online', 'cloud-pending');
      if (!isConnected) {
        pill.classList.add('cloud-offline');
        txt.textContent = 'โหมดเครื่อง (Offline)';
      } else if (pendingSyncs > 0) {
        pill.classList.add('cloud-pending');
        txt.textContent = 'Google Sheets • รอซิงค์ ' + pendingSyncs;
      } else {
        pill.classList.add('cloud-online');
        txt.textContent = 'Google Sheets ออนไลน์';
      }
    }
    if (quickSyncBtn) quickSyncBtn.hidden = !isConnected;

    const banner = $('gasStatusBanner');
    const bTitle = $('gasBannerTitle');
    const bSub = $('gasBannerSub');
    const sheetLink = $('gasSheetLink');
    const urlInput = $('gasUrlInput');

    if (urlInput && document.activeElement !== urlInput) {
      urlInput.value = state.settings.gasWebAppUrl || '';
    }
    if (banner && bTitle && bSub) {
      banner.classList.toggle('gas-banner-on', isConnected);
      banner.classList.toggle('gas-banner-off', !isConnected);
      if (isConnected) {
        bTitle.textContent = 'เชื่อมต่อ Google Sheets แล้ว' + (state.settings.sheetName ? ' (' + state.settings.sheetName + ')' : '');
        bSub.textContent = pendingSyncs > 0
          ? ('มีรายการค้างส่งขึ้น Google Sheet จำนวน ' + pendingSyncs + ' รายการ กดปุ่มส่งรายการค้างซิงค์ได้เลย')
          : 'ทุกการบันทึกใหม่ รูปก่อน-หลัง ลายเซ็น การตรวจรับรอง และโซนจะซิงค์ลง Google Sheet อัตโนมัติ';
      } else {
        bTitle.textContent = 'ยังไม่ได้เชื่อมต่อ Google Sheets';
        bSub.textContent = 'ขณะนี้ระบบบันทึกข้อมูลไว้ในเครื่องนี้เท่านั้น วาง Apps Script Web App URL ด้านล่างเพื่อเริ่มเชื่อมต่อ';
      }
    }
    if (sheetLink) {
      if (isConnected && state.settings.sheetUrl) {
        sheetLink.href = state.settings.sheetUrl;
        sheetLink.hidden = false;
      } else {
        sheetLink.hidden = true;
      }
    }

    if ($('btnPullGas')) $('btnPullGas').hidden = !isConnected;
    if ($('btnDisconnectGas')) $('btnDisconnectGas').hidden = !isConnected;
    if ($('btnPushAllLocalGas')) $('btnPushAllLocalGas').hidden = !(isConnected && state.records.length > 0);
    if ($('btnPushPendingGas')) {
      $('btnPushPendingGas').hidden = !(isConnected && pendingSyncs > 0);
      if ($('pendingSyncCount')) $('pendingSyncCount').textContent = String(pendingSyncs);
    }
  }

  function renderHeaderSettings() {
    $('headerPlantName').textContent = state.settings.plantName || App.DEFAULT_SETTINGS.plantName;
    const rev = state.settings.docRev ? ' (' + state.settings.docRev + ')' : '';
    $('headerDocCode').textContent = (state.settings.docCode || 'FM-QA-CLN-001') + rev;
  }

  function updatePendingBadge() {
    const pendingCount = state.records.filter(function (r) {
      return r.qaStatus === 'pending';
    }).length;
    const badge = $('pendingBadge');
    if (pendingCount > 0) {
      badge.textContent = String(pendingCount);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  /* ==================== TAB NAVIGATION ==================== */
  function switchTab(tabName, bypassAuth) {
    if (tabName === 'settings' && !bypassAuth && !isAdmin()) {
      openRolePinModal('admin', function () {
        switchTab('settings', true);
      });
      return;
    }
    state.activeTab = tabName;
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.id === 'tab-' + tabName);
    });

    if (tabName === 'form') {
      renderZoneCards();
      renderStaffDropdowns();
    } else if (tabName === 'dashboard') {
      renderDashboard();
    } else if (tabName === 'records') {
      renderRecordsList();
    } else if (tabName === 'settings') {
      renderZoneManagement();
      renderStaffManagement();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ==================== TAB 1: FORM RENDERING & LOGIC ==================== */
  function renderStaffDropdowns() {
    const recSel = $('recorderSelect');
    const qaSel = $('qaInspectorSelect');
    const prevRec = recSel.value;
    const prevQa = qaSel.value;

    const operators = state.staff.filter(function (s) { return s.role !== 'qa'; });
    const qaInspectors = state.staff.filter(function (s) { return s.role === 'qa' || s.role === 'both'; });

    let recHtml = '<option value="">-- เลือกรายชื่อผู้บันทึก --</option>';
    const recList = operators.length ? operators : state.staff;
    recList.forEach(function (s) {
      recHtml += '<option value="' + U.escapeHtml(s.id) + '">' + U.escapeHtml(s.name) + '</option>';
    });
    recSel.innerHTML = recHtml;
    if (prevRec) recSel.value = prevRec;

    // Show quick-select chips only when list is compact (<= 8); for 14+ staff, keep clean dropdown
    const chipsContainer = $('recorderChips');
    chipsContainer.innerHTML = '';
    if (recList.length <= 8) {
      recList.forEach(function (s) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip' + (recSel.value === s.id ? ' active' : '');
        btn.textContent = s.name;
        btn.dataset.staffId = s.id;
        btn.addEventListener('click', function () {
          recSel.value = s.id;
          syncRecorderChipHighlight();
        });
        chipsContainer.appendChild(btn);
      });
    }

    let qaHtml = '<option value="">-- เลือกผู้ตรวจรับรอง (หัวหน้างาน) --</option>';
    (qaInspectors.length ? qaInspectors : state.staff).forEach(function (s) {
      qaHtml += '<option value="' + U.escapeHtml(s.id) + '">' + U.escapeHtml(s.name) + '</option>';
    });
    qaSel.innerHTML = qaHtml;
    if (prevQa) qaSel.value = prevQa;
  }

  function syncRecorderChipHighlight() {
    const val = $('recorderSelect').value;
    document.querySelectorAll('#recorderChips .chip').forEach(function (ch) {
      ch.classList.toggle('active', ch.dataset.staffId === val);
    });
  }

  function updateThaiDatePreview() {
    const ymd = $('cleanDate').value;
    $('thaiDatePreview').textContent = ymd ? U.formatThaiDate(ymd, true) : '';
  }

  function renderZoneCards() {
    const sel = $('zoneSelect');
    if (!sel) return;
    const activeZones = state.zones.filter(function (z) { return z.active !== false; });
    const countLbl = $('zoneCountLabel');
    if (countLbl) {
      countLbl.textContent = activeZones.length + ' โซน';
    }

    let html = '<option value="">-- กรุณาเลือกโซนทำความสะอาด (' + activeZones.length + ' โซน) --</option>';
    activeZones.forEach(function (z) {
      html += '<option value="' + U.escapeHtml(z.id) + '">' + U.escapeHtml(z.code + ' - ' + z.name) + '</option>';
    });
    sel.innerHTML = html;

    if (state.selectedZoneId && activeZones.some(function (z) { return z.id === state.selectedZoneId; })) {
      sel.value = state.selectedZoneId;
    } else {
      sel.value = '';
    }
  }

  function selectZone(zoneId, preCheckedSubAreas) {
    state.selectedZoneId = zoneId || '';
    $('selectedZoneId').value = state.selectedZoneId;
    if ($('zoneSelect')) $('zoneSelect').value = state.selectedZoneId;

    const zone = state.zones.find(function (z) { return z.id === zoneId; });
    const subBox = $('subAreaBox');
    if (!zone) {
      subBox.hidden = true;
      return;
    }

    subBox.hidden = false;
    $('selectedZoneLabel').textContent = zone.code + ' - ' + zone.name;

    const riskInfo = App.RISK_LABELS[zone.risk] || App.RISK_LABELS.basic;
    const metaEl = $('selectedZoneMeta');
    if (metaEl) {
      metaEl.innerHTML =
        '<span class="zone-code">' + U.escapeHtml(zone.code) + '</span>' +
        '<span class="risk-badge ' + riskInfo.className + '">' + U.escapeHtml(riskInfo.label) + '</span>' +
        '<span class="small muted">ความถี่: ' + U.escapeHtml(zone.frequency || 'ประจำวัน') + '</span>' +
        (zone.colorTool ? '<span class="small muted">• อุปกรณ์: ' + U.escapeHtml(zone.colorTool) + '</span>' : '');
    }

    const chipsWrap = $('subAreaChips');
    const subs = zone.subAreas && zone.subAreas.length ? zone.subAreas : ['พื้นที่ทั่วไปทั้งหมดในโซน'];

    chipsWrap.innerHTML = subs.map(function (sa) {
      const checked = Array.isArray(preCheckedSubAreas) ? preCheckedSubAreas.indexOf(sa) >= 0 : true;
      return `
        <label class="sub-chip ${checked ? 'checked' : ''}">
          <input type="checkbox" name="subArea" value="${U.escapeHtml(sa)}" ${checked ? 'checked' : ''} />
          <span>${U.escapeHtml(sa)}</span>
        </label>
      `;
    }).join('');

    chipsWrap.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        cb.closest('.sub-chip').classList.toggle('checked', cb.checked);
      });
    });
  }

  function getSelectedSubAreas() {
    const arr = [];
    document.querySelectorAll('#subAreaChips input[type="checkbox"]:checked').forEach(function (cb) {
      arr.push(cb.value);
    });
    return arr;
  }

  /* ---- Photos ---- */
  function renderPhotoGrid(type) {
    const photos = type === 'before' ? state.beforePhotos : state.afterPhotos;
    const grid = $(type === 'before' ? 'beforePhotoGrid' : 'afterPhotoGrid');
    const countEl = $(type === 'before' ? 'beforeCount' : 'afterCount');

    countEl.textContent = photos.length + ' รูป';
    if (photos.length === 0) {
      grid.innerHTML = '<div class="photo-empty">' + (type === 'before' ? 'ยังไม่มีรูปภาพก่อนทำความสะอาด' : 'ยังไม่มีรูปภาพหลังทำความสะอาด') + '</div>';
      return;
    }

    grid.innerHTML = photos.map(function (src, idx) {
      return `
        <div class="photo-thumb">
          <img src="${src}" alt="${type === 'before' ? 'รูปก่อนทำความสะอาด' : 'รูปหลังทำความสะอาด'} ${idx + 1}" data-preview-idx="${idx}" />
          <button type="button" class="photo-remove" data-remove-type="${type}" data-remove-idx="${idx}" title="ลบรูปนี้">&times;</button>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('img').forEach(function (img) {
      img.addEventListener('click', function () {
        openLightbox(img.src, img.alt);
      });
    });

    grid.querySelectorAll('.photo-remove').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const idx = Number(btn.dataset.removeIdx);
        if (type === 'before') {
          state.beforePhotos.splice(idx, 1);
        } else {
          state.afterPhotos.splice(idx, 1);
        }
        renderPhotoGrid(type);
      });
    });
  }

  async function handlePhotoFiles(fileList, type) {
    if (!fileList || fileList.length === 0) return;
    const targetArr = type === 'before' ? state.beforePhotos : state.afterPhotos;
    const maxPhotos = 6;
    const zone = state.zones.find(function (z) { return z.id === state.selectedZoneId; });
    const zoneLabel = zone ? (zone.code + ' ' + zone.name) : 'Patrol Cleaning Program';
    const watermark = $('watermarkToggle').checked;
    const dateStr = $('cleanDate').value;

    let added = 0;
    for (let i = 0; i < fileList.length; i++) {
      if (targetArr.length >= maxPhotos) {
        U.showToast('แนบรูปได้สูงสุดฝั่งละ ' + maxPhotos + ' รูป', 'warn');
        break;
      }
      try {
        const dataUrl = await U.processPhotoFile(fileList[i], {
          type: type,
          watermark: watermark,
          zoneLabel: zoneLabel,
          dateStr: dateStr
        });
        targetArr.push(dataUrl);
        added++;
      } catch (err) {
        U.showToast(err.message || 'ไม่สามารถประมวลผลรูปภาพได้', 'error');
      }
    }
    if (added > 0) {
      renderPhotoGrid(type);
      U.showToast('เพิ่มรูปภาพ' + (type === 'before' ? 'ก่อน' : 'หลัง') + 'ทำความสะอาด ' + added + ' รูปแล้ว', 'success');
    }
  }

  /* ---- Checklist ---- */
  function renderChecklistUI() {
    const container = $('checklistContainer');
    container.innerHTML = App.CHECKLIST_GROUPS.map(function (grp) {
      const itemsHtml = grp.items.map(function (item) {
        const val = state.checklistState[item.id] || '';
        return `
          <div class="checklist-item ${val === 'fail' ? 'state-fail' : ''}" data-item-id="${item.id}">
            <div class="check-text">
              <div class="check-title">${item.id}. ${U.escapeHtml(item.title)}</div>
              <div class="check-desc">${U.escapeHtml(item.desc)}</div>
            </div>
            <div class="check-actions">
              <button type="button" class="check-btn ${val === 'pass' ? 'active' : ''}" data-id="${item.id}" data-val="pass">ผ่าน</button>
              <button type="button" class="check-btn ${val === 'fail' ? 'active' : ''}" data-id="${item.id}" data-val="fail">ไม่ผ่าน</button>
              <button type="button" class="check-btn ${val === 'na' ? 'active' : ''}" data-id="${item.id}" data-val="na">N/A</button>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="checklist-group">
          <div class="checklist-group-head">
            <span class="checklist-group-title">${U.escapeHtml(grp.title)}</span>
            <span class="std-ref">${U.escapeHtml(grp.reference)}</span>
          </div>
          ${itemsHtml}
        </div>
      `;
    }).join('');

    container.querySelectorAll('.check-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.dataset.id;
        const val = btn.dataset.val;
        state.checklistState[id] = val;
        updateChecklistRowVisual(id);
        updateLiveCompliance();
      });
    });

    updateLiveCompliance();
  }

  function updateChecklistRowVisual(itemId) {
    const row = document.querySelector('.checklist-item[data-item-id="' + itemId + '"]');
    if (!row) return;
    const val = state.checklistState[itemId] || '';
    row.classList.toggle('state-fail', val === 'fail');
    row.querySelectorAll('.check-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.val === val);
    });
  }

  function computeChecklistStats(map) {
    let pass = 0, fail = 0, na = 0, unanswered = 0;
    App.ALL_CHECKLIST_ITEMS.forEach(function (it) {
      const v = map[it.id];
      if (v === 'pass') pass++;
      else if (v === 'fail') fail++;
      else if (v === 'na') na++;
      else unanswered++;
    });
    const evaluated = pass + fail;
    const compliance = evaluated > 0 ? Math.round((pass / evaluated) * 100) : 0;
    return { pass: pass, fail: fail, na: na, unanswered: unanswered, evaluated: evaluated, compliance: compliance };
  }

  function updateLiveCompliance() {
    const st = computeChecklistStats(state.checklistState);
    const bar = $('liveComplianceBar');
    const txt = $('liveComplianceText');
    const summary = $('liveChecklistSummary');

    summary.textContent = 'ผ่าน ' + st.pass + ' • ไม่ผ่าน ' + st.fail + ' • N/A ' + st.na + (st.unanswered > 0 ? ' • ยังไม่เลือก ' + st.unanswered : '');
    if (st.evaluated === 0) {
      txt.textContent = 'ยังไม่ได้ประเมิน';
      bar.style.width = '0%';
      bar.style.background = '#94a3b8';
    } else {
      txt.textContent = st.compliance + '%' + (st.fail === 0 ? ' (ผ่านเกณฑ์มาตรฐาน)' : ' (พบข้อบกพร่อง ' + st.fail + ' ข้อ)');
      bar.style.width = st.compliance + '%';
      bar.style.background = st.compliance >= 95 ? '#15803d' : (st.compliance >= 80 ? '#d97706' : '#be123c');
    }

    // Show CAR box automatically when any checklist item fails
    $('carSection').hidden = st.fail === 0;
  }

  function resetFormToDefault() {
    state.editingId = null;
    $('editingRecordId').value = '';
    $('formTitle').textContent = 'แบบฟอร์มบันทึกการทำความสะอาดอาคารผลิต';
    $('btnSaveRecordText').textContent = 'บันทึกข้อมูลการทำความสะอาด';
    $('btnCancelEdit').hidden = true;

    const todayStr = U.toYMD(new Date());
    $('cleanDate').value = todayStr;
    updateThaiDatePreview();

    const nowHM = U.getNowTimeHM();
    $('startTime').value = nowHM;
    $('endTime').value = nowHM;

    // Shift default
    setShiftValue('กะเช้า (06:00-14:00)');

    state.selectedZoneId = '';
    $('selectedZoneId').value = '';
    $('subAreaBox').hidden = true;
    renderZoneCards();

    state.beforePhotos = [];
    state.afterPhotos = [];
    renderPhotoGrid('before');
    renderPhotoGrid('after');

    state.checklistState = {};
    renderChecklistUI();

    $('carIssue').value = '';
    $('carAction').value = '';
    $('carOwner').value = '';
    $('carStatus').value = 'แก้ไขแล้ว รอตรวจซ้ำ';
    $('generalNotes').value = '';
    $('qaStatusSelect').value = 'pending';
    $('qaInspectorSelect').value = '';

    if (state.recorderPad) state.recorderPad.clear();
    if (state.qaPad) state.qaPad.clear();
  }

  function setShiftValue(val) {
    $('shiftInput').value = val;
    document.querySelectorAll('#shiftSelector .seg-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.value === val);
    });
  }

  function loadRecordIntoForm(rec) {
    state.editingId = rec.id;
    $('editingRecordId').value = rec.id;
    $('formTitle').textContent = 'แก้ไขบันทึกการทำความสะอาด (' + rec.zoneCode + ' • ' + U.formatThaiDate(rec.date) + ')';
    $('btnSaveRecordText').textContent = 'บันทึกการแก้ไข';
    $('btnCancelEdit').hidden = false;

    $('recorderSelect').value = rec.recorderId || '';
    syncRecorderChipHighlight();
    setShiftValue(rec.shift || 'กะเช้า (06:00-14:00)');
    $('cleanDate').value = rec.date || U.toYMD(new Date());
    updateThaiDatePreview();
    $('startTime').value = rec.startTime || '';
    $('endTime').value = rec.endTime || '';

    selectZone(rec.zoneId, rec.subAreas || []);
    $('cleaningTypeSelect').value = rec.cleaningType || 'ทำความสะอาดประจำวัน (Daily Cleaning)';

    state.beforePhotos = (rec.beforePhotos || []).slice();
    state.afterPhotos = (rec.afterPhotos || []).slice();
    renderPhotoGrid('before');
    renderPhotoGrid('after');

    state.checklistState = Object.assign({}, rec.checklist || {});
    renderChecklistUI();

    if (rec.car) {
      $('carIssue').value = rec.car.issue || '';
      $('carAction').value = rec.car.action || '';
      $('carOwner').value = rec.car.owner || '';
      $('carStatus').value = rec.car.status || 'แก้ไขแล้ว รอตรวจซ้ำ';
    } else {
      $('carIssue').value = '';
      $('carAction').value = '';
      $('carOwner').value = '';
    }

    $('generalNotes').value = rec.notes || '';
    $('qaStatusSelect').value = rec.qaStatus || 'pending';
    $('qaInspectorSelect').value = rec.qaInspectorId || '';

    if (state.recorderPad) state.recorderPad.fromDataURL(rec.recorderSignature || '');
    if (state.qaPad) state.qaPad.fromDataURL(rec.qaSignature || '');

    switchTab('form');
  }

  async function handleFormSubmit(e) {
    e.preventDefault();

    const recorderId = $('recorderSelect').value;
    const dateStr = $('cleanDate').value;
    const zoneId = state.selectedZoneId;

    if (!recorderId) {
      U.showToast('กรุณาเลือกชื่อผู้บันทึก', 'warn');
      $('recorderSelect').focus();
      return;
    }
    if (!dateStr) {
      U.showToast('กรุณาเลือกวันที่ทำความสะอาด', 'warn');
      $('cleanDate').focus();
      return;
    }
    if (!zoneId) {
      U.showToast('กรุณาเลือกโซนพื้นที่ทำความสะอาด', 'warn');
      $('zoneSelect').focus();
      return;
    }

    const stats = computeChecklistStats(state.checklistState);
    if (stats.unanswered === App.ALL_CHECKLIST_ITEMS.length) {
      U.showToast('กรุณาประเมิน Checklist มาตรฐาน GHP / FSSC 22000 อย่างน้อย 1 ข้อ', 'warn');
      return;
    }
    if (stats.unanswered > 0) {
      const proceed = confirm('ยังมีหัวข้อ Checklist ที่ยังไม่ได้เลือกอีก ' + stats.unanswered + ' ข้อ ต้องการบันทึกเลยหรือไม่?');
      if (!proceed) return;
    }

    let carData = null;
    if (stats.fail > 0) {
      const issue = $('carIssue').value.trim();
      const action = $('carAction').value.trim();
      if (!issue || !action) {
        U.showToast('พบหัวข้อไม่ผ่านเกณฑ์ กรุณากรอกรายละเอียดจุดบกพร่องและการแก้ไขเบื้องต้น (CAR)', 'warn');
        $('carIssue').focus();
        return;
      }
      carData = {
        issue: issue,
        action: action,
        owner: $('carOwner').value.trim(),
        status: $('carStatus').value
      };
    }

    const staffObj = state.staff.find(function (s) { return s.id === recorderId; });
    const zoneObj = state.zones.find(function (z) { return z.id === zoneId; });
    const canApprove = isQaOrAdmin();
    const qaStatus = canApprove ? $('qaStatusSelect').value : 'pending';
    const qaInspectorId = canApprove
      ? (state.auth.role === 'qa' ? state.auth.staffId : $('qaInspectorSelect').value)
      : '';
    const qaObj = state.staff.find(function (s) { return s.id === qaInspectorId; });

    if (canApprove && qaStatus !== 'pending' && !qaInspectorId) {
      U.showToast('กรุณาเลือกชื่อผู้ตรวจรับรอง (หัวหน้างาน)', 'warn');
      return;
    }

    const existing = state.editingId ? state.records.find(function (r) { return r.id === state.editingId; }) : null;
    const nowIso = new Date().toISOString();

    const record = {
      id: existing ? existing.id : ('rec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
      date: dateStr,
      startTime: $('startTime').value,
      endTime: $('endTime').value,
      shift: $('shiftInput').value,
      recorderId: recorderId,
      recorderName: staffObj ? staffObj.name : 'ไม่ระบุ',
      zoneId: zoneId,
      zoneCode: zoneObj ? zoneObj.code : '-',
      zoneName: zoneObj ? zoneObj.name : 'โซนที่ถูกลบ',
      zoneRisk: zoneObj ? zoneObj.risk : 'basic',
      subAreas: getSelectedSubAreas(),
      cleaningType: $('cleaningTypeSelect').value,
      beforePhotos: state.beforePhotos.slice(),
      afterPhotos: state.afterPhotos.slice(),
      checklist: Object.assign({}, state.checklistState),
      passCount: stats.pass,
      failCount: stats.fail,
      naCount: stats.na,
      compliance: stats.compliance,
      car: carData,
      notes: $('generalNotes').value.trim(),
      recorderSignature: state.recorderPad ? state.recorderPad.toDataURL() : '',
      qaStatus: qaStatus,
      qaInspectorId: qaInspectorId,
      qaInspectorName: qaObj ? qaObj.name : '',
      qaSignature: (canApprove && state.qaPad) ? state.qaPad.toDataURL() : '',
      qaVerifiedAt: qaStatus !== 'pending' ? (existing && existing.qaVerifiedAt ? existing.qaVerifiedAt : nowIso) : '',
      qaRemark: existing ? (existing.qaRemark || '') : '',
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso
    };

    const saveBtn = $('btnSaveRecord');
    const saveTxt = $('btnSaveRecordText');
    const origTxt = saveTxt.textContent;
    saveBtn.disabled = true;
    saveTxt.textContent = state.settings.gasWebAppUrl ? 'กำลังบันทึกลง Google Sheets...' : 'กำลังบันทึก...';

    try {
      await DB.saveRecord(record);
      let syncNote = '';
      if (state.settings.gasWebAppUrl) {
        const syncRes = await Cloud.pushRecordToCloud(record, getAuthPayload());
        syncNote = syncRes.synced
          ? ' และซิงค์ลง Google Sheets เรียบร้อยแล้ว!'
          : ' ในเครื่องแล้ว (รอซิงค์ Google Sheets: ' + (syncRes.error || 'ไม่มีสัญญาณเน็ต') + ')';
      }
      await reloadAllData();
      renderCloudStatusUI();
      updatePendingBadge();
      renderFilterDropdowns();
      U.showToast((existing ? 'อัปเดตบันทึกเรียบร้อย' : 'บันทึกข้อมูลการทำความสะอาดเรียบร้อย') + syncNote, 'success');
      resetFormToDefault();
      switchTab('dashboard');
    } catch (err) {
      console.error(err);
      U.showToast('บันทึกข้อมูลไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      saveBtn.disabled = false;
      saveTxt.textContent = origTxt;
    }
  }

  /* ==================== TAB 2: DASHBOARD & REPORTS ==================== */
  function renderFilterDropdowns() {
    const zoneOptions = '<option value="all">ทุกโซนพื้นที่</option>' + state.zones.map(function (z) {
      return '<option value="' + U.escapeHtml(z.id) + '">' + U.escapeHtml(z.code + ' ' + z.name) + '</option>';
    }).join('');

    const dashZone = $('dashZoneFilter');
    const recZone = $('recZoneFilter');
    const prevDashZ = dashZone.value;
    const prevRecZ = recZone.value;
    dashZone.innerHTML = zoneOptions;
    recZone.innerHTML = zoneOptions;
    if (prevDashZ) dashZone.value = prevDashZ;
    if (prevRecZ) recZone.value = prevRecZ;

    const dashStaff = $('dashStaffFilter');
    const prevStaff = dashStaff.value;
    dashStaff.innerHTML = '<option value="all">ผู้บันทึกทุกคน</option>' + state.staff.map(function (s) {
      return '<option value="' + U.escapeHtml(s.id) + '">' + U.escapeHtml(s.name) + '</option>';
    }).join('');
    if (prevStaff) dashStaff.value = prevStaff;
  }

  function getActivePeriodBounds() {
    if (state.reportMode === 'weekly') {
      return U.getWeekRange(state.periodAnchor);
    }
    if (state.reportMode === 'monthly') {
      return U.getMonthRange(state.periodAnchor);
    }
    if (state.reportMode === 'custom') {
      const s = $('customStartDate').value || U.toYMD(new Date());
      const e = $('customEndDate').value || s;
      return {
        startStr: s <= e ? s : e,
        endStr: s <= e ? e : s,
        label: U.formatThaiDate(s) + ' – ' + U.formatThaiDate(e)
      };
    }
    // all
    return {
      startStr: '',
      endStr: '',
      label: 'ข้อมูลทั้งหมดตั้งแต่เริ่มต้น'
    };
  }

  function getDashboardFilteredRecords() {
    const bounds = getActivePeriodBounds();
    const zoneFilter = $('dashZoneFilter').value;
    const staffFilter = $('dashStaffFilter').value;
    const statusFilter = $('dashStatusFilter').value;

    return state.records.filter(function (r) {
      if (bounds.startStr && r.date < bounds.startStr) return false;
      if (bounds.endStr && r.date > bounds.endStr) return false;
      if (zoneFilter !== 'all' && r.zoneId !== zoneFilter) return false;
      if (staffFilter !== 'all' && r.recorderId !== staffFilter) return false;
      if (statusFilter === 'pass' && r.failCount > 0) return false;
      if (statusFilter === 'fail' && r.failCount === 0) return false;
      if (statusFilter === 'pending' && r.qaStatus !== 'pending') return false;
      if (statusFilter === 'approved' && r.qaStatus !== 'approved') return false;
      if (statusFilter === 'rejected' && r.qaStatus !== 'rejected') return false;
      return true;
    });
  }

  function renderDashboard() {
    const bounds = getActivePeriodBounds();
    $('currentPeriodLabel').textContent = bounds.label;
    $('periodNavControls').hidden = (state.reportMode === 'custom' || state.reportMode === 'all');
    $('customRangeControls').hidden = state.reportMode !== 'custom';

    const filtered = getDashboardFilteredRecords();
    const activeZones = state.zones.filter(function (z) { return z.active !== false; });

    // 1. KPIs
    const total = filtered.length;
    const avgComp = total > 0
      ? Math.round(filtered.reduce(function (s, r) { return s + (r.compliance || 0); }, 0) / total)
      : 0;
    const coveredSet = {};
    filtered.forEach(function (r) { coveredSet[r.zoneId] = true; });
    const coveredCount = activeZones.filter(function (z) { return coveredSet[z.id]; }).length;
    const carCount = filtered.filter(function (r) { return r.failCount > 0; }).length;
    const pendingCount = filtered.filter(function (r) { return r.qaStatus === 'pending'; }).length;

    $('kpiTotalRecords').textContent = String(total);
    $('kpiTotalSub').textContent = state.reportMode === 'weekly' ? 'รายการในสัปดาห์นี้' : (state.reportMode === 'monthly' ? 'รายการในเดือนนี้' : 'รายการในช่วงที่เลือก');
    $('kpiAvgCompliance').textContent = total > 0 ? (avgComp + '%') : '-';
    $('kpiComplianceSub').textContent = total === 0 ? 'ยังไม่มีข้อมูลประเมิน' : (avgComp >= 95 ? 'ผ่านเป้าหมายมาตรฐาน (>= 95%)' : 'ต่ำกว่าเป้าหมาย 95% ควรทบทวน');
    $('kpiZoneCoverage').textContent = coveredCount + '/' + activeZones.length;
    $('kpiZoneCoverageSub').textContent = activeZones.length > 0 ? ('ครอบคลุม ' + Math.round((coveredCount / activeZones.length) * 100) + '% ของโซนที่ใช้งาน') : '-';
    $('kpiIssuesCount').textContent = carCount + ' / ' + pendingCount;

    // 2. Zone Chart Data
    const zoneStats = activeZones.map(function (z) {
      const zRecs = filtered.filter(function (r) { return r.zoneId === z.id; });
      const avg = zRecs.length > 0
        ? Math.round(zRecs.reduce(function (s, r) { return s + (r.compliance || 0); }, 0) / zRecs.length)
        : 0;
      return { code: z.code, name: z.name, count: zRecs.length, avgCompliance: avg };
    });
    App.Charts.renderZoneChart($('zoneChartCanvas'), zoneStats);

    // 3. Trend Chart Data
    const trendBuckets = buildTrendBuckets(filtered, bounds);
    App.Charts.renderTrendChart($('trendChartCanvas'), trendBuckets);

    // 4. Coverage Matrix
    renderCoverageMatrix(filtered, activeZones, bounds);

    // 5. Top Non-Conformities
    renderTopIssues(filtered);

    // 6. Recent Records in Period
    renderDashRecent(filtered);
  }

  function buildTrendBuckets(records, bounds) {
    if (state.reportMode === 'weekly') {
      const days = U.listDatesBetween(bounds.startStr, bounds.endStr);
      return days.map(function (d) {
        const dayRecs = records.filter(function (r) { return r.date === d.ymd; });
        return {
          label: d.dayShort + ' ' + d.dayNum,
          passCount: dayRecs.filter(function (r) { return r.failCount === 0; }).length,
          carCount: dayRecs.filter(function (r) { return r.failCount > 0; }).length
        };
      });
    }

    if (state.reportMode === 'monthly') {
      const days = U.listDatesBetween(bounds.startStr, bounds.endStr);
      return days.map(function (d) {
        const dayRecs = records.filter(function (r) { return r.date === d.ymd; });
        return {
          label: String(d.dayNum),
          passCount: dayRecs.filter(function (r) { return r.failCount === 0; }).length,
          carCount: dayRecs.filter(function (r) { return r.failCount > 0; }).length
        };
      });
    }

    // Custom or All: group by date (or month if > 35 unique dates)
    const byDate = {};
    records.forEach(function (r) {
      if (!byDate[r.date]) byDate[r.date] = { passCount: 0, carCount: 0 };
      if (r.failCount > 0) byDate[r.date].carCount++;
      else byDate[r.date].passCount++;
    });
    const keys = Object.keys(byDate).sort();
    return keys.slice(-24).map(function (k) {
      const dt = U.parseYMD(k);
      return {
        label: dt.getDate() + '/' + (dt.getMonth() + 1),
        passCount: byDate[k].passCount,
        carCount: byDate[k].carCount
      };
    });
  }

  function renderCoverageMatrix(records, activeZones, bounds) {
    const wrap = $('coverageMatrixContainer');
    if (activeZones.length === 0) {
      wrap.innerHTML = '<p class="muted small">ยังไม่มีโซนพื้นที่</p>';
      return;
    }

    let columns = [];
    if (state.reportMode === 'weekly') {
      columns = U.listDatesBetween(bounds.startStr, bounds.endStr).map(function (d) {
        return {
          label: d.dayShort + '<br>' + d.dayNum + ' ' + d.monthShort,
          match: function (r) { return r.date === d.ymd; }
        };
      });
    } else if (state.reportMode === 'monthly') {
      // Group into 5 weeks of month: 1-7, 8-14, 15-21, 22-28, 29-end
      const endDay = U.parseYMD(bounds.endStr).getDate();
      const ranges = [
        [1, 7], [8, 14], [15, 21], [22, 28]
      ];
      if (endDay >= 29) ranges.push([29, endDay]);
      columns = ranges.map(function (rg, i) {
        return {
          label: 'สัปดาห์ ' + (i + 1) + '<br>(' + rg[0] + '-' + rg[1] + ')',
          match: function (r) {
            const d = U.parseYMD(r.date).getDate();
            return d >= rg[0] && d <= rg[1];
          }
        };
      });
    } else {
      // Last 7 days or custom range up to 14 days
      const endRef = bounds.endStr ? U.parseYMD(bounds.endStr) : new Date();
      const startRef = bounds.startStr ? U.parseYMD(bounds.startStr) : new Date(endRef.getTime() - 6 * 86400000);
      const allDays = U.listDatesBetween(U.toYMD(startRef), U.toYMD(endRef));
      const sliceDays = allDays.slice(-14);
      columns = sliceDays.map(function (d) {
        return {
          label: d.dayNum + '/' + (U.parseYMD(d.ymd).getMonth() + 1),
          match: function (r) { return r.date === d.ymd; }
        };
      });
    }

    let html = '<table class="matrix-table"><thead><tr><th class="zone-col">โซนพื้นที่ทำความสะอาด</th>';
    columns.forEach(function (c) {
      html += '<th>' + c.label + '</th>';
    });
    html += '<th>รวม</th></tr></thead><tbody>';

    activeZones.forEach(function (z) {
      const zRecs = records.filter(function (r) { return r.zoneId === z.id; });
      html += '<tr><td class="zone-col" title="' + U.escapeHtml(z.code + ' ' + z.name) + '"><strong>' + U.escapeHtml(z.code) + '</strong> ' + U.escapeHtml(z.name) + '</td>';
      columns.forEach(function (c) {
        const hits = zRecs.filter(c.match);
        if (hits.length === 0) {
          html += '<td><span class="matrix-cell-pill cell-empty">&minus;</span></td>';
        } else {
          const hasFail = hits.some(function (h) { return h.failCount > 0; });
          html += '<td><span class="matrix-cell-pill ' + (hasFail ? 'cell-fail' : 'cell-pass') + '">' + hits.length + (hasFail ? '!' : '&#10003;') + '</span></td>';
        }
      });
      html += '<td><strong>' + zRecs.length + '</strong></td></tr>';
    });

    html += '</tbody></table>';
    wrap.innerHTML = html;
  }

  function renderTopIssues(records) {
    const wrap = $('topIssuesList');
    const counts = {};
    records.forEach(function (r) {
      if (!r.checklist) return;
      Object.keys(r.checklist).forEach(function (id) {
        if (r.checklist[id] === 'fail') {
          counts[id] = (counts[id] || 0) + 1;
        }
      });
    });

    const sorted = Object.keys(counts)
      .map(function (id) {
        const meta = App.ALL_CHECKLIST_ITEMS.find(function (x) { return x.id === id; });
        return {
          id: id,
          title: meta ? meta.title : id,
          ref: meta ? meta.reference : '',
          count: counts[id]
        };
      })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 5);

    if (sorted.length === 0) {
      wrap.innerHTML = '<div class="empty-state" style="padding:20px;">ไม่พบหัวข้อที่ไม่ผ่านมาตรฐานในช่วงเวลานี้ เยี่ยมมาก!</div>';
      return;
    }

    wrap.innerHTML = sorted.map(function (it) {
      return `
        <div class="issue-row">
          <div class="issue-row-top">
            <span>${U.escapeHtml(it.id + '. ' + it.title)}</span>
            <span class="issue-count-pill">ไม่ผ่าน ${it.count} ครั้ง</span>
          </div>
          <div class="small muted">${U.escapeHtml(it.ref)}</div>
        </div>
      `;
    }).join('');
  }

  function renderDashRecent(records) {
    const wrap = $('dashRecentList');
    if (records.length === 0) {
      wrap.innerHTML = `
        <div class="empty-state" style="padding:22px;">
          <p>ยังไม่มีบันทึกการทำความสะอาดในช่วงเวลานี้</p>
          <div style="margin-top:12px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="btnEmptyGoForm">+ บันทึกรายการใหม่</button>
            <button type="button" class="btn btn-outline btn-sm" id="btnEmptyLoadDemo">โหลดข้อมูลตัวอย่างเพื่อดูรายงาน</button>
          </div>
        </div>
      `;
      const b1 = $('btnEmptyGoForm');
      const b2 = $('btnEmptyLoadDemo');
      if (b1) b1.addEventListener('click', function () { switchTab('form'); });
      if (b2) b2.addEventListener('click', handleLoadDemoData);
      return;
    }

    wrap.innerHTML = records.slice(0, 6).map(function (r) {
      return `
        <div class="mini-rec-item" data-open-id="${U.escapeHtml(r.id)}">
          <div>
            <strong>${U.escapeHtml(r.zoneCode + ' ' + r.zoneName)}</strong>
            <div class="small muted">${U.escapeHtml(U.formatThaiDate(r.date))} • ผู้บันทึก: ${U.escapeHtml(r.recorderName)}</div>
          </div>
          <div style="text-align:right; flex-shrink:0;">
            <div><strong>${r.compliance}%</strong></div>
            ${renderQaStatusBadge(r.qaStatus)}
          </div>
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('.mini-rec-item').forEach(function (el) {
      el.addEventListener('click', function () {
        openDetailModal(el.dataset.openId);
      });
    });
  }

  function renderQaStatusBadge(status) {
    if (status === 'approved') return '<span class="status-badge status-approved">ผ่านการตรวจรับรอง</span>';
    if (status === 'rejected') return '<span class="status-badge status-rejected">ไม่ผ่าน ต้องแก้ไข</span>';
    return '<span class="status-badge status-pending">รอตรวจรับรอง</span>';
  }

  /* ==================== TAB 3: RECORDS LIST & DETAIL / QA MODAL ==================== */
  function getRecordsTabFiltered() {
    const q = ($('recSearchInput').value || '').trim().toLowerCase();
    const zoneId = $('recZoneFilter').value;
    const qa = $('recQaFilter').value;
    const car = $('recCarFilter').value;

    return state.records.filter(function (r) {
      if (zoneId !== 'all' && r.zoneId !== zoneId) return false;
      if (qa !== 'all' && r.qaStatus !== qa) return false;
      if (car === 'pass' && r.failCount > 0) return false;
      if (car === 'hasCar' && r.failCount === 0) return false;
      if (q) {
        const hay = [
          r.zoneCode, r.zoneName, r.recorderName, r.notes, r.cleaningType,
          r.car ? (r.car.issue + ' ' + r.car.action) : ''
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function renderRecordsList() {
    const wrap = $('recordsListContainer');
    const list = getRecordsTabFiltered();

    if (list.length === 0) {
      wrap.innerHTML = `
        <div class="empty-state">
          <p>ไม่พบประวัติการบันทึกที่ตรงตามเงื่อนไข</p>
          ${state.records.length === 0 ? '<div style="margin-top:12px;"><button type="button" class="btn btn-outline btn-sm" id="btnRecLoadDemo">โหลดข้อมูลตัวอย่าง</button></div>' : ''}
        </div>
      `;
      const btn = $('btnRecLoadDemo');
      if (btn) btn.addEventListener('click', handleLoadDemoData);
      return;
    }

    wrap.innerHTML = list.map(function (r) {
      const beforeThumb = (r.beforePhotos || [])[0];
      const afterThumb = (r.afterPhotos || [])[0];
      return `
        <article class="record-card">
          <div class="record-card-main">
            <div class="record-top">
              <span class="zone-code">${U.escapeHtml(r.zoneCode)}</span>
              <span class="record-title">${U.escapeHtml(r.zoneName)}</span>
              ${renderQaStatusBadge(r.qaStatus)}
              ${r.pendingSync ? '<span class="status-badge status-pending">รอซิงค์ Sheet</span>' : ''}
              ${r.failCount > 0
                ? '<span class="status-badge status-rejected">พบจุดบกพร่อง ' + r.failCount + ' ข้อ</span>'
                : '<span class="status-badge status-pass">ผ่านเกณฑ์ ' + r.compliance + '%</span>'}
            </div>
            <div class="record-meta">
              <span>วันที่: <strong>${U.escapeHtml(U.formatThaiDate(r.date))}</strong> (${U.escapeHtml(r.startTime || '-')}-${U.escapeHtml(r.endTime || '-')})</span>
              <span>ผู้บันทึก: <strong>${U.escapeHtml(r.recorderName)}</strong></span>
              <span>กะ: ${U.escapeHtml(r.shift || '-')}</span>
              <span>รูปภาพ: ก่อน ${(r.beforePhotos || []).length} / หลัง ${(r.afterPhotos || []).length}</span>
            </div>
            <div class="record-thumbs">
              ${beforeThumb ? '<img class="record-thumb-mini" src="' + beforeThumb + '" alt="ก่อนทำความสะอาด" data-zoom="1" title="ก่อนทำความสะอาด" />' : ''}
              ${afterThumb ? '<img class="record-thumb-mini" src="' + afterThumb + '" alt="หลังทำความสะอาด" data-zoom="1" title="หลังทำความสะอาด" />' : ''}
              ${r.car ? '<span class="small" style="color:var(--danger);"><strong>CAR:</strong> ' + U.escapeHtml(r.car.issue) + '</span>' : (r.notes ? '<span class="small muted">' + U.escapeHtml(r.notes) + '</span>' : '')}
            </div>
          </div>
          <div class="record-actions">
            <button type="button" class="btn btn-primary btn-sm" data-act="detail" data-id="${U.escapeHtml(r.id)}">
              ${r.qaStatus === 'pending' ? 'ตรวจรับรอง / ดูรายละเอียด' : 'ดูรายละเอียด / พิมพ์'}
            </button>
            ${isAdmin() ? `
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-outline btn-sm" data-act="edit" data-id="${U.escapeHtml(r.id)}">แก้ไข</button>
                <button type="button" class="btn btn-danger-outline btn-sm" data-act="delete" data-id="${U.escapeHtml(r.id)}">ลบ</button>
              </div>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');

    wrap.querySelectorAll('img[data-zoom]').forEach(function (img) {
      img.addEventListener('click', function () {
        openLightbox(img.src, img.title || img.alt);
      });
    });

    wrap.querySelectorAll('button[data-act]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const id = btn.dataset.id;
        const act = btn.dataset.act;
        const rec = state.records.find(function (x) { return x.id === id; });
        if (!rec) return;
        if (act === 'detail') openDetailModal(id);
        else if (act === 'edit') {
          if (!isAdmin()) { U.showToast('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่แก้ไขบันทึกได้', 'warn'); return; }
          loadRecordIntoForm(rec);
        }
        else if (act === 'delete') {
          if (!isAdmin()) { U.showToast('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่ลบบันทึกได้', 'warn'); return; }
          if (confirm('ยืนยันการลบบันทึกโซน ' + rec.zoneCode + ' วันที่ ' + U.formatThaiDate(rec.date) + ' ?')) {
            await DB.deleteRecord(id);
            if (state.settings.gasWebAppUrl) {
              Cloud.deleteRecordFromCloud(id, getAuthPayload()).catch(function (e) { U.showToast(e.message, 'error'); });
            }
            await reloadAllData();
            renderCloudStatusUI();
            updatePendingBadge();
            renderRecordsList();
            renderDashboard();
            U.showToast('ลบบันทึกเรียบร้อยแล้ว', 'success');
          }
        }
      });
    });
  }

  function openDetailModal(recordId) {
    const rec = state.records.find(function (r) { return r.id === recordId; });
    if (!rec) return;

    const qaInspectors = state.staff.filter(function (s) { return s.role === 'qa' || s.role === 'both'; });
    const qaList = qaInspectors.length ? qaInspectors : state.staff;

    const checklistRows = App.ALL_CHECKLIST_ITEMS.map(function (it) {
      const v = (rec.checklist || {})[it.id] || '-';
      const badge = v === 'pass'
        ? '<span class="status-badge status-approved">ผ่าน</span>'
        : (v === 'fail' ? '<span class="status-badge status-rejected">ไม่ผ่าน</span>' : '<span class="small muted">' + (v === 'na' ? 'N/A' : '-') + '</span>');
      return '<tr><td><strong>' + it.id + '</strong></td><td>' + U.escapeHtml(it.title) + '<div class="small muted">' + U.escapeHtml(it.reference) + '</div></td><td>' + badge + '</td></tr>';
    }).join('');

    const beforeHtml = (rec.beforePhotos || []).length
      ? rec.beforePhotos.map(function (p, i) { return '<img src="' + p + '" alt="ก่อนทำความสะอาด ' + (i + 1) + '" data-zoom="1" />'; }).join('')
      : '<p class="small muted">ไม่มีรูปภาพ</p>';

    const afterHtml = (rec.afterPhotos || []).length
      ? rec.afterPhotos.map(function (p, i) { return '<img src="' + p + '" alt="หลังทำความสะอาด ' + (i + 1) + '" data-zoom="1" />'; }).join('')
      : '<p class="small muted">ไม่มีรูปภาพ</p>';

    $('detailModalTitle').textContent = 'รายละเอียด: ' + rec.zoneCode + ' ' + rec.zoneName;
    $('detailModalBody').innerHTML = `
      <div class="detail-meta-grid">
        <div class="detail-kv"><span>วันที่ทำความสะอาด</span><strong>${U.escapeHtml(U.formatThaiDate(rec.date, true))}</strong></div>
        <div class="detail-kv"><span>เวลา / กะ</span><strong>${U.escapeHtml(rec.startTime || '-')} - ${U.escapeHtml(rec.endTime || '-')} (${U.escapeHtml(rec.shift || '-')})</strong></div>
        <div class="detail-kv"><span>ผู้บันทึก</span><strong>${U.escapeHtml(rec.recorderName)}</strong></div>
        <div class="detail-kv"><span>ประเภทงาน</span><strong>${U.escapeHtml(rec.cleaningType || '-')}</strong></div>
        <div class="detail-kv"><span>คะแนนมาตรฐาน GHP/FSSC</span><strong>${rec.compliance}% (ผ่าน ${rec.passCount} / ไม่ผ่าน ${rec.failCount})</strong></div>
        <div class="detail-kv"><span>สถานะ QA</span><strong>${renderQaStatusBadge(rec.qaStatus)}</strong></div>
      </div>

      ${rec.subAreas && rec.subAreas.length ? '<div><strong>จุดทำความสะอาดย่อย:</strong> <span class="small">' + U.escapeHtml(rec.subAreas.join(', ')) + '</span></div>' : ''}

      <div class="compare-grid">
        <div class="compare-col">
          <span class="tag tag-before">ก่อนทำความสะอาด (BEFORE)</span>
          <div class="compare-photos">${beforeHtml}</div>
        </div>
        <div class="compare-col">
          <span class="tag tag-after">หลังทำความสะอาด (AFTER)</span>
          <div class="compare-photos">${afterHtml}</div>
        </div>
      </div>

      ${rec.car ? `
        <div class="car-box" style="margin-top:0;">
          <div class="car-header" style="margin-bottom:6px;">
            <div><h4>รายการแก้ไขเบื้องต้น (Corrective Action / CAR)</h4></div>
          </div>
          <div class="small">
            <p><strong>ปัญหาที่พบ:</strong> ${U.escapeHtml(rec.car.issue)}</p>
            <p><strong>การแก้ไขทันที:</strong> ${U.escapeHtml(rec.car.action)}</p>
            <p><strong>ผู้รับผิดชอบ:</strong> ${U.escapeHtml(rec.car.owner || '-')} • <strong>สถานะ:</strong> ${U.escapeHtml(rec.car.status || '-')}</p>
          </div>
        </div>
      ` : ''}

      ${rec.notes ? '<div><strong>หมายเหตุ / สารเคมี:</strong> ' + U.escapeHtml(rec.notes) + '</div>' : ''}

      <div>
        <h4 style="margin-bottom:8px;">ผลการตรวจ Checklist มาตรฐาน GHP &amp; FSSC 22000</h4>
        <div class="table-responsive">
          <table class="detail-checklist-table">
            <thead><tr><th style="width:52px;">ข้อ</th><th>หัวข้อมาตรฐาน</th><th style="width:95px;">ผลการตรวจ</th></tr></thead>
            <tbody>${checklistRows}</tbody>
          </table>
        </div>
      </div>

      <div class="compare-grid">
        <div class="compare-col">
          <div class="small muted">ลายเซ็นผู้บันทึก (${U.escapeHtml(rec.recorderName)})</div>
          ${rec.recorderSignature ? '<img class="sig-preview-img" src="' + rec.recorderSignature + '" alt="ลายเซ็นผู้บันทึก" />' : '<p class="small muted">ไม่ได้ลงลายเซ็น</p>'}
        </div>
        <div class="compare-col">
          <div class="small muted">ลายเซ็นผู้ตรวจรับรอง (${U.escapeHtml(rec.qaInspectorName || 'รอตรวจรับรอง')})</div>
          ${rec.qaSignature ? '<img class="sig-preview-img" src="' + rec.qaSignature + '" alt="ลายเซ็น QA" />' : '<p class="small muted">ยังไม่มีลายเซ็น QA</p>'}
          ${rec.qaRemark ? '<div class="small mt-sm"><strong>ความเห็น QA:</strong> ' + U.escapeHtml(rec.qaRemark) + '</div>' : ''}
        </div>
      </div>

      <!-- Inline Supervisor Verification Panel (Role Protected) -->
      ${isQaOrAdmin() ? `
        <div class="qa-verify-box">
          <h4 style="margin-bottom:10px; color:var(--primary);">ส่วนลงชื่อตรวจรับรองโดยหัวหน้างาน</h4>
          <div class="form-row-2">
            <div class="form-group">
              <label for="modalQaInspector">ผู้ตรวจรับรอง (หัวหน้างาน)</label>
              <select id="modalQaInspector" ${state.auth.role === 'qa' ? 'disabled' : ''}>
                <option value="">-- เลือกผู้ตรวจรับรอง (หัวหน้างาน) --</option>
                ${qaList.map(function (s) {
                  const selectedId = state.auth.role === 'qa' ? state.auth.staffId : rec.qaInspectorId;
                  return '<option value="' + U.escapeHtml(s.id) + '" ' + (selectedId === s.id ? 'selected' : '') + '>' + U.escapeHtml(s.name) + '</option>';
                }).join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="modalQaStatus">สถานะการตรวจรับรอง</label>
              <select id="modalQaStatus">
                <option value="approved" ${rec.qaStatus === 'approved' ? 'selected' : ''}>ผ่านการตรวจรับรอง</option>
                <option value="rejected" ${rec.qaStatus === 'rejected' ? 'selected' : ''}>ไม่ผ่าน ต้องแก้ไข</option>
              </select>
            </div>
          </div>
          <div class="form-group mt-sm">
            <label for="modalQaRemark">ความเห็นผู้ตรวจรับรอง / หมายเหตุการตรวจ (ถ้ามี)</label>
            <input type="text" id="modalQaRemark" value="${U.escapeHtml(rec.qaRemark || '')}" placeholder="เช่น ตรวจพื้นที่จริงแล้ว สะอาด ไร้หยากไย่และสัตว์พาหะ" />
          </div>
          <div class="mt-sm">
            <div class="sig-head">
              <span class="small"><strong>ลงลายเซ็นผู้ตรวจรับรอง (หัวหน้างาน)</strong></span>
              <button type="button" class="btn-link" id="btnClearModalQaSig">ล้างลายเซ็น</button>
            </div>
            <canvas id="modalQaSigCanvas" class="sig-canvas" width="520" height="120"></canvas>
          </div>
          <div class="modal-footer" style="margin-top:12px;">
            <button type="button" class="btn btn-outline btn-sm" id="btnPrintSingleRecord">พิมพ์ใบตรวจรายการนี้ (PDF)</button>
            <button type="button" class="btn btn-primary btn-sm" id="btnSaveQaVerify">บันทึกผลการตรวจรับรอง</button>
          </div>
        </div>
      ` : `
        <div class="qa-verify-box" style="text-align:center;">
          <p class="small"><strong>การตรวจรับรองสงวนสิทธิ์เฉพาะหัวหน้างาน / ผู้ดูแลระบบ</strong></p>
          <div style="display:flex; justify-content:center; gap:8px; flex-wrap:wrap; margin-top:10px;">
            <button type="button" class="btn btn-outline btn-sm" id="btnPrintSingleRecord">พิมพ์ใบตรวจรายการนี้ (PDF)</button>
            <button type="button" class="btn btn-primary btn-sm" id="btnUnlockQaInModal">&#128275; ปลดล็อกสิทธิ์หัวหน้างานด้วย PIN</button>
          </div>
        </div>
      `}
    `;

    openModal('detailModal');

    // Bind lightbox on detail photos
    $('detailModalBody').querySelectorAll('img[data-zoom]').forEach(function (img) {
      img.addEventListener('click', function () {
        openLightbox(img.src, img.alt);
      });
    });

    $('btnPrintSingleRecord').addEventListener('click', function () {
      printRecordsReport([rec], 'ใบตรวจบันทึกการทำความสะอาด — ' + rec.zoneCode + ' (' + U.formatThaiDate(rec.date) + ')');
    });

    if (!isQaOrAdmin()) {
      const btnUnlock = $('btnUnlockQaInModal');
      if (btnUnlock) {
        btnUnlock.addEventListener('click', function () {
          openRolePinModal('qa', function () {
            openDetailModal(recordId);
          });
        });
      }
      return;
    }

    // Init modal QA signature pad
    state.modalQaPad = U.createSignaturePad($('modalQaSigCanvas'));
    if (rec.qaSignature) state.modalQaPad.fromDataURL(rec.qaSignature);

    $('btnClearModalQaSig').addEventListener('click', function () {
      if (state.modalQaPad) state.modalQaPad.clear();
    });

    $('btnSaveQaVerify').addEventListener('click', async function () {
      const qaId = state.auth.role === 'qa' ? state.auth.staffId : $('modalQaInspector').value;
      const qaStatus = $('modalQaStatus').value;
      if (qaStatus !== 'pending' && !qaId) {
        U.showToast('กรุณาเลือกชื่อผู้ตรวจรับรอง', 'warn');
        return;
      }
      const qaStaff = state.staff.find(function (s) { return s.id === qaId; });
      const updated = Object.assign({}, rec, {
        qaStatus: qaStatus,
        qaInspectorId: qaId,
        qaInspectorName: qaStaff ? qaStaff.name : (state.auth.name || ''),
        qaRemark: $('modalQaRemark').value.trim(),
        qaSignature: state.modalQaPad ? state.modalQaPad.toDataURL() : rec.qaSignature,
        qaVerifiedAt: qaStatus !== 'pending' ? new Date().toISOString() : '',
        updatedAt: new Date().toISOString()
      });

      const btnVerify = $('btnSaveQaVerify');
      btnVerify.disabled = true;
      btnVerify.textContent = state.settings.gasWebAppUrl ? 'กำลังอัปเดตลง Google Sheets...' : 'กำลังบันทึก...';
      try {
        await DB.saveRecord(updated);
        if (state.settings.gasWebAppUrl) {
          const syncRes = await Cloud.pushRecordToCloud(updated, getAuthPayload());
          if (!syncRes.synced && syncRes.error) {
            U.showToast('ซิงค์ไม่สำเร็จ: ' + syncRes.error, 'error');
            return;
          }
        }
        await reloadAllData();
        renderCloudStatusUI();
        updatePendingBadge();
        renderRecordsList();
        renderDashboard();
        closeModal('detailModal');
        U.showToast('บันทึกผลการตรวจรับรองเรียบร้อยแล้ว', 'success');
      } finally {
        btnVerify.disabled = false;
        btnVerify.textContent = 'บันทึกผลการตรวจรับรอง';
      }
    });
  }

  /* ==================== TAB 4: ZONE & SETTINGS MANAGEMENT ==================== */
  function renderZoneManagement() {
    const wrap = $('zoneManagementList');
    if (state.zones.length === 0) {
      wrap.innerHTML = '<div class="empty-state">ยังไม่มีโซนพื้นที่ กดปุ่ม "+ เพิ่มโซนใหม่" ด้านบน</div>';
      return;
    }

    wrap.innerHTML = state.zones.map(function (z) {
      const riskInfo = App.RISK_LABELS[z.risk] || App.RISK_LABELS.basic;
      const isActive = z.active !== false;
      return `
        <div class="manage-zone-item ${isActive ? '' : 'inactive'}">
          <div class="manage-zone-head">
            <div>
              <span class="zone-code">${U.escapeHtml(z.code)}</span>
              <span class="risk-badge ${riskInfo.className}" style="margin-left:6px;">${U.escapeHtml(riskInfo.short)}</span>
              ${!isActive ? '<span class="status-badge status-pending" style="margin-left:4px;">ปิดใช้งานชั่วคราว</span>' : ''}
            </div>
          </div>
          <div class="zone-name">${U.escapeHtml(z.name)}</div>
          <div class="small muted">ความถี่: ${U.escapeHtml(z.frequency || '-')}</div>
          ${z.colorTool ? '<div class="small muted">สีอุปกรณ์: ' + U.escapeHtml(z.colorTool) + '</div>' : ''}
          <div class="small muted">จุดย่อย (${(z.subAreas || []).length}): ${U.escapeHtml((z.subAreas || []).join(', '))}</div>
          <div class="manage-zone-actions">
            <button type="button" class="btn btn-outline btn-sm" data-zact="edit" data-zid="${U.escapeHtml(z.id)}">แก้ไข</button>
            <button type="button" class="btn btn-outline btn-sm" data-zact="toggle" data-zid="${U.escapeHtml(z.id)}">${isActive ? 'ซ่อนชั่วคราว' : 'เปิดใช้งาน'}</button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-zact="delete" data-zid="${U.escapeHtml(z.id)}">ลบโซน</button>
          </div>
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('button[data-zact]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const z = state.zones.find(function (x) { return x.id === btn.dataset.zid; });
        if (!z) return;
        const act = btn.dataset.zact;
        if (act === 'edit') {
          openZoneModal(z);
        } else if (act === 'toggle') {
          await DB.saveZone(Object.assign({}, z, { active: z.active === false }));
          if (state.settings.gasWebAppUrl) {
            try {
              await Cloud.pushZonesToCloud(getAuthPayload());
            } catch (e) {
              U.showToast('อัปเดตในเครื่องแล้ว แต่ซิงค์ Sheet ไม่สำเร็จ: ' + e.message, 'error');
            }
          }
          await reloadAllData();
          renderZoneManagement();
          renderZoneCards();
          renderFilterDropdowns();
          U.showToast('อัปเดตสถานะโซนเรียบร้อยแล้ว', 'success');
        } else if (act === 'delete') {
          if (confirm('ยืนยันการลบโซน "' + z.code + ' ' + z.name + '" ? (ข้อมูลประวัติเก่าที่เคยบันทึกไว้จะไม่สูญหาย)')) {
            await DB.deleteZone(z.id);
            if (state.settings.gasWebAppUrl) {
              try {
                await Cloud.pushZonesToCloud(getAuthPayload());
              } catch (e) {
                U.showToast('ลบในเครื่องแล้ว แต่ซิงค์ Sheet ไม่สำเร็จ: ' + e.message, 'error');
              }
            }
            await reloadAllData();
            renderZoneManagement();
            renderZoneCards();
            renderFilterDropdowns();
            U.showToast('ลบโซนเรียบร้อยแล้ว', 'success');
          }
        }
      });
    });
  }

  function openZoneModal(zone) {
    $('zoneModalTitle').textContent = zone ? 'แก้ไขโซนทำความสะอาด' : 'เพิ่มโซนทำความสะอาดใหม่';
    $('zoneEditId').value = zone ? zone.id : '';
    $('zoneCodeInput').value = zone ? zone.code : ('Z' + String(state.zones.length + 1).padStart(2, '0'));
    $('zoneNameInput').value = zone ? zone.name : '';
    $('zoneRiskInput').value = zone ? zone.risk : 'medium';
    $('zoneFreqInput').value = zone ? (zone.frequency || '') : 'ประจำวัน / ทุกกะ';
    $('zoneSubAreasInput').value = zone ? (zone.subAreas || []).join(', ') : 'พื้นและรางระบายน้ำ, ผนังและประตู, โต๊ะ/อุปกรณ์ปฏิบัติงาน, ถังขยะ';
    $('zoneColorToolInput').value = zone ? (zone.colorTool || '') : '';
    openModal('zoneModal');
  }

  async function handleSaveZone(e) {
    e.preventDefault();
    const editId = $('zoneEditId').value;
    const code = $('zoneCodeInput').value.trim();
    const name = $('zoneNameInput').value.trim();
    if (!code || !name) {
      U.showToast('กรุณากรอกรหัสโซนและชื่อโซน', 'warn');
      return;
    }

    const subAreas = $('zoneSubAreasInput').value
      .split(',')
      .map(function (s) { return s.trim(); })
      .filter(Boolean);

    const existing = editId ? state.zones.find(function (z) { return z.id === editId; }) : null;
    const zoneObj = {
      id: existing ? existing.id : ('zone-' + Date.now()),
      code: code,
      name: name,
      risk: $('zoneRiskInput').value,
      frequency: $('zoneFreqInput').value.trim() || 'ประจำวัน',
      colorTool: $('zoneColorToolInput').value.trim(),
      subAreas: subAreas,
      active: existing ? (existing.active !== false) : true
    };

    const submitBtn = $('zoneForm').querySelector('button[type="submit"]');
    const origLabel = submitBtn ? submitBtn.textContent : 'บันทึกโซน';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = state.settings.gasWebAppUrl ? 'กำลังบันทึกและซิงค์ลง Sheet...' : 'กำลังบันทึก...';
    }

    try {
      await DB.saveZone(zoneObj);
      let cloudMsg = '';
      if (state.settings.gasWebAppUrl) {
        try {
          await Cloud.pushZonesToCloud(getAuthPayload());
          cloudMsg = ' และซิงค์ลง Google Sheet แล้ว';
        } catch (cloudErr) {
          U.showToast('บันทึกในเครื่องแล้ว แต่ซิงค์ลง Google Sheet ไม่สำเร็จ: ' + cloudErr.message, 'error');
        }
      }
      await reloadAllData();
      renderZoneManagement();
      renderZoneCards();
      renderFilterDropdowns();
      renderDashboard();
      closeModal('zoneModal');
      U.showToast((existing ? 'แก้ไขข้อมูลโซนเรียบร้อย' : 'เพิ่มโซน ' + zoneObj.code + ' เรียบร้อย') + cloudMsg, 'success');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origLabel;
      }
    }
  }

  function renderStaffManagement() {
    const wrap = $('staffManagementList');
    const roleLabels = {
      operator: 'ผู้บันทึก (Operator)',
      qa: 'ผู้ตรวจรับรอง (หัวหน้างาน)',
      both: 'ผู้บันทึก & หัวหน้างาน',
      admin: 'ผู้ดูแลระบบ (Admin)'
    };

    wrap.innerHTML = state.staff.map(function (s) {
      return `
        <div class="staff-item">
          <div>
            <strong>${U.escapeHtml(s.name)}</strong>
            <div class="small muted">${U.escapeHtml(s.code || 'ไม่ระบุรหัส')} • ${roleLabels[s.role] || s.role}</div>
          </div>
          <button type="button" class="btn btn-danger-outline btn-sm" data-del-staff="${U.escapeHtml(s.id)}">ลบ</button>
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('button[data-del-staff]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (confirm('ยืนยันการลบรายชื่อพนักงานนี้?')) {
          await DB.deleteStaff(btn.dataset.delStaff);
          if (state.settings.gasWebAppUrl) Cloud.pushStaffToCloud(getAuthPayload()).catch(function (e) { U.showToast(e.message, 'error'); });
          await reloadAllData();
          renderStaffManagement();
          renderStaffDropdowns();
          renderFilterDropdowns();
          U.showToast('ลบรายชื่อเรียบร้อยแล้ว', 'success');
        }
      });
    });
  }

  function populatePlantSettingsForm() {
    $('settingPlantName').value = state.settings.plantName || '';
    $('settingDocCode').value = state.settings.docCode || '';
    $('settingDocRev').value = state.settings.docRev || '';
  }

  /* ==================== FORMAL A4 PRINT / PDF GENERATOR ==================== */
  function printRecordsReport(records, subtitleText) {
    const area = $('printReportArea');
    const total = records.length;
    const avgComp = total > 0
      ? Math.round(records.reduce(function (s, r) { return s + (r.compliance || 0); }, 0) / total)
      : 0;
    const carCount = records.filter(function (r) { return r.failCount > 0; }).length;
    const approvedCount = records.filter(function (r) { return r.qaStatus === 'approved'; }).length;

    const qaMap = { approved: 'ผ่านการตรวจรับรอง', rejected: 'ไม่ผ่าน ต้องแก้ไข', pending: 'รอตรวจรับรอง' };

    const summaryRows = records.map(function (r, idx) {
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${U.escapeHtml(U.formatThaiDate(r.date))}</td>
          <td>${U.escapeHtml(r.zoneCode + ' ' + r.zoneName)}</td>
          <td>${U.escapeHtml(r.recorderName)}</td>
          <td>${r.compliance}%</td>
          <td>${r.failCount > 0 ? 'พบ ' + r.failCount + ' ข้อ' : 'ผ่านครบ'}</td>
          <td>${qaMap[r.qaStatus] || r.qaStatus}</td>
        </tr>
      `;
    }).join('');

    const detailBlocks = records.map(function (r, idx) {
      const bImg = (r.beforePhotos || [])[0];
      const aImg = (r.afterPhotos || [])[0];
      const failedItems = [];
      if (r.checklist) {
        App.ALL_CHECKLIST_ITEMS.forEach(function (it) {
          if (r.checklist[it.id] === 'fail') failedItems.push(it.id + '. ' + it.title);
        });
      }
      return `
        <div class="print-record-block">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <strong>#${idx + 1} โซน ${U.escapeHtml(r.zoneCode + ' ' + r.zoneName)}</strong>
            <span>วันที่ ${U.escapeHtml(U.formatThaiDate(r.date))} (${U.escapeHtml(r.startTime || '-')}-${U.escapeHtml(r.endTime || '-')}) • ความสอดคล้อง ${r.compliance}%</span>
          </div>
          <div style="font-size:9pt; color:#334155;">
            ผู้บันทึก: ${U.escapeHtml(r.recorderName)} | กะ: ${U.escapeHtml(r.shift || '-')} | ประเภท: ${U.escapeHtml(r.cleaningType || '-')}
            ${r.subAreas && r.subAreas.length ? '<br/>จุดย่อย: ' + U.escapeHtml(r.subAreas.join(', ')) : ''}
          </div>
          ${(bImg || aImg) ? `
            <div class="print-photo-pair">
              <div>
                <div style="font-size:8.5pt; font-weight:700; color:#be123c;">ก่อนทำความสะอาด (BEFORE)</div>
                ${bImg ? '<img src="' + bImg + '" alt="Before" />' : '<div style="padding:20px; border:1px dashed #ccc; text-align:center; font-size:8.5pt;">ไม่มีรูปภาพ</div>'}
              </div>
              <div>
                <div style="font-size:8.5pt; font-weight:700; color:#15803d;">หลังทำความสะอาด (AFTER)</div>
                ${aImg ? '<img src="' + aImg + '" alt="After" />' : '<div style="padding:20px; border:1px dashed #ccc; text-align:center; font-size:8.5pt;">ไม่มีรูปภาพ</div>'}
              </div>
            </div>
          ` : ''}
          ${failedItems.length ? '<div style="margin-top:6px; font-size:8.5pt; color:#be123c;"><strong>หัวข้อที่ไม่ผ่าน GHP/FSSC:</strong> ' + U.escapeHtml(failedItems.join('; ')) + '</div>' : ''}
          ${r.car ? '<div style="margin-top:4px; font-size:8.5pt;"><strong>CAR:</strong> ' + U.escapeHtml(r.car.issue) + ' | <strong>การแก้ไข:</strong> ' + U.escapeHtml(r.car.action) + ' (' + U.escapeHtml(r.car.status) + ')</div>' : ''}
          ${r.notes ? '<div style="margin-top:4px; font-size:8.5pt;"><strong>หมายเหตุ:</strong> ' + U.escapeHtml(r.notes) + '</div>' : ''}
          <div class="print-sigs">
            <div>
              <div>ผู้บันทึก: ${U.escapeHtml(r.recorderName)}</div>
              ${r.recorderSignature ? '<img src="' + r.recorderSignature + '" alt="Recorder Signature" />' : '<div style="height:28px; border-bottom:1px dotted #94a3b8; width:160px;"></div>'}
            </div>
            <div>
              <div>ผู้ตรวจรับรอง QA: ${U.escapeHtml(r.qaInspectorName || '.................................')} (${qaMap[r.qaStatus] || '-'})</div>
              ${r.qaSignature ? '<img src="' + r.qaSignature + '" alt="QA Signature" />' : '<div style="height:28px; border-bottom:1px dotted #94a3b8; width:160px;"></div>'}
            </div>
          </div>
        </div>
      `;
    }).join('');

    area.innerHTML = `
      <div class="print-header">
        <div>
          <h2 style="margin:0; font-size:15pt; color:#0f766e;">${U.escapeHtml(state.settings.plantName)}</h2>
          <div style="font-size:11pt; font-weight:700; margin-top:2px;">รายงานบันทึกการทำความสะอาดอาคารผลิต (อ้างอิงมาตรฐาน GHP &amp; FSSC 22000)</div>
          <div style="font-size:9.5pt; color:#475569; margin-top:2px;">${U.escapeHtml(subtitleText)}</div>
        </div>
        <div class="print-doc-meta">
          <div><strong>Doc No.:</strong> ${U.escapeHtml(state.settings.docCode)}</div>
          <div><strong>Rev.:</strong> ${U.escapeHtml(state.settings.docRev)}</div>
          <div><strong>พิมพ์เมื่อ:</strong> ${U.escapeHtml(U.formatThaiDate(U.toYMD(new Date())))}</div>
        </div>
      </div>

      <div class="print-kpi-row">
        <div class="print-kpi"><div class="v">${total}</div><div class="l">จำนวนบันทึกทั้งหมด</div></div>
        <div class="print-kpi"><div class="v">${avgComp}%</div><div class="l">ความสอดคล้องเฉลี่ย</div></div>
        <div class="print-kpi"><div class="v">${carCount}</div><div class="l">รายการพบจุดแก้ไข (CAR)</div></div>
        <div class="print-kpi"><div class="v">${approvedCount}/${total}</div><div class="l">QA ตรวจรับรองแล้ว</div></div>
      </div>

      ${total > 1 ? `
        <h3 style="font-size:11pt; margin:0 0 6px;">ตารางสรุปภาพรวม</h3>
        <table class="print-table">
          <thead>
            <tr>
              <th style="width:30px;">#</th>
              <th style="width:92px;">วันที่</th>
              <th>โซนทำความสะอาด</th>
              <th style="width:120px;">ผู้บันทึก</th>
              <th style="width:65px;">คะแนน</th>
              <th style="width:75px;">Checklist</th>
              <th style="width:95px;">สถานะ QA</th>
            </tr>
          </thead>
          <tbody>${summaryRows}</tbody>
        </table>
      ` : ''}

      <h3 style="font-size:11pt; margin:10px 0 8px;">รายละเอียดหลักฐานภาพถ่ายก่อน-หลัง และการรับรอง</h3>
      ${detailBlocks || '<p>ไม่มีข้อมูลในช่วงเวลาที่เลือก</p>'}
    `;

    setTimeout(function () {
      window.print();
    }, 150);
  }

  /* ==================== MODALS & LIGHTBOX ==================== */
  function openModal(id) {
    const el = $(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.hidden = true;
  }

  function openLightbox(src, caption) {
    $('lightboxImg').src = src;
    $('lightboxCaption').textContent = caption || '';
    openModal('lightboxModal');
  }

  /* ==================== DEMO DATA & BACKUP ==================== */
  async function handleLoadDemoData() {
    const added = await DB.seedDemoRecords(state.zones, state.staff);
    await reloadAllData();
    updatePendingBadge();
    renderDashboard();
    renderRecordsList();
    U.showToast('โหลดข้อมูลตัวอย่าง ' + added + ' รายการพร้อมรูปภาพก่อน-หลังเรียบร้อยแล้ว!', 'success');
  }

  /* ==================== EVENT BINDINGS ==================== */
  function bindEvents() {
    // Tabs
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.tab);
      });
    });

    // Guide Modal
    $('btnOpenGuide').addEventListener('click', function () {
      $('guideModalBody').innerHTML = App.GUIDE_HTML;
      openModal('guideModal');
    });

    // Modal close buttons & backdrop clicks
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.dataset.closeModal);
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (bg) {
      bg.addEventListener('click', function (e) {
        if (e.target === bg) bg.hidden = true;
      });
    });

    // Form controls
    $('recorderSelect').addEventListener('change', syncRecorderChipHighlight);
    $('btnQuickAddStaff').addEventListener('click', async function () {
      const name = prompt('ระบุชื่อ-นามสกุล พนักงานผู้บันทึกใหม่:');
      if (!name || !name.trim()) return;
      const code = prompt('รหัสพนักงาน / แผนก (ไม่บังคับ):') || '';
      const newStaff = {
        id: 'st-' + Date.now(),
        name: name.trim(),
        code: code.trim(),
        role: 'operator'
      };
      await DB.saveStaff(newStaff);
      if (state.settings.gasWebAppUrl) Cloud.pushStaffToCloud(getAuthPayload()).catch(function () {});
      await reloadAllData();
      renderStaffDropdowns();
      renderStaffManagement();
      renderFilterDropdowns();
      $('recorderSelect').value = newStaff.id;
      syncRecorderChipHighlight();
      U.showToast('เพิ่มรายชื่อ ' + newStaff.name + ' เรียบร้อยแล้ว', 'success');
    });

    document.querySelectorAll('#shiftSelector .seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setShiftValue(btn.dataset.value);
      });
    });

    $('cleanDate').addEventListener('change', updateThaiDatePreview);
    $('btnDateToday').addEventListener('click', function () {
      $('cleanDate').value = U.toYMD(new Date());
      updateThaiDatePreview();
    });
    $('btnDateYesterday').addEventListener('click', function () {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      $('cleanDate').value = U.toYMD(d);
      updateThaiDatePreview();
    });
    $('btnTimeNow').addEventListener('click', function () {
      const hm = U.getNowTimeHM();
      if (!$('startTime').value) $('startTime').value = hm;
      $('endTime').value = hm;
    });

    $('zoneSelect').addEventListener('change', function (e) {
      selectZone(e.target.value);
    });
    $('btnGoManageZones').addEventListener('click', function () {
      switchTab('settings');
      openZoneModal(null);
    });

    $('btnToggleAllSubAreas').addEventListener('click', function () {
      const boxes = document.querySelectorAll('#subAreaChips input[type="checkbox"]');
      const allChecked = Array.from(boxes).every(function (b) { return b.checked; });
      boxes.forEach(function (b) {
        b.checked = !allChecked;
        b.closest('.sub-chip').classList.toggle('checked', b.checked);
      });
    });

    // Photos
    $('beforeCameraInput').addEventListener('change', function (e) {
      handlePhotoFiles(e.target.files, 'before');
      e.target.value = '';
    });
    $('beforeFileInput').addEventListener('change', function (e) {
      handlePhotoFiles(e.target.files, 'before');
      e.target.value = '';
    });
    $('afterCameraInput').addEventListener('change', function (e) {
      handlePhotoFiles(e.target.files, 'after');
      e.target.value = '';
    });
    $('afterFileInput').addEventListener('change', function (e) {
      handlePhotoFiles(e.target.files, 'after');
      e.target.value = '';
    });

    // Checklist toolbar
    $('btnPassAllChecklist').addEventListener('click', function () {
      App.ALL_CHECKLIST_ITEMS.forEach(function (it) {
        state.checklistState[it.id] = 'pass';
      });
      renderChecklistUI();
    });
    $('btnClearChecklist').addEventListener('click', function () {
      state.checklistState = {};
      renderChecklistUI();
    });

    // Signature clears
    $('btnClearRecorderSig').addEventListener('click', function () {
      if (state.recorderPad) state.recorderPad.clear();
    });
    $('btnClearQaSig').addEventListener('click', function () {
      if (state.qaPad) state.qaPad.clear();
    });

    // Form submit / reset
    $('cleaningForm').addEventListener('submit', handleFormSubmit);
    $('btnResetForm').addEventListener('click', function () {
      if (confirm('ต้องการล้างข้อมูลที่กรอกในฟอร์มทั้งหมดเพื่อเริ่มใหม่หรือไม่?')) {
        resetFormToDefault();
      }
    });
    $('btnCancelEdit').addEventListener('click', function () {
      resetFormToDefault();
      switchTab('records');
    });

    // Dashboard period controls
    document.querySelectorAll('#reportModeSelector .seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.reportMode = btn.dataset.mode;
        document.querySelectorAll('#reportModeSelector .seg-btn').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        renderDashboard();
      });
    });

    $('btnPrevPeriod').addEventListener('click', function () {
      const d = new Date(state.periodAnchor);
      if (state.reportMode === 'weekly') d.setDate(d.getDate() - 7);
      else if (state.reportMode === 'monthly') d.setMonth(d.getMonth() - 1);
      state.periodAnchor = d;
      renderDashboard();
    });

    $('btnNextPeriod').addEventListener('click', function () {
      const d = new Date(state.periodAnchor);
      if (state.reportMode === 'weekly') d.setDate(d.getDate() + 7);
      else if (state.reportMode === 'monthly') d.setMonth(d.getMonth() + 1);
      state.periodAnchor = d;
      renderDashboard();
    });

    $('btnCurrentPeriod').addEventListener('click', function () {
      state.periodAnchor = new Date();
      renderDashboard();
    });

    $('customStartDate').addEventListener('change', renderDashboard);
    $('customEndDate').addEventListener('change', renderDashboard);
    $('dashZoneFilter').addEventListener('change', renderDashboard);
    $('dashStaffFilter').addEventListener('change', renderDashboard);
    $('dashStatusFilter').addEventListener('change', renderDashboard);

    $('btnViewAllRecords').addEventListener('click', function () { switchTab('records'); });

    $('btnExportCsv').addEventListener('click', function () {
      const list = getDashboardFilteredRecords();
      if (list.length === 0) {
        U.showToast('ไม่มีข้อมูลสำหรับส่งออกในช่วงเวลานี้', 'warn');
        return;
      }
      U.exportRecordsToCsv(list, 'patrol-cleaning-' + state.reportMode + '-' + U.toYMD(new Date()) + '.csv');
      U.showToast('ส่งออกไฟล์ Excel (CSV) ' + list.length + ' รายการเรียบร้อยแล้ว', 'success');
    });

    $('btnPrintReport').addEventListener('click', function () {
      const list = getDashboardFilteredRecords();
      if (list.length === 0) {
        U.showToast('ไม่มีข้อมูลสำหรับพิมพ์รายงานในช่วงเวลานี้', 'warn');
        return;
      }
      const bounds = getActivePeriodBounds();
      const modeName = { weekly: 'สรุปรายสัปดาห์', monthly: 'สรุปรายเดือน', custom: 'สรุปตามช่วงวันที่', all: 'สรุปภาพรวมทั้งหมด' }[state.reportMode];
      printRecordsReport(list, modeName + ': ' + bounds.label);
    });

    // Records tab filters & export
    $('recSearchInput').addEventListener('input', renderRecordsList);
    $('recZoneFilter').addEventListener('change', renderRecordsList);
    $('recQaFilter').addEventListener('change', renderRecordsList);
    $('recCarFilter').addEventListener('change', renderRecordsList);
    $('btnExportCsvRecords').addEventListener('click', function () {
      const list = getRecordsTabFiltered();
      if (list.length === 0) {
        U.showToast('ไม่มีข้อมูลสำหรับส่งออก', 'warn');
        return;
      }
      U.exportRecordsToCsv(list, 'patrol-cleaning-records-' + U.toYMD(new Date()) + '.csv');
      U.showToast('ส่งออกไฟล์ Excel (CSV) เรียบร้อยแล้ว', 'success');
    });

    // Access Control & PIN Unlock Events
    $('sitePasscodeForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const code = ($('sitePasscodeInput').value || '').trim();
      const errBox = $('sitePasscodeError');
      const btn = $('btnUnlockSite');
      errBox.hidden = true;
      btn.disabled = true;
      btn.textContent = 'กำลังตรวจสอบรหัสผ่าน...';
      try {
        await Cloud.verifySitePasscode(code);
        state.auth.siteUnlocked = true;
        try {
          if ($('rememberSiteAccess').checked) {
            localStorage.setItem('patrol_site_unlocked', '1');
          } else {
            sessionStorage.setItem('patrol_site_unlocked', '1');
          }
        } catch (_) {}
        $('siteAuthGate').hidden = true;
        U.showToast('เข้าสู่ระบบเรียบร้อยแล้ว', 'success');
      } catch (err) {
        errBox.textContent = err.message || 'รหัสผ่านเข้าใช้งานไม่ถูกต้อง';
        errBox.hidden = false;
        $('sitePasscodeInput').select();
      } finally {
        btn.disabled = false;
        btn.textContent = 'เข้าสู่ระบบ';
      }
    });

    $('btnRoleSwitch').addEventListener('click', function () {
      openRolePinModal(state.auth.role === 'admin' ? 'admin' : 'qa');
    });

    $('btnUnlockQaInForm').addEventListener('click', function () {
      openRolePinModal('qa');
    });

    document.querySelectorAll('#pinModeTabs .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        state.pinModalMode = b.dataset.pinMode;
        syncPinModalModeUI();
        $('rolePinError').hidden = true;
        $('rolePinInput').focus();
      });
    });

    $('rolePinForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const mode = state.pinModalMode;
      const staffId = mode === 'qa' ? $('pinSupervisorSelect').value : '';
      const pin = ($('rolePinInput').value || '').trim();
      const errEl = $('rolePinError');
      errEl.hidden = true;

      if (mode === 'qa' && !staffId) {
        errEl.textContent = 'กรุณาเลือกชื่อหัวหน้างานก่อนกรอก PIN';
        errEl.hidden = false;
        return;
      }

      const btn = $('btnVerifyPinSubmit');
      btn.disabled = true;
      btn.textContent = 'กำลังตรวจสอบ PIN...';
      try {
        const res = await Cloud.verifyRolePin(mode, staffId, pin);
        state.auth.role = res.role;
        state.auth.staffId = res.staffId || '';
        state.auth.name = res.name || '';
        state.auth.pin = pin;
        closeModal('rolePinModal');
        renderRoleAccessUI();
        renderRecordsList();
        U.showToast('ปลดล็อกสิทธิ์ ' + (res.role === 'admin' ? 'ผู้ดูแลระบบ (Admin)' : ('หัวหน้างาน ' + res.name)) + ' เรียบร้อยแล้ว', 'success');
        if (typeof state.pendingAuthCallback === 'function') {
          const cb = state.pendingAuthCallback;
          state.pendingAuthCallback = null;
          cb();
        }
      } catch (err) {
        errEl.textContent = err.message || 'รหัส PIN ไม่ถูกต้อง';
        errEl.hidden = false;
        $('rolePinInput').select();
      } finally {
        btn.disabled = false;
        btn.textContent = 'ยืนยันรหัส PIN';
      }
    });

    $('btnRevertToOperator').addEventListener('click', function () {
      state.auth.role = 'operator';
      state.auth.staffId = '';
      state.auth.name = '';
      state.auth.pin = '';
      closeModal('rolePinModal');
      renderRoleAccessUI();
      renderRecordsList();
      if (state.activeTab === 'settings') switchTab('form', true);
      U.showToast('สลับกลับเป็นสิทธิ์พนักงานทั่วไปแล้ว', 'success');
    });

    $('btnLogoutSite').addEventListener('click', lockSiteGate);
    $('btnLockAppNow').addEventListener('click', lockSiteGate);

    $('securityCodesForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const newSite = ($('newSitePasscode').value || '').trim();
      const newAdm = ($('newAdminPin').value || '').trim();
      if (!newSite && !newAdm) {
        U.showToast('กรุณากรอกรหัสผ่านเข้าเว็บใหม่ หรือ PIN ผู้ดูแลระบบใหม่อย่างน้อย 1 ช่อง', 'warn');
        return;
      }
      try {
        await Cloud.updateSecurityCodes(newSite, newAdm, getAuthPayload());
        if (newAdm) state.auth.pin = newAdm;
        $('newSitePasscode').value = '';
        $('newAdminPin').value = '';
        U.showToast('อัปเดตรหัสผ่านใหม่ลง Google Sheet เรียบร้อยแล้ว!', 'success');
      } catch (err) {
        U.showToast('อัปเดตรหัสผ่านไม่สำเร็จ: ' + err.message, 'error');
      }
    });

    // Zone management
    $('btnOpenAddZone').addEventListener('click', function () { openZoneModal(null); });
    $('btnResetDefaultZones').addEventListener('click', async function () {
      if (confirm('รีเซ็ตรายการโซนทั้งหมดกลับเป็นโซนมาตรฐานอาคารผลิต 19 โซน (Z01–Z19)? (ประวัติที่เคยบันทึกไว้จะไม่สูญหาย)')) {
        await DB.resetDefaultZones();
        if (state.settings.gasWebAppUrl) Cloud.pushZonesToCloud(getAuthPayload()).catch(function (e) { U.showToast(e.message, 'error'); });
        await reloadAllData();
        renderZoneManagement();
        renderZoneCards();
        renderFilterDropdowns();
        renderDashboard();
        U.showToast('รีเซ็ตโซนมาตรฐาน Z01–Z19 เรียบร้อยแล้ว', 'success');
      }
    });
    $('zoneForm').addEventListener('submit', handleSaveZone);

    // Google Sheets Cloud Sync Controls
    $('btnCloudStatus').addEventListener('click', function () {
      if (!isAdmin()) {
        openRolePinModal('admin', function () {
          switchTab('settings', true);
        });
        return;
      }
      switchTab('settings');
      const el = $('googleSheetCard');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('btnOpenGasHelp').addEventListener('click', function () {
      openModal('gasHelpModal');
    });

    async function doManualSyncFromCloud() {
      if (!state.settings.gasWebAppUrl) {
        U.showToast('ยังไม่ได้เชื่อมต่อ Google Sheets', 'warn');
        return;
      }
      U.showToast('กำลังซิงค์ข้อมูลกับ Google Sheets...', '');
      try {
        const pushRes = await Cloud.syncPendingRecords(getAuthPayload());
        await Cloud.pullAllFromCloud();
        await reloadAllData();
        renderAll();
        const extra = pushRes.pushed > 0 ? ' (ส่งรายการค้าง ' + pushRes.pushed + ' รายการ)' : '';
        U.showToast('ซิงค์ข้อมูลล่าสุดจาก Google Sheets เรียบร้อยแล้ว' + extra, 'success');
      } catch (err) {
        U.showToast('ซิงค์ไม่สำเร็จ: ' + err.message, 'error');
      }
    }

    $('btnQuickSync').addEventListener('click', doManualSyncFromCloud);
    $('btnPullGas').addEventListener('click', doManualSyncFromCloud);

    $('btnConnectGas').addEventListener('click', async function () {
      const url = ($('gasUrlInput').value || '').trim();
      if (!url || url.indexOf('https://script.google.com/') !== 0) {
        U.showToast('กรุณาวาง Google Apps Script Web App URL ที่ขึ้นต้นด้วย https://script.google.com/', 'warn');
        $('gasUrlInput').focus();
        return;
      }
      const btn = $('btnConnectGas');
      btn.disabled = true;
      btn.textContent = 'กำลังเชื่อมต่อ...';
      try {
        const res = await Cloud.connectAndSync(url);
        await reloadAllData();
        renderAll();
        U.showToast('เชื่อมต่อ Google Sheets "' + (res.sheetName || 'สำเร็จ') + '" แล้ว! (พบข้อมูล ' + res.recordCount + ' รายการ)', 'success');
      } catch (err) {
        console.error(err);
        U.showToast('เชื่อมต่อไม่สำเร็จ: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'เชื่อมต่อและซิงค์ข้อมูล';
      }
    });

    $('btnPushPendingGas').addEventListener('click', async function () {
      const btn = $('btnPushPendingGas');
      btn.disabled = true;
      try {
        const res = await Cloud.syncPendingRecords(getAuthPayload());
        await reloadAllData();
        renderAll();
        U.showToast('ส่งรายการค้างซิงค์สำเร็จ ' + res.pushed + ' รายการ' + (res.failed ? ' (ไม่สำเร็จ ' + res.failed + ')' : ''), res.failed ? 'warn' : 'success');
      } finally {
        btn.disabled = false;
      }
    });

    $('btnPushAllLocalGas').addEventListener('click', async function () {
      if (!confirm('ต้องการอัปโหลดประวัติทั้งหมดในเครื่องนี้ (' + state.records.length + ' รายการ) ขึ้น Google Sheet ใช่หรือไม่?')) return;
      const btn = $('btnPushAllLocalGas');
      btn.disabled = true;
      btn.textContent = 'กำลังอัปโหลดขึ้น Sheet...';
      let ok = 0, fail = 0;
      try {
        for (const rec of state.records) {
          const r = await Cloud.pushRecordToCloud(rec, getAuthPayload());
          if (r.synced) ok++; else fail++;
        }
        await reloadAllData();
        renderAll();
        U.showToast('อัปโหลดขึ้น Google Sheet สำเร็จ ' + ok + ' รายการ' + (fail ? ' (ล้มเหลว ' + fail + ')' : ''), fail ? 'warn' : 'success');
      } finally {
        btn.disabled = false;
        btn.textContent = 'อัปโหลดประวัติในเครื่องขึ้น Sheet ทั้งหมด';
      }
    });

    $('btnDisconnectGas').addEventListener('click', async function () {
      if (!confirm('ยกเลิกการเชื่อมต่อ Google Sheets บนเครื่องนี้? (ข้อมูลใน Google Sheet จะยังคงอยู่เหมือนเดิม)')) return;
      const next = Object.assign({}, state.settings, { gasWebAppUrl: '', sheetName: '', sheetUrl: '', gasDisconnected: true });
      await DB.saveSettings(next);
      state.settings = next;
      renderCloudStatusUI();
      U.showToast('ยกเลิกการเชื่อมต่อ Google Sheets แล้ว (เปลี่ยนเป็นโหมดเครื่อง)', 'success');
    });

    // Staff management
    $('addStaffForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const name = $('newStaffName').value.trim();
      if (!name) return;
      const role = $('newStaffRole').value;
      const pinVal = ($('newStaffPin') ? $('newStaffPin').value : '').trim();
      await DB.saveStaff({
        id: (role === 'qa' ? 'sup-' : (role === 'admin' ? 'adm-' : 'op-')) + Date.now(),
        name: name,
        code: $('newStaffCode').value.trim() || (role === 'qa' ? 'หัวหน้างาน' : (role === 'admin' ? 'Admin' : 'ผู้บันทึก')),
        role: role,
        pin: pinVal
      });
      if (state.settings.gasWebAppUrl) Cloud.pushStaffToCloud(getAuthPayload()).catch(function (err) { U.showToast(err.message, 'error'); });
      $('newStaffName').value = '';
      $('newStaffCode').value = '';
      if ($('newStaffPin')) $('newStaffPin').value = '';
      await reloadAllData();
      renderStaffManagement();
      renderStaffDropdowns();
      renderFilterDropdowns();
      U.showToast('เพิ่มรายชื่อพนักงานเรียบร้อยแล้ว', 'success');
    });

    // Plant settings
    $('plantSettingsForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const val = Object.assign({}, state.settings, {
        plantName: $('settingPlantName').value.trim() || App.DEFAULT_SETTINGS.plantName,
        docCode: $('settingDocCode').value.trim() || App.DEFAULT_SETTINGS.docCode,
        docRev: $('settingDocRev').value.trim() || App.DEFAULT_SETTINGS.docRev
      });
      await DB.saveSettings(val);
      if (val.gasWebAppUrl) Cloud.pushSettingsToCloud(val, getAuthPayload()).catch(function (err) { U.showToast(err.message, 'error'); });
      state.settings = val;
      renderHeaderSettings();
      U.showToast('บันทึกข้อมูลโรงงานและรหัสเอกสารเรียบร้อยแล้ว', 'success');
    });

    // Backup & Restore & Demo & Clear
    $('btnBackupJson').addEventListener('click', async function () {
      const payload = await DB.exportBackupJson();
      U.downloadFile(JSON.stringify(payload, null, 2), 'patrol-cleaning-backup-' + U.toYMD(new Date()) + '.json', 'application/json');
      U.showToast('ดาวน์โหลดไฟล์สำรองข้อมูลเรียบร้อยแล้ว', 'success');
    });

    $('restoreJsonInput').addEventListener('change', function (e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async function (ev) {
        try {
          const parsed = JSON.parse(ev.target.result);
          if (!confirm('การนำเข้าไฟล์สำรองจะแทนที่ข้อมูลโซน พนักงาน และประวัติเดิมทั้งหมด ต้องการดำเนินการต่อหรือไม่?')) return;
          await DB.importBackupJson(parsed);
          await reloadAllData();
          renderAll();
          U.showToast('นำเข้าข้อมูลสำรองเรียบร้อยแล้ว!', 'success');
        } catch (err) {
          U.showToast('นำเข้าไฟล์ไม่สำเร็จ: ' + err.message, 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('btnLoadDemoData').addEventListener('click', handleLoadDemoData);

    $('btnClearAllRecords').addEventListener('click', async function () {
      if (confirm('ยืนยันการล้างประวัติการบันทึกทำความสะอาดทั้งหมดในเครื่องนี้? (โซนพื้นที่และรายชื่อพนักงานจะยังคงอยู่)')) {
        await DB.clearRecords();
        if (state.settings.gasWebAppUrl && confirm('ต้องการล้างข้อมูลในชีต Records บน Google Sheet ด้วยหรือไม่?')) {
          Cloud.clearRecordsFromCloud(getAuthPayload()).catch(function (e) { U.showToast(e.message, 'error'); });
        }
        await reloadAllData();
        updatePendingBadge();
        renderDashboard();
        renderRecordsList();
        U.showToast('ล้างประวัติบันทึกทั้งหมดเรียบร้อยแล้ว', 'success');
      }
    });

    // Re-render charts on window resize
    let resizeTimer = null;
    window.addEventListener('resize', function () {
      if (state.activeTab !== 'dashboard') return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(renderDashboard, 180);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
