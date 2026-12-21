import { Controller, Get, Param } from '@nestjs/common';

import type {
  Product,
  ProductCatalog,
} from './interfaces/product.interface.js';

import { ProductsService } from './products.service.js';

@Controller('branches/:branchId/products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  findAllByBranch(
    @Param('branchId') branchId: string,
  ): Promise<ProductCatalog> {
    return this.productsService.findAllByBranch(branchId);
  }

  @Get(':barcode')
  findByBarcode(
    @Param('branchId') branchId: string,
    @Param('barcode') barcode: string,
  ): Promise<Product> {
    return this.productsService.findByBarcode(branchId, barcode);
  }
}
