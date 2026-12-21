import type { FactoryProvider } from '@nestjs/common';

import { google, type sheets_v4 } from 'googleapis';

import {
  GOOGLE_SHEETS_CLIENT,
  GOOGLE_SHEETS_SCOPES,
} from './google-sheets.constants.js';

export const googleSheetsProvider: FactoryProvider<sheets_v4.Sheets> = {
  provide: GOOGLE_SHEETS_CLIENT,

  useFactory: (): sheets_v4.Sheets => {
    const auth = new google.auth.GoogleAuth({
      scopes: [...GOOGLE_SHEETS_SCOPES],
    });

    return google.sheets({
      version: 'v4',
      auth,
    });
  },
};
