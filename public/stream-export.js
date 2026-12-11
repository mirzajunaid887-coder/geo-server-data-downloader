/*
 * Streaming export engine for very large layers (hundreds of thousands to millions of features).
 *
 * Nothing is held in memory: every page of features is converted and appended to a file in the
 * browser's private file system (OPFS) through a worker (opfs-worker.js). Memory use stays flat
 * (a few pages in flight) whether the layer has 50,000 or 5,000,000 features.
 *
 *   paging  : sorted object IDs -> ranges "OID >= a AND OID <= b" of up to 1000 records (fast, tiny URLs),
 *             6 requests in parallel, retries, automatic splitting when a server returns less than asked.
 *   formats : Shapefile (.zip, written by hand: .shp .shx .dbf .prj .cpg, split into parts only if a
 *             part would pass the 2 GB shapefile limit), GeoJSON, CSV (geometry as WKT).
 *   zip     : written as a stream (ZIP64 when the archive passes 4 GB).
 *
 * Every listed feature is kept: records with missing or unusable geometry are written with an empty
 * (null) geometry and all their attributes. Each page is checked against the object IDs that were asked
 * for; IDs a server skips are requested again, and whatever is still missing is reported, never hidden.
 *
 * Downloads can be cancelled and resumed: progress is checkpointed to disk (ckpt.json plus the data
 * files) in a "resume-<key>" folder, and the same download picks up where it stopped.
 *
 * Exposes window.GddStream.run(ctx), checkResume(ctx), discard(ctx). Used by export.html.
 */
