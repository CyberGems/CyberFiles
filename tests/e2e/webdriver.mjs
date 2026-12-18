// Minimal W3C WebDriver client on top of fetch.
//
// The desktop E2E test speaks to `tauri-driver`, which proxies to
// `msedgedriver` on Windows. No npm package is needed for that: the protocol
// is plain JSON over HTTP, so this file implements only the commands the test
// uses. Keeping it dependency-free means `npm ci` stays the only install step.

import http from 'node:http';

const ELEMENT_KEY = 'element-6066-11e4-a52e-4f735466cecf';

export { ELEMENT_KEY };

/** A WebDriver command failed; `value.error` carries the W3C error code. */
export class WebDriverError extends Error {
  constructor(status, value) {
    super(`${value?.error ?? 'webdriver error'}: ${value?.message ?? `HTTP ${status}`}`);
    this.name = 'WebDriverError';
    this.status = status;
    this.value = value;
  }
}

/** The element id inside a W3C (or legacy) element reference. */
function elementId(value) {
  const id = value?.[ELEMENT_KEY] ?? value?.ELEMENT;
  if (!id) throw new Error(`Not an element reference: ${JSON.stringify(value)}`);
  return id;
}

export class WebDriver {
  constructor(baseUrl) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.sessionId = null;
  }

  async raw(method, path, body) {
    const payload = body === undefined ? null : JSON.stringify(body);
    const { status, text } = await new Promise((resolve, reject) => {
      // `agent: false` gives every command its own connection. Reusing a
      // keep-alive socket against the driver produced sporadic ECONNRESET
      // ("fetch failed") on CI, and a retried command is not always safe.
      const request = http.request(`${this.baseUrl}${path}`, {
        method,
        agent: false,
        timeout: 60_000,
        headers: payload === null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) },
      }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      });
      request.on('timeout', () => request.destroy(new Error('WebDriver request timed out after 60s')));
      request.on('error', error => reject(new Error(`WebDriver ${method} ${path} failed: ${error.message} (${error.code ?? 'no code'})`)));
      if (payload !== null) request.write(payload);
      request.end();
    });

    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(`WebDriver returned non-JSON (${status}): ${text.slice(0, 300)}`);
      }
    }
    const value = json?.value;
    if (status < 200 || status >= 300 || value?.error) {
      throw new WebDriverError(status, value ?? { error: 'http', message: text.slice(0, 300) });
    }
    return value;
  }

  status() {
    return this.raw('GET', '/status');
  }

  async newSession(capabilities) {
    const value = await this.raw('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
    this.sessionId = value.sessionId;
    return value.capabilities ?? {};
  }

  async deleteSession() {
    if (!this.sessionId) return;
    const id = this.sessionId;
    this.sessionId = null;
    try {
      await this.raw('DELETE', `/session/${id}`);
    } catch {
      // A session whose app already quit is gone; deleting it is best effort.
    }
  }

  path(suffix) {
    if (!this.sessionId) throw new Error('No WebDriver session');
    return `/session/${this.sessionId}${suffix}`;
  }

  async findElement(css) {
    return elementId(await this.raw('POST', this.path('/element'), { using: 'css selector', value: css }));
  }

  async findElements(css) {
    const value = await this.raw('POST', this.path('/elements'), { using: 'css selector', value: css });
    return value.map(elementId);
  }

  async findElementFrom(parent, css) {
    return elementId(await this.raw('POST', this.path(`/element/${parent}/element`), { using: 'css selector', value: css }));
  }

  async findElementsFrom(parent, css) {
    const value = await this.raw('POST', this.path(`/element/${parent}/elements`), { using: 'css selector', value: css });
    return value.map(elementId);
  }

  click(element) {
    return this.raw('POST', this.path(`/element/${element}/click`), {});
  }

  clear(element) {
    return this.raw('POST', this.path(`/element/${element}/clear`), {});
  }

  sendKeys(element, text) {
    // Selenium sends both `text` and the per-character `value`; msedgedriver
    // accepts either, and sending both matches the mature clients.
    return this.raw('POST', this.path(`/element/${element}/value`), { text, value: [...text] });
  }

  text(element) {
    return this.raw('GET', this.path(`/element/${element}/text`));
  }

  attribute(element, name) {
    return this.raw('GET', this.path(`/element/${element}/attribute/${encodeURIComponent(name)}`));
  }

  rect(element) {
    return this.raw('GET', this.path(`/element/${element}/rect`));
  }

  execute(script, args = []) {
    return this.raw('POST', this.path('/execute/sync'), { script, args });
  }

  performActions(actions) {
    return this.raw('POST', this.path('/actions'), { actions });
  }

  async releaseActions() {
    await this.raw('DELETE', this.path('/actions'));
  }

  refresh() {
    return this.raw('POST', this.path('/refresh'), {});
  }

  /** Base64 PNG of the current viewport, for failure diagnostics. */
  screenshot() {
    return this.raw('GET', this.path('/screenshot'));
  }
}

export const KEYS = {
  Escape: '\uE00C',
  Enter: '\uE007',
  Tab: '\uE004',
  Shift: '\uE008',
  Alt: '\uE00A',
  End: '\uE010',
  Home: '\uE011',
  ArrowLeft: '\uE012',
  ArrowRight: '\uE014',
  F2: '\uE032',
  F4: '\uE034',
  F5: '\uE035',
  F7: '\uE037',
};
