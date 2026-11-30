(() => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const pane = document.getElementById('view-downloads');
  const visible = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  const status = document.createElement('button');
  status.textContent = 'QA: start 20 WebView2 samples';
  status.style.cssText = 'position:fixed;z-index:2147483647;right:20px;bottom:20px;padding:10px 16px;background:#194439;color:white;border:2px solid white;border-radius:4px';
  document.body.append(status);
  status.addEventListener('click', async () => {
    status.disabled = true;
    try {
      for (let n = 1; n <= 20; ++n) {
        await SG.goTo('home');
        // Both builds must enter a fresh downloads view and make fresh API requests.
        delete pane.dataset.rendered;
        const fixture = await fetch('/qa/begin', { method: 'POST', headers: { 'x-sample': n } }).then(r => r.json());
        status.textContent = 'QA: ' + n + '/20 · ' + fixture.label;
        const clocks = { skeleton: null, tasks: null, versions: null };
        const started = performance.now();
        SG.goTo('downloads');
        let taskText = '', versionText = '', error = false;
        while (performance.now() - started < 16000) {
          await new Promise(requestAnimationFrame);
          const elapsed = performance.now() - started;
          const frame = pane.querySelector('.dl-layout');
          if (visible(frame)) {
            clocks.skeleton ??= elapsed;
            const queue = pane.querySelector('#dlTasks');
            const items = pane.querySelector('#versionList');
            taskText = queue?.textContent || '';
            versionText = items?.textContent || '';
            error = !!items?.querySelector('[data-error]');
            if (taskText.includes('qa-task-marker')) clocks.tasks ??= elapsed;
            if (versionText.includes(fixture.status === 200 ? 'qa-remote-marker' : 'QA versions offline marker')) clocks.versions ??= elapsed;
          }
          if (Object.values(clocks).every(x => x !== null)) break;
        }
        const valid = Object.values(clocks).every(x => x !== null)
          && (fixture.status === 200 ? versionText.includes('qa-remote-marker') : error && versionText.includes('1.21.1'));
        const body = { n, scenario: fixture.label, ...clocks, valid, error, localVersionVisible: versionText.includes('1.21.1'),
          taskVisible: taskText.includes('qa-task-marker'), userAgent: navigator.userAgent };
        await fetch('/qa/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        await sleep(120);
      }
      status.textContent = 'QA: 20 samples recorded';
    } catch (error) {
      status.textContent = 'QA error: ' + error.message;
    }
  }, { once: true });
})();


