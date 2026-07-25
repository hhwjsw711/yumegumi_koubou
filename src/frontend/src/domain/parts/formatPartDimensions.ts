type Dimensions = {
  width: number;
  height: number;
  depth: number;
};

export function formatPartDimensions(dimensions: Dimensions): string {
  const { width, height, depth } = dimensions;
  return `W${width} × H${height} × D${depth} mm`;
}
