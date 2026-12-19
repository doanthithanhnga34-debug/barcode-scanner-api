import type { ErrorCode } from '../constants/error-code.constant.js';

export interface ParsedException {
  statusCode: number;
  code: ErrorCode;
  message: string;
  errors?: string[];
}

export interface ApiErrorResponse extends ParsedException {
  success: false;
  path: string;
  timestamp: string;
}
