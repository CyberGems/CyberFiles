import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  PEEK_IDLE_MS,
  PEEK_RELEASE_MS,
  createAppearancePeek,
  sliderPeekHandlers,
} from './appearancePeek';

function installWindow(t: TestContext) {
  const timers = t.mock.timers;
  timers.enable({ apis: ['setTimeout'] });
  const win = new EventTarget();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', {
    value: { querySelectorAll: () => [] },
    configurable: true,
    writable: true,
  });
  return {
    win,
    restore: () => {
      timers.reset();
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else delete (globalThis as Record<string, unknown>).window;
      if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
      else delete (globalThis as Record<string, unknown>).document;
    },
  };
}

test('appearance peek holds the backdrop through a slider drag and restores on release', (t) => {
  const { win, restore } = installWindow(t);
  const classes = new Set<string>();
  const overlay = {
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
    },
  };
  const target = {
    closest: (selector: string) => (selector === '.settings-overlay' ? overlay : null),
  } as unknown as HTMLElement;
  const peek = createAppearancePeek();
  const handlers = sliderPeekHandlers(peek);
  try {
    handlers.onPointerDown?.({
      currentTarget: target,
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
    } as unknown as React.PointerEvent<HTMLInputElement>);
    assert.equal(classes.has('is-peeking'), true);
    peek.start(target);
    t.mock.timers.tick(PEEK_IDLE_MS + 2000);
    assert.equal(classes.has('is-peeking'), true, 'hold must outlive the idle timeout');

    win.dispatchEvent(new Event('pointerup'));
    t.mock.timers.tick(PEEK_RELEASE_MS);
    assert.equal(classes.has('is-peeking'), false);

    handlers.onKeyDown?.({
      key: 'ArrowRight',
      currentTarget: target,
    } as unknown as React.KeyboardEvent<HTMLInputElement>);
    assert.equal(classes.has('is-peeking'), true);
    t.mock.timers.tick(PEEK_IDLE_MS);
    assert.equal(classes.has('is-peeking'), false);

    handlers.onPointerDown?.({
      currentTarget: target,
      pointerType: 'mouse',
      button: 0,
      pointerId: 2,
    } as unknown as React.PointerEvent<HTMLInputElement>);
    win.dispatchEvent(new Event('pointercancel'));
    assert.equal(classes.has('is-peeking'), false);
  } finally {
    peek.dispose();
    restore();
  }
});
