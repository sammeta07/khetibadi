import type { ChartData, ChartOptions, ChartType, Plugin } from 'chart.js';

export interface AnalyticsChartModel {
  type: ChartType;
  data: ChartData;
  options: ChartOptions;
  plugins?: Plugin[];
}
