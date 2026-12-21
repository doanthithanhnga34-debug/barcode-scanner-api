import { HttpStatus, Injectable } from '@nestjs/common';

import { ERROR_CODE } from '../../common/constants/error-code.constant.js';

import { BusinessException } from '../../common/exceptions/business.exception.js';

import { BranchesService } from '../branches/branches.service.js';

import { PRODUCT_CACHE } from './constants/product.constant.js';

import type {
  Product,
  ProductCatalog,
} from './interfaces/product.interface.js';

import { ProductsRepository } from './products.repository.js';
import { MemoryCacheService } from '../../infra/cache/memory-cache.service.js';

@Injectable()
export class ProductsService {
  constructor(
    private readonly branchesService: BranchesService,
    private readonly productsRepository: ProductsRepository,
    private readonly cacheService: MemoryCacheService,
  ) {}

  async findAllByBranch(branchId: string): Promise<ProductCatalog> {
    const branch = this.branchesService.findById(branchId);

    const cacheKey = this.getCacheKey(branch.id);

    return this.cacheService.getOrSet<ProductCatalog>({
      key: cacheKey,

      ttlMs: PRODUCT_CACHE.TTL_MS,

      loader: () => this.productsRepository.findAllByBranch(branch),
    });
  }

  async findByBarcode(branchId: string, barcode: string): Promise<Product> {
    const normalizedBarcode = barcode.trim();

    if (!normalizedBarcode) {
      throw new BusinessException(
        ERROR_CODE.INVALID_BARCODE,
        'Barcode is required',
        HttpStatus.BAD_REQUEST,
      );
    }

    const catalog = await this.findAllByBranch(branchId);

    const product = catalog[normalizedBarcode];

    if (!product) {
      throw new BusinessException(
        ERROR_CODE.PRODUCT_NOT_FOUND,
        'Product not found',
        HttpStatus.NOT_FOUND,
      );
    }

    return product;
  }

  invalidateCache(branchId: string): void {
    const branch = this.branchesService.findById(branchId);

    this.cacheService.delete(this.getCacheKey(branch.id));
  }

  private getCacheKey(branchId: string): string {
    return `${PRODUCT_CACHE.PREFIX}:${branchId}`;
  }
}
