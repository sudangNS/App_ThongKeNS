/* Xuất Excel báo cáo sản lượng theo kỳ đang chọn – cơ sở số liệu cho kế toán.
 *
 *  Sheet 1 "Tổng quan"     : thông tin kỳ, sản lượng theo tổ, theo ngày, theo tổ × công đoạn, tồn cuối kỳ, cách tính.
 *  Sheet 2 "Chi tiết LSX"  : mỗi dòng = 1 công đoạn của 1 chi tiết/cụm/SP có ghi nhận trong kỳ (đủ mọi công đoạn,
 *                            cột "Tính SL tổ" = Có là công đoạn tính sản lượng tổ) + lũy kế, còn lại, % hoàn thành.
 *  Sheet 3 "Nhật ký"       : mỗi dòng = 1 lượt ghi trong Pallet Log (kể cả dòng huỷ, chuyển LSX, dòng lỗi) – truy vết.
 *  Sheet 4 "Tồn cuối kỳ"   : hàng dở dang trên chuyền đến hết ngày cuối kỳ (chi phí SX dở dang).
 *
 *  Đối chiếu: Tổng quan (1) = tổng cột "SL/m³ tính SL tổ" của sheet Chi tiết LSX = của sheet Nhật ký (lọc theo tổ).
 *  Mọi số liệu lấy từ cùng nguồn với màn hình báo cáo (P.daily, P.logs trong production.js).
 *  File .xlsx được tạo trực tiếp trong trình duyệt (không dùng thư viện ngoài): SpreadsheetML + ZIP (deflate). */
'use strict';

