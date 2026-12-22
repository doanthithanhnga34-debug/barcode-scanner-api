import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  StandardSchemaValidationPipe,
  UsePipes,
} from '@nestjs/common';
import {
  branchIdSchema,
  previewBodySchema,
  saveBodySchema,
  type PreviewBody,
  type SaveBody,
} from './dto/expiration-http.dto.js';
import { ExpirationsService } from './expirations.service.js';
import type { ExpirationWriteAcknowledgement } from './interfaces/expiration-batching.interface.js';
import type { ExpirationPreviewResult } from './interfaces/expiration-service.interface.js';

@Controller('branches/:branchId/expirations')
@UsePipes(
  new StandardSchemaValidationPipe({
    exceptionFactory: (issues) =>
      new BadRequestException(
        issues.map((issue) => {
          switch (issue.path?.[0]) {
            case 'barcode':
              return 'barcode must be a non-empty string';
            case 'expiryDate':
              return 'expiryDate must be a valid date in YYYY-MM-DD format';
            case 'stockQuantity':
              return 'stockQuantity must be a non-negative integer';
            default:
              return issue.message === 'Invalid branch ID'
                ? 'branchId must contain six digits'
                : 'Expected a JSON object with only allowed fields';
          }
        }),
      ),
  }),
)
export class ExpirationsController {
  constructor(
    @Inject(ExpirationsService)
    private readonly service: Pick<ExpirationsService, 'preview' | 'save'>,
  ) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  preview(
    @Param('branchId', { schema: branchIdSchema }) branchId: string,
    @Body({ schema: previewBodySchema }) body: PreviewBody,
  ): Promise<ExpirationPreviewResult> {
    return this.service.preview({
      branchId,
      barcode: body.barcode,
      expiryDate: body.expiryDate,
    });
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  save(
    @Param('branchId', { schema: branchIdSchema }) branchId: string,
    @Body({ schema: saveBodySchema }) body: SaveBody,
  ): Promise<ExpirationWriteAcknowledgement> {
    const { barcode, expiryDate, stockQuantity } = body;
    return this.service.save({
      branchId,
      barcode,
      expiryDate,
      ...(stockQuantity === undefined ? {} : { stockQuantity }),
    });
  }
}
