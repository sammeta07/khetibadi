export type WorkspaceTab =
  | 'entry'
  | 'stock-in'
  | 'chunks'
  | 'reports'
  | 'exports'
  | 'workers'
  | 'analytics';

export type WorkspaceDropdown =
  | 'plantingMaterial'
  | 'yieldType'
  | 'yieldUnit'
  | 'chunkMaterial'
  | 'harvestChunk'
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
