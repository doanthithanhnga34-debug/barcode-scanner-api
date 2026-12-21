import { env } from './app.config.js';

export const googleSheetsConfig = {
  spreadsheets: {
    database: env.GOOGLE_DB_SPREADSHEET_ID,
    output: env.GOOGLE_OUTPUT_SPREADSHEET_ID,
    test: env.GOOGLE_TEST_SPREADSHEET_ID,
  },
} as const;
