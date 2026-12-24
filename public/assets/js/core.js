// 全站公共脚本：配置、DOM 工具、Nova 表情、接口封装、导航与通用交互
(function () {
  'use strict';

  const S = window.SITE_CONFIG || {};
  const TRACK = { research: '科研学习赛道', campus: '校园生活赛道' };
  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 极简 DOM 构建器：el('div', { class: 'x', onclick: fn, dataset: {...} }, [children | 'text'])
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else node.setAttribute(k, v === true ? '' : v);
      }
    }
    const add = (c) => {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    if (Array.isArray(children)) children.forEach(add); else if (children !== undefined) add(children);
    return node;
  }

  // 无界 AI Logo：默认内置 SVG；在 site.config.js 配置 logo: 'assets/img/xxx.png' 可换成图片，加载失败自动回退
  const LOGO_SVG = '<svg viewBox="0 0 80 64" aria-hidden="true"><path d="M20 32c0-11 8-17 16-17 12 0 16 17 28 17 8 0 16-6 16-17M20 32c0 11 8 17 16 17 12 0 16-17 28-17 8 0 16 6 16 17" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/></svg>';
  function logoMark() {
    const src = (S && S.logo) || '';
    if (!src) return el('span', { html: LOGO_SVG });
    return el('img', { class: 'logo-img', src, alt: '无界 AI', onerror: function () { this.replaceWith(el('span', { class: this.className, html: LOGO_SVG })); } });
  }

  // Nova 表情：nova('a05') 返回一个内联 SVG 元素
  function nova(code, className) {
    const item = (window.NOVA || {})[code] || (window.NOVA || {}).a01;
    if (!item) return el('span');
    const wrap = el('span', { class: 'nova ' + (className || ''), html: item.svg, 'aria-label': 'Nova ' + item.label, role: 'img' });
    const svg = wrap.firstChild;
    if (svg) svg.removeAttribute('title');
    return wrap;
  }

  function photoUrl(id) { return 'assets/img/' + id + '.jpg'; }

  const Api = {
    async health() {
      try {
        const res = await fetch('api/health', { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        return data && data.ok ? data : null;
      } catch (e) { return null; }
    },
    async works() {
      try {
        const res = await fetch('api/works', { cache: 'no-store' });
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data.works) ? data.works : [];
      } catch (e) { return []; }
    },
    request(method, url, body, token) {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = 'Bearer ' + token;
      return fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.message || data.error || '请求失败（' + res.status + '）');
        return data;
      });
    },
  };

  let toastTimer = 0;
  function toast(message, type) {
    let box = document.querySelector('.toast');
    if (!box) { box = el('div', { class: 'toast', role: 'status' }); document.body.appendChild(box); }
    box.textContent = message;
    box.dataset.type = type || 'info';
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 4200);
  }

  function initNav(active) {
    const header = document.querySelector('.nav');
    if (!header) return;
    header.innerHTML = '';
    const links = [['index.html#about', '活动回顾'], ['index.html#gallery', '现场瞬间'], ['index.html#works', '参赛作品'], ['index.html#awards', '获奖榜单'], ['index.html#join', '加入我们']];
    const onHome = active !== 'upload' && active !== 'admin';
    const brand = el('a', { class: 'brand', href: 'index.html' }, [el('span', { class: 'brand-mark' }, logoMark()), el('span', { class: 'brand-text' }, [el('b', { text: '无界 AI' }), el('small', { text: 'Hackathon Showcase' })])]);
    const nav = el('nav', { class: 'nav-links', id: 'nav-links' }, links.map(([href, label]) => el('a', { href: onHome ? href.replace('index.html', '') : href, text: label })));
    const toggle = el('button', { class: 'nav-toggle', type: 'button', 'aria-label': '菜单', 'aria-expanded': 'false', 'aria-controls': 'nav-links' }, el('span', { class: 'nav-toggle-icon' }));
    toggle.addEventListener('click', () => {
      const open = header.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    nav.addEventListener('click', (e) => { if (e.target.tagName === 'A') header.classList.remove('open'); });
    // 招新展示页不公开上传入口；仅上传 / 管理页提供返回链接
    const cta = (active === 'upload' || active === 'admin')
      ? el('a', { class: 'btn btn-sm btn-ghost', href: 'index.html' }, '返回展示页')
      : null;
    header.append(brand, nav, toggle, ...(cta ? [cta] : []));
    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // 滚动进入视口时淡入
  function initReveal() {
    const items = document.querySelectorAll('[data-reveal]');
    if (!items.length || REDUCED || !('IntersectionObserver' in window)) { items.forEach((n) => n.classList.add('in')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) { entry.target.classList.add('in'); io.unobserve(entry.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    items.forEach((n) => io.observe(n));
  }

  function lockScroll(lock) { document.documentElement.classList.toggle('locked', !!lock); }

  // 灯箱：浏览大图，支持键盘左右切换
  function openLightbox(items, index) {
    let cur = index, box = document.querySelector('.lightbox');
    const render = () => {
      const it = items[cur];
      box.querySelector('.lightbox-img').src = it.src;
      box.querySelector('.lightbox-img').alt = it.caption || '';
      box.querySelector('.lightbox-caption').textContent = it.caption || '';
      box.querySelector('.lightbox-credit').textContent = it.credit || '';
      box.querySelector('.lightbox-count').textContent = (cur + 1) + ' / ' + items.length;
      box.classList.toggle('single', items.length < 2);
    };
    const step = (d) => { cur = (cur + d + items.length) % items.length; render(); };
    const close = () => { box.classList.remove('show'); lockScroll(false); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
    };
    if (!box) {
      box = el('div', { class: 'lightbox', role: 'dialog', 'aria-label': '查看大图' }, [
        el('button', { class: 'lightbox-btn lightbox-close', type: 'button', 'aria-label': '关闭', onclick: close }, '×'),
        el('button', { class: 'lightbox-btn lightbox-prev', type: 'button', 'aria-label': '上一张', onclick: () => step(-1) }, '‹'),
        el('figure', {}, [el('img', { class: 'lightbox-img', alt: '' }), el('figcaption', {}, [el('div', { class: 'lightbox-caption' }), el('div', { class: 'lightbox-credit' })])]),
        el('button', { class: 'lightbox-btn lightbox-next', type: 'button', 'aria-label': '下一张', onclick: () => step(1) }, '›'),
        el('div', { class: 'lightbox-count' }),
      ]);
      box.addEventListener('click', (e) => { if (e.target === box) close(); });
      document.body.appendChild(box);
    }
    document.addEventListener('keydown', onKey);
    box.classList.add('show');
    lockScroll(true);
    render();
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  window.WJ = { S, TRACK, REDUCED, el, LOGO: LOGO_SVG, logoMark, nova, photoUrl, Api, toast, initNav, initReveal, lockScroll, openLightbox, download };
})();
