import { Component, effect, ElementRef, inject, OnDestroy, viewChild, input } from '@angular/core';
import type { Chart, ChartData, ChartOptions, ChartType, Plugin } from 'chart.js';
import { AnalyticsChartService } from './analytics-chart.service';
import type { AnalyticsChartModel } from './analytics-chart.models';

const INR_CURRENCY_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const BAR_VALUE_LABELS_PLUGIN: Plugin = {
  id: 'barValueLabels',
  afterDatasetsDraw(chart) {
    const context = chart.ctx;
    context.save();
    context.fillStyle = '#34493B';
    context.font = '600 10px sans-serif';
    context.textBaseline = 'middle';

    chart.data.datasets.forEach((dataset, datasetIndex) => {
      const meta = chart.getDatasetMeta(datasetIndex);
      const values = dataset.data.map((value) => Number(value) || 0);
      const total = values.reduce((sum, value) => sum + value, 0);
      meta.data.forEach((element, index) => {
        const value = values[index];
        const amount = INR_CURRENCY_FORMATTER.format(value);
        const percentage = chart.data.datasets.length === 1 && total > 0
          ? ` · ${Math.round((value / total) * 100)}%`
          : '';
        const label = `${amount}${percentage}`;
        const { x, y } = element.tooltipPosition(true);
        if (x === null || y === null) {
          return;
        }

        if (chart.options.indexAxis === 'y') {
          context.textAlign = 'left';
          context.fillText(label, x + 7, y);
        } else {
          context.textAlign = 'center';
          context.fillText(label, x, y - 10);
        }
      });
    });

    context.restore();
  },
};

@Component({
  selector: 'app-analytics-chart',
  standalone: true,
  templateUrl: './analytics-chart.component.html',
  styleUrl: './analytics-chart.component.scss',
})
export class AnalyticsChartComponent implements OnDestroy {
  readonly type = input.required<ChartType>();
  readonly data = input.required<ChartData>();
  readonly options = input<ChartOptions>({});
  readonly height = input(195);
  readonly showValueLabels = input(false);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private chart: Chart<ChartType> | null = null;
  private chartType: ChartType | null = null;
  private readonly chartService = inject(AnalyticsChartService);

  constructor() {
    effect(() => {
      const canvas = this.canvasRef()?.nativeElement;
      const model: AnalyticsChartModel = {
        type: this.type(),
        data: this.data(),
        options: this.options(),
        plugins: this.showValueLabels() ? [BAR_VALUE_LABELS_PLUGIN] : [],
      };
      if (canvas) {
        this.syncChart(canvas, model);
      }
    });
  }

  ngOnDestroy(): void {
    this.chartService.destroyChart(this.chart);
    this.chart = null;
    this.chartType = null;
  }

  private syncChart(canvas: HTMLCanvasElement, model: AnalyticsChartModel): void {
    if (!this.chart || this.chart.canvas !== canvas || this.chartType !== model.type) {
      this.chartService.destroyChart(this.chart);
      this.chart = this.chartService.createChart(canvas, model);
      this.chartType = model.type;
      return;
    }

    this.chartService.updateChart(this.chart, model);
  }
}