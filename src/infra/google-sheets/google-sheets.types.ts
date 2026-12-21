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
