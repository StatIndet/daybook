import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const graphScript = process.argv[2] || path.join(root, 'internal/embedded/static/js/graph.js');
const browser = await chromium.launch({ headless: true });
const errors = [];

function fixture(count = 53, missing = true) {
  const connected = count === 53 ? 48 : Math.floor(count * .9);
  const notes = Array.from({ length: count }, (_, i) => ({
    id: `note-${i}`, title: `Node ${i}`, exists: true, degree: i < connected ? 2 : 0,
    file: `Note ${String(i).padStart(2, '0')}.md`, path: `notes/${i % 2 ? 'Odd' : 'Even'}/Note ${String(i).padStart(2, '0')}.md`,
    date: `2026-01-${i < 2 ? '01' : i < 4 ? '02' : '03'}`,
    tags: [{ id: `tag-${i % 6}`, title: `Tag ${i % 6}` }],
    attachments: [{ id: `attachment-${i % 8}`, title: `File ${i % 8}`, file: `File ${i % 8}.png`, path: `files/${i % 8}.png`, url: `/files/${i % 8}.png` }],
  }));
  const links = notes.slice(0, connected).map((node, i) => ({ source: node.id, target: `note-${(i + 1) % connected}` }));
  links.push({ source: 'note-1', target: 'note-0' });
  const nodes = [...notes];
  if (missing) {
    nodes.push({ id: 'missing', title: 'Unwritten', file: 'Unwritten.md', path: 'notes/Unwritten.md', exists: false, degree: 1 });
    links.push({ source: 'note-2', target: 'missing' });
  }
  return {
    graph: { version: 1, nodes, links, meta: { layoutDiameter: Math.max(7, Math.sqrt(count)), nodeCount: nodes.length, linkCount: links.length } },
    index: { version: 1, documents: notes.map((note, i) => ({
      id: note.id, text: i === 2 ? 'Needle content\nSecond line' : 'Ordinary published content',
      lines: i === 2 ? ['Needle content', 'Second line'] : ['Ordinary published content'],
      sections: i === 2 ? ['Needle content\nSecond line'] : ['Ordinary published content'], properties: { status: i === 2 ? 'done' : 'open' },
    })) },
    indexRequests: 0, failIndex: false,
  };
}

