'use strict';

(() => {
  const vscode = acquireVsCodeApi();
  const frames = document.getElementById('frames');
  const busy = document.getElementById('busy');
  const errorBox = document.getElementById('error');
  const labels = { install: 'Install Bikeshed', docs: 'Installation guide', settings: 'Set its path', retry: 'Try again' };

  vscode.setState(JSON.parse(document.body.dataset.state));

  let current = null; // { frame, key, anchors, lineCount, map }
  let loading = null; // Same, while its frame loads behind the current one.
  let quietUntil = 0; // Ignore scroll events that we caused.

  /** Loads the new page behind the old one and swaps when it is ready, so nothing flashes. */
  function render(message) {
    discard(loading);
    const frame = document.createElement('iframe');
    frame.className = 'loading';
    frame.title = 'Spec preview';
    frame.setAttribute('sandbox', 'allow-same-origin allow-scripts');
    const view = { frame, key: message.key, anchors: message.anchors, lineCount: message.lineCount, map: null, blobs: [] };
    loading = view;

    let shown = false;
    const show = () => {
      if (shown || loading !== view) return;
      shown = true;
      const old = current;
      current = view;
      loading = null;
      if (old?.key === view.key) scrollTo(old.frame.contentWindow.scrollY);
      else if (message.line !== null) scrollToLine(message.line);
      frame.classList.remove('loading');
      discard(old);
      document.getElementById('first')?.remove();
      busy.classList.remove('on');
    };
    frame.addEventListener('load', async () => {
      connect(view);
      if (message.base) await loadLocalFiles(view, message.base).catch(console.error);
      show();
    });
    // A slow remote stylesheet must not hold the preview back forever.
    setTimeout(show, 5000);

    frame.srcdoc = withBase(message.html, message.base);
    frames.append(frame);
  }

  function discard(view) {
    view?.frame.remove();
    view?.blobs.forEach((url) => URL.revokeObjectURL(url));
  }

  /**
   * VS Code serves local files to this page, but not to frames inside it. So
   * fetch the spec's images and other local files here, and hand them over as blobs.
   */
  async function loadLocalFiles(view, base) {
    const doc = view.frame.contentDocument;
    const origin = new URL(base).origin;
    const blobs = new Map();
    const blobFor = (relative) => {
      const url = new URL(relative, base);
      if (url.origin !== origin) return relative;
      if (!blobs.has(url.href)) {
        blobs.set(
          url.href,
          fetch(url).then(async (response) => {
            if (!response.ok) return relative;
            const blob = URL.createObjectURL(await response.blob());
            view.blobs.push(blob);
            return blob;
          }),
        );
      }
      return blobs.get(url.href);
    };
    const replace = async (el, attribute) => {
      const value = el.getAttribute(attribute);
      if (attribute !== 'srcset') return el.setAttribute(attribute, await blobFor(value));
      const candidates = value.split(/,\s+/).map(async (candidate) => {
        const [url, ...size] = candidate.trim().split(/\s+/);
        return [await blobFor(url), ...size].join(' ');
      });
      el.setAttribute(attribute, (await Promise.all(candidates)).join(', '));
    };
    const jobs = [];
    for (const [selector, attribute] of [
      ['img[src], source[src], video[src], audio[src]', 'src'],
      ['img[srcset], source[srcset]', 'srcset'],
      ['video[poster]', 'poster'],
      ['link[rel~=stylesheet][href]', 'href'],
    ]) {
      for (const el of doc.querySelectorAll(selector)) jobs.push(replace(el, attribute));
    }
    await Promise.allSettled(jobs);
    await Promise.allSettled([...doc.images].filter((i) => i.src.startsWith('blob:')).map((i) => i.decode()));
  }

  function withBase(html, base) {
    if (!base) return html;
    const tag = `<base href="${base.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`;
    const start = /<head\b[^>]*>/i.exec(html) ?? /^\s*<!doctype[^>]*>\s*(?:<html\b[^>]*>)?/i.exec(html);
    const at = start ? start.index + start[0].length : 0;
    return html.slice(0, at) + tag + html.slice(at);
  }

  function connect(view) {
    const { contentWindow: win, contentDocument: doc } = view.frame;
    new win.ResizeObserver(() => (view.map = null)).observe(doc.documentElement);

    let queued = false;
    win.addEventListener('scroll', () => {
      if (queued || view !== current || Date.now() < quietUntil) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        vscode.postMessage({ type: 'scrolled', line: lineAt(win.scrollY) });
      });
    });
    doc.addEventListener('dblclick', (event) => {
      if (event.target.closest('a, button, input, summary')) return;
      vscode.postMessage({ type: 'doubleClick', line: lineAt(win.scrollY + event.clientY) });
    });
    doc.addEventListener('click', (event) => {
      const link = event.target.closest?.('a[href]');
      if (!link) return;
      event.preventDefault();
      const href = link.getAttribute('href');
      if (!href.startsWith('#')) vscode.postMessage({ type: 'link', href });
      else if (href === '#') win.scrollTo(0, 0);
      else {
        const id = href.slice(1);
        (doc.getElementById(id) ?? doc.getElementById(safeDecode(id)))?.scrollIntoView();
      }
    });
  }

  function safeDecode(text) {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  }

  /** Pairs of [source line, page offset], rising in both, from the anchors that exist on the page. */
  function lineMap(view) {
    if (view.map) return view.map;
    const { contentWindow: win, contentDocument: doc } = view.frame;
    const top = (el) => el.getBoundingClientRect().top + win.scrollY;
    const normal = (text) => text.replace(/[`*]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const index = (elements, textOf) => {
      const found = new Map();
      for (const el of elements) {
        const key = normal(textOf(el));
        if (!found.has(key)) found.set(key, []);
        found.get(key).push(el);
      }
      return found;
    };
    const headings = index(doc.querySelectorAll('h2, h3, h4, h5, h6'), (el) => (el.querySelector('.content') ?? el).textContent);
    const dfns = index(doc.querySelectorAll('dfn'), (el) => el.textContent);

    const points = [];
    for (const anchor of view.anchors) {
      const el = anchor.id
        ? doc.getElementById(anchor.id)
        : anchor.heading
          ? headings.get(normal(anchor.heading))?.shift()
          : dfns.get(normal(anchor.dfn))?.shift();
      if (el?.getClientRects().length) points.push([anchor.line, top(el)]);
    }
    const map = [[0, 0], ...longestRising(points)];
    // Bikeshed adds conformance, index and references after the source's last line.
    const last = map[map.length - 1];
    const after = [...doc.querySelectorAll('#w3c-conformance, #conformance, #index, #references')]
      .map(top)
      .filter((y) => y > last[1]);
    const end = Math.min(...after, Math.max(last[1] + 1, doc.documentElement.scrollHeight));
    map.push([Math.max(view.lineCount, last[0] + 1), end]);
    return (view.map = map);
  }

  /** Drops points that are out of order, such as an id that Bikeshed moved to the top of the page. */
  function longestRising(points) {
    const tails = []; // tails[n] is the best end of a run of n + 1 points
    const previous = new Array(points.length).fill(-1);
    points.forEach(([line, y], i) => {
      if (y <= 0 || line <= 0) return;
      let low = 0;
      let high = tails.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (points[tails[middle]][1] < y) low = middle + 1;
        else high = middle;
      }
      previous[i] = low ? tails[low - 1] : -1;
      tails[low] = i;
    });
    const run = [];
    for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) run.unshift(points[i]);
    return run.filter((point, i) => !i || point[0] > run[i - 1][0]);
  }

  /** Reads across the map, from column `from` to the other one. */
  function convert(value, from) {
    const map = lineMap(current);
    const to = 1 - from;
    let i = 1;
    while (i < map.length - 1 && map[i][from] <= value) i++;
    const [a, b] = [map[i - 1], map[i]];
    const part = Math.min(1, Math.max(0, (value - a[from]) / (b[from] - a[from])));
    return a[to] + part * (b[to] - a[to]);
  }

  const lineAt = (y) => convert(y, 1);

  function scrollTo(y) {
    quietUntil = Date.now() + 200;
    current.frame.contentWindow.scrollTo({ top: y, behavior: 'instant' });
  }

  function scrollToLine(line) {
    scrollTo(line <= 0 ? 0 : convert(line, 0));
  }

  function showError({ title, detail, actions }) {
    const heading = document.createElement('h1');
    heading.textContent = title;
    const text = document.createElement('pre');
    text.textContent = detail;
    const buttons = actions.map((action) => {
      const button = document.createElement('button');
      button.textContent = labels[action];
      button.addEventListener('click', () => vscode.postMessage({ type: action }));
      return button;
    });
    errorBox.replaceChildren(heading, text, ...buttons);
    errorBox.hidden = false;
    busy.classList.remove('on');
    document.getElementById('first')?.remove();
  }

  window.addEventListener('message', ({ data, source }) => {
    // Only the extension: a script in the spec's frame could post here too.
    if (source === current?.frame.contentWindow || source === loading?.frame.contentWindow) return;
    switch (data.type) {
      case 'busy':
        busy.classList.add('on');
        break;
      case 'render':
        errorBox.hidden = true;
        vscode.setState({ uri: data.key });
        render(data);
        break;
      case 'scroll':
        if (current) scrollToLine(data.line);
        break;
      case 'error':
        showError(data);
        break;
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
