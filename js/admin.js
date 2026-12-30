/* =========================================================
 * 목사님 전용 관리 화면
 * ========================================================= */
const Admin = {
  tab: 'report',
  urls: [],
  reportCut: null,
  TABS: [
    ['report', '📊 주간 리포트'],
    ['today', '📸 오늘의 출석자'],
    ['warnings', '⚠️ 경고'],
    ['members', '👥 형제 관리'],
    ['manual', '✍️ 수동 출석'],
    ['mileage', '🎖 마일리지'],
    ['sonagi', '📓 소나기 현황'],
    ['import', '📥 엑셀 등록'],
    ['export', '📤 전체 엑셀 전송'],
    ['long_absent', '⏳ 장기결석자'],
    ['discharged', '🗂 전역자'],
    ['settings', '⚙️ 설정'],
  ],

  showLoadingShell() {
    App.set('admin', `<div class="admin">
      <header class="admin-head"><h2>목사님 전용</h2></header>
      <section class="adm-body"><p class="muted" style="text-align:center;padding:2.5rem 0">목사님 전용 화면을 불러오는 중…</p></section>
    </div>`);
  },

  async open(tab) {
    if (App.state.screen !== 'admin') this.showLoadingShell();
    if (typeof Backend !== 'undefined' && !tab) {
      try { await Backend.syncFromServerIfChanged(); } catch (e) { }
    }
    try { await Store.processDischarges(); } catch (e) { }
    if (!tab) tab = (await Store.warnings()).some(w => !w.resolved) ? 'warnings' : 'report';
    this.tab = tab; this.render();
  },

  async render() {
    this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = [];
    const open = (await Store.warnings()).filter(w => !w.resolved).length;
    // 미건의 마일리지 & 소나기 건수 계산하여 탭 배지로 표시
    let pendingMilCount = 0;
    let pendingSonagiCount = 0;
    try {
      const [msAll, grAll, snAll] = await Promise.all([Store.membersWithStats(), Store.allGrants(), Store.sonagiList([])]);
      const gMap = {};
      grAll.forEach(g => (gMap[g.memberId] = gMap[g.memberId] || []).push(g));
      msAll.forEach(m => {
        const slots = Store.getMemberSlots(m, gMap[m.id]);
        const earned = Math.min(5, Math.floor(m.total / CONFIG.mileageUnit));
        const granted = slots.filter(sl => sl.proposedDate).length;
        if (earned > granted) pendingMilCount += (earned - granted);
      });
      pendingSonagiCount = snAll.reduce((s, r) => s + (r.pendingProposals || 0), 0);
    } catch (e) {}

    const isConn = typeof Backend !== 'undefined' && await Backend.isConfigured();
    const pending = isConn ? await Backend.pendingCount() : 0;
    const syncBadge = isConn
      ? `<span class="badge" style="background:${pending ? 'var(--gold);color:#3b2a07' : 'var(--green)'};font-size:.75rem;cursor:pointer" id="adm-sync-badge">${pending ? `☁️ 동기화 대기 ${pending}건` : '☁️ 서버 연결됨'}</span>`
      : `<span class="badge gray" style="font-size:.75rem;cursor:pointer" id="adm-sync-badge">☁️ 서버 미연결</span>`;
    App.set('admin', `<div class="admin">
      <header class="admin-head"><h2>목사님 전용 ${syncBadge}</h2>
        <div class="row" style="margin:0">
          ${isConn ? '<button class="btn ghost small" id="adm-sync-now">🔄 서버 동기화</button>' : ''}
          <button class="btn ghost" id="adm-exit">🔒 잠그고 나가기</button>
        </div>
      </header>
      <nav class="tabs">${this.TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === this.tab ? 'on' : ''}">${l}${k === 'warnings' && open ? ` <span class="badge" style="background:var(--red)">${open}</span>` : ''}${k === 'mileage' && pendingMilCount ? ` <span class="badge" style="background:#dc2626;color:#fff">미건의 ${pendingMilCount}</span>` : ''}${k === 'sonagi' && pendingSonagiCount ? ` <span class="badge" style="background:#dc2626;color:#fff">미건의 ${pendingSonagiCount}</span>` : ''}</button>`).join('')}</nav>
      <section class="adm-body" id="body"><p class="muted">불러오는 중…</p></section></div>`);
    $('#adm-exit').onclick = () => { if (typeof Backend !== 'undefined') Backend.lockSession(); App.home(); };
    $('#adm-sync-badge').onclick = () => this.open('settings');
    const syncBtn = $('#adm-sync-now');
    if (syncBtn) syncBtn.onclick = async () => {
      syncBtn.disabled = true; syncBtn.textContent = '동기화 중…';
      await Backend.repairMissingPhotosOnServer().catch(() => {});
      await Backend.syncFromServerIfChanged(true);
      const rem = await Backend.pendingCount();
      if (rem > 0) {
        await Modal.alert(`아직 서버로 전송되지 못한 작업이 <b>${rem}건</b> 남아 있어 로컬 기록을 보호했습니다.<br><span class="muted">${esc(Backend.lastError || '인터넷 연결 또는 설정 탭의 서버 연결 상태를 확인해 주세요.')}</span>`, '서버 동기화 확인');
      }
      this.render();
    };
    $$('.tabs button').forEach(b => b.onclick = () => this.open(b.dataset.tab));
    try { await this['tab_' + this.tab]($('#body')); }
    catch (e) { console.error(e); $('#body').innerHTML = `<p class="err">오류: ${esc(e.message)}</p>`; }
  },

  thumbURL(blob) { const u = URL.createObjectURL(blob); this.urls.push(u); return u; },

  unitSelect(id, withAll = false, value = '') {
    const opts = allUnitLabels().map(u => {
      const v = `${u.unit}|${u.company || ''}`;
      return `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(u.label)}</option>`;
    }).join('');
    return `<select id="${id}">${withAll ? '<option value="">전체 부대</option>' : '<option value="">부대 선택</option>'}${opts}</select>`;
  },
  parseUnit(v) { const [unit, company] = v.split('|'); return { unit, company: company || null }; },

  showPhoto(url, caption) {
    const w = Modal.open(`<img class="big-photo" src="${url}"><p class="modal-msg small">${esc(caption)}</p>
      <div class="modal-actions"><button class="btn primary" data-ok>닫기</button></div>`, 'wide');
    w.querySelector('[data-ok]').onclick = () => Modal.close(w);
  },

  /** 출석 기록 썸네일 HTML 채우기 (서버 사진 미수신 시 1탭 재시도 지원) */
  async fillThumbs(container, atts, forceServer = false) {
    const parts = [];
    for (const a of atts) {
      if (a.hasPhoto) {
        const b = await Store.getPhoto(a.id, forceServer);
        if (b) {
          const url = this.thumbURL(b);
          parts.push(`<figure data-url="${url}" data-cap="${esc(a.fileName)}" data-att-id="${esc(a.id)}"><img src="${url}" data-photo-id="${esc(a.id)}"><figcaption>${esc(a.fileName)}</figcaption></figure>`);
          continue;
        }
        parts.push(`<figure class="nophoto" data-retry-att="${esc(a.id)}"><div><span>사진 미동기화</span><button type="button" class="btn small ghost" data-retry-btn="${esc(a.id)}" style="margin-top:.35rem;font-size:.72rem;padding:.2em .55em">🔄 다시 불러오기</button></div><figcaption>${esc(a.fileName)}</figcaption></figure>`);
        continue;
      }
      parts.push(`<figure class="nophoto"><div>${a.manual ? '수동 보정<br>' + esc(a.reason || '') : '사진 없음'}</div><figcaption>${esc(a.fileName)}</figcaption></figure>`);
    }
    container.innerHTML = parts.join('');
    $$('figure[data-url]', container).forEach(f => f.onclick = () => this.showPhoto(f.dataset.url, f.dataset.cap));
    // 손상/절단된 캐시 이미지가 로드 실패하면 서버에서 1회 자동 재요청
    $$('img[data-photo-id]', container).forEach(img => {
      img.onerror = async () => {
        if (img.dataset.retried) return;
        img.dataset.retried = '1';
        const attObj = atts.find(x => String(x.id) === String(img.dataset.photoId));
        if (!attObj) return;
        const fresh = await Store.getPhoto(attObj.id, true);
        if (fresh) {
          const u = this.thumbURL(fresh);
          img.src = u;
          const fig = img.closest('figure');
          if (fig) fig.dataset.url = u;
        }
      };
    });
    $$('[data-retry-btn]', container).forEach(btn => {
      btn.onclick = async e => {
        e.stopPropagation();
        btn.disabled = true;
        btn.textContent = '불러오는 중…';
        await this.fillThumbs(container, atts, true);
      };
    });
  },

  /**
   * 커스텀 달력 + 연·월·일 3컬럼 슬라이드 휠 날짜 선택기
   * - 기본: 달력 보기 (날짜 바로 선택)
   * - 상단 '0000년 00월 ▾' 클릭 시: 연·월·일 모두 슬라이드(스크롤 스냅)로 한 번에 선택 가능
   */
  openDatePicker({ value = '', min = '', max = '', title = '날짜 선택' } = {}) {
    return new Promise(resolve => {
      const today = todayStr();
      const maxStr = max || '';
      const minStr = min || '';
      const clampDateStr = s => {
        let out = normalizeDate(s) || today;
        if (maxStr && out > maxStr) out = maxStr;
        if (minStr && out < minStr) out = minStr;
        return out;
      };
      const initStr = clampDateStr(value || today);
      let [selY, selM, selD] = initStr.split('-').map(Number);
      let viewY = selY;
      let viewM = selM;
      let mode = 'cal'; // 'cal' | 'wheel'

      const maxParts = maxStr ? maxStr.split('-').map(Number) : null;
      const minParts = minStr ? minStr.split('-').map(Number) : null;
      const todayY = new Date().getFullYear();
      const minYear = minParts ? minParts[0] : Math.min(2024, selY - 2, todayY - 2);
      const maxYear = maxParts ? maxParts[0] : Math.max(selY + 2, todayY + 2);
      const years = [];
      for (let y = minYear; y <= maxYear; y++) years.push(y);

      const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
      const curStr = () => `${selY}-${pad(selM)}-${pad(selD)}`;
      const applySelClamp = () => {
        const md = daysInMonth(selY, selM);
        if (selD > md) selD = md;
        const c = clampDateStr(curStr());
        [selY, selM, selD] = c.split('-').map(Number);
      };
      const fmtPreview = s => {
        const [y, m, d] = s.split('-').map(Number);
        return `${y}년 ${m}월 ${d}일 (${weekdayOf(s)})`;
      };

      const w = Modal.open(`
        <div class="dp-wrap">
          <div class="dp-top-title">
            <h3 style="margin:0;font-size:1.05rem">${esc(title)}</h3>
            <span class="dp-preview-badge" id="dp-preview">${esc(fmtPreview(curStr()))}</span>
          </div>
          <div id="dp-body"></div>
          <div class="dp-footer">
            <button type="button" class="btn small ghost" id="dp-today">오늘</button>
            <div style="display:flex;gap:.45rem">
              <button type="button" class="btn ghost" id="dp-cancel">취소</button>
              <button type="button" class="btn primary" id="dp-ok">✔ 확인</button>
            </div>
          </div>
        </div>`, 'dp-modal');

      const updatePreview = () => {
        const el = $('#dp-preview', w);
        if (el) el.textContent = fmtPreview(curStr());
      };

      const renderCal = () => {
        const firstDow = new Date(viewY, viewM - 1, 1).getDay();
        const totalDays = daysInMonth(viewY, viewM);
        const canPrev = !minParts || (viewY > minParts[0] || (viewY === minParts[0] && viewM > minParts[1]));
        const canNext = !maxParts || (viewY < maxParts[0] || (viewY === maxParts[0] && viewM < maxParts[1]));
        const cells = [];
        for (let i = 0; i < firstDow; i++) cells.push('<span class="dp-cell empty"></span>');
        for (let d = 1; d <= totalDays; d++) {
          const ds = `${viewY}-${pad(viewM)}-${pad(d)}`;
          const disabled = (minStr && ds < minStr) || (maxStr && ds > maxStr);
          const isSel = (viewY === selY && viewM === selM && d === selD);
          const isToday = ds === today;
          const dow = (firstDow + d - 1) % 7;
          const dowCls = dow === 0 ? 'sun' : (dow === 6 ? 'sat' : '');
          cells.push(`<button type="button" class="dp-cell ${dowCls} ${isSel ? 'on' : ''} ${isToday ? 'today' : ''}" data-dp-day="${d}" ${disabled ? 'disabled' : ''}>${d}</button>`);
        }

        $('#dp-body', w).innerHTML = `
          <div class="dp-cal-head">
            <button type="button" class="dp-nav-btn" id="dp-prev" ${canPrev ? '' : 'disabled'} aria-label="이전 달">‹</button>
            <button type="button" class="dp-ym-btn" id="dp-ym-btn" title="눌러서 연·월·일 슬라이드 선택">
              <span>${viewY}년 ${viewM}월</span> <span class="dp-ym-caret">▾</span>
              <small>연·월·일 슬라이드</small>
            </button>
            <button type="button" class="dp-nav-btn" id="dp-next" ${canNext ? '' : 'disabled'} aria-label="다음 달">›</button>
          </div>
          <div class="dp-week-row">
            <span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="sat">토</span>
          </div>
          <div class="dp-grid">${cells.join('')}</div>`;

        $('#dp-prev', w).onclick = () => {
          viewM--;
          if (viewM < 1) { viewM = 12; viewY--; }
          renderCal();
        };
        $('#dp-next', w).onclick = () => {
          viewM++;
          if (viewM > 12) { viewM = 1; viewY++; }
          renderCal();
        };
        $('#dp-ym-btn', w).onclick = () => {
          selY = viewY;
          selM = viewM;
          applySelClamp();
          updatePreview();
          mode = 'wheel';
          renderWheel();
        };
        $$('[data-dp-day]', w).forEach(b => b.onclick = () => {
          selY = viewY;
          selM = viewM;
          selD = Number(b.dataset.dpDay);
          applySelClamp();
          updatePreview();
          renderCal();
        });
      };

      const renderWheel = () => {
        const ITEM_H = 44;
        const totalDays = daysInMonth(selY, selM);
        const months = Array.from({ length: 12 }, (_, i) => i + 1);
        const days = Array.from({ length: totalDays }, (_, i) => i + 1);

        $('#dp-body', w).innerHTML = `
          <div class="dp-wheel-head">
            <span style="font-weight:800;color:var(--navy);font-size:.92rem">연 · 월 · 일 슬라이드 선택</span>
            <button type="button" class="btn small ghost" id="dp-back-cal">📅 달력 보기</button>
          </div>
          <div class="dp-wheel-box">
            <div class="dp-wheel-highlight" aria-hidden="true"></div>
            <div class="dp-wheel-cols">
              <div class="dp-wheel-col" id="dp-w-y" data-wheel="y">
                <div class="dp-wheel-pad"></div>
                ${years.map(y => `<div class="dp-wheel-item ${y === selY ? 'on' : ''}" data-val="${y}">${y}년</div>`).join('')}
                <div class="dp-wheel-pad"></div>
              </div>
              <div class="dp-wheel-col" id="dp-w-m" data-wheel="m">
                <div class="dp-wheel-pad"></div>
                ${months.map(m => {
                  const dis = (maxParts && selY === maxParts[0] && m > maxParts[1]) || (minParts && selY === minParts[0] && m < minParts[1]);
                  return `<div class="dp-wheel-item ${m === selM ? 'on' : ''} ${dis ? 'dis' : ''}" data-val="${m}">${m}월</div>`;
                }).join('')}
                <div class="dp-wheel-pad"></div>
              </div>
              <div class="dp-wheel-col" id="dp-w-d" data-wheel="d">
                <div class="dp-wheel-pad"></div>
                ${days.map(d => {
                  const ds = `${selY}-${pad(selM)}-${pad(d)}`;
                  const dis = (maxStr && ds > maxStr) || (minStr && ds < minStr);
                  return `<div class="dp-wheel-item ${d === selD ? 'on' : ''} ${dis ? 'dis' : ''}" data-val="${d}">${d}일</div>`;
                }).join('')}
                <div class="dp-wheel-pad"></div>
              </div>
            </div>
          </div>
          <p class="muted" style="margin:.45rem 0 0;font-size:.78rem;text-align:center">위아래로 밀거나(슬라이드) 항목을 눌러 연·월·일을 한 번에 고르세요.</p>`;

        const wy = $('#dp-w-y', w);
        const wm = $('#dp-w-m', w);
        const wd = $('#dp-w-d', w);

        const scrollToVal = (col, list, val, smooth = false) => {
          const idx = Math.max(0, list.indexOf(val));
          col.scrollTo({ top: idx * ITEM_H, behavior: smooth ? 'smooth' : 'auto' });
          $$('.dp-wheel-item', col).forEach((el, i) => el.classList.toggle('on', i === idx));
        };

        const rebuildDaysAndRefresh = () => {
          const oldSelY = selY, oldSelM = selM, oldSelD = selD;
          applySelClamp();
          viewY = selY; viewM = selM;
          updatePreview();

          // 월 disabled 표시 갱신
          $$('.dp-wheel-item', wm).forEach(el => {
            const m = Number(el.dataset.val);
            const dis = (maxParts && selY === maxParts[0] && m > maxParts[1]) || (minParts && selY === minParts[0] && m < minParts[1]);
            el.classList.toggle('dis', !!dis);
          });

          // 일 목록 길이 또는 경계 변경 시 재구성
          const newTotalDays = daysInMonth(selY, selM);
          const curDayItems = $$('.dp-wheel-item', wd);
          if (curDayItems.length !== newTotalDays) {
            const newDays = Array.from({ length: newTotalDays }, (_, i) => i + 1);
            wd.innerHTML = `<div class="dp-wheel-pad"></div>`
              + newDays.map(d => {
                const ds = `${selY}-${pad(selM)}-${pad(d)}`;
                const dis = (maxStr && ds > maxStr) || (minStr && ds < minStr);
                return `<div class="dp-wheel-item ${d === selD ? 'on' : ''} ${dis ? 'dis' : ''}" data-val="${d}">${d}일</div>`;
              }).join('')
              + `<div class="dp-wheel-pad"></div>`;
            bindItemClicks(wd, newDays, 'd');
          } else {
            curDayItems.forEach(el => {
              const d = Number(el.dataset.val);
              const ds = `${selY}-${pad(selM)}-${pad(d)}`;
              const dis = (maxStr && ds > maxStr) || (minStr && ds < minStr);
              el.classList.toggle('dis', !!dis);
            });
          }
          if (selY !== oldSelY) scrollToVal(wy, years, selY, true);
          if (selM !== oldSelM) scrollToVal(wm, months, selM, true);
          const dArr = Array.from({ length: newTotalDays }, (_, i) => i + 1);
          scrollToVal(wd, dArr, selD, selD !== oldSelD);
          $$('.dp-wheel-item', wy).forEach(el => el.classList.toggle('on', Number(el.dataset.val) === selY));
          $$('.dp-wheel-item', wm).forEach(el => el.classList.toggle('on', Number(el.dataset.val) === selM));
          $$('.dp-wheel-item', wd).forEach(el => el.classList.toggle('on', Number(el.dataset.val) === selD));
        };

        const bindWheel = (col, getList, key) => {
          let timer = null;
          col.onscroll = () => {
            const list = getList();
            const idx = Math.max(0, Math.min(list.length - 1, Math.round(col.scrollTop / ITEM_H)));
            $$('.dp-wheel-item', col).forEach((el, i) => el.classList.toggle('on', i === idx));
            clearTimeout(timer);
            timer = setTimeout(() => {
              const val = list[idx];
              if (key === 'y') selY = val;
              else if (key === 'm') selM = val;
              else selD = val;
              rebuildDaysAndRefresh();
            }, 85);
          };
        };

        const bindItemClicks = (col, list, key) => {
          $$('.dp-wheel-item', col).forEach((el, idx) => {
            el.onclick = () => {
              const val = list[idx];
              if (key === 'y') selY = val;
              else if (key === 'm') selM = val;
              else selD = val;
              col.scrollTo({ top: idx * ITEM_H, behavior: 'smooth' });
              rebuildDaysAndRefresh();
            };
          });
        };

        bindItemClicks(wy, years, 'y');
        bindItemClicks(wm, months, 'm');
        bindItemClicks(wd, days, 'd');
        bindWheel(wy, () => years, 'y');
        bindWheel(wm, () => months, 'm');
        bindWheel(wd, () => Array.from({ length: daysInMonth(selY, selM) }, (_, i) => i + 1), 'd');

        // 초기 위치 즉시 중앙 정렬
        requestAnimationFrame(() => {
          scrollToVal(wy, years, selY, false);
          scrollToVal(wm, months, selM, false);
          scrollToVal(wd, days, selD, false);
        });

        $('#dp-back-cal', w).onclick = () => {
          viewY = selY;
          viewM = selM;
          mode = 'cal';
          renderCal();
        };
      };

      $('#dp-today', w).onclick = () => {
        const t = clampDateStr(today);
        [selY, selM, selD] = t.split('-').map(Number);
        viewY = selY; viewM = selM;
        updatePreview();
        if (mode === 'wheel') renderWheel();
        else renderCal();
      };
      $('#dp-cancel', w).onclick = () => { Modal.close(w); resolve(null); };
      $('#dp-ok', w).onclick = () => {
        applySelClamp();
        const result = curStr();
        Modal.close(w);
        resolve(result);
      };

      renderCal();
    });
  },

  /* ===================== 주간 리포트 (기본값: 지금 시점 + 최근 주일 순서 선택 + 날짜 직접 지정) ===================== */
  async tab_report(body) {
    const today = todayStr();
    const cuts = Report.recentCutoffs(12);
    // 기본값을 '지금 시점(now)'으로 설정
    const sel = this.reportCut || 'now';
    if (!this.reportEnd || !this.reportStart) {
      const refCut = sel === 'now' ? new Date() : (sel === 'custom' ? new Date() : new Date(+sel));
      this.reportEnd = fmtDate(refCut);
      this.reportStart = fmtDate(new Date(refCut.getTime() - 6 * 864e5));
    }

    body.innerHTML = `
      <div class="card" style="margin-bottom:.8rem;padding:.9rem 1.1rem;background:#f8fafc;border:1.5px solid #cbd5e1">
        <div class="toolbar" style="margin-bottom:.5rem;gap:.6rem;align-items:center">
          <label style="font-weight:700;color:var(--navy)">기준:
            <select id="cut" style="margin-left:.3rem">
              <option value="now" ${sel === 'now' ? 'selected' : ''}>지금 시점 (기본 · 최근 1주일)</option>
              ${cuts.map(c => `<option value="${c.getTime()}" ${String(c.getTime()) === sel ? 'selected' : ''}>${fmtDate(c)} (일) 13:00</option>`).join('')}
              <option value="custom" ${sel === 'custom' ? 'selected' : ''}>직접 날짜 지정 (${esc(this.reportStart)} ~ ${esc(this.reportEnd)})</option>
            </select>
          </label>
          <span style="color:#94a3b8">|</span>
          <label style="display:inline-flex;align-items:center;gap:.35rem;font-weight:700">
            시작일 <input type="date" id="rep-start" value="${esc(this.reportStart)}" max="${esc(today)}">
          </label>
          <span>~</span>
          <label style="display:inline-flex;align-items:center;gap:.35rem;font-weight:700">
            종료일 <input type="date" id="rep-end" value="${esc(this.reportEnd)}" max="${esc(today)}">
          </label>
        </div>
        <p class="muted" style="margin:0;font-size:.82rem">
          ※ ‘기준’에서 <b>지금 시점</b>이나 <b>최근 주일</b>을 순서대로 고르시거나, 우측 달력에서 <b>몇 월 며칠부터 몇 월 며칠까지</b>를 직접 선택하실 수 있습니다. (종료일 선택 시 기본 1주일로 자동 세팅)
        </p>
      </div>
      <div class="report-action-grid">
        <button class="btn primary" id="share-excel">📧 출석통계 엑셀 메일발송</button>
        <button class="btn ghost" id="view-excel" style="border-color:#1e3a8a;color:#1e3a8a">📊 출석통계 엑셀 보기</button>
        <button class="btn primary" id="share-ach-photos" style="background:#1e3a8a">📸 24회 달성자 사진 메일발송</button>
        <button class="btn ghost" id="view-ach-photos" style="border-color:#1e3a8a;color:#1e3a8a">🔍 24회 달성자 사진 보기</button>
        <button class="btn primary" id="share-first-photos" style="background:var(--green)">🌱 새신자 사진 메일 발송</button>
        <button class="btn ghost" id="view-first-photos" style="border-color:var(--green);color:var(--green)">🔍 새신자 사진 보기</button>
      </div>
      <div class="toolbar" style="gap:.5rem;margin-bottom:.6rem">
        <button class="btn ghost small" id="dl-week-xl">💾 엑셀(.xlsx) 다운로드</button>
        <button class="btn ghost small" id="copy">📋 본문 복사</button>
      </div>
      <div class="note" style="line-height:1.6">
        💡 <b>리포트 메일 발송 및 바로 보기 안내</b>: 각 항목의 <b>메일발송</b> 버튼 바로 옆 <b>보기</b> 버튼을 누르면 이 기기 화면에서 엑셀표·24회 달성자·새신자 사진을 바로 확인하고, 형제 이름을 누르면 해당 형제의 <b>24회차 출석 이력(사진+날짜)</b>을 바로 검증할 수 있습니다.
      </div>
      <div id="rep"><p class="muted">계산 중…</p></div>`;

    const cutSelect = $('#cut');
    const startInput = $('#rep-start');
    const endInput = $('#rep-end');

    cutSelect.onchange = e => {
      const v = e.target.value;
      this.reportCut = v;
      if (v === 'now') {
        const now = new Date();
        this.reportEnd = fmtDate(now);
        this.reportStart = fmtDate(new Date(now.getTime() - 6 * 864e5));
      } else if (v !== 'custom') {
        const dt = new Date(+v);
        this.reportEnd = fmtDate(dt);
        this.reportStart = fmtDate(new Date(dt.getTime() - 7 * 864e5));
      }
      this.render();
    };

    // 종료일을 바꾸면 종료일로부터 1주일(7일간)로 시작일 자동 세팅
    endInput.onchange = () => {
      const endVal = endInput.value || today;
      const [ey, em, ed] = endVal.split('-').map(Number);
      const endDt = new Date(ey, em - 1, ed);
      this.reportCut = 'custom';
      this.reportEnd = endVal;
      this.reportStart = fmtDate(new Date(endDt.getTime() - 6 * 864e5));
      this.render();
    };

    // 시작일을 직접 바꾸면 사용자가 선택한 시작일~종료일 그대로 적용
    startInput.onchange = () => {
      const sVal = startInput.value || today;
      this.reportCut = 'custom';
      this.reportStart = sVal;
      if (this.reportEnd && sVal > this.reportEnd) {
        this.reportEnd = sVal;
      }
      this.render();
    };

    let r;
    if (sel === 'custom') {
      r = await Report.build(null, this.reportStart, this.reportEnd);
    } else {
      const cutDate = sel === 'now' ? new Date() : new Date(+sel);
      r = await Report.build(cutDate);
    }

    const text = Report.text(r);
    const firstText = Report.firstTimersText(r);
    const title = `[${CONFIG.churchName}] 주간 예배 출석 리포트 (${fmtDate(r.cutoff)})`;
    const firstTimers = r.firstTimers || [];

    $('#rep').innerHTML = `
      <h3>기간: ${Report.periodText(r)}</h3>
      <h3>📋 날짜별 · 부대별 출석 현황</h3>
      ${this.statsTable(r.stats)}

      <h3>🌱 오늘(기간 내) 처음 온 사람 명단 (총 ${firstTimers.length}명)</h3>
      ${firstTimers.length ? `
        <div class="card" style="border:2px solid #86efac;background:#f0fdf4">
          <div class="tbl-wrap" style="max-height:240px;overflow-y:auto;background:#fff">
            <table class="tbl">
              <thead><tr><th>연번</th><th>첫 출석 일시</th><th>소속부대</th><th>이름</th><th>전역일</th><th>구분</th></tr></thead>
              <tbody>
                ${firstTimers.map((a, idx) => `
                  <tr>
                    <td>${idx + 1}</td>
                    <td>${a.date}(${weekdayOf(a.date)}) ${a.time}</td>
                    <td>${esc(a.label)}</td>
                    <td>${this.memberLink(a.person?.id, a.memberName)} <span class="badge" style="background:var(--green)">🌱 첫출석</span></td>
                    <td>${fmtYYMMDD(a.dischargeDate)}</td>
                    <td>${a.manual ? `<span class="badge">수동</span> ${esc(a.reason || '')}` : '📸 사진인증'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="thumbs" id="first-timer-thumbs" style="margin-top:.7rem"><p class="muted">처음 온 사람 사진 불러오는 중…</p></div>
          <div class="row" style="margin-top:.6rem">
            <button class="btn small primary" style="background:var(--green);font-weight:700" id="btn-card-share-first">🌱 새신자 사진 메일 발송 (${firstTimers.filter(a => a.hasPhoto).length}장)</button>
            <button class="btn small ghost" id="btn-card-dl-first">💾 새신자 사진(${firstTimers.filter(a => a.hasPhoto).length}장) 저장</button>
          </div>
        </div>
      ` : '<p class="muted">이 기간에 처음 온 신규 출석자가 없습니다.</p>'}

      <h3>📋 기간 내 예배 출석자 명단 (총 ${(r.periodAtts || []).length}명)</h3>
      ${(r.periodAtts || []).length ? `
        <div class="card">
          <div class="tbl-wrap" style="max-height:280px;overflow-y:auto">
            <table class="tbl">
              <thead><tr><th>연번</th><th>날짜 · 시간</th><th>소속부대</th><th>이름</th><th>전역일</th><th>누적출석</th><th>구분</th></tr></thead>
              <tbody>
                ${r.periodAtts.map((a, idx) => `
                  <tr>
                    <td>${idx + 1}</td>
                    <td>${a.date}(${weekdayOf(a.date)}) ${a.time}</td>
                    <td>${esc(a.label)}</td>
                    <td>${this.memberLink(a.person?.id, a.memberName)}${a.isFirstVisit ? ' <span class="badge" style="background:var(--green)">🌱 첫출석</span>' : ''}</td>
                    <td>${fmtYYMMDD(a.dischargeDate)}</td>
                    <td><b>${a.cumCount}회</b></td>
                    <td>${a.manual ? `<span class="badge">수동</span> ${esc(a.reason || '')}` : '📸 사진인증'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : '<p class="muted">이 기간에 출석한 인원이 없습니다.</p>'}

      <h3>🗂 이 기간 전역일 도래자 (${(r.dischargees || []).length}명) 및 7일 내 전역예정 (${(r.upcomingDischarge || []).length}명)</h3>
      ${((r.dischargees || []).length || (r.upcomingDischarge || []).length) ? `
        <div class="card" style="border:1.5px solid #94a3b8;background:#f8fafc;margin-bottom:1rem">
          ${(r.dischargees || []).length ? `
            <div style="font-weight:700;color:#0f172a;margin-bottom:.4rem">■ 기간 내 전역자 (${r.dischargees.length}명)</div>
            <div class="tbl-wrap" style="max-height:200px;overflow-y:auto;background:#fff;margin-bottom:.6rem">
              <table class="tbl">
                <thead><tr><th>연번</th><th>소속부대</th><th>이름</th><th>전역일</th><th>최종누적출석</th></tr></thead>
                <tbody>
                  ${r.dischargees.map((d, idx) => `
                    <tr>
                      <td>${idx + 1}</td>
                      <td>${esc(d.label)}</td>
                      <td>${this.memberLink(d.person?.id, d.name)} <span class="badge gray">전역</span></td>
                      <td>${fmtYYMMDD(d.dischargeDate)}</td>
                      <td><b>${d.total}회</b></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : '<p class="muted" style="margin:0 0 .5rem">이 기간 전역일이 도래한 인원이 없습니다.</p>'}
          ${(r.upcomingDischarge || []).length ? `
            <div style="font-weight:700;color:#1e3a8a;margin-bottom:.4rem">▶ 다음 7일 내 전역 예정자 (${r.upcomingDischarge.length}명)</div>
            <div class="tbl-wrap" style="max-height:160px;overflow-y:auto;background:#fff">
              <table class="tbl">
                <thead><tr><th>연번</th><th>소속부대</th><th>이름</th><th>전역일</th><th>현재누적출석</th></tr></thead>
                <tbody>
                  ${r.upcomingDischarge.map((d, idx) => `
                    <tr>
                      <td>${idx + 1}</td>
                      <td>${esc(d.label)}</td>
                      <td>${this.memberLink(d.person?.id, d.name)}</td>
                      <td>${fmtYYMMDD(d.dischargeDate)}</td>
                      <td><b>${d.total}회</b></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : ''}
        </div>
      ` : '<p class="muted">이 기간 전역자 및 7일 내 전역 예정자가 없습니다.</p>'}

      <h3>🎖 ${CONFIG.mileageUnit}회 단위 마일리지 달성자 (${r.achievers.length}건)</h3>
      ${r.achievers.length ? r.achievers.map((a, i) => `
        <div class="card ach">
          <div class="ach-head">${esc(unitLabel(a.person))} ${this.memberLink(a.person?.id, a.person.name, Math.round(a.milestone / CONFIG.mileageUnit))}
            <span class="badge">${a.milestone}회째 달성</span>${a.person.discharged ? '<span class="badge gray">전역</span>' : ''}</div>
          <div class="ach-meta">현재 누적 ${a.total}회 · 지급 완료 ${a.grantedBlocks}회 · 지급 대상 ${a.earnedBlocks}회 ·
            <b class="${a.pendingBlocks ? 'red' : ''}">미지급 ${a.pendingBlocks}회</b> · 전역 ${fmtYYMMDD(a.person.dischargeDate)}
            ${a.missing ? `<br>※ 사진촬영 전/수기 출석 ${a.missing}회 포함` : ''}</div>
          ${a.blockDates && a.blockDates.length ? `
            <div style="margin:.6rem 0;background:#fff;border:1.5px solid #cbd5e1;border-radius:8px;padding:.6rem .8rem">
              <div style="font-weight:700;color:var(--navy);font-size:.85rem;margin-bottom:.35rem">
                📅 이번 회기(${a.milestone - CONFIG.mileageUnit + 1}~${a.milestone}회) 출석 날짜 (월-일 표):
              </div>
              <table style="width:100%;font-size:.8rem;border-collapse:collapse;text-align:center">
                <tbody>
                  ${Report.dateGridRows(a.blockDates, 10).map((row, ri) => {
                    const st = a.milestone - CONFIG.mileageUnit + 1 + ri * 10;
                    const en = st + row.length - 1;
                    return `<tr style="border-bottom:1px solid #e2e8f0">
                      <th style="padding:.3rem .5rem;background:#f1f5f9;color:#475569;width:80px;white-space:nowrap">${st}~${en}회</th>
                      ${row.map(d => `<td style="padding:.3rem .4rem;font-weight:600;color:#0f172a">${d}</td>`).join('')}
                      ${Array.from({ length: 10 - row.length }).map(() => '<td style="background:#f8fafc"></td>').join('')}
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          ` : ''}
          <details><summary>전체 예배 날짜 (${a.allDates.length}회)</summary>
            <div class="chips">${a.allDates.map((d, idx) => `<span>${idx + 1}회 ${esc(d)}</span>`).join('')}</div></details>
          <div class="thumbs ach-thumbs" data-i="${i}"><p class="muted">사진 불러오는 중…</p></div>
          <div class="row">
            <button class="btn small primary" data-share="${i}">📧 이 형제만 메일 발송</button>
            <button class="btn small primary" style="background:var(--green)" data-ach-grant="${a.person.id}">🎖 건의일 입력/조치 (언제부·언제 건의)</button>
            <button class="btn small ghost" data-dl="${i}">💾 증빙시트·사진(${a.block.filter(b => b.hasPhoto).length}장) 저장</button>
          </div>
        </div>`).join('') : '<p class="muted">이 기간에 24회 단위를 새로 달성한 형제가 없습니다.</p>'}

      <details><summary>메일 본문 미리보기</summary><pre class="pre">${esc(text)}</pre></details>`;

    // 형제 이름 클릭 시 해당 회차(24회 단위) 출석 이력 모달 바로 열기 + 모든 버튼 즉시 바인딩
    this.bindMemberHistoryLinks($('#rep'));

    const csvExcelFile = Report.buildWeeklyCsvFile(r);
    let xlFileCache = null;
    const xlPromise = Report.buildWeeklyExcelFile(r).then(f => { xlFileCache = f; return f; });

    let achAssetsCache = null;
    let firstPhotosCache = null;
    const assetsPromise = Promise.all([
      Promise.all(r.achievers.map(a => this.buildBrotherBlockAssets(a.person, Math.round(a.milestone / CONFIG.mileageUnit)))),
      photoFiles(firstTimers),
    ]).then(([achRes, firstRes]) => {
      achAssetsCache = achRes;
      firstPhotosCache = firstRes;
      return { achRes, firstRes };
    });

    const getExcelShareTarget = xl => {
      let target = [csvExcelFile].filter(Boolean);
      if (xl && typeof navigator.canShare === 'function') {
        try { if (navigator.canShare({ files: [xl] })) target = [xl]; } catch (e) {}
      }
      return target;
    };

    $('#dl-week-xl').onclick = async () => {
      const xl = xlFileCache || await xlPromise;
      if (!xl) return Modal.alert('엑셀 생성 도구를 불러오지 못했습니다.');
      downloadBlob(xl, xl.name);
    };

    $('#share-excel').onclick = async () => {
      const xl = xlFileCache || await xlPromise;
      shareReport(title, text, getExcelShareTarget(xl), xl ? [xl] : [csvExcelFile]);
    };

    $('#view-excel').onclick = () => this.viewWeeklyExcelModal(r, xlFileCache || xlPromise, title, text);

    $('#share-ach-photos').onclick = async () => {
      if (!r.achievers.length) {
        return Modal.alert('선택한 기간에 24회 마일리지를 새로 달성한 형제가 없습니다.<br>(출석 명단과 통계는 <b>‘📧 출석통계 엑셀 메일발송’</b> 버튼을 눌러 보내실 수 있습니다.)');
      }
      const { achRes } = achAssetsCache ? { achRes: achAssetsCache } : await assetsPromise;
      const sheetFiles = achRes.map(x => x.sheetFile).filter(Boolean);
      const allFiles = achRes.flatMap(x => [x.sheetFile, ...x.indivFiles]).filter(Boolean);
      if (!allFiles.length) return Modal.alert('첨부할 달성자 증빙 파일을 생성하지 못했습니다.');
      const achText = Report.achieversOnlyText(r);
      const totalPhotoCnt = achRes.reduce((s, x) => s + x.indivFiles.length, 0);
      shareReport(
        `${title} - 24회 달성자(${r.achievers.length}명·사진${totalPhotoCnt}장)`,
        achText,
        allFiles,
        sheetFiles.length ? sheetFiles : allFiles
      );
    };

    $('#view-ach-photos').onclick = () => this.viewAchieverPhotosModal(r, title);

    const doShareFirstPhotos = async () => {
      if (!firstTimers.length) {
        return Modal.alert('선택한 기간에 처음 온 신규 출석자가 없습니다.');
      }
      const { firstRes } = firstPhotosCache ? { firstRes: firstPhotosCache } : await assetsPromise;
      const itemsWithBlob = await Promise.all(firstTimers.map(async a => ({
        line1: `[${a.label}] ${a.memberName} (전역 ${fmtYYMMDD(a.dischargeDate) || '미입력'})`,
        line2: `${a.date}(${weekdayOf(a.date)}) ${a.time} 첫 출석 · ${a.manual ? '수동입력' : '사진인증'}`,
        blob: a.hasPhoto ? await Store.getPhoto(a.id) : null,
      })));
      const sheetFile = await buildMultiPhotoSheetFile(`${CONFIG.churchName} 새신자 출석 인증 (${firstTimers.length}명)`, itemsWithBlob);
      const shareList = [sheetFile, ...firstRes].filter(Boolean);
      const dlList = sheetFile ? [sheetFile] : firstRes;
      if (!shareList.length) return Modal.alert('첨부할 새신자 사진 또는 증빙 시트를 생성하지 못했습니다.');
      shareReport(`${title} - 새신자(${firstTimers.length}명·사진${firstRes.length}장)`, firstText, shareList, dlList);
    };

    const shareFirstBtn = $('#share-first-photos');
    if (shareFirstBtn) shareFirstBtn.onclick = doShareFirstPhotos;
    if ($('#btn-card-share-first')) $('#btn-card-share-first').onclick = doShareFirstPhotos;
    if ($('#view-first-photos')) $('#view-first-photos').onclick = () => this.viewFirstTimerPhotosModal(r, title, firstText);
    if ($('#btn-card-dl-first')) $('#btn-card-dl-first').onclick = async () => {
      const { firstRes } = firstPhotosCache ? { firstRes: firstPhotosCache } : await assetsPromise;
      if (!firstRes.length) return Modal.alert('저장할 새신자 사진 파일이 없습니다.');
      downloadFiles(firstRes);
    };

    $$('[data-share]').forEach(b => b.onclick = async () => {
      const idx = +b.dataset.share;
      const a = r.achievers[idx];
      if (!a) return;
      const stage = Math.round(a.milestone / CONFIG.mileageUnit);
      await this.shareSingleBrother(a.person, stage, r);
    });

    $$('[data-dl]').forEach(b => b.onclick = async () => {
      const idx = +b.dataset.dl;
      const { achRes } = achAssetsCache ? { achRes: achAssetsCache } : await assetsPromise;
      const asset = achRes[idx];
      if (!asset) return;
      const list = [asset.sheetFile, ...asset.indivFiles].filter(Boolean);
      if (!list.length) return Modal.alert('저장할 사진이 없습니다.');
      downloadFiles(list);
    });

    $$('[data-ach-grant]').forEach(b => b.onclick = async () => {
      const mId = b.dataset.achGrant;
      const m = await Store.memberWithStats(mId);
      if (!m) return Modal.alert('전역 처리되었거나 찾을 수 없는 형제입니다.');
      const grants = await Store.grantsOf(mId);
      const slots = Store.getMemberSlots(m, grants);
      this.openMileageModal({ m, slots });
    });

    $('#copy').onclick = async () => {
      if (await copyReportText(text)) Modal.alert('본문을 복사했어요.');
      else Modal.alert('복사에 실패했어요.');
    };

    // 썸네일 및 비동기 버튼 카운트 업데이트 (사용자 클릭을 블로킹하지 않음)
    if ($('#first-timer-thumbs')) {
      await this.fillThumbs($('#first-timer-thumbs'), firstTimers);
    }
    for (const el of $$('.ach-thumbs', $('#rep'))) {
      await this.fillThumbs(el, r.achievers[+el.dataset.i].block);
    }
    const { achRes, firstRes } = await assetsPromise;
    const totalAchPhotos = achRes.reduce((s, x) => s + x.indivFiles.length, 0);
    const shareAchBtn = $('#share-ach-photos');
    if (shareAchBtn) {
      shareAchBtn.textContent = `📸 24회 달성자 사진 메일발송 (${r.achievers.length}명·${totalAchPhotos}장)`;
    }
    if (shareFirstBtn) {
      shareFirstBtn.textContent = `🌱 새신자 사진 메일 발송 (${firstTimers.length}명·${firstRes.length}장)`;
    }
  },

  /* ===================== 📸 오늘의 출석자 (선택한 날짜의 예배 참석자 전체 사진을 한눈에 확인) ===================== */
  async tab_today(body) {
    const today = todayStr();
    const people = await Store.allPeopleFull();
    const allAtts = [];
    people.forEach(p => {
      const base = p.baseCount || 0;
      (p.atts || []).forEach((a, idx) => {
        allAtts.push({
          ...a,
          person: p,
          label: unitLabel(p),
          memberName: p.name,
          dischargeDate: p.dischargeDate,
          discharged: !!p.discharged,
          cumCount: base + idx + 1,
        });
      });
    });

    // 출석 기록이 있는 날짜 목록 (최신순)
    const worshipDates = [...new Set(allAtts.map(a => a.date))].sort((a, b) => b.localeCompare(a));
    if (!this.todayViewDate) {
      this.todayViewDate = worshipDates.includes(today) ? today : (worshipDates[0] || today);
    }
    if (!this.tdSortMode) {
      this.tdSortMode = 'unit_name'; // 기본값: 부대별 가나다순 정렬
    }

    const sortButtons = [
      ['all_time', '⏰ 전체 시간순 정렬'],
      ['unit_time', '🏢⏰ 부대별 시간순 정렬'],
      ['all_name', '🔤 전체 가나다순 정렬'],
      ['unit_name', '🏢 부대별 가나다순 정렬'],
    ];

    body.innerHTML = `
      <div class="td-sort-bar" id="td-sort-bar">
        ${sortButtons.map(([mode, label]) => `
          <button type="button" class="td-sort-btn ${this.tdSortMode === mode ? 'on' : ''}" data-td-sort="${mode}">${label}</button>
        `).join('')}
      </div>
      <div class="card" style="margin-bottom:.8rem;padding:.9rem 1.1rem;background:#f8fafc;border:1.5px solid #cbd5e1">
        <div class="toolbar" style="margin-bottom:0;gap:.6rem;align-items:center">
          <b style="color:var(--navy)">📅 예배 날짜 선택:</b>
          <input type="date" id="td-date" value="${esc(this.todayViewDate)}" max="${esc(today)}">
          <select id="td-recent" title="예배 기록이 있는 최근 날짜 바로 선택">
            <option value="">최근 예배일 바로가기 (${worshipDates.length}일)</option>
            ${worshipDates.slice(0, 30).map(d => {
              const cnt = allAtts.filter(x => x.date === d).length;
              return `<option value="${d}" ${d === this.todayViewDate ? 'selected' : ''}>${d} (${weekdayOf(d)}) · ${cnt}명 출석</option>`;
            }).join('')}
          </select>
          <button class="btn ghost small" id="td-go-today">오늘 (${today})</button>
          ${this.unitSelect('td-unit', true, this.tdUnit || '')}
          <input id="td-q" placeholder="이름 검색" value="${esc(this.tdQ || '')}" style="max-width:150px">
        </div>
      </div>
      <div id="td-summary"></div>
      <div id="td-gallery"></div>`;

    const drawToday = async () => {
      const selDate = $('#td-date').value || today;
      this.todayViewDate = selDate;
      this.tdUnit = $('#td-unit').value;
      this.tdQ = $('#td-q').value.trim();

      $$('[data-td-sort]', $('#td-sort-bar')).forEach(b => {
        b.classList.toggle('on', b.dataset.tdSort === this.tdSortMode);
      });

      const cmpName = (a, b) => a.memberName.localeCompare(b.memberName, 'ko') || a.time.localeCompare(b.time) || (a.ts || 0) - (b.ts || 0);
      const cmpTime = (a, b) => a.time.localeCompare(b.time) || (a.ts || 0) - (b.ts || 0) || a.memberName.localeCompare(b.memberName, 'ko');
      const cmpUnitName = (a, b) => unitOrder(a.label) - unitOrder(b.label) || cmpName(a, b);
      const cmpUnitTime = (a, b) => unitOrder(a.label) - unitOrder(b.label) || cmpTime(a, b);
      const cmpFn = {
        all_time: cmpTime,
        unit_time: cmpUnitTime,
        all_name: cmpName,
        unit_name: cmpUnitName,
      }[this.tdSortMode] || cmpUnitName;

      const dayAll = allAtts.filter(a => a.date === selDate).sort(cmpUnitName);
      const filtered = dayAll
        .filter(a => {
          if (this.tdUnit) {
            const uStr = `${a.person.unit}|${a.person.company || ''}`;
            if (uStr !== this.tdUnit) return false;
          }
          if (this.tdQ && !a.memberName.includes(this.tdQ)) return false;
          return true;
        })
        .sort(cmpFn);

      const isUnitGrouped = (this.tdSortMode === 'unit_name' || this.tdSortMode === 'unit_time');
      const sortDesc = {
        all_time: '전체 시간순',
        unit_time: '부대별 시간순',
        all_name: '전체 가나다순',
        unit_name: '부대별 가나다순',
      }[this.tdSortMode] || '부대별 가나다순';

      // 부대별 요약 배지 (클릭 시 해당 부대만 보기 / 전체 보기에서 부대 위치로 바로 점프 가능)
      const unitCounts = allUnitLabels()
        .map(u => ({
          label: u.label,
          val: `${u.unit}|${u.company || ''}`,
          count: dayAll.filter(a => a.label === u.label).length,
        }))
        .filter(u => u.count > 0);

      $('#td-summary').innerHTML = `
        <div class="card" style="margin-bottom:.8rem">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem">
            <h3 style="margin:0">📸 ${selDate} (${weekdayOf(selDate)}) 예배 출석자 — 총 <span style="color:var(--navy)">${dayAll.length}명</span> <span class="badge" style="background:var(--navy)">${sortDesc}</span> ${filtered.length !== dayAll.length ? `(선택 ${filtered.length}명)` : ''}</h3>
            ${dayAll.length ? `<button class="btn ghost small" id="td-dl-photos">💾 이 날 출석 사진 전체 저장 (${dayAll.filter(a => a.hasPhoto).length}장)</button>` : ''}
          </div>
          ${unitCounts.length ? `
            <div style="margin-top:.6rem">
              <div class="muted" style="font-size:.78rem;margin-bottom:.35rem;font-weight:700">
                🔍 부대명을 누르면 해당 부대 인원만 모아볼 수 있습니다. (다시 누르거나 ‘전체 보기’를 누르면 전체 표시)
              </div>
              <div class="chips" style="margin:0">
                <button type="button" class="td-unit-chip ${!this.tdUnit ? 'on' : ''}" data-td-chip="">📋 전체 보기 (${dayAll.length}명)</button>
                ${unitCounts.map(u => `
                  <button type="button" class="td-unit-chip ${this.tdUnit === u.val ? 'on' : ''}" data-td-chip="${esc(u.val)}">${esc(u.label)}: <b>${u.count}명</b></button>
                `).join('')}
              </div>
            </div>
            ${(isUnitGrouped && !this.tdUnit && unitCounts.length > 1) ? `
              <div class="td-jump-bar">
                <span class="muted" style="font-size:.78rem;font-weight:700">📍 목록에서 부대 위치로 점프:</span>
                ${unitCounts.map(u => `<button type="button" class="td-jump-btn" data-td-jump="${esc(u.label)}">${esc(u.label)} (${u.count}) ⤵</button>`).join('')}
              </div>` : ''}` : ''}
        </div>`;

      $$('[data-td-chip]', $('#td-summary')).forEach(b => b.onclick = () => {
        const next = b.dataset.tdChip;
        $('#td-unit').value = (next && this.tdUnit === next) ? '' : next;
        drawToday();
      });

      $$('[data-td-jump]', $('#td-summary')).forEach(b => b.onclick = () => {
        const sec = document.querySelector(`[data-unit-sec="${CSS.escape(b.dataset.tdJump)}"]`);
        if (sec) {
          sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          const head = $('.td-unit-sec-head', sec);
          if (head) {
            head.classList.add('flash');
            setTimeout(() => head.classList.remove('flash'), 900);
          }
        }
      });

      const dlBtn = $('#td-dl-photos');
      if (dlBtn) {
        dlBtn.onclick = async () => {
          const files = await photoFiles(filtered.length ? filtered : dayAll);
          if (!files.length) return Modal.alert('저장된 사진이 없습니다.');
          await downloadFiles(files);
        };
      }

      if (!filtered.length) {
        $('#td-gallery').innerHTML = `<div class="card"><p class="muted" style="text-align:center;padding:2rem 0">${selDate} (${weekdayOf(selDate)})에는 조건에 해당하는 출석 기록이 없습니다.</p></div>`;
        return;
      }

      const renderCard = (a, idx) => `
        <div class="hist-card td-att-card" data-id="${a.id}">
          <div class="hist-card-head">
            <div>
              <span class="badge" style="background:var(--navy);color:#fff;margin-right:.3rem">${idx + 1}</span>
              <b style="font-size:1.05rem">${esc(a.label)} ${this.memberLink(a.person?.id, a.memberName)}</b>
              <div class="muted" style="font-size:.82rem;margin-top:.2rem">
                ⏰ ${a.time} 출석 · 누적 <b>${a.cumCount}회</b> · 전역 ${fmtYYMMDD(a.dischargeDate)}
                ${a.retakes ? ` · <span style="color:#b45309;font-weight:700">재촬영 ${a.retakes}회</span>` : ''}
              </div>
            </div>
            <button class="btn small danger" data-td-del="${a.id}">삭제</button>
          </div>
          <div class="hist-th"><p class="muted">사진 불러오는 중…</p></div>
        </div>`;

      if (isUnitGrouped) {
        // 부대별 섹션(가나다순 또는 시간순)으로 묶어서 표시
        const sections = [];
        allUnitLabels().forEach(u => {
          const uList = filtered.filter(a => a.label === u.label);
          if (uList.length) sections.push({ label: u.label, val: `${u.unit}|${u.company || ''}`, items: uList });
        });

        $('#td-gallery').innerHTML = sections.map(sec => `
          <div class="td-unit-section" data-unit-sec="${esc(sec.label)}">
            <div class="td-unit-sec-head">
              <span>🚩 ${esc(sec.label)} (${sec.items.length}명 · ${this.tdSortMode === 'unit_name' ? '가나다순' : '시간순'})</span>
              <button type="button" class="btn ghost small" data-td-sec-filter="${this.tdUnit === sec.val ? '' : esc(sec.val)}" style="background:#fff;padding:.25em .65em;font-size:.78rem">
                ${this.tdUnit === sec.val ? '📋 전체 부대 보기' : '🔍 이 부대만 보기'}
              </button>
            </div>
            <div class="hist-grid">
              ${sec.items.map((a, idx) => renderCard(a, idx)).join('')}
            </div>
          </div>
        `).join('');

        $$('[data-td-sec-filter]', $('#td-gallery')).forEach(b => b.onclick = () => {
          $('#td-unit').value = b.dataset.tdSecFilter;
          drawToday();
        });
      } else {
        // 전체 가나다순 또는 전체 시간순 단일 목록
        $('#td-gallery').innerHTML = `
          <div class="td-unit-section">
            <div class="td-unit-sec-head">
              <span>📋 ${this.tdUnit ? esc(unitCounts.find(u => u.val === this.tdUnit)?.label || '선택 부대') : '전체 출석자'} (${filtered.length}명 · ${this.tdSortMode === 'all_name' ? '전체 가나다순' : '전체 시간순'})</span>
              ${this.tdUnit ? `<button type="button" class="btn ghost small" id="td-flat-all" style="background:#fff;padding:.25em .65em;font-size:.78rem">📋 전체 부대 보기</button>` : ''}
            </div>
            <div class="hist-grid">
              ${filtered.map((a, idx) => renderCard(a, idx)).join('')}
            </div>
          </div>`;
        if ($('#td-flat-all')) {
          $('#td-flat-all').onclick = () => { $('#td-unit').value = ''; drawToday(); };
        }
      }

      this.bindMemberHistoryLinks($('#td-gallery'));
      for (const card of $$('.td-att-card', $('#td-gallery'))) {
        if (!card.isConnected) break;
        const a = filtered.find(x => x.id === card.dataset.id);
        if (a) await this.fillThumbs($('.hist-th', card), [a]);
      }

      $$('[data-td-del]', $('#td-gallery')).forEach(b => b.onclick = async () => {
        const target = filtered.find(x => x.id === b.dataset.tdDel);
        if (!await Modal.confirm(`<b>${esc(target ? target.label + ' ' + target.memberName : '')}</b> 형제의 ${selDate} 출석 기록(사진 포함)을 삭제할까요?`, '출석 삭제')) return;
        await Store.deleteAttendance(b.dataset.tdDel);
        this.render();
      });
    };

    $$('[data-td-sort]', $('#td-sort-bar')).forEach(b => b.onclick = () => {
      this.tdSortMode = b.dataset.tdSort;
      if (this.tdSortMode === 'all_time' || this.tdSortMode === 'all_name') {
        $('#td-unit').value = '';
      }
      drawToday();
    });
    $('#td-date').onchange = () => {
      $('#td-recent').value = $('#td-date').value;
      drawToday();
    };
    $('#td-recent').onchange = e => {
      if (!e.target.value) return;
      $('#td-date').value = e.target.value;
      drawToday();
    };
    $('#td-go-today').onclick = () => {
      $('#td-date').value = today;
      $('#td-recent').value = worshipDates.includes(today) ? today : '';
      drawToday();
    };
    $('#td-unit').onchange = drawToday;
    $('#td-q').oninput = drawToday;

    await drawToday();
  },

  statsTable(st) {
    if (!st.dates.length) return '<p class="muted">이 기간 출석 기록이 없습니다.</p>';
    const rows = st.rows.filter(r => r.sum);
    return `<div class="tbl-wrap"><table class="tbl stats"><thead><tr><th>부대</th>${st.dates.map(d => `<th>${shortDate(d)}</th>`).join('')}<th>합계</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${esc(r.label)}</td>${r.counts.map(c => `<td>${c || '-'}</td>`).join('')}<td><b>${r.sum}</b></td></tr>`).join('')}
      <tr class="total"><td>전체</td>${st.totals.map(t => `<td>${t}</td>`).join('')}<td>${st.totals.reduce((a, b) => a + b, 0)}</td></tr></tbody></table></div>`;
  },

  /* ===================== 경고 [경고-확인필요] ===================== */
  async tab_warnings(body) {
    const list = await Store.warnings();
    body.innerHTML = `<div class="note">같은 날 같은 부대·같은 이름으로 출석이 2건 이상 기록되거나, 이미 출석한 형제가 다시 출석/등록을 시도하면 여기에 남습니다.</div>
      ${list.length ? list.map((w, i) => `
        <div class="card warn-card ${w.resolved ? 'resolved' : ''}">
          <div class="ach-head"><b>[경고-확인필요] ${esc(w.unitLabel)} <button type="button" class="member-link" data-mem-hist="${esc(w.memberId || '')}" data-mem-name="${esc(w.name)}" data-mem-unit="${esc(w.unitLabel)}">${esc(w.name)}</button></b> <span class="badge">${w.date}</span>
            ${w.resolved ? '<span class="badge gray">확인 완료</span>' : '<span class="badge" style="background:var(--red)">미확인</span>'}</div>
          <div class="ach-meta">${esc(w.detail)}<br><span class="muted">발생: ${new Date(w.createdAt).toLocaleString('ko-KR')}</span>
            ${w.resolved ? `<br><b>특이사항 메모:</b> ${esc(w.memo || '이상없음')}` : ''}</div>
          <div class="thumbs" data-i="${i}"></div>
          <div class="row">
            <button class="btn small ghost" data-wshare="${i}">📧 기기 메일 앱 공유</button>
            ${w.resolved ? `<button class="btn small ghost" data-wok="${i}">✏️ 메모 수정</button>` : `<button class="btn small primary" data-wok="${i}">✔ 확인 완료 처리</button>`}
          </div>
        </div>`).join('') : '<p class="muted">경고가 없습니다. 👍</p>'}`;
    this.bindMemberHistoryLinks(body);
    const attsOf = async w => (await Promise.all((w.attendanceIds || []).map(id => Store.attendanceById(id)))).filter(Boolean);
    for (const el of $$('.thumbs', body)) {
      const atts = await attsOf(list[+el.dataset.i]);
      if (atts.length) await this.fillThumbs(el, atts); else el.innerHTML = '<p class="muted">관련 사진 없음 (삭제/취소됨)</p>';
    }
    $$('[data-wshare]', body).forEach(b => b.onclick = async () => {
      const w = list[+b.dataset.wshare];
      const atts = await attsOf(w);
      await shareReport(`[경고-확인필요] ${w.date} ${w.unitLabel} ${w.name}`, Report.warningText(w, atts), await photoFiles(atts));
    });
    $$('[data-wok]', body).forEach(b => b.onclick = () => {
      const w = list[+b.dataset.wok];
      const m = Modal.open(`
        <h3>✔ 경고 확인 완료 처리</h3>
        <p class="modal-msg small" style="margin-bottom:.8rem">${esc(w.date)} · <b>${esc(w.unitLabel)} ${esc(w.name)}</b></p>
        <div style="margin-bottom:1.1rem;padding:.9rem;background:#f0fdf4;border:1.5px solid #86efac;border-radius:12px;text-align:center">
          <p style="margin:0 0 .5rem;font-size:.88rem;color:#166534;font-weight:700">문제가 없는 경우 아래 버튼을 누르면 즉시 ‘이상없음’으로 저장됩니다.</p>
          <button type="button" class="btn primary" id="wf-no-issue" style="background:var(--green);width:100%;font-size:1.05rem;padding:.75em">✅ 이상없음 (즉시 저장)</button>
        </div>
        <form class="mform" id="wf">
          <label>특이사항 메모 (특이사항이 있는 경우 입력)
            <input id="wf-m" value="${esc(w.memo && w.memo !== '이상없음' ? w.memo : '')}" placeholder="예) 동명이인 확인 / 실수로 2회 촬영하여 1건 삭제함" required>
          </label>
          <div class="modal-actions">
            <button type="button" class="btn ghost" id="wf-c">취소</button>
            <button class="btn primary" type="submit">특이사항 저장</button>
          </div>
        </form>`, 'wide');
      $('#wf-c', m).onclick = () => Modal.close(m);
      $('#wf-no-issue', m).onclick = async () => {
        await Store.resolveWarning(w.id, '이상없음');
        Modal.close(m);
        this.render();
      };
      $('#wf', m).onsubmit = async e => {
        e.preventDefault();
        await Store.resolveWarning(w.id, $('#wf-m', m).value.trim() || '이상없음');
        Modal.close(m);
        this.render();
      };
    });
  },

  /* ===================== 형제 관리 (체크박스 선택 일괄 삭제 지원) ===================== */
  async tab_members(body) {
    const ms = (await Store.membersWithStats()).sort((a, b) => unitOrder(unitLabel(a)) - unitOrder(unitLabel(b)) || koSort(a, b));
    this.selectedMemberIds = this.selectedMemberIds || new Set();
    // 이미 삭제된 ID 정리
    const validIds = new Set(ms.map(m => String(m.id)));
    this.selectedMemberIds.forEach(id => { if (!validIds.has(id)) this.selectedMemberIds.delete(id); });

    body.innerHTML = `
      <div class="toolbar">
        ${this.unitSelect('f-unit', true, this.fUnit || '')}
        <input id="f-q" placeholder="이름 검색" value="${esc(this.fQ || '')}">
        <button class="btn primary" id="add">＋ 형제 추가</button>
        <button class="btn danger" id="del-sel" disabled>🗑 선택 삭제 (0명)</button>
      </div>
      <div id="list"></div>`;

    const updateDelBtn = () => {
      const cnt = this.selectedMemberIds.size;
      const btn = $('#del-sel');
      if (!btn) return;
      btn.disabled = cnt === 0;
      btn.textContent = `🗑 선택 삭제 (${cnt}명)`;
    };

    const draw = () => {
      this.fUnit = $('#f-unit').value;
      this.fQ = $('#f-q').value.trim();
      const rows = ms.filter(m => (!this.fUnit || `${m.unit}|${m.company || ''}` === this.fUnit) && (!this.fQ || m.name.includes(this.fQ)));
      const allChecked = rows.length > 0 && rows.every(m => this.selectedMemberIds.has(String(m.id)));

      $('#list').innerHTML = `
        <p class="muted">${rows.length}명 표시 중</p>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:40px;text-align:center"><input type="checkbox" id="chk-all" ${allChecked ? 'checked' : ''} style="width:18px;height:18px;cursor:pointer" title="현재 목록 전체 선택"></th>
                <th>소속</th><th>이름</th><th>전역일</th><th>누적</th><th>최근 출석</th><th></th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(m => `
                <tr>
                  <td style="text-align:center"><input type="checkbox" class="chk-mem" data-id="${m.id}" ${this.selectedMemberIds.has(String(m.id)) ? 'checked' : ''} style="width:18px;height:18px;cursor:pointer"></td>
                  <td>${esc(unitLabel(m))}</td>
                  <td>${this.memberLink(m.id, m.name)}${Store.isLongAbsent(m) ? ' <span class="badge gray">3개월+</span>' : ''}</td>
                  <td>${m.dischargeDate}</td>
                  <td>${m.total}</td>
                  <td>${m.last || '-'}</td>
                  <td class="nowrap">
                    <button type="button" class="btn small ghost" data-hist="${m.id}">기록</button>
                    <button type="button" class="btn small ghost" data-edit="${m.id}">수정</button>
                    <button type="button" class="btn small danger" data-del-one="${m.id}">삭제</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;

      this.bindMemberHistoryLinks($('#list'));

      const chkAll = $('#chk-all');
      if (chkAll) {
        chkAll.onchange = e => {
          rows.forEach(m => {
            if (e.target.checked) this.selectedMemberIds.add(String(m.id));
            else this.selectedMemberIds.delete(String(m.id));
          });
          draw();
        };
      }
      $$('.chk-mem', $('#list')).forEach(cb => {
        cb.onchange = e => {
          if (e.target.checked) this.selectedMemberIds.add(String(cb.dataset.id));
          else this.selectedMemberIds.delete(String(cb.dataset.id));
          if (chkAll) chkAll.checked = rows.length > 0 && rows.every(m => this.selectedMemberIds.has(String(m.id)));
          updateDelBtn();
        };
      });
      $$('[data-hist]').forEach(b => b.onclick = () => this.history(ms.find(m => String(m.id) === String(b.dataset.hist))));
      $$('[data-edit]').forEach(b => b.onclick = () => this.memberForm(ms.find(m => String(m.id) === String(b.dataset.edit))));
      $$('[data-del-one]').forEach(b => b.onclick = async () => {
        const target = ms.find(m => String(m.id) === String(b.dataset.delOne));
        if (!target) return;
        if (!await Modal.confirm(`<b>${esc(unitLabel(target))} ${esc(target.name)}</b> 형제의 모든 정보와 출석 기록·사진을 삭제할까요?`, '삭제')) return;
        await Store.deleteMember(target.id);
        this.selectedMemberIds.delete(String(target.id));
        this.render();
      });
      updateDelBtn();
    };

    $('#f-unit').onchange = draw;
    $('#f-q').oninput = draw;
    $('#add').onclick = () => this.memberForm(null);
    $('#del-sel').onclick = async () => {
      const ids = [...this.selectedMemberIds];
      if (!ids.length) return;
      const names = ids.map(id => ms.find(x => String(x.id) === String(id))?.name).filter(Boolean);
      const previewNames = names.slice(0, 5).join(', ') + (names.length > 5 ? ` 외 ${names.length - 5}명` : '');
      if (!await Modal.confirm(`선택한 <b>${ids.length}명</b>(${esc(previewNames)})의 모든 정보와 출석 기록·사진을 일괄 삭제할까요?<br><span class="red">삭제된 데이터는 복구할 수 없습니다.</span>`, '일괄 삭제')) return;
      await Store.deleteMembersBatch(ids);
      this.selectedMemberIds.clear();
      this.render();
    };
    draw();
  },

  async memberForm(m) {
    const v = m || {};
    const grants = m ? await Store.grantsOf(m.id) : [];
    const slots = Store.getMemberSlots(v, grants);
    const w = Modal.open(`<h3>${m ? '형제 정보 및 마일리지 수정' : '형제 추가'}</h3>
      <form class="mform" id="mf">
        <div class="two">
          <label>소속 ${this.unitSelect('mf-unit', false, m ? `${m.unit}|${m.company || ''}` : '')}</label>
          <label>이름 <input id="mf-name" value="${esc(v.name || '')}" required></label>
        </div>
        <div class="two">
          <label>전역일 <input id="mf-dc" type="date" value="${v.dischargeDate || ''}" required></label>
          <label>사진촬영 전 누적 출석횟수 <input id="mf-bc" type="number" min="0" value="${v.baseCount || 0}"></label>
        </div>
        <label>사진촬영 전 마지막 출석일 (선택) <input id="mf-bl" type="date" value="${v.baseLastDate || ''}"></label>
        <label>사진촬영 전 출석일자 목록 (1회~도입 전, 콤마 구분 · 모르면 00.00.00)
          <textarea id="mf-past" rows="3" placeholder="예) 25.11.02, 25.11.09, 25.11.30">${esc((v.pastDates || []).map(fmtYYMMDD).join(', '))}</textarea>
        </label>
        <fieldset style="margin-top:.4rem">
          <legend>🎖 마일리지 1~5차 (24~120회) 기준일 · 건의일</legend>
          <p class="hint" style="margin:0 0 .5rem">예: 26-02-01 또는 달력 선택 → 표에는 <b>26.02.01</b> 형식으로 표시됩니다.</p>
          ${slots.map(sl => `
            <div class="slot-grid">
              <div class="slot-title">${sl.stage}차 (${sl.count}회)</div>
              <label style="margin:0;font-size:.82rem">기준일(예배일)
                <input type="date" data-slot-base="${sl.stage}" value="${sl.baseDate || ''}">
              </label>
              <label style="margin:0;font-size:.82rem">건의일(부대건의)
                <input type="date" data-slot-prop="${sl.stage}" value="${sl.proposedDate || ''}">
              </label>
            </div>
          `).join('')}
        </fieldset>
        <div class="modal-actions">
          ${m ? '<button type="button" class="btn danger" id="mf-del">삭제</button>' : ''}
          <button type="button" class="btn ghost" id="mf-cancel">취소</button>
          <button type="submit" class="btn primary">저장</button></div>
      </form>`, 'wide');
    $('#mf-cancel', w).onclick = () => Modal.close(w);
    if (m) $('#mf-del', w).onclick = async () => {
      if (!await Modal.confirm(`<b>${esc(m.name)}</b> 형제의 모든 출석 기록과 사진을 완전히 삭제할까요?<br>(전역자는 자동으로 보관함으로 이동하니, 잘못 등록한 경우에만 삭제하세요)`, '삭제')) return;
      await Store.deleteMember(m.id); Modal.close(w); this.render();
    };
    $('#mf', w).onsubmit = async e => {
      e.preventDefault();
      const uv = $('#mf-unit', w).value;
      if (!uv) return Modal.alert('소속을 선택해 주세요.');
      const newSlots = [1, 2, 3, 4, 5].map(st => ({
        stage: st,
        count: st * CONFIG.mileageUnit,
        baseDate: $(`[data-slot-base="${st}"]`, w).value,
        proposedDate: $(`[data-slot-prop="${st}"]`, w).value,
      }));
      const normSlots = Store.normalizeSlots(newSlots);
      const pastRaw = $('#mf-past', w).value.trim();
      const parsedPast = Store.parseDateList(pastRaw);
      const bcInput = +$('#mf-bc', w).value || 0;
      const origPast = Array.isArray(v.pastDates) ? v.pastDates : [];
      const origPastStr = origPast.map(fmtYYMMDD).join(', ');
      const pastTextChanged = pastRaw !== origPastStr;
      const finalPast = pastTextChanged ? parsedPast : origPast.slice();
      const bcChanged = bcInput !== (v.baseCount || 0);
      const finalBc = (pastTextChanged && !bcChanged) ? finalPast.length : bcInput;
      const didEditPast = !!(m && (pastTextChanged || bcChanged));
      const calcBaseLast = finalPast.filter(d => !isUnknownDate(d)).sort().pop() || null;
      const blInput = $('#mf-bl', w).value || null;
      const finalBaseLast = (didEditPast && blInput === (v.baseLastDate || null)) ? calcBaseLast : blInput;
      const data = {
        ...this.parseUnit(uv),
        name: $('#mf-name', w).value.replace(/\s/g, ''),
        dischargeDate: $('#mf-dc', w).value,
        baseCount: finalBc,
        baseGrantedBlocks: normSlots.reduce((mx, sl) => Math.max(mx, sl.stage), 0),
        baseLastDate: finalBaseLast,
        pastDates: finalPast,
        pastDatesEdited: didEditPast ? true : !!v.pastDatesEdited,
        mileageSlots: normSlots,
      };
      if (m) {
        await Store.updateMember(m.id, data);
        await Store.saveMemberSlots(m.id, normSlots);
      } else {
        await Store.addMember(data);
      }
      Modal.close(w); this.render();
    };
  },

  /** 24회 단위 회기별 출석 날짜표(10개씩 3줄) 공통 HTML */
  renderBlockGridsHtml(tl, includeInProgress = true) {
    if (!tl || !tl.length) return '';
    const U = CONFIG.mileageUnit;
    const maxStage = includeInProgress ? Math.ceil(tl.length / U) : Math.floor(tl.length / U);
    const blocksHtml = [];
    for (let s = 1; s <= maxStage && s <= 6; s++) {
      const st = (s - 1) * U + 1;
      const en = s * U;
      const slice = tl.slice(st - 1, en);
      if (!slice.length) continue;
      const done = slice.length >= U;
      const rows = Report.dateGridRows(slice, 10);
      blocksHtml.push(`
        <div style="margin-bottom:.5rem;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:.4rem .6rem">
          <div style="font-weight:700;font-size:.8rem;color:#1e3a8a;margin-bottom:.2rem">${s}차 (${st}~${en}회) 출석 날짜 ${done ? '(달성 완료)' : `(진행 중 · ${slice.length}/${U}회)`}:</div>
          <table style="width:100%;font-size:.78rem;border-collapse:collapse;text-align:center">
            <tbody>
              ${rows.map((row, ri) => `
                <tr style="border-bottom:1px solid #e2e8f0">
                  <th style="padding:.2rem .4rem;background:#f1f5f9;width:70px;white-space:nowrap">${st + ri * 10}~${st + ri * 10 + row.length - 1}회</th>
                  ${row.map(d => `<td style="padding:.2rem .3rem;font-weight:600;${d === '00-00' ? 'color:#dc2626' : ''}">${d}</td>`).join('')}
                  ${Array.from({ length: 10 - row.length }).map(() => '<td style="background:#f8fafc"></td>').join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`);
    }
    return blocksHtml.join('');
  },

  /** 형제 이름 클릭 버튼 HTML (목사님 관리 메뉴 어디서든 해당 형제 24회차 출석 이력 바로 열기) */
  memberLink(id, label, stageOpt = null) {
    return `<button type="button" class="member-link" data-mem-hist="${esc(id || '')}"${stageOpt ? ` data-stage="${stageOpt}"` : ''}>${esc(label)}</button>`;
  },

  /** 컨테이너 내 모든 형제 이름 링크 클릭 이벤트 연결 */
  bindMemberHistoryLinks(container = document) {
    $$('[data-mem-hist]', container).forEach(b => {
      b.onclick = () => this.openPersonHistoryById(
        b.dataset.memHist,
        b.dataset.stage ? +b.dataset.stage : null,
        { name: b.dataset.memName, unitLabel: b.dataset.memUnit }
      );
    });
  },

  /** ID(또는 부대+이름)로 형제 조회 후 출석 이력 모달 열기 */
  async openPersonHistoryById(id, stageOpt = null, fallback = null) {
    const all = await Store.allPeopleFull();
    let person = id ? all.find(p => String(p.id) === String(id)) : null;
    if (!person && fallback && fallback.name) {
      person = all.find(p => p.name === fallback.name && (!fallback.unitLabel || unitLabel(p) === fallback.unitLabel));
    }
    if (!person) return Modal.alert('해당 형제의 기록을 찾을 수 없습니다.');
    await this.history(person, !!person.discharged, stageOpt);
  },

  /** 특정 형제의 특정 24회차 블록에 대한 요약, 사진 목록, 개별 .jpg 및 통합 증빙 시트 .jpg 생성 */
  async buildBrotherBlockAssets(m, stageOpt = null) {
    if (m && m.id) {
      const fresh = (await Store.allPeopleFull()).find(p => String(p.id) === String(m.id));
      if (fresh) m = fresh;
    }
    const summary = Report.achieverBlockSummary(m, stageOpt);
    const entries = summary.slice;
    const blobs = await Promise.all(
      entries.map(e => (e.att && e.att.hasPhoto) ? Store.getPhoto(e.att.id) : Promise.resolve(null))
    );
    const blobByAttId = {};
    const urlByAttId = {};
    const photoItems = [];
    const indivFiles = [];
    entries.forEach((e, idx) => {
      const blob = blobs[idx];
      if (e.att && blob) {
        blobByAttId[e.att.id] = blob;
        urlByAttId[e.att.id] = this.thumbURL(blob);
        photoItems.push({ ord: e.ord, date: e.date, time: e.att.time || '', att: e.att, blob });
        indivFiles.push(new File([blob], safeFileName(e.att.fileName || `${e.date}_${e.att.time || ''}_${m.name}`) + '.jpg', { type: 'image/jpeg' }));
      }
    });
    const sheetFile = await buildVerificationSheetFile({
      person: m,
      stage: summary.stage,
      startOrd: summary.startOrd,
      endOrd: summary.endOrd,
      slice: summary.slice,
      photoItems,
    });
    return { person: m, summary, blobByAttId, urlByAttId, photoItems, indivFiles, sheetFile };
  },

  /** '이 형제만 메일 발송' 공용 핸들러 (리포트 카드 & 개인 이력 모달 공용) */
  async shareSingleBrother(m, stageOpt = null, rOpt = null) {
    const { person, summary, indivFiles, sheetFile } = await this.buildBrotherBlockAssets(m, stageOpt);
    const bodyText = Report.achieverText(rOpt, summary);
    const allShareFiles = [sheetFile, ...indivFiles].filter(Boolean);
    const desktopDlFiles = sheetFile ? [sheetFile] : indivFiles;
    await shareReport(
      `[${CONFIG.churchName}] ${unitLabel(person)} ${person.name} (${summary.startOrd}~${summary.endOrd}회 출석·마일리지 증빙)`,
      bodyText,
      allShareFiles,
      desktopDlFiles
    );
  },

  /**
   * 24회 블록 내 출석 상세 HTML (시간 순서대로 사진 없음 -> 날짜만 표시, 사진 있음 -> 사진+날짜 카드 표시)
   */
  renderMixedBlockTimelineHtml(slice, blobByAttId, urlByAttId, readOnly = false) {
    if (!slice || !slice.length) return '<p class="muted">이 구간에 기록된 출석이 없습니다.</p>';
    const chunks = [];
    let curKind = null;
    let buf = [];
    const flush = () => {
      if (!buf.length) return;
      if (curKind === 'photo') {
        chunks.push(`<div class="hist-photo-grid">${buf.join('')}</div>`);
      } else {
        chunks.push(`<div class="hist-date-pills">${buf.join('')}</div>`);
      }
      buf = [];
    };

    slice.forEach(e => {
      const att = e.att;
      const hasBlob = !!(att && blobByAttId[att.id]);
      const kind = hasBlob ? 'photo' : 'date';
      if (curKind !== kind) {
        flush();
        curKind = kind;
      }
      if (hasBlob) {
        const url = urlByAttId[att.id];
        const cap = `${e.ord}회 · ${e.date}(${weekdayOf(e.date)}) ${att.time || ''}`.trim();
        buf.push(`
          <div class="hist-photo-item">
            <img src="${url}" data-zoom-url="${url}" data-zoom-cap="${esc(cap)}" alt="${esc(cap)}">
            <div class="meta">
              <div>
                <b>${e.ord}회 · ${fmtYYMMDD(e.date)}(${weekdayOf(e.date)})</b> ${esc(att.time || '')}
                ${att.retakes ? `<span class="badge" style="background:#d97706">재촬영 ${att.retakes}</span>` : ''}
              </div>
              ${readOnly ? '' : `<button type="button" class="btn small danger" style="padding:.12em .45em;font-size:.72rem" data-del="${att.id}">삭제</button>`}
            </div>
          </div>`);
      } else {
        const dtStr = e.unknown
          ? '00.00.00(미상)'
          : `${fmtYYMMDD(e.date)}(${weekdayOf(e.date)})${att && att.time ? ' ' + att.time : ''}`;
        const cls = e.unknown ? 'unknown' : (att && att.manual ? 'manual' : '');
        const extraTag = att && att.manual
          ? `<span class="badge" title="${esc(att.reason || '')}">수동</span>`
          : (att && att.hasPhoto ? `<span class="badge gray" title="사진은 촬영 기기에 저장됨">타기기📷</span>` : '');
        const delBtnHtml = (!readOnly && att)
          ? `<button type="button" class="btn small danger" style="padding:.1em .4em;font-size:.7rem" data-del="${att.id}">삭제</button>`
          : ((!readOnly && !att && e.isPast)
            ? `<button type="button" class="btn small danger" style="padding:.1em .4em;font-size:.7rem" data-del-past="${e.pastIndex}" data-del-date="${esc(e.date)}">삭제</button>`
            : '');
        buf.push(`
          <div class="hist-date-only ${cls}">
            <span class="ord">${e.ord}회</span>
            <span class="dt">${esc(dtStr)}</span>
            ${extraTag}
            ${delBtnHtml}
          </div>`);
      }
    });
    flush();
    return chunks.join('');
  },

  /** 개인 출석 이력 보기 (누적에 따라 현재 24회차 블록 1~24 / 25~48 / 49~72 / 73~96 / 97~120 기본 표시 + 회차 전환 + 부정행위 확인용 사진+날짜) */
  async history(m, readOnly = false, initialStage = null) {
    const assets = await this.buildBrotherBlockAssets(m, initialStage);
    const { person, summary, blobByAttId, urlByAttId, photoItems, indivFiles, sheetFile } = assets;
    const { stage, maxStage, startOrd, endOrd, slice, slot } = summary;
    const U = CONFIG.mileageUnit;
    const tl = Store.timeline(person);

    const rows = Report.dateGridRows(slice, 10);
    const gridHtml = slice.length ? `
      <div style="margin-top:.55rem;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:.5rem .7rem">
        <div style="font-weight:700;color:var(--navy);font-size:.82rem;margin-bottom:.3rem">
          📅 ${stage}차 (${startOrd}~${endOrd}회) 출석 날짜 (월-일 표 · ${slice.length}/${U}회)
        </div>
        <table style="width:100%;font-size:.78rem;border-collapse:collapse;text-align:center">
          <tbody>
            ${rows.map((row, ri) => {
              const st = startOrd + ri * 10;
              const en = st + row.length - 1;
              return `<tr style="border-bottom:1px solid #e2e8f0">
                <th style="padding:.22rem .4rem;background:#f1f5f9;width:72px;white-space:nowrap">${st}~${en}회</th>
                ${row.map(d => `<td style="padding:.22rem .3rem;font-weight:600;${d === '00-00' ? 'color:#dc2626' : ''}">${d}</td>`).join('')}
                ${Array.from({ length: 10 - row.length }).map(() => '<td style="background:#f8fafc"></td>').join('')}
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>` : '';

    const stageTabsHtml = maxStage > 1 ? `
      <div class="stage-tabs">
        ${Array.from({ length: maxStage }, (_, idx) => {
          const s = idx + 1;
          const sLo = (s - 1) * U + 1;
          const sHi = s * U;
          return `<button type="button" class="stage-tab ${s === stage ? 'on' : ''}" data-hstage="${s}">${s}차 (${sLo}~${sHi}회)</button>`;
        }).join('')}
      </div>` : '';

    const statusBadge = slot && slot.proposedDate
      ? `<span class="badge" style="background:#16a34a">✅ ${stage}차 건의완료 (${fmtYYMMDD(slot.baseDate) || '-'}부 / ${fmtYYMMDD(slot.proposedDate)})</span>`
      : (person.total >= endOrd
        ? `<span class="badge" style="background:#dc2626">⚠️ ${stage}차 미건의</span>`
        : `<span class="badge" style="background:#2563eb">⏳ 진행중 (${person.total}/${endOrd}회)</span>`);

    const timelineHtml = this.renderMixedBlockTimelineHtml(slice, blobByAttId, urlByAttId, readOnly);

    const w = Modal.open(`
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.4rem">
        <h3 style="margin:0">${esc(unitLabel(person))} ${esc(person.name)} · 출석·마일리지 이력</h3>
        <div><span class="badge">${stage}차 (${startOrd}~${endOrd}회)</span>${readOnly ? '<span class="badge gray">전역</span>' : ''}</div>
      </div>
      ${stageTabsHtml}
      <div class="hist-summary-box">
        <div style="display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;justify-content:space-between">
          <div>
            누적 <b>${person.total}회</b> (사진촬영 전 ${person.baseCount || 0}회 + 시스템 ${(person.atts || []).length}회) · 전역일 <b>${fmtYYMMDD(person.dischargeDate) || '미입력'}</b>
          </div>
          <div>${statusBadge}</div>
        </div>
        <div class="muted" style="font-size:.82rem;margin-top:.3rem">
          이 회기(${startOrd}~${endOrd}회): 총 <b>${slice.length}회</b> (사진 인증 <b style="color:#1e3a8a">${photoItems.length}건</b> · 날짜만/수기 ${slice.length - photoItems.length}건)
        </div>
        ${gridHtml}
        <div class="row" style="margin-top:.6rem">
          <button type="button" class="btn small primary" id="hist-share-one">📧 이 형제만 메일 발송 (${startOrd}~${endOrd}회)</button>
          ${readOnly ? '' : `<button type="button" class="btn small primary" style="background:var(--green)" id="hist-grant">🎖 건의일 입력/조치</button>`}
          <button type="button" class="btn small ghost" id="hist-dl-photos">💾 증빙시트·사진(${photoItems.length}장) 저장</button>
        </div>
      </div>

      <h4 style="margin:.4rem 0 .2rem;color:var(--navy);font-size:.92rem">
        🔍 ${startOrd}~${endOrd}회 출석 상세 (${photoItems.length ? '사진 있는 기록은 사진+날짜, 없는 기록은 날짜만 표시' : '날짜 기록'})
      </h4>
      ${timelineHtml}

      ${maxStage > 1 ? `
        <details style="margin-top:.6rem">
          <summary>📋 누적 전체 타임라인 (1~${tl.length}회) 한번에 보기</summary>
          <div class="chips" style="margin-top:.4rem">${tl.map((e, idx) => `<span style="${e.unknown ? 'background:#fee2e2;color:#b91c1c' : (e.att ? 'background:#dbeafe;color:#1e3a8a;font-weight:700' : '')}">${idx + 1}회 ${e.unknown ? '00.00.00' : `${fmtYYMMDD(e.date)}(${weekdayOf(e.date)})`}</span>`).join('')}</div>
        </details>` : ''}
      <div class="modal-actions"><button class="btn primary" data-ok>닫기</button></div>`, 'xwide');

    w.querySelector('[data-ok]').onclick = () => Modal.close(w);
    $$('[data-hstage]', w).forEach(b => b.onclick = () => {
      const nextStage = +b.dataset.hstage;
      Modal.close(w);
      this.history(person, readOnly, nextStage);
    });
    $$('img[data-zoom-url]', w).forEach(img => img.onclick = () => this.showPhoto(img.dataset.zoomUrl, img.dataset.zoomCap));

    const shareBtn = $('#hist-share-one', w);
    if (shareBtn) shareBtn.onclick = () => this.shareSingleBrother(person, stage, null);

    const dlBtn = $('#hist-dl-photos', w);
    if (dlBtn) dlBtn.onclick = () => {
      const list = [sheetFile, ...indivFiles].filter(Boolean);
      if (!list.length) return Modal.alert('저장할 파일이 없습니다.');
      downloadFiles(list);
    };

    const grantBtn = $('#hist-grant', w);
    if (grantBtn) {
      grantBtn.onclick = async () => {
        Modal.close(w);
        const fresh = await Store.memberWithStats(person.id);
        if (!fresh) return Modal.alert('전역 처리되었거나 찾을 수 없는 형제입니다.');
        const grants = await Store.grantsOf(person.id);
        this.openMileageModal({ m: fresh, slots: Store.getMemberSlots(fresh, grants) });
      };
    }

    $$('[data-del]', w).forEach(b => b.onclick = async () => {
      if (!await Modal.confirm('이 출석 기록(사진 포함)을 삭제할까요?<br><span class="muted">전체 출석 횟수와 1~24 · 25~48 · 49~72 · 73~96 회차 배치가 즉시 재계산됩니다. (기존 마일리지 건의일은 유지됩니다)</span>', '삭제')) return;
      await Store.deleteAttendance(b.dataset.del);
      Modal.close(w);
      await this.render();
      const fresh = (await Store.allPeopleFull()).find(p => String(p.id) === String(person.id));
      if (fresh) await this.history(fresh, !!fresh.discharged, stage);
    });

    $$('[data-del-past]', w).forEach(b => b.onclick = async () => {
      const dt = b.dataset.delDate || '';
      const label = (!dt || isUnknownDate(dt)) ? '날짜 미상(00.00.00)' : `${fmtYYMMDD(dt)}(${weekdayOf(dt)})`;
      if (!await Modal.confirm(`<b>${esc(unitLabel(person))} ${esc(person.name)}</b> 형제의 과거 출석 기록(<b>${esc(label)}</b>)을 삭제할까요?<br><span class="muted">전체 출석 횟수와 1~24 · 25~48 · 49~72 · 73~96 회차 배치가 즉시 재계산됩니다. (기존 마일리지 건의일은 유지됩니다)</span>`, '삭제')) return;
      await Store.deletePastDate(person.id, Number(b.dataset.delPast), dt);
      Modal.close(w);
      await this.render();
      const fresh = (await Store.allPeopleFull()).find(p => String(p.id) === String(person.id));
      if (fresh) await this.history(fresh, !!fresh.discharged, stage);
    });
  },

  /** 1) 출석통계 엑셀 기기 내 바로 보기 모달 */
  async viewWeeklyExcelModal(r, xlPromiseOrFile, title, text) {
    const sheets = await Report.buildWeeklySheetData(r);
    let curIdx = 0;

    const renderSheetTable = idx => {
      const sh = sheets[idx];
      if (!sh || !sh.aoa.length) return '<p class="muted">표시할 데이터가 없습니다.</p>';
      const hRows = sh.headerRows || 0;
      const bodyStart = hRows;
      const fRows = sh.footerRows || 0;

      const buildRowHtml = (row, rowIdx, isHeader = false, isFooter = false) => {
        if (sh.name === '전체_마일리지_현황' && isHeader) {
          if (rowIdx === 0) {
            return `<tr>
              <th rowspan="2">상태</th><th rowspan="2">소속부대</th><th rowspan="2">이름</th><th rowspan="2">전역일</th>
              <th rowspan="2">누적출석</th><th rowspan="2">사진촬영전</th><th rowspan="2">마지막출석일</th>
              <th colspan="2">24회</th><th colspan="2">48회</th><th colspan="2">72회</th><th colspan="2">96회</th><th colspan="2">120회</th>
            </tr>`;
          }
          return `<tr>${Array.from({ length: 5 }, () => '<th>기준일</th><th>건의일</th>').join('')}</tr>`;
        }
        const tag = isHeader ? 'th' : 'td';
        const dataIdx = rowIdx - bodyStart;
        const pId = (!isHeader && !isFooter && sh.rowPersonIds) ? sh.rowPersonIds[dataIdx] : '';
        return `<tr class="${isFooter ? 'total' : ''}">${row.map((val, cIdx) => {
          const isNameCell = !isHeader && !isFooter && cIdx === sh.nameCol && pId;
          const cellInner = isNameCell ? this.memberLink(pId, String(val ?? '')) : esc(String(val ?? ''));
          return `<${tag}>${cellInner}</${tag}>`;
        }).join('')}</tr>`;
      };

      const theadHtml = hRows ? `<thead>${sh.aoa.slice(0, hRows).map((row, ri) => buildRowHtml(row, ri, true, false)).join('')}</thead>` : '';
      const tbodyRows = sh.aoa.slice(bodyStart);
      const tbodyHtml = `<tbody>${tbodyRows.map((row, bi) => {
        const absIdx = bodyStart + bi;
        const isFooter = fRows > 0 && absIdx >= sh.aoa.length - fRows;
        return buildRowHtml(row, absIdx, false, isFooter);
      }).join('')}</tbody>`;
      return `<table class="excel-viewer-tbl">${theadHtml}${tbodyHtml}</table>`;
    };

    const w = Modal.open(`
      <h3 style="margin:0 0 .3rem">📊 출석통계 엑셀 보기 (${Report.periodText(r)})</h3>
      <p class="muted" style="margin:0 0 .6rem;font-size:.82rem">아래 탭을 눌러 7개 시트 전체를 확인하고, 형제 이름을 누르면 24회차 출석 이력을 바로 볼 수 있습니다.</p>
      <div class="excel-sheet-tabs">
        ${sheets.map((sh, i) => `<button type="button" class="excel-sheet-tab ${i === 0 ? 'on' : ''}" data-xtab="${i}">${esc(sh.label)}</button>`).join('')}
      </div>
      <div class="excel-viewer-wrap" id="excel-viewer-body">${renderSheetTable(0)}</div>
      <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
        <div style="display:flex;gap:.5rem;flex-wrap:wrap">
          <button type="button" class="btn primary small" id="vx-share">📧 출석통계 엑셀 메일발송</button>
          <button type="button" class="btn ghost small" id="vx-dl">💾 엑셀(.xlsx) 다운로드</button>
        </div>
        <button type="button" class="btn primary" data-ok>닫기</button>
      </div>`, 'xwide');

    const drawTab = idx => {
      curIdx = idx;
      $$('[data-xtab]', w).forEach(b => b.classList.toggle('on', +b.dataset.xtab === idx));
      $('#excel-viewer-body', w).innerHTML = renderSheetTable(idx);
      this.bindMemberHistoryLinks($('#excel-viewer-body', w));
    };

    $$('[data-xtab]', w).forEach(b => b.onclick = () => drawTab(+b.dataset.xtab));
    this.bindMemberHistoryLinks($('#excel-viewer-body', w));
    w.querySelector('[data-ok]').onclick = () => Modal.close(w);
    $('#vx-dl', w).onclick = async () => {
      const xl = await xlPromiseOrFile;
      if (!xl) return Modal.alert('엑셀 파일을 생성하지 못했습니다.');
      downloadBlob(xl, xl.name);
    };
    $('#vx-share', w).onclick = async () => {
      const xl = await xlPromiseOrFile;
      const csv = Report.buildWeeklyCsvFile(r);
      let target = [csv].filter(Boolean);
      if (xl && typeof navigator.canShare === 'function') {
        try { if (navigator.canShare({ files: [xl] })) target = [xl]; } catch (e) {}
      }
      shareReport(title, text, target, xl ? [xl] : [csv]);
    };
  },

  /** 2) 24회 달성자 사진 기기 내 바로 보기 모달 */
  async viewAchieverPhotosModal(r, title) {
    if (!r.achievers || !r.achievers.length) {
      return Modal.alert('선택한 기간에 24회 마일리지를 새로 달성한 형제가 없습니다.');
    }
    const assetsList = await Promise.all(
      r.achievers.map(a => this.buildBrotherBlockAssets(a.person, Math.round(a.milestone / CONFIG.mileageUnit)))
    );

    const w = Modal.open(`
      <h3 style="margin:0 0 .3rem">🔍 24회 달성자 사진 보기 (${assetsList.length}명)</h3>
      <p class="muted" style="margin:0 0 .7rem;font-size:.82rem">사진 있는 기록은 사진+날짜, 사진 없는 기록은 날짜만 표시됩니다. 사진을 누르면 크게 볼 수 있습니다.</p>
      <div style="max-height:66vh;overflow-y:auto;padding-right:.2rem">
        ${assetsList.map((as, idx) => {
          const { person, summary, blobByAttId, urlByAttId, photoItems } = as;
          const rows = Report.dateGridRows(summary.slice, 10);
          return `
            <div class="card" style="border:1.5px solid #cbd5e1;margin-bottom:.85rem">
              <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.4rem;margin-bottom:.4rem">
                <div class="ach-head">${idx + 1}) ${esc(unitLabel(person))} ${this.memberLink(person.id, person.name, summary.stage)} <span class="badge">${summary.milestone}회차 (${summary.startOrd}~${summary.endOrd}회)</span></div>
                <div class="muted" style="font-size:.82rem">사진 인증 ${photoItems.length}건 · 날짜만 ${summary.slice.length - photoItems.length}건 · 전역 ${fmtYYMMDD(person.dischargeDate)}</div>
              </div>
              <table style="width:100%;font-size:.78rem;border-collapse:collapse;text-align:center;margin-bottom:.5rem">
                <tbody>
                  ${rows.map((row, ri) => {
                    const st = summary.startOrd + ri * 10;
                    const en = st + row.length - 1;
                    return `<tr style="border-bottom:1px solid #e2e8f0">
                      <th style="padding:.22rem .4rem;background:#f1f5f9;width:72px">${st}~${en}회</th>
                      ${row.map(d => `<td style="padding:.22rem .3rem;font-weight:600">${d}</td>`).join('')}
                      ${Array.from({ length: 10 - row.length }).map(() => '<td></td>').join('')}
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
              ${this.renderMixedBlockTimelineHtml(summary.slice, blobByAttId, urlByAttId, true)}
              <div class="row" style="margin-top:.5rem">
                <button type="button" class="btn small primary" data-va-share="${idx}">📧 이 형제만 메일 발송</button>
                <button type="button" class="btn small ghost" data-va-dl="${idx}">💾 증빙시트·사진(${photoItems.length}장) 저장</button>
              </div>
            </div>`;
        }).join('')}
      </div>
      <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
        <button type="button" class="btn primary small" id="va-share-all" style="background:#1e3a8a">📸 전체 달성자 사진 메일발송</button>
        <button type="button" class="btn primary" data-ok>닫기</button>
      </div>`, 'xwide');

    w.querySelector('[data-ok]').onclick = () => Modal.close(w);
    this.bindMemberHistoryLinks(w);
    $$('img[data-zoom-url]', w).forEach(img => img.onclick = () => this.showPhoto(img.dataset.zoomUrl, img.dataset.zoomCap));
    $$('[data-va-share]', w).forEach(b => b.onclick = () => {
      const as = assetsList[+b.dataset.vaShare];
      this.shareSingleBrother(as.person, as.summary.stage, r);
    });
    $$('[data-va-dl]', w).forEach(b => b.onclick = () => {
      const as = assetsList[+b.dataset.vaDl];
      const list = [as.sheetFile, ...as.indivFiles].filter(Boolean);
      if (list.length) downloadFiles(list);
    });
    $('#va-share-all', w).onclick = () => {
      const sheetFiles = assetsList.map(x => x.sheetFile).filter(Boolean);
      const allFiles = assetsList.flatMap(x => [x.sheetFile, ...x.indivFiles]).filter(Boolean);
      const totalPhotoCnt = assetsList.reduce((s, x) => s + x.indivFiles.length, 0);
      shareReport(
        `${title} - 24회 달성자(${r.achievers.length}명·사진${totalPhotoCnt}장)`,
        Report.achieversOnlyText(r),
        allFiles,
        sheetFiles.length ? sheetFiles : allFiles
      );
    };
  },

  /** 3) 새신자(처음 온 사람) 사진 기기 내 바로 보기 모달 */
  async viewFirstTimerPhotosModal(r, title, firstText) {
    const firstTimers = r.firstTimers || [];
    if (!firstTimers.length) {
      return Modal.alert('선택한 기간에 처음 온 신규 출석자가 없습니다.');
    }
    const items = await Promise.all(firstTimers.map(async a => {
      const blob = a.hasPhoto ? await Store.getPhoto(a.id) : null;
      return {
        att: a,
        blob,
        url: blob ? this.thumbURL(blob) : '',
        file: blob ? new File([blob], safeFileName(a.fileName || `${a.date}_${a.time}_${a.memberName}`) + '.jpg', { type: 'image/jpeg' }) : null,
      };
    }));
    const photoCount = items.filter(x => x.blob).length;

    const w = Modal.open(`
      <h3 style="margin:0 0 .3rem">🔍 새신자 사진 보기 (${firstTimers.length}명 · 사진 ${photoCount}장)</h3>
      <p class="muted" style="margin:0 0 .7rem;font-size:.82rem">사진을 누르면 크게 확대되며, 이름을 누르면 해당 형제의 출석 이력을 볼 수 있습니다.</p>
      <div class="hist-photo-grid" style="max-height:66vh;overflow-y:auto">
        ${items.map((it, idx) => {
          const a = it.att;
          const cap = `[${a.label}] ${a.memberName} · ${a.date}(${weekdayOf(a.date)}) ${a.time}`;
          return `
            <div class="hist-photo-item">
              ${it.url
                ? `<img src="${it.url}" data-zoom-url="${it.url}" data-zoom-cap="${esc(cap)}" alt="${esc(cap)}">`
                : `<div style="aspect-ratio:4/3;background:#f1f5f9;display:flex;align-items:center;justify-content:center;color:#64748b;font-weight:700">사진 없음 (수동입력)</div>`}
              <div class="meta" style="flex-direction:column;align-items:flex-start;gap:.2rem">
                <div><b>${idx + 1}. [${esc(a.label)}] ${this.memberLink(a.person?.id, a.memberName)}</b> <span class="badge" style="background:var(--green)">첫출석</span></div>
                <div class="muted" style="font-size:.78rem">${a.date}(${weekdayOf(a.date)}) ${a.time} · 전역 ${fmtYYMMDD(a.dischargeDate) || '미입력'}</div>
              </div>
            </div>`;
        }).join('')}
      </div>
      <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
        <div style="display:flex;gap:.5rem;flex-wrap:wrap">
          <button type="button" class="btn primary small" style="background:var(--green)" id="vf-share">🌱 새신자 사진 메일 발송</button>
          <button type="button" class="btn ghost small" id="vf-dl">💾 사진(${photoCount}장) 저장</button>
        </div>
        <button type="button" class="btn primary" data-ok>닫기</button>
      </div>`, 'xwide');

    w.querySelector('[data-ok]').onclick = () => Modal.close(w);
    this.bindMemberHistoryLinks(w);
    $$('img[data-zoom-url]', w).forEach(img => img.onclick = () => this.showPhoto(img.dataset.zoomUrl, img.dataset.zoomCap));
    $('#vf-dl', w).onclick = () => {
      const files = items.map(x => x.file).filter(Boolean);
      if (!files.length) return Modal.alert('저장할 사진 파일이 없습니다.');
      downloadFiles(files);
    };
    $('#vf-share', w).onclick = async () => {
      const sheetFile = await buildMultiPhotoSheetFile(
        `${CONFIG.churchName} 새신자 출석 인증 (${firstTimers.length}명)`,
        items.map(it => ({
          line1: `[${it.att.label}] ${it.att.memberName} (전역 ${fmtYYMMDD(it.att.dischargeDate) || '미입력'})`,
          line2: `${it.att.date}(${weekdayOf(it.att.date)}) ${it.att.time} 첫 출석 · ${it.att.manual ? '수동입력' : '사진인증'}`,
          blob: it.blob,
        }))
      );
      const files = items.map(x => x.file).filter(Boolean);
      const shareList = [sheetFile, ...files].filter(Boolean);
      const dlList = sheetFile ? [sheetFile] : files;
      shareReport(`${title} - 새신자(${firstTimers.length}명·사진${photoCount}장)`, firstText, shareList, dlList);
    };
  },

  /* ===================== 수동 출석 보정 ===================== */
  async tab_manual(body) {
    const ms = await Store.membersWithStats();
    const now = new Date();
    const todayIso = fmtDate(now);
    const fmtManDateLabel = s => {
      if (!s) return '날짜 선택';
      const [y, m, d] = s.split('-').map(Number);
      return `📅 ${y}년 ${m}월 ${d}일 (${weekdayOf(s)})`;
    };
    body.innerHTML = `
      <div class="card"><h3>수동 출석 추가</h3>
        <form class="mform" id="man">
          <label>소속 ${this.unitSelect('man-unit')}</label>
          <label>이름 <select id="man-m"><option value="">먼저 소속을 선택하세요</option></select></label>
          <div class="two">
            <label>날짜
              <input type="hidden" id="man-d" value="${todayIso}">
              <button type="button" id="man-d-btn" class="dp-trigger-btn">
                <span id="man-d-label">${fmtManDateLabel(todayIso)}</span>
                <span class="dp-trigger-caret">▾</span>
              </button>
            </label>
            <label>시간 <input type="time" id="man-t" value="${fmtTime(now)}"></label>
          </div>
          <label>사유 (필수) <textarea id="man-r" rows="2" placeholder="예) 공기계 고장으로 수기 명단 확인 / 근무로 늦게 도착"></textarea></label>
          <button class="btn primary" type="submit">출석 추가</button>
        </form></div>
      <h3>최근 수동 보정 기록</h3><div id="man-list"></div>`;
    $('#man-d-btn').onclick = async () => {
      const picked = await this.openDatePicker({
        value: $('#man-d').value || todayIso,
        max: todayIso,
        title: '수동 출석 날짜 선택',
      });
      if (picked) {
        $('#man-d').value = picked;
        $('#man-d-label').textContent = fmtManDateLabel(picked);
      }
    };
    $('#man-unit').onchange = e => {
      const { unit, company } = this.parseUnit(e.target.value || '|');
      const list = ms.filter(m => m.unit === unit && (m.company || null) === company).sort(koSort);
      $('#man-m').innerHTML = `<option value="">이름 선택</option>` + list.map(m => `<option value="${m.id}">${esc(m.name)} (전역 ${m.dischargeDate}, 누적 ${m.total}회)</option>`).join('');
    };
    $('#man').onsubmit = async e => {
      e.preventDefault();
      const id = $('#man-m').value, d = $('#man-d').value, t = $('#man-t').value, reason = $('#man-r').value.trim();
      if (!id) return Modal.alert('형제를 선택해 주세요.');
      if (!d || !t) return Modal.alert('날짜와 시간을 입력해 주세요.');
      if (!reason) return Modal.alert('사유를 꼭 입력해 주세요. 나중에 기억하는 데 도움이 돼요.');
      try {
        const res = await Store.recordAttendance({ memberId: id, when: new Date(`${d}T${t}`), manual: true, reason });
        await Modal.alert(`추가했습니다. (누적 ${res.total}회)`);
        this.render();
      } catch (err) { Modal.alert(esc(err.message)); }
    };
    const list = await Store.recentManual();
    $('#man-list').innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>출석일</th><th>소속 · 이름</th><th>사유</th><th>입력일</th><th></th></tr></thead>
      <tbody>${list.map(a => `<tr><td>${a.date} ${a.time}</td><td>${esc(a.unitLabel)} ${esc(a.member ? a.member.name : '')}</td><td>${esc(a.reason)}</td>
      <td>${fmtDate(new Date(a.createdAt))}</td><td><button class="btn small danger" data-del="${a.id}">삭제</button></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">수동 보정 기록이 없습니다.</p>';
    $$('[data-del]', $('#man-list')).forEach(b => b.onclick = async () => {
      if (!await Modal.confirm('이 수동 출석 기록을 삭제할까요?', '삭제')) return;
      await Store.deleteAttendance(b.dataset.del); this.render();
    });
  },

  /* ===================== 마일리지 (미건의 대상자 즉시 조치 + 최근 신청 내역 + 1~5차 기준일·건의일 관리) ===================== */
  async tab_mileage(body) {
    const U = CONFIG.mileageUnit;
    const today = todayStr();
    const [ms, grants, allPeople] = await Promise.all([
      Store.membersWithStats(),
      Store.allGrants(),
      Store.allPeopleFull(),
    ]);
    const G = {};
    grants.forEach(g => (G[g.memberId] = G[g.memberId] || []).push(g));

    const allRows = ms.map(m => {
      const slots = Store.getMemberSlots(m, G[m.id]);
      const upTo = Store.grantedUpTo(m, G[m.id]);
      const earned = Math.min(5, Math.floor(m.total / U));
      // 건의일(proposedDate)까지 입력되어야 건의 완료로 인정
      const granted = slots.filter(sl => sl.proposedDate).length;
      const pendingSlots = slots.filter(sl => m.total >= sl.count && !sl.proposedDate);
      const pending = pendingSlots.length;
      return { m, slots, upTo, earned, granted, pending, pendingSlots };
    }).sort((a, b) => b.pending - a.pending || unitOrder(unitLabel(a.m)) - unitOrder(unitLabel(b.m)) || koSort(a.m, b.m));

    // 최근 마일리지 신청(건의) 내역 전체 수집 (현역 + 전역자 포함, 최신 건의일순 정렬)
    const proposalLogs = [];
    allPeople.forEach(p => {
      const pGrants = p.discharged ? (p.grants || []) : (G[p.id] || p.grants || []);
      const slots = Store.getMemberSlots(p, pGrants);
      slots.forEach(sl => {
        if (sl.proposedDate) {
          proposalLogs.push({
            person: p,
            unitStr: `${p.unit}|${p.company || ''}`,
            unitLabel: unitLabel(p),
            stage: sl.stage,
            count: sl.count,
            baseDate: sl.baseDate || sl.achievedDate || '',
            proposedDate: sl.proposedDate,
            discharged: !!p.discharged,
          });
        }
      });
    });
    proposalLogs.sort((a, b) =>
      b.proposedDate.localeCompare(a.proposedDate) ||
      unitOrder(a.unitLabel) - unitOrder(b.unitLabel) ||
      koSort(a.person, b.person) ||
      b.stage - a.stage
    );
    const uniquePropDates = [...new Set(proposalLogs.map(x => x.proposedDate))];

    // 미건의 항목(용사별 미건의 차수) 추출
    const pendingItems = [];
    allRows.forEach(r => {
      r.pendingSlots.forEach(sl => {
        pendingItems.push({
          member: r.m,
          rowObj: r,
          stage: sl.stage,
          count: sl.count,
          // 언제부(기준일): 기존 입력된 기준일 또는 24/48/72/96/120회째 달성 예배일 자동 세팅
          autoBaseDate: sl.baseDate || sl.achievedDate || today,
          autoPropDate: today,
        });
      });
    });

    if (!this.milViewMode) this.milViewMode = 'all';
    if (!this.milRecentPeriod) this.milRecentPeriod = 'all';

    // 최근 신청일 상위 5개 요약 배지
    const recentDateSummaries = uniquePropDates.slice(0, 5).map(d => ({
      date: d,
      count: proposalLogs.filter(x => x.proposedDate === d).length,
    }));

    body.innerHTML = `
      <div class="card" style="border:2px solid ${pendingItems.length ? '#dc2626' : '#16a34a'};background:${pendingItems.length ? '#fff5f5' : '#f0fdf4'};margin-bottom:.85rem">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem;margin-bottom:.6rem">
          <h3 style="margin:0;color:${pendingItems.length ? '#b91c1c' : '#166534'}">
            ${pendingItems.length
              ? `🚨 미건의 대상자 조치 (${pendingItems.length}건) — 언제부로(기준일) 언제 건의신청(건의일)하는지 바로 입력·저장하세요`
              : `✅ 현재 미건의 대상자가 없습니다 (모든 24회 단위 달성자 건의 완료)`}
          </h3>
          ${pendingItems.length > 1 ? `<button class="btn primary small" id="apply-all-pending" style="background:#dc2626">✔ 아래 ${pendingItems.length}건 일괄 건의완료 저장</button>` : ''}
        </div>
        ${pendingItems.length ? `
          <p class="hint" style="margin:0 0 .7rem;color:#7f1d1d">
            ※ <b>‘언제부(기준일)’</b>는 해당 회차(24/48/72/96/120회)를 달성한 예배 날짜가 <b>자동으로 채워지며 직접 수정도 가능</b>합니다.<br>
            ※ <b>‘언제 건의신청(건의일)’</b>은 오늘 날짜(${fmtYYMMDD(today)})가 기본으로 들어가며, 원하는 날짜로 바꾼 뒤 <b>[✔ 건의완료 저장]</b>을 누르면 즉시 조치됩니다.
          </p>
          <div class="tbl-wrap">
            <table class="tbl" style="background:#fff;border-radius:10px;overflow:hidden">
              <thead>
                <tr style="background:#fee2e2;color:#7f1d1d">
                  <th>소속부대 · 이름</th>
                  <th>전역일</th>
                  <th>현재 누적</th>
                  <th>달성 차수</th>
                  <th>📅 언제부 (기준일: 자동/수정가능)</th>
                  <th>📅 언제 건의신청 (건의일)</th>
                  <th>조치</th>
                </tr>
              </thead>
              <tbody>
                ${pendingItems.map((it, idx) => `
                  <tr class="pend-item-row" data-mid="${it.member.id}" data-stage="${it.stage}">
                    <td><b>${esc(unitLabel(it.member))}</b> ${this.memberLink(it.member.id, it.member.name, it.stage)}</td>
                    <td>${fmtYYMMDD(it.member.dischargeDate)}</td>
                    <td><b>${it.member.total}회</b></td>
                    <td><span class="badge" style="background:#dc2626;color:#fff">${it.stage}차 (${it.count}회)</span></td>
                    <td>
                      <input type="date" class="pend-base" value="${esc(it.autoBaseDate)}" style="padding:.35rem .5rem;font-weight:700;border:1.5px solid #cbd5e1;border-radius:8px">
                      <div class="muted" style="font-size:.75rem;margin-top:.15rem">표기: <b class="pend-base-prev">${fmtYYMMDD(it.autoBaseDate)}</b>부</div>
                    </td>
                    <td>
                      <input type="date" class="pend-prop" value="${esc(it.autoPropDate)}" style="padding:.35rem .5rem;font-weight:700;border:1.5px solid #2563eb;border-radius:8px">
                      <div class="muted" style="font-size:.75rem;margin-top:.15rem">표기: <b class="pend-prop-prev">${fmtYYMMDD(it.autoPropDate)}</b> 건의</div>
                    </td>
                    <td class="nowrap">
                      <button type="button" class="btn small primary pend-save-one" style="background:#16a34a">✔ 건의완료 저장</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>

      ${recentDateSummaries.length ? `
        <div class="mil-recent-strip">
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:.4rem">
            <b style="color:#1e3a8a;font-size:.86rem">📅 최근 신청일 바로가기:</b>
            ${recentDateSummaries.map(s => `
              <button type="button" class="td-unit-chip" data-mil-quick-date="${esc(s.date)}">${fmtYYMMDD(s.date)}(${weekdayOf(s.date)}) <b>${s.count}명</b></button>
            `).join('')}
          </div>
          <button type="button" class="btn small primary" id="mil-go-recent" style="background:#1e3a8a">📅 최근 신청 내역 전체 보기 (${proposalLogs.length}건)</button>
        </div>` : ''}

      <div class="mil-subtabs">
        <button type="button" class="mil-subtab ${this.milViewMode === 'all' ? 'on' : ''}" data-mil-view="all">📋 전체 인원 마일리지 현황표 (${allRows.length}명)</button>
        <button type="button" class="mil-subtab ${this.milViewMode === 'recent' ? 'on' : ''}" data-mil-view="recent">📅 최근 마일리지 신청(건의) 내역 (${proposalLogs.length}건 · 최신순)</button>
      </div>

      <div id="mil-panel-all" style="display:${this.milViewMode === 'all' ? 'block' : 'none'}">
        <div class="note">
          예배 <b>${U}회</b> 달성마다 마일리지(1~5차: 24회·48회·72회·96회·120회) <b>기준일(언제부)</b>과 <b>건의일(언제 건의신청)</b>을 기록·관리합니다.<br>
          날짜는 <code>26.02.01</code> 형식으로 표시되며, 표 우측의 <b>[건의 입력/수정]</b>을 눌러 언제든 모든 차수의 날짜를 수정할 수 있습니다.
        </div>
        <div class="toolbar">
          ${this.unitSelect('mil-unit', true, this.milUnit || '')}
          <input id="mil-q" placeholder="이름 검색" value="${esc(this.milQ || '')}" style="max-width:160px">
          <label><input type="checkbox" id="only-pending" ${this.onlyPending ? 'checked' : ''}> 미건의 대상자만 보기</label>
          <label><input type="checkbox" id="only-earned" ${this.onlyEarned ? 'checked' : ''}> 24회 이상자만 보기</label>
          <button class="btn ghost small" id="mil-xl">📊 마일리지 표 엑셀 다운로드</button>
          <button class="btn primary small" id="mil-export-all" style="background:#1e3a8a">📤 전체 출석기록 엑셀 전송</button>
        </div>
        <div id="mil-table-wrap"></div>
      </div>

      <div id="mil-panel-recent" style="display:${this.milViewMode === 'recent' ? 'block' : 'none'}">
        <div class="note">
          마일리지를 부대에 <b>언제 누구누구 것을 건의(신청)했는지 최신 건의일순으로 정렬</b>해 보여줍니다. (전역자 기록 포함)<br>
          형제 이름을 누르면 해당 회차(24회 구간) 출석 이력을 바로 확인할 수 있습니다.
        </div>
        <div class="toolbar" style="gap:.5rem">
          <button type="button" class="td-unit-chip ${this.milRecentPeriod === 'all' ? 'on' : ''}" data-rec-period="all">전체 기간</button>
          <button type="button" class="td-unit-chip ${this.milRecentPeriod === '30d' ? 'on' : ''}" data-rec-period="30d">최근 30일</button>
          <button type="button" class="td-unit-chip ${this.milRecentPeriod === '90d' ? 'on' : ''}" data-rec-period="90d">최근 3개월</button>
          <select id="mil-rec-date" title="특정 건의일 선택">
            <option value="">전체 건의일 (${uniquePropDates.length}일)</option>
            ${uniquePropDates.map(d => {
              const cnt = proposalLogs.filter(x => x.proposedDate === d).length;
              return `<option value="${esc(d)}" ${this.milRecDate === d ? 'selected' : ''}>${d} (${weekdayOf(d)}) · ${cnt}명</option>`;
            }).join('')}
          </select>
          ${this.unitSelect('mil-rec-unit', true, this.milRecUnit || '')}
          <input id="mil-rec-q" placeholder="이름 검색" value="${esc(this.milRecQ || '')}" style="max-width:150px">
          <button type="button" class="btn ghost small" id="mil-rec-xl">📊 신청 내역 엑셀 다운로드</button>
        </div>
        <div id="mil-recent-wrap"></div>
      </div>`;

    this.bindMemberHistoryLinks(body);

    const switchView = mode => {
      this.milViewMode = mode;
      $$('[data-mil-view]', body).forEach(b => b.classList.toggle('on', b.dataset.milView === mode));
      $('#mil-panel-all', body).style.display = mode === 'all' ? 'block' : 'none';
      $('#mil-panel-recent', body).style.display = mode === 'recent' ? 'block' : 'none';
      if (mode === 'recent') drawRecent();
    };

    $$('[data-mil-view]', body).forEach(b => b.onclick = () => switchView(b.dataset.milView));
    if ($('#mil-go-recent', body)) {
      $('#mil-go-recent', body).onclick = () => {
        this.milRecDate = '';
        if ($('#mil-rec-date')) $('#mil-rec-date').value = '';
        this.milRecentPeriod = 'all';
        switchView('recent');
      };
    }
    $$('[data-mil-quick-date]', body).forEach(b => b.onclick = () => {
      this.milRecDate = b.dataset.milQuickDate;
      this.milRecentPeriod = 'all';
      if ($('#mil-rec-date')) $('#mil-rec-date').value = this.milRecDate;
      switchView('recent');
    });

    // 미건의 대상자 행의 날짜 변경 시 YY.MM.DD 실시간 미리보기 업데이트
    $$('.pend-item-row', body).forEach(row => {
      const bIn = $('.pend-base', row);
      const pIn = $('.pend-prop', row);
      const bPrev = $('.pend-base-prev', row);
      const pPrev = $('.pend-prop-prev', row);
      if (bIn && bPrev) bIn.onchange = () => { bPrev.textContent = fmtYYMMDD(bIn.value) || '-'; };
      if (pIn && pPrev) pIn.onchange = () => { pPrev.textContent = fmtYYMMDD(pIn.value) || '-'; };

      const saveBtn = $('.pend-save-one', row);
      if (saveBtn) {
        saveBtn.onclick = async () => {
          const mId = row.dataset.mid;
          const stage = +row.dataset.stage;
          const baseVal = bIn.value;
          const propVal = pIn.value;
          if (!baseVal) return Modal.alert('언제부(기준일) 날짜를 선택해 주세요.');
          if (!propVal) return Modal.alert('언제 건의신청(건의일) 날짜를 선택해 주세요.');

          const targetRow = allRows.find(x => String(x.m.id) === String(mId));
          if (!targetRow) return;
          const updatedSlots = targetRow.slots.map(sl => ({
            stage: sl.stage,
            count: sl.count,
            baseDate: sl.stage === stage ? baseVal : sl.baseDate,
            proposedDate: sl.stage === stage ? propVal : sl.proposedDate,
          }));
          await Store.saveMemberSlots(targetRow.m.id, updatedSlots);
          this.render();
        };
      }
    });

    // 미건의 전체 일괄 저장 버튼
    const applyAllBtn = $('#apply-all-pending', body);
    if (applyAllBtn) {
      applyAllBtn.onclick = async () => {
        const rows = $$('.pend-item-row', body);
        if (!rows.length) return;
        if (!await Modal.confirm(`화면 상단의 미건의 대상 <b>${rows.length}건</b>을 입력된 기준일(언제부)·건의일로 한꺼번에 건의완료 처리할까요?`, '일괄 건의완료 저장')) return;

        // 용사별로 슬롯 변경사항 모으기
        const updatesByMember = {};
        rows.forEach(row => {
          const mId = row.dataset.mid;
          const stage = +row.dataset.stage;
          const baseVal = $('.pend-base', row).value;
          const propVal = $('.pend-prop', row).value;
          if (!updatesByMember[mId]) {
            const tr = allRows.find(x => String(x.m.id) === String(mId));
            if (tr) {
              updatesByMember[mId] = tr.slots.map(sl => ({
                stage: sl.stage,
                count: sl.count,
                baseDate: sl.baseDate,
                proposedDate: sl.proposedDate,
              }));
            }
          }
          if (updatesByMember[mId]) {
            const slotObj = updatesByMember[mId].find(s => s.stage === stage);
            if (slotObj) {
              slotObj.baseDate = baseVal;
              slotObj.proposedDate = propVal;
            }
          }
        });

        for (const [mId, slots] of Object.entries(updatesByMember)) {
          await Store.saveMemberSlots(mId, slots);
        }
        this.render();
      };
    }

    let curRecentFiltered = [];
    const drawRecent = () => {
      this.milRecDate = $('#mil-rec-date').value;
      this.milRecUnit = $('#mil-rec-unit').value;
      this.milRecQ = $('#mil-rec-q').value.trim();

      $$('[data-rec-period]', body).forEach(b => b.classList.toggle('on', b.dataset.recPeriod === this.milRecentPeriod));

      let minDateStr = '';
      if (this.milRecentPeriod === '30d') {
        const d = new Date(); d.setDate(d.getDate() - 30); minDateStr = fmtDate(d);
      } else if (this.milRecentPeriod === '90d') {
        const d = new Date(); d.setDate(d.getDate() - 90); minDateStr = fmtDate(d);
      }

      curRecentFiltered = proposalLogs.filter(x => {
        if (this.milRecDate && x.proposedDate !== this.milRecDate) return false;
        if (!this.milRecDate && minDateStr && x.proposedDate < minDateStr) return false;
        if (this.milRecUnit && x.unitStr !== this.milRecUnit) return false;
        if (this.milRecQ && !x.person.name.includes(this.milRecQ)) return false;
        return true;
      });

      const datesInView = [...new Set(curRecentFiltered.map(x => x.proposedDate))];
      $('#mil-recent-wrap').innerHTML = curRecentFiltered.length ? `
        <p class="muted" style="margin:.25rem 0 .6rem">
          총 <b>${curRecentFiltered.length}건</b> (${datesInView.length}개 신청일 · 최신 건의일순 정렬)
          ${this.milRecDate ? `<button type="button" class="btn ghost small" id="mil-rec-clr-date" style="margin-left:.4rem;padding:.15em .55em">✕ 날짜 필터 해제</button>` : ''}
        </p>
        ${datesInView.map(d => {
          const dayItems = curRecentFiltered.filter(x => x.proposedDate === d);
          return `
            <div class="mil-date-group" data-prop-date="${esc(d)}">
              <div class="mil-date-group-head">
                <span>📅 ${d} (${weekdayOf(d)}) 신청(건의) — ${dayItems.length}명</span>
                <span class="muted" style="font-size:.78rem;font-weight:600">${dayItems.map(x => `${x.unitLabel} ${x.person.name}(${x.count}회)`).join(' · ')}</span>
              </div>
              <div class="tbl-wrap">
                <table class="tbl">
                  <thead>
                    <tr>
                      <th>연번</th><th>소속부대</th><th>이름</th><th>신청 차수</th><th>언제부(기준일)</th><th>건의일</th><th>누적출석</th><th>전역일</th><th>관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${dayItems.map((x, idx) => `
                      <tr>
                        <td>${idx + 1}</td>
                        <td>${esc(x.unitLabel)}</td>
                        <td>${this.memberLink(x.person.id, x.person.name, x.stage)}${x.discharged ? ' <span class="badge gray">전역</span>' : ''}</td>
                        <td><span class="badge" style="background:var(--navy);margin:0">${x.stage}차 (${x.count}회)</span></td>
                        <td><b>${fmtYYMMDD(x.baseDate) || '-'}</b>부</td>
                        <td><b style="color:#166534">${fmtYYMMDD(x.proposedDate)}</b></td>
                        <td>${x.person.total}회</td>
                        <td>${fmtYYMMDD(x.person.dischargeDate)}</td>
                        <td>${x.discharged ? '<span class="muted">전역</span>' : `<button type="button" class="btn small ghost" data-rec-grant="${x.person.id}">수정</button>`}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>`;
        }).join('')}` : `
        <div class="card"><p class="muted" style="text-align:center;padding:1.5rem 0">해당 조건의 마일리지 신청(건의) 내역이 없습니다.</p></div>`;

      this.bindMemberHistoryLinks($('#mil-recent-wrap'));
      if ($('#mil-rec-clr-date')) {
        $('#mil-rec-clr-date').onclick = () => {
          this.milRecDate = '';
          $('#mil-rec-date').value = '';
          drawRecent();
        };
      }
      $$('[data-rec-grant]', $('#mil-recent-wrap')).forEach(b => b.onclick = () => {
        const r = allRows.find(x => String(x.m.id) === String(b.dataset.recGrant));
        if (r) this.openMileageModal(r);
      });
    };

    $$('[data-rec-period]', body).forEach(b => b.onclick = () => {
      this.milRecentPeriod = b.dataset.recPeriod;
      this.milRecDate = '';
      $('#mil-rec-date').value = '';
      drawRecent();
    });
    $('#mil-rec-date').onchange = () => { this.milRecentPeriod = 'all'; drawRecent(); };
    $('#mil-rec-unit').onchange = drawRecent;
    $('#mil-rec-q').oninput = drawRecent;
    $('#mil-rec-xl').onclick = () => {
      if (typeof XLSX === 'undefined') return Modal.alert('엑셀 도구를 불러오지 못했습니다.');
      const aoa = [['연번', '건의일(신청일)', '요일', '소속부대', '이름', '상태', '신청차수', '언제부(기준일)', '누적출석', '전역일']];
      curRecentFiltered.forEach((x, idx) => {
        aoa.push([
          idx + 1,
          x.proposedDate,
          weekdayOf(x.proposedDate),
          x.unitLabel,
          x.person.name,
          x.discharged ? '전역' : '현역',
          `${x.stage}차 (${x.count}회)`,
          fmtYYMMDD(x.baseDate),
          x.person.total,
          fmtYYMMDD(x.person.dischargeDate),
        ]);
      });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '최근_마일리지_신청내역');
      XLSX.writeFile(wb, `천군교회_마일리지_신청내역_${today}.xlsx`);
    };

    const drawTable = () => {
      this.milUnit = $('#mil-unit').value;
      this.milQ = $('#mil-q').value.trim();
      this.onlyPending = $('#only-pending').checked;
      this.onlyEarned = $('#only-earned').checked;

      const filtered = allRows.filter(r => {
        if (this.milUnit && `${r.m.unit}|${r.m.company || ''}` !== this.milUnit) return false;
        if (this.milQ && !r.m.name.includes(this.milQ)) return false;
        if (this.onlyPending && !r.pending) return false;
        if (this.onlyEarned && r.m.total < U && !r.granted) return false;
        return true;
      });

      $('#mil-table-wrap').innerHTML = `
        <p class="muted" style="margin:.4rem 0">총 ${filtered.length}명 (미건의 대상: <b class="red">${filtered.filter(x => x.pending > 0).length}명</b>)</p>
        <div class="tbl-wrap">
          <table class="mil-tbl">
            <thead>
              <tr>
                <th rowspan="2" class="mil-base-th">소속</th>
                <th rowspan="2" class="mil-base-th">이름</th>
                <th rowspan="2" class="mil-base-th">전역일</th>
                <th rowspan="2" class="mil-base-th">누적출석</th>
                <th rowspan="2" class="mil-base-th">상태</th>
                <th colspan="2" class="mil-stage-th">24회</th>
                <th colspan="2" class="mil-stage-th">48회</th>
                <th colspan="2" class="mil-stage-th">72회</th>
                <th colspan="2" class="mil-stage-th">96회</th>
                <th colspan="2" class="mil-stage-th">120회</th>
                <th rowspan="2" class="mil-base-th">관리</th>
              </tr>
              <tr>
                <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
                <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
                <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
                <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
                <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length ? filtered.map(r => `
                <tr>
                  <td>${esc(unitLabel(r.m))}</td>
                  <td>${this.memberLink(r.m.id, r.m.name)}</td>
                  <td>${fmtYYMMDD(r.m.dischargeDate)}</td>
                  <td><b>${r.m.total}회</b></td>
                  <td>${r.pending ? `<span class="badge" style="background:#dc2626;color:#fff">미건의 ${r.pending}건</span>` : (r.granted ? `<span class="badge" style="background:#16a34a;color:#fff">${r.granted}차 완료</span>` : '<span class="muted">-</span>')}</td>
                  ${r.slots.map(sl => {
                    const isAchievedPending = r.m.total >= sl.count && !sl.proposedDate;
                    const dispBase = fmtYYMMDD(sl.baseDate || (isAchievedPending ? sl.achievedDate : ''));
                    const dispProp = fmtYYMMDD(sl.proposedDate);
                    return `
                      <td class="mil-date-cell ${isAchievedPending ? 'mil-pending-cell' : ''}" title="${sl.stage}차(${sl.count}회) 기준일(언제부)">${dispBase || ''}</td>
                      <td class="mil-date-cell ${isAchievedPending ? 'mil-pending-cell' : ''}" title="${sl.stage}차(${sl.count}회) 건의일">${dispProp || (isAchievedPending ? '<span style="font-size:.75rem;color:#dc2626">미건의</span>' : '')}</td>
                    `;
                  }).join('')}
                  <td><button class="btn small primary" data-grant="${r.m.id}">건의 입력/수정</button></td>
                </tr>
              `).join('') : '<tr><td colspan="16" class="muted" style="padding:1.5rem">조건에 해당하는 형제가 없습니다.</td></tr>'}
            </tbody>
          </table>
        </div>`;

      this.bindMemberHistoryLinks($('#mil-table-wrap'));
      $$('[data-grant]', $('#mil-table-wrap')).forEach(b => b.onclick = () => {
        const r = allRows.find(x => String(x.m.id) === String(b.dataset.grant));
        if (r) this.openMileageModal(r);
      });
    };

    $('#mil-unit').onchange = drawTable;
    $('#mil-q').oninput = drawTable;
    $('#only-pending').onchange = drawTable;
    $('#only-earned').onchange = drawTable;
    $('#mil-xl').onclick = () => this.exportExcel();
    $('#mil-export-all').onclick = () => this.open('export');
    drawTable();
    drawRecent();
  },

  openMileageModal(r) {
    const U = CONFIG.mileageUnit;
    const w = Modal.open(`
      <h3>🎖 ${esc(unitLabel(r.m))} ${esc(r.m.name)} · 마일리지 1~5차 (언제부 · 언제 건의신청) 설정</h3>
      <p class="modal-msg small">
        현재 누적 출석: <b>${r.m.total}회</b> (도입 전 ${r.m.baseCount || 0}회 + 사진/시스템 ${r.m.atts.length}회)<br>
        달성된 회차의 <b>언제부(예배 달성 기준일)</b>는 자동으로 채워지며 수정할 수 있습니다. <b>언제 건의신청(부대 건의일)</b>을 확인 후 저장해 주세요.
      </p>
      ${(() => {
        const gridsHtml = this.renderBlockGridsHtml(Store.timeline(r.m), true);
        if (!gridsHtml) return '';
        return `
          <details style="margin-bottom:.8rem" open>
            <summary style="cursor:pointer;font-weight:700;color:var(--navy);font-size:.85rem">📅 24회 단위 회기별 출석 날짜표 (10개씩 3줄)</summary>
            <div style="margin-top:.4rem">${gridsHtml}</div>
          </details>
        `;
      })()}
      <form class="mform" id="gf">
        ${r.slots.map(sl => {
          const isReached = r.m.total >= sl.count;
          const autoBase = sl.baseDate || (isReached ? sl.achievedDate : '');
          const autoProp = sl.proposedDate || (isReached && !sl.proposedDate && autoBase ? todayStr() : '');
          return `
            <div class="slot-grid ${isReached ? 'achieved' : ''}">
              <div>
                <div class="slot-title">${sl.stage}차 (${sl.count}회)</div>
                <div style="font-size:.75rem;color:${isReached ? '#b45309' : '#64748b'}">${isReached ? (sl.proposedDate ? '✅ 건의완료' : '🚨 달성·미건의') : '미달성'}</div>
              </div>
              <label style="margin:0;font-size:.82rem">
                📅 언제부 (${sl.stage}차 기준일 · 자동/수정가능)
                <input type="date" data-s-base="${sl.stage}" value="${autoBase || ''}">
              </label>
              <label style="margin:0;font-size:.82rem">
                📅 언제 건의신청 (${sl.stage}차 건의일)
                <input type="date" data-s-prop="${sl.stage}" value="${autoProp || ''}">
              </label>
            </div>
          `;
        }).join('')}
        <div class="modal-actions">
          <button type="button" class="btn ghost" id="gf-c">취소</button>
          <button class="btn primary" type="submit">저장하기</button>
        </div>
      </form>`, 'wide');

    $('#gf-c', w).onclick = () => Modal.close(w);
    $('#gf', w).onsubmit = async e => {
      e.preventDefault();
      const updatedSlots = [1, 2, 3, 4, 5].map(st => ({
        stage: st,
        count: st * U,
        baseDate: $(`[data-s-base="${st}"]`, w).value,
        proposedDate: $(`[data-s-prop="${st}"]`, w).value,
      }));
      await Store.saveMemberSlots(r.m.id, updatedSlots);
      Modal.close(w);
      this.render();
    };
  },

  /* ===================== 📓 소나기 현황 (소중한 나의 병영일기 · 24주/48주 제출 & 건의 관리) ===================== */
  sonagiBundleLabel(bm) {
    return {
      separate: '개별 (24주씩)',
      '1_2': '1·2차 48주 합산',
      '2_3': '2·3차 48주 합산',
      '1_2_3': '1~3차 72주 합산',
    }[bm] || '개별 (24주씩)';
  },

  sonagiEssayLabel(r) {
    const e = r.eff;
    const bm = r.bundleMode;
    const parts = [];
    if (bm === '1_2') {
      if (e.has1) parts.push(`1·2차 합산 ${e.s1Essay ? '✅ O (1편)' : '❌ 미제출'}`);
      if (e.has3) parts.push(`3차 ${e.s3Essay ? '✅ O' : '❌ 미제출'}`);
    } else if (bm === '2_3') {
      if (e.has1) parts.push(`1차 ${e.s1Essay ? '✅ O' : '❌ 미제출'}`);
      if (e.has2) parts.push(`2·3차 합산 ${e.s2Essay ? '✅ O (1편)' : '❌ 미제출'}`);
    } else if (bm === '1_2_3') {
      if (e.has1) parts.push(`1~3차 합산 ${e.s1Essay ? '✅ O (1편)' : '❌ 미제출'}`);
    } else {
      if (e.has1) parts.push(`1차 ${e.s1Essay ? '✅ O' : '❌ 미제출'}`);
      if (e.has2) parts.push(`2차 ${e.s2Essay ? '✅ O' : '❌ 미제출'}`);
      if (e.has3) parts.push(`3차 ${e.s3Essay ? '✅ O' : '❌ 미제출'}`);
    }
    return parts.length ? parts.join(' / ') : '<span class="muted">-</span>';
  },

  sonagiStageCellsHtml(r, stage) {
    const bm = r.bundleMode;
    const e = r.eff;
    const active = stage === 1 ? e.has1 : (stage === 2 ? e.has2 : e.has3);
    const period = stage === 1 ? e.s1Period : (stage === 2 ? e.s2Period : e.s3Period);
    const proposed = stage === 1 ? e.s1Proposed : (stage === 2 ? e.s2Proposed : e.s3Proposed);

    const isMirrored =
      (stage === 2 && (bm === '1_2' || bm === '1_2_3')) ||
      (stage === 3 && (bm === '2_3' || bm === '1_2_3'));
    const isBundleHead =
      (stage === 1 && (bm === '1_2' || bm === '1_2_3')) ||
      (stage === 2 && bm === '2_3');

    if (!active) return '<td></td><td></td>';

    const bundleTag = isBundleHead
      ? `<div><span class="badge" style="background:#2563eb;font-size:.68rem;margin:0">${bm === '1_2_3' ? '72주 합산' : '48주 합산'}</span></div>`
      : (isMirrored ? `<div class="muted" style="font-size:.7rem">↳ ${bm === '1_2' ? '1·2차 합산' : (bm === '2_3' ? '2·3차 합산' : '전체 합산')}</div>` : '');

    const pCell = `<td>${esc(period || '-')}${bundleTag}</td>`;
    const isPending = !proposed;
    const propCell = isPending
      ? `<td class="mil-pending-cell"><span style="color:#dc2626;font-weight:800">미건의</span></td>`
      : `<td class="mil-date-cell">${fmtYYMMDD(proposed)}</td>`;
    return pCell + propCell;
  },

  async tab_sonagi(body) {
    const people = await Store.allPeopleFull();
    const list = await Store.sonagiList(people);
    const pendingTotal = list.reduce((s, r) => s + r.pendingProposals, 0);
    const essayMissingTotal = list.reduce((s, r) => s + r.missingEssays, 0);
    const churchCnt = list.filter(r => r.isChurchAttending).length;
    const nonChurchCnt = list.length - churchCnt;

    // 등록된 대대 목록 (필터 칩 + 드롭다운용)
    const unitSet = [...new Set(list.map(r => r.unit).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));

    body.innerHTML = `
      <div class="note">
        <b>소나기 (소중한 나의 병영일기)</b> 제출 및 휴가 건의 현황 관리 탭입니다. (예배 출석 여부와 무관하게 모든 부대 형제 등록 가능)<br>
        · 24주씩 1차·2차·3차로 각각 제출하거나, <b>48주(1·2차 또는 2·3차) / 72주(1~3차)</b>를 한 번에 몰아서 제출(+수기 1편)하는 경우 모두 지원됩니다.
      </div>
      <div class="card" style="margin-bottom:.8rem;padding:.85rem 1rem;background:#f8fafc;border:1.5px solid #cbd5e1">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem;margin-bottom:.5rem">
          <div style="font-weight:800;color:var(--navy)">
            📓 총 <b>${list.length}명</b>
            (교회출석 <b style="color:var(--green)">${churchCnt}명</b> · 미출석 <b>${nonChurchCnt}명</b>) ·
            미건의 <b class="${pendingTotal ? 'red' : ''}">${pendingTotal}건</b> ·
            수기 미제출 <b class="${essayMissingTotal ? 'red' : ''}">${essayMissingTotal}건</b>
          </div>
          <div style="display:flex;gap:.45rem;flex-wrap:wrap">
            <button type="button" class="btn primary small" id="sn-add">➕ 소나기 제출자 등록</button>
            <button type="button" class="btn ghost small" id="sn-xl">📊 소나기 현황 엑셀(.xlsx) 다운로드</button>
          </div>
        </div>
        ${unitSet.length ? `
          <div class="chips" style="margin:0">
            <button type="button" class="td-unit-chip ${!this.snUnit ? 'on' : ''}" data-sn-chip="">전체 보기 (${list.length}명)</button>
            ${unitSet.map(u => `
              <button type="button" class="td-unit-chip ${this.snUnit === u ? 'on' : ''}" data-sn-chip="${esc(u)}">${esc(u)}: <b>${list.filter(r => r.unit === u).length}명</b></button>
            `).join('')}
          </div>` : ''}
      </div>

      <div class="toolbar">
        <select id="sn-unit">
          <option value="">전체 대대</option>
          ${unitSet.map(u => `<option value="${esc(u)}" ${this.snUnit === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}
        </select>
        <input id="sn-q" placeholder="이름·대대·중대 검색" value="${esc(this.snQ || '')}" style="max-width:190px">
        <select id="sn-att-filter">
          <option value="">출석 여부 전체</option>
          <option value="yes" ${this.snAttFilter === 'yes' ? 'selected' : ''}>교회 출석자만</option>
          <option value="no" ${this.snAttFilter === 'no' ? 'selected' : ''}>교회 미출석자만</option>
        </select>
        <label><input type="checkbox" id="sn-only-pend" ${this.snOnlyPend ? 'checked' : ''}> 미건의만 보기</label>
        <label><input type="checkbox" id="sn-only-essay" ${this.snOnlyEssay ? 'checked' : ''}> 수기 미제출만 보기</label>
      </div>
      <div id="sn-table-wrap"></div>`;

    let filteredList = [];
    const drawTable = () => {
      this.snUnit = $('#sn-unit').value;
      this.snQ = $('#sn-q').value.trim();
      this.snAttFilter = $('#sn-att-filter').value;
      this.snOnlyPend = $('#sn-only-pend').checked;
      this.snOnlyEssay = $('#sn-only-essay').checked;

      $$('[data-sn-chip]', body).forEach(b => b.classList.toggle('on', b.dataset.snChip === (this.snUnit || '')));

      filteredList = list.filter(r => {
        if (this.snUnit && r.unit !== this.snUnit) return false;
        if (this.snQ) {
          const hay = `${r.name} ${r.unit} ${r.company}`;
          if (!hay.includes(this.snQ)) return false;
        }
        if (this.snAttFilter === 'yes' && !r.isChurchAttending) return false;
        if (this.snAttFilter === 'no' && r.isChurchAttending) return false;
        if (this.snOnlyPend && r.pendingProposals === 0) return false;
        if (this.snOnlyEssay && r.missingEssays === 0) return false;
        return true;
      });

      $('#sn-table-wrap').innerHTML = filteredList.length ? `
        <p class="muted" style="margin:.2rem 0 .5rem">표시 중: <b>${filteredList.length}명</b> (미건의: <b class="red">${filteredList.filter(x => x.pendingProposals > 0).length}명</b>)</p>
        <div class="tbl-wrap">
          <table class="mil-tbl sn-tbl">
            <thead>
              <tr>
                <th rowspan="2" class="mil-base-th">연번</th>
                <th rowspan="2" class="mil-base-th">이름</th>
                <th rowspan="2" class="mil-base-th">대대</th>
                <th rowspan="2" class="mil-base-th">중대</th>
                <th colspan="2" class="mil-stage-th">1차 (24주)</th>
                <th colspan="2" class="mil-stage-th">2차 (48주)</th>
                <th colspan="2" class="mil-stage-th">3차 (72주)</th>
                <th rowspan="2" class="mil-base-th">교회출석여부</th>
                <th rowspan="2" class="mil-base-th">수기제출</th>
                <th rowspan="2" class="mil-base-th">관리</th>
              </tr>
              <tr>
                <th class="mil-sub-th">1차 작성기간</th><th class="mil-sub-th">1차 건의</th>
                <th class="mil-sub-th">2차 작성기간</th><th class="mil-sub-th">2차 건의</th>
                <th class="mil-sub-th">3차 작성기간</th><th class="mil-sub-th">3차 건의</th>
              </tr>
            </thead>
            <tbody>
              ${filteredList.map((r, idx) => {
                const nameHtml = r.matchedMember
                  ? this.memberLink(r.matchedMember.id, r.name)
                  : `<b>${esc(r.name)}</b>`;
                let churchHtml = '';
                if (r.isChurchAttending) {
                  churchHtml = r.matchedMember
                    ? `<span class="badge" style="background:var(--green);margin:0">출석 (${r.matchedMember.total}회${r.matchedMember.discharged ? '·전역' : ''})</span>`
                    : `<span class="badge" style="background:var(--green);margin:0">출석(수동)</span>`;
                } else {
                  churchHtml = `<span class="badge gray" style="margin:0">미출석</span>`;
                }
                return `
                  <tr>
                    <td>${idx + 1}</td>
                    <td>${nameHtml}</td>
                    <td>${esc(r.unit || '-')}</td>
                    <td><b>${esc(r.company || '-')}</b></td>
                    ${this.sonagiStageCellsHtml(r, 1)}
                    ${this.sonagiStageCellsHtml(r, 2)}
                    ${this.sonagiStageCellsHtml(r, 3)}
                    <td>${churchHtml}</td>
                    <td>${this.sonagiEssayLabel(r)}</td>
                    <td class="nowrap">
                      <button type="button" class="btn small primary" data-sn-edit="${r.id}">수정·입력</button>
                      ${r.pendingProposals > 0 ? `<button type="button" class="btn small primary" style="background:#16a34a" data-sn-prop-now="${r.id}">✔ 오늘건의</button>` : ''}
                      <button type="button" class="btn small danger" data-sn-del="${r.id}">삭제</button>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : `
        <div class="card" style="text-align:center;padding:2rem 1rem">
          <p class="muted" style="margin:0 0 .8rem">${list.length ? '조건에 해당하는 인원이 없습니다.' : '아직 등록된 소나기 제출자가 없습니다.'}</p>
          ${!list.length ? `<button type="button" class="btn primary" id="sn-add-empty">➕ 첫 소나기 제출자 등록하기</button>` : ''}
        </div>`;

      this.bindMemberHistoryLinks($('#sn-table-wrap'));
      if ($('#sn-add-empty')) $('#sn-add-empty').onclick = () => this.openSonagiModal(null, people, list);

      $$('[data-sn-edit]', $('#sn-table-wrap')).forEach(b => b.onclick = () => {
        const target = list.find(x => String(x.id) === String(b.dataset.snEdit));
        if (target) this.openSonagiModal(target, people, list);
      });
      $$('[data-sn-prop-now]', $('#sn-table-wrap')).forEach(b => b.onclick = async () => {
        const target = list.find(x => String(x.id) === String(b.dataset.snPropNow));
        if (!target) return;
        const tStr = todayStr();
        if (!await Modal.confirm(`<b>${esc(target.unit)} ${esc(target.company)} ${esc(target.name)}</b> 형제의 미건의 소나기 내역을 오늘(${fmtYYMMDD(tStr)}) 건의완료로 저장할까요?`, '오늘 날짜로 건의 저장')) return;
        const patch = { ...target };
        const e = target.eff;
        if (e.has1 && !patch.s1Proposed) patch.s1Proposed = tStr;
        if (e.has2 && !patch.s2Proposed && patch.bundleMode !== '1_2' && patch.bundleMode !== '1_2_3') patch.s2Proposed = tStr;
        if (e.has3 && !patch.s3Proposed && patch.bundleMode !== '2_3' && patch.bundleMode !== '1_2_3') patch.s3Proposed = tStr;
        await Store.upsertSonagi(patch);
        this.render();
      });
      $$('[data-sn-del]', $('#sn-table-wrap')).forEach(b => b.onclick = async () => {
        const target = list.find(x => String(x.id) === String(b.dataset.snDel));
        if (!target) return;
        if (!await Modal.confirm(`<b>${esc(target.unit)} ${esc(target.company)} ${esc(target.name)}</b> 형제의 소나기 기록을 삭제할까요?`, '삭제')) return;
        await Store.deleteSonagi(target.id);
        this.render();
      });
    };

    $$('[data-sn-chip]', body).forEach(b => b.onclick = () => {
      $('#sn-unit').value = (b.dataset.snChip && this.snUnit === b.dataset.snChip) ? '' : b.dataset.snChip;
      drawTable();
    });
    $('#sn-add').onclick = () => this.openSonagiModal(null, people, list);
    $('#sn-xl').onclick = () => this.exportSonagiExcel(filteredList.length ? filteredList : list);
    $('#sn-unit').onchange = drawTable;
    $('#sn-q').oninput = drawTable;
    $('#sn-att-filter').onchange = drawTable;
    $('#sn-only-pend').onchange = drawTable;
    $('#sn-only-essay').onchange = drawTable;

    drawTable();
  },

  /** 소나기 등록/수정 모달 (개별 24주 / 48주 한번에 / 72주 한번에 · 대대/중대 드롭다운 + 직접입력 지원) */
  openSonagiModal(item = null, people = [], existingList = []) {
    const it = item || Store.normalizeSonagiItem({});
    const baseUnits = allUnitLabels().map(u => u.label);
    const savedUnits = existingList.map(x => x.unit).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
    const unitOptions = [...new Set([...baseUnits, ...savedUnits])];

    const sortedPeople = (people || []).slice().sort((a, b) =>
      (a.discharged === b.discharged ? 0 : (a.discharged ? 1 : -1)) ||
      unitOrder(unitLabel(a)) - unitOrder(unitLabel(b)) ||
      koSort(a, b)
    );

    const calcWeeksHint = (s, e) => {
      if (!s || !e) return '';
      const d1 = new Date(s + 'T00:00:00');
      const d2 = new Date(e + 'T00:00:00');
      const days = Math.round((d2 - d1) / 864e5);
      if (isNaN(days) || days < 0) return '';
      return `약 ${Math.max(1, Math.round(days / 7))}주`;
    };

    const w = Modal.open(`
      <h3>📓 소나기 현황 ${item ? '수정' : '등록'}</h3>
      <form class="mform" id="sn-form">
        <label style="font-size:.85rem">🔍 교회 출석 명단에서 바로 불러오기 (미출석 인원이면 선택 안 함)
          <select id="sn-pick-member">
            <option value="">-- 직접 입력 (교회 미출석자 / 신규) --</option>
            ${sortedPeople.map(p => `<option value="${p.id}" ${String(it.memberId) === String(p.id) ? 'selected' : ''}>[${esc(unitLabel(p))}] ${esc(p.name)} (${p.total}회 출석${p.discharged ? '·전역' : ''})</option>`).join('')}
          </select>
        </label>
        <div class="two" style="grid-template-columns:1fr 1fr 1fr;align-items:start">
          <label>이름 <input id="sn-name" value="${esc(it.name)}" placeholder="예) 홍길동" required></label>
          <label>대대
            <select id="sn-unit-sel">
              <option value="">대대 선택</option>
              ${unitOptions.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join('')}
              <option value="__custom__">➕ 직접 입력...</option>
            </select>
            <input id="sn-unit-custom" placeholder="대대명 직접 입력" style="display:none;margin-top:.3rem">
          </label>
          <label>중대 (필수 확인)
            <select id="sn-company-sel"></select>
            <input id="sn-company-custom" placeholder="예) 2중대, 본부중대" style="display:none;margin-top:.3rem">
          </label>
        </div>
        <div class="two">
          <label>교회출석여부
            <select id="sn-attend">
              <option value="auto" ${it.churchAttend === 'auto' ? 'selected' : ''}>자동 판별 (출석 명단 대조)</option>
              <option value="yes" ${it.churchAttend === 'yes' ? 'selected' : ''}>출석 (수동 지정)</option>
              <option value="no" ${it.churchAttend === 'no' ? 'selected' : ''}>미출석 (수동 지정)</option>
            </select>
          </label>
          <label>제출 형태 (개별 vs 몰아서 합산)
            <select id="sn-bundle">
              <option value="separate" ${it.bundleMode === 'separate' ? 'selected' : ''}>개별 제출 (1·2·3차 24주씩 각각)</option>
              <option value="1_2" ${it.bundleMode === '1_2' ? 'selected' : ''}>⚡ 1·2차 48주 한번에 제출 (수기 1편 합산)</option>
              <option value="2_3" ${it.bundleMode === '2_3' ? 'selected' : ''}>⚡ 2·3차 48주 한번에 제출 (1차 별도 · 수기 1편)</option>
              <option value="1_2_3" ${it.bundleMode === '1_2_3' ? 'selected' : ''}>⚡ 1~3차 72주 한번에 제출 (수기 1편 합산)</option>
            </select>
          </label>
        </div>

        ${[1, 2, 3].map(st => {
          const stVal = it[`s${st}Start`];
          const enVal = it[`s${st}End`];
          const pTxt = it[`s${st}Period`];
          const essVal = it[`s${st}Essay`];
          const propVal = it[`s${st}Proposed`];
          return `
            <div class="sn-stage-card" id="sn-card-${st}">
              <div class="sn-stage-head">
                <span id="sn-title-${st}">${st}차 (${st * 24}주 누적 구간)</span>
                <span class="badge" id="sn-wk-${st}" style="background:#334155">${calcWeeksHint(stVal, enVal) || '기간 입력'}</span>
              </div>
              <div id="sn-mirror-msg-${st}" class="muted" style="display:none;font-size:.84rem;padding:.3rem 0"></div>
              <div id="sn-fields-${st}">
                <div class="sn-period-row">
                  <label style="margin:0;font-size:.78rem">작성 시작일
                    <input type="date" id="sn-s${st}-start" value="${esc(stVal)}">
                  </label>
                  <label style="margin:0;font-size:.78rem">작성 종료일
                    <input type="date" id="sn-s${st}-end" value="${esc(enVal)}">
                  </label>
                  <label style="margin:0;font-size:.78rem">표시 작성기간 (직접 수정 가능)
                    <input type="text" id="sn-s${st}-period" value="${esc(pTxt)}" placeholder="예) 26.01.05~26.06.21">
                  </label>
                </div>
                <div class="sn-prop-row">
                  <label style="display:flex;flex-direction:row;align-items:center;gap:.35rem;margin:0;font-size:.84rem;cursor:pointer">
                    <input type="checkbox" id="sn-s${st}-essay" ${essVal ? 'checked' : ''} style="width:18px;height:18px"> 수기 제출 완료
                  </label>
                  <label style="display:flex;flex-direction:row;align-items:center;gap:.4rem;margin:0;font-size:.82rem">
                    건의일:
                    <input type="date" id="sn-s${st}-prop" value="${esc(propVal)}" style="padding:.32em .45em">
                  </label>
                  <button type="button" class="btn small ghost" data-sn-today="${st}">오늘날짜</button>
                  <button type="button" class="btn small ghost" data-sn-clr="${st}">비우기</button>
                </div>
              </div>
            </div>`;
        }).join('')}

        <label>비고 (선택) <input id="sn-memo" value="${esc(it.memo)}" placeholder="예) 48주 일괄 제출로 수기 1편과 함께 2일분 건의"></label>
        <div class="modal-actions">
          <button type="button" class="btn ghost" id="sn-c">취소</button>
          <button type="submit" class="btn primary">저장하기</button>
        </div>
      </form>`, 'wide');

    const updateBundleUi = () => {
      const bm = $('#sn-bundle', w).value;
      const setCardState = (st, title, mirrorMsg) => {
        const card = $(`#sn-card-${st}`, w);
        const fields = $(`#sn-fields-${st}`, w);
        const msgEl = $(`#sn-mirror-msg-${st}`, w);
        $(`#sn-title-${st}`, w).textContent = title;
        card.classList.remove('bundled', 'mirrored');
        if (mirrorMsg) {
          card.classList.add('mirrored');
          fields.style.display = 'none';
          msgEl.style.display = 'block';
          msgEl.textContent = mirrorMsg;
        } else {
          if ((st === 1 && (bm === '1_2' || bm === '1_2_3')) || (st === 2 && bm === '2_3')) {
            card.classList.add('bundled');
          }
          fields.style.display = 'block';
          msgEl.style.display = 'none';
        }
      };

      if (bm === '1_2') {
        setCardState(1, '⚡ 1·2차 통합 제출 (48주 · 수기 1편 → 2일 건의)', '');
        setCardState(2, '2차 (1·2차 48주 합산에 포함됨)', '↳ 위 [1·2차 48주 통합 제출]의 작성기간·수기·건의일이 2차에도 자동 함께 반영됩니다.');
        setCardState(3, '3차 (72주 누적 · 추후 개별 추가 가능)', '');
      } else if (bm === '2_3') {
        setCardState(1, '1차 (24주 개별)', '');
        setCardState(2, '⚡ 2·3차 통합 제출 (48주 · 수기 1편 → 2일 건의)', '');
        setCardState(3, '3차 (2·3차 48주 합산에 포함됨)', '↳ 위 [2·3차 48주 통합 제출]의 작성기간·수기·건의일이 3차에도 자동 함께 반영됩니다.');
      } else if (bm === '1_2_3') {
        setCardState(1, '⚡ 1~3차 전체 통합 제출 (72주 · 수기 1편 → 3일 건의)', '');
        setCardState(2, '2차 (1~3차 72주 합산에 포함됨)', '↳ 위 [1~3차 통합 제출]에 자동 포함됩니다.');
        setCardState(3, '3차 (1~3차 72주 합산에 포함됨)', '↳ 위 [1~3차 통합 제출]에 자동 포함됩니다.');
      } else {
        setCardState(1, '1차 (24주)', '');
        setCardState(2, '2차 (48주 누적)', '');
        setCardState(3, '3차 (72주 누적)', '');
      }
    };

    $('#sn-bundle', w).onchange = updateBundleUi;
    updateBundleUi();

    [1, 2, 3].forEach(st => {
      const sIn = $(`#sn-s${st}-start`, w);
      const eIn = $(`#sn-s${st}-end`, w);
      const pIn = $(`#sn-s${st}-period`, w);
      const wkBadge = $(`#sn-wk-${st}`, w);
      const syncPeriodFromDates = () => {
        const sv = sIn.value, ev = eIn.value;
        if (sv && ev) pIn.value = `${fmtYYMMDD(sv)}~${fmtYYMMDD(ev)}`;
        else if (sv) pIn.value = `${fmtYYMMDD(sv)}~`;
        else if (ev) pIn.value = `~${fmtYYMMDD(ev)}`;
        wkBadge.textContent = calcWeeksHint(sv, ev) || '기간 입력';
      };
      sIn.onchange = syncPeriodFromDates;
      eIn.onchange = syncPeriodFromDates;
    });

    $$('[data-sn-today]', w).forEach(b => b.onclick = () => {
      $(`#sn-s${b.dataset.snToday}-prop`, w).value = todayStr();
    });
    $$('[data-sn-clr]', w).forEach(b => b.onclick = () => {
      const st = b.dataset.snClr;
      $(`#sn-s${st}-start`, w).value = '';
      $(`#sn-s${st}-end`, w).value = '';
      $(`#sn-s${st}-period`, w).value = '';
      $(`#sn-s${st}-essay`, w).checked = false;
      $(`#sn-s${st}-prop`, w).value = '';
      $(`#sn-wk-${st}`, w).textContent = '기간 입력';
    });

    const unitSel = $('#sn-unit-sel', w);
    const unitCustom = $('#sn-unit-custom', w);
    const compSel = $('#sn-company-sel', w);
    const compCustom = $('#sn-company-custom', w);

    const getUnitVal = () => (unitSel.value === '__custom__' ? unitCustom.value.trim() : unitSel.value.trim());
    const getCompanyVal = () => (compSel.value === '__custom__' ? compCustom.value.trim() : compSel.value.trim());

    const rebuildCompanyOptions = (selectedComp = '') => {
      const curUnit = getUnitVal();
      const sameUnit = [...new Set(existingList.filter(x => (!curUnit || x.unit === curUnit) && x.company).map(x => x.company))]
        .sort((a, b) => a.localeCompare(b, 'ko'));
      const otherUnits = [...new Set([
        ...existingList.filter(x => x.company && !sameUnit.includes(x.company)).map(x => x.company),
        ...(people || []).filter(p => p.company && !sameUnit.includes(p.company)).map(p => p.company),
      ])].sort((a, b) => a.localeCompare(b, 'ko'));
      const allKnown = [...sameUnit, ...otherUnits];

      const opts = ['<option value="">중대 선택 (없으면 직접입력)</option>'];
      if (sameUnit.length) {
        opts.push(`<optgroup label="${esc(curUnit || '해당 대대')} 기존 중대">${sameUnit.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</optgroup>`);
      }
      if (otherUnits.length) {
        opts.push(`<optgroup label="다른 대대 기록 중대">${otherUnits.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</optgroup>`);
      }
      opts.push('<option value="__custom__">➕ 직접 입력 (새 중대)...</option>');
      compSel.innerHTML = opts.join('');

      if (selectedComp && allKnown.includes(selectedComp)) {
        compSel.value = selectedComp;
        compCustom.value = '';
        compCustom.style.display = 'none';
      } else if (selectedComp) {
        compSel.value = '__custom__';
        compCustom.value = selectedComp;
        compCustom.style.display = 'block';
      } else if (allKnown.length === 0) {
        // 아직 기록된 중대가 전혀 없으면 바로 직접 입력칸 표시
        compSel.value = '__custom__';
        compCustom.value = '';
        compCustom.style.display = 'block';
      } else {
        compSel.value = '';
        compCustom.value = '';
        compCustom.style.display = 'none';
      }
    };

    const setUnitVal = (uVal, compPrefill = null) => {
      const v = String(uVal || '').trim();
      if (!v) {
        unitSel.value = '';
        unitCustom.value = '';
        unitCustom.style.display = 'none';
      } else if (unitOptions.includes(v)) {
        unitSel.value = v;
        unitCustom.value = '';
        unitCustom.style.display = 'none';
      } else {
        unitSel.value = '__custom__';
        unitCustom.value = v;
        unitCustom.style.display = 'block';
      }
      rebuildCompanyOptions(compPrefill !== null ? compPrefill : getCompanyVal());
    };

    unitSel.onchange = () => {
      if (unitSel.value === '__custom__') {
        unitCustom.style.display = 'block';
        unitCustom.focus();
      } else {
        unitCustom.style.display = 'none';
      }
      rebuildCompanyOptions(getCompanyVal());
    };
    unitCustom.oninput = () => rebuildCompanyOptions(getCompanyVal());

    compSel.onchange = () => {
      if (compSel.value === '__custom__') {
        compCustom.style.display = 'block';
        compCustom.focus();
      } else {
        compCustom.style.display = 'none';
      }
    };

    setUnitVal(it.unit, it.company);

    $('#sn-pick-member', w).onchange = e => {
      const pid = e.target.value;
      if (!pid) return;
      const p = sortedPeople.find(x => String(x.id) === String(pid));
      if (!p) return;
      $('#sn-name', w).value = p.name;
      setUnitVal(p.unit, p.company || '');
      $('#sn-attend', w).value = 'auto';
    };

    $('#sn-c', w).onclick = () => Modal.close(w);
    $('#sn-form', w).onsubmit = async e => {
      e.preventDefault();
      const name = $('#sn-name', w).value.replace(/\s/g, '');
      const unit = getUnitVal();
      const company = getCompanyVal();
      if (!name) return Modal.alert('이름을 입력해 주세요.');
      if (!unit) return Modal.alert('대대를 선택하거나 직접 입력해 주세요.');
      const payload = {
        ...it,
        id: it.id,
        memberId: $('#sn-pick-member', w).value || '',
        name,
        unit,
        company,
        churchAttend: $('#sn-attend', w).value,
        bundleMode: $('#sn-bundle', w).value,
        s1Start: $('#sn-s1-start', w).value,
        s1End: $('#sn-s1-end', w).value,
        s1Period: $('#sn-s1-period', w).value.trim(),
        s1Essay: $('#sn-s1-essay', w).checked,
        s1Proposed: $('#sn-s1-prop', w).value,
        s2Start: $('#sn-s2-start', w).value,
        s2End: $('#sn-s2-end', w).value,
        s2Period: $('#sn-s2-period', w).value.trim(),
        s2Essay: $('#sn-s2-essay', w).checked,
        s2Proposed: $('#sn-s2-prop', w).value,
        s3Start: $('#sn-s3-start', w).value,
        s3End: $('#sn-s3-end', w).value,
        s3Period: $('#sn-s3-period', w).value.trim(),
        s3Essay: $('#sn-s3-essay', w).checked,
        s3Proposed: $('#sn-s3-prop', w).value,
        memo: $('#sn-memo', w).value.trim(),
      };
      await Store.upsertSonagi(payload);
      Modal.close(w);
      this.render();
    };
  },

  exportSonagiExcel(list) {
    if (typeof XLSX === 'undefined') return Modal.alert('엑셀 도구를 불러오지 못했습니다.');
    const aoa = [
      ['연번', '이름', '대대', '중대', '제출형태', '1차 작성기간', '1차 건의', '2차 작성기간', '2차 건의', '3차 작성기간', '3차 건의', '교회출석여부', '수기제출', '비고'],
    ];
    const tmpDiv = document.createElement('div');
    (list || []).forEach((r, idx) => {
      tmpDiv.innerHTML = this.sonagiEssayLabel(r);
      const essayTxt = tmpDiv.textContent.trim();
      const churchTxt = r.isChurchAttending
        ? (r.matchedMember ? `출석(${r.matchedMember.total}회)` : '출석(수동)')
        : '미출석';
      const propFmt = (has, pDate) => (!has ? '' : (pDate ? fmtYYMMDD(pDate) : '미건의'));
      aoa.push([
        idx + 1,
        r.name,
        r.unit,
        r.company,
        this.sonagiBundleLabel(r.bundleMode),
        r.eff.has1 ? (r.eff.s1Period || '-') : '',
        propFmt(r.eff.has1, r.eff.s1Proposed),
        r.eff.has2 ? (r.eff.s2Period || '-') : '',
        propFmt(r.eff.has2, r.eff.s2Proposed),
        r.eff.has3 ? (r.eff.s3Period || '-') : '',
        propFmt(r.eff.has3, r.eff.s3Proposed),
        churchTxt,
        essayTxt,
        r.memo || '',
      ]);
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '소나기현황');
    XLSX.writeFile(wb, `천군교회_소나기현황_${todayStr()}.xlsx`);
  },

  normalizeUnitAndCompany(rawUnit, rawCompany = '') {
    let unit = String(rawUnit || '').trim();
    let company = String(rawCompany || '').trim() || null;
    if (unit === '8단본부') unit = '단본부';
    if (unit === '8단통신') unit = '단통신';
    if (unit === '608수송대대' && company) {
      const map608 = { '본부중대': '608본부', '중형중대': '608중형', '버스중대': '608버스', '대형중대': '608대형' };
      if (map608[company]) { unit = map608[company]; company = null; }
    }
    if (unit === '18보급대대') company = null;
    const unitObj = CONFIG.units.find(x => x.name === unit);
    return { unit, company: unitObj && unitObj.companies ? company : null, unitObj };
  },

  extractSeqDateCols(H) {
    const firstSeqCol = H.findIndex(h => /^1\s*회$/.test(h));
    if (firstSeqCol < 0) return [];
    const cols = [];
    for (let i = firstSeqCol; i < H.length; i++) {
      const m = String(H[i] || '').trim().match(/^(\d+)\s*회$/);
      if (m) cols.push({ idx: i, seq: +m[1] });
    }
    return cols.sort((a, b) => a.seq - b.seq);
  },

  parseSeqDateRow(row, seqCols) {
    const dates = [];
    for (const c of seqCols) {
      const v = row[c.idx];
      if (v === '' || v === null || v === undefined) continue;
      const s = String(v).trim();
      if (!s || s === '-') continue;
      if (/^0{2,4}[.\-\/]0{1,2}[.\-\/]0{1,2}$/.test(s)) {
        dates.push(UNKNOWN_DATE);
      } else {
        const d = normalizeDate(v);
        if (d) dates.push(d);
      }
    }
    return dates;
  },

  /* ===================== 엑셀 일괄 등록 (1~5차 기준일·건의일 지원) ===================== */
  async tab_import(body) {
    body.innerHTML = `
      <div class="card"><h3>📥 엑셀로 형제 명단 및 기존 마일리지(1~5차) 한 번에 등록</h3>
        <ol class="steps">
          <li>아래 <b>[📄 엑셀 양식 내려받기]</b>를 눌러 ‘명단’ 시트에 작성합니다.</li>
          <li><b>24회(1차) ~ 120회(5차)</b>의 <b>기준일</b>(예배 기준일)과 <b>건의일</b>(부대 건의일)을 <code>26.02.01</code> 또는 <code>26-2-1</code> 형식으로 입력하면 그대로 등록됩니다.</li>
          <li>이미 등록된 형제도 엑셀에 마일리지 기준일/건의일을 적어 다시 올리면 자동으로 업데이트됩니다.</li>
        </ol>
        <div class="row" style="margin-bottom:.8rem">
          <a class="btn ghost" href="templates/명단_일괄등록_양식.xlsx" download>📄 엑셀 양식 내려받기 (24~120회 기준일·건의일 포함)</a>
          <label class="file-btn btn primary">📂 명단 엑셀 파일 선택<input type="file" id="xf" accept=".xlsx,.xls,.csv" hidden></label>
        </div>
        <div style="padding:.8rem 1rem;background:#ecfdf5;border:1.5px solid #6ee7b7;border-radius:10px">
          <div style="font-weight:700;color:#065f46;margin-bottom:.3rem">📅 지난 1년간 예배 출석이력(타임라인) 엑셀 일괄 등록</div>
          <p class="muted" style="margin:0 0 .5rem;font-size:.82rem;color:#047857">
            사진 판독 결과로 생성된 <code>출석이력_정리_25.10-26.11.xlsx</code> 또는 <code>천군교회_전체인원_출석기록_및_마일리지현황_v3.xlsx</code> 파일을 선택하면, 인원별로 1회부터 최종 누적까지의 출석 날짜(00.00.00 포함)를 데이터베이스에 일괄 저장합니다.
          </p>
          <label class="file-btn btn primary" style="background:#059669">
            📂 출석이력 엑셀 선택 및 일괄 저장<input type="file" id="xf-timeline" accept=".xlsx,.xls" hidden>
          </label>
        </div>
      </div><div id="xprev"></div>`;
    $('#xf-timeline').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      if (typeof XLSX === 'undefined') return Modal.alert('엑셀 읽기 도구를 불러오지 못했어요.');
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
        const sheetName =
          wb.SheetNames.find(n => n.includes('앱반영') || n.includes('앱등록')) ||
          wb.SheetNames.find(n => n.includes('출석이력')) ||
          wb.SheetNames.find(n => n.includes('전체인원 출석기록')) ||
          wb.SheetNames.find(n => n.includes('전체출석타임라인') || n.includes('인원별 출석일표') || n.includes('타임라인')) ||
          wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        let hi = aoa.findIndex(r => r.some(c => /소속|부대/.test(String(c))) && r.some(c => /이름|성명/.test(String(c))));
        if (hi < 0) hi = aoa.findIndex(r => r.some(c => /이름|성명/.test(String(c))));
        if (hi < 0) return Modal.alert('‘이름/성명’ 열을 찾지 못했어요.');
        const H = aoa[hi].map(c => String(c).trim());
        const H2 = (aoa[hi + 1] || []).map(c => String(c).trim());
        const uCol = H.findIndex(c => c.includes('소속') || c.includes('부대'));
        const cCol = H.findIndex(c => c.includes('중대'));
        const nCol = H.findIndex(c => c.includes('이름') || c.includes('성명'));
        const dCol = H.findIndex(c => c.includes('전역'));
        const lCol = H.findIndex(c => c.includes('출석일자') || c.includes('목록'));
        const seqCols = this.extractSeqDateCols(H);
        if (uCol < 0 || nCol < 0 || (lCol < 0 && !seqCols.length)) {
          return Modal.alert('필수 열(소속, 이름/성명, 출석일자 목록 또는 1회~회차 열)을 찾지 못했어요.');
        }

        const hasSubHeader = !String(H2[nCol] || '').trim() && H2.some(c => c.includes('기준일') || c.includes('건의일'));
        const dataStart = hasSubHeader ? hi + 2 : hi + 1;
        const batch = [];
        aoa.slice(dataStart).forEach(r => {
          const name = String(r[nCol] || '').replace(/\s/g, '');
          if (!name) return;
          const { unit } = this.normalizeUnitAndCompany(r[uCol], cCol >= 0 ? r[cCol] : '');
          const dischargeDate = dCol >= 0 ? normalizeDate(r[dCol]) : '';
          const pastDates = lCol >= 0
            ? Store.parseDateList(String(r[lCol] || '').trim())
            : this.parseSeqDateRow(r, seqCols);
          batch.push({ unit, name, dischargeDate, pastDates });
        });

        if (!await Modal.confirm(`엑셀(${esc(sheetName)})에서 <b>${batch.length}명</b>의 출석이력 날짜 목록을 확인했습니다.<br>전체 형제의 과거 예배 출석이력으로 저장할까요?`, '출석이력 일괄 저장')) return;
        const res = await Store.applyPastDatesBatch(batch);
        await Modal.alert(`성공적으로 저장되었습니다!<br>· 업데이트 완료: <b>${res.updated}명</b><br>· 일치 인원 없음(건너뜀): ${res.missed}명`);
        this.open('mileage');
      } catch (err) {
        Modal.alert('출석이력 처리 중 오류: ' + esc(err.message));
      }
    };

    $('#xf').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      if (typeof XLSX === 'undefined') return Modal.alert('엑셀 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
        const ws = wb.Sheets['명단'] || wb.Sheets['전체인원 출석기록'] || wb.Sheets['전체인원_마일리지및출석현황'] || wb.Sheets[wb.SheetNames[0]];
        this.previewImport(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }));
      } catch (err) { Modal.alert('파일을 읽지 못했어요: ' + esc(err.message)); }
    };
  },

  async previewImport(aoa) {
    let hi = aoa.findIndex(r => r.some(c => /소속|부대/.test(String(c))) && r.some(c => /이름|성명/.test(String(c))));
    if (hi < 0) hi = aoa.findIndex(r => r.some(c => /이름|성명/.test(String(c))));
    if (hi < 0) return Modal.alert('‘이름’ 열을 찾지 못했어요. 양식을 사용해 주세요.');
    const H1 = aoa[hi].map(c => String(c).trim());
    const H2 = (aoa[hi + 1] || []).map(c => String(c).trim());
    const col = kw => H1.findIndex(h => h.includes(kw));
    const C = {
      unit: col('소속') >= 0 ? col('소속') : col('부대'),
      company: col('중대'),
      name: col('이름') >= 0 ? col('이름') : col('성명'),
      dc: col('전역'),
      bc: col('누적') >= 0 ? col('누적') : col('출석횟수'),
      bg: col('마일리지'),
      bl: col('마지막') >= 0 ? col('마지막') : col('최근'),
    };
    const seqCols = this.extractSeqDateCols(H1);
    const H1Mil = H1.slice(0, seqCols.length ? seqCols[0].idx : H1.length);

    // 2행 헤더(24회/48회/72회/96회/120회 아래 기준일/건의일) 여부 판별
    const hasSubHeader = !String(H2[C.name] || '').trim() && H2.some(c => c.includes('기준일') || c.includes('건의일'));
    const dataStartIdx = hasSubHeader ? hi + 2 : hi + 1;

    // 1~5차(24, 48, 72, 96, 120회) 기준일/건의일 열 위치 파악
    const stageCols = {};
    [1, 2, 3, 4, 5].forEach(st => {
      const target = st * 24;
      let baseCol = -1, propCol = -1;
      if (hasSubHeader) {
        const topIdx = H1Mil.findIndex(h => h.includes(String(target)) || h.includes(`${st}차`));
        if (topIdx >= 0) {
          baseCol = topIdx;
          propCol = topIdx + 1;
        }
      } else {
        baseCol = H1Mil.findIndex(h => (h.includes(String(target)) || h.includes(`${st}차`)) && h.includes('기준'));
        propCol = H1Mil.findIndex(h => (h.includes(String(target)) || h.includes(`${st}차`)) && h.includes('건의'));
      }
      stageCols[st] = { baseCol, propCol };
    });

    const existing = await Store.membersWithStats();
    const existingKeys = new Set(existing.map(m => `${m.unit}|${m.company || ''}|${m.name}|${m.dischargeDate}`));
    const seenInFile = new Set();
    const rows = [];

    aoa.slice(dataStartIdx).forEach((r, i) => {
      const get = k => (C[k] >= 0 ? r[C[k]] : '');
      const name = String(get('name')).replace(/\s/g, '');
      if (!name) return;
      const { unit, company, unitObj: u } = this.normalizeUnitAndCompany(get('unit'), get('company'));

      const mileageSlots = [1, 2, 3, 4, 5].map(st => {
        const { baseCol, propCol } = stageCols[st];
        const bDate = baseCol >= 0 ? normalizeDate(r[baseCol]) : '';
        const pDate = propCol >= 0 ? normalizeDate(r[propCol]) : '';
        return { stage: st, count: st * 24, baseDate: bDate, proposedDate: pDate };
      });
      const slotBlocks = mileageSlots.filter(sl => sl.baseDate || sl.proposedDate).length;
      const pastDates = seqCols.length ? this.parseSeqDateRow(r, seqCols) : undefined;

      const rec = {
        line: dataStartIdx + i + 1,
        name,
        unit,
        company,
        dischargeDate: normalizeDate(get('dc')),
        baseCount: parseInt(get('bc')) || (pastDates ? pastDates.length : 0),
        baseGrantedBlocks: Math.max(parseInt(get('bg')) || 0, slotBlocks),
        baseLastDate: normalizeDate(get('bl')) || null,
        mileageSlots,
        ...(pastDates ? { pastDates } : {}),
      };
      const key = `${rec.unit}|${rec.company || ''}|${rec.name}|${rec.dischargeDate}`;
      let err = '';
      if (!u) err = '소속부대 이름이 올바르지 않음';
      else if (u.companies && !u.companies.includes(company)) err = `중대를 선택해야 함 (${u.companies.join('/')})`;
      else if (!rec.dischargeDate) err = '전역일 형식 오류';
      else if (rec.dischargeDate < todayStr()) err = '이미 전역함';
      else if (seenInFile.has(key)) err = '엑셀 파일 내 중복 행';
      if (!err) seenInFile.add(key);
      rec.isUpdate = !err && existingKeys.has(key);
      rec.err = err;
      rows.push(rec);
    });

    const ok = rows.filter(r => !r.err);
    const newCnt = ok.filter(r => !r.isUpdate).length;
    const updCnt = ok.filter(r => r.isUpdate).length;

    $('#xprev').innerHTML = `
      <h3>미리보기 · 반영 가능 ${ok.length}명 (신규 ${newCnt}명 / 기존 업데이트 ${updCnt}명) · 제외 ${rows.length - ok.length}명</h3>
      <button class="btn primary" id="xgo" ${ok.length ? '' : 'disabled'}>✔ ${ok.length}명 일괄 반영하기</button>
      <div class="tbl-wrap" style="margin-top:.8rem">
        <table class="mil-tbl">
          <thead>
            <tr>
              <th rowspan="2" class="mil-base-th">행</th>
              <th rowspan="2" class="mil-base-th">소속</th>
              <th rowspan="2" class="mil-base-th">이름</th>
              <th rowspan="2" class="mil-base-th">전역일</th>
              <th rowspan="2" class="mil-base-th">기존출석</th>
              <th colspan="2" class="mil-stage-th">24회</th>
              <th colspan="2" class="mil-stage-th">48회</th>
              <th colspan="2" class="mil-stage-th">72회</th>
              <th colspan="2" class="mil-stage-th">96회</th>
              <th colspan="2" class="mil-stage-th">120회</th>
              <th rowspan="2" class="mil-base-th">상태</th>
            </tr>
            <tr>
              <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
              <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
              <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
              <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
              <th class="mil-sub-th">기준일</th><th class="mil-sub-th">건의일</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr class="${r.err ? 'bad' : ''}">
                <td>${r.line}</td>
                <td>${esc(r.unit)} ${esc(r.company || '')}</td>
                <td><b>${esc(r.name)}</b></td>
                <td>${fmtYYMMDD(r.dischargeDate)}</td>
                <td>${r.baseCount}</td>
                ${r.mileageSlots.map(sl => `
                  <td class="mil-date-cell">${fmtYYMMDD(sl.baseDate)}</td>
                  <td class="mil-date-cell">${fmtYYMMDD(sl.proposedDate)}</td>
                `).join('')}
                <td>${r.err ? `<span class="red">${esc(r.err)}</span>` : (r.isUpdate ? '🔄 기존 인원 업데이트' : '✅ 신규 등록')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>`;

    $('#xgo').onclick = async () => {
      await Store.addMembersBatch(ok);
      const withTimeline = ok.filter(r => Array.isArray(r.pastDates) && r.pastDates.length);
      if (withTimeline.length) await Store.applyPastDatesBatch(withTimeline);
      await Modal.alert(`총 ${ok.length}명(신규 ${newCnt}명, 업데이트 ${updCnt}명)의 명단 및 마일리지 기록을 반영했습니다.`);
      this.open('mileage');
    };
  },

  /* ===================== 전체인원 출석기록 엑셀 전송 / 다운로드 ===================== */
  async tab_export(body) {
    const people = await Store.allPeopleFull();
    const activePeople = people.filter(p => !p.discharged);
    const dischargedPeople = people.filter(p => p.discharged);
    const withTimeline = people.filter(p => (p.pastDates && p.pastDates.length) || p.atts.length);
    const earnedMileage = people.filter(p => Math.floor(p.total / CONFIG.mileageUnit) > 0);

    body.innerHTML = `
      <div class="card" style="border:2px solid #2563eb;background:#f0f7ff;margin-bottom:1.2rem">
        <div style="display:flex;align-items:center;gap:.6rem;margin-bottom:.5rem">
          <span style="font-size:1.8rem">📤</span>
          <div>
            <h3 style="margin:0;color:#1e3a8a">전체 인원 출석기록 · 마일리지 통합 엑셀 전송</h3>
            <div class="muted" style="font-size:.85rem;margin-top:.2rem">
              1회차부터 최종 누적까지의 <b>모든 출석일자(타임라인)</b>, <b>마일리지 1~5차 기준일·건의일</b>, <b>24회 회기별 10x3 날짜표</b>를 한 번에 엑셀로 내려받거나 메일로 전송합니다.
            </div>
          </div>
        </div>

        <div class="row" style="margin:.8rem 0;gap:.6rem;flex-wrap:wrap">
          <button class="btn primary" id="btn-export-mail" style="font-weight:700;font-size:.95rem;padding:.6rem 1.2rem;background:#1e3a8a">
            📧 1) 전체 출석기록 엑셀 메일 보내기 (스마트폰/Gmail 연동)
          </button>
          <button class="btn primary" id="btn-export-dl" style="font-weight:700;font-size:.95rem;padding:.6rem 1.2rem;background:#16a34a">
            📊 2) 전체 출석기록 엑셀(.xlsx) 파일 즉시 다운로드
          </button>
        </div>

        <p class="hint" style="margin:0;color:#1e293b">
          ※ <b>스마트폰(안드로이드)</b>에서는 <b>‘📧 1) 전체 출석기록 엑셀 메일 보내기’</b>를 누르면 메일 앱(Gmail)에 통합 엑셀 파일이 첨부되어 즉시 전송 화면이 열립니다.<br>
          ※ <b>PC / 데스크탑</b>에서는 엑셀 다운로드와 동시에 Gmail 작성 창이 열립니다.
        </p>
      </div>

      <div class="card" style="margin-bottom:1.2rem">
        <h3 style="margin-top:0;color:#0f172a">📊 포함되는 시트 구성 및 현황 요약</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:.8rem;margin-top:.6rem">
          <div style="background:#fff;border:1.5px solid #cbd5e1;border-radius:8px;padding:.8rem">
            <div style="font-weight:700;color:#1e3a8a">1. 전체인원_마일리지및출석현황</div>
            <div style="font-size:.82rem;color:#475569;margin-top:.3rem">
              현역 ${activePeople.length}명 + 전역자 ${dischargedPeople.length}명<br>
              · 24~120회 기준일/건의일<br>
              · 최근 출석일 및 최초 1회 출석일
            </div>
          </div>
          <div style="background:#fff;border:1.5px solid #cbd5e1;border-radius:8px;padding:.8rem">
            <div style="font-weight:700;color:#2563eb">2. 인원별_전체출석타임라인</div>
            <div style="font-size:.82rem;color:#475569;margin-top:.3rem">
              기록 보유 ${withTimeline.length}명<br>
              · 1회부터 최대 누적회차까지의 모든 날짜 가로 나열<br>
              · 24회 배수 달성일 하이라이트
            </div>
          </div>
          <div style="background:#fff;border:1.5px solid #cbd5e1;border-radius:8px;padding:.8rem">
            <div style="font-weight:700;color:#166534">3. 24회단위_회기별출석표 (10x3)</div>
            <div style="font-size:.82rem;color:#475569;margin-top:.3rem">
              24회 달성자 ${earnedMileage.length}명 대상<br>
              · 포상 건의용 회기별 24회 출석일<br>
              · 10개씩 3줄 (10/10/4) 월-일 표
            </div>
          </div>
          <div style="background:#fff;border:1.5px solid #cbd5e1;border-radius:8px;padding:.8rem">
            <div style="font-weight:700;color:#b45309">4. 시스템_사진인증_출석기록</div>
            <div style="font-size:.82rem;color:#475569;margin-top:.3rem">
              앱 내 사진촬영/수동 출석 로그 전체<br>
              · 날짜, 요일, 시간, 소속, 이름<br>
              · 인증 구분 및 사진 파일명
            </div>
          </div>
        </div>
      </div>
    `;

    // 모바일 브라우저의 사용자 제스처(User Activation) 보존을 위해 화면 진입 시 엑셀 파일을 미리 생성
    let cachedFile = null;
    const preloadPromise = this.buildFullAttendanceExcelFile().then(f => {
      cachedFile = f;
      return f;
    }).catch(() => null);

    const getFileAsync = async () => {
      if (cachedFile) return cachedFile;
      await preloadPromise;
      if (cachedFile) return cachedFile;
      cachedFile = await this.buildFullAttendanceExcelFile();
      return cachedFile;
    };

    const sendWithFile = (f) => {
      if (!f) return Modal.alert('엑셀 파일을 생성하지 못했습니다.');
      const title = `[${CONFIG.churchName}] 전체 인원 출석기록 및 마일리지 종합 현황 (${todayStr()})`;
      const text = `[${CONFIG.churchName} 전체 인원 출석기록 및 마일리지 종합 현황]
기준일: ${todayStr()}
대상: 전체 등록 인원 ${people.length}명 (현역 ${activePeople.length}명, 전역 ${dischargedPeople.length}명)

첨부파일 안내:
1) 전체인원_마일리지및출석현황 시트 (1~5차 기준일·건의일)
2) 인원별_전체출석타임라인 시트 (1회~최종 누적 출석일 전체)
3) 24회단위_회기별출석표(10x3) 시트 (마일리지 건의용 회기별 24회 출석일자)
4) 시스템_사진인증_출석기록 시트 (시스템 상세 출석 로그)`;
      shareReport(title, text, [f], [f]);
    };

    $('#btn-export-dl', body).onclick = () => {
      if (cachedFile) return downloadBlob(cachedFile, cachedFile.name);
      getFileAsync().then(f => {
        if (!f) return Modal.alert('엑셀 파일을 생성하지 못했습니다.');
        downloadBlob(f, f.name);
      });
    };

    $('#btn-export-mail', body).onclick = () => {
      if (cachedFile) return sendWithFile(cachedFile);
      getFileAsync().then(sendWithFile);
    };

    await preloadPromise;
  },

  /** 전체 인원 출석기록 + 마일리지 통합 엑셀 파일 생성 */
  async buildFullAttendanceExcelFile() {
    if (typeof XLSX === 'undefined') return null;
    const people = await Store.allPeopleFull();
    const wb = XLSX.utils.book_new();

    // 1. 전체인원_마일리지및출석현황 시트 (2행 헤더)
    const aoa1 = [
      ['상태', '소속부대', '이름', '전역일', '누적출석', '24회(1차)', '', '48회(2차)', '', '72회(3차)', '', '96회(4차)', '', '120회(5차)', '', '최근출석일', '최초출석(1회)'],
      ['', '', '', '', '', '기준일', '건의일', '기준일', '건의일', '기준일', '건의일', '기준일', '건의일', '기준일', '건의일', '', ''],
    ];
    people.forEach(p => {
      const slots = Store.getMemberSlots(p, p.grants);
      const tl = Store.timeline(p);
      const row = [
        p.discharged ? '전역' : '현역',
        unitLabel(p),
        p.name,
        fmtYYMMDD(p.dischargeDate),
        p.total,
      ];
      slots.forEach(sl => {
        row.push(fmtYYMMDD(sl.baseDate), fmtYYMMDD(sl.proposedDate));
      });
      row.push(tl.length ? fmtYYMMDD(tl[tl.length - 1].date) : fmtYYMMDD(p.last || ''));
      row.push(tl.length ? fmtYYMMDD(tl[0].date) : '');
      aoa1.push(row);
    });
    const ws1 = XLSX.utils.aoa_to_sheet(aoa1);
    ws1['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
      { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } },
      { s: { r: 0, c: 4 }, e: { r: 1, c: 4 } },
      { s: { r: 0, c: 5 }, e: { r: 0, c: 6 } },
      { s: { r: 0, c: 7 }, e: { r: 0, c: 8 } },
      { s: { r: 0, c: 9 }, e: { r: 0, c: 10 } },
      { s: { r: 0, c: 11 }, e: { r: 0, c: 12 } },
      { s: { r: 0, c: 13 }, e: { r: 0, c: 14 } },
      { s: { r: 0, c: 15 }, e: { r: 1, c: 15 } },
      { s: { r: 0, c: 16 }, e: { r: 1, c: 16 } },
    ];
    XLSX.utils.book_append_sheet(wb, ws1, '전체인원_마일리지및출석현황');

    // 2. 인원별_전체출석타임라인 (1회부터 최대 회차까지)
    let maxCnt = 1;
    people.forEach(p => {
      const tl = Store.timeline(p);
      if (tl.length > maxCnt) maxCnt = tl.length;
    });
    const head2 = ['상태', '소속부대', '이름', '전역일', '누적출석'];
    for (let i = 1; i <= maxCnt; i++) head2.push(`${i}회`);
    const aoa2 = [head2];
    people.forEach(p => {
      const tl = Store.timeline(p);
      const row = [
        p.discharged ? '전역' : '현역',
        unitLabel(p),
        p.name,
        fmtYYMMDD(p.dischargeDate),
        p.total,
      ];
      for (let i = 0; i < maxCnt; i++) {
        row.push(tl[i] ? fmtYYMMDD(tl[i].date) : '');
      }
      aoa2.push(row);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa2), '인원별_전체출석타임라인');

    // 3. 24회단위_회기별출석표 (10개씩 3줄)
    const U = CONFIG.mileageUnit;
    const aoa3 = [
      ['소속부대', '이름', '전역일', '누적출석', '해당회차', '구간', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']
    ];
    people.forEach(p => {
      const earned = Math.floor(p.total / U);
      if (earned <= 0) return;
      const tl = Store.timeline(p);
      for (let s = 1; s <= earned && s <= 5; s++) {
        const st = (s - 1) * U + 1;
        const en = s * U;
        const slice = tl.slice(st - 1, en);
        const rows = Report.dateGridRows(slice, 10);
        rows.forEach((rowDates, ri) => {
          const f = st + ri * 10;
          const to = f + rowDates.length - 1;
          const pad = Array.from({ length: 10 - rowDates.length }).map(() => '');
          aoa3.push([
            ri === 0 ? unitLabel(p) : '',
            ri === 0 ? p.name : '',
            ri === 0 ? fmtYYMMDD(p.dischargeDate) : '',
            ri === 0 ? p.total : '',
            ri === 0 ? `${s}차 (${s*U}회)` : '',
            `${f}~${to}회`,
            ...rowDates,
            ...pad,
          ]);
        });
      }
    });
    if (aoa3.length > 1) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa3), '24회단위_회기별출석표(10x3)');
    }

    // 4. 시스템_사진인증_출석기록
    const att = people.flatMap(p => p.atts.map(a => ({
      날짜: a.date, 요일: weekdayOf(a.date), 시간: a.time, 소속: unitLabel(p), 이름: p.name,
      구분: a.manual ? '수동' : '사진', 사유: a.reason || '', 사진파일명: a.hasPhoto ? (a.fileName + '.jpg') : '',
    }))).sort((a, b) => (a.날짜 + a.시간).localeCompare(b.날짜 + b.시간));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(att.length ? att : [{ 안내: '시스템 출석 기록이 없습니다.' }]), '시스템_사진인증_출석기록');

    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const fileName = `천군교회_전체인원_출석기록_및_마일리지현황_${todayStr()}.xlsx`;
    return new File([wbout], fileName, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  },

  /* ===================== ⏳ 장기결석자 (3개월 이상 미출석 현역 형제만 표시 · 전역자 제외) ===================== */
  async tab_long_absent(body) {
    // 먼저 전역일이 지난 인원은 전역자 보관함으로 이동시켜 장기결석자에 섞이지 않게 함
    await Store.processDischarges();
    const today = todayStr();
    const cut = new Date();
    cut.setMonth(cut.getMonth() - CONFIG.longAbsentMonths);
    const cutStr = fmtDate(cut);

    const ms = await Store.membersWithStats();
    const longList = ms
      .filter(m => !m.discharged && (!m.dischargeDate || m.dischargeDate >= today) && Store.isLongAbsent(m))
      .sort((a, b) =>
        unitOrder(unitLabel(a)) - unitOrder(unitLabel(b)) ||
        String(a.last || a.createdAt || '').localeCompare(String(b.last || b.createdAt || '')) ||
        koSort(a, b)
      );

    if (!this.selectedLongAbsentIds) this.selectedLongAbsentIds = new Set();
    const validIds = new Set(longList.map(m => String(m.id)));
    for (const id of [...this.selectedLongAbsentIds]) {
      if (!validIds.has(id)) this.selectedLongAbsentIds.delete(id);
    }

    const unitCounts = allUnitLabels()
      .map(u => ({
        label: u.label,
        val: `${u.unit}|${u.company || ''}`,
        count: longList.filter(m => unitLabel(m) === u.label).length,
      }))
      .filter(u => u.count > 0);

    const daysSince = ref => {
      if (!ref || isUnknownDate(ref)) return null;
      return Math.max(0, Math.floor((new Date(today + 'T00:00:00') - new Date(ref + 'T00:00:00')) / 864e5));
    };

    body.innerHTML = `
      <div class="note">
        최근 <b>${CONFIG.longAbsentMonths}개월(${fmtYYMMDD(cutStr)} 이전)</b> 이상 예배 출석 기록이 없는 <b>현역 형제</b> 명단입니다.<br>
        ※ 전역일이 지난 인원은 자동으로 ‘전역자’ 탭으로 분류되어 이 목록에는 포함되지 않습니다. (예배당 키오스크에서는 <b>[오랜만에 왔어요]</b> 버튼에 표시됩니다.)
      </div>
      <div class="card" style="margin-bottom:.8rem;padding:.85rem 1rem;background:#fff8f0;border:1.5px solid #fed7aa">
        <div style="font-weight:800;color:#9a3412;margin-bottom:.45rem">
          ⏳ 현재 장기결석자 총 <b>${longList.length}명</b> (기준일: ${cutStr} 이전 마지막 출석)
        </div>
        ${unitCounts.length ? `
          <div class="chips" style="margin:0">
            <button type="button" class="td-unit-chip ${!this.laUnit ? 'on' : ''}" data-la-chip="">전체 보기 (${longList.length}명)</button>
            ${unitCounts.map(u => `
              <button type="button" class="td-unit-chip ${this.laUnit === u.val ? 'on' : ''}" data-la-chip="${esc(u.val)}">${esc(u.label)}: <b>${u.count}명</b></button>
            `).join('')}
          </div>` : ''}
      </div>
      <div class="toolbar">
        ${this.unitSelect('la-unit', true, this.laUnit || '')}
        <input id="la-q" placeholder="이름 검색" value="${esc(this.laQ || '')}" style="max-width:160px">
        <button type="button" class="btn ghost small" id="la-xl">📊 장기결석자 명단 엑셀 다운로드</button>
        <button type="button" class="btn danger small" id="la-del-sel" ${this.selectedLongAbsentIds.size ? '' : 'disabled'}>🗑️ 선택 삭제 (<span id="la-sel-cnt">${this.selectedLongAbsentIds.size}</span>명)</button>
      </div>
      <div id="la-list"></div>`;

    let curFiltered = [];
    const updateDelBtn = () => {
      const btn = $('#la-del-sel');
      const cnt = $('#la-sel-cnt');
      if (btn) btn.disabled = this.selectedLongAbsentIds.size === 0;
      if (cnt) cnt.textContent = this.selectedLongAbsentIds.size;
    };

    const draw = () => {
      this.laUnit = $('#la-unit').value;
      this.laQ = $('#la-q').value.trim();

      $$('[data-la-chip]', body).forEach(b => b.classList.toggle('on', b.dataset.laChip === (this.laUnit || '')));

      curFiltered = longList.filter(m => {
        if (this.laUnit && `${m.unit}|${m.company || ''}` !== this.laUnit) return false;
        if (this.laQ && !m.name.includes(this.laQ)) return false;
        return true;
      });

      const allChecked = curFiltered.length > 0 && curFiltered.every(m => this.selectedLongAbsentIds.has(String(m.id)));
      $('#la-list').innerHTML = curFiltered.length ? `
        <p class="muted" style="margin:.2rem 0 .5rem">표시 중: <b>${curFiltered.length}명</b> (이름을 클릭하면 출석 이력을 바로 볼 수 있습니다)</p>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:38px;text-align:center"><input type="checkbox" id="la-chk-all" ${allChecked ? 'checked' : ''} style="width:18px;height:18px;cursor:pointer"></th>
                <th>연번</th><th>소속</th><th>이름</th><th>전역일</th><th>누적출석</th><th>마지막 출석 (경과)</th><th></th>
              </tr>
            </thead>
            <tbody>
              ${curFiltered.map((m, idx) => {
                const refDate = m.last || m.createdAt || '';
                const dAgo = daysSince(refDate);
                const lastTxt = m.last ? fmtYYMMDD(m.last) : `미출석(등록 ${fmtYYMMDD(m.createdAt)})`;
                return `
                  <tr>
                    <td style="text-align:center"><input type="checkbox" class="la-chk" data-id="${m.id}" ${this.selectedLongAbsentIds.has(String(m.id)) ? 'checked' : ''} style="width:18px;height:18px;cursor:pointer"></td>
                    <td>${idx + 1}</td>
                    <td>${esc(unitLabel(m))}</td>
                    <td>${this.memberLink(m.id, m.name)}</td>
                    <td>${fmtYYMMDD(m.dischargeDate) || '-'}</td>
                    <td><b>${m.total}회</b></td>
                    <td><span style="color:#b45309;font-weight:700">${lastTxt}</span>${dAgo !== null ? ` <span class="badge" style="background:#ea580c">${dAgo}일째</span>` : ''}</td>
                    <td class="nowrap">
                      <button type="button" class="btn small ghost" data-la-hist="${m.id}">기록</button>
                      <button type="button" class="btn small ghost" data-la-edit="${m.id}">수정</button>
                      <button type="button" class="btn small danger" data-la-del="${m.id}">삭제</button>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : `<div class="card"><p class="muted" style="text-align:center;padding:1.5rem 0">해당 조건의 장기결석자가 없습니다. 👍</p></div>`;

      this.bindMemberHistoryLinks($('#la-list'));
      const chkAll = $('#la-chk-all');
      if (chkAll) {
        chkAll.onchange = e => {
          curFiltered.forEach(m => {
            if (e.target.checked) this.selectedLongAbsentIds.add(String(m.id));
            else this.selectedLongAbsentIds.delete(String(m.id));
          });
          draw();
        };
      }
      $$('.la-chk', $('#la-list')).forEach(cb => {
        cb.onchange = e => {
          if (e.target.checked) this.selectedLongAbsentIds.add(String(cb.dataset.id));
          else this.selectedLongAbsentIds.delete(String(cb.dataset.id));
          if (chkAll) chkAll.checked = curFiltered.length > 0 && curFiltered.every(m => this.selectedLongAbsentIds.has(String(m.id)));
          updateDelBtn();
        };
      });
      $$('[data-la-hist]', $('#la-list')).forEach(b => b.onclick = () => this.openPersonHistoryById(b.dataset.laHist));
      $$('[data-la-edit]', $('#la-list')).forEach(b => b.onclick = () => {
        const target = longList.find(m => String(m.id) === String(b.dataset.laEdit));
        if (target) this.memberForm(target);
      });
      $$('[data-la-del]', $('#la-list')).forEach(b => b.onclick = async () => {
        const target = longList.find(m => String(m.id) === String(b.dataset.laDel));
        if (!target) return;
        if (!await Modal.confirm(`<b>${esc(unitLabel(target))} ${esc(target.name)}</b> 형제의 모든 정보와 출석 기록·사진을 삭제할까요?`, '삭제')) return;
        await Store.deleteMember(target.id);
        this.selectedLongAbsentIds.delete(String(target.id));
        this.render();
      });
      updateDelBtn();
    };

    $$('[data-la-chip]', body).forEach(b => b.onclick = () => {
      $('#la-unit').value = (b.dataset.laChip && this.laUnit === b.dataset.laChip) ? '' : b.dataset.laChip;
      draw();
    });
    $('#la-unit').onchange = draw;
    $('#la-q').oninput = draw;
    $('#la-xl').onclick = () => {
      if (typeof XLSX === 'undefined') return Modal.alert('엑셀 도구를 불러오지 못했습니다.');
      const rows = (curFiltered.length ? curFiltered : longList).map((m, i) => ({
        연번: i + 1,
        소속부대: unitLabel(m),
        이름: m.name,
        전역일: fmtYYMMDD(m.dischargeDate),
        누적출석: m.total,
        마지막출석일: m.last ? fmtYYMMDD(m.last) : `미출석(등록 ${fmtYYMMDD(m.createdAt)})`,
        미출석경과일: daysSince(m.last || m.createdAt) ?? '',
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ 안내: '장기결석자가 없습니다.' }]), '장기결석자명단');
      XLSX.writeFile(wb, `천군교회_장기결석자명단_${today}.xlsx`);
    };
    $('#la-del-sel').onclick = async () => {
      const ids = [...this.selectedLongAbsentIds];
      if (!ids.length) return;
      const names = ids.map(id => longList.find(x => String(x.id) === String(id))?.name).filter(Boolean);
      const previewNames = names.slice(0, 5).join(', ') + (names.length > 5 ? ` 외 ${names.length - 5}명` : '');
      if (!await Modal.confirm(`선택한 장기결석자 <b>${ids.length}명</b>(${esc(previewNames)})을 일괄 삭제할까요?`, '일괄 삭제')) return;
      await Store.deleteMembersBatch(ids);
      this.selectedLongAbsentIds.clear();
      this.render();
    };

    draw();
  },

  /* ===================== 전역자 보관함 ===================== */
  async tab_discharged(body) {
    const list = await Store.dischargedList();
    body.innerHTML = `<div class="note">전역일이 지난 형제는 자동으로 이곳에 옮겨져 출석 명단에서 사라집니다. 출석 기록·사진·마일리지 이력은 증빙용으로 보존됩니다.</div>
      ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>소속</th><th>이름</th><th>전역일</th><th>누적</th><th>이동일</th><th></th></tr></thead>
      <tbody>${list.map(d => `<tr><td>${esc(unitLabel(d))}</td><td>${this.memberLink(d.id, d.name)}</td><td>${d.dischargeDate}</td><td>${d.total}</td><td>${d.movedAt}</td>
        <td class="nowrap"><button class="btn small ghost" data-hist="${d.id}">기록</button><button class="btn small ghost" data-rest="${d.id}">복원</button></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">전역자가 없습니다.</p>'}`;
    this.bindMemberHistoryLinks(body);
    $$('[data-hist]').forEach(b => b.onclick = () => this.history(list.find(d => d.id === b.dataset.hist), true));
    $$('[data-rest]').forEach(b => b.onclick = () => {
      const d = list.find(x => x.id === b.dataset.rest);
      const w = Modal.open(`<h3>${esc(d.name)} 복원</h3><p class="modal-msg small">전역일을 잘못 입력한 경우에만 사용하세요. 올바른 전역일을 입력해 주세요.</p>
        <form class="mform" id="rf"><label>전역일 <input type="date" id="rf-d" min="${todayStr()}" required></label>
        <div class="modal-actions"><button type="button" class="btn ghost" id="rf-c">취소</button><button class="btn primary">복원</button></div></form>`);
      $('#rf-c', w).onclick = () => Modal.close(w);
      $('#rf', w).onsubmit = async e => { e.preventDefault(); await Store.restoreDischarged(d.id, $('#rf-d', w).value); Modal.close(w); this.render(); };
    });
  },

  /* ===================== 설정 / 인계 ===================== */
  async tab_settings(body) {
    const s = await Store.settings();
    const apiUrl = await Backend.getUrl();
    const pending = await Backend.pendingCount();
    let usage = '';
    try { const est = await navigator.storage.estimate(); usage = `${(est.usage / 1048576).toFixed(1)}MB 사용 중 (사용 가능 약 ${(est.quota / 1073741824).toFixed(1)}GB)`; } catch (e) { }
    body.innerHTML = `
      <div class="card" style="border:2px solid #2563eb;background:#f0f7ff;margin-bottom:1.2rem">
        <div style="display:flex;align-items:center;gap:.5rem">
          <span style="font-size:1.6rem">📱</span>
          <h3 style="margin:0;color:#1e3a8a">예배당 출석 단말기(공기계) 승인 관리</h3>
        </div>
        <p class="hint" style="margin-top:.5rem;line-height:1.6;color:#1e293b">
          <b>공기계 2~3대(또는 그 이상) 모두 등록 가능합니다.</b><br>
          예배당에 비치할 각 공기계에서 이 웹앱을 열고, [목사님 전용] 메뉴의 이 화면에서 아래 <b>[📱 이 기기를 출석 단말기로 승인]</b> 버튼을 한 번씩만 눌러두시면 됩니다.<br>
          승인되지 않은 일반 용사들의 스마트폰은 첫 화면 터치 시 출석이 원천 차단됩니다.
        </p>
        <div style="margin-top:.8rem;padding:.8rem;border-radius:10px;background:#fff;border:1px solid #bfdbfe;font-size:1rem;font-weight:700">
          현재 기기 상태: <span id="kiosk-status">${s.isKioskAuthorized ? '🟢 예배당 공식 출석 단말기로 승인됨 (출석 촬영 가능)' : '🔴 미승인 기기 (외부 접속 차단 상태: 출석 촬영 불가)'}</span>
        </div>
        <div class="row" style="margin-top:.8rem">
          <button class="btn primary" id="kiosk-auth-btn" style="font-size:1rem;padding:.6rem 1.2rem">${s.isKioskAuthorized ? '🚫 단말기 승인 해제 (개인 조회 전용 모드로 변경)' : '📱 이 기기를 예배당 출석 단말기로 승인'}</button>
        </div>
      </div>
      <div class="card"><h3>☁️ 백엔드 서버 연동 (Google 계정 통합 · 자동 메일 · 데스크탑 동기화)</h3>
        <p class="hint">보안을 위해 공용 계정이 아닌 <b>목사님 개인 구글 계정</b>에서 배포한 Google Apps Script 웹앱 URL과 <b>백엔드 전용 비밀번호</b>를 입력해 연결합니다.<br>
          봉사자가 교회 공용 계정에 접속하더라도 목사님 개인 구글 드라이브의 DB 시트에는 접근할 수 없으며, 백엔드 비밀번호 역시 보안 영역에만 저장됩니다.</p>
        <form class="mform" id="bf" style="margin-top:.6rem">
          <label>Google Apps Script 웹앱 URL
            <input type="url" id="bf-url" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(apiUrl)}">
          </label>
          <label>백엔드 서버 비밀번호
            <input type="password" id="bf-pw" inputmode="numeric" maxlength="8" placeholder="백엔드 비밀번호 입력" value="${esc(Backend.sessionBackendPw || '')}">
          </label>
          <div class="row">
            <button class="btn primary" type="submit" id="bf-save">🔌 서버 연결 및 일요일 13:00 자동발송 켜기</button>
            ${apiUrl ? `<button class="btn ghost" type="button" id="bf-check">🔓 백엔드 상태 확인</button>` : ''}
            ${apiUrl ? `<button class="btn ghost" type="button" id="bf-flush">🔄 대기 작업 동기화 (${pending}건)</button>` : ''}
          </div>
        </form>
        <div id="bk-status" style="margin-top:.8rem"></div>
        <div class="row" style="margin-top:.8rem;padding-top:.8rem;border-top:1px solid #eef0f3">
          <button class="btn ghost small" id="cloud-repair-photos" ${apiUrl ? '' : 'disabled'} style="border-color:#2563eb;color:#1e40af">📸 이 기기 누락 사진 서버로 재전송</button>
          <button class="btn ghost small" id="cloud-push" ${apiUrl ? '' : 'disabled'}>☁️↑ 이 기기 데이터 → 서버로 전체 업로드</button>
          <button class="btn ghost small" id="cloud-pull" ${apiUrl ? '' : 'disabled'}>☁️↓ 서버 데이터 → 이 기기로 전체 복원 (데스크탑/새 기기 동기화)</button>
        </div>
      </div>
      <div class="card"><h3>🔐 백엔드 서버 비밀번호 변경</h3>
        <p class="hint">백엔드 서버(웹 콘솔 및 서버 관리 작업)에 들어갈 때 사용하는 비밀번호입니다. 교회 데스크탑에서 작업하실 때와 후임 군종목사님 인계 시 원하는 번호로 변경하실 수 있습니다.</p>
        <form class="mform" id="bpf" style="margin-top:.5rem">
          <label>현재 백엔드 비밀번호 <input type="password" id="bpf-cur" inputmode="numeric" maxlength="8" placeholder="현재 백엔드 비밀번호" required></label>
          <div class="two">
            <label>새 백엔드 비밀번호 (숫자 4~8자리) <input type="password" id="bpf-1" inputmode="numeric" maxlength="8" pattern="\\d{4,8}" required></label>
            <label>새 백엔드 비밀번호 확인 <input type="password" id="bpf-2" inputmode="numeric" maxlength="8" pattern="\\d{4,8}" required></label>
          </div>
          <button class="btn primary" ${apiUrl ? '' : 'disabled'}>백엔드 비밀번호 변경</button>
        </form>
      </div>

      <div class="card"><h3>📧 이메일</h3>
        <form class="mform" id="ef">
          <label>리포트 받는 이메일 <input type="email" id="ef-a" value="${esc(s.adminEmail)}" required></label>
          <label>리포트 보내는 이메일 (공기계 계정) <input type="email" id="ef-s" value="${esc(s.senderEmail)}" required></label>
          <button class="btn primary">저장</button></form></div>
      <div class="card"><h3>🔑 화면 잠금 비밀번호 변경 (목사님 전용 입장용)</h3>
        <form class="mform" id="pf">
          <div class="two"><label>새 비밀번호 (숫자 4자리) <input id="pf-1" inputmode="numeric" maxlength="4" pattern="\\d{4}" required></label>
          <label>한 번 더 <input id="pf-2" inputmode="numeric" maxlength="4" pattern="\\d{4}" required></label></div>
          <button class="btn primary">변경</button></form></div>
      <div class="card"><h3>💾 파일 백업 · 인계</h3>
        <p class="muted">${usage}</p>
        <p>백엔드 서버와 별개로 기기 전체 데이터를 파일 하나로 내려받거나 복원할 수 있습니다.</p>
        <div class="row">
          <button class="btn primary" id="bk">⬇ 전체 백업 파일 저장 (사진 포함)</button>
          <label class="file-btn btn ghost">⬆ 백업 파일 불러오기<input type="file" id="rs" accept=".json" hidden></label>
          <button class="btn ghost" id="xl">📊 출석 기록 엑셀로 내보내기</button>
        </div>
        <details><summary>후임 군종목사님께 인계하는 방법</summary>
          <ol class="steps"><li>위 ‘이메일’에서 받는 이메일을 후임 목사님 주소로 바꿉니다. (서버에도 자동 반영됩니다)</li>
          <li>‘백엔드 서버 비밀번호 변경’과 ‘화면 잠금 비밀번호 변경’으로 새 비밀번호를 정해 전달합니다.</li>
          <li>교회 데스크탑에서 이 프로그램을 실행하고 웹앱 URL만 연결해 두면 예배당 공기계의 출석 데이터가 데스크탑으로 자동 동기화됩니다.</li></ol></details>
      </div>`;

    const renderServerStatus = st => {
      const box = $('#bk-status');
      if (!box) return;
      if (!st) {
        box.innerHTML = apiUrl
          ? `<p class="muted">🔒 백엔드 상세 상태(구글 시트/사진 폴더 링크 등)를 보려면 백엔드 비밀번호를 입력하고 <b>‘🔓 백엔드 상태 확인’</b>을 눌러 주세요.</p>`
          : `<p class="muted">아직 연결된 백엔드 서버가 없습니다. (<code>백엔드_연동_안내.md</code>를 참고해 5분 만에 무료로 만들 수 있어요)</p>`;
        return;
      }
      box.innerHTML = `
        <div class="note" style="margin:0;background:#f0fdf4;border-left-color:var(--green)">
          <b>✅ 백엔드 인증 및 서버 정상 연결됨</b> (발신 계정: <b>${esc(st.senderEmail)}</b> → 수신 계정: <b>${esc(st.adminEmail)}</b>)<br>
          · 서버 보관 현황: 현역 <b>${st.memberCount}명</b> / 출석기록 <b>${st.attendanceCount}건</b> / 전역보관 <b>${st.dischargedCount}명</b><br>
          · 일요일 13:00 자동 메일 트리거: <b>${st.hasWeeklyTrigger ? '🟢 작동 중' : '⚪ 미설정 («서버 연결» 버튼을 눌러 켜 주세요)'}</b>
          ${st.lastWeeklyReportSentAt ? ` (최근 자동/서버 발송: ${esc(st.lastWeeklyReportSentAt)})` : ''}<br>
          <div class="row" style="margin-top:.4rem">
            <a class="btn small ghost" href="${esc(st.spreadsheetUrl)}" target="_blank" rel="noopener">📊 구글 시트 DB 열기</a>
            <a class="btn small ghost" href="${esc(st.photoFolderUrl)}" target="_blank" rel="noopener">📁 구글 드라이브 사진 폴더 열기</a>
          </div>
        </div>`;
    };

    if (apiUrl && Backend.sessionBackendPw) {
      renderServerStatus(Backend.serverStatus);
      Backend.adminCall('status').then(r => renderServerStatus(r.status)).catch(e => {
        const box = $('#bk-status');
        if (box) box.innerHTML = `<p class="err">⚠️ 서버 상태 확인 실패: ${esc(e.message)}</p>`;
      });
    } else {
      renderServerStatus(null);
    }

    const chkBtn = $('#bf-check');
    if (chkBtn) chkBtn.onclick = async () => {
      const pw = $('#bf-pw').value.trim();
      if (pw) Backend.sessionBackendPw = pw;
      try {
        const r = await Backend.adminCall('status');
        $('#bf-pw').value = Backend.sessionBackendPw;
        renderServerStatus(r.status);
      } catch (err) {
        await Modal.alert(esc(err.message));
      }
    };

    $('#bf').onsubmit = async e => {
      e.preventDefault();
      const url = $('#bf-url').value.trim();
      const pw = $('#bf-pw').value.trim();
      if (!url) {
        await Store.saveSettings({ apiUrl: '' }, false);
        Backend.serverStatus = null;
        Backend.lockSession();
        await Modal.alert('백엔드 서버 연결을 해제했습니다.');
        return this.render();
      }
      if (!pw) return Modal.alert('백엔드 서버 비밀번호를 입력해 주세요.');
      const btn = $('#bf-save');
      btn.disabled = true; btn.textContent = '연결 및 트리거 설정 중…';
      try {
        await Backend.connectAndSetup(url, pw);
        await Modal.alert(`<b>백엔드 서버 인증 및 연결 완료!</b><br>· 매주 일요일 13:00 자동 리포트 발송이 켜졌습니다.<br>· 기존에 이 기기에 있던 명단/사진을 서버로 올리려면 <b>‘☁️↑ 이 기기 데이터 → 서버로 전체 업로드’</b>를, 서버 데이터를 이 데스크탑으로 가져오려면 <b>‘☁️↓ 서버 데이터 → 이 기기로 전체 복원’</b>을 눌러 주세요.`);
        this.render();
      } catch (err) {
        await Modal.alert('연결 실패: ' + esc(err.message));
        btn.disabled = false; btn.textContent = '🔌 서버 연결 및 일요일 13:00 자동발송 켜기';
      }
    };

    $('#bpf').onsubmit = async e => {
      e.preventDefault();
      const cur = $('#bpf-cur').value.trim();
      const p1 = $('#bpf-1').value.trim(), p2 = $('#bpf-2').value.trim();
      if (!/^\d{4,8}$/.test(p1)) return Modal.alert('새 백엔드 비밀번호는 숫자 4~8자리로 입력해 주세요.');
      if (p1 !== p2) return Modal.alert('새 백엔드 비밀번호 두 개가 서로 다릅니다.');
      try {
        await Backend.changeBackendPassword(cur, p1);
        $('#bf-pw').value = p1;
        e.target.reset();
        await Modal.alert('백엔드 서버 비밀번호를 성공적으로 변경했습니다.');
      } catch (err) {
        await Modal.alert('변경 실패: ' + esc(err.message));
      }
    };

    const flushBtn = $('#bf-flush');
    if (flushBtn) flushBtn.onclick = async () => {
      flushBtn.disabled = true; flushBtn.textContent = '동기화 중…';
      await Backend.repairMissingPhotosOnServer().catch(() => {});
      await Backend.syncFromServerIfChanged(true);
      if (Backend.lastError) await Modal.alert('동기화 오류: ' + esc(Backend.lastError));
      else await Modal.alert('서버와 최신 상태로 동기화했습니다.');
      this.render();
    };

    const repairBtn = $('#cloud-repair-photos');
    if (repairBtn) repairBtn.onclick = async () => {
      const prog = Modal.open(`<h3>📸 누락 사진 서버 점검·재전송</h3><p class="modal-msg small" id="rp-msg">이 기기에 저장된 출석 사진을 서버와 대조하는 중…</p>`);
      try {
        const r = await Backend.repairMissingPhotosOnServer({
          verifyOnServer: true,
          onProgress: (_i, _t, msg) => { const el = $('#rp-msg', prog); if (el) el.textContent = msg; },
        });
        Modal.close(prog);
        if (r.queued > 0) {
          await Modal.alert(`<b>누락·미동기화 사진 ${r.queued}장</b>을 안전 압축해 서버로 전송 완료했습니다!<br><span class="muted">이제 다른 스마트폰에서 [🔄 서버 동기화]를 누르면 모든 사진이 정상 표시됩니다.</span>`, '사진 동기화 완료');
        } else {
          await Modal.alert(`이 기기에 보관된 출석 사진 <b>${r.checked}장</b>을 점검했으며, 서버에 누락된 사진이 없습니다.`, '점검 완료');
        }
        this.render();
      } catch (err) {
        Modal.close(prog);
        await Modal.alert('사진 재전송 중 오류: ' + esc(err.message || err));
      }
    };

    $('#cloud-push').onclick = async () => {
      const pw = $('#bf-pw').value.trim();
      if (pw) Backend.sessionBackendPw = pw;
      if (!await Modal.confirm('현재 기기에 있는 모든 형제 명단, 출석 기록, 인증 사진을 서버(Google 시트/드라이브)로 업로드할까요?', '전체 업로드')) return;
      const w = Modal.open(`<h3>☁️↑ 서버로 업로드 중…</h3><p class="modal-msg" id="cp-msg">준비 중…</p>`);
      try {
        await Backend.pushAllToServer((done, total, msg) => {
          const el = $('#cp-msg', w); if (el) el.textContent = msg;
        });
        Modal.close(w);
        await Modal.alert('이 기기의 모든 데이터와 사진을 서버에 안전하게 업로드했습니다!');
        this.render();
      } catch (err) {
        Modal.close(w);
        await Modal.alert('업로드 실패: ' + esc(err.message));
      }
    };

    $('#cloud-pull').onclick = async () => {
      const pw = $('#bf-pw').value.trim();
      if (pw) Backend.sessionBackendPw = pw;
      if (!await Modal.confirm('서버(Google 시트/드라이브)에 저장된 전체 데이터를 이 기기로 가져와 복원할까요?<br><b>현재 기기의 데이터는 서버 데이터로 대체됩니다.</b>', '서버에서 복원')) return;
      const w = Modal.open(`<h3>☁️↓ 서버에서 복원 중…</h3><p class="modal-msg" id="cp-msg">준비 중…</p>`);
      try {
        const res = await Backend.pullAllFromServer((done, total, msg) => {
          const el = $('#cp-msg', w); if (el) el.textContent = msg;
        }, true);
        Modal.close(w);
        await Modal.alert(`서버에서 복원을 완료했습니다!<br>(형제 ${res.members}명, 출석기록 ${res.attendance}건, 사진 ${res.photos}장)`);
        this.render();
      } catch (err) {
        Modal.close(w);
        await Modal.alert('복원 실패: ' + esc(err.message));
      }
    };

        $('#kiosk-auth-btn').onclick = async () => {
      const cur = await Store.isDeviceAuthorized();
      if (!cur) {
        if (!await Modal.confirm('이 기기를 <b>천군교회 예배당 공식 출석 단말기</b>로 승인할까요?<br>승인된 기기에서만 용사들이 출석체크를 진행할 수 있습니다.', '단말기 승인')) return;
        await Store.setDeviceAuthorized(true);
        await Modal.alert('✅ 이 기기가 예배당 공식 출석 단말기로 승인되었습니다!<br>이제 첫 화면 터치 시 정상적으로 출석체크가 진행됩니다.');
      } else {
        if (!await Modal.confirm('이 기기의 단말기 승인을 해제할까요?<br>해제 시 이 기기에서는 출석체크가 차단됩니다. (목사님 PC 등 관리용 모드)', '승인 해제')) return;
        await Store.setDeviceAuthorized(false);
        await Modal.alert('단말기 승인이 해제되었습니다.');
      }
      this.render();
    };

    $('#ef').onsubmit = async e => {
      e.preventDefault();
      try {
        if (apiUrl) await Backend.ensureBackendAuth();
        await Store.saveSettings({ adminEmail: $('#ef-a').value.trim(), senderEmail: $('#ef-s').value.trim() });
        await Modal.alert('저장했습니다. (서버 설정에도 자동 반영됩니다)');
        this.render();
      } catch (err) {
        await Modal.alert(esc(err.message));
      }
    };
    $('#pf').onsubmit = async e => {
      e.preventDefault();
      const a = $('#pf-1').value, b = $('#pf-2').value;
      if (!/^\d{4}$/.test(a)) return Modal.alert('숫자 4자리로 입력해 주세요.');
      if (a !== b) return Modal.alert('두 비밀번호가 달라요.');
      await Store.saveSettings({ password: a }); Modal.alert('화면 잠금 비밀번호를 변경했습니다.'); e.target.reset();
    };
    $('#bk').onclick = async () => {
      const data = await Store.exportBackup();
      downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), `천군교회_출석백업_${todayStr()}.json`);
    };
    $('#rs').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      if (!await Modal.confirm('백업 파일로 복원하면 <b>현재 기기의 데이터가 모두 바뀝니다.</b> 계속할까요?', '복원')) return;
      try { await Store.importBackup(JSON.parse(await f.text())); await Modal.alert('복원했습니다.'); this.render(); }
      catch (err) { Modal.alert('복원 실패: ' + esc(err.message)); }
    };
    $('#xl').onclick = () => this.exportExcel();
  },

  async exportExcel() {
    if (typeof XLSX === 'undefined') return Modal.alert('엑셀 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
    const people = await Store.allPeopleFull();
    // 2행 헤더(24회/48회/72회/96회/120회 -> 기준일/건의일) 양식으로 시트 구성
    const aoa = [
      ['상태', '소속부대', '이름', '전역일', '누적출석', '사진촬영전출석', '마지막출석일', '24회', '', '48회', '', '72회', '', '96회', '', '120회', ''],
      ['', '', '', '', '', '', '', '기준일', '건의일', '기준일', '건의일', '기준일', '건의일', '기준일', '건의일', '기준일', '건의일'],
    ];
    people.forEach(p => {
      const slots = Store.getMemberSlots(p, p.grants);
      const row = [
        p.discharged ? '전역' : '현역',
        unitLabel(p),
        p.name,
        fmtYYMMDD(p.dischargeDate),
        p.total,
        p.baseCount || 0,
        fmtYYMMDD(p.last || ''),
      ];
      slots.forEach(sl => {
        row.push(fmtYYMMDD(sl.baseDate), fmtYYMMDD(sl.proposedDate));
      });
      aoa.push(row);
    });
    const wsRoster = XLSX.utils.aoa_to_sheet(aoa);
    wsRoster['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
      { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } },
      { s: { r: 0, c: 4 }, e: { r: 1, c: 4 } },
      { s: { r: 0, c: 5 }, e: { r: 1, c: 5 } },
      { s: { r: 0, c: 6 }, e: { r: 1, c: 6 } },
      { s: { r: 0, c: 7 }, e: { r: 0, c: 8 } },
      { s: { r: 0, c: 9 }, e: { r: 0, c: 10 } },
      { s: { r: 0, c: 11 }, e: { r: 0, c: 12 } },
      { s: { r: 0, c: 13 }, e: { r: 0, c: 14 } },
      { s: { r: 0, c: 15 }, e: { r: 0, c: 16 } },
    ];

    const att = people.flatMap(p => p.atts.map(a => ({
      날짜: a.date, 요일: weekdayOf(a.date), 시간: a.time, 소속: unitLabel(p), 이름: p.name,
      구분: a.manual ? '수동' : '사진', 사유: a.reason || '', 사진파일명: a.hasPhoto ? a.fileName : '',
    }))).sort((a, b) => (a.날짜 + a.시간).localeCompare(b.날짜 + b.시간));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsRoster, '명단_및_마일리지');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(att), '출석기록');
    XLSX.writeFile(wb, `천군교회_마일리지현황_${todayStr()}.xlsx`);
  },
};
