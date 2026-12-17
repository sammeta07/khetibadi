import type { ChartData, ChartOptions, ChartType } from 'chart.js';

export interface AnalyticsChartModel {
  type: ChartType;
  data: ChartData;
  options: ChartOptions;
}