/* ======================= Bộ tạo XLSX tối giản ======================= */
const XL = (() => {
  const enc = new TextEncoder();
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function deflate(b) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const s = new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(s).arrayBuffer());
    } catch { return null; }
  }
  async function zip(files) { // files: [{name, data(string)}]
    const parts = [], central = [];
    let off = 0;
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = enc.encode(f.name), raw = enc.encode(f.data), crc = crc32(raw);
      const z = await deflate(raw);
      const method = z ? 8 : 0, body = z || raw;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true);
      h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
      h.setUint32(18, body.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, body);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true);
      c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
      c.setUint32(20, body.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + body.length;
    }
    const cdSize = central.reduce((s, b) => s + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  const xesc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const ref = (c, r) => `${colName(c)}${r}`;
  const serial = (k) => (Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5;

  // ----- Kiểu ô -----
  const FMT = { int: 3, dec3: 164, date: 165, dt: 166, pct: 167, dec1: 168 };
  const FMT_CODE = { 164: '#,##0.000', 165: 'dd/mm/yyyy', 166: 'dd/mm/yyyy hh:mm:ss', 167: '0.0%', 168: '#,##0.0' };
  const FONTS = ['<font><sz val="11"/><name val="Calibri"/></font>', '<font><b/><sz val="11"/><name val="Calibri"/></font>',
    '<font><b/><sz val="14"/><color rgb="FF1F4E2C"/><name val="Calibri"/></font>', '<font><i/><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/></font>',
    '<font><b/><sz val="12"/><color rgb="FF1F4E2C"/><name val="Calibri"/></font>', '<font><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font>'];
  const FONT = { normal: 0, bold: 1, title: 2, note: 3, section: 4, red: 5 };
  const solid = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const FILLS = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', solid('FFE2EFDA'), solid('FFF2F2F2'), solid('FFFFF2CC')];
  const FILL = { none: 0, head: 2, total: 3, warn: 4 };
  const BORDERS = ['<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border>'];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const xfKey = new Map();
  function style({ font = 'normal', fill = 'none', border = false, fmt = null, wrap = false, h = null } = {}) {
    const k = [font, fill, border, fmt, wrap, h].join('|');
    if (xfKey.has(k)) return xfKey.get(k);
    const nf = fmt ? FMT[fmt] : 0;
    const al = wrap || h ? `<alignment${h ? ` horizontal="${h}"` : ''} vertical="${wrap ? 'center' : 'bottom'}"${wrap ? ' wrapText="1"' : ''}/>` : '';
    xfs.push(`<xf numFmtId="${nf}" fontId="${FONT[font]}" fillId="${FILL[fill]}" borderId="${border ? 1 : 0}" xfId="0"`
      + `${nf ? ' applyNumberFormat="1"' : ''}${font !== 'normal' ? ' applyFont="1"' : ''}${fill !== 'none' ? ' applyFill="1"' : ''}`
      + `${border ? ' applyBorder="1"' : ''}${al ? ` applyAlignment="1">${al}</xf>` : '/>'}`);
    xfKey.set(k, xfs.length - 1);
    return xfs.length - 1;
  }
  const stylesXml = () => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="${Object.keys(FMT_CODE).length}">${Object.entries(FMT_CODE).map(([id, c]) => `<numFmt numFmtId="${id}" formatCode="${xesc(c)}"/>`).join('')}</numFmts>
<fonts count="${FONTS.length}">${FONTS.join('')}</fonts>
<fills count="${FILLS.length}">${FILLS.join('')}</fills>
<borders count="${BORDERS.length}">${BORDERS.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  /* Sheet: s.row([...cells], {ht}) ; cell = giá trị | { v, s, f } ; v: number | string | null; date = { d:'YYYY-MM-DD' } */
  class Sheet {
    constructor(name) { this.name = name; this.rows = []; this.widths = []; this.freeze = 0; this.filter = null; this.merges = []; }
    row(cells = [], opt = {}) { this.rows.push({ cells, ...opt }); return this.rows.length; }
    get next() { return this.rows.length + 1; }
    xml(selected) {
      const out = [];
      this.rows.forEach((r, ri) => {
        const rn = ri + 1;
        const cs = r.cells.map((c, ci) => {
          if (c == null || c === '') return '';
          const o = typeof c === 'object' && !(c instanceof Date) ? c : { v: c };
          const s = o.s ? ` s="${o.s}"` : '';
          const a = ref(ci, rn);
          if (o.f) return `<c r="${a}"${s}><f>${xesc(o.f)}</f>${typeof o.v === 'number' && Number.isFinite(o.v) ? `<v>${o.v}</v>` : ''}</c>`;
          let v = o.v;
          if (o.d) v = serial(o.d) + (o.time || 0);
          if (v == null || v === '') return o.s ? `<c r="${a}"${s}/>` : '';
          if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${a}"${s}><v>${Math.abs(v) < 1e-9 ? 0 : +v.toPrecision(15)}</v></c>` : '';
          return `<c r="${a}"${s} t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
        }).join('');
        out.push(`<row r="${rn}"${r.ht ? ` ht="${r.ht}" customHeight="1"` : ''}>${cs}</row>`);
      });
      const pane = this.freeze ? `<pane ySplit="${this.freeze}" topLeftCell="A${this.freeze + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${this.freeze + 1}" sqref="A${this.freeze + 1}"/>` : '';
      const cols = this.widths.length ? `<cols>${this.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"${selected ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${out.join('')}</sheetData>${this.filter ? `<autoFilter ref="${this.filter}"/>` : ''}${this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>
</worksheet>`;
    }
  }

  async function book(sheets) {
    const q = (n) => `'${n.replace(/'/g, "''")}'`;
    const names = sheets.map((s, i) => s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xesc(q(s.name))}!${s.filter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>` : '').join('');
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${xesc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names ? `<definedNames>${names}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: s.xml(i === 0) })),
      { name: 'xl/styles.xml', data: stylesXml() },
    ];
    return zip(files);
  }
  return { Sheet, book, style, colName, ref };
})();

/* ======================= Nội dung báo cáo ======================= */
const XS = {
  title: XL.style({ font: 'title' }),
  section: XL.style({ font: 'section' }),
  note: XL.style({ font: 'note' }),
  bold: XL.style({ font: 'bold' }),
  head: XL.style({ font: 'bold', fill: 'head', border: true, wrap: true, h: 'center' }),
  txt: XL.style({ border: true }),
  int: XL.style({ border: true, fmt: 'int' }),
  dec1: XL.style({ border: true, fmt: 'dec1' }),
  dec3: XL.style({ border: true, fmt: 'dec3' }),
  date: XL.style({ border: true, fmt: 'date', h: 'center' }),
  dt: XL.style({ border: true, fmt: 'dt', h: 'center' }),
  pct: XL.style({ border: true, fmt: 'pct' }),
  ctr: XL.style({ border: true, h: 'center' }),
  warn: XL.style({ border: true, fill: 'warn' }),
  tLbl: XL.style({ font: 'bold', fill: 'total', border: true }),
  tInt: XL.style({ font: 'bold', fill: 'total', border: true, fmt: 'int' }),
  tDec1: XL.style({ font: 'bold', fill: 'total', border: true, fmt: 'dec1' }),
  tDec3: XL.style({ font: 'bold', fill: 'total', border: true, fmt: 'dec3' }),
  infoK: XL.style({ font: 'bold' }),
  infoV: XL.style({}),
  infoD: XL.style({ fmt: 'date', h: 'left' }),
};
const LEVEL_VI = { SP: 'SP', CUM: 'Cụm', 'CT thuộc cụm': 'Chi tiết', 'CT rời': 'Chi tiết' };
const levelVi = (p) => LEVEL_VI[p.kind] || p.kind || '';
const groupsAll = () => {
  const extra = new Set();
  for (const s of S.steps.values()) if (s.group && !REPORT_GROUPS.includes(s.group)) extra.add(s.group);
  return [...REPORT_GROUPS, ...[...extra].sort((a, b) => a.localeCompare(b, 'vi'))];
};
const tName = (g) => (g ? teamName(g) : '(chưa xác định tổ)');
const m3F = (p) => p.m3f || 0;
const m3R = (p) => p.m3r || 0;
// Ô theo kiểu cột
const cell = (v, t) => (v == null || v === '' ? { v: null, s: XS.txt } : { v, s: XS[t] || XS.txt });
const dayCell = (k) => (k ? { d: k, s: XS.date } : { v: null, s: XS.txt });
function stampCell(stamp) { // "YYYY-MM-DD hh:mm:ss" → ngày giờ Excel
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(stamp || '');
  if (!m || m[1] === '') return { v: null, s: XS.txt };
  return { d: m[1], time: (+m[2] * 3600 + +m[3] * 60 + +m[4]) / 86400, s: XS.dt };
}

/* Bảng có tiêu đề + dữ liệu + dòng tổng (SUBTOTAL → lọc vẫn đúng). cols: [{h, w, t, k(row)=>v, sum}] */
function table(sh, cols, data, { filter = false, totalLabel = 'Tổng cộng', sumFn = 'SUBTOTAL(9,', total = true } = {}) {
  const hr = sh.row(cols.map((c) => ({ v: c.h, s: XS.head })), { ht: 45 });
  const first = hr + 1;
  for (const d of data) sh.row(cols.map((c) => cell(c.k(d), c.t)));
  const last = sh.next - 1;
  if (filter) sh.filter = `A${hr}:${XL.colName(cols.length - 1)}${Math.max(last, hr)}`;
  if (total) {
    sh.row(cols.map((c, i) => {
      if (i === 0) return { v: totalLabel, s: XS.tLbl };
      if (!c.sum) return { v: null, s: XS.tLbl };
      const val = data.reduce((s, d) => s + (Number(c.k(d)) || 0), 0);
      const L = XL.colName(i);
      const st = c.t === 'dec3' ? XS.tDec3 : c.t === 'dec1' ? XS.tDec1 : XS.tInt;
      return data.length ? { f: `${sumFn}${L}${first}:${L}${last})`, v: val, s: st } : { v: 0, s: st };
    }));
  }
  return { hr, first, last };
}

/* ----- Thu thập số liệu kỳ ----- */
function collectExport() {
  const [f, t] = rpRange();
  const rows = rpRows(f, t); // [{day, st, e, r, ng, n}] – cùng nguồn màn hình
  const groups = groupsAll();

  // Lũy kế đã báo đến hết ngày cuối kỳ (theo công đoạn)
  const cum = new Map();
  for (const [day, m] of P.daily) if (day <= t) for (const [id, v] of m) if (v.r) cum.set(id, (cum.get(id) || 0) + v.r);

  // Theo công đoạn (mo_route_id) trong kỳ
  const bySt = new Map();
  for (const r of rows) {
    let o = bySt.get(r.st.id);
    if (!o) bySt.set(r.st.id, (o = { st: r.st, r: 0, ng: 0, n: 0 }));
    o.r += r.r; o.ng += r.ng; o.n += r.n;
  }
  const steps = [...bySt.values()].filter((o) => Math.abs(o.r) > 1e-9 || o.ng).sort((a, b) => a.st.seq - b.st.seq);

  // Tổ
  const team = new Map(groups.map((g) => [g, { g, ct: 0, cum: 0, sp: 0, m3f: 0, m3r: 0, ng: 0, n: 0, days: new Set(), stages: new Map() }]));
  const xuong = { sp: 0, m3f: 0, m3r: 0, days: new Set() };
  const daily = new Map(dayList(f, t).map((d) => [d, { g: new Map(), sp: 0, m3f: 0 }]));
  for (const r of rows) {
    const st = r.st, p = st.part, g = st.group || '';
    let T = team.get(g);
    if (!T) team.set(g, (T = { g, ct: 0, cum: 0, sp: 0, m3f: 0, m3r: 0, ng: 0, n: 0, days: new Set(), stages: new Map() }));
    T.ng += r.ng; T.n += r.n;
    let sg = T.stages.get(st.stage);
    if (!sg) T.stages.set(st.stage, (sg = { stage: st.stage, r: 0, ng: 0, m3f: 0, cr: 0, cm3f: 0, cm3r: 0, n: 0 }));
    sg.r += r.r; sg.ng += r.ng; sg.m3f += r.r * m3F(p); sg.n += r.n;
    if (st.count) {
      T[kindOf(p)] += r.r; T.m3f += r.r * m3F(p); T.m3r += r.r * m3R(p);
      if (r.r > 1e-9) T.days.add(r.day);
      sg.cr += r.r; sg.cm3f += r.r * m3F(p); sg.cm3r += r.r * m3R(p);
      const D = daily.get(r.day);
      if (D) D.g.set(g, (D.g.get(g) || 0) + r.r * m3F(p));
    }
    if (isFinal(st)) {
      xuong.sp += r.r; xuong.m3f += r.r * m3F(p); xuong.m3r += r.r * m3R(p);
      if (r.r > 1e-9) xuong.days.add(r.day);
      const D = daily.get(r.day);
      if (D) { D.sp += r.r; D.m3f += r.r * m3F(p); }
    }
  }

  // Nhật ký (từng dòng Pallet Log trong kỳ, kể cả dòng lỗi có ngày)
  const cancelled = new Map(); // log_id bị huỷ → log_id dòng huỷ
  for (const lg of P.logs) {
    const note = String(lg.l.note || '').trim();
    if (note.startsWith('HUỶ ')) cancelled.set(note.slice(4).split(/\s/)[0], lg.l.log_id);
  }
  const journal = [];
  for (const lg of P.logs) {
    if (lg.day < f || lg.day > t) continue;
    const note = String(lg.l.note || '').trim();
    let kind = 'Ghi nhận';
    if (lg.transfer) kind = 'Chuyển LSX (không tính SL)';
    else if (note.startsWith('HUỶ ')) kind = 'Dòng huỷ';
    else if (note.startsWith('Bù CĐ bỏ qua')) kind = 'Ghi bù CĐ bỏ qua';
    if (!lg.transfer && cancelled.has(String(lg.l.log_id || ''))) kind += ' (đã bị huỷ)';
    const counted = !lg.transfer && lg.st.count;
    journal.push({ ...lg, kind, counted, cq: counted ? lg.qty : 0 });
  }
  for (const b of P.bad) {
    if (!b.day || b.day < f || b.day > t) continue;
    journal.push({ l: b.l, st: S.steps.get(b.id) || null, day: b.day, qty: b.qty, ng: b.ng, t: parseStamp(b.l.created_at), i: b.row - 2, kind: `Lỗi – không tính: ${b.why}`, counted: false, cq: 0, bad: true });
  }
  for (const b of P.held) { // dòng chưa được tổ trưởng xác nhận / đã xoá (App_ThongKeNS)
    if (!b.day || b.day < f || b.day > t) continue;
    journal.push({ l: b.l, st: b.st, day: b.day, qty: b.qty, ng: b.ng, t: parseStamp(b.l.created_at), i: b.row - 2, kind: `${b.why} – không tính`, counted: false, cq: 0, bad: true });
  }
  journal.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0) || a.i - b.i);

  const wday = wipDay();
  const wip = wipAsOf(wday);
  return { f, t, rows, groups, team, xuong, daily, steps, cum, journal, wday, wip };
}

