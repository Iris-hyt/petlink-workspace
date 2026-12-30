import { inflateRawSync } from "node:zlib";

function splitDelimitedLine(line, delimiter) {
  let count = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === delimiter && !quoted) count += 1;
  }
  return count;
}

export function parseCsv(input) {
  const text = String(input || "").replace(/^\uFEFF/, "");
  if (!text.trim()) return [];
  const firstLine = text.split(/\r?\n/, 1)[0];
  const candidates = [",", "\t", ";"];
  const delimiter = candidates.reduce((best, current) =>
    splitDelimitedLine(firstLine, current) > splitDelimitedLine(firstLine, best) ? current : best
  , ",");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  const headers = rows.shift()?.map((header, index) => header.trim() || `列${index + 1}`) || [];
  return rows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() || ""])));
}

function decodeXml(value = "") {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function columnIndex(reference = "") {
  const letters = reference.match(/[A-Z]+/i)?.[0]?.toUpperCase() || "";
  let index = 0;
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64;
  return Math.max(0, index - 1);
}

function unzipEntries(buffer) {
  const entries = new Map();
  let eocd = -1;
  const start = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= start; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是有效的 XLSX 文件（ZIP 结构缺失）");
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("XLSX 压缩目录损坏");
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error("XLSX 文件条目损坏");
    const localName = buffer.readUInt16LE(localOffset + 26);
    const localExtra = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    if (compressedSize > 25 * 1024 * 1024) throw new Error("XLSX 单个数据表过大");
    if (method === 0) entries.set(name, compressed);
    else if (method === 8) entries.set(name, inflateRawSync(compressed));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function xmlText(fragment) {
  return [...fragment.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1])).join("");
}

function parseSheetXml(sheetXml, sharedStrings) {
  const rawRows = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rawRows.length >= 20000) break;
    const cells = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] || "";
      const reference = attrs.match(/\br="([^"]+)"/)?.[1] || "";
      const type = attrs.match(/\bt="([^"]+)"/)?.[1] || "";
      const value = decodeXml(body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] || "");
      let content = value;
      if (type === "s") content = sharedStrings[Number(value)] || "";
      else if (type === "inlineStr") content = xmlText(body.match(/<is\b[^>]*>([\s\S]*?)<\/is>/)?.[1] || "");
      const index = reference ? columnIndex(reference) : cells.length;
      cells[index] = String(content ?? "").trim();
    }
    if (cells.some((value) => value)) rawRows.push(cells);
  }
  const headers = rawRows.shift()?.map((header, index) => header || `列${index + 1}`) || [];
  return rawRows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] || ""])));
}

function attributes(fragment) {
  return Object.fromEntries([...fragment.matchAll(/([\w:]+)="([^"]*)"/g)].map((match) => [match[1], decodeXml(match[2])]));
}

export function parseXlsxSheets(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const entries = unzipEntries(buffer);
  const sharedXml = entries.get("xl/sharedStrings.xml")?.toString("utf8") || "";
  const sharedStrings = [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((match) => xmlText(match[1]));
  const workbookXml = entries.get("xl/workbook.xml")?.toString("utf8") || "";
  const relsXml = entries.get("xl/_rels/workbook.xml.rels")?.toString("utf8") || "";
  const relationships = new Map();
  for (const match of relsXml.matchAll(/<Relationship\b([^>]+)\/?\s*>/g)) {
    const data = attributes(match[1]);
    if (data.Type?.endsWith("/worksheet") && data.Target) relationships.set(data.Id, `xl/${data.Target.replace(/^\/+/, "").replace(/^xl\//, "")}`);
  }
  const sheets = [];
  for (const match of workbookXml.matchAll(/<sheet\b([^>]+)\/?\s*>/g)) {
    const data = attributes(match[1]);
    const path = relationships.get(data["r:id"]);
    if (!path || !entries.has(path) || data.state === "veryHidden") continue;
    if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(path)) continue;
    sheets.push({ name: data.name || `Sheet${sheets.length + 1}`, rows: parseSheetXml(entries.get(path).toString("utf8"), sharedStrings) });
  }
  if (!sheets.length) {
    const legacyPaths = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
    for (const [index, path] of legacyPaths.entries()) sheets.push({ name: `Sheet${index + 1}`, rows: parseSheetXml(entries.get(path).toString("utf8"), sharedStrings) });
  }
  if (!sheets.length) throw new Error("XLSX 中没有可读取的工作表");
  return sheets;
}

export function parseXlsx(input) {
  return parseXlsxSheets(input)[0].rows;
}

export function parseTabularFile(filename, base64) {
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length > 15 * 1024 * 1024) throw new Error("文件超过 15MB，请拆分后再导入");
  if (/\.xlsx$/i.test(filename)) return { rows: parseXlsx(buffer), format: "xlsx" };
  if (/\.(csv|tsv|txt)$/i.test(filename)) return { rows: parseCsv(buffer.toString("utf8")), format: "csv" };
  throw new Error("仅支持 .xlsx、.csv、.tsv、.txt 文件");
}
