(function () {
  'use strict';

  // ---------- Stockage local (uniquement sur ce téléphone) ----------
  const LS = {
    get(k, def) {
      try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); }
      catch (e) { return def; }
    },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage plein ou bloqué */ }
    },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const K_SETTINGS = 'cf.settings';   // { url, key }
  const K_DATA = 'cf.data';           // { updated, syncedAt, cartes: [...] }
  const K_FILTER = 'cf.filter';
  const K_ORDER = 'cf.order';         // clés des cartes, dans l'ordre choisi

  const $ = (sel) => document.querySelector(sel);
  const els = {
    list: $('#cards'), empty: $('#empty'), status: $('#status'),
    search: $('#search'), filters: $('#filters'),
    toolbar: $('#toolbar'), reorderBar: $('#reorder-bar'), btnReorder: $('#btn-reorder'),
    btnAlpha: $('#btn-alpha'), btnDone: $('#btn-done'),
    btnSync: $('#btn-sync'), btnSettings: $('#btn-settings'),
    viewCard: $('#view-card'), btnClose: $('#btn-close'),
    cvLogo: $('#cv-logo'), cvTitle: $('#cv-title'), cvBarcode: $('#cv-barcode'),
    cvNumber: $('#cv-number'), cvWarn: $('#cv-warn'),
    dlg: $('#dlg-settings'), form: $('#settings-form'),
    setUrl: $('#set-url'), setKey: $('#set-key'), btnClear: $('#btn-clear')
  };

  let data = LS.get(K_DATA, { cartes: [] });
  let ownerFilter = LS.get(K_FILTER, '');
  let wakeLock = null;
  let reordering = false;

  // ---------- Synchronisation avec Apps Script ----------
  async function sync() {
    const s = LS.get(K_SETTINGS, null);
    if (!s || !s.url || !s.key) { openSettings(); return; }

    setStatus('Synchronisation…');
    els.btnSync.classList.add('spin');
    els.btnSync.disabled = true;
    try {
      const url = s.url + (s.url.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(s.key) +
                  '&t=' + Date.now(); // évite un éventuel cache
      const res = await fetch(url, { redirect: 'follow', cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (!json.ok) {
        const msg = {
          unauthorized: 'Clé refusée. Vérifie la clé dans ⚙.',
          sheet_not_found: 'Onglet « Cartes » introuvable dans la Sheet.',
          secret_not_configured: 'La clé SECRET n\'est pas configurée dans Apps Script.'
        }[json.error] || ('Erreur : ' + json.error);
        throw new Error(msg);
      }
      data = { updated: json.updated, syncedAt: new Date().toISOString(), cartes: json.cartes || [] };
      LS.set(K_DATA, data);
      render();
      setStatus(data.cartes.length + ' carte(s) · synchronisé ' + fmtDate(data.syncedAt));
    } catch (e) {
      const offline = !navigator.onLine;
      setStatus((offline ? 'Hors ligne — ' : 'Échec — ') +
                (offline ? 'données locales affichées.' : e.message), true);
    } finally {
      els.btnSync.classList.remove('spin');
      els.btnSync.disabled = false;
    }
  }

  // ---------- Affichage de la liste ----------
  function render() {
    const rank = new Map(LS.get(K_ORDER, []).map((k, i) => [k, i]));
    const pos = (c) => rank.has(cardKey(c)) ? rank.get(cardKey(c)) : rank.size;
    const cartes = (data.cartes || []).slice().sort((a, b) =>
      pos(a) - pos(b) || (a.enseigne || '').localeCompare(b.enseigne || '', 'fr'));
    els.btnReorder.hidden = cartes.length < 2;

    // Filtres par titulaire
    const owners = [...new Set(cartes.map((c) => c.titulaire).filter(Boolean))].sort();
    if (ownerFilter && !owners.includes(ownerFilter)) ownerFilter = '';
    els.filters.innerHTML = '';
    if (owners.length > 1) {
      ['', ...owners].forEach((o) => {
        const b = document.createElement('button');
        b.className = 'chip' + (o === ownerFilter ? ' active' : '');
        b.textContent = o || 'Tous';
        b.onclick = () => { ownerFilter = o; LS.set(K_FILTER, o); render(); };
        els.filters.appendChild(b);
      });
    }

    const q = normalize(els.search.value);
    const shown = cartes.filter((c) => reordering ||
      (!ownerFilter || c.titulaire === ownerFilter) &&
      (!q || normalize(c.enseigne + ' ' + (c.notes || '')).includes(q)));

    els.list.innerHTML = '';
    shown.forEach((c) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'tile';
      btn.style.background = colorFor(c.enseigne || '');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = c.enseigne || '(sans nom)';
      const owner = document.createElement('span');
      owner.className = 'owner';
      owner.textContent = c.titulaire || '';
      btn.append(name, owner);
      const src = logoUrl(c.logo);
      if (src) {
        const logo = document.createElement('img');
        logo.className = 'logo';
        logo.alt = c.enseigne || '';
        logo.onload = () => { btn.removeAttribute('style'); btn.classList.add('has-logo'); };
        logo.onerror = () => logo.remove();
        logo.src = src;
        btn.appendChild(logo);
      }
      btn.onclick = () => { if (!reordering) openCard(c); };
      li.dataset.key = cardKey(c);
      li.appendChild(btn);
      if (reordering) li.appendChild(dragHandle(li, c.enseigne));
      els.list.appendChild(li);
    });

    els.empty.hidden = cartes.length > 0;
    if (!els.status.textContent && data.syncedAt) {
      setStatus(cartes.length + ' carte(s) · synchronisé ' + fmtDate(data.syncedAt));
    }
  }

  // ---------- Mode Réorganiser ----------
  function cardKey(c) {
    return [c.enseigne, c.numero, c.titulaire].map((v) => normalize(v).replace(/\s/g, '')).join('|');
  }

  function setReordering(on) {
    if (reordering === on) return;
    reordering = on;
    els.reorderBar.hidden = !on;
    els.toolbar.hidden = on;
    els.btnReorder.disabled = els.btnSync.disabled = els.btnSettings.disabled = on;
    render();
  }

  function saveOrder() {
    LS.set(K_ORDER, [...els.list.children].map((li) => li.dataset.key));
  }

  /** Place li à la position de target en déplaçant les autres cartes : li reste dans le DOM, le geste continue. */
  function moveTo(li, target) {
    const items = [...els.list.children];
    const from = items.indexOf(li), to = items.indexOf(target);
    if (from < to) items.slice(from + 1, to + 1).forEach((el) => els.list.insertBefore(el, li));
    else items.slice(to, from).reverse().forEach((el) => li.after(el));
  }

  function dragHandle(li, name) {
    const h = document.createElement('button');
    h.className = 'handle';
    h.textContent = '⠿';
    h.setAttribute('aria-label', 'Déplacer ' + (name || ''));
    h.oncontextmenu = (e) => e.preventDefault();
    h.onkeydown = (e) => {
      const step = { ArrowLeft: 'previousElementSibling', ArrowUp: 'previousElementSibling',
                     ArrowRight: 'nextElementSibling', ArrowDown: 'nextElementSibling' }[e.key];
      if (!step) return;
      e.preventDefault();
      if (li[step]) { moveTo(li, li[step]); saveOrder(); h.scrollIntoView({ block: 'nearest' }); }
    };
    h.onpointerdown = (e) => {
      if (e.button || els.list.querySelector('.dragging')) return;
      const box = li.getBoundingClientRect();
      const grabX = e.clientX - box.left, grabY = e.clientY - box.top;
      let x = e.clientX, y = e.clientY, frame = 0;
      h.setPointerCapture(e.pointerId);
      li.classList.add('dragging');

      const place = () => {
        const target = [...els.list.children].find((el) => {
          if (el === li) return false;
          const r = el.getBoundingClientRect();
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
        if (target) moveTo(li, target);
        li.style.transform = '';
        const r = li.getBoundingClientRect();
        li.style.transform = 'translate(' + (x - grabX - r.left) + 'px,' + (y - grabY - r.top) + 'px)';
      };
      const tick = () => {
        const top = els.reorderBar.getBoundingClientRect().bottom + 40;
        const bottom = window.innerHeight - 60;
        const dy = y < top ? -8 : y > bottom ? 8 : 0;
        if (dy) { window.scrollBy(0, dy); place(); }
        frame = requestAnimationFrame(tick);
      };
      const end = () => {
        cancelAnimationFrame(frame);
        h.onpointermove = h.onpointerup = h.onpointercancel = null;
        li.classList.remove('dragging');
        li.style.transform = '';
        saveOrder();
      };
      h.onpointermove = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        x = ev.clientX; y = ev.clientY; place();
      };
      h.onpointerup = h.onpointercancel = (ev) => { if (ev.pointerId === e.pointerId) end(); };
      frame = requestAnimationFrame(tick);
    };
    return h;
  }

  // ---------- Vue carte (code-barres plein écran) ----------
  function openCard(c) {
    const src = logoUrl(c.logo);
    els.cvLogo.hidden = true;
    els.cvLogo.alt = els.cvTitle.textContent = c.enseigne || '';
    els.cvTitle.hidden = !!src; // le nom ne s'affiche que sans logo
    if (src) els.cvLogo.src = src;
    else els.cvLogo.removeAttribute('src');
    els.cvWarn.hidden = true;

    let r;
    try {
      r = Barcode.encode(c.numero, c.format || guessFormat(c.numero));
    } catch (e) {
      // Repli : CODE128 accepte presque tout
      try {
        r = Barcode.encode(c.numero, 'CODE128');
        els.cvWarn.textContent = e.message + ' — affiché en CODE128.';
        els.cvWarn.hidden = false;
      } catch (e2) {
        r = null;
        els.cvWarn.textContent = e2.message;
        els.cvWarn.hidden = false;
      }
    }
    els.viewCard.hidden = false;  // visible d'abord, pour mesurer la largeur disponible
    if (r) {
      const box = els.cvBarcode.parentElement.clientWidth || window.innerWidth - 32;
      if (r.matrix) Barcode.renderQR(els.cvBarcode, r.matrix, Math.min(box, 320));
      else Barcode.renderSVG(els.cvBarcode, r.bits, { height: 60, maxWidth: box, cssHeight: 140 });
    } else els.cvBarcode.innerHTML = '';
    els.cvNumber.textContent = r ? r.text : (c.numero || '');

    history.pushState({ card: true }, '');
    keepScreenOn(true);
  }

  function closeCard() {
    if (els.viewCard.hidden) return;
    els.viewCard.hidden = true;
    keepScreenOn(false);
  }

  /** Si le format n'est pas renseigné dans la Sheet. */
  function guessFormat(n) {
    n = String(n || '').replace(/\s/g, '');
    if (/^\d{13}$/.test(n) && Barcode.eanCheckDigit(n.slice(0, 12)) === n[12]) return 'EAN13';
    if (/^\d{8}$/.test(n) && Barcode.eanCheckDigit(n.slice(0, 7)) === n[7]) return 'EAN8';
    return 'CODE128';
  }

  // Garde l'écran allumé pendant le scan (si le navigateur le permet)
  async function keepScreenOn(on) {
    try {
      if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
      else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (e) { /* non bloquant */ }
  }

  // ---------- Réglages ----------
  function openSettings() {
    const s = LS.get(K_SETTINGS, {});
    els.setUrl.value = s.url || '';
    els.setKey.value = s.key || '';
    els.dlg.showModal();
  }

  els.dlg.addEventListener('close', () => {
    if (els.dlg.returnValue !== 'save') return;
    const url = els.setUrl.value.trim();
    const key = els.setKey.value.trim();
    LS.set(K_SETTINGS, { url, key });
    sync();
  });

  els.btnClear.onclick = () => {
    if (!confirm('Effacer les réglages et les cartes de ce téléphone ?')) return;
    LS.del(K_SETTINGS); LS.del(K_DATA); LS.del(K_FILTER); LS.del(K_ORDER);
    data = { cartes: [] };
    els.dlg.close();
    setStatus('Données effacées de ce téléphone.');
    render();
  };

  // ---------- Utilitaires ----------
  function setStatus(msg, isError) {
    els.status.textContent = msg || '';
    els.status.classList.toggle('error', !!isError);
  }
  function fmtDate(iso) {
    try {
      return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }
  function normalize(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  /** Nom de fichier de la colonne Logo -> chemin dans logos/ */
  function logoUrl(file) {
    file = String(file || '').trim();
    return /^[^\/\\]+\.(png|jpe?g|webp|svg)$/i.test(file) ? 'logos/' + encodeURIComponent(file) : '';
  }
  function colorFor(name) {
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return 'hsl(' + h + ', 55%, 42%)';
  }

  // ---------- Événements ----------
  els.btnSync.onclick = sync;
  els.btnSettings.onclick = openSettings;
  els.btnClose.onclick = () => history.back();
  els.search.oninput = render;
  els.cvLogo.onload = () => {
    // Même surface visuelle pour tous : un logo carré est plus haut, un bandeau plus large
    const ratio = els.cvLogo.naturalWidth / els.cvLogo.naturalHeight || 1;
    const maxHeight = Math.min(140, window.innerHeight * 0.25);
    els.cvLogo.style.width = Math.round(Math.min(Math.sqrt(24000 * ratio), maxHeight * ratio, 320)) + 'px';
    els.cvLogo.hidden = false;
  };
  els.cvLogo.onerror = () => { els.cvLogo.hidden = true; els.cvTitle.hidden = false; };
  els.btnReorder.onclick = () => { history.pushState({ reorder: true }, ''); setReordering(true); };
  els.btnDone.onclick = () => history.back();
  els.btnAlpha.onclick = () => { LS.del(K_ORDER); render(); };
  window.addEventListener('popstate', () => { closeCard(); setReordering(false); });   // bouton retour Android
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !els.viewCard.hidden) keepScreenOn(true);
  });

  // ---------- Démarrage ----------
  render();
  if (!LS.get(K_SETTINGS, null)) {
    setStatus('Première utilisation : ouvre ⚙ pour configurer.');
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
