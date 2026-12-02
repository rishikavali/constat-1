/** Opt-in diagnostics for staging QA. Record only durations and call counts. */
export class RequestTimings {
  readonly start = performance.now();
  private readonly phases = new Map<string, { duration: number; calls: number }>();

  elapsed(name: string, start: number) {
    const phase = this.phases.get(name) ?? { duration: 0, calls: 0 };
    phase.duration += performance.now() - start;
    phase.calls++;
    this.phases.set(name, phase);
  }

  fetch: typeof fetch = async (input, init) => {
    const pathname = new URL(input instanceof Request ? input.url : input).pathname;
    const phase = pathname.startsWith("/auth/") ? "auth-http" : pathname.startsWith("/rest/") ? "data-http" : "storage-http";
    const start = performance.now();
    try {
      return await fetch(input, init);
    } finally {
      this.elapsed(phase, start);
    }
  };

  header() {
    this.elapsed("edge", this.start);
    return [...this.phases].map(([phase, { duration, calls }]) =>
      `${phase};dur=${duration.toFixed(1)};desc="${calls}"`).join(", ");
  }
}
