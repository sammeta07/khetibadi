ALTER TABLE chunk_plantations
  DROP CONSTRAINT IF EXISTS chunk_plantations_plant_category_check;

ALTER TABLE chunk_plantations
  ADD CONSTRAINT chunk_plantations_plant_category_check
    CHECK (plant_category IN ('TREE', 'PLANT', 'CROP', 'HERB'));

ALTER TABLE chunk_plantations
  DROP CONSTRAINT IF EXISTS chunk_plantations_expected_yield_type_check;

ALTER TABLE chunk_plantations
  ADD CONSTRAINT chunk_plantations_expected_yield_type_check
    CHECK (expected_yield_type IN ('FRUIT', 'GRAIN', 'FLOWER', 'VEGETABLE', 'TIMBER', 'OTHER'));
