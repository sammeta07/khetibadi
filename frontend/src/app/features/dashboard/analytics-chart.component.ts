import { Component, effect, ElementRef, inject, OnDestroy, viewChild, input } from '@angular/core';
import type { Chart, ChartData, ChartOptions, ChartType } from 'chart.js';
import { AnalyticsChartService } from './analytics-chart.service';
import type { AnalyticsChartModel } from './analytics-chart.models';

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
