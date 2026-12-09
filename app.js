'use strict';
const $ = id => document.getElementById(id);
const GRID_FILE = 'OSTN15_NTv2_OSGBtoETRS.gsb';
const isAndroid = /Android/i.test(navigator.userAgent);
let db, shift = null, current = null, watch = null, gpsTimer = null, urls = [], zipFile = null, zipIds = [], buildNo = 0;

/* ---------- storage ---------- */
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDB() {
  const r = indexedDB.open('footpath', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('problems', { keyPath: 'id' });
    r.result.createObjectStore('photos', { keyPath: 'id' });
  };
  return req(r);
}
// Run writes in one transaction and resolve only once they are committed.
function write(fn) {
  return new Promise((ok, no) => {
    const t = db.transaction(['problems', 'photos'], 'readwrite');
    t.oncomplete = () => ok();
    t.onabort = t.onerror = () => no(t.error);
    fn(t.objectStore('problems'), t.objectStore('photos'));
  });
}
const get = (store, key) => req(db.transaction(store).objectStore(store).get(key));
const allProblems = async () => (await req(db.transaction('problems').objectStore('problems').getAll())).sort((a, b) => a.created - b.created);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const save = p => write(s => s.put(p)).catch(fail);
const removeProblems = list => write((s, ph) => list.forEach(p => { s.delete(p.id); p.photos.forEach(id => ph.delete(id)); }));
function fail(err) { alert('Could not save on this phone: ' + (err && err.message || err) + '. Check free storage space.'); }

/* ---------- helpers ---------- */
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}
async function photoURL(id) {
  const ph = await get('photos', id);
  const u = URL.createObjectURL(new Blob([ph.data], { type: 'image/jpeg' }));
  urls.push(u);
  return u;
}
const when = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const refOf = p => p.location ? (p.location.ref || 'Outside grid') : 'No location';
function show(view, title) {
  for (const v of ['list-view', 'edit-view', 'export-view']) $(v).hidden = v !== view;
  $('title').textContent = title;
  window.scrollTo(0, 0);
}
function freeURLs() { urls.forEach(URL.revokeObjectURL); urls = []; }

/* ---------- list ---------- */
async function showList() {
  stopGPS(); current = null; zipFile = null; buildNo++; freeURLs();
  const problems = await allProblems();
  const items = await Promise.all(problems.map(async (p, i) => {
    const thumb = p.photos.length ? el('img', { src: await photoURL(p.photos[0]), alt: '' }) : el('div', { className: 'noimg' });
    const info = el('div', { className: 'info' },
      el('b', { textContent: refOf(p) }),
      el('span', { textContent: p.description || '(no description)' }),
      el('span', { className: 'muted', textContent: `#${i + 1} · ${when(p.created)} · ${p.photos.length} photo${p.photos.length === 1 ? '' : 's'}` }));
    return el('li', {}, el('button', { onclick: () => edit(p) }, thumb, info));
  }));
  $('list').replaceChildren(...items);
  $('empty').hidden = problems.length > 0;
  $('to-export').hidden = problems.length === 0;
  show('list-view', 'Footpath Problems');
}

