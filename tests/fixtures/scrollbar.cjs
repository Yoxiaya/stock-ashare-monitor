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
    app.exit(0);
  })
  .catch(error => {
    console.error(error);
    app.exit(1);
  });
