const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
const select = script.slice(script.indexOf('function syncDetailVisibility('), script.indexOf('const viewPadding='));
const sync = script.slice(script.indexOf('function syncMobileMode('), script.indexOf("mobileView.addEventListener('change'"));
const detailButtons = script.slice(script.indexOf("showDetails.addEventListener('click'"), script.indexOf("nodeInfoContent.addEventListener('click'"));

function setup(mobile, landscape, listActive = false) {
  const classes = new Set(['hidden']);
  const calls = { updates: 0, renders: 0, resizes: 0, blurred: 0, list: [] };
  const input = { blur: () => calls.blurred++ };
  const searchResults = { hidden: false };
  const button = () => ({
    hidden: true, focus() {},
    addEventListener(event, handler) { this[event] = handler; }
  });
  const context = vm.createContext({
    mobileView: { matches: mobile }, landscapeView: { matches: landscape }, searchResults,
    touchDetailsOpen: false, showDetails: button(), closeInfo: button(),
    listView: { classList: { contains: () => listActive } },
    selectedId: 'previous', map: new Map([['previous', {}], ['box', {}]]),
    nodeInfo: { classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name) } },
    nodeInfoContent: { scrollTop: 50 },
    helpPanel: { hidden: true, contains: () => false },
    document: { activeElement: input, querySelector: () => ({ contains: element => element === input }), getElementById: () => searchResults },
    closeHelp() {}, revealCard() {}, setCardTabStop: id => calls.tabStop = id,
    applySelectionFocus: () => calls.updates++, renderNodeInfo: () => calls.renders++,
    setListView: on => { listActive = on; calls.list.push(on); },
    resizeView: () => calls.resizes++, requestAnimationFrame: callback => callback()
  });
  vm.runInContext(select + sync + detailButtons, context);
  return { context, calls, searchResults, hidden: () => classes.has('hidden'), run: code => vm.runInContext(code, context) };
}

test('Mobile taps update highlights without opening details in either orientation', () => {
  for (const landscape of [false, true]) {
    const app = setup(true, landscape);
    app.run("selectNode('box')");
    assert.equal(app.context.selectedId, 'box');
    assert.equal(app.calls.updates, 1);
    assert.equal(app.calls.tabStop, 'box');
    assert.equal(app.searchResults.hidden, true);
    assert.equal(app.hidden(), true);
    assert.equal(app.context.showDetails.hidden, false);
  }
});

test('Touch readers can open details, rotate, and return to the same highlighted entry', () => {
  const app = setup(true, false);
  app.run("selectNode('box')");
  app.context.showDetails.click();
  assert.equal(app.hidden(), false);
  assert.equal(app.context.showDetails.hidden, true);
  app.context.landscapeView.matches = true;
  app.run('syncMobileMode()');
  assert.equal(app.hidden(), false);
  app.context.closeInfo.click();
  assert.equal(app.hidden(), true);
  assert.equal(app.context.showDetails.hidden, false);
  assert.equal(app.context.selectedId, 'box');
});

test('Desktop selection still opens details', () => {
  const app = setup(false, true);
  app.run("selectNode('box')");
  assert.equal(app.hidden(), false);
  assert.equal(app.context.showDetails.hidden, true);
  assert.equal(app.calls.updates, 1);
  assert.equal(app.context.nodeInfoContent.scrollTop, 0);
});

test('Landscape keeps the list, search and focus available during rotation', () => {
  const app = setup(true, true, true);
  app.run('syncMobileMode()');
  assert.deepEqual(app.calls.list, []);
  assert.equal(app.calls.blurred, 0);
  assert.equal(app.searchResults.hidden, false);
  assert.equal(app.hidden(), true);
  assert.equal(app.context.selectedId, 'previous');
  assert.equal(app.calls.resizes, 1);
});

test('Mobile portrait keeps navigation available and details hidden', () => {
  const app = setup(true, false);
  app.run('syncMobileMode()');
  assert.deepEqual(app.calls.list, []);
  assert.equal(app.calls.blurred, 0);
  assert.equal(app.hidden(), true);
});

test('Desktop mode restores details for the selected box', () => {
  const app = setup(true, true);
  app.run('syncMobileMode()');
  app.context.mobileView.matches = false;
  app.run('syncMobileMode()');
  assert.equal(app.hidden(), false);
  assert.equal(app.calls.renders, 1);
  assert.equal(app.context.selectedId, 'previous');
});
