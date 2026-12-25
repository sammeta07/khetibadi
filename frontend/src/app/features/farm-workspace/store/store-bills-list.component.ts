import { CommonModule } from '@angular/common';
import { Component, input, output } from '@angular/core';
import type {
  GodownPurchaseCategoryGroup,
  GodownPurchaseGroup,
} from '../godown/godown.models';
import type { GodownCategory, GodownPurchase } from '../godown/godown.service';

@Component({
  selector: 'app-store-bills-list',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './store-bills-list.component.html',
  styleUrl: './store-bills.component.scss',
})
export class StoreBillsListComponent {
  readonly grouping = input.required<'supplier' | 'category'>();
  readonly supplierGroups = input.required<readonly GodownPurchaseGroup[]>();
  readonly categoryGroups = input.required<readonly GodownPurchaseCategoryGroup[]>();
  readonly collapsedSuppliers = input.required<ReadonlySet<string>>();
  readonly collapsedCategories = input.required<ReadonlySet<GodownCategory>>();
  readonly purchaseFormOpen = input.required<boolean>();
  readonly saving = input.required<boolean>();
  readonly itemLabel = input.required<(item: GodownPurchase['items'][number]) => string>();
  readonly categoryLabel = input.required<(category: string) => string>();
  readonly supplierToggle = output<string>();
  readonly categoryToggle = output<GodownCategory>();
  readonly markPaid = output<GodownPurchase>();

  isSupplierCollapsed(key: string): boolean {
    return this.collapsedSuppliers().has(key);
  }

  isCategoryCollapsed(category: GodownCategory): boolean {
    return this.collapsedCategories().has(category);
  }

  supplierPanelId(key: string): string {
    return `godown-supplier-${encodeURIComponent(key)}`;
  }

  categoryPanelId(category: GodownCategory): string {
    return `godown-purchase-category-${category.toLowerCase()}`;
  }
}
