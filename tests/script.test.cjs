const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('script carrega sem depender de um botão de download com ID específico', () => {
  const source = fs.readFileSync(path.join(__dirname, '../static/js/script.js'), 'utf8');
  const documentEvents = [];
  const windowEvents = [];
  const context = {
    document: {
      addEventListener: event => documentEvents.push(event),
      getElementById: () => null,
    },
    window: { addEventListener: event => windowEvents.push(event) },
    console: { log() {}, warn() {}, error() {} },
  };

  assert.doesNotThrow(() => vm.runInNewContext(source, context));
  assert.ok(documentEvents.includes('DOMContentLoaded'));
  assert.ok(windowEvents.includes('load'));
  assert.equal(typeof context.window.PortfolioApp.toggleTheme, 'function');
});


function element() {
  const classes = new Set();
  const events = new Map();
  return {
    style: {},
    classList: {
      add: value => classes.add(value),
      remove: value => classes.delete(value),
      contains: value => classes.has(value),
      toggle(value) {
        if (classes.has(value)) { classes.delete(value); return false; }
        classes.add(value); return true;
      },
    },
    addEventListener: (name, listener) => events.set(name, listener),
    querySelector: () => ({ style: {} }),
    click() { events.get('click')(); },
    hasListener: name => events.has(name),
  };
}

function initialize({ savedTheme = null, prefersDark = false, denyRead = false,
                      denyWrite = false, unavailable = false, values = new Map() } = {}) {
  if (savedTheme !== null) values.set('portfolio_theme', savedTheme);
  const body = element();
  const themeButton = element();
  const menuButton = element();
  const menu = element();
  const loading = element();
  const selectors = new Map([
    ['.theme-toggle', themeButton], ['.navbar__toggle', menuButton],
    ['.navbar__menu', menu], ['.loading', loading],
  ]);
  const documentEvents = new Map();
  const windowEvents = new Map();
  const storage = {
    getItem(key) {
      if (denyRead) throw new Error('Storage read denied');
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (denyWrite) throw new Error('Storage write denied');
      values.set(key, String(value));
    },
    removeItem(key) {
      if (denyWrite) throw new Error('Storage write denied');
      values.delete(key);
    },
    clear() {
      if (denyWrite) throw new Error('Storage write denied');
      values.clear();
    },
  };
  const context = {
    document: {
      body,
      addEventListener: (name, listener) => documentEvents.set(name, listener),
      querySelector: selector => selectors.get(selector) ?? null,
      querySelectorAll: () => [],
      getElementById: () => null,
    },
    window: {
      location: { pathname: '/' },
      innerWidth: 1024,
      matchMedia: () => ({ matches: prefersDark }),
      addEventListener: (name, listener) => windowEvents.set(name, listener),
    },
    IntersectionObserver: class { observe() {} unobserve() {} },
    console: { log() {}, warn() {}, error() {} },
  };
  Object.defineProperty(context, 'localStorage', {
    get() {
      if (unavailable) throw new Error('Storage unavailable');
      return storage;
    },
  });
  const source = fs.readFileSync(path.join(__dirname, '../static/js/script.js'), 'utf8');
  vm.runInNewContext(source, context);
  // Execute the real page initializer, without invoking the contact submit handler.
  documentEvents.get('DOMContentLoaded')();
  return { app: context.window.PortfolioApp, body, themeButton, menuButton, menu,
           values, windowEvents };
}

test('armazenamento bloqueado não interrompe o menu e usa o tema do sistema', () => {
  const page = initialize({ denyRead: true, denyWrite: true, prefersDark: true });
  assert.equal(page.app.getCurrentTheme(), 'dark');
  assert.equal(page.body.classList.contains('dark-theme'), true);
  assert.equal(page.menuButton.hasListener('click'), true);
  page.menuButton.click();
  assert.equal(page.menu.classList.contains('active'), true);
  assert.equal(page.body.style.overflow, 'hidden');
  page.menuButton.click();
  assert.equal(page.body.style.overflow, '');
  assert.equal(page.windowEvents.has('resize'), true);
});

test('acesso indisponível à própria API de storage não impede a inicialização', () => {
  const page = initialize({ unavailable: true });
  assert.equal(page.app.getCurrentTheme(), 'light');
  assert.equal(page.themeButton.hasListener('click'), true);
  assert.doesNotThrow(() => page.themeButton.click());
  assert.equal(page.app.getCurrentTheme(), 'dark');
});

test('falha de gravação mantém a alternância de tema funcional na sessão', () => {
  const page = initialize({ savedTheme: 'dark', denyWrite: true });
  assert.doesNotThrow(() => page.themeButton.click());
  assert.equal(page.app.getCurrentTheme(), 'light');
  assert.equal(page.body.classList.contains('dark-theme'), false);
  assert.doesNotThrow(() => page.themeButton.click());
  assert.equal(page.app.getCurrentTheme(), 'dark');
  assert.equal(page.body.classList.contains('dark-theme'), true);
});

test('tema escolhido continua salvo e aplicado na próxima inicialização', () => {
  const values = new Map();
  const first = initialize({ values });
  first.themeButton.click();
  assert.equal(values.get('portfolio_theme'), 'dark');
  const reopened = initialize({ values });
  assert.equal(reopened.app.getCurrentTheme(), 'dark');
  assert.equal(reopened.body.classList.contains('dark-theme'), true);
});

test('preferência clara salva tem prioridade sobre sistema escuro', () => {
  const page = initialize({ savedTheme: 'light', prefersDark: true });
  assert.equal(page.app.getCurrentTheme(), 'light');
  assert.equal(page.body.classList.contains('dark-theme'), false);
});

test('preferência escura salva tem prioridade sobre sistema claro', () => {
  const page = initialize({ savedTheme: 'dark' });
  assert.equal(page.app.getCurrentTheme(), 'dark');
});

test('preferência inválida usa o tema do sistema', () => {
  for (const savedTheme of ['blue', '{}', 'true', '42']) {
    const page = initialize({ savedTheme, prefersDark: true });
    assert.equal(page.app.getCurrentTheme(), 'dark', savedTheme);
  }
});

test('sem preferência salva o tema escuro do sistema continua aplicado', () => {
  const page = initialize({ prefersDark: true });
  assert.equal(page.app.getCurrentTheme(), 'dark');
});

test('storage mantém leitura de JSON, texto simples e chaves ausentes', () => {
  const page = initialize();
  page.app.storage.set('settings', { enabled: true });
  assert.equal(page.app.storage.get('settings').enabled, true);
  page.app.storage.set('label', 'raw text');
  assert.equal(page.app.storage.get('label'), 'raw text');
  assert.equal(page.app.storage.get('missing'), null);
});

test('operações de storage indisponível retornam falha sem lançar exceções', () => {
  const page = initialize({ unavailable: true });
  assert.equal(page.app.storage.get('key'), null);
  assert.equal(page.app.storage.set('key', 'value'), false);
  assert.equal(page.app.storage.remove('key'), false);
  assert.equal(page.app.storage.clear(), false);
});
