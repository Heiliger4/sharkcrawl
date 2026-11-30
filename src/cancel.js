// Runs go one at a time, so one switch is enough: Stop cancels the request to Crawl4AI
// or Ollama that is in flight, instead of waiting minutes for it to finish.
let controller = new AbortController();

export function freshRun() {
  controller = new AbortController();
}

export function cancelRun() {
  controller.abort(new Error("Stopped"));
}

// A request signal that ends at the timeout or when the run is stopped.
export function requestSignal(timeoutMs) {
  return AbortSignal.any([AbortSignal.timeout(timeoutMs), controller.signal]);
}

export const cancelled = () => controller.signal.aborted;
