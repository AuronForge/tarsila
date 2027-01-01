export interface LatencySummary {
  count: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export class MetricsRegistry {
  private readonly startedAt = Date.now();
  private counters = new Map<string, number>();
  private gauges = new Map<string, number>();
  private latencies = new Map<string, number[]>();

  inc(name: string, value = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + value);
  }

  setGauge(name: string, value: number): void {
    this.gauges.set(name, value);
  }

  observeDuration(name: string, durationMs: number): void {
    const arr = this.latencies.get(name) ?? [];
    arr.push(durationMs);
    if (arr.length > 500) arr.shift();
    this.latencies.set(name, arr);
  }

  private summarizeLatency(samples: number[]): LatencySummary {
    if (samples.length === 0) return { count: 0, avgMs: 0, p95Ms: 0, maxMs: 0 };
    const sorted = [...samples].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return {
      count: sorted.length,
      avgMs: Number((sum / sorted.length).toFixed(2)),
      p95Ms: Number(sorted[p95Idx].toFixed(2)),
      maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
    };
  }

  toJson(): Record<string, unknown> {
    const latencySummary: Record<string, LatencySummary> = {};
    for (const [k, v] of this.latencies) {
      latencySummary[k] = this.summarizeLatency(v);
    }
    return {
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
      latencies: latencySummary,
    };
  }

  toPrometheus(): string {
    const lines: string[] = [];
    lines.push("# HELP tarsila_uptime_seconds Process uptime in seconds");
    lines.push("# TYPE tarsila_uptime_seconds gauge");
    lines.push(`tarsila_uptime_seconds ${Math.floor((Date.now() - this.startedAt) / 1000)}`);

    for (const [name, value] of this.counters) {
      lines.push(`# TYPE ${name} counter`);
      lines.push(`${name} ${value}`);
    }
    for (const [name, value] of this.gauges) {
      lines.push(`# TYPE ${name} gauge`);
      lines.push(`${name} ${value}`);
    }
    for (const [name, samples] of this.latencies) {
      const s = this.summarizeLatency(samples);
      lines.push(`# TYPE ${name}_avg gauge`);
      lines.push(`${name}_avg ${s.avgMs}`);
      lines.push(`# TYPE ${name}_p95 gauge`);
      lines.push(`${name}_p95 ${s.p95Ms}`);
    }
    return lines.join("\n") + "\n";
  }
}

export const globalMetrics = new MetricsRegistry();
