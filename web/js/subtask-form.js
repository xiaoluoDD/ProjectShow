(function () {
  const DEPT_PLACEHOLDER = '__pick__';
  const DEPT_UNASSIGNED = '0';
  const META_TIMEOUT_MS = 12000;

  const btnAddSubtask = document.getElementById('btnAddSubtask');
  const subtaskModal = document.getElementById('subtaskModal');
  const subtaskContent = document.getElementById('subtaskContent');
  const subtaskOwnerDept = document.getElementById('subtaskOwnerDept');
  const subtaskOwner = document.getElementById('subtaskOwner');
  const subtaskMemberDept = document.getElementById('subtaskMemberDept');
  const subtaskMemberList = document.getElementById('subtaskMemberList');
  const subtaskSelectedCount = document.getElementById('subtaskSelectedCount');
  const subtaskSelectedSummary = document.getElementById('subtaskSelectedSummary');
  const subtaskStatus = document.getElementById('subtaskStatus');
  const subtaskPlannedStart = document.getElementById('subtaskPlannedStart');
  const subtaskActualStart = document.getElementById('subtaskActualStart');
  const subtaskPlannedEnd = document.getElementById('subtaskPlannedEnd');
  const subtaskActualEnd = document.getElementById('subtaskActualEnd');
  const subtaskRemark = document.getElementById('subtaskRemark');
  const subtaskFormError = document.getElementById('subtaskFormError');
  const btnSubtaskCancel = document.getElementById('btnSubtaskCancel');
  const btnSubtaskSave = document.getElementById('btnSubtaskSave');

  const projectId = queryParam('project_id');
  const OWNER_NAME_ONLY_VALUE = '__name_only__';

  if (!subtaskModal) {
    console.error('[subtask-form] 缺少 #subtaskModal');
    return;
  }
  if (!projectId) return;

  let allUsers = [];
  let allDepartments = [];
  let currentProject = null;
  /** @type {Record<string, string>} */
  let selectedMembers = {};
  let selectedOwnerUserid = '';
  let selectedOwnerName = '';
  let saving = false;
  let loadingMeta = false;
  /** @type {object|null} */
  let editingSubtask = null;

  function canEdit() {
    if (window.Auth && typeof window.Auth.canEditProject === 'function') {
      return window.Auth.canEditProject(currentProject);
    }
    return false;
  }

  function refreshAddButton() {
    // 显隐由 subtasks.js 统一控制
  }

  function ensureCanEdit(actionLabel) {
    if (canEdit()) return true;
    // 项目尚未加载时不误报「仅负责人」，由调用方先 loadMeta 再校验
    if (
      currentProject &&
      window.Auth &&
      window.Auth.isLoggedIn() &&
      window.Auth.canEditProjects()
    ) {
      alert(`仅项目负责人或管理员可${actionLabel || '修改子任务'}`);
      return false;
    }
    const goLogin = confirm(
      `${actionLabel || '此操作'}需要先登录且具备编辑权限。是否前往登录？`
    );
    if (goLogin) {
      const returnTo = encodeURIComponent(window.location.href);
      window.location.href = `index.html?view=projects&login=1&return=${returnTo}`;
    }
    return false;
  }

  function userByUserid(userid) {
    const id = String(userid || '').trim();
    if (!id) return null;
    return allUsers.find((x) => String(x.userid || '').trim() === id) || null;
  }

  function setSelectedOwner(userid, name) {
    selectedOwnerUserid = String(userid || '').trim();
    selectedOwnerName = String(name || '').trim();
    const user = userByUserid(selectedOwnerUserid);
    if (user && !selectedOwnerName) {
      selectedOwnerName = String(user.name || '').trim();
    }
  }

  function syncSelectedOwnerFromSelect() {
    if (!subtaskOwner) return;
    const opt = subtaskOwner.selectedOptions && subtaskOwner.selectedOptions[0];
    if (!opt || !opt.value) {
      selectedOwnerUserid = '';
      selectedOwnerName = '';
      return;
    }
    if (opt.value === OWNER_NAME_ONLY_VALUE) {
      selectedOwnerUserid = '';
      selectedOwnerName = String(opt.dataset.name || '').trim();
      return;
    }
    selectedOwnerUserid = String(opt.value || '').trim();
    selectedOwnerName = String(opt.dataset.name || '').trim();
    if (!selectedOwnerName) {
      const user = userByUserid(selectedOwnerUserid);
      if (user) selectedOwnerName = String(user.name || '').trim();
    }
  }

  function addOwnerOption(value, name, label) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    opt.dataset.name = String(name || '').trim();
    subtaskOwner.appendChild(opt);
  }

  function refreshOwnerCombo(keepUserid, keepName) {
    if (!subtaskOwner || !subtaskOwnerDept) return;
    const prevUserid =
      keepUserid != null ? String(keepUserid).trim() : selectedOwnerUserid;
    const prevName = keepName != null ? String(keepName).trim() : selectedOwnerName;
    const deptRaw = subtaskOwnerDept.value;
    let hasPrev = false;

    subtaskOwner.innerHTML = '';
    addOwnerOption('', '', '（未指定）');

    if (deptRaw !== DEPT_PLACEHOLDER && deptRaw !== '') {
      const deptId = Number(deptRaw);
      allUsers.forEach((u) => {
        if (!userInDept(u, deptId)) return;
        const userid = String(u.userid || '').trim();
        if (!userid) return;
        addOwnerOption(userid, u.name || '', userLabel(u));
        if (userid === prevUserid) hasPrev = true;
      });
    }

    if (prevUserid && !hasPrev) {
      const known = userByUserid(prevUserid);
      // 未选部门时保留当前负责人；成员名单加载失败时也保留，避免保存时误清空。
      if (deptRaw === DEPT_PLACEHOLDER || deptRaw === '' || !known) {
        const name = prevName || (known ? String(known.name || '').trim() : '');
        addOwnerOption(
          prevUserid,
          name,
          name && name !== prevUserid ? `${name} (${prevUserid})` : prevUserid
        );
        hasPrev = true;
      }
    } else if (!prevUserid && prevName) {
      // 历史数据只有姓名、没有企微 userid 时，用哨兵值保留姓名。
      addOwnerOption(
        OWNER_NAME_ONLY_VALUE,
        prevName,
        `${prevName}（未匹配企微账号）`
      );
      hasPrev = true;
    }

    if (prevUserid && hasPrev) {
      subtaskOwner.value = prevUserid;
    } else if (!prevUserid && prevName && hasPrev) {
      subtaskOwner.value = OWNER_NAME_ONLY_VALUE;
    } else {
      subtaskOwner.value = '';
    }
    subtaskOwner.disabled =
      (deptRaw === DEPT_PLACEHOLDER || deptRaw === '') && !hasPrev;
    syncSelectedOwnerFromSelect();
  }

  function userLabel(user) {
    const userid = (user.userid || '').trim();
    const name = (user.name || '').trim();
    if (name && userid && name !== userid) return `${name} (${userid})`;
    return name || userid || '—';
  }

  // 一人可能同时属于多个部门（企业微信多部门归属），返回其所有部门 id；
  // 没有 department_ids（旧数据兜底）时退回单个 department_id。
  function userDeptIds(user) {
    if (Array.isArray(user && user.department_ids) && user.department_ids.length) {
      return user.department_ids.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    }
    const id = Number(user && user.department_id);
    return Number.isFinite(id) && id > 0 ? [id] : [];
  }

  // 判断成员是否属于指定部门；deptId=0（未分配）时匹配"不属于任何部门"的成员。
  function userInDept(user, deptId) {
    const ids = userDeptIds(user);
    if (deptId === 0) return ids.length === 0;
    return ids.indexOf(deptId) !== -1;
  }

  // 用于"预选成员/负责人所在部门"下拉框：一人多部门时取第一个作为默认展示。
  function departmentIdForUser(userid) {
    if (!userid) return null;
    const u = allUsers.find((x) => (x.userid || '').trim() === userid);
    if (!u) return null;
    const ids = userDeptIds(u);
    return ids.length ? ids[0] : 0;
  }

  function showError(msg) {
    subtaskFormError.textContent = msg || '操作失败';
    subtaskFormError.hidden = false;
  }

  function clearError() {
    subtaskFormError.hidden = true;
    subtaskFormError.textContent = '';
  }

  function fillDepartmentSelect(select) {
    const opts = [
      `<option value="${DEPT_PLACEHOLDER}">（请先选择部门）</option>`,
    ].concat(
      allDepartments.map(
        (d) =>
          `<option value="${escapeHtml(String(d.id))}">${escapeHtml(d.name || '')}</option>`
      )
    );
    opts.push(`<option value="${DEPT_UNASSIGNED}">（未分配）</option>`);
    select.innerHTML = opts.join('');
  }

  function updateSelectedSummary() {
    const entries = Object.keys(selectedMembers).map((id) => {
      const name = (selectedMembers[id] || '').trim();
      return name || id;
    });
    subtaskSelectedCount.textContent = `已选成员：${entries.length} 人`;
    subtaskSelectedSummary.textContent = entries.length
      ? entries.join('、')
      : '（暂无）';
  }

  function syncSelectionsFromList() {
    subtaskMemberList.querySelectorAll('input[type="checkbox"][data-userid]').forEach((cb) => {
      const userid = cb.getAttribute('data-userid');
      if (!userid) return;
      if (cb.checked) {
        selectedMembers[userid] = cb.getAttribute('data-name') || '';
      } else {
        delete selectedMembers[userid];
      }
    });
    updateSelectedSummary();
  }

  function refreshMemberList() {
    syncSelectionsFromList();
    const deptRaw = subtaskMemberDept.value;
    subtaskMemberList.innerHTML = '';

    if (deptRaw === DEPT_PLACEHOLDER || deptRaw === '') {
      subtaskMemberList.innerHTML =
        '<p class="muted member-empty">请先在上方选择部门</p>';
      return;
    }

    const deptId = Number(deptRaw);
    const inDept = allUsers.filter((u) => userInDept(u, deptId));
    if (!inDept.length) {
      subtaskMemberList.innerHTML =
        '<p class="muted member-empty">该部门暂无成员</p>';
      return;
    }

    inDept.forEach((u) => {
      const userid = (u.userid || '').trim();
      if (!userid) return;
      const name = (u.name || '').trim();
      const label = document.createElement('label');
      label.className = 'member-check-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.setAttribute('data-userid', userid);
      cb.setAttribute('data-name', name);
      cb.checked = Object.prototype.hasOwnProperty.call(selectedMembers, userid);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedMembers[userid] = name;
        else delete selectedMembers[userid];
        updateSelectedSummary();
      });
      const span = document.createElement('span');
      span.textContent = userLabel(u);
      label.appendChild(cb);
      label.appendChild(span);
      subtaskMemberList.appendChild(label);
    });
  }

  function preselectMemberDepartment() {
    let deptId = null;
    const firstSelected = Object.keys(selectedMembers)[0];
    if (firstSelected) {
      deptId = departmentIdForUser(firstSelected);
    } else if (selectedOwnerUserid) {
      deptId = departmentIdForUser(selectedOwnerUserid);
    } else if (currentProject && currentProject.manager_userid) {
      deptId = departmentIdForUser(String(currentProject.manager_userid).trim());
    }
    if (deptId == null) return;
    const value = String(deptId);
    const exists = [...subtaskMemberDept.options].some((o) => o.value === value);
    if (exists) {
      subtaskMemberDept.value = value;
      refreshMemberList();
    }
  }

  function resetFormBasics() {
    clearError();
    subtaskContent.value = '';
    subtaskStatus.value = '待启动';
    subtaskPlannedStart.value = '';
    subtaskActualStart.value = '';
    subtaskPlannedEnd.value = '';
    subtaskActualEnd.value = '';
    subtaskRemark.value = '';
    selectedMembers = {};
    setSelectedOwner(
      currentProject && currentProject.manager_userid,
      currentProject && currentProject.manager_name
    );
    updateSelectedSummary();
  }

  function applyMetaToForm() {
    if (subtaskOwnerDept && subtaskOwner) {
      fillDepartmentSelect(subtaskOwnerDept);
      const ownerDept = departmentIdForUser(selectedOwnerUserid);
      subtaskOwnerDept.value =
        ownerDept != null ? String(ownerDept) : DEPT_PLACEHOLDER;
      refreshOwnerCombo();
    }
    fillDepartmentSelect(subtaskMemberDept);
    subtaskMemberDept.value = DEPT_PLACEHOLDER;
    refreshMemberList();
    preselectMemberDepartment();
  }

  function setMetaLoading() {
    if (subtaskOwnerDept) {
      subtaskOwnerDept.innerHTML = '<option value="">加载中…</option>';
      subtaskOwnerDept.disabled = true;
    }
    if (subtaskOwner) {
      subtaskOwner.innerHTML = '<option value="">（加载中…）</option>';
      subtaskOwner.disabled = true;
    }
    subtaskMemberDept.innerHTML = '<option value="">加载中…</option>';
    subtaskMemberDept.disabled = true;
    subtaskMemberList.innerHTML =
      '<p class="muted member-empty">正在加载部门与成员…</p>';
  }

  function setMetaReady() {
    if (subtaskOwnerDept) subtaskOwnerDept.disabled = false;
    if (subtaskOwner) subtaskOwner.disabled = false;
    subtaskMemberDept.disabled = false;
  }

  function closeModal() {
    subtaskModal.hidden = true;
  }

  function withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`${label}超时（${Math.round(ms / 1000)}s）`));
      }, ms);
      promise.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        }
      );
    });
  }

  async function loadMeta() {
    const [projData, deptData, userData] = await Promise.all([
      withTimeout(fetchProject(projectId), META_TIMEOUT_MS, '项目信息'),
      withTimeout(fetchDepartments(), META_TIMEOUT_MS, '部门列表'),
      withTimeout(fetchWecomUsers(), META_TIMEOUT_MS, '成员列表'),
    ]);
    currentProject = projData.project || null;
    allDepartments = deptData.departments || [];
    allUsers = userData.users || [];
  }

  async function openCreateModal() {
    if (loadingMeta) return;
    // 先要求已登录；具体「是否本项目负责人」等项目加载后再判，避免 currentProject 为空误拒
    if (!(window.Auth && window.Auth.isLoggedIn())) {
      ensureCanEdit('新增子任务');
      return;
    }
    if (!(window.Auth && window.Auth.canEditProjects())) {
      ensureCanEdit('新增子任务');
      return;
    }

    loadingMeta = true;
    editingSubtask = null;
    if (btnAddSubtask) btnAddSubtask.disabled = true;
    const titleEl = document.getElementById('subtaskModalTitle');
    if (titleEl) titleEl.textContent = '新增子任务';
    if (btnSubtaskSave) btnSubtaskSave.textContent = '创建';

    resetFormBasics();
    setMetaLoading();
    subtaskModal.hidden = false;
    setTimeout(() => {
      try {
        subtaskContent.focus();
      } catch (e) {
        /* ignore */
      }
    }, 50);

    try {
      await loadMeta();
      if (!ensureCanEdit('新增子任务')) {
        closeModal();
        return;
      }
      setMetaReady();
      resetFormBasics();
      applyMetaToForm();
      clearError();
    } catch (err) {
      allDepartments = [];
      allUsers = [];
      setMetaReady();
      applyMetaToForm();
      showError(
        (err && err.message) ||
          '加载部门/成员失败。仍可填写内容与日期创建；选人需 Nginx 已反代相关接口'
      );
    } finally {
      loadingMeta = false;
      if (btnAddSubtask) btnAddSubtask.disabled = false;
    }
  }

  function fillFormFromSubtask(st) {
    clearError();
    subtaskContent.value = st.content || '';
    subtaskStatus.value = st.status || '待启动';
    subtaskPlannedStart.value = String(st.planned_start_date || '').trim();
    subtaskActualStart.value = String(st.actual_start_date || '').trim();
    subtaskPlannedEnd.value = String(st.planned_end_date || '').trim();
    subtaskActualEnd.value = String(st.actual_end_date || '').trim();
    subtaskRemark.value = st.remark || '';
    selectedMembers = {};
    (st.members || []).forEach((m) => {
      const userid = (m.userid || '').trim();
      if (!userid) return;
      selectedMembers[userid] = (m.name || '').trim();
    });
    const ownerUserid = String(st.owner_userid || '').trim();
    const ownerName = String(st.owner_name || '').trim();
    if (ownerUserid || ownerName) {
      setSelectedOwner(ownerUserid, ownerName);
    } else {
      setSelectedOwner(
        currentProject && currentProject.manager_userid,
        currentProject && currentProject.manager_name
      );
    }
    updateSelectedSummary();
  }

  async function openEditModal(st) {
    if (!st || !st.id) return;
    if (loadingMeta) return;
    if (!(window.Auth && window.Auth.isLoggedIn())) {
      ensureCanEdit('编辑子任务');
      return;
    }
    if (!(window.Auth && window.Auth.canEditProjects())) {
      ensureCanEdit('编辑子任务');
      return;
    }

    loadingMeta = true;
    editingSubtask = st;
    const titleEl = document.getElementById('subtaskModalTitle');
    if (titleEl) titleEl.textContent = '编辑子任务';
    if (btnSubtaskSave) btnSubtaskSave.textContent = '保存';

    setMetaLoading();
    subtaskModal.hidden = false;

    try {
      await loadMeta();
      if (!ensureCanEdit('编辑子任务')) {
        closeModal();
        return;
      }
      setMetaReady();
      fillFormFromSubtask(st);
      applyMetaToForm();
      clearError();
    } catch (err) {
      allDepartments = [];
      allUsers = [];
      setMetaReady();
      fillFormFromSubtask(st);
      applyMetaToForm();
      showError((err && err.message) || '加载部门/成员失败，仍可修改基本字段');
    } finally {
      loadingMeta = false;
    }
  }

  function buildPayload() {
    syncSelectedOwnerFromSelect();
    const members = Object.keys(selectedMembers).map((userid) => ({
      userid,
      name: selectedMembers[userid] || '',
    }));
    const payload = {
      project_id: Number(projectId),
      content: (subtaskContent.value || '').trim(),
      owner_userid: selectedOwnerUserid,
      owner_name: selectedOwnerName,
      status: (subtaskStatus.value || '').trim(),
      planned_start_date: (subtaskPlannedStart.value || '').trim(),
      actual_start_date: (subtaskActualStart.value || '').trim(),
      planned_end_date: (subtaskPlannedEnd.value || '').trim(),
      actual_end_date: (subtaskActualEnd.value || '').trim(),
      remark: (subtaskRemark.value || '').trim(),
      members,
    };
    if (editingSubtask && editingSubtask.id) {
      payload.id = editingSubtask.id;
    }
    return payload;
  }

  async function saveSubtask() {
    if (saving) return;
    syncSelectionsFromList();
    const payload = buildPayload();
    if (!payload.content) {
      showError('任务内容不能为空');
      return;
    }

    saving = true;
    btnSubtaskSave.disabled = true;
    clearError();
    try {
      if (editingSubtask && editingSubtask.id) {
        await updateSubtask(payload);
        closeModal();
      } else {
        const data = await createSubtask(payload);
        closeModal();
        if (data && data.project_completion_cleared) {
          alert(data.msg || '子任务已创建；项目原已完结，已清空实际完结日期并更新项目状态');
        }
      }
      if (window.SubtasksApp && typeof window.SubtasksApp.reload === 'function') {
        await window.SubtasksApp.reload();
      } else {
        window.location.reload();
      }
    } catch (err) {
      showError(err.message || '保存失败');
    } finally {
      saving = false;
      btnSubtaskSave.disabled = false;
    }
  }

  btnSubtaskCancel.addEventListener('click', closeModal);
  btnSubtaskSave.addEventListener('click', saveSubtask);
  subtaskModal.addEventListener('click', (e) => {
    if (e.target === subtaskModal) closeModal();
  });
  if (subtaskOwnerDept) {
    subtaskOwnerDept.addEventListener('change', () => refreshOwnerCombo());
  }
  if (subtaskOwner) {
    subtaskOwner.addEventListener('change', syncSelectedOwnerFromSelect);
  }
  subtaskMemberDept.addEventListener('change', refreshMemberList);

  window.SubtaskFormApp = {
    openCreate: openCreateModal,
    openEdit: openEditModal,
  };
})();
