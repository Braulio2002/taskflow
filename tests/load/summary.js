// El resumen que se imprime al final de cada corrida de k6, en lugar del largo que trae por defecto.
export const summaryTrendStats = ['count', 'p(50)', 'p(95)', 'p(99)', 'max'];

function trendLine(label, metric) {
  if (!metric || !metric.values.count) return `${label.padEnd(32)} no samples`;
  const { values } = metric;
  const cells = summaryTrendStats.slice(1).map((stat) => `${stat} ${values[stat].toFixed(0).padStart(5)} ms`);
  return `${label.padEnd(32)} n ${String(values.count).padStart(5)}   ${cells.join('   ')}`;
}

function failedThresholds(metrics) {
  return Object.entries(metrics).flatMap(([name, metric]) =>
    Object.entries(metric.thresholds || {})
      .filter(([, result]) => !result.ok)
      .map(([expression]) => `FAILED  ${name}: ${expression}`),
  );
}

// textSummary(data, rows): rows es una lista de [texto, nombre de la métrica]
export function textSummary(data, rows) {
  const { metrics } = data;
  const lines = rows.map(([label, name]) => trendLine(label, metrics[name]));
  const requests = metrics.http_reqs.values;
  const errors = (metrics.http_req_failed.values.rate * 100).toFixed(3);
  lines.push(`requests ${requests.count} (${requests.rate.toFixed(1)}/s), errors ${errors} %`);
  const failures = failedThresholds(metrics);
  lines.push(...(failures.length > 0 ? failures : ['all thresholds passed']));
  return `\n${lines.join('\n')}\n`;
}
