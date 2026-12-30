/* =========================================================
 * 백엔드 연동 및 오프라인 동기화 큐 (Google Apps Script 웹앱)
 * - 키오스크(예배당 공기계) ↔ 백엔드(Google Sheets/Drive) ↔ 교회 데스크탑 실시간 동기화
 * - 백엔드 관리 작업 시 별도 백엔드 비밀번호(변경 가능) 인증 지원
 * ========================================================= */
const Backend = {
  flushing: false,
  syncing: false,
  lastSyncAt: null,
  lastError: null,
  serverStatus: null,
  sessionBackendPw: '', // 현재 관리자 세션에서 인증된 백엔드 비밀번호 (잠그고 나가면 초기화)
  photoInflight: {},
  _photoQueueRunning: 0,
  _photoQueueWaiters: [],
  _repairingPhotos: false,
  MAX_SERVER_DATAURL_LEN: 420000, // Google Sheets photos 시트 10청크(450,000자) 안전 상한

  lockSession() {
    this.sessionBackendPw = '';
  },

  blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      if (!blob) return resolve(null);
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  },

  /**
   * 서버(Google Sheets 10청크=450,000자)에 잘리지 않고 100% 보존되도록
   * 420,000자 초과 시 클라이언트에서 JPEG 재압축/리사이즈 후 dataURL 반환
   */
  async blobToSafeDataURL(blob) {
    if (!blob) return null;
    const rawUrl = await this.blobToDataURL(blob);
    if (!rawUrl || rawUrl.length <= this.MAX_SERVER_DATAURL_LEN) return rawUrl;
    if (typeof document === 'undefined' || typeof Image === 'undefined') return rawUrl;
    try {
      const img = await new Promise((resolve, reject) => {
        const objUrl = URL.createObjectURL(blob);
        const im = new Image();
        im.onload = () => { URL.revokeObjectURL(objUrl); resolve(im); };
        im.onerror = e => { URL.revokeObjectURL(objUrl); reject(e); };
        im.src = objUrl;
      });
      let w = img.naturalWidth || img.width || 960;
      let h = img.naturalHeight || img.height || 1280;
      const maxInit = 1280;
      if (Math.max(w, h) > maxInit) {
        const sc = maxInit / Math.max(w, h);
        w = Math.round(w * sc);
        h = Math.round(h * sc);
      }
      for (let step = 0; step < 5; step++) {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        for (const q of [0.80, 0.70, 0.60, 0.50, 0.42]) {
          const url = c.toDataURL('image/jpeg', q);
          if (url && url.length <= this.MAX_SERVER_DATAURL_LEN) return url;
        }
        w = Math.max(420, Math.round(w * 0.8));
        h = Math.max(420, Math.round(h * 0.8));
      }
      return rawUrl;
    } catch (e) {
      console.warn('[Backend.blobToSafeDataURL fallback]', e);
      return rawUrl;
    }
  },

  async dataURLToBlob(dataUrl) {
    if (!dataUrl) return null;
    const res = await fetch(dataUrl);
    return res.blob();
  },

  async getUrl() {
    const s = await DB.get('settings', 'main');
    const url = (s && s.apiUrl) || CONFIG.defaultApiUrl || '';
    return String(url).trim();
  },

  async isConfigured() {
    return !!(await this.getUrl());
  },

  /**
   * 백엔드 비밀번호 입력 모달
   */
  promptBackendPassword(title = '🔐 백엔드 서버 비밀번호 확인') {
    return new Promise(resolve => {
      const w = Modal.open(`
        <h3>${title}</h3>
        <p class="modal-msg small">백엔드 서버 보호를 위해 백엔드 비밀번호를 입력해 주세요.</p>
        <form class="mform" id="bpw-form" style="margin-top:.8rem">
          <input type="password" id="bpw-in" inputmode="numeric" maxlength="8" placeholder="백엔드 비밀번호" required style="text-align:center;font-size:1.3rem;letter-spacing:.2em">
          <div class="modal-actions">
            <button type="button" class="btn ghost" id="bpw-cancel">취소</button>
            <button type="submit" class="btn primary">확인</button>
          </div>
        </form>`);
      setTimeout(() => { const el = document.getElementById('bpw-in'); if (el) el.focus(); }, 100);
      w.querySelector('#bpw-cancel').onclick = () => { Modal.close(w); resolve(null); };
      w.querySelector('#bpw-form').onsubmit = e => {
        e.preventDefault();
        const val = w.querySelector('#bpw-in').value.trim();
        Modal.close(w);
        resolve(val || null);
      };
    });
  },

  /**
   * 현재 세션에 백엔드 비밀번호가 없으면 입력받아 서버에 검증
   */
  async ensureBackendAuth(customUrl = null) {
    if (this.sessionBackendPw) return this.sessionBackendPw;
    const pw = await this.promptBackendPassword();
    if (!pw) throw new Error('백엔드 비밀번호 입력이 취소되었습니다.');
    const res = await this.call('verifyBackendPassword', {}, customUrl, pw);
    this.sessionBackendPw = pw;
    if (res.status) this.serverStatus = res.status;
    return pw;
  },

  /**
   * Google Apps Script Web App 호출
   * CORS Preflight(OPTIONS)를 피하기 위해 Content-Type: text/plain 사용
   */
  async call(action, payload = {}, customUrl = null, overridePw = null) {
    const url = (customUrl || await this.getUrl()).trim();
    if (!url) throw new Error('백엔드 서버 URL이 설정되지 않았습니다.');
    if (url.includes('/home/projects/') || url.endsWith('/edit')) {
      throw new Error('편집기 주소(/edit)가 입력되었습니다. 우측 상단 [배포] → [새 배포] 후 나오는 /exec 로 끝나는 웹 앱 URL을 입력해 주세요.');
    }

    const backendPassword = overridePw !== null ? overridePw : (this.sessionBackendPw || '');

    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        body: JSON.stringify({ action, payload, backendPassword }),
        redirect: 'follow',
      });
    } catch (fetchErr) {
      throw new Error('서버 접속 차단(Failed to fetch): Apps Script [배포] 설정에서 [액세스 권한이 있는 사용자]가 반드시 맨 아래 "모든 사용자"로 선택되어 있는지, 그리고 주소 끝이 /exec 로 끝나는지 확인해 주세요.');
    }

    if (!res.ok) {
      throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
    }

    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error('서버 응답을 해석할 수 없습니다. 웹앱 배포 권한이 "모든 사용자(Anyone)"인지 확인해 주세요.');
    }

    if (!json.ok) {
      if (String(json.error || '').includes('백엔드 비밀번호')) {
        this.sessionBackendPw = '';
      }
      throw new Error(json.error || '서버 처리 중 오류가 발생했습니다.');
    }

    this.lastSyncAt = Date.now();
    this.lastError = null;
    if (json.status) this.serverStatus = json.status;
    return json;
  },

  /** 백엔드 비밀번호가 필요한 관리자 API 호출 */
  async adminCall(action, payload = {}, customUrl = null) {
    await this.ensureBackendAuth(customUrl);
    return this.call(action, payload, customUrl, this.sessionBackendPw);
  },

  /** 백그라운드 동기화 작업 등록 */
  async enqueue(action, payload = {}) {
    if (!(await this.isConfigured())) return null; // 서버 미연결 상태에서는 기기에만 저장
    const item = {
      id: uid(),
      createdAt: Date.now(),
      action,
      payload,
      backendPassword: this.sessionBackendPw || '',
    };
    await DB.put('syncQueue', item);
    this.flush().catch(err => console.warn('[Backend.flush]', err));
    return item.id;
  },

  async pendingCount() {
    const all = await DB.all('syncQueue');
    return all.length;
  },

  /** 대기 중인 동기화 큐를 순서대로 서버에 전송 (진행 중이면 완료까지 대기 + 도중 추가된 항목까지 모두 소진) */
  async flush() {
    if (this._flushPromise) return this._flushPromise;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (!(await this.isConfigured())) return;

    this.flushing = true;
    this._flushPromise = (async () => {
      try {
        while (true) {
          const queue = (await DB.all('syncQueue'))
            .filter(item => !(item.needsAuth && !this.sessionBackendPw))
            .sort((a, b) => a.createdAt - b.createdAt);
          if (!queue.length) break;

          let progressed = false;
          let hitError = false;
          for (const item of queue) {
            try {
              const payload = { ...item.payload };

              if (item.action === 'recordAttendance' || item.action === 'replacePhoto') {
                const attId = payload.attendance && payload.attendance.id;
                const latestAtt = attId ? await DB.get('attendance', attId) : null;
                if (!latestAtt && item.action === 'recordAttendance') {
                  await DB.del('syncQueue', item.id);
                  progressed = true;
                  continue;
                }
                if (latestAtt) payload.attendance = { ...latestAtt };
                if (attId && !payload.photoDataUrl) {
                  const blob = await DB.get('photos', attId);
                  if (blob && blob.size >= 100) {
                    payload.photoDataUrl = await this.blobToSafeDataURL(blob);
                    if (payload.attendance) payload.attendance.photoSyncedV2 = true;
                  }
                }
              }

              if (item.action === 'addWarning' && payload.warning) {
                const photos = {};
                for (const attId of payload.warning.attendanceIds || []) {
                  const blob = await DB.get('photos', attId);
                  if (blob && blob.size >= 100) photos[attId] = await this.blobToSafeDataURL(blob);
                }
                payload.photos = photos;
              }

              const pw = this.sessionBackendPw || item.backendPassword || '';
              const res = await this.call(item.action, payload, null, pw);

              if ((item.action === 'recordAttendance' || item.action === 'replacePhoto') && payload.attendance) {
                if (payload.photoDataUrl && !res.photoFileId) {
                  throw new Error('서버에 사진 저장이 확인되지 않아 다시 시도합니다.');
                }
                const attId = payload.attendance.id;
                const curAtt = attId ? await DB.get('attendance', attId) : null;
                if (curAtt && res.photoFileId) {
                  curAtt.photoFileId = res.photoFileId;
                  curAtt.hasPhoto = true;
                  curAtt.photoSyncedV2 = true;
                  await DB.put('attendance', curAtt);
                }
              }

              if (item.action === 'addWarning' && res.emailSent && payload.warning) {
                const w = await DB.get('warnings', payload.warning.id);
                if (w) {
                  w.emailSent = true;
                  w.emailSentAt = Date.now();
                  await DB.put('warnings', w);
                }
              }

              if (res.syncRev) {
                const s = await DB.get('settings', 'main') || {};
                s.lastSyncRev = res.syncRev;
                await DB.put('settings', s, 'main');
              }

              await DB.del('syncQueue', item.id);
              progressed = true;
            } catch (err) {
              this.lastError = err.message || String(err);
              console.warn('[Backend sync failed]', item.action, this.lastError);
              // 비밀번호 문제로 실패한 작업은 큐를 막지 않도록 건너뛰고, 다음에 목사님이 인증하면 재시도
              if (this.lastError.includes('백엔드 비밀번호')) {
                item.needsAuth = true;
                await DB.put('syncQueue', item);
                continue;
              }
              hitError = true;
              break;
            }
          }
          if (hitError || !progressed) break;
        }
      } finally {
        this.flushing = false;
        this._flushPromise = null;
      }
    })();
    return this._flushPromise;
  },

  /**
   * 다중 기기 동기화 (예배당 공기계 ↔ 백엔드 서버 ↔ 교회 데스크탑)
   * 서버의 syncRev가 로컬보다 최신이면 최신 명단·출석·마일리지·경고를 자동으로 가져옵니다.
   */
  async syncFromServerIfChanged(force = false) {
    if (this.syncing) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (!(await this.isConfigured())) return false;

    this.syncing = true;
    try {
      await this.flush();
      const allQueue = await DB.all('syncQueue');
      // 아직 서버에 전송되지 못한 로컬 변경사항이 남아 있으면(네트워크/인증 오류 등)
      // 설령 force 동기화라도 로컬 데이터를 서버 구버전으로 덮어써서 유실시키지 않음!
      if (allQueue.length > 0) {
        this.lastError = this.lastError || `서버 전송 대기 중인 변경사항 ${allQueue.length}건이 있어 덮어쓰기를 보류했습니다.`;
        return false;
      }

      // 큐에 대기 중인 삭제 작업 목록(설령 force 동기화라도 로컬에서 삭제한 항목이 다시 살아나지 않도록 보호)
      const pendingDeletedMemberIds = new Set(
        allQueue.filter(i => i.action === 'deleteMember' && i.payload && i.payload.id).map(i => String(i.payload.id))
      );
      const pendingDeletedAttIds = new Set(
        allQueue.filter(i => (i.action === 'deleteAttendance' || i.action === 'cancelAttendance') && i.payload && (i.payload.id || i.payload.attId))
          .map(i => String(i.payload.id || i.payload.attId))
      );

      const s = await DB.get('settings', 'main') || {};
      const chk = await this.call('checkSync', {});
      const localMembers = await DB.all('members');

      if (!force && s.lastSyncRev && Number(s.lastSyncRev) === Number(chk.syncRev)) {
        return false; // 변경 없음 (로컬에서 전체 삭제해 0명이 된 경우에도 서버로 덮어쓰지 않음)
      }

      const res = await this.call('pullAll', { includePhotos: false });
      const data = res.data;
      if (!data || data.app !== 'cheongun-attendance') return false;

      // 서버가 아직 완전히 비어 있는데 로컬에 데이터가 있는 초기 상태면 덮어쓰지 않음
      if (!force && (data.members || []).length === 0 && localMembers.length > 0) {
        return false;
      }

      for (const storeName of ['members', 'attendance', 'mileage', 'discharged', 'warnings']) {
        await DB.clear(storeName);
      }
      const mergedSettings = Object.assign({}, s, data.settings || {}, {
        apiUrl: s.apiUrl || CONFIG.defaultApiUrl || '',
        lastSyncRev: data.syncRev || chk.syncRev,
      });
      await DB.put('settings', mergedSettings, 'main');

      for (const m of data.members || []) {
        if (!pendingDeletedMemberIds.has(String(m.id))) await DB.put('members', m);
      }
      for (const a of data.attendance || []) {
        if (!pendingDeletedMemberIds.has(String(a.memberId)) && !pendingDeletedAttIds.has(String(a.id))) {
          await DB.put('attendance', a);
        }
      }
      for (const g of data.mileage || []) {
        if (!pendingDeletedMemberIds.has(String(g.memberId))) await DB.put('mileage', g);
      }
      for (const d of data.discharged || []) await DB.put('discharged', d);
      for (const w of data.warnings || []) await DB.put('warnings', w);
      if (typeof Store !== 'undefined' && Store.ensureHistorySeeded) {
        await Store.ensureHistorySeeded(true);
      }
      // 이 기기(예: 예배당 카메라 공기계)에만 있고 서버에 누락·절단된 사진이 있으면 백그라운드로 자동 복구 전송
      this.repairMissingPhotosOnServer().catch(err => console.warn('[Backend.repairMissingPhotosOnServer]', err));
      return true;
    } catch (e) {
      console.warn('[Backend.syncFromServerIfChanged]', e);
      return false;
    } finally {
      this.syncing = false;
    }
  },

  /**
   * 이 기기(로컬 IndexedDB photos)에는 사진이 남아있지만 서버에 누락되었거나(photoFileId 없음)
   * 기존 45만자 한도 초과로 잘렸을 가능성이 있는(>315KB & 미검증) 사진을 안전 압축 후 서버로 자동 재전송
   * - verifyOnServer: true 이면 수동 복구 버튼용으로, 서버에 실제 사진 데이터가 비어있는 항목도 교차 검증해 재업로드
   */
  async repairMissingPhotosOnServer({ verifyOnServer = false, onProgress = null } = {}) {
    if (this._repairingPhotos) return { queued: 0, checked: 0, uploaded: 0 };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { queued: 0, checked: 0, uploaded: 0 };
    if (!(await this.isConfigured())) return { queued: 0, checked: 0, uploaded: 0 };

    this._repairingPhotos = true;
    try {
      const [atts, queue] = await Promise.all([DB.all('attendance'), DB.all('syncQueue')]);
      const queuedAttIds = new Set(
        queue
          .filter(i => (i.action === 'recordAttendance' || i.action === 'replacePhoto') && i.payload && i.payload.attendance && i.payload.attendance.id)
          .map(i => String(i.payload.attendance.id))
      );

      // 최신 출석부터 우선 점검
      const targets = atts
        .filter(a => a && a.id && a.hasPhoto)
        .sort((a, b) => (b.ts || 0) - (a.ts || 0));

      let queued = 0;
      let checked = 0;
      for (let i = 0; i < targets.length; i++) {
        const a = targets[i];
        if (queuedAttIds.has(String(a.id))) continue;
        const blob = await DB.get('photos', a.id);
        if (!blob || blob.size < 100) continue;
        checked++;
        if (onProgress) onProgress(i + 1, targets.length, `사진 상태 점검 중 (${i + 1}/${targets.length})…`);

        let needsUpload = !a.photoFileId || (blob.size > 315 * 1024 && !a.photoSyncedV2);
        if (!needsUpload && verifyOnServer) {
          try {
            const chk = await this.call('getPhoto', { id: a.id });
            if (!chk || !chk.dataUrl || chk.dataUrl.length < 200) needsUpload = true;
          } catch (e) {
            // 일시 통신 오류는 스킵
          }
        }
        if (!needsUpload) continue;

        // replacePhoto 액션은 백엔드 비밀번호 없이도 서버에 사진 저장 + photoFileId 기록이 가능하며 기존 출석 시간/재촬영 수를 보존
        const updatedAtt = { ...a, hasPhoto: true, photoSyncedV2: true };
        await DB.put('attendance', updatedAtt);
        await this.enqueue('replacePhoto', { attendance: updatedAtt });
        queuedAttIds.add(String(a.id));
        queued++;
      }
      if (queued > 0) {
        if (onProgress) onProgress(targets.length, targets.length, `누락 사진 ${queued}장 서버로 전송 중…`);
        await this.flush();
      }
      return { queued, checked };
    } finally {
      this._repairingPhotos = false;
    }
  },

  /** 동시 사진 다운로드 개수 제한 (Google Apps Script ScriptLock 경합/타임아웃 방지) */
  _acquirePhotoSlot() {
    if (this._photoQueueRunning < 3) {
      this._photoQueueRunning++;
      return Promise.resolve();
    }
    return new Promise(resolve => this._photoQueueWaiters.push(resolve));
  },
  _releasePhotoSlot() {
    const next = this._photoQueueWaiters.shift();
    if (next) next();
    else this._photoQueueRunning = Math.max(0, this._photoQueueRunning - 1);
  },

  /** 로컬에 없는 사진을 서버(Google Sheets)에서 가져와 캐시 (동시성 제어 + 일시 오류 자동 재시도) */
  async fetchPhotoAndCache(attId, forceRefresh = false) {
    if (!attId || !(await this.isConfigured())) return null;
    if (!forceRefresh && this.photoInflight[attId]) return this.photoInflight[attId];

    const task = (async () => {
      await this._acquirePhotoSlot();
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await this.call('getPhoto', { id: attId });
            if (!res.dataUrl) return null;
            const blob = await this.dataURLToBlob(res.dataUrl);
            if (blob && blob.size >= 100) {
              await DB.put('photos', blob, attId);
              return blob;
            }
            return null;
          } catch (e) {
            if (attempt < 2) {
              await sleep(400 * (attempt + 1));
              continue;
            }
            console.warn('[Backend.fetchPhotoAndCache]', attId, e);
            return null;
          }
        }
        return null;
      } finally {
        this._releasePhotoSlot();
        if (this.photoInflight[attId] === task) delete this.photoInflight[attId];
      }
    })();

    this.photoInflight[attId] = task;
    return task;
  },

  /** 서버 연결 확인 및 일요일 13:00 자동 메일 발송 트리거 설치 (백엔드 비밀번호 필요) */
  async connectAndSetup(apiUrl, backendPw) {
    if (backendPw) this.sessionBackendPw = backendPw.trim();
    const res = await this.adminCall('setupTrigger', {}, apiUrl);
    await Store.saveSettings({ apiUrl: apiUrl.trim() }, false);
    const s = await Store.settings();
    await this.adminCall('saveSettings', {
      password: s.password,
      adminEmail: s.adminEmail,
      senderEmail: s.senderEmail,
    }, apiUrl);
    await this.flush();
    return res.status;
  },

  /** 백엔드 비밀번호 변경 */
  async changeBackendPassword(currentPw, newPassword) {
    const res = await this.call('changeBackendPassword', { newPassword }, null, currentPw);
    this.sessionBackendPw = newPassword;
    return res;
  },

  /** 이 기기의 전체 데이터 + 사진을 서버로 업로드 (백엔드 비밀번호 필요) */
  async pushAllToServer(onProgress) {
    await this.ensureBackendAuth();
    const settings = await Store.settings();
    const members = await DB.all('members');
    const attendance = await DB.all('attendance');
    const mileage = await DB.all('mileage');
    const discharged = await DB.all('discharged');
    const warnings = await DB.all('warnings');

    if (onProgress) onProgress(0, 1, '명단 및 출석 기록을 서버에 업로드하는 중…');
    await this.adminCall('pushAll', {
      data: {
        app: 'cheongun-attendance',
        version: 2,
        settings: {
          password: settings.password,
          adminEmail: settings.adminEmail,
          senderEmail: settings.senderEmail,
        },
        members,
        attendance,
        mileage,
        discharged,
        warnings,
        photos: {},
      },
    });

    const photoKeys = await DB.keys('photos');
    const attMap = Object.fromEntries(attendance.map(a => [a.id, a]));
    for (let i = 0; i < photoKeys.length; i++) {
      const k = photoKeys[i];
      if (onProgress) onProgress(i + 1, photoKeys.length, `인증 사진 업로드 중 (${i + 1}/${photoKeys.length})…`);
      const blob = await DB.get('photos', k);
      if (!blob || blob.size < 100) continue;
      const dataUrl = await this.blobToSafeDataURL(blob);
      const att = attMap[k];
      await this.adminCall('uploadPhoto', {
        attId: k,
        fileName: att ? att.fileName : k,
        photoDataUrl: dataUrl,
      });
      if (att) {
        att.photoFileId = String(k);
        att.photoSyncedV2 = true;
        await DB.put('attendance', att);
      }
    }

    await DB.clear('syncQueue');
    const st = await this.adminCall('status');
    return st.status;
  },

  /** 서버의 전체 데이터 + 사진을 이 기기로 복원 (백엔드 비밀번호 필요) */
  async pullAllFromServer(onProgress, requireAuth = true) {
    if (requireAuth) await this.ensureBackendAuth();
    const apiUrl = await this.getUrl();
    if (onProgress) onProgress(0, 1, '서버에서 명단 및 출석 기록을 불러오는 중…');
    const res = await this.call('pullAll', { includePhotos: false }, null, this.sessionBackendPw);
    const data = res.data;
    if (!data || data.app !== 'cheongun-attendance') {
      throw new Error('서버 데이터 형식이 올바르지 않습니다.');
    }

    for (const s of ['members', 'attendance', 'mileage', 'discharged', 'warnings', 'syncQueue']) {
      await DB.clear(s);
    }

    const curSettings = await DB.get('settings', 'main') || {};
    const mergedSettings = Object.assign({}, curSettings, data.settings || {}, {
      apiUrl,
      lastSyncRev: data.syncRev || Date.now(),
    });
    await DB.put('settings', mergedSettings, 'main');

    for (const m of data.members || []) await DB.put('members', m);
    for (const a of data.attendance || []) await DB.put('attendance', a);
    for (const g of data.mileage || []) await DB.put('mileage', g);
    for (const d of data.discharged || []) await DB.put('discharged', d);
    for (const w of data.warnings || []) await DB.put('warnings', w);
    if (typeof Store !== 'undefined' && Store.ensureHistorySeeded) {
      await Store.ensureHistorySeeded(true);
    }

    const needPhotos = (data.attendance || []).filter(a => a.hasPhoto);
    for (let i = 0; i < needPhotos.length; i++) {
      const a = needPhotos[i];
      if (onProgress) onProgress(i + 1, needPhotos.length, `인증 사진 내려받는 중 (${i + 1}/${needPhotos.length})…`);
      const existing = await DB.get('photos', a.id);
      if (!existing) {
        await this.fetchPhotoAndCache(a.id);
      }
    }

    return {
      members: (data.members || []).length,
      attendance: (data.attendance || []).length,
      photos: needPhotos.length,
    };
  },

  /** 서버에서 즉시 주간 리포트 이메일 발송 (백엔드 비밀번호 확인) */
  async sendWeeklyReportNow(cutoffDate, achieverOnlyKey = null) {
    await this.ensureBackendAuth();
    await this.flush();
    return this.adminCall('sendWeeklyReport', {
      cutoffMs: cutoffDate ? cutoffDate.getTime() : null,
      achieverOnlyId: achieverOnlyKey,
    });
  },

  /** 서버에서 즉시 [경고-확인필요] 이메일 발송 (백엔드 비밀번호 확인) */
  async sendWarningEmailNow(warning) {
    await this.ensureBackendAuth();
    await this.flush();
    const photos = {};
    for (const attId of warning.attendanceIds || []) {
      const blob = await Store.getPhoto(attId);
      if (blob) photos[attId] = await this.blobToDataURL(blob);
    }
    const res = await this.adminCall('sendWarningEmail', { id: warning.id, photos });
    if (res.emailSent) {
      const w = await DB.get('warnings', warning.id);
      if (w) {
        w.emailSent = true;
        w.emailSentAt = Date.now();
        await DB.put('warnings', w);
      }
    }
    return res;
  },

  /** 앱 시작 시 자동 동기화 루프 */
  async init() {
    window.addEventListener('online', () => {
      this.flush().catch(() => {});
      this.syncFromServerIfChanged().catch(() => {});
    });
    setInterval(() => {
      this.flush().catch(() => {});
      this.syncFromServerIfChanged().catch(() => {});
    }, 20000);

    if (!(await this.isConfigured())) return;
    try {
      await this.syncFromServerIfChanged();
      await this.repairMissingPhotosOnServer();
    } catch (e) {
      console.warn('[Backend.init]', e);
    }
  },
};
