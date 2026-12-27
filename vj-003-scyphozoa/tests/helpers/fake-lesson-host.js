'use strict';

/**
 * Minimal headless DOM host stub for Lesson.make(host, on) in Node tests.
 */
function createFakeLessonHost(opts = {}) {
  const listeners = new Map();
  const styleProps = new Map();

  const box = { hidden: true };
  const word = {
    textContent: '',
    style: {
      setProperty(k, v) { styleProps.set(k, v); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
    },
  };
  const nth = { textContent: '' };
  const skip = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      for (const fn of listeners.get('click') || []) fn();
    },
  };

  const elements = {
    '#lesson': box,
    '#word': word,
    '#nth': nth,
    '#skip': skip,
  };

  return {
    clientWidth: opts.width || 1280,
    clientHeight: opts.height || 720,
    elements,
    querySelector(q) {
      return elements[q] || null;
    },
    querySelectorAll(q) {
      return q === '.drawn' ? [] : [];
    },
  };
}

module.exports = { createFakeLessonHost };
