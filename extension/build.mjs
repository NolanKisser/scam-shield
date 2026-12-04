// Builds the extension for each browser into dist/<browser>/. No dependencies.
//
//   node build.mjs            # all browsers
//   node build.mjs firefox    # just one
//
// Chrome, Edge, Brave, Opera and Vivaldi all use the "chrome" build. Safari needs the "safari"
// build wrapped in an Xcode project on a Mac (see README).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));

const MAIL_SITES = [
  'https://mail.google.com/*',
  'https://outlook.live.com/*',
  'https://outlook.office.com/*',
  'https://outlook.office365.com/*',
  'https://outlook.cloud.microsoft/*',
  'https://mail.yahoo.com/*',
  'https://mail.aol.com/*',
];

const icons = Object.fromEntries([16, 32, 48, 96, 128].map((s) => [s, `icons/icon-${s}.png`]));

function manifest(browser) {
  const m = {
    manifest_version: 3,
    name: 'Scam Shield',
    short_name: 'Scam Shield',
    version: pkg.version,
    description: 'Checks the emails you open in Gmail, Outlook and Yahoo Mail for scams and phishing, and explains why.',
    homepage_url: pkg.homepage,
    icons,
    action: { default_title: 'Scam Shield', default_popup: 'popup/popup.html', default_icon: icons },
    options_ui: { page: 'options/options.html', open_in_tab: true },
    // storage: settings. contextMenus: right-click "Check with Scam Shield".
    // activeTab + scripting: show the result panel on the page you right-clicked.
    permissions: ['storage', 'contextMenus', 'activeTab', 'scripting'],
    content_scripts: [{
      matches: MAIL_SITES,
      js: ['shared/verdict.js', 'content/panel.js', 'content/adapters.js', 'content/main.js'],
      run_at: 'document_idle',
    }],
    background: { service_worker: 'background.js' },
  };

  if (browser === 'firefox') {
    // Firefox runs MV3 background scripts as event pages, not service workers.
    m.background = { scripts: ['background.js'] };
    m.browser_specific_settings = {
      gecko: {
        id: 'scam-shield@scam-shield.github.io',
        strict_min_version: '128.0',
        // Emails go to the Scam Shield server the user configures.
        data_collection_permissions: { required: ['personalCommunications'] },
      },
    };
  }
  if (browser === 'safari') {
    m.browser_specific_settings = { safari: { strict_min_version: '16.4' } };
  }
  return m;
}

const targets = process.argv.slice(2).length ? process.argv.slice(2) : ['chrome', 'firefox', 'safari'];
for (const browser of targets) {
  if (!['chrome', 'firefox', 'safari'].includes(browser)) throw new Error(`Unknown browser: ${browser}`);
  const out = join(here, 'dist', browser);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'src'), out, { recursive: true });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest(browser), null, 2) + '\n');
  console.log(`built dist/${browser}`);
}
