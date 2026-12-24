const { test } = require('node:test');
const assert = require('node:assert/strict');
const layouts = require('../dist/window-layout.js');

const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
const screen = { getDisplayMatching: () => ({ workArea }) };
function createWindow() {
  let bounds = { x: 80, y: 120, width: 280, height: 480 };
  let minimum = [280, 270];
  let maximized = false;
  let publishedLayout = 'compact';
  const window = {
    isDestroyed: () => false,
    getNormalBounds: () => bounds,
    isMaximized: () => maximized,
    maximize() {
      maximized = true;
    },
    unmaximize() {
      maximized = false;
    },
    setMinimumSize(width, height) {
      minimum = [width, height];
    },
    setBounds(next) {
      assert.ok(next.width >= minimum[0] && next.height >= minimum[1]);
      bounds = next;
    },
    webContents: {
      send(channel, state) {
        assert.equal(channel, 'monitor:update');
        publishedLayout = state.layout;
      },
    },
  };
  return {
    window,
    switchTo(request) {
      layouts.setWindowLayout(window, request, () => ({ layout: layouts.layout }), screen);
    },
    verify(expectedLayout, expectedBounds, expectedMinimum, expectedMaximized = false) {
      assert.equal(publishedLayout, expectedLayout);
      assert.deepEqual(bounds, expectedBounds);
      assert.deepEqual(minimum, expectedMinimum);
      assert.equal(maximized, expectedMaximized);
    },
  };
}

test('大图返回放大看板后可以继续缩回小窗，重复退出不会改变布局', () => {
  const { window, switchTo, verify } = createWindow();
  const compact = window.getNormalBounds();
  const expanded = { x: 100, y: 120, width: 920, height: 620 };
  switchTo('expanded');
  window.setBounds(expanded);
  window.maximize();
  switchTo('chart');
  assert.equal(window.isMaximized(), false);
  switchTo('exit-chart');
  verify('expanded', expanded, [690, 420], true);
  switchTo('exit-chart');
  verify('expanded', expanded, [690, 420], true);
  switchTo('compact');
  verify('compact', compact, [280, 270]);
});

test('小窗多次拖动后进入大图，始终还原最近的位置和尺寸', () => {
  const { window, switchTo, verify } = createWindow();
  switchTo('expanded');
  switchTo('compact');
  for (const width of [374, 320, 280]) {
    const compact = { x: 450, y: 310, width, height: 334 };
    window.setBounds(compact);
    switchTo('chart');
    window.maximize();
    switchTo('exit-chart');
    verify('compact', compact, [280, 270]);
  }
});