/* ---------- location ---------- */
function showLocation(note) {
  const L = current.location;
  $('gridref').textContent = L ? (L.ref || 'Outside grid') : '— — —';
  const detail = !L ? '' : L.manual
    ? `Typed in by hand (square of ${L.precision} m). E ${L.easting}, N ${L.northing}.`
    : `Accurate to about ±${Math.round(L.accuracy)} m. E ${L.easting ?? '–'}, N ${L.northing ?? '–'}. ${L.method || ''}`;
  $('locdetail').textContent = [note, detail].filter(Boolean).join(' ');
}
function stopGPS(note) {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  clearTimeout(gpsTimer);
  watch = null;
  $('stop-gps').hidden = true;
  $('relocate').hidden = false;
  if (current) showLocation(note);
}
function startGPS() {
  stopGPS();
  if (!navigator.geolocation) return showLocation('This device cannot provide a location.');
  const p = current;
  let best = null;
  $('relocate').hidden = true;
  showLocation('Finding your position — stand still…');
  watch = navigator.geolocation.watchPosition(pos => {
    if (current !== p) return;
    const c = pos.coords;
    if (best !== null && c.accuracy > best) return;
    best = c.accuracy;
    const g = Geo.toBNG(c.latitude, c.longitude, shift);
    p.location = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, time: pos.timestamp, ...(g || {}) };
    save(p);
    $('stop-gps').hidden = false;
    if (c.accuracy <= 5) stopGPS('Location fixed.'); else showLocation('Improving accuracy — stand still…');
  }, err => {
    if (err.code === 1) stopGPS('Location permission was refused. Allow location for this app in your phone settings, then try again.');
    else showLocation('Still waiting for a GPS signal…');
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  // Stop after 30 s so a later reading taken further along the path is not used.
  gpsTimer = setTimeout(() => stopGPS(best === null ? 'No position found. Try again in a more open spot.' : 'Location fixed.'), 30000);
}

/* ---------- edit ---------- */
function edit(p, isNew) {
  stopGPS(); current = p;
  $('desc').value = p.description;
  $('manual-ref').value = '';
  $('photo-status').textContent = '';
  show('edit-view', isNew ? 'New problem' : 'Edit problem');
  showLocation();
  renderPhotos();
  if (isNew) startGPS();
}
async function renderPhotos() {
  const p = current;
  const tiles = await Promise.all(p.photos.map(async (id, i) => el('div', {},
    el('img', { src: await photoURL(id), alt: `Photo ${i + 1}` }),
    el('button', { className: 'danger', textContent: 'Remove', onclick: async () => {
      if (!confirm('Remove this photo?')) return;
      p.photos = p.photos.filter(x => x !== id);
      await write((s, ph) => { s.put(p); ph.delete(id); }).catch(fail);
      renderPhotos();
    } }))));
  if (current === p) $('photos').replaceChildren(...tiles);
}
// Resize to at most 2048 px so that archives stay small enough to email.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
    if (!blob) throw new Error('could not process image');
    return await blob.arrayBuffer();
  } finally { URL.revokeObjectURL(url); }
}
async function addPhotos(input) {
  const p = current, files = [...input.files];
  input.value = '';
  for (const f of files) {
    $('photo-status').textContent = 'Saving photo…';
    try {
      const id = uid(), data = await shrink(f);
      await write((s, ph) => { ph.put({ id, data }); p.photos.push(id); s.put(p); });
      $('photo-status').textContent = '';
    } catch (e) { $('photo-status').textContent = 'That photo could not be saved: ' + (e && e.message || e); }
    if (current === p) await renderPhotos();
  }
}

