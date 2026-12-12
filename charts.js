/* ==========================================================================
   js/charts.js
   Zero-dependency HiDPI Canvas Charts (Zone Compliance & Time Trend)
   Works 100% offline with crisp Thai typography
   ========================================================================== */
(function (global) {
  'use strict';
  const App = (global.PatrolApp = global.PatrolApp || {});

  function setupHiDPI(canvas, logicalWidth, logicalHeight) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(logicalWidth * dpr);
    canvas.height = Math.round(logicalHeight * dpr);
    canvas.style.width = logicalWidth + 'px';
    canvas.style.height = logicalHeight + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function drawEmpty(ctx, w, h, message) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px Sarabun, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(message || 'ยังไม่มีข้อมูลในช่วงเวลาที่เลือก', w / 2, h / 2);
  }

  /**
   * Horizontal Bar Chart: Average Compliance (%) + Record Count per Zone
   * zoneStats: [{ code, name, avgCompliance, count }]
   */
  function renderZoneChart(canvas, zoneStats) {
    if (!canvas) return;
    const parentW = Math.max(320, (canvas.parentElement ? canvas.parentElement.clientWidth : 480) - 4);
    const rowH = 34;
    const h = Math.max(240, zoneStats.length * rowH + 46);
    const ctx = setupHiDPI(canvas, parentW, h);

    if (!zoneStats || zoneStats.length === 0) {
      drawEmpty(ctx, parentW, h, 'ยังไม่มีข้อมูลการทำความสะอาดในช่วงเวลานี้');
      return;
    }

    const leftPad = Math.min(175, Math.max(115, Math.round(parentW * 0.34)));
    const rightPad = 82;
    const topPad = 24;
    const chartW = parentW - leftPad - rightPad;

    // Gridlines at 0, 50, 95, 100%
    [0, 50, 95, 100].forEach(function (pct) {
      const x = leftPad + (chartW * pct) / 100;
      ctx.strokeStyle = pct === 95 ? 'rgba(15, 118, 110, 0.35)' : '#e2e8f0';
      ctx.setLineDash(pct === 95 ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(x, topPad - 6);
      ctx.lineTo(x, h - 18);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = pct === 95 ? '#0f766e' : '#94a3b8';
      ctx.font = '11px Sarabun, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pct + '%', x, topPad - 10);
    });

    zoneStats.forEach(function (item, idx) {
      const y = topPad + idx * rowH + 6;
      const barH = 18;
      const pct = Math.max(0, Math.min(100, item.avgCompliance));

      // Label
      ctx.fillStyle = '#1e293b';
      ctx.font = '600 12.5px Sarabun, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const label = item.code + ' ' + item.name;
      const maxChars = Math.max(12, Math.floor(leftPad / 7.5));
      const trimmed = label.length > maxChars ? label.slice(0, maxChars - 1) + '…' : label;
      ctx.fillText(trimmed, leftPad - 10, y + barH / 2);

      // Track
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(leftPad, y, chartW, barH);

      // Bar fill
      if (item.count > 0) {
        const fillW = Math.max(4, (chartW * pct) / 100);
        ctx.fillStyle = pct >= 95 ? '#0f766e' : (pct >= 80 ? '#d97706' : '#be123c');
        ctx.fillRect(leftPad, y, fillW, barH);

        ctx.fillStyle = '#0f172a';
        ctx.font = '600 12px Sarabun, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(pct + '% (' + item.count + ')', leftPad + chartW + 8, y + barH / 2);
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px Sarabun, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('ยังไม่บันทึก', leftPad + chartW + 8, y + barH / 2);
      }
    });
  }

  /**
   * Vertical Stacked Bar Chart: Cleaning Count Trend (Pass vs CAR)
   * buckets: [{ label, passCount, carCount }]
   */
  function renderTrendChart(canvas, buckets) {
    if (!canvas) return;
    const parentW = Math.max(320, (canvas.parentElement ? canvas.parentElement.clientWidth : 480) - 4);
    const h = 265;
    const ctx = setupHiDPI(canvas, parentW, h);

    const hasAny = buckets && buckets.some(function (b) { return (b.passCount + b.carCount) > 0; });
    if (!buckets || buckets.length === 0 || !hasAny) {
      drawEmpty(ctx, parentW, h, 'ยังไม่มีข้อมูลแนวโน้มในช่วงเวลานี้');
      return;
    }

    const leftPad = 36;
    const rightPad = 14;
    const topPad = 30;
    const bottomPad = 42;
    const chartW = parentW - leftPad - rightPad;
    const chartH = h - topPad - bottomPad;

    let maxVal = 1;
    buckets.forEach(function (b) {
      const tot = b.passCount + b.carCount;
      if (tot > maxVal) maxVal = tot;
    });
    const yMax = Math.max(2, Math.ceil(maxVal * 1.15));

    // Legend
    ctx.font = '12px Sarabun, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(leftPad, 8, 12, 10);
    ctx.fillStyle = '#334155';
    ctx.fillText('ผ่านเกณฑ์ 100%', leftPad + 16, 13);

    ctx.fillStyle = '#e11d48';
    ctx.fillRect(leftPad + 120, 8, 12, 10);
    ctx.fillStyle = '#334155';
    ctx.fillText('พบจุดบกพร่อง (CAR)', leftPad + 136, 13);

    // Horizontal grid
    const steps = Math.min(5, yMax);
    for (let i = 0; i <= steps; i++) {
      const val = Math.round((yMax / steps) * i);
      const y = topPad + chartH - (chartH * val) / yMax;
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(leftPad, y);
      ctx.lineTo(parentW - rightPad, y);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '11px Sarabun, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(String(val), leftPad - 6, y);
    }

    // Bars
    const slotW = chartW / buckets.length;
    const barW = Math.max(8, Math.min(34, slotW * 0.58));

    buckets.forEach(function (b, idx) {
      const cx = leftPad + slotW * idx + slotW / 2;
      const x = cx - barW / 2;
      const passH = (chartH * b.passCount) / yMax;
      const carH = (chartH * b.carCount) / yMax;
      const baseLine = topPad + chartH;

      if (b.passCount > 0) {
        ctx.fillStyle = '#0f766e';
        ctx.fillRect(x, baseLine - passH, barW, passH);
      }
      if (b.carCount > 0) {
        ctx.fillStyle = '#e11d48';
        ctx.fillRect(x, baseLine - passH - carH, barW, carH);
      }

      const tot = b.passCount + b.carCount;
      if (tot > 0) {
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 11px Sarabun, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(tot), cx, baseLine - passH - carH - 8);
      }

      // X-axis label (skip some if dense)
      const labelStep = buckets.length > 16 ? Math.ceil(buckets.length / 10) : 1;
      if (idx % labelStep === 0 || idx === buckets.length - 1) {
        ctx.fillStyle = '#475569';
        ctx.font = '11px Sarabun, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(b.label, cx, baseLine + 16);
      }
    });
  }

  App.Charts = {
    renderZoneChart: renderZoneChart,
    renderTrendChart: renderTrendChart
  };
})(window);
