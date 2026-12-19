import { Injectable } from '@angular/core';
import { Chart, registerables } from 'chart.js';
import type { ChartConfiguration, ChartOptions, ChartType } from 'chart.js';
import type { AnalyticsChartModel } from './analytics-chart.models';

Chart.register(...registerables);

@Injectable({ providedIn: 'root' })
export class AnalyticsChartService {
  createChart(canvas: HTMLCanvasElement, model: AnalyticsChartModel): Chart<ChartType> {
    return new Chart<ChartType>(canvas, this.configuration(model));
  }

  updateChart(chart: Chart<ChartType>, model: AnalyticsChartModel): void {
    chart.data = model.data;
    chart.options = this.chartOptions(model.options);
    (chart.config as ChartConfiguration<ChartType>).plugins = model.plugins ?? [];
    chart.update('none');
  }

  destroyChart(chart: Chart<ChartType> | null): void {
    if (!chart) {
      return;
    }
    try {
      chart.destroy();
    } catch (error) {
      console.warn('Could not destroy analytics chart instance.', error);
    }
  }

  private configuration(model: AnalyticsChartModel): ChartConfiguration<ChartType> {
    return {
      type: model.type,
      data: model.data,
      options: this.chartOptions(model.options),
      plugins: model.plugins ?? [],
    };
  }

  private chartOptions(options: ChartOptions): ChartOptions {
    return {
      ...options,
      responsive: true,
      maintainAspectRatio: false,
      devicePixelRatio: typeof window === 'undefined' ? 1 : Math.max(1, window.devicePixelRatio || 1),
    };
  }
}