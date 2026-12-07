export function normalizeFarmId(value: string | null | undefined): string | null {
  const farmId = value?.trim() ?? '';
  if (!/^[1-9]\d*$/.test(farmId) || !Number.isSafeInteger(Number(farmId))) {
    return null;
  }
  return farmId;
}
