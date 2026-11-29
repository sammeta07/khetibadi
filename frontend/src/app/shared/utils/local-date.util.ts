export function formatLocalDate(date: Date): string {
  const localDate = new Date(date);
  localDate.setMinutes(localDate.getMinutes() - localDate.getTimezoneOffset());
  return localDate.toISOString().slice(0, 10);
}

export function getTodayDate(): string {
  return formatLocalDate(new Date());
}

export function getMonthStartDate(): string {
  const date = new Date();
  date.setDate(1);
  return formatLocalDate(date);
}
