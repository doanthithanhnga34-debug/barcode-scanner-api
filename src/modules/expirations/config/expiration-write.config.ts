import { googleSheetsConfig } from '../../../config/index.js';
export const EXPIRATION_WRITE_OPTIONS = Symbol('EXPIRATION_WRITE_OPTIONS');
export interface ExpirationWriteOptions {
  readonly spreadsheets: typeof googleSheetsConfig.spreadsheets;
  readonly dryRun: boolean;
}
export const expirationWriteOptions: ExpirationWriteOptions = {
  spreadsheets: googleSheetsConfig.spreadsheets,
  dryRun: true,
};
