// 小型、安全的 Markdown 渲染器：只用 DOM API（createElement / textContent），不使用 innerHTML。
// 支援：程式碼區塊、標題、清單、引用、表格、分隔線、粗體、斜體、行內程式碼、http(s) 連結。

const RE_FENCE = /^\s*```/;
const RE_HEADING = /^(#{1,6})\s+(.*)$/;
const RE_HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const RE_LIST = /^\s*([-*+]|\d+[.)])\s+(.*)$/;
const RE_QUOTE = /^\s*>\s?(.*)$/;
// 分隔線每格只要 1 個以上的 -（如 :-:、---、:--），模型常寫成 |:---|:-:|:-:|
const RE_TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

function el(tag, className) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

function appendInline(parent, text) {
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parent.append(text.slice(last, m.index));
    const tok = m[0];
    if (m[1]) {
      const c = el("code", "inline");
      c.textContent = tok.slice(1, -1);
      parent.append(c);
    } else if (m[2]) {
      const b = el("strong");
      appendInline(b, tok.slice(2, -2));
      parent.append(b);
    } else if (m[3]) {
      const i = el("em");
      appendInline(i, tok.slice(1, -1));
      parent.append(i);
    } else {
      const close = tok.indexOf("](");
      const a = el("a");
      a.textContent = tok.slice(1, close);
      a.href = tok.slice(close + 2, -1);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      parent.append(a);
    }
    last = re.lastIndex;
  }
  if (last < text.length) parent.append(text.slice(last));
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function buildTable(head, rows) {
  const wrap = el("div", "table-wrap");
  const table = el("table");
  const thead = el("thead");
  const trh = el("tr");
  for (const c of head) {
    const th = el("th");
    appendInline(th, c);
    trh.append(th);
  }
  thead.append(trh);
  const tbody = el("tbody");
  for (const r of rows) {
    const tr = el("tr");
    for (let k = 0; k < head.length; k++) {
      const td = el("td");
      appendInline(td, r[k] ?? "");
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

// 程式碼區塊內容若整段都是 Markdown 表格（表頭 + 分隔線 + 資料列），回傳 {head, rows}，否則 null。
// 小模型常把表格誤包進 ```，這裡把它還原成表格顯示。
function asMarkdownTable(buf) {
  const ls = buf.filter((l) => l.trim());
  if (ls.length < 2 || !ls[0].includes("|") || !RE_TABLE_SEP.test(ls[1])) return null;
  if (!ls.every((l) => l.includes("|"))) return null;
  return { head: splitRow(ls[0]), rows: ls.slice(2).map(splitRow) };
}

function isBlockStart(line, next) {
  return (
    RE_FENCE.test(line) ||
    RE_HEADING.test(line) ||
    RE_HR.test(line) ||
    RE_LIST.test(line) ||
    RE_QUOTE.test(line) ||
    (line.includes("|") && next !== undefined && RE_TABLE_SEP.test(next))
  );
}

export function renderMarkdown(root, text) {
  root.textContent = "";
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // 程式碼區塊（串流中尚未關閉也照常顯示）
    if (RE_FENCE.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !RE_FENCE.test(lines[i])) buf.push(lines[i++]);
      i++; // 跳過結尾 ```
      const tbl = asMarkdownTable(buf);
      if (tbl) {
        root.append(buildTable(tbl.head, tbl.rows));
        continue;
      }
      const pre = el("pre");
      const code = el("code");
      code.textContent = buf.join("\n");
      pre.append(code);
      root.append(pre);
      continue;
    }

    let m = line.match(RE_HEADING);
    if (m) {
      const h = el("div", `h h${m[1].length}`);
      appendInline(h, m[2]);
      root.append(h);
      i++;
      continue;
    }

    if (RE_HR.test(line)) {
      root.append(el("hr"));
      i++;
      continue;
    }

    // 表格
    if (line.includes("|") && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(splitRow(lines[i++]));
      root.append(buildTable(head, rows));
      continue;
    }

    // 清單（不處理巢狀縮排，一律攤平）
    m = line.match(RE_LIST);
    if (m) {
      const ordered = /\d/.test(m[1]);
      const list = el(ordered ? "ol" : "ul");
      while (i < lines.length && (m = lines[i].match(RE_LIST))) {
        const li = el("li");
        appendInline(li, m[2]);
        list.append(li);
        i++;
      }
      root.append(list);
      continue;
    }

    // 引用
    if (RE_QUOTE.test(line)) {
      const buf = [];
      while (i < lines.length && (m = lines[i].match(RE_QUOTE))) {
        buf.push(m[1]);
        i++;
      }
      const bq = el("blockquote");
      appendInline(bq, buf.join("\n"));
      root.append(bq);
      continue;
    }

    // 段落
    const buf = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i], lines[i + 1])) buf.push(lines[i++]);
    const p = el("p");
    appendInline(p, buf.join("\n"));
    root.append(p);
  }
}
