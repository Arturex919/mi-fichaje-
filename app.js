/* Mi Fichaje — registro personal de horas. Vanilla JS + Bootstrap. Datos en localStorage.
   Basado en mis-horas, sin datos de ejemplo ni Excel: mapa + calendario + PDF + fichaje. */
(function () {
  'use strict';

  const KEY = 'mi-fichaje-v1';
  const SITES_KEY = KEY + '-sites';
  const GEO_KEY = KEY + '-geo';
  const PROFILE_KEY = KEY + '-profile';
  const ACTIVE_KEY = KEY + '-active';
  const CURRENCY = '$';
  const QUEBEC = [45.55, -73.4];
  const PAGE_SIZE = 7;
  const DEF_PROFILE = { nombre: '', sitio: 'Trabajo', horaInicio: '09:30', horaFin: '13:30', desde: '2026-06-02' };
  const $ = (s) => document.querySelector(s);
  const ICON = {
    edit: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    del: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>'
  };

  /* ── Estado ── */
  let entries = [];
  let sites = {};
  let geoCache = {};
  let profile = { ...DEF_PROFILE };
  let activeId = '';
  let filterMonth = 'all';
  let calMonth = '';
  let search = '';
  let page = 1;
  let map, markersLayer;

  /* ── Persistencia ── */
  function boot() {
    try { profile = Object.assign({}, DEF_PROFILE, JSON.parse(localStorage.getItem(PROFILE_KEY)) || {}); } catch { profile = { ...DEF_PROFILE }; }
    try { sites = JSON.parse(localStorage.getItem(SITES_KEY)) || {}; } catch { sites = {}; }
    try { geoCache = JSON.parse(localStorage.getItem(GEO_KEY)) || {}; } catch { geoCache = {}; }
    try { entries = JSON.parse(localStorage.getItem(KEY)) || []; } catch { entries = []; }
    activeId = localStorage.getItem(ACTIVE_KEY) || '';
    if (!localStorage.getItem(KEY)) fillWeekdays(); // primera vez: rellena desde "Trabajo desde"
  }
  const saveEntries = () => localStorage.setItem(KEY, JSON.stringify(entries));
  const saveSites = () => localStorage.setItem(SITES_KEY, JSON.stringify(sites));
  const saveGeo = () => localStorage.setItem(GEO_KEY, JSON.stringify(geoCache));
  const saveProfile = () => localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));

  // Crea lunes–viernes que falten entre profile.desde y ayer, con el horario habitual
  function fillWeekdays() {
    const start = new Date(profile.desde + 'T00:00:00');
    if (isNaN(start)) return 0;
    const end = new Date(); end.setDate(end.getDate() - 1); end.setHours(23, 59, 59, 0);
    const have = new Set(entries.map((e) => e.fecha));
    let added = 0;
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const iso = toISO(d);
      if (have.has(iso)) continue;
      entries.push({
        id: uid(), fecha: iso, tipoTrabajo: profile.sitio || 'Trabajo',
        inicio: profile.horaInicio, fin: profile.horaFin, pausa: 0,
        horas: netHours(profile.horaInicio, profile.horaFin, 0),
        cantidad: 0, notas: '', lat: null, lng: null
      });
      added++;
    }
    if (added) {
      if (profile.sitio && !sites[profile.sitio]) sites[profile.sitio] = {};
      saveEntries(); saveSites();
    }
    return added;
  }

  /* ── Utilidades ── */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const esc = (s) => (s ?? '').toString().replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const normAddr = (a) => (a || '').trim().toLowerCase();
  function money(n) { return CURRENCY + num(n).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function hNum(n) { const r = Math.round(num(n) * 100) / 100; return Number.isInteger(r) ? r.toString() : r.toFixed(2); }
  function dayParts(iso) {
    const d = new Date((iso || '') + 'T00:00:00');
    if (isNaN(d)) return { d: '–', m: '' };
    return { d: d.getDate(), m: d.toLocaleDateString('es-CA', { month: 'short' }).replace('.', '') };
  }
  function dayShort(iso) {
    const d = new Date((iso || '') + 'T00:00:00');
    return isNaN(d) ? iso : d.toLocaleDateString('es-CA', { day: '2-digit', month: 'short' }).replace('.', '');
  }
  function fechaFmt(iso) {
    const d = new Date((iso || '') + 'T00:00:00');
    return isNaN(d) ? iso : d.toLocaleDateString('es-CA', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  const monthKey = (iso) => (iso || '').slice(0, 7);
  function monthLabel(key) {
    const d = new Date(key + '-01T00:00:00');
    if (isNaN(d)) return key;
    const s = d.toLocaleDateString('es-CA', { month: 'long', year: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function shiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function grossHours(inicio, fin) {
    if (!inicio || !fin) return 0;
    const [h1, m1] = inicio.split(':').map(Number);
    const [h2, m2] = fin.split(':').map(Number);
    let mins = (h2 * 60 + m2) - (h1 * 60 + m1);
    if (mins < 0) mins += 1440;
    return Math.round(mins / 60 * 100) / 100;
  }
  function netHours(inicio, fin, pausaMin) {
    return Math.max(0, Math.round((grossHours(inicio, fin) - num(pausaMin) / 60) * 100) / 100);
  }
  const normKey = (s) => (s || '').toString().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => toISO(new Date());
  const nowHM = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

  function toast(msg, type) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast-msg show' + (type ? ' ' + type : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = 'toast-msg'; }, 2600);
  }

  /* ── Sitios / ubicaciones ── */
  function knownSites() {
    return [...new Set([...Object.keys(sites), ...entries.map((e) => e.tipoTrabajo)])].filter(Boolean);
  }
  function siteLoc(name) {
    const s = sites[name];
    if (s && s.lat != null) return { lat: s.lat, lng: s.lng };
    if (s && s.address && geoCache[normAddr(s.address)]) return geoCache[normAddr(s.address)];
    return null;
  }
  function entryLoc(e) {
    if (e.lat != null && e.lng != null) return { lat: e.lat, lng: e.lng };
    return siteLoc(e.tipoTrabajo);
  }

  /* ── Filtro ── */
  function visibleEntries() {
    const q = search.trim().toLowerCase();
    return entries
      .filter((e) => filterMonth === 'all' || monthKey(e.fecha) === filterMonth)
      .filter((e) => !q || (e.tipoTrabajo + ' ' + (e.notas || '')).toLowerCase().includes(q))
      .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.inicio || '').localeCompare(a.inicio || ''));
  }

  /* ── Render ── */
  function render() { renderMonthFilter(); renderDatalist(); renderCalendar(); renderSummary(); renderList(); renderMarkers(); renderClock(); renderBrand(); }

  const renderBrand = () => { $('#brand-sub').textContent = profile.nombre || 'registro personal'; };

  function renderMonthFilter() {
    const sel = $('#filter-month');
    const set = new Set(entries.map((e) => monthKey(e.fecha)).filter(Boolean));
    if (calMonth) set.add(calMonth);
    const months = [...set].sort().reverse();
    const cur = filterMonth;
    sel.innerHTML = '<option value="all">Todos los meses</option>' +
      months.map((m) => `<option value="${m}">${monthLabel(m)}</option>`).join('');
    sel.value = (cur === 'all' || months.includes(cur)) ? cur : 'all';
    filterMonth = sel.value;
  }
  function renderDatalist() {
    $('#sites-list').innerHTML = knownSites().map((s) => `<option value="${esc(s)}"></option>`).join('');
  }
  function renderSummary() {
    const list = visibleEntries();
    const horas = list.reduce((s, e) => s + num(e.horas), 0);
    const op = list.reduce((s, e) => s + grossHours(e.inicio, e.fin), 0);
    const amount = list.reduce((s, e) => s + num(e.cantidad), 0);
    const pausa = list.reduce((s, e) => s + num(e.pausa), 0);
    const lugares = new Set(list.map((e) => e.tipoTrabajo).filter(Boolean)).size;
    $('#stat-hours').textContent = hNum(horas);
    $('#stat-op').textContent = hNum(op);
    $('#stat-amount').textContent = money(amount);
    $('#stat-jobs').textContent = list.length;
    $('#stat-places').textContent = lugares + (lugares === 1 ? ' sitio' : ' sitios');
    $('#stat-pausa').textContent = 'pausa ' + pausa + ' min';
    $('#stat-hours-foot').textContent = filterMonth === 'all' ? 'todo' : monthLabel(filterMonth);
  }

  function renderList() {
    const all = visibleEntries();
    const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    if (page > pages) page = pages;
    const slice = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    $('#empty').style.display = all.length ? 'none' : 'block';
    $('#list').innerHTML = slice.map((e) => {
      const p = dayParts(e.fecha);
      const op = grossHours(e.inicio, e.fin);
      const abierto = e.id === activeId;
      const meta = [
        abierto ? `entrada ${e.inicio} · en curso` :
          (e.inicio && e.fin) ? `${e.inicio}–${e.fin}` : (e.inicio || e.fin || 'sin horario'),
        num(e.pausa) ? `pausa ${num(e.pausa)}m` : ''
      ].filter(Boolean).join(' · ');
      return `
      <div class="entry${abierto ? ' entry-open' : ''}" data-id="${e.id}">
        <div class="entry-date"><span class="d">${p.d}</span><span class="m">${p.m}</span></div>
        <div class="entry-main">
          <div class="entry-site">${esc(e.tipoTrabajo)}</div>
          <div class="entry-meta">${esc(meta)}</div>
          <div class="entry-badges">
            <span class="badge badge-h">${hNum(e.horas)} h</span>
            ${op ? `<span class="badge badge-soft">op ${hNum(op)} h</span>` : ''}
            ${num(e.cantidad) ? `<span class="badge badge-amount">${money(e.cantidad)}</span>` : ''}
          </div>
        </div>
        <div class="entry-actions">
          <button class="icon-btn edit" title="Editar" aria-label="Editar" data-id="${e.id}">${ICON.edit}</button>
          <button class="icon-btn del" title="Borrar" aria-label="Borrar" data-id="${e.id}">${ICON.del}</button>
        </div>
      </div>`;
    }).join('');
    renderPager(all.length, pages);
  }

  function renderPager(total, pages) {
    const pg = $('#pager');
    if (pages <= 1) { pg.innerHTML = ''; return; }
    let html = `<button data-pg="prev" ${page === 1 ? 'disabled' : ''} aria-label="Anterior">‹</button>`;
    for (let i = 1; i <= pages; i++) html += `<button data-pg="${i}" class="${i === page ? 'active' : ''}">${i}</button>`;
    html += `<button data-pg="next" ${page === pages ? 'disabled' : ''} aria-label="Siguiente">›</button>`;
    html += `<span class="pg-info">${total} reg.</span>`;
    pg.innerHTML = html;
  }
  $('#pager').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const v = b.dataset.pg;
    const pages = Math.max(1, Math.ceil(visibleEntries().length / PAGE_SIZE));
    if (v === 'prev') page = Math.max(1, page - 1);
    else if (v === 'next') page = Math.min(pages, page + 1);
    else page = +v;
    renderList();
    window.scrollTo({ top: $('#list').offsetTop - 70, behavior: 'smooth' });
  });

  /* ── Fichaje entrada / salida ── */
  const activeEntry = () => entries.find((e) => e.id === activeId) || null;
  function clearActive() { activeId = ''; localStorage.removeItem(ACTIVE_KEY); }

  function renderClock() {
    const e = activeEntry();
    const btn = $('#btn-clock'), info = $('#clock-info');
    if (e) {
      btn.textContent = '■ Salir';
      btn.className = 'btn btn-danger btn-clock';
      const mins = Math.round(grossHours(e.inicio, nowHM()) * 60);
      info.innerHTML = `Trabajando desde <b>${esc(e.inicio)}</b> · ${Math.floor(mins / 60)}h ${mins % 60}m`;
    } else {
      btn.textContent = '▶ Iniciar jornada';
      btn.className = 'btn btn-urg btn-clock';
      info.textContent = 'Horario habitual ' + profile.horaInicio + '–' + profile.horaFin;
    }
  }

  $('#btn-clock').addEventListener('click', () => {
    const e = activeEntry();
    if (!e) {
      const entry = {
        id: uid(), fecha: today(), tipoTrabajo: profile.sitio || 'Trabajo',
        inicio: nowHM(), fin: '', pausa: 0, horas: 0, cantidad: 0, notas: '', lat: null, lng: null
      };
      entries.push(entry);
      activeId = entry.id; localStorage.setItem(ACTIVE_KEY, activeId);
      if (entry.tipoTrabajo && !sites[entry.tipoTrabajo]) { sites[entry.tipoTrabajo] = {}; saveSites(); }
      saveEntries(); page = 1; render();
      toast('Entrada ' + entry.inicio, 'ok');
      // ubicación best-effort: si no hay permiso GPS, el registro queda igual
      if (navigator.geolocation) navigator.geolocation.getCurrentPosition((pos) => {
        entry.lat = pos.coords.latitude; entry.lng = pos.coords.longitude;
        saveEntries(); renderMarkers();
      }, () => {}, { enableHighAccuracy: true, timeout: 8000 });
    } else {
      e.fin = nowHM();
      e.horas = netHours(e.inicio, e.fin, e.pausa);
      clearActive();
      saveEntries(); render();
      toast('Salida ' + e.fin + ' · ' + hNum(e.horas) + ' h', 'ok');
    }
  });
  setInterval(() => { if (activeId) renderClock(); }, 30000); // refresca el "llevas Xh Ym"

  /* ── Perfil ── */
  $('#profileModal').addEventListener('show.bs.modal', () => {
    const f = $('#profile-form');
    f.nombre.value = profile.nombre; f.sitio.value = profile.sitio;
    f.hini.value = profile.horaInicio; f.hfin.value = profile.horaFin; f.desde.value = profile.desde;
  });
  $('#profile-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    profile = {
      nombre: f.nombre.value.trim(),
      sitio: f.sitio.value.trim() || 'Trabajo',
      horaInicio: f.hini.value || DEF_PROFILE.horaInicio,
      horaFin: f.hfin.value || DEF_PROFILE.horaFin,
      desde: f.desde.value || DEF_PROFILE.desde
    };
    saveProfile();
    bootstrap.Modal.getOrCreateInstance('#profileModal').hide();
    render();
    toast('Perfil guardado', 'ok');
  });
  $('#btn-fill').addEventListener('click', () => {
    // usa lo que hay en el formulario para no obligar a guardar antes
    const f = $('#profile-form');
    profile = {
      nombre: f.nombre.value.trim(),
      sitio: f.sitio.value.trim() || 'Trabajo',
      horaInicio: f.hini.value || DEF_PROFILE.horaInicio,
      horaFin: f.hfin.value || DEF_PROFILE.horaFin,
      desde: f.desde.value || DEF_PROFILE.desde
    };
    saveProfile();
    const n = fillWeekdays();
    render();
    toast(n ? `Añadidos ${n} días (${profile.horaInicio}–${profile.horaFin})` : 'No falta ningún día laborable', n ? 'ok' : '');
  });

  /* ── Calendario ── */
  function renderCalendar() {
    if (!calMonth) calMonth = filterMonth !== 'all' ? filterMonth : today().slice(0, 7);
    const [y, m] = calMonth.split('-').map(Number);
    $('#cal-title').textContent = monthLabel(calMonth);
    const perDay = {};
    entries.filter((e) => monthKey(e.fecha) === calMonth).forEach((e) => {
      const d = +e.fecha.slice(8, 10); perDay[d] = (perDay[d] || 0) + num(e.horas);
    });
    const startDow = (new Date(y, m - 1, 1).getDay() + 6) % 7; // lunes=0
    const days = new Date(y, m, 0).getDate();
    const tISO = today();
    let cells = '';
    for (let i = 0; i < startDow; i++) cells += '<div class="cal-cell empty"></div>';
    for (let d = 1; d <= days; d++) {
      const iso = `${calMonth}-${String(d).padStart(2, '0')}`;
      const h = perDay[d] || 0;
      const lvl = h <= 0 ? '' : h <= 4 ? 'l1' : h <= 8 ? 'l2' : 'l3';
      const tod = iso === tISO ? ' today' : '';
      cells += `<button type="button" class="cal-cell ${lvl}${tod}" data-date="${iso}" aria-label="${dayShort(iso)}${h ? ', ' + hNum(h) + ' horas' : ''}">
        <span class="cd">${d}</span>${h > 0 ? `<span class="ch">${hNum(h)}h</span>` : ''}</button>`;
    }
    $('#cal-grid').innerHTML = cells;
  }
  $('#cal-grid').addEventListener('click', (ev) => {
    const cell = ev.target.closest('.cal-cell'); if (!cell || !cell.dataset.date) return;
    openNew(); $('#f-fecha').value = cell.dataset.date; entryModal().show();
  });
  $('#cal-prev').addEventListener('click', () => { calMonth = shiftMonth(calMonth, -1); filterMonth = calMonth; page = 1; render(); });
  $('#cal-next').addEventListener('click', () => { calMonth = shiftMonth(calMonth, 1); filterMonth = calMonth; page = 1; render(); });

  /* ── Mapa ── */
  function initMap() {
    map = L.map('map', { scrollWheelZoom: false }).setView(QUEBEC, 9);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    markersLayer = L.layerGroup().addTo(map);
    map.on('click', () => map.scrollWheelZoom.enable());
    const mc = document.getElementById('mapCollapse');
    if (mc) mc.addEventListener('shown.bs.collapse', () => { map.invalidateSize(); renderMarkers(); });
  }
  function pinIcon() {
    return L.divIcon({
      className: 'urg-pin',
      html: '<div style="background:#2E7D5E;width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 3px 8px rgba(0,0,0,.35);border:2px solid #fff"></div>',
      iconSize: [22, 22], iconAnchor: [11, 22], popupAnchor: [0, -20]
    });
  }
  function renderMarkers() {
    if (!markersLayer) return;
    markersLayer.clearLayers();
    const list = visibleEntries();
    const groups = {};
    list.forEach((e) => {
      const g = entryLoc(e); if (!g) return;
      const k = g.lat.toFixed(4) + ',' + g.lng.toFixed(4);
      (groups[k] = groups[k] || { g, items: [] }).items.push(e);
    });
    const bounds = []; let located = 0;
    Object.values(groups).forEach(({ g, items }) => {
      located += items.length;
      items.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
      const siteNames = [...new Set(items.map((i) => i.tipoTrabajo))];
      const title = siteNames.length === 1 ? siteNames[0] : siteNames.length + ' sitios';
      const horas = items.reduce((s, e) => s + num(e.horas), 0);
      const lines = items.slice(0, 6).map((e) =>
        `<div class="popup-row">${dayShort(e.fecha)} · ${esc(e.tipoTrabajo)} · <b>${hNum(e.horas)}h</b></div>`).join('');
      const more = items.length > 6 ? `<div class="popup-row">+${items.length - 6} más…</div>` : '';
      L.marker([g.lat, g.lng], { icon: pinIcon() }).addTo(markersLayer)
        .bindPopup(`<div class="popup-title">${esc(title)}</div>${lines}${more}` +
          `<div class="popup-row" style="margin-top:5px"><b>${hNum(horas)} h</b> · ${items.length} ${items.length === 1 ? 'visita' : 'visitas'}</div>`);
      bounds.push([g.lat, g.lng]);
    });
    $('#map-count').textContent = located + (located === 1 ? ' punto' : ' puntos');
    if (bounds.length) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
  }

  /* ── Geocodificación (Nominatim) ── */
  async function geocodeRaw(query, cacheKey, bias) {
    if (!query) return null;
    if (geoCache[cacheKey]) return geoCache[cacheKey].miss ? null : geoCache[cacheKey];
    let url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(query);
    if (bias) url += '&countrycodes=ca&viewbox=-74.3,45.95,-72.7,45.15&bounded=0';
    try {
      const res = await fetch(url, { headers: { 'Accept-Language': 'es' } });
      const data = await res.json();
      if (data && data[0]) { const g = { lat: +data[0].lat, lng: +data[0].lon }; geoCache[cacheKey] = g; saveGeo(); return g; }
      geoCache[cacheKey] = { miss: true }; saveGeo();
    } catch { /* sin red: reintenta otra vez */ }
    return null;
  }
  const geocode = (address) => geocodeRaw(address, normAddr(address), false);

  // Ubica solos los sitios que tienen registros pero no posición todavía
  let geocoding = false;
  async function geocodeSitesMissing() {
    if (geocoding) return; geocoding = true;
    const names = [...new Set(entries.map((e) => e.tipoTrabajo))].filter(Boolean)
      .filter((n) => normKey(n) !== 'trabajo') // ponytail: el nombre genérico daría un pin falso
      .filter((n) => !siteLoc(n) && !(geoCache['site:' + normKey(n)] && geoCache['site:' + normKey(n)].miss));
    let any = false;
    for (const name of names) {
      $('#map-count').textContent = 'ubicando…';
      const g = await geocodeRaw(name + ', Québec, Canada', 'site:' + normKey(name), true);
      if (g) {
        sites[name] = Object.assign({}, sites[name], { address: (sites[name] && sites[name].address) || name, lat: g.lat, lng: g.lng, auto: true });
        saveSites(); renderMarkers(); any = true;
      }
      await new Promise((r) => setTimeout(r, 1100)); // límite Nominatim ~1/seg
    }
    geocoding = false;
    renderMarkers();
    if (any) toast('Ubiqué tus sitios en el mapa (aprox.) — ajústalos en Sitios', 'ok');
  }

  /* ── Modal registro ── */
  const entryModal = () => bootstrap.Modal.getOrCreateInstance('#entryModal');
  function openNew() {
    const f = $('#entry-form'); f.reset(); f.id.value = ''; f.lat.value = ''; f.lng.value = '';
    $('#entryModalTitle').textContent = 'Nuevo registro';
    $('#f-fecha').value = today();
    $('#f-tipo').value = profile.sitio || '';
    $('#f-inicio').value = profile.horaInicio; $('#f-fin').value = profile.horaFin;
    $('#f-horas').value = netHours(profile.horaInicio, profile.horaFin, 0) || '';
    updateOpHint();
    $('#f-geo-hint').textContent = '';
  }
  function openEdit(id) {
    const e = entries.find((x) => x.id === id); if (!e) return;
    const f = $('#entry-form');
    f.id.value = e.id; f.fecha.value = e.fecha; f.tipo.value = e.tipoTrabajo;
    f.inicio.value = e.inicio || ''; f.fin.value = e.fin || '';
    f.pausa.value = e.pausa || ''; f.horas.value = e.horas || ''; f.amount.value = e.cantidad || '';
    f.notas.value = e.notas || ''; f.lat.value = e.lat != null ? e.lat : ''; f.lng.value = e.lng != null ? e.lng : '';
    $('#entryModalTitle').textContent = 'Editar registro';
    $('#f-geo-hint').textContent = e.lat != null ? 'Ubicación marcada' : '';
    updateOpHint();
    entryModal().show();
  }
  $('#btn-new').addEventListener('click', openNew);
  document.querySelector('.fab').addEventListener('click', openNew);

  function updateOpHint() { $('#f-op-hint').textContent = 'Operación: ' + hNum(grossHours($('#f-inicio').value, $('#f-fin').value)) + ' h'; }
  ['#f-inicio', '#f-fin', '#f-pausa'].forEach((sel) => $(sel).addEventListener('input', () => {
    updateOpHint();
    const net = netHours($('#f-inicio').value, $('#f-fin').value, $('#f-pausa').value);
    if (net > 0) $('#f-horas').value = net; // hora total se calcula sola
  }));

  // marcar ubicación por GPS
  $('#f-geo').addEventListener('click', () => {
    if (!navigator.geolocation) return toast('GPS no disponible', 'err');
    const hint = $('#f-geo-hint'); hint.textContent = 'Buscando…';
    navigator.geolocation.getCurrentPosition((pos) => {
      const f = $('#entry-form');
      f.lat.value = pos.coords.latitude; f.lng.value = pos.coords.longitude;
      hint.textContent = 'Ubicación marcada';
    }, () => { hint.textContent = 'No se pudo (permiso GPS)'; }, { enableHighAccuracy: true, timeout: 8000 });
  });

  $('#entry-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const tipo = f.tipo.value.trim();
    const data = {
      fecha: f.fecha.value, tipoTrabajo: tipo,
      inicio: f.inicio.value, fin: f.fin.value, pausa: num(f.pausa.value),
      horas: num(f.horas.value) || netHours(f.inicio.value, f.fin.value, f.pausa.value),
      cantidad: num(f.amount.value), notas: f.notas.value.trim(),
      lat: f.lat.value ? +f.lat.value : null, lng: f.lng.value ? +f.lng.value : null
    };
    if (f.id.value) {
      const e = entries.find((x) => x.id === f.id.value); if (e) Object.assign(e, data);
      if (f.id.value === activeId && data.fin) clearActive(); // cerró la jornada a mano
      toast('Registro actualizado', 'ok');
    } else { entries.push({ id: uid(), ...data }); page = 1; toast('Registro guardado', 'ok'); }
    if (tipo && !sites[tipo]) { sites[tipo] = {}; saveSites(); }
    saveEntries(); render(); entryModal().hide();
  });

  /* ── Lista: editar / borrar ── */
  $('#list').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.icon-btn');
    const card = ev.target.closest('.entry');
    if (btn) {
      const id = btn.dataset.id;
      if (btn.classList.contains('del')) {
        if (!confirm('¿Borrar este registro?')) return;
        entries = entries.filter((e) => e.id !== id);
        if (id === activeId) clearActive();
        saveEntries(); render(); toast('Registro borrado', '');
      } else openEdit(id);
      return;
    }
    if (card) openEdit(card.dataset.id);
  });

  /* ── Sitios y ubicaciones ── */
  function renderSites() {
    $('#sites-manager').innerHTML = knownSites().map((name) => {
      const s = sites[name] || {}; const g = siteLoc(name);
      return `<div class="site-row" data-site="${esc(name)}">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="name">${esc(name)}</span>
          ${g ? `<span class="geo-ok">ubicado${s.auto ? ' · auto' : ''}</span>` : '<span class="geo-no">sin ubicar</span>'}
        </div>
        <div class="input-group input-group-sm">
          <input class="form-control site-addr" placeholder="Dirección (ej. 123 Rue Principale, Ville, QC)" value="${esc(s.address || '')}" />
          <button class="btn btn-urg site-geo" type="button">Ubicar</button>
        </div></div>`;
    }).join('') || '<p class="text-muted small">No hay sitios todavía.</p>';
  }
  $('#sitesModal').addEventListener('shown.bs.modal', renderSites);
  $('#sites-manager').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.site-geo'); if (!btn) return;
    const row = btn.closest('.site-row'); const name = row.dataset.site;
    const addr = row.querySelector('.site-addr').value.trim();
    if (!addr) return toast('Escribe una dirección', 'err');
    btn.disabled = true; btn.textContent = '…';
    const g = await geocode(addr);
    btn.disabled = false; btn.textContent = 'Ubicar';
    if (g) { sites[name] = { address: addr, lat: g.lat, lng: g.lng }; saveSites(); renderSites(); renderMarkers(); toast(name + ' ubicado', 'ok'); }
    else toast('No encontré esa dirección', 'err');
  });

  /* ── Filtros ── */
  $('#filter-month').addEventListener('change', (e) => {
    filterMonth = e.target.value; page = 1;
    if (filterMonth !== 'all') calMonth = filterMonth;
    render();
  });
  $('#search').addEventListener('input', (e) => { search = e.target.value; page = 1; renderList(); renderSummary(); renderMarkers(); });

  $('#btn-clear').addEventListener('click', () => {
    if (!entries.length) return toast('No hay nada que borrar', '');
    if (!confirm('Borra TODOS los registros de este navegador. ¿Seguro?')) return;
    entries = []; clearActive(); saveEntries(); render(); toast('Todo borrado', '');
  });

  /* ── Exportar PDF ── */
  $('#btn-pdf').addEventListener('click', () => {
    const list = visibleEntries(); if (!list.length) return toast('Nada que exportar en este filtro', '');
    const { jsPDF } = window.jspdf; const doc = new jsPDF();
    const t = totals(list);
    doc.setFillColor(46, 125, 94); doc.rect(0, 0, 210, 26, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    doc.text('INFORME DE HORAS DE TRABAJO' + (profile.nombre ? ' — ' + profile.nombre.toUpperCase() : ''), 14, 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
    doc.text((filterMonth === 'all' ? 'Todos los registros' : monthLabel(filterMonth)) + '  ·  generado ' + new Date().toLocaleDateString('es-CA'), 14, 20);
    doc.autoTable({
      startY: 32,
      head: [['Fecha', 'Tipo de trabajo', 'Inicio', 'Fin', 'Pausa', 'Operación', 'Total', 'Cant.']],
      body: list.map((e) => [fechaFmt(e.fecha), e.tipoTrabajo, e.inicio || '', e.fin || '',
        num(e.pausa) ? num(e.pausa) + 'm' : '', hNum(grossHours(e.inicio, e.fin)) + 'h', hNum(e.horas) + 'h', num(e.cantidad) ? money(e.cantidad) : '']),
      foot: [['', 'TOTAL', '', '', t.pausa + 'm', hNum(t.op) + 'h', hNum(t.horas) + 'h', money(t.amount)]],
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: [30, 92, 69], textColor: 255 },
      footStyles: { fillColor: [240, 247, 244], textColor: [30, 92, 69], fontStyle: 'bold' },
      columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' } },
      alternateRowStyles: { fillColor: [248, 250, 249] }
    });
    doc.save(`mi-fichaje_${filterMonth === 'all' ? 'todos' : filterMonth}.pdf`);
    toast('PDF exportado', 'ok');
  });

  function totals(list) {
    return {
      horas: Math.round(list.reduce((s, e) => s + num(e.horas), 0) * 100) / 100,
      op: Math.round(list.reduce((s, e) => s + grossHours(e.inicio, e.fin), 0) * 100) / 100,
      amount: Math.round(list.reduce((s, e) => s + num(e.cantidad), 0) * 100) / 100,
      pausa: list.reduce((s, e) => s + num(e.pausa), 0)
    };
  }

  /* ── Init ── */
  function init() {
    boot();
    const months = [...new Set(entries.map((e) => monthKey(e.fecha)).filter(Boolean))].sort();
    calMonth = months.length ? months[months.length - 1] : today().slice(0, 7);
    filterMonth = months.length ? calMonth : 'all';
    initMap();
    render();
    setTimeout(() => map && map.invalidateSize(), 200);
    geocodeSitesMissing(); // pinta en el mapa los sitios con nombre real (best-effort)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
