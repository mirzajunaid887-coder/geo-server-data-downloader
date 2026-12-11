/*
 * Disk worker for big exports. Data is written to the browser's private file system (OPFS) instead of
 * being held in memory, so a layer with millions of features needs no more RAM than a small one.
 * Dedicated worker + synchronous access handles = works in Chrome, Edge, Firefox and Safari.
 * Messages in:  { id, op, ...args }      Messages out: { id, ok, result | error }
 *
 * Jobs are folders. "job-<time>-<random>" folders are throw-away (removed after 2 hours).
 * "resume-<key>" folders belong to a download that can be paused and resumed: they keep a ckpt.json
 * checkpoint and are kept for 7 days (finished ones, marked with done.json, for 2 hours).
 */
var jobDir = null;
var handles = {};

async function openHandle(name, create) {
  if (handles[name]) return handles[name];
  var fh = await jobDir.getFileHandle(name, { create: create !== false });
  handles[name] = await fh.createSyncAccessHandle();
  return handles[name];
}

async function lastModified(dir, name) {
  try {
    var fh = await dir.getFileHandle(name);
    return (await fh.getFile()).lastModified;
  } catch (e) { return null; }
}

async function dropOldJobs(root) {
  // Remove leftovers of earlier exports so temporary files never pile up.
  var base = await root.getDirectoryHandle('gdd-export', { create: true });
  var names = [];
  for await (var entry of base.entries()) names.push(entry[0]);
  for (var i = 0; i < names.length; i++) {
    var nm = names[i];
    var m = /^job-(\d+)-/.exec(nm);
    try {
      if (m) {
        if (Date.now() - Number(m[1]) > 2 * 3600 * 1000) await base.removeEntry(nm, { recursive: true });
      } else if (/^resume-/.test(nm)) {
        var d = await base.getDirectoryHandle(nm);
        var done = await lastModified(d, 'done.json');
        var ck = await lastModified(d, 'ckpt.json');
        var age = done !== null ? Date.now() - done : ck !== null ? Date.now() - ck : null;
        var limit = done !== null ? 2 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
        if (age !== null && age > limit) await base.removeEntry(nm, { recursive: true });
      }
    } catch (e) { /* in use by another tab, or already gone */ }
  }
  return base;
}

function closeAll() {
  Object.keys(handles).forEach(function (k) { try { handles[k].close(); } catch (e0) { /* ignore */ } delete handles[k]; });
}

self.onmessage = async function (e) {
  var m = e.data;
  try {
    var result = null;
    var transfer = [];
    if (m.op === 'init') {
      var root = await navigator.storage.getDirectory();
      var base = await dropOldJobs(root);
      if (m.job) {
        // a named job that can be resumed
        var existed = false;
        try { jobDir = await base.getDirectoryHandle(m.job); existed = true; } catch (e5) { if (!m.peek) jobDir = await base.getDirectoryHandle(m.job, { create: true }); }
        result = { job: m.job, existed: existed };
      } else {
        var job = 'job-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
        jobDir = await base.getDirectoryHandle(job, { create: true });
        result = { job: job, existed: false };
      }
    } else if (m.op === 'write') {
      var h = await openHandle(m.name, true);
      var n = h.write(m.buf, { at: m.at });
      // A short write means the browser ran out of storage. Never ignore it: the file would silently be cut off.
      if (n !== m.buf.byteLength) {
        var qe = new Error('The browser ran out of storage space.');
        qe.name = 'QuotaExceededError';
        throw qe;
      }
      result = n;
    } else if (m.op === 'read') {
      var hr = await openHandle(m.name, false);
      var size = hr.getSize();
      var len = Math.max(0, Math.min(m.len, size - m.at));
      var out = new Uint8Array(len);
      if (len) hr.read(out, { at: m.at });
      result = out.buffer;
      transfer = [out.buffer];
    } else if (m.op === 'size') {
      result = (await openHandle(m.name, false)).getSize();
    } else if (m.op === 'truncate') {
      var ht = await openHandle(m.name, true);
      ht.truncate(m.size);
      ht.flush();
      result = true;
    } else if (m.op === 'flush') {
      Object.keys(handles).forEach(function (k) { handles[k].flush(); });
      result = true;
    } else if (m.op === 'putText') {
      // whole small file (the checkpoint), replaced in one go
      var hp = await openHandle(m.name, true);
      var bytes = new TextEncoder().encode(m.text);
      hp.truncate(0);
      var wn = hp.write(bytes, { at: 0 });
      if (wn !== bytes.byteLength) { var qe2 = new Error('The browser ran out of storage space.'); qe2.name = 'QuotaExceededError'; throw qe2; }
      hp.flush();
      result = true;
    } else if (m.op === 'getText') {
      try {
        var hg = await openHandle(m.name, false);
        var sz = hg.getSize();
        var buf = new Uint8Array(sz);
        if (sz) hg.read(buf, { at: 0 });
        result = new TextDecoder().decode(buf);
      } catch (e6) { result = null; }
    } else if (m.op === 'sizes') {
      // sizes of several files, 0 when missing
      result = {};
      for (var si = 0; si < m.names.length; si++) {
        try { result[m.names[si]] = (await openHandle(m.names[si], false)).getSize(); } catch (e7) { result[m.names[si]] = 0; }
      }
    } else if (m.op === 'close') {
      if (handles[m.name]) { handles[m.name].flush(); handles[m.name].close(); delete handles[m.name]; }
      result = true;
    } else if (m.op === 'drop') {
      // delete this whole job (used when an export fails or is cancelled and should not be kept)
      closeAll();
      var rootD = await navigator.storage.getDirectory();
      var baseD = await rootD.getDirectoryHandle('gdd-export', { create: true });
      try { await baseD.removeEntry(m.job, { recursive: true }); } catch (e4) { /* already gone */ }
      result = true;
    } else if (m.op === 'remove') {
      if (handles[m.name]) { try { handles[m.name].close(); } catch (e2) { /* ignore */ } delete handles[m.name]; }
      try { await jobDir.removeEntry(m.name); } catch (e3) { /* already gone */ }
      result = true;
    } else if (m.op === 'release') {
      // close every handle but keep the files (pause)
      Object.keys(handles).forEach(function (k) { try { handles[k].flush(); handles[k].close(); } catch (e8) { /* ignore */ } delete handles[k]; });
      result = true;
    } else {
      throw new Error('Unknown storage operation: ' + m.op);
    }
    self.postMessage({ id: m.id, ok: true, result: result }, transfer);
  } catch (err) {
    var name = err && err.name ? err.name + ': ' : '';
    self.postMessage({ id: m.id, ok: false, error: name + (err && err.message ? err.message : String(err)) });
  }
};
