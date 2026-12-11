// Stable data keys are independent of display labels and route segments.
export const assetTypes = {
  schematic: { label: "Schematics", segment: "schematics" },
  model_entity: { label: "Models & Entities", segment: "models-entities" },
} as const;

export type AssetType = keyof typeof assetTypes;
