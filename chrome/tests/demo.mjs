import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import {output,hitControl} from './paths.mjs';
const demo = new URL('翻页学习·本地演示.html', output);
const browser = await chromium.launch({ headless: true });

async function exercise(width, height, mobile) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    offline: true, serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route(/^https?:\/\//i, route => {
    errors.push('外部请求 ' + route.request().url());
    return route.abort();
  });

  const reader = page.locator('#folio-root');
  const sheet = reader.locator('.folio-page[data-page]');
  const act=name=>hitControl(reader,name);
  const number = async () => Number(await sheet.getAttribute('data-page'));
  const at = async n => {
    await reader.locator(`.folio-page[data-page="${n}"]`).waitFor({ state: 'attached' });
    assert.equal(await number(), n);
  };
  const turn = async (action, n) => {
    await act(action);
    await at(n);
  };
  const prompt = page.locator('textarea#prompt-textarea');
  const send = page.locator('button[data-testid="send-button"]');
  const stop = page.locator('button[data-testid="stop-button"]');
  const log = message => console.log(`[${width}] ${message}`);

  try {
    await page.goto(demo.href);
    await sheet.waitFor({ state: 'attached' });
    await turn('home', 1);
    await turn('next', 2);
    await turn('prev', 1);
    await act('latest');
    const last = await number();
    assert.ok(last >= 3, '演示应包含至少三页');
    await reader.locator('.phone .page-number').click();
    await reader.locator('.track [data-jump="1"]').click();
    await at(1);
    await act('overview');
    await reader.locator('.collection [data-jump="2"]').click();
    await at(2);
    log(`共 ${last} 页，首页、前后翻页、末页、缩略图和总览跳转通过`);

    await act('toc');
    assert.equal(await reader.locator('.outline-item.branch').count(),4);
    await reader.locator('.outline-item').filter({hasText:'同样高，下一步却不同'}).click();
    let flow=sheet.locator('.diagram[data-diagram=flow]');
    if(!await flow.count())await act('next');
    await flow.click();
    assert.equal(await page.locator('#demo-branch:popover-open [data-d-component=grid-item]').count(),2);
    await act('resume');
    log('目录定位、双分支整图展开和返回通过');
    if (!mobile) {
      const originals = await page.evaluateHandle(() =>
        ['demo-diagram', 'demo-frequency', 'demo-quiz'].map(id => document.getElementById(id)));
      const sameNodes = async () => {
        const intact = await originals.evaluate(nodes =>
          nodes.every(node => node && node.isConnected && node === document.getElementById(node.id)));
        assert.ok(intact, '演示互动应继续使用原始节点');
      };
      const openBlock = async id => {
        await turn('home', 1);
        for (let n = 1; n <= last; n++) {
          if (n > 1) await turn('next', n);
          const block = sheet.locator(`[data-origin="${id}"]`).first();
          if (!await block.count()) continue;
          await block.click();
          await sameNodes();
          return n;
        }
        assert.fail('未找到书页互动入口 ' + id);
      };
      const back = async n => {
        await turn('resume', n);
        await sameNodes();
      };

      const diagramPage = await openBlock('demo-diagram');
      const diagram = page.locator('#demo-diagram');
      for (const mode of ['wave', 'circle', 'sync']) {
        const button = diagram.locator(`button[data-mode="${mode}"]`);
        await button.click();
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.ok(await diagram.locator('svg').count() > 0);
      }
      await back(diagramPage);
      const frequencyPage = await openBlock('demo-frequency');
      const slider = page.locator('input#demo-frequency[type="range"], #demo-frequency input[type="range"]');
      const target = await slider.inputValue() === '5' ? '1' : '5';
      await slider.press(target === '5' ? 'End' : 'Home');
      assert.equal(await slider.inputValue(), target);
      await back(frequencyPage);
      await turn('home', 1);
      await turn('latest', last);
      assert.equal(await slider.inputValue(), target, '翻页后保留滑块值');
      log('原生图形模式切换、滑块、阅读位置和原节点保留通过');

      const quizPage = await openBlock('demo-quiz');
      const quiz = page.locator('#demo-quiz');
      const checked = quiz.locator('[role="radio"][aria-checked="true"]');
      for (let i = 1; i <= 6; i++) {
        const question = quiz.locator(`[data-q="${i}"]`);
        assert.equal(await question.locator('button[data-option][role="radio"]').count(), 4);
        const choice = question.locator(`button[data-option="${'ABCD'[(i - 1) % 4]}"]`);
        await choice.click();
        assert.equal(await choice.getAttribute('aria-checked'), 'true');
        assert.ok((await question.locator('[data-feedback]').textContent()).trim(), '第 ' + i + ' 题应有反馈');
      }
      await back(quizPage);
      assert.equal(await openBlock('demo-quiz'), quizPage);
      assert.equal(await checked.count(), 6, '重新打开保留六道题的选择');
      await page.locator('#demo-retry').click();
      assert.equal(await checked.count(), 0, '重做清空原选择');
      await back(quizPage);
      log('六题单选、答题反馈、退出再打开和重做通过');

      await turn('latest', last);
      await act('ask');
      await prompt.fill('请继续解释频率和周期的关系。');
      await send.click();
      await stop.waitFor({ state: 'attached' });
      await turn('home', 1);
      assert.equal(await stop.count(), 1, '返回首页时仍应在生成中');
      const history = await reader.evaluateHandle(host => {
        const pages = new Set();
        const observer = new MutationObserver(() => {
          const current = host.shadowRoot.querySelector('.folio-page[data-page]');
          if (current) pages.add(current.dataset.page);
        });
        observer.observe(host.shadowRoot, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-page'] });
        return { pages, observer };
      });
      await send.waitFor({ state: 'attached', timeout: 30000 });
      await stop.waitFor({ state: 'detached' });
      await at(1);
      const detours = await history.evaluate(({ pages, observer }) => {
        observer.disconnect();
        return [...pages].filter(n => n !== '1');
      });
      assert.deepEqual(detours, [], '生成中途不能主动跳走');
      await act('latest');
      assert.ok(await number() > last, '新消息应增加页数');
      await sameNodes();
      log('原生输入、发送、边生成边回看和返回最新页通过');
    }

    await act('exit');
    await prompt.fill('退出后的输入测试');
    assert.equal(await prompt.inputValue(), '退出后的输入测试');
    assert.deepEqual(errors, []);
    log('退出并恢复对话输入通过，无脚本异常或外部请求');
  } finally {
    await context.close();
  }
}

try {
  await exercise(1280, 840, false);
  await exercise(390, 844, true);
} finally {
  await browser.close();
}
