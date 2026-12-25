export type WorkspaceTab =
  | 'entry'
  | 'stock-in'
  | 'chunks'
  | 'reports'
  | 'exports'
  | 'analytics';

export type WorkspaceDropdown =
  | 'plantingMaterial'
  | 'yieldType'
  | 'yieldUnit'
  | 'chunkMaterial'
  | 'harvestOutputType'
  | 'harvestPlantation';

export type ExpectedYieldType =
  | 'FRUIT'
  | 'GRAIN'
  | 'FLOWER'
  | 'VEGETABLE'
  | 'TIMBER'
  | 'OTHER';

export interface WorkspaceDropdownPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export type HarvestGrade = 'Grade A' | 'Grade B' | 'Grade C';
