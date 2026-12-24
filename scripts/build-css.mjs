// Builds the stylesheets the pages actually load from the readable source, style.css.
//
//   node scripts/build-css.mjs   (or: npm run build:css)
//
// Outputs (do not edit by hand; edit style.css and re-run this script):
//   style.min.css      every page: style.css minified, without exact duplicate rules and
//                      without rules that only target EV-charging elements (.ev-*).
//   charging.min.css   charging pages only, loaded after style.min.css: the .ev-* rules.
//
// Transformations are deliberately conservative so the cascade does not change:
// - comments and redundant whitespace are removed (spaces inside values are kept);
// - when the exact same rule appears twice in the same context, the earlier copy is dropped
//   (the later copy already wins); for @keyframes the last definition of a name wins;
// - a rule moves to charging.min.css only when every selector in it targets an .ev-* element.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = await readFile(join(root, "style.css"), "utf8");

function stripComments(css) {
  let out = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "\"" || ch === "'") {
      const end = findStringEnd(css, i);
      out += css.slice(i, end + 1);
      i = end;
    } else if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function findStringEnd(css, start) {
  const quote = css[start];
  for (let i = start + 1; i < css.length; i++) {
    if (css[i] === "\\") i++;
    else if (css[i] === quote) return i;
  }
  return css.length - 1;
}

// Parses a block list into [{ prelude, body }] where body is a string (declarations) or a nested list.
function parseBlocks(css) {
  const nodes = [];
  let i = 0;
  while (i < css.length) {
    const open = nextChar(css, i, "{;");
    if (open === -1) break;
    const prelude = css.slice(i, open).trim();
    if (css[open] === ";") {
      if (prelude) nodes.push({ prelude, body: null });
      i = open + 1;
      continue;
    }
    const close = matchBrace(css, open);
    const inner = css.slice(open + 1, close);
    const nested = /^@(media|supports|layer|container|document)\b/i.test(prelude);
    nodes.push({ prelude, body: nested ? parseBlocks(inner) : inner });
    i = close + 1;
  }
  return nodes;
}

function nextChar(css, from, chars) {
  for (let i = from; i < css.length; i++) {
    if (css[i] === "\"" || css[i] === "'") i = findStringEnd(css, i);
    else if (chars.includes(css[i])) return i;
  }
  return -1;
}

function matchBrace(css, open) {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "\"" || css[i] === "'") i = findStringEnd(css, i);
    else if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return i;
  }
  throw new Error(`Unbalanced braces near: ${css.slice(open, open + 80)}`);
}

const squash = (text) => text.replace(/\s+/g, " ").trim();

function minifySelector(prelude) {
  return squash(prelude).replace(/\s*,\s*/g, ",").replace(/\s*>\s*/g, ">");
}

function minifyDeclarations(body) {
  // Split on semicolons outside strings and parentheses (e.g. data: URLs).
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\"" || ch === "'") i = findStringEnd(body, i);
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts
    .map((part) => squash(part))
    .filter(Boolean)
    .map((part) => {
      const colon = part.indexOf(":");
      return colon === -1 ? part : `${part.slice(0, colon).trim()}:${part.slice(colon + 1).trim()}`;
    })
    .join(";");
}

function serialize(nodes) {
  return nodes.map((node) => {
    if (node.body === null) return `${squash(node.prelude)};`;
    if (Array.isArray(node.body)) return `${squash(node.prelude)}{${serialize(node.body)}}`;
    if (/^@/.test(node.prelude) && /^@(keyframes|-webkit-keyframes)\b/i.test(node.prelude)) {
      return `${squash(node.prelude)}{${serialize(parseBlocks(node.body))}}`;
    }
    if (/^@/.test(node.prelude)) return `${squash(node.prelude)}{${minifyDeclarations(node.body)}}`;
    return `${minifySelector(node.prelude)}{${minifyDeclarations(node.body)}}`;
  }).join("");
}

// Drops earlier exact duplicates and earlier same-name @keyframes within one block list.
function dedupe(nodes) {
  const keyed = nodes.map((node) => {
    const body = Array.isArray(node.body) ? dedupe(node.body) : node.body;
    const copy = { ...node, body };
    const keyframes = /^@(-webkit-)?keyframes\s+(\S+)/i.exec(node.prelude);
    copy.key = keyframes ? `@keyframes ${keyframes[2]}` : serialize([copy]);
    return copy;
  });
  const lastIndex = new Map();
  keyed.forEach((node, index) => lastIndex.set(node.key, index));
  return keyed.filter((node, index) => lastIndex.get(node.key) === index);
}

const isEvSelector = (selector) => /(^|[\s>+~,(])\.ev-[\w-]/.test(` ${selector.trim()}`);
function isEvOnlyRule(node) {
  if (node.body === null || /^@/.test(node.prelude)) return false;
  return minifySelector(node.prelude).split(",").every(isEvSelector);
}

// Splits a block list into [core, ev] keeping nesting (e.g. @media wrappers) intact.
function split(nodes) {
  const core = [];
  const ev = [];
  for (const node of nodes) {
    if (Array.isArray(node.body)) {
      const [innerCore, innerEv] = split(node.body);
      if (innerCore.length) core.push({ ...node, body: innerCore });
      if (innerEv.length) ev.push({ ...node, body: innerEv });
    } else if (/^@(-webkit-)?keyframes\s+ev-/i.test(node.prelude) || isEvOnlyRule(node)) {
      ev.push(node);
    } else {
      core.push(node);
    }
  }
  return [core, ev];
}

const header = "/* Generated by scripts/build-css.mjs from style.css. Edit style.css, then run: npm run build:css */\n";
const tree = dedupe(parseBlocks(stripComments(source)));
const [core, ev] = split(tree);
const coreCss = `${header}${serialize(core)}\n`;
const evCss = `${header}${serialize(ev)}\n`;

await writeFile(join(root, "style.min.css"), coreCss, "utf8");
await writeFile(join(root, "charging.min.css"), evCss, "utf8");
console.log(`style.css ${source.length} B -> style.min.css ${coreCss.length} B + charging.min.css ${evCss.length} B`);
