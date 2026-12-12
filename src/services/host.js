/**
 * Where the app runs. In a browser the bridge says `platform: 'web'`: there is no local engine and no
 * peer node. Chat is a model in this browser or the user's OpenRouter account, and team and workflow
 * records are a SQLite database kept in this browser.
 */
export const isWeb = globalThis.window?.electronAPI?.platform === 'web';

/** Views that need BonzAI Desktop: they are not offered in a browser. */
const DESKTOP_MODES = ['tune', 'uncensor', 'datasets', 'finetune', 'robot-train-chat', 'benchmark', 'harness', 'licenses', 'memory', 'jobs'];
export const modeAvailable = mode => !isWeb || !DESKTOP_MODES.includes(mode);

/** What a download card stands for, in a browser: the kinds OpenRouter serves. */
export const REMOTE_KINDS = ['language', 'text', 'image', 'video', 'audio', 'vision'];
export const DESKTOP_DOWNLOAD_URL = 'https://docs.bonzai.sh/start-here/install-desktop';
export const FOLLOW_URL = 'https://x.com/BonzAI_AI';
export const CONTACT_URL = 'mailto:contact@bonzai.sh';

/** Views that work in a browser only through the visitor's OpenRouter account: no browser model makes media. */
const OPENROUTER_MODES = ['image', 'music', 'video'];

/** How a view is reached in a browser: `desktop` sends the visitor to the download, `openrouter` needs the account. */
export const modeAccess = mode => (!isWeb ? null : DESKTOP_MODES.includes(mode) ? 'desktop' : OPENROUTER_MODES.includes(mode) ? 'openrouter' : null);

/** Says, after the visitor's click, that what they asked for needs BonzAI Desktop; the app offers the download. */
export const offerDesktop = reason => globalThis.dispatchEvent?.(new CustomEvent('bonzai:desktop-only', { detail: { reason } }));

export const openDesktopDownload = () => globalThis.window?.open(DESKTOP_DOWNLOAD_URL, '_blank', 'noopener');