/* ----- Dựng workbook ----- */
function buildExportSheets(X) {
  const { f, t } = X;
  const nDays = dayList(f, t).length;
  const sheets = [];
  const dataAt = S.fetchedAt ? new Date(S.fetchedAt) : null;
  const now = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const vnTime = (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  const sub = `Kỳ: ${rpLabel()} · từ ${fmtD(f)} đến ${fmtD(t)}`;
  const head = (sh, title, desc) => {
    sh.row([{ v: title, s: XS.title }], { ht: 22 });
    sh.row([{ v: `${sub}${desc ? ' · ' + desc : ''}`, s: XS.note }]);
    sh.row([]);
  };

  /* ---------- Sheet 1: Tổng quan ---------- */
  const s1 = new XL.Sheet('Tổng quan');
  s1.widths = [40, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14];
  s1.row([{ v: 'BÁO CÁO SẢN LƯỢNG – XƯỞNG 1 · NGHĨA SƠN CHI NHÁNH', s: XS.title }], { ht: 22 });
  s1.row([]);
  const nJ = X.journal.length;
  const cnt = (pred) => X.journal.filter(pred).length;
  const info = [
    ['Kỳ báo cáo', rpLabel()],
    ['Từ ngày', { d: f, s: XS.infoD }],
    ['Đến ngày', { d: t, s: XS.infoD }],
    ['Số ngày lịch', { v: nDays, s: XS.infoV }],
    ['Dữ liệu Google Sheet lúc', dataAt ? vnTime(dataAt) : ''],
    ['Thời điểm xuất file', vnTime(now)],
    ['Người xuất', (S.me && S.me.email) || ''],
    ['Nguồn số liệu', `Tab Pallet Log – ${nJ} dòng trong kỳ (ghi nhận ${cnt((j) => j.kind.startsWith('Ghi'))}, huỷ ${cnt((j) => j.kind.startsWith('Dòng huỷ'))}, chuyển LSX ${cnt((j) => j.transfer)}, lỗi không tính ${cnt((j) => j.bad)})`],
    ['m³ quy đổi', 'Theo BOM Wood: m³ tinh = cột m3_finish, m³ phôi = cột m3_rough; cụm/SP = tổng gỗ các chi tiết bên trong'],
  ];
  for (const [k, v] of info) s1.row([{ v: k, s: XS.infoK }, typeof v === 'object' ? v : { v, s: XS.infoV }]);
  s1.row([]);

  // 1. Sản lượng theo tổ
  s1.row([{ v: '1. Sản lượng theo tổ (ra khỏi tổ – tính ở công đoạn cuối cùng của tổ)', s: XS.section }]);
  const teamRows = X.groups.map((g) => X.team.get(g)).concat([...X.team.values()].filter((x) => !X.groups.includes(x.g)))
    .filter((x) => REPORT_GROUPS.includes(x.g) || x.n || x.m3f);
  table(s1, [
    { h: 'Tổ', k: (x) => tName(x.g) },
    { h: 'Chi tiết (cái)', t: 'int', k: (x) => x.ct },
    { h: 'Cụm (cái)', t: 'int', k: (x) => x.cum },
    { h: 'SP (cái)', t: 'int', k: (x) => x.sp },
    { h: 'm³ tinh', t: 'dec3', k: (x) => x.m3f },
    { h: 'm³ phôi', t: 'dec3', k: (x) => x.m3r },
    { h: 'Số ngày có sản lượng', t: 'int', k: (x) => x.days.size },
    { h: 'm³ tinh TB/ngày', t: 'dec3', k: (x) => (x.days.size ? x.m3f / x.days.size : 0) },
    { h: 'Hàng NG (cái)', t: 'int', k: (x) => x.ng },
    { h: 'Số dòng ghi nhận', t: 'int', k: (x) => x.n },
  ], teamRows, { total: false });
  const x = X.xuong;
  s1.row([{ v: 'Tổng xưởng – thành phẩm xong Đóng gói', s: XS.tLbl }, { v: null, s: XS.tLbl }, { v: null, s: XS.tLbl }, { v: x.sp, s: XS.tInt },
    { v: x.m3f, s: XS.tDec3 }, { v: x.m3r, s: XS.tDec3 }, { v: x.days.size, s: XS.tInt }, { v: x.days.size ? x.m3f / x.days.size : 0, s: XS.tDec3 }, { v: null, s: XS.tLbl }, { v: null, s: XS.tLbl }]);
  s1.row([{ v: 'Lưu ý: gỗ đi qua nhiều tổ nên KHÔNG cộng m³ các tổ với nhau. TB/ngày = tổng ÷ số ngày có sản lượng của tổ.', s: XS.note }]);
  s1.row([]);

  // 2. Theo ngày
  s1.row([{ v: '2. Sản lượng theo ngày – m³ tinh ra khỏi tổ', s: XS.section }]);
  const dRows = [...X.daily.entries()].map(([d, v]) => ({ d, ...v }));
  const dHr = s1.next;
  s1.row(['Ngày', ...REPORT_GROUPS.map((g) => `${tName(g)} (m³)`), 'Thành phẩm (SP)', 'Thành phẩm (m³)'].map((h) => ({ v: h, s: XS.head })), { ht: 30 });
  for (const r of dRows) {
    s1.row([{ d: r.d, s: XS.date }, ...REPORT_GROUPS.map((g) => ({ v: r.g.get(g) || 0, s: XS.dec3 })), { v: r.sp, s: XS.int }, { v: r.m3f, s: XS.dec3 }]);
  }
  if (dRows.length) {
    const a = dHr + 1, b = s1.next - 1;
    s1.row([{ v: 'Tổng kỳ', s: XS.tLbl }, ...REPORT_GROUPS.map((g, i) => ({ f: `SUM(${XL.colName(i + 1)}${a}:${XL.colName(i + 1)}${b})`, v: dRows.reduce((s, r) => s + (r.g.get(g) || 0), 0), s: XS.tDec3 })),
      { f: `SUM(${XL.colName(6)}${a}:${XL.colName(6)}${b})`, v: x.sp, s: XS.tInt }, { f: `SUM(${XL.colName(7)}${a}:${XL.colName(7)}${b})`, v: x.m3f, s: XS.tDec3 }]);
  }
  s1.row([]);

  // 3. Tổ × công đoạn
  s1.row([{ v: '3. Sản lượng theo tổ × công đoạn', s: XS.section }]);
  const stRows = [];
  for (const T of teamRows) {
    for (const sg of [...T.stages.values()].sort((a, b) => stageOrder(a.stage, b.stage))) {
      if (sg.n || Math.abs(sg.r) > 1e-9 || sg.ng) stRows.push({ g: T.g, ...sg }); // bỏ công đoạn chỉ có số suy ra
    }
  }
  table(s1, [
    { h: 'Tổ', k: (r) => tName(r.g) },
    { h: 'Công đoạn', k: (r) => r.stage },
    { h: 'SL đã báo (cái)', t: 'int', k: (r) => r.r },
    { h: 'Hàng NG (cái)', t: 'int', k: (r) => r.ng },
    { h: 'm³ tinh đã báo', t: 'dec3', k: (r) => r.m3f },
    { h: 'SL tính SL tổ (cái)', t: 'int', k: (r) => r.cr },
    { h: 'm³ tinh tính SL tổ', t: 'dec3', k: (r) => r.cm3f },
    { h: 'm³ phôi tính SL tổ', t: 'dec3', k: (r) => r.cm3r },
    { h: 'Số dòng ghi nhận', t: 'int', k: (r) => r.n },
  ], stRows, { total: false });
  s1.row([{ v: '"SL đã báo" = tổng số tổ báo ở công đoạn (dùng đối chiếu lương khoán theo công đoạn). "Tính SL tổ" = phần thuộc công đoạn cuối cùng của tổ (cộng lại = mục 1).', s: XS.note }]);
  s1.row([]);

  // 4. Tồn cuối kỳ theo tổ
  s1.row([{ v: `4. Hàng tồn trên chuyền (dở dang) đến hết ngày ${fmtD(X.wday)}`, s: XS.section }]);
  const wT = new Map();
  for (const w of X.wip) {
    let o = wT.get(w.group);
    if (!o) wT.set(w.group, (o = { g: w.group, ct: 0, cum: 0, sp: 0, m3f: 0, m3r: 0, cho: 0, do: 0, rap: 0, age: 0 }));
    o[kindOf(w.part)] += w.qty; o.m3f += w.qty * m3F(w.part); o.m3r += w.qty * m3R(w.part);
    o[w.kind] += w.qty * m3F(w.part);
    if (w.age > o.age) o.age = w.age;
  }
  const wRows = X.groups.map((g) => wT.get(g) || { g, ct: 0, cum: 0, sp: 0, m3f: 0, m3r: 0, cho: 0, do: 0, rap: 0, age: 0 })
    .concat([...wT.values()].filter((o) => !X.groups.includes(o.g)));
  table(s1, [
    { h: 'Tổ đang giữ hàng', k: (r) => tName(r.g) },
    { h: 'Chi tiết (cái)', t: 'int', k: (r) => r.ct, sum: true },
    { h: 'Cụm (cái)', t: 'int', k: (r) => r.cum, sum: true },
    { h: 'SP (cái)', t: 'int', k: (r) => r.sp, sum: true },
    { h: 'm³ tinh', t: 'dec3', k: (r) => r.m3f, sum: true },
    { h: 'm³ phôi', t: 'dec3', k: (r) => r.m3r, sum: true },
    { h: 'Trong đó chờ làm (m³ tinh)', t: 'dec3', k: (r) => r.cho, sum: true },
    { h: 'Đang làm dở (m³ tinh)', t: 'dec3', k: (r) => r.do, sum: true },
    { h: 'Chờ ráp (m³ tinh)', t: 'dec3', k: (r) => r.rap, sum: true },
    { h: 'Tồn lâu nhất (ngày)', t: 'int', k: (r) => r.age },
  ], wRows, { totalLabel: 'Tổng tồn trên chuyền', sumFn: 'SUM(' });
  s1.row([{ v: 'Mỗi món chỉ nằm ở 1 tổ nên m³ tồn CỘNG ĐƯỢC giữa các tổ. Chi tiết từng món: sheet "Tồn cuối kỳ".', s: XS.note }]);
  s1.row([]);

  // 5. Cách tính
  s1.row([{ v: '5. Cách tính & hướng dẫn đối chiếu', s: XS.section }]);
  for (const line of [
    'Sản lượng tổ = số chi tiết/cụm/SP RA KHỎI TỔ, tính tại công đoạn cuối cùng của tổ trong toàn bộ quy trình (MO Routing) phía sau của từng chi tiết, kể cả công đoạn trên cụm/SP cha.',
    '   VD tổ Dầu chỉ tính Nhúng dầu (cụm), không tính Cán dầu (chi tiết); tổ Lắp ráp chỉ tính Ráp thành phẩm khi SP còn bước ráp. Mỗi món gỗ được tính cho mỗi tổ đúng 1 lần.',
    'Chỉ tính số tổ THỰC BÁO trong Pallet Log (ngày = work_date), không cộng phần suy ra. Dòng HUỶ (số âm) trừ vào đúng ngày làm của dòng huỷ. Dòng CHUYỂN LSX không tính sản lượng.',
    'Tổng xưởng = thành phẩm (SP) xong công đoạn cuối (Đóng gói).',
    'Tồn trên chuyền = hàng tổ trước đã giao qua − hàng tổ đã giao đi (có suy diễn công đoạn bị bỏ qua); không gồm gỗ chưa vào Cắt thô và SP đã đóng gói.',
    'Đối chiếu: sheet "Chi tiết LSX" lọc cột "Tính SL tổ" = Có và lọc theo Tổ → tổng cột "SL/m³ tính SL tổ" = mục 1. Sheet "Nhật ký" lọc theo Tổ → tổng cột "SL/m³ tính SL tổ" = mục 1.',
    'Dòng tổng ở cuối các sheet chi tiết dùng hàm SUBTOTAL nên tự tính lại theo bộ lọc đang chọn.',
    'File không chứa đơn giá / thành tiền: kế toán áp đơn giá khoán theo công đoạn (sheet Chi tiết LSX) hoặc theo m³ (mục 1).',
  ]) s1.row([{ v: line, s: XS.infoV }]);
  sheets.push(s1);

  /* ---------- Sheet 2: Chi tiết LSX ---------- */
  const s2 = new XL.Sheet('Chi tiết LSX');
  head(s2, 'CHI TIẾT SẢN LƯỢNG THEO LỆNH SẢN XUẤT · CÔNG ĐOẠN', 'mỗi dòng = 1 công đoạn của 1 chi tiết/cụm/SP có ghi nhận trong kỳ');
  const c2 = [
    { h: 'LSX', w: 14, k: (o) => o.st.part.det.mo.no },
    { h: 'Khách hàng', w: 18, k: (o) => o.st.part.det.mo.customer },
    { h: 'STT dòng LSX', w: 7, t: 'ctr', k: (o) => o.st.part.det.stt },
    { h: 'Mã SP', w: 14, k: (o) => o.st.part.det.code },
    { h: 'Tên sản phẩm', w: 30, k: (o) => o.st.part.det.name },
    { h: 'SL đơn hàng (SP)', w: 10, t: 'int', k: (o) => o.st.part.det.qty },
    { h: 'Loại', w: 9, t: 'ctr', k: (o) => levelVi(o.st.part) },
    { h: 'Mã chi tiết', w: 12, k: (o) => o.st.part.code },
    { h: 'Tên chi tiết / cụm', w: 26, k: (o) => o.st.part.name },
    { h: 'Quy cách (dày × rộng × dài mm)', w: 18, k: (o) => o.st.part.size },
    { h: 'Vật liệu', w: 12, k: (o) => o.st.part.material },
    { h: 'SL / SP', w: 7, t: 'dec1', k: (o) => o.st.part.qtyPer },
    { h: 'SL yêu cầu (cái)', w: 10, t: 'int', k: (o) => o.st.qtyReq },
    { h: 'STT CĐ', w: 6, t: 'ctr', k: (o) => o.st.no },
    { h: 'Công đoạn', w: 18, k: (o) => o.st.stage },
    { h: 'Tổ', w: 11, k: (o) => tName(o.st.group) },
    { h: 'Tính SL tổ', w: 8, t: 'ctr', k: (o) => (o.st.count ? 'Có' : 'Không') },
    { h: 'SL đã báo trong kỳ (cái)', w: 11, t: 'int', k: (o) => o.r, sum: true },
    { h: 'Hàng NG trong kỳ (cái)', w: 10, t: 'int', k: (o) => o.ng, sum: true },
    { h: 'm³ tinh / cái', w: 11, t: 'dec3', k: (o) => +m3F(o.st.part).toFixed(6) },
    { h: 'm³ phôi / cái', w: 11, t: 'dec3', k: (o) => +m3R(o.st.part).toFixed(6) },
    { h: 'm³ tinh đã báo', w: 11, t: 'dec3', k: (o) => o.r * m3F(o.st.part), sum: true },
    { h: 'm³ phôi đã báo', w: 11, t: 'dec3', k: (o) => o.r * m3R(o.st.part), sum: true },
    { h: 'SL tính SL tổ (cái)', w: 11, t: 'int', k: (o) => (o.st.count ? o.r : 0), sum: true },
    { h: 'm³ tinh tính SL tổ', w: 11, t: 'dec3', k: (o) => (o.st.count ? o.r * m3F(o.st.part) : 0), sum: true },
    { h: 'm³ phôi tính SL tổ', w: 11, t: 'dec3', k: (o) => (o.st.count ? o.r * m3R(o.st.part) : 0), sum: true },
    { h: `Lũy kế đã báo đến ${fmtDM(t)} (cái)`, w: 11, t: 'int', k: (o) => X.cum.get(o.st.id) || 0 },
    { h: 'Còn lại so với yêu cầu (cái)', w: 11, t: 'int', k: (o) => Math.max(0, o.st.qtyReq - (X.cum.get(o.st.id) || 0)) },
    { h: '% hoàn thành', w: 9, t: 'pct', k: (o) => (o.st.qtyReq ? (X.cum.get(o.st.id) || 0) / o.st.qtyReq : null) },
    { h: 'Số dòng ghi nhận', w: 8, t: 'int', k: (o) => o.n, sum: true },
    { h: 'Mã công đoạn (mo_route_id)', w: 28, k: (o) => o.st.id },
  ];
  s2.widths = c2.map((c) => c.w);
  const t2 = table(s2, c2, X.steps, { filter: true });
  s2.freeze = t2.hr;
  sheets.push(s2);

  /* ---------- Sheet 3: Nhật ký ---------- */
  const s3 = new XL.Sheet('Nhật ký');
  head(s3, 'NHẬT KÝ SẢN LƯỢNG HÀNG NGÀY (PALLET LOG)', 'mỗi dòng = 1 lượt ghi; dòng huỷ giữ nguyên số âm; dòng tô vàng = không tính sản lượng');
  const pt = (j) => (j.st ? j.st.part : null);
  const c3 = [
    { h: 'Ngày làm', w: 11, k: (j) => j.day, date: true },
    { h: 'Thứ', w: 5, t: 'ctr', k: (j) => WD[toDate(j.day).getDay()] },
    { h: 'Thời điểm ghi', w: 18, k: (j) => j.t, stamp: true },
    { h: 'LSX', w: 14, k: (j) => pt(j)?.det.mo.no },
    { h: 'STT dòng LSX', w: 7, t: 'ctr', k: (j) => pt(j)?.det.stt },
    { h: 'Tên sản phẩm', w: 28, k: (j) => pt(j)?.det.name },
    { h: 'Loại', w: 9, t: 'ctr', k: (j) => (pt(j) ? levelVi(pt(j)) : '') },
    { h: 'Mã chi tiết', w: 12, k: (j) => pt(j)?.code },
    { h: 'Tên chi tiết / cụm', w: 26, k: (j) => pt(j)?.name },
    { h: 'Quy cách (mm)', w: 16, k: (j) => pt(j)?.size },
    { h: 'STT CĐ', w: 6, t: 'ctr', k: (j) => j.st?.no },
    { h: 'Công đoạn', w: 18, k: (j) => j.st?.stage },
    { h: 'Tổ', w: 11, k: (j) => (j.st ? tName(j.st.group) : '') },
    { h: 'SL đạt (cái)', w: 10, t: 'int', k: (j) => j.qty, sum: true },
    { h: 'Hàng NG (cái)', w: 9, t: 'int', k: (j) => j.ng || 0, sum: true },
    { h: 'm³ tinh / cái', w: 11, t: 'dec3', k: (j) => (pt(j) ? +m3F(pt(j)).toFixed(6) : null) },
    { h: 'm³ tinh', w: 11, t: 'dec3', k: (j) => (pt(j) ? j.qty * m3F(pt(j)) : 0), sum: true },
    { h: 'm³ phôi', w: 11, t: 'dec3', k: (j) => (pt(j) ? j.qty * m3R(pt(j)) : 0), sum: true },
    { h: 'Loại dòng', w: 24, k: (j) => j.kind },
    { h: 'Tính SL tổ', w: 8, t: 'ctr', k: (j) => (j.counted ? 'Có' : 'Không') },
    { h: 'SL tính SL tổ (cái)', w: 11, t: 'int', k: (j) => j.cq, sum: true },
    { h: 'm³ tinh tính SL tổ', w: 11, t: 'dec3', k: (j) => (j.counted ? j.cq * m3F(pt(j)) : 0), sum: true },
    { h: 'm³ phôi tính SL tổ', w: 11, t: 'dec3', k: (j) => (j.counted ? j.cq * m3R(pt(j)) : 0), sum: true },
    { h: 'Ghi chú', w: 30, k: (j) => j.l.note },
    { h: 'Công nhân', w: 14, k: (j) => j.l.worker },
    { h: 'Người ghi', w: 26, k: (j) => j.l.created_by },
    { h: 'Mã pallet', w: 10, k: (j) => j.l.pallet_id },
    { h: 'Mã dòng (log_id)', w: 10, k: (j) => j.l.log_id },
    { h: 'Mã công đoạn (mo_route_id)', w: 28, k: (j) => j.l.mo_route_id },
  ];
  s3.widths = c3.map((c) => c.w);
  const h3 = s3.row(c3.map((c) => ({ v: c.h, s: XS.head })), { ht: 45 });
  for (const j of X.journal) {
    const off = j.bad || j.transfer;
    s3.row(c3.map((c) => {
      const v = c.k(j);
      if (c.date) return dayCell(v);
      if (c.stamp) return stampCell(v);
      if (off && c.h === 'Loại dòng') return { v, s: XS.warn };
      return cell(v, c.t);
    }));
  }
  const a3 = h3 + 1, b3 = s3.next - 1;
  s3.filter = `A${h3}:${XL.colName(c3.length - 1)}${Math.max(b3, h3)}`;
  s3.row(c3.map((c, i) => {
    if (i === 0) return { v: 'Tổng cộng', s: XS.tLbl };
    if (!c.sum) return { v: null, s: XS.tLbl };
    const L = XL.colName(i), val = X.journal.reduce((s, j) => s + (Number(c.k(j)) || 0), 0);
    const st = c.t === 'dec3' ? XS.tDec3 : XS.tInt;
    return X.journal.length ? { f: `SUBTOTAL(9,${L}${a3}:${L}${b3})`, v: val, s: st } : { v: 0, s: st };
  }));
  s3.freeze = h3;
  sheets.push(s3);

  /* ---------- Sheet 4: Tồn cuối kỳ ---------- */
  const s4 = new XL.Sheet('Tồn cuối kỳ');
  head(s4, `HÀNG TỒN TRÊN CHUYỀN (DỞ DANG) ĐẾN HẾT NGÀY ${fmtD(X.wday)}`, 'tồn = đã giao tới tổ − đã giao đi; tuổi tồn theo nhập trước – ra trước');
  const WK = { cho: 'Chờ làm', do: 'Đang làm dở', rap: 'Chờ ráp' };
  const wList = [...X.wip].sort((a, b) => groupsAll().indexOf(a.group) - groupsAll().indexOf(b.group)
    || a.part.det.mo.no.localeCompare(b.part.det.mo.no, 'vi', { numeric: true }) || num(a.part.det.stt) - num(b.part.det.stt) || a.from.seq - b.from.seq);
  const c4 = [
    { h: 'Tổ đang giữ hàng', w: 12, k: (w) => tName(w.group) },
    { h: 'Tình trạng', w: 11, k: (w) => WK[w.kind] || w.kind },
    { h: 'LSX', w: 14, k: (w) => w.part.det.mo.no },
    { h: 'STT dòng LSX', w: 7, t: 'ctr', k: (w) => w.part.det.stt },
    { h: 'Tên sản phẩm', w: 28, k: (w) => w.part.det.name },
    { h: 'Loại', w: 9, t: 'ctr', k: (w) => levelVi(w.part) },
    { h: 'Mã chi tiết', w: 12, k: (w) => w.part.code },
    { h: 'Tên chi tiết / cụm', w: 26, k: (w) => w.part.name },
    { h: 'Quy cách (mm)', w: 16, k: (w) => w.part.size },
    { h: 'Đã xong công đoạn', w: 18, k: (w) => w.from.stage },
    { h: 'Tổ giao', w: 11, k: (w) => tName(w.from.group) },
    { h: 'Chờ vào công đoạn', w: 18, k: (w) => (w.kind === 'rap' ? `${w.to.stage} – ${w.to.part.name}` : w.to.stage) },
    { h: 'SL tồn (cái)', w: 10, t: 'int', k: (w) => w.qty, sum: true },
    { h: 'm³ tinh / cái', w: 11, t: 'dec3', k: (w) => +m3F(w.part).toFixed(6) },
    { h: 'm³ tinh', w: 11, t: 'dec3', k: (w) => w.qty * m3F(w.part), sum: true },
    { h: 'm³ phôi', w: 11, t: 'dec3', k: (w) => w.qty * m3R(w.part), sum: true },
    { h: 'Tồn từ ngày', w: 11, k: (w) => w.since, date: true },
    { h: 'Số ngày tồn', w: 8, t: 'int', k: (w) => w.age },
  ];
  s4.widths = c4.map((c) => c.w);
  const h4 = s4.row(c4.map((c) => ({ v: c.h, s: XS.head })), { ht: 45 });
  for (const w of wList) s4.row(c4.map((c) => (c.date ? dayCell(c.k(w)) : cell(c.k(w), c.t))));
  const a4 = h4 + 1, b4 = s4.next - 1;
  s4.filter = `A${h4}:${XL.colName(c4.length - 1)}${Math.max(b4, h4)}`;
  s4.row(c4.map((c, i) => {
    if (i === 0) return { v: 'Tổng cộng', s: XS.tLbl };
    if (!c.sum) return { v: null, s: XS.tLbl };
    const L = XL.colName(i), val = wList.reduce((s, w) => s + (Number(c.k(w)) || 0), 0);
    return wList.length ? { f: `SUBTOTAL(9,${L}${a4}:${L}${b4})`, v: val, s: c.t === 'dec3' ? XS.tDec3 : XS.tInt } : { v: 0, s: XS.tInt };
  }));
  s4.freeze = h4;
  sheets.push(s4);
  return sheets;
}

async function exportExcel() {
  if (!S.mos.length) return;
  const btn = $('#rp-xlsx');
  const label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Đang tạo file…'; }
  try {
    const X = collectExport();
    const blob = await XL.book(buildExportSheets(X));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `San_luong_Xuong1_${X.f}${X.t !== X.f ? '_' + X.t : ''}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  } catch (e) {
    console.error(e);
    alert(`Không tạo được file Excel: ${e.message}`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}