(function (global) {
  'use strict';

  var enc = new TextEncoder();
  var BLOCK = 8 * 1024 * 1024;
  var CONCURRENCY = 6;
  var ZIP64_AT = 3.5e9;

  // ------------------------------------------------------------------ CRC32
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crcUpdate(crc, buf) {
    for (var i = 0, n = buf.length; i < n; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 255] ^ (crc >>> 8);
    return crc;
  }

  function friendlyError(text) {
    if (/QuotaExceeded|quota/i.test(text || '')) {
      return new Error('The browser ran out of storage space for this download. Free some disk space, or use Chrome or Edge, which allow much more storage. Layers this large need several gigabytes of temporary space.');
    }
    return new Error(text);
  }

  // ------------------------------------------------------------------ disk (OPFS worker)
  function Store() {
    var self = this;
    this.w = new Worker('/opfs-worker.js');
    this.seq = 0;
    this.pending = {};
    this.w.onmessage = function (e) {
      var m = e.data;
      var p = self.pending[m.id];
      if (!p) return;
      delete self.pending[m.id];
      if (m.ok) p.res(m.result); else p.rej(friendlyError(m.error));
    };
    this.w.onerror = function (e) {
      var err = new Error('The storage worker failed' + (e && e.message ? ': ' + e.message : '.'));
      Object.keys(self.pending).forEach(function (k) { self.pending[k].rej(err); });
      self.pending = {};
    };
  }
  Store.prototype.call = function (op, args, transfer) {
    var self = this;
    return new Promise(function (res, rej) {
      var id = ++self.seq;
      self.pending[id] = { res: res, rej: rej };
      self.w.postMessage(Object.assign({ id: id, op: op }, args || {}), transfer || []);
    });
  };

  function standalone(u8) {
    return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8 : u8.slice();
  }

  function AppendFile(store, name) { this.store = store; this.name = name; this.pos = 0; }
  AppendFile.prototype.write = async function (u8) {
    if (!u8.length) return;
    u8 = standalone(u8);
    var n = u8.length;
    await this.store.call('write', { name: this.name, at: this.pos, buf: u8 }, [u8.buffer]);
    this.pos += n;
  };

  function SeqReader(store, name) {
    this.store = store; this.name = name; this.buf = new Uint8Array(0); this.p = 0; this.pos = 0; this.eof = false;
  }
  SeqReader.prototype.avail = function () { return this.buf.length - this.p; };
  SeqReader.prototype.fill = async function (min) {
    while (this.avail() < min && !this.eof) {
      var rest = this.buf.subarray(this.p);
      var want = Math.max(min - rest.length, BLOCK);
      var ab = await this.store.call('read', { name: this.name, at: this.pos, len: want });
      var nb = new Uint8Array(ab);
      this.pos += nb.length;
      if (nb.length < want) this.eof = true;
      var merged = new Uint8Array(rest.length + nb.length);
      merged.set(rest, 0);
      merged.set(nb, rest.length);
      this.buf = merged;
      this.p = 0;
    }
  };

  // Buffered output that flushes to an async sink in large pieces.
  function Out(sink, cap) { this.b = new Uint8Array(cap || 4 * 1024 * 1024); this.n = 0; this.sink = sink; }
  Out.prototype.room = async function (n) {
    if (this.n + n > this.b.length) {
      await this.flush();
      if (n > this.b.length) this.b = new Uint8Array(n);
    }
  };
  Out.prototype.flush = async function () {
    if (this.n) { var u = this.b.slice(0, this.n); this.n = 0; await this.sink(u); }
  };

  // Growable buffer for building one page.
  function Wbuf(cap) { this.b = new Uint8Array(cap || 65536); this.n = 0; }
  Wbuf.prototype.ensure = function (extra) {
    if (this.n + extra > this.b.length) {
      var nb = new Uint8Array(Math.max(this.b.length * 2, this.n + extra));
      nb.set(this.b.subarray(0, this.n));
      this.b = nb;
    }
  };
  Wbuf.prototype.take = function () { return this.b.slice(0, this.n); };

  // ------------------------------------------------------------------ ZIP (streamed)
  function dosStamp() {
    var d = new Date();
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: (((d.getFullYear() - 1980) & 0x7f) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    };
  }

  function ZipWriter(file, zip64) { this.file = file; this.zip64 = zip64; this.entries = []; this.cur = null; this.stamp = dosStamp(); }
  ZipWriter.prototype.begin = async function (name) {
    var nm = enc.encode(name);
    var h = new Uint8Array(30 + nm.length);
    var dv = new DataView(h.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, this.zip64 ? 45 : 20, true);
    dv.setUint16(6, 0x0808, true); // data descriptor follows + UTF-8 names
    dv.setUint16(10, this.stamp.time, true);
    dv.setUint16(12, this.stamp.date, true);
    dv.setUint16(26, nm.length, true);
    h.set(nm, 30);
    this.cur = { name: nm, offset: this.file.pos, crc: 0xffffffff, size: 0 };
    await this.file.write(h);
  };
  ZipWriter.prototype.write = async function (u8) {
    this.cur.crc = crcUpdate(this.cur.crc, u8);
    this.cur.size += u8.length;
    await this.file.write(u8);
  };
  ZipWriter.prototype.end = async function () {
    var c = this.cur;
    c.crc = (c.crc ^ 0xffffffff) >>> 0;
    var d = new Uint8Array(this.zip64 ? 24 : 16);
    var dv = new DataView(d.buffer);
    dv.setUint32(0, 0x08074b50, true);
    dv.setUint32(4, c.crc, true);
    if (this.zip64) { dv.setBigUint64(8, BigInt(c.size), true); dv.setBigUint64(16, BigInt(c.size), true); }
    else { dv.setUint32(8, c.size, true); dv.setUint32(12, c.size, true); }
    await this.file.write(d);
    this.entries.push(c);
    this.cur = null;
  };
  ZipWriter.prototype.finish = async function () {
    var self = this;
    var cdStart = this.file.pos;
    var parts = [];
    var total = 0;
    this.entries.forEach(function (e) {
      var extra = self.zip64 ? 28 : 0;
      var h = new Uint8Array(46 + e.name.length + extra);
      var dv = new DataView(h.buffer);
      dv.setUint32(0, 0x02014b50, true);
      dv.setUint16(4, 45, true);
      dv.setUint16(6, self.zip64 ? 45 : 20, true);
      dv.setUint16(8, 0x0808, true);
      dv.setUint16(12, self.stamp.time, true);
      dv.setUint16(14, self.stamp.date, true);
      dv.setUint32(16, e.crc, true);
      dv.setUint16(28, e.name.length, true);
      dv.setUint16(30, extra, true);
      if (self.zip64) {
        dv.setUint32(20, 0xffffffff, true);
        dv.setUint32(24, 0xffffffff, true);
        dv.setUint32(42, 0xffffffff, true);
      } else {
        dv.setUint32(20, e.size, true);
        dv.setUint32(24, e.size, true);
        dv.setUint32(42, e.offset, true);
      }
      h.set(e.name, 46);
      if (self.zip64) {
        var o = 46 + e.name.length;
        dv.setUint16(o, 0x0001, true);
        dv.setUint16(o + 2, 24, true);
        dv.setBigUint64(o + 4, BigInt(e.size), true);
        dv.setBigUint64(o + 12, BigInt(e.size), true);
        dv.setBigUint64(o + 20, BigInt(e.offset), true);
      }
      parts.push(h);
      total += h.length;
    });
    var cd = new Uint8Array(total);
    var p = 0;
    parts.forEach(function (h) { cd.set(h, p); p += h.length; });
    var cdLen = cd.length; // read before write(): the buffer is transferred to the worker
    await this.file.write(cd);
    var n = this.entries.length;
    if (this.zip64) {
      var z = new Uint8Array(56 + 20 + 22);
      var zv = new DataView(z.buffer);
      var eocd64At = this.file.pos;
      zv.setUint32(0, 0x06064b50, true);
      zv.setBigUint64(4, BigInt(44), true);
      zv.setUint16(12, 45, true);
      zv.setUint16(14, 45, true);
      zv.setBigUint64(24, BigInt(n), true);
      zv.setBigUint64(32, BigInt(n), true);
      zv.setBigUint64(40, BigInt(cdLen), true);
      zv.setBigUint64(48, BigInt(cdStart), true);
      zv.setUint32(56, 0x07064b50, true);
      zv.setBigUint64(64, BigInt(eocd64At), true);
      zv.setUint32(72, 1, true);
      zv.setUint32(76, 0x06054b50, true);
      zv.setUint16(84, 0xffff, true);
      zv.setUint16(86, 0xffff, true);
      zv.setUint32(88, 0xffffffff, true);
      zv.setUint32(92, 0xffffffff, true);
      await this.file.write(z);
    } else {
      var e = new Uint8Array(22);
      var ev = new DataView(e.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(8, n, true);
      ev.setUint16(10, n, true);
      ev.setUint32(12, cdLen, true);
      ev.setUint32(16, cdStart, true);
      await this.file.write(e);
    }
  };

  // ------------------------------------------------------------------ fields
  var KINDS = {
    esriFieldTypeOID: { kind: 'N', int: true },
    esriFieldTypeSmallInteger: { kind: 'N', int: true },
    esriFieldTypeInteger: { kind: 'N', int: true },
    esriFieldTypeBigInteger: { kind: 'N', int: true },
    esriFieldTypeDouble: { kind: 'N', int: false },
    esriFieldTypeSingle: { kind: 'N', int: false },
    esriFieldTypeDate: { kind: 'D' },
    esriFieldTypeDateOnly: { kind: 'D' },
    esriFieldTypeString: { kind: 'C' },
    esriFieldTypeGUID: { kind: 'C' },
    esriFieldTypeGlobalID: { kind: 'C' },
    esriFieldTypeXML: { kind: 'C' },
    esriFieldTypeTimestampOffset: { kind: 'C' },
  };

  // Fields that hold no attribute value (the shape itself). Everything else is kept; unknown types are written as text.
  function isDataField(f) { return f && f.name && f.type !== 'esriFieldTypeGeometry'; }
  function kindOf(f, rawDates) {
    var k = KINDS[f.type] || { kind: 'C' };
    // Raw dates: the server sends milliseconds since 1970; keep that number as it is.
    if (rawDates && k.kind === 'D') return { kind: 'N', int: true };
    return k;
  }

  function prepFields(meta, rawDates) {
    var out = [];
    (meta || []).forEach(function (f) {
      if (!isDataField(f)) return;
      var k = kindOf(f, rawDates);
      out.push({ name: f.name, alias: f.alias || '', kind: k.kind, int: !!k.int, maxLen: 0, maxInt: 0, maxDec: 0, trunc: 0 });
    });
    return out;
  }

  function dbfNames(fields) {
    var used = {};
    return fields.map(function (f) {
      var base = f.name.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 10) || 'F';
      var n = base;
      var i = 1;
      while (used[n.toUpperCase()]) {
        var suf = '_' + i++;
        n = base.slice(0, 10 - suf.length) + suf;
      }
      used[n.toUpperCase()] = 1;
      return n;
    });
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return String(d.getUTCFullYear()).padStart(4, '0') + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate());
  }
  function realText(v) {
    if (Math.abs(v) >= 1e15) return String(Math.round(v));
    var s = String(v);
    var dot = s.indexOf('.');
    // exponent form (tiny numbers) or more than 15 decimals: write 15 decimals, the most a DBF number can carry
    if (/e/i.test(s) || (dot >= 0 && s.length - dot - 1 > 15)) s = v.toFixed(15);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  }

  // ------------------------------------------------------------------ Shapefile
  var SHAPE_TYPES = { esriGeometryPolygon: 5, esriGeometryPolyline: 3, esriGeometryPoint: 1, esriGeometryMultipoint: 8 };

  // Writes one shape record body into wb. Returns { len, box } or null when there is nothing usable.
  function writeShape(wb, g, type, box) {
    var i, j, part, pts, np;
    if (type === 1) {
      if (g.x === undefined || g.x === null || g.y === undefined || g.y === null) return 0;
      wb.ensure(20);
      var dv1 = new DataView(wb.b.buffer, wb.n, 20);
      dv1.setInt32(0, 1, true); dv1.setFloat64(4, g.x, true); dv1.setFloat64(12, g.y, true);
      box[0] = box[2] = g.x; box[1] = box[3] = g.y;
      wb.n += 20;
      return 20;
    }
    if (type === 8) {
      pts = g.points || [];
      np = pts.length;
      if (!np) return 0;
      var size8 = 40 + 16 * np;
      wb.ensure(size8);
      var dv8 = new DataView(wb.b.buffer, wb.n, size8);
      dv8.setInt32(0, 8, true); dv8.setInt32(36, np, true);
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (i = 0; i < np; i++) {
        var px = pts[i][0], py = pts[i][1];
        dv8.setFloat64(40 + 16 * i, px, true); dv8.setFloat64(48 + 16 * i, py, true);
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      }
      dv8.setFloat64(4, x0, true); dv8.setFloat64(12, y0, true); dv8.setFloat64(20, x1, true); dv8.setFloat64(28, y1, true);
      box[0] = x0; box[1] = y0; box[2] = x1; box[3] = y1;
      wb.n += size8;
      return size8;
    }
    var poly = type === 5;
    var src = poly ? g.rings : g.paths;
    if (!src) return 0;
    var keep = [];
    var nPts = 0;
    for (i = 0; i < src.length; i++) {
      part = src[i];
      if (!part) continue;
      var closeIt = poly && part.length > 0 && (part[0][0] !== part[part.length - 1][0] || part[0][1] !== part[part.length - 1][1]);
      var cnt = part.length + (closeIt ? 1 : 0);
      if (cnt < (poly ? 4 : 2)) continue;
      keep.push({ pts: part, close: closeIt, cnt: cnt });
      nPts += cnt;
    }
    if (!keep.length) return 0;
    var size = 44 + 4 * keep.length + 16 * nPts;
    wb.ensure(size);
    var dv = new DataView(wb.b.buffer, wb.n, size);
    dv.setInt32(0, type, true);
    dv.setInt32(36, keep.length, true);
    dv.setInt32(40, nPts, true);
    var xa = Infinity, ya = Infinity, xb = -Infinity, yb = -Infinity;
    var idx = 0;
    var o = 44 + 4 * keep.length;
    for (i = 0; i < keep.length; i++) {
      dv.setInt32(44 + 4 * i, idx, true);
      part = keep[i];
      for (j = 0; j < part.cnt; j++) {
        var pt = j < part.pts.length ? part.pts[j] : part.pts[0];
        var x = pt[0], y = pt[1];
        dv.setFloat64(o, x, true); dv.setFloat64(o + 8, y, true);
        o += 16;
        if (x < xa) xa = x; if (x > xb) xb = x; if (y < ya) ya = y; if (y > yb) yb = y;
      }
      idx += part.cnt;
    }
    dv.setFloat64(4, xa, true); dv.setFloat64(12, ya, true); dv.setFloat64(20, xb, true); dv.setFloat64(28, yb, true);
    box[0] = xa; box[1] = ya; box[2] = xb; box[3] = yb;
    wb.n += size;
    return size;
  }

  function shpHeader(type, fileBytes, box) {
    var h = new Uint8Array(100);
    var dv = new DataView(h.buffer);
    dv.setInt32(0, 9994, false);
    dv.setInt32(24, fileBytes / 2, false);
    dv.setInt32(28, 1000, true);
    dv.setInt32(32, type, true);
    for (var i = 0; i < 4; i++) dv.setFloat64(36 + 8 * i, box[i], true);
    return h;
  }

  function shapefileFormat(ctx, store) {
    var type = SHAPE_TYPES[ctx.info.geometryType];
    if (!type) throw new Error('Shapefile export does not support this geometry type (' + (ctx.info.geometryType || 'unknown') + '). Choose GeoJSON or CSV.');
    var fields = prepFields(ctx.info.fields, ctx.rawDates);
    if (!fields.length) throw new Error('The layer did not list any fields.');
    var N = ctx.ids.length;
    var glen = new Int32Array(N);
    var gbox = new Float64Array(4 * N);
    var count = 0;
    var nullGeom = 0;
    var geomFile = new AppendFile(store, 'geom.bin');
    var attrFile = new AppendFile(store, 'attr.bin');
    var recFile = new AppendFile(store, 'rec.bin'); // per record: shape length (4 bytes) + bounding box (4 x 8 bytes); lets a paused download resume
    var written = 0;

    function encode(features) {
      var gw = new Wbuf(Math.max(65536, features.length * 400));
      var aw = new Wbuf(Math.max(65536, features.length * fields.length * 12));
      var lens = [];
      var boxes = [];
      var nulls0 = 0;
      var box = [0, 0, 0, 0];
      for (var fi = 0; fi < features.length; fi++) {
        var feat = features[fi];
        var len = feat.geometry ? writeShape(gw, feat.geometry, type, box) : 0;
        if (!len) {
          // No usable geometry: the record is still written, as a null shape, with all its attributes.
          gw.ensure(4);
          new DataView(gw.b.buffer, gw.n, 4).setInt32(0, 0, true);
          gw.n += 4;
          len = 4;
          box[0] = box[1] = box[2] = box[3] = NaN;
          nulls0++;
        }
        lens.push(len);
        boxes.push(box[0], box[1], box[2], box[3]);
        var at = feat.attributes || {};
        for (var k = 0; k < fields.length; k++) {
          var f = fields[k];
          var v = at[f.name];
          aw.ensure(260);
          var pos = aw.n;
          if (v === null || v === undefined) { aw.b[pos] = 0; aw.n = pos + 1; continue; }
          var cellLen;
          if (f.kind === 'C') {
            var s = typeof v === 'string' ? v : String(v);
            var r = enc.encodeInto(s, aw.b.subarray(pos + 1, pos + 255));
            cellLen = r.written;
            if (r.read < s.length) f.trunc++;
            if (cellLen > f.maxLen) f.maxLen = cellLen;
          } else {
            var t;
            if (f.kind === 'D') t = typeof v === 'number' ? ymd(v) : (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10).replace(/-/g, '') : '');
            else {
              var num = typeof v === 'number' ? v : Number(v);
              t = isFinite(num) ? (f.int ? String(Math.trunc(num)) : realText(num)) : '';
              if (t) {
                var dot = t.indexOf('.');
                var il = dot < 0 ? t.length : dot;
                var dc = dot < 0 ? 0 : t.length - dot - 1;
                if (il > f.maxInt) f.maxInt = il;
                if (dc > f.maxDec) f.maxDec = dc;
              }
            }
            cellLen = t.length;
            for (var q = 0; q < cellLen; q++) aw.b[pos + 1 + q] = t.charCodeAt(q);
          }
          aw.b[pos] = cellLen;
          aw.n = pos + 1 + cellLen;
        }
      }
      return { geom: gw.take(), attr: aw.take(), lens: lens, boxes: boxes, nulls: nulls0 };
    }

    async function commit(p) {
      if (!p.lens.length) return;
      nullGeom += p.nulls;
      var rec = new Uint8Array(36 * p.lens.length);
      var rv = new DataView(rec.buffer);
      for (var ri = 0; ri < p.lens.length; ri++) {
        rv.setInt32(36 * ri, p.lens[ri], true);
        for (var bi = 0; bi < 4; bi++) rv.setFloat64(36 * ri + 4 + 8 * bi, p.boxes[4 * ri + bi], true);
      }
      await geomFile.write(p.geom);
      await attrFile.write(p.attr);
      await recFile.write(rec);
      written += p.geom.length + p.attr.length;
      for (var i = 0; i < p.lens.length; i++) {
        glen[count] = p.lens[i];
        gbox[4 * count] = p.boxes[4 * i]; gbox[4 * count + 1] = p.boxes[4 * i + 1];
        gbox[4 * count + 2] = p.boxes[4 * i + 2]; gbox[4 * count + 3] = p.boxes[4 * i + 3];
        count++;
      }
    }

    async function finish() {
      var ui = ctx.ui;
      var R = count;
      if (R === 0) throw new Error('No features were downloaded.');
      var nf = fields.length;
      var names = dbfNames(fields);
      var widths = fields.map(function (f) {
        if (f.kind === 'D') return 8;
        if (f.kind === 'N') return Math.max(1, f.maxInt + (f.maxDec > 0 ? f.maxDec + 1 : 0));
        return Math.max(1, f.maxLen);
      });
      var recLen = 1 + widths.reduce(function (a, b) { return a + b; }, 0);
      var dbfHead = 32 + 32 * nf + 1;
      var LIMIT = ctx.partBytes || 1.9e9;

      // split into parts only if a shapefile part would pass the 2 GB limit
      var parts = [];
      var start = 0;
      var shpB = 100;
      for (var i = 0; i < R; i++) {
        var add = 8 + glen[i];
        if (i > start && (shpB + add > LIMIT || dbfHead + (i - start + 1) * recLen + 1 > LIMIT)) {
          parts.push({ start: start, end: i, shpBytes: shpB });
          start = i;
          shpB = 100;
        }
        shpB += add;
      }
      parts.push({ start: start, end: R, shpBytes: shpB });
      parts.forEach(function (p) {
        var b = [Infinity, Infinity, -Infinity, -Infinity];
        for (var r = p.start; r < p.end; r++) {
          if (gbox[4 * r] < b[0]) b[0] = gbox[4 * r];
          if (gbox[4 * r + 1] < b[1]) b[1] = gbox[4 * r + 1];
          if (gbox[4 * r + 2] > b[2]) b[2] = gbox[4 * r + 2];
          if (gbox[4 * r + 3] > b[3]) b[3] = gbox[4 * r + 3];
        }
        if (b[0] === Infinity) b = [0, 0, 0, 0]; // every record of this part has an empty geometry
        p.box = b;
      });

      var prj = ctx.prjText ? enc.encode(ctx.prjText) : null;
      var cpg = enc.encode('UTF-8');
      var mapped = [];
      fields.forEach(function (f, k) { if (names[k] !== f.name) mapped.push(names[k] + ' = ' + f.name + (f.alias && f.alias !== f.name ? ' (' + f.alias + ')' : '')); });
      var mapTxt = mapped.length ? enc.encode('Shapefile field names are limited to 10 characters. Full names:\r\n' + mapped.join('\r\n') + '\r\n') : null;

      var predicted = 0;
      parts.forEach(function (p) {
        predicted += p.shpBytes + (100 + 8 * (p.end - p.start)) + (dbfHead + (p.end - p.start) * recLen + 1) + (prj ? prj.length : 0) + 5;
      });
      var zip64 = !!ctx.forceZip64 || predicted > ZIP64_AT;
      var zip = new ZipWriter(new AppendFile(store, 'export.zip'), zip64);
      var geom = new SeqReader(store, 'geom.bin');
      var attr = new SeqReader(store, 'attr.bin');
      var base = ctx.fileBase;
      var nbytes = function (u) { return zip.write(u); };

      for (var pi = 0; pi < parts.length; pi++) {
        var P = parts[pi];
        var n = P.end - P.start;
        var stem = parts.length > 1 ? base + '_part' + (pi + 1) : base;
        var label = parts.length > 1 ? ' (part ' + (pi + 1) + ' of ' + parts.length + ')' : '';

        // .shp
        ui.status('Building the shapefile' + label + ': geometry...');
        await zip.begin(stem + '.shp');
        var out = new Out(nbytes);
        await out.room(100);
        out.b.set(shpHeader(type, P.shpBytes, P.box), out.n); out.n += 100;
        for (var r = P.start; r < P.end; r++) {
          var len = glen[r];
          if (geom.avail() < len) await geom.fill(len);
          await out.room(8 + len);
          var hv = new DataView(out.b.buffer, out.n, 8);
          hv.setInt32(0, r - P.start + 1, false);
          hv.setInt32(4, len / 2, false);
          out.b.set(geom.buf.subarray(geom.p, geom.p + len), out.n + 8);
          geom.p += len;
          out.n += 8 + len;
          if (((r - P.start) & 0x3fff) === 0) ui.progress(0.86 + 0.14 * (pi + (r - P.start) / n * 0.3) / parts.length, null);
        }
        await out.flush();
        await zip.end();

        // .shx
        await zip.begin(stem + '.shx');
        out = new Out(nbytes);
        await out.room(100);
        out.b.set(shpHeader(type, 100 + 8 * n, P.box), out.n); out.n += 100;
        var words = 50;
        for (r = P.start; r < P.end; r++) {
          await out.room(8);
          var xv = new DataView(out.b.buffer, out.n, 8);
          xv.setInt32(0, words, false);
          xv.setInt32(4, glen[r] / 2, false);
          out.n += 8;
          words += (8 + glen[r]) / 2;
        }
        await out.flush();
        await zip.end();

        // .dbf
        ui.status('Building the shapefile' + label + ': attribute table...');
        await zip.begin(stem + '.dbf');
        out = new Out(nbytes);
        await out.room(dbfHead);
        var now = new Date();
        var dh = new DataView(out.b.buffer, out.n, dbfHead);
        out.b.fill(0, out.n, out.n + dbfHead);
        dh.setUint8(0, 3); dh.setUint8(1, now.getFullYear() - 1900); dh.setUint8(2, now.getMonth() + 1); dh.setUint8(3, now.getDate());
        dh.setUint32(4, n, true); dh.setUint16(8, dbfHead, true); dh.setUint16(10, recLen, true);
        for (var fk = 0; fk < nf; fk++) {
          var fo = 32 + 32 * fk;
          for (var ci = 0; ci < names[fk].length; ci++) out.b[out.n + fo + ci] = names[fk].charCodeAt(ci);
          out.b[out.n + fo + 11] = fields[fk].kind.charCodeAt(0);
          out.b[out.n + fo + 16] = widths[fk];
          out.b[out.n + fo + 17] = fields[fk].kind === 'N' ? fields[fk].maxDec : 0;
        }
        out.b[out.n + dbfHead - 1] = 0x0d;
        out.n += dbfHead;
        var need = nf * 256 + 16;
        for (r = P.start; r < P.end; r++) {
          if (attr.avail() < need && !attr.eof) await attr.fill(need);
          await out.room(recLen);
          var ob = out.b;
          var w = out.n;
          ob[w++] = 0x20;
          for (var k2 = 0; k2 < nf; k2++) {
            var fd = fields[k2];
            var wd = widths[k2];
            var l = attr.buf[attr.p++];
            if (fd.kind === 'C') {
              if (l) ob.set(attr.buf.subarray(attr.p, attr.p + l), w);
              if (wd > l) ob.fill(32, w + l, w + wd);
            } else if (fd.kind === 'D') {
              if (l === 8) ob.set(attr.buf.subarray(attr.p, attr.p + 8), w); else ob.fill(32, w, w + 8);
            } else if (l === 0) {
              ob.fill(32, w, w + wd);
            } else if (fd.maxDec === 0) {
              ob.fill(32, w, w + wd - l);
              ob.set(attr.buf.subarray(attr.p, attr.p + l), w + wd - l);
            } else {
              var txt = String.fromCharCode.apply(null, attr.buf.subarray(attr.p, attr.p + l));
              var fx = Number(txt).toFixed(fd.maxDec);
              if (fx.length > wd) fx = fx.slice(0, wd);
              ob.fill(32, w, w + wd - fx.length);
              for (var z = 0; z < fx.length; z++) ob[w + wd - fx.length + z] = fx.charCodeAt(z);
            }
            attr.p += l;
            w += wd;
          }
          out.n = w;
          if (((r - P.start) & 0x3fff) === 0) ui.progress(0.86 + 0.14 * (pi + 0.3 + (r - P.start) / n * 0.7) / parts.length, null);
        }
        await out.room(1);
        out.b[out.n++] = 0x1a;
        await out.flush();
        await zip.end();

        if (prj) { await zip.begin(stem + '.prj'); await zip.write(prj.slice()); await zip.end(); }
        await zip.begin(stem + '.cpg'); await zip.write(cpg.slice()); await zip.end();
      }
      if (mapTxt) { await zip.begin(base + '_field_names.txt'); await zip.write(mapTxt.slice()); await zip.end(); }
      await zip.finish();

      var trunc = fields.filter(function (f) { return f.trunc > 0; });
      if (trunc.length) ctx.ui.log('Some text values were longer than the 254 characters a shapefile allows and were shortened: ' + trunc.map(function (f) { return f.name; }).join(', '));
      if (nullGeom) ctx.ui.log(nullGeom.toLocaleString() + ' features have no usable geometry. They are in the shapefile with an empty shape and all their attributes.');
      await store.call('remove', { name: 'geom.bin' });
      await store.call('remove', { name: 'attr.bin' });
      await store.call('remove', { name: 'rec.bin' });
      await store.call('close', { name: 'export.zip' });
      return { stored: 'export.zip', filename: base + '.zip', parts: parts.length, features: R, zip64: zip64 };
    }

    // checkpoint support: what to remember, and how to rebuild it after a pause
    function state() {
      return { count: count, nullGeom: nullGeom, written: written, stats: fields.map(function (f) { return { maxLen: f.maxLen, maxInt: f.maxInt, maxDec: f.maxDec, trunc: f.trunc }; }) };
    }
    async function restore(st) {
      count = st.count; nullGeom = st.nullGeom || 0; written = st.written || 0;
      (st.stats || []).forEach(function (x, k) { if (fields[k]) { fields[k].maxLen = x.maxLen; fields[k].maxInt = x.maxInt; fields[k].maxDec = x.maxDec; fields[k].trunc = x.trunc; } });
      geomFile.pos = ctx.fileLens['geom.bin'] || 0;
      attrFile.pos = ctx.fileLens['attr.bin'] || 0;
      recFile.pos = count * 36;
      var rr = new SeqReader(store, 'rec.bin');
      for (var i = 0; i < count; i++) {
        if (rr.avail() < 36) await rr.fill(36);
        var dv = new DataView(rr.buf.buffer, rr.buf.byteOffset + rr.p, 36);
        glen[i] = dv.getInt32(0, true);
        for (var b = 0; b < 4; b++) gbox[4 * i + b] = dv.getFloat64(4 + 8 * b, true);
        rr.p += 36;
      }
    }
    return { encode: encode, commit: commit, finish: finish, state: state, restore: restore, files: ['geom.bin', 'attr.bin', 'rec.bin'], bytes: function () { return written; }, factor: 2.4, nullCount: function () { return nullGeom; } };
  }

  // ------------------------------------------------------------------ GeoJSON / CSV
  function crsMember(srs) {
    if (!srs || srs === 'EPSG:4326') return '';
    var m = /^(EPSG|ESRI):(\d+)$/.exec(srs);
    var name = m ? 'urn:ogc:def:crs:' + m[1] + '::' + m[2] : srs;
    return '"crs":' + JSON.stringify({ type: 'name', properties: { name: name } }) + ',\n';
  }

  // Features without usable geometry stay in the output: their geometry is dropped, their attributes are not.
  function keepAll(features, ctx) {
    var ok = ctx.deps.hasValidGeometry;
    var out = new Array(features.length);
    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      out[i] = ok(f) ? f : { attributes: f.attributes || {} };
    }
    return out;
  }

  function geojsonFormat(ctx, store) {
    var file = new AppendFile(store, 'out.geojson');
    var T = ctx.deps.Terraformer;
    var count = 0;
    var written = 0;
    var nulls = 0;
    var head = '{"type":"FeatureCollection","name":' + JSON.stringify(ctx.layerName) + ',\n' + (ctx.native ? crsMember(ctx.srs) : '') + '"features":[\n';
    function encode(features) {
      if (!ctx.rawDates) ctx.deps.applyDateFormatting(features, ctx.info.fieldTypes);
      var fc = T.arcgisToGeoJSON({ features: keepAll(features, ctx), spatialReference: { wkid: 4326 } });
      var n0 = 0;
      for (var i = 0; i < fc.features.length; i++) if (!fc.features[i].geometry) n0++;
      return { text: fc.features.map(function (f) { return JSON.stringify(f); }).join(',\n'), nulls: n0 };
    }
    async function commit(p) {
      var text = p.text;
      if (!text) return;
      nulls += p.nulls;
      var u = enc.encode((count === 0 ? head : ',\n') + text);
      count += 1;
      written += u.length;
      await file.write(u);
    }
    async function finish() {
      await file.write(enc.encode(count === 0 ? head + '\n]}\n' : '\n]}\n'));
      await store.call('close', { name: 'out.geojson' });
      if (nulls) ctx.ui.log(nulls.toLocaleString() + ' features have no usable geometry. They are in the file with "geometry": null and all their attributes.');
      return { stored: 'out.geojson', filename: ctx.fileBase + '.geojson', features: ctx.counted() };
    }
    function state() { return { commits: count, written: written, nulls: nulls }; }
    async function restore(st) { count = st.commits; written = st.written; nulls = st.nulls || 0; file.pos = ctx.fileLens['out.geojson'] || 0; }
    return { encode: encode, commit: commit, finish: finish, state: state, restore: restore, files: ['out.geojson'], bytes: function () { return written; }, factor: 1.2, nullCount: function () { return nulls; } };
  }

  function wktNum(n) { return String(n); }
  function wktPt(p) { return wktNum(p[0]) + ' ' + wktNum(p[1]); }
  function wktRing(c) { return c.map(wktPt).join(', '); }
  function toWkt(g) {
    if (!g) return '';
    var c = g.coordinates;
    switch (g.type) {
      case 'Point': return 'POINT (' + wktPt(c) + ')';
      case 'MultiPoint': return 'MULTIPOINT (' + c.map(function (p) { return '(' + wktPt(p) + ')'; }).join(', ') + ')';
      case 'LineString': return 'LINESTRING (' + wktRing(c) + ')';
      case 'MultiLineString': return 'MULTILINESTRING (' + c.map(function (l) { return '(' + wktRing(l) + ')'; }).join(', ') + ')';
      case 'Polygon': return 'POLYGON (' + c.map(function (r) { return '(' + wktRing(r) + ')'; }).join(', ') + ')';
      case 'MultiPolygon': return 'MULTIPOLYGON (' + c.map(function (pl) { return '(' + pl.map(function (r) { return '(' + wktRing(r) + ')'; }).join(', ') + ')'; }).join(', ') + ')';
      default: return '';
    }
  }
  function csvCell(v) {
    if (v === null || v === undefined) return '';
    var s = typeof v === 'string' ? v : String(v);
    return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function csvFormat(ctx, store) {
    var file = new AppendFile(store, 'out.csv');
    var T = ctx.deps.Terraformer;
    var fields = (ctx.info.fields || []).filter(isDataField).map(function (f) { return f.name; });
    var count = 0;
    var written = 0;
    var nulls = 0;
    function encode(features) {
      if (!ctx.rawDates) ctx.deps.applyDateFormatting(features, ctx.info.fieldTypes);
      var fc = T.arcgisToGeoJSON({ features: keepAll(features, ctx), spatialReference: { wkid: 4326 } });
      if (!fc.features.length) return { text: '', nulls: 0 };
      var n0 = 0;
      var rows = new Array(fc.features.length);
      for (var i = 0; i < fc.features.length; i++) {
        var gf = fc.features[i];
        var props = gf.properties || {};
        var cells = new Array(fields.length + 1);
        var wkt = toWkt(gf.geometry);
        if (!wkt) n0++;
        cells[0] = wkt ? '"' + wkt + '"' : '';
        for (var k = 0; k < fields.length; k++) cells[k + 1] = csvCell(props[fields[k]]);
        rows[i] = cells.join(',');
      }
      return { text: rows.join('\n') + '\n', nulls: n0 };
    }
    var header = '\ufeff' + ['WKT'].concat(fields.map(csvCell)).join(',') + '\n';
    async function commit(p) {
      var text = p.text;
      if (!text) return;
      nulls += p.nulls;
      var u = enc.encode((count === 0 ? header : '') + text);
      count += 1;
      written += u.length;
      await file.write(u);
    }
    async function finish() {
      if (count === 0) await file.write(enc.encode(header));
      await store.call('close', { name: 'out.csv' });
      if (nulls) ctx.ui.log(nulls.toLocaleString() + ' features have no usable geometry. Their WKT cell is empty; all other columns are filled.');
      return { stored: 'out.csv', filename: ctx.fileBase + '.csv', features: ctx.counted() };
    }
    function state() { return { commits: count, written: written, nulls: nulls }; }
    async function restore(st) { count = st.commits; written = st.written; nulls = st.nulls || 0; file.pos = ctx.fileLens['out.csv'] || 0; }
    return { encode: encode, commit: commit, finish: finish, state: state, restore: restore, files: ['out.csv'], bytes: function () { return written; }, factor: 1.2, nullCount: function () { return nulls; } };
  }

  // ------------------------------------------------------------------ paging + driver
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function cancelledError() { var e = new Error('Cancelled'); e.cancelled = true; return e; }

  async function withRetry(ctx, fn, tries) {
    var last;
    for (var a = 0; a < tries; a++) {
      if (ctx.cancelled) throw cancelledError();
      if (a > 0) await sleep(Math.min(20000, 1500 * Math.pow(2, a - 1)) + Math.random() * 500);
      try { return await fn(); } catch (e) { last = e; }
    }
    throw last;
  }

  function oidOf(f, oid) {
    var a = f && f.attributes;
    if (!a) return undefined;
    var v = a[oid];
    if (v === undefined) {
      var lower = oid.toLowerCase();
      for (var k in a) { if (k.toLowerCase() === lower) { v = a[k]; break; } }
    }
    return v === undefined || v === null ? undefined : Number(v);
  }

  function queryBase(ctx) {
    var base = { outFields: '*', returnGeometry: 'true' };
    if (ctx.outSR) base.outSR = ctx.outSR; else if (!ctx.native) base.outSR = '4326';
    return base;
  }

  async function fetchRange(ctx, lo, hi) {
    var ids = ctx.ids;
    var oid = ctx.info.oidField;
    var expected = hi - lo + 1;
    var base = queryBase(ctx);
    var data;
    try {
      data = await ctx.deps.arcgisRequest(ctx.base + '/query', Object.assign({ where: oid + ' >= ' + ids[lo] + ' AND ' + oid + ' <= ' + ids[hi] }, base));
    } catch (e) {
      // some servers reject range filters: fall back to an explicit ID list for this page
      data = await ctx.deps.arcgisRequest(ctx.base + '/query', Object.assign({ objectIds: ids.slice(lo, hi + 1).join(',') }, base));
    }
    var feats = data.features || [];
    if (data.exceededTransferLimit && hi > lo && feats.length < expected) {
      var mid = lo + Math.floor((hi - lo) / 2);
      var a = await fetchRange(ctx, lo, mid);
      var b = await fetchRange(ctx, mid + 1, hi);
      return a.concat(b);
    }
    return feats;
  }

  async function fetchIdList(ctx, idList) {
    var data = await ctx.deps.arcgisRequest(ctx.base + '/query', Object.assign({ objectIds: idList.join(',') }, queryBase(ctx)));
    return data.features || [];
  }

  // One page, checked against the IDs that were asked for. IDs the server skipped are requested again in
  // smaller groups. Returns what was found and what is still missing (never silently fewer).
  async function fetchVerified(ctx, lo, hi) {
    var oid = ctx.info.oidField;
    var wanted = ctx.ids.slice(lo, hi + 1);
    var want = {};
    wanted.forEach(function (id) { want[id] = 1; });
    var got = {};
    var extras = 0;
    function take(feats) {
      for (var i = 0; i < feats.length; i++) {
        var id = oidOf(feats[i], oid);
        if (id !== undefined && want[id] && !got[id]) got[id] = feats[i];
        else if (id === undefined || !want[id]) extras++;
      }
    }
    take(await withRetry(ctx, function () { return fetchRange(ctx, lo, hi); }, 5));
    var sizes = [50, 10, 1];
    for (var si = 0; si < sizes.length; si++) {
      var missing = wanted.filter(function (id) { return !got[id]; });
      if (!missing.length) break;
      for (var i = 0; i < missing.length; i += sizes[si]) {
        var chunk = missing.slice(i, i + sizes[si]);
        try { take(await withRetry(ctx, function () { return fetchIdList(ctx, chunk); }, 3)); }
        catch (e) { if (e && e.cancelled) throw e; /* stays in the missing list, reported at the end */ }
      }
    }
    var features = [];
    var stillMissing = [];
    wanted.forEach(function (id) { if (got[id]) features.push(got[id]); else stillMissing.push(id); });
    return { features: features, missing: stillMissing, extras: extras };
  }

  function fmtDuration(sec) {
    if (!isFinite(sec) || sec < 0) return '';
    if (sec < 90) return Math.round(sec) + ' s';
    if (sec < 5400) return Math.round(sec / 60) + ' min';
    return (sec / 3600).toFixed(1) + ' h';
  }

  async function checkQuota(neededBytes, ui) {
    try {
      var e = await navigator.storage.estimate();
      var free = (e.quota || 0) - (e.usage || 0);
      if (e.quota && free < neededBytes) {
        throw new Error('Not enough free browser storage for this download. It needs about ' + (neededBytes / 1e9).toFixed(1) + ' GB and the browser allows ' + (Math.max(0, free) / 1e9).toFixed(1) + ' GB. Free some disk space, or use Chrome or Edge, which allow much more.');
      }
    } catch (err) {
      if (err && /Not enough free/.test(err.message)) throw err;
    }
  }

  // ---- resume bookkeeping
  function fnv(str, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  // Identifies "this exact download": same layer, filter, format, options and the same list of object IDs.
  function jobKey(ctx) {
    var h1 = 2166136261, h2 = 5381;
    for (var i = 0; i < ctx.ids.length; i++) {
      var id = ctx.ids[i];
      h1 = Math.imul(h1 ^ (id >>> 0), 16777619) >>> 0;
      h1 = Math.imul(h1 ^ Math.floor(id / 4294967296), 16777619) >>> 0;
      h2 = (Math.imul(h2, 33) + (id >>> 0)) >>> 0;
    }
    var meta = [ctx.base, ctx.where || '', ctx.format, ctx.native ? 'native' : 'wgs84', ctx.rawDates ? 'rawdates' : 'isodates', ctx.ids.length].join('|');
    return fnv(meta, 2166136261).toString(16) + h1.toString(16) + h2.toString(16) + ctx.ids.length.toString(16);
  }

  function toRanges(set, n) {
    var out = [];
    var start = -1;
    for (var i = 0; i <= n; i++) {
      var on = i < n && set[i];
      if (on && start < 0) start = i;
      if (!on && start >= 0) { out.push([start, i - 1]); start = -1; }
    }
    return out;
  }

  function newStore() { return new Store(); }

  async function initStore(store, jobName, peek) {
    var r = await store.call('init', { job: jobName, peek: !!peek });
    store.job = r.job;
    return r;
  }

  function sortedIds(ctx) { ctx.ids.sort(function (a, b) { return a - b; }); }

  function pageSizeOf(ctx) { return Math.max(100, Math.min(ctx.maxRecordCount || 1000, 1000)); }

  // Is there a paused download of exactly this layer/options on this computer? Returns { done, total, savedAt } or null.
  async function checkResume(ctx) {
    var store;
    try {
      sortedIds(ctx);
      var key = jobKey(ctx);
      store = newStore();
      var r = await initStore(store, 'resume-' + key, true);
      if (!r.existed) return null;
      // peek does not select the folder, so open it for reading
      await store.call('init', { job: 'resume-' + key });
      var txt = await store.call('getText', { name: 'ckpt.json' });
      if (!txt) return null;
      var ck = JSON.parse(txt);
      if (!ck || ck.key !== key || ck.total !== ctx.ids.length || ck.pageSize !== pageSizeOf(ctx)) return null;
      return { done: ck.counted, total: ck.total, savedAt: ck.savedAt };
    } catch (e) { return null; }
    finally { try { if (store) store.w.terminate(); } catch (e) { /* ignore */ } }
  }

  async function discard(ctx) {
    var store;
    try {
      sortedIds(ctx);
      store = newStore();
      var r = await initStore(store, 'resume-' + jobKey(ctx), true);
      if (r.existed) await store.call('drop', { job: 'resume-' + jobKey(ctx) });
    } catch (e) { /* nothing to discard */ }
    finally { try { if (store) store.w.terminate(); } catch (e) { /* ignore */ } }
  }

  async function run(ctx) {
    var ui = ctx.ui;
    var store;
    var lock = null;
    sortedIds(ctx);
    var total = ctx.ids.length;
    var key = jobKey(ctx);
    var jobName = 'resume-' + key;
    var pageSize = pageSizeOf(ctx);
    ctx.cancelled = false;
    ctx.cancel = function () { ctx.cancelled = true; };
    ctx.fileLens = {};

    try {
      store = newStore();
      await initStore(store, jobName, false);
    } catch (e) {
      throw new Error('This browser blocked file storage for large downloads (private windows often do this). Open the page in a normal window, or use Chrome or Edge. (' + e.message + ')');
    }
    try { if (navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }

    var counted = 0;
    var fetched = 0;
    var missingAll = [];
    var extrasAll = 0;
    var doneSet = {};
    ctx.counted = function () { return counted; };
    var fmt = ctx.format === 'shp' ? shapefileFormat(ctx, store) : ctx.format === 'geojson' ? geojsonFormat(ctx, store) : csvFormat(ctx, store);

    var pages = [];
    for (var i = 0; i < total; i += pageSize) pages.push([i, Math.min(i + pageSize, total) - 1]);

    try {
      // ---- resume from a checkpoint, or start clean
      var ck = null;
      var txt = await store.call('getText', { name: 'ckpt.json' });
      if (txt) { try { ck = JSON.parse(txt); } catch (e) { ck = null; } }
      var usable = !!(ck && ctx.resume !== false && ck.key === key && ck.total === total && ck.pageSize === pageSize);
      if (usable) {
        var have = await store.call('sizes', { names: fmt.files });
        fmt.files.forEach(function (n) { if ((have[n] || 0) < (ck.files[n] || 0)) usable = false; });
      }
      if (usable) {
        ctx.fileLens = ck.files;
        for (var fi = 0; fi < fmt.files.length; fi++) {
          var fname = fmt.files[fi];
          await store.call('truncate', { name: fname, size: ck.files[fname] || 0 });
        }
        await fmt.restore(ck.state);
        counted = ck.counted;
        fetched = ck.fetched;
        missingAll = ck.missing || [];
        extrasAll = ck.extras || 0;
        ck.donePages.forEach(function (r) { for (var q = r[0]; q <= r[1]; q++) doneSet[q] = true; });
        ui.log('Resuming a paused download: ' + counted.toLocaleString() + ' of ' + total.toLocaleString() + ' features were already saved.');
      } else {
        // nothing usable to resume (or the user chose to start over): wipe and start clean
        await store.call('drop', { job: jobName });
        await initStore(store, jobName, false);
      }

      var next = 0;
      var failed = null;
      var checked = usable;
      var checked10 = usable;
      var sinceCk = 0;
      var lastCk = Date.now();
      var t0 = Date.now();
      var fetchedAtStart = fetched;
      var chain = Promise.resolve();
      function serial(fn) {
        var p = chain.then(fn);
        chain = p.catch(function () { /* keep the chain alive; the error is thrown to the caller */ });
        return p;
      }

      async function checkpoint(force) {
        if (!force && ++sinceCk < 6 && Date.now() - lastCk < 15000) return;
        sinceCk = 0; lastCk = Date.now();
        await store.call('flush');
        var names = fmt.files;
        var sizes = await store.call('sizes', { names: names });
        await store.call('putText', {
          name: 'ckpt.json',
          text: JSON.stringify({ v: 1, key: key, total: total, pageSize: pageSize, format: ctx.format, donePages: toRanges(doneSet, pages.length), counted: counted, fetched: fetched, missing: missingAll, extras: extrasAll, state: fmt.state(), files: sizes, savedAt: Date.now() }),
        });
      }

      async function commitFeatures(feats) {
        var payload = fmt.encode(feats);
        await fmt.commit(payload);
        counted += feats.length;
        if (!checked && fmt.bytes() > 0) {
          checked = true;
          await checkQuota(fmt.bytes() / Math.max(1, counted) * total * fmt.factor, ui);
        }
        if (!checked10 && counted >= total * 0.1) {
          checked10 = true; // second, better estimate once 10% of the data has been seen
          await checkQuota(fmt.bytes() / Math.max(1, counted) * total * fmt.factor, ui);
        }
      }

      function report() {
        var sec = (Date.now() - t0) / 1000;
        var rate = (fetched - fetchedAtStart) / Math.max(sec, 0.001);
        ui.progress(fetched / total * 0.85, 'Downloading ' + fetched.toLocaleString() + ' of ' + total.toLocaleString() + ' features' + (fetched < total && sec > 5 && rate > 0 ? ' (about ' + fmtDuration((total - fetched) / rate) + ' left)' : ''));
      }

      async function worker() {
        while (!failed && !ctx.cancelled) {
          var idx = next++;
          if (idx >= pages.length) return;
          if (doneSet[idx]) continue;
          try {
            var range = pages[idx];
            var res = await fetchVerified(ctx, range[0], range[1]);
            await serial(async function () {
              await commitFeatures(res.features);
              fetched += range[1] - range[0] + 1;
              doneSet[idx] = true;
              if (res.missing.length) missingAll = missingAll.concat(res.missing);
              extrasAll += res.extras;
              await checkpoint(false);
            });
            report();
          } catch (e) {
            if (e && e.cancelled) return;
            failed = failed || e;
            return;
          }
        }
      }
      var workers = [];
      for (var w = 0; w < Math.min(CONCURRENCY, pages.length); w++) workers.push(worker());
      await Promise.all(workers);

      if (failed || ctx.cancelled) {
        await serial(function () { return checkpoint(true); });
        await store.call('release');
        if (failed) { failed.resumable = true; throw failed; }
        return { cancelled: true, saved: counted, total: total };
      }

      // ---- last chance for IDs the server skipped: ask again after a pause, in small groups
      for (var sweep = 0; sweep < 2 && missingAll.length; sweep++) {
        ui.status('Asking the server again for ' + missingAll.length.toLocaleString() + ' feature(s) it skipped...');
        await sleep(2500 * (sweep + 1));
        var still = [];
        for (var mi = 0; mi < missingAll.length; mi += 10) {
          var group = missingAll.slice(mi, mi + 10);
          try {
            var feats = await withRetry(ctx, function () { return fetchIdList(ctx, group); }, 4);
            var seen = {};
            var keep = [];
            feats.forEach(function (f) { var id = oidOf(f, ctx.info.oidField); if (id !== undefined && group.indexOf(id) >= 0 && !seen[id]) { seen[id] = 1; keep.push(f); } });
            if (keep.length) await serial(function () { return commitFeatures(keep); });
            group.forEach(function (id) { if (!seen[id]) still.push(id); });
          } catch (e) {
            if (e && e.cancelled) { await serial(function () { return checkpoint(true); }); await store.call('release'); return { cancelled: true, saved: counted, total: total }; }
            group.forEach(function (id) { still.push(id); });
          }
        }
        missingAll = still;
      }

      ui.log(counted.toLocaleString() + ' features downloaded in ' + fmtDuration((Date.now() - t0) / 1000) + '.');
      if (extrasAll) ui.log(extrasAll.toLocaleString() + ' extra record(s) appeared on the server while downloading (added after the ID list was read). They are not in this file.');

      ui.progress(0.86, 'Finishing the file...');
      var result = await fmt.finish();

      // hand the finished file to the page (a File object stays on disk, it is not loaded into memory)
      var root = await navigator.storage.getDirectory();
      var dir = await root.getDirectoryHandle('gdd-export');
      var job = await dir.getDirectoryHandle(store.job);
      var fh = await job.getFileHandle(result.stored);
      var file = await fh.getFile();
      // finished: the checkpoint is no longer needed, mark the folder so it is cleaned up soon
      await store.call('remove', { name: 'ckpt.json' });
      await store.call('putText', { name: 'done.json', text: '1' });
      return Object.assign({ file: file, listed: total, missing: missingAll.slice().sort(function (a, b) { return a - b; }), complete: missingAll.length === 0 && result.features === total, nullGeometry: fmt.nullCount() }, result);
    } catch (err) {
      if (!err || !err.resumable) { /* unexpected failure while finishing: keep what was saved so it can be resumed */ }
      throw err;
    } finally {
      try { if (lock) await lock.release(); } catch (e) { /* ignore */ }
      try { store.w.terminate(); } catch (e) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ large GeoJSON file -> Shapefile / CSV
  // The uploaded file is read in slices (never loaded whole), each feature is parsed on its own and handed to the
  // same disk-backed writers the ArcGIS downloader uses. Memory stays small whatever the file size.
  var SLICE = 8 * 1024 * 1024;
  var WGS84_PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

  // Yields arrays of feature texts found inside "features":[ ... ] of a FeatureCollection.
  async function* scanFeatureCollection(file, materialize, onBytes) {
    var dec = new TextDecoder('utf-8');
    var depth = 0, inStr = false, pendingEsc = false, keyCap = false, key = '', lastKey = '';
    var featDone = false, inFeatures = false, capturing = false, parts = [];
    var pos = 0;
    while (pos < file.size && !featDone) {
      var buf = await file.slice(pos, Math.min(pos + SLICE, file.size)).arrayBuffer();
      pos += buf.byteLength;
      var s = dec.decode(buf, { stream: pos < file.size });
      buf = null;
      var n = s.length, i = 0, partStart = 0, out = [];
      if (capturing) partStart = 0;
      if (inStr && pendingEsc) { i = 1; pendingEsc = false; }
      while (i < n) {
        if (inStr) {
          var j = s.indexOf('"', i);
          while (j > 0) {
            var k = j - 1;
            while (k >= i && s.charCodeAt(k) === 92) k--;
            if (((j - 1 - k) & 1) === 0) break;
            j = s.indexOf('"', j + 1);
          }
          if (j < 0) {
            if (keyCap) key += s.slice(i);
            var t = n - 1, c = 0;
            while (t >= i && s.charCodeAt(t) === 92) { c++; t--; }
            pendingEsc = (c & 1) === 1;
            i = n;
            break;
          }
          if (keyCap) { key += s.slice(i, j); lastKey = key; keyCap = false; }
          inStr = false;
          i = j + 1;
          continue;
        }
        var c1 = s.charCodeAt(i);
        if (c1 === 34) {
          inStr = true;
          if (depth === 1 && !inFeatures) { keyCap = true; key = ''; }
          i++;
          continue;
        }
        if (c1 === 123) { // {
          if (inFeatures && depth === 2 && !capturing) { capturing = true; partStart = i; parts = []; }
          depth++;
        } else if (c1 === 91) { // [
          if (depth === 1 && !inFeatures && lastKey === 'features') inFeatures = true;
          depth++;
        } else if (c1 === 125) { // }
          depth--;
          if (capturing && depth === 2) {
            capturing = false;
            if (materialize) out.push(parts.length ? parts.join('') + s.slice(0, i + 1) : s.slice(partStart, i + 1));
            else out.push(1);
            parts = [];
          }
        } else if (c1 === 93) { // ]
          depth--;
          if (inFeatures && depth === 1) { featDone = true; break; }
        }
        i++;
      }
      if (capturing && materialize) { parts.push(s.slice(partStart)); }
      if (onBytes) onBytes(pos);
      if (out.length) yield out;
    }
    if (!inFeatures) throw new Error('This file is not a GeoJSON FeatureCollection (no "features" list was found). Large files must be a FeatureCollection or line-delimited GeoJSON.');
  }

  // Line-delimited GeoJSON: one feature per line.
  async function* scanLines(file, materialize, onBytes) {
    var dec = new TextDecoder('utf-8');
    var pos = 0, carry = '';
    while (pos < file.size) {
      var buf = await file.slice(pos, Math.min(pos + SLICE, file.size)).arrayBuffer();
      pos += buf.byteLength;
      var s = carry + dec.decode(buf, { stream: pos < file.size });
      var nl = s.lastIndexOf('\n');
      var body = nl < 0 ? '' : s.slice(0, nl);
      carry = nl < 0 ? s : s.slice(nl + 1);
      if (pos >= file.size) { body = body ? body + '\n' + carry : carry; carry = ''; }
      var out = [];
      var lines = body.split('\n');
      for (var li = 0; li < lines.length; li++) {
        var ln = lines[li].trim();
        if (ln) out.push(materialize ? ln : 1);
      }
      if (onBytes) onBytes(pos);
      if (out.length) yield out;
    }
  }

  var GEOM_FAMILY = {
    Point: 'esriGeometryPoint', MultiPoint: 'esriGeometryMultipoint',
    LineString: 'esriGeometryPolyline', MultiLineString: 'esriGeometryPolyline',
    Polygon: 'esriGeometryPolygon', MultiPolygon: 'esriGeometryPolygon',
  };

  function flattenProps(props, fieldSet) {
    var at = {};
    if (!props) return at;
    for (var k in props) {
      if (!Object.prototype.hasOwnProperty.call(props, k) || !fieldSet[k]) continue;
      var v = props[k];
      if (v !== null && typeof v === 'object') v = JSON.stringify(v);
      else if (typeof v === 'boolean') v = String(v);
      at[k] = v;
    }
    return at;
  }

  // opts: { file, format: 'shp' | 'csv', fileBase, ui: { status, progress, log }, deps: { Terraformer } }
  async function convertGeoJSONFile(opts) {
    var file = opts.file, ui = opts.ui, T = opts.deps.Terraformer;
    var format = opts.format === 'csv' ? 'csv' : 'shp';
    if (!T || typeof T.geojsonToArcGIS !== 'function') throw new Error('The geometry converter did not load. Check your internet connection and reload the page.');
    var lines = /\.(geojsonl|geojsons|ndjson|jsonl)$/i.test(file.name);
    var scan = function (mat, cb) { return lines ? scanLines(file, mat, cb) : scanFeatureCollection(file, mat, cb); };

    var store;
    try {
      store = new Store();
      var initRes = await store.call('init');
      store.job = initRes.job;
    } catch (e) {
      throw new Error('This browser blocked file storage for large conversions (private windows often do this). Open the page in a normal window, or use Chrome or Edge. (' + e.message + ')');
    }
    var lock = null;
    try { if (navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }

    try {
      // Pass 1: read every feature once to learn the full field list, the geometry type and the feature count.
      // Nothing is skipped: a feature that cannot be read stops the conversion instead of being left out.
      var t0 = Date.now();
      var total = 0;
      var nullGeomIn = 0;
      var fam = {}, ftypes = {}, order = [];
      ui.status('Reading the file to find every field and feature...');
      for await (var batch of scan(true, function (b) { ui.progress(b / file.size * 0.3, 'Reading the file: ' + Math.round(b / file.size * 100) + '%'); })) {
        for (var bi = 0; bi < batch.length; bi++) {
          var f0;
          try { f0 = JSON.parse(batch[bi]); }
          catch (e) { throw new Error('Feature number ' + (total + 1).toLocaleString() + ' in this file could not be read (it is not valid JSON). Nothing was skipped: fix or remove that feature and try again.'); }
          total++;
          var g0 = f0 && f0.geometry;
          if (!g0) nullGeomIn++;
          else if (GEOM_FAMILY[g0.type]) fam[GEOM_FAMILY[g0.type]] = (fam[GEOM_FAMILY[g0.type]] || 0) + 1;
          else nullGeomIn++;
          var pr = f0 && f0.properties;
          if (pr) Object.keys(pr).forEach(function (k) {
            var v = pr[k];
            if (!(k in ftypes)) { ftypes[k] = null; order.push(k); }
            if (v === null || v === undefined) return;
            var t = typeof v === 'number' ? 'esriFieldTypeDouble' : 'esriFieldTypeString';
            if (ftypes[k] === null) ftypes[k] = t; else if (ftypes[k] !== t) ftypes[k] = 'esriFieldTypeString';
          });
        }
      }
      if (total === 0) throw new Error('No features were found in this file.');
      ui.log(total.toLocaleString() + ' features found' + (nullGeomIn ? ', ' + nullGeomIn.toLocaleString() + ' of them without usable geometry (they are kept, with an empty geometry).' : '.'));

      var families = Object.keys(fam).sort(function (a, b) { return fam[b] - fam[a]; });
      var geomType = families[0];
      if (families.length > 1 && format === 'shp') {
        throw new Error('This file mixes geometry types (' + families.map(function (x) { return x.replace('esriGeometry', '').toLowerCase(); }).join(', ') + '). A Shapefile holds one type, and nothing is dropped, so the conversion was stopped. Choose CSV (WKT holds every geometry type) or split the file by geometry type.');
      }
      if (!geomType) { geomType = 'esriGeometryPoint'; ui.log('None of the features has a geometry. The output has attributes only.'); }
      var fieldList = order.map(function (k) { return { name: k, type: ftypes[k] || 'esriFieldTypeString' }; });
      var fieldSet = {};
      order.forEach(function (k) { fieldSet[k] = 1; });

      var ctx = {
        info: { geometryType: geomType, fields: fieldList, fieldTypes: {} },
        ids: { length: total },
        deps: { Terraformer: T, applyDateFormatting: function (f) { return f; }, hasValidGeometry: function () { return true; } },
        ui: ui, fileBase: opts.fileBase || 'converted', layerName: opts.fileBase || 'converted',
        srs: 'EPSG:4326', native: false, prjText: WGS84_PRJ, rawDates: true,
        partBytes: opts.partBytes, forceZip64: opts.forceZip64,
      };
      var counted = 0;
      ctx.counted = function () { return counted; };
      var fmt = format === 'shp' ? shapefileFormat(ctx, store) : csvFormat(ctx, store);

      // Pass 2: convert in batches
      var done = 0, unusableGeom = 0, checked = false;
      var t1 = Date.now();
      var nonScalar = false;
      for await (var texts of scan(true, null)) {
        var feats = [];
        for (var ti = 0; ti < texts.length; ti++) {
          var f = JSON.parse(texts[ti]);
          var g = f && f.geometry;
          var eg;
          if (g) {
            try { eg = T.geojsonToArcGIS(g); } catch (e) { eg = undefined; }
            if (!eg) unusableGeom++;
          }
          if (!nonScalar && f.properties) {
            for (var pk in f.properties) { var pv = f.properties[pk]; if (pv !== null && typeof pv === 'object') { nonScalar = true; break; } }
          }
          feats.push({ geometry: eg, attributes: flattenProps(f.properties, fieldSet) });
        }
        done += texts.length;
        if (feats.length) {
          var payload = fmt.encode(feats);
          await fmt.commit(payload);
          counted += feats.length;
        }
        if (!checked && fmt.bytes() > 0) {
          checked = true;
          await checkQuota(fmt.bytes() / Math.max(1, counted) * total * fmt.factor, ui);
        }
        var sec = (Date.now() - t1) / 1000;
        var rate = done / Math.max(sec, 0.001);
        ui.progress(0.3 + done / total * 0.55, 'Converting ' + done.toLocaleString() + ' of ' + total.toLocaleString() + ' features' + (done < total && sec > 5 ? ' (about ' + fmtDuration((total - done) / rate) + ' left)' : ''));
      }
      if (unusableGeom) ui.log(unusableGeom.toLocaleString() + ' features had a geometry that could not be converted. They are kept with an empty geometry and all their attributes.');
      if (nonScalar) ui.log('Some properties were lists or objects. They are written as JSON text, because the output format only holds single values.');
      ui.progress(0.86, 'Finishing the file...');
      var result = await fmt.finish();
      if (result.features !== total) {
        throw new Error('The converted file has ' + Number(result.features).toLocaleString() + ' features but the source has ' + total.toLocaleString() + '. The result was not saved, so nothing is silently lost.');
      }
      var root = await navigator.storage.getDirectory();
      var dir = await root.getDirectoryHandle('gdd-export');
      var job = await dir.getDirectoryHandle(store.job);
      var fh = await job.getFileHandle(result.stored);
      var outFile = await fh.getFile();
      ui.log('Done in ' + fmtDuration((Date.now() - t0) / 1000) + '.');
      return Object.assign({ file: outFile, listed: total, nullGeometry: nullGeomIn + unusableGeom }, result);
    } catch (err) {
      try { await store.call('drop', { job: store.job }); } catch (e) { /* ignore */ }
      throw err;
    } finally {
      try { if (lock) await lock.release(); } catch (e) { /* ignore */ }
      try { store.w.terminate(); } catch (e) { /* ignore */ }
    }
  }

  global.GddStream = { run: run, checkResume: checkResume, discard: discard, convertGeoJSONFile: convertGeoJSONFile, _toWkt: toWkt };
})(window);
