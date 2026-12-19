import { HttpException, HttpStatus } from '@nestjs/common';

import type { ErrorCode } from '../constants/error-code.constant.js';

export class BusinessException extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    statusCode: HttpStatus = HttpStatus.BAD_REQUEST,
  ) {
    super(
      {
        code,
        message,
      },
      statusCode,
    );
  }
}
