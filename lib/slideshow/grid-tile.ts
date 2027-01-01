/** The tile of a rows × cols grid under a pointer. Outside the grid it is the nearest edge tile, so a drag that runs over the edge keeps its selection. */
export function gridTileAt(
  point: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number },
  rows: number,
  cols: number
): { r: number; c: number } {
  const index = (offset: number, size: number, count: number) =>
    size > 0 ? Math.max(0, Math.min(count - 1, Math.floor((offset / size) * count))) : 0;
  return { r: index(point.y - box.top, box.height, rows), c: index(point.x - box.left, box.width, cols) };
}
