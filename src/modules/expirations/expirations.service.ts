import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ERROR_CODE } from '../../common/constants/error-code.constant.js';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { BranchesService } from '../branches/branches.service.js';
import { ProductsService } from '../products/products.service.js';
import {
  EXPIRATION_WRITE_OPTIONS,
  type ExpirationWriteOptions,
} from './config/expiration-write.config.js';
import {
  parseExpirationInput,
  previewSchema,
  saveSchema,
  type PreviewExpirationInput,
  type SaveExpirationInput,
} from './dto/expiration-input.dto.js';
import { ExpirationsBatchingService } from './expirations-batching.service.js';
import type { ExpirationWriteAcknowledgement } from './interfaces/expiration-batching.interface.js';
import type { ExpirationPreviewResult } from './interfaces/expiration-service.interface.js';
import { evaluateExpirationPolicy } from './policies/expiration.policy.js';
import { getCurrentVietnamDate } from './utils/expiration-date.util.js';
import { validateStockQuantity } from './validators/stock-quantity.validator.js';

@Injectable()
export class ExpirationsService {
  constructor(
    @Inject(BranchesService)
    private readonly branches: Pick<BranchesService, 'findById'>,
    @Inject(ProductsService)
    private readonly products: Pick<ProductsService, 'findByBarcode'>,
    @Inject(ExpirationsBatchingService)
    private readonly batching: Pick<ExpirationsBatchingService, 'enqueue'>,
    @Inject(EXPIRATION_WRITE_OPTIONS)
    private readonly options: ExpirationWriteOptions,
  ) {}

  async preview(
    input: PreviewExpirationInput,
  ): Promise<ExpirationPreviewResult> {
    const parsed = parseExpirationInput(previewSchema, input);
    const { product, policy } = await this.resolveExpirationContext(
      parsed,
      new Date(),
    );
    return { barcode: product.barcode, productName: product.name, ...policy };
  }

  async save(
    input: SaveExpirationInput,
  ): Promise<ExpirationWriteAcknowledgement> {
    const parsed = parseExpirationInput(saveSchema, input);
    const now = new Date();
    const { branch, product, policy } = await this.resolveExpirationContext(
      parsed,
      now,
    );
    const stockQuantity = validateStockQuantity(
      policy,
      parsed.stockQuantity ?? null,
    );
    return this.batching.enqueue({
      spreadsheetId: this.testSpreadsheet(),
      sheetName: branch.expirySheetName,
      dryRun: this.options.dryRun,
      item: {
        requestId: randomUUID(),
        barcode: product.barcode,
        productName: product.name,
        expiryDate: policy.expiryDate,
        stockQuantity,
        scannedAt: now.toISOString(),
      },
    });
  }

  private async resolveExpirationContext(
    input: PreviewExpirationInput,
    now: Date,
  ) {
    const branch = this.branches.findById(input.branchId);
    const product = await this.products.findByBarcode(branch.id, input.barcode);
    const policy = evaluateExpirationPolicy({
      expiryDate: input.expiryDate,
      shelfLifeDays: product.shelfLifeDays,
      referenceDate: getCurrentVietnamDate(now),
    });
    return { branch, product, policy };
  }

  private testSpreadsheet(): string {
    const { test, database, output } = this.options.spreadsheets;
    if (
      !test?.trim() ||
      !database?.trim() ||
      !output?.trim() ||
      test.trim() === database.trim() ||
      test.trim() === output.trim()
    ) {
      throw new BusinessException(
        ERROR_CODE.EXPIRATION_WRITE_UNAVAILABLE,
        'Expiration write target unavailable',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return test;
  }
}
