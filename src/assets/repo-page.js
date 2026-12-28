// Pages under /r/<owner>/<repo>/: generates on demand when the repository is not cached,
// and offers "Regenerate" when it is.

import { bindStatus } from './replay-client.js';

const pending = document.getElementById('pending');
const regenerate = document.getElementById('regenerate');

if (pending) {
  const button = document.getElementById('pending-go');
  const run = bindStatus(pending, { button });
  const go = () => run(pending.dataset.repo);
  button.addEventListener('click', go);
  go();
}

if (regenerate) {
  const stage = document.querySelector('.story-details');
  const holder = document.createElement('div');
  holder.innerHTML = '<div id="replay-status" class="status" role="status" hidden><div class="bar" aria-hidden="true"><span></span></div><p class="status-text"></p></div><p id="replay-error" class="error" role="alert" hidden></p>';
  stage.append(holder);
  const run = bindStatus(holder, {});
  regenerate.addEventListener('click', () => {
    const name = document.querySelector('.story-title').textContent;
    run(name, { force: true });
  });
}
