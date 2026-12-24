// 上传页逻辑：选择队伍、填写作品信息、压缩截图、提交到接口或生成提交文件
(function () {
  'use strict';
  const { S, TRACK, el, nova, photoUrl, Api, toast, initNav } = window.WJ;
  const TEAMS = window.TEAMS || [], WORKS = window.WORKS || [], AWARDS = window.AWARDS || [];
  initNav('upload');

  const awardByTeam = new Map();
  AWARDS.forEach((a) => a.teams.forEach((id) => awardByTeam.set(id, a)));
  const shortName = (team) => team.short || team.name;
  const awardLabel = (a) => (a.key === 'grand' ? a.name : a.scope.replace('赛道', '') + '赛道 ' + a.name);
  const TINT = { research: 'rgba(110,170,255,.45)', campus: 'rgba(95,227,168,.42)' };
  const NOVA_FOR = { research: 'a06', campus: 'a09' };
  const coverSrc = (w) => (w.cover ? photoUrl(w.cover) : w.images && w.images[0] ? w.images[0] : '');

  const $ = (id) => document.getElementById(id);
  const MAX_IMAGES = 8;
  let team = null, images = [], online = false, busy = false, matches = [], active = -1, lastPayload = null;
  const form = $('upload-form');

  // ---------- 提交通道 ----------
  Api.health().then((health) => {
    online = !!(health && health.api);
    const note = $('mode-note');
    note.hidden = false;
    if (online) {
      note.append('在线提交已开通。提交后负责人会尽快审核，通过后作品就会出现在展示页。');
    } else {
      note.className = 'notice warn';
      note.append('当前网站未开通在线提交。填写完成后会生成一个提交文件，请把它发送到活动群或私信', el('b', { text: S.upload.contact || '负责人' }), '。');
      if (/MicroMessenger|QQ\/|MQQBrowser/i.test(navigator.userAgent)) note.append(' 你现在处于微信 / QQ 内置浏览器，如无法下载文件，请点右上角「在浏览器中打开」。');
    }
    $('submit-hint').textContent = online ? '截图会随表单一起上传。' : '截图会随表单一起打包进提交文件。';
  });

  // ---------- 选择队伍 ----------
  const search = $('team-search'), list = $('team-list');

  function renderList() {
    list.replaceChildren(...matches.map((t, i) => el('button', { type: 'button', class: 'team-opt' + (i === active ? ' on' : ''), role: 'option', onclick: () => choose(t) }, [
      el('b', { text: t.name }),
      el('small', { text: (t.members[0] || '') + ' 等 ' + t.members.length + ' 人' }),
    ])));
    const open = matches.length > 0 && !team;
    list.classList.toggle('open', open);
    search.setAttribute('aria-expanded', String(open));
  }

  function filterTeams() {
    const q = search.value.trim().toLowerCase();
    matches = TEAMS.filter((t) => !q || t.name.toLowerCase().includes(q) || (t.short || '').toLowerCase().includes(q) || t.members.some((m) => m.includes(q))).slice(0, 80);
    active = -1;
    renderList();
  }

  function choose(t) {
    team = t;
    search.value = t.name;
    $('team-error').textContent = '';
    renderList();
    const info = $('team-info');
    info.classList.add('show');
    info.replaceChildren(el('span', { text: TRACK[t.track] + ' · ' + t.room + ' · 队员：' }), el('b', { text: t.members.join('、') }));
    $('members').value = t.members.join('，');
    const existing = WORKS.filter((w) => w.teamId === t.id && !w.secondary);
    const select = $('update-of');
    select.replaceChildren(el('option', { value: '', text: '新增一个作品' }), ...existing.map((w) => el('option', { value: w.id, text: '更新已有作品：《' + w.title + '》' })));
    $('update-wrap').hidden = existing.length === 0;
    const wanted = new URLSearchParams(location.search).get('work');
    if (wanted && existing.some((w) => w.id === wanted)) select.value = wanted;
    $('preview-block').hidden = false;
    renderCurrentPreview(t);
    if (select.value) { const w = WORKS.find((x) => x.id === select.value); if (w) prefillFromWork(w); }
    renderLivePreview();
  }

  $('update-of').addEventListener('change', () => {
    const w = WORKS.find((x) => x.id === $('update-of').value);
    if (w) prefillFromWork(w); else clearWorkForm();
    renderLivePreview();
  });

  search.addEventListener('input', () => { team = null; $('team-info').classList.remove('show'); $('preview-block').hidden = true; filterTeams(); });
  search.addEventListener('focus', filterTeams);
  search.addEventListener('keydown', (e) => {
    if (!list.classList.contains('open')) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % matches.length; renderList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + matches.length) % matches.length; renderList(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (matches.length) choose(matches[Math.max(0, active)]); }
    else if (e.key === 'Escape') list.classList.remove('open');
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.team-pick')) list.classList.remove('open'); });

  // ---------- 作品预览（当前展示 + 修改后实时预览） ----------
  let previewDlg = null;
  function previewCard(w, team) {
    const award = awardByTeam.get(team.id);
    const src = coverSrc(w);
    const cover = src
      ? el('img', { src, alt: (w.title || '作品') + ' 界面预览', loading: 'lazy', decoding: 'async' })
      : el('div', { class: 'cover-gen', style: { '--tint': TINT[team.track] } }, [nova(NOVA_FOR[team.track]), el('small', { text: '作品截图待队伍上传' })]);
    const links = (w.links || []).filter((l) => !l.broken);
    const LINK_ICON = { demo: '↗', repo: '⌥', video: '▶' };
    return el('article', { class: 'work-card', tabindex: '0', role: 'button', 'aria-label': '预览作品 ' + (w.title || ''), onclick: () => openPreview(w, team), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPreview(w, team); } } }, [
      el('div', { class: 'cover' }, [cover, el('div', { class: 'cover-badges' }, [
        el('span', { class: 'chip ' + team.track, text: TRACK[team.track].replace('赛道', '') }),
        award ? el('span', { class: 'chip award', text: award.name }) : null,
        w.submitted ? el('span', { class: 'chip new', text: '队伍上传' }) : null,
      ].filter(Boolean))]),
      el('div', { class: 'work-body' }, [
        el('h3', { text: w.title || '未填写作品名称' }),
        el('p', { text: w.tagline || '一句话介绍（待填写）' }),
        el('div', { class: 'work-foot' }, [
          el('span', { class: 'team', text: shortName(team) }),
          el('span', { class: 'work-links' }, links.map((l) => el('a', { class: 'icon-link', href: l.url, target: '_blank', rel: 'noopener noreferrer', title: l.type === 'repo' ? '开源仓库' : (l.type === 'video' ? '演示视频' : '在线体验'), onclick: (e) => e.stopPropagation() }, LINK_ICON[l.type] || '↗'))),
        ]),
      ]),
    ]);
  }

  function previewDetail(w, team) {
    const award = awardByTeam.get(team.id);
    const src = coverSrc(w);
    const shots = (w.images || []);
    const LINK_TEXT = { demo: '在线体验', repo: '开源仓库', video: '演示视频' };
    return [
      el('button', { class: 'detail-close', type: 'button', 'aria-label': '关闭', onclick: () => previewDlg.close() }, '×'),
      src ? el('div', { class: 'detail-media' }, el('img', { src, alt: (w.title || '作品') + ' 界面预览' })) : null,
      shots.length > 1 ? el('div', { class: 'detail-shots' }, shots.map((s, i) => el('button', { type: 'button', 'aria-label': '查看第 ' + (i + 1) + ' 张截图' }, el('img', { src: s, alt: '', loading: 'lazy' })))) : null,
      el('div', { class: 'detail-body' }, [
        el('div', { class: 'badges' }, [
          el('span', { class: 'chip ' + team.track, text: TRACK[team.track] }),
          award ? el('span', { class: 'chip award', text: awardLabel(award) + ' · ' + shortName(team) }) : el('span', { class: 'chip', text: shortName(team) }),
        ]),
        el('h2', { text: w.title || '未填写作品名称' }),
        el('p', { class: 'tagline', text: w.tagline || '一句话介绍（待填写）' }),
        w.summary ? el('p', { class: 'summary', text: w.summary }) : el('p', { class: 'summary', style: { color: 'var(--muted)', fontStyle: 'italic' }, text: '详细介绍（待填写）' }),
        w.highlights && w.highlights.length ? el('h3', { text: '核心功能与亮点' }) : null,
        w.highlights && w.highlights.length ? el('ul', { class: 'highlights' }, w.highlights.map((h) => el('li', { text: h }))) : null,
        w.stack && w.stack.length ? el('h3', { text: '技术实现' }) : null,
        w.stack && w.stack.length ? el('div', { class: 'tags' }, w.stack.map((s) => el('span', { class: 'chip', text: s }))) : null,
        w.links && w.links.length ? el('div', { class: 'detail-links' }, w.links.map((l) => el('a', { class: 'btn ' + (l.type === 'demo' && !l.broken ? 'btn-primary' : 'btn-dark') + ' btn-sm', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, (LINK_TEXT[l.type] || '查看链接') + (l.broken ? '（链接暂不可用）' : ' ↗')))) : null,
        w.note ? el('div', { class: 'detail-note', text: w.note }) : null,
      ]),
    ].filter(Boolean);
  }

  function openPreview(w, team) {
    if (!previewDlg) {
      previewDlg = el('dialog', { class: 'detail' });
      previewDlg.addEventListener('click', (e) => { if (e.target === previewDlg) previewDlg.close(); });
      document.body.appendChild(previewDlg);
    }
    previewDlg.replaceChildren(...previewDetail(w, team));
    previewDlg.showModal();
  }

  function renderCurrentPreview(t) {
    const box = $('preview-current');
    const cards = [];
    const seen = new Set();
    WORKS.forEach((w) => {
      if (w.teamId !== t.id) return;
      if (w.secondary || (seen.has(w.teamId) && !w.submitted)) return;
      seen.add(w.teamId);
      cards.push(w);
    });
    if (!cards.length) {
      const award = awardByTeam.get(t.id);
      box.replaceChildren(el('div', { class: 'work-card empty' }, [
        nova('b08'),
        el('strong', { text: shortName(t) }),
        el('span', {}, [TRACK[t.track] + (award ? ' · ' + award.name : '')]),
        el('em', { text: '展示材料筹备中' }),
      ]));
      return;
    }
    box.replaceChildren(...cards.map((w) => previewCard(w, t)));
  }

  function buildLiveWork() {
    const links = [];
    if ($('link-demo').value.trim()) links.push({ type: 'demo', url: $('link-demo').value.trim() });
    if ($('link-repo').value.trim()) links.push({ type: 'repo', url: $('link-repo').value.trim() });
    if ($('link-video').value.trim()) links.push({ type: 'video', url: $('link-video').value.trim() });
    return {
      title: $('title').value.trim(),
      tagline: $('tagline').value.trim(),
      summary: $('summary').value.trim(),
      highlights: splitLines($('highlights').value),
      stack: splitTokens($('stack').value),
      links,
      note: $('access-note').value.trim(),
      images: images.map((img) => img.dataUrl),
      submitted: true,
    };
  }

  function renderLivePreview() {
    const box = $('preview-live');
    if (!team) { box.replaceChildren(); return; }
    const w = buildLiveWork();
    const editingId = $('update-of').value;
    if (!images.length && editingId) {
      const existing = WORKS.find((x) => x.id === editingId);
      if (existing) { w.cover = existing.cover || ''; w.images = existing.images || []; }
    }
    box.replaceChildren(previewCard(w, team));
  }

  function prefillFromWork(w) {
    $('title').value = w.title || '';
    $('tagline').value = w.tagline || '';
    $('summary').value = w.summary || '';
    $('summary-count').textContent = String((w.summary || '').length);
    $('highlights').value = (w.highlights || []).join('\n');
    $('stack').value = (w.stack || []).join(', ');
    const find = (type) => (w.links || []).find((l) => l.type === type);
    $('link-demo').value = find('demo') ? find('demo').url : '';
    $('link-repo').value = find('repo') ? find('repo').url : '';
    $('link-video').value = find('video') ? find('video').url : '';
    $('access-note').value = w.note || '';
  }

  function clearWorkForm() {
    ['title', 'tagline', 'summary', 'highlights', 'stack', 'link-demo', 'link-repo', 'link-video', 'access-note'].forEach((id) => { $(id).value = ''; });
    $('summary-count').textContent = '0';
    images = [];
    renderShots();
  }

  ['title', 'tagline', 'summary', 'highlights', 'stack', 'link-demo', 'link-repo', 'link-video', 'access-note'].forEach((id) => $(id).addEventListener('input', renderLivePreview));

  // ---------- 截图 ----------
  function compress(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve({ name: file.name, width: w, height: h, dataUrl: canvas.toDataURL('image/jpeg', 0.85) });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  async function addFiles(files) {
    for (const file of files) {
      if (images.length >= MAX_IMAGES) { toast('最多上传 ' + MAX_IMAGES + ' 张截图', 'error'); break; }
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast('只支持 JPG / PNG / WebP 图片', 'error'); continue; }
      if (file.size > 15 * 1024 * 1024) { toast(file.name + ' 超过 15 MB', 'error'); continue; }
      try { images.push(await compress(file)); } catch (e) { toast('无法读取图片 ' + file.name, 'error'); }
    }
    renderShots();
  }

  function renderShots() {
    const box = $('shots');
    box.replaceChildren(...images.map((img, i) => el('div', { class: 'shot-item' }, [
      el('img', { src: img.dataUrl, alt: '截图 ' + (i + 1) }),
      i === 0 ? el('span', { class: 'cover-tag', text: '封面' }) : null,
      el('div', { class: 'ops' }, [
        el('button', { type: 'button', disabled: i === 0, 'aria-label': '前移', onclick: () => { [images[i - 1], images[i]] = [images[i], images[i - 1]]; renderShots(); } }, '← 前移'),
        el('button', { type: 'button', disabled: i === images.length - 1, 'aria-label': '后移', onclick: () => { [images[i + 1], images[i]] = [images[i], images[i + 1]]; renderShots(); } }, '后移 →'),
        el('button', { type: 'button', 'aria-label': '删除', onclick: () => { images.splice(i, 1); renderShots(); } }, '删除'),
      ]),
    ])));
    renderLivePreview();
  }

  const zone = $('dropzone'), fileInput = $('file-input');
  zone.addEventListener('click', () => fileInput.click());
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => { addFiles([...fileInput.files]); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach((type) => zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((type) => zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.remove('over'); }));
  zone.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files]));

  $('summary').addEventListener('input', (e) => { $('summary-count').textContent = String(e.target.value.length); });

  // ---------- 校验与提交 ----------
  const splitLines = (text) => text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 8).map((s) => s.slice(0, 120));
  const splitTokens = (text) => text.split(/[,，、;；]/).map((s) => s.trim()).filter(Boolean).slice(0, 12).map((s) => s.slice(0, 30));
  const isUrl = (text) => { try { return /^https?:$/.test(new URL(text).protocol); } catch (e) { return false; } };

  function validate() {
    if (!team) return '请先在名单中选择你的队伍。';
    if (!$('title').value.trim()) return '请填写作品名称。';
    if (!$('tagline').value.trim()) return '请填写一句话介绍。';
    for (const id of ['link-demo', 'link-repo', 'link-video']) {
      if ($(id).value.trim() && !isUrl($(id).value.trim())) return '链接需要以 http:// 或 https:// 开头，请检查「体验方式」里的地址。';
    }
    if (!$('consent').checked) return '请先勾选确认授权。';
    return '';
  }

  function buildPayload() {
    const links = [];
    if ($('link-demo').value.trim()) links.push({ type: 'demo', url: $('link-demo').value.trim() });
    if ($('link-repo').value.trim()) links.push({ type: 'repo', url: $('link-repo').value.trim() });
    if ($('link-video').value.trim()) links.push({ type: 'video', url: $('link-video').value.trim() });
    return {
      version: 1,
      teamId: team.id,
      teamName: team.name,
      updateOf: $('update-of').value || '',
      title: $('title').value.trim(),
      tagline: $('tagline').value.trim(),
      summary: $('summary').value.trim(),
      highlights: splitLines($('highlights').value),
      stack: splitTokens($('stack').value),
      members: splitTokens($('members').value),
      links,
      accessNote: $('access-note').value.trim(),
      images: images.map((img) => ({ name: img.name, width: img.width, height: img.height, dataUrl: img.dataUrl })),
      submittedAt: new Date().toISOString(),
    };
  }

  function showError(message) {
    $('error').textContent = message;
    $('error').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function showResult(sent, filename) {
    form.hidden = true;
    const box = $('result');
    box.hidden = false;
    box.replaceChildren(
      nova(sent ? 'a02' : 'a05'),
      el('h2', { text: sent ? '提交成功！' : '已生成提交文件' }),
      el('p', { text: sent ? '负责人审核通过后，作品就会出现在展示页。' : '把文件「' + filename + '」发送到活动群或私信' + (S.upload.contact || '负责人') + '，负责人会帮你更新到展示页。' }),
      el('div', { class: 'form-actions' }, [
        el('a', { class: 'btn btn-primary', href: 'index.html#works' }, '返回展示页'),
        el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => location.reload() }, '再提交一个作品'),
        sent ? null : el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => WJ.download(filename, JSON.stringify(lastPayload, null, 2)) }, '重新下载文件'),
      ].filter(Boolean)),
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const problem = validate();
    if (problem) { $('error').textContent = ''; showError(problem); return; }
    busy = true;
    const btn = $('submit-btn');
    btn.disabled = true; btn.textContent = '提交中…';
    $('error').textContent = '';
    try {
      const payload = buildPayload();
      lastPayload = payload;
      if (online) {
        await Api.request('POST', 'api/submit', payload);
        showResult(true);
      } else {
        const filename = '作品提交_' + team.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 30) + '.json';
        WJ.download(filename, JSON.stringify(payload, null, 2));
        showResult(false, filename);
      }
    } catch (err) {
      showError(err && err.message ? err.message : '提交失败，请稍后重试。');
    } finally {
      busy = false;
      btn.disabled = false; btn.textContent = '提交';
    }
  });

  // 从展示页带参数过来时，自动选中队伍
  const wanted = new URLSearchParams(location.search).get('team');
  const preset = TEAMS.find((t) => t.id === wanted);
  if (preset) choose(preset);
})();
