// 管理页逻辑：登录、审核（发布 / 忽略 / 删除）队伍提交的作品材料，备份与恢复
(function () {
  'use strict';
  const { el, nova, Api, toast, initNav } = window.WJ;
  const TEAMS = window.TEAMS || [];
  initNav('admin');

  const root = document.getElementById('admin-root');
  const NAME = { pending: '待审核', published: '已发布', rejected: '已忽略' };
  let token = '', list = [];

  const panel = (title, text) => el('div', { class: 'notice warn' }, [nova('b08'), el('div', {}, [el('b', { text: title }), el('p', { style: { margin: '4px 0 0' }, text: text })])]);
  const when = (iso) => { try { return new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const teamOf = (m) => TEAMS.find((t) => t.id === m.teamId);

  Api.health().then((health) => {
    if (!health) root.appendChild(panel('需要以 Node 服务方式部署', '当前网站是纯静态部署，上传与管理接口不可用。队伍仍可在上传页生成提交文件，由网站维护同学合并到作品数据中。'));
    else if (!health.admin) root.appendChild(panel('管理功能未开启', '部署时没有设置管理密码（环境变量 ADMIN_PASSWORD），暂时无法登录管理页。'));
    else renderLogin();
  });

  function renderLogin() {
    const input = el('input', { class: 'input', type: 'password', placeholder: '管理密码', autocomplete: 'current-password' });
    const error = el('div', { class: 'error-text' });
    const form = el('form', { class: 'panel login-box', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const data = await Api.request('POST', 'api/admin/login', { password: input.value });
        token = data.token;
        load();
      } catch (err) { error.textContent = err.message; }
    } }, [
      el('h2', { text: '管理员登录' }),
      el('p', { class: 'hint', text: '输入部署时设置的管理密码。' }),
      el('div', { class: 'field' }, [el('label', { text: '密码' }), input]),
      error,
      el('button', { class: 'btn btn-primary btn-block', type: 'submit' }, '登录'),
    ]);
    root.replaceChildren(form);
    input.focus();
  }

  async function load() {
    try {
      const data = await Api.request('GET', 'api/admin/submissions', undefined, token);
      list = data.submissions || [];
      renderList();
    } catch (err) {
      if (/登录/.test(err.message)) { token = ''; renderLogin(); } else toast(err.message, 'error');
    }
  }

  async function setStatus(id, status) {
    try { await Api.request('POST', 'api/admin/submissions/' + id + '/status', { status }, token); toast(status === 'published' ? '已发布，展示页刷新后可见' : '已更新为' + NAME[status]); await load(); }
    catch (err) { toast(err.message, 'error'); }
  }

  async function remove(id) {
    if (!window.confirm('确定删除这条提交吗？删除后无法恢复。')) return;
    try { await Api.request('DELETE', 'api/admin/submissions/' + id, undefined, token); toast('已删除'); await load(); }
    catch (err) { toast(err.message, 'error'); }
  }

  function exportBackup() {
    fetch('api/admin/export', { headers: { Authorization: 'Bearer ' + token } })
      .then((res) => res.ok ? res.blob() : Promise.reject(new Error('导出失败')))
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = el('a', { href: url, download: 'wuji-submissions-' + new Date().toISOString().slice(0, 10) + '.json' });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      })
      .catch((err) => toast(err.message, 'error'));
  }

  async function importBackup(file) {
    try {
      const data = JSON.parse(await file.text());
      const result = await Api.request('POST', 'api/admin/import', data, token);
      toast('已导入 ' + result.imported + ' 条提交');
      await load();
    } catch (err) { toast('导入失败：' + err.message, 'error'); }
  }

  function renderList() {
    const count = (status) => list.filter((m) => m.status === status).length;
    const importInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: '', onchange: (e) => { if (e.target.files[0]) importBackup(e.target.files[0]); } });
    root.replaceChildren(
      el('div', { class: 'admin-bar' }, [
        el('span', { text: '共 ' + list.length + ' 条提交：待审核 ' + count('pending') + ' · 已发布 ' + count('published') + ' · 已忽略 ' + count('rejected') }),
        el('div', {}, [
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => importInput.click() }, '导入备份'),
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: exportBackup }, '导出备份'),
          el('button', { class: 'btn btn-dark btn-sm', type: 'button', onclick: () => { token = ''; renderLogin(); } }, '退出登录'),
        ]),
        importInput,
      ]),
      el('div', { class: 'notice warn' }, [nova('b09'), el('div', { text: '提交内容保存在服务器的临时存储中，服务重启或重新部署后可能丢失。请定期点击「导出备份」保存到本地；需要时可用「导入备份」恢复。' })]),
      list.length ? el('div', { class: 'sub-list' }, list.map(item)) : el('div', { class: 'empty-note', text: '还没有收到任何提交。' }),
    );
  }

  function item(m) {
    const team = teamOf(m);
    const thumbs = m.images || [];
    const details = el('div', { class: 'panel', style: { marginTop: '10px' }, hidden: '' });
    const toggle = () => {
      if (details.hidden && !details.childNodes.length) {
        details.append(...[
          m.tagline ? el('p', { style: { margin: '0 0 8px', color: 'var(--mint)', fontWeight: '600' }, text: m.tagline }) : null,
          m.summary ? el('p', { style: { margin: '0 0 8px', color: '#d5e0f2' }, text: m.summary }) : null,
          m.highlights && m.highlights.length ? el('ul', { style: { margin: '0 0 8px', paddingLeft: '20px', color: '#d5e0f2' } }, m.highlights.map((h) => el('li', { text: h }))) : null,
          m.stack && m.stack.length ? el('p', { style: { margin: '0 0 8px', color: 'var(--muted)' }, text: '技术实现：' + m.stack.join('、') }) : null,
          m.links && m.links.length ? el('p', { style: { margin: '0 0 8px' } }, m.links.map((l) => el('a', { class: 'link', href: l.url, target: '_blank', rel: 'noopener noreferrer', style: { marginRight: '14px' }, text: l.url }))) : null,
          m.accessNote ? el('p', { class: 'detail-note', text: m.accessNote }) : null,
          thumbs.length > 1 ? el('div', { class: 'shots' }, thumbs.map((src) => el('div', { class: 'shot-item' }, el('img', { src, alt: '', loading: 'lazy' })))) : null,
        ].filter(Boolean));
      }
      details.hidden = !details.hidden;
    };
    return el('div', {}, [
      el('div', { class: 'sub' }, [
        thumbs.length ? el('img', { class: 'thumb', src: thumbs[0], alt: '', loading: 'lazy', onclick: () => window.open(thumbs[0], '_blank') }) : el('div', { class: 'thumb empty', text: '无截图' }),
        el('div', { class: 'tx' }, [
          el('b', { text: m.title }),
          el('span', { text: (team ? team.name : m.teamName || m.teamId) + ' · ' + (m.updateOf ? '更新已有作品' : '新增作品') + ' · ' + when(m.createdAt) + (thumbs.length ? ' · ' + thumbs.length + ' 张截图' : '') }),
          el('span', {}, [el('span', { class: 'status ' + m.status, text: NAME[m.status] || m.status })]),
        ]),
        el('div', { class: 'ops' }, [
          el('button', { class: 'btn btn-sm btn-dark', type: 'button', onclick: toggle }, '详情'),
          m.status === 'published'
            ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => setStatus(m.id, 'pending') }, '取消发布')
            : el('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => setStatus(m.id, 'published') }, '发布'),
          m.status === 'rejected'
            ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => setStatus(m.id, 'pending') }, '恢复')
            : el('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => setStatus(m.id, 'rejected') }, '忽略'),
          el('button', { class: 'btn btn-sm btn-dark', type: 'button', onclick: () => remove(m.id) }, '删除'),
        ]),
      ]),
      details,
    ]);
  }
})();
