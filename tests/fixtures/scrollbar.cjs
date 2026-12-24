const { app, BrowserWindow } = require('electron');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({ show: false, frame: false, width: 280, height: 480 });
    await win.loadURL('data:text/html,<main><section id="watch-view"><div></div></section></main>');
    await win.webContents.insertCSS(readFileSync(join(__dirname, '../../dist/renderer.css'), 'utf8'));
    for (const layout of ['compact', 'expanded']) {
      if (layout === 'expanded') win.setSize(1080, 680);
      await win.webContents.executeJavaScript(`
      (() => {
        document.body.dataset.layout = '${layout}';
        const panel = document.querySelector('section');
        const row = panel.firstElementChild;
        panel.style.height = '180px';
        let width;
        for (const height of [20, 800, 20]) {
          row.style.height = height + 'px';
          width ??= row.clientWidth;
          if ((panel.scrollHeight > panel.clientHeight) !== (height === 800)) throw Error('溢出状态异常');
          if (!width || row.clientWidth !== width || panel.scrollWidth > panel.clientWidth) {
            throw Error('滚动条改变了内容宽度');
          }
        }
      })()
    `);
    }
    // 早期 K 线没有足够的样本计算均线，跨越该位置时图例可能从缺值变为多项长文本。
    await win.webContents.executeJavaScript(`
    (() => {
      document.body.dataset.layout = 'chart';
      document.body.innerHTML = '<div class="chart-workspace big" style="width:640px">' +
        '<div class="chart-legend"></div><div class="chart-plot"><div class="chart-frame"></div></div>' +
        '<div class="chart-legend"></div></div>';
      const frame = document.querySelector('.chart-frame');
      const initial = frame.getBoundingClientRect();
      for (const label of ['MA250 —', 'VMA10 1234.56万股', '']) {
        for (const legend of document.querySelectorAll('.chart-legend')) {
          legend.innerHTML = label ? ('<span>' + label + '</span>').repeat(10) : '';
        }
        const rect = frame.getBoundingClientRect();
        if (!rect.height || rect.y !== initial.y || rect.height !== initial.height) {
          throw Error('指标内容变化时图表位置或高度发生变化');
        }
      }
    })()
  `);
    await checkChartMenu(win);
    await require('./portfolio-dialog.cjs').checkPortfolioDialog(win);
    app.exit(0);
  })
  .catch(error => {
    console.error(error);
    app.exit(1);
  });

async function checkChartMenu(win) {
  win.setSize(280, 480);
  const library = join(
    __dirname,
    '../../node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js',
  );
  await win.webContents.executeJavaScript(readFileSync(library, 'utf8'));
  await win.webContents.executeJavaScript(`
    (async () => {
      document.body.dataset.layout = 'compact';
      document.body.innerHTML = '<div class="chart-workspace"><div class="chart-frame">' +
        '<div class="chart-panes"></div></div><div class="menu-mask"></div>' +
        '<div class="chart-menu compact-menu" style="left:100px"><button style="width:100%;height:24px">分时</button></div></div>';
      const panes = document.querySelector('.chart-panes');
      const chart = LightweightCharts.createChart(panes, {layout:{panes:{enableResize:true}}});
      chart.addSeries(LightweightCharts.LineSeries, {}, 0);
      chart.addSeries(LightweightCharts.HistogramSeries, {}, 1);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const handle = [...panes.querySelectorAll('div')].find(item => item.style.cursor === 'row-resize' && item.offsetHeight > 0);
      if (!handle) throw Error('未找到可拖动的分割线');
      const menu = document.querySelector('.chart-menu');
      const mask = document.querySelector('.menu-mask');
      const button = menu.querySelector('button');
      const rect = handle.getBoundingClientRect();
      const y = rect.top + rect.height / 2;
      menu.style.top = (y - menu.offsetHeight / 2) + 'px';
      const hit = () => document.elementFromPoint(140, y);
      if (hit() !== button) throw Error('分割线挡住了右键菜单');
      menu.remove();
      if (hit() !== mask) throw Error('分割线穿透了菜单遮罩');
      mask.remove();
      if (hit() !== handle) throw Error('关闭菜单后分割线无法操作');
      chart.remove();
    })()
  `);
}