async function openGraph(data, { reducedMotion = 'no-preference', viewport = { width: 1200, height: 850 }, storageUnavailable = false, touch = false } = {}) {
  const page = await browser.newPage({ viewport, reducedMotion, hasTouch: touch, isMobile: touch });
  page.on('pageerror', error => errors.push(error.message));
  if (storageUnavailable) await page.addInitScript(() => {
    for (const name of ['getItem', 'setItem']) Storage.prototype[name] = () => { throw new DOMException('Storage unavailable', 'SecurityError'); };
  });
  await page.route('https://daybook.test/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/graph.json')) return route.fulfill({ json: data.graph });
    if (pathname.endsWith('/graph-search.json')) {
      data.indexRequests++;
      return data.failIndex ? route.fulfill({ status: 503, body: 'Temporarily unavailable' }) : route.fulfill({ json: data.index });
    }
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
      :root { --color-paper:#fff; --color-page:#f6f5f3; --color-text:#292725; --color-muted:#73716e; --color-line:#dad7d3; --color-accent:#705d92; --font-ui:Arial,sans-serif; --font-serif:Georgia,serif; --syntax-inserted:#4f9569; --graph-node-attachment:#5b8def; }
      *{box-sizing:border-box}body{margin:0;padding:16px}.graph-shell{width:100%;height:720px}
      </style></head><body><div class="graph-shell"><div id="graph-controls"></div><div id="graph-container"></div></div></body></html>` });
  });
  await page.goto('https://daybook.test/graph/');
  await page.addStyleTag({ path: path.join(root, 'internal/embedded/static/css/components/elastic-slider.css') });
  await page.addStyleTag({ path: path.join(root, 'internal/embedded/static/css/components/mobile-page-drawer.css') });
  await page.addStyleTag({ path: path.join(root, 'internal/embedded/static/css/pages/graph.css') });
  await page.addScriptTag({ path: path.join(root, 'internal/embedded/static/js/vendor/d3.min.js') });
  await page.evaluate(() => {
    window.__graphSimulations = [];
    const original = window.d3.forceSimulation;
    window.d3.forceSimulation = (...args) => {
      const simulation = original(...args);
      const record = { simulation, ticks: 0 };
      simulation.on('tick.regression', () => record.ticks++);
      window.__graphSimulations.push(record);
      return simulation;
    };
  });
  await page.addScriptTag({ path: graphScript });
  await page.evaluate(() => window.DaybookGraph.init(document));
  return page;
}
const click = (page, selector) => page.locator(selector).evaluate(element => element.click());
const ids = page => page.evaluate(() => window.__graphNodes.data().map(node => node.id).sort());
const setQuery = (page, value) => page.locator('#graph-search-input').evaluate((input, value) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }, value);
const waitIDs = (page, expected) => page.waitForFunction(expected => JSON.stringify(window.__graphNodes.data().map(node => node.id).sort()) === JSON.stringify([...expected].sort()), expected);
const setValue = (page, selector, value) => page.locator(selector).evaluate((input, value) => { input.value = String(value); input.dispatchEvent(new Event('input', { bubbles: true })); }, value);
const timelineDate = page => page.locator('.graph-timeline-date').getAttribute('datetime');
const unitSlider = page => page.getByRole('slider', { name: 'Timeline unit' });
const timelineUnit = page => unitSlider(page).getAttribute('aria-valuetext');

async function settledTicks(page) {
  const settled = await page.locator('.graph-timeline-track').evaluate(async track => {
    const box = track.getBoundingClientRect();
    const center = box.x + box.width / 2;
    const deadline = performance.now() + 1500;
    let centeredFrames = 0;
    while (performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      const ticks = [...track.querySelectorAll('.graph-timeline-tick:not([hidden])')].map(mark => {
        const bounds = mark.getBoundingClientRect();
        return bounds.x + bounds.width / 2;
      });
      const centered = ticks.some(x => Math.abs(x - center) < 0.15);
      const restingPitch = ticks.length < 2 || Math.abs(ticks[1] - ticks[0] - box.width / 28) < 0.25;
      centeredFrames = centered && restingPitch ? centeredFrames + 1 : 0;
      if (centeredFrames === 4) return true;
    }
    return false;
  });
  assert.ok(settled, 'Ticks settle at their resting pitch and align with the pointer');
}

try {
  const data = fixture();
  const page = await openGraph(data);
  await page.waitForSelector('.graph-node');
  await page.waitForFunction(() => window.__graphSimulations[0].simulation.alpha() < 0.03);
  assert.equal(await page.locator('#graph-settings-panel').isHidden(), true, 'Settings start collapsed');
  assert.equal(data.indexRequests, 0, 'No content index fetch for an empty query');
  assert.equal(await page.locator('#graph-settings-panel #graph-search-input, #graph-settings-panel .graph-help').count(), 0, 'Panel has no search field or query syntax');
  assert.deepEqual(await page.locator('.graph-toolbar > button').evaluateAll(buttons => buttons.filter(button => !button.hidden).map(button => button.id)), ['graph-search-btn', 'graph-orphan-btn', 'graph-tags-btn', 'graph-attachments-btn', 'graph-existing-btn', 'graph-timeline-btn', 'graph-reset', 'graph-settings-btn']);
  await page.locator('#graph-search-btn').click();
  assert.equal(await page.locator('#graph-search-input').isVisible(), true);
  assert.equal(await page.locator('#graph-search-input').evaluate(input => input === document.activeElement), true);
  assert.equal(await page.locator('.graph-help').count(), 0, 'Query help is documented outside the graph UI');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#graph-local-search-panel').evaluate(panel => panel.inert), true);
  await page.locator('#graph-local-search-panel').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#graph-search-btn').evaluate(button => button === document.activeElement), true);

  const panelMotion = await page.evaluate(() => {
    const shell = document.querySelector('.graph-shell');
    const panel = document.querySelector('#graph-settings-panel');
    const toggle = document.querySelector('#graph-settings-btn');
    const close = panel.querySelector('.graph-close');
    const slide = () => panel.getAnimations().find(animation => animation.transitionProperty === 'transform');
    const left = () => panel.getBoundingClientRect().left;
    const midpoint = animation => {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
      return left();
    };

    toggle.click();
    const enter = slide();
    enter.currentTime = 0;
    const start = left();
    const entering = midpoint(enter);
    enter.finish();
    const resting = left();

    close.click();
    const leaving = midpoint(slide());
    const closed = {
      inert: panel.inert,
      expanded: toggle.getAttribute('aria-expanded'),
      focusRestored: document.activeElement === toggle,
    };
    toggle.click();
    const reopen = slide();
    reopen.currentTime = 0;
    const reversing = left();
    reopen.finish();
    return { start, entering, resting, leaving, closed, reversing, edge: shell.getBoundingClientRect().right };
  });
  assert.ok(panelMotion.start >= panelMotion.edge, `The whole panel starts outside the graph at the right: ${JSON.stringify(panelMotion)}`);
  const linearMidpoint = (panelMotion.start + panelMotion.resting) / 2;
  assert.ok(panelMotion.entering > panelMotion.resting && panelMotion.entering < linearMidpoint, 'The panel decelerates as it slides in');
  assert.ok(panelMotion.leaving > panelMotion.resting && panelMotion.leaving < linearMidpoint, 'The panel accelerates as it slides out');
  assert.deepEqual(panelMotion.closed, { inert: true, expanded: 'false', focusRestored: true });
  assert.ok(Math.abs(panelMotion.reversing - panelMotion.leaving) < 1, 'Reopening mid-exit reverses from the current position');
  await page.keyboard.press('Escape');
  await page.locator('#graph-settings-panel').waitFor({ state: 'hidden' });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#graph-settings-btn').click();
  assert.equal(await page.locator('#graph-settings-panel').evaluate(panel => panel.getAnimations().length), 0, 'Reduced motion skips the desktop slide');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#graph-settings-panel').isHidden(), true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  const initialTransform = await page.evaluate(() => ({ ...window.d3.zoomTransform(document.querySelector('#graph-container svg')) }));

  const hoverMotion = await page.evaluate(async () => {
    window.__graphSimulations[0].simulation.stop();
    const node = document.querySelector('.graph-node');
    const label = node.parentElement.querySelector('text');
    const unrelated = [...document.querySelectorAll('.graph-node')].find(n => n.__data__.id === 'note-52');
    const links = [...document.querySelectorAll('.graph-link')];
    const connected = links.find(link => link.__data__.source.id === node.__data__.id);
    const disconnected = links.find(link => ![link.__data__.source.id, link.__data__.target.id].includes(node.__data__.id));
    const read = () => ({
      radius: +node.getAttribute('r'), labelY: +label.getAttribute('dy'),
      nodeOpacity: +getComputedStyle(unrelated).opacity,
      linkOpacity: +getComputedStyle(connected).strokeOpacity,
      dimLinkOpacity: +getComputedStyle(disconnected).strokeOpacity,
      stroke: getComputedStyle(connected).stroke,
    });
    const sample = async type => {
      const samples = [read()];
      node.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        samples.push(read());
      } while (performance.now() - start < 350);
      return samples;
    };
    const enter = await sample('mouseover');
    const leave = await sample('mouseout');
    // Reverse an in-flight transition, then reenter before it has completed.
    node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await new Promise(requestAnimationFrame);
    node.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    const reenter = await sample('mouseover');
    await sample('mouseout');
    return { radius: node.__data__.radius, enter, leave, reenter };
  });
  for (const samples of [hoverMotion.enter, hoverMotion.leave]) {
    assert.ok(samples.some(s => s.radius > hoverMotion.radius && s.radius < hoverMotion.radius * 1.5), 'Hover radius changes gradually in both directions');
    assert.ok(samples.some(s => s.nodeOpacity > .18 && s.nodeOpacity < 1), 'Unrelated nodes fade gradually');
    assert.ok(samples.some(s => s.linkOpacity > .55 && s.linkOpacity < .9), 'Connected links brighten gradually');
    assert.ok(samples.some(s => s.dimLinkOpacity > .06 && s.dimLinkOpacity < .55), 'Unrelated links fade gradually');
    assert.ok(new Set(samples.map(s => s.stroke)).size > 2, 'Link color interpolates instead of jumping');
  }
  assert.equal(hoverMotion.enter.at(-1).radius, hoverMotion.radius * 1.5);
  assert.equal(hoverMotion.enter.at(-1).labelY, hoverMotion.radius * 1.5 + 15);
  assert.equal(hoverMotion.leave.at(-1).radius, hoverMotion.radius);
  assert.equal(hoverMotion.leave.at(-1).labelY, hoverMotion.radius + 12);
  assert.equal(hoverMotion.reenter.at(-1).radius, hoverMotion.radius * 1.5, 'Rapid pointer changes converge to the latest hover state');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedHover = await page.evaluate(() => {
    const node = document.querySelector('.graph-node');
    node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const enlarged = +node.getAttribute('r') === node.__data__.radius * 1.5;
    const transitions = [...document.querySelectorAll('.graph-node, .graph-label, .graph-link')].map(n => getComputedStyle(n).transitionDuration);
    node.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    return { enlarged, restored: +node.getAttribute('r') === node.__data__.radius, transitions };
  });
  assert.equal(reducedHover.enlarged && reducedHover.restored, true, 'Reduced motion applies hover size immediately');
  assert.ok(reducedHover.transitions.every(duration => duration === '0s'), 'Reduced motion disables hover fades');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  for (let cycle = 0; cycle < 4; cycle++) {
    for (const button of ['graph-orphan-btn', 'graph-tags-btn', 'graph-attachments-btn']) {
      const state = await page.evaluate(button => {
        window.__graphSimulations.at(-1).simulation.stop();
        const svg = document.querySelector('#graph-container svg');
        const transform = { ...window.d3.zoomTransform(svg) };
        const before = new Map();
        window.__graphNodes.each(function(node) { before.set(node.id, { element: this, x: node.x, y: node.y }); });
        document.getElementById(button).click();
        let maxDisplacement = 0;
        let retainedElements = true;
        window.__graphNodes.each(function(node) {
          const previous = before.get(node.id);
          if (!previous) return;
          retainedElements &&= previous.element === this;
          maxDisplacement = Math.max(maxDisplacement, Math.hypot(node.x - previous.x, node.y - previous.y));
        });
        return { simulations: window.__graphSimulations.length, sameSvg: document.querySelector('#graph-container svg') === svg,
          transform, afterTransform: { ...window.d3.zoomTransform(document.querySelector('#graph-container svg')) }, maxDisplacement, retainedElements };
      }, button);
      assert.equal(state.simulations, 1, 'Filter toggles must not create competing force simulations');
      assert.equal(state.sameSvg, true, 'Filters must preserve the current SVG and drag coordinate space');
      assert.equal(state.retainedElements, true, 'Visible nodes must keep their elements');
      assert.equal(state.maxDisplacement, 0, 'Filters must not reset existing node positions');
      assert.deepEqual(state.afterTransform, state.transform, 'Filters must preserve zoom and pan');
    }
  }
  for (const button of ['graph-tags-btn', 'graph-attachments-btn', 'graph-orphan-btn']) {
    const position = await page.evaluate(button => {
      const simulation = window.__graphSimulations[0].simulation;
      simulation.stop();
      const id = button === 'graph-tags-btn' ? 'tag-0' : button === 'graph-attachments-btn' ? 'attachment-0' : 'note-52';
      if (!window.__graphNodes.data().some(node => node.id === id)) document.getElementById(button).click();
      simulation.stop();
      const node = window.__graphNodes.data().find(node => node.id === id);
      const before = [node.x, node.y];
      document.getElementById(button).click();
      simulation.stop();
      document.getElementById(button).click();
      const restored = window.__graphNodes.data().find(node => node.id === id);
      return { before, after: [restored.x, restored.y] };
    }, button);
    assert.deepEqual(position.after, position.before, 'Hidden nodes must return at their previous position');
  }
  await click(page, '#graph-defaults');
  async function dragNode() {
    await page.evaluate(() => window.__graphSimulations[0].simulation.stop());
    const node = page.locator('.graph-node:not(.is-tag):not(.is-attachment)').first();
    const box = await node.boundingBox();
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    const distances = [];
    for (let step = 1; step <= 12; step++) {
      const pointer = { x: start.x + step * 5, y: start.y + step * 2 };
      await page.mouse.move(pointer.x, pointer.y);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      distances.push(await node.evaluate((circle, pointer) => {
        const box = circle.getBoundingClientRect();
        return Math.hypot(box.x + box.width / 2 - pointer.x, box.y + box.height / 2 - pointer.y);
      }, pointer));
    }
    await page.mouse.up();
    // Let D3 remove its temporary post-drag click suppression before toolbar clicks.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.ok(Math.max(...distances) < 4, `Dragged node must follow the pointer: ${JSON.stringify(distances)}`);
    assert.equal(await page.evaluate(() => window.__graphSimulations[0].simulation.alphaTarget()), 0);
    return Math.max(...distances);
  }
  const beforeZoom = await dragNode();
  await page.mouse.move(550, 400);
  await page.mouse.wheel(0, -250);
  await page.waitForTimeout(200);
  const afterZoom = await dragNode();
  await click(page, '#graph-reset');
  await page.waitForTimeout(650);
  assert.deepEqual(await page.evaluate(() => ({ ...window.d3.zoomTransform(document.querySelector('#graph-container svg')) })), initialTransform);

  await page.locator('#graph-settings-btn').click();
  await setQuery(page, 'file:"Note 00.md"');
  await waitIDs(page, ['note-0']);
  assert.equal(await page.locator('.graph-link').count(), 0, 'Filtering removes edges with hidden endpoints');
  assert.equal(data.indexRequests, 0, 'Filename filters do not need the content index');
  await setQuery(page, 'file:');
  await page.waitForFunction(() => document.querySelector('#graph-query-error').textContent.length > 0);
  assert.deepEqual(await ids(page), ['note-0'], 'Invalid query preserves the preceding valid result');
  await setQuery(page, 'file:"Note 00.md"');
  await page.waitForFunction(() => document.querySelector('#graph-search-input').getAttribute('aria-invalid') === 'false');
  await click(page, '#graph-orphan-btn');
  assert.deepEqual(await ids(page), [], 'A formerly connected note is an orphan after its neighbors are filtered');
  await click(page, '#graph-orphan-btn');
  await waitIDs(page, ['note-0']);

  data.failIndex = true;
  await setQuery(page, 'needle');
  await page.waitForFunction(() => document.querySelector('.graph-status .graph-error').textContent.includes('unavailable'));
  assert.equal(data.indexRequests, 1);
  assert.deepEqual(await ids(page), ['note-0'], 'Index failure preserves the last valid result');
  await setQuery(page, 'file:"Note 01.md"');
  await waitIDs(page, ['note-1']);
  assert.equal(data.indexRequests, 1, 'Metadata queries still work after index failure');
  await setQuery(page, 'needle');
  await page.waitForFunction(() => document.querySelector('.graph-status .graph-error').textContent.includes('unavailable'));
  assert.equal(data.indexRequests, 2);
  data.failIndex = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await waitIDs(page, ['note-2']);
  assert.equal(data.indexRequests, 3, 'Explicit retry loads the index successfully');
  await setQuery(page, 'line:(needle second)');
  await waitIDs(page, []);
  await setQuery(page, 'section:(needle second) [status:done]');
  await waitIDs(page, ['note-2']);
  assert.equal(data.indexRequests, 3, 'A loaded index is reused for later scoped queries');
  await click(page, '#graph-defaults');
  assert.equal(await page.locator('.graph-node').count(), 53);
  await click(page, '#graph-existing-btn');
  assert.ok((await ids(page)).includes('missing'), 'Missing-reference toggle reveals the placeholder');
  assert.equal(await page.locator('.graph-node.is-missing').count(), 1);
  await click(page, '#graph-defaults');

  await click(page, '#graph-arrows');
  const reciprocal = await page.locator('.graph-link').evaluateAll(links => links.map(element => ({
    source: element.__data__.source.id, target: element.__data__.target.id,
    start: element.getAttribute('marker-start'), end: element.getAttribute('marker-end'),
  })).filter(link => [link.source, link.target].includes('note-0') && [link.source, link.target].includes('note-1')));
  assert.equal(reciprocal.length, 1, 'Reciprocal references share one force link');
  assert.ok(reciprocal[0].start && reciprocal[0].end, 'Reciprocal references have arrows at both ends');
  assert.equal(await page.evaluate(() => window.__graphNodes.data().find(node => node.id === 'note-0').degree), 2, 'Degree counts unique neighbors');
  const appearance = await page.evaluate(() => {
    const simulation = window.__graphSimulations[0].simulation;
    simulation.stop().alpha(.015);
    const before = window.__graphNodes.data().map(({ id, x, y }) => [id, x, y]);
    for (const [id, value] of [['graph-lineWidth', '2'], ['graph-textFade', '.5']]) {
      const input = document.getElementById(id); input.value = value; input.dispatchEvent(new Event('input'));
    }
    return { alpha: simulation.alpha(), before, after: window.__graphNodes.data().map(({ id, x, y }) => [id, x, y]) };
  });
  assert.equal(appearance.alpha, .015, 'Line and text styling must not reheat the simulation');
  assert.deepEqual(appearance.after, appearance.before);
  assert.equal(await page.locator('.graph-link').first().getAttribute('stroke-width'), '2');

  await setQuery(page, 'file:"Note 00.md"');
  await waitIDs(page, ['note-0']);
  assert.equal(await page.evaluate(() => window.__graphSimulations.length), 1, 'All controls use the same simulation');
  await page.evaluate(() => window.DaybookGraph.destroy());
  const ticks = await page.evaluate(() => window.__graphSimulations.map(record => record.ticks));
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => window.__graphSimulations.map(record => record.ticks)), ticks, 'Destroy stops every old simulation');
  assert.equal(await page.locator('#graph-container svg').count(), 0);
  await page.evaluate(() => window.DaybookGraph.init(document));
  await waitIDs(page, ['note-0']);
  assert.equal(await page.locator('#graph-search-input').inputValue(), 'file:"Note 00.md"', 'Query persists across graph visits');
  assert.equal(await page.locator('#graph-lineWidth').inputValue(), '2');
  assert.equal(await page.evaluate(() => window.__graphSimulations.length), 2);
  await click(page, '#graph-defaults');
  assert.equal(await page.locator('.graph-node').count(), 53);
  assert.equal(await page.locator('#graph-search-input').inputValue(), '');
  assert.equal(await page.locator('#graph-lineWidth').inputValue(), '1');
  assert.equal((await page.locator('#graph-arrows').getAttribute('aria-checked')) === 'true', false);
  const storage = await page.evaluate(() => JSON.parse(localStorage.getItem('daybook:graph:/')));
  assert.equal(storage.settings.query, '');
  assert.equal('groups' in storage.settings, false);
  await page.evaluate(() => {
    history.pushState({}, '', '?node=note-0&depth=1');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  assert.deepEqual(await ids(page), ['note-0', 'note-1', 'note-47']);
  await click(page, '#graph-defaults');
  assert.deepEqual(await ids(page), ['note-0', 'note-1', 'note-47'], 'Restore defaults preserves local graph scope');
  await page.getByRole('button', { name: 'Full graph', exact: true }).click();
  assert.equal(await page.locator('.graph-node').count(), 53);
  await page.evaluate(() => {
    document.documentElement.lang = 'zh-CN';
    document.dispatchEvent(new Event('daybook:lang-change'));
  });
  assert.equal(await page.locator('#graph-settings-btn').getAttribute('aria-label'), '图谱设置');
  assert.equal(await page.evaluate(() => window.__graphSimulations.length), 2, 'Language changes retain the simulation');

  // Leaving during an active drag must release D3's window-level pointer listeners.
  await page.evaluate(() => window.__graphSimulations.at(-1).simulation.stop());
  const dragBox = await page.locator('.graph-node').first().boundingBox();
  await page.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragBox.x + dragBox.width / 2 + 10, dragBox.y + dragBox.height / 2 + 10);
  await page.evaluate(() => window.DaybookGraph.destroy());
  await page.mouse.up();
  assert.equal(await page.locator('#graph-container svg').count(), 0);
  await page.close();
  console.log(`Graph interaction regression passed: 12 filter changes, one simulation, drag error ${beforeZoom.toFixed(2)}px / ${afterZoom.toFixed(2)}px; filters, index retry, arrows, and persistence verified.`);

  const dated = fixture();
  const dates = ['2024-02-01', '2024-02-28T23:40:00-08:00', '2024-02-29T00:30:00+08:00', '2024-02-29', '2024-03-12', '2025-01-15'];
  dated.graph.nodes.filter(node => node.exists).forEach((node, index) => {
    node.date = index < 52 ? dates[Math.min(index, dates.length - 1)] : '';
  });
  const timeline = await openGraph(dated);
  const track = timeline.getByRole('slider', { name: 'Article cutoff date' });
  const timelineButton = timeline.locator('#graph-timeline-btn');
  const february = ['note-0', 'note-1', 'note-2', 'note-3'];
  const fullArticleIDs = dated.graph.nodes.filter(node => node.exists).map(node => node.id);
  assert.equal(await timeline.locator('#graph-timeline').isHidden(), true);
  const presentation = await timeline.locator('#graph-timeline').evaluate(element => {
    const button = document.querySelector('#graph-timeline-btn');
    const pose = () => {
      const style = getComputedStyle(element);
      const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
      return { opacity: Number(style.opacity), y: matrix.m42, scale: matrix.m11 };
    };
    const sample = (animation, fraction) => {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration * fraction;
      return pose();
    };
    button.click();
    const [enter] = element.getAnimations();
    const enterMs = enter.effect.getTiming().duration;
    const start = sample(enter, 0);
    const center = node => {
      const box = node.getBoundingClientRect();
      return box.x + box.width / 2;
    };
    const thumb = element.querySelector('.elastic-slider-thumb');
    const month = element.querySelectorAll('.elastic-slider-magnified .elastic-slider-label')[1];
    const labelOffset = center(thumb) - center(month);
    const entering = sample(enter, 0.5);
    enter.finish();
    button.click();
    const [exit] = element.getAnimations();
    const exitMs = exit.effect.getTiming().duration;
    const exiting = sample(exit, 0.5);
    const closed = {
      displayed: getComputedStyle(element).display !== 'none', inert: element.inert,
      expanded: button.getAttribute('aria-expanded'), returnedFocus: document.activeElement === button,
    };
    button.click();
    const [reopen] = element.getAnimations();
    const reversing = sample(reopen, 0);
    reopen.finish();
    return { start, entering, exiting, closed, reversing, resting: pose(), enterMs, exitMs, labelOffset };
  });
  assert.deepEqual([presentation.enterMs, presentation.exitMs], [240, 175]);
  assert.deepEqual(presentation.start, { opacity: 0, y: 14, scale: 0.96 });
  assert.ok(Math.abs(presentation.labelOffset) < 0.1, 'The unit thumb aligns with its label while scaled');
  assert.ok(presentation.entering.opacity > 0.5 && presentation.entering.opacity < 1, 'The timeline fades in with ease-out');
  assert.ok(presentation.exiting.opacity > 0.5 && presentation.exiting.opacity < 1, 'The timeline fades out with ease-in');
  for (const phase of [presentation.entering, presentation.exiting]) {
    assert.ok(phase.y > 0 && phase.y < 14, 'The timeline moves vertically while fading');
    assert.ok(phase.scale > 0.96 && phase.scale < 1, 'The timeline changes scale while fading');
  }
  assert.deepEqual(presentation.closed, { displayed: true, inert: true, expanded: 'false', returnedFocus: true });
  for (const property of ['opacity', 'y', 'scale'])
    assert.ok(Math.abs(presentation.exiting[property] - presentation.reversing[property]) < 0.02, 'Reopening continues from the current pose');
  assert.deepEqual(presentation.resting, { opacity: 1, y: 0, scale: 1 });
  await timelineButton.click();
  await timeline.locator('#graph-timeline').waitFor({ state: 'hidden' });
  await timelineButton.click();
  assert.equal(await timelineButton.getAttribute('aria-expanded'), 'true');
  assert.equal(await timelineDate(timeline), '2025-01-15', 'Opening starts at the last dated article');
  assert.equal(await timelineUnit(timeline), 'Month');
  await waitIDs(timeline, fullArticleIDs.filter(id => id !== 'note-52'));
  await track.press('Home');
  await waitIDs(timeline, ['note-0']);
  await click(timeline, '#graph-orphan-btn');
  await waitIDs(timeline, []);
  await click(timeline, '#graph-orphan-btn');
  await waitIDs(timeline, ['note-0']);
  await track.press('ArrowRight');
  await waitIDs(timeline, [...february, 'note-4']);
  assert.equal(await timelineDate(timeline), '2024-03-31');
  const roll = await track.evaluate(async element => {
    await Promise.allSettled(element.getAnimations({ subtree: true }).map(animation => animation.finished));
    const step = key => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const pose = glyph => {
      const style = getComputedStyle(glyph);
      return {
        opacity: Number(style.opacity),
        blur: Number.parseFloat(style.filter.slice(5)) || 0,
        y: style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m42,
      };
    };
    step('ArrowLeft');
    const readout = element.querySelector('time');
    const animations = readout.getAnimations({ subtree: true });
    const timing = animations.map(animation => ({
      easing: animation.effect.getTiming().easing,
      frames: animation.effect.getKeyframes().map(frame => frame.transform),
    }));
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = 88;
    }
    const slot = readout.lastElementChild;
    const [oldGlyph, newGlyph] = slot.children;
    const overlap = [pose(oldGlyph), pose(newGlyph)];

    step('ArrowRight');
    const returning = slot.lastElementChild;
    const [resume] = returning.getAnimations();
    resume.pause();
    resume.currentTime = 0;
    const reversal = { sameGlyph: returning === oldGlyph, pose: pose(returning) };
    step('ArrowLeft');
    readout.getAnimations({ subtree: true }).forEach(animation => animation.finish());
    return { timing, overlap, reversal };
  });
  assert.equal(roll.timing.length, 6, 'Three changed numerals roll, with an incoming and outgoing glyph each');
  assert.ok(roll.timing.every(animation => animation.easing.startsWith('cubic-bezier') && animation.frames.some(transform => transform?.includes('translateY'))));
  assert.ok(roll.timing.some(animation => animation.frames.includes('translateY(7%)')), 'The roll settles from a small overshoot');
  assert.ok(roll.overlap.every(glyph => glyph.blur > 2 && glyph.opacity > 0.12 && glyph.opacity < 0.85),
    'Both glyphs visibly blur and fade through the middle of the roll');
  assert.ok(roll.overlap[0].y > 0 && roll.overlap[1].y < 0, 'The glyphs pass through the mask in the selected direction');
  assert.equal(roll.reversal.sameGlyph, true, 'Reversing reuses the fading numeral');
  for (const property of ['opacity', 'blur', 'y'])
    assert.ok(Math.abs(roll.reversal.pose[property] - roll.overlap[0][property]) < 0.02, 'Reversing continues from the on-screen pose');
  await waitIDs(timeline, february);
  assert.equal(await timelineDate(timeline), '2024-02-29', 'Month stepping includes the leap day');

  const unit = unitSlider(timeline);
  await unit.press('Home');
  assert.equal(await timelineUnit(timeline), 'Year');
  assert.equal(await timelineDate(timeline), '2024-02-29', 'Changing unit keeps the exact cutoff');
  await track.press('ArrowRight');
  assert.equal(await timelineDate(timeline), '2025-01-15', 'The last partial year stops at the last article');
  await track.press('ArrowLeft');
  assert.equal(await timelineDate(timeline), '2024-12-31');
  await unit.press('ArrowRight');
  assert.equal(await timelineUnit(timeline), 'Month');
  await track.press('Home');
  await track.press('ArrowRight');
  await track.press('ArrowLeft');
  const unitBox = await unit.boundingBox();
  const unitX = unitBox.x + unitBox.width / 2, unitY = unitBox.y + unitBox.height / 2;
  const sliderGeometry = () => unit.evaluate(element => {
    const box = selector => {
      const r = element.querySelector(selector).getBoundingClientRect();
      return { center: r.x + r.width / 2, width: r.width, height: r.height, right: r.right };
    };
    const glyph = element.querySelector('.elastic-slider-magnified .elastic-slider-label');
    return {
      bed: box('.elastic-slider-bed'),
      thumb: box('.elastic-slider-thumb'),
      labelScale: new DOMMatrixReadOnly(getComputedStyle(glyph).transform).m11,
    };
  });
  await timeline.waitForFunction(() => {
    const view = document.querySelector('.elastic-slider-visual');
    const thumb = view.querySelector('.elastic-slider-thumb').getBoundingClientRect();
    const bed = view.getBoundingClientRect();
    return Math.abs((thumb.x + thumb.width / 2) - (bed.x + bed.width / 2)) < 0.12 &&
      Math.abs(thumb.height - (bed.height - 8)) < 0.05;
  });
  const resting = await sliderGeometry();
  await timeline.mouse.move(unitX, unitY);
  await timeline.mouse.down();
  await timeline.waitForFunction(() => Number(document.querySelector('.elastic-slider-visual').style.getPropertyValue('--slider-lift')) > 0.98);
  const held = await sliderGeometry();
  assert.ok(held.thumb.height > resting.thumb.height + 9 && held.labelScale > 1.15,
    'Pressing raises the lens and magnifies the label inside it');
  const deformed = timeline.waitForFunction(({ width, height }) => {
    const thumb = document.querySelector('.elastic-slider-thumb').getBoundingClientRect();
    return thumb.width > width + 3 && thumb.height < height - 1;
  }, { width: held.thumb.width, height: held.thumb.height });
  await timeline.mouse.move(unitX + (unitBox.width - 12) / 3, unitY);
  await deformed;
  await timeline.mouse.move(unitBox.x + unitBox.width + 70, unitY, { steps: 4 });
  await timeline.waitForFunction(() => {
    const view = document.querySelector('.elastic-slider-visual');
    return parseFloat(view.style.getPropertyValue('--slider-pull')) > 5 &&
      view.querySelector('.elastic-slider-thumb').getBoundingClientRect().right > view.getBoundingClientRect().right;
  });
  const pulled = await sliderGeometry();
  assert.ok(pulled.bed.center > resting.bed.center + 5 && pulled.bed.width > held.bed.width,
    'Pulling past the edge moves and stretches the unit slider bed');
  assert.ok(pulled.thumb.right > pulled.bed.right, 'The lens can overhang the bed while dragged');
  assert.equal(await timelineUnit(timeline), 'Month', 'The unit commits on release');
  await timeline.mouse.up();
  assert.equal(await timelineUnit(timeline), 'Day');
  await timeline.waitForFunction(() => document.querySelector('.elastic-slider-visual').style.getPropertyValue('--slider-pull') === '0px');
  assert.equal(await timelineDate(timeline), '2024-02-29');

  const box = await track.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height * 0.65;
  await timeline.mouse.move(x + 85, y);
  await timeline.mouse.wheel(0, -120);
  await waitIDs(timeline, ['note-0', 'note-1']);
  assert.equal(await timelineDate(timeline), '2024-02-28', 'Wheel up scrolls to the previous tick');
  await timeline.mouse.wheel(0, 120);
  await waitIDs(timeline, february);
  assert.equal(await timelineUnit(timeline), 'Day', 'Wheel scrolling leaves the unit selected');
  await timeline.mouse.click(x + 85, y);
  const pin = await timeline.locator('.graph-timeline-date').boundingBox();
  const pinY = pin.y + pin.height / 2, pitch = box.width / 28;
  await timeline.mouse.move(x, pinY);
  await timeline.mouse.down();
  await timeline.mouse.move(x + 55, pinY, { steps: 4 });
  await timeline.mouse.up();
  await timeline.waitForTimeout(280);
  await settledTicks(timeline);
  assert.equal(await timelineDate(timeline), '2024-02-29', 'Clicking ticks or dragging the date readout leaves the cutoff in place');

  const profile = () => track.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const center = bounds.x + bounds.width / 2;
    const marks = [...element.querySelectorAll('.graph-timeline-tick:not([hidden])')].map(mark => mark.getBoundingClientRect());
    const nearest = x => marks.reduce((a, b) => Math.abs(a.x + a.width / 2 - x) < Math.abs(b.x + b.width / 2 - x) ? a : b);
    const height = offset => nearest(center + offset * bounds.width / 28).height;
    return { center: height(0), left: height(-10), right: height(10), nearRight: height(5), sameBaseline: nearest(center).bottom === nearest(center - bounds.width / 3).bottom };
  });
  const before = await profile();
  assert.ok(before.center > before.left && before.center > before.right && before.sameBaseline);
  assert.ok(Math.abs(before.left - before.right) < 0.2, `Both sides share the same tapered profile: ${JSON.stringify(before)}`);
  const grabX = x + 85;
  await timeline.mouse.move(grabX, y);
  await timeline.mouse.down();
  await timeline.mouse.move(grabX + pitch * 0.3, y);
  assert.equal(await timelineDate(timeline), '2024-02-29');
  assert.ok((await profile()).nearRight < before.nearRight - 0.25, 'Ticks deform before crossing a whole day');
  await timeline.mouse.move(grabX + pitch, y, { steps: 4 });
  await waitIDs(timeline, ['note-0', 'note-1']);
  assert.deepEqual(await timeline.locator('.graph-timeline-date').boundingBox(), pin, 'The date pointer stays fixed while the ticks move');
  assert.equal(await timelineDate(timeline), '2024-02-28', 'The cutoff uses the authored day in both time zones');
  await timeline.mouse.move(grabX, y, { steps: 4 });
  await waitIDs(timeline, february);
  await timeline.mouse.up();
  assert.equal(await timelineDate(timeline), '2024-02-29');

  await click(timeline, '#graph-existing-btn');
  await click(timeline, '#graph-tags-btn');
  await click(timeline, '#graph-attachments-btn');
  const februaryWithRelated = [...february, 'missing', 'tag-0', 'tag-1', 'tag-2', 'tag-3', 'attachment-0', 'attachment-1', 'attachment-2', 'attachment-3'];
  await waitIDs(timeline, februaryWithRelated);
  await setQuery(timeline, 'file:"Note 04.md"');
  await waitIDs(timeline, []);
  assert.equal(await timelineDate(timeline), '2024-02-29', 'Search composes with the cutoff without moving it');
  await setQuery(timeline, '');
  await waitIDs(timeline, februaryWithRelated);
  await timeline.emulateMedia({ reducedMotion: 'reduce' });
  await unit.press('ArrowLeft');
  assert.equal(await timelineUnit(timeline), 'Month');
  assert.equal(await unit.evaluate(element => element.firstElementChild.style.getPropertyValue('--slider-lift')), '0');
  const unitEnd = key => unit.press(key).then(() => unit.evaluate(element => {
    const bed = element.querySelector('.elastic-slider-bed');
    const thumb = element.querySelector('.elastic-slider-thumb');
    const selected = element.querySelectorAll('.elastic-slider-magnified .elastic-slider-label')[Number(element.getAttribute('aria-valuenow'))];
    const b = bed.getBoundingClientRect(), t = thumb.getBoundingClientRect(), label = selected.getBoundingClientRect();
    const start = element.getAttribute('aria-valuenow') === '0';
    return {
      top: t.top - b.top, bottom: b.bottom - t.bottom,
      side: start ? t.left - b.left : b.right - t.right,
      labelOffset: label.x + label.width / 2 - (t.x + t.width / 2),
      bedShadow: getComputedStyle(bed).boxShadow,
    };
  }));
  for (const end of ['Home', 'End']) {
    const shape = await unitEnd(end);
    assert.ok(shape.top > 0 && Math.abs(shape.top - shape.bottom) < 0.06 && Math.abs(shape.top - shape.side) < 0.06);
    assert.ok(Math.abs(shape.labelOffset) < 0.06, 'The selected label and thumb align at either end');
    assert.equal(shape.bedShadow, 'none', 'The bed has no inset outline');
  }
  const colors = await unit.evaluate(element => {
    const thumb = element.querySelector('.elastic-slider-thumb');
    const ink = element.querySelector('.elastic-slider-magnified');
    const read = () => [getComputedStyle(thumb).backgroundColor, getComputedStyle(ink).color];
    const before = read();
    element.style.setProperty('--color-accent', '#008900');
    const after = read();
    element.style.removeProperty('--color-accent');
    return { before, after };
  });
  assert.equal(colors.after[0], colors.before[0], 'The thumb fill uses a neutral surface');
  assert.notEqual(colors.after[1], colors.before[1], 'The highlighted labels follow the accent');
  await track.press('ArrowLeft');
  assert.equal(await track.evaluate(element => element.getAnimations({ subtree: true }).length), 0, 'Reduced motion skips the rolling glyphs');
  await track.press('Escape');
  assert.equal(await timeline.locator('#graph-timeline').isHidden(), true);
  await timeline.waitForFunction(() => window.__graphNodes.data().some(node => node.id === 'note-52'));
  assert.equal(await timelineButton.evaluate(button => button === document.activeElement), true);
  assert.equal(await timeline.evaluate(() => window.__graphSimulations.length), 1);
  await timeline.close();

  const noDates = fixture(3, false);
  noDates.graph.nodes.forEach(node => { node.date = ''; });
  const undated = await openGraph(noDates);
  assert.equal(await undated.locator('#graph-timeline-btn').isDisabled(), true);
  await undated.close();
  console.log('Graph timeline passed: date boundaries, wheel scrolling, the elastic unit slider, tick dragging, rolling numerals and combined filters.');

  const mobile = await openGraph(fixture(), { viewport: { width: 390, height: 844 }, storageUnavailable: true, touch: true });
  await mobile.locator('#graph-timeline-btn').tap();
  assert.equal(await timelineUnit(mobile), 'Day');
  const mobileUnit = unitSlider(mobile);
  const mobileUnitBox = await mobileUnit.boundingBox();
  const scaleX = mobileUnitBox.x + mobileUnitBox.width / 2;
  const scaleY = mobileUnitBox.y + mobileUnitBox.height / 2;
  await mobileUnit.tap({ position: { x: mobileUnitBox.width / 2, y: mobileUnitBox.height / 2 } });
  assert.equal(await timelineUnit(mobile), 'Month', 'Tapping a label selects that stop');
  const touch = await mobile.context().newCDPSession(mobile);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: scaleX, y: scaleY, id: 0 }] });
  for (const dx of [21, 44, 65])
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: scaleX + dx, y: scaleY, id: 0 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await mobile.waitForFunction(() => document.querySelector('.graph-timeline-unit-slider').getAttribute('aria-valuenow') === '2');
  assert.equal(await timelineDate(mobile), '2026-01-03', 'Sliding to another unit keeps the cutoff');

  const mobileTrack = mobile.getByRole('slider', { name: 'Article cutoff date' });
  const touchBox = await mobileTrack.boundingBox();
  const touchCenter = touchBox.x + touchBox.width / 2, touchY = touchBox.y + touchBox.height * 0.65;
  await settledTicks(mobile);
  const mobilePin = await mobile.locator('.graph-timeline-date').boundingBox();
  const mobilePinY = mobilePin.y + mobilePin.height / 2;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchCenter, y: mobilePinY, id: 0 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchCenter + 2 * touchBox.width / 28, y: mobilePinY, id: 0 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await timelineDate(mobile), '2026-01-03', 'Swiping over the date readout leaves the cutoff in place');
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchCenter - 70, y: touchY, id: 0 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchCenter - 70 + 2 * touchBox.width / 28, y: touchY, id: 0 }] });
  await waitIDs(mobile, ['note-0', 'note-1']);
  await mobile.waitForTimeout(100); // Hold the selected date before lifting the finger.
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await timelineDate(mobile), '2026-01-01', 'Dragging the ticks right scrolls to earlier dates');
  await mobile.locator('#graph-timeline-btn').tap();
  await mobile.locator('#graph-timeline').waitFor({ state: 'hidden' });
  await mobile.emulateMedia({ reducedMotion: 'reduce' });
  await mobile.locator('#graph-settings-btn').click();
  const panelBox = await mobile.locator('#graph-settings-panel').boundingBox();
  assert.deepEqual(panelBox, { x: 0, y: 0, width: 390, height: 844 }, 'Mobile settings cover the viewport');
  assert.equal(await mobile.locator('#graph-settings-panel').evaluate(panel => panel.matches(':modal')), true, 'Mobile settings use a modal layer');
  assert.equal(await mobile.locator('#graph-settings-panel').evaluate(panel => panel.getAnimations().length), 0, 'Reduced motion skips the mobile slide');
  await mobile.locator('#graph-arrows').focus();
  await mobile.keyboard.press('Space');
  assert.equal((await mobile.locator('#graph-arrows').getAttribute('aria-checked')) === 'true', true, 'Switch supports keyboard interaction without localStorage');
  await mobile.keyboard.press('Escape');
  assert.equal(await mobile.locator('#graph-settings-panel').isHidden(), true);
  assert.equal(await mobile.locator('#graph-settings-btn').evaluate(button => button === document.activeElement), true, 'Closing returns keyboard focus to Settings');
  await mobile.locator('#graph-existing-btn').focus();
  await mobile.keyboard.press('Space');
  assert.equal(await mobile.locator('#graph-existing-btn').getAttribute('aria-pressed'), 'false');
  assert.ok((await ids(mobile)).includes('missing'), 'Existing-note toolbar toggle supports keyboard interaction');
  await mobile.locator('#graph-settings-btn').click();
  await mobile.evaluate(() => window.DaybookGraph.destroy());
  assert.equal(await mobile.locator(':modal').count(), 0, 'Leaving closes the fullscreen layer');
  assert.notEqual(await mobile.evaluate(() => getComputedStyle(document.body).overflow), 'hidden', 'Leaving releases the page scroll lock');
  await mobile.close();

  const timings = [];
  for (const count of [100, 500, 1000]) {
    const start = performance.now();
    const sample = await openGraph(fixture(count, false));
    const loaded = performance.now();
    const before = await sample.evaluate(() => {
      const simulation = window.__graphSimulations[0].simulation;
      simulation.stop().tick(80);
      return window.__graphNodes.data().every(node => Number.isFinite(node.x) && Number.isFinite(node.y));
    });
    assert.equal(before, true, `${count} nodes settle to finite coordinates`);
    await setQuery(sample, 'path:Even');
    await sample.waitForFunction(count => window.__graphNodes.size() === Math.ceil(count / 2), count);
    const filtered = performance.now();
    const state = await sample.evaluate(() => {
      const simulation = window.__graphSimulations[0].simulation;
      simulation.stop().tick(40);
      return { simulations: window.__graphSimulations.length, finite: window.__graphNodes.data().every(node => Number.isFinite(node.x) && Number.isFinite(node.y)) };
    });
    assert.equal(state.simulations, 1);
    assert.equal(state.finite, true);
    timings.push({ nodes: count, loadMs: Math.round(loaded - start), filterAndSettleMs: Math.round(filtered - loaded) });
    await sample.close();
  }
  assert.deepEqual(errors, [], 'No unhandled browser errors');
  console.log(`Graph scale smoke timings (informational): ${JSON.stringify(timings)}`);
} finally {
  await browser.close();
}
