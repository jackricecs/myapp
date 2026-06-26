'use strict';

const $ = (sel) => document.querySelector(sel);
const jobsById = new Map();

async function api(path, options) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.message || `Request failed (${res.status})`);
  }
  return body;
}

function toast(message, isError) {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast${isError ? ' toast--error' : ''}`;
  setTimeout(() => el.classList.add('hidden'), 4000);
}

// ---- status -------------------------------------------------------------

async function loadStatus() {
  const statusEl = $('#status');
  try {
    const s = await api('/status');
    const select = $('#quality-select');
    select.innerHTML = '';
    for (const q of s.qualities || []) {
      const opt = document.createElement('option');
      opt.value = q.id;
      opt.textContent = q.label;
      if (q.id === s.defaultQuality) opt.selected = true;
      select.appendChild(opt);
    }
    if (s.ready) {
      statusEl.className = 'status status--ready';
      statusEl.textContent = `ready · app ${s.appId}${s.ffmpeg ? '' : ' · no ffmpeg'}`;
    } else {
      statusEl.className = 'status status--error';
      statusEl.textContent = s.error ? `not ready: ${s.error}` : 'initializing…';
    }
  } catch (err) {
    statusEl.className = 'status status--error';
    statusEl.textContent = 'server unreachable';
  }
}

// ---- search -------------------------------------------------------------

async function doSearch() {
  const query = $('#search-input').value.trim();
  const type = $('#search-type').value;
  if (!query) return;
  const results = $('#results');
  results.innerHTML = '<p class="muted">Searching…</p>';
  try {
    const data = await api(
      `/search?query=${encodeURIComponent(query)}&type=${type}&limit=25`,
    );
    const items = data.items || [];
    if (!items.length) {
      results.innerHTML = '<p class="muted">No results.</p>';
      return;
    }
    results.innerHTML = '';
    for (const item of items) {
      results.appendChild(renderResult(item, type));
    }
  } catch (err) {
    results.innerHTML = '';
    toast(err.message, true);
  }
}

function renderResult(item, type) {
  const el = document.createElement('div');
  el.className = 'result';

  const img = item.image?.small || item.image?.thumbnail || item.image || '';
  const cover = type === 'artist' ? item.image?.medium || '' : img;

  let title = item.title || item.name;
  let sub = '';
  if (type === 'album') sub = `${item.artist?.name || ''} · ${item.tracks_count || 0} tracks`;
  else if (type === 'track') sub = `${item.performer?.name || item.album?.artist?.name || ''} · ${item.album?.title || ''}`;
  else if (type === 'artist') sub = `${item.albums_count || ''} albums`;
  else if (type === 'playlist') sub = `${item.owner?.name || ''} · ${item.tracks_count || 0} tracks`;

  el.innerHTML = `
    ${cover ? `<img src="${cover}" alt="" />` : '<div class="result-img"></div>'}
    <div class="meta">
      <div class="title"></div>
      <div class="sub"></div>
    </div>
    <button class="btn btn--small">Download</button>
  `;
  el.querySelector('.title').textContent = title || '(untitled)';
  el.querySelector('.sub').textContent = sub;
  el.querySelector('button').addEventListener('click', () =>
    startDownload(`${type}:${item.id}`),
  );
  return el;
}

// ---- preview & download -------------------------------------------------

async function doPreview() {
  const reference = $('#ref-input').value.trim();
  if (!reference) return;
  const box = $('#preview');
  box.classList.remove('hidden');
  box.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const p = await api('/preview', {
      method: 'POST',
      body: JSON.stringify({ reference }),
    });
    const list = p.tracks
      .map((t) => `<li>${escapeHtml(t.title)}${t.version ? ` (${escapeHtml(t.version)})` : ''}</li>`)
      .join('');
    box.innerHTML = `
      <h3>${escapeHtml(p.title)}</h3>
      <div class="muted">${p.type} · ${p.trackCount} track(s)</div>
      <ol>${list}</ol>
    `;
  } catch (err) {
    box.innerHTML = '';
    box.classList.add('hidden');
    toast(err.message, true);
  }
}

async function startDownload(referenceOverride) {
  const reference = referenceOverride || $('#ref-input').value.trim();
  if (!reference) return;
  const quality = Number($('#quality-select').value);
  try {
    const job = await api('/downloads', {
      method: 'POST',
      body: JSON.stringify({ reference, quality }),
    });
    upsertJob(job);
    toast('Download started');
  } catch (err) {
    toast(err.message, true);
  }
}

// ---- jobs / progress ----------------------------------------------------

async function loadJobs() {
  try {
    const jobs = await api('/downloads');
    for (const job of jobs) upsertJob(job);
  } catch {
    /* ignore */
  }
}

function upsertJob(job) {
  jobsById.set(job.id, job);
  renderJobs();
}

function renderJobs() {
  const container = $('#jobs');
  const jobs = [...jobsById.values()].sort((a, b) => b.createdAt - a.createdAt);
  if (!jobs.length) {
    container.innerHTML = '<p class="muted">No downloads yet.</p>';
    return;
  }
  container.innerHTML = '';
  for (const job of jobs) container.appendChild(renderJob(job));
}

function renderJob(job) {
  const pct = job.total ? Math.round((job.completed / job.total) * 100) : 0;
  const el = document.createElement('div');
  el.className = 'job';
  const tracks = (job.tracks || [])
    .map((t) => {
      const cls = t.status === 'done' ? 'ok' : t.status === 'error' ? 'err' : '';
      const right =
        t.status === 'downloading'
          ? `${t.percent}%`
          : t.status === 'done'
            ? '✓'
            : t.status === 'error'
              ? '✕'
              : '·';
      return `<div class="trk"><span>${escapeHtml(t.title)}</span><span class="${cls}">${right}</span></div>`;
    })
    .join('');
  el.innerHTML = `
    <div class="job-head">
      <span class="job-title"></span>
      <span class="badge badge--${job.status}">${job.status}</span>
    </div>
    <div class="bar"><span style="width:${pct}%"></span></div>
    <div class="job-sub">
      <span>${job.completed}/${job.total} tracks</span>
      <span>${job.error ? escapeHtml(job.error) : ''}</span>
    </div>
    <div class="tracklist">${tracks}</div>
  `;
  el.querySelector('.job-title').textContent = job.title || job.reference;
  return el;
}

function subscribeEvents() {
  const source = new EventSource('/api/events');
  source.onmessage = (e) => {
    try {
      upsertJob(JSON.parse(e.data));
    } catch {
      /* ignore */
    }
  };
  source.onerror = () => {
    // EventSource auto-reconnects; nothing to do.
  };
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

// ---- wire up ------------------------------------------------------------

$('#search-btn').addEventListener('click', doSearch);
$('#search-input').addEventListener('keydown', (e) => e.key === 'Enter' && doSearch());
$('#preview-btn').addEventListener('click', doPreview);
$('#download-btn').addEventListener('click', () => startDownload());
$('#ref-input').addEventListener('keydown', (e) => e.key === 'Enter' && startDownload());

loadStatus();
loadJobs();
subscribeEvents();
setInterval(loadStatus, 15000);
