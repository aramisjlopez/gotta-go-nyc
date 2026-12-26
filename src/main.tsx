import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/sign.css';
import './styles/list.css';
import './styles/place.css';
import './styles/dialog.css';
import { render } from 'preact';
import { listen, route } from './app/router.ts';
import { file, fileFailed, start } from './app/store.ts';
import { watchForUpdate } from './app/update.ts';
import { startLanguage } from './i18n/index.ts';
import { App } from './ui/app.tsx';

/** Resolves when the list is here, or has failed, or is taking too long to wait for. */
function listArrives(): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (file.peek() || fileFailed.peek()) resolve();
    };
    file.subscribe(check);
    fileFailed.subscribe(check);
    setTimeout(resolve, 2500);
  });
}

async function boot(root: HTMLElement): Promise<void> {
  listen();
  start();
  watchForUpdate();
  // The words come first, so the page never flashes in English on its way to Spanish.
  await startLanguage();
  // A place page arrives already written. Leave it up until there is something as good to replace it with.
  if (route.peek().view === 'place' && root.firstElementChild) await listArrives();
  // Preact builds around whatever is already in here, so the page that was written ahead has to go first. Both happen
  // before the next frame, so nothing blinks.
  root.replaceChildren();
  render(<App />, root);
}

const root = document.getElementById('app');
if (root) void boot(root);
