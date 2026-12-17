import { DOCUMENT } from '@angular/common';
import {
  Directive,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
  Renderer2,
  inject,
} from '@angular/core';

export interface PullToRefreshEvent {
  complete: () => void;
}

@Directive({
  selector: '[appPullToRefresh]',
  standalone: true,
})
export class PullToRefreshDirective implements OnInit, OnDestroy {
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private readonly renderer = inject(Renderer2);
  private readonly zone = inject(NgZone);
  private readonly document = inject(DOCUMENT);

  @Input() pullToRefreshDisabled = false;
  @Output() refresh = new EventEmitter<PullToRefreshEvent>();

  private indicator?: HTMLElement;
  private indicatorLabel?: HTMLElement;
  private scrollContainer: HTMLElement | null = null;
  private startX = 0;
  private startY: number | null = null;
  private pullDistance = 0;
  private refreshing = false;
  private destroyed = false;

  private readonly onTouchStart = (event: TouchEvent): void => {
    if (this.pullToRefreshDisabled || this.refreshing || this.isModalOpen() || event.touches.length !== 1) {
      return;
    }

    const touch = event.touches[0];
    const scrollContainer = this.findScrollContainer(event.target);
    if (scrollContainer.scrollTop !== 0) {
      return;
    }

    this.scrollContainer = scrollContainer;
    this.startX = touch.clientX;
    this.startY = touch.clientY;
    this.pullDistance = 0;
  };

  private readonly onTouchMove = (event: TouchEvent): void => {
    if (this.startY === null || !this.scrollContainer) {
      return;
    }
    if (this.pullToRefreshDisabled || this.isModalOpen() || this.scrollContainer.scrollTop !== 0) {
      this.resetPull();
      return;
    }

    const touch = event.touches[0];
    if (!touch) {
      return;
    }

    const deltaX = touch.clientX - this.startX;
    const deltaY = touch.clientY - this.startY;
    if (Math.abs(deltaX) > Math.abs(deltaY)) {
      this.resetPull();
      return;
    }
    if (deltaY <= 0) {
      this.pullDistance = 0;
      this.renderIndicator();
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }
    this.pullDistance = deltaY;
    this.renderIndicator();
  };

  private readonly onTouchEnd = (): void => {
    if (this.startY === null) {
      return;
    }

    if (
      this.pullDistance >= 65 &&
      this.scrollContainer?.scrollTop === 0 &&
      !this.pullToRefreshDisabled &&
      !this.isModalOpen()
    ) {
      this.beginRefresh();
      return;
    }
    this.resetPull();
  };

  private readonly onTouchCancel = (): void => {
    if (!this.refreshing) {
      this.resetPull();
    }
  };

  ngOnInit(): void {
    const host = this.elementRef.nativeElement;
    this.renderer.addClass(host, 'ptr-scroll-host');
    if (this.document.defaultView?.getComputedStyle(host).position === 'static') {
      this.renderer.addClass(host, 'ptr-positioning-context');
    }

    const indicator = this.renderer.createElement('div') as HTMLElement;
    const spinner = this.renderer.createElement('span') as HTMLElement;
    const label = this.renderer.createElement('span') as HTMLElement;
    this.renderer.addClass(indicator, 'ptr-indicator');
    this.renderer.addClass(spinner, 'ptr-spinner');
    this.renderer.addClass(label, 'ptr-indicator-label');
    this.renderer.setAttribute(indicator, 'aria-hidden', 'true');
    this.renderer.setProperty(label, 'textContent', 'Pull to refresh');
    this.renderer.appendChild(indicator, spinner);
    this.renderer.appendChild(indicator, label);
    this.renderer.appendChild(host, indicator);
    this.indicator = indicator;
    this.indicatorLabel = label;

    this.zone.runOutsideAngular(() => {
      host.addEventListener('touchstart', this.onTouchStart, { passive: true });
      host.addEventListener('touchmove', this.onTouchMove, { passive: false });
      host.addEventListener('touchend', this.onTouchEnd, { passive: true });
      host.addEventListener('touchcancel', this.onTouchCancel, { passive: true });
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    const host = this.elementRef.nativeElement;
    host.removeEventListener('touchstart', this.onTouchStart);
    host.removeEventListener('touchmove', this.onTouchMove);
    host.removeEventListener('touchend', this.onTouchEnd);
    host.removeEventListener('touchcancel', this.onTouchCancel);
    if (this.indicator) {
      this.renderer.removeChild(host, this.indicator);
    }
    this.renderer.removeClass(host, 'ptr-scroll-host');
    this.renderer.removeClass(host, 'ptr-positioning-context');
  }

  private findScrollContainer(target: EventTarget | null): HTMLElement {
    const host = this.elementRef.nativeElement;
    let node = target instanceof Element ? target : host;
    while (node) {
      if (node instanceof HTMLElement && this.isScrollable(node)) {
        return node;
      }
      if (node === host) {
        break;
      }
      node = node.parentElement ?? host;
    }

    const descendants = host.querySelectorAll('*');
    for (const descendant of descendants) {
      if (descendant instanceof HTMLElement && this.isScrollable(descendant)) {
        return descendant;
      }
    }
    return host;
  }

  private isScrollable(element: HTMLElement): boolean {
    const view = this.document.defaultView;
    if (!view) {
      return false;
    }
    const overflowY = view.getComputedStyle(element).overflowY;
    return (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      element.scrollHeight > element.clientHeight
    );
  }

  private isModalOpen(): boolean {
    const view = this.document.defaultView;
    if (!view) {
      return false;
    }
    return Array.from(
      this.document.querySelectorAll('[aria-modal="true"], [role="dialog"], dialog[open]'),
    ).some((element) => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const dialog = element;
      const style = view.getComputedStyle(dialog);
      return style.display !== 'none' && style.visibility !== 'hidden' && dialog.getClientRects().length > 0;
    });
  }

  private beginRefresh(): void {
    const indicator = this.indicator;
    const label = this.indicatorLabel;
    if (!indicator || !label) {
      return;
    }
    this.refreshing = true;
    this.startY = null;
    this.pullDistance = 65;
    this.renderer.addClass(indicator, 'is-refreshing');
    this.renderer.setProperty(label, 'textContent', 'Refreshing…');
    this.renderIndicator();

    const complete = (): void => {
      if (this.destroyed) {
        return;
      }
      this.refreshing = false;
      this.renderer.removeClass(indicator, 'is-refreshing');
      this.renderer.setProperty(label, 'textContent', 'Pull to refresh');
      this.resetPull();
    };
    this.zone.run(() => this.refresh.emit({ complete }));
  }

  private resetPull(): void {
    this.startY = null;
    this.pullDistance = 0;
    this.scrollContainer = null;
    this.renderIndicator();
  }

  private renderIndicator(): void {
    if (!this.indicator || !this.indicatorLabel) {
      return;
    }
    const distance = this.refreshing ? 65 : this.pullDistance;
    const offset = this.refreshing ? 4 : Math.min(distance * 0.65 - 42, 8);
    const opacity = this.refreshing ? 1 : Math.min(distance / 24, 1);
    this.renderer.setStyle(this.indicator, 'transform', `translate3d(-50%, ${offset}px, 0)`);
    this.renderer.setStyle(this.indicator, 'opacity', String(opacity));
    if (distance >= 65 && !this.refreshing) {
      this.renderer.setProperty(this.indicatorLabel, 'textContent', 'Release to refresh');
    } else if (!this.refreshing) {
      this.renderer.setProperty(this.indicatorLabel, 'textContent', 'Pull to refresh');
    }
  }
}
