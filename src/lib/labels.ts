import { siteById } from '../domain/org';
import type { Change } from '../domain/types';

/** `All sites`, `All clinics`, `Boone` or `3 sites`. */
export function sitesLabel(c: Pick<Change, 'sites'>): string {
  const clinics = c.sites.filter((s) => s !== 'REM');
  if (c.sites.length === 10) return 'All sites';
  if (clinics.length === 9 && c.sites.length === 9) return 'All clinics';
  if (c.sites.length === 1) return siteById(c.sites[0]!).name;
  return `${c.sites.length} sites`;
}