/* ---------- export ---------- */
const csvCell = v => {
  let s = String(v ?? '');
  if (/^[=+@\t\r]|^-(?!\d)/.test(s)) s = "'" + s; // stop spreadsheets running text as a formula
  return '"' + s.replace(/"/g, '""') + '"';
};
async function buildZip(problems) {
  const files = [];
  const rows = [['Folder', 'Recorded', 'Grid reference', 'Easting', 'Northing', 'GPS accuracy (m)', 'Photos', 'Description']];
  for (const [i, p] of problems.entries()) {
    const L = p.location || {}, d = new Date(p.created), two = n => String(n).padStart(2, '0');
    const folder = [String(i + 1).padStart(3, '0'), `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, (L.ref || 'no-grid-ref').replace(/ /g, '')].join('_');
    const text = [
      `Recorded: ${when(p.created)}`,
      `Grid reference: ${L.ref || 'not recorded'}`,
      `Easting, Northing: ${L.easting ?? '-'}, ${L.northing ?? '-'}`,
            `Location source: ${L.manual ? 'typed in by hand (' + L.precision + ' m square)' : L.accuracy ? 'GPS, ±' + Math.round(L.accuracy) + ' m' : '-'}`,
      `Grid conversion: ${L.method || '-'}`,
      '', 'Description:', p.description || '(none)', ''
    ].join('\r\n');
    files.push({ name: `${folder}/problem.txt`, data: text, date: d });
    for (const [j, id] of p.photos.entries()) {
      const ph = await get('photos', id);
      files.push({ name: `${folder}/photo-${j + 1}.jpg`, data: new Uint8Array(ph.data), date: d });
    }
    rows.push([folder, when(p.created), L.ref, L.easting, L.northing, L.accuracy ? Math.round(L.accuracy) : '', p.photos.length, p.description]);
  }
  files.push({ name: 'problems.csv', data: '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n' });
  const now = new Date(), two = n => String(n).padStart(2, '0');
  const name = `footpath-problems-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}.zip`;
  return new File([makeZip(files)], name, { type: 'application/zip' });
}
// The zip is built before the user taps, because sharing must start directly from a tap.
async function prepare() {
  const mine = ++buildNo;
  zipFile = null;
  $('share').disabled = $('save').disabled = true;
  $('after').hidden = true;
  const chosen = new Set([...$('choose').querySelectorAll('input:checked')].map(c => c.value));
  const problems = (await allProblems()).filter(p => chosen.has(p.id));
  if (!problems.length) { $('size').textContent = 'Nothing selected.'; return; }
  $('size').textContent = 'Preparing zip…';
  try {
    const file = await buildZip(problems);
    if (mine !== buildNo) return;
    zipFile = file; zipIds = problems.map(p => p.id);
    const mb = file.size / 1e6;
    $('size').textContent = `Zip is ${mb < 0.1 ? 'under 0.1' : mb.toFixed(1)} MB.` + (mb > 18 ? ' That may be too big to email: untick some and send in batches.' : '');
    $('fname').textContent = file.name;
    $('share').disabled = $('save').disabled = false;
  } catch (e) { $('size').textContent = 'Could not build the zip: ' + e.message; }
}
function useManual() { $('share-way').hidden = true; $('manual-way').hidden = false; }
async function showExport() {
  const problems = await allProblems();
  $('choose').replaceChildren(...problems.map(p => el('li', {}, el('label', {},
    el('input', { type: 'checkbox', value: p.id, checked: true, onchange: prepare }),
    `${refOf(p)} — ${(p.description || '(no description)').slice(0, 40)}`))));
  $('email').value = readEmail();
  $('share-way').hidden = false; $('manual-way').hidden = true;
  const probe = new File(['x'], 'a.zip', { type: 'application/zip' });
  if (isAndroid || !navigator.canShare || !navigator.canShare({ files: [probe] })) useManual();
  show('export-view', 'Export and email');
  prepare();
}
function readEmail() { try { return localStorage.getItem('email') || ''; } catch { return ''; } }
function validEmail() {
  const input = $('email');
  if (input.value.trim() && input.checkValidity()) return input.value.trim();
  alert('Enter the email address to send to.');
  input.focus();
  return null;
}
function offerDelete() {
  $('purge').textContent = `Delete the ${zipIds.length} exported problem${zipIds.length === 1 ? '' : 's'}`;
  $('after').hidden = false;
}
const subject = () => `Footpath problems (${zipIds.length}) – ${new Date().toLocaleDateString('en-GB')}`;
const body = () => `Attached is a zip file of ${zipIds.length} footpath problem report(s).`;

$('share').onclick = async () => {
  try {
    await navigator.share({ files: [zipFile], title: subject(), text: body() });
    offerDelete();
  } catch (e) {
    if (e.name !== 'AbortError') { useManual(); alert('Sharing the zip did not work here. Use the steps shown instead.'); }
  }
};
$('copy').onclick = async () => {
  const address = validEmail();
  if (!address) return;
  try { await navigator.clipboard.writeText(address); $('copy').textContent = 'Address copied ✓'; }
  catch { alert('Could not copy. Type this into the To box: ' + address); }
};
$('save').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(zipFile), download: zipFile.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  offerDelete();
};
$('draft').onclick = () => {
  const address = validEmail();
  if (address) location.href = `mailto:${encodeURIComponent(address).replace('%40', '@')}?subject=${encodeURIComponent(subject())}&body=${encodeURIComponent(body())}`;
};
$('manual').onclick = useManual;
$('email').oninput = () => { try { localStorage.setItem('email', $('email').value.trim()); } catch {} $('copy').textContent = 'Copy address'; };
$('purge').onclick = async () => {
  if (!confirm(`Has the email been sent? This permanently deletes ${zipIds.length} problem(s) and their photos from this phone.`)) return;
  await removeProblems((await allProblems()).filter(p => zipIds.includes(p.id))).catch(fail);
  showList();
};

$('new').onclick = async () => {
  const p = { id: uid(), created: Date.now(), description: '', photos: [], location: null };
  await save(p);
  edit(p, true);
};
$('desc').oninput = () => { current.description = $('desc').value; save(current); };
$('relocate').onclick = () => { if (!current.location || confirm('Replace the saved location with where you are now?')) startGPS(); };
$('stop-gps').onclick = () => stopGPS('Location fixed.');
$('photo-input').onchange = e => addPhotos(e.target);
$('set-ref').onclick = () => {
  const r = Geo.parseRef($('manual-ref').value);
  if (!r) return showLocation('That is not a valid grid reference. Use two letters then an even number of digits, e.g. SU 12345 67890.');
  stopGPS();
  current.location = { manual: true, ref: r.ref, easting: r.easting, northing: r.northing, precision: r.precision, method: 'Entered manually', time: Date.now() };
  save(current);
  $('manual-ref').value = '';
  showLocation('Grid reference set.');
};
$('manual-ref').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('set-ref').click(); } };
$('done').onclick = showList;
$('delete').onclick = async () => {
  if (!confirm('Delete this problem and its photos?')) return;
  await removeProblems([current]).catch(fail);
  showList();
};
$('to-export').onclick = showExport;
$('back').onclick = showList;

(async () => {
  try { db = await openDB(); } catch { alert('This browser will not let the app store data. Do not use private browsing.'); return; }
  navigator.storage?.persist?.();
  await showList();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  try { // optional OSTN15 file, see README
    const r = await fetch(GRID_FILE);
    if (r.ok) shift = Geo.parseNTv2(await r.arrayBuffer());
  } catch {}
})();
