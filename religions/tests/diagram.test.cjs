const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const script = read('script.js');
function section(start, end) {
  const offset = script.indexOf(start);
  const limit = script.indexOf(end, offset);
  assert.ok(offset >= 0 && limit > offset, start);
  return script.slice(offset, limit);
}

// Run the actual data corrections, row layout and routing without a browser.
const context = vm.createContext({});
vm.runInContext(read('history.js'), context);
vm.runInContext(read('routing.js'), context);
vm.runInContext([
  section('const nodes =', 'const svg ='),
  section('function yFor(', 'function fmtYear('),
  section('function searchKey(', 'function fitCard('),
  section('function navigateCard(', 'function revealCard(')
].join('\n'), context);
const { nodes, edges, nodeW, nodeH, rowGap, xFor, yFor, matchingNodes } =
  vm.runInContext('({nodes, edges, nodeW, nodeH, rowGap, xFor, yFor, matchingNodes})', context);
const byId = new Map(nodes.map(node => [node.id, node]));
const cards = nodes.map(n => ({id: n.id, x: xFor(n.year), y: yFor(n)}));

test('Every name ranks first even when an earlier description mentions it', () => {
  for (const node of nodes) {
    assert.equal(matchingNodes(node.name)[0].id, node.id, node.name);
  }
  assert.ok(matchingNodes('Islam').some(n => n.id === 'yazidi'));
  assert.equal(matchingNodes('unmatched term').length, 0);
});

test('Search accepts unaccented names, different apostrophes and common transliterations', () => {
  for (const [query, id] of [
    [' gAthas ', 'gathas'], ['Qur’an', 'quran'], ['Quran', 'quran'], ['Pali Canon', 'palicanon'],
    ['Cao Dai', 'caodai'], ['Shinto', 'shinto'], ['Shia', 'shia'], ['Vaishnavism', 'vaishnava'],
    ['Bahá’í Faith', 'bahai'], ['Bahai', 'bahai'], ['Shaivism', 'shaiva'], ['Shaktism', 'shakta']
  ]) assert.equal(matchingNodes(query)[0].id, id, query);
});

test('Enter ignores an empty query and opens the top result for a name', () => {
  let keydown, selected;
  context.search = { addEventListener: (_, handler) => keydown = handler };
  context.openNode = id => selected = id;
  vm.runInContext(section("search.addEventListener('keydown'", "searchResults.addEventListener('keydown'"), context);
  for (const value of ['', '  ', 'unmatched term', 'Islam']) {
    context.search.value = value;
    keydown({key: 'Enter', preventDefault() {}});
    assert.equal(selected, value === 'Islam' ? 'islam' : undefined);
  }
});

test('The arrow keys can reach every card and Enter and Space open the focused card', () => {
  const reached = new Set(['earlychrist']);
  context.setCardTabStop = id => ({focus() { reached.add(id); }});
  let opened;
  context.openNode = id => opened = id;
  for (const id of reached) {
    const node = byId.get(id);
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      context.navigateCard({key, preventDefault() {}}, node);
    }
    for (const key of ['Enter', ' ']) {
      opened = null;
      context.navigateCard({key, preventDefault() {}}, node);
      assert.equal(opened, id);
    }
  }
  assert.equal(reached.size, nodes.length);
});

function viewFor(size, panel = {height: 0}) {
  const view = vm.createContext({
    nodes, xFor, yFor, nodeW, nodeH,
    svg: {getBoundingClientRect: () => ({left: 0, top: 0, ...size})},
    nodeInfo: {getBoundingClientRect: () => panel},
    search: {value: 'test'}, closeHelp() {}, clearSelection() {}, updateFilters() {},
    setCardTabStop(id) { view.tabStop = id; }, applyTransform() {}
  });
  vm.runInContext([
    section('const viewPadding=', 'function boundedScale('),
    section('const openingCard=', 'function zoomCenter('),
    section('function fitCard(', 'function openNode(')
  ].join('\n'), view);
  view.position = id => {
    const {scale, tx, ty} = vm.runInContext('({scale, tx, ty})', view);
    const card = cards.find(c => c.id === id);
    const left = tx + (card.x - nodeW / 2) * scale, top = ty + card.y * scale;
    return {scale, left, top, right: left + nodeW * scale, bottom: top + nodeH * scale};
  };
  return view;
}

test('Reset opens on a readable card on desktop and narrow phones', () => {
  for (const size of [{width: 1404, height: 835}, {width: 293, height: 420}]) {
    const view = viewFor(size);
    view.resetView();
    const card = view.position(view.tabStop);
    assert.equal(view.search.value, '');
    assert.ok(card.scale >= 0.5);
    assert.ok(card.left > 0 && card.right < size.width);
    assert.ok(card.top > 30 && card.bottom < size.height);
  }
});

test('The selected card stays clear of the details in portrait and landscape', () => {
  for (const [size, panel] of [
    [{width: 293, height: 420}, {right: 285, height: 189, top: 223}],
    [{width: 513, height: 260}, {right: 224, height: 187, top: 65}]
  ]) {
    const view = viewFor(size, panel);
    view.fitCard(byId.get('druze'));
    const card = view.position('druze');
    assert.ok(card.scale >= 0.5);
    assert.ok(card.left > 0 && card.right < size.width);
    assert.ok(card.top > 30 && card.bottom < size.height);
    assert.ok(card.bottom < panel.top || card.left > panel.right);
  }
});

function onBorder([x, y], id) {
  const card = cards.find(c => c.id === id);
  const dx = Math.abs(x - card.x) - nodeW / 2;
  const dy = Math.abs(y - card.y - nodeH / 2) - nodeH / 2;
  return Math.abs(Math.max(dx, dy)) < 1e-6;
}

test('Each line and rounded bend stays clear of all unrelated cards', () => {
  const paths = context.routeTimelineEdges(cards, edges, nodeW, nodeH, rowGap);
  assert.equal(paths.length, edges.length);
  paths.forEach((d, index) => {
    const {source, target} = edges[index];
    const label = source + ' → ' + target;
    let last;
    for (const command of d.split(/ (?=[A-Z])/)) {
      const points = command.slice(1).split(' ').map(pair => pair.split(',').map(Number));
      assert.ok(points.flat().every(Number.isFinite), label);
      if (!last) {
        assert.equal(command[0], 'M');
        assert.ok(onBorder(points[0], source), label);
      } else {
        // The entire quadratic fits in the box of its endpoints and control point.
        assert.ok(['L', 'Q'].includes(command[0]));
        const xs = [last[0], ...points.map(p => p[0])];
        const ys = [last[1], ...points.map(p => p[1])];
        for (const c of cards) {
          if (c.id === source || c.id === target) continue;
          assert.ok(Math.max(...xs) <= c.x - nodeW / 2 - 10 ||
            Math.min(...xs) >= c.x + nodeW / 2 + 10 ||
            Math.max(...ys) <= c.y - 10 || Math.min(...ys) >= c.y + nodeH + 10,
            label + ' near ' + c.id);
        }
      }
      last = points.at(-1);
    }
    assert.ok(onBorder(last, target), label);
  });
  assert.deepEqual(Array.from(edges.filter(e => e.target === 'druze'), e => e.source), ['ismaili']);
});
