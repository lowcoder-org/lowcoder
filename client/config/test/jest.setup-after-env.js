// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import "@testing-library/jest-dom";
import { URL } from 'url';

// On CI a failed test is run again, up to CI_TEST_RETRIES more times: the shared runners run the suite
// about 4.6 times slower than a developer machine, and which timing-sensitive tests miss their timeout
// changes from run to run. A test that fails on every attempt still fails the run, a retried pass is
// logged before each retry, and a local run (no CI variable) never retries.
const CI_TEST_RETRIES = 2;
if (process.env.CI) {
  jest.retryTimes(CI_TEST_RETRIES, { logErrorsBeforeRetry: true });
}

// implementation of window.resizeTo for dispatching event
window.resizeTo = function resizeTo(width, height) {
  Object.assign(this, {
    innerWidth: width,
    innerHeight: height,
    outerWidth: width,
    outerHeight: height,
  }).dispatchEvent(new this.Event("resize"));
};

window.ResizeObserver = function () {
  return {
    observe: () => {},
    unobserve: () => {},
    disconnect: () => {},
  };
};

Object.defineProperty(window, 'ImageData', { value: 'yourValue' });
Object.defineProperty(window, 'MediaStreamTrack', { value: 'yourValue' });
Object.defineProperty(window, 'URL', {
  writable: true,
  value: {
    createObjectURL: jest.fn(),
  }
});
Object.defineProperty(window, "navigator", {
  writable: true,
  value: {
    mediaDevices: {
      enumerateDevices: jest.fn(),
    },
    userAgent: '',
    language: '',
    browserLanguage: '',
    // the mock replaces jsdom's navigator, which reports online: code that reads it must not see an offline browser
    onLine: true,
  },
});

class Worker {
  constructor(stringUrl) {
    this.url = stringUrl;
    this.onmessage = () => {};
  }

  postMessage(msg) {
    this.onmessage(msg);
  }
}

window.Worker = Worker;

global.URL = URL;