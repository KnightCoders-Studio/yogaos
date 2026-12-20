"use client";
/**
 * Minimal, SAFE markdown → React renderer for model output and release notes.
 * Everything is rendered as React text nodes (auto-escaped) — no dangerouslySetInnerHTML.
 * Supports: headings, paragraphs, bold/italic/strike, inline code, fenced code, links (http/https/mailto/relative only),
 * ordered/unordered (nested) lists, blockquotes, horizontal rules and GFM tables.
 */
import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const INLINE = /(\\[\\`*_{}[\]()#+\-.!|~>])|(`+)([^`]|[^`][\s\S]*?[^`])\2(?!`)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*(?!\s)([\s\S]+?)\*|(?<![\w])_(?!\s)([\s\S]+?)_(?![\w])|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^(https?:\/\/|mailto:)/i.test(h)) return h;
  if ((/^\/(?![\/\\])/.test(h) && !h.includes("\\")) || h.startsWith("#")) return h;
  return null;
}

export function renderInline(s: string, k = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of s.matchAll(INLINE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(s.slice(last, idx));
    const key = `${k}-${n++}`;
    if (m[1]) out.push(m[1].slice(1));
    else if (m[2]) out.push(<code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{m[3]}</code>);
    else if (m[4] !== undefined || m[5] !== undefined) out.push(<strong key={key} className="font-semibold">{renderInline(m[4] ?? m[5], key)}</strong>);
    else if (m[6] !== undefined) out.push(<del key={key}>{renderInline(m[6], key)}</del>);
    else if (m[7] !== undefined || m[8] !== undefined) out.push(<em key={key}>{renderInline(m[7] ?? m[8], key)}</em>);
    else if (m[9] !== undefined) {
      const href = safeHref(m[10]);
      const label = renderInline(m[9], key);
      out.push(href ? <a key={key} href={href} className="text-primary underline underline-offset-2" {...(href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}>{label}</a> : <Fragment key={key}>{label}</Fragment>);
    } else if (m[11]) out.push(<a key={key} href={m[11]} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2 break-all">{m[11]}</a>);
    last = idx + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "code"; lang: string; text: string }
  | { t: "hr" }
  | { t: "quote"; text: string }
  | { t: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { t: "table"; head: string[]; align: ("left" | "center" | "right" | null)[]; rows: string[][] };
type ListItem = { text: string; children: Block[] };

const NUMERIC_CELL = /^[-+]?[₹$]?\s?[\d,]+(\.\d+)?\s?(%|[kKmMlL]|h|d|hrs?|days?)?$|^[—–-]$/;

const LIST_RE =/^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const isTableSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const splitRow = (l: string) => {
  let s = l.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
};
const startsBlock = (l: string, next?: string) =>
  /^(#{1,6})\s/.test(l) || /^```/.test(l) || /^>\s?/.test(l) || LIST_RE.test(l) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l) || (l.trim().startsWith("|") && !!next && isTableSep(next));

function parseList(lines: string[], i: number): [Block, number] {
  const first = lines[i].match(LIST_RE)!;
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  while (i < lines.length) {
    const l = lines[i];
    const m = l.match(LIST_RE);
    if (m && m[1].length === baseIndent && /\d/.test(m[2]) === ordered) {
      items.push({ text: m[3], children: [] });
      i++;
      continue;
    }
    if (m && m[1].length > baseIndent && items.length) {
      const [sub, ni] = parseList(lines, i);
      items[items.length - 1].children.push(sub);
      i = ni;
      continue;
    }
    if (l.trim() && /^\s{2,}/.test(l) && items.length && !m) {
      items[items.length - 1].text += " " + l.trim();
      i++;
      continue;
    }
    break;
  }
  return [{ t: "list", ordered, start: ordered ? Number(first[2].replace(/\D/g, "")) || 1 : 1, items }, i];
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const fence = l.match(/^```\s*([\w+-]*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push({ t: "code", lang: fence[1], text: body.join("\n") });
      continue;
    }
    const h = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { blocks.push({ t: "h", level: h[1].length, text: h[2] }); i++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { blocks.push({ t: "hr" }); i++; continue; }
    if (l.trim().startsWith("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(l);
      const align = splitRow(lines[i + 1]).map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : null));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(splitRow(lines[i++]));
      blocks.push({ t: "table", head, align, rows });
      continue;
    }
    if (/^>\s?/.test(l)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push({ t: "quote", text: body.join("\n") });
      continue;
    }
    if (LIST_RE.test(l)) {
      const [b, ni] = parseList(lines, i);
      blocks.push(b);
      i = ni;
      continue;
    }
    const para: string[] = [l.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) para.push(lines[i++].trim());
    blocks.push({ t: "p", text: para.join("\n") });
  }
  return blocks;
}

function withBreaks(text: string, key: string) {
  const parts = text.split("\n");
  return parts.map((p, i) => <Fragment key={`${key}-l${i}`}>{renderInline(p, `${key}-l${i}`)}{i < parts.length - 1 && <br />}</Fragment>);
}

function renderBlock(b: Block, key: string): ReactNode {
  switch (b.t) {
    case "h": {
      const cls = ["", "text-lg font-semibold mt-4 first:mt-0", "text-base font-semibold mt-4 first:mt-0", "text-sm font-semibold mt-3 first:mt-0", "text-sm font-semibold mt-3", "text-sm font-medium mt-2", "text-sm font-medium mt-2"][b.level];
      const Tag = (["h3", "h3", "h4", "h5", "h6", "h6", "h6"] as const)[b.level];
      return <Tag key={key} className={cls}>{renderInline(b.text, key)}</Tag>;
    }
    case "p": return <p key={key} className="leading-relaxed">{withBreaks(b.text, key)}</p>;
    case "hr": return <hr key={key} className="my-3 border-border" />;
    case "code": return <pre key={key} className="overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed"><code>{b.text}</code></pre>;
    case "quote": return <blockquote key={key} className="border-l-2 border-primary/40 pl-3 text-muted-foreground">{parseMarkdown(b.text).map((x, i) => renderBlock(x, `${key}-${i}`))}</blockquote>;
    case "list": {
      const Tag = b.ordered ? "ol" : "ul";
      return (
        <Tag key={key} start={b.ordered && b.start !== 1 ? b.start : undefined} className={cn("space-y-1 pl-5", b.ordered ? "list-decimal" : "list-disc", "marker:text-muted-foreground")}>
          {b.items.map((it, i) => (
            <li key={`${key}-${i}`} className="leading-relaxed">
              {renderInline(it.text, `${key}-${i}`)}
              {it.children.map((c, j) => <div key={j} className="mt-1">{renderBlock(c, `${key}-${i}-${j}`)}</div>)}
            </li>
          ))}
        </Tag>
      );
    }
    case "table": {
      // numeric columns (every non-empty cell looks like a number / %, ₹ amount, +/- delta) are right-aligned
      const numeric = b.head.map((_, ci) => {
        const vals = b.rows.map((r) => (r[ci] ?? "").replace(/[*_`]/g, "").trim()).filter(Boolean);
        return vals.length > 0 && vals.every((v) => NUMERIC_CELL.test(v));
      });
      const alignOf = (ci: number) => b.align[ci] ?? (numeric[ci] ? "right" : undefined);
      return (
        <div key={key} className="my-1 overflow-x-auto rounded-xl border bg-card shadow-xs">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="bg-muted/60">
                {b.head.map((h, i) => (
                  <th key={i} className="border-b px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap" style={{ textAlign: alignOf(i) }}>
                    {renderInline(h, `${key}-h${i}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{b.rows.map((r, ri) => (
              <tr key={ri} className="border-b transition-colors last:border-b-0 even:bg-muted/25 hover:bg-primary/5">
                {b.head.map((_, ci) => (
                  <td key={ci} className={cn("px-3 py-2 align-top", ci === 0 && "font-medium", numeric[ci] && "tabular-nums whitespace-nowrap")} style={{ textAlign: alignOf(ci) }}>
                    {renderInline(r[ci] ?? "", `${key}-${ri}-${ci}`)}
                  </td>
                ))}
              </tr>
            ))}</tbody>
          </table>
        </div>
      );
    }
  }
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = parseMarkdown(text);
  return <div className={cn("space-y-2.5 text-sm break-words", className)}>{blocks.map((b, i) => renderBlock(b, `b${i}`))}</div>;
}
