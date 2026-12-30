import test from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { parseCsv, parseXlsx, parseXlsxSheets } from "../src/tabular.mjs";

function storedZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name);
    const data = Buffer.from(content);
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, nameBuffer, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8); central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14); central.writeUInt32LE(checksum, 16); central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + data.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(centralBuffer.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuffer, end]);
}

test("CSV parser handles BOM, quoted commas, escaped quotes and newlines", () => {
  const rows = parseCsv('\uFEFF昵称,简介,销售额\r\n"奶油,柯基","会说""你好""\n和坐下",1.2万\r\n');
  assert.deepEqual(rows, [{ 昵称: "奶油,柯基", 简介: '会说"你好"\n和坐下', 销售额: "1.2万" }]);
});

test("XLSX parser reads shared strings and numeric cells from the first worksheet", () => {
  const shared = `<sst><si><t>达人昵称</t></si><si><t>销售额</t></si><si><t>奶油柯基</t></si></sst>`;
  const sheet = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>125000</v></c></row></sheetData></worksheet>`;
  const xlsx = storedZip({ "xl/sharedStrings.xml": shared, "xl/worksheets/sheet1.xml": sheet });
  assert.deepEqual(parseXlsx(xlsx), [{ 达人昵称: "奶油柯基", 销售额: "125000" }]);
});

test("multi-sheet XLSX reader preserves workbook sheet names", () => {
  const shared = `<sst><si><t>昵称</t></si><si><t>挂车甲</t></si><si><t>直播乙</t></si></sst>`;
  const sheet1 = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row></sheetData></worksheet>`;
  const sheet2 = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c></row></sheetData></worksheet>`;
  const workbook = `<workbook xmlns:r="relationships"><sheets><sheet name="挂车达人" sheetId="1" r:id="rId1"/><sheet name="直播达人" sheetId="2" r:id="rId2"/></sheets></workbook>`;
  const rels = `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`;
  const sheets = parseXlsxSheets(storedZip({ "xl/sharedStrings.xml": shared, "xl/workbook.xml": workbook, "xl/_rels/workbook.xml.rels": rels, "xl/worksheets/sheet1.xml": sheet1, "xl/worksheets/sheet2.xml": sheet2 }));
  assert.deepEqual(sheets.map((sheet) => [sheet.name, sheet.rows[0].昵称]), [["挂车达人", "挂车甲"], ["直播达人", "直播乙"]]);
});
