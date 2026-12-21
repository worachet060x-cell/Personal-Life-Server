// กราฟข้อมูลชุดเดียว + เส้นเป้าหมาย (เส้นประสีเทา) แกนเดียว
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const charts = new Map();

function draw(canvas, config) {
  charts.get(canvas)?.destroy();
  charts.set(canvas, new window.Chart(canvas, config));
}

function options({ unit, beginAtZero, x, title }) {
  const grid = { color: css('--border') };
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    layout: { padding: { top: 6, right: 8 } },
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        filter: (item) => item.datasetIndex === 0,
        callbacks: {
          ...(title && { title }),
          label: (item) => `${item.parsed.y.toLocaleString('th-TH')} ${unit}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ...x, ticks: { color: css('--muted'), maxRotation: 0, autoSkipPadding: 12, ...x?.ticks } },
      y: { beginAtZero, grace: '8%', grid, border: { display: false }, ticks: { color: css('--muted') } },
    },
  };
}

// ป้ายชื่อบนเส้นเป้าหมาย
const targetLabel = (text) => ({
  id: 'targetLabel',
  afterDatasetsDraw(chart) {
    const meta = chart.getDatasetMeta(1);
    // วางป้ายตรงระดับเป้าหมายของวันล่าสุดที่มีค่า
    const values = chart.data.datasets[1]?.data ?? [];
    let index = values.length - 1;
    while (index > 0 && values[index] === null) index -= 1;
    const point = meta?.data?.[index];
    if (!point) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'right';
    const y = Math.max(point.y - 7, chartArea.top + 11);
    const width = ctx.measureText(text).width;
    // พื้นหลังทึบให้อ่านได้แม้ทับแท่งกราฟ
    ctx.fillStyle = css('--surface');
    ctx.fillRect(chartArea.right - width - 4, y - 12, width + 6, 16);
    ctx.fillStyle = css('--text');
    ctx.fillText(text, chartArea.right, y);
    ctx.restore();
  },
});

const targetLine = (data) => ({
  type: 'line', data, order: -1, borderColor: css('--text'), borderWidth: 1.5, borderDash: [6, 5], pointRadius: 0, pointHoverRadius: 0,
});

/** target: ตัวเลขเดียว หรือ array ตามแต่ละแท่ง (เป้าหมายเปลี่ยนตามวันได้) */
export function barChart(canvas, { labels, values, target, unit }) {
  const targets = Array.isArray(target) ? target : labels.map(() => target ?? null);
  const latest = targets.findLast((value) => value !== null && value !== undefined);
  draw(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { data: values, backgroundColor: css('--accent'), borderRadius: 4, maxBarThickness: 24 },
        ...(latest ? [targetLine(targets)] : []),
      ],
    },
    options: options({ unit, beginAtZero: true }),
    plugins: latest ? [targetLabel(`เป้า ${latest.toLocaleString('th-TH')} ${unit}`)] : [],
  });
}

/** points: [{ x: จำนวนวันนับจาก 1970, y }] ระยะห่างบนแกนตรงกับเวลาจริง */
export function lineChart(canvas, { points, target, unit, formatDay }) {
  const first = points[0]?.x;
  const last = points.at(-1)?.x;
  const pad = first === last ? 1 : 0;
  const range = { min: first - pad, max: last + pad };
  draw(canvas, {
    type: 'line',
    data: {
      datasets: [
        {
          data: points, borderColor: css('--accent'), backgroundColor: css('--accent'), borderWidth: 2,
          pointRadius: points.length > 45 ? 0 : 4, pointHoverRadius: 6, clip: false,
        },
        ...(target ? [targetLine([{ x: range.min, y: target }, { x: range.max, y: target }])] : []),
      ],
    },
    options: options({
      unit,
      beginAtZero: false,
      title: (items) => (items.length ? formatDay(items[0].parsed.x) : ''),
      x: { type: 'linear', ...range, ticks: { precision: 0, maxTicksLimit: 6, callback: (value) => formatDay(value) } },
    }),
    plugins: target ? [targetLabel(`เป้า ${target.toLocaleString('th-TH')} ${unit}`)] : [],
  });
}

/** แท่งคู่หลายชุด (เช่น รายรับ vs รายจ่าย) มีคำอธิบายสี และ tooltip แสดงครบทุกชุดของวันนั้น
 *  series: [{ label, values, color }] โดย color เป็นชื่อตัวแปร CSS เช่น '--accent' */
export function groupedBarChart(canvas, { labels, series, unit }) {
  const base = options({ unit, beginAtZero: true });
  draw(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: series.map((item) => ({
        label: item.label, data: item.values, backgroundColor: css(item.color), borderRadius: 4, maxBarThickness: 16,
      })),
    },
    options: {
      ...base,
      plugins: {
        legend: { display: true, labels: { color: css('--text'), boxWidth: 12, boxHeight: 12 } },
        tooltip: {
          callbacks: { label: (item) => `${item.dataset.label} ${item.parsed.y.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${unit}` },
        },
      },
    },
  });
}
