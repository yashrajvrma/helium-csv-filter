/**
 * Sales channel of a sheet, read from its tab name.
 *
 * Sheet names are "<spreadsheet> - <tab>", and the tab says the channel:
 * "PUNE SM Enterprises INSTALLATIONS - Amazon", "... - Repair Calls",
 * "... - D2C Leads". Spreadsheet titles can carry hyphens of their own
 * ("JAIPUR INSTALLATIONS Customer Care - ANUP JI - Flipkart Calls"), so the
 * tab is whatever follows the last " - ".
 *
 * Tabs that name no channel (Breakdown calls, Complaints, Sheet1...) have no
 * source, so they only show while no source is picked.
 */

export const SOURCES = ["D2C", "Amazon", "Flipkart", "Offline", "Repair"] as const;

export type Source = (typeof SOURCES)[number];

export function sourceOfSheet(name: string): Source | null {
  const tab = name.split(" - ").pop()!.toLowerCase();
  return SOURCES.find((source) => tab.includes(source.toLowerCase())) ?? null;
}
