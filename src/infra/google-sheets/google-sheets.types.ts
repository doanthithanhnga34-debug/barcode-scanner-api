export type SheetCell = string | number | boolean | null;

export type SheetRow = SheetCell[];

export type SheetValues = SheetRow[];

export type ValueRenderOption =
  'FORMATTED_VALUE' | 'UNFORMATTED_VALUE' | 'FORMULA';

export type ValueInputOption = 'RAW' | 'USER_ENTERED';

export interface GetValuesOptions {
  spreadsheetId: string;
  range: string;
  valueRenderOption?: ValueRenderOption;
}

export interface BatchGetValuesOptions {
  spreadsheetId: string;
  ranges: string[];
  valueRenderOption?: ValueRenderOption;
}

export interface SheetRangeResult {
  range: string;
  values: SheetValues;
}
export interface SheetWriteRange {
  range: string;
  values: SheetValues;
}

export interface BatchUpdateValuesOptions {
  spreadsheetId: string;
  data: SheetWriteRange[];
  valueInputOption?: ValueInputOption;
  dryRun?: boolean;
}

export interface BatchUpdateResult {
  dryRun: boolean;
  totalRanges: number;
  totalUpdatedCells: number;
  durationMs: number;
}
