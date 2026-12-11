import "@testing-library/jest-dom/vitest";

// Align jsdom Uint8Array realm with Node Buffer/Uint8Array so @cardano-sdk/@scure/blake2b instanceof checks pass
if (typeof Buffer !== "undefined") {
  const NodeUint8Array = Object.getPrototypeOf(Buffer.prototype)
    .constructor as typeof Uint8Array;
  if (globalThis.Uint8Array !== NodeUint8Array) {
    globalThis.Uint8Array = NodeUint8Array;
  }
}

// Minimal ResizeObserver polyfill for Recharts in jsdom
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (typeof window !== "undefined" && !window.ResizeObserver) {
  window.ResizeObserver = ResizeObserverMock;
}

if (typeof window !== "undefined" && !window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}
