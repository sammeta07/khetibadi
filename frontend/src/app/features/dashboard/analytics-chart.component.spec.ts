import { TestBed } from '@angular/core/testing';
import type { ChartData, ChartOptions } from 'chart.js';
import { AnalyticsChartService } from './analytics-chart.service';
import { AnalyticsChartComponent } from './analytics-chart.component';

describe('AnalyticsChartComponent', () => {
  it('renders the chart canvas at the requested height and delegates chart creation', () => {
    const chartService = {
      createChart: vi.fn(),
      updateChart: vi.fn(),
      destroyChart: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [AnalyticsChartComponent],
      providers: [{ provide: AnalyticsChartService, useValue: chartService }],
    });

    const fixture = TestBed.createComponent(AnalyticsChartComponent);
    const data: ChartData = { labels: ['Jan'], datasets: [{ data: [1] }] };
    const options: ChartOptions = { responsive: false };
    fixture.componentRef.setInput('type', 'bar');
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('height', 240);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('canvas')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.chart-shell').style.height).toBe('240px');
    expect(chartService.createChart).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      { type: 'bar', data, options },
    );

    fixture.destroy();
  });
});
