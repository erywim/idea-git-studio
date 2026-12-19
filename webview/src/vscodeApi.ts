interface VsCodeWebviewApi<TState = unknown> {
  postMessage(message: unknown): void;
  getState(): TState | undefined;
  setState(state: TState): void;
}

declare function acquireVsCodeApi<TState = unknown>(): VsCodeWebviewApi<TState>;

let cachedApi: VsCodeWebviewApi | undefined;

export function getVsCodeApi(): VsCodeWebviewApi {
  if (!cachedApi) {
    if (typeof acquireVsCodeApi === 'function') {
      cachedApi = acquireVsCodeApi();
    } else {
      // Browser standalone preview fallback for QA rendering
      cachedApi = {
        postMessage(msg: unknown) {
          window.dispatchEvent(new CustomEvent('idea-git-mock-out', { detail: msg }));
        },
        getState() {
          return undefined;
        },
        setState() {},
      };
    }
  }
  return cachedApi;
}
