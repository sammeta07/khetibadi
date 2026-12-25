import { Component } from '@angular/core';
import { GodownComponent } from '../godown/godown.component';
import type { GodownTab } from '../godown/godown.models';

abstract class StoreSubtabPage {
  abstract readonly initialTab: GodownTab;
}

@Component({
  selector: 'app-store-buyers',
  standalone: true,
  imports: [GodownComponent],
  templateUrl: './store-subtab-page.component.html',
  styleUrl: './store-subtab-page.component.scss',
})
export class StoreBuyersComponent extends StoreSubtabPage {
  readonly initialTab: GodownTab = 'buyers';
}

@Component({
  selector: 'app-store-suppliers',
  standalone: true,
  imports: [GodownComponent],
  templateUrl: './store-subtab-page.component.html',
  styleUrl: './store-subtab-page.component.scss',
})
export class StoreSuppliersComponent extends StoreSubtabPage {
  readonly initialTab: GodownTab = 'suppliers';
}

@Component({
  selector: 'app-store-godown',
  standalone: true,
  imports: [GodownComponent],
  templateUrl: './store-subtab-page.component.html',
  styleUrl: './store-subtab-page.component.scss',
})
export class StoreGodownComponent extends StoreSubtabPage {
  readonly initialTab: GodownTab = 'stock';
}

@Component({
  selector: 'app-store-bills',
  standalone: true,
  imports: [GodownComponent],
  templateUrl: './store-subtab-page.component.html',
  styleUrl: './store-subtab-page.component.scss',
})
export class StoreBillsComponent extends StoreSubtabPage {
  readonly initialTab: GodownTab = 'purchases';
}
