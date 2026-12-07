import { CommonModule } from '@angular/common';
import { Component, effect, ElementRef, input, OnDestroy, viewChild } from '@angular/core';
import { Chart, ChartConfiguration, ChartData, ChartOptions, ChartType, registerables } from 'chart.js';

Chart.register(...registerables);

@Component({
  selector: 'app-analytics-chart',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="chart-shell" [style.height.px]="height()">
      <canvas #canvas aria-hidden="true"></canvas>
      <ng-content />
    </div>
  `,
  styles: [`
    :host {
      display: block;
      min-width: 0;
      width: 100%;
    }

    .chart-shell {
      position: relative;
      box-sizing: border-box;
      min-width: 0;
      width: 100%;
      max-width: 100%;
      height: 195px;
      overflow: hidden;
    }

    canvas {
      display: block;
      height: 100%;
      max-width: 100%;
      width: 100%;
    }
  `],
})
export class AnalyticsChartComponent implements OnDestroy {
  readonly type = input.required<ChartType>();
  readonly data = input.required<ChartData>();
  readonly options = input<ChartOptions>({});
  readonly height = input(195);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private chart: Chart<ChartType> | null = null;
  private chartType: ChartType | null = null;

  constructor() {
    effect(() => {
      const canvas = this.canvasRef()?.nativeElement;
      const type = this.type();
      const data = this.data();
      const options = this.options();
      if (canvas) {
        this.syncChart(canvas, type, data, options);
      }
    });
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
    this.chart = null;
    this.chartType = null;
  }

  private syncChart(
    canvas: HTMLCanvasElement,
    type: ChartType,
    data: ChartData,
    options: ChartOptions,
  ): void {
    const configuration: ChartConfiguration<ChartType> = {
      type,
      data,
      options: {
        ...options,
        responsive: true,
        maintainAspectRatio: false,
        devicePixelRatio: typeof window === 'undefined' ? 1 : Math.max(1, window.devicePixelRatio || 1),
      },
    };

    if (!this.chart || this.chart.canvas !== canvas || this.chartType !== type) {
      this.chart?.destroy();
      this.chart = new Chart<ChartType>(canvas, configuration);
      this.chartType = type;
      return;
    }

    this.chart.data = data;
    this.chart.options = configuration.options ?? {};
    this.chart.update('none');
  }
}
