'use strict';

/**
 * Bikeshed's output carries no source line numbers, so scroll sync works from
 * anchors: places in the source that can be found again in the output.
 *
 * Each anchor is { line, id } or { line, heading } or { line, dfn }, where
 * heading and dfn are plain text. Lines are 0-based.
 */
function findAnchors(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const anchors = [];
  let skipTo = null; // regex that ends a block with no headings or ids in it
  let inPre = null; // regex that ends the code block we are in
  const endsLater = (ending, i) => lines.slice(i + 1).some((line) => ending.test(line));

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (skipTo) {
      const end = skipTo.exec(line);
      if (!end) continue;
      line = line.slice(end.index + end[0].length);
      skipTo = null;
    }
    if (!inPre) line = line.replace(/(`+)(?!`).*?[^`]\1(?!`)/g, (code) => code.replace(/[<{]/g, ' ')); // Prose about tags.
    line = line.replace(/<!--.*?-->/g, '');
    const block = /<!--|<(script|style)\b[^>]*>/i.exec(line);
    if (block) {
      const ending = block[1] ? new RegExp(`</${block[1]}\\s*>`, 'i') : /-->/;
      const rest = line.slice(block.index + block[0].length);
      if (!ending.test(rest) && endsLater(ending, i)) skipTo = ending;
      line = line.slice(0, block.index);
    }

    for (const m of line.matchAll(/<[a-z][^>]*?\sid\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)) {
      anchors.push({ line: i, id: m[1] ?? m[2] ?? m[3] });
    }
    for (const m of line.matchAll(/<dfn\b([^>]*)>(.*?)<\/dfn>/gi)) {
      if (!/\sid\s*=/i.test(m[1])) anchors.push({ line: i, dfn: plainText(m[2]) });
    }

    // Fenced code and <pre> blocks hold no headings.
    if (inPre) {
      if (inPre.test(line)) inPre = null;
      continue;
    }
    const pre = /<(pre|xmp)\b/i.exec(line);
    const fence = /^\s*(`{3,}|~{3,})/.exec(line);
    if (pre || fence) {
      const ending = pre ? new RegExp(`</${pre[1]}\\s*>`, 'i') : new RegExp(`^\\s*${fence[1]}`);
      if (!(pre && ending.test(line)) && endsLater(ending, i)) inPre = ending;
      continue;
    }

    let heading = null;
    const atx = /^\s{0,3}#{1,6}\s+(.+)$/.exec(line);
    if (atx) heading = atx[1];
    else if (/^\s{0,3}(?:={3,}|-{3,})\s*$/.test(lines[i + 1] ?? '') && line.trim()) heading = line;
    if (heading === null) {
      const html = /<h[1-6]\b([^>]*)>(.*?)<\/h[1-6]>/i.exec(line);
      if (html && !/\sid\s*=/i.test(html[1])) heading = html[2];
    }
    if (heading === null) continue;
    const id = /\{#([^\s}]+)\}\s*$/.exec(heading);
    if (id) anchors.push({ line: i, id: id[1] });
    else anchors.push({ line: i, heading: plainText(heading.replace(/\s+#+\s*$/, '')) });
  }
  return anchors.filter((a) => a.id || a.heading || a.dfn);
}

function plainText(markup) {
  return markup.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/** Whether a copy of the spec has to sit in the spec's own folder to build the same way. */
function usesLocalFiles(text, siblingNames) {
  return (
    /class\s*=\s*["']?[^>"']*\binclude|<(?:img|source|image)\b/i.test(text) ||
    siblingNames.some((name) => /\.(?:include|bsdata|infotree)$/i.test(name))
  );
}

module.exports = { findAnchors, usesLocalFiles };
