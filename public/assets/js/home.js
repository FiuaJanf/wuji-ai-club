// 首页逻辑：首屏、活动回顾、现场照片、参赛作品、获奖榜单、招新
(function () {
  'use strict';
  const { S, TRACK, REDUCED, el, LOGO, logoMark, nova, photoUrl, Api, initNav, initReveal, openLightbox } = window.WJ;
  const TEAMS = window.TEAMS || [], BASE_WORKS = window.WORKS || [], AWARDS = window.AWARDS || [], GALLERY = window.GALLERY || [];

  const teamById = new Map(TEAMS.map((t) => [t.id, t]));
  const awardByTeam = new Map();
  AWARDS.forEach((a) => a.teams.forEach((id) => awardByTeam.set(id, a)));
  const RANK = { grand: 0, 'second-research': 1, 'second-campus': 1, 'third-research': 2, 'third-campus': 2, roadshow: 3 };
  const TINT = { research: 'rgba(110,170,255,.45)', campus: 'rgba(95,227,168,.42)' };
  const NOVA_FOR = { research: 'a06', campus: 'a09' };
  let works = BASE_WORKS.slice();

  const shortName = (team) => team.short || team.name;
  const awardLabel = (a) => (a.key === 'grand' ? a.name : a.scope.replace('赛道', '') + '赛道 ' + a.name);
  const primaryOfWork = (w) => w;
  const primaryForTeam = (teamId) => works.find((w) => w.teamId === teamId && !w.secondary) || null;
  const hasDemo = (w) => !!(w.links && w.links.some((l) => l.type === 'demo' && !l.broken));
  const coverSrc = (w) => (w.cover ? photoUrl(w.cover) : w.images && w.images[0] ? w.images[0] : '');

  initNav('home');

  // ---------- 首屏 ----------
  function renderHero() {
    const e = S.event;
    const stats = S.stats.map((s) => (s.from === 'works' ? Object.assign({}, s, { value: String(works.length) }) : s));
    const hero = document.getElementById('hero');
    hero.append(
      el('span', { class: 'hero-eyebrow' }, [el('span', { class: 'brand-mark' }, logoMark()), e.eyebrow, el('span', { class: 'long', text: ' · ' + e.name })]),
      el('h1', {}, [e.sloganA, el('br'), el('em', { text: e.sloganB })]),
      el('p', { class: 'hero-lead', text: e.intro }),
      el('div', { class: 'hero-meta' }, [e.dateText, e.place, '2 条赛道 · ¥4500 奖金'].map((t) => el('span', {}, [el('i'), t]))),
      el('div', { class: 'hero-actions' }, [
        el('a', { class: 'btn btn-primary btn-lg', href: '#works' }, '看看他们做了什么'),
      ]),
      nova('a06', 'float hero-nova'),
      el('div', { class: 'stats', 'aria-label': '活动数据' }, stats.map((s) => el('div', { class: 'stat' }, [el('b', { text: s.value }), el('span', { text: s.label })]))),
    );
    // 桌面端用大合影视频做背景；手机端和减少动效模式只用海报图
    if (window.matchMedia('(min-width: 760px)').matches && !REDUCED) {
      const video = el('video', { autoplay: '', muted: '', loop: '', playsinline: '', preload: 'auto', poster: 'assets/img/hero-poster.jpg' }, el('source', { src: 'assets/video/hero.mp4', type: 'video/mp4' }));
      video.addEventListener('canplay', () => video.classList.add('ready'), { once: true });
      document.getElementById('hero-media').appendChild(video);
    }
  }

  // ---------- 活动回顾 ----------
  function renderAbout() {
    const aboutKids = [
      el('span', { class: 'eyebrow', text: 'About' }),
      el('h2', { style: { margin: '10px 0 18px', fontSize: 'clamp(28px, 4.2vw, 48px)', lineHeight: '1.2', fontWeight: '900' }, text: S.about.title }),
      ...S.about.paragraphs.map((p) => el('p', { text: p })),
    ];
    if (S.about.quote) aboutKids.push(el('blockquote', { class: 'quote-band' }, [el('b', { text: S.about.quote.text }), el('span', { text: '—— ' + S.about.quote.author })]));
    aboutKids.push(el('div', { class: 'judges' }, [el('h3', { text: '评审嘉宾' }), el('ul', {}, S.judges.map((j) => el('li', {}, el('span', { class: 'chip', text: j }))))]));
    document.getElementById('about-text').append(...aboutKids);
    document.getElementById('timeline').append(...S.timeline.map((t) => el('li', { class: 'tl-item' }, [
      el('div', {}, [el('span', { class: 'tl-time', text: t.time }), el('h3', { text: t.title })]),
      el('p', { text: t.text }),
    ])));
  }

  // ---------- 现场照片 ----------
  const GROUPS = [['all', '全部'], ['build', '开发现场'], ['demo', '路演答辩'], ['judge', '评审点评'], ['break', '茶歇补给'], ['award', '颁奖时刻'], ['open', '开场分享'], ['team', '合影']];
  let galleryGroup = 'all';

  function renderGallery() {
    const thumbs = window.THUMBS || {};
    // 图片墙：颁奖时刻只保留一等奖作品照（award-1），其余颁奖合照留给下方「获奖榜单」展示，避免重复
    const GROUP_ORDER = { open: 0, break: 1, build: 2, demo: 3, judge: 4, award: 5, team: 6 };
    const visible = GALLERY
      .filter((g) => g.group !== 'award' || g.id === 'award-1')
      .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group]);
    const items = visible.map((g) => ({ src: photoUrl(g.id), caption: g.caption, credit: g.credit ? '摄影：' + g.credit : '' }));
    const grid = document.getElementById('gallery-grid');
    grid.innerHTML = '';
    visible.forEach((g, i) => {
      const wide = g.w / g.h > 1.55;
      const full = g.group === 'team'; // 大合照通栏压轴展示
      grid.appendChild(el('button', {
        class: 'shot' + (g.span ? ' span' : '') + (wide ? ' wide' : '') + (full ? ' full' : '') + (galleryGroup !== 'all' && g.group !== galleryGroup ? ' hide' : ''),
        type: 'button', 'aria-label': g.caption, style: { backgroundImage: 'url(' + g.lqip + ')' },
        onclick: () => openLightbox(items, i),
      }, el('img', { src: thumbs[g.id] || g.lqip, alt: g.caption, loading: 'lazy', decoding: 'async' })));
    });
    document.getElementById('gallery-filters').replaceChildren(...GROUPS.map(([key, label]) => el('button', { class: 'filter' + (galleryGroup === key ? ' on' : ''), type: 'button', onclick: () => { galleryGroup = key; renderGallery(); } }, label)));
  }

  function loadThumbs() {
    return new Promise((resolve) => {
      const src = window.matchMedia('(min-width: 760px)').matches ? 'data/thumbs-l.js' : 'data/thumbs-s.js';
      const script = el('script', { src });
      script.onload = () => resolve();
      script.onerror = () => resolve();
      document.head.appendChild(script);
      setTimeout(resolve, 6000); // 缩略图加载失败时退回模糊占位图
    });
  }

  // ---------- 参赛作品 ----------
  let workFilter = 'all', query = '', expanded = false;
  const PAGE_SIZE = 12;
  const FILTERS = [['all', '全部'], ['research', '科研学习赛道'], ['campus', '校园生活赛道'], ['awarded', '获奖作品'], ['demo', '可在线体验']];

  function cards() {
    const list = [];
    const seen = new Set();
    // 内置作品每队一张卡片；队伍通过上传页新提交的作品单独成卡
    works.forEach((w) => {
      if (w.secondary || (seen.has(w.teamId) && !w.submitted)) return;
      seen.add(w.teamId);
      list.push({ work: w, team: teamById.get(w.teamId) });
    });
    TEAMS.forEach((team) => { if (!seen.has(team.id)) list.push({ work: null, team }); });
    const rank = (c) => (c.work ? (awardByTeam.get(c.team.id) ? RANK[awardByTeam.get(c.team.id).key] : 5) : 9);
    return list.map((c, i) => ({ c, i })).sort((a, b) => (rank(a.c) - rank(b.c)) || (a.c.team.no - b.c.team.no) || (a.c.team.room.localeCompare(b.c.team.room))).map((x) => x.c);
  }

  function matchCard(c) {
    const team = c.team, w = c.work;
    if (workFilter === 'research' || workFilter === 'campus') { if (team.track !== workFilter) return false; }
    if (workFilter === 'awarded' && !awardByTeam.has(team.id)) return false;
    if (workFilter === 'demo' && !(w && hasDemo(w))) return false;
    if (query) {
      const hay = [w && w.title, w && w.tagline, w && w.summary, team.name, w && (w.highlights || []).join(' '), w && (w.stack || []).join(' ')].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  }

  function renderWorks() {
    const grid = document.getElementById('works-grid');
    const all = cards().filter(matchCard);
    const paging = workFilter === 'all' && !query && !expanded;
    const list = paging ? all.slice(0, PAGE_SIZE) : all;
    grid.innerHTML = '';
    list.forEach((c) => grid.appendChild(c.work ? workCard(c.work, c.team) : emptyCard(c.team)));
    if (!all.length) grid.appendChild(el('p', { class: 'empty-note', text: '没有找到匹配的作品，换个关键词试试。' }));
    else if (paging && all.length > list.length) {
      grid.appendChild(el('div', { style: { gridColumn: '1 / -1', textAlign: 'center', marginTop: '14px' } },
        el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { expanded = true; renderWorks(); } }, '查看全部 ' + all.length + ' 支队伍的作品')));
    }
    document.getElementById('works-filters').replaceChildren(...FILTERS.map(([key, label]) => el('button', { class: 'filter' + (workFilter === key ? ' on' : ''), type: 'button', onclick: () => { workFilter = key; renderWorks(); } }, label)));
    document.getElementById('works-lead').textContent = '两条赛道、' + works.length + ' 个作品。更多队伍的展示材料正在陆续补充，敬请期待。';
  }

  function workCard(w, team) {
    const award = awardByTeam.get(team.id);
    const src = coverSrc(w);
    const cover = src
      ? el('img', { src, alt: w.title + ' 界面预览', loading: 'lazy', decoding: 'async' })
      : el('div', { class: 'cover-gen', style: { '--tint': TINT[team.track] } }, [nova(NOVA_FOR[team.track]), el('small', { text: '作品截图待队伍上传' })]);
    const links = (w.links || []).filter((l) => !l.broken);
    return el('article', { class: 'work-card', tabindex: '0', role: 'button', 'aria-label': '查看作品 ' + w.title, onclick: (e) => { if (!e.target.closest('a')) openDetail(w.id); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(w.id); } } }, [
      el('div', { class: 'cover' }, [cover, el('div', { class: 'cover-badges' }, [
        el('span', { class: 'chip ' + team.track, text: TRACK[team.track].replace('赛道', '') }),
        award ? el('span', { class: 'chip award', text: award.name }) : null,
        w.submitted ? el('span', { class: 'chip new', text: '队伍上传' }) : null,
      ])]),
      el('div', { class: 'work-body' }, [
        el('h3', { text: w.title }),
        el('p', { text: w.tagline }),
        el('div', { class: 'work-foot' }, [
          el('span', { class: 'team', text: shortName(team) }),
          el('span', { class: 'work-links' }, links.map((l) => el('a', { class: 'icon-link', href: l.url, target: '_blank', rel: 'noopener noreferrer', title: l.type === 'repo' ? '开源仓库' : '在线体验', 'aria-label': (l.type === 'repo' ? '开源仓库' : '在线体验'), onclick: (e) => e.stopPropagation() }, l.type === 'repo' ? '⌥' : '↗'))),
        ]),
      ]),
    ]);
  }

  function emptyCard(team) {
    const award = awardByTeam.get(team.id);
    return el('div', { class: 'work-card empty', 'aria-label': shortName(team) + ' 作品展示材料筹备中' }, [
      nova('b08'),
      el('strong', { text: shortName(team) }),
      el('span', {}, [TRACK[team.track] + (award ? ' · ' + award.name : '')]),
      el('em', { text: '展示材料筹备中' }),
    ]);
  }

  // ---------- 作品详情 ----------
  function openDetail(id) {
    const w = works.find((x) => x.id === id);
    if (!w) return;
    const team = teamById.get(w.teamId) || { name: '队伍', track: 'research', members: [] };
    const award = awardByTeam.get(team.id);
    const siblings = works.filter((x) => x.teamId === w.teamId && x.id !== w.id);
    const src = coverSrc(w);
    const shots = (w.images || []);
    const LINK_TEXT = { demo: '在线体验', repo: '开源仓库', video: '演示视频' };
    let dlg = document.querySelector('dialog.detail');
    if (!dlg) {
      dlg = el('dialog', { class: 'detail' });
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
      document.body.appendChild(dlg);
    }
    dlg.replaceChildren(...[
      el('button', { class: 'detail-close', type: 'button', 'aria-label': '关闭', onclick: () => dlg.close() }, '×'),
      src ? el('div', { class: 'detail-media' }, el('img', { src, alt: w.title + ' 界面预览' })) : null,
      shots.length > 1 ? el('div', { class: 'detail-shots', style: { padding: '6px 6px 0' } }, shots.map((s, i) => el('button', { type: 'button', 'aria-label': '查看第 ' + (i + 1) + ' 张截图', onclick: () => openLightbox(shots.map((u) => ({ src: u, caption: w.title })), i) }, el('img', { src: s, alt: '', loading: 'lazy' })))) : null,
      el('div', { class: 'detail-body' }, [
        el('div', { class: 'badges' }, [
          el('span', { class: 'chip ' + team.track, text: TRACK[team.track] }),
          award ? el('span', { class: 'chip award', text: awardLabel(award) + ' · ' + shortName(team) }) : el('span', { class: 'chip', text: shortName(team) }),
        ]),
        el('h2', { text: w.title }),
        el('p', { class: 'tagline', text: w.tagline }),
        el('p', { class: 'summary', text: w.summary }),
        w.highlights && w.highlights.length ? el('h3', { text: '核心功能与亮点' }) : null,
        w.highlights && w.highlights.length ? el('ul', { class: 'highlights' }, w.highlights.map((h) => el('li', { text: h }))) : null,
        w.stack && w.stack.length ? el('h3', { text: '技术实现' }) : null,
        w.stack && w.stack.length ? el('div', { class: 'tags' }, w.stack.map((s) => el('span', { class: 'chip', text: s }))) : null,
        w.links && w.links.length ? el('div', { class: 'detail-links' }, w.links.map((l) => el('a', { class: 'btn ' + (l.type === 'demo' && !l.broken ? 'btn-primary' : 'btn-dark') + ' btn-sm', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, (LINK_TEXT[l.type] || '查看链接') + (l.broken ? '（链接暂不可用）' : ' ↗')))) : null,
        w.note ? el('div', { class: 'detail-note', text: w.note }) : null,
        w.brokenNote ? el('div', { class: 'detail-note', text: w.brokenNote }) : null,
        siblings.length ? el('h3', { text: '同队作品' }) : null,
        siblings.length ? el('div', { class: 'siblings' }, siblings.map((s) => el('button', { class: 'sibling', type: 'button', onclick: () => { dlg.close(); setTimeout(() => openDetail(s.id), 120); } }, [coverSrc(s) ? el('img', { src: coverSrc(s), alt: '', loading: 'lazy' }) : null, el('div', {}, [el('b', { text: s.title }), el('span', { text: s.tagline })])]))) : null,
        (S.showMembers && team.members && team.members.length)
          ? el('div', { class: 'detail-foot' }, [el('div', {}, [el('div', { text: '队员' }), el('div', { class: 'members' }, team.members.map((m) => el('i', { text: m })))])])
          : null,
      ]),
    ].filter(Boolean));
    dlg.showModal();
  }

  // ---------- 获奖榜单 ----------
  function awardPhoto(teamId) { return GALLERY.find((g) => g.team === teamId); }

  function renderAwards() {
    const box = document.getElementById('awards-list');
    box.innerHTML = '';
    const lightboxItems = GALLERY.filter((g) => g.group === 'award').map((g) => ({ src: photoUrl(g.id), caption: g.caption, credit: g.credit ? '摄影：' + g.credit : '' }));
    const grand = AWARDS.find((a) => a.key === 'grand');
    if (grand) {
      const team = teamById.get(grand.teams[0]);
      const photo = awardPhoto(team.id);
      const work = primaryForTeam(team.id);
      box.appendChild(el('div', { class: 'grand', 'data-reveal': '' }, [
        el('button', { class: 'grand-photo', type: 'button', 'aria-label': '查看颁奖照片', onclick: () => openLightbox(lightboxItems, Math.max(0, lightboxItems.findIndex((x) => photo && x.src.endsWith(photo.id + '.jpg')))) }, photo ? el('img', { src: photoUrl(photo.id), alt: photo.caption, loading: 'lazy' }) : null),
        el('div', { class: 'grand-body' }, [
          el('span', { class: 'eyebrow', text: '全场 ' + grand.name }),
          el('h3', { text: shortName(team) }),
          el('div', { class: 'prize', text: grand.prize }),
          work ? el('p', {}, ['获奖作品：', el('b', { text: work.title }), '　' + work.tagline]) : null,
          work ? el('a', { class: 'btn btn-primary btn-sm', href: '#works', onclick: (e) => { e.preventDefault(); openDetail(work.id); } }, '查看作品') : null,
        ]),
      ]));
    }
    // 同名奖项（如两条赛道的二等奖）合并成一行展示
    const groups = [];
    AWARDS.filter((a) => a.key !== 'grand').forEach((a) => {
      const g = groups.find((x) => x.name === a.name);
      if (g) g.awards.push(a); else groups.push({ name: a.name, prize: a.prize, awards: [a] });
    });
    groups.forEach((g) => {
      const multi = g.awards.length > 1;
      const entries = g.awards.flatMap((a) => a.teams.map((id) => ({ id, a })));
      box.appendChild(el('div', { class: 'award-row', 'data-reveal': '' }, [
        el('h3', {}, [multi ? g.name + ' · 每个赛道各 ' + g.awards[0].teams.length + ' 队' : g.awards[0].scope + ' · ' + g.name, g.prize ? el('small', { text: g.prize }) : null]),
        el('div', { class: 'award-grid' + (entries.length > 2 ? ' three' : '') }, entries.map(({ id, a }) => {
          const team = teamById.get(id), photo = awardPhoto(id), work = primaryForTeam(id);
          return el('button', { class: 'award-card', type: 'button', onclick: () => work && openDetail(work.id) }, [
            el('div', { class: 'ph' }, photo ? el('img', { src: photoUrl(photo.id), alt: photo.caption, loading: 'lazy' }) : null),
            el('div', { class: 'tx' }, [el('small', { text: (multi ? a.scope.replace('赛道', '') + '赛道 · ' : '') + a.name }), el('b', { text: shortName(team) }), work ? el('span', { text: work.title }) : null]),
          ]);
        })),
      ]));
    });
  }

  // ---------- 上传引导 ----------
  function renderCta() {
    document.getElementById('cta-band').append(
      el('div', {}, [el('h2', { text: '想亲手把一个想法做成产品？' }), el('p', { text: '无界 AI 长期欢迎各专业同学加入：一起办黑客松、做技术分享、打 AI for Science 竞赛。不会写代码也没关系，AI 会帮你跨出第一步。' })]),
      el('a', { class: 'btn btn-primary', href: '#join' }, '加入我们'),
      nova('a08'),
    );
  }

  // ---------- 加入我们 ----------
  function renderJoin() {
    const j = S.join || {};
    const paras = Array.isArray(j.paragraphs) ? j.paragraphs : (j.text ? [j.text] : []);
    document.getElementById('join-text').append(
      ...[
        el('span', { class: 'eyebrow', text: 'Join us' }),
        el('h2', { style: { margin: '10px 0 18px', fontSize: 'clamp(28px, 4.2vw, 48px)', lineHeight: '1.2', fontWeight: '900' }, text: j.title }),
        ...paras.map((p) => el('p', { text: p })),
        (j.perks && j.perks.length) ? el('div', { class: 'join-perks' }, j.perks.map((k) => el('span', { class: 'perk', text: '✅ ' + k }))) : null,
        el('div', { class: 'join-groups' }, (j.groups || []).map((g) => el('div', { class: 'join-group' }, [el('b', { text: g.name }), el('span', { text: g.text })]))),
        j.disclaimer ? el('p', { class: 'join-disclaimer', text: j.disclaimer }) : null,
        j.cta ? el('p', { class: 'join-cta', text: j.cta }) : null,
      ].filter(Boolean),
    );
    const card = document.getElementById('join-card');
    card.append(
      ...[
        el('h3', { text: j.qr ? '扫码进群' : '加入无界 AI' }),
        el('p', { text: j.note }),
        j.qr ? el('div', { class: 'qr-box' }, el('img', { src: j.qr, alt: j.qrCaption })) : el('div', { class: 'qr-box empty' }, [nova('b08'), '招新群二维码待上传']),
        el('p', { class: 'qr-caption', text: j.qrCaption }),
        j.closing ? el('p', { class: 'join-closing', text: j.closing }) : null,
      ].filter(Boolean),
    );
    if (j.link) card.appendChild(el('a', { class: 'btn btn-primary btn-block', href: j.link, target: '_blank', rel: 'noopener noreferrer' }, j.linkText));
    const wall = document.getElementById('stickers');
    Object.entries(window.NOVA || {}).forEach(([code, item]) => wall.appendChild(el('span', { class: 'sticker', tabindex: '0', 'aria-label': 'Nova ' + item.label }, [el('span', { html: item.svg }), el('i', { text: item.label })])));
    document.getElementById('works-nova').innerHTML = (window.NOVA || {}).a08 ? window.NOVA.a08.svg : '';
  }

  function renderFooter() {
    document.getElementById('footer').append(el('div', { class: 'wrap' }, [
      el('div', { class: 'foot-grid' }, [
        el('div', {}, [el('div', { class: 'foot-brand' }, [el('span', { class: 'brand-mark' }, logoMark()), '无界 AI']), el('p', { text: '打破专业和技术的壁垒：不管你是什么学院、有没有代码基础，都可以在这里用 AI 解决自己领域里的真问题。' })]),
        el('div', {}, [el('h4', { text: '活动信息' }), el('p', { text: S.event.dateText }), el('p', { text: S.event.place }), el('p', { text: '主办：' + S.organizer }), el('p', { text: '指导：' + S.advisor }), el('p', { text: '协办：' + S.coorganizer }), el('p', { text: '感谢：' + S.thanks })]),
        el('div', {}, [el('h4', { text: '图片来源' }), el('p', { text: '华中农业大学学通社 蒋逸菲、谭然' }), el('p', { text: '生命科学交叉学院新闻部 曾元彦' }), el('p', { text: '作品介绍由各参赛队伍提交' })]),
        (S.members && S.members.length) ? el('div', {}, [el('h4', { text: '社团成员' }), el('div', { class: 'foot-members' }, S.members.map((m) => el('span', { class: 'chip', text: m })))]) : null,
      ]),
      (S.press && S.press.length) ? el('div', { class: 'press-row' }, [el('h4', { text: '媒体报道' }), ...S.press.map((p) => el('a', { class: 'press-link', href: p.url, target: '_blank', rel: 'noopener noreferrer' }, p.name + ' ↗'))]) : null,
      el('div', { class: 'foot-end' }, [el('span', { text: '© 2026 无界人工智能创新协会' }), el('span', { text: 'Built with TRAE' })]),
    ]));
  }

  // ---------- 启动 ----------
  function renderAll() {
    renderHero();
    renderAbout();
    renderWorks();
    renderAwards();
    renderCta();
    renderJoin();
    renderFooter();
    initReveal();
  }

  renderAll();
  loadThumbs().then(renderGallery);

  const search = document.getElementById('works-search');
  let timer = 0;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { query = search.value.trim().toLowerCase(); renderWorks(); }, 160); });

  // 以 Node 服务方式部署时，合并后台已发布的队伍上传内容
  Api.works().then((list) => {
    if (!Array.isArray(list) || !list.length) return;
    const updates = new Map(), added = [];
    list.forEach((s) => {
      if (!s || !teamById.has(s.teamId)) return;
      const item = {
        id: 'sub-' + s.id, teamId: s.teamId, title: s.title || '未命名作品', tagline: s.tagline || '', summary: s.summary || '',
        highlights: Array.isArray(s.highlights) ? s.highlights : [], stack: Array.isArray(s.stack) ? s.stack : [], links: Array.isArray(s.links) ? s.links.filter((l) => l && l.url) : [],
        images: Array.isArray(s.images) ? s.images : [], submitted: true,
      };
      if (s.accessNote) item.note = s.accessNote;
      if (s.updateOf && BASE_WORKS.some((w) => w.id === s.updateOf)) updates.set(s.updateOf, Object.assign({}, BASE_WORKS.find((w) => w.id === s.updateOf), item, { id: s.updateOf }));
      else added.push(item);
    });
    works = BASE_WORKS.map((w) => updates.get(w.id) || w).concat(added);
    renderWorks();
    renderAwards();
    initReveal();
  });
})();
