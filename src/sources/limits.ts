export function windowLabel(mins: number): string {
  if (mins === 300) return 'Session (5hr)';
  if (mins === 10080) return 'Weekly (7 day)';
  return mins % 1440 ? `${mins / 60}h window` : `${mins / 1440} day window`;
}
