interface Land {
  features: { geometry: { type: string; coordinates: unknown } }[];
}

export function landPath(land: Land): string;
