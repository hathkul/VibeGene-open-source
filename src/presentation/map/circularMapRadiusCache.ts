export function buildViewportKey(viewportWidth: number, viewportHeight: number, mapSize: number, minLocked: boolean) {
  return `${viewportWidth}x${viewportHeight}x${mapSize}x${minLocked ? 1 : 0}`
}

export function circularLayoutKey(radiusCacheKey: string, viewportKey: string) {
  return `${radiusCacheKey}|viewport=${viewportKey}`
}
