export interface OutputIndexEntry {
  readonly rowNumber: number;
  readonly shelfLifeDays: number | null;
}

export interface OutputSheetIndex {
  readonly entries: ReadonlyMap<string, OutputIndexEntry>;
  readonly duplicateBarcodes: ReadonlySet<string>;
  readonly totalRows: number;
}
